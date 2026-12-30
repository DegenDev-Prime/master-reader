import { Directory, File, Paths } from 'expo-file-system';
import { create } from 'zustand';

import { settingsRepository } from '@/db/repositories';
import {
  currentAppVersion,
  fetchLatestAppUpdate,
  selectAppUpdateForDevice,
} from '@/services/app-updates';
import { getAppUpdaterModule } from '@/services/app-updater-native';
import {
  isAllowedAppUpdateAssetUrl,
  isNewerAppVersion,
  parseStoredAppRelease,
  updateAssetFilename,
  type AppUpdateAsset,
  type AppUpdateRelease,
  type AvailableAppUpdate,
} from '@/utils/app-update';

import { useSettingsStore } from './settings';

const LAST_CHECKED_KEY = 'app_update_last_checked_at';
const CACHED_RELEASE_KEY = 'app_update_cached_release';
const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
const UPDATE_DIRECTORY = 'app-updates';

export type AppUpdateCheckStatus = 'idle' | 'checking' | 'available' | 'up-to-date' | 'error';
export type AppUpdateDownloadStatus = 'idle' | 'downloading' | 'ready' | 'error';
export type AppUpdateError =
  'offline' | 'check' | 'no-asset' | 'download' | 'install' | 'permission' | 'unsupported';

export type AppUpdateProgress = {
  received: number;
  total: number | null;
};

type AppUpdateState = {
  currentVersion: string;
  checkStatus: AppUpdateCheckStatus;
  update: AvailableAppUpdate | null;
  downloadStatus: AppUpdateDownloadStatus;
  progress: AppUpdateProgress | null;
  downloadedUri: string | null;
  error: AppUpdateError | null;
  permissionNeeded: boolean;
  lastCheckedAt: number | null;
  check: (options?: { force?: boolean }) => Promise<void>;
  download: () => Promise<void>;
  cancelDownload: () => void;
  install: () => Promise<void>;
  refreshInstallPermission: () => void;
  reset: () => Promise<void>;
};

let downloadController: AbortController | null = null;
let checkInFlight = false;

function abortDownload(): void {
  downloadController?.abort();
  downloadController = null;
}

function updateDirectory(): Directory {
  return new Directory(Paths.cache, UPDATE_DIRECTORY);
}

function updateFileFor(update: AvailableAppUpdate): File {
  return new File(updateDirectory(), updateAssetFilename(update.asset.name));
}

function removeFile(file: File): void {
  try {
    if (file.exists) file.delete();
  } catch {
    // A stale cache file is harmless; the next download replaces it.
  }
}

function clearUpdateFiles(keep?: File): void {
  try {
    const directory = updateDirectory();
    if (!directory.exists) return;
    for (const item of directory.list()) {
      if (item instanceof File && item.uri !== keep?.uri) removeFile(item);
    }
  } catch {
    // Cache cleanup is best-effort.
  }
}

function sameAsset(a: AppUpdateAsset, b: AppUpdateAsset): boolean {
  return a.name === b.name && a.url === b.url && a.size === b.size && a.sha256 === b.sha256;
}

export const useAppUpdateStore = create<AppUpdateState>((set, get) => {
  const applyRelease = (release: AppUpdateRelease, lastCheckedAt?: number | null) => {
    const currentVersion = currentAppVersion();
    if (!isNewerAppVersion(release.version, currentVersion)) {
      abortDownload();
      clearUpdateFiles();
      set({
        currentVersion,
        checkStatus: 'up-to-date',
        update: null,
        downloadStatus: 'idle',
        progress: null,
        downloadedUri: null,
        permissionNeeded: false,
        lastCheckedAt: lastCheckedAt ?? get().lastCheckedAt,
        error: null,
      });
      return;
    }
    const update = selectAppUpdateForDevice(release);
    if (!update) {
      abortDownload();
      set({
        currentVersion,
        checkStatus: 'error',
        update: null,
        downloadStatus: 'idle',
        progress: null,
        downloadedUri: null,
        permissionNeeded: false,
        error: 'no-asset',
        lastCheckedAt: lastCheckedAt ?? get().lastCheckedAt,
      });
      return;
    }

    const previous = get().update;
    const sameUpdate = previous !== null && sameAsset(previous.asset, update.asset);
    const file = updateFileFor(update);
    if (!sameUpdate && previous !== null) {
      abortDownload();
      // The asset changed, so any cached file for the old asset is stale.
      clearUpdateFiles();
    } else {
      clearUpdateFiles(file);
    }

    // After a fresh launch there is no previous in-memory update, so an
    // existing file may be reconciled from the cached release; a different
    // asset in the same session must be downloaded again.
    const cached =
      (sameUpdate || previous === null) && file.exists && file.size === update.asset.size;
    let downloadStatus = sameUpdate ? get().downloadStatus : 'idle';
    let progress = sameUpdate ? get().progress : null;
    let downloadedUri = sameUpdate ? get().downloadedUri : null;
    if (cached) {
      downloadStatus = 'ready';
      progress = { received: file.size, total: update.asset.size };
      downloadedUri = file.uri;
    } else if (downloadStatus === 'ready') {
      removeFile(file);
      downloadStatus = 'idle';
      progress = null;
      downloadedUri = null;
    }

    set({
      currentVersion,
      checkStatus: 'available',
      update,
      downloadStatus,
      progress,
      downloadedUri,
      permissionNeeded: sameUpdate ? get().permissionNeeded : false,
      error: null,
      lastCheckedAt: lastCheckedAt ?? get().lastCheckedAt,
    });
  };

  return {
    currentVersion: currentAppVersion(),
    checkStatus: 'idle',
    update: null,
    downloadStatus: 'idle',
    progress: null,
    downloadedUri: null,
    error: null,
    permissionNeeded: false,
    lastCheckedAt: null,

    async check(options = {}) {
      if (checkInFlight || get().downloadStatus === 'downloading') return;
      checkInFlight = true;
      try {
        const force = options.force === true;
        const now = Date.now();
        const [rawLastChecked, rawCached] = await Promise.all([
          settingsRepository.get<unknown>(LAST_CHECKED_KEY),
          settingsRepository.get<unknown>(CACHED_RELEASE_KEY),
        ]);
        const lastChecked = typeof rawLastChecked === 'number' ? rawLastChecked : null;
        const cached = parseStoredAppRelease(rawCached);
        if (cached) applyRelease(cached, lastChecked);

        if (!force && lastChecked !== null && now - lastChecked < CHECK_INTERVAL_MS) {
          if (!cached) set({ lastCheckedAt: lastChecked });
          return;
        }

        if (useSettingsStore.getState().settings.offlineMode) {
          set({ checkStatus: cached ? get().checkStatus : 'error', error: 'offline' });
          return;
        }

        set({ checkStatus: 'checking', error: null });
        try {
          const release = await fetchLatestAppUpdate();
          const checkedAt = Date.now();
          await Promise.all([
            settingsRepository.set(LAST_CHECKED_KEY, checkedAt),
            settingsRepository.set(CACHED_RELEASE_KEY, release),
          ]);
          applyRelease(release, checkedAt);
        } catch {
          set({ checkStatus: 'error', error: 'check' });
        }
      } finally {
        checkInFlight = false;
      }
    },

    async download() {
      const update = get().update;
      if (!update || get().downloadStatus === 'downloading') return;
      if (
        !isAllowedAppUpdateAssetUrl(update.asset.url) ||
        !/^[0-9a-f]{64}$/.test(update.asset.sha256)
      ) {
        set({ downloadStatus: 'error', progress: null, downloadedUri: null, error: 'no-asset' });
        return;
      }

      const directory = updateDirectory();
      directory.create({ intermediates: true, idempotent: true });
      const file = updateFileFor(update);
      const expectedSize = update.asset.size;

      if (file.exists && file.size === expectedSize) {
        clearUpdateFiles(file);
        set({
          downloadStatus: 'ready',
          downloadedUri: file.uri,
          progress: { received: file.size, total: expectedSize },
          error: null,
        });
        return;
      }

      if (useSettingsStore.getState().settings.offlineMode) {
        set({ downloadStatus: 'idle', progress: null, downloadedUri: null, error: 'offline' });
        return;
      }

      removeFile(file);
      clearUpdateFiles(file);
      const controller = new AbortController();
      downloadController = controller;
      set({
        downloadStatus: 'downloading',
        progress: { received: 0, total: expectedSize },
        error: null,
        downloadedUri: null,
        permissionNeeded: false,
      });

      try {
        const downloaded = await File.downloadFileAsync(update.asset.url, file, {
          idempotent: true,
          signal: controller.signal,
          onProgress: ({ bytesWritten, totalBytes }) => {
            set({
              progress: {
                received: bytesWritten,
                total: totalBytes >= 0 ? totalBytes : expectedSize,
              },
            });
          },
        });
        if (!downloaded?.exists || downloaded.size !== expectedSize) {
          throw new Error('The update download size did not match the release asset.');
        }
        set({
          downloadStatus: 'ready',
          downloadedUri: downloaded.uri,
          progress: { received: downloaded.size, total: expectedSize },
        });
      } catch {
        removeFile(file);
        if (controller.signal.aborted) {
          set({ downloadStatus: 'idle', progress: null, downloadedUri: null, error: null });
        } else {
          set({
            downloadStatus: 'error',
            progress: null,
            downloadedUri: null,
            error: 'download',
          });
        }
      } finally {
        if (downloadController === controller) downloadController = null;
      }
    },

    cancelDownload() {
      downloadController?.abort();
    },

    async install() {
      const uri = get().downloadedUri;
      const update = get().update;
      if (!uri || !update) return;
      const module = getAppUpdaterModule();
      if (!module) {
        set({ error: 'unsupported' });
        return;
      }

      const file = new File(uri);
      if (!file.exists) {
        set({
          downloadStatus: 'idle',
          downloadedUri: null,
          progress: null,
          error: 'download',
        });
        return;
      }

      if (!module.canRequestPackageInstalls()) {
        const opened = module.openInstallSettings();
        set(
          opened
            ? { permissionNeeded: true, error: 'permission' }
            : { permissionNeeded: false, error: 'install' },
        );
        return;
      }

      try {
        await module.installApk(file.contentUri, update.asset.sha256);
        set({ permissionNeeded: false, error: null });
      } catch (installError) {
        const code = (installError as { code?: string } | null)?.code;
        const redownload = code === 'CHECKSUM_MISMATCH' || code === 'MISSING_APK';
        const permanent =
          redownload ||
          code === 'PACKAGE_MISMATCH' ||
          code === 'VERSION_MISMATCH' ||
          code === 'SIGNATURE_MISMATCH' ||
          code === 'INVALID_URI' ||
          code === 'NO_INSTALLER';
        if (permanent) {
          removeFile(file);
          set({
            downloadStatus: 'idle',
            downloadedUri: null,
            progress: null,
            error: redownload ? 'download' : 'install',
          });
        } else {
          set({ error: 'install' });
        }
      }
    },

    refreshInstallPermission() {
      if (!get().permissionNeeded) return;
      const module = getAppUpdaterModule();
      if (module?.canRequestPackageInstalls()) {
        set({
          permissionNeeded: false,
          error: get().error === 'permission' ? null : get().error,
        });
      }
    },

    async reset() {
      abortDownload();
      clearUpdateFiles();
      await Promise.all([
        settingsRepository.remove(LAST_CHECKED_KEY),
        settingsRepository.remove(CACHED_RELEASE_KEY),
      ]);
      set({
        currentVersion: currentAppVersion(),
        checkStatus: 'idle',
        update: null,
        downloadStatus: 'idle',
        progress: null,
        downloadedUri: null,
        error: null,
        permissionNeeded: false,
        lastCheckedAt: null,
      });
    },
  };
});

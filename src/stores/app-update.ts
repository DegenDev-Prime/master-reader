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
  isNewerAppVersion,
  updateAssetFilename,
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
};

let downloadController: AbortController | null = null;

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

function isCachedRelease(value: unknown): value is AppUpdateRelease {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.version === 'string' &&
    typeof record.tag === 'string' &&
    typeof record.htmlUrl === 'string' &&
    Array.isArray(record.assets)
  );
}

export const useAppUpdateStore = create<AppUpdateState>((set, get) => {
  const applyRelease = (release: AppUpdateRelease, lastCheckedAt?: number | null) => {
    const currentVersion = currentAppVersion();
    if (!isNewerAppVersion(release.version, currentVersion)) {
      set({
        currentVersion,
        checkStatus: 'up-to-date',
        update: null,
        lastCheckedAt: lastCheckedAt ?? get().lastCheckedAt,
        error: null,
      });
      return;
    }
    const update = selectAppUpdateForDevice(release);
    if (!update) {
      set({
        currentVersion,
        checkStatus: 'error',
        update: null,
        error: 'no-asset',
        lastCheckedAt: lastCheckedAt ?? get().lastCheckedAt,
      });
      return;
    }

    const previous = get().update;
    const sameVersion = previous?.version === update.version;
    set({
      currentVersion,
      checkStatus: 'available',
      update,
      downloadStatus: sameVersion ? get().downloadStatus : 'idle',
      progress: sameVersion ? get().progress : null,
      downloadedUri: sameVersion ? get().downloadedUri : null,
      error: sameVersion ? get().error : null,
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
      if (get().checkStatus === 'checking' || get().downloadStatus === 'downloading') return;
      const force = options.force === true;
      const now = Date.now();

      if (!force) {
        const lastChecked = await settingsRepository.get<number>(LAST_CHECKED_KEY);
        if (typeof lastChecked === 'number' && now - lastChecked < CHECK_INTERVAL_MS) {
          const cached = await settingsRepository.get<unknown>(CACHED_RELEASE_KEY);
          if (isCachedRelease(cached)) {
            applyRelease(cached, lastChecked);
          } else {
            set({ lastCheckedAt: lastChecked });
          }
          return;
        }
      }

      if (useSettingsStore.getState().settings.offlineMode) {
        set({ checkStatus: 'error', error: 'offline' });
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
    },

    async download() {
      const update = get().update;
      if (!update || get().downloadStatus === 'downloading') return;

      const directory = updateDirectory();
      directory.create({ intermediates: true, idempotent: true });
      const file = updateFileFor(update);
      const expectedSize = update.asset.size;

      if (file.exists && file.size > 0 && (expectedSize <= 0 || file.size === expectedSize)) {
        set({
          downloadStatus: 'ready',
          downloadedUri: file.uri,
          progress: { received: file.size, total: expectedSize > 0 ? expectedSize : file.size },
          error: null,
        });
        return;
      }

      removeFile(file);
      const controller = new AbortController();
      downloadController = controller;
      set({
        downloadStatus: 'downloading',
        progress: { received: 0, total: expectedSize > 0 ? expectedSize : null },
        error: null,
        downloadedUri: null,
      });

      try {
        const downloaded = await File.downloadFileAsync(update.asset.url, file, {
          idempotent: true,
          signal: controller.signal,
          onProgress: ({ bytesWritten, totalBytes }) => {
            set({
              progress: {
                received: bytesWritten,
                total: totalBytes >= 0 ? totalBytes : expectedSize > 0 ? expectedSize : null,
              },
            });
          },
        });
        if (!downloaded?.exists || downloaded.size <= 0) {
          throw new Error('The update download was empty.');
        }
        set({
          downloadStatus: 'ready',
          downloadedUri: downloaded.uri,
          progress: {
            received: downloaded.size,
            total: expectedSize > 0 ? expectedSize : downloaded.size,
          },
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
      if (!uri) return;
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
        module.openInstallSettings();
        set({ permissionNeeded: true, error: 'permission' });
        return;
      }

      try {
        await module.installApk(file.contentUri);
        set({ permissionNeeded: false, error: null });
      } catch {
        set({ error: 'install' });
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
  };
});

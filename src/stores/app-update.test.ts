import { beforeEach, describe, expect, it, vi } from 'vitest';

import { defaultSettings } from '@/services/settings';
import { useSettingsStore } from '@/stores/settings';

import { useAppUpdateStore } from './app-update';

const h = vi.hoisted(() => ({
  settings: new Map<string, unknown>(),
  files: new Map<string, number>(),
  fetchLatest: vi.fn(),
  downloadImpl: vi.fn(),
  updater: {
    canRequestPackageInstalls: vi.fn(() => true),
    openInstallSettings: vi.fn(() => true),
    installApk: vi.fn(async () => undefined),
  },
}));

vi.mock('expo-file-system', () => {
  class Directory {
    uri: string;

    constructor(...parts: (string | { uri: string })[]) {
      this.uri = `${parts
        .map((part) => (typeof part === 'string' ? part : part.uri))
        .join('/')
        .replace(/\/+$/, '')}/`;
    }

    get exists() {
      return [...h.files.keys()].some((uri) => uri.startsWith(this.uri));
    }

    create() {}

    list() {
      return [...h.files.keys()]
        .filter((uri) => uri.startsWith(this.uri) && !uri.slice(this.uri.length).includes('/'))
        .map((uri) => new File(uri));
    }
  }

  class File {
    uri: string;

    constructor(parent: string | Directory, name?: string) {
      this.uri = typeof parent === 'string' ? parent : `${parent.uri}${name}`;
    }

    get exists() {
      return h.files.has(this.uri);
    }

    get size() {
      return h.files.get(this.uri) ?? null;
    }

    get contentUri() {
      return `content://app.masterreader.FileSystemFileProvider/${this.uri.replace('file:///', '')}`;
    }

    delete() {
      h.files.delete(this.uri);
    }

    static downloadFileAsync = (url: string, file: File, options?: unknown): Promise<File | null> =>
      h.downloadImpl(url, file, options);
  }

  return {
    Directory,
    File,
    Paths: { cache: { uri: 'file:///cache' } },
  };
});

vi.mock('@/db/repositories', () => ({
  settingsRepository: {
    get: async (key: string) => h.settings.get(key) ?? null,
    set: async (key: string, value: unknown) => {
      h.settings.set(key, value);
    },
    remove: async (key: string) => {
      h.settings.delete(key);
    },
    getAll: async () => Object.fromEntries(h.settings),
  },
}));

vi.mock('@/services/app-updates', () => ({
  currentAppVersion: () => '0.6.2',
  fetchLatestAppUpdate: (...args: unknown[]) => h.fetchLatest(...args),
  selectAppUpdateForDevice: (release: { assets: unknown[] }) => ({
    ...release,
    asset: release.assets[0],
  }),
}));

vi.mock('@/services/app-updater-native', () => ({
  getAppUpdaterModule: () => h.updater,
}));

const ASSET = {
  name: 'master-reader-0.7.0-arm64-v8a.apk',
  url: 'https://github.com/DegenDev-Prime/master-reader/releases/download/v0.7.0/master-reader-0.7.0-arm64-v8a.apk',
  size: 100,
  sha256: 'a'.repeat(64),
};

const RELEASE = {
  version: '0.7.0',
  tag: 'v0.7.0',
  name: null,
  notes: null,
  publishedAt: null,
  htmlUrl: 'https://github.com/DegenDev-Prime/master-reader/releases/tag/v0.7.0',
  assets: [ASSET],
};

const APK_URI = `file:///cache/app-updates/${ASSET.name}`;
const LAST_CHECKED_KEY = 'app_update_last_checked_at';
const CACHED_RELEASE_KEY = 'app_update_cached_release';

function resetStore() {
  useAppUpdateStore.setState({
    currentVersion: '0.6.2',
    checkStatus: 'idle',
    update: null,
    downloadStatus: 'idle',
    progress: null,
    downloadedUri: null,
    error: null,
    permissionNeeded: false,
    lastCheckedAt: null,
  });
}

beforeEach(() => {
  h.settings.clear();
  h.files.clear();
  h.fetchLatest.mockReset();
  h.downloadImpl.mockReset();
  h.downloadImpl.mockImplementation(async (_url: string, file: { uri: string }) => {
    h.files.set(file.uri, ASSET.size);
    return file;
  });
  h.updater.canRequestPackageInstalls.mockReset();
  h.updater.canRequestPackageInstalls.mockReturnValue(true);
  h.updater.openInstallSettings.mockReset();
  h.updater.openInstallSettings.mockReturnValue(true);
  h.updater.installApk.mockReset();
  h.updater.installApk.mockResolvedValue(undefined);
  useSettingsStore.setState({ settings: defaultSettings });
  resetStore();
});

describe('app update store checks', () => {
  it('applies a valid cached release and skips the network within the daily window', async () => {
    h.settings.set(LAST_CHECKED_KEY, Date.now() - 60_000);
    h.settings.set(CACHED_RELEASE_KEY, RELEASE);

    await useAppUpdateStore.getState().check();

    expect(h.fetchLatest).not.toHaveBeenCalled();
    expect(useAppUpdateStore.getState().update?.version).toBe('0.7.0');
    expect(useAppUpdateStore.getState().checkStatus).toBe('available');
  });

  it('checks again after the daily window expires', async () => {
    const newer = { ...RELEASE, version: '0.8.0', tag: 'v0.8.0' };
    h.settings.set(LAST_CHECKED_KEY, Date.now() - 25 * 60 * 60 * 1000);
    h.settings.set(CACHED_RELEASE_KEY, RELEASE);
    h.fetchLatest.mockResolvedValue(newer);

    await useAppUpdateStore.getState().check();

    expect(h.fetchLatest).toHaveBeenCalledTimes(1);
    expect(useAppUpdateStore.getState().update?.version).toBe('0.8.0');
    expect(h.settings.get(CACHED_RELEASE_KEY)).toEqual(newer);
    expect(typeof h.settings.get(LAST_CHECKED_KEY)).toBe('number');
  });

  it('keeps a cached update while offline instead of clearing it', async () => {
    h.settings.set(LAST_CHECKED_KEY, Date.now() - 25 * 60 * 60 * 1000);
    h.settings.set(CACHED_RELEASE_KEY, RELEASE);
    useSettingsStore.setState({ settings: { ...defaultSettings, offlineMode: true } });

    await useAppUpdateStore.getState().check();

    expect(h.fetchLatest).not.toHaveBeenCalled();
    expect(useAppUpdateStore.getState().update?.version).toBe('0.7.0');
    expect(useAppUpdateStore.getState().checkStatus).toBe('available');
    expect(useAppUpdateStore.getState().error).toBe('offline');
  });

  it('keeps a cached update when a forced check fails', async () => {
    h.settings.set(LAST_CHECKED_KEY, Date.now() - 60_000);
    h.settings.set(CACHED_RELEASE_KEY, RELEASE);
    h.fetchLatest.mockRejectedValue(new Error('offline'));
    useSettingsStore.setState({ settings: { ...defaultSettings, offlineMode: false } });

    await useAppUpdateStore.getState().check({ force: true });

    expect(h.fetchLatest).toHaveBeenCalledTimes(1);
    expect(useAppUpdateStore.getState().update?.version).toBe('0.7.0');
    expect(useAppUpdateStore.getState().checkStatus).toBe('error');
    expect(useAppUpdateStore.getState().error).toBe('check');
  });

  it('ignores a second check while one is in flight', async () => {
    let resolveFetch: (value: unknown) => void = () => {};
    h.fetchLatest.mockReturnValue(
      new Promise((resolve) => {
        resolveFetch = resolve;
      }),
    );
    useSettingsStore.setState({ settings: { ...defaultSettings, offlineMode: false } });

    const first = useAppUpdateStore.getState().check({ force: true });
    const second = useAppUpdateStore.getState().check({ force: true });
    resolveFetch(RELEASE);
    await Promise.all([first, second]);

    expect(h.fetchLatest).toHaveBeenCalledTimes(1);
  });
});

describe('app update store downloads and installs', () => {
  it('reconciles an existing matching download after restart and offline', async () => {
    h.settings.set(LAST_CHECKED_KEY, Date.now() - 60_000);
    h.settings.set(CACHED_RELEASE_KEY, RELEASE);
    h.files.set(APK_URI, ASSET.size);

    await useAppUpdateStore.getState().check();

    expect(useAppUpdateStore.getState().downloadStatus).toBe('ready');
    expect(useAppUpdateStore.getState().downloadedUri).toBe(APK_URI);

    useSettingsStore.setState({ settings: { ...defaultSettings, offlineMode: true } });
    await useAppUpdateStore.getState().download();

    expect(h.downloadImpl).not.toHaveBeenCalled();
    expect(useAppUpdateStore.getState().downloadStatus).toBe('ready');
  });

  it('reports offline when downloading without a cached file', async () => {
    h.settings.set(LAST_CHECKED_KEY, Date.now() - 60_000);
    h.settings.set(CACHED_RELEASE_KEY, RELEASE);
    await useAppUpdateStore.getState().check();
    useSettingsStore.setState({ settings: { ...defaultSettings, offlineMode: true } });

    await useAppUpdateStore.getState().download();

    expect(h.downloadImpl).not.toHaveBeenCalled();
    expect(useAppUpdateStore.getState().downloadStatus).toBe('idle');
    expect(useAppUpdateStore.getState().error).toBe('offline');
  });

  it('downloads, validates size and removes a mismatched file', async () => {
    h.settings.set(LAST_CHECKED_KEY, Date.now() - 60_000);
    h.settings.set(CACHED_RELEASE_KEY, RELEASE);
    await useAppUpdateStore.getState().check();
    h.downloadImpl.mockImplementation(async (_url: string, file: { uri: string }) => {
      h.files.set(file.uri, ASSET.size - 1);
      return file;
    });

    await useAppUpdateStore.getState().download();

    expect(useAppUpdateStore.getState().downloadStatus).toBe('error');
    expect(useAppUpdateStore.getState().error).toBe('download');
    expect(h.files.has(APK_URI)).toBe(false);
  });

  it('becomes ready after a matching download', async () => {
    h.settings.set(LAST_CHECKED_KEY, Date.now() - 60_000);
    h.settings.set(CACHED_RELEASE_KEY, RELEASE);
    await useAppUpdateStore.getState().check();

    await useAppUpdateStore.getState().download();

    expect(useAppUpdateStore.getState().downloadStatus).toBe('ready');
    expect(useAppUpdateStore.getState().downloadedUri).toBe(APK_URI);
    expect(useAppUpdateStore.getState().progress).toEqual({
      received: ASSET.size,
      total: ASSET.size,
    });
  });

  it('opens install settings when permission is missing and clears it after granting', async () => {
    h.settings.set(LAST_CHECKED_KEY, Date.now() - 60_000);
    h.settings.set(CACHED_RELEASE_KEY, RELEASE);
    h.files.set(APK_URI, ASSET.size);
    await useAppUpdateStore.getState().check();
    h.updater.canRequestPackageInstalls.mockReturnValue(false);

    await useAppUpdateStore.getState().install();

    expect(h.updater.openInstallSettings).toHaveBeenCalledTimes(1);
    expect(useAppUpdateStore.getState().permissionNeeded).toBe(true);
    expect(useAppUpdateStore.getState().error).toBe('permission');

    h.updater.canRequestPackageInstalls.mockReturnValue(true);
    useAppUpdateStore.getState().refreshInstallPermission();
    expect(useAppUpdateStore.getState().permissionNeeded).toBe(false);
    expect(useAppUpdateStore.getState().error).toBeNull();

    await useAppUpdateStore.getState().install();
    expect(h.updater.installApk).toHaveBeenCalledWith(
      `content://app.masterreader.FileSystemFileProvider/cache/app-updates/${ASSET.name}`,
      ASSET.sha256,
    );
    expect(useAppUpdateStore.getState().error).toBeNull();
  });

  it('drops and redownloads when the native installer rejects the cached file', async () => {
    h.settings.set(LAST_CHECKED_KEY, Date.now() - 60_000);
    h.settings.set(CACHED_RELEASE_KEY, RELEASE);
    h.files.set(APK_URI, ASSET.size);
    await useAppUpdateStore.getState().check();
    h.updater.installApk.mockRejectedValue(
      Object.assign(new Error('checksum'), { code: 'CHECKSUM_MISMATCH' }),
    );

    await useAppUpdateStore.getState().install();

    expect(h.files.has(APK_URI)).toBe(false);
    expect(useAppUpdateStore.getState().downloadStatus).toBe('idle');
    expect(useAppUpdateStore.getState().downloadedUri).toBeNull();
    expect(useAppUpdateStore.getState().error).toBe('download');
  });

  it('drops a file from an older asset when the release asset changes', async () => {
    h.settings.set(LAST_CHECKED_KEY, Date.now() - 60_000);
    h.settings.set(CACHED_RELEASE_KEY, RELEASE);
    h.files.set(APK_URI, ASSET.size);
    await useAppUpdateStore.getState().check();

    const changed = {
      ...RELEASE,
      assets: [{ ...ASSET, sha256: 'b'.repeat(64) }],
    };
    h.fetchLatest.mockResolvedValue(changed);
    await useAppUpdateStore.getState().check({ force: true });

    expect(useAppUpdateStore.getState().downloadStatus).toBe('idle');
    expect(useAppUpdateStore.getState().downloadedUri).toBeNull();
    expect(h.files.has(APK_URI)).toBe(false);
  });

  it('reports install error when the settings screen cannot be opened', async () => {
    h.settings.set(LAST_CHECKED_KEY, Date.now() - 60_000);
    h.settings.set(CACHED_RELEASE_KEY, RELEASE);
    h.files.set(APK_URI, ASSET.size);
    await useAppUpdateStore.getState().check();
    h.updater.canRequestPackageInstalls.mockReturnValue(false);
    h.updater.openInstallSettings.mockReturnValue(false);

    await useAppUpdateStore.getState().install();

    expect(useAppUpdateStore.getState().permissionNeeded).toBe(false);
    expect(useAppUpdateStore.getState().error).toBe('install');
  });

  it('reset clears cache keys, downloaded file and in-memory state', async () => {
    h.settings.set(LAST_CHECKED_KEY, Date.now() - 60_000);
    h.settings.set(CACHED_RELEASE_KEY, RELEASE);
    h.files.set(APK_URI, ASSET.size);
    await useAppUpdateStore.getState().check();
    expect(useAppUpdateStore.getState().update?.version).toBe('0.7.0');
    expect(h.files.has(APK_URI)).toBe(true);
    expect(h.settings.has(LAST_CHECKED_KEY)).toBe(true);

    await useAppUpdateStore.getState().reset();

    expect(h.settings.has(LAST_CHECKED_KEY)).toBe(false);
    expect(h.settings.has(CACHED_RELEASE_KEY)).toBe(false);
    expect(h.files.has(APK_URI)).toBe(false);
    const state = useAppUpdateStore.getState();
    expect(state.checkStatus).toBe('idle');
    expect(state.update).toBeNull();
    expect(state.downloadStatus).toBe('idle');
    expect(state.downloadedUri).toBeNull();
    expect(state.lastCheckedAt).toBeNull();
  });
});

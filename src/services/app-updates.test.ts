import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  APP_UPDATE_API_URL,
  currentAppVersion,
  fetchLatestAppUpdate,
  getDeviceAbis,
  selectAppUpdateForDevice,
} from './app-updates';

const m = vi.hoisted(() => ({
  version: '0.6.2' as string | null,
  module: null as {
    getSupportedAbis: () => string[];
    canRequestPackageInstalls: () => boolean;
    openInstallSettings: () => boolean;
    installApk: (uri: string, sha256: string) => Promise<void>;
  } | null,
}));

vi.mock('expo-constants', () => ({
  default: {
    get expoConfig() {
      return m.version === null ? null : { version: m.version };
    },
  },
}));

vi.mock('./app-updater-native', () => ({
  getAppUpdaterModule: () => m.module,
}));

const digest = (char: string) => `sha256:${char.repeat(64)}`;
const downloadUrl = (name: string) =>
  `https://github.com/DegenDev-Prime/master-reader/releases/download/v0.7.0/${name}`;

const RELEASE_PAYLOAD = {
  tag_name: 'v0.7.0',
  name: 'Master Reader 0.7.0',
  body: 'Release notes.',
  published_at: '2026-12-30T10:00:00Z',
  html_url: 'https://github.com/DegenDev-Prime/master-reader/releases/tag/v0.7.0',
  assets: [
    {
      name: 'master-reader-0.7.0.apk',
      browser_download_url: downloadUrl('master-reader-0.7.0.apk'),
      size: 250,
      digest: digest('a'),
    },
    {
      name: 'master-reader-0.7.0-arm64-v8a.apk',
      browser_download_url: downloadUrl('master-reader-0.7.0-arm64-v8a.apk'),
      size: 75,
      digest: digest('b'),
    },
  ],
};

function setAbis(abis: string[]) {
  m.module = {
    getSupportedAbis: () => abis,
    canRequestPackageInstalls: () => true,
    openInstallSettings: () => true,
    installApk: async () => undefined,
  };
}

beforeEach(() => {
  m.version = '0.6.2';
  m.module = null;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('currentAppVersion', () => {
  it('returns the configured app version', () => {
    m.version = '0.7.0';
    expect(currentAppVersion()).toBe('0.7.0');
  });

  it('falls back to 0.0.0 when the config is missing', () => {
    m.version = null;
    expect(currentAppVersion()).toBe('0.0.0');
  });
});

describe('device ABIs and asset selection', () => {
  it('reports no ABIs when the native module is unavailable', () => {
    expect(getDeviceAbis()).toEqual([]);
  });

  it('reports the ABIs from the native module', () => {
    setAbis(['arm64-v8a', 'armeabi-v7a']);
    expect(getDeviceAbis()).toEqual(['arm64-v8a', 'armeabi-v7a']);
  });

  it('selects the APK matching the device ABI', () => {
    setAbis(['arm64-v8a']);
    const release = {
      version: '0.7.0',
      tag: 'v0.7.0',
      name: null,
      notes: null,
      publishedAt: null,
      htmlUrl: 'https://github.com/DegenDev-Prime/master-reader/releases/tag/v0.7.0',
      assets: [
        {
          name: 'master-reader-0.7.0.apk',
          url: downloadUrl('master-reader-0.7.0.apk'),
          size: 250,
          sha256: 'a'.repeat(64),
        },
        {
          name: 'master-reader-0.7.0-arm64-v8a.apk',
          url: downloadUrl('master-reader-0.7.0-arm64-v8a.apk'),
          size: 75,
          sha256: 'b'.repeat(64),
        },
      ],
    };

    expect(selectAppUpdateForDevice(release)?.asset.name).toBe('master-reader-0.7.0-arm64-v8a.apk');
  });

  it('returns null when no compatible APK exists', () => {
    setAbis(['arm64-v8a']);
    const release = {
      version: '0.7.0',
      tag: 'v0.7.0',
      name: null,
      notes: null,
      publishedAt: null,
      htmlUrl: 'https://github.com/DegenDev-Prime/master-reader/releases/tag/v0.7.0',
      assets: [
        {
          name: 'master-reader-0.7.0-x86_64.apk',
          url: downloadUrl('master-reader-0.7.0-x86_64.apk'),
          size: 80,
          sha256: 'a'.repeat(64),
        },
      ],
    };

    expect(selectAppUpdateForDevice(release)).toBeNull();
  });
});

describe('fetchLatestAppUpdate', () => {
  it('requests the latest release and parses it', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify(RELEASE_PAYLOAD), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const release = await fetchLatestAppUpdate();

    expect(fetchMock).toHaveBeenCalledWith(
      APP_UPDATE_API_URL,
      expect.objectContaining({
        headers: expect.objectContaining({
          accept: 'application/vnd.github+json',
          'user-agent': 'MasterReader/0.6.2',
        }),
      }),
    );
    expect(release.version).toBe('0.7.0');
    expect(release.assets).toHaveLength(2);
    expect(release.assets[1].sha256).toBe('b'.repeat(64));
  });

  it('rejects when GitHub returns a non-OK response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('rate limited', { status: 403 })),
    );

    await expect(fetchLatestAppUpdate()).rejects.toThrow('GitHub returned 403.');
  });

  it('rejects malformed release payloads', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ tag_name: 'v0.7.0', assets: 'nope' }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
      ),
    );

    await expect(fetchLatestAppUpdate()).rejects.toThrow('latest release payload was invalid');
  });
});

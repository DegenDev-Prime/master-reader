import { describe, expect, it } from 'vitest';

import {
  compareAppVersions,
  isAllowedAppUpdateAssetUrl,
  isNewerAppVersion,
  normalizeAppVersion,
  parseLatestAppRelease,
  parseStoredAppRelease,
  selectAppUpdateAsset,
  updateAssetFilename,
} from './app-update';

const downloadUrl = (name: string) =>
  `https://github.com/DegenDev-Prime/master-reader/releases/download/v0.7.0/${name}`;
const digest = (char: string) => `sha256:${char.repeat(64)}`;

const RELEASE = {
  tag_name: 'v0.7.0',
  name: 'Master Reader 0.7.0',
  body: 'Release notes here.',
  published_at: '2026-12-30T10:00:00Z',
  html_url: 'https://github.com/DegenDev-Prime/master-reader/releases/tag/v0.7.0',
  assets: [
    {
      name: 'master-reader-0.7.0.apk',
      browser_download_url: downloadUrl('master-reader-0.7.0.apk'),
      size: 250_000_000,
      digest: digest('a'),
    },
    {
      name: 'master-reader-0.7.0-arm64-v8a.apk',
      browser_download_url: downloadUrl('master-reader-0.7.0-arm64-v8a.apk'),
      size: 75_000_000,
      digest: digest('b'),
    },
    {
      name: 'master-reader-0.7.0-armeabi-v7a.apk',
      browser_download_url: downloadUrl('master-reader-0.7.0-armeabi-v7a.apk'),
      size: 60_000_000,
      digest: digest('c'),
    },
    {
      name: 'checksums.txt',
      browser_download_url: downloadUrl('checksums.txt'),
      size: 100,
      digest: null,
    },
  ],
};

describe('app version comparisons', () => {
  it('normalizes tags with a leading v', () => {
    expect(normalizeAppVersion('v0.7.0')).toBe('0.7.0');
    expect(normalizeAppVersion('0.7.0')).toBe('0.7.0');
    expect(normalizeAppVersion('nightly')).toBeNull();
  });

  it('compares numeric versions rather than strings', () => {
    expect(compareAppVersions('0.10.0', '0.9.9')).toBeGreaterThan(0);
    expect(compareAppVersions('v0.6.2', '0.6.2')).toBe(0);
    expect(compareAppVersions('0.6.2', '0.6.3')).toBeLessThan(0);
    expect(isNewerAppVersion('0.7.0', '0.6.2')).toBe(true);
    expect(isNewerAppVersion('0.6.2', '0.6.2')).toBe(false);
  });

  it('returns null for invalid versions', () => {
    expect(compareAppVersions('dev', '0.6.2')).toBeNull();
    expect(isNewerAppVersion('dev', '0.6.2')).toBe(false);
  });
});

describe('parseLatestAppRelease', () => {
  it('maps a GitHub release payload with asset digests', () => {
    expect(parseLatestAppRelease(RELEASE)).toEqual({
      version: '0.7.0',
      tag: 'v0.7.0',
      name: 'Master Reader 0.7.0',
      notes: 'Release notes here.',
      publishedAt: '2026-12-30T10:00:00Z',
      htmlUrl: 'https://github.com/DegenDev-Prime/master-reader/releases/tag/v0.7.0',
      assets: [
        {
          name: 'master-reader-0.7.0.apk',
          url: downloadUrl('master-reader-0.7.0.apk'),
          size: 250_000_000,
          sha256: 'a'.repeat(64),
        },
        {
          name: 'master-reader-0.7.0-arm64-v8a.apk',
          url: downloadUrl('master-reader-0.7.0-arm64-v8a.apk'),
          size: 75_000_000,
          sha256: 'b'.repeat(64),
        },
        {
          name: 'master-reader-0.7.0-armeabi-v7a.apk',
          url: downloadUrl('master-reader-0.7.0-armeabi-v7a.apk'),
          size: 60_000_000,
          sha256: 'c'.repeat(64),
        },
        {
          name: 'checksums.txt',
          url: downloadUrl('checksums.txt'),
          size: 100,
          sha256: '',
        },
      ],
    });
  });

  it('rejects drafts, prereleases and malformed payloads', () => {
    expect(parseLatestAppRelease({ ...RELEASE, draft: true })).toBeNull();
    expect(parseLatestAppRelease({ ...RELEASE, prerelease: true })).toBeNull();
    expect(parseLatestAppRelease({ ...RELEASE, assets: 'bad' })).toBeNull();
    expect(parseLatestAppRelease(null)).toBeNull();
  });

  it('rejects releases whose page or assets are not on the expected GitHub release', () => {
    expect(
      parseLatestAppRelease({
        ...RELEASE,
        html_url: 'https://github.com/someone/else/releases/tag/v0.7.0',
      }),
    ).toBeNull();
    const release = parseLatestAppRelease({
      ...RELEASE,
      assets: [
        ...RELEASE.assets,
        {
          name: 'evil.apk',
          browser_download_url: 'https://attacker.example/evil.apk',
          size: 10,
          digest: digest('d'),
        },
      ],
    });
    expect(release?.assets.map((asset) => asset.name)).not.toContain('evil.apk');
    expect(
      isAllowedAppUpdateAssetUrl(
        'http://github.com/DegenDev-Prime/master-reader/releases/download/x.apk',
      ),
    ).toBe(false);
    expect(isAllowedAppUpdateAssetUrl(downloadUrl('x.apk'))).toBe(true);
  });

  it('re-validates cached releases and rejects forged cache entries', () => {
    const parsed = parseLatestAppRelease(RELEASE)!;
    expect(parseStoredAppRelease(parsed)).toEqual(parsed);
    expect(
      parseStoredAppRelease({
        ...parsed,
        assets: [{ ...parsed.assets[0], url: 'https://attacker.example/evil.apk' }],
      }),
    ).toBeNull();
    expect(
      parseStoredAppRelease({
        ...parsed,
        assets: [{ ...parsed.assets[0], sha256: '' }],
      }),
    ).toBeNull();
    expect(parseStoredAppRelease({ ...parsed, version: '999.0.0' })).toBeNull();
  });
});

describe('selectAppUpdateAsset', () => {
  const assets = parseLatestAppRelease(RELEASE)!.assets;

  it('picks the APK matching the device ABI first', () => {
    expect(selectAppUpdateAsset(assets, '0.7.0', ['arm64-v8a', 'armeabi-v7a'])?.name).toBe(
      'master-reader-0.7.0-arm64-v8a.apk',
    );
    expect(selectAppUpdateAsset(assets, '0.7.0', ['armeabi-v7a', 'armeabi'])?.name).toBe(
      'master-reader-0.7.0-armeabi-v7a.apk',
    );
  });

  it('falls back to the universal APK when no ABI matches', () => {
    expect(selectAppUpdateAsset(assets, '0.7.0', ['mips'])?.name).toBe('master-reader-0.7.0.apk');
    expect(selectAppUpdateAsset(assets, '0.7.0', [])?.name).toBe('master-reader-0.7.0.apk');
  });

  it('does not pick an APK for a different ABI when no universal exists', () => {
    const abiOnly = assets.filter((asset) => asset.name.includes('-arm64-v8a'));
    expect(selectAppUpdateAsset(abiOnly, '0.7.0', ['x86_64'])).toBeNull();
  });

  it('returns null when there is no usable APK asset', () => {
    expect(selectAppUpdateAsset([], '0.7.0', ['arm64-v8a'])).toBeNull();
    expect(
      selectAppUpdateAsset(
        [{ name: 'notes.txt', url: downloadUrl('notes.txt'), size: 10, sha256: '' }],
        '0.7.0',
        ['arm64-v8a'],
      ),
    ).toBeNull();
    expect(
      selectAppUpdateAsset(
        [
          {
            name: 'master-reader-0.7.0-arm64-v8a.apk',
            url: downloadUrl('master-reader-0.7.0-arm64-v8a.apk'),
            size: 10,
            sha256: '',
          },
        ],
        '0.7.0',
        ['arm64-v8a'],
      ),
    ).toBeNull();
  });

  it('falls back to any unclassified APK if the release uses a different filename pattern', () => {
    expect(
      selectAppUpdateAsset(
        [
          {
            name: 'custom-app.apk',
            url: downloadUrl('custom-app.apk'),
            size: 10,
            sha256: 'e'.repeat(64),
          },
          { name: 'checksums.txt', url: downloadUrl('checksums.txt'), size: 2, sha256: '' },
        ],
        '0.7.0',
        ['arm64-v8a'],
      )?.name,
    ).toBe('custom-app.apk');
  });
});

describe('updateAssetFilename', () => {
  it('keeps a safe APK filename', () => {
    expect(updateAssetFilename('master-reader-0.7.0-arm64-v8a.apk')).toBe(
      'master-reader-0.7.0-arm64-v8a.apk',
    );
    expect(updateAssetFilename('../evil name')).toBe('_evil_name.apk');
    expect(updateAssetFilename('update')).toBe('update.apk');
  });
});

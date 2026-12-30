import { z } from 'zod';

export type AppUpdateAsset = {
  name: string;
  url: string;
  size: number;
  /** Lowercase SHA-256 hex digest; empty for non-APK files. */
  sha256: string;
};

export type AppUpdateRelease = {
  version: string;
  tag: string;
  name: string | null;
  notes: string | null;
  publishedAt: string | null;
  htmlUrl: string;
  assets: AppUpdateAsset[];
};

export type AvailableAppUpdate = AppUpdateRelease & {
  asset: AppUpdateAsset;
};

const RELEASE_REPO_PATH = '/DegenDev-Prime/master-reader/releases';
const RELEASE_TAG_PREFIX = `${RELEASE_REPO_PATH}/tag/`;
const RELEASE_DOWNLOAD_PREFIX = `${RELEASE_REPO_PATH}/download/`;

function isAllowedGitHubUrl(value: string, pathPrefix: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      url.hostname === 'github.com' &&
      url.port === '' &&
      url.username === '' &&
      url.password === '' &&
      url.pathname.startsWith(pathPrefix)
    );
  } catch {
    return false;
  }
}

export function isAllowedAppUpdateAssetUrl(value: string): boolean {
  return isAllowedGitHubUrl(value, RELEASE_DOWNLOAD_PREFIX);
}

function parseSha256Digest(value: string | null | undefined): string | null {
  const match = /^sha256:([0-9a-f]{64})$/i.exec(value ?? '');
  return match ? match[1].toLowerCase() : null;
}

const releaseSchema = z.looseObject({
  tag_name: z.string().min(1),
  name: z.string().nullish(),
  body: z.string().nullish(),
  published_at: z.string().nullish(),
  html_url: z.string().min(1),
  draft: z.boolean().optional(),
  prerelease: z.boolean().optional(),
  assets: z.array(
    z.looseObject({
      name: z.string().min(1),
      browser_download_url: z.string().min(1),
      size: z.number().int().positive(),
      digest: z.string().nullish(),
    }),
  ),
});

const storedAssetSchema = z.object({
  name: z.string().min(1),
  url: z.string().min(1),
  size: z.number().int().positive(),
  sha256: z.string(),
});

const storedReleaseSchema = z.object({
  version: z.string().min(1),
  tag: z.string().min(1),
  name: z.string().nullish(),
  notes: z.string().nullish(),
  publishedAt: z.string().nullish(),
  htmlUrl: z.string().min(1),
  assets: z.array(storedAssetSchema),
});

/** Strips a leading `v` and returns the numeric version prefix, or null. */
export function normalizeAppVersion(value: string): string | null {
  const match = /^v?(\d+(?:\.\d+)*)/i.exec(value.trim());
  return match ? match[1] : null;
}

export function compareAppVersions(a: string, b: string): number | null {
  const aParts = normalizeAppVersion(a)?.split('.').map(Number);
  const bParts = normalizeAppVersion(b)?.split('.').map(Number);
  if (!aParts || !bParts) return null;
  const length = Math.max(aParts.length, bParts.length);
  for (let index = 0; index < length; index += 1) {
    const aPart = aParts[index] ?? 0;
    const bPart = bParts[index] ?? 0;
    if (aPart !== bPart) return aPart - bPart;
  }
  return 0;
}

export function isNewerAppVersion(latest: string, current: string): boolean {
  const diff = compareAppVersions(latest, current);
  return diff !== null && diff > 0;
}

/** Validates the GitHub release payload. Drafts and prereleases are ignored. */
export function parseLatestAppRelease(payload: unknown): AppUpdateRelease | null {
  const parsed = releaseSchema.safeParse(payload);
  if (!parsed.success) return null;
  const release = parsed.data;
  if (release.draft || release.prerelease) return null;
  const version = normalizeAppVersion(release.tag_name);
  if (!version) return null;
  if (!isAllowedGitHubUrl(release.html_url, RELEASE_TAG_PREFIX)) return null;

  const assets: AppUpdateAsset[] = [];
  for (const asset of release.assets) {
    if (!isAllowedAppUpdateAssetUrl(asset.browser_download_url)) continue;
    assets.push({
      name: asset.name,
      url: asset.browser_download_url,
      size: asset.size,
      sha256: parseSha256Digest(asset.digest) ?? '',
    });
  }

  return {
    version,
    tag: release.tag_name,
    name: release.name ?? null,
    notes: release.body ?? null,
    publishedAt: release.published_at ?? null,
    htmlUrl: release.html_url,
    assets,
  };
}

/** Re-validates a release loaded from the settings cache or a backup. */
export function parseStoredAppRelease(value: unknown): AppUpdateRelease | null {
  const parsed = storedReleaseSchema.safeParse(value);
  if (!parsed.success) return null;
  const release = parsed.data;
  const version = normalizeAppVersion(release.tag);
  if (!version || version !== release.version) return null;
  if (!isAllowedGitHubUrl(release.htmlUrl, RELEASE_TAG_PREFIX)) return null;

  const assets: AppUpdateAsset[] = [];
  for (const asset of release.assets) {
    if (!isAllowedAppUpdateAssetUrl(asset.url)) return null;
    const hasValidDigest = /^[0-9a-f]{64}$/.test(asset.sha256);
    if (asset.name.toLowerCase().endsWith('.apk') && !hasValidDigest) return null;
    assets.push({
      name: asset.name,
      url: asset.url,
      size: asset.size,
      sha256: hasValidDigest ? asset.sha256 : '',
    });
  }

  return {
    version,
    tag: release.tag,
    name: release.name ?? null,
    notes: release.notes ?? null,
    publishedAt: release.publishedAt ?? null,
    htmlUrl: release.htmlUrl,
    assets,
  };
}

const KNOWN_ABIS = ['arm64-v8a', 'armeabi-v7a', 'armeabi', 'x86_64', 'x86'];

function isApk(asset: AppUpdateAsset): boolean {
  return asset.name.toLowerCase().endsWith('.apk');
}

function hasValidSha256(asset: AppUpdateAsset): boolean {
  return /^[0-9a-f]{64}$/.test(asset.sha256);
}

function assetAbi(asset: AppUpdateAsset): string | null {
  const lower = asset.name.toLowerCase();
  for (const abi of KNOWN_ABIS) {
    if (lower.endsWith(`-${abi}.apk`) || lower.includes(`-${abi}-`)) return abi;
  }
  return null;
}

/**
 * Picks the APK built for this device's ABI. Falls back to the universal APK,
 * then an unclassified APK, but never to a different ABI's build.
 */
export function selectAppUpdateAsset(
  assets: readonly AppUpdateAsset[],
  version: string,
  abis: readonly string[],
): AppUpdateAsset | null {
  const apks = assets.filter((asset) => isApk(asset) && hasValidSha256(asset));
  if (apks.length === 0) return null;

  for (const abi of abis.map((value) => value.toLowerCase())) {
    const match = apks.find((asset) => assetAbi(asset) === abi);
    if (match) return match;
  }

  const normalizedVersion = normalizeAppVersion(version) ?? version;
  const universalName = `master-reader-${normalizedVersion}.apk`.toLowerCase();
  const universal = apks.find((asset) => asset.name.toLowerCase() === universalName);
  if (universal) return universal;

  return apks.find((asset) => assetAbi(asset) === null) ?? null;
}

/** Keeps a downloaded update APK in a safe cache filename. */
export function updateAssetFilename(name: string): string {
  const sanitized = name
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 120);
  return sanitized.toLowerCase().endsWith('.apk') ? sanitized : `${sanitized || 'update'}.apk`;
}

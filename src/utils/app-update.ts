import { z } from 'zod';

export type AppUpdateAsset = {
  name: string;
  url: string;
  size: number;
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
      size: z.number().nonnegative(),
    }),
  ),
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

  return {
    version,
    tag: release.tag_name,
    name: release.name ?? null,
    notes: release.body ?? null,
    publishedAt: release.published_at ?? null,
    htmlUrl: release.html_url,
    assets: release.assets.map((asset) => ({
      name: asset.name,
      url: asset.browser_download_url,
      size: asset.size,
    })),
  };
}

const KNOWN_ABIS = ['arm64-v8a', 'armeabi-v7a', 'armeabi', 'x86_64', 'x86'];

function isApk(asset: AppUpdateAsset): boolean {
  return asset.name.toLowerCase().endsWith('.apk');
}

/**
 * Picks the APK built for this device's ABI. Falls back to the universal APK,
 * then any other APK asset, so an unexpected naming change cannot hide an
 * update.
 */
export function selectAppUpdateAsset(
  assets: readonly AppUpdateAsset[],
  version: string,
  abis: readonly string[],
): AppUpdateAsset | null {
  const apks = assets.filter(isApk);
  if (apks.length === 0) return null;

  for (const abi of abis.map((value) => value.toLowerCase())) {
    const match = apks.find((asset) => asset.name.toLowerCase().endsWith(`-${abi}.apk`));
    if (match) return match;
  }

  const normalizedVersion = normalizeAppVersion(version) ?? version;
  const universalName = `master-reader-${normalizedVersion}.apk`.toLowerCase();
  const universal = apks.find((asset) => asset.name.toLowerCase() === universalName);
  if (universal) return universal;

  const generic = apks.find(
    (asset) => !KNOWN_ABIS.some((abi) => asset.name.toLowerCase().endsWith(`-${abi}.apk`)),
  );
  return generic ?? apks[0] ?? null;
}

/** Keeps a downloaded update APK in a safe cache filename. */
export function updateAssetFilename(name: string): string {
  const sanitized = name
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 120);
  return sanitized.toLowerCase().endsWith('.apk') ? sanitized : `${sanitized || 'update'}.apk`;
}

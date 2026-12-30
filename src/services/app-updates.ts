import Constants from 'expo-constants';

import {
  parseLatestAppRelease,
  selectAppUpdateAsset,
  type AppUpdateRelease,
  type AvailableAppUpdate,
} from '@/utils/app-update';

import { getAppUpdaterModule } from './app-updater-native';

export const APP_UPDATE_REPO = 'DegenDev-Prime/master-reader';
export const APP_UPDATE_API_URL = `https://api.github.com/repos/${APP_UPDATE_REPO}/releases/latest`;
export const APP_UPDATE_CHECK_TIMEOUT_MS = 15_000;

export function currentAppVersion(): string {
  return Constants.expoConfig?.version ?? '0.0.0';
}

export function getDeviceAbis(): string[] {
  return getAppUpdaterModule()?.getSupportedAbis() ?? [];
}

export function selectAppUpdateForDevice(release: AppUpdateRelease): AvailableAppUpdate | null {
  const asset = selectAppUpdateAsset(release.assets, release.version, getDeviceAbis());
  return asset ? { ...release, asset } : null;
}

export async function fetchLatestAppUpdate(): Promise<AppUpdateRelease> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), APP_UPDATE_CHECK_TIMEOUT_MS);
  try {
    const response = await fetch(APP_UPDATE_API_URL, {
      headers: {
        accept: 'application/vnd.github+json',
        'user-agent': `MasterReader/${currentAppVersion()}`,
      },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`GitHub returned ${response.status}.`);
    }
    const release = parseLatestAppRelease(await response.json());
    if (!release) {
      throw new Error('The latest release payload was invalid.');
    }
    return release;
  } finally {
    clearTimeout(timeout);
  }
}

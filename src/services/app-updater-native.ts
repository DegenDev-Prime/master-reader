import { requireNativeModule } from 'expo-modules-core';

export type AppUpdaterNativeModule = {
  getSupportedAbis(): string[];
  canRequestPackageInstalls(): boolean;
  openInstallSettings(): boolean;
  installApk(contentUri: string, sha256: string): Promise<void>;
};

let cached: AppUpdaterNativeModule | null | undefined;

/** Returns null when the native module is not linked (e.g. Expo Go). */
export function getAppUpdaterModule(): AppUpdaterNativeModule | null {
  if (cached !== undefined) return cached;
  try {
    cached = requireNativeModule<AppUpdaterNativeModule>('AppUpdater');
  } catch {
    cached = null;
  }
  return cached;
}

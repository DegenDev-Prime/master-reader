import { requireOptionalNativeModule } from 'expo-modules-core';

export type VolumeKeyEvent = { direction: 'up' | 'down' };

export type VolumeKeysNativeModule = {
  setEnabled(value: boolean): void;
  isEnabled(): boolean;
  addListener(event: 'onVolumeKey', listener: (event: VolumeKeyEvent) => void): { remove(): void };
};

let cached: VolumeKeysNativeModule | null | undefined;

/**
 * Typed access to the volume-keys native module. Returns null when the module
 * is not linked (Expo Go, or a build predating the module) so callers can no-op
 * instead of crashing. When null, the `navigateWithVolumeRocker` setting has no
 * effect on device; wiring the module requires a fresh `expo prebuild`.
 */
export function getVolumeKeysModule(): VolumeKeysNativeModule | null {
  if (cached !== undefined) return cached;
  cached = requireOptionalNativeModule<VolumeKeysNativeModule>('VolumeKeys');
  return cached;
}

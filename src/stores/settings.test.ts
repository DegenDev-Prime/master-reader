import { beforeEach, describe, expect, it, vi } from 'vitest';

import { defaultSettings } from '@/services/settings';

import { useSettingsStore } from './settings';

const m = vi.hoisted(() => {
  const store = new Map<string, unknown>();
  return {
    store,
    getAll: vi.fn(async () => Object.fromEntries(store)),
    set: vi.fn(async (key: string, value: unknown) => {
      store.set(key, value);
    }),
    setMany: vi.fn(async (values: Record<string, unknown>) => {
      for (const [key, value] of Object.entries(values)) store.set(key, value);
    }),
    remove: vi.fn(async (key: string) => {
      store.delete(key);
    }),
  };
});

vi.mock('@/db/repositories', () => ({
  settingsRepository: {
    getAll: m.getAll,
    set: m.set,
    setMany: m.setMany,
    remove: m.remove,
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  m.store.clear();
  useSettingsStore.setState({ settings: defaultSettings, isHydrated: false });
});

describe('settings store', () => {
  it('hydrates stored settings and ignores invalid values', async () => {
    m.store.set('theme', 'dark');
    m.store.set('offlineMode', 'yes');
    m.store.set('chapterSortPreferences', null);

    await useSettingsStore.getState().hydrate();

    const state = useSettingsStore.getState();
    expect(state.isHydrated).toBe(true);
    expect(state.settings.theme).toBe('dark');
    expect(state.settings.offlineMode).toBe(false);
    expect(state.settings.chapterSortPreferences).toEqual({});
  });

  it('reset clears app-update cache keys and restores defaults', async () => {
    m.store.set('app_update_last_checked_at', 1234);
    m.store.set('app_update_cached_release', { version: '0.7.0' });
    m.store.set('theme', 'dark');
    useSettingsStore.setState({
      settings: { ...defaultSettings, theme: 'dark', offlineMode: true },
      isHydrated: true,
    });

    await useSettingsStore.getState().reset();

    expect(m.remove).toHaveBeenCalledWith('app_update_last_checked_at');
    expect(m.remove).toHaveBeenCalledWith('app_update_cached_release');
    expect(m.store.has('app_update_last_checked_at')).toBe(false);
    expect(m.store.has('app_update_cached_release')).toBe(false);
    expect(m.store.get('theme')).toBe(defaultSettings.theme);
    const state = useSettingsStore.getState();
    expect(state.settings).toEqual(defaultSettings);
    expect(state.settings.offlineMode).toBe(false);
  });

  it('persists a changed setting', async () => {
    await useSettingsStore.getState().setSetting('offlineMode', true);

    expect(m.set).toHaveBeenCalledWith('offlineMode', true);
    expect(useSettingsStore.getState().settings.offlineMode).toBe(true);
  });
});

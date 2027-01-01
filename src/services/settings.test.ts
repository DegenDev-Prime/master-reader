import { describe, expect, it } from 'vitest';

import { defaultSettings, mergeSettings, pickAppSettings } from './settings';

describe('mergeSettings', () => {
  it('returns defaults for empty input', () => {
    expect(mergeSettings(null)).toEqual(defaultSettings);
    expect(mergeSettings({})).toEqual(defaultSettings);
  });

  it('overrides known scalar keys', () => {
    const merged = mergeSettings({ theme: 'amoled', offlineMode: true });
    expect(merged.theme).toBe('amoled');
    expect(merged.offlineMode).toBe(true);
  });

  it('deep-merges nested groups without dropping defaults', () => {
    const merged = mergeSettings({ reader: { fontSize: 24 } });
    expect(merged.reader.fontSize).toBe(24);
    expect(merged.reader.fontFamily).toBe(defaultSettings.reader.fontFamily);
    expect(merged.reader.textAlign).toBe(defaultSettings.reader.textAlign);
  });

  it('ignores unknown keys', () => {
    const merged = mergeSettings({ notARealSetting: 1 });
    expect('notARealSetting' in merged).toBe(false);
  });

  it('keeps valid per-story chapter sort preferences and drops invalid ones', () => {
    const merged = mergeSettings({
      chapterSortPreferences: {
        'pawchive:patreon:123': { mode: 'series', direction: 'desc' },
        'novelfire:shadow-slave': { mode: 'bogus' },
      },
    });
    expect(merged.chapterSortPreferences).toEqual({
      'pawchive:patreon:123': { mode: 'series', direction: 'desc' },
    });
  });

  it('does not mutate the shared defaults', () => {
    mergeSettings({ reader: { fontSize: 24 } });
    expect(defaultSettings.reader.fontSize).toBe(18);
  });

  it('merges the new reader polish settings and validates their values', () => {
    const merged = mergeSettings({
      reader: { autoScroll: true, autoScrollSpeed: 7, continuousReading: false, theme: 'eink' },
    });
    expect(merged.reader.autoScroll).toBe(true);
    expect(merged.reader.autoScrollSpeed).toBe(7);
    expect(merged.reader.continuousReading).toBe(false);
    expect(merged.reader.theme).toBe('eink');
  });

  it('drops invalid reader polish values and keeps defaults', () => {
    const merged = mergeSettings({
      reader: {
        autoScroll: 'yes',
        autoScrollSpeed: 99,
        continuousReading: null,
        theme: 'neon',
      },
    });
    expect(merged.reader.autoScroll).toBe(defaultSettings.reader.autoScroll);
    expect(merged.reader.autoScrollSpeed).toBe(defaultSettings.reader.autoScrollSpeed);
    expect(merged.reader.continuousReading).toBe(defaultSettings.reader.continuousReading);
    expect(merged.reader.theme).toBe(defaultSettings.reader.theme);
  });

  it('restores a legacy reader group without losing the new settings', () => {
    const merged = mergeSettings({ reader: { fontSize: 20 } });
    expect(merged.reader.autoScroll).toBe(defaultSettings.reader.autoScroll);
    expect(merged.reader.autoScrollSpeed).toBe(defaultSettings.reader.autoScrollSpeed);
    expect(merged.reader.continuousReading).toBe(defaultSettings.reader.continuousReading);
    expect(merged.reader.reducePageAnimation).toBe(defaultSettings.reader.reducePageAnimation);
  });

  it('keeps defaults when stored values have the wrong type', () => {
    const merged = mergeSettings({
      offlineMode: 'yes',
      chapterSortPreferences: null,
      opdsCatalogs: 'https://example.com',
      reader: { fontSize: 'huge', theme: 'neon', autoScrollSpeed: 'fast' },
      backup: { levels: ['meta', 'bogus'] },
    });
    expect(merged.offlineMode).toBe(defaultSettings.offlineMode);
    expect(merged.chapterSortPreferences).toEqual({});
    expect(merged.opdsCatalogs).toEqual([]);
    expect(merged.reader.fontSize).toBe(defaultSettings.reader.fontSize);
    expect(merged.reader.theme).toBe(defaultSettings.reader.theme);
    expect(merged.reader.autoScrollSpeed).toBe(defaultSettings.reader.autoScrollSpeed);
    expect(merged.backup.levels).toEqual(defaultSettings.backup.levels);
  });

  it('keeps valid OPDS catalog URLs and drops non-strings and non-URLs', () => {
    const merged = mergeSettings({
      opdsCatalogs: [
        'https://a.example/opds',
        42,
        null,
        'https://b.example/opds',
        'not a url',
        'ftp://c.example/opds',
      ],
    });
    expect(merged.opdsCatalogs).toEqual(['https://a.example/opds', 'https://b.example/opds']);
  });

  it('drops cached updater state and unknown keys from backups', () => {
    expect(
      pickAppSettings({
        theme: 'dark',
        app_update_cached_release: { version: '999.0.0' },
        app_update_last_checked_at: 1,
        __proto__: { polluted: true },
      }),
    ).toEqual({ theme: 'dark' });
  });
});

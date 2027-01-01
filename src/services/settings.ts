import { z } from 'zod';

import type { ThemePreference } from '@/theme/palettes';
import { normalizeChapterSortPreference, type ChapterSortPreference } from '@/utils/chapter-order';

export type ReaderFontFamily = 'system' | 'serif' | 'opendyslexic';
export type ReaderThemeName = 'light' | 'sepia' | 'dark' | 'black' | 'eink';
export type ReaderPagination = 'horizontal' | 'vertical';

/**
 * Backup scopes. `meta` is a fast metadata snapshot; `stories` and `downloads`
 * add page content (heavier); `history` captures reading history only.
 */
export type BackupLevel = 'meta' | 'stories' | 'history' | 'downloads';

export type NarrationEngineId = 'system' | 'piper' | 'kokoro';

export type NarrationSettings = {
  engine: NarrationEngineId;
  voiceId: string | null;
  /** Playback rate multiplier. */
  speed: number;
  /** Seconds to skip forward/back. */
  skipSeconds: number;
  /** Seconds to rewind on resume. */
  autoRewindSeconds: number;
  /** Default sleep timer length in minutes. */
  sleepMinutes: number;
};

export type ReaderSettings = {
  fontFamily: ReaderFontFamily;
  fontSize: number;
  lineHeight: number;
  marginHorizontal: number;
  textAlign: 'left' | 'justify';
  theme: ReaderThemeName;
  pagination: ReaderPagination;
  /** E-ink support: no page-turn motion when enabled. */
  reducePageAnimation: boolean;
  /** Timed continuous scrolling while the reader is untouched. */
  autoScroll: boolean;
  /** 1 (slowest) to 10 (fastest). */
  autoScrollSpeed: number;
  /** Advance to the next chapter at the bottom instead of stopping. */
  continuousReading: boolean;
};

export type LibraryView = 'grid' | 'list';

export type BackupSettings = {
  /** SAF directory URI chosen by the user, or null when unset. */
  folderUri: string | null;
  autoBackup: boolean;
  intervalHours: number;
  keepCount: number;
  /** Which data scopes to include when creating a backup. */
  levels: BackupLevel[];
  /** unix seconds */
  lastBackupAt: number | null;
};

export type AppSettings = {
  theme: ThemePreference;
  ageConfirmed: boolean;
  offlineMode: boolean;
  cacheLists: boolean;
  checkForLibraryUpdates: boolean;
  checkForAppUpdates: boolean;
  defaultLanguage: string;
  /** Provider shown in Browse; matches a registered source id. */
  activeSourceId: string;
  forceNormalList: boolean;
  alternatePagination: boolean;
  onlyShowStoriesInFeed: boolean;
  navigateWithVolumeRocker: boolean;
  enableImmersiveReading: boolean;
  /** Grid vs list presentation of the Library shelf. */
  defaultLibraryView: LibraryView;
  /** Per-story chapter sort choices, keyed by `sourceId:novelId`. */
  chapterSortPreferences: Record<string, ChapterSortPreference>;
  /** OPDS catalog feed URLs the user added on the Import screen. */
  opdsCatalogs: string[];
  reader: ReaderSettings;
  narration: NarrationSettings;
  backup: BackupSettings;
};

export const defaultReaderSettings: ReaderSettings = {
  fontFamily: 'system',
  fontSize: 18,
  lineHeight: 1.6,
  marginHorizontal: 20,
  textAlign: 'left',
  theme: 'light',
  pagination: 'horizontal',
  reducePageAnimation: false,
  autoScroll: false,
  autoScrollSpeed: 5,
  continuousReading: true,
};

export const defaultNarrationSettings: NarrationSettings = {
  engine: 'system',
  voiceId: null,
  speed: 1,
  skipSeconds: 15,
  autoRewindSeconds: 5,
  sleepMinutes: 30,
};

export const defaultBackupSettings: BackupSettings = {
  folderUri: null,
  autoBackup: false,
  intervalHours: 24,
  keepCount: 5,
  levels: ['meta', 'history'],
  lastBackupAt: null,
};

export const defaultSettings: AppSettings = {
  theme: 'system',
  ageConfirmed: false,
  offlineMode: false,
  cacheLists: true,
  checkForLibraryUpdates: true,
  checkForAppUpdates: true,
  defaultLanguage: 'en',
  activeSourceId: 'literotica',
  forceNormalList: false,
  alternatePagination: false,
  onlyShowStoriesInFeed: false,
  navigateWithVolumeRocker: false,
  enableImmersiveReading: true,
  defaultLibraryView: 'list',
  chapterSortPreferences: {},
  opdsCatalogs: [],
  reader: defaultReaderSettings,
  narration: defaultNarrationSettings,
  backup: defaultBackupSettings,
};

const readerPatchSchema = z
  .object({
    fontFamily: z.enum(['system', 'serif', 'opendyslexic']),
    fontSize: z.number().finite(),
    lineHeight: z.number().finite(),
    marginHorizontal: z.number().finite(),
    textAlign: z.enum(['left', 'justify']),
    theme: z.enum(['light', 'sepia', 'dark', 'black', 'eink']),
    pagination: z.enum(['horizontal', 'vertical']),
    reducePageAnimation: z.boolean(),
    autoScroll: z.boolean(),
    autoScrollSpeed: z.number().int().min(1).max(10),
    continuousReading: z.boolean(),
  })
  .partial();

const narrationPatchSchema = z
  .object({
    engine: z.enum(['system', 'piper', 'kokoro']),
    voiceId: z.string().nullable(),
    speed: z.number().finite(),
    skipSeconds: z.number().finite(),
    autoRewindSeconds: z.number().finite(),
    sleepMinutes: z.number().finite(),
  })
  .partial();

const backupPatchSchema = z
  .object({
    folderUri: z.string().nullable(),
    autoBackup: z.boolean(),
    intervalHours: z.number().finite(),
    keepCount: z.number().finite(),
    levels: z.array(z.enum(['meta', 'stories', 'history', 'downloads'])),
    lastBackupAt: z.number().finite().nullable(),
  })
  .partial();

type ScalarKey = Exclude<
  keyof AppSettings,
  'reader' | 'narration' | 'backup' | 'chapterSortPreferences' | 'opdsCatalogs'
>;

const scalarValidators: Record<ScalarKey, z.ZodType> = {
  theme: z.enum(['light', 'dark', 'amoled', 'system']),
  ageConfirmed: z.boolean(),
  offlineMode: z.boolean(),
  cacheLists: z.boolean(),
  checkForLibraryUpdates: z.boolean(),
  checkForAppUpdates: z.boolean(),
  defaultLanguage: z.string(),
  activeSourceId: z.string(),
  forceNormalList: z.boolean(),
  alternatePagination: z.boolean(),
  onlyShowStoriesInFeed: z.boolean(),
  navigateWithVolumeRocker: z.boolean(),
  enableImmersiveReading: z.boolean(),
  defaultLibraryView: z.enum(['grid', 'list']),
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function definedEntries<T extends Record<string, unknown>>(value: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined),
  ) as Partial<T>;
}

/**
 * Merges persisted key/value settings over the defaults, one level deep for the
 * nested `reader`, `narration` and `backup` groups. Unknown keys and invalid
 * values are ignored so corrupt or restored data cannot break the app.
 */
export function mergeSettings(stored: Record<string, unknown> | null | undefined): AppSettings {
  const result: AppSettings = {
    ...defaultSettings,
    chapterSortPreferences: {},
    opdsCatalogs: [],
    reader: { ...defaultReaderSettings },
    narration: { ...defaultNarrationSettings },
    backup: { ...defaultBackupSettings },
  };

  if (!stored) return result;

  for (const key of Object.keys(defaultSettings) as (keyof AppSettings)[]) {
    if (!Object.prototype.hasOwnProperty.call(stored, key)) continue;
    const value = stored[key];
    if (value === undefined) continue;

    if (key === 'reader') {
      const parsed = readerPatchSchema.safeParse(value);
      if (parsed.success) {
        result.reader = { ...result.reader, ...definedEntries(parsed.data) };
      }
    } else if (key === 'backup') {
      const parsed = backupPatchSchema.safeParse(value);
      if (parsed.success) {
        result.backup = { ...result.backup, ...definedEntries(parsed.data) };
      }
    } else if (key === 'narration') {
      const parsed = narrationPatchSchema.safeParse(value);
      if (parsed.success) {
        result.narration = { ...result.narration, ...definedEntries(parsed.data) };
      }
    } else if (key === 'chapterSortPreferences') {
      result.chapterSortPreferences = {};
      if (isRecord(value)) {
        for (const [storyKey, raw] of Object.entries(value)) {
          const pref = normalizeChapterSortPreference(raw);
          if (pref) result.chapterSortPreferences[storyKey] = pref;
        }
      }
    } else if (key === 'opdsCatalogs') {
      if (Array.isArray(value)) {
        result.opdsCatalogs = value.filter(
          (item): item is string => typeof item === 'string' && /^https?:\/\/.+/i.test(item),
        );
      }
    } else {
      const validator = scalarValidators[key as ScalarKey];
      const parsed = validator?.safeParse(value);
      if (parsed?.success) {
        (result as unknown as Record<string, unknown>)[key] = parsed.data;
      }
    }
  }

  return result;
}

/** Keeps only real app settings, excluding cached updater state and unknown keys. */
export function pickAppSettings(stored: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const key of Object.keys(defaultSettings)) {
    if (Object.prototype.hasOwnProperty.call(stored, key)) result[key] = stored[key];
  }
  return result;
}

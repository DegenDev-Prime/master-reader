import { chapterDisplayTitle } from '@/sources/content/chapter-title';

export type ChapterSortMode = 'provider' | 'alphabetical' | 'release-date' | 'series';
export type ChapterSortDirection = 'asc' | 'desc';

export type ChapterSortPreference = {
  mode: ChapterSortMode;
  direction: ChapterSortDirection;
};

export const DEFAULT_CHAPTER_SORT: ChapterSortPreference = {
  mode: 'provider',
  direction: 'asc',
};

export type ChapterOrderItem = {
  id: string;
  position: number;
  title: string;
  number?: number | null;
  volume?: string | null;
  volumeIndex?: number | null;
  releasedAt?: number | null;
};

export type ChapterSeriesGroup<T extends ChapterOrderItem = ChapterOrderItem> = {
  key: string;
  /** Display title of the series, or null for chapters without one. */
  title: string | null;
  chapters: T[];
};

const SORT_MODES: readonly ChapterSortMode[] = [
  'provider',
  'alphabetical',
  'release-date',
  'series',
];

/** Validates a persisted preference, returning null for old or unknown values. */
export function normalizeChapterSortPreference(value: unknown): ChapterSortPreference | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (typeof record.mode !== 'string' || !SORT_MODES.includes(record.mode as ChapterSortMode)) {
    return null;
  }
  return {
    mode: record.mode as ChapterSortMode,
    direction: record.direction === 'desc' ? 'desc' : 'asc',
  };
}

export function chapterSortKey(sourceId: string, novelId: string): string {
  return `${sourceId}:${novelId}`;
}

function directionSign(direction: ChapterSortDirection): number {
  return direction === 'desc' ? -1 : 1;
}

function compareProvider(
  a: ChapterOrderItem,
  b: ChapterOrderItem,
  direction: ChapterSortDirection,
) {
  return (a.position - b.position) * directionSign(direction);
}

function compareAlphabetical(
  a: ChapterOrderItem,
  b: ChapterOrderItem,
  direction: ChapterSortDirection,
) {
  const aTitle = chapterDisplayTitle(a.title);
  const bTitle = chapterDisplayTitle(b.title);
  const diff = aTitle.localeCompare(bTitle, undefined, {
    numeric: true,
    sensitivity: 'base',
  });
  if (diff !== 0) return diff * directionSign(direction);
  return a.position - b.position;
}

function compareReleaseDate(
  a: ChapterOrderItem,
  b: ChapterOrderItem,
  direction: ChapterSortDirection,
) {
  const aDate = a.releasedAt ?? null;
  const bDate = b.releasedAt ?? null;
  if (aDate === null && bDate === null) return a.position - b.position;
  if (aDate === null) return 1;
  if (bDate === null) return -1;
  if (aDate !== bDate) return (aDate - bDate) * directionSign(direction);
  return a.position - b.position;
}

function positiveNumber(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * Lexicographic order: volume index, then chapter number, then release date,
 * then provider position. Numbered chapters always precede unnumbered posts
 * so mixed feeds stay transitive (pairwise key switching can cycle).
 */
function compareSeriesChronology(
  a: ChapterOrderItem,
  b: ChapterOrderItem,
  direction: ChapterSortDirection,
) {
  const sign = directionSign(direction);

  const aVolumeIndex = a.volumeIndex ?? null;
  const bVolumeIndex = b.volumeIndex ?? null;
  if (aVolumeIndex === null && bVolumeIndex !== null) return 1;
  if (aVolumeIndex !== null && bVolumeIndex === null) return -1;
  if (aVolumeIndex !== null && bVolumeIndex !== null && aVolumeIndex !== bVolumeIndex) {
    return (aVolumeIndex - bVolumeIndex) * sign;
  }

  const aNumber = positiveNumber(a.number);
  const bNumber = positiveNumber(b.number);
  if (aNumber === null && bNumber !== null) return 1;
  if (aNumber !== null && bNumber === null) return -1;
  if (aNumber !== null && bNumber !== null && aNumber !== bNumber) {
    return (aNumber - bNumber) * sign;
  }

  const aDate = a.releasedAt ?? null;
  const bDate = b.releasedAt ?? null;
  if (aDate === null && bDate !== null) return 1;
  if (aDate !== null && bDate === null) return -1;
  if (aDate !== null && bDate !== null && aDate !== bDate) {
    return (aDate - bDate) * sign;
  }

  return a.position - b.position;
}

function seriesIdentity(chapter: ChapterOrderItem): { key: string; title: string | null } {
  const title = chapter.volume?.replace(/\s+/g, ' ').trim() ?? '';
  if (!title) return { key: '__ungrouped__', title: null };
  return { key: `series:${title.toLowerCase()}`, title };
}

/** Groups chapters by their series and orders each series chronologically. */
export function groupChaptersBySeries<T extends ChapterOrderItem>(
  chapters: readonly T[],
  direction: ChapterSortDirection = 'asc',
): ChapterSeriesGroup<T>[] {
  const groups = new Map<string, ChapterSeriesGroup<T>>();
  for (const chapter of chapters) {
    const { key, title } = seriesIdentity(chapter);
    const group = groups.get(key) ?? { key, title, chapters: [] };
    if (!group.title && title) group.title = title;
    group.chapters.push(chapter);
    groups.set(key, group);
  }

  for (const group of groups.values()) {
    group.chapters.sort((a, b) => compareSeriesChronology(a, b, direction));
  }

  const named = [...groups.values()]
    .filter((group) => group.title !== null)
    .sort((a, b) => {
      const diff = (a.title ?? '').localeCompare(b.title ?? '', undefined, {
        numeric: true,
        sensitivity: 'base',
      });
      return diff * directionSign(direction);
    });
  const ungrouped = groups.get('__ungrouped__');

  return ungrouped ? [...named, ungrouped] : named;
}

/** Orders a chapter list for display; `series` flattens the grouped result. */
export function sortChapters<T extends ChapterOrderItem>(
  chapters: readonly T[],
  preference: ChapterSortPreference = DEFAULT_CHAPTER_SORT,
): T[] {
  if (preference.mode === 'series') {
    return groupChaptersBySeries(chapters, preference.direction).flatMap((group) => group.chapters);
  }

  const list = [...chapters];
  if (preference.mode === 'provider') {
    list.sort((a, b) => compareProvider(a, b, preference.direction));
  } else if (preference.mode === 'alphabetical') {
    list.sort((a, b) => compareAlphabetical(a, b, preference.direction));
  } else {
    list.sort((a, b) => compareReleaseDate(a, b, preference.direction));
  }
  return list;
}

/**
 * Orders chapters using the per-book preference the reader chose on the
 * Chapters screen. Audio navigation and any other sequential consumer use this
 * so next/previous follow the same order the user sees.
 */
export function resolveChapterOrder<T extends ChapterOrderItem>(
  sourceId: string,
  novelId: string,
  chapters: readonly T[],
  preferences: Record<string, ChapterSortPreference> | null | undefined,
): T[] {
  const preference =
    normalizeChapterSortPreference(preferences?.[chapterSortKey(sourceId, novelId)]) ??
    DEFAULT_CHAPTER_SORT;
  return sortChapters(chapters, preference);
}

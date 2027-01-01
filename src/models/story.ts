/**
 * Framework-agnostic domain models. Sources produce these; repositories persist
 * them; UI consumes them. Timestamps are unix seconds.
 */

import type { NovelStatus } from './novel';

export type StoryFlags = {
  isNew?: boolean | null;
  isHot?: boolean | null;
  isWritersPick?: boolean | null;
  isContestWinner?: boolean | null;
  commentsEnabled?: boolean | null;
  ratingEnabled?: boolean | null;
};

export type Story = {
  sourceId: string;
  id: string;
  title: string;
  authorId?: string | null;
  authorName?: string | null;
  description?: string | null;
  categoryId?: string | null;
  categoryName?: string | null;
  lang?: string | null;
  url?: string | null;
  coverUrl?: string | null;
  rating?: number | null;
  votes?: number | null;
  views?: number | null;
  wordCount?: number | null;
  status?: NovelStatus | null;
  flags: StoryFlags;
  /** unix seconds */
  publishedAt?: number | null;
  /** unix seconds */
  fetchedAt?: number | null;
  tags?: string[];
  /** Series membership, when the story belongs to one. */
  seriesId?: string | null;
  seriesTitle?: string | null;
  seriesPosition?: number | null;
  raw?: unknown;
};

export type StoryPage = {
  sourceId: string;
  storyId: string;
  index: number;
  title?: string | null;
  /** Provider chapter id/path for lazy chapter-content loading. */
  id?: string | null;
  content?: string | null;
  wordCount?: number | null;
  volume?: string | null;
  volumeIndex?: number | null;
  /** unix seconds */
  publishedAt?: number | null;
};

export type StorySeriesItem = {
  id: string;
  title: string;
  url?: string | null;
  categoryId?: string | null;
  categoryName?: string | null;
};

export type StorySeries = {
  id: string;
  title: string;
  url?: string | null;
  items: StorySeriesItem[];
};

export const READING_STATUSES = ['reading', 'planned', 'completed', 'on_hold', 'dropped'] as const;

export type ReadingStatus = (typeof READING_STATUSES)[number];

export const DEFAULT_READING_STATUS: ReadingStatus = 'reading';

/** Accepts anything (e.g. a restored backup) and yields a valid status. */
export function coerceReadingStatus(value: unknown): ReadingStatus {
  return READING_STATUSES.includes(value as ReadingStatus)
    ? (value as ReadingStatus)
    : DEFAULT_READING_STATUS;
}

export type LibraryEntry = {
  sourceId: string;
  storyId: string;
  /** unix seconds */
  addedAt: number;
  sortOrder?: number | null;
  lastReadAt?: number | null;
  isUnread: boolean;
  status: ReadingStatus;
};

/** A user-defined shelf (custom collection) shown on the library screen. */
export type LibraryShelf = {
  id: string;
  name: string;
  /** unix seconds */
  createdAt: number;
};

export type ReadingProgress = {
  sourceId: string;
  storyId: string;
  pageIndex: number;
  chapterId?: string | null;
  paragraphIndex?: number | null;
  charOffset?: number | null;
  pageCount?: number | null;
  scrollPct: number;
  readPages?: number[];
  /** unix seconds */
  updatedAt: number;
};

export type HistoryEntry = {
  id: string;
  sourceId: string;
  storyId: string;
  pageIndex: number;
  chapterId?: string | null;
  paragraphIndex?: number | null;
  durationMs?: number | null;
  /** unix seconds */
  readAt: number;
};

export type DownloadStatus = 'queued' | 'downloading' | 'paused' | 'completed' | 'failed';

export type Download = {
  sourceId: string;
  storyId: string;
  status: DownloadStatus;
  totalPages?: number | null;
  downloadedPages: number;
  sizeBytes?: number | null;
  path?: string | null;
  error?: string | null;
  /** unix seconds */
  startedAt?: number | null;
  /** unix seconds */
  completedAt?: number | null;
};

import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { StoryDetails } from '@/sources/types';

import { syncNovel } from './novel-catalog';

const m = vi.hoisted(() => ({
  getSource: vi.fn(),
  progressGet: vi.fn(),
  progressSave: vi.fn(),
  listMetadata: vi.fn(),
  upsertMetadata: vi.fn(),
  markOrphaned: vi.fn(),
  setContent: vi.fn(),
  novelUpsert: vi.fn(),
  markSynced: vi.fn(),
  novelGet: vi.fn(),
  storyUpdatesRecord: vi.fn(),
  listEntries: vi.fn(),
  libraryUpsert: vi.fn(),
  libraryRemove: vi.fn(),
}));

vi.mock('./source-manager', () => ({
  getSource: (...args: unknown[]) => m.getSource(...args),
}));

vi.mock('@/db/repositories/chapters', () => ({
  chapterRepository: {
    listMetadata: (...args: unknown[]) => m.listMetadata(...args),
    upsertMetadata: (...args: unknown[]) => m.upsertMetadata(...args),
    markOrphaned: (...args: unknown[]) => m.markOrphaned(...args),
    setContent: (...args: unknown[]) => m.setContent(...args),
  },
}));

vi.mock('@/db/repositories/library', () => ({
  libraryRepository: {
    listEntries: (...args: unknown[]) => m.listEntries(...args),
    upsert: (...args: unknown[]) => m.libraryUpsert(...args),
    remove: (...args: unknown[]) => m.libraryRemove(...args),
  },
}));

vi.mock('@/db/repositories/novels', () => ({
  novelRepository: {
    upsert: (...args: unknown[]) => m.novelUpsert(...args),
    markSynced: (...args: unknown[]) => m.markSynced(...args),
    get: (...args: unknown[]) => m.novelGet(...args),
  },
}));

vi.mock('@/db/repositories/progress', () => ({
  progressRepository: {
    get: (...args: unknown[]) => m.progressGet(...args),
    save: (...args: unknown[]) => m.progressSave(...args),
  },
}));

vi.mock('@/db/repositories/story-updates', () => ({
  storyUpdatesRepository: {
    record: (...args: unknown[]) => m.storyUpdatesRecord(...args),
  },
}));

vi.mock('@/stores/settings', () => ({
  useSettingsStore: {
    getState: () => ({ settings: { offlineMode: false } }),
  },
}));

const SOURCE_ID = 'pawchive';
const NOVEL_ID = 'patreon:30500811';

function storyDetails(): StoryDetails {
  return {
    sourceId: SOURCE_ID,
    id: NOVEL_ID,
    title: 'Test Creator',
    flags: {},
    pages: [
      { sourceId: SOURCE_ID, storyId: NOVEL_ID, index: 0, id: 'post-b', title: 'B' },
      { sourceId: SOURCE_ID, storyId: NOVEL_ID, index: 1, id: 'post-a', title: 'A' },
      { sourceId: SOURCE_ID, storyId: NOVEL_ID, index: 2, id: 'post-c', title: 'C' },
      { sourceId: SOURCE_ID, storyId: NOVEL_ID, index: 3, id: 'post-d', title: 'D' },
    ],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  m.getSource.mockReturnValue({
    info: { id: SOURCE_ID, baseUrl: 'https://pawchive.pw' },
    getStory: vi.fn(async () => storyDetails()),
  });
  m.progressGet.mockResolvedValue(null);
  m.progressSave.mockResolvedValue(null);
  m.listMetadata.mockResolvedValue([]);
  m.upsertMetadata.mockResolvedValue(undefined);
  m.markOrphaned.mockResolvedValue(undefined);
  m.setContent.mockResolvedValue(undefined);
  m.novelUpsert.mockResolvedValue(undefined);
  m.markSynced.mockResolvedValue(undefined);
  m.novelGet.mockResolvedValue(null);
  m.storyUpdatesRecord.mockResolvedValue(undefined);
  m.listEntries.mockResolvedValue([]);
  m.libraryUpsert.mockResolvedValue(undefined);
  m.libraryRemove.mockResolvedValue(undefined);
});

describe('syncNovel progress migration', () => {
  it('moves the saved cursor to the chapter new position and page count', async () => {
    m.progressGet.mockResolvedValue({
      sourceId: SOURCE_ID,
      storyId: NOVEL_ID,
      pageIndex: 1,
      chapterId: 'post-c',
      paragraphIndex: 3,
      charOffset: 40,
      pageCount: 3,
      scrollPct: 0.5,
      readPages: [0, 1, 2],
      updatedAt: 100,
    });

    const result = await syncNovel(SOURCE_ID, NOVEL_ID);

    expect(result.total).toBe(4);
    expect(m.progressSave).toHaveBeenCalledTimes(1);
    expect(m.progressSave).toHaveBeenCalledWith({
      sourceId: SOURCE_ID,
      storyId: NOVEL_ID,
      pageIndex: 2,
      chapterId: 'post-c',
      paragraphIndex: 3,
      charOffset: 40,
      pageCount: 4,
      scrollPct: 0.5,
      readPages: [0, 1, 2],
    });
  });

  it('does not touch progress that is already aligned', async () => {
    m.progressGet.mockResolvedValue({
      sourceId: SOURCE_ID,
      storyId: NOVEL_ID,
      pageIndex: 2,
      chapterId: 'post-c',
      paragraphIndex: 3,
      charOffset: 40,
      pageCount: 4,
      scrollPct: 0.5,
      readPages: [0, 1, 2],
      updatedAt: 100,
    });

    await syncNovel(SOURCE_ID, NOVEL_ID);

    expect(m.progressSave).not.toHaveBeenCalled();
  });

  it('does not rewrite progress whose chapter is no longer in the list', async () => {
    m.progressGet.mockResolvedValue({
      sourceId: SOURCE_ID,
      storyId: NOVEL_ID,
      pageIndex: 1,
      chapterId: 'post-removed',
      paragraphIndex: 3,
      charOffset: 40,
      pageCount: 3,
      scrollPct: 0.5,
      readPages: [0, 1, 2],
      updatedAt: 100,
    });

    await syncNovel(SOURCE_ID, NOVEL_ID);

    expect(m.progressSave).not.toHaveBeenCalled();
  });
});

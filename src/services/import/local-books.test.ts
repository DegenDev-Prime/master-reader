import { beforeEach, describe, expect, it, vi } from 'vitest';

import { storeLocalBook, localStoryId, LOCAL_SOURCE_ID } from './local-books';

const m = vi.hoisted(() => ({
  removeForNovel: vi.fn(),
  novelUpsert: vi.fn(),
  markSynced: vi.fn(),
  upsertMetadata: vi.fn(),
  setContent: vi.fn(),
  libraryAdd: vi.fn(),
}));

vi.mock('@/db/repositories/chapters', () => ({
  chapterRepository: {
    removeForNovel: (...args: unknown[]) => m.removeForNovel(...args),
    upsertMetadata: (...args: unknown[]) => m.upsertMetadata(...args),
    setContent: (...args: unknown[]) => m.setContent(...args),
  },
}));

vi.mock('@/db/repositories/novels', () => ({
  novelRepository: {
    upsert: (...args: unknown[]) => m.novelUpsert(...args),
    markSynced: (...args: unknown[]) => m.markSynced(...args),
  },
}));

vi.mock('@/db/repositories/library', () => ({
  libraryRepository: {
    add: (...args: unknown[]) => m.libraryAdd(...args),
  },
}));

vi.mock('expo-file-system', () => ({
  File: class {
    exists = false;
    uri = 'file:///covers/test.jpg';
    write = vi.fn();
    delete = vi.fn();
    create = vi.fn();
  },
  Paths: { document: 'file:///document' },
}));

const BOOK = {
  title: 'My Imported Book',
  author: 'An Author',
  description: 'Blurb.',
  language: 'en',
  chapters: [
    { id: 'ch-1', title: 'One', html: '<p>first</p>', wordCount: 1 },
    { id: 'ch-2', title: 'Two', html: '<p>second</p>', wordCount: 1 },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('localStoryId', () => {
  it('is stable and slug-like', () => {
    expect(localStoryId('The Way of Kings!')).toBe('the-way-of-kings');
    expect(localStoryId('The Way of Kings!')).toBe(localStoryId('the way of kings'));
    expect(localStoryId('   ')).toBe('imported-book');
  });
});

describe('storeLocalBook', () => {
  it('stores the novel, chapters with content, and a library entry', async () => {
    const result = await storeLocalBook(BOOK);

    expect(result.chapterCount).toBe(2);
    expect(result.novel.sourceId).toBe(LOCAL_SOURCE_ID);
    expect(result.novel.id).toBe('my-imported-book');
    expect(result.novel.chapterCount).toBe(2);

    // Existing catalog cleared first so re-imports stay aligned.
    expect(m.removeForNovel).toHaveBeenCalledWith(LOCAL_SOURCE_ID, 'my-imported-book');
    expect(m.novelUpsert).toHaveBeenCalledTimes(1);

    expect(m.upsertMetadata).toHaveBeenCalledWith([
      expect.objectContaining({ id: 'ch-1', position: 0, number: 1 }),
      expect.objectContaining({ id: 'ch-2', position: 1, number: 2 }),
    ]);
    expect(m.setContent).toHaveBeenCalledTimes(2);
    expect(m.setContent).toHaveBeenLastCalledWith(LOCAL_SOURCE_ID, 'my-imported-book', 'ch-2', {
      html: '<p>second</p>',
      wordCount: 1,
    });
    expect(m.markSynced).toHaveBeenCalledWith(
      LOCAL_SOURCE_ID,
      'my-imported-book',
      2,
      expect.any(Number),
    );
    expect(m.libraryAdd).toHaveBeenCalledWith(LOCAL_SOURCE_ID, 'my-imported-book');
  });
});

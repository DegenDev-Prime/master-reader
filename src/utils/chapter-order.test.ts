import { describe, expect, it } from 'vitest';

import {
  chapterSortKey,
  DEFAULT_CHAPTER_SORT,
  groupChaptersBySeries,
  normalizeChapterSortPreference,
  resolveChapterOrder,
  sortChapters,
  type ChapterOrderItem,
} from './chapter-order';

function chapter(id: string, overrides: Partial<ChapterOrderItem> = {}): ChapterOrderItem {
  return {
    id,
    position: 0,
    title: `Chapter ${id}`,
    number: null,
    volume: null,
    volumeIndex: null,
    releasedAt: null,
    ...overrides,
  };
}

describe('sortChapters', () => {
  const chapters = [
    chapter('c', { position: 2, title: 'Chapter 10: Later', releasedAt: 300 }),
    chapter('a', { position: 0, title: 'Chapter 2: First', releasedAt: 100 }),
    chapter('b', { position: 1, title: 'Chapter 10: Middle', releasedAt: null }),
  ];

  it('keeps provider order by position and reverses it when descending', () => {
    expect(sortChapters(chapters, DEFAULT_CHAPTER_SORT).map((item) => item.id)).toEqual([
      'a',
      'b',
      'c',
    ]);
    expect(
      sortChapters(chapters, { mode: 'provider', direction: 'desc' }).map((item) => item.id),
    ).toEqual(['c', 'b', 'a']);
  });

  it('sorts alphabetically with natural numbers and strips chapter prefixes', () => {
    const list = [
      chapter('c', { position: 0, title: 'Chrysalis - Chapter 2' }),
      chapter('a', { position: 1, title: 'Book of the Dead - Chapter 10' }),
      chapter('b', { position: 2, title: 'Book of the Dead - Chapter 2' }),
    ];
    expect(
      sortChapters(list, { mode: 'alphabetical', direction: 'asc' }).map((item) => item.id),
    ).toEqual(['b', 'a', 'c']);
    expect(
      sortChapters(list, { mode: 'alphabetical', direction: 'desc' }).map((item) => item.id),
    ).toEqual(['c', 'a', 'b']);

    const prefixed = [
      chapter('z', { position: 0, title: 'Chapter 2 - Zebra' }),
      chapter('a', { position: 1, title: 'Chapter 1 - Alpha' }),
    ];
    expect(
      sortChapters(prefixed, { mode: 'alphabetical', direction: 'asc' }).map((item) => item.id),
    ).toEqual(['a', 'z']);
  });

  it('sorts by release date and keeps undated chapters last in both directions', () => {
    expect(
      sortChapters(chapters, { mode: 'release-date', direction: 'asc' }).map((item) => item.id),
    ).toEqual(['a', 'c', 'b']);
    expect(
      sortChapters(chapters, { mode: 'release-date', direction: 'desc' }).map((item) => item.id),
    ).toEqual(['c', 'a', 'b']);
  });

  it('does not mutate the input list', () => {
    const original = chapters.map((item) => item.id);
    sortChapters(chapters, { mode: 'provider', direction: 'desc' });
    expect(chapters.map((item) => item.id)).toEqual(original);
  });
});

describe('groupChaptersBySeries', () => {
  it('groups by series, orders series alphabetically and chapters chronologically', () => {
    const list = [
      chapter('b2', {
        position: 0,
        title: 'Book of the Dead - Chapter 2',
        volume: 'Book of the Dead',
        number: 2,
        releasedAt: 200,
      }),
      chapter('a2', {
        position: 1,
        title: 'Chrysalis - Chapter 2',
        volume: 'Chrysalis',
        number: 2,
        releasedAt: 150,
      }),
      chapter('other', { position: 2, title: 'Announcement', volume: null, releasedAt: 50 }),
      chapter('a1', {
        position: 3,
        title: 'Chrysalis - Chapter 1',
        volume: 'Chrysalis',
        number: 1,
        releasedAt: 100,
      }),
      chapter('b1', {
        position: 4,
        title: 'Book of the Dead - Chapter 1',
        volume: 'Book of the Dead',
        number: 1,
        releasedAt: 90,
      }),
    ];

    const groups = groupChaptersBySeries(list);
    expect(groups.map((group) => group.title)).toEqual(['Book of the Dead', 'Chrysalis', null]);
    expect(groups.map((group) => group.chapters.map((item) => item.id))).toEqual([
      ['b1', 'b2'],
      ['a1', 'a2'],
      ['other'],
    ]);
    expect(groups[0].key).toBe('series:book of the dead');
    expect(groups[2].key).toBe('__ungrouped__');
  });

  it('orders same-numbered chapters chronologically by date then provider position', () => {
    const groups = groupChaptersBySeries([
      chapter('late', {
        position: 2,
        title: 'Chrysalis - Chapter 1 - Part 2',
        volume: 'Chrysalis',
        number: 1,
        releasedAt: 200,
      }),
      chapter('undated', {
        position: 1,
        title: 'Chrysalis - Chapter 1 - Part 3',
        volume: 'Chrysalis',
        number: 1,
      }),
      chapter('early', {
        position: 0,
        title: 'Chrysalis - Chapter 1 - Part 1',
        volume: 'Chrysalis',
        number: 1,
        releasedAt: 100,
      }),
    ]);
    expect(groups[0].chapters.map((item) => item.id)).toEqual(['early', 'late', 'undated']);
  });

  it('merges series names differing only in case and reverses direction', () => {
    const groups = groupChaptersBySeries(
      [
        chapter('b', { volume: 'Chrysalis', number: 2 }),
        chapter('a', { volume: 'chrysalis', number: 1 }),
        chapter('other', { volume: null }),
      ],
      'desc',
    );
    expect(groups.map((group) => group.title)).toEqual(['Chrysalis', null]);
    expect(groups[0].chapters.map((item) => item.id)).toEqual(['b', 'a']);
  });

  it('keeps a deterministic total order for numbered and unnumbered posts', () => {
    const list = [
      chapter('a', { position: 0, volume: 'Chrysalis', number: 2, releasedAt: 100 }),
      chapter('c', { position: 1, volume: 'Chrysalis', number: null, releasedAt: 150 }),
      chapter('b', { position: 2, volume: 'Chrysalis', number: 1, releasedAt: 200 }),
    ];
    expect(groupChaptersBySeries(list)[0].chapters.map((item) => item.id)).toEqual(['b', 'a', 'c']);
    expect(groupChaptersBySeries(list, 'desc')[0].chapters.map((item) => item.id)).toEqual([
      'a',
      'b',
      'c',
    ]);
  });

  it('orders chapters by volumeIndex before chapter number when available', () => {
    const groups = groupChaptersBySeries([
      chapter('second', { volume: 'Part 1', volumeIndex: 1, number: 5 }),
      chapter('first', { volume: 'Part 1', volumeIndex: 0, number: 5 }),
    ]);
    expect(groups[0].chapters.map((item) => item.id)).toEqual(['first', 'second']);
  });
});

describe('normalizeChapterSortPreference', () => {
  it('accepts known modes and directions', () => {
    expect(normalizeChapterSortPreference({ mode: 'series', direction: 'desc' })).toEqual({
      mode: 'series',
      direction: 'desc',
    });
    expect(normalizeChapterSortPreference({ mode: 'alphabetical' })).toEqual({
      mode: 'alphabetical',
      direction: 'asc',
    });
  });

  it('rejects invalid values', () => {
    expect(normalizeChapterSortPreference(null)).toBeNull();
    expect(normalizeChapterSortPreference({ mode: 'unknown' })).toBeNull();
  });
});

describe('chapterSortKey', () => {
  it('includes the source and novel id', () => {
    expect(chapterSortKey('pawchive', 'patreon:123')).toBe('pawchive:patreon:123');
  });
});

describe('resolveChapterOrder', () => {
  const list = [
    chapter('b', { position: 0, title: 'Chapter 2: Second' }),
    chapter('a', { position: 1, title: 'Chapter 1: First' }),
    chapter('c', { position: 2, title: 'Chapter 10: Last' }),
  ];

  it('falls back to provider order when the book has no preference', () => {
    expect(
      resolveChapterOrder('novelfire', 'shadow-slave', list, {}).map((item) => item.id),
    ).toEqual(['b', 'a', 'c']);
  });

  it('applies the stored ordering for that book', () => {
    const preferences = {
      [chapterSortKey('novelfire', 'shadow-slave')]: {
        mode: 'alphabetical' as const,
        direction: 'asc' as const,
      },
    };
    // Alphabetical compares the display titles (First, Last, Second).
    expect(
      resolveChapterOrder('novelfire', 'shadow-slave', list, preferences).map((item) => item.id),
    ).toEqual(['a', 'c', 'b']);
  });

  it('ignores preferences stored for a different book', () => {
    const preferences = {
      [chapterSortKey('novelfire', 'other-book')]: {
        mode: 'alphabetical' as const,
        direction: 'asc' as const,
      },
    };
    expect(
      resolveChapterOrder('novelfire', 'shadow-slave', list, preferences).map((item) => item.id),
    ).toEqual(['b', 'a', 'c']);
  });

  it('flattens series groups in series mode', () => {
    const seriesList = [
      chapter('b2', { position: 0, title: 'Beta - Chapter 2', volume: 'Beta', number: 2 }),
      chapter('a1', { position: 1, title: 'Alpha - Chapter 1', volume: 'Alpha', number: 1 }),
      chapter('b1', { position: 2, title: 'Beta - Chapter 1', volume: 'Beta', number: 1 }),
    ];
    const preferences = {
      [chapterSortKey('pawchive', 'patreon:1')]: {
        mode: 'series' as const,
        direction: 'asc' as const,
      },
    };
    expect(
      resolveChapterOrder('pawchive', 'patreon:1', seriesList, preferences).map((item) => item.id),
    ).toEqual(['a1', 'b1', 'b2']);
  });

  it('supports descending order', () => {
    const preferences = {
      [chapterSortKey('novelfire', 'shadow-slave')]: {
        mode: 'provider' as const,
        direction: 'desc' as const,
      },
    };
    expect(
      resolveChapterOrder('novelfire', 'shadow-slave', list, preferences).map((item) => item.id),
    ).toEqual(['c', 'a', 'b']);
  });
});

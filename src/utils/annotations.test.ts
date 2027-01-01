import { describe, expect, it } from 'vitest';

import type { Annotation } from '@/db/repositories/annotations';
import { annotationColorMap, groupAnnotationsByChapter } from './annotations';

function annotation(
  chapterId: string,
  paragraphIndex: number,
  id = `${chapterId}-${paragraphIndex}`,
): Annotation {
  return {
    id,
    sourceId: 'src',
    novelId: 'novel',
    chapterId,
    paragraphIndex,
    color: 'yellow',
    note: null,
    createdAt: 1,
    updatedAt: paragraphIndex,
  };
}

describe('groupAnnotationsByChapter', () => {
  it('groups by chapter id, preserving insertion order', () => {
    const groups = groupAnnotationsByChapter([
      annotation('a', 0),
      annotation('b', 3),
      annotation('a', 5),
    ]);

    expect(groups.map((group) => group.chapterId)).toEqual(['a', 'b']);
    expect(groups[0].annotations.map((row) => row.paragraphIndex)).toEqual([0, 5]);
    expect(groups[1].annotations).toHaveLength(1);
  });

  it('returns an empty list for no annotations', () => {
    expect(groupAnnotationsByChapter([])).toEqual([]);
  });
});

describe('annotationColorMap', () => {
  it('keys paragraphs by index', () => {
    const map = annotationColorMap([annotation('a', 2), annotation('a', 9)]);
    expect(map.get(2)?.paragraphIndex).toBe(2);
    expect(map.get(9)?.paragraphIndex).toBe(9);
    expect(map.has(4)).toBe(false);
  });
});

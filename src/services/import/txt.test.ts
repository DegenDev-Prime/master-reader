import { describe, expect, it } from 'vitest';

import { splitTxtChapters } from './txt';

describe('splitTxtChapters', () => {
  it('splits on heading lines and keeps the headings as titles', () => {
    const text = [
      'Intro paragraph before any chapter.',
      '',
      'Chapter 1',
      'The beginning of it all.',
      '',
      'CHAPTER 2: The middle',
      'Things happen.',
      '',
      'chapter 3',
      'The end.',
    ].join('\n');

    const chapters = splitTxtChapters(text, 'My Book');

    expect(chapters.map((chapter) => chapter.title)).toEqual([
      'Intro paragraph before any chapter.',
      'Chapter 1',
      'CHAPTER 2: The middle',
      'chapter 3',
    ]);
    expect(chapters[1].html).toContain('The beginning of it all.');
    expect(chapters[2].html).toContain('Things happen.');
    expect(chapters).toHaveLength(4);
  });

  it('falls back to numbered parts when there are no headings', () => {
    const paragraphs = Array.from({ length: 300 }, (_, i) => `Paragraph ${i + 1}.`);
    const chapters = splitTxtChapters(paragraphs.join('\n\n'), 'My Book');

    expect(chapters.length).toBeGreaterThan(1);
    expect(chapters[0].title).toBe('Part 1');
    expect(chapters[1].title).toBe('Part 2');
    expect(chapters[0].html).toContain('Paragraph 1.');
  });

  it('falls back when only one heading exists', () => {
    const text = 'Chapter 1\n\none\n\ntwo\n\nthree';
    const chapters = splitTxtChapters(text, 'My Book');
    expect(chapters).toHaveLength(1);
    expect(chapters[0].title).toBe('My Book');
  });

  it('produces paragraph HTML with escaped text', () => {
    const chapters = splitTxtChapters('Chapter 1\n\na < b & c', 'My Book');
    expect(chapters[0].html).toContain('<');
    expect(chapters[0].html).toContain('&');
  });

  it('throws on empty input', () => {
    expect(() => splitTxtChapters('   \n\n  ', 'My Book')).toThrow(/empty/);
  });
});

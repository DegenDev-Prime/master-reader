import { prepareChapterHtml } from '@/sources/content/sanitize';
import { estimateWordCount, htmlToPlainText } from '@/utils/html';

import type { EpubChapter } from './epub';

/**
 * Matches "Chapter 1", "CHAPTER I", "Part 2", "Episode 3" and the CJK forms
 * 第X章/卷/回, at the start of a line, with an optional following title.
 */
const HEADING_LINE =
  /^\s*(?:chapter|chap|ch\.?|part|episode|ep\.?|section|prologue|epilogue|intro(?:duction)?)\s*#?\s*([0-9]+|[ivxlcdm]+|[零一二三四五六七八九十百千万]+)\b/i;

const CHUNK_CHARS = 20_000;
const CHUNK_PARAGRAPHS = 120;

export type TxtChapter = EpubChapter;

/**
 * Splits plain text into chapters by heading lines; falls back to fixed
 * paragraph chunks when no headings (or one heading) exists so a single
 * story never becomes one unbounded "chapter".
 */
export function splitTxtChapters(text: string, fallbackTitle: string): TxtChapter[] {
  const normalized = text
    .replace(/\r\n/g, '\n')
    .replace(/\uFEFF/, '')
    .trim();
  if (!normalized) {
    throw new Error('This file is empty.');
  }

  const paragraphs = normalized.split(/\n{2,}/).map((paragraph) => paragraph.trim());
  const headingIndexes: number[] = [];
  paragraphs.forEach((paragraph, index) => {
    const firstLine = paragraph.split('\n')[0]?.trim() ?? '';
    if (firstLine.length <= 100 && HEADING_LINE.test(firstLine)) headingIndexes.push(index);
  });

  const groups =
    headingIndexes.length >= 2
      ? chunkAt(paragraphs, headingIndexes)
      : chunkEvenly(paragraphs, fallbackTitle);

  return groups.map((group, index) => {
    const html = prepareChapterHtml(group.paragraphs.join('\n\n'), '');
    return {
      id: `ch-${index + 1}`,
      title: group.title,
      html,
      wordCount: estimateWordCount(htmlToPlainText(html)),
    };
  });
}

type ParagraphGroup = { title: string; paragraphs: string[] };

function chunkAt(paragraphs: string[], headingIndexes: number[]): ParagraphGroup[] {
  const groups: ParagraphGroup[] = [];
  for (let h = 0; h < headingIndexes.length; h += 1) {
    const from = headingIndexes[h];
    const to = h + 1 < headingIndexes.length ? headingIndexes[h + 1] : paragraphs.length;
    groups.push({
      title: paragraphs[from].split('\n')[0].trim(),
      paragraphs: paragraphs.slice(from, to),
    });
  }
  // Any prose before the first heading becomes its own chapter.
  if (headingIndexes[0] > 0) {
    groups.unshift({
      title: paragraphs[0].split('\n')[0].slice(0, 60) || 'Prologue',
      paragraphs: paragraphs.slice(0, headingIndexes[0]),
    });
  }
  return groups;
}

function chunkEvenly(paragraphs: string[], fallbackTitle: string): ParagraphGroup[] {
  const groups: ParagraphGroup[] = [];
  let current: string[] = [];
  let currentChars = 0;

  const flush = () => {
    if (current.length > 0) groups.push({ title: '', paragraphs: current });
    current = [];
    currentChars = 0;
  };

  for (const paragraph of paragraphs) {
    current.push(paragraph);
    currentChars += paragraph.length;
    if (current.length >= CHUNK_PARAGRAPHS || currentChars >= CHUNK_CHARS) flush();
  }
  flush();

  if (groups.length === 1) {
    return [{ title: fallbackTitle, paragraphs: groups[0].paragraphs }];
  }
  return groups.map((group, index) => ({ ...group, title: `Part ${index + 1}` }));
}

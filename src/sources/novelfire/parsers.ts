import type { NovelStatus } from '@/models/novel';
import type { Story } from '@/models/story';
import { estimateWordCount, htmlToPlainText } from '@/utils/html';
import {
  allMatches,
  cleanText,
  extractElementByClass,
  extractElementById,
  firstMatch,
  getAttribute,
  stripTags,
} from '@/utils/html-parse';

import { NOVELFIRE_BASE_URL, NOVELFIRE_SOURCE_ID as SOURCE_ID } from './constants';
import { authorUrl, bookPath } from './protocol';
import { absoluteUrl, toNumberOrNull } from '../provider-utils';
import type { AuthorPage, Category, StoryDetails } from '../types';

export type NovelFireChapter = {
  /** 1-based chapter number as published by the site. */
  number: number;
  title: string;
  /** unix seconds */
  publishedAt: number | null;
};

export type NovelFireListing = {
  stories: Story[];
  hasNext: boolean;
};

function metaContent(
  html: string,
  key: 'name' | 'property' | 'itemprop',
  value: string,
): string | null {
  const tag = firstMatch(html, new RegExp(`<meta\\b[^>]*\\b${key}="${value}"[^>]*>`, 'i'));
  return tag ? getAttribute(tag, 'content') : null;
}

export function slugFromHref(href: string): string {
  try {
    const url = new URL(href);
    href = url.pathname;
  } catch {
    // Not an absolute URL; use the string as-is.
  }
  return href.replace(/^\/(?:novel|book)\//, '').split(/[/?#]/)[0] ?? '';
}

/** Novel Phoenix abbreviates view/bookmark counts as `1.2M`, `74.7M`, `29.8K`. */
export function parseCount(value: string | null | undefined): number | null {
  if (!value) return null;
  const match = value.trim().match(/^([\d.,]+)\s*([kmb])?$/i);
  if (!match) return null;
  const base = Number(match[1].replace(/,/g, ''));
  if (!Number.isFinite(base)) return null;
  const scale = { k: 1_000, m: 1_000_000, b: 1_000_000_000 }[
    (match[2] ?? '').toLowerCase() as 'k' | 'm' | 'b'
  ];
  return scale ? Math.round(base * scale) : Math.round(base);
}

export function parseChapterDate(value: string | null | undefined): number | null {
  if (!value) return null;
  const iso = value.includes('T') ? value : `${value.replace(' ', 'T')}Z`;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : Math.round(ms / 1000);
}

/**
 * Parse a relative timestamp such as "4 years ago" or "3 days ago" against an
 * optional reference time (defaults to now). Novel Phoenix shows relative ages
 * without an absolute `datetime`, so this supplies the fallback date.
 */
export function parseRelativeChapterAge(value: string, now = Date.now()): number | null {
  const match = value
    .trim()
    .match(/^(\d+)\s*(year|years|month|months|day|days|hour|hours|minute|minutes)\s+ago$/i);
  if (!match) return null;
  const count = Number(match[1]);
  const unit = match[2].toLowerCase().replace(/s$/, '');
  const msPer: Record<string, number> = {
    year: 365 * 24 * 60 * 60 * 1000,
    month: 30 * 24 * 60 * 60 * 1000,
    day: 24 * 60 * 60 * 1000,
    hour: 60 * 60 * 1000,
    minute: 60 * 1000,
  };
  const ms = msPer[unit];
  if (!ms || !Number.isFinite(count)) return null;
  return Math.round((now - count * ms) / 1000);
}

function parseStatus(html: string): NovelStatus | null {
  const value = firstMatch(
    html,
    /<strong[^>]*class="(ongoing|completed|hiatus|cancelled|dropped)"[^>]*>[^<]*<\/strong>\s*<small>\s*Status\s*<\/small>/i,
  )?.toLowerCase();
  if (value === 'ongoing') return 'ongoing';
  if (value === 'completed') return 'completed';
  if (value === 'hiatus') return 'hiatus';
  if (value === 'cancelled' || value === 'dropped') return 'cancelled';
  return null;
}

function parseViews(html: string): number | null {
  const match = firstMatch(html, /<i[^>]*class="icon-eye"[^>]*><\/i>\s*([^<]+)/i);
  return parseCount(match?.replace(/<[^>]+>/g, '') ?? null);
}

export function hasNextPage(html: string, page: number): boolean {
  return new RegExp(`(?:[?&]|&amp;)page=${page + 1}(?:[&"'\\s]|$)`, 'i').test(html);
}

/** Highest page number linked in the pagination controls (1 when unpaginated). */
export function parseLastPage(html: string): number {
  let last = 1;
  for (const match of allMatches(html, /[?&](?:amp;)?page=(\d+)/g)) {
    const value = Number(match[1]);
    if (Number.isFinite(value)) last = Math.max(last, value);
  }
  return last;
}

export function parseListing(html: string, page: number): NovelFireListing {
  const items = allMatches(html, /<li[^>]*class="[^"]*novel-item[^"]*"[^>]*>([\s\S]*?)<\/li>/gi);
  const stories: Story[] = [];
  for (const item of items) {
    const story = parseListItem(item[1]);
    if (story) stories.push(story);
  }

  return { stories, hasNext: hasNextPage(html, page) };
}

export function parseAuthorPage(slug: string, html: string, page: number): AuthorPage {
  const parsedName = cleanText(firstMatch(html, /<h1[^>]*>([\s\S]*?)<\/h1>/i) ?? '').replace(
    /\s+Author Novels\s*$/i,
    '',
  );
  // Author pages append a "You may also Like" block whose cards match
  // `li.novel-item`; restrict the listing to the profile section above it.
  const profile = html.split(/<section[^>]*class="[^"]*\brelated\b/i)[0] ?? html;
  const listing = parseListing(profile, page);

  return {
    author: {
      sourceId: SOURCE_ID,
      id: slug,
      name: parsedName || slug,
      url: authorUrl(slug),
      avatarUrl: null,
      bio: null,
      followers: null,
      worksCount: null,
      wordCount: null,
      fetchedAt: null,
    },
    stories: {
      items: listing.stories.map((story) => ({
        ...story,
        authorId: slug,
        authorName: parsedName || null,
      })),
      page,
      hasNext: listing.hasNext,
    },
  };
}

function parseListItem(body: string): Story | null {
  const anchor = firstMatch(body, /<a\b[^>]*>/i);
  const href = anchor ? getAttribute(anchor, 'href') : null;
  if (!href) return null;

  const id = slugFromHref(href);
  const title = stripTags(
    firstMatch(body, /<h4[^>]*class="[^"]*novel-title[^"]*"[^>]*>([\s\S]*?)<\/h4>/i) ?? '',
  );
  if (!id || !title) return null;

  const img = firstMatch(body, /<img\b[^>]*>/i);
  const cover = img ? (getAttribute(img, 'data-src') ?? getAttribute(img, 'src')) : null;

  return {
    sourceId: SOURCE_ID,
    id,
    title,
    authorName: null,
    url: `${NOVELFIRE_BASE_URL}${bookPath(id)}`,
    coverUrl: absoluteUrl(NOVELFIRE_BASE_URL, cover),
    rating: toNumberOrNull(
      firstMatch(body, /icon-star"><\/i>\s*([0-9.]+)/i) ??
        firstMatch(body, /data-rating="([0-9.]+)"/i),
    ),
    votes: null,
    views: null,
    wordCount: null,
    flags: {},
    raw: null,
  };
}

export function parseBook(slug: string, html: string): StoryDetails {
  const title = stripTags(
    firstMatch(
      html,
      /<h1[^>]*(?:itemprop="name"|class="[^"]*novel-title[^"]*")[^>]*>([\s\S]*?)<\/h1>/i,
    ) ?? slug,
  );
  const author = stripTags(
    firstMatch(html, /<span[^>]*itemprop="author"[^>]*>([\s\S]*?)<\/span>/i) ?? '',
  );
  const authorId = firstMatch(html, /<a\b[^>]*href="\/author\/([^"?#]+)[^"]*"/i);
  const summary = extractElementByClass(html, 'summary');
  const summaryContent = summary ? extractElementByClass(summary, 'content') : null;
  const summaryText = summaryContent
    ? stripTags(summaryContent.split(/<div[^>]*class="[^"]*\bexpand\b[^"]*"/i)[0] ?? '')
    : '';
  const description =
    summaryText ||
    metaContent(html, 'itemprop', 'description') ||
    metaContent(html, 'name', 'description');
  const cover = metaContent(html, 'property', 'og:image');
  const genres = parseGenres(html);

  return {
    sourceId: SOURCE_ID,
    id: slug,
    title: title || slug,
    authorId: authorId ?? null,
    authorName: author || null,
    description: description ? cleanText(description) : null,
    categoryId: genres[0]?.id ?? null,
    categoryName: genres[0]?.name ?? null,
    url: `${NOVELFIRE_BASE_URL}${bookPath(slug)}`,
    coverUrl: absoluteUrl(NOVELFIRE_BASE_URL, cover),
    rating: toNumberOrNull(firstMatch(html, /"ratingValue"\s*:\s*"?([0-9.]+)/i)),
    votes: toNumberOrNull(firstMatch(html, /"ratingCount"\s*:\s*"?([0-9]+)/i)),
    views: parseViews(html),
    wordCount: null,
    status: parseStatus(html),
    flags: {},
    tags: genres.map((genre) => genre.name),
    seriesId: null,
    seriesTitle: null,
    series: null,
    raw: null,
  };
}

function parseGenres(html: string): Category[] {
  const block = firstMatch(html, /<div class="categories">([\s\S]*?)<\/div>/i);
  if (!block) return [];
  const categories: Category[] = [];
  for (const match of allMatches(
    block,
    /<a\b[^>]*href="\/genre-([a-z0-9-]+)\/[^"]*"[^>]*>([\s\S]*?)<\/a>/gi,
  )) {
    const name = cleanText(match[2]);
    if (name) categories.push({ id: match[1], name });
  }
  return categories;
}

export function parseChapterList(html: string, slug: string): NovelFireChapter[] {
  const escaped = slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(
    `<a\\b[^>]*href="(?:https?://[^/]+)?/novel/${escaped}/chapter-(\\d+)"[^>]*>([\\s\\S]*?)</a>`,
    'gi',
  );
  const chapters: NovelFireChapter[] = [];
  for (const match of allMatches(html, pattern)) {
    const number = Number(match[1]);
    if (!Number.isFinite(number) || number <= 0) continue;
    const body = match[2];
    const titleHtml = firstMatch(
      body,
      /<strong[^>]*class="[^"]*chapter-title[^"]*"[^>]*>([\s\S]*?)<\/strong>/i,
    );
    if (!titleHtml) continue;
    const title = cleanText(titleHtml);
    if (!title) continue;
    const timeText = firstMatch(body, /<time\b[^>]*>([\s\S]*?)<\/time>/i);
    const publishedAt =
      parseChapterDate(firstMatch(body, /<time\b[^>]*datetime="([^"]+)"/i)) ??
      (timeText ? parseRelativeChapterAge(timeText) : null);
    chapters.push({
      number,
      title,
      publishedAt,
    });
  }
  return chapters.sort((a, b) => a.number - b.number);
}

export function parseChapterContent(html: string): {
  title: string;
  content: string;
  wordCount: number;
} {
  const title = stripTags(
    firstMatch(html, /<span[^>]*class="[^"]*chapter-title[^"]*"[^>]*>([\s\S]*?)<\/span>/i) ?? '',
  );
  const inner = extractElementById(html, 'content', 'div') ?? '';
  const content = htmlToPlainText(inner);
  return { title, content, wordCount: estimateWordCount(content) };
}

import { NOVELFIRE_BASE_URL } from './constants';

/**
 * Novel Phoenix's model (previously NovelFire): a novel slug is the library
 * unit, every chapter is its own numbered page, and chapter text may sit
 * behind a mirror redirect.
 *
 * Protocol:
 * - novel metadata: GET /novel/{slug}
 * - chapter list:   GET /novel/{slug}/chapters?page=N   (100 per page)
 * - chapter text:   GET /novel/{slug}/chapter-{n} -> follow the mirror script
 * - author profile: GET /author/{slug}?page=N
 */
export const NOVELFIRE_MIRROR_URL = 'https://novelphoenix.com';

export function genrePath(genre: string): string {
  return `/genre-${genre}/sort-popular/status-all/all-novel`;
}

export function bookPath(slug: string): string {
  return `/novel/${slug}`;
}

export function authorPath(slug: string): string {
  return `/author/${slug}`;
}

export function authorUrl(slug: string): string {
  return `${NOVELFIRE_BASE_URL}${authorPath(slug)}`;
}

export function chaptersPath(slug: string, page: number): string {
  return `/novel/${slug}/chapters?page=${page}`;
}

export function chapterPath(slug: string, chapter: number): string {
  return `/novel/${slug}/chapter-${chapter}`;
}

export function mirrorChapterPath(slug: string, chapter: number): string {
  return `${NOVELFIRE_MIRROR_URL}/novel/${slug}/chapter-${chapter}`;
}

/** Chapter ids are the site's 1-based chapter numbers as strings. */
export function chapterIdFromNumber(number: number): string {
  return String(number);
}

export function chapterNumberFromId(id: string): number | null {
  const number = Number(id);
  return Number.isInteger(number) && number > 0 ? number : null;
}

const REDIRECT_PATTERNS = [
  /window\.location(?:\.href)?\s*=\s*["']([^"']+)["']/i,
  /window\.location\.(?:replace|assign)\(\s*["']([^"']+)["']\s*\)/i,
  /location\.href\s*=\s*["']([^"']+)["']/i,
];

function allowedMirrorUrl(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:') return null;
    if (url.username || url.password || url.port) return null;
    if (url.hostname !== 'novelphoenix.com' && url.hostname !== 'www.novelphoenix.com') {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
}

/** Extracts an absolute redirect URL only when it points at Novel Phoenix over HTTPS. */
export function chapterRedirectTarget(html: string): string | null {
  for (const pattern of REDIRECT_PATTERNS) {
    const match = html.match(pattern);
    if (!match?.[1]) continue;
    const target = match[1].replace(/\\\//g, '/').replace(/\\u002f/gi, '/');
    const allowed = allowedMirrorUrl(target);
    if (allowed) return allowed;
  }
  return null;
}

/**
 * A real chapter always carries `id="content"`. A redirect page does not, and
 * points at a mirror through script rather than HTTP.
 */
export function isChapterInterstitial(html: string): boolean {
  return !/id=["']content["']/i.test(html) && chapterRedirectTarget(html) != null;
}

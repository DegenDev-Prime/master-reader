import { load } from 'cheerio';
import type { Element } from 'domhandler';

export type OpdsEntry = {
  id: string;
  title: string;
  author: string | null;
  summary: string | null;
  /** Preferred acquisition link (EPUB first), absolute URL. */
  downloadUrl: string | null;
  /** All acquisition links, keyed by MIME type. */
  acquisition: { type: string; href: string }[];
};

export type OpdsCatalog = {
  title: string;
  entries: OpdsEntry[];
};

const ACQUISITION_REL = /^http:\/\/opds-spec\.org\/acquisition/;
const EPUB_TYPE = 'application/epub+zip';

function absolutise(href: string, feedUrl: string): string | null {
  try {
    const url = new URL(href, feedUrl);
    // Only network downloads are accepted; never file:, data: or javascript:.
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * Parses an OPDS 1.x Atom acquisition feed. Pure: string in, entries out.
 * Throws when the document is not an Atom feed with entries.
 */
export function parseOpdsFeed(xml: string, feedUrl: string): OpdsCatalog {
  const api = load(xml, { xmlMode: true });
  const feed = api('feed').first();
  if (feed.length === 0) {
    throw new Error('This URL did not return an OPDS feed.');
  }

  const title = api('feed > title').first().text().trim();
  const entries: OpdsEntry[] = [];

  for (const node of api('feed > entry').toArray()) {
    const entry = api(node);
    const links = entry
      .children('link')
      .toArray()
      .map((link) => (link as Element).attribs)
      .filter((attribs) => attribs.href);

    const acquisition = links
      .filter((attribs) => ACQUISITION_REL.test(attribs.rel ?? ''))
      .map((attribs) => ({
        type: attribs.type ?? '',
        href: absolutise(attribs.href!, feedUrl),
      }))
      .filter((link): link is { type: string; href: string } => link.href !== null);

    const preferred =
      acquisition.find((link) => link.type === EPUB_TYPE) ??
      acquisition.find((link) => link.type.includes('epub')) ??
      acquisition[0];

    const entryTitle = entry.children('title').first().text().trim();
    const entryId = entry.children('id').first().text().trim();
    if (!entryTitle || !preferred) continue;

    entries.push({
      id: entryId || entryTitle,
      title: entryTitle,
      author: entry.children('author').children('name').first().text().trim() || null,
      summary: entry.children('summary').first().text().trim() || null,
      downloadUrl: preferred?.href ?? null,
      acquisition,
    });
  }

  return { title: title || feedUrl, entries };
}

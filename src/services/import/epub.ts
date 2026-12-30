import { load, type CheerioAPI } from 'cheerio';
import type { Element } from 'domhandler';
import { strFromU8, unzipSync } from 'fflate';

import { prepareChapterHtml } from '@/sources/content/sanitize';
import { estimateWordCount, htmlToPlainText } from '@/utils/html';

export type EpubChapter = {
  id: string;
  title: string;
  html: string;
  wordCount: number;
};

export type EpubCover = {
  mime: string;
  bytes: Uint8Array;
};

export type EpubBook = {
  title: string;
  author: string | null;
  description: string | null;
  language: string | null;
  chapters: EpubChapter[];
  cover: EpubCover | null;
};

/** Not a URL, so `new URL` fails and relative EPUB-internal links/images are dropped. */
export const LOCAL_BASE_URL = 'local-import';

const XHTML_MEDIA_TYPES = new Set(['application/xhtml+xml', 'text/html']);
const IMAGE_MEDIA_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);

type ManifestItem = {
  id: string;
  href: string;
  mediaType: string;
  properties: string;
};

function decodeText(bytes: Uint8Array): string {
  return strFromU8(bytes).replace(/^\uFEFF/, '');
}

/** Resolves an OPF/NCX href to a zip entry path, normalising `.`/`..` and percent-encoding. */
function zipPath(baseDir: string, href: string): string {
  const raw = (baseDir ? `${baseDir}/` : '') + href.split('#')[0];
  const parts: string[] = [];
  for (const part of raw.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') {
      parts.pop();
      continue;
    }
    parts.push(part);
  }
  const joined = parts.join('/');
  try {
    return decodeURIComponent(joined);
  } catch {
    return joined;
  }
}

function fileAt(files: Record<string, Uint8Array>, baseDir: string, href: string): Uint8Array {
  const path = zipPath(baseDir, href);
  return files[path] ?? files[href.split('#')[0]];
}

function dirname(path: string): string {
  const cut = path.lastIndexOf('/');
  return cut === -1 ? '' : path.slice(0, cut);
}

/** Text of the first metadata child matching a Dublin Core local name. */
function metaText(api: CheerioAPI, localName: string): string | null {
  for (const node of api('metadata').first().children().toArray()) {
    const name = (node as Element).name ?? '';
    if (name === localName || name.endsWith(`:${localName}`)) {
      const text = api(node).text().trim();
      if (text) return text;
    }
  }
  return null;
}

function parseManifest(api: CheerioAPI): Map<string, ManifestItem> {
  const manifest = new Map<string, ManifestItem>();
  for (const node of api('manifest > item').toArray()) {
    const attribs = (node as Element).attribs;
    if (!attribs.id) continue;
    manifest.set(attribs.id, {
      id: attribs.id,
      href: attribs.href ?? '',
      mediaType: attribs['media-type'] ?? '',
      properties: attribs.properties ?? '',
    });
  }
  return manifest;
}

/** Chapter titles keyed by zip path, from the NCX navMap and/or the EPUB3 nav document. */
function collectTocTitles(
  files: Record<string, Uint8Array>,
  manifest: Map<string, ManifestItem>,
  opfDir: string,
  tocId: string | null,
): Map<string, string> {
  const titles = new Map<string, string>();

  const ncxItem = tocId
    ? manifest.get(tocId)
    : [...manifest.values()].find((item) => item.mediaType === 'application/x-dtbncx+xml');
  if (ncxItem?.href) {
    const bytes = fileAt(files, opfDir, ncxItem.href);
    if (bytes) {
      const ncxDir = dirname(zipPath(opfDir, ncxItem.href));
      const api = load(decodeText(bytes), { xmlMode: true });
      for (const point of api('navMap navPoint').toArray()) {
        const src = api(point).children('content').first().attr('src');
        const label = api(point).children('navLabel').children('text').first().text().trim();
        if (!src || !label) continue;
        const path = zipPath(ncxDir, src);
        if (!titles.has(path)) titles.set(path, label);
      }
    }
  }

  const navItem = [...manifest.values()].find((item) =>
    item.properties.split(/\s+/).includes('nav'),
  );
  if (navItem?.href) {
    const bytes = fileAt(files, opfDir, navItem.href);
    if (bytes) {
      const navDir = dirname(zipPath(opfDir, navItem.href));
      const api = load(decodeText(bytes), { xmlMode: true });
      const navs = api('nav').toArray();
      const toc = navs.find((node) => (node as Element).attribs['epub:type'] === 'toc') ?? navs[0];
      if (toc) {
        api(toc)
          .find('a[href]')
          .each((_, anchor) => {
            const href = api(anchor).attr('href') ?? '';
            const label = api(anchor).text().trim();
            if (!href || !label) return;
            titles.set(zipPath(navDir, href), label);
          });
      }
    }
  }

  return titles;
}

function bodyHtml(xhtml: string): string {
  const api = load(xhtml);
  const body = api('body');
  return body.length > 0 ? (body.html() ?? '') : xhtml;
}

function firstHeading(html: string): string | null {
  const text = load(html)('h1,h2,h3').first().text().trim();
  return text || null;
}

function findCover(
  api: CheerioAPI,
  manifest: Map<string, ManifestItem>,
  files: Record<string, Uint8Array>,
  opfDir: string,
): EpubCover | null {
  const coverId =
    api('metadata meta[name="cover"]').first().attr('content') ??
    [...manifest.values()].find((item) => item.properties.split(/\s+/).includes('cover-image'))
      ?.id ??
    ['cover-image', 'cover'].map((id) => manifest.get(id)).find(Boolean)?.id;
  const item = coverId ? manifest.get(coverId) : undefined;
  if (!item || !IMAGE_MEDIA_TYPES.has(item.mediaType)) return null;
  const bytes = fileAt(files, opfDir, item.href);
  return bytes ? { mime: item.mediaType, bytes } : null;
}

/**
 * Parses EPUB bytes into metadata and sanitized chapter HTML. Pure: no
 * filesystem, no database. Throws with a readable message on non-EPUB,
 * DRM-protected or chapter-less input.
 */
export function parseEpub(bytes: Uint8Array, options: { fallbackTitle?: string } = {}): EpubBook {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new Error('This file is not a valid EPUB archive.');
  }

  if (files['META-INF/rights.xml']) {
    throw new Error('This EPUB is DRM-protected and cannot be imported.');
  }

  const containerBytes = files['META-INF/container.xml'];
  if (!containerBytes) {
    throw new Error('This file is not a valid EPUB (missing container).');
  }

  const container = load(decodeText(containerBytes), { xmlMode: true });
  const opfPath = container('rootfile').first().attr('full-path');
  if (!opfPath || !files[opfPath]) {
    throw new Error('This EPUB is missing its package document.');
  }
  const opfDir = dirname(opfPath);

  const opf = load(decodeText(files[opfPath]), { xmlMode: true });
  const manifest = parseManifest(opf);
  const tocId = opf('spine').first().attr('toc') ?? null;
  const titles = collectTocTitles(files, manifest, opfDir, tocId);

  const chapters: EpubChapter[] = [];
  for (const ref of opf('spine > itemref').toArray()) {
    const idref = (ref as Element).attribs.idref;
    const item = idref ? manifest.get(idref) : undefined;
    if (!item || !XHTML_MEDIA_TYPES.has(item.mediaType)) continue;

    const filePath = zipPath(opfDir, item.href);
    const fileBytes = files[filePath] ?? files[item.href];
    if (!fileBytes) continue;

    const rawBody = bodyHtml(decodeText(fileBytes));
    if (!htmlToPlainText(rawBody).trim()) continue;

    const html = prepareChapterHtml(rawBody, LOCAL_BASE_URL);
    if (!html.trim()) continue;

    const index = chapters.length;
    chapters.push({
      id: `ch-${index + 1}`,
      title:
        titles.get(filePath) ??
        firstHeading(rawBody) ??
        (options.fallbackTitle ? `${options.fallbackTitle}` : `Chapter ${index + 1}`),
      html,
      wordCount: estimateWordCount(htmlToPlainText(html)),
    });
  }

  if (chapters.length === 0) {
    throw new Error('No readable chapters were found in this EPUB.');
  }

  const description = metaText(opf, 'description');
  return {
    title: metaText(opf, 'title') ?? options.fallbackTitle ?? 'Imported book',
    author: metaText(opf, 'creator'),
    description: description ? htmlToPlainText(description) : null,
    language: metaText(opf, 'language'),
    chapters,
    cover: findCover(opf, manifest, files, opfDir),
  };
}

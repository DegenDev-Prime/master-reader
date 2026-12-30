import { File, Paths } from 'expo-file-system';
import { strFromU8 } from 'fflate';

import { useSettingsStore } from '@/stores/settings';

import { parseEpub } from './epub';
import { parseOpdsFeed, type OpdsEntry } from './opds';
import { splitTxtChapters } from './txt';
import { storeLocalBook, type ImportedBook } from './local-books';

export { LOCAL_SOURCE_ID, isLocalNovel, localStoryId } from './local-books';
export type { ImportedBook } from './local-books';
export type { EpubBook, EpubChapter } from './epub';
export type { OpdsEntry } from './opds';

const EPUB_MIME = ['application/epub+zip'];
const TXT_MIME = ['text/plain', 'application/octet-stream', '*/*'];

export type ImportFormat = 'epub' | 'txt';

/** Opens the system picker and imports one EPUB or TXT file. Returns null when canceled. */
export async function importFromPicker(format: ImportFormat): Promise<ImportedBook | null> {
  const mimeTypes = format === 'epub' ? EPUB_MIME : TXT_MIME;
  const result = await File.pickFileAsync({ mimeTypes });
  if (result.canceled) return null;

  const file = result.result;
  const bytes = await file.bytes();
  return importFromBytes(format, bytes, fallbackTitle(file.name));
}

function fallbackTitle(name: string): string {
  return name.replace(/\.[^.]+$/, '') || 'Imported book';
}

/** Imports bytes of a known format into the library. */
export async function importFromBytes(
  format: ImportFormat,
  bytes: Uint8Array,
  title: string,
): Promise<ImportedBook> {
  if (format === 'txt') {
    const text = strFromU8(bytes);
    const chapters = splitTxtChapters(text, title);
    return storeLocalBook({ title, author: null, description: null, language: null, chapters });
  }

  return storeLocalBook(parseEpub(bytes, { fallbackTitle: title }));
}

export async function addOpdsCatalog(url: string): Promise<void> {
  const normalized = normalizeCatalogUrl(url);
  const state = useSettingsStore.getState();
  const current = state.settings.opdsCatalogs;
  if (current.includes(normalized)) return;
  await state.setSetting('opdsCatalogs', [...current, normalized]);
}

export async function removeOpdsCatalog(url: string): Promise<void> {
  const state = useSettingsStore.getState();
  await state.setSetting(
    'opdsCatalogs',
    state.settings.opdsCatalogs.filter((item) => item !== url),
  );
}

/** Accepts bare hosts ("example.com/opds") by prefixing https://. */
export function normalizeCatalogUrl(input: string): string {
  const trimmed = input.trim();
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  return withScheme.replace(/\/+$/, '');
}

/** Fetches and parses one catalog feed. */
export async function fetchOpdsCatalog(url: string): Promise<ReturnType<typeof parseOpdsFeed>> {
  const response = await fetch(url, {
    headers: { accept: 'application/atom+xml, application/xml, text/xml' },
  });
  if (!response.ok) {
    throw new Error(`The catalog returned HTTP ${response.status}.`);
  }
  return parseOpdsFeed(await response.text(), url);
}

/** Downloads an OPDS entry's EPUB to cache and imports it. */
export async function importOpdsEntry(
  entry: Pick<OpdsEntry, 'title' | 'downloadUrl'>,
): Promise<ImportedBook> {
  if (!entry.downloadUrl || !/^https?:\/\//i.test(entry.downloadUrl)) {
    throw new Error('This catalog entry has no downloadable file.');
  }

  const name = `opds-${Date.now()}.epub`;
  const file = new File(Paths.cache, name);
  const downloaded = await File.downloadFileAsync(entry.downloadUrl, file, { idempotent: true });
  if (!downloaded?.exists) {
    throw new Error('The EPUB download failed.');
  }

  try {
    return await importFromBytes('epub', await downloaded.bytes(), entry.title);
  } finally {
    if (downloaded.exists) downloaded.delete();
  }
}

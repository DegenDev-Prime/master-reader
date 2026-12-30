import { beforeEach, describe, expect, it, vi } from 'vitest';
import { strToU8, zipSync } from 'fflate';

import { importFromBytes } from './index';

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

vi.mock('@/stores/settings', () => ({
  useSettingsStore: {
    getState: () => ({ settings: { opdsCatalogs: [] } }),
  },
}));

function tinyEpub(): Uint8Array {
  const chapter = [
    '<?xml version="1.0"?>',
    '<html xmlns="http://www.w3.org/1999/xhtml">',
    '<body><p>Hello imported world.</p></body>',
    '</html>',
  ].join('');
  return zipSync({
    mimetype: strToU8('application/epub+zip'),
    'META-INF/container.xml': strToU8(
      [
        '<?xml version="1.0"?>',
        '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container">',
        '<rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles>',
        '</container>',
      ].join(''),
    ),
    'content.opf': strToU8(
      [
        '<?xml version="1.0"?>',
        '<package xmlns="http://www.idpf.org/2007/opf" version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/">',
        '<metadata><dc:title>Pipeline Book</dc:title><dc:creator>Ada</dc:creator></metadata>',
        '<manifest><item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/></manifest>',
        '<spine><itemref idref="c1"/></spine>',
        '</package>',
      ].join(''),
    ),
    'ch1.xhtml': strToU8(chapter),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('importFromBytes', () => {
  it('runs the full EPUB pipeline: parse -> store -> library entry', async () => {
    const result = await importFromBytes('epub', tinyEpub(), 'Pipeline Book');

    expect(result.novel.title).toBe('Pipeline Book');
    expect(result.novel.sourceId).toBe('local');
    expect(result.chapterCount).toBe(1);

    expect(m.novelUpsert).toHaveBeenCalledTimes(1);
    expect(m.upsertMetadata).toHaveBeenCalledTimes(1);
    expect(m.setContent).toHaveBeenCalledTimes(1);
    expect(m.libraryAdd).toHaveBeenCalledWith('local', 'pipeline-book');
  });

  it('runs the full TXT pipeline with chapter splitting', async () => {
    const text = 'Chapter 1\n\nfirst\n\nChapter 2\n\nsecond';
    const result = await importFromBytes('txt', strToU8(text), 'Txt Book');

    expect(result.chapterCount).toBe(2);
    expect(m.setContent).toHaveBeenCalledTimes(2);
    expect(m.libraryAdd).toHaveBeenCalledWith('local', 'txt-book');
  });

  it('propagates clear errors for invalid EPUB bytes', async () => {
    await expect(importFromBytes('epub', strToU8('junk'), 'Bad Book')).rejects.toThrow(
      /not a valid EPUB/,
    );
    expect(m.libraryAdd).not.toHaveBeenCalled();
  });
});

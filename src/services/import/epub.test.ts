import { describe, expect, it } from 'vitest';
import { strToU8, unzipSync, zipSync } from 'fflate';

import { parseEpub } from './epub';

function xml(text: string): Uint8Array {
  return strToU8(text);
}

const CONTAINER = [
  '<?xml version="1.0"?>',
  '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">',
  '  <rootfiles>',
  '    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>',
  '  </rootfiles>',
  '</container>',
].join('');

function chapterXhtml(title: string, body: string): string {
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<html xmlns="http://www.w3.org/1999/xhtml">',
    `<head><title>${title}</title></head>`,
    `<body><h1>${title}</h1>${body}</body>`,
    '</html>',
  ].join('');
}

function contentOpf(chapters: { id: string; file: string }[]): string {
  const manifest = chapters
    .map(
      (chapter) =>
        `    <item id="${chapter.id}" href="text/${chapter.file}" media-type="application/xhtml+xml"/>`,
    )
    .join('\n');
  const spine = chapters.map((chapter) => `    <itemref idref="${chapter.id}"/>`).join('\n');
  return [
    '<?xml version="1.0"?>',
    '<package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="book-id" xmlns:dc="http://purl.org/dc/elements/1.1/">',
    '  <metadata>',
    '    <dc:identifier id="book-id">urn:uuid:test-book</dc:identifier>',
    '    <dc:title>The Test Book</dc:title>',
    '    <dc:creator>A. Author</dc:creator>',
    '    <dc:language>en</dc:language>',
    '    <dc:description>A book used by tests.</dc:description>',
    '    <meta name="cover" content="cover-image"/>',
    '  </metadata>',
    '  <manifest>',
    manifest,
    '    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>',
    '    <item id="cover-image" href="images/cover.jpg" media-type="image/jpeg"/>',
    '  </manifest>',
    '  <spine toc="ncx">',
    spine,
    '  </spine>',
    '</package>',
  ].join('\n');
}

function tocNcx(chapters: { id: string; file: string; title: string }[]): string {
  const points = chapters
    .map((chapter, index) =>
      [
        `    <navPoint id="nav${index + 1}" playOrder="${index + 1}">`,
        `      <navLabel><text>${chapter.title}</text></navLabel>`,
        `      <content src="text/${chapter.file}"/>`,
        '    </navPoint>',
      ].join('\n'),
    )
    .join('\n');
  return [
    '<?xml version="1.0"?>',
    '<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">',
    '  <head>',
    '    <meta name="dtb:uid" content="urn:uuid:test-book"/>',
    '  </head>',
    '  <docTitle><text>The Test Book</text></docTitle>',
    '  <navMap>',
    points,
    '  </navMap>',
    '</ncx>',
  ].join('');
}

function buildEpub(
  chapters: { id: string; file: string; title: string; body: string }[],
): Uint8Array {
  const files: Record<string, Uint8Array> = {
    mimetype: xml('application/epub+zip'),
    'META-INF/container.xml': xml(CONTAINER),
    'OEBPS/content.opf': xml(contentOpf(chapters)),
    'OEBPS/toc.ncx': xml(tocNcx(chapters)),
    'OEBPS/images/cover.jpg': new Uint8Array([1, 2, 3]),
  };
  for (const chapter of chapters) {
    files[`OEBPS/text/${chapter.file}`] = xml(chapterXhtml(chapter.title, chapter.body));
  }
  return zipSync(files);
}

describe('parseEpub', () => {
  it('parses metadata, spine order, NCX titles and chapter bodies', () => {
    const bytes = buildEpub([
      { id: 'c1', file: 'ch1.xhtml', title: 'Chapter One', body: '<p>First body.</p>' },
      {
        id: 'c2',
        file: 'ch2.xhtml',
        title: 'Chapter Two',
        body: '<p>Second <em>body</em>.</p><p>More.</p>',
      },
    ]);

    const book = parseEpub(bytes);

    expect(book.title).toBe('The Test Book');
    expect(book.author).toBe('A. Author');
    expect(book.description).toBe('A book used by tests.');
    expect(book.language).toBe('en');
    expect(book.cover).toEqual({ mime: 'image/jpeg', bytes: new Uint8Array([1, 2, 3]) });

    expect(book.chapters.map((chapter) => chapter.id)).toEqual(['ch-1', 'ch-2']);
    expect(book.chapters.map((chapter) => chapter.title)).toEqual(['Chapter One', 'Chapter Two']);
    expect(book.chapters[0].html).toContain('First body.');
    expect(book.chapters[1].html).toContain('<em>body</em>');
    expect(book.chapters[0].wordCount).toBeGreaterThan(0);
  });

  it('sanitizes chapter HTML to the reader subset', () => {
    const bytes = buildEpub([
      {
        id: 'c1',
        file: 'ch1.xhtml',
        title: 'Chapter One',
        body: '<p>Text<script>alert(1)</script></p><img src="../images/cover.jpg" alt="pic"/>',
      },
    ]);

    const book = parseEpub(bytes);
    const html = book.chapters[0].html;

    expect(html).not.toContain('script');
    // Internal EPUB image refs are not valid http(s), so they are dropped.
    expect(html).not.toContain('src');
    expect(html).toContain('Text');
  });

  it('falls back to the first heading when the TOC omits a chapter', () => {
    const bytes = buildEpub([
      { id: 'c1', file: 'ch1.xhtml', title: 'Not in toc', body: '<p>Body.</p>' },
    ]);
    const files = { ...unzipEntries(bytes) };
    // Empty the navMap so the heading fallback kicks in.
    files['OEBPS/toc.ncx'] = xml(tocNcx([]));

    const book = parseEpub(zipSync(files));
    expect(book.chapters[0].title).toBe('Not in toc');
  });

  it('supports EPUB 3 nav documents for titles', () => {
    const files: Record<string, Uint8Array> = {
      mimetype: xml('application/epub+zip'),
      'META-INF/container.xml': xml(CONTAINER),
      'OEBPS/content.opf': xml(
        [
          '<?xml version="1.0"?>',
          '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id" xmlns:dc="http://purl.org/dc/elements/1.1/">',
          '  <metadata><dc:title>Nav Book</dc:title><dc:identifier id="book-id">x</dc:identifier></metadata>',
          '  <manifest>',
          '    <item id="c1" href="text/ch1.xhtml" media-type="application/xhtml+xml"/>',
          '    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
          '  </manifest>',
          '  <spine>',
          '    <itemref idref="c1"/>',
          '  </spine>',
          '</package>',
        ].join(''),
      ),
      'OEBPS/nav.xhtml': xml(
        [
          '<?xml version="1.0"?>',
          '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="urn:oasis:names:tc:opendocument:xmlns:epub">',
          '<body><nav epub:type="toc"><ol><li><a href="text/ch1.xhtml">The Nav Title</a></li></ol></nav></body>',
          '</html>',
        ].join(''),
      ),
      'OEBPS/text/ch1.xhtml': xml(chapterXhtml('Ignored heading', '<p>Body.</p>')),
    };

    const book = parseEpub(zipSync(files));
    expect(book.chapters[0].title).toBe('The Nav Title');
  });

  it('throws on non-EPUB bytes', () => {
    expect(() => parseEpub(strToU8('plain text, not a zip'))).toThrow(/not a valid EPUB/);
  });

  it('throws on DRM-protected EPUBs', () => {
    const files = { mimetype: xml('application/epub+zip') };
    const bytes = zipSync(files);
    const withDrm = zipSync({ ...unzipEntries(bytes), 'META-INF/rights.xml': xml('<rights/>') });
    expect(() => parseEpub(withDrm)).toThrow(/DRM/);
  });

  it('throws when the container or OPF is missing', () => {
    expect(() => parseEpub(zipSync({ 'a.txt': xml('hi') }))).toThrow(/not a valid EPUB/);
    expect(() => parseEpub(zipSync({ 'META-INF/container.xml': xml('<container/>') }))).toThrow(
      /missing its package document/,
    );
  });

  it('throws when no readable chapters exist', () => {
    const bytes = zipSync({
      mimetype: xml('application/epub+zip'),
      'META-INF/container.xml': xml(CONTAINER),
      'OEBPS/content.opf': xml(
        [
          '<?xml version="1.0"?>',
          '<package xmlns="http://www.idpf.org/2007/opf" version="2.0">',
          '  <metadata/>',
          '  <manifest>',
          '    <item id="c1" href="text/ch1.xhtml" media-type="application/xhtml+xml"/>',
          '  </manifest>',
          '  <spine><itemref idref="c1"/></spine>',
          '</package>',
        ].join(''),
      ),
      'OEBPS/text/ch1.xhtml': xml(
        '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><body></body></html>',
      ),
    });
    expect(() => parseEpub(bytes)).toThrow(/No readable chapters/);
  });
});

function unzipEntries(bytes: Uint8Array): Record<string, Uint8Array> {
  return unzipSync(bytes);
}

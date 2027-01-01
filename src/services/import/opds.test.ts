import { describe, expect, it } from 'vitest';

import { parseOpdsFeed } from './opds';

const FEED_URL = 'https://catalog.example.com/opds';

function feed(entries: string): string {
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<feed xmlns="http://www.w3.org/2005/Atom" xmlns:opds="http://opds-spec.org/2010/catalog">',
    '  <id>urn:uuid:catalog</id>',
    '  <title>Test Catalog</title>',
    `  ${entries}`,
    '</feed>',
  ].join('\n');
}

function entry(id: string, title: string, links: string, extra = ''): string {
  return [
    '  <entry>',
    `    <id>${id}</id>`,
    `    <title>${title}</title>`,
    ...(extra ? [extra] : []),
    links,
    '  </entry>',
  ].join('\n');
}

describe('parseOpdsFeed', () => {
  it('parses entries with EPUB acquisition links preferred', () => {
    const xml = feed(
      entry(
        'urn:uuid:1',
        'Book One',
        [
          '    <link rel="http://opds-spec.org/acquisition" href="/books/1.epub" type="application/epub+zip"/>',
          '    <link rel="http://opds-spec.org/acquisition" href="/books/1.mobi" type="application/x-mobipocket-ebook"/>',
        ].join('\n'),
        ['    <author><name>Jane Doe</name></author>', '    <summary>A fine book.</summary>'].join(
          '\n',
        ),
      ),
    );

    const catalog = parseOpdsFeed(xml, FEED_URL);

    expect(catalog.title).toBe('Test Catalog');
    expect(catalog.entries).toHaveLength(1);
    const parsed = catalog.entries[0];
    expect(parsed.title).toBe('Book One');
    expect(parsed.author).toBe('Jane Doe');
    expect(parsed.summary).toBe('A fine book.');
    // Absolute against the feed URL.
    expect(parsed.downloadUrl).toBe('https://catalog.example.com/books/1.epub');
    expect(parsed.acquisition).toHaveLength(2);
  });

  it('resolves relative links against the feed URL', () => {
    const xml = feed(
      entry(
        'urn:uuid:2',
        'Book Two',
        '    <link rel="http://opds-spec.org/acquisition" href="downloads/2.epub" type="application/epub+zip"/>',
      ),
    );
    const catalog = parseOpdsFeed(xml, 'https://cdn.example.com/feed.xml');
    expect(catalog.entries[0].downloadUrl).toBe('https://cdn.example.com/downloads/2.epub');
  });

  it('skips entries without acquisition links or titles', () => {
    const xml = feed(
      [
        entry('urn:uuid:3', 'No links', ''),
        entry(
          'urn:uuid:4',
          '',
          '    <link rel="http://opds-spec.org/acquisition" href="/4.epub" type="application/epub+zip"/>',
        ),
        entry(
          'urn:uuid:5',
          'Nav link only',
          '    <link rel="alternate" href="/page/5" type="text/html"/>',
        ),
      ].join('\n'),
    );
    const catalog = parseOpdsFeed(xml, FEED_URL);
    expect(catalog.entries).toHaveLength(0);
  });

  it('ignores non-http acquisition links', () => {
    const xml = feed(
      entry(
        'urn:uuid:6',
        'Unsafe link',
        '    <link rel="http://opds-spec.org/acquisition" href="file:///etc/passwd" type="application/epub+zip"/>',
      ),
    );
    expect(parseOpdsFeed(xml, FEED_URL).entries).toHaveLength(0);
  });

  it('throws on non-Atom documents', () => {
    expect(() => parseOpdsFeed('<html><body>nope</body></html>', FEED_URL)).toThrow(/OPDS/);
    expect(() => parseOpdsFeed('not xml at all', FEED_URL)).toThrow(/OPDS/);
  });
});

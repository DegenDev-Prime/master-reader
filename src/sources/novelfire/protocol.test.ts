import { describe, expect, it } from 'vitest';

import {
  authorPath,
  authorUrl,
  bookPath,
  chapterIdFromNumber,
  chapterNumberFromId,
  chapterPath,
  chapterRedirectTarget,
  chaptersPath,
  isChapterInterstitial,
} from './protocol';

describe('novelfire protocol', () => {
  it('builds author profile paths and urls', () => {
    expect(authorPath('guiltythree')).toBe('/author/guiltythree');
    expect(authorUrl('guiltythree')).toBe('https://novelphoenix.com/author/guiltythree');
  });

  it('builds Novel Phoenix novel and chapter paths', () => {
    expect(bookPath('shadow-slave')).toBe('/novel/shadow-slave');
    expect(chaptersPath('shadow-slave', 2)).toBe('/novel/shadow-slave/chapters?page=2');
    expect(chapterPath('shadow-slave', 7)).toBe('/novel/shadow-slave/chapter-7');
  });
  it('maps numeric chapter ids', () => {
    expect(chapterIdFromNumber(12)).toBe('12');
    expect(chapterNumberFromId('12')).toBe(12);
    expect(chapterNumberFromId('p12')).toBeNull();
    expect(chapterNumberFromId('0')).toBeNull();
  });

  it('extracts and unescapes a mirror redirect target on an allowed host', () => {
    const html =
      '<html><script>setTimeout(() => { window.location.href = "https:\\/\\/novelphoenix.com\\/novel\\/a\\/chapter-1?noti=1"; }, 5);</script></html>';

    expect(chapterRedirectTarget(html)).toBe('https://novelphoenix.com/novel/a/chapter-1?noti=1');
    expect(isChapterInterstitial(html)).toBe(true);
  });

  it('ignores redirect targets outside the allowed HTTPS hosts', () => {
    const hostile =
      '<html><script>window.location.href = "https:\\/\\/evil.example\\/chapter-1";</script></html>';
    const insecure =
      '<html><script>window.location.href = "http:\\/\\/novelphoenix.com\\/chapter-1";</script></html>';
    const credentials =
      '<html><script>window.location.href = "https:\\/\\/user@novelphoenix.com\\/chapter-1";</script></html>';

    expect(chapterRedirectTarget(hostile)).toBeNull();
    expect(chapterRedirectTarget(insecure)).toBeNull();
    expect(chapterRedirectTarget(credentials)).toBeNull();
    expect(isChapterInterstitial(hostile)).toBe(false);
  });

  it('does not treat a real chapter as an interstitial', () => {
    const html = '<html><div id="content"><p>novelphoenix.com is mentioned.</p></div></html>';
    expect(isChapterInterstitial(html)).toBe(false);
  });
});

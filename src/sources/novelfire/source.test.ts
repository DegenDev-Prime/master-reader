import { describe, expect, it } from 'vitest';

import { loadTextFixture } from '@/test-utils/fixtures';
import { HttpClient, type FetchLike } from '../transport';
import { NovelFireSource } from './index';

const author = () => loadTextFixture('author.html', 'novelfire');
const listing = () => loadTextFixture('listing.html', 'novelfire');
const book = () => loadTextFixture('book.html', 'novelfire');
const chapters = () => loadTextFixture('chapters.html', 'novelfire');
const chapter = () => loadTextFixture('chapter.html', 'novelfire');

const routes: Record<string, () => string> = {
  '/author/guiltythree': author,
  '/novel/shadow-slave/chapters': chapters,
  '/novel/shadow-slave/chapter-': chapter,
  '/novel/shadow-slave': book,
  '/genre-all/sort-new': listing,
  '/genre-all/sort-popular': listing,
  '/genre-fantasy': listing,
  '/search': listing,
};

function createSource(fetchImpl?: FetchLike) {
  const calls: string[] = [];
  const fetch: FetchLike =
    fetchImpl ??
    (async (url) => {
      calls.push(url);
      for (const [needle, responder] of Object.entries(routes)) {
        if (url.includes(needle)) {
          return new Response(responder(), {
            status: 200,
            headers: { 'content-type': 'text/html' },
          });
        }
      }
      return new Response('not found', { status: 404 });
    });

  const http = new HttpClient({
    baseUrl: 'https://novelphoenix.com',
    userAgent: 'test',
    fetch,
    retries: 0,
    sleep: async () => {},
  });

  return { source: new NovelFireSource({ http }), calls };
}

describe('NovelFireSource', () => {
  it('advertises its capabilities', () => {
    const { source } = createSource();
    expect(source.info.id).toBe('novelfire');
    expect(source.info.name).toBe('Novel Phoenix');
    expect(source.info.baseUrl).toBe('https://novelphoenix.com');
    expect(source.info.capabilities).toEqual(
      expect.arrayContaining(['popular', 'latest', 'search', 'categories', 'authors']),
    );
    expect(source.isLoggedIn()).toBe(false);
  });

  it('maps the popular listing', async () => {
    const { source, calls } = createSource();
    const result = await source.getPopular();
    expect(result.items).toHaveLength(3);
    expect(result.items[0].title).toBe('Shadow Slave');
    expect(calls[0]).toContain('/genre-all/sort-popular');
  });

  it('maps the latest listing', async () => {
    const { source, calls } = createSource();
    await source.getLatest({ page: 2 });
    expect(calls[0]).toContain('/genre-all/sort-new');
    expect(calls[0]).toContain('page=2');
  });

  it('browses a genre when a category is supplied', async () => {
    const { source, calls } = createSource();
    await source.getPopular({ category: 'fantasy' });
    expect(calls[0]).toContain('/genre-fantasy/sort-popular');
  });

  it('searches by keyword', async () => {
    const { source, calls } = createSource();
    const result = await source.search({ query: 'shadow' });
    expect(result.items).toHaveLength(3);
    expect(calls[0]).toContain('/search');
    expect(calls[0]).toContain('keyword=shadow');
  });

  it('returns an empty page when searching without a query', async () => {
    const { source, calls } = createSource();
    const result = await source.search({});
    expect(result.items).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it('maps a genre search without a query', async () => {
    const { source, calls } = createSource();
    const result = await source.search({ categories: ['fantasy'] });
    expect(result.items).toHaveLength(3);
    expect(calls[0]).toContain('/genre-fantasy');
  });

  it('returns metadata without fetching the chapter list', async () => {
    const { source, calls } = createSource();
    const details = await source.getStory('shadow-slave');

    expect(details?.title).toBe('Shadow Slave');
    expect(details?.authorName).toBe('Guiltythree');
    expect(details?.rating).toBe(4.5);
    expect(details?.status).toBe('ongoing');
    expect(details?.views).toBe(76_700_000);
    expect(details?.pages).toBeUndefined();
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('/novel/shadow-slave');
    expect(calls[0]).not.toContain('/chapters');
  });

  it('fetches an author page', async () => {
    const { source, calls } = createSource();
    const result = await source.getAuthor('guiltythree');

    expect(result?.author).toMatchObject({
      sourceId: 'novelfire',
      id: 'guiltythree',
      name: 'Guiltythree',
      url: 'https://novelphoenix.com/author/guiltythree',
      bio: null,
      avatarUrl: null,
    });
    expect(result?.stories.items.map((story) => story.id)).toEqual([
      'shadow-slave',
      'free-fall-pyramid-of-gold',
    ]);
    expect(result?.stories.items[0].authorId).toBe('guiltythree');
    expect(result?.stories.page).toBe(1);
    expect(result?.stories.hasNext).toBe(false);
    expect(calls[0]).toContain('/author/guiltythree');
  });

  it('requests the author page number', async () => {
    const { source, calls } = createSource();
    const result = await source.getAuthor('guiltythree', { page: 2 });

    expect(result?.stories.page).toBe(2);
    expect(result?.stories.hasNext).toBe(false);
    expect(calls[0]).toContain('page=2');
  });

  it('returns null for an empty author id without a request', async () => {
    const { source, calls } = createSource();
    await expect(source.getAuthor('  ')).resolves.toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('lists every chapter across the chapter-list pages', async () => {
    const { source } = createSource();
    const list = await source.getChapterList('shadow-slave');
    expect(list.map((chapter) => chapter.id)).toEqual(['1', '2', '3']);
    expect(list.map((chapter) => chapter.number)).toEqual([1, 2, 3]);
    expect(list[0].url).toBe('https://novelphoenix.com/novel/shadow-slave/chapter-1');
    expect(typeof list[0].publishedAt).toBe('number');
    expect(list[0].publishedAt).toBeLessThan(Date.now() / 1000 - 3 * 365 * 24 * 60 * 60);
  });

  it('fetches a chapter content lazily', async () => {
    const { source, calls } = createSource();
    const content = await source.getChapterContent('shadow-slave', '1');
    expect(content).toContain('frail-looking young man');
    expect(calls[0]).toBe('https://novelphoenix.com/novel/shadow-slave/chapter-1');
  });

  it('retries once when a chapter comes back without content', async () => {
    let chapterCalls = 0;
    const fetchImpl: FetchLike = async (url) => {
      if (url.includes('/novel/shadow-slave/chapter-1')) {
        chapterCalls += 1;
        const body =
          chapterCalls === 1
            ? '<html><body><h1>Chapter 1</h1><div id="content"></div></body></html>'
            : chapter();
        return new Response(body, { status: 200, headers: { 'content-type': 'text/html' } });
      }
      return new Response('not found', { status: 404 });
    };
    const { source } = createSource(fetchImpl);

    const content = await source.getChapterContent('shadow-slave', '1');
    expect(chapterCalls).toBe(2);
    expect(content).toContain('frail-looking young man');
  });

  it('follows the mirror interstitial to the allowed mirror host', async () => {
    const interstitial =
      '<html><head><title>Loading...</title></head><body>' +
      '<script>window.location.href = "https:\\/\\/novelphoenix.com\\/novel\\/shadow-slave\\/chapter-1";</script>' +
      '</body></html>';
    let calls = 0;
    const fetchImpl: FetchLike = async (url) => {
      if (url.includes('novelphoenix.com')) {
        calls += 1;
        return new Response(calls === 1 ? interstitial : chapter(), {
          status: 200,
          headers: { 'content-type': 'text/html' },
        });
      }
      return new Response('not found', { status: 404 });
    };
    const { source } = createSource(fetchImpl);

    const content = await source.getChapterContent('shadow-slave', '1');
    expect(calls).toBe(2);
    expect(content).toContain('frail-looking young man');
  });

  it('follows a redirect page with a query string on the allowed mirror host', async () => {
    const interstitial =
      '<html><head><title>Loading...</title></head><body>' +
      '<script>setTimeout(() => { window.location.href = "https:\\/\\/novelphoenix.com\\/novel\\/shadow-slave\\/chapter-1?noti=1"; }, 5);</script>' +
      '</body></html>';
    let calls = 0;
    const fetchImpl: FetchLike = async (url) => {
      if (url.includes('novelphoenix.com')) {
        calls += 1;
        return new Response(calls === 1 ? interstitial : chapter(), {
          status: 200,
          headers: { 'content-type': 'text/html' },
        });
      }
      return new Response('not found', { status: 404 });
    };
    const { source } = createSource(fetchImpl);

    const content = await source.getChapterContent('shadow-slave', '1');
    expect(calls).toBe(2);
    expect(content).toContain('frail-looking young man');
  });

  it('falls back to the canonical mirror path for third-party redirect targets', async () => {
    const interstitial =
      '<html><head><title>Loading...</title></head><body>' +
      '<script>window.location.href = "https:\\/\\/evil.example\\/novel\\/shadow-slave\\/chapter-1";</script>' +
      '</body></html>';
    const seen: string[] = [];
    const fetchImpl: FetchLike = async (url) => {
      seen.push(url);
      if (seen.length === 1) {
        return new Response(interstitial, {
          status: 200,
          headers: { 'content-type': 'text/html' },
        });
      }
      return new Response(chapter(), { status: 200, headers: { 'content-type': 'text/html' } });
    };
    const { source } = createSource(fetchImpl);

    const content = await source.getChapterContent('shadow-slave', '1');
    expect(seen).toHaveLength(2);
    expect(seen[1]).toBe('https://novelphoenix.com/novel/shadow-slave/chapter-1');
    expect(content).toContain('frail-looking young man');
  });

  it('does not refetch a mirror mention inside a real chapter', async () => {
    const mentionsMirror =
      '<html><body><div id="content"><p>novelphoenix.com has nothing on this.</p></div></body></html>';
    const fetchImpl: FetchLike = async (url) => {
      if (url.includes('novelphoenix.com')) {
        return new Response(mentionsMirror, {
          status: 200,
          headers: { 'content-type': 'text/html' },
        });
      }
      return new Response('not found', { status: 404 });
    };
    const { source } = createSource(fetchImpl);

    const content = await source.getChapterContent('shadow-slave', '1');
    expect(content).toContain('nothing on this');
  });

  it('lists genres and reports no tags', async () => {
    const { source } = createSource();
    await expect(source.getTags()).resolves.toEqual([]);
    const categories = await source.getCategories();
    expect(categories.length).toBeGreaterThan(10);
    expect(categories).toContainEqual({ id: 'fantasy', name: 'Fantasy' });
  });
});

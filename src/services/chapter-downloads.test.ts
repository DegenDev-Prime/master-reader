import { beforeEach, describe, expect, it, vi } from 'vitest';

import { downloadChapterRange, removeNovelDownloads } from './chapter-downloads';

const m = vi.hoisted(() => ({
  getChapterHtml: vi.fn(),
  chapterCounts: vi.fn(),
  downloadsUpsert: vi.fn(),
  downloadsRemove: vi.fn(),
  chapterDownloadsSetStatus: vi.fn(),
  chapterDownloadsRemove: vi.fn(),
  chapterDownloadsCounts: vi.fn(),
  chapterRemoveContent: vi.fn(),
  pagesRemove: vi.fn(),
}));

vi.mock('./novel-catalog', () => ({
  getChapterHtml: (...args: unknown[]) => m.getChapterHtml(...args),
}));

vi.mock('@/db/repositories/chapter-downloads', () => ({
  chapterDownloadsRepository: {
    setStatus: (...args: unknown[]) => m.chapterDownloadsSetStatus(...args),
    remove: (...args: unknown[]) => m.chapterDownloadsRemove(...args),
    counts: (...args: unknown[]) => m.chapterDownloadsCounts(...args),
  },
}));

vi.mock('@/db/repositories/chapters', () => ({
  chapterRepository: {
    counts: (...args: unknown[]) => m.chapterCounts(...args),
    removeContent: (...args: unknown[]) => m.chapterRemoveContent(...args),
  },
}));

vi.mock('@/db/repositories/downloads', () => ({
  downloadsRepository: {
    upsert: (...args: unknown[]) => m.downloadsUpsert(...args),
    remove: (...args: unknown[]) => m.downloadsRemove(...args),
  },
}));

vi.mock('@/db/repositories/pages', () => ({
  pagesRepository: { remove: (...args: unknown[]) => m.pagesRemove(...args) },
}));

beforeEach(() => {
  vi.clearAllMocks();
  m.chapterCounts.mockResolvedValue({ total: 2, downloaded: 0, orphaned: 0, read: 0 });
  m.downloadsUpsert.mockResolvedValue(undefined);
  m.downloadsRemove.mockResolvedValue(undefined);
  m.chapterDownloadsSetStatus.mockResolvedValue(undefined);
  m.chapterDownloadsRemove.mockResolvedValue(undefined);
  m.chapterRemoveContent.mockResolvedValue(undefined);
  m.pagesRemove.mockResolvedValue(undefined);
});

describe('downloadChapterRange', () => {
  it('marks the novel completed when every chapter succeeds', async () => {
    m.getChapterHtml.mockResolvedValue('<p>ok</p>');
    m.chapterDownloadsCounts.mockResolvedValue({ completed: 2, failed: 0, bytes: 8 });
    m.chapterCounts.mockResolvedValue({ total: 2, downloaded: 2, orphaned: 0, read: 0 });

    const result = await downloadChapterRange('a', '1', ['c1', 'c2']);

    expect(result).toEqual({ completed: 2, failed: 0, total: 2 });
    const final = m.downloadsUpsert.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    expect(final.status).toBe('completed');
    expect(final.error).toBeNull();
  });

  it('keeps a novel with downloaded content out of the failed state', async () => {
    m.getChapterHtml.mockResolvedValueOnce('<p>ok</p>').mockRejectedValueOnce(new Error('offline'));
    m.chapterDownloadsCounts.mockResolvedValue({ completed: 1, failed: 1, bytes: 4 });
    m.chapterCounts.mockResolvedValue({ total: 2, downloaded: 1, orphaned: 0, read: 0 });

    await downloadChapterRange('a', '1', ['c1', 'c2']);

    const final = m.downloadsUpsert.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    expect(final.status).toBe('completed');
    expect(final.error).toBe('1 chapter downloads failed.');
  });

  it('fails the novel only when nothing is downloaded', async () => {
    m.getChapterHtml.mockRejectedValue(new Error('offline'));
    m.chapterDownloadsCounts.mockResolvedValue({ completed: 0, failed: 2, bytes: 0 });
    m.chapterCounts.mockResolvedValue({ total: 2, downloaded: 0, orphaned: 0, read: 0 });

    await downloadChapterRange('a', '1', ['c1', 'c2']);

    const final = m.downloadsUpsert.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    expect(final.status).toBe('failed');
  });

  it('clears stale error state when a retry starts', async () => {
    m.getChapterHtml.mockResolvedValue('<p>ok</p>');
    m.chapterDownloadsCounts.mockResolvedValue({ completed: 1, failed: 0, bytes: 4 });

    await downloadChapterRange('a', '1', ['c1']);

    const start = m.downloadsUpsert.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(start.status).toBe('downloading');
    expect(start.error).toBeNull();
    expect(start.completedAt).toBeNull();
  });

  it('reuses the in-flight run for a concurrent second call', async () => {
    let release!: (value: void) => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    m.getChapterHtml.mockImplementation(async () => {
      await gate;
      return '<p>ok</p>';
    });
    m.chapterDownloadsCounts.mockResolvedValue({ completed: 1, failed: 0, bytes: 4 });

    const first = downloadChapterRange('a', '1', ['c1']);
    const second = downloadChapterRange('a', '1', ['c1']);
    release();
    const [a, b] = await Promise.all([first, second]);

    expect(m.getChapterHtml).toHaveBeenCalledTimes(1);
    expect(a).toEqual(b);
  });
});

describe('removeNovelDownloads', () => {
  it('clears chapter downloads, content and the story row together', async () => {
    await removeNovelDownloads('a', '1');

    expect(m.chapterDownloadsRemove).toHaveBeenCalledWith('a', '1');
    expect(m.chapterRemoveContent).toHaveBeenCalledWith('a', '1');
    expect(m.downloadsRemove).toHaveBeenCalledWith('a', '1');
    expect(m.pagesRemove).toHaveBeenCalledWith('a', '1');
  });
});

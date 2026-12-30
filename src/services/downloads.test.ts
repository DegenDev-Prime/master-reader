import { beforeEach, describe, expect, it, vi } from 'vitest';

import { runDownload, retryDownload, removeDownload } from './downloads';

// The service under test talks to repositories and the catalog; both are
// mocked so the orchestration logic runs in Node.
const m = vi.hoisted(() => ({
  ensurePageContents: vi.fn(),
  downloadsList: vi.fn(),
  downloadsGet: vi.fn(),
  downloadsUpsert: vi.fn(),
  downloadsRemove: vi.fn(),
  pagesRemove: vi.fn(),
  chapterDownloadsRemove: vi.fn(),
  storiesUpsert: vi.fn(),
  storiesListByIds: vi.fn(),
  getSource: vi.fn(),
}));

vi.mock('./catalog', () => ({
  ensurePageContents: (...args: unknown[]) => m.ensurePageContents(...args),
}));

vi.mock('./source-manager', () => ({
  getSource: (...args: unknown[]) => m.getSource(...args),
}));

vi.mock('@/db/repositories', () => ({
  downloadsRepository: {
    list: (...args: unknown[]) => m.downloadsList(...args),
    get: (...args: unknown[]) => m.downloadsGet(...args),
    upsert: (...args: unknown[]) => m.downloadsUpsert(...args),
    remove: (...args: unknown[]) => m.downloadsRemove(...args),
  },
  pagesRepository: { remove: (...args: unknown[]) => m.pagesRemove(...args) },
  storiesRepository: {
    upsert: (...args: unknown[]) => m.storiesUpsert(...args),
    listByIds: (...args: unknown[]) => m.storiesListByIds(...args),
  },
}));

vi.mock('@/db/repositories/chapter-downloads', () => ({
  chapterDownloadsRepository: { remove: (...args: unknown[]) => m.chapterDownloadsRemove(...args) },
}));

const pages = [
  { sourceId: 'a', storyId: '1', index: 0, content: 'one' },
  { sourceId: 'a', storyId: '1', index: 1, content: 'two' },
];

const completed = {
  sourceId: 'a',
  storyId: '1',
  status: 'completed' as const,
  totalPages: 2,
  downloadedPages: 2,
  sizeBytes: 6,
  path: null,
  error: null,
  startedAt: 10,
  completedAt: 20,
};

beforeEach(() => {
  vi.clearAllMocks();
  m.ensurePageContents.mockImplementation(
    async (_s: string, _t: string, onProgress?: (done: number, total: number) => void) => {
      onProgress?.(1, 2);
      return pages;
    },
  );
  m.downloadsGet.mockResolvedValue(null);
  m.downloadsUpsert.mockResolvedValue(undefined);
  m.downloadsRemove.mockResolvedValue(undefined);
  m.pagesRemove.mockResolvedValue(undefined);
  m.chapterDownloadsRemove.mockResolvedValue(undefined);
});

describe('runDownload in-flight guard', () => {
  it('runs the download once for concurrent calls', async () => {
    let release!: (value: void) => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    m.ensurePageContents.mockImplementationOnce(async () => {
      await gate;
      return pages;
    });

    const first = runDownload('a', '1');
    const second = runDownload('a', '1');
    release();
    const [a, b] = await Promise.all([first, second]);

    expect(m.ensurePageContents).toHaveBeenCalledTimes(1);
    expect({ ...a, startedAt: 10, completedAt: 20 }).toEqual(completed);
    expect(b).toEqual(a);
  });

  it('clears stale error and completedAt when starting', async () => {
    await runDownload('a', '1');

    const start = m.downloadsUpsert.mock.calls.find(
      (call) => (call[0] as { status: string }).status === 'downloading',
    )?.[0] as Record<string, unknown>;
    expect(start.error).toBeNull();
    expect(start.completedAt).toBeNull();
  });

  it('records the failure with a message on error', async () => {
    m.ensurePageContents.mockRejectedValueOnce(new Error('boom'));

    const result = await runDownload('a', '1');

    expect(result.status).toBe('failed');
    expect(result.error).toBe('boom');
    const failed = m.downloadsUpsert.mock.calls.at(-1)?.[0] as Record<string, unknown>;
    expect(failed.status).toBe('failed');
  });

  it('treats zero pages as a failure', async () => {
    m.ensurePageContents.mockResolvedValueOnce([]);

    const result = await runDownload('a', '1');

    expect(result.status).toBe('failed');
  });
});

describe('retryDownload', () => {
  it('re-queues a failed download and resets stale fields', async () => {
    m.downloadsGet.mockResolvedValue({ ...completed, status: 'failed', error: 'boom' });

    await retryDownload('a', '1');

    expect(m.downloadsUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'queued',
        error: null,
        completedAt: null,
        downloadedPages: 0,
        sizeBytes: null,
      }),
    );
  });

  it('does not clobber a completed download', async () => {
    m.downloadsGet.mockResolvedValue(completed);

    await retryDownload('a', '1');

    expect(m.downloadsUpsert).not.toHaveBeenCalled();
  });

  it('does not re-queue a download that is already running', async () => {
    m.downloadsGet.mockResolvedValue({ ...completed, status: 'downloading' });

    await retryDownload('a', '1');

    expect(m.downloadsUpsert).not.toHaveBeenCalled();
  });

  it('queues a download that does not exist yet', async () => {
    await retryDownload('a', '1');

    expect(m.downloadsUpsert).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'queued', error: null }),
    );
  });
});

describe('removeDownload', () => {
  it('clears downloads, chapter downloads and pages together', async () => {
    await removeDownload('a', '1');

    expect(m.downloadsRemove).toHaveBeenCalledWith('a', '1');
    expect(m.pagesRemove).toHaveBeenCalledWith('a', '1');
    expect(m.chapterDownloadsRemove).toHaveBeenCalledWith('a', '1');
  });

  it('awaits an in-flight run before deleting', async () => {
    let release!: (value: void) => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    m.ensurePageContents.mockImplementationOnce(async () => {
      await gate;
      return pages;
    });

    const running = runDownload('a', '1');
    const removed = removeDownload('a', '1');
    release();
    await Promise.all([running, removed]);

    // The delete calls must come after the run's final completed write.
    const upsertCalls = m.downloadsUpsert.mock.calls.length;
    const removeIndex = m.downloadsRemove.mock.invocationCallOrder[0];
    const lastUpsertIndex = m.downloadsUpsert.mock.invocationCallOrder[upsertCalls - 1];
    expect(removeIndex).toBeGreaterThan(lastUpsertIndex);
  });
});

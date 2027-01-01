import { chapterDownloadsRepository } from '@/db/repositories/chapter-downloads';
import { chapterRepository } from '@/db/repositories/chapters';
import { downloadsRepository } from '@/db/repositories/downloads';
import { pagesRepository } from '@/db/repositories/pages';
import { nowSeconds } from '@/utils/time';

import { getChapterHtml } from './novel-catalog';

export type DownloadProgress = {
  completed: number;
  failed: number;
  total: number;
};

/** Per-novel in-flight chapter downloads, so a range can never double-run. */
const inFlight = new Map<string, Promise<DownloadProgress>>();

function novelKey(sourceId: string, novelId: string): string {
  return `${sourceId}\u0000${novelId}`;
}

export async function downloadChapterRange(
  sourceId: string,
  novelId: string,
  chapterIds: string[],
  options: { onProgress?: (progress: DownloadProgress) => void } = {},
): Promise<DownloadProgress> {
  const key = novelKey(sourceId, novelId);
  const running = inFlight.get(key);
  if (running) return running;

  const run = executeChapterRange(sourceId, novelId, chapterIds, options).finally(() => {
    inFlight.delete(key);
  });
  inFlight.set(key, run);
  return run;
}

async function executeChapterRange(
  sourceId: string,
  novelId: string,
  chapterIds: string[],
  options: { onProgress?: (progress: DownloadProgress) => void },
): Promise<DownloadProgress> {
  const counts = await chapterRepository.counts(sourceId, novelId);
  const startedAt = nowSeconds();

  await downloadsRepository.upsert({
    sourceId,
    storyId: novelId,
    status: 'downloading',
    totalPages: counts.total,
    downloadedPages: counts.downloaded,
    error: null,
    completedAt: null,
    startedAt,
  });

  let completed = 0;
  let failed = 0;

  for (const chapterId of chapterIds) {
    await chapterDownloadsRepository.setStatus(sourceId, novelId, chapterId, 'downloading');
    try {
      const html = await getChapterHtml(sourceId, novelId, chapterId);
      if (!html) throw new Error('The source returned an empty chapter.');
      await chapterDownloadsRepository.setStatus(sourceId, novelId, chapterId, 'completed', {
        bytes: html.length,
      });
      completed += 1;
    } catch (error) {
      failed += 1;
      await chapterDownloadsRepository.setStatus(sourceId, novelId, chapterId, 'failed', {
        error: error instanceof Error ? error.message : 'Download failed.',
      });
    }
    options.onProgress?.({ completed, failed, total: chapterIds.length });
  }

  const finalCounts = await chapterRepository.counts(sourceId, novelId);
  const downloaded = await chapterDownloadsRepository.counts(sourceId, novelId);
  // A novel with any downloaded content stays out of the failed state: an
  // earlier completed download must not be clobbered by a failed retry.
  const allFailed = failed > 0 && completed === 0 && finalCounts.downloaded === 0;
  await downloadsRepository.upsert({
    sourceId,
    storyId: novelId,
    status: allFailed ? 'failed' : 'completed',
    totalPages: finalCounts.total,
    downloadedPages: finalCounts.downloaded,
    sizeBytes: downloaded.bytes,
    error: failed > 0 ? `${failed} chapter downloads failed.` : null,
    startedAt,
    completedAt: nowSeconds(),
  });

  return { completed, failed, total: chapterIds.length };
}

/** Deletes every record of a novel's downloads: rows, statuses and content. */
export async function removeNovelDownloads(sourceId: string, novelId: string): Promise<void> {
  const running = inFlight.get(novelKey(sourceId, novelId));
  if (running) await running.catch(() => undefined);

  await chapterDownloadsRepository.remove(sourceId, novelId);
  await chapterRepository.removeContent(sourceId, novelId);
  await downloadsRepository.remove(sourceId, novelId);
  // Legacy novels migrated from the pages tier keep rows in both stores.
  await pagesRepository.remove(sourceId, novelId);
}

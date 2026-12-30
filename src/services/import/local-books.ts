import { File, Paths } from 'expo-file-system';

import type { Novel, NovelStatus } from '@/models/novel';
import { chapterRepository } from '@/db/repositories/chapters';
import { libraryRepository } from '@/db/repositories/library';
import { novelRepository } from '@/db/repositories/novels';

import type { EpubBook, EpubCover } from './epub';
import { LOCAL_SOURCE_ID } from './local-source';

export { LOCAL_SOURCE_ID, isLocalNovel } from './local-source';

/**
 * Stable library id: same title always maps to the same book, so re-importing
 * a file (or a file re-downloaded from OPDS) updates instead of duplicating.
 */
export function localStoryId(title: string): string {
  const slug = title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return slug || 'imported-book';
}

export type ImportedBook = {
  novel: Novel;
  chapterCount: number;
};

const COVER_MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
};

/** Writes the cover to app storage and returns its file URI, or null when absent. */
export function persistLocalCover(storyId: string, cover: EpubCover | null): string | null {
  if (!cover) return null;
  const ext = COVER_MIME_EXT[cover.mime];
  if (!ext) return null;

  const file = new File(Paths.document, 'local-covers', `${storyId}.${ext}`);
  file.create({ intermediates: true, overwrite: true });
  file.write(cover.bytes);
  return file.uri;
}

/**
 * Persists an imported book as a local novel: story row, chapter rows with
 * content already stored (no downloads needed), and a library entry so it
 * shows on the shelf immediately. Re-import overwrites chapter content by
 * removing the old catalog first; local content is never re-fetched anyway.
 */
export async function storeLocalBook(
  book: Pick<EpubBook, 'title' | 'author' | 'description' | 'language'> & {
    chapters: { id: string; title: string; html: string; wordCount: number }[];
    cover?: EpubCover | null;
    coverUrl?: string | null;
  },
): Promise<ImportedBook> {
  const storyId = localStoryId(book.title);
  const now = Math.floor(Date.now() / 1000);
  const coverUrl = book.coverUrl ?? persistLocalCover(storyId, book.cover ?? null);

  const novel: Novel = {
    sourceId: LOCAL_SOURCE_ID,
    id: storyId,
    title: book.title,
    authorName: book.author ?? null,
    description: book.description ?? null,
    status: 'completed' as NovelStatus,
    lang: book.language ?? null,
    coverUrl,
    chapterCount: book.chapters.length,
    wordCount: book.chapters.reduce((sum, chapter) => sum + chapter.wordCount, 0),
    url: null,
    fetchedAt: now,
    updatedAt: now,
    chaptersSyncedAt: now,
  };

  // Local content is immutable-safe: a re-import replaces the old catalog so
  // chapter ids stay aligned with the new file.
  await chapterRepository.removeForNovel(LOCAL_SOURCE_ID, storyId);
  await novelRepository.upsert(novel);
  await chapterRepository.upsertMetadata(
    book.chapters.map((chapter, index) => ({
      sourceId: LOCAL_SOURCE_ID,
      novelId: storyId,
      id: chapter.id,
      position: index,
      title: chapter.title,
      wordCount: chapter.wordCount,
      number: index + 1,
    })),
  );
  for (const chapter of book.chapters) {
    await chapterRepository.setContent(LOCAL_SOURCE_ID, storyId, chapter.id, {
      html: chapter.html,
      wordCount: chapter.wordCount,
    });
  }
  await novelRepository.markSynced(LOCAL_SOURCE_ID, storyId, book.chapters.length, now);
  await libraryRepository.add(LOCAL_SOURCE_ID, storyId);

  return { novel, chapterCount: book.chapters.length };
}

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';

import * as schema from '@/db/schema';

// Mock @/db/client with an in-memory better-sqlite3 database so the
// repository (which imports db from @/db/client) can be tested in Node.
vi.mock('@/db/client', () => {
  const Database = require('better-sqlite3');
  const { drizzle } = require('drizzle-orm/better-sqlite3');
  const { migrate } = require('drizzle-orm/better-sqlite3/migrator');
  const sqlite = new Database(':memory:');
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: 'src/db/migrations' });
  return { db };
});

// Import after vi.mock so the mocked client is used.
// eslint-disable-next-line import/first
import { db as testDb } from '@/db/client';
import { chapterRepository } from './chapters';

beforeEach(() => {
  testDb.delete(schema.chapters).run();
});

function insertChapter(
  sourceId = 'kemono',
  novelId = 'patreon:123',
  chapterId = 'post-1',
  content: string | null = null,
) {
  testDb
    .insert(schema.chapters)
    .values({
      sourceId,
      novelId,
      id: chapterId,
      position: 0,
      title: 'Chapter 1',
      content,
      orphaned: false,
      updatedAt: 1000,
    })
    .run();
}

function getContent(chapterId = 'post-1'): string | null {
  return (
    testDb
      .select({ content: schema.chapters.content })
      .from(schema.chapters)
      .where(eq(schema.chapters.id, chapterId))
      .get()?.content ?? null
  );
}

describe('chapterRepository.setContent immutability', () => {
  it('sets content when none exists', async () => {
    insertChapter();

    await chapterRepository.setContent('kemono', 'patreon:123', 'post-1', {
      html: '<p>Chapter 1 content</p>',
      wordCount: 3,
    });

    expect(getContent()).toBe('<p>Chapter 1 content</p>');
  });

  it('does not overwrite existing downloaded content on re-sync', async () => {
    insertChapter(undefined, undefined, undefined, 'Original downloaded content.');

    await chapterRepository.setContent('kemono', 'patreon:123', 'post-1', {
      html: '<p>New content from re-sync.</p>',
      wordCount: 5,
    });

    expect(getContent()).toBe('Original downloaded content.');
  });

  it('does not overwrite after a download is re-applied', async () => {
    insertChapter(undefined, undefined, undefined, null);

    await chapterRepository.setContent('kemono', 'patreon:123', 'post-1', {
      html: '<p>First download.</p>',
      wordCount: 2,
    });
    expect(getContent()).toBe('<p>First download.</p>');

    await chapterRepository.setContent('kemono', 'patreon:123', 'post-1', {
      html: '<p>Second download attempt.</p>',
      wordCount: 3,
    });
    expect(getContent()).toBe('<p>First download.</p>');
  });

  it('throws when the chapter is not in the catalog', async () => {
    await expect(
      chapterRepository.setContent('kemono', 'patreon:123', 'missing', {
        html: '<p>content</p>',
      }),
    ).rejects.toThrow(/not in the catalog/);
  });

  it('allows re-setting content after it has been removed', async () => {
    insertChapter(undefined, undefined, undefined, 'Original downloaded content.');

    await chapterRepository.removeContent('kemono', 'patreon:123', ['post-1']);
    expect(getContent()).toBeNull();

    await chapterRepository.setContent('kemono', 'patreon:123', 'post-1', {
      html: '<p>Re-downloaded content.</p>',
      wordCount: 3,
    });
    expect(getContent()).toBe('<p>Re-downloaded content.</p>');
  });
});

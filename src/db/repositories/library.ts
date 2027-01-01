import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';

import type {
  LibraryEntry,
  LibraryShelf,
  ReadingProgress,
  ReadingStatus,
  Story,
} from '@/models/story';
import { coerceReadingStatus } from '@/models/story';
import type { Novel } from '@/models/novel';
import type { ChapterCounts } from './chapters';
import { createId } from '@/utils/id';
import { nowSeconds } from '@/utils/time';

import { db } from '../client';
import { toStory } from '../mappers/story';
import {
  chapterReads,
  chapters,
  libraryEntries,
  libraryShelfItems,
  libraryShelves,
  readingProgress,
  stories,
} from '../schema';
import { toNovel } from './novels';
import { toReadingProgress } from './progress';

type LibraryEntryRow = typeof libraryEntries.$inferSelect;
type LibraryShelfRow = typeof libraryShelves.$inferSelect;

export type LibraryStory = {
  entry: LibraryEntry;
  story: Story | null;
};

export type LibraryNovel = {
  entry: LibraryEntry;
  novel: Novel | null;
  progress: ReadingProgress | null;
  counts: ChapterCounts;
  shelfIds: string[];
};

function libraryKey(sourceId: string, storyId: string): string {
  return `${sourceId}\u0000${storyId}`;
}

function toLibraryEntry(row: LibraryEntryRow): LibraryEntry {
  return {
    sourceId: row.sourceId,
    storyId: row.storyId,
    addedAt: row.addedAt,
    sortOrder: row.sortOrder,
    lastReadAt: row.lastReadAt,
    isUnread: row.isUnread,
    status: coerceReadingStatus(row.status),
  };
}

function toLibraryShelf(row: LibraryShelfRow): LibraryShelf {
  return { id: row.id, name: row.name, createdAt: row.createdAt };
}

export const libraryRepository = {
  async add(sourceId: string, storyId: string): Promise<void> {
    await db
      .insert(libraryEntries)
      .values({ sourceId, storyId, addedAt: nowSeconds() })
      .onConflictDoNothing();
  },

  async listEntries(): Promise<LibraryEntry[]> {
    const rows = await db.select().from(libraryEntries).orderBy(desc(libraryEntries.addedAt));
    return rows.map(toLibraryEntry);
  },

  /** Inserts or overwrites an entry, preserving its timestamps (used by restore). */
  async upsert(entry: LibraryEntry): Promise<void> {
    const values = {
      sourceId: entry.sourceId,
      storyId: entry.storyId,
      addedAt: entry.addedAt,
      sortOrder: entry.sortOrder ?? null,
      lastReadAt: entry.lastReadAt ?? null,
      isUnread: entry.isUnread,
      status: coerceReadingStatus(entry.status),
    };

    await db
      .insert(libraryEntries)
      .values(values)
      .onConflictDoUpdate({
        target: [libraryEntries.sourceId, libraryEntries.storyId],
        set: values,
      });
  },

  async remove(sourceId: string, storyId: string): Promise<void> {
    await db
      .delete(libraryShelfItems)
      .where(and(eq(libraryShelfItems.sourceId, sourceId), eq(libraryShelfItems.storyId, storyId)));
    await db
      .delete(libraryEntries)
      .where(and(eq(libraryEntries.sourceId, sourceId), eq(libraryEntries.storyId, storyId)));
  },

  async setStatus(sourceId: string, storyId: string, status: ReadingStatus): Promise<void> {
    await db
      .update(libraryEntries)
      .set({ status })
      .where(and(eq(libraryEntries.sourceId, sourceId), eq(libraryEntries.storyId, storyId)));
  },

  async contains(sourceId: string, storyId: string): Promise<boolean> {
    const row = await db
      .select({ storyId: libraryEntries.storyId })
      .from(libraryEntries)
      .where(and(eq(libraryEntries.sourceId, sourceId), eq(libraryEntries.storyId, storyId)))
      .get();
    return Boolean(row);
  },

  async list(): Promise<LibraryStory[]> {
    const rows = await db
      .select({ entry: libraryEntries, story: stories })
      .from(libraryEntries)
      .leftJoin(
        stories,
        and(eq(stories.sourceId, libraryEntries.sourceId), eq(stories.id, libraryEntries.storyId)),
      )
      .orderBy(desc(libraryEntries.addedAt));

    return rows.map((row) => ({
      entry: toLibraryEntry(row.entry),
      story: row.story ? toStory(row.story) : null,
    }));
  },

  async listNovels(): Promise<LibraryNovel[]> {
    const rows = await db
      .select({ entry: libraryEntries, story: stories })
      .from(libraryEntries)
      .leftJoin(
        stories,
        and(eq(stories.sourceId, libraryEntries.sourceId), eq(stories.id, libraryEntries.storyId)),
      )
      .orderBy(desc(libraryEntries.lastReadAt), desc(libraryEntries.addedAt));

    const progressRows = await db.select().from(readingProgress);
    const progressByNovel = new Map<string, ReadingProgress>();
    for (const row of progressRows) {
      progressByNovel.set(libraryKey(row.sourceId, row.storyId), toReadingProgress(row));
    }

    const countRows = await db
      .select({
        sourceId: chapters.sourceId,
        novelId: chapters.novelId,
        total: sql<number>`count(*)`,
        downloaded: sql<number>`coalesce(sum(case when ${chapters.content} is not null then 1 else 0 end), 0)`,
        orphaned: sql<number>`coalesce(sum(case when ${chapters.orphaned} = 1 then 1 else 0 end), 0)`,
        read: sql<number>`coalesce(sum(case when ${chapterReads.chapterId} is not null then 1 else 0 end), 0)`,
      })
      .from(chapters)
      .leftJoin(
        chapterReads,
        and(
          eq(chapterReads.sourceId, chapters.sourceId),
          eq(chapterReads.novelId, chapters.novelId),
          eq(chapterReads.chapterId, chapters.id),
        ),
      )
      .groupBy(chapters.sourceId, chapters.novelId);

    const countsByNovel = new Map<string, ChapterCounts>();
    for (const row of countRows) {
      countsByNovel.set(libraryKey(row.sourceId, row.novelId), {
        total: Number(row.total),
        downloaded: Number(row.downloaded),
        orphaned: Number(row.orphaned),
        read: Number(row.read),
      });
    }

    const shelfRows = await db
      .select({
        shelfId: libraryShelfItems.shelfId,
        sourceId: libraryShelfItems.sourceId,
        storyId: libraryShelfItems.storyId,
      })
      .from(libraryShelfItems);
    const shelvesByNovel = new Map<string, string[]>();
    for (const row of shelfRows) {
      const key = libraryKey(row.sourceId, row.storyId);
      const ids = shelvesByNovel.get(key) ?? [];
      ids.push(row.shelfId);
      shelvesByNovel.set(key, ids);
    }

    return rows.map((row) => {
      const key = libraryKey(row.entry.sourceId, row.entry.storyId);
      return {
        entry: toLibraryEntry(row.entry),
        novel: row.story ? toNovel(row.story) : null,
        progress: progressByNovel.get(key) ?? null,
        counts: countsByNovel.get(key) ?? { total: 0, downloaded: 0, orphaned: 0, read: 0 },
        shelfIds: shelvesByNovel.get(key) ?? [],
      };
    });
  },

  async setUnread(sourceId: string, storyId: string, isUnread: boolean): Promise<void> {
    await db
      .update(libraryEntries)
      .set({ isUnread })
      .where(and(eq(libraryEntries.sourceId, sourceId), eq(libraryEntries.storyId, storyId)));
  },

  async markRead(sourceId: string, storyId: string): Promise<void> {
    await db
      .update(libraryEntries)
      .set({ isUnread: false, lastReadAt: nowSeconds() })
      .where(and(eq(libraryEntries.sourceId, sourceId), eq(libraryEntries.storyId, storyId)));
  },

  /**
   * Ensures the story is in the library and marks it read. Used when a story is
   * opened in the reader so downloads/read stories surface in the library.
   */
  async touch(sourceId: string, storyId: string): Promise<void> {
    const now = nowSeconds();
    await db
      .insert(libraryEntries)
      .values({ sourceId, storyId, addedAt: now, isUnread: false, lastReadAt: now })
      .onConflictDoUpdate({
        target: [libraryEntries.sourceId, libraryEntries.storyId],
        set: { isUnread: false, lastReadAt: now },
      });
  },

  async clear(): Promise<void> {
    await db.delete(libraryShelfItems);
    await db.delete(libraryEntries);
  },
};

export const libraryShelvesRepository = {
  async listShelves(): Promise<LibraryShelf[]> {
    const rows = await db
      .select()
      .from(libraryShelves)
      .orderBy(asc(libraryShelves.createdAt), asc(libraryShelves.id));
    return rows.map(toLibraryShelf);
  },

  async createShelf(name: string): Promise<LibraryShelf> {
    const shelf: LibraryShelf = { id: createId('shelf'), name, createdAt: nowSeconds() };
    await db.insert(libraryShelves).values(shelf);
    return shelf;
  },

  /** Returns the renamed shelf, or null when it does not exist. */
  async renameShelf(id: string, name: string): Promise<LibraryShelf | null> {
    await db.update(libraryShelves).set({ name }).where(eq(libraryShelves.id, id));
    const row = await db.select().from(libraryShelves).where(eq(libraryShelves.id, id)).get();
    return row ? toLibraryShelf(row) : null;
  },

  async removeShelf(id: string): Promise<void> {
    await db.delete(libraryShelfItems).where(eq(libraryShelfItems.shelfId, id));
    await db.delete(libraryShelves).where(eq(libraryShelves.id, id));
  },

  /** Replaces the shelves of one story with `shelfIds`. Unknown ids are dropped. */
  async setStoryShelves(sourceId: string, storyId: string, shelfIds: string[]): Promise<void> {
    const known = shelfIds.length
      ? new Set(
          (
            await db
              .select({ id: libraryShelves.id })
              .from(libraryShelves)
              .where(inArray(libraryShelves.id, shelfIds))
          ).map((row) => row.id),
        )
      : new Set<string>();
    const wanted = [...new Set(shelfIds)].filter((id) => known.has(id));

    await db
      .delete(libraryShelfItems)
      .where(and(eq(libraryShelfItems.sourceId, sourceId), eq(libraryShelfItems.storyId, storyId)));
    if (wanted.length > 0) {
      const addedAt = nowSeconds();
      await db
        .insert(libraryShelfItems)
        .values(wanted.map((shelfId) => ({ shelfId, sourceId, storyId, addedAt })));
    }
  },

  async addStoryToShelf(shelfId: string, sourceId: string, storyId: string): Promise<void> {
    const shelf = await db
      .select({ id: libraryShelves.id })
      .from(libraryShelves)
      .where(eq(libraryShelves.id, shelfId))
      .get();
    if (!shelf) return;
    await db
      .insert(libraryShelfItems)
      .values({ shelfId, sourceId, storyId, addedAt: nowSeconds() })
      .onConflictDoNothing();
  },

  async removeStoryFromShelf(shelfId: string, sourceId: string, storyId: string): Promise<void> {
    await db
      .delete(libraryShelfItems)
      .where(
        and(
          eq(libraryShelfItems.shelfId, shelfId),
          eq(libraryShelfItems.sourceId, sourceId),
          eq(libraryShelfItems.storyId, storyId),
        ),
      );
  },

  async listStoryShelfIds(sourceId: string, storyId: string): Promise<string[]> {
    const rows = await db
      .select({ shelfId: libraryShelfItems.shelfId })
      .from(libraryShelfItems)
      .where(and(eq(libraryShelfItems.sourceId, sourceId), eq(libraryShelfItems.storyId, storyId)));
    return rows.map((row) => row.shelfId);
  },
};

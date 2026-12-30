import { beforeEach, describe, expect, it, vi } from 'vitest';

import { db as testDb } from '@/db/client';
import * as schema from '@/db/schema';
import { coerceReadingStatus } from '@/models/story';
import { libraryRepository, libraryShelvesRepository } from './library';

// Mock @/db/client with an in-memory better-sqlite3 database so the
// repository (which imports db from @/db/client) can be tested in Node.
vi.mock('@/db/client', async () => {
  const [{ default: Database }, { drizzle }, { migrate }, schemaModule] = await Promise.all([
    import('better-sqlite3'),
    import('drizzle-orm/better-sqlite3'),
    import('drizzle-orm/better-sqlite3/migrator'),
    import('@/db/schema'),
  ]);
  const sqlite = new Database(':memory:');
  const db = drizzle(sqlite, { schema: schemaModule });
  migrate(db, { migrationsFolder: 'src/db/migrations' });
  return { db };
});

beforeEach(() => {
  testDb.delete(schema.libraryShelfItems).run();
  testDb.delete(schema.libraryShelves).run();
  testDb.delete(schema.libraryEntries).run();
});

function insertShelf(id: string, name: string) {
  testDb.insert(schema.libraryShelves).values({ id, name, createdAt: 1 }).run();
}

describe('libraryRepository status', () => {
  it('defaults to reading for new entries', async () => {
    await libraryRepository.add('literotica', '1');
    const entries = await libraryRepository.listEntries();
    expect(entries[0].status).toBe('reading');
  });

  it('setStatus persists and lists back', async () => {
    await libraryRepository.add('literotica', '1');
    await libraryRepository.setStatus('literotica', '1', 'on_hold');

    const entries = await libraryRepository.listEntries();
    expect(entries[0].status).toBe('on_hold');
  });

  it('upsert coerces an invalid status to reading (legacy backups)', async () => {
    await libraryRepository.upsert({
      sourceId: 'literotica',
      storyId: '2',
      addedAt: 50,
      isUnread: false,
      status: coerceReadingStatus(undefined),
    });
    const entries = await libraryRepository.listEntries();
    expect(entries.find((e) => e.storyId === '2')?.status).toBe('reading');
  });

  it('upsert keeps a valid status', async () => {
    await libraryRepository.upsert({
      sourceId: 'literotica',
      storyId: '3',
      addedAt: 50,
      isUnread: false,
      status: 'dropped',
    });
    const entries = await libraryRepository.listEntries();
    expect(entries.find((e) => e.storyId === '3')?.status).toBe('dropped');
  });
});

describe('libraryShelvesRepository', () => {
  it('creates and lists shelves in creation order', async () => {
    const a = await libraryShelvesRepository.createShelf('Favorites');
    const b = await libraryShelvesRepository.createShelf('To reread');

    const shelves = await libraryShelvesRepository.listShelves();
    expect(shelves.map((shelf) => shelf.name)).toEqual(['Favorites', 'To reread']);
    expect(a.id).not.toBe(b.id);
  });

  it('renames a shelf', async () => {
    const shelf = await libraryShelvesRepository.createShelf('Old');

    const renamed = await libraryShelvesRepository.renameShelf(shelf.id, 'New');
    expect(renamed?.name).toBe('New');

    const shelves = await libraryShelvesRepository.listShelves();
    expect(shelves[0].name).toBe('New');
  });

  it('rename of a missing shelf returns null', async () => {
    expect(await libraryShelvesRepository.renameShelf('missing', 'New')).toBeNull();
  });

  it('removeShelf drops its items but keeps others', async () => {
    insertShelf('a', 'A');
    insertShelf('b', 'B');
    await libraryShelvesRepository.addStoryToShelf('a', 'literotica', '1');
    await libraryShelvesRepository.addStoryToShelf('b', 'literotica', '1');

    await libraryShelvesRepository.removeShelf('a');

    expect(await libraryShelvesRepository.listShelves()).toHaveLength(1);
    expect(await libraryShelvesRepository.listStoryShelfIds('literotica', '1')).toEqual(['b']);
  });

  it('addStoryToShelf ignores unknown shelves', async () => {
    await libraryShelvesRepository.addStoryToShelf('ghost', 'literotica', '1');
    expect(await libraryShelvesRepository.listStoryShelfIds('literotica', '1')).toEqual([]);
  });

  it('setStoryShelves replaces membership and drops unknown ids', async () => {
    insertShelf('a', 'A');
    insertShelf('b', 'B');
    await libraryShelvesRepository.setStoryShelves('literotica', '1', ['a', 'ghost']);
    expect(await libraryShelvesRepository.listStoryShelfIds('literotica', '1')).toEqual(['a']);

    await libraryShelvesRepository.setStoryShelves('literotica', '1', ['b', 'a']);
    expect(await libraryShelvesRepository.listStoryShelfIds('literotica', '1')).toEqual(['b', 'a']);

    await libraryShelvesRepository.setStoryShelves('literotica', '1', []);
    expect(await libraryShelvesRepository.listStoryShelfIds('literotica', '1')).toEqual([]);
  });

  it('removeStoryFromShelf removes only that membership', async () => {
    insertShelf('a', 'A');
    insertShelf('b', 'B');
    await libraryShelvesRepository.addStoryToShelf('a', 'literotica', '1');
    await libraryShelvesRepository.addStoryToShelf('b', 'literotica', '1');

    await libraryShelvesRepository.removeStoryFromShelf('a', 'literotica', '1');

    expect(await libraryShelvesRepository.listStoryShelfIds('literotica', '1')).toEqual(['b']);
  });
});

describe('library entry removal cascades', () => {
  it('removing a library entry removes its shelf items', async () => {
    insertShelf('a', 'A');
    await libraryRepository.add('literotica', '1');
    await libraryShelvesRepository.addStoryToShelf('a', 'literotica', '1');

    await libraryRepository.remove('literotica', '1');

    expect(await libraryShelvesRepository.listStoryShelfIds('literotica', '1')).toEqual([]);
    expect(await libraryRepository.contains('literotica', '1')).toBe(false);
  });

  it('clear removes shelf items with the entries', async () => {
    insertShelf('a', 'A');
    await libraryRepository.add('literotica', '1');
    await libraryShelvesRepository.addStoryToShelf('a', 'literotica', '1');

    await libraryRepository.clear();

    const rows = testDb.select().from(schema.libraryShelfItems).all();
    expect(rows).toEqual([]);
  });

  it('listNovels returns shelfIds per novel', async () => {
    insertShelf('a', 'A');
    await libraryRepository.add('literotica', '1');
    await libraryShelvesRepository.addStoryToShelf('a', 'literotica', '1');
    await libraryRepository.add('literotica', '2');

    const novels = await libraryRepository.listNovels();
    const one = novels.find((item) => item.entry.storyId === '1');
    const two = novels.find((item) => item.entry.storyId === '2');
    expect(one?.shelfIds).toEqual(['a']);
    expect(two?.shelfIds).toEqual([]);
    expect(one?.entry.status).toBe('reading');
  });
});

describe('coerceReadingStatus', () => {
  it('accepts each valid status and rejects everything else', () => {
    for (const status of ['reading', 'planned', 'completed', 'on_hold', 'dropped'] as const) {
      expect(coerceReadingStatus(status)).toBe(status);
    }
    expect(coerceReadingStatus(undefined)).toBe('reading');
    expect(coerceReadingStatus('bogus')).toBe('reading');
    expect(coerceReadingStatus(null)).toBe('reading');
  });
});

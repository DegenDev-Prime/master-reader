import { beforeEach, describe, expect, it, vi } from 'vitest';

import { db as testDb } from '@/db/client';
import * as schema from '@/db/schema';
import { annotationsRepository, isAnnotationColor } from './annotations';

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
  testDb.delete(schema.annotations).run();
});

const base = { sourceId: 'kemono', novelId: 'patreon:123', chapterId: 'post-1' };

describe('annotationsRepository', () => {
  it('saves a new annotation and lists it for the chapter', async () => {
    const saved = await annotationsRepository.save({ ...base, paragraphIndex: 3, color: 'pink' });

    expect(saved.color).toBe('pink');
    expect(saved.note).toBeNull();

    const rows = await annotationsRepository.listForChapter(
      base.sourceId,
      base.novelId,
      base.chapterId,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].paragraphIndex).toBe(3);
    expect(rows[0].color).toBe('pink');
  });

  it('updates an existing annotation for the same paragraph instead of duplicating', async () => {
    await annotationsRepository.save({ ...base, paragraphIndex: 1, color: 'yellow' });
    await annotationsRepository.save({
      ...base,
      paragraphIndex: 1,
      color: 'blue',
      note: '  revisit this  ',
    });

    const rows = await annotationsRepository.listForChapter(
      base.sourceId,
      base.novelId,
      base.chapterId,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].color).toBe('blue');
    expect(rows[0].note).toBe('revisit this');
  });

  it('keeps annotations from different chapters separate', async () => {
    await annotationsRepository.save({ ...base, paragraphIndex: 0, color: 'yellow' });
    await annotationsRepository.save({
      ...base,
      chapterId: 'post-2',
      paragraphIndex: 0,
      color: 'green',
    });

    const forChapter = await annotationsRepository.listForChapter(
      base.sourceId,
      base.novelId,
      'post-2',
    );
    expect(forChapter).toHaveLength(1);
    expect(forChapter[0].color).toBe('green');

    const forNovel = await annotationsRepository.listForNovel(base.sourceId, base.novelId);
    expect(forNovel).toHaveLength(2);
  });

  it('removes by paragraph and by id, and is idempotent', async () => {
    const saved = await annotationsRepository.save({ ...base, paragraphIndex: 2, color: 'blue' });
    await annotationsRepository.remove(base.sourceId, base.novelId, base.chapterId, 99);
    expect(
      await annotationsRepository.listForChapter(base.sourceId, base.novelId, base.chapterId),
    ).toHaveLength(1);

    await annotationsRepository.remove(base.sourceId, base.novelId, base.chapterId, 2);
    expect(
      await annotationsRepository.listForChapter(base.sourceId, base.novelId, base.chapterId),
    ).toHaveLength(0);

    const second = await annotationsRepository.save({ ...base, paragraphIndex: 2, color: 'blue' });
    await annotationsRepository.removeById(second.id);
    expect(await annotationsRepository.listForNovel(base.sourceId, base.novelId)).toHaveLength(0);
    expect(saved.id).not.toBe(second.id);
  });

  it('upserts by id for restore without duplicating', async () => {
    const first = await annotationsRepository.save({ ...base, paragraphIndex: 4, color: 'green' });
    await annotationsRepository.upsert({ ...first, note: 'from backup' });
    await annotationsRepository.upsert({ ...first, note: 'from backup' });

    const rows = await annotationsRepository.listForNovel(base.sourceId, base.novelId);
    expect(rows).toHaveLength(1);
    expect(rows[0].note).toBe('from backup');
  });

  it('clears all annotations', async () => {
    await annotationsRepository.save({ ...base, paragraphIndex: 0, color: 'yellow' });
    await annotationsRepository.clear();
    expect(await annotationsRepository.listAll()).toEqual([]);
  });

  it('treats an unknown stored colour as yellow', async () => {
    testDb
      .insert(schema.annotations)
      .values({
        id: 'ann_legacy',
        sourceId: base.sourceId,
        novelId: base.novelId,
        chapterId: base.chapterId,
        paragraphIndex: 7,
        color: 'magenta',
        note: null,
        createdAt: 1,
        updatedAt: 1,
      })
      .run();

    const rows = await annotationsRepository.listForChapter(
      base.sourceId,
      base.novelId,
      base.chapterId,
    );
    expect(rows[0].color).toBe('yellow');
  });
});

describe('isAnnotationColor', () => {
  it('accepts the four highlight colours and rejects everything else', () => {
    expect(isAnnotationColor('yellow')).toBe(true);
    expect(isAnnotationColor('pink')).toBe(true);
    expect(isAnnotationColor('blue')).toBe(true);
    expect(isAnnotationColor('green')).toBe(true);
    expect(isAnnotationColor('magenta')).toBe(false);
    expect(isAnnotationColor(null)).toBe(false);
    expect(isAnnotationColor(1)).toBe(false);
  });
});

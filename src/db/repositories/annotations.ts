import { and, asc, desc, eq } from 'drizzle-orm';

import { createId } from '@/utils/id';
import { nowSeconds } from '@/utils/time';

import { db } from '../client';
import { annotations } from '../schema';

export const ANNOTATION_COLORS = ['yellow', 'pink', 'blue', 'green'] as const;
export type AnnotationColor = (typeof ANNOTATION_COLORS)[number];

export type Annotation = {
  id: string;
  sourceId: string;
  novelId: string;
  chapterId: string;
  paragraphIndex: number;
  color: AnnotationColor;
  note: string | null;
  createdAt: number;
  updatedAt: number;
};

export type SaveAnnotationInput = {
  sourceId: string;
  novelId: string;
  chapterId: string;
  paragraphIndex: number;
  color: AnnotationColor;
  note?: string | null;
};

type AnnotationRow = typeof annotations.$inferSelect;

export function isAnnotationColor(value: unknown): value is AnnotationColor {
  return typeof value === 'string' && (ANNOTATION_COLORS as readonly string[]).includes(value);
}

function toAnnotation(row: AnnotationRow): Annotation {
  const color: AnnotationColor = isAnnotationColor(row.color) ? row.color : 'yellow';
  return {
    id: row.id,
    sourceId: row.sourceId,
    novelId: row.novelId,
    chapterId: row.chapterId,
    paragraphIndex: row.paragraphIndex,
    color,
    note: row.note,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export const annotationsRepository = {
  async listForChapter(
    sourceId: string,
    novelId: string,
    chapterId: string,
  ): Promise<Annotation[]> {
    const rows = await db
      .select()
      .from(annotations)
      .where(
        and(
          eq(annotations.sourceId, sourceId),
          eq(annotations.novelId, novelId),
          eq(annotations.chapterId, chapterId),
        ),
      )
      .orderBy(asc(annotations.paragraphIndex));
    return rows.map(toAnnotation);
  },

  async listForNovel(sourceId: string, novelId: string): Promise<Annotation[]> {
    const rows = await db
      .select()
      .from(annotations)
      .where(and(eq(annotations.sourceId, sourceId), eq(annotations.novelId, novelId)))
      .orderBy(desc(annotations.updatedAt));
    return rows.map(toAnnotation);
  },

  async save(input: SaveAnnotationInput): Promise<Annotation> {
    const existing = await db
      .select()
      .from(annotations)
      .where(
        and(
          eq(annotations.sourceId, input.sourceId),
          eq(annotations.novelId, input.novelId),
          eq(annotations.chapterId, input.chapterId),
          eq(annotations.paragraphIndex, input.paragraphIndex),
        ),
      )
      .get();

    const now = nowSeconds();
    const note = input.note?.trim() ? input.note.trim() : null;

    if (existing) {
      const values = { color: input.color, note, updatedAt: now };
      await db.update(annotations).set(values).where(eq(annotations.id, existing.id));
      return toAnnotation({ ...existing, ...values });
    }

    const entry: Annotation = {
      id: createId('ann'),
      sourceId: input.sourceId,
      novelId: input.novelId,
      chapterId: input.chapterId,
      paragraphIndex: input.paragraphIndex,
      color: input.color,
      note,
      createdAt: now,
      updatedAt: now,
    };
    await db.insert(annotations).values(entry);
    return entry;
  },

  /** Remove is idempotent: a missing annotation is not an error. */
  async remove(sourceId: string, novelId: string, chapterId: string, paragraphIndex: number) {
    await db
      .delete(annotations)
      .where(
        and(
          eq(annotations.sourceId, sourceId),
          eq(annotations.novelId, novelId),
          eq(annotations.chapterId, chapterId),
          eq(annotations.paragraphIndex, paragraphIndex),
        ),
      );
  },

  async removeById(id: string) {
    await db.delete(annotations).where(eq(annotations.id, id));
  },

  /** Inserts or overwrites an annotation by id (used by restore). */
  async upsert(entry: Annotation) {
    const now = nowSeconds();
    const values: Annotation = {
      ...entry,
      color: isAnnotationColor(entry.color) ? entry.color : 'yellow',
      note: entry.note ?? null,
      createdAt: entry.createdAt ?? now,
      updatedAt: entry.updatedAt ?? now,
    };
    await db
      .insert(annotations)
      .values(values)
      .onConflictDoUpdate({ target: annotations.id, set: values });
  },

  async listAll(): Promise<Annotation[]> {
    const rows = await db.select().from(annotations);
    return rows.map(toAnnotation);
  },

  async clear(): Promise<void> {
    await db.delete(annotations);
  },
};

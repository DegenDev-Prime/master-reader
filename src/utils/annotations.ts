import type { Annotation } from '@/db/repositories/annotations';

export type AnnotationChapterGroup = {
  chapterId: string;
  annotations: Annotation[];
};

/** Groups a novel's annotations by chapter, newest-first within each group. */
export function groupAnnotationsByChapter(annotations: Annotation[]): AnnotationChapterGroup[] {
  const groups = new Map<string, Annotation[]>();
  for (const annotation of annotations) {
    const list = groups.get(annotation.chapterId);
    if (list) list.push(annotation);
    else groups.set(annotation.chapterId, [annotation]);
  }
  return [...groups.entries()].map(([chapterId, list]) => ({ chapterId, annotations: list }));
}

/** Maps paragraph indexes to their annotation, for the reader body. */
export function annotationColorMap(annotations: Annotation[]): Map<number, Annotation> {
  return new Map(annotations.map((annotation) => [annotation.paragraphIndex, annotation]));
}

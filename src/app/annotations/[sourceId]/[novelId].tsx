import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, View } from 'react-native';

import { t } from '@/i18n';
import { AppBar } from '@/components/ui/app-bar';
import { EmptyState } from '@/components/ui/empty-state';
import { Screen } from '@/components/ui/screen';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { annotationsRepository, type Annotation } from '@/db/repositories/annotations';
import { chapterRepository } from '@/db/repositories/chapters';
import { useTheme } from '@/hooks/use-theme';
import { ANNOTATION_BASE_COLORS } from '@/theme/reader';
import { groupAnnotationsByChapter } from '@/utils/annotations';
import { chapterDisplayTitle } from '@/sources/content/chapter-title';
import { useBackToParent, useOpenTarget } from '@/navigation/use-parent-back';

type ChapterMeta = { title: string; position: number; number: number | null };

type Row = {
  key: string;
  kind: 'chapter' | 'annotation';
  chapterId?: string;
  annotation?: Annotation;
  chapterTitle?: string;
};

function formatTime(unix: number | null | undefined): string {
  if (!unix) return '';
  return new Date(unix * 1000).toLocaleDateString();
}

export default function AnnotationsScreen() {
  const { sourceId, novelId } = useLocalSearchParams<{
    sourceId: string;
    novelId: string;
  }>();
  const theme = useTheme();
  const backToParent = useBackToParent();
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [chapters, setChapters] = useState<Map<string, ChapterMeta>>(new Map());
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    if (!sourceId || !novelId) return;
    void (async () => {
      try {
        const [rows, list] = await Promise.all([
          annotationsRepository.listForNovel(sourceId, novelId),
          chapterRepository.listMetadata(sourceId, novelId),
        ]);
        if (cancelled) return;
        setAnnotations(rows);
        setChapters(
          new Map(
            list.map((chapter) => [
              chapter.id,
              { title: chapter.title, position: chapter.position, number: chapter.number ?? null },
            ]),
          ),
        );
        setLoading(false);
      } catch {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [novelId, sourceId]);

  const removeAnnotation = useCallback((annotation: Annotation) => {
    void (async () => {
      try {
        await annotationsRepository.removeById(annotation.id);
        setAnnotations((rows) => rows.filter((row) => row.id !== annotation.id));
      } catch {
        Alert.alert(t('reader.errorTitle'), t('reader.errorMessage'));
      }
    })();
  }, []);

  const rows: Row[] = [];
  for (const group of groupAnnotationsByChapter(annotations)) {
    const meta = chapters.get(group.chapterId);
    rows.push({
      key: `chapter-${group.chapterId}`,
      kind: 'chapter',
      chapterId: group.chapterId,
      chapterTitle:
        meta != null
          ? chapterDisplayTitle(meta.title) ||
            t('reader.chapterFallback', { number: meta.number ?? meta.position + 1 })
          : t('reader.chapterFallbackUnknown'),
    });
    for (const annotation of group.annotations) {
      rows.push({ key: annotation.id, kind: 'annotation', annotation, chapterId: group.chapterId });
    }
  }

  const openTarget = useOpenTarget();

  const openChapter = useCallback(
    (chapterId: string) => {
      if (!sourceId || !novelId) return;
      // Unwinds to the reader already on the stack, or pushes one when this
      // screen was reached without one (deep link).
      openTarget({
        pathname: '/reader/[sourceId]/[novelId]/[chapterId]',
        params: { sourceId, novelId, chapterId },
      });
    },
    [novelId, openTarget, sourceId],
  );

  // Only the reader opens this screen, so back should return to it; the
  // chapters screen is the fallback when there is no stack (deep link).
  const goBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    backToParent({ pathname: '/chapters/[sourceId]/[id]', params: { sourceId, id: novelId } });
  }, [backToParent, novelId, sourceId]);

  return (
    <Screen>
      <AppBar title={t('reader.annotations')} onBack={goBack} />
      {!loading && annotations.length === 0 ? (
        <EmptyState
          icon="bookmarks-outline"
          title={t('reader.annotationsEmptyTitle')}
          message={t('reader.annotationsEmptyMessage')}
        />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(row) => row.key}
          contentContainerStyle={styles.content}
          renderItem={({ item }) =>
            item.kind === 'chapter' ? (
              <View style={styles.chapterHeader}>
                <ThemedText type="eyebrow">{item.chapterTitle}</ThemedText>
              </View>
            ) : (
              <View style={[styles.row, { borderColor: theme.border }]}>
                <Pressable
                  style={styles.rowBody}
                  accessibilityRole="button"
                  accessibilityLabel={item.annotation?.note ?? item.chapterTitle ?? ''}
                  onPress={() => item.chapterId && openChapter(item.chapterId)}
                >
                  <View style={styles.rowTop}>
                    <View
                      style={[
                        styles.dot,
                        { backgroundColor: ANNOTATION_BASE_COLORS[item.annotation!.color] },
                      ]}
                    />
                    <ThemedText type="small" themeColor="textSecondary">
                      {formatTime(item.annotation?.updatedAt)}
                    </ThemedText>
                  </View>
                  {item.annotation?.note ? (
                    <ThemedText type="default">{item.annotation.note}</ThemedText>
                  ) : (
                    <ThemedText type="small" themeColor="textSecondary">
                      {t('reader.annotationNoNote')}
                    </ThemedText>
                  )}
                </Pressable>
                <Pressable
                  onPress={() => item.annotation && removeAnnotation(item.annotation)}
                  accessibilityRole="button"
                  accessibilityLabel={t('reader.annotationRemove')}
                  hitSlop={8}
                  style={styles.remove}
                >
                  <Ionicons name="trash-outline" size={20} color={theme.textSecondary} />
                </Pressable>
              </View>
            )
          }
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: Spacing.three, paddingBottom: Spacing.six },
  chapterHeader: { marginTop: Spacing.three, marginBottom: Spacing.one, marginLeft: Spacing.one },
  row: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: Spacing.two,
    paddingVertical: Spacing.three,
  },
  rowBody: { flex: 1, gap: Spacing.one },
  rowTop: { alignItems: 'center', flexDirection: 'row', gap: Spacing.two },
  dot: { borderRadius: 4, height: 10, width: 10 },
  remove: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
});

import { Ionicons } from '@expo/vector-icons';
import { useKeepAwake } from 'expo-keep-awake';
import { NavigationBar } from 'expo-navigation-bar';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  BackHandler,
  Linking,
  Pressable,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { t } from '@/i18n';
import { AnnotationSheet } from '@/components/reader/annotation-sheet';
import { AudioNavbar } from '@/components/reader/audio-navbar';
import { ChapterBody } from '@/components/reader/chapter-body';
import { DisplaySheet } from '@/components/reader/display-sheet';
import { ReaderChrome } from '@/components/reader/reader-chrome';
import { OptionSheet } from '@/components/ui/option-sheet';
import {
  annotationsRepository,
  type Annotation,
  type AnnotationColor,
} from '@/db/repositories/annotations';
import {
  chapterReadsRepository,
  chapterRepository,
  type ChapterListItem,
} from '@/db/repositories/chapters';
import { libraryRepository } from '@/db/repositories/library';
import { novelRepository } from '@/db/repositories/novels';
import { progressRepository } from '@/db/repositories/progress';
import type { Novel } from '@/models/novel';

import type { ReaderSettings } from '@/services/settings';
import { downloadChapterRange } from '@/services/chapter-downloads';
import { getChapterHtml, syncNovel } from '@/services/novel-catalog';
import { getVolumeKeysModule } from '@/services/volume-keys-native';

import { chunkPages } from '@/narration/chunker';
import { resolveChapterOrder } from '@/utils/chapter-order';
import { prepareAudio } from '@/services/audio-session';
import { parseChapterBlocks, type ChapterBlock } from '@/sources/content/parse';
import { chapterDisplayTitle } from '@/sources/content/chapter-title';
import { chapterText } from '@/sources/content/chapter-text';
import { shouldFollowAudioChapter } from '@/navigation/audio-follow';
import { useBackToParent, useOpenTarget } from '@/navigation/use-parent-back';
import { annotationColorMap } from '@/utils/annotations';

import { useAudioStore } from '@/stores/audio';
import { useSettingsStore } from '@/stores/settings';
import { readerPalettes, type ReaderPalette } from '@/theme/reader';

type LoadState = 'loading' | 'ready' | 'offline' | 'error' | 'empty';

export default function ReaderScreen() {
  const { sourceId, novelId, chapterId } = useLocalSearchParams<{
    sourceId: string;
    novelId: string;
    chapterId: string;
  }>();
  const reader = useSettingsStore((state) => state.settings.reader);
  const setSetting = useSettingsStore((state) => state.setSetting);
  const offlineMode = useSettingsStore((state) => state.settings.offlineMode);
  const navigateWithVolumeRocker = useSettingsStore(
    (state) => state.settings.navigateWithVolumeRocker,
  );
  const palette = readerPalettes[reader.theme];
  const insets = useSafeAreaInsets();

  useEffect(() => {
    NavigationBar.setHidden(true);
    return () => NavigationBar.setHidden(false);
  }, []);

  const [state, setState] = useState<LoadState>('loading');
  const [error, setError] = useState<string | null>(null);
  const [novel, setNovel] = useState<Novel | null>(null);
  const [chapters, setChapters] = useState<ChapterListItem[]>([]);
  const [meta, setMeta] = useState<ChapterListItem | null>(null);
  const [blocks, setBlocks] = useState<ChapterBlock[]>([]);
  const [restore, setRestore] = useState<{ pct: number; paragraph: number | null }>({
    pct: 0,
    paragraph: null,
  });
  const [pct, setPct] = useState(0);
  const [chromeVisible, setChromeVisible] = useState(false);
  const [displayOpen, setDisplayOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [annotationTarget, setAnnotationTarget] = useState<number | null>(null);

  const chapterRef = useRef<ChapterListItem | null>(null);
  const chaptersRef = useRef<ChapterListItem[]>([]);
  const progressRef = useRef({ pct: 0, blockIndex: 0 });
  const dirtyRef = useRef(false);
  const savedAtRef = useRef(0);
  const readMarkedRef = useRef(false);

  const title = novel?.title ?? meta?.title ?? '';

  useKeepAwake();

  const saveProgress = useCallback(
    async (force = false) => {
      const current = chapterRef.current;
      if (!current || !sourceId || !novelId) return;
      if (!force && Date.now() - savedAtRef.current < 4000) return;
      const progress = progressRef.current;
      savedAtRef.current = Date.now();
      dirtyRef.current = false;
      try {
        await progressRepository.save({
          sourceId,
          storyId: novelId,
          pageIndex: current.position,
          chapterId: current.id,
          pageCount: chaptersRef.current.length,
          scrollPct: progress.pct,
          paragraphIndex: progress.blockIndex,
        });
        await libraryRepository.touch(sourceId, novelId);
        if (progress.pct >= 0.9 && !readMarkedRef.current) {
          readMarkedRef.current = true;
          await chapterReadsRepository.markRead(sourceId, novelId, current.id);
        }
      } catch {
        dirtyRef.current = true;
      }
    },
    [novelId, sourceId],
  );

  useEffect(() => {
    let cancelled = false;

    async function load() {
      if (!sourceId || !novelId || !chapterId) return;
      setState('loading');
      setError(null);
      setBlocks([]);
      setMeta(null);
      chapterRef.current = null;
      readMarkedRef.current = false;
      setChromeVisible(false);

      try {
        let list = await chapterRepository.listMetadata(sourceId, novelId);
        if (list.length === 0) {
          if (offlineMode) throw new Error(t('reader.notDownloadedMessage'));
          const result = await syncNovel(sourceId, novelId);
          if (result.novel.id !== novelId) {
            router.replace({
              pathname: '/reader/[sourceId]/[novelId]/[chapterId]',
              params: { sourceId, novelId: result.novel.id, chapterId },
            });
            return;
          }
          list = result.chapters;
        }
        if (cancelled) return;

        const index = list.findIndex((chapter) => chapter.id === chapterId);
        if (index < 0) {
          throw new Error(t('reader.chapterMissing'));
        }
        const current = list[index];
        chaptersRef.current = list;
        chapterRef.current = current;
        setChapters(list);
        setMeta(current);
        const book = await novelRepository.get(sourceId, novelId);
        if (cancelled) return;
        setNovel(book);

        let html = await chapterRepository.getContent(sourceId, novelId, chapterId);
        if (!html) {
          if (offlineMode) {
            if (!cancelled) setState('offline');
            return;
          }
          html = await getChapterHtml(sourceId, novelId, chapterId);
        }
        if (cancelled) return;
        if (!html) {
          setState('empty');
          return;
        }
        const parsed = parseChapterBlocks(html);
        if (parsed.length === 0) {
          setState('empty');
          return;
        }

        const saved = await progressRepository.get(sourceId, novelId);
        if (cancelled) return;
        const sameChapter = saved?.chapterId === chapterId;
        setRestore({
          pct: sameChapter ? (saved?.scrollPct ?? 0) : 0,
          paragraph: sameChapter ? (saved?.paragraphIndex ?? null) : null,
        });
        progressRef.current = {
          pct: sameChapter ? (saved?.scrollPct ?? 0) : 0,
          blockIndex: sameChapter ? (saved?.paragraphIndex ?? 0) : 0,
        };
        setPct(sameChapter ? (saved?.scrollPct ?? 0) : 0);
        readMarkedRef.current = current.readAt != null;
        setBlocks(parsed);
        setState('ready');

        if (cancelled) return;
        const audioText = chapterText(parsed);
        const audioChunks = chunkPages([{ index: current.position, content: audioText.text }]);
        const audioOrder = resolveChapterOrder(
          sourceId,
          novelId,
          list,
          useSettingsStore.getState().settings.chapterSortPreferences,
        );
        const audioIndex = audioOrder.findIndex((chapter) => chapter.id === current.id);
        void prepareAudio(audioChunks, {
          sourceId,
          storyId: novelId,
          chapterId: current.id,
          title: book?.title ?? null,
          chapterLabel: chapterDisplayTitle(current.title) || current.title || null,
          canPrevChapter: audioIndex > 0,
          canNextChapter: audioIndex >= 0 && audioIndex < audioOrder.length - 1,
        });

        const next = list[index + 1];
        if (next && !next.hasContent && !offlineMode) {
          void getChapterHtml(sourceId, novelId, next.id).catch(() => undefined);
        }
      } catch (caught) {
        if (cancelled) return;
        if (offlineMode) {
          setState('offline');
        } else {
          setError(caught instanceof Error ? caught.message : t('reader.errorMessage'));
          setState('error');
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
      void saveProgress(true);
    };
  }, [chapterId, novelId, offlineMode, reloadKey, saveProgress, sourceId]);

  const onProgress = useCallback((progress: { pct: number; blockIndex: number }) => {
    progressRef.current = progress;
    dirtyRef.current = true;
    setPct(progress.pct);
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!sourceId || !novelId || !chapterId) return;
    void annotationsRepository
      .listForChapter(sourceId, novelId, chapterId)
      .then((rows) => {
        if (!cancelled) setAnnotations(rows);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [chapterId, novelId, sourceId]);

  const onBlockLongPress = useCallback((blockIndex: number) => {
    setAnnotationTarget(blockIndex);
  }, []);

  const closeAnnotationSheet = useCallback(() => setAnnotationTarget(null), []);

  const targetAnnotation = useMemo(
    () =>
      annotationTarget == null
        ? null
        : (annotations.find((row) => row.paragraphIndex === annotationTarget) ?? null),
    [annotationTarget, annotations],
  );

  const saveAnnotation = useCallback(
    async (color: AnnotationColor, note: string | null) => {
      if (annotationTarget == null || !sourceId || !novelId || !chapterId) return;
      const paragraphIndex = annotationTarget;
      setAnnotationTarget(null);
      try {
        await annotationsRepository.save({
          sourceId,
          novelId,
          chapterId,
          paragraphIndex,
          color,
          note,
        });
        setAnnotations(await annotationsRepository.listForChapter(sourceId, novelId, chapterId));
      } catch {
        Alert.alert(t('reader.errorTitle'), t('reader.errorMessage'));
      }
    },
    [annotationTarget, chapterId, novelId, sourceId],
  );

  const removeAnnotation = useCallback(async () => {
    if (annotationTarget == null || !sourceId || !novelId || !chapterId) return;
    const paragraphIndex = annotationTarget;
    setAnnotationTarget(null);
    try {
      await annotationsRepository.remove(sourceId, novelId, chapterId, paragraphIndex);
      setAnnotations(await annotationsRepository.listForChapter(sourceId, novelId, chapterId));
    } catch {
      Alert.alert(t('reader.errorTitle'), t('reader.errorMessage'));
    }
  }, [annotationTarget, chapterId, novelId, sourceId]);

  useEffect(() => {
    const timer = setInterval(() => {
      if (dirtyRef.current) void saveProgress();
    }, 5000);
    return () => clearInterval(timer);
  }, [saveProgress]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next !== 'active') void saveProgress(true);
    });
    return () => subscription.remove();
  }, [saveProgress]);

  const index = useMemo(
    () => chapters.findIndex((chapter) => chapter.id === chapterId),
    [chapters, chapterId],
  );
  const previous = index > 0 ? chapters[index - 1] : null;
  const next = index >= 0 && index < chapters.length - 1 ? chapters[index + 1] : null;

  const goTo = useCallback(
    (chapter: ChapterListItem | null) => {
      if (!chapter || !sourceId || !novelId) return;
      void saveProgress(true).then(() => {
        router.replace({
          pathname: '/reader/[sourceId]/[novelId]/[chapterId]',
          params: { sourceId, novelId, chapterId: chapter.id },
        });
      });
    },
    [novelId, saveProgress, sourceId],
  );

  // Continuous reading: when the scroll position reaches the end of the
  // chapter, load the next one. The end card still renders, so a failed load
  // falls back to the manual "Read next" button. A chapter shorter than the
  // screen has no scroll position, so its end card handles the advance.
  useEffect(() => {
    if (!reader.continuousReading || state !== 'ready' || pct < 0.985) return;
    if (next) goTo(next);
  }, [goTo, next, pct, reader.continuousReading, state]);

  useEffect(() => {
    const module = getVolumeKeysModule();
    if (!module || !navigateWithVolumeRocker || state !== 'ready') return;
    module.setEnabled(true);
    const subscription = module.addListener('onVolumeKey', (event) => {
      if (event.direction === 'up') goTo(previous);
      else goTo(next);
    });
    return () => {
      subscription.remove();
      module.setEnabled(false);
    };
  }, [goTo, navigateWithVolumeRocker, next, previous, state]);

  const chaptersTarget = useMemo(
    () => ({
      pathname: '/chapters/[sourceId]/[id]',
      params: { sourceId, id: novelId },
    }),
    [novelId, sourceId],
  );

  const annotationsTarget = useMemo(
    () => ({
      pathname: '/annotations/[sourceId]/[novelId]',
      params: { sourceId, novelId },
    }),
    [novelId, sourceId],
  );

  const openTarget = useOpenTarget();

  const openChapters = useCallback(() => {
    if (!sourceId || !novelId) return;
    openTarget(chaptersTarget);
  }, [chaptersTarget, novelId, openTarget, sourceId]);

  const openAnnotations = useCallback(() => {
    if (!sourceId || !novelId) return;
    openTarget(annotationsTarget);
  }, [annotationsTarget, novelId, openTarget, sourceId]);

  const backToParent = useBackToParent();

  const handleBack = useCallback(() => {
    // The top bar is only visible after a deliberate tap, so hiding it first
    // would make every press look ignored. Back means back.
    backToParent(chaptersTarget);
  }, [backToParent, chaptersTarget]);

  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        if (displayOpen) {
          setDisplayOpen(false);
          return true;
        }
        if (menuOpen) {
          setMenuOpen(false);
          return true;
        }
        if (chromeVisible) {
          setChromeVisible(false);
          return true;
        }
        return false;
      });
      return () => subscription.remove();
    }, [chromeVisible, displayOpen, menuOpen]),
  );

  useEffect(() => {
    if (!chromeVisible) return;
    const timer = setTimeout(() => setChromeVisible(false), 8000);
    return () => clearTimeout(timer);
  }, [chromeVisible]);

  const updateReader = useCallback(
    (nextReader: ReaderSettings) => {
      void setSetting('reader', nextReader);
    },
    [setSetting],
  );

  const markRead = useCallback(async () => {
    const current = chapterRef.current;
    if (!current || !sourceId || !novelId) return;
    await chapterReadsRepository.markRead(sourceId, novelId, current.id);
    readMarkedRef.current = true;
  }, [novelId, sourceId]);

  const markUnread = useCallback(async () => {
    const current = chapterRef.current;
    if (!current || !sourceId || !novelId) return;
    await chapterReadsRepository.markUnread(sourceId, novelId, current.id);
    readMarkedRef.current = false;
  }, [novelId, sourceId]);

  const downloadChapter = useCallback(async () => {
    const current = chapterRef.current;
    if (!current || !sourceId || !novelId) return;
    if (offlineMode) {
      Alert.alert(t('reader.offlineTitle'), t('reader.offlineMessage'));
      return;
    }
    setDownloading(true);
    try {
      await downloadChapterRange(sourceId, novelId, [current.id]);
    } catch {
      Alert.alert(t('download.failed'), t('reader.errorMessage'));
    } finally {
      setDownloading(false);
    }
  }, [novelId, offlineMode, sourceId]);

  const metaTitle = meta?.title ?? null;
  const novelUrl = novel?.url ?? null;

  const onMenu = useCallback(
    (value: string | null) => {
      setMenuOpen(false);
      if (!value) return;
      if (value === 'chapters') openChapters();
      if (value === 'annotations') openAnnotations();
      if (value === 'download') void downloadChapter();
      if (value === 'read') void markRead();
      if (value === 'unread') void markUnread();
      if (value === 'open') {
        if (novelUrl) void Linking.openURL(novelUrl);
      }
      if (value === 'share') {
        void Share.share({
          message: [title, chapterDisplayTitle(metaTitle), novelUrl].filter(Boolean).join('\n'),
        });
      }
    },
    [
      downloadChapter,
      markRead,
      markUnread,
      metaTitle,
      novelUrl,
      openAnnotations,
      openChapters,
      title,
    ],
  );

  const chapterLabel =
    meta != null
      ? t('reader.position', {
          current: meta.position + 1,
          total: chapters.length,
          percent: Math.round(pct * 100),
        })
      : '';

  const onNextChapter = useCallback(() => {
    goTo(next);
  }, [goTo, next]);

  const onMarkReadPress = useCallback(() => {
    void markRead();
  }, [markRead]);

  const chapterTitle =
    chapterDisplayTitle(meta?.title) ||
    (meta ? t('reader.chapterFallback', { number: meta.number ?? meta.position + 1 }) : '');

  // The audio session is written by prepareAudio, which owns the chapter that
  // is actually loaded. Writing it here too made the route and the session
  // overwrite each other on every mount.
  const audioChapterId = useAudioStore((state) => state.chapterId);
  const audioStoryId = useAudioStore((state) => state.storyId);
  const audioSourceId = useAudioStore((state) => state.sourceId);
  const seenAudioChapter = useRef(audioChapterId);
  useEffect(() => {
    // Only follow a chapter change that happens while this reader is mounted.
    // The value inherited at mount is the previous session, not a request.
    if (
      !shouldFollowAudioChapter({
        sessionChapterId: audioChapterId,
        sessionStoryId: audioStoryId,
        sessionSourceId: audioSourceId,
        routeChapterId: chapterId,
        routeStoryId: novelId,
        routeSourceId: sourceId,
        seenChapterId: seenAudioChapter.current,
      })
    ) {
      seenAudioChapter.current = audioChapterId;
      return;
    }
    seenAudioChapter.current = audioChapterId;
    if (!audioChapterId) return;
    router.replace({
      pathname: '/reader/[sourceId]/[novelId]/[chapterId]',
      params: { sourceId, novelId, chapterId: audioChapterId },
    });
  }, [audioChapterId, audioSourceId, audioStoryId, chapterId, novelId, sourceId]);

  const onBlockPress = useCallback(() => {
    setChromeVisible((visible) => !visible);
  }, []);

  const chapterAnnotations = useMemo(() => annotationColorMap(annotations), [annotations]);

  if (state === 'loading') {
    return (
      <ReaderFrame palette={palette} dark={reader.theme === 'dark' || reader.theme === 'black'}>
        <View style={[styles.centered, { paddingTop: insets.top }]}>
          <ActivityIndicator color={palette.link} size="large" />
          <Text style={[styles.stateLabel, { color: palette.muted }]}>
            {t('reader.loadingChapter')}
          </Text>
        </View>
      </ReaderFrame>
    );
  }

  if (state === 'offline' || state === 'error' || state === 'empty') {
    const isOffline = state === 'offline';
    const isEmpty = state === 'empty';
    return (
      <ReaderFrame palette={palette} dark={reader.theme === 'dark' || reader.theme === 'black'}>
        <View style={[styles.stateHeader, { paddingTop: insets.top }]}>
          <Pressable
            onPress={() => router.back()}
            hitSlop={12}
            style={styles.stateBack}
            accessibilityRole="button"
            accessibilityLabel={t('common.back')}
          >
            <Ionicons name="chevron-back" size={26} color={palette.text} />
          </Pressable>
        </View>
        <View style={styles.centered}>
          <Ionicons
            name={
              isOffline ? 'cloud-offline-outline' : isEmpty ? 'document-outline' : 'warning-outline'
            }
            size={40}
            color={palette.muted}
          />
          <Text style={[styles.stateTitle, { color: palette.text }]}>
            {isOffline
              ? t('reader.notDownloadedTitle')
              : isEmpty
                ? t('reader.emptyTitle')
                : t('reader.errorTitle')}
          </Text>
          <Text style={[styles.stateBody, { color: palette.muted }]}>
            {isOffline
              ? t('reader.notDownloadedMessage')
              : isEmpty
                ? t('reader.emptyMessage')
                : (error ?? t('reader.errorMessage'))}
          </Text>
          <View style={styles.stateActions}>
            {!isOffline && !isEmpty ? (
              <Pressable
                onPress={() => setReloadKey((key) => key + 1)}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.statePrimary,
                  { backgroundColor: palette.link, opacity: pressed ? 0.85 : 1 },
                ]}
              >
                <Text style={[styles.statePrimaryLabel, { color: palette.background }]}>
                  {t('common.retry')}
                </Text>
              </Pressable>
            ) : null}
            <Pressable
              onPress={openChapters}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.stateSecondary,
                { borderColor: palette.border, opacity: pressed ? 0.8 : 1 },
              ]}
            >
              <Text style={[styles.stateSecondaryLabel, { color: palette.text }]}>
                {t('reader.backToChapters')}
              </Text>
            </Pressable>
          </View>
        </View>
      </ReaderFrame>
    );
  }

  return (
    <ReaderFrame palette={palette} dark={reader.theme === 'dark' || reader.theme === 'black'}>
      <ChapterBody
        key={chapterId}
        blocks={blocks}
        reader={reader}
        palette={palette}
        chapterNumber={meta?.number ?? (meta ? meta.position + 1 : null)}
        chapterTitle={chapterTitle}
        initialScrollPct={restore.pct}
        initialParagraph={restore.paragraph}
        nextTitle={
          chapterDisplayTitle(next?.title) ||
          (next ? t('reader.chapterFallback', { number: next.number ?? next.position + 1 }) : null)
        }
        annotations={chapterAnnotations}
        autoScrollActive={reader.autoScroll}
        onProgress={onProgress}
        onBlockPress={onBlockPress}
        onBlockLongPress={onBlockLongPress}
        onNext={onNextChapter}
        onBackToChapters={openChapters}
        onMarkRead={onMarkReadPress}
      />

      <AudioNavbar palette={palette} />

      <ReaderChrome
        visible={chromeVisible}
        palette={palette}
        title={title}
        chapterLabel={chapterLabel}
        percent={pct}
        canPrevious={previous != null}
        canNext={next != null}
        reduceAnimation={reader.reducePageAnimation}
        onBack={handleBack}
        onMore={() => setMenuOpen(true)}
        onPrevious={() => goTo(previous)}
        onChapters={openChapters}
        onDisplay={() => {
          setChromeVisible(false);
          setDisplayOpen(true);
        }}
        onNext={() => goTo(next)}
      />

      <DisplaySheet
        visible={displayOpen}
        reader={reader}
        palette={palette}
        onChange={updateReader}
        onClose={() => setDisplayOpen(false)}
      />

      <AnnotationSheet
        key={annotationTarget ?? 'closed'}
        visible={annotationTarget != null}
        palette={palette}
        color={targetAnnotation?.color ?? null}
        note={targetAnnotation?.note ?? null}
        onSave={(color, note) => void saveAnnotation(color, note)}
        onRemove={() => void removeAnnotation()}
        onClose={closeAnnotationSheet}
      />

      <OptionSheet
        visible={menuOpen}
        title={chapterTitle}
        value={null}
        options={[
          { value: 'chapters', label: t('reader.chapterList'), icon: 'list' },
          { value: 'annotations', label: t('reader.annotations'), icon: 'bookmarks-outline' },
          {
            value: 'download',
            label: downloading ? t('download.downloading') : t('reader.downloadChapter'),
            icon: 'download-outline',
          },
          { value: 'read', label: t('reader.markRead'), icon: 'checkmark-outline' },
          { value: 'unread', label: t('reader.markUnread'), icon: 'ellipse-outline' },
          { value: 'open', label: t('reader.openSource'), icon: 'open-outline' },
          { value: 'share', label: t('reader.share'), icon: 'share-outline' },
        ]}
        onSelect={onMenu}
        onClose={() => setMenuOpen(false)}
      />
    </ReaderFrame>
  );
}

function ReaderFrame({
  children,
  palette,
  dark,
}: {
  children: React.ReactNode;
  palette: ReaderPalette;
  dark: boolean;
}) {
  return (
    <View style={[styles.fill, { backgroundColor: palette.background }]}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  centered: {
    alignItems: 'center',
    flex: 1,
    gap: 12,
    justifyContent: 'center',
    padding: 32,
  },
  stateHeader: {
    left: 0,
    paddingHorizontal: 8,
    position: 'absolute',
    right: 0,
    top: 0,
    zIndex: 2,
  },
  stateBack: {
    alignItems: 'center',
    height: 48,
    justifyContent: 'center',
    width: 48,
  },
  stateLabel: { fontSize: 14 },
  stateTitle: { fontSize: 22, fontWeight: '700', textAlign: 'center' },
  stateBody: { fontSize: 14, lineHeight: 21, maxWidth: 360, textAlign: 'center' },
  stateActions: { gap: 10, marginTop: 8, width: '100%', maxWidth: 360 },
  statePrimary: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: 20,
  },
  statePrimaryLabel: { fontSize: 15, fontWeight: '600' },
  stateSecondary: {
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: 20,
  },
  stateSecondaryLabel: { fontSize: 15, fontWeight: '500' },
});

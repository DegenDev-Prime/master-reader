import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBackToParent } from '@/navigation/use-parent-back';

import { t } from '@/i18n';
import { AppBar } from '@/components/ui/app-bar';
import { Button } from '@/components/ui/button';
import { Chip } from '@/components/ui/chip';
import { IconButton } from '@/components/ui/icon-button';
import { LoadingView } from '@/components/ui/loading';
import { OptionSheet } from '@/components/ui/option-sheet';
import { Screen } from '@/components/ui/screen';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import {
  chapterReadsRepository,
  chapterRepository,
  type ChapterListItem,
} from '@/db/repositories/chapters';
import { chapterDownloadsRepository } from '@/db/repositories/chapter-downloads';
import { progressRepository } from '@/db/repositories/progress';
import type { ReadingProgress } from '@/models/story';
import { downloadChapterRange } from '@/services/chapter-downloads';
import { syncNovel } from '@/services/novel-catalog';
import { useTheme } from '@/hooks/use-theme';
import { withAlpha } from '@/utils/color';
import { chapterDisplayTitle } from '@/sources/content/chapter-title';
import { useSettingsStore } from '@/stores/settings';
import {
  chapterSortKey,
  DEFAULT_CHAPTER_SORT,
  groupChaptersBySeries,
  normalizeChapterSortPreference,
  sortChapters,
  type ChapterSeriesGroup,
  type ChapterSortMode,
  type ChapterSortPreference,
} from '@/utils/chapter-order';

type Filter = 'all' | 'unread' | 'downloaded';

const ROW_HEIGHT = 68;

function sortModeLabel(mode: ChapterSortMode): string {
  if (mode === 'alphabetical') return t('chapters.sortAlphabetical');
  if (mode === 'release-date') return t('chapters.sortReleaseDate');
  if (mode === 'series') return t('chapters.sortSeries');
  return t('chapters.sortProvider');
}

function directionLabel(preference: ChapterSortPreference): string {
  if (preference.mode === 'release-date') {
    return preference.direction === 'asc' ? t('chapters.sortAsc') : t('chapters.sortDesc');
  }
  return preference.direction === 'asc'
    ? t('chapters.sortAscending')
    : t('chapters.sortDescending');
}

export default function ChaptersScreen() {
  const { sourceId, id } = useLocalSearchParams<{ sourceId: string; id: string }>();
  const { width } = useWindowDimensions();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const listRef = useRef<FlatList<ChapterListItem>>(null);
  const didScroll = useRef(false);

  const sortKey = sourceId && id ? chapterSortKey(sourceId, id) : '';
  const storedSortPreference = useSettingsStore((state) =>
    sortKey ? state.settings.chapterSortPreferences[sortKey] : undefined,
  );

  const [chapters, setChapters] = useState<ChapterListItem[]>([]);
  const [progress, setProgress] = useState<ReadingProgress | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const sortPref = storedSortPreference ?? DEFAULT_CHAPTER_SORT;
  const [sortOpen, setSortOpen] = useState(false);
  const [activeSeriesState, setActiveSeriesState] = useState<{
    key: string;
    series: string;
  } | null>(null);
  const activeSeries = activeSeriesState?.key === sortKey ? activeSeriesState.series : null;
  const setActiveSeries = useCallback(
    (series: string | null) => {
      setActiveSeriesState(series ? { key: sortKey, series } : null);
    },
    [sortKey, setActiveSeriesState],
  );
  const [search, setSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [jumpText, setJumpText] = useState('');
  const [jumpTargetId, setJumpTargetId] = useState<string | null>(null);
  const [selected, setSelected] = useState<ChapterListItem | null>(null);

  const updateSort = useCallback(
    (next: ChapterSortPreference) => {
      const normalized = normalizeChapterSortPreference(next) ?? DEFAULT_CHAPTER_SORT;
      if (normalized.mode !== sortPref.mode) setActiveSeriesState(null);
      setSortOpen(false);
      if (!sortKey) return;
      const state = useSettingsStore.getState();
      void state.setSetting('chapterSortPreferences', {
        ...state.settings.chapterSortPreferences,
        [sortKey]: normalized,
      });
    },
    [sortKey, sortPref.mode, setActiveSeriesState],
  );

  const toggleDirection = useCallback(() => {
    updateSort({
      ...sortPref,
      direction: sortPref.direction === 'asc' ? 'desc' : 'asc',
    });
  }, [sortPref, updateSort]);

  const load = useCallback(async () => {
    if (!sourceId || !id) return [];
    const [list, savedProgress] = await Promise.all([
      chapterRepository.listMetadata(sourceId, id),
      progressRepository.get(sourceId, id),
    ]);
    setChapters(list);
    setProgress(savedProgress);
    setLoading(false);
    return list;
  }, [sourceId, id]);

  const refresh = useCallback(async () => {
    if (!sourceId || !id) return;
    setRefreshing(true);
    try {
      const result = await syncNovel(sourceId, id);
      if (result.novel.id !== id) {
        router.replace({
          pathname: '/chapters/[sourceId]/[id]',
          params: { sourceId, id: result.novel.id },
        });
        return;
      }
      setChapters(result.chapters);
      setProgress(await progressRepository.get(sourceId, id));
      setError(false);
    } catch {
      setError(true);
    } finally {
      setRefreshing(false);
    }
  }, [sourceId, id]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void load().then((list) => {
        if (active && list.length === 0) void refresh();
      });
      return () => {
        active = false;
      };
    }, [load, refresh]),
  );

  const currentId = progress?.chapterId ?? null;
  const readCount = chapters.filter((chapter) => chapter.readAt != null).length;
  const downloadedCount = chapters.filter((chapter) => chapter.hasContent).length;

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return chapters.filter((chapter) => {
      if (filter === 'unread' && chapter.readAt != null) return false;
      if (filter === 'downloaded' && !chapter.hasContent) return false;
      if (!query) return true;
      const number = String(chapter.number ?? chapter.position + 1);
      return chapter.title.toLowerCase().includes(query) || number.includes(query);
    });
  }, [chapters, filter, search]);

  const seriesGroups = useMemo(
    () => (sortPref.mode === 'series' ? groupChaptersBySeries(filtered, sortPref.direction) : []),
    [filtered, sortPref],
  );

  const activeGroup = useMemo(
    () =>
      sortPref.mode === 'series' && activeSeries && seriesGroups.length > 1
        ? (seriesGroups.find((group) => group.key === activeSeries) ?? null)
        : null,
    [sortPref.mode, activeSeries, seriesGroups],
  );

  const showSeriesCards = sortPref.mode === 'series' && seriesGroups.length > 1 && !activeGroup;

  const displayChapters = useMemo(() => {
    if (sortPref.mode === 'series') {
      if (activeGroup) return activeGroup.chapters;
      if (seriesGroups.length === 1) return seriesGroups[0].chapters;
      return [];
    }
    return sortChapters(filtered, sortPref);
  }, [filtered, sortPref, seriesGroups, activeGroup]);

  const currentIndex = displayChapters.findIndex((chapter) => chapter.id === currentId);

  useEffect(() => {
    if (!jumpTargetId) return;
    const index = displayChapters.findIndex((chapter) => chapter.id === jumpTargetId);
    if (index < 0) return;
    const timer = setTimeout(() => {
      listRef.current?.scrollToIndex({ index, viewPosition: 0.35, animated: true });
      setJumpTargetId(null);
    }, 120);
    return () => clearTimeout(timer);
  }, [jumpTargetId, displayChapters]);

  useEffect(() => {
    if (didScroll.current || currentIndex < 0 || currentIndex >= displayChapters.length) return;
    didScroll.current = true;
    const timer = setTimeout(() => {
      listRef.current?.scrollToIndex({
        index: currentIndex,
        viewPosition: 0.35,
        animated: false,
      });
    }, 350);
    return () => clearTimeout(timer);
  }, [currentIndex, displayChapters.length]);

  const storyTarget = {
    pathname: '/story/[sourceId]/[id]',
    params: { sourceId, id },
  };

  const openChapter = useCallback(
    (chapterId: string) => {
      if (!sourceId || !id) return;
      router.push({
        pathname: '/reader/[sourceId]/[novelId]/[chapterId]',
        params: { sourceId, novelId: id, chapterId },
      });
    },
    [sourceId, id],
  );

  const backToParent = useBackToParent();

  const markRead = useCallback(
    async (chapter: ChapterListItem, read: boolean) => {
      if (!sourceId || !id) return;
      if (read) {
        await chapterReadsRepository.markRead(sourceId, id, chapter.id);
      } else {
        await chapterReadsRepository.markUnread(sourceId, id, chapter.id);
      }
      await load();
    },
    [sourceId, id, load],
  );

  const markThrough = useCallback(
    (chapter: ChapterListItem) => {
      if (!sourceId || !id) return;
      const count = chapters.filter((item) => item.position <= chapter.position).length;
      Alert.alert(t('chapters.markThroughTitle', { count }), t('chapters.markThroughMessage'), [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('chapters.markRead'),
          onPress: () => {
            void chapterReadsRepository.markReadThrough(sourceId, id, chapter.position).then(load);
          },
        },
      ]);
    },
    [sourceId, id, chapters, load],
  );

  const download = useCallback(
    async (chapter: ChapterListItem) => {
      if (!sourceId || !id) return;
      try {
        await downloadChapterRange(sourceId, id, [chapter.id]);
        await load();
      } catch {
        Alert.alert(t('download.failed'), t('story.error'));
      }
    },
    [sourceId, id, load],
  );

  const deleteDownload = useCallback(
    async (chapter: ChapterListItem) => {
      if (!sourceId || !id) return;
      await chapterDownloadsRepository.remove(sourceId, id, [chapter.id]);
      await chapterRepository.removeContent(sourceId, id, [chapter.id]);
      await load();
    },
    [sourceId, id, load],
  );

  const onRowAction = useCallback(
    (value: string | null) => {
      const chapter = selected;
      setSelected(null);
      if (!value || !chapter) return;
      if (value === 'read') void markRead(chapter, true);
      if (value === 'unread') void markRead(chapter, false);
      if (value === 'through') markThrough(chapter);
      if (value === 'download') void download(chapter);
      if (value === 'delete') void deleteDownload(chapter);
    },
    [selected, markRead, markThrough, download, deleteDownload],
  );

  const onMenu = useCallback(
    (value: string | null) => {
      setMenuOpen(false);
      if (!value || !sourceId || !id) return;
      if (value === 'refresh') void refresh();
      if (value === 'sort') setSortOpen(true);
      if (value === 'read') {
        void chapterReadsRepository
          .markReadThrough(sourceId, id, Number.MAX_SAFE_INTEGER)
          .then(load);
      }
      if (value === 'unread') {
        void chapterReadsRepository.markAllUnread(sourceId, id).then(load);
      }
    },
    [sourceId, id, refresh, load],
  );

  const maxChapterNumber = useMemo(
    () =>
      chapters.reduce((max, chapter) => Math.max(max, chapter.number ?? chapter.position + 1), 0),
    [chapters],
  );

  const jump = useCallback(() => {
    const wanted = Number(jumpText.trim());
    if (!Number.isFinite(wanted) || wanted < 1 || wanted > maxChapterNumber) return;

    const pool = sortPref.mode === 'series' && activeGroup ? activeGroup.chapters : chapters;
    let target = pool[0];
    let best = Number.POSITIVE_INFINITY;
    for (const chapter of pool) {
      const number = chapter.number ?? chapter.position + 1;
      const distance = Math.abs(number - wanted);
      if (distance < best) {
        best = distance;
        target = chapter;
      }
    }
    if (!target) return;

    setJumpOpen(false);
    setJumpText('');
    setFilter('all');
    setSearch('');
    if (sortPref.mode === 'series') {
      const groups = groupChaptersBySeries(chapters, sortPref.direction);
      const group =
        groups.length > 1
          ? groups.find((item) => item.chapters.some((chapter) => chapter.id === target.id))
          : null;
      setActiveSeries(group?.key ?? null);
    }
    setJumpTargetId(target.id);
  }, [activeGroup, chapters, jumpText, maxChapterNumber, setActiveSeries, sortPref]);

  const currentChapter = progress?.chapterId
    ? chapters.find((chapter) => chapter.id === progress.chapterId)
    : null;
  const currentNumber = currentChapter
    ? (currentChapter.number ?? currentChapter.position + 1)
    : null;

  if (loading) {
    return (
      <Screen>
        <AppBar title={t('chapters.title')} onBack={() => backToParent(storyTarget)} />
        <LoadingView label={t('common.loading')} />
      </Screen>
    );
  }

  const columns = width >= 700 ? 3 : 2;
  const contentWidth = Math.min(width, 900);
  const cardWidth = Math.max(
    140,
    Math.floor((contentWidth - Spacing.three * 2 - Spacing.two * (columns - 1)) / columns),
  );
  const emptyList = (
    <View style={styles.empty}>
      <ThemedText type="heading">
        {search ? t('chapters.noSearch', { query: search }) : t('chapters.emptyTitle')}
      </ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        {search ? t('chapters.searchPlaceholder') : t('chapters.emptyMessage')}
      </ThemedText>
      <Button
        title={t('common.refresh')}
        variant="secondary"
        onPress={() => void refresh()}
        loading={refreshing}
      />
    </View>
  );

  return (
    <Screen>
      <AppBar
        title={t('chapters.title')}
        onBack={() => backToParent(storyTarget)}
        right={
          <View style={styles.appActions}>
            <IconButton
              icon="search"
              label={t('chapters.searchPlaceholder')}
              onPress={() => setSearchOpen((open) => !open)}
            />
            <IconButton
              icon="ellipsis-horizontal"
              label={t('common.more')}
              onPress={() => setMenuOpen(true)}
            />
          </View>
        }
      />

      <View style={styles.summary}>
        <ThemedText type="small" themeColor="textSecondary">
          {t('chapters.summary', {
            total: chapters.length,
            read: readCount,
            downloaded: downloadedCount,
          })}
        </ThemedText>
        {error ? (
          <ThemedText type="small" themeColor="warning">
            {t('chapters.sourceError')}
          </ThemedText>
        ) : null}
      </View>

      {searchOpen ? (
        <View
          style={[
            styles.search,
            { borderColor: theme.border, backgroundColor: theme.backgroundElement },
          ]}
        >
          <Ionicons name="search" size={18} color={theme.textMuted} />
          <TextInput
            autoFocus
            value={search}
            onChangeText={(value) => {
              setSearch(value);
              setActiveSeries(null);
            }}
            placeholder={t('chapters.searchPlaceholder')}
            placeholderTextColor={theme.textMuted}
            style={[styles.searchInput, { color: theme.text }]}
            returnKeyType="search"
          />
          <IconButton
            icon="close"
            label={t('common.close')}
            onPress={() => {
              setSearch('');
              setActiveSeries(null);
            }}
          />
        </View>
      ) : null}

      <View style={styles.filters}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterContent}
        >
          <Chip
            label={t('chapters.sortBy', { name: sortModeLabel(sortPref.mode) })}
            icon="swap-vertical"
            onPress={() => setSortOpen(true)}
          />
          <Chip
            label={directionLabel(sortPref)}
            icon={sortPref.direction === 'asc' ? 'arrow-up' : 'arrow-down'}
            onPress={toggleDirection}
          />
          <Chip
            label={t('chapters.filterAll')}
            selected={filter === 'all'}
            onPress={() => {
              setFilter('all');
              setActiveSeries(null);
            }}
          />
          <Chip
            label={t('chapters.filterUnread')}
            selected={filter === 'unread'}
            onPress={() => {
              setFilter('unread');
              setActiveSeries(null);
            }}
          />
          <Chip
            label={t('chapters.filterDownloaded')}
            selected={filter === 'downloaded'}
            onPress={() => {
              setFilter('downloaded');
              setActiveSeries(null);
            }}
          />
        </ScrollView>
      </View>

      {activeGroup ? (
        <View
          style={[
            styles.seriesBar,
            { borderColor: theme.border, backgroundColor: theme.backgroundElement },
          ]}
        >
          <Pressable
            onPress={() => setActiveSeries(null)}
            accessibilityRole="button"
            accessibilityLabel={t('chapters.seriesBack')}
            style={styles.seriesBack}
          >
            <Ionicons name="chevron-back" size={18} color={theme.primary} />
            <ThemedText type="small" style={{ color: theme.primary }}>
              {t('chapters.seriesBack')}
            </ThemedText>
          </Pressable>
          <ThemedText
            type="small"
            themeColor="textSecondary"
            numberOfLines={1}
            style={styles.seriesName}
          >
            {activeGroup.title ?? t('chapters.seriesOther')}
          </ThemedText>
        </View>
      ) : null}

      {showSeriesCards ? (
        <FlatList
          key={`series-cards-${columns}`}
          data={seriesGroups}
          keyExtractor={(group) => group.key}
          numColumns={columns}
          columnWrapperStyle={styles.seriesRow}
          contentContainerStyle={styles.list}
          ListEmptyComponent={emptyList}
          renderItem={({ item: group }) => (
            <SeriesCard
              group={group}
              width={cardWidth}
              onPress={() => setActiveSeries(group.key)}
            />
          )}
        />
      ) : (
        <FlatList
          ref={listRef}
          data={displayChapters}
          keyExtractor={(chapter) => chapter.id}
          getItemLayout={(_, index) => ({
            length: ROW_HEIGHT,
            offset: ROW_HEIGHT * index,
            index,
          })}
          contentContainerStyle={styles.list}
          onScrollToIndexFailed={({ index, averageItemLength }) => {
            setTimeout(() => {
              listRef.current?.scrollToOffset({
                offset: Math.max(0, (averageItemLength || ROW_HEIGHT) * index - 180),
                animated: false,
              });
              setTimeout(() => {
                listRef.current?.scrollToIndex({
                  index,
                  viewPosition: 0.35,
                  animated: false,
                });
              }, 120);
            }, 100);
          }}
          initialNumToRender={16}
          windowSize={11}
          ListEmptyComponent={emptyList}
          renderItem={({ item }) => {
            const isCurrent = item.id === currentId;
            const number = item.number ?? item.position + 1;
            return (
              <Pressable
                onPress={() => openChapter(item.id)}
                onLongPress={() => setSelected(item)}
                delayLongPress={350}
                accessibilityRole="button"
                accessibilityLabel={`${number}. ${chapterDisplayTitle(item.title) || t('chapters.untitled')}`}
                style={({ pressed }) => [
                  styles.row,
                  {
                    backgroundColor: isCurrent
                      ? withAlpha(theme.primary, 0.08)
                      : pressed
                        ? theme.backgroundSelected
                        : theme.background,
                    borderBottomColor: theme.border,
                    borderLeftColor: isCurrent ? theme.primary : 'transparent',
                  },
                ]}
              >
                <ThemedText
                  type="small"
                  themeColor={isCurrent ? 'primary' : 'textMuted'}
                  style={styles.number}
                >
                  {number}
                </ThemedText>
                <View style={styles.titleBlock}>
                  {sortPref.mode !== 'series' && item.volume ? (
                    <ThemedText type="small" themeColor="textMuted" numberOfLines={1}>
                      {item.volume}
                    </ThemedText>
                  ) : null}
                  <ThemedText
                    type="default"
                    themeColor={isCurrent ? 'text' : 'textSecondary'}
                    numberOfLines={1}
                  >
                    {chapterDisplayTitle(item.title) || t('chapters.untitled')}
                  </ThemedText>
                </View>
                {item.readAt != null ? (
                  <Ionicons name="checkmark" size={17} color={theme.success} />
                ) : null}
                {item.hasContent ? (
                  <Ionicons name="download-outline" size={16} color={theme.textMuted} />
                ) : null}
              </Pressable>
            );
          }}
        />
      )}

      <Pressable
        onPress={() => {
          setJumpText(currentNumber ? String(currentNumber) : '');
          setJumpOpen(true);
        }}
        accessibilityRole="button"
        accessibilityLabel={t('chapters.jump')}
        style={({ pressed }) => [
          styles.fab,
          {
            backgroundColor: theme.primary,
            bottom: insets.bottom + Spacing.three,
            opacity: pressed ? 0.85 : 1,
          },
        ]}
      >
        <Ionicons name="navigate" size={18} color={theme.primaryText} />
        <ThemedText type="smallBold" style={{ color: theme.primaryText }}>
          {t('chapters.jump')}
        </ThemedText>
      </Pressable>

      <OptionSheet<ChapterSortMode>
        visible={sortOpen}
        title={t('chapters.sortTitle')}
        value={sortPref.mode}
        options={[
          { value: 'provider', label: t('chapters.sortProvider'), icon: 'list-outline' },
          { value: 'alphabetical', label: t('chapters.sortAlphabetical'), icon: 'text-outline' },
          {
            value: 'release-date',
            label: t('chapters.sortReleaseDate'),
            icon: 'calendar-outline',
          },
          { value: 'series', label: t('chapters.sortSeries'), icon: 'albums-outline' },
        ]}
        onSelect={(mode) => {
          if (mode) updateSort({ ...sortPref, mode });
          else setSortOpen(false);
        }}
        onClose={() => setSortOpen(false)}
      />

      <OptionSheet
        visible={selected != null}
        title={selected?.title || t('chapters.untitled')}
        value={null}
        options={[
          { value: 'read', label: t('chapters.markRead'), icon: 'checkmark-outline' },
          { value: 'unread', label: t('chapters.markUnread'), icon: 'ellipse-outline' },
          ...(sortPref.mode === 'provider'
            ? [
                {
                  value: 'through' as const,
                  label: t('chapters.markThrough'),
                  icon: 'checkmark-done-outline' as const,
                },
              ]
            : []),
          { value: 'download', label: t('chapters.downloadChapter'), icon: 'download-outline' },
          ...(selected?.hasContent
            ? [
                {
                  value: 'delete' as const,
                  label: t('chapters.deleteChapter'),
                  icon: 'trash-outline' as const,
                },
              ]
            : []),
        ]}
        onSelect={onRowAction}
        onClose={() => setSelected(null)}
      />

      <OptionSheet
        visible={menuOpen}
        title={t('chapters.title')}
        value={null}
        options={[
          { value: 'refresh', label: t('common.refresh'), icon: 'refresh' },
          {
            value: 'sort',
            label: t('chapters.sortTitle'),
            icon: 'swap-vertical',
          },
          { value: 'read', label: t('story.markAllRead'), icon: 'checkmark-done-outline' },
          { value: 'unread', label: t('story.markAllUnread'), icon: 'ellipse-outline' },
        ]}
        onSelect={onMenu}
        onClose={() => setMenuOpen(false)}
      />

      <Modal
        visible={jumpOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setJumpOpen(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalRoot}
        >
          <Pressable
            style={[styles.backdrop, { backgroundColor: theme.overlay }]}
            onPress={() => setJumpOpen(false)}
            importantForAccessibility="no"
          />
          <View
            style={[
              styles.jumpSheet,
              { backgroundColor: theme.backgroundElevated, borderColor: theme.border },
            ]}
          >
            <ThemedText type="heading">{t('chapters.jumpTitle')}</ThemedText>
            <TextInput
              autoFocus
              value={jumpText}
              onChangeText={setJumpText}
              keyboardType="number-pad"
              onSubmitEditing={jump}
              placeholder={t('chapters.jumpPlaceholder')}
              placeholderTextColor={theme.textMuted}
              style={[styles.jumpInput, { borderColor: theme.borderStrong, color: theme.text }]}
            />
            <ThemedText type="small" themeColor="textSecondary">
              {t('chapters.jumpRange', { total: maxChapterNumber })}
            </ThemedText>
            <View style={styles.jumpActions}>
              <Button
                title={t('chapters.current')}
                variant="secondary"
                onPress={() => {
                  setJumpOpen(false);
                  if (currentIndex < 0 || currentIndex >= filtered.length) return;
                  listRef.current?.scrollToIndex({
                    index: currentIndex,
                    viewPosition: 0.35,
                    animated: true,
                  });
                }}
              />
              <Button title={t('chapters.go')} onPress={jump} />
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </Screen>
  );
}

function SeriesCard({
  group,
  width,
  onPress,
}: {
  group: ChapterSeriesGroup<ChapterListItem>;
  width: number;
  onPress: () => void;
}) {
  const theme = useTheme();
  const title = group.title ?? t('chapters.seriesOther');
  const read = group.chapters.filter((chapter) => chapter.readAt != null).length;
  const meta = t('chapters.seriesMeta', { count: group.chapters.length, read });

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${meta}`}
      style={({ pressed }) => [
        styles.seriesCard,
        {
          width,
          backgroundColor: theme.backgroundElement,
          borderColor: theme.border,
          opacity: pressed ? 0.85 : 1,
        },
      ]}
    >
      <View style={[styles.seriesIcon, { backgroundColor: theme.backgroundSelected }]}>
        <Ionicons name="albums-outline" size={20} color={theme.primary} />
      </View>
      <ThemedText type="default" numberOfLines={2} style={styles.seriesTitle}>
        {title}
      </ThemedText>
      <ThemedText type="small" themeColor="textMuted" numberOfLines={1}>
        {meta}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  appActions: { flexDirection: 'row', alignItems: 'center' },
  summary: {
    gap: Spacing.half,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  search: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: Spacing.two,
    marginHorizontal: Spacing.three,
    paddingHorizontal: Spacing.twoHalf,
  },
  searchInput: { flex: 1, minHeight: 48, fontSize: 16 },
  filters: {
    paddingVertical: Spacing.two,
  },
  filterContent: {
    flexDirection: 'row',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
  },
  seriesBar: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: Spacing.two,
    paddingHorizontal: Spacing.three,
  },
  seriesBack: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.one,
    minHeight: 48,
  },
  seriesName: { flex: 1, textAlign: 'right' },
  seriesRow: { gap: Spacing.two, paddingHorizontal: Spacing.three, paddingBottom: Spacing.two },
  seriesCard: {
    borderWidth: StyleSheet.hairlineWidth,
    gap: Spacing.one,
    padding: Spacing.three,
  },
  seriesIcon: {
    alignItems: 'center',
    height: 36,
    justifyContent: 'center',
    marginBottom: Spacing.one,
    width: 36,
  },
  seriesTitle: { minHeight: 40 },
  list: { paddingBottom: 96 },
  row: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderLeftWidth: 2,
    flexDirection: 'row',
    gap: Spacing.two,
    height: ROW_HEIGHT,
    paddingHorizontal: Spacing.twoHalf,
  },
  number: { width: 48, fontVariant: ['tabular-nums'] },
  titleBlock: { flex: 1, gap: 1 },
  empty: { alignItems: 'center', gap: Spacing.two, padding: Spacing.five },
  fab: {
    alignItems: 'center',
    borderRadius: 24,
    flexDirection: 'row',
    gap: Spacing.one,
    minHeight: 48,
    paddingHorizontal: Spacing.three,
    position: 'absolute',
    right: Spacing.three,
  },
  modalRoot: { flex: 1, justifyContent: 'flex-end' },
  backdrop: {
    backgroundColor: 'rgba(0,0,0,0.5)',
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  jumpSheet: {
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: Spacing.two,
    padding: Spacing.four,
    paddingBottom: Spacing.five,
  },
  jumpInput: {
    borderWidth: StyleSheet.hairlineWidth,
    fontSize: 24,
    minHeight: 56,
    paddingHorizontal: Spacing.three,
  },
  jumpActions: { flexDirection: 'row', gap: Spacing.two, marginTop: Spacing.two },
});

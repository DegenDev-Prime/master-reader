import { Ionicons } from '@expo/vector-icons';
import { useCallback, useEffect, useState } from 'react';
import { Alert, FlatList, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { t } from '@/i18n';
import { AppBar } from '@/components/ui/app-bar';
import { Button } from '@/components/ui/button';
import { ErrorState } from '@/components/ui/error-state';
import { LoadingView } from '@/components/ui/loading';
import { Row, Section } from '@/components/ui/section';
import { Screen } from '@/components/ui/screen';
import { TextField } from '@/components/ui/text-field';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  addOpdsCatalog,
  fetchOpdsCatalog,
  importFromPicker,
  importOpdsEntry,
  normalizeCatalogUrl,
  removeOpdsCatalog,
  type ImportFormat,
  type OpdsEntry,
} from '@/services/import';
import { useSettingsStore } from '@/stores/settings';
import { useBackToParent } from '@/navigation/use-parent-back';

type CatalogState = {
  url: string;
  title: string | null;
  entries: OpdsEntry[];
  loading: boolean;
  error: string | null;
};

export default function ImportScreen() {
  const backToParent = useBackToParent();
  const catalogs = useSettingsStore((state) => state.settings.opdsCatalogs);

  const [busy, setBusy] = useState<ImportFormat | 'opds' | null>(null);
  const [newUrl, setNewUrl] = useState('');
  const [feeds, setFeeds] = useState<Record<string, CatalogState>>({});

  const loadCatalog = useCallback(async (url: string) => {
    setFeeds((current) => ({
      ...current,
      [url]: { url, title: null, entries: [], loading: true, error: null },
    }));
    try {
      const feed = await fetchOpdsCatalog(url);
      setFeeds((current) => ({
        ...current,
        [url]: { url, title: feed.title, entries: feed.entries, loading: false, error: null },
      }));
    } catch (error) {
      setFeeds((current) => ({
        ...current,
        [url]: {
          url,
          title: null,
          entries: [],
          loading: false,
          error: error instanceof Error ? error.message : t('import.opdsLoadFailed'),
        },
      }));
    }
  }, []);

  const loadAll = useCallback(async () => {
    const state = useSettingsStore.getState().settings.opdsCatalogs;
    await Promise.all(state.map((url) => loadCatalog(url)));
  }, [loadCatalog]);

  useEffect(() => {
    void loadAll();
  }, [catalogs, loadAll]);

  const addCatalog = useCallback(() => {
    const url = normalizeCatalogUrl(newUrl);
    if (!/^https?:\/\/.+\..+/.test(url)) {
      Alert.alert(t('import.opdsInvalid'));
      return;
    }
    setNewUrl('');
    void addOpdsCatalog(url);
  }, [newUrl]);

  const removeCatalog = useCallback((url: string) => {
    void (async () => {
      await removeOpdsCatalog(url);
      setFeeds((current) => {
        const next = { ...current };
        delete next[url];
        return next;
      });
    })();
  }, []);

  const importFile = useCallback(async (format: ImportFormat) => {
    setBusy(format);
    try {
      const result = await importFromPicker(format);
      if (result) {
        Alert.alert(t('import.doneTitle'), t('import.doneMessage', { count: result.chapterCount }));
      }
    } catch (error) {
      Alert.alert(
        t('import.failedTitle'),
        error instanceof Error ? error.message : t('import.failedMessage'),
      );
    } finally {
      setBusy(null);
    }
  }, []);

  const downloadEntry = useCallback(async (entry: OpdsEntry) => {
    setBusy('opds');
    try {
      const result = await importOpdsEntry(entry);
      Alert.alert(t('import.doneTitle'), t('import.doneMessage', { count: result.chapterCount }));
    } catch (error) {
      Alert.alert(
        t('import.failedTitle'),
        error instanceof Error ? error.message : t('import.failedMessage'),
      );
    } finally {
      setBusy(null);
    }
  }, []);

  return (
    <Screen>
      <AppBar title={t('import.screenTitle')} onBack={() => backToParent({ pathname: '/more' })} />
      <ScrollView contentContainerStyle={styles.content}>
        <Section title={t('import.filesTitle')} description={t('import.filesDescription')}>
          <Row
            label={t('import.epubButton')}
            description={t('import.epubDescription')}
            right={
              <Button
                title={busy === 'epub' ? t('import.importing') : t('common.choose')}
                icon="book-outline"
                variant="secondary"
                loading={busy === 'epub'}
                disabled={busy != null}
                onPress={() => void importFile('epub')}
              />
            }
          />
          <Row
            label={t('import.txtButton')}
            description={t('import.txtDescription')}
            right={
              <Button
                title={busy === 'txt' ? t('import.importing') : t('common.choose')}
                icon="document-text-outline"
                variant="secondary"
                loading={busy === 'txt'}
                disabled={busy != null}
                onPress={() => void importFile('txt')}
              />
            }
          />
        </Section>

        <Section title={t('import.opdsTitle')} description={t('import.opdsDescription')}>
          {catalogs.length === 0 ? (
            <View style={styles.emptyCatalogs}>
              <ThemedText type="small" themeColor="textSecondary">
                {t('import.opdsEmpty')}
              </ThemedText>
            </View>
          ) : null}
          {catalogs.map((url) => (
            <CatalogRow
              key={url}
              state={feeds[url] ?? { url, title: null, entries: [], loading: false, error: null }}
              busy={busy}
              onRemove={() => removeCatalog(url)}
              onReload={() => void loadCatalog(url)}
              onDownload={(entry) => void downloadEntry(entry)}
            />
          ))}
          <View style={styles.addRow}>
            <TextField
              icon="globe-outline"
              value={newUrl}
              onChangeText={setNewUrl}
              placeholder={t('import.opdsPlaceholder')}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              onSubmitEditing={addCatalog}
              returnKeyType="done"
            />
            <Button
              title={t('import.opdsAdd')}
              icon="add"
              disabled={!newUrl.trim()}
              onPress={addCatalog}
            />
          </View>
        </Section>
      </ScrollView>
    </Screen>
  );
}

function CatalogRow({
  state,
  busy,
  onRemove,
  onReload,
  onDownload,
}: {
  state: CatalogState;
  busy: ImportFormat | 'opds' | null;
  onRemove: () => void;
  onReload: () => void;
  onDownload: (entry: OpdsEntry) => void;
}) {
  const theme = useTheme();

  return (
    <View style={styles.catalog}>
      <View style={styles.catalogHeader}>
        <View style={styles.catalogTitle}>
          <ThemedText type="bodyStrong" numberOfLines={1}>
            {state.title ?? state.url}
          </ThemedText>
          {state.loading ? (
            <ThemedText type="small" themeColor="textMuted">
              {t('common.loading')}
            </ThemedText>
          ) : null}
        </View>
        <Button
          title={t('common.remove')}
          variant="ghost"
          onPress={onRemove}
          disabled={busy != null}
        />
      </View>

      {state.error ? (
        <View style={styles.catalogError}>
          <ErrorState message={state.error} onRetry={onReload} />
        </View>
      ) : state.loading ? (
        <LoadingView label={t('common.loading')} />
      ) : state.entries.length === 0 ? (
        <ThemedText type="small" themeColor="textSecondary">
          {t('import.opdsNoEntries')}
        </ThemedText>
      ) : (
        <FlatList
          data={state.entries.slice(0, 50)}
          keyExtractor={(entry) => entry.id}
          scrollEnabled={false}
          renderItem={({ item }) => (
            <Pressable
              onPress={() => onDownload(item)}
              accessibilityRole="button"
              accessibilityLabel={`${item.title}. ${t('import.opdsDownload')}`}
              style={({ pressed }) => [
                styles.entry,
                {
                  backgroundColor: pressed ? theme.backgroundSelected : theme.background,
                  borderBottomColor: theme.border,
                },
              ]}
            >
              <View style={styles.entryText}>
                <ThemedText type="default" numberOfLines={2}>
                  {item.title}
                </ThemedText>
                {item.author ? (
                  <ThemedText type="small" themeColor="textMuted" numberOfLines={1}>
                    {item.author}
                  </ThemedText>
                ) : null}
                {item.summary ? (
                  <ThemedText type="small" themeColor="textSecondary" numberOfLines={2}>
                    {item.summary}
                  </ThemedText>
                ) : null}
              </View>
              <Ionicons name="download-outline" size={20} color={theme.primary} />
            </Pressable>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: Spacing.three, gap: Spacing.four, paddingBottom: Spacing.six },
  emptyCatalogs: { padding: Spacing.two },
  addRow: {
    flexDirection: 'row',
    gap: Spacing.two,
    alignItems: 'center',
    padding: Spacing.two,
  },
  catalog: { gap: Spacing.two, padding: Spacing.two },
  catalogHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.two,
    justifyContent: 'space-between',
  },
  catalogTitle: { flex: 1, gap: 2 },
  catalogError: { paddingBottom: Spacing.two },
  entry: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: Spacing.two,
    paddingHorizontal: Spacing.one,
    paddingVertical: Spacing.two,
  },
  entryText: { flex: 1, gap: 2 },
});

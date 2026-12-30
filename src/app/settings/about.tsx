import Constants from 'expo-constants';
import { useEffect } from 'react';
import { AppState, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';

import { t } from '@/i18n';
import { AppBar } from '@/components/ui/app-bar';
import { Button } from '@/components/ui/button';
import { Row, Section } from '@/components/ui/section';
import { Screen } from '@/components/ui/screen';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAppUpdateStore, type AppUpdateError } from '@/stores/app-update';
import { useSettingsStore } from '@/stores/settings';
import { formatBytes } from '@/utils/format';
import { useBackToParent } from '@/navigation/use-parent-back';

function updateErrorMessage(error: AppUpdateError | null): string | null {
  if (!error) return null;
  return t(`appUpdate.errors.${error}`);
}

export default function AboutSettingsScreen() {
  const backToParent = useBackToParent();
  const theme = useTheme();
  const reset = useSettingsStore((state) => state.reset);
  const appUpdateReset = useAppUpdateStore((state) => state.reset);
  const checkForAppUpdates = useSettingsStore((state) => state.settings.checkForAppUpdates);
  const setSetting = useSettingsStore((state) => state.setSetting);
  const currentVersion = useAppUpdateStore((state) => state.currentVersion);
  const checkStatus = useAppUpdateStore((state) => state.checkStatus);
  const update = useAppUpdateStore((state) => state.update);
  const downloadStatus = useAppUpdateStore((state) => state.downloadStatus);
  const progress = useAppUpdateStore((state) => state.progress);
  const error = useAppUpdateStore((state) => state.error);
  const permissionNeeded = useAppUpdateStore((state) => state.permissionNeeded);
  const check = useAppUpdateStore((state) => state.check);
  const download = useAppUpdateStore((state) => state.download);
  const cancelDownload = useAppUpdateStore((state) => state.cancelDownload);
  const install = useAppUpdateStore((state) => state.install);
  const refreshInstallPermission = useAppUpdateStore((state) => state.refreshInstallPermission);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshInstallPermission();
    });
    return () => subscription.remove();
  }, [refreshInstallPermission]);

  const progressPercent =
    progress && progress.total && progress.total > 0
      ? Math.min(100, Math.round((progress.received / progress.total) * 100))
      : null;
  const progressLabel =
    progressPercent != null
      ? t('appUpdate.downloadingPercent', { percent: progressPercent })
      : t('appUpdate.downloading', { received: formatBytes(progress?.received ?? 0) });
  const errorMessage = permissionNeeded ? null : updateErrorMessage(error ?? null);

  return (
    <Screen>
      <AppBar title={t('settings.about')} onBack={() => backToParent({ pathname: '/settings' })} />
      <ScrollView contentContainerStyle={styles.content}>
        <Section title={t('settings.about')}>
          <Row
            label={t('settings.version')}
            right={
              <ThemedText type="small" themeColor="textSecondary">
                {Constants.expoConfig?.version ?? currentVersion}
              </ThemedText>
            }
          />
          <View style={styles.about}>
            <ThemedText type="small" themeColor="textSecondary">
              {t('settings.disclaimer')}
            </ThemedText>
          </View>
        </Section>

        <Section title={t('appUpdate.title')}>
          <Row
            label={t('appUpdate.autoCheck')}
            description={t('appUpdate.autoCheckDescription')}
            right={
              <Switch
                value={checkForAppUpdates}
                onValueChange={(value) => {
                  void setSetting('checkForAppUpdates', value);
                  if (value) void check();
                }}
                trackColor={{ true: theme.primary, false: theme.border }}
              />
            }
          />
          <Row
            label={t('appUpdate.checkNow')}
            right={
              <Button
                variant="secondary"
                title={
                  checkStatus === 'checking' ? t('appUpdate.checking') : t('appUpdate.checkNow')
                }
                loading={checkStatus === 'checking'}
                disabled={downloadStatus === 'downloading'}
                onPress={() => void check({ force: true })}
              />
            }
          />
          <View style={styles.updateBody}>
            {checkStatus === 'up-to-date' ? (
              <ThemedText type="small" themeColor="textSecondary">
                {t('appUpdate.upToDate')}
              </ThemedText>
            ) : null}
            {checkStatus === 'error' && !update ? (
              <ThemedText type="small" themeColor="warning">
                {updateErrorMessage(error)}
              </ThemedText>
            ) : null}
            {update ? (
              <View style={[styles.updateCard, { borderColor: theme.border }]}>
                <ThemedText type="default">
                  {t('appUpdate.available', { version: update.version })}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary">
                  {t('appUpdate.assetMeta', {
                    name: update.asset.name,
                    size: formatBytes(update.asset.size),
                  })}
                </ThemedText>
                {update.notes?.trim() ? (
                  <View style={styles.notes}>
                    <ThemedText type="eyebrow">{t('appUpdate.whatsNew')}</ThemedText>
                    <ThemedText type="small" themeColor="textSecondary" selectable>
                      {update.notes.trim()}
                    </ThemedText>
                  </View>
                ) : null}

                {downloadStatus === 'downloading' ? (
                  <View style={styles.progressBlock}>
                    <View
                      style={[styles.progressTrack, { backgroundColor: theme.backgroundSelected }]}
                      accessibilityRole="progressbar"
                      accessibilityLabel={progressLabel}
                      accessibilityValue={{
                        min: 0,
                        max: 100,
                        now: progressPercent ?? 0,
                      }}
                    >
                      <View
                        style={[
                          styles.progressFill,
                          {
                            backgroundColor: theme.primary,
                            width: `${progressPercent ?? 0}%`,
                          },
                        ]}
                      />
                    </View>
                    <View style={styles.progressRow}>
                      <ThemedText type="small" themeColor="textSecondary">
                        {progressLabel}
                      </ThemedText>
                      <Button
                        title={t('appUpdate.cancel')}
                        variant="ghost"
                        onPress={cancelDownload}
                      />
                    </View>
                  </View>
                ) : downloadStatus === 'ready' ? (
                  <View style={styles.downloadActions}>
                    <ThemedText type="small" themeColor="textSecondary">
                      {t('appUpdate.downloaded')}
                    </ThemedText>
                    <Button
                      title={t('appUpdate.install')}
                      icon="download-outline"
                      onPress={() => void install()}
                    />
                  </View>
                ) : (
                  <Button
                    title={t('appUpdate.download')}
                    icon="cloud-download-outline"
                    onPress={() => void download()}
                  />
                )}

                {permissionNeeded ? (
                  <ThemedText type="small" themeColor="textSecondary">
                    {t('appUpdate.permission')}
                  </ThemedText>
                ) : null}
                {errorMessage ? (
                  <ThemedText type="small" themeColor="warning">
                    {errorMessage}
                  </ThemedText>
                ) : null}
              </View>
            ) : null}
          </View>
        </Section>

        <Pressable
          style={styles.reset}
          onPress={() => {
            void reset();
            void appUpdateReset();
          }}
        >
          <ThemedText type="smallBold" style={{ color: theme.danger }}>
            {t('settings.reset')}
          </ThemedText>
        </Pressable>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: Spacing.three, gap: Spacing.four, paddingBottom: Spacing.six },
  about: { padding: Spacing.three },
  updateBody: { padding: Spacing.three, gap: Spacing.two },
  updateCard: {
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: Spacing.two,
    paddingTop: Spacing.three,
  },
  notes: { gap: Spacing.one, paddingVertical: Spacing.one },
  progressBlock: { gap: Spacing.two },
  progressTrack: { height: 4, width: '100%' },
  progressFill: { height: 4 },
  progressRow: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  downloadActions: { gap: Spacing.two },
  reset: { alignItems: 'center', paddingVertical: Spacing.three },
});

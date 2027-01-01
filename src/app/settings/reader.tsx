import { ScrollView, StyleSheet, View } from 'react-native';

import { t } from '@/i18n';
import { AppBar } from '@/components/ui/app-bar';
import { Chip } from '@/components/ui/chip';
import { Row, Section } from '@/components/ui/section';
import { Screen } from '@/components/ui/screen';
import { Stepper } from '@/components/ui/stepper';
import { Spacing } from '@/constants/theme';
import type {
  ReaderFontFamily,
  ReaderPagination,
  ReaderSettings,
  ReaderThemeName,
} from '@/services/settings';
import { useSettingsStore } from '@/stores/settings';
import { useBackToParent } from '@/navigation/use-parent-back';

const READER_THEMES: { value: ReaderThemeName; label: string }[] = [
  { value: 'light', label: t('settings.readerTheme.light') },
  { value: 'sepia', label: t('settings.readerTheme.sepia') },
  { value: 'dark', label: t('settings.readerTheme.dark') },
  { value: 'black', label: t('settings.readerTheme.black') },
  { value: 'eink', label: t('settings.readerTheme.eink') },
];

const READER_FONTS: { value: ReaderFontFamily; label: string }[] = [
  { value: 'system', label: t('settings.font.system') },
  { value: 'serif', label: t('settings.font.serif') },
  { value: 'opendyslexic', label: t('settings.font.opendyslexic') },
];

const ALIGNMENTS: { value: ReaderSettings['textAlign']; label: string }[] = [
  { value: 'left', label: t('settings.alignment.left') },
  { value: 'justify', label: t('settings.alignment.justify') },
];

const PAGINATION: { value: ReaderPagination; label: string }[] = [
  { value: 'horizontal', label: t('settings.paginationStyle.horizontal') },
  { value: 'vertical', label: t('settings.paginationStyle.vertical') },
];

export default function ReaderSettingsScreen() {
  const backToParent = useBackToParent();
  const settings = useSettingsStore((state) => state.settings);
  const setSetting = useSettingsStore((state) => state.setSetting);

  const updateReader = (patch: Partial<ReaderSettings>) => {
    void setSetting('reader', { ...settings.reader, ...patch });
  };

  return (
    <Screen>
      <AppBar title={t('settings.reader')} onBack={() => backToParent({ pathname: '/settings' })} />
      <ScrollView contentContainerStyle={styles.content}>
        <Section title={t('settings.readerTheme.light') + ' / ' + t('settings.readerTheme.dark')}>
          <View style={styles.chips}>
            {READER_THEMES.map((option) => (
              <Chip
                key={option.value}
                label={option.label}
                selected={settings.reader.theme === option.value}
                onPress={() => updateReader({ theme: option.value })}
              />
            ))}
          </View>
          <View style={styles.chips}>
            {READER_FONTS.map((option) => (
              <Chip
                key={option.value}
                label={option.label}
                selected={settings.reader.fontFamily === option.value}
                onPress={() => updateReader({ fontFamily: option.value })}
              />
            ))}
          </View>
          <Row
            label={t('settings.fontSize')}
            right={
              <Stepper
                value={settings.reader.fontSize}
                onDecrease={() =>
                  updateReader({ fontSize: Math.max(12, settings.reader.fontSize - 1) })
                }
                onIncrease={() =>
                  updateReader({ fontSize: Math.min(32, settings.reader.fontSize + 1) })
                }
              />
            }
          />
          <Row
            label={t('settings.lineHeight')}
            right={
              <Stepper
                value={settings.reader.lineHeight}
                step={0.1}
                onDecrease={() =>
                  updateReader({
                    lineHeight: Math.max(
                      1.2,
                      Math.round((settings.reader.lineHeight - 0.1) * 10) / 10,
                    ),
                  })
                }
                onIncrease={() =>
                  updateReader({
                    lineHeight: Math.min(
                      2.4,
                      Math.round((settings.reader.lineHeight + 0.1) * 10) / 10,
                    ),
                  })
                }
              />
            }
          />
          <View style={styles.chips}>
            {ALIGNMENTS.map((option) => (
              <Chip
                key={option.value}
                label={option.label}
                selected={settings.reader.textAlign === option.value}
                onPress={() => updateReader({ textAlign: option.value })}
              />
            ))}
          </View>
          <Row
            label={t('settings.pagination')}
            right={
              <View style={styles.chipsInline}>
                {PAGINATION.map((option) => (
                  <Chip
                    key={option.value}
                    label={option.label}
                    selected={settings.reader.pagination === option.value}
                    onPress={() => updateReader({ pagination: option.value })}
                  />
                ))}
              </View>
            }
          />
          <Row
            label={t('reader.reduceAnimation')}
            description={t('reader.reduceAnimationDescription')}
            right={
              <View
                accessibilityRole="radiogroup"
                accessibilityLabel={t('reader.reduceAnimation')}
                style={styles.chipsInline}
              >
                <Chip
                  label={t('reader.toggleOn')}
                  role="radio"
                  selected={settings.reader.reducePageAnimation}
                  onPress={() => updateReader({ reducePageAnimation: true })}
                />
                <Chip
                  label={t('reader.toggleOff')}
                  role="radio"
                  selected={!settings.reader.reducePageAnimation}
                  onPress={() => updateReader({ reducePageAnimation: false })}
                />
              </View>
            }
          />
          <Row
            label={t('reader.continuousReading')}
            description={t('reader.continuousReadingDescription')}
            right={
              <View
                accessibilityRole="radiogroup"
                accessibilityLabel={t('reader.continuousReading')}
                style={styles.chipsInline}
              >
                <Chip
                  label={t('reader.toggleOn')}
                  role="radio"
                  selected={settings.reader.continuousReading}
                  onPress={() => updateReader({ continuousReading: true })}
                />
                <Chip
                  label={t('reader.toggleOff')}
                  role="radio"
                  selected={!settings.reader.continuousReading}
                  onPress={() => updateReader({ continuousReading: false })}
                />
              </View>
            }
          />
          <Row
            label={t('reader.autoScroll')}
            right={
              <View
                accessibilityRole="radiogroup"
                accessibilityLabel={t('reader.autoScroll')}
                style={styles.chipsInline}
              >
                <Chip
                  label={t('reader.toggleOn')}
                  role="radio"
                  selected={settings.reader.autoScroll}
                  onPress={() => updateReader({ autoScroll: true })}
                />
                <Chip
                  label={t('reader.toggleOff')}
                  role="radio"
                  selected={!settings.reader.autoScroll}
                  onPress={() => updateReader({ autoScroll: false })}
                />
              </View>
            }
          />
          {settings.reader.autoScroll ? (
            <Row
              label={t('reader.autoScrollLabel')}
              right={
                <Stepper
                  value={settings.reader.autoScrollSpeed}
                  onDecrease={() =>
                    updateReader({
                      autoScrollSpeed: Math.max(1, settings.reader.autoScrollSpeed - 1),
                    })
                  }
                  onIncrease={() =>
                    updateReader({
                      autoScrollSpeed: Math.min(10, settings.reader.autoScrollSpeed + 1),
                    })
                  }
                />
              }
            />
          ) : null}
          <Row
            label={t('settings.volumeKeys')}
            description={t('settings.volumeKeysDescription')}
            right={
              <View
                accessibilityRole="radiogroup"
                accessibilityLabel={t('settings.volumeKeys')}
                style={styles.chipsInline}
              >
                <Chip
                  label={t('reader.toggleOn')}
                  role="radio"
                  selected={settings.navigateWithVolumeRocker}
                  onPress={() => void setSetting('navigateWithVolumeRocker', true)}
                />
                <Chip
                  label={t('reader.toggleOff')}
                  role="radio"
                  selected={!settings.navigateWithVolumeRocker}
                  onPress={() => void setSetting('navigateWithVolumeRocker', false)}
                />
              </View>
            }
          />
        </Section>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: Spacing.three, gap: Spacing.four, paddingBottom: Spacing.six },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
    padding: Spacing.three,
  },
  chipsInline: { flexDirection: 'row', gap: Spacing.two },
});

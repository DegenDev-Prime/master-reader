import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { t } from '@/i18n';
import { ANNOTATION_COLORS, type AnnotationColor } from '@/db/repositories';
import { ANNOTATION_BASE_COLORS, type ReaderPalette } from '@/theme/reader';

type Props = {
  visible: boolean;
  palette: ReaderPalette;
  /** Existing annotation on the long-pressed paragraph, when one exists. */
  color: AnnotationColor | null;
  note: string | null;
  onSave: (color: AnnotationColor, note: string | null) => void;
  onRemove: () => void;
  onClose: () => void;
};

// Drafts are seeded from props at mount; the parent remounts the sheet with a
// new key for each long-pressed paragraph, so no reset effect is needed.
export function AnnotationSheet({
  visible,
  palette,
  color,
  note,
  onSave,
  onRemove,
  onClose,
}: Props) {
  const insets = useSafeAreaInsets();
  const [draftColor, setDraftColor] = useState<AnnotationColor>(color ?? 'yellow');
  const [draftNote, setDraftNote] = useState(note ?? '');

  const swatches = ANNOTATION_BASE_COLORS;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={t('common.close')} />
      <View style={styles.center}>
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: palette.surface,
              borderColor: palette.border,
              paddingBottom: insets.bottom + 16,
            },
          ]}
        >
          <View style={styles.header}>
            <Text style={[styles.title, { color: palette.text }]}>{t('reader.annotate')}</Text>
            <Pressable
              onPress={onClose}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel={t('common.close')}
            >
              <Ionicons name="close" size={22} color={palette.text} />
            </Pressable>
          </View>

          <View style={styles.colors}>
            {ANNOTATION_COLORS.map((option) => (
              <Pressable
                key={option}
                onPress={() => setDraftColor(option)}
                accessibilityRole="radio"
                accessibilityState={{ selected: draftColor === option }}
                accessibilityLabel={t(`reader.annotationColor.${option}`)}
                style={[
                  styles.swatch,
                  { backgroundColor: swatches[option], borderColor: palette.border },
                  draftColor === option && styles.swatchSelected,
                ]}
              >
                {draftColor === option ? (
                  <Ionicons name="checkmark" size={18} color="#000000" />
                ) : null}
              </Pressable>
            ))}
          </View>

          <TextInput
            value={draftNote}
            onChangeText={setDraftNote}
            placeholder={t('reader.annotationNotePlaceholder')}
            placeholderTextColor={palette.muted}
            multiline
            style={[styles.note, { color: palette.text, borderColor: palette.border }]}
            accessibilityLabel={t('reader.annotationNote')}
          />

          <Pressable
            onPress={() => onSave(draftColor, draftNote.trim() ? draftNote : null)}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.primary,
              { backgroundColor: palette.link, opacity: pressed ? 0.85 : 1 },
            ]}
          >
            <Text style={[styles.primaryLabel, { color: palette.background }]}>
              {t('reader.annotationSave')}
            </Text>
          </Pressable>

          {color != null ? (
            <Pressable
              onPress={onRemove}
              accessibilityRole="button"
              style={({ pressed }) => [styles.secondary, { opacity: pressed ? 0.8 : 1 }]}
            >
              <Text style={[styles.secondaryLabel, { color: palette.muted }]}>
                {t('reader.annotationRemove')}
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  center: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    padding: 24,
  },
  sheet: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 14,
    paddingTop: 16,
    paddingHorizontal: 20,
    width: '100%',
    maxWidth: 420,
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  title: { fontSize: 18, fontWeight: '700' },
  colors: {
    flexDirection: 'row',
    gap: 12,
  },
  swatch: {
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    height: 44,
    justifyContent: 'center',
    width: 44,
  },
  swatchSelected: {
    borderWidth: 3,
  },
  note: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    minHeight: 72,
    padding: 10,
    textAlignVertical: 'top',
  },
  primary: {
    alignItems: 'center',
    borderRadius: 8,
    justifyContent: 'center',
    minHeight: 48,
  },
  primaryLabel: { fontSize: 15, fontWeight: '600' },
  secondary: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
  },
  secondaryLabel: { fontSize: 14, fontWeight: '500' },
});

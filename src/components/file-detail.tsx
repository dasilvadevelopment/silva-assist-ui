import { useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { PathLabel, QuestionCard } from '@/components/question-card';
import { SuggestionsList } from '@/components/suggestions-list';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  deleteFile,
  fileContentUrl,
  patchFile,
  reprocessFile,
  type FileRecord,
} from '@/lib/files-api';

const STATUS_LABELS: Record<string, string> = {
  done: 'Filed',
  needs_review: 'Needs your input',
  failed: 'Failed',
  pending: 'Queued',
  processing: 'Processing',
};

/** Loose YYYY-MM-DD check — the API validates the real format. */
function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function formatSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface FileDetailProps {
  /** The file to show. Mount with `key={file.id}` so state resets per file. */
  file: FileRecord;
  /** Called with the updated record after a save / approve / reprocess. */
  onChanged: (file: FileRecord) => void;
  /** Called after a successful delete — the screen closes the detail. */
  onDeleted: () => void;
  onClose: () => void;
}

/**
 * Detail panel for one file: its open question (if any), preview,
 * extracted fields (editable), and actions — save corrections (PATCH),
 * re-run the pipeline, delete.
 */
export function FileDetail({ file, onChanged, onDeleted, onClose }: FileDetailProps) {
  const theme = useTheme();
  const [category, setCategory] = useState(file.category ?? '');
  const [city, setCity] = useState(file.location_city ?? '');
  const [merchant, setMerchant] = useState(file.merchant ?? '');
  const [documentDate, setDocumentDate] = useState(file.document_date ?? '');
  const [note, setNote] = useState(file.caption ?? '');
  const noteChanged = note.trim() !== (file.caption ?? '');
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isImage = file.mime_type.startsWith('image/');
  const contentUrl = fileContentUrl(file);
  const statusColor =
    {
      done: theme.success,
      needs_review: theme.warning,
      failed: theme.danger,
    }[file.status as string] ?? theme.textSecondary;
  const inputStyle = [styles.input, { color: theme.text, borderColor: theme.border }];

  const trimmed = {
    category: category.trim(),
    location_city: city.trim(),
    merchant: merchant.trim(),
    document_date: documentDate.trim(),
  };
  const dirty =
    trimmed.category !== (file.category ?? '') ||
    trimmed.location_city !== (file.location_city ?? '') ||
    trimmed.merchant !== (file.merchant ?? '') ||
    trimmed.document_date !== (file.document_date ?? '');
  const dateValid = trimmed.document_date === '' || isIsoDate(trimmed.document_date);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  }

  // Only non-empty fields are sent: an explicit null would clash with the
  // API's category-proposal validation (a null category is rejected), and
  // clearing a field is not a supported correction yet.
  function save() {
    const patch: Record<string, string> = {};
    if (trimmed.category !== '') {
      patch.category = trimmed.category;
    }
    if (trimmed.location_city !== '') {
      patch.location_city = trimmed.location_city;
    }
    if (trimmed.merchant !== '') {
      patch.merchant = trimmed.merchant;
    }
    if (trimmed.document_date !== '') {
      patch.document_date = trimmed.document_date;
    }
    void run(async () => {
      onChanged(await patchFile(file.id, patch));
    });
  }
  function reprocess() {
    void run(async () => {
      onChanged(await reprocessFile(file.id));
    });
  }
  /** Save the note and classify again, so the file moves where the note says. */
  function refileWithNote() {
    void run(async () => {
      onChanged(await reprocessFile(file.id, note.trim()));
    });
  }

  function remove() {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    void run(async () => {
      await deleteFile(file.id);
      onDeleted();
    });
  }

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.header}>
          <ThemedText type="smallBold" numberOfLines={1} style={styles.headerTitle}>
            {file.original_filename}
          </ThemedText>
          <Pressable onPress={onClose} hitSlop={Spacing.two} style={styles.closeButton}>
            <ThemedText type="smallBold" themeColor="textSecondary">
              Done
            </ThemedText>
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled">
          <View style={styles.statusRow}>
            <View style={[styles.dot, { backgroundColor: statusColor }]} />
            <ThemedText type="smallBold">{STATUS_LABELS[file.status] ?? file.status}</ThemedText>
            {file.error ? (
              <ThemedText type="small" style={[styles.errorText, { color: theme.danger }]}>
                {file.error}
              </ThemedText>
            ) : null}
          </View>

          {file.status === 'needs_review' ? (
            <QuestionCard file={file} onAnswered={onChanged} hideHeader />
          ) : file.category ? (
            <View style={[styles.storedIn, { backgroundColor: theme.backgroundElement }]}>
              <Icon name="folder" size={18} color={theme.accent} />
              <View style={styles.storedInText}>
                <PathLabel path={file.category} />
                <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                  {file.stored_path}
                </ThemedText>
              </View>
            </View>
          ) : null}

          <SuggestionsList fileId={file.id} title={false} />

          {isImage ? (
            <Image
              source={{ uri: contentUrl }}
              style={styles.preview}
              contentFit="contain"
              transition={150}
            />
          ) : (
            <ThemedView type="backgroundElement" style={styles.previewPlaceholder}>
              <ThemedText style={styles.placeholderIcon}>📄</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {file.mime_type}
              </ThemedText>
            </ThemedView>
          )}

          <Pressable
            onPress={() => Linking.openURL(contentUrl)}
            hitSlop={Spacing.one}
            style={({ pressed }) => [styles.linkButton, pressed && styles.pressed]}>
            <ThemedText type="linkPrimary">Open original</ThemedText>
          </Pressable>
          <ThemedView type="backgroundElement" style={styles.section}>
            <ThemedText type="smallBold">Note</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              A short hint like “work dinner” or “holiday Portugal”. Re-filing reads the file again
              and puts it in the folder the note points to (or asks when that is unclear).
            </ThemedText>
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder="e.g. work dinner"
              placeholderTextColor={theme.textSecondary}
              maxLength={500}
              style={inputStyle}
            />
            <View style={styles.actions}>
              <Pressable
                onPress={refileWithNote}
                disabled={!noteChanged || busy}
                style={({ pressed }) => [
                  styles.primaryButton,
                  (!noteChanged || busy) && styles.buttonDisabled,
                  pressed && styles.pressed,
                ]}>
                <ThemedText type="smallBold" style={styles.primaryText}>
                  {note.trim() ? 'Re-file with note' : 'Remove note and re-file'}
                </ThemedText>
              </Pressable>
            </View>
          </ThemedView>

          <ThemedView type="backgroundElement" style={styles.section}>
            <ThemedText type="smallBold">Extracted fields</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              Correct anything the extractor got wrong, then save — the file moves to the
              matching folder and is re-indexed.
            </ThemedText>

            <View style={styles.field}>
              <ThemedText type="small" themeColor="textSecondary" style={styles.fieldLabel}>
                Category
              </ThemedText>
              <TextInput
                value={category}
                onChangeText={setCategory}
                placeholder="e.g. bills/restaurant"
                placeholderTextColor={theme.textSecondary}
                autoCapitalize="none"
                style={inputStyle}
              />
            </View>
            <View style={styles.field}>
              <ThemedText type="small" themeColor="textSecondary" style={styles.fieldLabel}>
                City
              </ThemedText>
              <TextInput
                value={city}
                onChangeText={setCity}
                placeholder="e.g. Lisbon"
                placeholderTextColor={theme.textSecondary}
                style={inputStyle}
              />
            </View>
            <View style={styles.field}>
              <ThemedText type="small" themeColor="textSecondary" style={styles.fieldLabel}>
                Merchant
              </ThemedText>
              <TextInput
                value={merchant}
                onChangeText={setMerchant}
                placeholder="e.g. Continente"
                placeholderTextColor={theme.textSecondary}
                style={inputStyle}
              />
            </View>
            <View style={styles.field}>
              <ThemedText type="small" themeColor="textSecondary" style={styles.fieldLabel}>
                Date
              </ThemedText>
              <TextInput
                value={documentDate}
                onChangeText={setDocumentDate}
                placeholder="YYYY-MM-DD"
                placeholderTextColor={theme.textSecondary}
                autoCapitalize="none"
                style={[...inputStyle, !dateValid && styles.inputInvalid]}
              />
              {!dateValid ? (
                <ThemedText type="small" style={styles.validationError}>
                  Use the format YYYY-MM-DD.
                </ThemedText>
              ) : null}
            </View>

            <View style={styles.actions}>
              <Pressable
                onPress={save}
                disabled={!dirty || busy || !dateValid}
                style={({ pressed }) => [
                  styles.primaryButton,
                  (!dirty || busy || !dateValid) && styles.buttonDisabled,
                  pressed && styles.pressed,
                ]}>
                <ThemedText type="smallBold" style={styles.primaryText}>
                  Save corrections
                </ThemedText>
              </Pressable>
            </View>
          </ThemedView>
          <ThemedView type="backgroundElement" style={styles.section}>
            <ThemedText type="smallBold">Details</ThemedText>
            <DetailRow label="Size" value={formatSize(file.size)} />
            <DetailRow label="Type" value={file.mime_type} />
            <DetailRow
              label="Confidence"
              value={file.confidence !== null ? `${Math.round(file.confidence * 100)}%` : null}
            />
            <DetailRow
              label="Total"
              value={
                file.total_amount
                  ? `${file.total_amount}${file.currency ? ` ${file.currency}` : ''}`
                  : null
              }
            />
            <DetailRow label="Uploaded" value={new Date(file.created_at).toLocaleDateString()} />
            {file.tags.length > 0 ? <DetailRow label="Tags" value={file.tags.join(', ')} /> : null}
            {file.summary ? (
              <View style={styles.detailRow}>
                <ThemedText type="small" themeColor="textSecondary" style={styles.detailLabel}>
                  Summary
                </ThemedText>
                <ThemedText type="small" style={styles.detailValue}>
                  {file.summary}
                </ThemedText>
              </View>
            ) : null}
          </ThemedView>

          <View style={styles.actions}>
            <Pressable
              onPress={reprocess}
              disabled={busy}
              style={({ pressed }) => [
                styles.secondaryButton,
                busy && styles.buttonDisabled,
                pressed && styles.pressed,
              ]}>
              <ThemedText type="smallBold">Reprocess</ThemedText>
            </Pressable>
            <Pressable
              onPress={remove}
              disabled={busy}
              style={({ pressed }) => [
                styles.dangerButton,
                confirmDelete && styles.dangerButtonArmed,
                busy && styles.buttonDisabled,
                pressed && styles.pressed,
              ]}>
              <ThemedText
                type="smallBold"
                style={confirmDelete ? styles.primaryText : styles.dangerText}>
                {confirmDelete ? 'Tap again to delete' : 'Delete'}
              </ThemedText>
            </Pressable>
          </View>

          {busy ? <ActivityIndicator style={styles.spinner} /> : null}
          {error !== null ? (
            <ThemedText type="small" style={styles.errorText}>
              {error}
            </ThemedText>
          ) : null}
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

function DetailRow({ label, value }: { label: string; value: string | null }) {
  if (!value) {
    return null;
  }
  return (
    <View style={styles.detailRow}>
      <ThemedText type="small" themeColor="textSecondary" style={styles.detailLabel}>
        {label}
      </ThemedText>
      <ThemedText type="small" style={styles.detailValue} numberOfLines={2}>
        {value}
      </ThemedText>
    </View>
  );
}
const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.two,
  },
  headerTitle: {
    flex: 1,
  },
  closeButton: {
    paddingVertical: Spacing.one,
    paddingHorizontal: Spacing.two,
  },
  scrollContent: {
    paddingHorizontal: Spacing.four,
    paddingBottom: Spacing.six,
    gap: Spacing.three,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    flexWrap: 'wrap',
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  errorText: {
    color: '#ef4444',
    flexShrink: 1,
  },
  preview: {
    width: '100%',
    height: 260,
    borderRadius: Spacing.two,
    backgroundColor: 'rgba(120, 120, 128, 0.12)',
  },
  previewPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.one,
    borderRadius: Spacing.two,
    paddingVertical: Spacing.five,
  },
  placeholderIcon: {
    fontSize: 40,
  },
  linkButton: {
    alignSelf: 'flex-start',
    paddingVertical: Spacing.one,
  },
  section: {
    borderRadius: Radius.large,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  field: {
    gap: Spacing.half,
  },
  fieldLabel: {
    marginTop: Spacing.one,
  },
  input: {
    borderRadius: Spacing.two,
    borderWidth: 1,
    borderColor: 'rgba(120, 120, 128, 0.32)',
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.two - 2,
    fontSize: 16,
  },
  inputInvalid: {
    borderColor: '#ef4444',
  },
  validationError: {
    color: '#ef4444',
  },
  actions: {
    flexDirection: 'row',
    gap: Spacing.two,
    flexWrap: 'wrap',
  },
  storedIn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    borderRadius: Radius.medium,
    padding: Spacing.three,
  },
  storedInText: {
    flex: 1,
    gap: Spacing.half,
  },
  primaryButton: {
    borderRadius: Radius.medium,
    backgroundColor: '#1F78E0',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  primaryText: {
    color: '#ffffff',
  },
  secondaryButton: {
    flex: 1,
    alignItems: 'center',
    borderRadius: Spacing.two,
    backgroundColor: 'rgba(120, 120, 128, 0.16)',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  dangerButton: {
    flex: 1,
    alignItems: 'center',
    borderRadius: Spacing.two,
    backgroundColor: 'rgba(239, 68, 68, 0.14)',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  dangerButtonArmed: {
    backgroundColor: '#ef4444',
  },
  dangerText: {
    color: '#ef4444',
  },
  buttonDisabled: {
    opacity: 0.4,
  },
  pressed: {
    opacity: 0.6,
  },
  spinner: {
    alignSelf: 'center',
  },
  detailRow: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  detailLabel: {
    width: 84,
  },
  detailValue: {
    flex: 1,
  },
});
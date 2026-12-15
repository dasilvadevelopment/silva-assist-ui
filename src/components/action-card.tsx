import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { cancelAction, confirmAction, toChatAction } from '@/lib/assistant-api';
import type { ChatAction } from '@/lib/chats-api';
import { ensureUnlocked } from '@/lib/native';

/** Readable names for the tool arguments shown in the Edit form. */
const FIELD_LABELS: Record<string, string> = {
  fact: 'Fact',
  title: 'Title',
  due: 'Due (YYYY-MM-DD or YYYY-MM-DDTHH:MM)',
  start: 'Start (YYYY-MM-DDTHH:MM or YYYY-MM-DD)',
  end: 'End',
  duration_minutes: 'Duration (minutes)',
  location: 'Location',
  notes: 'Notes',
  priority: 'Priority (1 high – 9 low)',
  calendar: 'Calendar',
  memory_id: 'Memory number',
  folder: 'Folder (e.g. bills/restaurant)',
  files: 'Its files: move or delete',
  move_to: 'Move the files to',
};

const TOOL_ICONS: Record<string, IconName> = {
  remember: 'sparkle',
  forget: 'trash',
  add_todo: 'checklist',
  update_todo: 'checklist',
  complete_todo: 'done',
  delete_todo: 'trash',
  add_event: 'calendar',
  update_event: 'calendar',
  delete_event: 'trash',
  move_files: 'folder',
  delete_files: 'trash',
  delete_folder: 'trash',
};

/** Changes that can't be undone: a red "Delete" button instead of "Confirm". */
const DESTRUCTIVE = new Set([
  'delete_files',
  'delete_folder',
  'delete_food_entry',
  'delete_saved_meal',
  'delete_set',
  'delete_workout',
  'delete_template',
]);

/** Arguments the Edit form can change (plain text and numbers). */
function editableFields(args: Record<string, unknown>): string[] {
  return Object.keys(args).filter((key) => {
    const value = args[key];
    return (
      !key.startsWith('_') &&
      !key.endsWith('_uid') &&
      !key.endsWith('_id') &&
      key !== 'uid' &&
      (typeof value === 'string' || typeof value === 'number')
    );
  });
}

interface ActionCardProps {
  action: ChatAction;
  /** Called after confirm/cancel with the action's new state. */
  onResolved: (action: ChatAction) => void;
}

/**
 * A change Silva wants to make — nothing happens until the user taps
 * Confirm. Edit lets them fix the details first; Cancel drops it.
 */
export function ActionCard({ action, onResolved }: ActionCardProps) {
  const theme = useTheme();
  const [editing, setEditing] = useState(false);
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      editableFields(action.args).map((key) => [key, String(action.args[key] ?? '')]),
    ),
  );
  const [busy, setBusy] = useState<'confirm' | 'cancel' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pending = action.status === 'pending';
  const fields = editableFields(action.args);
  const destructive = DESTRUCTIVE.has(action.tool);

  async function run(kind: 'confirm' | 'cancel') {
    // Shown over the lock screen (voice): changes need the phone unlocked first.
    if (kind === 'confirm' && !(await ensureUnlocked())) {
      setError('Unlock your phone to confirm this change.');
      return;
    }
    setBusy(kind);
    setError(null);
    try {
      let edited: Record<string, unknown> | undefined;
      if (kind === 'confirm' && editing) {
        edited = {};
        for (const key of fields) {
          const original = action.args[key];
          const value = values[key]?.trim() ?? '';
          if (value !== String(original ?? '')) {
            edited[key] = typeof original === 'number' && value !== '' ? Number(value) : value;
          }
        }
      }
      const record =
        kind === 'confirm' ? await confirmAction(action.id, edited) : await cancelAction(action.id);
      setEditing(false);
      onResolved(toChatAction(record));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Something went wrong');
    } finally {
      setBusy(null);
    }
  }

  const statusLine = {
    pending: null,
    done: { text: 'Done', color: theme.success, icon: 'done' as IconName },
    cancelled: { text: 'Cancelled', color: theme.textSecondary, icon: 'close' as IconName },
    failed: { text: action.error ?? 'Failed', color: theme.danger, icon: 'error' as IconName },
  }[action.status];

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: pending ? theme.accentSoft : theme.backgroundElement,
          borderColor: pending ? theme.accent : theme.border,
        },
      ]}>
      <View style={styles.header}>
        <Icon
          name={TOOL_ICONS[action.tool] ?? 'sparkle'}
          size={18}
          color={pending ? theme.accent : theme.textSecondary}
        />
        <ThemedText type="smallBold" style={styles.summary}>
          {action.summary}
        </ThemedText>
      </View>

      {editing ? (
        <View style={styles.form}>
          {fields.map((key) => (
            <View key={key} style={styles.field}>
              <ThemedText type="small" themeColor="textSecondary">
                {FIELD_LABELS[key] ?? key}
              </ThemedText>
              <TextInput
                value={values[key] ?? ''}
                onChangeText={(text) => setValues((current) => ({ ...current, [key]: text }))}
                style={[styles.input, { color: theme.text, borderColor: theme.border }]}
                placeholderTextColor={theme.textSecondary}
                multiline={key === 'notes' || key === 'fact'}
              />
            </View>
          ))}
        </View>
      ) : null}

      {pending ? (
        <View style={styles.buttons}>
          <Pressable
            onPress={() => void run('confirm')}
            disabled={busy !== null}
            style={({ pressed }) => [
              styles.button,
              { backgroundColor: destructive ? theme.danger : theme.accent },
              (pressed || busy !== null) && styles.pressed,
            ]}>
            {busy === 'confirm' ? (
              <ActivityIndicator color={theme.onAccent} size="small" />
            ) : (
              <ThemedText type="smallBold" style={{ color: theme.onAccent }}>
                {editing ? 'Save & confirm' : destructive ? 'Delete' : 'Confirm'}
              </ThemedText>
            )}
          </Pressable>
          {fields.length > 0 ? (
            <Pressable
              onPress={() => setEditing((value) => !value)}
              disabled={busy !== null}
              style={({ pressed }) => [
                styles.button,
                styles.secondary,
                { borderColor: theme.border },
                pressed && styles.pressed,
              ]}>
              <ThemedText type="smallBold">{editing ? 'Close' : 'Edit'}</ThemedText>
            </Pressable>
          ) : null}
          <Pressable
            onPress={() => void run('cancel')}
            disabled={busy !== null}
            style={({ pressed }) => [
              styles.button,
              styles.secondary,
              { borderColor: theme.border },
              pressed && styles.pressed,
            ]}>
            {busy === 'cancel' ? (
              <ActivityIndicator size="small" />
            ) : (
              <ThemedText type="smallBold" themeColor="textSecondary">
                Cancel
              </ThemedText>
            )}
          </Pressable>
        </View>
      ) : statusLine ? (
        <View style={styles.status}>
          <Icon name={statusLine.icon} size={14} color={statusLine.color} />
          <ThemedText type="small" style={{ color: statusLine.color }}>
            {statusLine.text}
          </ThemedText>
        </View>
      ) : null}

      {error ? (
        <ThemedText type="small" style={{ color: theme.danger }}>
          {error}
        </ThemedText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    alignSelf: 'stretch',
    borderWidth: 1,
    borderRadius: Radius.large,
    padding: Spacing.three,
    gap: Spacing.two,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.two,
  },
  summary: {
    flex: 1,
  },
  form: {
    gap: Spacing.two,
  },
  field: {
    gap: Spacing.half,
  },
  input: {
    borderWidth: 1,
    borderRadius: Radius.small,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one + 2,
    fontSize: 15,
  },
  buttons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  button: {
    minWidth: 84,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.medium,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.three,
  },
  secondary: {
    borderWidth: 1,
  },
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
  },
  pressed: {
    opacity: 0.6,
  },
});

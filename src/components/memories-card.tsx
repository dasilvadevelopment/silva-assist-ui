import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, TextInput, View } from 'react-native';

import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { addMemory, deleteMemory, listMemories, type MemoryRecord } from '@/lib/assistant-api';

/** Settings card: everything Silva remembers, with delete and a manual add. */
export function MemoriesCard() {
  const theme = useTheme();
  const [memories, setMemories] = useState<MemoryRecord[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    listMemories().then(
      (rows) => {
        setMemories(rows);
        setError(null);
      },
      (cause: unknown) => setError(cause instanceof Error ? cause.message : 'Could not load'),
    );
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function remove(id: number) {
    setMemories((rows) => rows?.filter((m) => m.id !== id) ?? null);
    try {
      await deleteMemory(id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not delete');
      load();
    }
  }

  async function add() {
    const content = draft.trim();
    if (!content) {
      return;
    }
    setBusy(true);
    try {
      const created = await addMemory(content);
      setMemories((rows) => [created, ...(rows ?? [])]);
      setDraft('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
      <ThemedText type="smallBold" themeColor="textSecondary" style={styles.eyebrow}>
        WHAT SILVA REMEMBERS
      </ThemedText>
      {memories === null && !error ? <ActivityIndicator /> : null}
      {memories !== null && memories.length === 0 ? (
        <ThemedText type="small" themeColor="textSecondary">
          Nothing yet. Say “remember that …” in a chat, or add something below.
        </ThemedText>
      ) : null}
      {memories?.map((memory) => (
        <View key={memory.id} style={styles.row}>
          <ThemedText type="small" style={styles.content}>
            {memory.content}
          </ThemedText>
          <Pressable
            onPress={() => void remove(memory.id)}
            hitSlop={Spacing.two}
            accessibilityLabel="Forget this"
            style={({ pressed }) => pressed && styles.pressed}>
            <Icon name="trash" size={18} color={theme.textSecondary} />
          </Pressable>
        </View>
      ))}
      <View style={styles.addRow}>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          placeholder="Add something to remember"
          placeholderTextColor={theme.textSecondary}
          onSubmitEditing={() => void add()}
          style={[styles.input, { color: theme.text, borderColor: theme.border }]}
        />
        <Pressable
          onPress={() => void add()}
          disabled={busy || draft.trim() === ''}
          style={({ pressed }) => [
            styles.addButton,
            { backgroundColor: theme.accent },
            (pressed || busy || draft.trim() === '') && styles.pressed,
          ]}>
          <Icon name="add" size={18} color={theme.onAccent} />
        </Pressable>
      </View>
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
    borderRadius: Radius.large,
    padding: Spacing.three,
    gap: Spacing.three,
  },
  eyebrow: { fontSize: 12, letterSpacing: 0.8 },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.three,
  },
  content: { flex: 1 },
  addRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  input: {
    flex: 1,
    borderWidth: 1,
    borderRadius: Radius.medium,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.two,
    fontSize: 15,
  },
  addButton: {
    width: 40,
    height: 40,
    borderRadius: Radius.medium,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: 0.5 },
});

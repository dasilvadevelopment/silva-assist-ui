import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';

import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { deleteChat, listChats, renameChat, type ChatSummary } from '@/lib/chats-api';

/** "14:05", "Yesterday", "Mon", "3 Dec" or "3 Dec 2025". */
function when(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const day = 24 * 60 * 60 * 1000;
  if (date.getTime() >= startOfToday) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  if (date.getTime() >= startOfToday - day) {
    return 'Yesterday';
  }
  if (date.getTime() >= startOfToday - 6 * day) {
    return date.toLocaleDateString([], { weekday: 'short' });
  }
  return date.toLocaleDateString([], {
    day: 'numeric',
    month: 'short',
    ...(date.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}),
  });
}

/**
 * Saved chats, newest first, with search. Tap opens a chat; the ⋯ button
 * renames or deletes it. `refreshKey` reloads the list (after a reply).
 */
export function ChatList({
  activeId,
  refreshKey,
  onOpen,
  onNew,
  onDeleted,
}: {
  activeId: string | null;
  refreshKey: number;
  onOpen: (chatId: string) => void;
  onNew: () => void;
  onDeleted: (chatId: string) => void;
}) {
  const theme = useTheme();
  const [query, setQuery] = useState('');
  const [chats, setChats] = useState<ChatSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [menuFor, setMenuFor] = useState<ChatSummary | null>(null);

  const load = useCallback(async (q: string) => {
    try {
      setChats(await listChats(q));
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load chats');
    }
  }, []);

  // Reload on refresh and (debounced) while typing a search.
  useEffect(() => {
    const timer = setTimeout(() => void load(query), query ? 250 : 0);
    return () => clearTimeout(timer);
  }, [load, query, refreshKey]);

  return (
    <View style={styles.container}>
      <Pressable
        onPress={onNew}
        style={({ pressed }) => [
          styles.newButton,
          { backgroundColor: theme.accent },
          pressed && styles.pressed,
        ]}>
        <Icon name="add" size={18} color={theme.onAccent} />
        <ThemedText type="smallBold" style={{ color: theme.onAccent }}>
          New chat
        </ThemedText>
      </Pressable>

      <View style={[styles.search, { backgroundColor: theme.background, borderColor: theme.border }]}>
        <Icon name="search" size={16} color={theme.textSecondary} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search chats"
          placeholderTextColor={theme.textSecondary}
          style={[styles.searchInput, { color: theme.text }]}
          autoCorrect={false}
        />
      </View>

      {error ? (
        <ThemedText type="small" style={{ color: theme.danger }}>
          {error}
        </ThemedText>
      ) : null}

      {chats === null ? (
        <ActivityIndicator style={styles.loading} />
      ) : (
        <FlatList
          data={chats}
          keyExtractor={(chat) => chat.id}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            <ThemedText type="small" themeColor="textSecondary" style={styles.empty}>
              {query ? 'No chats match.' : 'No saved chats yet.'}
            </ThemedText>
          }
          renderItem={({ item }) => (
            <Pressable
              onPress={() => onOpen(item.id)}
              onLongPress={() => setMenuFor(item)}
              style={({ pressed }) => [
                styles.row,
                item.id === activeId && { backgroundColor: theme.backgroundSelected },
                pressed && styles.pressed,
              ]}>
              <View style={styles.rowText}>
                <View style={styles.rowTop}>
                  <ThemedText type="smallBold" numberOfLines={1} style={styles.rowTitle}>
                    {item.title}
                  </ThemedText>
                  <ThemedText type="small" themeColor="textSecondary" style={styles.rowDate}>
                    {when(item.updated_at)}
                  </ThemedText>
                </View>
                {item.preview ? (
                  <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
                    {item.preview}
                  </ThemedText>
                ) : null}
              </View>
              <Pressable
                onPress={() => setMenuFor(item)}
                hitSlop={Spacing.two}
                accessibilityLabel={`Options for ${item.title}`}>
                <Icon name="more" size={18} color={theme.textSecondary} />
              </Pressable>
            </Pressable>
          )}
        />
      )}

      {menuFor ? (
        <ChatMenu
          key={menuFor.id}
          chat={menuFor}
          onClose={() => setMenuFor(null)}
          onChanged={() => void load(query)}
          onDeleted={(id) => {
            onDeleted(id);
            void load(query);
          }}
        />
      ) : null}
    </View>
  );
}

/** Rename / delete sheet for one chat. */
function ChatMenu({
  chat,
  onClose,
  onChanged,
  onDeleted,
}: {
  chat: ChatSummary;
  onClose: () => void;
  onChanged: () => void;
  onDeleted: (chatId: string) => void;
}) {
  const theme = useTheme();
  // Keyed by chat id, so this state starts fresh for every chat.
  const [title, setTitle] = useState(chat.title);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };

  const canRename = title.trim() !== '' && title.trim() !== chat.title && !busy;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={[styles.sheet, { backgroundColor: theme.backgroundElement }]}>
          <ThemedText type="smallBold">Chat</ThemedText>
          <TextInput
            value={title}
            onChangeText={setTitle}
            placeholder="Title"
            placeholderTextColor={theme.textSecondary}
            maxLength={200}
            style={[
              styles.titleInput,
              { color: theme.text, backgroundColor: theme.background, borderColor: theme.border },
            ]}
          />
          <Pressable
            disabled={!canRename}
            onPress={() =>
              void run(async () => {
                await renameChat(chat.id, title.trim());
                onChanged();
              })
            }
            style={({ pressed }) => [
              styles.sheetButton,
              { backgroundColor: theme.accent },
              !canRename && styles.disabled,
              pressed && styles.pressed,
            ]}>
            <Icon name="edit" size={16} color={theme.onAccent} />
            <ThemedText type="smallBold" style={{ color: theme.onAccent }}>
              Rename
            </ThemedText>
          </Pressable>
          <Pressable
            disabled={busy}
            onPress={() =>
              confirmDelete
                ? void run(async () => {
                    await deleteChat(chat.id);
                    onDeleted(chat.id);
                  })
                : setConfirmDelete(true)
            }
            style={({ pressed }) => [
              styles.sheetButton,
              { borderColor: theme.danger, borderWidth: 1 },
              confirmDelete && { backgroundColor: theme.danger },
              pressed && styles.pressed,
            ]}>
            <Icon name="trash" size={16} color={confirmDelete ? '#ffffff' : theme.danger} />
            <ThemedText type="smallBold" style={{ color: confirmDelete ? '#ffffff' : theme.danger }}>
              {confirmDelete ? 'Tap again to delete' : 'Delete chat'}
            </ThemedText>
          </Pressable>
          {error ? (
            <ThemedText type="small" style={{ color: theme.danger }}>
              {error}
            </ThemedText>
          ) : null}
          <Pressable onPress={onClose} style={styles.cancel} hitSlop={Spacing.two}>
            <ThemedText type="small" themeColor="textSecondary">
              Cancel
            </ThemedText>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    gap: Spacing.two,
    padding: Spacing.three,
  },
  newButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    borderRadius: Radius.medium,
    paddingVertical: Spacing.two + 4,
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    borderRadius: Radius.medium,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.three,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    paddingVertical: Spacing.two,
  },
  loading: { marginTop: Spacing.four },
  list: { gap: Spacing.one, paddingBottom: Spacing.four },
  empty: { textAlign: 'center', marginTop: Spacing.four },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    borderRadius: Radius.medium,
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.two,
  },
  rowText: { flex: 1, gap: Spacing.half },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  rowTitle: { flex: 1 },
  rowDate: { fontSize: 12 },
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
  },
  sheet: {
    borderTopLeftRadius: Radius.large,
    borderTopRightRadius: Radius.large,
    padding: Spacing.four,
    gap: Spacing.three,
  },
  titleInput: {
    borderRadius: Radius.medium,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 2,
    fontSize: 16,
  },
  sheetButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    borderRadius: Radius.medium,
    paddingVertical: Spacing.two + 4,
  },
  cancel: { alignSelf: 'center' },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.7 },
});

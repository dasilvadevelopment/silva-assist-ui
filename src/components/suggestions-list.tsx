import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ActionCard } from '@/components/action-card';
import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { listSuggestions, toChatAction, type ActionRecord } from '@/lib/assistant-api';
import type { ChatAction } from '@/lib/chats-api';

/**
 * Deadlines and appointments Silva found in uploaded files ("Pay Eneco
 * €84.20 by Fri 20 Dec?"), as confirmation cards. With `fileId`, only that
 * file's suggestions; nothing renders when there are none.
 */
export function SuggestionsList({ fileId, title = true }: { fileId?: string; title?: boolean }) {
  const theme = useTheme();
  const [items, setItems] = useState<ActionRecord[]>([]);
  const [resolved, setResolved] = useState<Record<string, ChatAction>>({});

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      listSuggestions(fileId).then(
        (rows) => {
          if (!cancelled) {
            setItems(rows);
          }
        },
        () => {
          // Suggestions are optional: stay quiet when they cannot be loaded.
        },
      );
      return () => {
        cancelled = true;
      };
    }, [fileId]),
  );

  if (items.length === 0) {
    return null;
  }
  return (
    <View style={styles.section}>
      {title ? (
        <View style={styles.header}>
          <Icon name="sparkle" size={16} color={theme.accent} />
          <ThemedText type="smallBold">Found in your files</ThemedText>
        </View>
      ) : null}
      {items.map((item) => (
        <ActionCard
          key={item.id}
          action={resolved[item.id] ?? toChatAction(item)}
          onResolved={(action) => setResolved((current) => ({ ...current, [item.id]: action }))}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: Spacing.two },
  header: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one },
});

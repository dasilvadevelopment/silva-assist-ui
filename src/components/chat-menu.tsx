import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { ChatList } from '@/components/chat-list';
import { Icon, type IconName } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useOpenQuestions } from '@/lib/questions-store';

/**
 * The chat's side menu (drawer on phones, side panel on wide screens):
 * new chat, files, file search and the chat history.
 */
export function ChatMenu({
  activeId,
  refreshKey,
  onOpen,
  onNew,
  onDeleted,
  onNavigate,
}: {
  activeId: string | null;
  refreshKey: number;
  onOpen: (id: string) => void;
  onNew: () => void;
  onDeleted: (id: string) => void;
  /** Called before leaving the chat (closes the drawer). */
  onNavigate?: () => void;
}) {
  const theme = useTheme();
  const openQuestions = useOpenQuestions().files.length;

  const go = (href: '/files' | '/files?search=1' | '/mail') => {
    onNavigate?.();
    router.push(href);
  };

  return (
    <View style={styles.container}>
      <View style={styles.actions}>
        <MenuRow icon="add" label="New chat" onPress={onNew} accent />
        <MenuRow
          icon="folder"
          label="Files"
          onPress={() => go('/files')}
          badge={openQuestions}
        />
        <MenuRow icon="search" label="Search files" onPress={() => go('/files?search=1')} />
        <MenuRow icon="mail" label="Mail" onPress={() => go('/mail')} />
      </View>
      <View style={[styles.divider, { backgroundColor: theme.border }]} />
      <ThemedText type="smallBold" themeColor="textSecondary" style={styles.heading}>
        Chats
      </ThemedText>
      <View style={styles.list}>
        <ChatList
          activeId={activeId}
          refreshKey={refreshKey}
          onOpen={onOpen}
          onNew={onNew}
          onDeleted={onDeleted}
        />
      </View>
    </View>
  );
}

function MenuRow({
  icon,
  label,
  onPress,
  badge = 0,
  accent = false,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  badge?: number;
  accent?: boolean;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.row,
        accent && { backgroundColor: theme.accentSoft },
        pressed && styles.pressed,
      ]}>
      <Icon name={icon} size={20} color={accent ? theme.accent : theme.text} />
      <ThemedText type="default" style={[styles.rowLabel, accent && { color: theme.accent }]}>
        {label}
      </ThemedText>
      {badge > 0 ? (
        <View style={[styles.badge, { backgroundColor: theme.warning }]}>
          <ThemedText type="smallBold" style={styles.badgeText}>
            {badge}
          </ThemedText>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  actions: { paddingHorizontal: Spacing.three, paddingTop: Spacing.three, gap: Spacing.one },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingVertical: Spacing.two + 2,
    paddingHorizontal: Spacing.three,
    borderRadius: Radius.medium,
  },
  rowLabel: { flex: 1 },
  badge: {
    minWidth: 22,
    height: 22,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.one,
  },
  badgeText: { color: '#ffffff' },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: Spacing.three, marginHorizontal: Spacing.three },
  heading: { paddingHorizontal: Spacing.four, paddingBottom: Spacing.one },
  list: { flex: 1 },
  pressed: { opacity: 0.6 },
});

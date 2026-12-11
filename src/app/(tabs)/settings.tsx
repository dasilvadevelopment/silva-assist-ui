import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { GarminCard } from '@/components/garmin-card';
import { Icon } from '@/components/icon';
import { MemoriesCard } from '@/components/memories-card';
import { NotificationsCard } from '@/components/notifications-card';
import { VoiceCard } from '@/components/voice-card';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { API_BASE_URL } from '@/constants/config';
import { BottomTabInset, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { logout, useAuth } from '@/lib/auth';

export default function SettingsScreen() {
  const theme = useTheme();
  const { username } = useAuth();
  const [confirming, setConfirming] = useState(false);

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
        <ScrollView contentContainerStyle={styles.content}>
          <ThemedText type="subtitle">Settings</ThemedText>

          <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
            <ThemedText type="smallBold" themeColor="textSecondary" style={styles.eyebrow}>
              ACCOUNT
            </ThemedText>
            <View style={styles.row}>
              <ThemedText type="small" themeColor="textSecondary">
                Logged in as
              </ThemedText>
              <ThemedText type="smallBold">{username ?? '—'}</ThemedText>
            </View>
            <View style={styles.row}>
              <ThemedText type="small" themeColor="textSecondary">
                Server
              </ThemedText>
              <ThemedText type="small" numberOfLines={1} style={styles.value}>
                {API_BASE_URL}
              </ThemedText>
            </View>
            <Pressable
              onPress={() => (confirming ? void logout() : setConfirming(true))}
              style={({ pressed }) => [
                styles.logout,
                { borderColor: theme.danger },
                confirming && { backgroundColor: theme.danger },
                pressed && styles.pressed,
              ]}>
              <Icon name="close" size={16} color={confirming ? '#ffffff' : theme.danger} />
              <ThemedText type="smallBold" style={{ color: confirming ? '#ffffff' : theme.danger }}>
                {confirming ? 'Tap again to log out' : 'Log out'}
              </ThemedText>
            </Pressable>
            {confirming ? (
              <Pressable onPress={() => setConfirming(false)} style={styles.cancel} hitSlop={Spacing.two}>
                <ThemedText type="small" themeColor="textSecondary">
                  Cancel
                </ThemedText>
              </Pressable>
            ) : null}
          </View>

          <NotificationsCard />
          <VoiceCard />
          <GarminCard />

          <MemoriesCard />
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  safeArea: { flex: 1, width: '100%', maxWidth: 560, alignSelf: 'center' },
  content: {
    padding: Spacing.four,
    paddingBottom: BottomTabInset + Spacing.four,
    gap: Spacing.three,
  },
  card: {
    borderRadius: Radius.large,
    padding: Spacing.three,
    gap: Spacing.three,
  },
  eyebrow: { fontSize: 12, letterSpacing: 0.8 },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.three,
  },
  value: { flexShrink: 1, textAlign: 'right' },
  logout: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    borderWidth: 1,
    borderRadius: Radius.medium,
    paddingVertical: Spacing.two + 4,
  },
  cancel: { alignSelf: 'center' },
  pressed: { opacity: 0.7 },
});

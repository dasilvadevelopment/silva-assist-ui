import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { API_BASE_URL } from '@/constants/config';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { login, useAuth } from '@/lib/auth';

/** Shown instead of the tabs until the user has logged in. */
export function LoginScreen() {
  const theme = useTheme();
  const { notice, username: lastUser } = useAuth();
  const [username, setUsername] = useState(lastUser ?? '');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canSubmit = username.trim() !== '' && password !== '' && !busy;

  async function submit() {
    if (!canSubmit) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await login(username.trim(), password);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Login failed');
      setBusy(false);
    }
  }

  const inputStyle = [
    styles.input,
    { color: theme.text, backgroundColor: theme.background, borderColor: theme.border },
  ];

  return (
    <ThemedView style={styles.container}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <SafeAreaView style={styles.safeArea}>
          <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
            <View style={[styles.logo, { backgroundColor: theme.accentSoft }]}>
              <Icon name="sparkle" size={28} color={theme.accent} />
            </View>
            <ThemedText type="subtitle" style={styles.center}>
              Silva
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary" style={styles.center}>
              Log in to your assistant
            </ThemedText>

            {notice ? (
              <View style={[styles.banner, { backgroundColor: theme.warningSoft }]}>
                <ThemedText type="small">{notice}</ThemedText>
              </View>
            ) : null}

            <TextInput
              value={username}
              onChangeText={setUsername}
              placeholder="Username"
              placeholderTextColor={theme.textSecondary}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="username"
              textContentType="username"
              returnKeyType="next"
              style={inputStyle}
            />
            <TextInput
              value={password}
              onChangeText={setPassword}
              placeholder="Password"
              placeholderTextColor={theme.textSecondary}
              secureTextEntry
              autoComplete="current-password"
              textContentType="password"
              returnKeyType="go"
              onSubmitEditing={() => void submit()}
              style={inputStyle}
            />

            {error ? (
              <ThemedText type="small" style={{ color: theme.danger }}>
                {error}
              </ThemedText>
            ) : null}

            <Pressable
              onPress={() => void submit()}
              disabled={!canSubmit}
              style={({ pressed }) => [
                styles.button,
                { backgroundColor: theme.accent },
                !canSubmit && styles.disabled,
                pressed && styles.pressed,
              ]}>
              {busy ? (
                <ActivityIndicator color={theme.onAccent} />
              ) : (
                <ThemedText type="smallBold" style={{ color: theme.onAccent }}>
                  Log in
                </ThemedText>
              )}
            </Pressable>
            <ThemedText type="small" themeColor="textSecondary" style={[styles.center, styles.server]}>
              {API_BASE_URL}
            </ThemedText>
          </View>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex: { flex: 1 },
  safeArea: {
    flex: 1,
    justifyContent: 'center',
    padding: Spacing.four,
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
  },
  card: {
    borderRadius: Radius.large,
    padding: Spacing.four,
    gap: Spacing.three,
  },
  logo: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  center: { textAlign: 'center' },
  banner: {
    borderRadius: Radius.medium,
    padding: Spacing.three,
  },
  input: {
    borderRadius: Radius.medium,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 4,
    fontSize: 16,
  },
  button: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.medium,
    minHeight: 48,
  },
  server: { fontSize: 12 },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.7 },
});

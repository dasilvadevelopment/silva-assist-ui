import { DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { useColorScheme } from 'react-native';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import AppTabs from '@/components/app-tabs';
import { LoginScreen } from '@/components/login-screen';
import { API_BASE_URL } from '@/constants/config';
import { currentToken, loadAuth, useAuth } from '@/lib/auth';
import { configureNative } from '@/lib/native';
import { refreshPushRegistration } from '@/lib/push';

SplashScreen.preventAutoHideAsync();

export default function TabLayout() {
  const colorScheme = useColorScheme();
  const { status } = useAuth();

  useEffect(() => {
    void loadAuth();
  }, []);

  // Keep this phone's notification registration fresh (only when set up before).
  useEffect(() => {
    if (status === 'loading') {
      return;
    }
    // The notification buttons ("Done", "Snooze 1h") call the API natively.
    configureNative(API_BASE_URL, status === 'signedIn' ? currentToken() : null);
    if (status === 'signedIn') {
      void refreshPushRegistration();
    }
  }, [status]);

  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <AnimatedSplashOverlay />
      {/* The tabs (and everything that calls the API) only mount once logged in. */}
      {status === 'signedIn' ? <AppTabs /> : status === 'signedOut' ? <LoginScreen /> : null}
    </ThemeProvider>
  );
}

/**
 * Below are the colors that are used in the app. The colors are defined in the light and dark mode.
 * There are many other ways to style your app. For example, [Nativewind](https://www.nativewind.dev/), [Tamagui](https://tamagui.dev/), [unistyles](https://unistyl.es/), etc.
 */

import '@/global.css';

import { Platform } from 'react-native';

export const Colors = {
  light: {
    text: '#111113',
    background: '#ffffff',
    backgroundElement: '#F3F4F6',
    backgroundSelected: '#E4E6EB',
    textSecondary: '#60646C',
    border: '#E2E4E9',
    /** Primary actions, links, progress. */
    accent: '#1F78E0',
    accentSoft: '#E7F1FD',
    onAccent: '#ffffff',
    success: '#16A34A',
    successSoft: '#E6F6EC',
    /** "Needs your input" — questions, review. */
    warning: '#C26A06',
    warningSoft: '#FDF2E2',
    danger: '#DC2626',
    dangerSoft: '#FDECEC',
  },
  dark: {
    text: '#F5F6F7',
    background: '#000000',
    backgroundElement: '#1B1C1F',
    backgroundSelected: '#2A2D31',
    textSecondary: '#A8ADB4',
    border: '#2C2F34',
    accent: '#4C9BF5',
    accentSoft: '#13263D',
    onAccent: '#ffffff',
    success: '#2FBF62',
    successSoft: '#10291A',
    warning: '#F2A93B',
    warningSoft: '#33250E',
    danger: '#F05252',
    dangerSoft: '#3A1517',
  },
} as const;

/** Corner radii shared by cards, rows and pills. */
export const Radius = {
  small: 8,
  medium: 12,
  large: 18,
  pill: 999,
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: 'system-ui',
    /** iOS `UIFontDescriptorSystemDesignSerif` */
    serif: 'ui-serif',
    /** iOS `UIFontDescriptorSystemDesignRounded` */
    rounded: 'ui-rounded',
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;

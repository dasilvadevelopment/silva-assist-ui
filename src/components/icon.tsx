import { SymbolView } from 'expo-symbols';
import type { ComponentProps } from 'react';
import type { ColorValue, StyleProp, ViewStyle } from 'react-native';

import { useTheme } from '@/hooks/use-theme';

type SymbolName = ComponentProps<typeof SymbolView>['name'];

/**
 * The app's icon set: SF Symbols on iOS, Material Symbols on Android and
 * web (expo-symbols renders those with a bundled font, so they work in
 * Expo Go too).
 */
const ICONS = {
  camera: { ios: 'camera.fill', android: 'photo_camera', web: 'photo_camera' },
  gallery: { ios: 'photo.on.rectangle', android: 'photo_library', web: 'photo_library' },
  document: { ios: 'doc.fill', android: 'description', web: 'description' },
  folder: { ios: 'folder.fill', android: 'folder', web: 'folder' },
  location: { ios: 'mappin.and.ellipse', android: 'location_on', web: 'location_on' },
  inbox: { ios: 'tray.fill', android: 'inbox', web: 'inbox' },
  question: { ios: 'questionmark.circle.fill', android: 'help', web: 'help' },
  done: { ios: 'checkmark.circle.fill', android: 'check_circle', web: 'check_circle' },
  error: { ios: 'exclamationmark.circle.fill', android: 'error', web: 'error' },
  waiting: { ios: 'clock', android: 'schedule', web: 'schedule' },
  upload: { ios: 'arrow.up.circle', android: 'upload', web: 'upload' },
  chevron: { ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' },
  close: { ios: 'xmark', android: 'close', web: 'close' },
  add: { ios: 'plus', android: 'add', web: 'add' },
  newFolder: { ios: 'folder.badge.plus', android: 'new_label', web: 'new_label' },
  edit: { ios: 'pencil', android: 'edit', web: 'edit' },
  search: { ios: 'magnifyingglass', android: 'search', web: 'search' },
  sparkle: { ios: 'sparkles', android: 'auto_awesome', web: 'auto_awesome' },
  refresh: { ios: 'arrow.clockwise', android: 'refresh', web: 'refresh' },
  attach: { ios: 'paperclip', android: 'attach_file', web: 'attach_file' },
  history: { ios: 'clock.arrow.circlepath', android: 'history', web: 'history' },
  trash: { ios: 'trash', android: 'delete', web: 'delete' },
  chat: { ios: 'bubble.left.and.bubble.right', android: 'forum', web: 'forum' },
  more: { ios: 'ellipsis', android: 'more_vert', web: 'more_vert' },
  checklist: { ios: 'checklist', android: 'checklist', web: 'checklist' },
  calendar: { ios: 'calendar', android: 'calendar_month', web: 'calendar_month' },
  link: { ios: 'link', android: 'link', web: 'link' },
  mic: { ios: 'mic.fill', android: 'mic', web: 'mic' },
  speaker: { ios: 'speaker.wave.2.fill', android: 'volume_up', web: 'volume_up' },
  speakerOff: { ios: 'speaker.slash.fill', android: 'volume_off', web: 'volume_off' },
  bell: { ios: 'bell.fill', android: 'notifications', web: 'notifications' },
  chart: { ios: 'chart.bar.fill', android: 'bar_chart', web: 'bar_chart' },
  sun: { ios: 'sun.max.fill', android: 'wb_sunny', web: 'wb_sunny' },
  circle: { ios: 'circle', android: 'radio_button_unchecked', web: 'radio_button_unchecked' },
  stop: { ios: 'stop.fill', android: 'stop', web: 'stop' },
  menu: { ios: 'line.3.horizontal', android: 'menu', web: 'menu' },
  mail: { ios: 'envelope.fill', android: 'mail', web: 'mail' },
  back: { ios: 'chevron.left', android: 'arrow_back', web: 'arrow_back' },
  heart: { ios: 'heart.fill', android: 'favorite', web: 'favorite' },
  dumbbell: { ios: 'dumbbell.fill', android: 'fitness_center', web: 'fitness_center' },
  food: { ios: 'fork.knife', android: 'restaurant', web: 'restaurant' },
  barcode: { ios: 'barcode.viewfinder', android: 'barcode_scanner', web: 'barcode_scanner' },
  water: { ios: 'drop.fill', android: 'water_drop', web: 'water_drop' },
  scale: { ios: 'scalemass.fill', android: 'monitor_weight', web: 'monitor_weight' },
  trophy: { ios: 'trophy.fill', android: 'emoji_events', web: 'emoji_events' },
  bolt: { ios: 'bolt.fill', android: 'bolt', web: 'bolt' },
  chevronLeft: { ios: 'chevron.left', android: 'chevron_left', web: 'chevron_left' },
  target: { ios: 'target', android: 'track_changes', web: 'track_changes' },
} as const satisfies Record<string, SymbolName>;

export type IconName = keyof typeof ICONS;

export function Icon({
  name,
  size = 20,
  color,
  style,
}: {
  name: IconName;
  size?: number;
  color?: ColorValue;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  return (
    <SymbolView
      name={ICONS[name] as SymbolName}
      size={size}
      tintColor={color ?? theme.text}
      style={style}
    />
  );
}

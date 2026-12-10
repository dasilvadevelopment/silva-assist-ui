import { router, useLocalSearchParams } from 'expo-router';

import { FilesScreen } from '@/components/files-screen';

/** Opened from the chat's menu: `/files` or `/files?search=1`. */
export default function FilesRoute() {
  const { search } = useLocalSearchParams<{ search?: string }>();
  return (
    <FilesScreen
      focusSearch={search === '1'}
      onBack={() => (router.canGoBack() ? router.back() : router.navigate('/chat'))}
    />
  );
}

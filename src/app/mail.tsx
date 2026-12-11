import { router, useLocalSearchParams } from 'expo-router';

import { MailScreen } from '@/components/mail-screen';

/** Opened from the chat's menu, or a mail notification: `/mail?id=<id>`. */
export default function MailRoute() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const openId = id && /^\d+$/.test(id) ? Number(id) : undefined;
  return (
    <MailScreen
      // A new notification while Mail is open: start over on that mail.
      key={openId ?? 'list'}
      openId={openId}
      onBack={() => (router.canGoBack() ? router.back() : router.navigate('/chat'))}
    />
  );
}

/**
 * Rewrites links that open the app before expo-router handles them:
 *
 * - `silva://expo-sharing` — content shared from another app (Android
 *   share sheet) → the chat, which puts files in the upload tray and text
 *   in the message field.
 * - `silva://voice?talk=1[&locked=1]` — the assistant gesture, the Quick
 *   Settings tile and the "Talk to Silva" shortcut → the chat's voice mode
 *   (a fresh value each time so a second request opens it again).
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    const url = path.replace(/^[a-z+]+:\/\//i, '/').replace(/^\/+/, '/');
    if (url.startsWith('/expo-sharing')) {
      return `/chat?shared=${Date.now()}`;
    }
    if (url === '/voice' || url.startsWith('/voice?') || url.startsWith('/voice/')) {
      const locked = /[?&]locked=1\b/.test(url) ? '&locked=1' : '';
      return `/chat?voice=${Date.now()}${locked}`;
    }
  } catch {
    // fall through to the original path
  }
  return path;
}

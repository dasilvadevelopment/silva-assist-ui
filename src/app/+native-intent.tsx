/**
 * Rewrites links that open the app before expo-router handles them:
 *
 * - `silva://expo-sharing` — content shared from another app (Android
 *   share sheet) → the chat, which puts files in the upload tray and text
 *   in the message field.
 * - `silva://voice?talk=1[&locked=1]` — the assistant gesture, the Quick
 *   Settings tile and the "Talk to Silva" shortcut → the chat's voice mode
 *   (a fresh value each time so a second request opens it again).
 * - `silva://voice?todo=1&list=<name>` — the todo widget's mic: voice mode
 *   where what you say becomes a todo.
 * - `silva://todo/new?list=<name>` — the todo widget's + → the Plan tab
 *   with the new-todo form open.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    const url = path.replace(/^[a-z+]+:\/\//i, '/').replace(/^\/+/, '/');
    if (url.startsWith('/expo-sharing')) {
      return `/chat?shared=${Date.now()}`;
    }
    if (url === '/voice' || url.startsWith('/voice?') || url.startsWith('/voice/')) {
      const locked = /[?&]locked=1\b/.test(url) ? '&locked=1' : '';
      const todo = /[?&]todo=1\b/.test(url) ? `&todo=1&todoList=${encodeURIComponent(listParam(url))}` : '';
      return `/chat?voice=${Date.now()}${locked}${todo}`;
    }
    if (url.startsWith('/todo/new')) {
      return `/plan?newTodo=${Date.now()}&list=${encodeURIComponent(listParam(url))}`;
    }
  } catch {
    // fall through to the original path
  }
  return path;
}

/** The `list` query value of a silva:// link ('' when absent). */
function listParam(url: string): string {
  const match = /[?&]list=([^&]*)/.exec(url);
  if (!match) return '';
  try {
    return decodeURIComponent(match[1].replace(/\+/g, ' '));
  } catch {
    return match[1];
  }
}

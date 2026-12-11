# Silva UI

React Native frontend for Silva, built with [Expo](https://expo.dev) and TypeScript (expo-router, file-based routing).

## Getting started — the development build

Silva uses native code that Expo Go doesn't have (notifications through
ntfy/UnifiedPush, the side-button assistant, the Quick Settings tile, the
share sheet), so on the phone you run **Silva Dev**: Silva's own
development build. It loads the JavaScript from `npm start` on the laptop
with hot reload, exactly like Expo Go did. It installs next to the release
app ("Silva", see `INSTALL.md` in silva-assist-api), so you can keep both.

You only rebuild Silva Dev when native things change: a new native package,
`app.json` / `app.config.js` plugins, or `modules/silva-native`. Plain
JavaScript/TypeScript changes just reload.

### One-time setup on the laptop (Windows)

1. Install [Android Studio](https://developer.android.com/studio) and open it
   once so it downloads the Android SDK (More actions → SDK Manager: Android
   SDK Platform 36 and Android SDK Platform-Tools).
2. Point the tools at the SDK and Android Studio's Java (PowerShell, then
   open a **new** terminal):

   ```powershell
   [Environment]::SetEnvironmentVariable("ANDROID_HOME", "$env:LOCALAPPDATA\Android\Sdk", "User")
   [Environment]::SetEnvironmentVariable("JAVA_HOME", "C:\Program Files\Android\Android Studio\jbr", "User")
   [Environment]::SetEnvironmentVariable("Path", [Environment]::GetEnvironmentVariable("Path", "User") + ";$env:LOCALAPPDATA\Android\Sdk\platform-tools", "User")
   ```

   Check:

   ```powershell
   adb version
   java -version
   echo $env:ANDROID_HOME
   ```

3. On the Fold: Settings → About phone → Software information → tap
   **Build number** 7 times; then Settings → Developer options → turn on
   **USB debugging**. Connect the USB cable and allow the laptop on the phone.

   ```powershell
   adb devices
   ```

   shows the phone as `device` (not `unauthorized`).

4. Install the packages:

   ```powershell
   npm install
   npx expo install --check
   ```

### Build and install Silva Dev

```powershell
npx expo run:android --device
```

Pick the Fold when asked. The first build takes 10–15 minutes (Gradle
downloads a lot), later ones a minute or two. It generates the `android/`
folder (not committed — it is regenerated from `app.json`), builds the
debug APK, installs **Silva Dev** and starts it.

When `app.json`, `app.config.js` or native packages changed, regenerate first:

```powershell
npx expo prebuild --platform android --clean
npx expo run:android --device
```

**APK without USB:** after a build, the APK is at
`android\app\build\outputs\apk\debug\app-debug.apk` — copy it to the phone
(e.g. via Nextcloud) and open it to install (allow "install unknown apps"
for your file manager once).

### Daily development

```powershell
$env:REACT_NATIVE_PACKAGER_HOSTNAME = "acer-predator.taile3e54e.ts.net"
npm start
```

Open **Silva Dev** on the phone: it lists the running dev server (or tap
"Enter URL manually" → `http://acer-predator.taile3e54e.ts.net:8081`).
`npm run start:go` still starts Expo Go mode; there notifications, voice
from the side button and the share sheet are hidden.

## APKs from GitHub (no Android Studio)

`.github/workflows/android.yml` builds the apps on GitHub:

- every push to `development` → **Silva** (release build, talks to
  `https://silva.taile3e54e.ts.net`, needs no laptop);
- Actions → **Android builds** → Run workflow → `development` or `both` →
  also **Silva Dev** (needed again only when native code, `app.json`,
  `app.config.js` or native packages change).

Each run publishes a release `android-<n>` with the APK(s): on the phone open
the repo's **Releases** → download the APK → open it to install or update.

### APKs in Nextcloud

The same workflow also uploads `Silva.apk` / `Silva-Dev.apk` to the
Nextcloud user **silva**, folder **Silva builds** (overwritten each build;
Nextcloud keeps older versions). Share that folder with your own account
once. GitHub's machine joins the tailnet for that one job as `tag:ci`.

One-time setup:

1. Tailscale admin → Access controls: add `"tag:ci": ["autogroup:admin"]`
   to `tagOwners`, and these grants (the Nextcloud IP is
   `tailscale ip -4` inside CT 102):

   ```json
   {"src": ["tag:ci"], "dst": ["<nextcloud-ip>"], "ip": ["tcp:443"]},
   {"src": ["tag:ci"], "dst": ["100.66.252.109"], "ip": ["tcp:53", "udp:53"]}
   ```

2. Tailscale admin → Settings → OAuth clients → Generate: scope
   **Auth Keys: write**, tag `tag:ci`. Copy the client ID and secret.
3. GitHub → silva-assist-ui → Settings → Secrets and variables → Actions →
   New repository secret: `TS_OAUTH_CLIENT_ID`, `TS_OAUTH_SECRET`, and
   `NEXTCLOUD_APP_PASSWORD` (the silva user's app password — the one in
   the API's `.env` as `CALDAV_PASSWORD` works).

Without the secrets the upload job is skipped; the GitHub release still
happens.

## Connecting to the API

By default the app calls (see `src/constants/config.ts`):

| Platform | Default API URL |
| --- | --- |
| Web | `http://localhost:8000` |
| Native | `https://silva.taile3e54e.ts.net` (the server, CT 119 on hooyah) |

To point it at the API on the laptop instead, create a `.env` file in this folder (then restart the dev server):

```bash
EXPO_PUBLIC_API_URL=http://acer-predator.taile3e54e.ts.net:8000
```

To run the API so a phone can reach it:

```bash
cd silva-assist-api
uv run uvicorn app.main:app --host 0.0.0.0 --port 8000
```

(`--host 0.0.0.0` is required — by default uvicorn only listens on localhost, which a phone cannot reach.)

## Running everything for on-device testing

Test the app on your phone over Tailscale (no shared Wi-Fi needed — the phone just has to be signed into the same tailnet):

1. **Start the API** (in `silva-assist-api`):

   ```bash
   uv run uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
   ```

   Verify from this machine: open `http://acer-predator.taile3e54e.ts.net:8000/health`.

2. **Start the Expo dev server** (in `silva-assist-ui`) so the bundle URL uses the Tailscale hostname instead of a LAN IP:

   ```powershell
   $env:REACT_NATIVE_PACKAGER_HOSTNAME = "acer-predator.taile3e54e.ts.net"
   npx expo start
   ```

3. **Open the app** — open **Silva Dev** on the phone (see above); it connects to `http://acer-predator.taile3e54e.ts.net:8081`.

4. **Firewall** — allow inbound TCP on ports `8000` (API) and `8081` (Expo/Metro) for the current network profile.

### Quick checklist on the phone

- First start: the login screen appears; a wrong password shows the
  API's message, 5 wrong tries in a row show "Too many failed logins".
  Log in → the tabs appear. Close and reopen the app: still logged in.
- Settings tab → Log out (tap twice) → back on the login screen.
- Chat: send a few messages, close the app, reopen → tap the clock (top
  left) → the chat is in the list with its title; tap it and the whole
  conversation is back. "+" starts a new chat. ⋯ (or long-press) on a chat
  renames or deletes it; the search box finds chats by title or content.
- Unfolded Fold: the chat list stays open on the left.
- Recall: in one chat tell Silva something ("my car insurance renews on
  1 March"), then in a *new* chat ask about it — the answer uses it and
  shows "Remembered from <chat>"; tap the chip to open that chat.
- Home: the status pill says "Connected".
- Home → **Photos**: select several photos at once; each gets its own row
  with upload progress (3 upload in parallel), then "Queued for reading" →
  "Reading the document…" → "Filed in bills › …" or "Needs your input".
- Home → **Documents**: select several PDFs/text files at once.
- Home → **Camera**: take a photo, then "Take another" a few times; the
  photos collect in a tray (remove one with ×), then "Upload N".
- Home → type a note like "work dinner" in **Add a note**, then pick a
  restaurant receipt: the row shows the note and it is filed under
  `bills › work › restaurant` (folders are created when the note is clear;
  when it isn't, you get a question with options). The note clears after
  each upload.
- Chat → paperclip → Camera / Photos / Documents: the files collect above
  the input; type a note ("work dinner") and tap **File N**. A status card
  follows each file in the chat, with its question inline if one comes up.
  Plain messages still go to the model as before.
- Files tab → open a file → **Note**: add or change it and tap
  "Re-file with note"; the file is read again and moved accordingly.
- After a batch, all questions appear together at the bottom of Home;
  tap an option (or "Something else…" + a custom path) and the row
  updates to "Filed in …".
- The Files tab icon shows a badge with the number of open questions.
- Files tab: "Needs your input" at the top with the same question cards;
  below it the folders as on disk — category → subcategory → (city) →
  files — with breadcrumbs back up; failed/pending files sit in Inbox.
- Files tab: search still works; a file opens in the detail panel
  (slide-over on the phone), where a waiting file shows its question.

### Assistant, notifications and voice (checklist)

- Chat: "Remember that my bike lock code is 4512" → a card "Remember …"
  with Confirm / Edit / Cancel; confirm → Settings → **Memories** lists it.
- Chat: "What did I spend at the supermarket last month?" → a short
  "Searching your files…" line, then an answer with file chips (tap one).
- Chat: "Add a todo: pay rent on the 1st at 9" → confirm → Plan tab shows
  it (needs CalDAV in the API `.env`).
- Settings → **Notifications** → Turn on (pick ntfy if asked) → **Send
  test notification**: a "Silva" notification arrives, also with the app
  closed. A todo reminder has **Done** and **Snooze 1h** buttons.
- Home shows the morning briefing card (also sent at 07:30) and the
  spending card.
- Chat: hold the **microphone** (where Send is when the field is empty),
  speak, release → your words appear as a message. Slide left while
  holding to cancel. The **speaker** in the chat header reads answers aloud.
- Settings → **Voice** → Open assistant settings → Digital assistant app →
  **Silva Dev**. Hold the side button (Settings → Advanced features → Side
  button → Press and hold → Digital assistant) → the voice screen opens and
  listens immediately; it stops when you pause, answers and reads it aloud.
  Works on the lock screen too; confirming a change or opening a file asks
  you to unlock first.
- Long-press the app icon → **Talk to Silva**; Quick Settings → edit → add
  **Silva voice**.
- Share a photo or PDF from the gallery/Files app → **Silva Dev**: the chat
  opens with it in the tray — add a note, tap **File 1**. Sharing a link or
  text puts it in the message field.

## Project structure

- `src/app/(tabs)/` — the tabs: Home, Chat (menu with chats, files and file
  search), Plan (todos + agenda), Health (Training + Food), Settings
- `src/app/files.tsx` — Files, opened from the chat's menu
- `src/components/training-screen.tsx`, `food-screen.tsx` — Health panes
  (quick set entry, PRs, programs; food log, barcode scan, label photo)
- `src/lib/health-api.ts` — food, weight and training API calls
- `src/lib/health-connect.ts` — Garmin data via Health Connect (read-only),
  synced to the API when the app opens; Settings → Garmin to connect
- `src/app/mail.tsx`, `src/components/mail-screen.tsx` — Mail (from the
  chat's menu): search, categories, senders, mailbox status
- `modules/silva-native/…/SilvaTodoWidget*.kt` — the home-screen todo widget
  (list picked when placed; tick off, + and mic open the app)
- `src/lib/api.ts` — API base URL + typed API calls
- `src/lib/files-api.ts` — file upload, browse, answer and search calls
- `src/lib/questions-store.ts` — app-wide open questions (badge on Chat and its Files menu)
- `src/hooks/use-batch-upload.ts` — multi-pick, camera tray, parallel uploads
- `src/hooks/use-voice.ts` — recording (hold to talk / hands-free) and reading aloud
- `src/lib/push.ts` — UnifiedPush registration with the API
- `src/lib/native.ts` — typed access to the native module (null in Expo Go / web)
- `src/app/+native-intent.tsx` — `silva://voice` and shared content → the chat
- `modules/silva-native/` — Silva's Android module: UnifiedPush service and
  notifications (channels, Done/Snooze buttons), the assistant activity
  (side button), the Quick Settings tile and the "Talk to Silva" shortcut
- `app.config.js` — Silva Dev vs. release variant
- `src/components/` — shared UI components
- `src/constants/theme.ts` — colors, fonts, spacing

## Learn more

- [Expo documentation](https://docs.expo.dev)
- [Expo Router](https://docs.expo.dev/router/introduction)

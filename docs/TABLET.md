# Tablet version: plan

Goal: Datanuki used comfortably on an iPad or an Android tablet, by touch as well as with a
keyboard and a trackpad; then on a phone, for a smaller set of tasks. The iPad build exists
(docs/IOS.md, experimental), and so does the Android one (docs/ANDROID.md, experimental); this file says what is done, what is missing and in which order.

## State of play (December 2026)

|              | iPad                            | Android tablet                                                           |
| ------------ | ------------------------------- | ------------------------------------------------------------------------ |
| Engine       | builds and runs (docs/IOS.md)   | runs on an emulator (docs/ANDROID.md); no real tablet yet                |
| Application  | Xcode project in the repository | Gradle project in the repository                                         |
| Passwords    | iOS keychain                    | Android Keystore                                                         |
| TLS          | system certificates             | Mozilla's, the system's and the user's certificates                      |
| Files        | picker, application's folder    | picker; working copy written back to the original, databases copied once |
| Folders      | none                            | none                                                                     |
| Oracle       | impossible (no Instant Client)  | impossible (no Instant Client)                                           |
| Terminal     | desktop only                    | desktop only                                                             |
| New versions | TestFlight, App Store           | announced in the application, installed by Android                       |

Oracle on a tablet depends on a driver without Instant Client (MrBiggleux/datanuki#6): without
it, a tablet serves PostgreSQL, SQL Server, MySQL, MariaDB, Salesforce, SQLite and DuckDB.

The interface, measured in a browser that emulates a touch tablet (1180 × 820 and 820 × 1180):
the layout already held, every button, row and field was under 32 px, and folders and lists
could not be scrolled from their rows.

## Phase 1: touch display (done, on every system)

`data-touch` (`styles/touch.css`, setting "Touch display"): targets of 36 to 44 px, rows of 40 px,
long press for the right-click menus (`lib/touch.ts`; iOS sends no `contextmenu`), scrolling before
drag and drop, bars that scroll, worksheets on their own line, wide splitter handles, actions
shown on hover always visible.

## Phase 2: iPad, day to day (written, to try on a real iPad)

- **Drawers** (`lib/drawers.ts`): in touch display and under 900 px wide, the side zones open over
  the editor, one at a time; closed by the veil, Escape, a drop or the opening of another sheet.
  The saved layout is not touched.
- **On-screen keyboard** (`lib/softKeyboard.ts`): its height comes from `visualViewport`; the
  editor, its completion list, menus, cards and windows stay above it. `KeyBar` gives the SQL
  characters, Tab, the arrows, undo, completion and run.
- **Safe areas**: `viewport-fit=cover` and the `--safe-*` variables (status bar, home indicator).
- **By touch**: handles on the selection of the grid (`GridHandles`), drag and drop after a long
  press (`lib/pointerDrag.ts`).
- **Return from the background** (`lib/sessionHealth.ts`): worksheets saved when the application is
  hidden, sessions checked on return, a warning the first time a transaction opens on a connection.
- **Nothing offered that cannot work** (`store/platform.ts`, told by the engine): terminal, updates,
  folders (team connections, team library as files, schema as files, EF Core code), Azure CLI,
  Copilot CLI; Oracle greyed out with the reason, error `oracleMobile`.

Checked in Chromium emulating a touch tablet, with a simulated keyboard and simulated safe areas.
WebKit and iPadOS may differ. To check on a real iPad:

- the real keyboard: bar right above it, completion list visible, no jump of the page; floating and
  split keyboards; a hardware keyboard (no bar expected);
- the straight quotes: `'` and `"` must not become curly ones;
- status bar, home indicator, rounded corners; Split View and Stage Manager (drawers under 900 px);
- leaving for another application for a minute, then coming back: sessions reopened or shown as cut, worksheets kept;
- dragging a table to the editor, a connection to a folder; pulling the handles of the grid.

Left out: asking iPadOS for a little more time in the background to end a transaction
(`beginBackgroundTask`), which needs native code tried on a device.

## Phase 3: Android tablet (written, to try on a real tablet)

Described in docs/ANDROID.md: Gradle project, icon, `npm run android:build` (APK, arm64 only),
passwords in the Android Keystore, certificates, chosen files, back gesture, system margins and
keyboard. CI builds a debug APK and tries it on an emulator (`scripts/android-smoke.mjs`).

Tried so far on emulators only. By CI (Android 16, at each change): start, layout under the system
bars, SQLite and DuckDB queries, a password read back after a restart, back gesture. By hand
(Android 14): a `content://` document written and read again, the engine's tests. Not seen yet: the
on-screen keyboard, the file picker, a TLS connection, the arm64 APK.

To check on a real tablet, besides the list of phase 2:

- opening a script from another application's storage (Drive, OneDrive…), saving it, and finding the
  change in the original; exporting a result to Downloads;
- the keyboard of the manufacturer (Samsung…): bar right above it, completion list, `'` and `"`;
- the back gesture from both edges, while a drawer, a menu or a window is open;
- a certificate of the company added in the settings, with "verify the certificate" on;
- split screen, a folding tablet, an external display;
- leaving for another application for a few minutes, then coming back.

## Phase 4: distribution (prepared, waits for the author's keys and accounts)

- **Android** (docs/ANDROID.md): the Release workflow builds, signs, checks and attaches the APK as
  soon as the author's key is in the repository's secrets; new versions are announced in the
  application. Then: Google's developer verification (from 2027), possibly the Play Store.
- **iPad** (docs/IOS.md): `npm run ios:testflight`, privacy manifest, iPad only. Remaining: the
  application in App Store Connect, the encryption answer, a real iPad, then the review.
- **Both**: privacy policy (docs/PRIVACY.md), no GPL dependency (`npm run licences`).

## Phone: a companion, not a reduced desktop

At 412 px wide, the object tree fills the screen and the editor is out of reach: the workspace
would need one panel at a time and a bottom bar, that is another layout for the main screen, not
larger buttons. Worth it for what one does with a phone: home, connection check, watched queries
and their alerts, database activity (end a blocking session), running a saved worksheet or a
snippet, reading a result as records (record view). Not for the designer,
diagrams, comparison, or the debugger.

Proposal: decide after phase 2, once the drawers of the portrait layout exist (they are the first
half of the phone layout), and start with watched queries and activity.

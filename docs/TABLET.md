# Tablet version: plan

Goal: Datanuki used comfortably on an iPad or an Android tablet, by touch as well as with a
keyboard and a trackpad; then on a phone, for a smaller set of tasks. The iPad build exists
(docs/IOS.md, experimental); this file says what is done, what is missing and in which order.

## State of play (December 2026)

|                               | iPad                            | Android tablet                                                                                                                                             |
| ----------------------------- | ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Engine                        | builds and runs (docs/IOS.md)   | `cargo build -p datanuki-core --target aarch64-linux-android` succeeds unchanged (NDK r28, API 26), DuckDB and SQLCipher included; not run on a device yet |
| Application                   | Xcode project in the repository | the library (`cargo build -p datanuki --lib`) builds and links unchanged; no Gradle project yet                                                            |
| Passwords                     | iOS keychain                    | **to do**: the `keyring` crate has no Android store and silently falls back to a mock one, which forgets everything when the application closes            |
| TLS                           | system certificates             | **to do**: `reqwest` (Salesforce, AI) verifies through Android's trust manager, to initialize from the activity; the drivers fall back to `webpki-roots`   |
| Files                         | picker, application's folder    | **to do**: the picker returns `content://` addresses, not paths: copy the chosen file into the application's folder (and write it back)                    |
| Folders                       | none                            | none                                                                                                                                                       |
| Oracle                        | impossible (no Instant Client)  | impossible (no Instant Client)                                                                                                                             |
| Terminal, updates from GitHub | desktop only                    | desktop only                                                                                                                                               |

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

## Phase 3: Android tablet

- Gradle project (`tauri android init`), icon, `npm run android:build` (APK, arm64 only).
- Passwords: a `SecretStore` (`secrets.rs`) backed by the Android Keystore. Until then, the
  application must refuse to save a password rather than lose it.
- Certificates, chosen files (see the table), back gesture (closes the window or the menu on top).
- Tests on an emulator in CI: unlike iOS, no signing certificate is needed for a debug build.

## Phase 4: distribution

iPad: TestFlight then App Store (Apple developer account, review, privacy form). Android: signed
APK in the GitHub releases, then possibly the Play Store. The GPL and the App Store's terms are a
known friction: the author, sole copyright holder, may publish there under other terms, but
the GPL dependencies, if any, must be checked first.

## Phone: a companion, not a reduced desktop

At 412 px wide, the object tree fills the screen and the editor is out of reach: the workspace
would need one panel at a time and a bottom bar, that is another layout for the main screen, not
larger buttons. Worth it for what one does with a phone: home, connection check, watched queries
and their alerts, database activity (end a blocking session), running a saved worksheet or a
snippet, reading a result as records (record view). Not for the designer,
diagrams, comparison, or the debugger.

Proposal: decide after phase 2, once the drawers of the portrait layout exist (they are the first
half of the phone layout), and start with watched queries and activity.

# Android tablet version (experimental)

Same application as on a computer and on the iPad (docs/IOS.md), built from the same code as an
APK for arm64 tablets, signed by the author and attached to the GitHub releases (not on the Play
Store). It can also be built from the repository. The plan of the tablet version is in docs/TABLET.md.

## What works, what does not

- PostgreSQL, SQL Server, MySQL, MariaDB, Salesforce, SQLite (encrypted or not) and DuckDB. **Oracle
  does not work**: Oracle publishes no Instant Client for Android; it is greyed out and says why.
- No terminal, no folders (team connections, team library as files, schema
  as files, EF Core code), as on the iPad: none of these is offered.
- DuckDB has no extensions there (none is published for Android): a tab of local data only attaches
  other DuckDB files, and what needs `icu`, such as `SET TimeZone`, fails.
- Passwords: encrypted (AES-256-GCM) with a key of the **Android Keystore**, which never leaves the
  system. The application is left out of backups and device transfers: the key would not follow.
- Certificates: Mozilla's authorities, those of the system and those added by the user or the company
  (Settings › Security), minus the ones turned off there. They are read when the connection opens.
- Back gesture: closes the window, the menu or the panel on top, like Escape; then goes back to Home;
  from Home, leaves the application in the background with its sessions open. It never quits.
- Android may stop an application in the background to free memory: worksheets are kept, sessions are
  not, and an open transaction is rolled back by the server.

## Installing and updating

Download `Datanuki_<version>_android-arm64.apk` from the
[releases](https://github.com/MrBiggleux/datanuki/releases) with the tablet's browser and open it. The
first time, Android asks to let the browser install applications.

Datanuki announces the new versions that have an APK (badge in the tab bar, setting in Settings ›
About, as on a computer): **Download** opens it in the browser, and Android installs it over the
current one. Datanuki itself never installs anything (it does not ask for that permission).
Connections, passwords and worksheets stay. Android refuses an APK signed with another key.

**Google's developer verification.** Since 30 September 2026 in Brazil, Indonesia, Singapore and
Thailand, and everywhere from 2027, Android only installs without fuss the applications of developers
registered with Google. According to
[Google's FAQ](https://developer.android.com/developer-verification/guides/faq) (read in December 2026),
an APK installed directly is not concerned yet. Once it is, an unregistered application still installs
through the "advanced flow" (developer options, one-day wait, once per device) or `adb`. To avoid it,
the author registers the application: see below.

## Chosen files

Android gives applications addresses (`content://…`), not paths. Datanuki works on a copy, in its own
folder (`src-tauri/src/documents.rs`):

| File                                         | What happens                                                                          |
| -------------------------------------------- | ------------------------------------------------------------------------------------- |
| Script, runbook, EDMX, CSV and other text    | read again from the original each time it is opened; every save is written back to it |
| Export (CSV, Excel, Parquet, report, share…) | written, handed over to the chosen document, then the copy is deleted                 |
| Database (SQLite, DuckDB)                    | **copied into Datanuki once**: changes stay on the tablet, the original never changes |

A database is not written back because a half-written copy would damage the original. To take one out
of the tablet, use the SQL of its engine or an export.

## Building it yourself

Requirements: JDK 21, the Android SDK (platform 37.0, build tools), the NDK 28.2.13676358 and the Rust
target; Perl and `make` too, for OpenSSL (not tried from Windows). With `ANDROID_HOME` and `NDK_HOME` set (Android Studio › SDK Manager installs all of them):

```bash
rustup target add aarch64-linux-android
```

```bash
npm run android:build
```

The APK is `src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release.apk`.
The first build compiles DuckDB and takes several minutes. To install it, turn on developer options
and USB debugging on the tablet, plug it in, then:

```bash
adb install -r src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release.apk
```

### Signature

Without anything else, the APK is signed with the debug key of the computer that builds it. Android
only replaces an application by one signed with the **same key**: otherwise the application must be
uninstalled first, and its connections and passwords go with it. For a key that lasts, create one and
keep it (with its password) outside the repository. **Back it up**: once an APK is published, losing
the key means that no installed copy can ever be updated.

```bash
keytool -genkeypair -v -keystore ~/datanuki-android.jks -alias datanuki -keyalg RSA -keysize 4096 -validity 10000
```

then describe it in `src-tauri/gen/android/keystore.properties` (ignored by Git):

```properties
storeFile=/path/to/datanuki-android.jks
storePassword=…
keyAlias=datanuki
keyPassword=…
```

## Publishing (author)

`npm run android:release` builds the APK, refuses it unless it is signed with a real key, carries the
version of `package.json`, targets arm64 only, is not debuggable, is aligned for 16 KB pages and still
holds the class called by the engine, then copies it to `target/android` and prints the fingerprint of
its certificate. The **Release** workflow does the same and attaches it to the release, once these are
set in the repository (Settings › Secrets and variables › Actions):

| Name                               | Kind     | Value                                                                             |
| ---------------------------------- | -------- | --------------------------------------------------------------------------------- |
| `ANDROID_KEYSTORE`                 | secret   | the `.jks` file in base64 (`base64 -w0 datanuki-android.jks`; macOS: `base64 -i`) |
| `ANDROID_KEYSTORE_PASSWORD`        | secret   | its password (same one for the key, the default of `keytool`)                     |
| `ANDROID_CERT_SHA256` (advised)    | variable | fingerprint of the certificate: an APK signed with another key is refused         |
| `ANDROID_KEY_ALIAS` (if different) | variable | alias of the key, `datanuki` by default                                           |

Without the key, the release goes out without an APK, with a warning: an APK signed with the throwaway
key of a CI machine could never be updated. A manual run without a tag builds one to try, named
`…-essai.apk`.

Developer verification: create a "full distribution" account in the
[Android Developer Console](https://developer.android.com/developer-verification/guides/android-developer-console)
($25, identity document and proof of address), then register the package
`io.github.mrbiggleux.datanuki` with the certificate's fingerprint; Google asks for an APK signed with
the key as proof. The free "limited distribution" account is capped at 50 devices.

Play Store, later: an App Bundle (`node scripts/android-build.mjs --aab --target aarch64`), a privacy
policy ([PRIVACY.md](PRIVACY.md)) and the data safety form (nothing collected). Datanuki stops
announcing versions by itself when the Play Store installed it. The Play Store signs with a key held
by Google unless the author's own is uploaded there: with another key, a copy installed from GitHub
could not switch to it.

## Native code

- `src-tauri/gen/android`: Gradle project generated by `tauri android init`, kept in the repository
  (build products, libraries and `keystore.properties` are ignored).
- `Native.kt`: what only exists in Java (Keystore, pickers, opening a file elsewhere), behind one
  method called by the engine through JNI (`src-tauri/src/android.rs`); the page cannot reach it.
- `MainActivity.kt`: tells the page what covers it (system bars, cutout, keyboard), since WebViews
  disagree on it; `src/lib/androidInsets.ts` turns it into the `--safe-*` variables and the keyboard
  height. Back gesture: `src/lib/backButton.ts`.
- Certificates: `android` in `crates/datanuki-core/src/drivers/tls.rs`. Every HTTP client goes through
  `tls::http_client()` (or is given `tls::client_config`), never a bare `reqwest::Client::builder()`: reqwest's own verification
  needs a Java library that is not in the application.
- Icon: background `drawable/ic_launcher_background.xml`, foreground (the tanuki of
  `src-tauri/icons/ios.svg` without its background, scaled to the safe zone) in `mipmap-*`.

## Trying it on an emulator

`scripts/android-smoke.mjs` installs a debug APK, drives its page and checks the start, SQLite and
DuckDB, the system margins, a password read back from the Keystore after a restart (by a fake
PostgreSQL server) and the back gesture. It uninstalls the application first: never run it on a
tablet that holds real connections. CI runs it (job `android`); locally, for an x86-64 emulator:

```bash
node scripts/android-build.mjs --apk --debug --target x86_64
```

```bash
npm run android:essai -- src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk
```

The emulator needs the processor's virtualization (KVM on Linux). Without it, Android starts but its
WebView crashes on any page, even in Android's own HTML viewer (seen with Android 14 and 16): it says
nothing about Datanuki.

# Oracle without a prior Instant Client install (datanuki-archive#14)

The Oracle driver goes through the `oracle` crate (ODPI-C compiled into the application), which
loads Oracle Instant Client at run time. Users had to download, unpack and point Datanuki to
Instant Client themselves: the main installation friction for Oracle users. This page compares the
ways out and records what was chosen.

## Options

| Option                                                                                     | Installer size (B–E: estimates)                                                   | Oracle features kept                                                                                                                                          | Work                                                                                                               | Notes                                                                                                                                              |
| ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A. Instant Client fetched on demand** (chosen)                                           | unchanged (+0)                                                                    | all: ODPI-C stays (CQN, AQ, DBMS_DEBUG, wallets, TNS, SYSDBA…)                                                                                                | small (download, checksum, unzip)                                                                                  | 60–77 MB downloaded once, only by Oracle users; Oracle's own binaries                                                                              |
| B. .NET companion with ODP.NET Managed (`Oracle.ManagedDataAccess.Core`) over stdin/stdout | +35–70 MB per platform for everyone (self-contained .NET runtime, trimmed or not) | most, but every driver feature rewritten behind an IPC protocol (catalog, plans, notifications, CQN through `OracleDependency`, debugger, LOBs, cancellation) | very large (the Oracle driver, `oracle_notify.rs`, `oracle_debug.rs` again in C#), two runtimes to ship and update | notification and queuing APIs differ from ODPI-C's; a .NET SDK in CI for 3 OS × 2 arch; not prototyped (no .NET SDK in the evaluation environment) |
| C. Thin-mode sidecar (`python-oracledb` / `node-oracledb` thin)                            | +40–90 MB (Python or Node runtime)                                                | thin mode leaves some features to thick mode (to check feature by feature: CQN, external authentication…)                                                     | very large, same IPC rewrite as B                                                                                  | another language runtime in the installer                                                                                                          |
| D. Pure-Rust thin client (TNS/TTC)                                                         | +1–2 MB                                                                           | whatever gets implemented                                                                                                                                     | months (protocol, authentication O5LOGON/O7, encryption, LOBs, types)                                              | no mature crate today; would follow python-oracledb's thin implementation                                                                          |
| E. Bundle Instant Client in the installers                                                 | +60–77 MB for everyone                                                            | all                                                                                                                                                           | small                                                                                                              | redistribution question; heavier installer for non-Oracle users                                                                                    |

## Decision

**A**, implemented in `src-tauri/src/oracle_client_kit.rs` and the prerequisites window
(`PrerequisitesDialog`, `ClientInstaller`):

- Instant Client **23.26.4 Basic Light** for Linux x64, Linux ARM64 and Windows x64, from
  `download.oracle.com` (versioned URLs, size and SHA-256 published by Oracle on its download pages,
  pinned in `PACKAGES`; streamed to disk, hashed while downloading, rejected on any mismatch).
- Unpacked into the application data folder (`oracle-client/instantclient_23_26`), symbolic links
  and executable bits kept (`libclntsh.so` is a link on Linux), entries outside the folder ignored,
  size and file count bounded. Its folder goes into the `oracleClientDirectory` setting; on Linux the
  application relaunches once with it in `LD_LIBRARY_PATH` (`oracle_env.rs`).
- Ubuntu 24.04 and later only ship `libaio.so.1t64`: a `libaio.so.1` link is created inside the
  client folder, so no administrator rights are needed.
- Closed networks (proxy, no access to oracle.com): “From a .zip archive…” takes a Basic or Basic
  Light archive downloaded elsewhere (checked to contain `libclntsh` or `oci.dll`).
- macOS: Oracle ships a `.dmg`; the window keeps the manual steps (macOS builds are paused anyway).
- Nothing is redistributed with Datanuki: the user fetches Oracle's binaries from Oracle, under
  Oracle's license (the archive carries `BASIC_LITE_LICENSE`, which allows redistributing unmodified
  programs; to be confirmed by whoever is responsible for licensing before bundling, option E).

Checked on Linux x64: download, checksum, unpack, then ODPI-C loads the client
(`cargo test -p datanuki --lib oracle_client_kit -- --ignored`, see the test's comment).

### SQL*Plus (Terminal panel, datanuki-archive#112)

The Terminal panel offers SQL*Plus. When it is not found (Instant Client folder of the settings,
the client installed by Datanuki, `ORACLE_HOME/bin`, `PATH`), “Install SQL*Plus” downloads the
**SQL\*Plus package 23.26.4** (`SQLPLUS_PACKAGES`, same rules: versioned URL, size and SHA-256 from
Oracle's pages) and unpacks it **into** the client folder `instantclient_23_26` (it uses the client's
libraries), after downloading Basic Light first if Datanuki has not installed it yet. The
`oracleClientDirectory` setting is left unchanged: the driver keeps the client the user chose.
SQL*Plus is started with that folder in `LD_LIBRARY_PATH` (Linux) or `PATH` (Windows), `NLS_LANG`
set to the terminal's character set (UTF-8; on Windows the console's OEM code page) and `TNS_ADMIN`
pointing at the `tnsnames.ora` Datanuki uses.

Basic Light only accepts US7ASCII, WE8DEC, WE8ISO8859P1, WE8MSWIN1252, UTF8, AL16UTF16 and AL32UTF8
as client character set: with an OEM code page (437, 850…), the connection fails with ORA-12735. On
Windows, when the client next to SQL*Plus is a Light one (`oraociicus*.dll`), `NLS_LANG` is therefore
WE8MSWIN1252 (Western code pages) or AL32UTF8 (others), and the start script first moves the console
to the matching code page (`HOST chcp 1252 >nul`): `console_charset` in `datanuki_core::sqlplus`.

Checked on Linux x64 with the real package: the password prompt is recognized and answered once
echo is off, never displayed (`DATANUKI_TEST_SQLPLUS=<instantclient folder> cargo test -p datanuki
--lib vrai_sqlplus -- --ignored`).

## When to revisit

- Updating the pinned version: take the new URLs, sizes and SHA-256 from Oracle's download pages
  (`linux-x86-64-downloads`, `linux-arm-aarch64-downloads`, `winx64-64-downloads`), update
  `PACKAGES`, `SQLPLUS_PACKAGES` (same version: they share the folder) and the version shown by
  `oracle_client_package`.
- If many users cannot reach `download.oracle.com` and cannot bring a zip either, option B (or E,
  once licensing is confirmed) is the next step. The engine's `Driver` trait already isolates the
  Oracle driver; a companion would implement it over a local protocol.

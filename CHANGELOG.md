# Changelog

Release notes of Datanuki, read by the built-in help (F1, “Release notes”), by the update window
and by `npm run publication` (GitHub releases, Bestiaire site). One section per version
(`## x.y.z (YYYY-MM-DD)`), sections `### ✨ New features`, `### 🐛 Fixes`, `### ⚡ Performance`;
one line per visible change. Translated in `src/help/changelog/fr.md` and `sr.md`: same
versions, sections and items in the same order (checked by `src/lib/releaseNotes.test.ts`).

## 0.10.0 (2026-12-31)

### ✨ New features

* Object tree: each object shows its status, several at once if needed: with compilation errors, invalid (to recompile), disabled (trigger, constraint, index, MySQL event), unusable index, constraint not validated, stale materialized view; what each database can tell (Oracle, SQL Server, PostgreSQL, MySQL, MariaDB)
* Object tree: a filter by status (funnel button), one or several at a time, combined with the name filter; a table appears when one of its constraints, foreign keys or indexes has the chosen status, listed right below it
* Object tree: act on everything the filter shows, or on a folder, in one go: recompile, enable the triggers, constraints, events or scheduled jobs, validate the constraints, rebuild the indexes, refresh the materialized views. The script is shown first, and one failure does not stop the others
* Object tree, Oracle: the scheduled jobs (DBMS_SCHEDULER) have their own folder, with their schedule and status: running, failed, disabled; run, stop, enable, disable or drop them from their menu
* Object tree: up to date by itself after a CREATE, ALTER, DROP, COMMENT… run in a worksheet, and after the COMMIT or ROLLBACK of such a change
* Sharing connections: several at once in a single encrypted share, from the home page selection or a folder’s menu; the recipient chooses which ones to import and under which name, each going back to its folder. A share can also be saved as a file, for when it is too long for a QR code. Sharing a single connection stays readable by earlier versions; a share of several needs this one
* Sharing connections: a received connection that you already have is updated instead of being added as “(2)”; the window tells what changes, your name, folder, tags, color and protections stay, and “Add as a new one” remains possible. A saved password is never kept for a server that changed
* Team connections: a collection of connections in a shared folder (clone of a Git repository, network share, synchronized folder), encrypted as a whole with the team’s passphrase, kept in the system keychain. Publish connections to it from their menu, a folder’s menu or the selection, with their passwords only if you ask for it; colleagues see what is new or updated on the home page and choose what to apply. Changing the passphrase encrypts everything again, and concurrent publications are detected
* Touch display (Settings › Appearance): on a tablet or a touch screen, larger buttons, menus and rows, toolbars that scroll instead of being cut off, and the right-click menus open with a long press. Automatic on a tablet, on request elsewhere
* Tablet held upright: the side panels become drawers over the editor, opened by a button on either side of the worksheets, one at a time; they close by themselves once the object is opened, and the landscape layout is left unchanged
* On-screen keyboard: the editor, its suggestions and the windows stay above it, and a bar gives the SQL characters (`*`, `;`, quotes, parentheses…), Tab, the arrows, undo and Run
* Results, by touch: handles at both corners of the selection extend it, and the grid scrolls near its edges; tables, connections, snippets and panels are dragged after a long press
* iPad (experimental): what cannot work there is no longer offered (terminal, folders, updates), and Oracle says why; the connections are checked as soon as you come back to the application, and an open transaction is pointed out before you leave it
* Android tablet (experimental): the same application, as a signed APK to install from the release page and new versions announced in the application, with passwords kept in the Android Keystore, scripts opened from the tablet's storage and saved back to it, the certificates installed on the device, and a back gesture that closes the window or menu on top without ever quitting
* New database (home page › File, the “+” menu, command palette): create a SQLite database (encrypted if you wish) or a DuckDB one in a file, or a PostgreSQL, SQL Server, MySQL or MariaDB database on a server you already have a connection to; its connection is saved and opened right away
* Model with AI (menu of a schema, or right after creating a database): describe what the database must hold or what must change, and the AI proposes tables, columns, keys, indexes and constraints. Tick what you keep, see the resulting diagram and the script Datanuki writes for your database, then apply it, or refine with another request. Warnings tell what deletes or converts data; only the structure is sent, and nothing runs without your confirmation. All databases except Salesforce
* Third-party licenses (Settings › About): every component shipped with Datanuki, Rust crates, npm packages, C / C++ libraries (SQLite, SQLCipher, OpenSSL, DuckDB) and the Bestiaire kit, with its version, its license and the text of its notice; search by name or license

### 🐛 Fixes

* A menu taller than the window scrolls instead of being cut off at the bottom, and one opened near the bottom stays entirely visible
* SQL Server: the database activity no longer fails while another session is connecting, or when one has been idle for more than 24 days
* Table design: renaming a primary key column is no longer taken for a change of key (needless warning; key dropped then added again on MySQL and MariaDB)
* Table design, SQL Server: a column with a default value or a CHECK constraint can be changed, renamed or dropped; the constraint is removed for the change, then put back

## 0.9.1 (2026-12-23)

### ✨ New features

* Vaultee vaults: `vaultee.db` opens with the vault’s passphrase or recovery key, read with the `vaultee.keystore.json` file next to it, instead of being rejected; the database key never leaves the engine
* Terminal panel: with no terminal open, the available shells and database tools are shown as lists, with the program each one runs or the reason it is unavailable

### 🐛 Fixes

* SQL*Plus opened from a connection receives its password in three cases where it used to ask for it or refuse it: password typed when opening the connection but not saved (also for psql, sqlcmd and mysql), SQL*Plus running in a language other than English (`NLS_LANG=FRENCH_…`), password containing `@`, `/`, a space or another special character
* When there is no password to pass, the terminal says so instead of leaving you guessing

## 0.9.0 (2026-12-23)

### ✨ New features

* Extract related rows: “Extract related rows…” on a table, or on the selected rows of a result, takes a few rows and everything that goes with them by following the foreign keys both ways, to rebuild a production case in a test database; the result goes to a SQL script (INSERTs in dependency order) or straight into another connection, all or nothing. Names, e-mails, phones, addresses, IBANs… are recognized and replaced with made-up but plausible values, the same everywhere for a given value and impossible to trace back; the choice is yours for each column, and a column masked by the connection never leaves in clear
* Encrypted SQLite: files protected by SQLCipher (versions 1 to 4) open with their passphrase or raw key, stored in the system keychain like a password; an encrypted file is recognized when it is chosen

### 🐛 Fixes

* A SQL Server connection that uses the Azure CLI session no longer asks for a password when it opens

## 0.8.4 (2026-12-22)

### 🐛 Fixes

* Results, several rows selected: the menu of the selection deletes, restores, duplicates or copies (also as INSERT) all the selected rows, no longer only the one under the pointer; the same menu opens on the row numbers
* Results: sorting, filters, sections, selection and scroll position are kept when you go to another worksheet, result, Console or chart and come back; sorting, filters and sections also survive running the same query again
* Results: running the query again, filtering and sorting “Edit data”, or closing the result, its worksheet, its tab or the application asks before discarding the grid’s changes that are not applied yet, instead of losing them silently

## 0.8.3 (2026-12-22)

### ✨ New features

* Release notes in your language: the help’s “Release notes” and the update window show them in English, French or Serbian, following the language of the interface; the window of an update also gathers the notes of every version it brings
* Settings: the crowded “Editor and results” section is split into **Editor**, **Execution and results**, **Connections** and **Oracle**, each with group headings
* Settings › Connections: “Reconnect restored tabs automatically” turns on or off the automatic connection of the tabs reopened at startup, and now applies right away, without restarting Datanuki
* Schema as files: “Export as files…” in a schema’s menu writes one `.sql` file per object (tables, views, routines, packages, triggers…) plus `datanuki-schema.json`, sorted and without dates so that Git diffs only show real changes; the comparison takes such a folder instead of a database (database ↔ folder with the script that realigns the database, or folder ↔ folder between two versions without any open database), and “Report…” saves the differences as Markdown, column by column
* Schema as files, reference data: the export window ticks the parameter and code-list tables whose rows go with the schema (`data/<table>.json`, one row per line, sorted by key, so a Git diff shows each added, removed or changed row); the comparison checks them against a database (with the INSERT / UPDATE / DELETE script) or another folder, and “Report…” saves Markdown or a self-contained HTML page that lists the differing rows
* Data files as a database: drop CSV, TSV, JSON, Parquet or Excel / OpenDocument files on the window (or File › “Open a data file…”) and they open in a “Data files” tab, an in-memory DuckDB database where each file becomes a view named after it (one table per sheet of a workbook); several files in the same tab can be joined in SQL, with the object tree and autocompletion as usual, and the tab opens them again after a restart. Nothing is downloaded: the CSV, JSON and Parquet readers are now built into Datanuki
* “Local data” workbench: File › “Open the Local data workbench” opens a DuckDB database kept on this computer, where dropped files stay as views and `CREATE TABLE … AS SELECT …` keeps results from one session to the next
* Attached databases: in a “Data files” tab or the workbench, “Attach a database…” attaches a saved PostgreSQL, MySQL, MariaDB, SQLite or DuckDB connection read-only, to join a production table with a CSV, or two databases, in one query; the password stays in the keychain (handed to DuckDB through a temporary secret, removed right away), masked connections are never attached, and the DuckDB extension a database needs is downloaded only after you agree
* Export to Parquet: the Export window writes a result or a whole table as a typed, compressed Parquet file (integers, decimals with their precision, dates, timestamps with their time zone, binaries)
* Copy to another connection: “Copy to another connection…” on a table, on several tables (menu of the Tables folder) or on a result writes the rows straight into another saved database, even of another type (Oracle to PostgreSQL, a result to the “Local data” workbench…); the table is created with its types translated, its keys and indexes, or the rows are added to an existing table whose columns are matched by name; rows stream without any limit, with progress and Stop, all or nothing per table
* Column filters in every result: the funnel of a column header keeps the rows that contain a text, are greater than a value, fall between two dates, are empty…, or whose value is ticked in a list; “Filter on this value” and “Exclude this value” in a cell’s menu; the query is not run again
* Column widths and order: drag a header to move its column, double-click its edge to fit the content; the layout is remembered per query (per table in “Edit data”)
* Record view of a result, for very wide tables: one row at a time, its fields one below the other, with field search, empty fields hidden on demand, arrow keys to go from row to row, and editing as in the grid
* Execution plans, statistics of the run: an actual plan now shows what the query consumed, like Oracle’s autotrace or SQL Server’s `STATISTICS IO` — logical and physical reads (consistent gets, block gets, read-ahead), redo or WAL size, memory of sorts and hashes, temporary space, CPU, parallelism, rows scanned or read through an index (MySQL, MariaDB) —, each figure explained in a tooltip, with the reads added up per table (PostgreSQL, SQL Server, Oracle); the comparison of two plans includes them
* Execution plans, graph view: “Table / Graph” in the plan panel draws the plan as a tree, from the result on the left to the tables on the right, with links that get thicker with the number of rows; costly operations stand out, a click shows an operation’s details, branches collapse, and it moves and zooms like the diagrams (arrow keys too)
* “Seasons” themes, dark and light, replace the festive themes: their colors follow the occasion of the day (Christmas, New Year, Easter, otherwise winter, spring, summer or autumn), with a discreet animated sky (snow, confetti and fireworks, petals, fireflies or leaves); all year round the logo and the window icon wear the occasion’s accessory (Santa hat, party hat, bunny ears, woolly hat, flower crown, straw hat, beret). Settings › Appearance › Seasons and holidays: occasion, hemisphere, Western or Orthodox holiday calendar
* Packages and types (Oracle): the object tree separates the header from the body, with **Spec** and **Body** sub-levels, each with its own error indicator; above the code, Spec, Body or both are one click away in the same sheet
* Definition in one click: clicking a package, procedure, function, trigger, sequence, type… in the object tree shows its code in a preview sheet (italic title), reused by the next one; a double-click, an edit or a run keeps the sheet. Tables and views still unfold as before
* Compilation errors in the code (Oracle): the faulty word is underlined, its line and statement tinted, with the message on hover and the list of errors below the editor, one click away from their line; updated when you compile, and also reached from “Invalid objects…”
* Code folding: arrows next to the line numbers fold and unfold queries, functions, blocks, loops, conditions, parentheses and comments, in definitions as in any SQL sheet; “Fold all” and “Unfold all” from the toolbar, the palette or the keyboard
* Console: it follows the last statement while a script runs; scrolled up to read, it stays where it is until you come back to the end or run again
* Tables of images and documents (Oracle, SQL Server, PostgreSQL, MySQL, MariaDB, SQLite): a query on a table with a primary key shows its rows without downloading each document, only its size and kind; the content is read when you open, download or export it
* Object names in the editor: Settings › Editor › “Object names” gives tables, views, packages, procedures, sequences… the color of their type in the object tree, with or without its icon, in worksheets and definitions; off by default, with no extra query on the server

### 🐛 Fixes

* Results: only the same query run again updates its result tab; another query, or the same one edited, opens its own tab again instead of replacing the displayed one
* Security: a binary value or an EXEC statement starting with many repeated comments no longer freezes the interface; the password of the utPLSQL account prepared by “Prepare tests…” is drawn evenly over all its characters
* Export and import: SQL export of a DuckDB table writes binary values that DuckDB accepts; importing a file into a wide Oracle table no longer exceeds its limit of 999 values per statement
* Results: pasting several rows into a sorted grid fills the rows as displayed, no longer in the order of the query
* Object tree: “Recompile” on an Oracle package no longer reports success when its body is still invalid
* AI helpers with GitHub Copilot: the model list shows every model of your subscription, read from Copilot CLI, instead of “auto” only
* SQL*Plus on Windows, with the Instant Client Light installed by Datanuki: the connection no longer fails with “ORA-12735: Instant Client Light: unsupported client character set”
* SQL Server: `CREATE` or `ALTER` of a view, procedure, function, trigger or schema works from a worksheet (it always failed, “must be the first statement in a query batch”), a `#temporary` table stays after the statement that creates it, and a typed `COMMIT` or `ROLLBACK` no longer reports a transaction count error
* Oracle: descending and function-based indexes show their column or expression instead of `SYS_NC00011$`, in the table designer, the tree and the comparison; the primary key comes first among a table’s indexes
* Execution plans: sorts and hashes that spill to disk are reported on Oracle, and in more cases on SQL Server and PostgreSQL; on PostgreSQL the “Reads” column counts every block read, no longer only those already in memory, as on the other databases
* PostgreSQL: cancelling a query at the very moment it starts always stops it
* PostgreSQL and SQL Server, manual commit: the tree and autocompletion no longer wait for a long query of the worksheet when no change is pending
* MySQL and MariaDB: connecting no longer fails when a database of the server is dropped at that very moment

### ⚡ Performance

* “+N rows” and “All rows” no longer run the query again on PostgreSQL, SQL Server and Oracle: the read resumes where it stopped, and the grid keeps its position, its sort and its edits. SQL Server and PostgreSQL also stop sending the rest of a huge table once the limit is reached. The pending read is closed after a while (30 seconds on SQL Server, one minute on PostgreSQL, a quarter of an hour on Oracle), or before any change made from Datanuki, so that it holds no lock for long; “+N rows” then runs the query again, as before

## 0.8.2 (2026-12-18)

### ✨ New features

* Linux ARM64: Datanuki can also be installed on Linux machines with an ARM processor (`.deb`, `.rpm`, AppImage), for example Ubuntu in a virtual machine on an Apple Silicon Mac
* macOS: Datanuki is signed and notarized by Apple; it opens without going through System Settings › Privacy & Security

## 0.8.1 (2026-12-18)

### ✨ New features

* Automatic updates: Datanuki looks for a new version at startup and then every six hours among the releases published on GitHub; a badge in the tab bar announces it, its release notes can be read before downloading it, the package is verified by its signature, then “Restart and install” settles open transactions and saves worksheets and tabs before relaunching Datanuki on the new version (Windows, macOS, Linux: AppImage, .deb, .rpm); automatic checks can be turned off in Settings › About, or on a whole machine with `DATANUKI_UPDATES=off`
* License: Datanuki’s source code is now public, under the GPL-3.0-or-later license (instead of MIT); versions up to 0.8.0 remain under the MIT license

### 🐛 Fixes

* Seasonal hat on Windows: the taskbar and Alt+Tab icon now wears the hat too (only the title bar icon had it)
* Oracle: `DESC` / `DESCRIBE` works in worksheets as in SQL*Plus (it returned “ORA-00900: invalid SQL statement”): columns of a table or view (name, NOT NULL, type), synonyms included, arguments of a procedure, a function or the members of a package, attributes of an object type, shown in the grid
* Festive snow: the setting’s description says whether snow is falling right now, or why it is not (theme, animations turned off, light display, animations reduced by the system)
* Security: Datanuki’s components are up to date, including the one used for SSH tunnels, which receives several security fixes

## 0.8.0 (2026-12-18)

### ✨ New features

* Health check (schema menu › “Health check…”): a worksheet reviews the schema’s structure — foreign keys without an index, redundant indexes (duplicates, leading part of a longer index, the primary key’s only column), tables without a primary key — and, on PostgreSQL, SQL Server and Oracle, the server’s configuration and administration: transaction ID wraparound, inactive replication slots, risky parameters and options, backups, nearly full tablespaces, `trust` lines in pg_hba.conf, enabled sa account, installation passwords, indexes never read or unusable, failed scheduled jobs, most expensive queries (with their plan) and dominant waits (a check that needs a missing privilege is “not checked”, with the reason) — with each finding’s fix to open in a worksheet and review, never run automatically; a finding can be ignored for the connection, with its reason; report copied or saved as Markdown; read-only, on every database except Salesforce
* Health check: “Fix” button for safe fixes (index for a foreign key, redundant index, VACUUM of a table, parameters reloaded without a restart, SQL Server database options and file growth, unusable Oracle index): script shown and confirmed, connection safeguards respected, run on a separate connection, then the check is run again to verify that the finding is gone; “Fix all N” for a whole check; anything that needs a restart or touches security remains a script to review
* Health check and AI: “Explain” on a finding (what it means for this database, how to fix it on this version, how to verify it) and “AI action plan” (the health check summarized in five actions at most, from most to least urgent, each with its script to review), in the AI assistant panel; findings, scripts and structure are sent, never data: the values in expensive queries are replaced with `?`
* Health check: each health check is kept and compared with the previous one — “Since the health check of …” gives the new, resolved, worse and improved findings, each finding carries its mark (the old value in a tooltip when it changed) and resolved findings are listed at the bottom; an older health check can be chosen from the list; 30 health checks kept per schema, transferred with the environment; the Markdown report and the AI action plan take the comparison into account
* Health check: “Watch” runs it again at regular intervals (from every hour to every week) from the Watch panel, on a separate, read-only connection, and alerts when new or worse findings appear since the previous health check, from the chosen severity; each rerun joins the history, ignored findings do not count
* Health check: “Runbook” opens a remediation runbook — for each failing check, from most to least severe, its findings (marked since the previous health check), the query that verifies them, their fixes to review and the check to run afterwards; to step through cell by cell in the tab’s session, safeguards included, and to save as .md
* Database activity: live chart of active sessions, stacked by what they are doing or waiting for (CPU, disk, commits, network, other waits, locks), over 5 or 15 minutes, with the details of a given moment on hover; it comes from the session list already read every 5 s, with no extra query on the server
* Health check on MySQL and MariaDB: parameters (InnoDB buffer pool left at 128 MB, slow query log off — turned back on in one click with “Fix” —, InnoDB log not written at each commit, connection peak close to max_connections), binary log off or never purged, risky accounts (root open to other hosts, anonymous accounts, accounts without a password), replication stopped or lagging, and most expensive queries according to performance_schema (normalized text under EXPLAIN); a “MySQL” connection to a MariaDB server is recognized by its version
* Guided diagnosis (schema menu › “Guided diagnosis…”, command palette, health check worksheet; AI helpers turned on): describe a symptom (“the database has been slow since 10 am”) and the AI looks for the cause step by step, choosing reads from a closed catalog — current sessions, activity of the last few minutes, health check checks, structure, changed parameters, storage, scheduled jobs — that Datanuki runs read-only, then proposes a diagnosis with its scripts to review. The AI runs nothing itself, nothing that is sent carries data (query values replaced with `?`, neither accounts nor hosts), the text sent can be viewed for each read, and on a production connection each step waits for your approval. PostgreSQL, SQL Server, Oracle, MySQL and MariaDB.
* Server administration (schema menu › “Administration…”, command palette, Database activity): a worksheet for PostgreSQL, SQL Server, Oracle, MySQL and MariaDB — server **Parameters** filtered by name, category, changed or pending a restart, with the current value, the default value and the bounds, changed through ALTER SYSTEM (memory / SPFILE scope on Oracle), sp_configure or SET PERSIST; **Users and roles**: creation, roles granted or revoked, locking, password, expiry, drop, PostgreSQL role attributes; **Scheduled jobs** (pg_cron, SQL Server Agent, DBMS_SCHEDULER, MySQL / MariaDB events) with their schedule, their next run, the message of the last failure and the history, started, stopped, enabled, disabled or dropped, a stopped scheduler reported (and restarted on MySQL / MariaDB); **Storage**: tablespaces, files, filegroups, databases or schemas with the space they use, Oracle and SQL Server files grown, made autoextensible or added; each script shown before it runs on a separate session, passwords never in clear text (SCRAM-SHA-256 verifier for PostgreSQL)
* Oracle connection: “Oracle Diagnostics Pack licensed” setting (Security tab), off by default; without it, Datanuki never reads the active session history (ASH) or AWR, whose mere reading can be flagged by an Oracle audit; with it, the health check reads the workload of the last hour
* Tree: administration commands on right-click, depending on the database — enable or disable a trigger, those of a table or all those of the schema (PostgreSQL, SQL Server, Oracle), a constraint or a foreign key (Oracle, SQL Server), rebuild indexes, gather statistics, refresh materialized views; on Oracle, “Recompile invalid objects” on the schema or on a folder (Packages, Types, Triggers…); script shown before it runs
* Table design: “Triggers” tab (SQLite, PostgreSQL, SQL Server, Oracle, MySQL, MariaDB) — timing, operations, level and code of each trigger (with the called function on PostgreSQL); disable, re-enable or drop them from the table’s script, edit them in a worksheet or create one from a template
* Results grid: spreadsheet-style selection — drag over cells, Shift + click or Shift + arrows for a range, click a row number for the whole row, “Select the column” in the header menu, Ctrl+A (⌘A) for everything; Ctrl+C (⌘C) copies the selection without going through the cell editor, as a table that pastes into Excel, and its menu also copies it with the column names or as a list; a bar under the grid gives the number of cells, the sum, the average, the minimum and the maximum; in an editable grid, Delete sets the selection to NULL
* Editor: “A blank line ends the statement” setting (Editor and results) — when off, as in Toad, a blank line no longer separates two statements: only `;`, `/`, `GO` or a new statement at the start of a line ends it
* Results: a statement run again, even modified, replaces the displayed result tab instead of opening another one; the pin (next to Replay, or in the tab’s menu) pins it to keep it
* Run on several databases: Oracle SQL*Plus scripts are supported — `@file`, `@@file` and `START` read only once at launch and played on each database, `&`, `DEFINE` and `ACCEPT` variables asked only once; for example to install a package delivered as files on every development database
* Terminal panel (View menu, command palette or Ctrl+Alt+T, ⌘⌃T on macOS): PowerShell, Command Prompt or Git Bash on Windows, zsh, bash or fish on macOS and Linux, opened in your home folder, several per tab; theme colors and font, the usual terminal copy and paste (Ctrl+Shift+C / Ctrl+Shift+V, ⌘C / ⌘V), Ctrl alone left to the program; `DATANUKI_TERMINAL=off` turns them off on a locked-down machine
* SQL*Plus in the Terminal panel: for an Oracle connection, “SQL*Plus · connection name” opens it already connected to the tab’s database (same address, same account, SYSDBA included, current schema applied), the saved password typed by Datanuki at the prompt, never on the command line; or without a connection (`/nolog`). A session separate from the worksheets’ one; confirmation on a production database; refused for a read-only connection or one with masked data. SQL*Plus missing: “Install SQL*Plus” downloads it from Oracle’s website along with Instant Client (Windows, Linux; size and checksum verified)
* Other databases’ tools in the Terminal panel: psql (PostgreSQL), sqlcmd (SQL Server), mysql or mariadb (MySQL, MariaDB) and sqlite3, opened already connected to the tab’s database the same way as Datanuki (same string or same fields, same TLS mode, current PostgreSQL schema), the saved password never on the command line; same precautions as SQL*Plus. The tool is looked for in the PATH and in the usual locations (Program Files, Homebrew, Postgres.app, /opt/mssql-tools18); when it is missing, its entry is greyed out
* “Run statement” button: an arrow next to it opens its other ways of running (all rows, the script, on several databases, in SQL*Plus), until now only reachable by right-click
* “Run in SQL*Plus” (arrow of the Run button of an Oracle worksheet): the selection, otherwise the whole worksheet, run by a SQL*Plus connected to the tab’s database in the Terminal panel, which stays open afterwards; a worksheet linked to a saved .sql file is run with `@file` from its folder (its relative `@` and `@@` work). SQL*Plus rules (`;` or `/` end statements), separate session, same precautions as connected SQL*Plus; on a production database, the script is confirmed before each run
* Festive themes (Settings › Appearance): “Festive night” and “Snowy morning”, with discreet snow that moves aside as the mouse passes and settles at the bottom of the window (“Festive snow” setting; never without animations or in light display), and a few well-hidden surprises; from December 1 to January 6, whatever the theme, the logo and the window icon wear a Santa hat (“Seasonal hat” setting)

## 0.7.0 (2026-12-10)

### ✨ New features

* Keyboard (Settings › Keyboard): key profiles — Datanuki, Oracle SQL Developer, Toad for Oracle, SQL Server Management Studio, DBeaver — to run, explain and format as in the tool you are used to, and your own keys for each command, captured by pressing them; a combination already in use is flagged, and can be swapped with the other command
* Results: “+N rows” button next to “All rows” when the limit is reached — it fetches the next N rows (N: the number of rows in the settings), as many times as needed
* Manual commit by default (existing settings switch to it once), and a setting per database type in “Editor and results”: for example automatic for SQLite, manual for Oracle
* Code labels: comments written “Code:Label” (`1:Permanent`) as well as “Name:Value” (`Permanent:1`, `Active:A`)

### 🐛 Fixes

* Code labels: they are shown whatever the case of the table name in the query (`from employees` on Oracle, `FROM Clients` on PostgreSQL), and a failed read no longer turns them off for five minutes for the table
* Autocomplete: a table name chosen on its own is no longer quoted (`"EMPLOYEES"` on Oracle); only names that require it are (mixed case, spaces…)

## 0.6.0 (2026-12-05)

### ✨ New features

* Windows Jump List and macOS Dock menu: right-clicking the Datanuki icon (taskbar, Start menu, Dock) offers the pinned and recent connections — opened in their tab, starting Datanuki if needed — and the “New worksheet”, “Open a SQL file…” and “New connection…” tasks
* Home: pin a connection with one click on the pin of its tile (or from its menu) — it moves to the top of its folder and into the Jump List / Dock menu
* Home: bulk actions — “Select” (or Ctrl / ⌘ + click, Shift + click for a range, a folder’s checkbox for all its content), then, for all ticked connections at once: tags added or removed, environment, folder, color, pins, check or deletion; dragging a ticked connection carries the whole selection into a folder or out of folders
* Home: connections sorted alphabetically within each folder (“Database 2” before “Database 10”), pinned ones first
* Snippets: “Complete with the current schema” checkbox above the query — autocomplete suggests the tables, columns and routines of the tab’s current schema, whatever database the snippet targets (“Connect” if the tab is disconnected); the choice is remembered from one time to the next

### 🐛 Fixes

* Windows: Datanuki starts without “Microsoft Visual C++ Redistributable” installed on the machine (DuckDB’s C++ library is now built into the executable); Oracle Instant Client still needs it
* Oracle: a connection imported from Toad or SQL Developer whose TNS alias was not in the `tnsnames.ora` found at import time now connects as soon as the file is found (folder chosen in the settings), without importing again; the home page shows it as “account@ALIAS”

## 0.5.0 (2026-12-02)

### ✨ New features

* Snippets: “Write with AI” in a snippet’s window — the AI writes the described query with `${name}` parameters for the values to enter, and names the snippet if it has no name; opened from a tab on the same database, it knows the structure of its schema, never the data
* Snippets: “Duplicate” on a team snippet too, and the copy (like any new snippet) goes, as you choose, into “My snippets” or the team library when one is configured
* Snippets: help on `${name}` parameters in the window (example, order in which they are asked, parameters found in the query) and an “Insert a parameter” button; appearance collapsed to its preview, to leave room for the query, whose field follows the window’s size without going below 200 px
* Results grid: code labels — when a column (Oracle, but also the other databases) describes its values in its comment (`1 = Permanent, 2 = Fixed-term`) or in its CHECK constraint (`IN (0 /* Draft */, 1 /* Approved */)`), the label is shown next to the code in each cell, and the full list in the header tooltip
* Results: “Replay the query” button (↻) in the bar of the displayed result — it runs again the statement that produced it, even after the editor has changed (text in the tooltip, parameters taken from the worksheet), and the new result replaces the old one
* Table design: date the optimizer statistics were last gathered (Oracle, PostgreSQL, SQL Server, MySQL, MariaDB), with their age, the estimated rows and those modified since, a warning when they are stale, old or locked, and “Gathering script” (`DBMS_STATS.GATHER_TABLE_STATS`, `ANALYZE`, `UPDATE STATISTICS`) opened in a worksheet
* Execution plans: comparison of two plans of the worksheet (before / after an index or a rewrite — time, cost, reads, full scans, verdict, operations added, removed or changed), “Reads” column of the actual plan (blocks read in memory and from disk: PostgreSQL BUFFERS, SQL Server, Oracle), actual plan on Oracle (like SQL Developer’s autotrace, through `V$SQL_PLAN_STATISTICS_ALL`) and suggested indexes — reported by the database (SQL Server) or inferred from the filter of a full scan — with their CREATE INDEX script opened in a worksheet, never run automatically
* Watched queries (“Watch” panel): a read query run again every N minutes (one minute to one day) on its own connection, with an alert when the row count or the first value crosses a threshold, or when the result changes — in the notification center, with the window flashing in the taskbar if it is not in the foreground; timeout, pause, list kept between launches
* Runbooks: operations documents in Markdown whose ```sql blocks are cells to run one by one or all in order (stopping at the first error), in the tab’s session — parameters, safeguards and transaction included —, with the status and a preview of the result under each cell; saved like a worksheet or in a .md file readable anywhere, to share in the team’s repository
* PL/SQL debugger (Oracle, experimental): “Debug…” on a procedure, a function, a package or a trigger opens a worksheet with its code — breakpoints with one click on the line numbers, suggested call block, Continue, next line, step into the call, step out, call stack, variables of the chosen level, DBMS_OUTPUT output at the end; through DBMS_DEBUG on two separate connections, “Compile for debugging” making the variables readable
* Oracle without prior installation: the prerequisites window downloads Oracle Instant Client (Basic Light 23.26, from Oracle’s website, size and SHA-256 checksum verified) and puts it in Datanuki’s folder — without administrator rights, the libaio link expected on Ubuntu 24.04 included —, or installs it from a .zip archive you provide (closed network); Linux and Windows, macOS remaining manual
* “Structure” panel (like DBeaver’s Outline): the worksheet’s structure — PL/SQL units, procedures and functions with their parameters, declarations, blocks, conditions (IF, loops, CASE), exception handlers and the code’s queries, or the clauses of a query (WITH, columns, joins and their ON, WHERE conditions…); a click takes you to it in the editor, the element under the cursor is highlighted, search
* Edit data (menu of a table or view): a dedicated worksheet, the editable grid at full height, with a free-form condition, per-column filters (that can be turned off), sorting done by the database, “Filter on this value” / “Exclude this value” from a cell and, for a table with dates, a timeline of the number of rows per period on which a range is chosen by dragging
* Data masking (Security tab of a connection): turned on connection by connection, for a demo or a customer database, it is applied by the engine before any display, copy, export, comparison or sending to the AI — automatic detection of personal or secret data by column names and value shapes (e-mails, phone numbers, IBAN, cards), per-column rules (hide, keep the end, stable token); masked columns cannot be edited; enforced on a machine with `DATANUKI_MASK=force`
* Connection window in vertical tabs — Connection, Network, Security, Organisation —, “Connection” always first and the others reorderable by drag and drop (or Alt+↑ / Alt+↓), with a dot flagging the tab of a field to correct; in a narrow window, the tabs move above the form, which keeps the full width
* Pasting rows from a spreadsheet (Excel, LibreOffice, CSV) into an editable grid: the values replace the cells from the chosen one onwards and extra rows are added, as many as needed; headers recognized by column name, French-style numbers and dates converted, to check before “Apply”
* Column profile (grid header menu): rows, NULLs, distinct values, minimum, maximum, average, lengths, most frequent values and distribution of numbers or dates, over the rows read or, with one click, over the whole result computed by the database; in “Edit data”, a click on a value filters on it
* Edit journal (History panel › Edits): each change applied from the grid, “Edit data” or a paste is recorded with its statements and an undo script computed from the values read before the change, to open in a worksheet and review before running it; in the “Edit data” worksheet, the “Journal” button shows the journal of its table
* “Copy string” in a connection’s window: the connection details as a complete string (ADO.NET, JDBC, URL, libpq, ODP.NET or SQL*Plus depending on the database), with the password if it was just entered; when switching to “Connection string” mode, the string is written from the fields
* One-click bookmarks: a star shown on hover of each object in the tree adds it to the bookmarks (or removes it), without going through the menu

### 🐛 Fixes

* Object dependencies (worksheet): the diagram’s height is adjusted by dragging the handle that separates it from the lists (double-click: original height, kept afterwards), and the “Uses” / “Used by” lists take up all the remaining height
* PostgreSQL and DuckDB: an array slice (`arr[:3]`) or a DuckDB struct key (`{'a':1}`) is no longer mistaken for a query parameter to enter
* SQL Server: running a procedure (“Run…” from the tree, or `EXEC proc @Param = value` in a worksheet) no longer asks for its parameters again as if they were the query’s, and no longer breaks it by replacing their names with the values (“Incorrect syntax near '='”); the named arguments of an EXEC, such as those in Entity Framework logs (`exec sp_executesql …, @p0=5`), are no longer mistaken for parameters
* Results grid: when moving right or left with the keyboard (arrows, Tab, Home, End), the grid now scrolls to keep the chosen cell visible, whole and never hidden under the row numbers, as it already did when moving down or up
* Home: in a medium-width window, the “Your databases…” subtitle is no longer squeezed to one word per line; the filter and the buttons move to the next line together

### ⚡ Performance

* Fast startup even with many tabs: the application opens on the home page, tabs stay in the bar and each one is loaded (editors, tree) and connected only when you go to it; “On startup” setting to get back to the last tab instead
* Linux: “Automatic” light display finally turns on without a graphics card (WebKitGTK masks the name of the WebGL renderer: the system now tells it), and WebKitGTK’s DMABUF rendering, very slow with the proprietary NVIDIA driver or without a graphics card, is turned off in those cases (unless `WEBKIT_DISABLE_DMABUF_RENDERER` is already set)

## 0.4.0 (2026-11-25)

### ✨ New features

* Dialogs: all of them can now be maximized and resized (confirmations, connection choice, export… included), and their main area follows the chosen height — a snippet’s SQL field, a view’s query and script, the comparison script, the lists of imports, of connections to check or of target databases, an import preview, invalid objects, a row’s history, comments proposed by the AI…; at their original size, they stay as they were
* Chat with AI (AI helpers menu › “Chat with AI…”, or the “Chat” view of the AI assistant panel): open questions about databases — an error seen in an application, a slow query, a design choice —, answers streamed as they are written, the AI remembering the exchanges of the conversation; it knows the schema’s structure, the statement under the cursor can be attached, “New conversation” starts from scratch. Conversations are kept per connection: the “Conversations” button finds them (search in questions and answers), reopens one to read or continue it, even from another worksheet, or deletes it; a worksheet reopens its last conversation, even after a restart
* Data sample for the AI, optional (Settings › AI: “Never”, “On request, each time” — the default —, or “Always”): the “Attach a data sample” checkbox of “Write with AI” and of the chat sends the first rows (3 to 20, adjustable) of the tables named by the request or related to them, 5 tables at most, so that the AI understands the values (codes, statuses, formats) and writes correct filters; values shortened, binaries left out, sensitive columns (passwords, tokens, secrets, IBAN, card numbers…) masked, and nothing is sent until the checkbox is ticked. On a managed machine, `DATANUKI_AI=nodata` forbids it (can be combined: `DATANUKI_AI=local,nodata`)
* Run on several databases (right-click on “Run”, or Home › Tools, without AI or a worksheet: the script is then written in the window): the same script on all the databases of a folder, of a tag or chosen one by one (“Pick” mode, search by name, folder, tag or server), four at a time, each in its own session; “Simulate” runs it in a rolled-back transaction (rows changed and result of a control SELECT, database by database, without changing anything), “Apply” commits each database only if all its statements succeed, after confirmation (production databases named); read-only databases or those without a password are left aside, report to copy. With the AI helpers, “Write with AI” › “For several databases”: the AI writes a script valid for all of them (“update the SMTP server URL in GlobalSetting”), without receiving their names or their data, then “Run on N databases…”
* Value autocompletion: in `WHERE Marque = '`, `<>`, `LIKE` or `IN ('…', '`, the column’s values read from the actual table (distinct, sorted, 100 at most, filtered by the typed beginning ignoring case and accents — “elo” finds “Élodie”, “dor” finds “Đorđević” —, reading abandoned after 3 s without blocking the worksheet); without a quote, Ctrl+Space inserts the whole value. “Suggest column values” setting
* Safeguards for sensitive connections (connection window): **environment** (development, test, production) and **read-only**. A production database carries the PROD badge on its tab and a red line under the worksheet’s bar, and its risky statements are shown and confirmed before being sent (UPDATE or DELETE without WHERE, TRUNCATE, DROP, ALTER, GRANT / REVOKE, commit of a manual transaction; a single confirmation for a script). In read-only mode, any change is refused (worksheets, grid, designers, import, recompilation), also by the database session on SQLite, PostgreSQL, MySQL and MariaDB; it can be lifted for 15 minutes from the worksheet, with a click on the padlock. A setting confirms risky statements on all connections
* SSH tunnel (connection window): a database reachable only from a jump server, reached through a port forwarding opened by Datanuki, with a password or a private key (OpenSSH or PEM, passphrase in the keyring); the SSH server’s key fingerprint is shown and approved on the first connection, and the connection is refused if it changes afterwards; a single tunnel shared by the worksheet, the tree and autocomplete, reopened on its own if it drops; PostgreSQL, SQL Server, Oracle, MySQL and MariaDB
* Command palette (Ctrl+Shift+P, ⌘⇧P on macOS, or the magnifying glass at the top right) and “Go to…” (Ctrl+P, ⌘P on macOS): actions of the active tab and general ones, panels, connections, open or saved worksheets, and tables, views, routines and packages of the connected tabs, found by fuzzy search (“oi” for order_items, accent-insensitive); Enter opens (a table’s designer, the code of a view or routine), Shift+Enter reads a table’s data; “>” for commands only; recent entries first
* Full export (“Export” button of the results, or “Export…” on a table or view in the tree): Excel, CSV, JSON, SQL (one INSERT statement per row, for the chosen table, literals and column names suited to the database) or Markdown; “All rows” runs the query again and writes the rows as they come, with no limit, without going through the grid and without keeping everything in memory (Excel in constant memory, up to 1,048,575 rows), with progress and a Stop button; CSV separator, header row and NULL value of your choice, last format remembered
* SQL Server / Azure SQL: Microsoft Entra ID authentication, chosen in a connection’s window — the machine’s Azure CLI session (“az login”, no password in Datanuki, like SSMS’s “Active Directory Default”) or a service principal (application ID, client secret in the keyring, tenant); `Authentication=Active Directory …` recognized in connection strings and taken over from imports (Azure Data Studio, JDBC URL); “Sign in to Azure” under the error when the session is missing, token requested again on every reconnection
* Object dependencies (“Dependencies…” in the tree) in a worksheet of the tab, like a table’s designer, instead of a window that blocked everything else: reopened at the next launch, reused for the same object, with “Refresh”, “Open code” and “Drop…” (dropping is still confirmed in a window)
* utPLSQL tests: “Prepare tests…” assistant (Tests panel) for a development database — utPLSQL downloaded (latest version, SHA-256 checksum verified) or taken from a .zip archive or a folder on the machine for a closed environment, installed by the official script in its own schema (UT3, without a DDL trigger, account locked afterwards), then a test schema dedicated to the application (APP_TESTS) with the grants and synonyms for its objects and its connection saved. Test packages live outside the application’s schema: a database without utPLSQL no longer receives invalid test objects that block a deployment. Administration account of your choice (or a new SYS connection checked before being saved), steps followed in the window and scripts in a tab’s console, without any password appearing in the console or the history

### 🐛 Fixes

* Closing the tab of an Oracle connection left idle for a long time (break, sleep, a firewall that silently drops connections) no longer freezes the application: disconnecting, which could wait for the network for several minutes, now happens in the background, as for any released connection; the log also no longer repeats a warning for each SQL Server connection encrypted without certificate verification (“Preferred” or “Required” SSL mode)
* Results grid: when moving down with the keyboard (arrows, Page Down), the chosen cell no longer goes under the formula row at the bottom of the grid; it stays visible, as when moving up under the column headers
* Files: for its window, Datanuki now only writes to the files you chose (Save as…, chosen folder, opened file), SQL scripts and SPOOL output (.txt, .csv, .log…); never to a file run at startup such as `login.sql`
* Files: for its window, Datanuki now only reads the files you chose (Open…, pickers, drag and drop), those it found or wrote, and SQL scripts; a recent file of another type, opened before this version, can be reopened once with “Open…”
* SQL Server (Azure in particular): opening the code of a procedure, function or view (double-click in the tree) no longer crashes the interface when its source has Windows line endings (the window then stayed empty at every launch, as the worksheet was reopened as is). More generally, a worksheet or tab that cannot be displayed says so, with “Try again” and “Close”, without emptying the whole window
* Connection import: the passwords found (SQL Developer, SQLcl archives, DBeaver, SSMS, MySQL Workbench, `.pgpass`) stay in the engine until they reach the system keyring; the import window now only sees tokens, forgotten when it closes (or after 30 minutes: the connection is then saved without its password, which is asked for when connecting)
* Grid: a short binary value (64 bytes at most: Oracle RAW, varbinary, bytea… such as a hash or a GUID in RAW(16)) is shown in hexadecimal, as in SQL Developer or SSMS (without `0x` on Oracle), instead of “Binary · 16 B”; kind and size remain in the tooltip, and longer contents keep showing their kind and size. “Copy value” (cell menu, copy shortcut) gives the displayed hexadecimal, and “Copy as INSERT” or as a list gives a binary literal accepted by the database (`HEXTORAW('…')` on Oracle, `0x…`, `X'…'`, `decode('…', 'hex')`) instead of a rejected “'0x…'” string
* utPLSQL tests: “utPLSQL not found” now says why — not installed in this database (with the account and container checked), or installed without the EXECUTE privilege for this account — and points out the UT_TEST, UT_TEST_IMPL… tables of SQL Developer’s unit test repository, another tool often mistaken for utPLSQL; an error during the check is shown as is instead of passing for a missing utPLSQL
* Connection window: the result of “Test” is shown just above the button, always visible without scrolling the window (it used to end up at the very bottom of the form, out of view on a small screen); a long error message scrolls within a bounded height, and the result closes with a click
* Oracle scripts (SQL*Plus): q'…' strings (`q'[it's]'`, `nq'{…}'`) no longer split a script into statements at the wrong place; the `$ …` and `! …` system commands are ignored instead of being sent to the database; COLUMN … NEW_VALUE sets its variable even when the query returns no rows; SPOOL to a relative path writes next to the called script when the worksheet has no file; in text output (SPOOL, PRINT), a multi-line value keeps its line breaks and SET LINESIZE also applies without column headings. The utPLSQL installation script (install_headless.sql) now runs as is

## 0.3.0 (2026-11-18)

### ✨ New features

* Computer prerequisites (Tools menu of the home page, Settings, or under the “Oracle client not found” error): Oracle Instant Client actually loaded, or the exact reason (library, libaio…), libaio and keyring on Linux, Azure CLI; instructions for the system, processor and distribution (deb or rpm packages, dmg on macOS, zip on Windows), with the links and commands to copy; new “Oracle Instant Client folder” setting (on Linux, the application restarts once at startup with this folder)
* Tabs: named and colored tab groups, collapsible (a tab’s menu, or dragged between two tabs of a group); mouse wheel on the bar to switch from one tab to another; list of open tabs when the bar is full
* Grid: editor suited to the column type — checkbox for booleans (a click ticks or unticks it), calendar for dates (with or without time), time, checked number
* Autocomplete: multi-word keywords suggested as one block (ORDER BY, GROUP BY, INNER JOIN, LEFT OUTER JOIN, IS NOT NULL, UNION ALL…, and those of each database: CONNECT BY, CROSS APPLY, ON CONFLICT…)
* Oracle: dictionary views (USER_TABLES, ALL_OBJECTS, DBA_USERS, V$SESSION…) and their columns suggested by autocomplete
* utPLSQL: installation found in its own schema (UT3 without public synonyms) and support for utPLSQL v2 (UT_… test packages with UT_SETUP / UT_TEARDOWN, run through utplsql.run, results read from the DBMS_OUTPUT output); utPLSQL 3.0, too old, reported as such
* “Reopen tab connections on startup” setting: when off, restored tabs stay disconnected until “Connect” or until a query is run
* Table designer always opened in a worksheet of the tab, like a query worksheet (tree, “New table…”, diagrams, “Go to definition”): no more modal window blocking the rest of the application; a table’s worksheet that is already open is reused
* Light display (Settings › Appearance › Accessibility): no blur, large shadows or animations, to stay smooth without a graphics card (virtual machine, server) or over Remote Desktop; “Automatic” (the default) turns it on when rendering is done in software or the session is remote, “On” and “Off” force it, the description says what was detected

### 🐛 Fixes

* Connection left open for a long time and then dropped (firewall, idle timeout, network; “DPI-1080 … ORA-03113” on Oracle): idle sessions are checked every 4 minutes and when you come back to the window, and reopened if needed, which also keeps them open; a statement that hits a dropped connection is rerun on its own on the reopened connection when it is safe to do so (a read, or a statement that had not reached the server; Oracle and SQL Server); the tab’s dot turns orange when the connection is dropped, instead of staying green
* Oracle: column default values shown again in the table designer, diagrams and schema comparison (they were always empty); neither the expression of a virtual column nor a `DEFAULT NULL` is taken as a default value
* MySQL: default values written as SQL (text in quotes, expression in parentheses), so the ALTER script of a modified column no longer breaks its default value; `ON UPDATE CURRENT_TIMESTAMP` read, kept by the script of a modified column (it disappeared silently) and set in one click in the table designer (button to the right of the default value of a TIMESTAMP or DATETIME column), taken into account by schema comparison; MariaDB: no more “NULL” shown as the default value of columns that have none
* SQL Server: default values shown without their parentheses (`0` instead of `((0))`)
* Entity Framework: a rejected EDMX (unreadable, not an EDMX v3 or incomplete) reported in the interface language, in English and Serbian too; EDMX, EF Core code and diagram calculations now come from the Bestiaire kit, shared with Baku, with no other change
* Security: a saved `.sql` file can no longer be redirected to another file by a symbolic link placed next to it (Git repository, team library); symbolic links ignored in the team library (reads outside the folder, endless reads)
* Security: “Copy as INSERT” and “Copy as list” escape values and column names according to the database (MySQL and MariaDB backslashes: a value can no longer close the string and add a statement)
* Security: malicious Office documents, e-mails and XML in a cell have no effect on responsiveness (linear XML reading, ZIP archive limited to 64 MB once uncompressed); a `tnsnames.ora` that includes itself in a loop is read only once; an environment file with an absurd iteration count is refused
* Security: a cell’s document opened from the user’s cache (no longer from a shared folder in `/tmp`), marked as coming from the Internet on Windows (Office Protected View); libraries updated (SQLite, Excel workbook reading, Tokio)

### ⚡ Performance

* Smooth typing in the SQL editor: a keystroke or a cursor move now redraws only the editor (previously the whole application: tree, panels, tab bar, other tabs); measured without a graphics card, with the CPU slowed down 4×: 80 → 32 ms per keystroke in light display (56 ms in full display, p95), dropped frames 25 → 1, and 96 → 64 ms with a large result displayed
* Results grid: moving the selection or scrolling only redraws the cells that change (arrows: 104 → 64 ms, p95)
* Settings open without stutter in light display (144 → 96 ms, dropped frames 10 → 1); returning to a tab without redrawing its panels (200 → 136 ms); workspace converted to JSON when it is saved, no longer on every keystroke (large scripts open)

## 0.2.0 (2026-11-02)

### ✨ New features

* Oracle: connection by **SID** or by **service name**, chosen in the connection window (a descriptor is built for a SID, since EZConnect only knows services); SID kept by imports (SQL Developer, Toad, JDBC URL `host:port:SID`, `tnsnames.ora`) instead of being taken as a service name, and a pasted `host:port:SID` string recognized
* Azure SQL: a connection refused by the Azure firewall (the machine’s IP address is not allowed) unblocked without leaving Datanuki — “Add an Azure firewall rule…” under the message or in “Check connections”, with the Azure CLI session (sign-in offered), server found in the subscriptions, rule for the machine’s address or a range, then new connection attempts while Azure applies it
* Import of Toad for Oracle connections (`Connections.xml` from the “User Files” folders): direct connections and connections through TNS aliases (resolved by the machine’s `tnsnames.ora`), role (SYSDBA…) and color; passwords entered once per account
* Connection import: missing passwords entered once per account (“APP_USER” for all its aliases…); SSMS and MySQL Workbench passwords taken over on Windows, and those of `.pgpass` for PostgreSQL; “Check connections” offers the entered password to the other connections of the same account that have none
* utPLSQL unit tests (Oracle): “Tests” panel with the schema’s suites (logical suites, packages, contexts, tests), run everything, a suite, a context or a single test (cancellable), results in the tree (passed, failed, error, disabled, duration), details of the chosen test (failed expectations, error stack, DBMS_OUTPUT output) and the test’s code opened on its procedure; a package’s tests launched from the tree or from its worksheet, “Re-run failures”, filter by tag (`--%tags`), JUnit XML export
* Worksheet: “1,000 rows” / “All rows” button in its bar, to read the whole result of a long query from its first run (kept with the worksheet)
* Splitting statements without `;`: a blank line, or a line that starts a new statement (SELECT, INSERT, UPDATE…), separates queries for running under the cursor and for the gutter, without ever cutting a statement in the middle (comma, AND, FROM, UNION, parentheses, INSERT … SELECT, CTE, PL/SQL blocks and procedures)
* Team library: snippets shared in a folder (the clone of a Git repository), one `.sql` file each with a small header, shown in the “Team” section of the panel and in autocomplete; created, edited and deleted from Datanuki (files to commit and push yourself), read again when you come back to the window; “Publish to the team library” and “Copy to my snippets”; or, alternatively, in a table of a shared database (saved connection, table created on demand, no Git, concurrent changes detected)
* Time travel (Oracle Flashback, SQL Server temporal tables, MariaDB system-versioned tables): a row’s history from a cell’s menu (successive versions, changed values highlighted), query read again at a past moment and compared with the current result (“Compare with the past…”)
* Oracle: TNS aliases supported — “TNS alias” mode of the connection window (aliases from the machine’s `tnsnames.ora`, `IFILE` includes included, read again at each connection), folder of the `tnsnames.ora` in the settings, conversion of an alias into a direct connection; import of a `tnsnames.ora` (one connection per alias, optional common account), aliases kept or converted into direct connections; Oracle descriptor pasted over several lines recognized

### 🐛 Fixes

* Dark themes: selected text clearly visible (window fields, grid, editor), lighter editor selection when it does not have the focus
* Time travel: a row’s history beyond 200 versions read in full (only the first page was)
* Settings: team library connections offered in the order and folders of the home page (like the comparison window)
* Autocomplete: after “alias.”, columns suggested again when the last column of the SELECT list precedes FROM (“ib.Date FROM table AS ib”: FROM was taken for an alias and the next alias ignored)
* Oracle: connection dropped after a long idle period (firewall, profile timeout) reopened before the next statement, with the lost transaction reported; closing the application, which was no longer possible (“DPI-1010: not connected” on commit as on rollback), and “Quit anyway” if a transaction cannot be settled

## 0.1.0 (2026-10-30)

### ✨ New features

* SQLite, PostgreSQL, SQL Server, Oracle (Instant Client loaded at run time), MySQL, MariaDB and DuckDB databases; read-only Salesforce (SOQL, Query Plan)
* connections organized in nested folders and tags, list view with statistics, File and Tools menus on the home page, list columns that can be adjusted and hidden, optional full-width home page, connection strings, passwords in the system keyring; import from SQL Developer, SQLcl, DBeaver, DataGrip, SSMS and other tools; connection checks, also from a connection’s window; encrypted sharing of a connection (password included if requested, expiry) as text or a QR code
* SQL editor: clause-aware autocomplete (columns, JOIN conditions, routines and packages, tables of other schemas read on demand, Oracle catalog read in batches and on a connection reserved for the editor), go to definition, formatting suited to the database, upper-case keywords, find and replace
* saved and pinned worksheets, `.sql` files (encoding preserved), automatic saving, “Files” tab for scripts without a connection
* Oracle scripts: SQL*Plus commands (PROMPT, DEFINE, VARIABLE, SPOOL, @file…), wrapped PL/SQL unwrapped, invalid objects listed with their errors and recompiled (one by one or all, in several passes), constants packages replaced at run time (marked one by one or recognized by a name pattern, `*CONSTANTS`); procedures and functions run from the tree, returned cursors (SYS_REFCURSOR) shown in the grid
* parameterized queries (`:name`, `@name`, `?`, `$1`), values read from a log, value chosen from the list of rows of a foreign or primary key; snippets with fields to fill in, organized in colored folders, drag and drop, sorted (folders first), with an icon, an emoji and a color of your choice
* results: all rows, CSV and Excel export, data editing, collapsible sections, footer formulas, conditional formatting, chart and map, comparison of two results; record linked by a foreign key, opened on demand from the cell; binary values (BLOB, RAW, bytea): kind and size in the grid, viewer (image with zoom and rotation, PDF drawn in the application, Word, Excel, PowerPoint — including .doc, .xls and .ppt — and OpenDocument read, .eml and .msg e-mails shown without scripts or external images, Markdown, ZIP archive, text, hexadecimal), direct saving from the cell under the name taken from a neighboring column, or opening with the system’s application; viewer and editor for long texts (CLOB, XML, JSON, Markdown with preview…) with highlighting and formatting; dates with a time zone (timestamptz, TIMESTAMP WITH TIME ZONE, datetimeoffset) shown in the machine’s local time
* estimated and actual execution plans, with explained points of attention
* transactions: automatic or manual commit, confirmation on closing; several worksheets of the same connection run at the same time (extra connection in auto-commit, and for reads in manual commit with no pending change; waiting reported), cancellation specific to each worksheet, elapsed time shown while running
* table and view design windows (columns shown first, indexes, keys and CHECK read in parallel; a table’s designer opened in a tab by “Go to definition” or “Open in a tab”), diagrams, Entity Framework 6 models (EDMX) and EF Core code
* database notification listener, on demand and on a separate connection: PostgreSQL LISTEN / NOTIFY; Oracle DBMS_ALERT alerts, DBMS_PIPE pipes, Advanced Queuing queues and CQN changes; SQL Server Service Broker queues; test sending or sending script in the worksheet
* schema and data comparison with a synchronization script; object dependencies (“Uses” and “Used by” read in parallel); active sessions and locks; CSV or Excel import into a table
* optional AI helpers, off by default (write, explain, optimize, comments, models), never sending database data
* Visual Studio-style dockable panels, windows that can be maximized and resized (size kept), encrypted export and import of the environment, window reopened at its size and position, single instance (a second launch brings back the open window)
* light, dark and high-contrast themes, interface in French, English and Serbian, built-in help (F1) with its release notes

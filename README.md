<p align="center">
  <img src="public/datanuki.svg" width="112" alt="Datanuki" />
</p>

<h1 align="center">Datanuki</h1>

<p align="center">
  A fast, elegant desktop database client — the heir to SQL Developer.<br />
  SQL Server · PostgreSQL · Oracle · MySQL · MariaDB · SQLite · DuckDB · Salesforce — Windows · macOS · Linux.
</p>

---

## Features

- **Multi-database**: SQL Server (named instances, Azure SQL with automatic reconnection
  after a gateway drop, Windows authentication),
  PostgreSQL (and Aurora, Supabase, Neon, TimescaleDB…), Oracle (Instant Client), MySQL and
  MariaDB (and Aurora MySQL, PlanetScale, TiDB…), SQLite (also encrypted by SQLCipher) and DuckDB (embedded, local files),
  and **read-only Salesforce** (SOQL queries through the REST API, OAuth authorization in the
  browser, see [docs/SALESFORCE.md](docs/SALESFORCE.md)), behind a single Rust engine.
- **New database**: a SQLite file (encrypted if needed), a DuckDB file, or a PostgreSQL, SQL
  Server, MySQL or MariaDB database on the server of a saved connection; its connection is
  saved and opened right away.
- **Connections** organized in **nested folders** (like SQL Developer or DataGrip:
  create, rename, collapse, drag and drop, "Move to…"), marked with **tags**
  (home page filter, all required; editable in place from the list or a connection's
  menu), color-coded (production in red), tested before
  saving; passwords in the **system keyring**. Home page as **tiles** or a sortable
  **list** with **statistics** kept on the machine (databases used, active or unused
  connections, statements run and failed, average duration, most used connection).
  Database picked from a **drop-down list**; address entered field by field or as a pasted
  **connection string** (URL, ADO.NET, JDBC, libpq key=value, Oracle
  `user@//host:port/service`, TNS descriptor or alias): database and fields recognized, then
  "Fill in the fields" or the string **kept as is** (advanced parameters included), its
  password removed and stored in the keyring. Oracle **TNS aliases**: picked from the
  machine's `tnsnames.ora` (folder chosen in the settings, `TNS_ADMIN`, `ORACLE_HOME`, Instant
  Client; `IFILE` includes followed), resolved by Datanuki at each connection (the Oracle client
  needs no `TNS_ADMIN`), or turned into a direct connection. Oracle database designated by its
  **service name** or its **SID** (chosen in the connection; kept by imports and pasted
  `host:port:SID` strings). Oracle: administrative connection (**SYSDBA**,
  SYSOPER, SYSBACKUP, SYSDG, SYSKM, SYSRAC, SYSASM) chosen in the connection, written in the
  user name as in SQL\*Plus ("sys as sysdba") or carried over on import (SQL Developer, DBeaver,
  DataGrip), and operating system authentication (`/ AS SYSDBA`, OPS$ accounts).
- **Connection checks** (home page, folder or connection menu): each one opened then
  closed, several at a time, to see which ones **respond** (time, server
  version), which ones **fail** (server unreachable, credentials rejected…) and which ones
  **lack a password** (not attempted, so as not to lock the account; entered in
  place, stored in the keyring then checked). Status badge on the tiles and in the list.
- **Connection import** from other tools (home page or "+" menu): SQL Developer, DBeaver,
  DataGrip and JetBrains IDEs, SSMS (registered servers), Azure Data Studio, the VS Code SQL
  Server extension, pgAdmin 4, MySQL Workbench and Toad for Oracle (`Connections.xml`: direct
  and TNS connections, role and color; its passwords, encrypted by Toad for the Windows
  profile, are typed per account). Files looked up in their usual locations (or
  picked by hand), connections reviewed before import: duplicates unchecked, folders
  and colors carried over, limitations flagged (SID, SSH tunnel, Azure authentication); SQL
  Developer TNS aliases resolved through the machine's `tnsnames.ora` (`TNS_ADMIN`, folder set in
  SQL Developer, `ORACLE_HOME`); a `tnsnames.ora` imported as one connection per alias (shared
  account optional), aliases kept or turned into direct connections; passwords saved by SQL Developer (machine key, or
  key chosen at export), DBeaver, SSMS and MySQL Workbench (DPAPI, Windows, same account) and
  the machine's `.pgpass` (PostgreSQL) carried over on request, stored in the keyring; missing
  passwords typed **once per account** for all its connections (also afterwards, from "Check
  connections"); encrypted
  SQLcl and SQL Developer archives (`CONNMGR EXPORT`, `.backup`) opened with their key,
  folders, roles (SYSDBA…) and passwords included.
- **Azure SQL firewall**: a connection refused because the computer's IP address is not
  allowed shows "Add an Azure firewall rule…" (also in "Check connections"). Datanuki uses the
  **Azure CLI** session (`az login` offered when needed), finds the server in the account's
  subscriptions (Azure Resource Graph), creates the rule (the address or a range, named like
  SSMS does) and retries the connection while Azure applies it. The token stays in the engine.
- **Sharing connections** with a colleague (connection menu › "Share…", or several at once from
  the home page selection or a folder's menu): the
  configuration, and the keyring password if requested, encrypted with a suggested passphrase
  (AES-256-GCM, PBKDF2-SHA256 key with 600,000 iterations; valid for an hour, a
  day, a week or with no limit, also encrypted), as a compact text to copy
  (`DNK1.…`, `DNK2.…` for several connections), a file, or a **QR code** displayed or saved as PNG
  when the share is short enough (a few connections); the passphrase is sent through another channel.
  Received through "Import a share…" ("+" menu, home page): pasted text, file, photo or
  screenshot of the QR code read in the app; connections shown before import (choose and rename
  them), never displaying the passwords, which go to the keyring. A connection already on the
  computer is updated rather than duplicated (what changes is shown; name, folder, tags, color and
  protections stay), or added as a new one.
- **Team connections**: a collection of connections in a shared folder (clone of a Git repository,
  network share, synchronized folder), one encrypted file each (`datanuki-connections/`, AES-256-GCM,
  key wrapped by the team's passphrase, kept in the keyring): names, servers and accounts are
  unreadable without it. Connections published from their menu, a folder's menu or the selection
  (passwords on request only, never an SSH tunnel's secret); what is new, updated or changed here is
  listed by state, and applied only when chosen. Passphrase change re-encrypting everything,
  concurrent publications detected, no Git embedded.
- **Displayed schemas** per connection (tree, schema pickers, comparison): the
  account's schema (one account, one schema in Oracle) and chosen schemas; "Show only
  this schema" or "Hide this schema" from the tree, the others remain usable
  in queries. By default, only the current schema is shown in Oracle or when the
  connection sets a schema; "Show all schemas" is remembered for the connection.
  Only schemas the account can access are listed (Oracle: a visible
  object; PostgreSQL: usage privilege). **Current schema** chosen in the connection (list
  read from the server) for an application account whose objects live in another schema:
  Oracle's `CURRENT_SCHEMA`, PostgreSQL's `search_path`, the tab's schema in SQL Server.
- **Session tabs** remembered automatically, each with its **SQL worksheets** (text,
  cursor), kept by the engine (`workspace.json`, free of the WebView's size limit):
  you pick up your work at the next launch. **Autosave** of saved worksheets
  and, optionally, of .sql files after a pause in typing (Settings ›
  Editor). The "+" button opens the home page, a
  new connection, a .sql file, or a recent connection, worksheet or file.
- **Saved worksheets** (Ctrl+S, Ctrl+Shift+S) attached to their connection:
  "Worksheets" list in the sidebar, reopened in a tab on the right database, unsaved
  changes flagged.
- **.sql and PL/SQL files** (.pks, .pkb…): opened (Ctrl+O, ⌘O on macOS, or
  drag and drop onto the window) **without a connection**, in the "Files" tab, with
  their dialect's highlighting (standard SQL, PL/SQL, T-SQL, PostgreSQL, MySQL, SQLite, SOQL),
  guessed on opening and editable; "Attach to a connection…" when you want to run it.
  Saved in their **original encoding** (UTF-8 with or without BOM, UTF-16 of SSMS
  scripts, Windows-1252), reloaded when another application changes them, recent files.
- **Object tree**, colored and virtualized: schemas, tables, views, materialized views, columns
  (icon by type, primary key), indexes, foreign keys, constraints, triggers,
  functions, procedures, packages, sequences, types, synonyms, MySQL events, Oracle scheduled jobs; status of each
  object (compilation errors, invalid, disabled, unusable, not validated, stale, running, failed)
  with a filter by status and bulk actions on the objects shown (recompile, enable, validate,
  rebuild, refresh); refreshed by itself after DDL run in a worksheet; source code or definition in a double-click. Catalog read on separate
  connections: categories loaded in parallel, without waiting for a running query.
- **Data import** (table menu: "Import data…"): CSV file
  (separator and encoding detected) or Excel / OpenDocument workbook (sheet of your choice),
  preview, columns matched by name (fix as needed), French-style numbers
  (`1 234,5`), day-first or month-first dates, empty cells as NULL, table emptied first if
  wanted; batched inserts in the engine, with progress and cancellation, **all or
  nothing** (failing row reported).
- **Copy to another connection** (menu of a table or of the Tables folder, button of a result): tables
  or a result written to another saved database, even of another type; tables created (types
  translated, primary key, indexes, foreign keys between the copied tables) or rows added to an
  existing table, columns matched by name; rows streamed by the engine, with progress and
  cancellation, **all or nothing** per table.
- **Extract related rows** (menu of a table, or of the selected rows of a result): a few rows and
  everything their foreign keys lead to, both ways, to a SQL script or another connection; personal
  data replaced with plausible made-up values, with no way back to the real ones.
- **Object dependencies** (object menu: "Dependencies…"): mini-diagram centered on
  the object — on the left what it uses, on the right what uses it (foreign keys, code of
  views and routines, triggers, default values) — a click recenters on another object;
  read from the catalog (PostgreSQL `pg_depend`, SQL Server, Oracle `ALL_DEPENDENCIES`) or
  found in the code's text (SQLite, DuckDB, MySQL, MariaDB). **Drop** ("Drop…")
  with what it affects: other tables' keys dropped first, objects that will become
  invalid, optional PostgreSQL CASCADE, script shown; same warnings when
  dropping tables from a diagram.
- **Bookmarks and pinned worksheets**: bookmarked objects (object menu) kept at the top of
  the tree, across all schemas; saved worksheets **pinned** (at the top of the
  list and on the connection's card, reopened in one click) and organized in nested
  **folders** ("Reports/Monthly"); a worksheet or a whole folder saved as `.sql`
  files, to version or share.
- **Compare two results** ("Compare" button on a result): keep a result (A),
  then compare it with another (B) — the same query after a change, or another database;
  columns matched by name, rows by the chosen key (or whole rows), changed
  rows (cells highlighted), removed and added; the kept result survives
  re-running its query.
- **Time travel** with what each database keeps natively (Oracle Flashback Query, SQL Server
  temporal tables, MariaDB system-versioned tables): "Row history" in a cell's menu (successive
  versions, changed values highlighted, Oracle operation), and "Compare with the past…" (the
  query read again 15 min, 1 h… ago or at a chosen date, compared with the current result).
- **utPLSQL unit tests** (Oracle, "Tests" panel): the utPLSQL v3 suites of the current
  schema as a tree (logical suites, test packages, contexts, tests); run everything, a suite,
  a context or a single test (in an autonomous transaction rolled back by utPLSQL, cancellable);
  passed / failed / errored / disabled with durations, failed expectations, ORA error stack
  and DBMS_OUTPUT of the chosen test; double-click opens the package at the test's procedure;
  a package's tests run from the object tree or its worksheet, "Re-run failures", tag filter
  (`--%tags`), JUnit XML export.
  Results read from `ut_realtime_reporter` (one XML document per event), never from text.
- **Result chart and map** (grid / chart / map, at the top of the result):
  line, bar, pie or scatter, axes guessed (dates on X, numbers on Y) and
  editable, tooltips on hover; **geodata map** (latitude /
  longitude columns, WKT, GeoJSON or PostGIS WKB geometries) on an embedded base map
  (Natural Earth), with no network request, or optionally (off by default) on
  OpenStreetMap tiles; views loaded on demand.
- **Transfer to another machine** (Settings › Transfer): connections, saved
  worksheets, snippets, diagrams, AI assistant history and UI settings
  in a password-encrypted `.datanuki` file (AES-256-GCM, PBKDF2-SHA256 key with
  600,000 iterations); connection passwords and AI keys only if requested, put back in the
  keyring on import; content shown before importing (additions, or replacements with the
  same identifier).
- **Snippets** (panel next to the worksheets): editable template queries, organized in
  folders, offered to all databases, to those of one type (all Oracle connections…)
  or to a single connection; inserted with a click or through autocompletion, with
  `${name}` fields to fill in (Tab moves to the next one, fields with the same name change together);
  created from the selection, a few examples on first launch; **tree managed
  from the panel** (right-click anywhere: new folder, subfolder, snippet here,
  rename, move, color a folder, delete); **drag and drop** of a snippet or a
  folder onto another folder, or out of any folder; a snippet's window suggests the tables,
  columns and routines of the tab's current schema. **Team library**: a folder of shared
  snippets (usually the clone of a Git repository), one `.sql` file each with a small comment
  header, shown in the panel's "Team" section and in autocompletion; edited from Datanuki
  (the files are written, committing and pushing stays with you, no Git embedded), read again
  when coming back to the window; personal snippets published to it, team ones copied to yours.
  Or, as an alternative source, a **table of a shared database** (saved connection, table
  `DATANUKI_SNIPPETS` created on request; no Git, changes visible at once, concurrent edits
  detected).
- **Column filters, layout and record view** of a result: a funnel in each header
  (condition or ticked values, on the rows read, without running the query again); columns
  moved by dragging their header, widths and order remembered per query; a record view (one
  row, its fields one below the other) for very wide tables.
- **Sections in results** (column header menu: "Group by…", then
  "Also group by…" for nested levels), without touching the query: rows
  gathered by value under a collapsible band (column, value, row count),
  grouped columns recalled above the grid (remove, collapse all, expand all);
  sorting, search and data editing keep working.
- **Conditional formatting** (column header menu): cell or row
  colored by value (equal, greater than, between, contains, NULL…, optional bold), data
  bars and color scales for numbers; rules by column name, for one
  connection or all, in the theme's colors.
- **Grid footer formulas**, as in Excel: count, distinct, sum, average, minimum,
  maximum per column (click the column's footer), over the displayed rows, with their
  subtotal in each section's band.
- **Database activity** (button next to the bell): server sessions of an open
  connection (user, machine, program, running query, duration, wait), **blocked
  and blocking sessions** highlighted, refreshed every 5 s; query cancelled or
  session ended in one click (after confirmation), query copied into a worksheet. PostgreSQL
  (`pg_stat_activity`), SQL Server (`sys.dm_exec_sessions`, VIEW SERVER STATE permission), Oracle
  (`v$session`, SELECT_CATALOG_ROLE or equivalent), MySQL and MariaDB (process
  list, InnoDB lock waits through `sys`).
- **Design windows**: creating and editing **tables** (columns, suggested
  types, NULL, primary key, **auto-increment**, default values, **indexes**, **foreign keys** with their
  ON DELETE / ON UPDATE actions, **CHECK constraints**, table and column
  **comments**) and **views** (with their comment), with the SQL script generated
  in the database's dialect, run or copied into the worksheet; **running functions and
  procedures** with their parameters entered (input, output), passed by name when the
  database allows it (Oracle's and PostgreSQL's `name => value`, SQL Server's `@name = value`),
  also in the demo databases (emulated routines). **Comments** (COMMENT ON
  in Oracle, PostgreSQL and DuckDB, SQL Server's `MS_Description`, COMMENT in MySQL and
  MariaDB; not in SQLite) also appear as tooltips in the tree and the
  diagrams, and describe the database to the AI helpers without showing any of its data.
- **Diagrams** of tables, views and relationships (foreign keys as crow's feet): created
  from a schema or a selection, tables moved around, zoom, automatic layout;
  saved and listed in the sidebar. Tables and views **dragged from
  the tree**. **Relationships drawn with the mouse**: a column's dot dragged onto a
  column of another table (or onto its header, for its primary key) opens the
  table's window on the new foreign key. **Dropping** a relationship (click its link, then
  menu or Delete key) or a table (menu, or Shift+Delete), script shown before running;
  a table can also just be removed from the diagram (Delete). **Multiple selection** (Ctrl
  or Shift + click, frame drawn with Shift, select all): tables moved, removed or
  dropped together, or **aligned** (edges, centers, even distribution). **Undo /
  redo** diagram changes (tables added, removed, moved, aligned,
  automatic layout). Diagram **created from an existing EDMX**
  ("Diagram from an EDMX…" button in the diagram list, or a schema's menu;
  Visual Studio designer positions), to complete before updating the EDMX:
  shown at once from the file (the model's columns and relationships), then **checked against the
  database** with one query per schema (tables and columns missing from the database, or from the EDMX,
  flagged). Fast even with hundreds of tables.
  **Export as PNG or SVG** (vector), in the theme's colors, or as a **SQL creation
  script** (tables, constraints, indexes, auto-increment columns, foreign keys, views;
  in a worksheet or a .sql file), in the database's dialect.
- **Entity Framework 6**: generating an **EDMX** model (Database First) from a
  diagram or a schema — tables, views, **functions and procedures** (context methods and
  complex types for their results), picked in separate tabs —, with Visual Studio's **T4
  templates** that generate its classes and context; attaching an existing EDMX
  and **updating it from the database** with the list of changes, keeping the renames
  made in Visual Studio. Designer **sub-diagrams** (in the EDMX or its
  `.edmx.diagram` file): on import, one of them or one diagram per sub-diagram; on
  update, the designer diagram mirroring the Datanuki diagram, existing or **created**.
  Diagrams of the same EDMX form a **group** in the diagram list; after
  each update (or when reopening the EDMX, or through "Update from the EDMX"), **all of them**
  are checked and follow their designer diagram (tables added or removed, new
  designer diagrams picked up).
  The generated EDMX files are validated by Entity Framework 6 itself (`tools/edmx-check` of the
  Bestiaire kit).
- **EF Core**: C# code like `dotnet ef dbcontext scaffold` — one class per table or view
  (keyless views), the context in Fluent API (keys, columns, relationships), and functions and
  procedures as context methods (`Database.SqlQuery`, EF Core 8) with their result
  class. Code compiled and run on SQL Server, PostgreSQL and MySQL by
  `tools/efcore-check` (Bestiaire kit).
- **Schema comparison** (dedicated tab: "Compare schemas…" button on the home page, "+" menu, or
  a schema's menu): two connections and two schemas, even from different databases, read **in
  parallel and in a few queries** (indexes, keys and constraints of a whole schema at once).
  **Structure** differences (columns A | B, types, NULL, default values, indexes —
  renamed ones included —, foreign keys, CHECK, comments), **definitions** of views,
  routines, packages and triggers **side by side**, and **data**: rows **streamed**
  from both sides and matched by key (identical, changed with the differing cells,
  present on one side only). **Synchronization script** that brings B in line with A
  (structure: minimal ALTER TABLE, CREATE OR ALTER / OR REPLACE; data: INSERT, UPDATE,
  DELETE), to review in a worksheet of B before running it. Options: name case,
  whitespace, comments, column order; swapping A and B without rereading.
- **SQL editor** (CodeMirror 6): highlighting by dialect, **autocompletion** of the
  current schema's tables and columns (Tab or Enter to accept) **by clause**: columns of
  the updated table after `UPDATE t SET`, of the statement's tables after `SELECT`,
  `WHERE`, `ON`, `ORDER BY`, of the target table in `INSERT INTO t (…)`, tables after `FROM`,
  `JOIN`, `UPDATE`, `INTO`; **`ON` conditions suggested after a `JOIN`** from the foreign
  keys (`ON o.client_id = c.id`); **functions, procedures and packages** of the current
  schema, and after `package.` its functions, procedures and constants (Oracle, wrapped
  packages included), inserted with their parameters as fields to fill in (Tab);
  **upper-case keywords** while typing; **formatting** of the selection, the
  statement or the script according to the database (Ctrl+Shift+F, toolbar button);
  **go to definition** of an object (Ctrl+click on its underlined name, or Alt+F12, ⌘B on
  macOS); **wrapped PL/SQL code** (Oracle 10g and later) unwrapped into a new
  worksheet; **constants packages** (Oracle, right-click a package › "Constants
  package"): their constants, read from the specification (unwrapped if it is
  wrapped), replace `PKG.CONSTANT` with its value in queries and DML before
  running (`WHERE CaseTypeKey = CPAMemotechConstants.CASETYPE_PATENT` → `= 1`, values
  echoed in the console), PL/SQL blocks and DDL being left as is; the statement under the cursor, the one Ctrl+Enter will run, **framed**
  (thick left border, light background), and optionally all delimited statements; **object names in
  color** as an option (Settings › Editor): tables, views, packages… in the color of their type in
  the object tree, with or without its icon.
- Optional **AI helpers** (off by default, Settings › AI): **write a query**
  from a request (Ctrl+K), **explain** an error, a query or an execution plan,
  **help optimize** a query, backed by its plan (indexes, rewrite); for Entity
  Framework and diagrams, **pick the tables** from a description, **review an
  EDMX model**, **improve it** (suggested renames, approved or rejected one by one) and
  **explain the changes** of an update; **document a database** (table and column
  comments suggested, reviewed and approved one by one); **model a database**: build a schema
  from a description or change an existing one, each change ticked or left out, with the
  resulting diagram and the script written by Datanuki, applied once confirmed; **answers kept per
  connection** (daily history in the AI assistant panel, reread without asking again). Claude, GitHub
  Copilot, Gemini, ChatGPT, a **local model** (LM Studio, Ollama…) or an
  **OpenAI-compatible** endpoint (Azure OpenAI, Mistral, OpenRouter…); keys in the system
  keyring; schema structure (tables, columns, keys, indexes, comments) **indexed in
  the background** as soon as you connect; only the structure is sent, **never the data** (see
  [docs/AI.md](docs/AI.md)).
- **Dockable panels**, Visual Studio style: database objects, worksheets, diagrams,
  snippets, results, console, plan, history, parameters, in four zones (left,
  right, below the editor, and at the very bottom across the full width), each in one or more tab groups (stacked on the sides, side
  by side at the bottom: for example snippets at the top right and parameters below);
  dragging a panel's tab shows guides (edges, compass, and in the center of each
  group: its tabs or a new group beside it) to dock it elsewhere, a handle between two
  groups to share the space, right-click to dock it, open it beside, close it or
  collapse its zone; the
  "Panels" toolbar button, shortcuts Ctrl+Alt+L (objects), Ctrl+Alt+R (results),
  Ctrl+Alt+O (console); ⌘⌃L, ⌘⌃R, ⌘⌃O on macOS; layout remembered.
- **Execution**: statement under the cursor (Ctrl+Enter; `;` optional: a blank line or a line
  starting a new statement separates them, never in the middle of one), selection only, full
  script (F5) with console
  (rows read or changed, durations, NOTICE / DBMS_OUTPUT, errors), cancellation (Ctrl+.,
  on all databases),
  history per connection; Oracle scripts with their **SQL\*Plus commands** (PROMPT shown,
  EXEC, **called scripts** `@file`, `@@file` and `START` read and run in sequence,
  with their arguments, **substitution variables** `&name`, `&&name` and `&1` (DEFINE,
  UNDEFINE, ACCEPT, SET DEFINE; value prompted for when not defined), **bind
  variables** (VARIABLE, `:name` in queries and blocks, PRINT, REFCURSOR shown in
  the grid), **SHOW ERRORS** (compilation errors of the last created object or of a named
  object), **SPOOL** (output and results copied into a text file) formatted by
  **COLUMN** (HEADING, FORMAT, NOPRINT, NULL, NEW_VALUE) and **SET** LINESIZE, PAGESIZE,
  HEADING, FEEDBACK, NULL, COLSEP, **SET AUTOCOMMIT** (the tab's Auto / Manual mode), **SHOW USER**, **SHOW ALL** and
  SHOW of a setting,
  `WHENEVER SQLERROR`, EXIT; SET, SPOOL… ignored) and **compilation errors** of
  procedures, functions and packages shown (line/column); all the **result sets** of a batch or a procedure
  (SQL Server, MySQL, MariaDB), each in its own tab.
- **Parameterized queries** (query taken from a log, without its values): `:name`,
  `:1`, `@name`, `?` and `$1` markers detected at run time, values asked once (text, number,
  date, NULL or SQL expression) then kept with the worksheet; "Parameters" panel to
  view and change them; values **read from a pasted log excerpt** (EF Core, EF6,
  Hibernate, Spring, PostgreSQL). The executed query contains the values (history,
  console).
- **Transactions**: **Commit** (F11) and **Rollback** (F12) in the
  toolbar, as in SQL Developer; **automatic** or **manual** commit per tab ("Auto /
  Manual" button, default value in the settings); badge while
  changes are uncommitted, and a choice asked before closing the tab,
  disconnecting, deleting the connection, switching back to auto-commit or **quitting
  the application** (window button, ⌘Q or Dock on macOS; all affected sessions
  committed or rolled back together).
- **Notification center** (bell in the tab bar): history of errors
  (statements, connections, files) and completed operations, filterable, copyable details,
  click to go back to the related worksheet or connection, kept from one launch to the next;
  **log files** (`datanuki.log`, without passwords) openable from the panel or
  the settings.
- **Editing data in the grid** (result of a single table that includes its primary
  key): double-click, F2 or typing directly in a cell, Delete for NULL, rows
  added, duplicated or deleted from the menu; pending changes colored, script
  shown before "Apply", applied in one go (nothing if a statement fails;
  in manual commit, inside the tab's transaction), then the query reread.
- **Linked record** (foreign key): in a result, the columns that carry a foreign
  key of a table in the query (joins included) are marked in the header; the
  cell's button (on hover) or its menu opens the **referenced record's card**,
  read only at that moment (one query on the target table's key, without weighing down the original
  query), then its own foreign keys step by step (breadcrumb, back);
  "Open in a sheet" brings over the query.
- **Built-in help** (F1, ⌘⇧? on macOS; "?" button in the tab bar): searchable
  topics (connections, editor, results, parameters, constants packages, SQL\*Plus,
  plans…), system shortcuts, **release notes** (shown after an update) and
  a guided tour on first launch.
- **Results** in a virtualized grid: sorting, resizable columns, copy (value,
  row, column, all, as INSERT), **Excel (.xlsx) and CSV export**. One **tab per
  result**: those of previous runs stay open (20 at most), re-running the same
  query updates its tab; closed with ×, middle click or menu. Results limited by
  the settings: **"All rows"** reruns the query without a limit (also
  Ctrl+Alt+Enter, or right-click on "Run"), and export offers all rows; the worksheet bar's
  **"1,000 rows" / "All rows"** switch fetches everything on every run of that worksheet
  (kept with it), for a long query you do not want to run twice.
- **Search** in the worksheet (Ctrl+F, replace Ctrl+H: case, whole word, regular
  expression) and in results (Ctrl+F in the grid or header button: cells
  highlighted, visited one by one, case and accents ignored or not, one column or all,
  matching rows only).
- **Execution plans** (F10) and **actual plans** (F6, query run then rolled back): tree of
  operations with costs, estimated and actual rows, times, and explained **points of attention**
  (full scans, hot spots, wrong estimates, spills to disk), as a table or as a **graph** whose
  links follow the number of rows; **statistics** of the run (logical and physical reads, redo /
  WAL, memory, CPU, reads per table); for Salesforce, the _Query Plan_ (candidate plans, chosen plan, non-selective queries).
- **Themes** Datanuki (the icon's blue accent), Darcula, One Dark, Nord, Solarized, GitHub,
  IntelliJ, and **Seasons**, whose colors follow the occasion of the day (Christmas, New Year,
  Easter, otherwise the season) with a discreet animated sky; the logo wears the occasion's
  accessory all year round; accent, density, code font; animations (can be turned off). **Accessibility**:
  light and dark **high-contrast** themes (automatic when the system asks for it, Windows
  high-contrast mode included), stronger focus. **Touch display** on a tablet or a touch screen
  (larger targets, long press for the right-click menus, side panels as drawers in portrait, SQL
  keys above the on-screen keyboard). Interface in **French, English and
  Serbian**.

## Installation

Installers for each version on the
[Releases](https://github.com/MrBiggleux/datanuki/releases) page (and on the Bestiaire site).
Releases 0.2.0 to 0.8.0 ship Windows installers only (Linux packages exist for 0.1.0); from
0.8.1, every version ships Windows, Linux and macOS installers:

| System                | File                                                 | Installation                                         |
| --------------------- | ---------------------------------------------------- | ---------------------------------------------------- |
| Windows 10 / 11 (x64) | `Datanuki_x.y.z_x64-setup.exe` or `.msi`             | Double-click                                         |
| Debian, Ubuntu…       | `Datanuki_x.y.z_amd64.deb`                           | `sudo apt install ./Datanuki_x.y.z_amd64.deb`        |
| Fedora, openSUSE…     | `Datanuki-x.y.z-1.x86_64.rpm`                        | `sudo dnf install ./Datanuki-x.y.z-1.x86_64.rpm`     |
| Any distribution      | `Datanuki_x.y.z_amd64.AppImage`                      | `chmod +x Datanuki_x.y.z_amd64.AppImage` then run it |
| Linux ARM64           | `…_arm64.deb`, `….aarch64.rpm`, `…_aarch64.AppImage` | From 0.8.2; same commands                            |
| macOS (Apple Silicon) | `Datanuki_x.y.z_aarch64.dmg`                         | Open it, drag Datanuki into Applications (see below) |

On macOS: the application is signed and notarized by Apple; macOS only asks for the usual
confirmation of a downloaded application. Intel Macs: build from source
(`npm run app:build`, see "Development").

**Updates**: from 0.8.1, Datanuki looks for a new release at startup and then every six hours
(Settings › About; `DATANUKI_UPDATES=off` turns it off for a whole computer), shows its notes,
downloads it, checks its signature and installs it on restart — Windows (NSIS or MSI), macOS,
Linux AppImage, `.deb` and `.rpm` (the last two ask for the administrator password). Versions up
to 0.8.0 have no updater: install 0.8.1 once by hand.

On Linux:

- **Passwords**: kept in the desktop keyring (Secret Service: GNOME Keyring,
  KWallet…), which must be installed and unlocked.
- **Oracle**: 64-bit Oracle Instant Client (Basic or Basic Light) and its `libaio` dependency
  (`libaio1`, or `libaio1t64` since Ubuntu 24.04); client folder added to the loader
  (`echo /opt/oracle/instantclient_23_5 | sudo tee /etc/ld.so.conf.d/oracle.conf && sudo ldconfig`)
  or to `LD_LIBRARY_PATH`.
- Supported distributions: those whose glibc is at least Ubuntu 22.04's
  (Debian 12, Ubuntu 22.04 and later, Fedora 36 and later…).

## Screenshots

| Connections                                     | Results (Oracle)                                     |
| ----------------------------------------------- | ---------------------------------------------------- |
| ![Connections](docs/screenshots/01-accueil.png) | ![Results](docs/screenshots/02-oracle-resultats.png) |

| Connections as a list, with statistics         |
| ---------------------------------------------- |
| ![List](docs/screenshots/31-accueil-liste.png) |

| Analyzed actual plan (SQL Server)               | Script and console (PostgreSQL)                      |
| ----------------------------------------------- | ---------------------------------------------------- |
| ![Plan](docs/screenshots/03-sqlserver-plan.png) | ![Console](docs/screenshots/04-postgres-console.png) |

| Execution plan as a graph                     |
| --------------------------------------------- |
| ![Graph](docs/screenshots/35-plan-graphe.png) |

| File dropped onto the window                       | PL/SQL package opened without a connection   |
| -------------------------------------------------- | -------------------------------------------- |
| ![Drop](docs/screenshots/11-fichier-sql-depot.png) | ![File](docs/screenshots/12-fichier-sql.png) |

| MySQL                                             | DuckDB: actual plan                            |
| ------------------------------------------------- | ---------------------------------------------- |
| ![MySQL](docs/screenshots/13-mysql-resultats.png) | ![DuckDB](docs/screenshots/14-duckdb-plan.png) |

| Editing a table                                    | Running a function                                      |
| -------------------------------------------------- | ------------------------------------------------------- |
| ![Table](docs/screenshots/15-conception-table.png) | ![Function](docs/screenshots/16-execution-fonction.png) |

| Foreign keys of a table                                             |
| ------------------------------------------------------------------- |
| ![Foreign keys](docs/screenshots/19-conception-cles-etrangeres.png) |

| Schema diagram                                | Entity Framework model (EDMX)                     |
| --------------------------------------------- | ------------------------------------------------- |
| ![Diagram](docs/screenshots/17-diagramme.png) | ![EDMX](docs/screenshots/18-entity-framework.png) |

| Diagram exported as PNG                                        |
| -------------------------------------------------------------- |
| ![Exported diagram](docs/screenshots/20-diagramme-exporte.png) |

| EF Core code                                | Table dragged onto the diagram                            |
| ------------------------------------------- | --------------------------------------------------------- |
| ![EF Core](docs/screenshots/21-ef-core.png) | ![Drag and drop](docs/screenshots/22-glisser-deposer.png) |

| Relationship drawn in the diagram                              | Suggested foreign key                                          |
| -------------------------------------------------------------- | -------------------------------------------------------------- |
| ![New relationship](docs/screenshots/23-nouvelle-relation.png) | ![Foreign key](docs/screenshots/24-relation-cle-etrangere.png) |

| Schema comparison: definitions side by side                     | Data comparison                                      |
| --------------------------------------------------------------- | ---------------------------------------------------- |
| ![Definitions](docs/screenshots/28-comparaison-definitions.png) | ![Data](docs/screenshots/29-comparaison-donnees.png) |

| Synchronization script                                    |
| --------------------------------------------------------- |
| ![Script](docs/screenshots/30-script-synchronisation.png) |

| Relationship menu                                      | Table dropped from the diagram                           |
| ------------------------------------------------------ | -------------------------------------------------------- |
| ![Relationship](docs/screenshots/25-relation-menu.png) | ![Drop a table](docs/screenshots/26-supprimer-table.png) |

| Multiple selection (frame)                                        |
| ----------------------------------------------------------------- |
| ![Multiple selection](docs/screenshots/27-selection-multiple.png) |

| “Seasons” theme at Christmas (dark)                       | “Seasons” theme in spring (light)                          |
| --------------------------------------------------------- | ---------------------------------------------------------- |
| ![Christmas](docs/screenshots/32-saisons-noel-sombre.png) | ![Spring](docs/screenshots/33-saisons-printemps-clair.png) |

| Settings › Appearance › Seasons and holidays                  |
| ------------------------------------------------------------- |
| ![Seasons settings](docs/screenshots/34-saisons-reglages.png) |

Desktop application on a real PostgreSQL 16 server:
![Application](docs/screenshots/07-application-postgres-reel.png)

## Development

Prerequisites: Node.js 22, stable Rust; on Linux, Tauri's dependencies
(`libwebkit2gtk-4.1-dev librsvg2-dev libdbus-1-dev`); on Windows and Linux, Perl to build OpenSSL,
used by SQLCipher (Windows: `winget install StrawberryPerl.StrawberryPerl`; the Perl of Git for
Windows is not enough). For Oracle: 64-bit Oracle Instant Client.

```sh
npm install
npm run dev        # UI only, in the browser, with demo databases
npm run app        # desktop application (real Rust engine)
npm run app:build  # installers
npm run screenshots # screenshots (with `npm run dev` running; CHROMIUM_PATH for an existing Chromium)
```

Checks (tests against real servers, optional here and always run by CI when the engine changes:
`DATANUKI_TEST_PG=host:port:database:user:password`,
`DATANUKI_TEST_MYSQL=host:port:user:password` (MySQL or MariaDB),
`DATANUKI_TEST_SQLSERVER=host:port:user:password` and
`DATANUKI_TEST_ORACLE=host:port:user:password:SID:service`):

```sh
npm run format:check && npm run lint && npm run typecheck && npm test
cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
```

### Conventions

- Documentation, issues, commit messages and pull requests in English; PR titles and commits
  follow [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`…).
- UI texts: French is the reference (typed), English and Serbian (Latin) translations are
  required (`src/i18n/locales/`), as is the built-in help (`src/help/`).
- `CHANGELOG.md` in English: release notes of GitHub and of the Bestiaire site; the
  application shows them in the user's language, translated in `src/help/changelog/fr.md` and
  `sr.md` (same versions, sections and items, checked by `src/lib/releaseNotes.test.ts`).
- Code comments are mostly in French for now: follow the language of the file you edit.
- More details for contributors (and AI agents): [CLAUDE.md](CLAUDE.md).

### Releasing a version (GitHub Actions)

1. Same version in `package.json`, `src-tauri/Cargo.toml` and
   `crates/datanuki-core/Cargo.toml`, and its dated section in `CHANGELOG.md`
   (`## x.y.z (YYYY-MM-DD)`), translated in `src/help/changelog/fr.md` and `sr.md`: these
   are the notes of the release and of the help.
2. Tag the version on `main` and push it: `git tag v0.1.0 && git push origin v0.1.0`.
3. The **Release** workflow checks that the tag carries the version in `package.json`, builds
   the **Windows** (NSIS, MSI), **Linux** (AppImage, deb, rpm) and **macOS** (Apple Silicon,
   dmg; see [docs/MACOS_SIGNING.md](docs/MACOS_SIGNING.md)) installers, attaches them to a draft release, then publishes it
   once they have all succeeded. With the `TAURI_SIGNING_PRIVATE_KEY` and
   `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` secrets, each installer is signed and `latest.json`
   is attached: installed copies update themselves from the latest published release
   (`releases/latest/download/latest.json`; public key in `src-tauri/tauri.conf.json`,
   updater files enabled by `src-tauri/tauri.updater.conf.json`). With the `ANDROID_KEYSTORE` and
   `ANDROID_KEYSTORE_PASSWORD` secrets, the signed **Android** APK is attached too
   ([docs/ANDROID.md](docs/ANDROID.md)).
4. Bestiaire site: rerun it (_Publication_ workflow) or notify it
   (`gh api repos/MrBiggleux/bestiaire/dispatches -f event_type=release-publiee`).

Manual run (Actions → Release → _Run workflow_): systems of your choice, and a tag to
complete its release — for example Linux only, after Windows installers published from
a workstation (below); without a tag, plain workflow artifacts. With the repository variable
`PUBLICATION_LOCALE` set to `true`, a pushed tag builds nothing: use a manual run.

iPad (TestFlight, App Store): from a Mac, see [docs/IOS.md](docs/IOS.md).

### Releasing a version yourself (Bestiaire site)

Without building on GitHub Actions: `npm run publication` builds
the installers on this machine and prepares the folder expected by the Bestiaire site
(`public/telechargements/datanuki/`); `--release` also publishes them on GitHub.

```sh
npm run publication                                  # version from package.json
npm run publication -- --version 0.2.0-beta.1        # pre-release
npm run publication -- --release                     # + GitHub release, then the site republishes itself
npm run publication -- --sortie ../bestiaire/public/telechargements/datanuki
npm run publication -- --notes-seules --depuis v0.1.0
```

- **Output**: `publication/<version>/notes.md` and the installers (`*-setup.exe`,
  `*.msi`, `*.dmg`, `*.AppImage`, `*.deb`, `*.rpm`), plus `publication/historique.json`, the
  notes of every published version in the site's format (completed at each publication,
  `CHANGELOG.md` versions included).
- **Notes**: the version's section in `CHANGELOG.md` if there is one, otherwise the commits
  (Conventional Commits) since the previous tag, grouped like the other
  applications' changelogs (✨ Nouveautés, 🐛 Corrections…: headings of the script shared by
  the suite).
- **Version**: `--version` is written into `package.json` and `Cargo.toml` for the duration of
  the build (the version seen by the interface and the engine), then these files are restored,
  even after an error or Ctrl+C.
- **Signatures**: with the update private key (`TAURI_SIGNING_PRIVATE_KEY_PATH`, its path, or
  `TAURI_SIGNING_PRIVATE_KEY`, its content, plus `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`), each
  installer gets its `.sig`, published next to it; without a key, just a warning. No
  `latest.json` is written: installed copies are not offered a release published this way, and
  while it is the latest release, automatic updates stay silent. Prefer the Release workflow for
  any version meant to reach existing installations.
- **Systems**: each machine only produces its own installers; build on each system
  then merge the folders (an existing folder is completed). A non-numeric pre-release
  (`-beta.1`) has no MSI installer: WiX rejects it, only the NSIS installer is produced.
- **`--release`** (GitHub CLI `gh` logged in, commit already pushed): release created with the
  installers and the notes (a pre-release if the version is one), or installers added
  to an existing release; the Bestiaire site is notified and republishes itself (`--sans-site`
  to skip it). The release workflow does not rebuild a release that already has its
  installers; the repository variable `PUBLICATION_LOCALE` set to `true` (Settings → Secrets and
  variables → Actions → Variables) disables any automatic build, manual
  runs remaining possible.
- `--sans-compilation` reuses already built installers; the application's own settings
  are in the `publication` section of `package.json`;
  `npm run publication -- -h` for full details.

## Architecture

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). In short: a React UI (zustand,
CodeMirror, virtualized lists, motion) talks to a Rust engine through Tauri commands; the
engine opens sessions, runs queries, keeps results, reads execution plans
and exports; passwords stay in the system keyring.

## License

[GPL-3.0-or-later](LICENSE): you may use, study, change and share Datanuki; a modified version
you distribute must stay under the same license, with its source code. Code published before
this change remains available under the MIT license it was published with. Contributions: see
[CONTRIBUTING.md](CONTRIBUTING.md); security reports: [SECURITY.md](SECURITY.md).

Third-party code keeps its own license: the Bestiaire kit (`vendor/bestiaire`, MPL-2.0), whose
Entity Framework T4 templates (`vendor/bestiaire/packages/ef/src/edmx/templates/`) come from
[dotnet/ef6tools](https://github.com/dotnet/ef6tools) (MIT, © .NET Foundation and Contributors);
database logos and icons (`src/assets/`, see their README);
[SQLCipher](https://github.com/sqlcipher/sqlcipher) (BSD-3-Clause, © ZETETIC LLC) and
[OpenSSL](https://github.com/openssl/openssl) (Apache-2.0), compiled into the application. Settings ›
About › **Third-party licenses** lists every component shipped, with its notice.

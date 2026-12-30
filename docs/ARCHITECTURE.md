# Datanuki architecture

```
┌─────────────────────────────── UI (src/) ────────────────────────────────┐
│ App ─ TabStrip (session tabs)                                            │
│     ├ Home (connections by folder)                                       │
│     ├ Workspace ─ SheetBar · SqlEditor (CodeMirror) · DiagramView;       │
│     │             DockZone (dockable panels: ObjectTree, worksheets,     │
│     │             diagrams, ResultGrid, console, plan, history)          │
│     └ Dialogs (connection, password, settings, confirmation,             │
│               table / view design, routines, EDMX)                       │
│ store/ (zustand): connections, tabs (worksheets, persisted), sessions,   │
│ tree, results, history, settings, ui, toasts, notifications, layout,     │
│ worksheets, recentFiles, diagrams, edmx                                  │
│ lib/actions.ts: execution, plans, export, sources; lib/sql/split.ts      │
│ lib/worksheetActions.ts, lib/fileActions.ts: worksheets, .sql files      │
│ lib/ddl (DDL scripts); @bestiaire/diagram, @bestiaire/ef (kit)           │
│ lib/backend: `Backend` contract ─┬─ tauri.ts (Rust engine)               │
│                                  └─ demo.ts  (sql.js, WebAssembly)       │
└──────────────────────────────────┬───────────────────────────────────────┘
                                invoke
┌──────────────────────────────────┴───────────────────────────────────────┐
│ src-tauri: commands, connections (connections.json), saved worksheets    │
│ (worksheets.json), diagrams (diagrams.json, store.rs), .sql files        │
│ (files.rs: encodings), file log (applog.rs) and passwords (system        │
│ keyring)                                                                 │
│ crates/datanuki-core: Sessions (one connection per tab, paged            │
│ results), Driver trait ─ SQLite · PostgreSQL · SQL Server · Oracle ·     │
│ MySQL / MariaDB · DuckDB; normalized and analyzed plans; CSV / Excel     │
│ export                                                                   │
└──────────────────────────────────────────────────────────────────────────┘
```

## Engine

- **Paged reads**: a worksheet's limited result keeps its read open in the database, so that
  "+N rows" resumes it instead of running the query again. `Sessions::execute_paged` asks the driver
  (`Driver::execute_paged`) for a `StatementResult.cursor`; `Sessions::fetch_more` reads the next rows
  through it, applies the result's mask and appends them to the same result. It returns nothing when
  the cursor is gone (closed, expired, stale snapshot): the UI then runs the query again. Only a single
  read-only SELECT is eligible (`pageable`).

  | Database                                   | Read kept open by                                                                                                                    | Closed after | Also closed by                             |
  | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ | ------------ | ------------------------------------------ |
  | PostgreSQL                                 | a cursor in its own read-only transaction (in the user's one if already open); only when the plan announces more rows than the limit | 60 s         | the tab's next statement (own transaction) |
  | SQL Server                                 | the TDS stream, owned by a task with the connection; never inside a transaction or with `XACT_ABORT`                                 | 30 s         | the tab's next statement                   |
  | Oracle                                     | an open result set (10 at most)                                                                                                      | 15 min       | the end of the session                     |
  | MySQL, MariaDB, SQLite, DuckDB, Salesforce | none: the query runs again                                                                                                           |              |                                            |

  A pending read can hold locks (SQL Server, PostgreSQL): every change made from Datanuki first closes
  the cursors of all sessions (`release_locks`).

- **One driver per database** (`drivers/`), behind the `Driver` trait: running a statement (at
  most N rows kept), execution plan, metadata (schemas, objects by category, columns, indexes,
  keys, triggers, MySQL events), autocompletion, source code, a schema's foreign keys
  (`relations`, for diagrams and the EDMX), routine parameters (`parameters`: name, type,
  direction) and, for the table designer, a table's indexes, foreign keys (with their actions)
  and CHECK constraints (`table_design`).
  Auto-increment columns (`ColumnInfo.auto_increment`): identity or serial (PostgreSQL),
  `is_identity` (SQL Server), `AUTO_INCREMENT` (MySQL, MariaDB), `identity_column` (Oracle
  12c+), rowid alias (SQLite: single INTEGER primary key, not WITHOUT ROWID), default sequence
  (DuckDB). Written by `lib/ddl/table.ts` in each database's syntax (a serial becomes an
  identity, since its sequence does not exist elsewhere) and carried over to EF 6 and EF Core.
  The table designer's "Auto" checkbox: added to or removed from an existing column when the
  database allows it (PostgreSQL, MySQL, removal on Oracle), reported otherwise
  (`identity-change`).
  - **SQLite**: rusqlite, SQLite compiled into the application; cancellation through `interrupt`.
    The SQLite compiled in is SQLCipher's, which reads plain files as before and encrypted ones with
    their key (`ConnectionConfig.encrypted`, key in the keyring like a password). `content` tells a
    plain file from another by its first bytes; `open_encrypted` tries the key (raw, then as a
    passphrase when it could be both) with the formats 4 to 1 of SQLCipher, each checked by a first
    read since SQLCipher accepts any key until then; errors never quote the key. A Vaultee
    vault encrypts its database with a random key, wrapped under the passphrase and the recovery key
    in `vaultee.keystore.json` (Argon2id, XChaCha20-Poly1305): `vaultee.rs` unwraps it first when
    that file is there (or above a `backups` folder), and the key stays in the engine. Cryptography:
    CommonCrypto on macOS and iPadOS, elsewhere a static OpenSSL built with the application (Perl
    needed; on Windows, NASM on the `PATH` adds the AES instructions of the processor).
  - **PostgreSQL**: tokio-postgres; values read in binary format and decoded for all common
    types (exact decimals, dates, intervals, arrays, JSON, UUID, network); NOTICEs collected;
    cancellation through the protocol's cancel token; TLS through rustls.
  - **SQL Server**: tiberius (pure-Rust TDS); named instances through SQL Browser, Azure SQL
    redirection, Windows authentication on Windows.
  - **Oracle**: `oracle` crate (ODPI-C compiled into the application); Oracle Instant Client is
    loaded on the first connection (clear error if it is missing; fetched on demand from Oracle by
    the prerequisites window, see docs/ORACLE_CLIENT.md); DBMS_OUTPUT collected;
    cancellation through `break_execution`. Administrative role: `ConnectionConfig.privilege`
    (SYSDBA…) or "user as sysdba" in the account (`oracle_account`, mirrored by
    `splitOracleAccount` in `types.ts`), passed to `Connector::privilege`; `integrated`: OS
    authentication (`external_auth`, no account or password).
  - **MySQL and MariaDB** (`mysql.rs`): mysql_async (pure Rust, TLS through rustls); text
    protocol like the `mysql` client (CALL, SHOW, multiple result sets), values typed from the
    columns; warnings (SHOW WARNINGS) as messages; "schemas" are databases; cancellation through
    `KILL QUERY` from another connection.
  - **DuckDB** (`duckdb.rs`): `duckdb` crate, DuckDB compiled into the application; local file
    or `:memory:`; nested values (lists, structs, maps) in DuckDB syntax; cancellation through
    `interrupt`; the `json` and `parquet` extensions are compiled in (crate features), other
    extensions (`icu`…) are installed by DuckDB on first use. Data files (issue #15,
    `datafile.rs`): `Driver::attach_data_file` turns a CSV / JSON / Parquet file into a view (`read_csv_auto`, `read_json_auto`, `read_parquet`, built in)
    and a workbook into one table per sheet (read by calamine, columns typed from the cells,
    batched INSERT); names from the file name, without collision. UI: the "Data files"
    connection (any in-memory DuckDB, created on first use), `SessionTab.dataFiles` attached
    again whenever the tab's session opens (`onSessionOpened` in `store/sessions.ts`).
    "Local data" workbench: `:workbench:` resolved to `workbench.duckdb` in the application's
    data folder (created on first use). A DuckDB file is opened once per process (`open_shared`):
    every other connection to it is a clone on the same instance, since two instances writing
    the same file would damage it. Attached databases (`attach.rs`): a saved PostgreSQL,
    MySQL / MariaDB, SQLite or DuckDB connection attached `READ_ONLY` by `ATTACH`, its password
    (read from the keyring by the engine) passed through a temporary DuckDB secret dropped right
    after; the scanner extensions are not compiled in, DuckDB downloads them only once the user
    has agreed (`ExtensionMissing`, then `install`); masked connections are refused. Their
    schemas appear as `base.schema` in the catalog.
- **Sessions** (`session.rs`): one session per tab, one statement at a time (lock), but
  cancellable while running. Rows stay in the engine: the UI receives the first page, fetches
  the rest page by page and exports without moving everything across. The catalog (schemas,
  objects, columns, autocompletion, keys, structure for the AI, snapshots) is read on separate
  connections (`Catalog`, up to `CATALOG_CONNECTIONS`, the first opened at connect time, the
  others on demand): the object tree never waits for a running query, and its categories load
  in parallel. Exceptions: SQLite and DuckDB (local, the worksheet's connection), and
  PostgreSQL / SQL Server in manual commit mode (a table created and not yet committed is only
  visible from the worksheet's connection). A server that refuses one more connection: the
  catalog is read through the worksheet's connection.
- **Plans** (`plan.rs`): PostgreSQL JSON, SQL Server XML (estimated or actual), Oracle
  PLAN_TABLE, SQLite EXPLAIN QUERY PLAN, MySQL tree (`EXPLAIN FORMAT=TREE`, `EXPLAIN ANALYZE`),
  MariaDB JSON (`ANALYZE FORMAT=JSON`) and DuckDB JSON, mapped to a common tree; the analysis
  computes each node's own share (actual time, otherwise cost) and flags full scans, hot spots,
  wrong estimates and spills. With ANALYZE, the query's effects are rolled back (transaction or
  savepoint). An actual plan also carries `Plan.statistics` (`StatKind`), read where each database
  gives them: BUFFERS and WAL (13+) and the sort / hash nodes of the JSON (PostgreSQL), the
  counters, memory grant and time of the XML (SQL Server; the driver does not expose the
  STATISTICS IO messages), the difference of V$MYSTAT before and after the query plus the memory
  and temporary segment of each operation (Oracle; no access, no statistics), the difference of
  the session status counters (MySQL, MariaDB), the profiling metrics (DuckDB). `PlanBuffers` has
  one meaning everywhere: blocks requested (`logical`), blocks read from disk (`physical`). UI:
  `lib/planStats.ts` (units, reads per table), graph view laid out by `lib/planGraph.ts` (pure:
  tree, link widths, fit, zoom, keyboard).
- **Copy between connections** (`copy.rs`, tested on real PostgreSQL and MariaDB servers, issue #16):
  `Sessions::copy_table` streams a query of one session (`Driver::scan`) into batched INSERTs on
  another one, in one transaction per table: `prepare` (CREATE TABLE), optional DELETE, rows,
  `finish` (indexes, foreign keys, sequence), commit; anything else rolls back, and `undo` drops
  the created table where DDL commits by itself (Oracle, MySQL, MariaDB). Rows go through the
  source session's masker. The UI writes the statements (`lib/tableCopy.ts`, tested: neutral
  types between databases, names, defaults, keys, table order) and runs one table after the other
  on a session opened for the copy (`lib/tableCopyActions.ts`, `CopyTablesDialog`).
- **Extracting related rows** (`subset.rs`, `anonymize.rs`, tested on real PostgreSQL, MariaDB, MySQL,
  SQL Server and Oracle servers, issue #13): two steps. `collect` starts from the keys of a query and
  follows the foreign keys: always towards the referenced rows, and on request back to the rows that
  depend on those already kept, but never from a row that is only referenced (one order does not bring
  all the orders of its customer). It reads by batches of 500 keys and keeps nothing but the keys, so the
  memory used follows the size of the extract, not of the tables. `write` reads those rows again as a
  stream, replaces the sensitive columns, and writes batched INSERTs in dependency order, in one
  transaction, to a script or another session. A loop between tables is broken on a nullable foreign key,
  written NULL then filled at the end; the rows of a table that references itself are written parents
  first. DuckDB cannot update a row that another one references: rows that reference each other in a
  circle are refused there.
  Replacements are drawn from an HMAC-SHA-256 of the value with a random key per extraction, never saved
  nor returned: a value gets the same replacement everywhere (joins keep working), and nothing leads back
  to it. The UI knows the structure (`lib/subset.ts`) and chooses a method per column from its name, or
  from the shape of a sample examined by the engine, which returns the shape only, never a value. The
  masking of the connection has the last word: a column it protects is replaced whatever the request says.
- **Comparison** (`compare.rs`, tested, including against a real PostgreSQL): `snapshot` reads
  a schema (objects, columns in one query, `Driver::schema_design` for the indexes, keys and
  CHECKs of every table, `Driver::schema_sources` for definitions); network drivers replace the
  default versions (one read per table or per object) with schema-wide queries (PostgreSQL, SQL
  Server, MySQL / MariaDB, Oracle: `ALL_SOURCE` in one go, `DBMS_METADATA` per object type).
  Data: `Driver::scan` sends a query's rows in batches over a channel (true streaming for
  PostgreSQL, SQL Server and MySQL; the others read everything, then send); `compare_rows` reads
  both sides at once (`tokio::join!`) and `Matcher` pairs rows by key: as long as both sort
  orders agree, a row finds its twin immediately (minimal memory); otherwise (different
  collations) rows wait, and the result stays correct. Numbers compared however they are
  written (`canonical`), a limited number of differences kept, complete counters.
  Cancellation: `Jobs` (one flag per operation) and the sessions' `cancel`.
- **Errors**: stable codes (`error.rs`) translated by the UI, along with the server's message.

## User interface

- **Light display** (`lib/renderMode.ts`, setting `liteMode`: automatic, on, off; taken from
  Gitsune): without a graphics card the webview (WebView2, WebKitGTK) draws everything on the
  processor, and over Remote Desktop every frame also crosses the network. In automatic mode it
  turns on when the WebGL renderer is a software one (SwiftShader, "Microsoft Basic Render
  Driver", llvmpipe, or no WebGL at all) or when the Windows session is remote (command
  `display_info`, `src-tauri/src/display.rs`, `GetSystemMetrics(SM_REMOTESESSION)`, read again
  when the window gets the focus back). It sets `data-lite` on `<html>` (no `backdrop-filter`,
  shadows reduced to a hairline through `--shadow` in `themes.css`), turns CSS animations off
  (`data-motion="off"`, except the activity indicators) and motion's ones
  (`MotionConfig reducedMotion="always"`).
- **Render budget**: typing in a worksheet must only redraw its editor. The text and the
  selection of the sheets change on every keystroke, so components never subscribe to the whole
  `useTabs` store: `App` reads the tab ids (`useShallow`), each page subscribes to its tab's
  shape (`useTabShape`: the tab without the sheets' text, `SheetShape.dirty` instead; the same
  object as long as the structure is equal), values derived from the text go through
  `useSheetValue` (a boolean, a line count), and only `SheetEditor` and `ParametersView` read
  the text (`useSheet`). The dock content is memoized per tab shape and `DockZone` is a `memo`;
  hidden tabs ignore their zero-size resize events. Grid cells (`Cell` in `ResultGrid`) are
  memoized with stable handlers (`cellHandlers`, a ref refreshed after each render), so moving
  the selection or scrolling only redraws the cells that change. The workspace is serialized to
  JSON when it is written (`workspaceStorage`), not on every keystroke. Measure with Chromium
  without GPU and a 4× CPU slowdown (Playwright, `Emulation.setCPUThrottlingRate`).

- **Autocompletion** (`components/workspace/SqlEditor.tsx`, `lib/sql/complete.ts`, tested):
  after a dot, columns of the table or alias (`dotCompletion`); elsewhere, the clause under the
  cursor (`clauseCompletion`: tokens without strings or comments, parentheses tracked) suggests
  the columns of the statement's tables (SELECT, WHERE, SET, ON, GROUP / ORDER BY, RETURNING;
  target table of INSERT INTO t ( … )) or the tables (FROM, JOIN, UPDATE, INTO), ahead of
  lang-sql's keywords. Right after `JOIN table [alias]` or its `ON`, `joinConditions` suggests
  the foreign-key equalities with the tables already named (keys read along with
  autocompletion: `TabSession.relations`). Keywords uppercased while typing: transaction filter
  `lib/sql/keywordCase.ts` (lang-sql `Keyword` and `Type` nodes, undone together with the
  keystroke).
- **Schema comparison** (`components/compare/`, `lib/compareActions.ts`, `store/compare.ts`):
  a tab without a connection (`SessionTab.compare`: sides and settings kept), one dedicated
  session per side (closed with the tab), snapshots read in parallel. `lib/compare/diff.ts`
  (tested) computes the differences: objects matched by kind, name (and arguments of an
  overloaded routine), case ignored on request; indexes and constraints matched by name, then
  by definition (generated names); definitions compared ignoring the schema they reference,
  MySQL's DEFINER clause and whitespace. `lib/compare/script.ts` (tested) writes the script that
  brings B in line with A using `lib/ddl` (`creationStatements`, `alterTable` on a draft of B
  where only the differing fields change), CREATE OR ALTER (SQL Server), OR REPLACE, or DROP
  then CREATE; `lib/compare/data.ts` (tested) writes the queries for both sides (primary key,
  otherwise a unique index, otherwise the whole row) and the data script (IDENTITY_INSERT for
  SQL Server). Side-by-side definitions: `@codemirror/merge` (`SourceDiff`), with the
  worksheets' rendering (`workspace/sqlTheme.ts`). Virtualized list and data rows. Demo: the
  "Boutique — production" database (`shopProductionScript`), `demoCompare.ts`.
  Schema as files: `lib/schemaFiles.ts` (tested) turns a snapshot into `datanuki-schema.json`
  (sorted, no duration, empty fields dropped: two exports of the same schema are identical) and
  one `.sql` per object in a folder per kind (`KIND_FOLDERS`, mirrored by `FOLDERS` in
  `src-tauri/src/schema_folder.rs`); definitions of views, routines… live in their `.sql`
  (read back by `readSchemaFolder`, so a change made in Git counts), table files are generated
  from the manifest by `tableScript`. Engine commands `write_schema_folder` (folder chosen by
  `pick_folder`; paths checked before the first write, unchanged files left alone, stale `.sql`
  removed only when the folder already has a manifest, symlinked kind folders refused) and
  `read_schema_folder` (error code `schemaFolder`); schema menu "Export as files…"
  (`lib/schemaFileActions.ts`), a comparison side can be a folder (`CompareSide.folder`,
  `chooseFolder`, snapshot reduced to what the other side reads by `limitSnapshot`).
  Reference data: the export window (`SchemaExportDialog`) ticks tables whose rows are written
  to `data/<table>.json` (`lib/referenceData.ts`, tested: one row per line, sorted by key, at
  most 10,000 rows, binary columns dropped, tables with masked values refused), read on a
  separate session so a refused read never aborts a worksheet's transaction; the manifest's
  `data` field names the file. A folder side brings its files (`folderData`,
  `SideState.reference`): the data comparison reads the database side with the same columns and
  matches the rows in the UI (`matchRows` in `lib/compare/rows.ts`, mirror of the engine's
  `Matcher`), so the INSERT / UPDATE / DELETE script and folder ↔ folder work as between two
  databases. Difference report: `lib/compare/report.ts` (tested) describes the report once as
  blocks, rendered as Markdown or as a self-contained HTML page (system colors, no script nor
  external resource), with the differing rows of compared data; `saveReport`. Demo: folders
  kept in memory.
- **Connection strings**: `lib/connectionString.ts` (tested) recognizes the database and the
  format (URL, JDBC, ADO.NET, libpq, Oracle, file), extracts the fields and strips the password
  (keyring); `ConnectionConfig.connectionString` keeps the string when the engine can read it:
  `postgres::config_from_string` (tokio-postgres, `sslmode=verify-*` mapped to `require` +
  verification), `sqlserver::config_from_string` (tiberius ADO.NET / JDBC, account and password
  set in the configuration without rewriting the string), `mysql::opts_from_string` (`mysql://`
  and `mariadb://` URLs), Oracle (string passed to the client: descriptor, EZConnect, TNS
  alias; without a string, `address` in `drivers/oracle.rs`: EZConnect `//host:port/service`,
  or a `(CONNECT_DATA=(SID=…))` descriptor when `ConnectionConfig.sid` is set, mirrored by
  `sidDescriptor` in `lib/connectionString.ts`, which also turns a pasted JDBC-style
  `host:port:SID` into that descriptor). Database list: `components/ProviderSelect.tsx`.
- **Search**: shared bar `components/SearchBar.tsx`. Editor: CodeMirror's panel replaced
  (`workspace/editorSearch.ts`, `search({ createPanel })`, React panel `EditorSearchPanel.tsx`
  mounted with `createRoot`); grid: `lib/gridSearch.ts` (tested: case and accents ignored
  letter by letter to keep the highlight positions), opened from the results header through
  `store/gridSearch.ts`. Dropdowns: `components/Select.tsx` everywhere (ESLint rule against
  `<select>` and `<datalist>`).
- **Home** (`components/home/`): `lib/connectionList.ts` (tested) builds the folder tree
  (`folder` as an "a/b" path, empty folders created in `useConnections.folders`), filters (text,
  `ConnectionConfig.tags` tags, all required), sorts the list view and summarizes usage;
  counters kept on the machine (`useConnections.opens`, `useHistory.stats`: every statement,
  since the history deduplicates). Folders: `lib/folderActions.ts` (renaming or moving rewrites
  the folder of the affected connections); drag and drop with pointer events
  (`store/homeDrag.ts`, `data-folder-drop` targets); presentation, sorting and collapsed
  folders: `store/home.ts`.
- **Connection checks**: engine `check.rs` (`check_all`: six at a time, 15 s at most each;
  `needs_password`: with no password in the keyring, a database that requires one is not tried,
  status `missing-password`), command `check_connections`, which sends each result over a
  `Channel` as soon as it is known; UI `store/health.ts` (results in memory, forgotten when the
  connection is edited), `ConnectionCheckDialog`, `home/HealthDot.tsx` dots; password rule
  mirrored in the UI (`needsPassword`, `types.ts`) for the demo.
- **Displayed schemas**: `ConnectionConfig.schemaFilter` (the account's schema, selected
  names), saved with the connection; `lib/schemaFilter.ts` (tested) filters the lists without
  affecting loading (`store/tree.ts` keeps every schema, the tree shows how many are hidden),
  selectors keeping the current schema; `SchemaFilterDialog` window.
- **Object status**: read by the catalog queries themselves (`DbObject.invalid`, `states`), never
  deduced by the UI. The filter by status (`lib/objectState.ts`, tested) works on the lists already
  loaded; tables have no status of their own, so the constraints, keys and indexes of the schema
  that have one are read in one query, only while the filter is on (`Driver::table_states`).
  Bulk actions (`lib/bulkCommands.ts`, tested) are built from the objects the filter shows.
- **Tree refreshed after DDL**: `lib/sql/ddlTargets.ts` (tested) reads which kinds of objects a
  statement changes, from its tokens; `lib/ddlRefresh.ts` (tested) reads again only the lists
  already loaded, once per run, and again after COMMIT / ROLLBACK where DDL is transactional.
- **Received connections** (share, team collection): each connection keeps where it came from
  (`SavedConnection.origin`: id and version at the sender's, written by the engine only), so a
  later share finds it again even renamed; otherwise the same address and account match.
  `ConnectionStore::receive` updates it: how to connect comes from the received one, name,
  organization and protections stay local, and a password saved here is erased when the server, the
  account, the TLS mode or the tunnel changes without a new one, so it is never sent elsewhere.
- **Team connections** (`src-tauri/src/collection.rs`, tested): `datanuki-connections/` in a folder the
  team shares. `collection.json` holds a random id, the PBKDF2 salt and the content key wrapped by
  the passphrase; each connection is one `<id>.dnkc` file (AES-256-GCM, bound to the collection and
  to its own id, so that a file cannot stand in for another), which keeps Git merges apart. The
  passphrase lives in the keyring of each member; changing it draws a new content key and rewrites
  every file. A publication names the version it replaces: a newer one gives `Conflict`, nothing is
  overwritten. Whoever has the passphrase can write to the collection: updates are therefore shown
  and applied on request, never by themselves.
- **Connection import** (`lib/connectionImport/`, tested on the fictitious files in
  `samples.ts`): `detectTool` recognizes the format from the name and content, one reader per
  tool (`tools.ts`: JSON, XML through `@xmldom/xmldom`, JDBC URLs and ADO strings in
  `common.ts`) returns `ImportedConnection`s (configuration, notes, `secret` if a password
  was found); `duplicates` spots connections already present. **Found passwords never reach the
  UI**: the engine keeps every password it decrypts or reads (SQL Developer, SQLcl archive,
  DBeaver, SSMS, MySQL Workbench, `.pgpass`) in `ImportVault` (`src-tauri/src/import_vault.rs`,
  tested: opaque `import-secret:<id>` tokens, expiring after 30 minutes, cleared by
  `forget_import_secrets` when the import window closes) and the companions only carry the
  tokens; `save_connection` swaps a token for its password on its way to the keyring (an
  expired one: saved without password). Passwords typed once per account are user input and
  still come from the UI. DBeaver credentials (`credentials-config.json`, AES with a publicly
  known key) are decrypted by the engine (`dbeaver_credentials`, companion
  `dbeaver-credentials.json`: account and token per connection id). The engine (`src-tauri/src/imports.rs`) looks for files in each OS's usual locations
  (`find_import_sources`) and reads them along with their useful neighbours
  (`read_import_source`; pgAdmin's SQLite database is returned in `servers.json` format; SQL
  Developer: passwords decrypted by the engine, PBEWithMD5AndDES with the `db.system.id` from
  `product-preferences.xml` or an export's key, `tnsnames.ora` attached and its aliases resolved
  by `tnsEntries` / `oracleDescriptor`; SQLcl / SQL Developer encrypted archive, `.backup` from
  `CONNMGR EXPORT`: `sqlcl_archive.rs`, ZIP → `ewallet.p12` wallet (PKCS#12 in PBES2: PBKDF2
  through ring, AES-CBC) opened with the key → `connections.export.data` secret (Base64 ZIP) →
  one folder per connection (`dbtools.properties`, role in `ojdbc.properties`, password in the
  "auto-login" wallet `credentials.sso`), returned in SQL Developer's JSON format; tested on a
  fictitious archive produced by SQLcl, `src-tauri/testdata/sqlcl-exemple.backup`). Other
  passwords (`src-tauri/src/import_secrets.rs`): the machine's `.pgpass` read by the engine
  (`pgpass_entries`) and attached as `pgpass.json` (patterns and token per line, matched to
  PostgreSQL connections by `withPgpass`, libpq rules); SSMS's DPAPI values
  (`ssms-passwords.json`, by encrypted value) and MySQL Workbench's `workbench_user_data.dat`
  vault (`workbench-passwords.json`, `service\u0002user` keys) opened by `CryptUnprotectData`
  under Windows only (nothing elsewhere). Missing passwords are typed once per account
  (`missingAccounts` / `passwordFor` in `lib/connectionImport/passwords.ts`, tested); the
  connection check offers a typed password to the same account's other connections.
  Toad for Oracle: `toad` in `tools.ts` reads `User Files\Connections.xml` tolerantly (element
  names undocumented by Quest: `<Connection type="Oracle">`, `User`, `Server`, `Host`, `Sid`,
  `Port`, `ConnectionType` Direct / Client with its `ServiceName` attribute, `ConnectAs`,
  Delphi `Color`), `tnsnames.ora` attached by the engine for its aliases; passwords not read.
  `ImportConnectionsDialog` window; demo `demoImport.ts`.
- **Persisted tabs and worksheets** (`store/tabs.ts`): deferred saving (not on every
  keystroke) to local storage; the session is reopened when the tab is shown.
- **Saved worksheets** (`lib/worksheetActions.ts`, `store/worksheets.ts`): stored by the engine
  in `worksheets.json`, tied to their connection (deleted with it); an open worksheet keeps the
  link (`savedId`) and the saved text (`savedSql`) to flag changes.
- **"Files" tab** (a tab without a connection, `connectionId` null): .sql files open there on
  their own, with their worksheet's dialect (`lib/sql/dialect.ts`: guessed from the extension
  and hints in the text) for highlighting and splitting; "Attach to a connection…" moves the
  worksheet to a connection's tab (`moveSheet`), "Open without a connection" moves it out.
- **.sql files** (`lib/fileActions.ts`, `src-tauri/src/files.rs`): the engine detects the
  encoding (UTF-8 or UTF-16 BOM, otherwise UTF-8, Windows-1252 as a last resort) and writes the
  file back in the same one; the worksheet keeps the link (`file`: path, encoding, modification
  date). When the window regains focus, a file changed elsewhere is reloaded (or a confirmation
  is asked if the worksheet has changes); before overwriting a file changed since it was opened,
  the UI asks. Drag and drop: Tauri's native events (paths); in the demo, the browser's `File`
  and a download on save.
- **Which files the UI may read** (`src-tauri/src/file_access.rs`, tested): the webview never
  gets an arbitrary path read. File pickers are opened by the engine (`pick_files`,
  `pick_folder`; `dialog:allow-open` is not in the capabilities) and the paths they return are
  granted, like files dropped on the window (`on_webview_event`, handled before the UI hears of
  the drop), files the engine found (`find_import_sources`, this launch only), written
  (`write_sql_file`, `write_binary_file`: their content came from the UI) or copied (utPLSQL
  sources in the cache). `read_sql_file` also reads SQL scripts anywhere (`SCRIPT_EXTENSIONS`:
  `@script`, spool, linked worksheets, team library, EDMX; checked on the real file, a
  `x.sql` link to another file does not pass); `read_import_source`, `preview_data_file`,
  `import_data`, `inspect_environment`, `import_environment` and `utplsql_open` need a grant.
  Grants of chosen files are kept in `file-grants.json` (engine-only, never written from the
  UI; machine paths, so not part of the environment transfer); on the first launch of this
  version, the files of worksheets already linked in `workspace.json` are granted. Otherwise:
  error `fileNotAllowed`. Writes follow the same grants: "Save as" is opened by the engine too
  (`pick_save_path`; the dialog plugin has no capability left in the webview). `write_sql_file`
  (`check_write`) accepts a chosen file, the content of a chosen folder (generated EF Core code,
  exported worksheets), the companions of a chosen EDMX (`.edmx.diagram`, T4 `.tt` templates),
  else a script or a SPOOL output (`SPOOL_EXTENSIONS`: `.txt`, `.csv`, `.log`…, nothing that runs
  when opened), never `login.sql` / `glogin.sql` (run by SQL*Plus and SQLcl at start).
  `write_binary_file`, `export_result`, `export_query` and `export_environment`
  (`check_write_chosen`) only write a file chosen in "Save as". The written entry is the
  checked one: the real folder (links resolved) plus the name, the file being replaced through a
  renamed temporary file (`files.rs`), so a final link is not followed.
- **Design windows** (`components/designer/`): the window's state (`TableDraft`, view query,
  parameters) produces the script in the database's dialect (`lib/ddl/`: `createTable`,
  `alterTable` by diffing against the original table, `viewStatements`, `callStatements`,
  tested: named arguments for Oracle, PostgreSQL and SQL Server procedures, positional
  elsewhere; PostgreSQL: no OUT argument for a function, NULL for a procedure, trigger function
  not callable; script put into a worksheet by `joinStatements` in `lib/sql/split.ts`, PL/SQL
  block followed by `/`, SQL Server batch with output variables followed by `GO`). In the demo,
  routines are emulated in SQLite (`run` in `demoData.ts`, `demoRoutines.ts`, tested): a
  function returning a value becomes a SQLite function (`create_function`), a table function
  its query in the FROM, a procedure (CALL, EXEC, BEGIN … END block) its statements; indexes,
  foreign keys and CHECKs are compared with the database's (dropped first, recreated at the
  end; SQLite and DuckDB, which cannot alter an existing table's constraints, report it); the
  script is shown, then run statement by statement (`lib/ddlActions.ts`, stopping at the first
  error) and the object tree is refreshed.
  Comments: read by the engine (`ColumnInfo.comment`, `TableColumnInfo.comment`, the
  `Driver::comment` method for a table or a view; COMMENT ON, `MS_Description`, MySQL COMMENT),
  written by `lib/ddl/comment.ts` (one statement per database; MySQL keeps them in the column
  definition, restated by MODIFY COLUMN); in the demo, intercepted and kept in memory
  (`demoComments.ts`, initial comments of the HR database).
- **Diagrams** (`components/diagram/`, `store/diagrams.ts`, layout of `@bestiaire/diagram`): tables
  and positions stored by the engine in `diagrams.json`; columns and relations reread on
  opening; drawn in SVG (crow's-foot links) and HTML (tables), automatic layered layout
  following the foreign keys. Export: standalone SVG image (`diagramSvg` of the kit, tested:
  shapes and text, theme colors resolved by `components/diagram/exportImage.ts`), PNG rasterized
  from that SVG through a canvas and written by `write_binary_file` (raw payload of the Tauri
  call, no JSON). SQL creation script (`lib/ddl/script.ts`, tested; `exportCreationScript`):
  structure reread from the database (`columns`, `table_design`, view sources), tables
  generated by `lib/ddl/table.ts` without their foreign keys, added afterwards by ALTER TABLE
  (SQLite and DuckDB: inside the CREATE TABLE, tables sorted by dependency), views at the end,
  batches separated by `GO` for SQL Server. Diagram from an EDMX: `edmxDiagram` (tables with
  their columns, relations, designer positions at the `DESIGNER_SCALE` scale, the same on
  write), the EDMX attached to the diagram; on update, its tables are offered and the
  designer's shapes follow their positions. EDMX columns and relations kept for the session
  (`lib/diagramPreview.ts`): shown immediately, then compared with the database (`missing` /
  `added` columns, missing tables, a toolbar indicator that selects the affected tables). Large
  diagrams: from ten tables of one schema to read, `schema_columns` (engine, one query for the
  whole schema) replaces one query per table; tables (`DiagramNodeView`, `NodeBody`) and links
  (`EdgeView`) memoized, with stable handlers: moving a table only redraws it and its links.
  Drawing a relation: a column's dot is dragged (pointer listeners on `window`, target found by
  `elementFromPoint` and `data-link-column` / `data-link-node`) onto another table; on release,
  the table designer opens with the foreign key prefilled (`Sheet.design.foreignKey`, name
  suggested by `withAutoNames`). After a script runs, `refreshSchema` (`lib/ddlActions.ts`)
  calls `emitSchemaChanged` (`lib/schemaEvents.ts`): the diagram rereads the schema's relations
  and columns. In the demo, `ALTER TABLE … ADD CONSTRAINT … FOREIGN KEY` is retained by
  `demo.ts` (SQLite cannot add it) and returned by `relations` and `tableDesign`.
  Deleting: a link is selected with a click (wide transparent stroke on top); `dropRelation`
  and `dropTableFromDiagram` (`lib/diagramActions.ts`) confirm by showing the script (the
  confirmation's `script`, `SqlPreview`) produced by `lib/ddl/drop.ts` (tested: other tables'
  keys that reference the table are dropped before it); a dropped table is removed from the
  connection's diagrams. Shortcuts: `removeSelection` and `dropTable` in `lib/shortcuts.ts`.
  The demo simulates `DROP CONSTRAINT` (keys hidden).
  Multiple selection: keys of the selected tables; Ctrl (⌘) or Shift + click extends it, a
  marquee is drawn with Shift or Ctrl on the background (Ctrl: added to the selection),
  dragging a selected table moves the group; `dropTables` first drops every key that references
  the dropped tables, including those between them. Alignment: `align` of the kit (tested:
  edges, centers, equal spacing). Undo / redo (`store/diagramHistory.ts`, tested, over the
  kit's `recordStep` / `undoStep` / `redoStep`): stack of the
  diagram's tables before each change (a move counts as one step, on release); a table dropped
  from the database is removed from every step. Diagram shortcuts are listened for on the
  window while it is shown (except while typing and in dialogs).
- **New database** (`NewDatabaseDialog`, `lib/newDatabaseActions.ts`): a file is created by the
  engine (`newdb.rs`, command `create_database_file`; an existing non-empty file is refused), a
  server database by `CREATE DATABASE` (`lib/ddl/database.ts`) run on a session of its own through
  the chosen connection; `derive_connection` then saves a copy of that connection pointing to the
  new database, its password copied inside the keyring by the engine.
- **Modeling** (`ModelerSheet`, `lib/modeler/`): the changes proposed by the AI are data applied to
  the snapshot of the schema (`applyChanges`), from which come the preview (`preview`), the script
  (`modelScript`: foreign keys removed, tables dropped, renames, tables changed, created, foreign
  keys added) and what is already done (`isDone`, after the schema is read again).
- **AI helpers** (see [AI.md](AI.md)): `src-tauri/src/ai.rs` sends the request to the chosen
  provider (streaming HTTP, or GitHub Copilot CLI) and broadcasts the received text
  (`datanuki://ai`); the UI prepares the context (`lib/aiContext.ts`: schema structure, plan as
  text; never data) and places the answer: query written into the editor (`SqlAiPanel`,
  `lib/aiInsert.ts`), explanations in the "AI assistant" dockable panel (`AssistantPanel`,
  Markdown through `lib/markdown.ts`, SQL highlighted by the editor's parser). Entity Framework
  models and diagrams: objects picked by the AI (`AiPickForm`, JSON answer read by
  `lib/aiModel.ts`), review of an EDMX from its summary (`edmxSummary`), an update's changes
  explained (`ModelAiAnswer`) and conceptual-model changes proposed, checked and approved one by
  one (`ModelChangesPanel`, `applyModelChanges` of `@bestiaire/ef`: renames followed through qualified
  references, mappings and designer diagrams). Schema documentation: comments proposed in
  batches (`CommentsDialog`, answer read by `lib/aiComments.ts`), reviewed and approved, then a
  script from `lib/ddl/documentation.ts` (`alterTable` for a table, which restates the column on
  MySQL; `commentStatement` for a view).
- **Dockable panels** (`lib/docking.ts`, tested; `store/layout.ts`, `store/dockDrag.ts`,
  `components/workspace/Dock.tsx` and `dockMenu.tsx`, taken from Makeneko): each panel sits in
  a tab group of a zone (left, right, below the editor, full width at the very bottom:
  `footer`, targeted by the bottom edge of the guides); a zone has one or more groups
  (`DockGroup`: panels, displayed tab, share of the space), stacked on the sides and side by
  side at the bottom; shares are brought back to an average of 1 (`balanced`, a removed group
  gives back its space) and normalized for display (`groupShare`: `flex-grow` values summing to
  less than 1 would leave a gap), and a zone collapses without losing its panels. Immutable
  operations (`movePanel` to a zone, a group or a new group next to one — `DockTarget` —,
  `showPanel`, `togglePanel`, `hideGroup`, `resizeGroups`…); the layout (groups, closed panels,
  sizes) is saved and read back by `normalizeDocking` (old one-list-per-zone layout, panels
  added since: in their original place). `Workspace` provides each panel's content
  (`DockContent`); the query panels (`SQL_PANELS`) are unavailable while a diagram is shown.
  Dragging a tab (pointer events, like the object tree): `data-dock-surface` surfaces (tab bars,
  edge guides and compass), preview of the targeted zone.
- **Drag and drop from the object tree** (`store/objectDrag.ts`, `components/DragGhost.tsx`):
  with pointer events, because on Windows HTML5 drag and drop is captured by Tauri's (dropped
  files). A target carries `data-drop-target` and registers with `registerDropTarget`
  (diagram: table added under the pointer; SQL editor: name inserted).
- **Entity Framework** (`@bestiaire/ef`, kit, tested there): `generateEdmx` writes an EDMX v3 (SSDL, CSDL,
  mappings, diagram positions); `updateEdmx` rereads an EDMX (`@xmldom/xmldom`), regenerates the
  storage model and applies only the differences to the conceptual model (entities, properties,
  keys, associations added or removed), keeping the names chosen in Visual Studio. Designer
  diagrams (`designerDiagrams`): in the EDMX, or in the neighbouring `.edmx.diagram` file
  (Visual Studio 2012+, the EDMX then keeps empty `<Diagrams>`), read by `readDiagramFile` and
  rewritten on update when it contains them. A Datanuki diagram remembers the designer diagram
  it mirrors (`edmxDiagram`, stored by the engine); `edmxDiagram(xml, { diagram })` takes only
  its tables, and `updateEdmx(…, { target, mirror })` updates or creates it: as a mirror
  (sub-diagram), its shapes and links follow the diagram's tables exactly, the entities staying
  in the model. EDMX group (`edmxGroup`: a connection's diagrams attached to the same file,
  grouped in the list by `diagramEntries`): on update, the tables of the group's other diagrams
  stay in the model and their designer diagrams are updated too; afterwards (or when the EDMX is
  reopened, or through "Update from the EDMX"), `syncEdmxGroup` realigns each diagram with its
  designer diagram (`mergeEdmxNodes`: positions kept, new tables at their designer position),
  creates diagrams for new designer diagrams and flags those whose designer diagram has
  disappeared. Functions and procedures (the engine's `routine_columns`: columns of a table
  function or of a procedure's first result set): storage function, function import in the
  container and `X_Result` complex type; composable SQL Server table function; scalar function
  kept in the storage model (EF 6 does not import it). Storage types named as in the provider
  manifest (`storeTypeFor`: `int4` for Npgsql, `nvarchar(max)`). The official T4 templates
  ("EF 6.x DbContext Generator", in the kit) are written next to the EDMX.
  Validation by Entity Framework 6: the kit's `tools/edmx-check` (.NET 8) on the samples from
  its `edmx.samples.test.ts`. A refused EDMX throws `EdmxError` (`edmxUnreadable`,
  `edmxNotV3`, `edmxIncomplete`), translated by `describeError` (`errors.*`). The attached EDMX's path is kept by the diagram, otherwise by the
  connection (`store/edmx.ts`).
- **EF Core** (`@bestiaire/ef`, kit, tested there): `scaffoldEfCore` writes the code that
  `dotnet ef dbcontext scaffold` would produce (PascalCase names, singular classes, Fluent API,
  keyless views, navigations named after the foreign keys), plus functions and procedures as
  context methods (interpolated, hence parameterized, queries). CLR types per provider
  (`clrType`: DateOnly, PostgreSQL arrays…). Verification: the kit's `tools/efcore-check` compiles the
  samples from its `efcore.samples.test.ts` (nullability warnings as errors), builds the model and,
  against a real database, reads every entity and calls every method.
- **Database logos** (`src/assets/providers/`, devicon, MIT): on a theme-colored tile at large
  sizes, on their own at small sizes (`ProviderBadge`).
- **Execution** (`lib/actions.ts`): the UI splits the script according to the dialect
  (`lib/sql/split.ts`: strings, comments, `$$`, `GO`, one-line SQL*Plus commands
  (`sqlplusCommand`), SQL Server batch opened by DECLARE kept whole up to `GO` (its variables
  only exist within the batch), PL/SQL blocks and `/`, SQLite triggers, MySQL `DELIMITER` and
  BEGIN … END routines) and sends the statements one by one; console, history and results are
  updated as it goes. A statement that returns several result sets (SQL Server batch or
  procedure, MySQL / MariaDB CALL: `more` in `StatementResult` and `ExecOutcome`, each set kept
  separately by the engine) gives one result per set (`set` of the `Run`). Each result is a tab
  (`store/results.ts`, tested): when a run starts, the previous result sets stay (`keptRuns`),
  the same query from a previous run is replaced in place (`withRun`), up to `MAX_RUNS`;
  removed results are released in the engine. A plain read (`isQuery`) keeps its query
  (`query`): "+N rows" and "All rows" (`fetchMoreRows`, `fetchAllRows`) continue its read (see
  "Paged reads" under Engine) or, when the database no longer holds it, run it again with a higher
  limit, like the full export. MySQL: mysql_async's `next` reads the current set, then moves to the next one,
  until `is_empty`; with no set, the affected rows from the last OK packet. SQL Server: a batch
  that starts with DECLARE, BEGIN, IF, WHILE or SET is read as a query (`simple_query`) so that
  no set is lost, without the affected-row count that tiberius only gives through `execute`.
- **Oracle and SQL\*Plus scripts** (`lib/sql/sqlplus.ts`, `parseSqlPlus`): `runStatements`
  handles SQL*Plus commands itself, like SQL Developer, so that their messages follow the UI
  language: PROMPT writes to the console, EXEC becomes a `BEGIN …; END;` block,
  `WHENEVER SQLERROR EXIT | CONTINUE` overrides the "Stop script on first error" setting,
  EXIT / QUIT stops the run, SET, SPOOL, COLUMN… are ignored (with a notice, except REM, SET
  SERVEROUTPUT, SET VERIFY, SET CONCAT and SHOW ERRORS, which do not apply here). A called
  script (`@file`, `@@file`, `START file`; `.sql` appended when there is no extension) is read
  by `readSqlFile` (encoding detected), split, and its statements go to the front of the queue:
  `@@` is relative to the calling script, `@` and START to the worksheet's file (otherwise to
  the calling script); 20 levels at most; its arguments become `&1`, `&2`…
- **Substitution variables** (`lib/sql/substitution.ts`, Oracle): before it is processed, each
  statement (SQL*Plus commands included, except REM) has its `&name` references replaced, as in
  SQL*Plus, inside strings too but not in comments; a `.` ends the name (`&schema..table`).
  Values: DEFINE name = value, ACCEPT (input with its PROMPT and DEFAULT), arguments of a
  called script, `&&name` (value asked for, then kept); an undefined variable is prompted for
  (`askText`, once per statement), and cancelling stops the run. DEFINE alone lists the
  variables, UNDEFINE removes them, SET DEFINE OFF / ON / character changes or disables
  substitution. Per-session state (`substitutionsOf`): kept from one run to the next as in
  SQL*Plus, reset on reconnection.
- **Bind variables** (VARIABLE, PRINT; Oracle): declared by the UI (per-session state,
  `bindingsOf` in `lib/actions.ts`) and sent with each statement (`execute(…, binds)` →
  `execute_binds` of the `Driver` trait, Oracle only). The driver binds the ones the statement
  mentions (`bind_names`), with their type (NUMBER, BINARY_FLOAT / DOUBLE, VARCHAR2(n) /
  NVARCHAR2 / CHAR / NCHAR, 4000 by default, CLOB, NCLOB, REFCURSOR) and their value as text,
  then reads them back after execution (`StatementResult::binds`); an opened REFCURSOR
  (`OPEN :rc FOR …`) is read immediately and kept by the engine as a result, which PRINT shows
  in the grid only once (as in SQL*Plus, the cursor is then consumed). PRINT of a value,
  VARIABLE alone or `VARIABLE name`: console. Demo: `:name := expression` and `OPEN :rc FOR`
  emulated in blocks, values written into the queries (`inlineBinds`).
- **SHOW ERRORS and SPOOL**: SHOW ERRORS [type [schema.]name] reads ALL_ERRORS (`showErrors` in
  `lib/actions.ts`) for the named object, or the last one created in the session
  (`compiledObject` in `sqlplus.ts`, remembered even if the creation failed), and writes
  "line/column message" to the console. SPOOL file [APPEND] (`.lst` appended when there is no
  extension, path relative to the worksheet's file) copies the console output and the query
  results as aligned text (`formatTable` in `lib/sql/spool.ts`, every row of the result); the
  file is written at SPOOL OFF, at a new SPOOL and at the end of each run (the demo downloads it
  at SPOOL OFF only). SPOOL alone gives the status.
- **Text output: COLUMN and SET** (`lib/sql/spool.ts`, per-session settings: `textOf`): the
  text of a result (SPOOL) follows the SQL*Plus settings. COLUMN name HEADING (`|` splits the
  heading), FORMAT A20 (width, text wrapped onto the next line, or cut with TRUNCATED) or a
  number mask (`formatNumber`: 9, 0, `,`, `.`, `$`, FM; too large: `#`), NOPRINT, NULL,
  NEW_VALUE (substitution variable that receives the last row's value, `applyNewValues`),
  CLEAR, ON / OFF; COLUMN alone lists, CLEAR COLUMNS clears. SET accepts several options:
  LINESIZE (80; a wider record continues on the following lines, headings included), PAGESIZE
  (headings repeated on each page, 0: no headings; unset: once), HEADING, NULL, COLSEP,
  FEEDBACK (OFF: the "n rows fetched" reports do not go to the file), DEFINE, AUTOCOMMIT (ON,
  IMMEDIATE or n > 0: auto-commit, OFF or 0: manual; same path as the Auto / Manual button,
  `setAutoCommit` in `lib/transactions.ts`, which first has an open transaction committed or
  rolled back); SERVEROUTPUT, VERIFY, ECHO, TRIMSPOOL… do not apply and are silent, the others
  are reported. The results grid ignores them, like SQL Developer's.
  SHOW USER (`SELECT USER FROM dual`, otherwise the connection's user name), SHOW ALL and SHOW
  setting (`SHOW_SETTINGS` in `sqlplus.ts`: autocommit, colsep, define, feedback, heading,
  linesize, null, pagesize, serveroutput, spool) write the session state to the console, as
  SQL*Plus does.
- The Oracle driver keeps a fallback (PROMPT, EXEC, the others ignored silently) so that a
  SQL*Plus command is never sent to the server (ORA-00900). A PL/SQL creation with errors
  (ORA-24344, `last_warning`) is returned as an error with the lines from ALL_ERRORS.
- **Translated messages**: the engine never returns text in any language (error codes from
  `error.rs`, translated by `i18n/errors.ts`); the only free text comes from the server (errors,
  NOTICE, DBMS_OUTPUT) and from scripts (PROMPT).
- **Notification center** (`components/NotificationCenter.tsx`, `store/notifications.ts`,
  `lib/notifications.ts`, taken from Gitsune): `notify` (`store/toasts.ts`) adds each message
  to the history (`record`), `notify.flash` does not ("… copied"); failed statements
  (`runStatements`), connection failures and export failures are recorded there without a
  toast (the console already shows them), with their source (connection, tab, worksheet) to go
  back to it in one click. Repeats merged, 300 entries kept (`datanuki.notifications`), uncaught
  UI errors included (`installErrorLogging`, `lib/appLog.ts`). File log
  (`src-tauri/src/applog.rs`, tauri-plugin-log): `datanuki.log` in the OS log folder, 1 MB per
  file, 5 kept; errors sent by the UI (`log_frontend`, 60 per minute at most), panics; text
  scrubbed (credentials in URLs, `Password=` / `Pwd=` in connection strings, `IDENTIFIED BY`,
  authorization headers). `open_log_dir` opens the folder.
- **Transactions** (`lib/transactions.ts`, `TransactionControls` in `Workspace.tsx`):
  `set_auto_commit`, `in_transaction`, `commit`, `rollback` of the `Driver` trait. Manual
  commit: Oracle through OCI (left without auto-commit: the connection, shared with
  cancellation, can no longer switch; in auto mode the driver commits after each change), MySQL
  through `autocommit = 0`; PostgreSQL, SQL Server, SQLite and DuckDB emulate it with a BEGIN
  before the first statement that modifies data (`opens_transaction` in `driver.rs`, like psql:
  not for reads, nor VACUUM, CREATE DATABASE…). State: `@@TRANCOUNT` (SQL Server),
  `dbms_transaction.local_transaction_id` (Oracle), statement tracking elsewhere
  (`transaction_keyword`: BEGIN, COMMIT, ROLLBACK; MySQL DDL that commits). The state is reread
  after each run; closing a tab, disconnecting, deleting the connection or switching back to
  auto-commit with an open transaction asks whether to commit or roll it back. Closing the
  window: the contract's `onCloseRequested` (`confirmQuit`); Tauri waits for the answer, then
  destroys the window (`core:window:allow-destroy` permission); the demo only has the browser's
  generic `beforeunload` warning. macOS: the default menu's "Quit" (⌘Q) is replaced by an item
  that closes the window (`src-tauri/src/menu.rs`), hence the same confirmation. "Quit" from
  the Dock, logout, Mac shutdown: `terminate.rs` adds `applicationShouldTerminate:` to tao's
  delegate (`TaoAppDelegateParent`, Objective-C runtime through objc2), which cancels
  termination and closes the window the same way.
- **Single instance**: `tauri-plugin-single-instance`, registered first in
  `src-tauri/src/lib.rs` (as in Gitsune). A second launch stops before creating its window and
  state (two processes would write the same `connections.json`, `workspace.json`…); the
  running instance brings its window up (`show_main`: restored if minimized, shown, brought to
  the front).
- **Virtualized lists** (object tree, grid, `@tanstack/react-virtual`): only the visible rows
  are drawn.
- **Column filters, layout and record view of a result** (`lib/gridFilters.ts`,
  `lib/gridLayout.ts`, both tested; `ResultGrid`): filters apply in the interface, to the rows
  read; `useDeferredValue` keeps typing smooth on large results. Widths and order are kept in
  local storage (`store/gridLayouts.ts`) under a digest of the query, never its text. The data
  keeps its column indexes: only the drawing, the selection and the copies follow the displayed
  order. The record view is the same component as the grid, so the selection, the filters and
  pending edits survive the switch.
- **Themes**: CSS variables per palette (`data-palette`) and family (`data-kind`) on `<html>`
  (taken from Gitsune); the editor and syntax highlighting use the same variables. Accent of
  the Datanuki themes: the blue of the icon background (`#3d82f0`, darker in light themes to
  stay readable). High contrast (taken from Makeneko): `useHighContrast` picks the
  `high-contrast-*` palettes according to the setting or the system (`prefers-contrast`,
  `forced-colors`), ignores the custom accent and sets `data-focus="strong"` (thick focus
  outline).
- **utPLSQL unit tests** (Oracle; `lib/utplsql.ts`, tested on a real utPLSQL 3.2.3 output in
  `lib/utplsqlSamples.ts`; `lib/utplsqlActions.ts`, `store/unitTests.ts`, dock panel `tests`,
  `components/workspace/UnitTestsPanel.tsx`): no engine code. `SELECT ut.version()` tells
  whether utPLSQL is reachable; `ut_runner.get_suites_info(owner, NULL)` (named columns,
  `DISABLED_REASON` dropped for versions before 3.1.11) gives the tree by suite path;
  `SELECT * FROM TABLE(ut.run(ut_varchar2_list('OWNER:path', …), ut_realtime_reporter()))`
  runs suites, contexts or tests in utPLSQL's autonomous transaction, as a named run
  (`utplsql`, extra connection when the worksheet is busy, cancellable alone). Each row is
  one XML event (or a line of a long one): `readRun` keeps `post-test`, `post-suite` and
  `post-run` (counters, duration, failed expectations, error stack, server output).
  "Open the code" uses `openSource` with a cursor position (`procedureOffset`, body first).
  Columns read by levels (`SUITE_LEVELS`: `TAGS`, then `DISABLED_REASON`, then the base) for
  older versions; "everything" runs the schema by name (a path without tests of the chosen tag
  fails with ORA-20204); `failedTests`, `withTag`, `suitesForPackage` (the package or its
  `TEST_` / `UT_` packages: tree menu and package worksheets, `runPackageTests`) and
  `junitReport` (JUnit XML export) are tested. Live progress would need row-by-row streaming
  from the engine: `get_lines` deletes what it reads, so polling another session is fragile.
  Demo: `demoUtplsql.ts` (HR schema of the Oracle connection, package `TEST_SALARY`).
  **Setup assistant** ("Prepare tests…", `UtplsqlSetupDialog`, `lib/utplsqlSetupActions.ts`,
  scripts in `lib/utplsqlSetup.ts`, tested): utPLSQL in its own schema, test packages in a
  dedicated schema (`APP_TESTS`) so the application schema never holds test objects (a
  pipeline rejecting invalid objects fails when tests reach a database without utPLSQL).
  Sources from the engine (`src-tauri/src/utplsql_kit.rs`, tested: `utplsql_download` fetches
  the latest `utPLSQL.zip` and checks it against `utPLSQL.zip.sha256` with ring; `utplsql_open`
  copies a folder or unpacks a chosen .zip, zip-slip safe and size-bounded, into the app cache,
  where `install_headless.sql` can write its temporary spool). The official script runs
  unchanged through the SQL*Plus emulation of `runStatements` in a tab of the administrator
  connection: its arguments come from `RunOptions.defines`, the password ones listed in
  `secrets` are masked in the console, history, notifications, stored runs and first result
  rows, and forgotten afterwards. `testSchemaScript` creates (or re-passwords) the test user,
  grants per object type (`GRANTS`, one failure per object reported through DBMS_OUTPUT) and
  synonyms, then locks the utPLSQL owner when the assistant installed it. Checked end to end
  on Oracle 23ai (install, grants, synonyms, tests run as the test user after the lock).
- **Azure SQL firewall** (`src-tauri/src/azure.rs`, tested on the formats; `lib/azureFirewall.ts`,
  tested; `AzureFirewallDialog`): the refusal (error 40615) is recognized from the message
  (`firewallBlock`: server and IP seen by Azure). The engine finds Azure CLI (`az.cmd` on
  Windows, usual install folders), reads `az account show` / `az account get-access-token
--resource https://management.azure.com/` (the token never reaches the UI), finds the server
  through Azure Resource Graph (one query across subscriptions, subscription name joined) and
  creates the rule with `PUT …/Microsoft.Sql/servers/{server}/firewallRules/{name}`. Commands
  `azure_status`, `azure_login` (`az login`, browser), `azure_find_server`,
  `azure_add_firewall_rule`; errors `azureCliMissing`, `azureLogin`, `azureServerNotFound`,
  `azureForbidden`, `azureRequest`. The dialog then retries the tab's session (or the
  connection check) every 15 s for up to five minutes. Demo: connection "Bibliothèque —
  staging" (`azureFirewall` in `demoData.ts`), refused until a rule is added.
- **Third-party licenses** (Settings › About; `scripts/lib/notices.ts`, tested; `LicensesDialog`):
  most licenses ask that their notice come with binary copies. The list is composed when the UI is
  built, by a Vite plugin (module `virtual:licenses`), rather than committed: nothing to update when
  a dependency changes, and no stale version. Crates of every shipped target (`cargo tree`, without
  build and test dependencies; license files read in their sources, nested third-party code
  included), npm packages (`package-lock.json`), compiled C / C++ code, Android libraries and logos.
  A crate published without its license file takes that of a crate of the same repository, else the
  standard text (`scripts/notices/`) with its authors. What no manifest describes is declared in
  `scripts/lib/noticesNative.ts`; a folder of DuckDB's `third_party` or a Maven group missing there,
  like any component without a license or its text, fails `npm run build` and `npm test`. Identical
  texts are kept once; the dialog and its texts (1.6 MB, 180 KB compressed) are a separate chunk
  read when the window opens. Hence Cargo is needed to build the UI, and a change of `Cargo.lock`
  runs the UI job of the CI.

## Bestiaire kit

Code shared with the other applications of the suite comes from the **Bestiaire kit**,
submodule `vendor/bestiaire` (repository `MrBiggleux/bestiaire`, `docs/KIT.md`; decision 19 of
Baku's ADR 0018). After a clone: `git submodule update --init`.

- **`@bestiaire/ef`**: Entity Framework 6 EDMX (generation, update keeping renames, designer
  diagrams, refactoring, T4 templates) and EF Core code, formerly `src/lib/edmx/` and
  `src/lib/efcore/`, with their tests and the `tools/edmx-check` / `tools/efcore-check`
  validation tools. They read a **neutral schema model** (`DbTable`, `DbColumn`, `DbRelation`,
  `DbRoutine`, `DbProvider`): Datanuki's engine types have the same shapes and pass as they are,
  `src/lib/schemaModel.ts` checks it at compile time. `quoteIdent` / `qualifiedName` are
  written there too (`lib/sql/ident.ts` re-exports them, next to `selectTop`).
- **`@bestiaire/diagram`**: the pure diagram code, formerly `src/lib/diagram/` (layout,
  alignment, SVG, validation, EDMX sync) and the undo stack of `store/diagramHistory.ts`. The
  view (`components/diagram/`) stays in Datanuki; a store-free ER canvas is the kit's next step,
  shared with Baku (keyboard navigation and list view).
- **`bestiaire-terminal`** and **`@bestiaire/terminal`** (Terminal panel, #112): the crate
  runs a program in a pseudo-terminal (`portable-pty`: ConPTY on Windows, pty on macOS and
  Linux), streams its output and takes input and size; the package keeps an xterm.js emulator
  outside React (`TerminalView`, attached by `<TerminalHost>`), reads its colors from the theme
  (`--terminal-*` in `themes.css`) and handles copy and paste keys. The crate is the first Rust
  dependency on the kit: `path = "../vendor/bestiaire/crates/bestiaire-terminal"` in
  `src-tauri/Cargo.toml`, desktop targets only. Datanuki's side: `src-tauri/src/terminal.rs`
  (profiles asked by id, never a command line; `DATANUKI_TERMINAL=off`), `lib/terminal.ts`
  (tested: labels, keys left to the application), `lib/terminalActions.ts`,
  `store/terminals.ts`, `TerminalPanel` (loaded with `React.lazy`), demo shell
  `lib/backend/demoTerminal.ts` (tested). SQL*Plus connected to a saved Oracle connection uses
  the kit's `Prompt`: the command line (`datanuki_core::sqlplus`) never carries the password, the
  engine writes it at SQL*Plus's prompt (in the language of `NLS_LANG`) once the terminal's echo is
  off. It is the password the tab's session was opened with, kept by the engine, otherwise the
  keyring's; the UI only names the session. The other databases'
  tools (psql, sqlcmd, mysql / mariadb, sqlite3; `datanuki_core::dbcli`) get it through their
  environment (`PGPASSWORD`, `SQLCMDPASSWORD`: a process's environment is readable by its own
  account only) or the same prompt answer (mysql), never their command line. "Run in SQL*Plus"
  passes a script, not a command: a `.sql` file the UI may read, or a worksheet's text written to
  SQL*Plus's start file (after the current schema), which SQL*Plus alone reads.
- **`@bestiaire/seasons`**: seasons and holidays, Datanuki's former festive themes
  (`lib/festive.ts`, `components/Snowfall.tsx`, `FestiveLogo.tsx`) moved to the kit and made
  dynamic: the occasion of the day (Christmas, New Year, Western or Orthodox Easter, otherwise
  the astronomical season, southern hemisphere), `<SeasonalSky>` (canvas particles, rare
  passers, Konami burst), `<SeasonalAccessory>` (logo accessory, shapes in `ACCESSORIES` for the
  window icon) and `seasons.css`. Datanuki keeps its settings, texts and colors: the "Seasons"
  themes (`seasonal-dark`, `seasonal-light`) apply one palette per occasion
  (`seasonal-<kind>-<occasion>` in `themes.css`, with the sky's `--season-*` variables),
  `lib/seasons.ts` decides the occasion and whether the sky moves (never without animations, in
  light display or with reduced motion), `components/seasons/` mounts the sky, the greetings
  and the logo, `lib/seasonIcon.ts` draws the window icon with the accessory.
- Resolution: alias `@bestiaire/*` → `vendor/bestiaire/packages/*/src/index.ts`
  (`vite.config.ts`, `paths` of `tsconfig.app.json`); the packages are TypeScript sources
  checked with Datanuki's own options. Their dependencies are peers installed by Datanuki
  (`@xmldom/xmldom`); the T4 templates are imported with Vite's `?raw`.
- Rules: a fix to shared code goes to the `bestiaire` repository, then the submodule is bumped
  (`build(kit): …`); never a change in `vendor/`. ESLint, Prettier and Vitest ignore `vendor/`;
  Cargo excludes it (`exclude = ["vendor"]`). CI reads the submodule without a token (the
  `bestiaire` repository is public): UI and Rust jobs of `ci.yml` and the build job of
  `release.yml`.

# Datanuki — notes for agents

Desktop database client (the fast equivalent of SQL Developer): Tauri 2 + React 19 /
TypeScript (Vite) + Rust engine. Windows, macOS and Linux. See docs/ARCHITECTURE.md.

- Engine: `crates/datanuki-core` (no Tauri, testable on its own): drivers SQLite (rusqlite),
  PostgreSQL (tokio-postgres), SQL Server (tiberius: cancellation by TDS Attention,
  connection checked after being idle and reopened if dropped), Oracle (crate `oracle`, Instant
  Client loaded at run time), MySQL and MariaDB (mysql_async), DuckDB (crate `duckdb`, compiled
  into the application: slow on the first build), read-only Salesforce (`drivers/salesforce.rs`:
  REST API through reqwest, SOQL, describe; OAuth "device" flow: `device_start` / `device_poll`,
  refresh token in the keyring like a password, `salesforce-grant:` in `commands.rs`; editor
  dialect `soql`, `lib/sql/codemirror.ts`; _Query Plan_ read by `plan::parse_salesforce`,
  candidate plans and `PlanNode.chosen`; tested against a fake local API; docs/SALESFORCE.md)
  behind the `Driver` trait (`driver.rs`); sessions and paged results (`session.rs`; named runs
  per worksheet `execute_run` / `cancel_run`, extra connection `Worker::Extra` when the
  worksheet's own one is busy, in auto-commit; catalog read on separate connections,
  `Catalog` / `reader()`: every new catalog-reading method goes through it), normalized and
  analyzed execution plans (`plan.rs`; reads `PlanBuffers`, SQL Server `MissingIndex`, Oracle real plan
  `real_plan` through V$SQL_PLAN_STATISTICS_ALL; UI `lib/planCompare.ts`, `lib/indexAdvice.ts` tested,
  `PlanCompare`, plan history `plans` of `store/results.ts`; statistics of an actual plan
  `Plan.statistics` / `StatKind` read per database (`V$MYSTAT`, showplan XML, BUFFERS / WAL, session status),
  `lib/planStats.ts` tested (units, reads per table), `PlanStatistics`; graph view `lib/planGraph.ts` tested,
  `PlanGraph`, choice kept by `store/planDisplay.ts`; a new `StatKind`: `types.ts`, unit, `plan.statistics`
  names and hints), CSV / Excel / Parquet export (`export.rs`, `parquet.rs`). Tauri commands, saved
  connections and keyring: `src-tauri/src/`.
- iPad version (experimental, docs/IOS.md): Tauri iOS target, Xcode project in
  `src-tauri/gen/apple` (team in `bundle.iOS` of `tauri.conf.json`), `npm run ios:build`;
  desktop-only code behind `cfg(desktop)` (single instance, window state, menu, folder picker);
  no Oracle (no Instant Client for iOS). Built locally only, never in CI. TestFlight / App Store:
  `npm run ios:testflight`, `datanuki_iOS/PrivacyInfo.xcprivacy` (a new use of an API watched by Apple: its reason
  there), iPad only.
- Android tablet version (experimental, docs/ANDROID.md): Tauri Android target, Gradle project in
  `src-tauri/gen/android`, `npm run android:build` (arm64 APK). `Native.kt` (Keystore, pickers, opening a file
  elsewhere; one method, called by `src-tauri/src/android.rs` through JNI), `MainActivity.kt` (insets and
  keyboard told to the page: `lib/androidInsets.ts`, tested), back gesture `lib/backButton.ts` (sends Escape;
  a new layer closed by Escape: `LAYERS`; demo: window event `datanuki:back`). Passwords: `vault` in `secrets.rs`
  (never `keyring::Entry` elsewhere: on Android it would forget everything). Chosen files: `documents.rs` (tested:
  working copy of a `content://` document, `refresh` before reading, `publish` after a save, `deliver` after an
  export; databases imported once): a new command writing a chosen file calls one of them. HTTP clients:
  `drivers::tls::http_client()`, never a bare `reqwest::Client::builder()`. CI job `android`: `scripts/android-smoke.mjs`
  on an emulator. Published APK: `scripts/android-release.mjs` (rules tested in `scripts/lib/android-release.mjs`),
  job `android` of `release.yml`, never without the author's key; new versions announced by the module `apk` of
  `updates.rs` (tested; `UpdateInfo.download` opened in the browser, nothing when the Play Store installed it).
- Privacy: `docs/PRIVACY.md` (linked from Settings › About, required by the stores): a new outside service is added
  there. `npm run licences` (`scripts/licences.mjs`): no GPL dependency in the tablet builds.
- Bestiaire kit: submodule `vendor/bestiaire` (`git submodule update --init` after a clone;
  `vendor/bestiaire/docs/KIT.md`): `@bestiaire/ef`, `@bestiaire/diagram`, `@bestiaire/terminal`
  and `@bestiaire/seasons` (TypeScript
  alias `@bestiaire/*` in `vite.config.ts` and `tsconfig.app.json`; their dependencies
  `@xmldom/xmldom` and `@xterm/*` are installed by Datanuki), crate `bestiaire-terminal`
  (Cargo `path` dependency of `src-tauri`). Shared code is fixed in the `bestiaire`
  repository, then the submodule is bumped (`build(kit): …`); never a change in `vendor/`.
  ESLint and Prettier ignore `vendor/`; Cargo `exclude = ["vendor"]`. CI: `submodules: true`,
  no token (the `bestiaire` repository is public), for the UI and Rust jobs (Cargo reads the kit
  crate) and the release. Docs: "Bestiaire kit" in docs/ARCHITECTURE.md.
- UI: `src/` (zustand, CodeMirror 6, @tanstack/react-virtual, motion, lucide-react).
  Visual Studio-style dockable panels, tab groups per zone (left, right, below the editor,
  bottom `footer`; shares normalized by `groupShare`, taken from Makeneko and Loginu: fix them
  together): `lib/docking.ts` (tested), `store/layout.ts`, `components/workspace/Dock.tsx`;
  new panel: `TOOL_PANELS`, `PANEL_INFO` (`dockMenu.tsx`), its content in `Workspace`
  (`DockContent`). The UI ↔ engine contract is `src/lib/backend/index.ts` +
  `src/lib/types.ts`; keep `tauri.ts`, `demo.ts` and the Rust commands
  (`src-tauri/src/commands.rs`) aligned. Rust types are serialized in camelCase (enums in
  kebab-case).
- AI helpers (off by default, docs/AI.md): `src-tauri/src/ai.rs` (providers, streaming,
  `sql_prompt` instructions), `copilot.rs` (models of the subscription asked to the CLI's ACP server,
  `copilot_models`; real CLI: ignored test, `DATANUKI_TEST_COPILOT`), `assist.rs` (commands, `DATANUKI_AI` policy, keys in
  the keyring); UI `lib/assist.ts`, `store/assist.ts`, `lib/aiContext.ts` (structure read in
  the background by `lib/schemaIndex.ts`, batched snapshot from `compare.rs`),
  `lib/aiActions.ts`, answer history per connection (`src-tauri/src/answers.rs`,
  `store/aiAnswers.ts`, `AssistantPanel` views; free chat: `ChatView`, `askChat`, task `chat` /
  `SqlTask::Chat` with the conversation's previous exchanges), `lib/aiModel.ts` (EF models and diagrams),
  `lib/aiComments.ts` (proposed comments, `CommentsDialog`), demo `demoAi.ts`. Layer taken from
  Makeneko and Gitsune: fix all three together. Never send database data to the model: the
  structure only, except the opt-in data sample of "Write with AI" and the chat (setting
  `aiSamples`, per-sheet choice `useAiSampleChoice`; `lib/aiSamples.ts` tested: first rows of the
  tables involved, sensitive columns masked; `readSamples` in `lib/aiActions.ts`, `samples` of
  `SqlRequest`; forbidden on a machine by `DATANUKI_AI=nodata`, `AiPolicy.noData`, dropped by
  the engine in `within_policy`). Chat conversations: `thread` of the chat task, `chatThreads` /
  `currentThread` in `store/aiAnswers.ts` (tested), list `ChatThreadList`.
- `npm run dev` runs the UI in a browser with the demo engine (`demo.ts`: real SQLite databases
  in WebAssembly through sql.js, presented as SQL Server, PostgreSQL, Oracle and SQLite): handy
  for development and screenshots (`npm run screenshots`: independent scenes, `SCENES` in
  `scripts/screenshots.mjs`, `DATANUKI_SHOTS=oracle,mysql` for some of them; a failing scene leaves
  `erreur-<scene>.png`).
- Saved worksheets (`lib/worksheetActions.ts`) and .sql files (`lib/fileActions.ts`, encoding
  detected and preserved by `src-tauri/src/files.rs`); a worksheet is linked to one or the other
  (`savedId` or `file`), `savedSql` flags changes. Tabs and worksheets kept by the engine
  (`workspace.json`, `src-tauri/src/workspace.rs`, `store/tabs.ts`), linked worksheets saved
  automatically: `lib/autoSave.ts`. Unless asked otherwise, a file opens in the "Files" tab (tab
  without a connection, `connectionId` null), with the worksheet's dialect
  (`lib/sql/dialect.ts`); new database: `Provider` (Rust and TS), `PROVIDER_DIALECTS`, logo in
  `src/assets/providers/`, translations, demo.
- Design windows (`components/designer/`): the SQL is produced by `lib/ddl/` (tested, per
  dialect; comments: `comment.ts`, read by `Driver::comment` and `ColumnInfo.comment`) and run
  by `lib/ddlActions.ts`. A table's design is read in parts (`Driver::table_design_part`,
  `DesignPart`: indexes, foreign keys, CHECK, each on its own reading connection; network
  drivers: `design(parts)`), columns shown first; `TableDesigner` always in a worksheet,
  never a modal (`Sheet.design`, with the diagram's `foreignKey` / `tab`; `openTableDesign` in
  `lib/worksheetActions.ts` for every entry point, `isEditorSheet`). Triggers of a table: part
  `DesignPart::Triggers` (never in `ALL` nor in the comparison), `Driver::table_triggers` (`TriggerInfo`, one
  query per driver; SQLite header read by `parse_trigger_header`), tab `TriggerList`, `lib/ddl/trigger.ts`
  (tested: enable / disable / drop added to the designer's script, template of a new trigger). Optimizer statistics of a table (last
  gathered, rows, stale): `Driver::table_stats` (`TableStats`), command `table_stats`,
  `lib/tableStats.ts` (tested: latest date, warning, gathering script per database),
  `TableStatsBar`. Column defaults are SQL
  expressions (Oracle `data_default` without virtual columns, `mysql_default`,
  `unwrap_parens` for SQL Server in `drivers/mod.rs`); MySQL / MariaDB `ON UPDATE`:
  `ColumnInfo.onUpdate` (`mysql_on_update`), `ColumnDraft.onUpdate`, `onUpdateFor`.
  Diagrams: `components/diagram/`, saved by the engine
  (`diagrams.json`, `src-tauri/src/store.rs`); layout, alignment, SVG export, validation, EDMX
  sync and the undo stack come from `@bestiaire/diagram` (kit), `store/diagramHistory.ts` keeps
  the per-diagram store. EDMX (Entity Framework 6) and EF Core code: `@bestiaire/ef` (kit,
  tested there); an update only touches the differences of the conceptual model, to keep
  renames made in Visual Studio (or approved from the AI: `applyModelChanges`). Datanuki's
  types (`ColumnInfo`, `Relation`, `RoutineParameter`, `Provider`, `DiagramNode`) have the
  shapes of the kit's neutral model (`DbColumn`, `DbRelation`… ; checked by
  `lib/schemaModel.ts`): change both together. EDMX errors are coded (`EdmxError`,
  `errors.edmx*`). A fix to these libraries goes to the `bestiaire` repository, validated there by
  EF itself (`tools/edmx-check`, `tools/efcore-check`, .NET 8; `docs/KIT.md`, section
  `@bestiaire/ef`), then the submodule is bumped.
- Schema and data comparison: engine `compare.rs` (batched snapshot: `Driver::schema_design`,
  `schema_sources`; streamed data: `Driver::scan`, `Matcher`), UI `lib/compare/` (tested:
  differences, scripts), `lib/compareActions.ts`, `components/compare/`; new driver: replace
  these methods with batched queries. Schema as files (issue #9): `lib/schemaFiles.ts` (tested:
  stable `datanuki-schema.json` + one `.sql` per object, `KIND_FOLDERS` mirrored by `FOLDERS` of
  `src-tauri/src/schema_folder.rs`, tested), commands `write_schema_folder` /
  `read_schema_folder`, schema menu "Export as files…" (`SchemaExportDialog`,
  `lib/schemaFileActions.ts`), folder side of a comparison (`CompareSide.folder`, `chooseFolder`,
  `limitSnapshot`). Reference data (phase 2): `lib/referenceData.ts` (tested: `data/<table>.json`,
  one row per line sorted by key, at most `MAX_REFERENCE_ROWS`, binary columns dropped, masked
  tables refused, never written; `referencePlan` for a folder side), read on a separate session
  (`querySession`), `ManifestTable.data`, `folderData`, `SideState.reference`, folder rows matched
  in the UI by `matchRows` (`lib/compare/rows.ts`, mirror of the engine's `Matcher`,
  `dataAvailable`). Report `lib/compare/report.ts` (tested: blocks rendered as Markdown or as a
  self-contained HTML page with system colors, differing rows; `saveReport`).
- Connection strings: `lib/connectionString.ts` (tested, field extraction; written back from the
  fields by `buildConnectionString` / `stringFormats`, tested both ways in
  `connectionStringBuild.test.ts`: "Copy string" menu and "From the fields" of `ConnectionDialog`,
  password only when typed in the window) and
  `ConnectionConfig.connectionString` (kept as is, without the password) read by each network
  driver (`config_from_string` / `opts_from_string`, tested); new driver: both. Current schema of
  a connection: `ConnectionConfig.schema`, applied by `driver::connect` (`Driver::use_schema`)
  to every connection, catalog included. Displayed schemas: `connectionFilter` in
  `lib/schemaFilter.ts` (by default only the current schema for Oracle or a fixed schema; "Show
  all" saves `ALL_SCHEMAS`). Oracle service name or SID: `ConnectionConfig.sid` (descriptor
  built by `address` in `drivers/oracle.rs`, mirrored by `sidDescriptor`; imports set it, never
  a note). Oracle TNS aliases: engine `tns.rs` (tested: `tnsnames.ora` read
  with its `IFILE` includes, usual locations, folder of the settings via `set_tns_directory`; an
  alias connection string replaced by its descriptor in `Login::new`), commands `tns_file` and
  `set_tns_directory`; `lib/tns.ts` (tested: alias, summary, alias kept or direct connection),
  "TNS alias" mode of `ConnectionDialog`, `tnsnames` import tool (`withTnsChoice`), setting
  `tnsDirectory`.
- Home: nested folders (`folder` = "a/b"), tags (`tags`), list view and statistics:
  `lib/connectionList.ts` (tested; tiles sorted by name, pinned first, in `folderTree`),
  `lib/folderActions.ts`, `components/home/`. Bulk actions: `lib/homeSelection.ts` (tested:
  toggle, Shift range in the displayed order `displayOrder`, folder state, tags of the
  selection), `store/homeSelection.ts` (`selectionClick` for tiles and rows), `SelectionBar`
  (+ `SelectBox`, `FolderSelect`), `lib/connectionBulk.ts` (one `saveMany` / `removeMany` of
  `store/connections.ts`, `deleteConnections` also for the single menu); dragging a ticked
  connection moves the selection (`kind: 'selection'` of `store/homeDrag.ts`, `dragSelection`). Connection
  checks: engine `check.rs` (`needs_password`, mirrored by `needsPassword` in `types.ts`),
  command `check_connections`, `store/health.ts`, `ConnectionCheckDialog`.
- Jump List (Windows) and Dock menu (macOS): tasks, pinned connections (`pinned` of
  `store/connections.ts`, local storage; pin button of the home tile, first in their folder by
  `folderTree`) and recent ones: `lib/launcher.ts` (tested), `lib/launcherActions.ts` (sync on
  change, actions run once connections and tabs are ready, `startLauncher` in `main.tsx`);
  engine `src-tauri/src/launcher.rs` (`--launch=…` arguments, tested; `PendingLaunch` /
  `take_launch` for the first launch, event `datanuki://launch` from the single-instance
  plugin), `jumplist.rs` (`ICustomDestinationList`, COM on its own thread, no explicit
  AppUserModelID), `dock.rs` (`applicationDockMenu:` added to tao's delegate like
  `terminate.rs`); command `set_launcher`; demo: window event `datanuki:launch`. Windows and
  macOS code is only type-checked on Linux (`cargo clippy --target …` of a scratch crate).
- Importing connections from other tools: `lib/connectionImport/` (tested, fictitious files in
  `samples.ts`, never a real file), usual locations in `src-tauri/src/imports.rs`,
  `ImportConnectionsDialog`; new tool: `ImportTool`, `detectTool`, reader, locations. Found
  passwords (decrypted or read: SQL Developer, DBeaver, SSMS, Workbench, `.pgpass`) stay in the
  engine (`import_vault.rs`): companions carry `import-secret:` tokens only
  (`ImportedConnection.secret`), swapped by `save_connection`, forgotten when the window closes
  (`forget_import_secrets`); never return a third-party password to the UI. Encrypted
  SQLcl / SQL Developer archive (`.backup`): `src-tauri/src/sqlcl_archive.rs`, tested on
  `src-tauri/testdata/sqlcl-exemple.backup` (fictitious, produced by SQLcl).
- Encrypted sharing of connections (text, QR code, `.dnk` file): `DNK1.…` for a single one, still read by
  versions before 0.10, `DNK2.…` for several (never change `DNK1`); engine `src-tauri/src/share.rs`
  (key from `environment.rs`, encrypted expiry, tested; same formats as `demoShare.ts`, a text
  from one opens in the other), commands `share_connections`, `inspect_share`, `import_share`
  (`SharePick`: connections chosen and renamed; passwords read from and returned to the keyring by the
  engine, never to the UI; the SSH tunnel's secret is never shared); `lib/share.ts` (tested: passphrase, pasted
  text or file `readShareFile`, QR through qrcode-generator up to `MAX_QR_LENGTH`, image reading
  through jsQR loaded on demand, `uniqueNames`), `ShareConnectionsDialog` (connection and folder menus,
  `SelectionBar`), `ImportShareDialog`.
- Splitting scripts into statements (`src/lib/sql/split.ts`, tested): UI side, for "run the
  statement under the cursor"; `;` optional (`implicitEnd`: blank line or a line starting a
  new statement, never inside parentheses, a block or after/before a continuation word); the engine runs one statement at a time. SQL*Plus commands
  (PROMPT, `@file`, EXIT…): handled by `runStatements` (`lib/sql/sqlplus.ts`); DESC / DESCRIBE
  translated into dictionary queries by `lib/sql/describe.ts` (tested: object resolved through
  synonyms, then columns, arguments or type attributes shown in the grid). Editor: go to
  definition (`lib/sql/definition.ts` tested, `lib/definition.ts`,
  `workspace/definitionLinks.ts`), upper case while typing (`lib/sql/keywordCase.ts`),
  formatting (`lib/sql/format.ts`, sql-formatter loaded on demand; `formatInEditor` in
  `lib/editors.ts`), compound keywords (`lib/sql/phrases.ts`, tested), Oracle dictionary
  views in completion (`TableColumns.system`, read once per connection), JOIN ON conditions (`joinConditions` in `lib/sql/complete.ts`), column values in
  `WHERE col = '…` (`lib/sql/values.ts` tested: context, table, DISTINCT query per database,
  case and accents ignored by `fold` and per database: collation, TRANSLATE, `strip_accents`;
  `lib/valueCompletionActions.ts`: named run `complete-values` in the tab's session, cancelled
  after 3 s, cached a minute; setting `valueCompletion`; other sources silent inside a string), wrapped
  PL/SQL (`lib/sql/unwrap.ts`, tested on Oracle's samples). Functions, procedures, packages and
  their members: `Driver::routines` (Oracle: ALL_PROCEDURES + ALL_ARGUMENTS, `routine_rows`
  tested; elsewhere, the tree), command `routines`, `TabSession.routines`, `routineSources` in
  `SqlEditor`, `packageAfterDot` in `lib/sql/complete.ts`. Constant packages:
  `lib/sql/packages.ts` (tested: constants and members of the specification, `PKG.CONSTANT`
  replacement), `store/constants.ts` (packages marked, or unmarked despite a pattern, per
  connection; shared patterns `constantPatterns` in the settings, `lib/constantPatterns.ts`
  tested, `hooks/useConstantPackages.ts`), `lib/constantActions.ts` (`withConstants` at run
  time). The engine never returns text to display: error codes.
- Built-in help (F1, ⌘⇧? on macOS; taken from Makeneko): content as data per language
  (`src/help/fr.ts`, `en.ts`, `sr.ts`, same topics and blocks, `help.test.ts`; `{key:run}` for a
  shortcut of `SHORTCUTS`, `shortcutNames` for each), window `components/help/HelpDialog.tsx`,
  guided tour `TourDialog` on first launch, release notes read from `CHANGELOG.md`
  (`lib/releaseNotes.ts`, in English, maintained by hand: no release-please; also read by
  `npm run publication`) and shown after an update (`store/onboarding.ts`); translated in
  `src/help/changelog/fr.md` and `sr.md` (taken from Gitsune: same versions, sections and items
  in the same order, checked by `releaseNotes.test.ts`; `releaseNotesIn` / `TRANSLATED_RELEASES`
  in `src/help/index.ts`; a version not translated yet shows in English with a note). The update
  window reads the same files at the release's tag (`release_notes` / `notes_between` in
  `updates.rs`, raw.githubusercontent.com; release text otherwise). New visible feature: a line
  in CHANGELOG.md and in both translations, and the relevant help topic (all three languages).
- Record linked by a foreign key (cell button, cell menu): `lib/foreignKeys.ts` (tested: result
  columns carrying a key of the query's tables, record query), `hooks/useResultLinks.ts`
  (relations read with autocompletion), card `workspace/LinkedRecord.tsx` (read on demand in the
  tab's session, step-by-step navigation).
- Object definitions (Oracle spec / body, compile errors): `DbObject.parts` (`ObjectPart`, spec and body with
  their own `invalid`, packages and types that have a body), `Driver::source_part` / `compile_state`
  (`CompiledUnit`), `part` of the `object_source` command, command `compile_state`; tree rows `part`,
  `openSource(tabId, object, { part, at, preview, into })` in `lib/actions.ts`: preview sheet
  (`Sheet.preview`, one per tab, `pinSheet` on edit, run, save, rename), a sheet whose text differs
  from `SheetSource.digest` is never overwritten. Errors placed in the text by `lib/sql/compileMarks.ts`
  (tested: ALL_ERRORS lines count from the type keyword, a trigger's from DECLARE / BEGIN),
  `lib/compileActions.ts` (read when a definition is shown, after a CREATE, after a recompile; never imports
  `actions.ts`), `store/compile.ts`, `workspace/compileMarks.ts` (editor marks), `CompileErrors`; demo
  `demoCompile.ts` (a unit reading `payroll_rules` does not compile).
- Code folding: `lib/sql/folds.ts` (tested: sections of a text per dialect), `workspace/sqlFolding.ts`
  (ranges mapped while typing, recomputed after a pause; `editorLanguage` of `lib/sql/codemirror.ts` drops
  lang-sql's own folding, wrong in PL/SQL), keys `foldToggle` / `foldAll` / `unfoldAll`.
- Object status in the tree (disabled, invalid, compilation errors, unusable, not validated, stale): read with the
  objects (`DbObject.invalid` + `DbObject.states`, `ObjectState`, written by the catalog queries and set by
  `DbObject::state`; Oracle: `INDEX_STATE` since ALL_OBJECTS calls an unusable index VALID, `mark_errors` tells
  errors from "to recompile"), `lib/objectState.ts` (tested: `STATUS_CHOICES` per database, `statusesOf`,
  `filterObjects`), `StatusMarks`; filter `statuses` of `store/tree.ts`; constraints, keys and indexes with a
  status for the whole schema: `Driver::table_states` (command `table_states`, read only while filtering); demo
  `demoStates.ts`; tests on real servers `*_etats`. A new `ObjectState`: engine, `types.ts`, `STATUS_CHOICES`,
  icon, `objectState` names and hints. Bulk actions on the objects shown by the filter or of a folder:
  `lib/bulkCommands.ts` (tested: `shownObjects`, `bulkCommands`), `runBulkCommand` (a failure is named, the others
  go on), `bulkItems` of `treeCommandMenus.tsx`.
- Tree refreshed after DDL: `lib/sql/ddlTargets.ts` (tested: kinds changed by a statement, PL/SQL calls in `CALLS`),
  `lib/ddlRefresh.ts` (tested: `afterDdl`, called by every path that runs statements; `afterTransaction`),
  `refreshChanged` of `store/tree.ts` (lists already loaded only).
- Oracle scheduled jobs in the tree (`ObjectKind::Job`): `JOBS` in `drivers/oracle.rs` (ALL_SCHEDULER_JOBS, last
  run in ALL_SCHEDULER_JOB_RUN_DETAILS), states `running` / `failed` / `disabled`, source through DBMS_METADATA
  `PROCOBJ`; actions written by `jobStatements` (`lib/treeCommands.ts`) from `lib/admin/jobs.ts`; left out of the
  schema comparison and export; demo `demoTreeJobs`.
- Object names in the editor (setting `objectNames`: `none` by default, `colors`, `icons`):
  `lib/sql/objectNames.ts` (tested: names of the visible lines, schemas written before them, `localNames`:
  aliases, cursors, variables and WITH queries left alone, no color when in doubt), `hooks/useObjectNames.ts`
  (tested `lookupNames`: the object tree's own lists of `store/tree.ts`, no query of its own except a schema
  cited for the first time), `workspace/objectMarks.ts` (editor extension, in its `Compartment` only when the
  setting is on), colors and icons of `OBJECT_ICONS`.
- Console: `hooks/useFollowEnd.ts` (scrolls to the last line unless the user scrolled up).
- Structure panel (dock `structure`, outline of the worksheet): `lib/sql/outline.ts` (tested: own tokenizer,
  PL/SQL units / members / declarations / blocks / IF, loops, CASE / handlers / queries, query clauses,
  `outlinePath`, `filterOutline`; tolerant of code being typed), `StructurePanel` (deferred parse, click
  selects in the editor through `editorOf`).
- Edit data sheet (tree menu "Edit data", `Sheet.data`): `lib/dataView.ts` (tested: column kinds, literals,
  filter conditions, query with limit, server sort, timeline buckets per database, period filter),
  `lib/dataViewActions.ts` (`openDataEditor`, `refreshData` replacing the sheet's run, `addValueFilter`,
  `sortData`, `loadTimeline` in the named run `data-timeline`), `DataSheet` (WHERE field, chips, timeline,
  `ResultsActions` + `ResultsView` inside the sheet); `serverSort` / `onServerSort` / `onFilterValue` of
  `ResultGrid`; demo: bucket expressions translated in `toSqlite`.
- Code labels in the grid (enum-like columns): `lib/enumLabels.ts` (tested: `code = label` pairs
  of a column comment, `IN (0 /* label */ …)` of a CHECK, result columns), `lib/enumLabelActions.ts`
  (columns + checks cached 5 min by exact name, failures not kept, cleared by
  `forgetStructures`; table names resolved by `catalogName` in `lib/sql/ident.ts`, tested;
  `code:label` and `label:code` comments), `useResultEnums` in
  `hooks/useResultLinks.ts`, `enums` of `ResultGrid` (`.cell-enum`); demo: `employees.contract_type`.
- Binary values (BLOB, RAW, bytea, varbinary): `Value::Bytes` (only a hex preview sent to the
  UI, content kept by the result within `BLOB_BUDGET`, `session.rs`; preview `blob_preview` in
  `blob.rs`: kind of a Word / Excel / OpenDocument archive after the size, mirrored by `zipKind`
  in `lib/zip.ts`), commands `cell_bytes` (raw bytes, `tauri::ipc::Response`) and
  `open_cell_file` (temporary file opened by the system, extensions in `OPENABLE`);
  `lib/blob.ts` (tested: kind recognized from the first bytes or from the grid preview
  `previewInfo`, families, encodings, hex dump), `lib/office.ts` + `lib/xml.ts` + `lib/zip.ts`
  (tested: Word, Excel, PowerPoint, OpenDocument read without DOMParser), viewer
  `workspace/BlobViewer.tsx` (`onViewBytes` of `ResultGrid`), Document view
  `DocumentPreview.tsx` (loaded on demand; PDF through pdfjs-dist, pinned version); legacy Office
  and Outlook formats: OLE container `lib/cfb.ts` + `lib/oleDocs.ts` (tested on the fictitious
  files of `lib/oleSamples.ts`; kind also read by `ole_kind` in `blob.rs`, mirrored by
  `oleKind`), e-mails `lib/email.ts` (tested; HTML in an empty `sandbox` frame with a CSP
  allowing no external resource), Markdown `components/MarkdownView.tsx` (marked, rendered as
  React elements, never injected HTML); image: zoom and rotation (`ImagePreview`); the cell's
  "Download" button and suggested name: `lib/blobActions.ts`, `blobFileName` in `lib/blob.ts`;
  demo: table `EMPLOYEE_DOCUMENTS` of the HR database (`demoDocuments.ts`).
- Documents read on demand (tables of images): `lib/documentQuery.ts` (tested: a simple query on one table
  split into its column list and the rest, `null` at the slightest doubt), sent as `documents` of `execute`, with `paged`, by
  `runStatements` / `refetch`; engine `documents.rs` (tested, also on real servers: `probe` of the table's
  columns, `plan` = rewritten list with the first `HEAD` bytes, the size and the primary key, `split`;
  the rewritten query keeps its cursor and `Deferred::absorb` splits the rows of `fetch_more` too),
  `Session::run_documents` (PostgreSQL savepoint; anything refused runs the query as written),
  `Value::Partial`, content read by key in the result's session by `cell_bytes` (`DocumentGone` when the row
  has changed), completed for an export or a retained result (`complete`). Not for DuckDB, nor a table without a
  primary key. A new driver: `is_document` and `head_and_size`.
- Long texts (CLOB, XML, JSON, (n)varchar(max)…): `lib/longText.ts` (tested: cells concerned,
  recognized language, XML / JSON formatting), `workspace/TextViewer.tsx` (loaded on demand;
  `CodeView`, CodeMirror with `@codemirror/lang-json` and `lang-xml`, also for the Text view of
  `BlobViewer`), changes applied to the grid (`setValue` of `ResultGrid`); demo: table
  `EMPLOYEE_REVIEWS`.
- Dates with a time zone: every driver sends them with an explicit offset (`+02:00`; Oracle
  through `zoned_as_text`, TZH:TZM), `lib/timeZones.ts` (tested: types, parsing, local time zone)
  shows them in the grid in the local time (setting `localTimes`, stored value in a tooltip).
- Editing data in the grid: `lib/gridEdit.ts` (tested: table of a simple query, literals per
  database, UPDATE / INSERT / DELETE by primary key), `lib/gridEditActions.ts`,
  `store/gridEdits.ts`, `ResultGrid` (`edit`); pending edits lost when their result is replaced
  or closed: `lib/pendingEdits.ts` (tested) asks first (`mayDropEdits` over `replacedRuns` of `store/results.ts`;
  `mayCloseRuns` / `mayCloseSheets` for a result, sheet, tab or the application: any new way to close one); editor by column type (`lib/cellEditors.ts`,
  tested: checkbox, date, datetime, time, number); paste from a spreadsheet (`lib/gridPaste.ts`,
  tested: clipboard parsing, header mapping, values, overwrite then extra rows inserted; `onPaste`
  of `ResultGrid`); edit journal (`lib/editJournal.ts`, tested: undo steps computed before applying,
  generated keys / masked / long binary values flagged, script; `store/editJournal.ts` persisted
  `datanuki.editJournal`, recorded by `applyGridChanges`; `EditJournalView` in the History panel,
  `EditJournalDialog` from the "Journal" button of `DataSheet`).
- Parameterized queries: `lib/sql/params.ts` (tested: markers, literals, values from logs),
  `withParams` in `lib/actions.ts`, `Sheet.params`, panel `ParametersView`, input
  `ParamFields` / `askParameters`; pick list of a foreign or primary key:
  `lib/paramChoices.ts` (tested: compared column, key, readable column, query per database),
  `lib/paramChoiceActions.ts`, `hooks/useParamChoices.ts`, `ParamChoices.tsx`,
  `store/paramLabels.ts` (readable column chosen per table).
- Encrypted SQLite (SQLCipher): `ConnectionConfig.encrypted` (`is_encrypted_file`, mirrored by `isEncryptedFile`),
  its passphrase or raw key being the connection's password (`needs_password`); `drivers/sqlite.rs` (tested:
  `content`, `keys`, `open_encrypted` tries the formats 4 to 1; never the key in an error), Vaultee vaults
  (`vaultee.rs`, tested on a keystore written with Vaultee's libraries: raw key unwrapped from the neighboring
  `vaultee.keystore.json` by the passphrase or recovery key; format owned by the Vaultee repository), codes
  `databaseEncrypted`, `databaseKeyRejected`, `databaseNotEncrypted`; command `sqlite_encrypted` for a chosen file;
  no DuckDB attachment nor `sqlite3` terminal. rusqlite features per target in `Cargo.toml` (CommonCrypto on Apple,
  else a static OpenSSL: Perl needed to build).
- Data files as a database (issue #15): engine `datafile.rs` (tested: kind by extension,
  object names, views, workbook sheets typed from their cells through calamine),
  `Driver::attach_data_file` (DuckDB only: CSV / JSON / Parquet as views, workbooks as tables;
  readers built in by the `json` and `parquet` features of the `duckdb` crate: no extension
  download; `icu` still installed by DuckDB on first use, as before),
  `Sessions::attach_data_file`, command `attach_data_file` (`file_access.check` first); UI
  `lib/dataFiles.ts` (tested, mirror of the engine's names; `isDataConnection`: DuckDB
  `:memory:` (`isMemoryData`) or the workbench (`isWorkbench`)), `lib/dataFileActions.ts`
  (`openDataFiles`: active data tab or the "Data files" connection's tab, connection created on
  first use; `chooseDataFiles`; files re-attached by `onSessionOpened` of `store/sessions.ts`,
  kept in `SessionTab.dataFiles`, never for the workbench whose views persist; data tabs in
  auto-commit), drop routed by `onFilesDropped` (`DroppedFiles`: scripts and data paths), menu
  entries in Home, the app menu and the palette; demo `demoDataFiles.ts` (CSV / JSON as sql.js
  tables, small files kept in local storage). Phase 2: "Local data" workbench (file
  `:workbench:` = `attach::WORKBENCH_FILE`, resolved by the DuckDB driver to
  `workbench.duckdb` of the app data folder, `set_workbench_file` at startup, created on first
  use; `openWorkbench`); one DuckDB instance per file in the process (`open_shared`: other
  connections are `try_clone`s, two instances would corrupt the file); attached databases
  (`attach.rs`, tested: `check` (no extension, masked, integrated), `target` per provider
  (secret parameters, libpq / MySQL options; never a password in the path), `attach_sql`;
  `Driver::attach_database` / `detach_database`, DuckDB: extension `INSTALL`ed only with
  `install` = the user's consent, else `ExtensionMissing`; temporary secret dropped right after
  the ATTACH, always `READ_ONLY`), command `attach_connection` (keyring password, SSH tunnel) /
  `detach_database`; DuckDB catalog: attached schemas named `base.schema`, a bare base name =
  its default schema (`scope` of `drivers/duckdb.rs`), written by `schemaIdent` /
  `qualifiedName` of `lib/sql/ident.ts` (tested); UI `lib/attachActions.ts` (consent through
  `confirm`, `SessionTab.attached` re-attached by `reattach`), `AttachDatabaseDialog` (tree
  button of data tabs, palette; hidden in the demo: `realEngine`); tests against a real
  PostgreSQL with `DATANUKI_TEST_PG`. Parquet export: `parquet.rs` (tested: rows staged in an
  in-memory DuckDB table, column types inferred at the end, `COPY … (FORMAT parquet)`),
  `ExportFormat::Parquet`, hidden in the demo.
- Importing data into a table: engine `import.rs` (tested: CSV, workbooks through calamine,
  literals, batched INSERT; all or nothing), commands `preview_data_file`, `import_data`,
  `import_cancel`; `lib/dataImport.ts` (tested), `ImportDataDialog`.
- Copy to another connection (issue #16): engine `copy.rs` (tested, also on real servers: `CopyRequest`,
  `Sessions::copy_table`: `Driver::scan` of the source session, through its masker, into batched INSERTs of the
  target session, one transaction per table, `prepare` / `finish` / `undo` written by the UI), commands
  `copy_table` / `copy_cancel`; `lib/tableCopy.ts` (tested: `neutralType` per source database → `renderType` per
  target, `targetName`, `targetDefault`, `planCreate`, `planAppend`, `copyOrder`, `copyRefusal`),
  `lib/tableCopyActions.ts` (`openCopy`, target session opened by the window then closed, `runCopies` stops at the
  first failure), `CopyTablesDialog` (menus of a table, a view and the Tables folder, button of `ResultsPanel`);
  demo: `copyTable` in `demo.ts`, `demoCopy.ts` (copies replayed in every session of the target). A new database:
  its type names in `neutralType` and `renderType`, its literals in `copy.rs`.
- Extracting related rows, anonymized (issue #13): engine `subset.rs` (tested, also on real servers:
  `collect` walks the foreign keys in batches of 500 and keeps only the primary keys, `write` streams the rows to
  a script or another session, all or nothing; loops between tables `deferred`, rows of a self-referencing table
  by generation, `own`) and `anonymize.rs` (tested: made-up values drawn from an HMAC whose random key is never
  saved nor returned; `unique` + `domain`); a column masked by the connection is always replaced. DuckDB refuses
  rows that reference each other in a circle (it cannot update a referenced row). Commands `subset_collect`,
  `subset_write`, `subset_forget`, cancelled by `copy_cancel`; `lib/subset.ts` (tested: `buildScope`,
  `insertOrder`, `suggestMethod`, `fakePlans`, `writeTables`), `lib/subsetActions.ts` (own reading session,
  `openSubset`), `SubsetDialog` (table menu; selected rows of `ResultGrid`, `onExtractRows` + `rowsCondition`),
  `copyTarget.tsx` shared with `CopyTablesDialog`; demo `demoSubset.ts` (tested). A new `FakeMethod`: engine,
  `types.ts`, `TEXT_METHODS`, `METHOD_EXAMPLES`, `subset.methods` names, demo.
- New database (home › File, tab "+" menu, palette): `lib/newDatabase.ts` (tested: servers offered or refused,
  names), `lib/ddl/database.ts` (`CREATE DATABASE`, name problems), `lib/newDatabaseActions.ts` (`openNewDatabase`),
  `NewDatabaseDialog`; engine `newdb.rs` (tested: SQLite, SQLCipher, DuckDB files, never over an existing one),
  commands `create_database_file` and `derive_connection` (`ConnectionStore::derive`, tested: same server and
  account, password copied in the keyring, never through the UI); demo `demoCreated.ts`.
- Model with AI (sheet `Sheet.modeler`, `openModeler`; schema menu, palette, after a new database): `lib/modeler/`
  (tested: `changes.ts` JSON answer read, `safeFragment`; `apply.ts` changes applied to the snapshot, problems and
  warnings per change, `isDone`; `script.ts` order between tables; `text.ts` structure sent, without default values
  nor CHECK conditions; `preview.ts`; `describe.ts`), `lib/modelerActions.ts` (ask, apply: `ATOMIC` databases in one
  transaction), `store/modeler.ts`, `ModelerSheet`, `ModelPreview`; task `design-schema` / `SqlTask::DesignSchema`
  (`design_limits` per database in `ai.rs`); demo `demoDesign` in `demoAi.ts`. The AI never writes SQL: a new
  operation goes through `changes.ts`, `apply.ts`, `describe.ts`, the prompt and the texts `modeler.ops.*`. The
  scripts were checked on the seven databases: a change in `lib/ddl/table.ts` or `script.ts` is to be tried there.
- Dependencies of an object: `Driver::dependencies` (catalog for PostgreSQL, SQL Server,
  Oracle, MySQL / MariaDB; by default `by_text` in `dependencies.rs`, tested, rows read by
  `dependency_rows`), command `dependencies`; one direction at a time for the window
  (`Driver::dependencies_part`, `DependencyDirection`; Oracle: the driver's `dependency_rows`,
  command `dependencies_part`, both directions read in parallel and shown as they arrive);
  `lib/dependencies.ts` (tested: mirror of the text-based scan for the demo, mini-diagram
  layout, drop script), `hooks/useDependencies.ts` (reading), `components/dependencies/`
  (graph and lists); "Dependencies…" of the tree opens a worksheet (`Sheet.dependencies`,
  `openDependencies` in `lib/worksheetActions.ts`, `workspace/DependenciesSheet.tsx`), never a
  modal; "Drop…" stays a confirmation window (`DependenciesDialog`),
  warnings of `dropTablesFromDiagram`. `dropObject` in `lib/ddl/drop.ts` (DROP of non-table
  objects) is also used by the comparison.
- Health check (datanuki-archive#110, schema menu "Health check…", read-only): checks as data in `lib/checkup/`
  (tested). `model.ts`: findings, summary, ignored, `runQueryCheck`, value readers (`num`, `bool`,
  `formatBytes`), `majorVersion`. Structure checks (`structure.ts`, `StructureCheck`) read the batched
  snapshot of `compareSnapshot`: foreign keys without an index, redundant indexes, tables without a
  primary key. Query checks (`checks/postgres.ts`, `sqlserver.ts`, `oracle.ts`, `mysql.ts` — MySQL and MariaDB,
  a MariaDB server recognized by its version even when declared `mysql` (`isMariaDb`) —, list in `queries.ts`,
  workload in `checks/workload.ts`: top SQL and dominant waits grouped by family, top SQL only for MySQL /
  MariaDB from performance_schema digests; tested in
  `queries.test.ts` on rows shaped like real servers' output): `QueryCheck` = SQL + pure
  `evaluate`, `providers`, `minVersion`, `requires` (privileges beyond a plain account, text
  `checkup.checks.<id>.requires`); a refused read, an older version or a `CheckUnavailable` reason is
  "not checked", never an error. Queries are tagged `/* datanuki:checkup <id> */` (`checkSql`,
  `checkIdOf`; demo answers in `demoCheckup.ts`). Oracle licensing: ASH / AWR (Diagnostics Pack)
  only when the connection declares it (`ConnectionConfig.diagnosticsPack`, off by default,
  `CheckContext.diagnosticsPack`; otherwise V$ views only, tested against `ORACLE_PACK_VIEWS`). Result
  column names must not look sensitive to the masker (no `hash`, `password`, `username`) nor be T-SQL
  keywords (`percent`).
  `report.ts`: texts and Markdown report. `lib/checkupActions.ts`: `openCheckup`, `runCheckup` (snapshot and query checks in
  parallel, results shown as they arrive; query checks on their own session, closed at the end, so a
  refused read never aborts a worksheet's PostgreSQL transaction; named run `checkup`), fix scripts
  opened in a new sheet, never run by the health check itself. "Fix" button: `lib/checkup/fixes.ts`
  (tested: `APPLICABLE` list of safe fixes, no restart, no security change, no judgement call),
  `applyFixes` (script confirmed, `allowStatements`, own session in auto-commit, then the checks
  re-run with `replaceResults`; `fixing` of the store); demo: `demoCheckupFix` (tested). Sample rows of
  the checks: `lib/checkup/samples.ts`. AI (phase 2): `lib/checkup/ai.ts` (tested: `withoutData`
  strips the literals of query texts through `lib/sql/literals.ts`, tested; `findingBrief`,
  `summaryBrief`), tasks `explain-finding` / `checkup-summary` (`SqlTask::ExplainFinding` /
  `CheckupSummary` in `ai.rs`), `explainFinding` / `summarizeCheckup` in `lib/checkupActions.ts`,
  answers in the assistant panel; demo answers in `demoAi.ts`. Snapshots (phase 3): engine
  `src-tauri/src/checkups.rs` (`checkups.json`, 30 per connection and schema, in `Environment`),
  commands `list_checkup_snapshots`, `save_checkup_snapshot`, `delete_checkup_snapshot`;
  `lib/checkup/history.ts` (tested: `snapshotResults` without error texts nor literals,
  `readSnapshot`, `compareCheckups` only over checks read both times, `findingMarks`), saved at the
  end of `runCheckup` and again after `applyFixes`; `SinceBar` and marks in `CheckupSheet`,
  `sinceText` and `since` of the Markdown report, `since` of `summaryBrief`. Periodic health check
  (phase 3): a watch of kind `checkup` (`WatchCondition`, `CHECKUP_INTERVALS`, `checkupAlert`: new or
  worse findings from a severity, tested in `watches.test.ts`), run by `runCheckupWatch` in
  `lib/watchActions.ts` through `collectCheckup` (own session, every check in turn, timeout) and
  `storeSnapshot` of `lib/checkupActions.ts`; "Watch" button of `CheckupSheet` (`checkupWatchOf`).
  Remediation runbook (phase 3, datanuki-archive#38): `lib/checkup/runbook.ts` (tested: steps by severity then
  category, ignored findings left out, verify query `inlineCheckSql` marked after its first word since
  leading comments are dropped before running, fixes, control), `openRemediationRunbook` (runbook sheet).
  `store/checkup.ts` (runs per sheet with `pending`; ignored findings per connection, persisted
  `datanuki.checkupIgnored`), `Sheet.checkup`, `CheckupSheet`. Texts of a
  check: `checkup.checks.<id>.{title,why,requires?,<variant>}` with the finding's `params`. A new check:
  a `StructureCheck` or a `QueryCheck` (tried on a real server) + its test + its texts in the three
  languages.
- Tree bookmarks: `store/bookmarks.ts` (per connection, local storage), "Bookmarks" folder of
  `ObjectTree` (keys `bx|…` / `bf|…`), one-click star on object rows (`.tree-bookmark-btn`).
  Saved worksheets: `folder` and `pinned` (`worksheets.rs`), grouping tested in `lib/worksheetGroups.ts`, actions (pin, file, export as
  .sql) in `lib/worksheetActions.ts`, pinned ones on the home card (`FolderGrid`).
- Comparing two results: `compare_result_rows` in `compare.rs` (columns matched by name,
  `Matcher`), `Sessions::retain_result` / `compare_results` (tested), commands `retain_result`
  and `compare_results`; `store/resultCompare.ts` (result A retained), `CompareButton` of
  `ResultsPanel`, `CompareResultsDialog` (`RowsTable` of the Comparison tab); demo:
  `compareResultRows` in `demoCompare.ts`.
- Time travel (Oracle Flashback, SQL Server temporal tables, MariaDB system-versioned tables):
  `lib/timeTravel.ts` (tested: period lookup, row versions, `AS OF` rewrite of a single-table
  query), `lib/timeTravelActions.ts` (run in the tab's session), `TimeTravelDialogs.tsx`
  (`RowHistoryDialog` from the cell menu, `onRowHistory` of `ResultGrid`; `PastCompareDialog`
  from `CompareButton`, then `CompareResultsDialog`); hidden in the demo (SQLite has no history).
- Chart and map of a result: `lib/chart.ts` and `lib/geo.ts` (tested: column kinds, series,
  ticks; WKT, GeoJSON, WKB, Mercator), `ResultChart` and `ResultMap` (`React.lazy`, embedded
  world-atlas background; OpenStreetMap tiles as an option, setting `mapTiles` off by default,
  `visibleTiles`, CSP `img-src` in `tauri.conf.json`), view choice `store/resultViews.ts`
  (`ViewSwitch` of `ResultsPanel`); series colors `--chart-1` to `--chart-8` of the themes
  (palette checked for color blindness, fixed order, color attached to the column).
- Snippets: `src-tauri/src/snippets.rs` (`snippets.json`, samples on first launch, tested),
  commands `list_snippets`, `save_snippet`, `delete_snippet`; `lib/snippets.ts` (tested: scope,
  grouping, fields), `store/snippets.ts` (empty folders and colors: `useSnippetFolders`),
  `lib/snippetActions.ts` (folders created, renamed, deleted from the panel;
  `dropInSnippetFolder`), drag and drop `store/snippetDrag.ts` (pointer events, `acceptsDrop`
  rules tested), panel `SnippetList` (dock `snippets`), `SnippetDialog` (appearance:
  `SnippetLook`, icons `lib/snippetIcons.ts`, `SnippetIcon`; row order `snippetRows`, sorting
  `sort` of `useSnippetFolders`; duplicate and destination of a new snippet: `duplicateSnippet`,
  `draftIn` in `lib/library.ts`, tested; "Write with AI": `SnippetAi`, `snippetRequest` in
  `lib/aiActions.ts`, `snippet` of the `write` task, `snippet_rules` in `ai.rs`; `${name}`
  parameters helper and "Insert a parameter"; "Complete with the current schema" box, setting
  `snippetCompletion`: the tab's schema whatever the snippet's scope, `SchemaCompletion`),
  `insertSnippet` in `lib/editors.ts`, autocompletion
  (`snippetSource` of `SqlEditor`); demo `demoSnippets.ts`. Team library (setting
  `teamLibrary`, a folder, usually a Git clone; no Git embedded): engine
  `src-tauri/src/library.rs` (tested: one `.sql` file per snippet, `-- name:` / `-- provider:`
  header, ids `team:<relative path>`, rename on save), commands `library_snippets`,
  `save_library_snippet`, `delete_library_snippet`; `lib/library.ts` (tested), `team` /
  `loadTeam` of `store/snippets.ts` (`save` / `remove` routed by id, read again on window
  focus), "Team" section of `SnippetList`; demo `demoLibrary`. Alternative source, a table of a
  shared database (settings `teamLibrarySource` = `database`, `teamLibraryConnection`,
  `teamLibraryTable`): `src-tauri/src/library_db.rs` (tested: table name check, `CREATE TABLE`
  per driver, escaped literals, Oracle CLOB chunks, `updated_at` check → `Conflict`), commands
  `db_library_snippets`, `create_db_library`, `save_db_library_snippet`,
  `delete_db_library_snippet` (one connection per call); `librarySource()` of
  `store/snippets.ts` routes both sources.
- Column profile (grid header menu): `lib/columnProfile.ts` (tested: profile of the rows read,
  aggregate queries around the sheet's query for the whole result, masked columns counted only and
  their values returned under the column name so the engine masks them), `lib/columnProfileActions.ts`
  (named run `column-profile`), `workspace/ColumnProfile.tsx`.
- Column filters, layout and record view of the grid (issue #8): `lib/gridFilters.ts` (tested: operators per
  column kind, tests, distinct values; on the rows read, before edits, so an edited row never vanishes; the
  "Edit data" sheet filters through the database instead), `workspace/ColumnFilter.tsx` (`ColumnFilterCard`,
  `FilterBar`); `lib/gridLayout.ts` (tested: unique column keys, displayed order, `queryKey` / `tableKey`:
  digests, never the query itself), `store/gridLayouts.ts` (persisted, 300 at most), `layoutKey` of
  `ResultGrid`. In `ResultGrid`, `col` is the index in the result, but the selection, its bounds and the search
  matches count in displayed positions (`cols[position]`, `positions[col]`). Display state per result (sort, filters,
  sections, selection, cell being typed, scroll) kept by `store/gridStates.ts` (tested), since only the displayed
  result's grid is mounted (`key` = `stateKey` = sheet:run): a new state of the grid that must survive a
  sheet change goes there; carried to the new run of the same query by `addRun`. Record view: `record` / `onRecord`
  (view `record` of `store/resultViews.ts`, same component so its state is kept), `RecordBar`, `cellOf` shared
  with the grid.
- Result sections on one or more columns: `lib/gridGroups.ts` (tested: `order` reordered,
  collapsed groups removed with their subgroups, interleaved banners), `ResultGrid` (`groupBy`,
  `GroupRow`, `scrollToRow` to go from a row to its place in the displayed list). Footer
  formulas: `lib/gridAggregates.ts` (tested), `formulas` and `grid-footer` of `ResultGrid`,
  subtotals in `GroupRow`. Conditional formatting: `lib/gridFormat.ts` (tested: conditions,
  bars, scales), `store/gridFormats.ts`, `GridFormatDialog`, classes `.fmt-*` (theme colors).
- Invalid objects (Oracle): `Driver::invalid_objects` / `Driver::recompile` (ALL_OBJECTS,
  ALL_ERRORS, `compile_statement` and `invalid_rows` tested; recompiled on a reading connection,
  never the worksheet's one in manual commit), commands `invalid_objects` and `recompile`;
  `lib/invalidObjects.ts` (tested: passes of "Recompile all"), `lib/invalidActions.ts` (object
  menu), `InvalidObjectsDialog` (schema menu; `kinds` + `autoRun` for "Recompile invalid
  objects" of a schema or a folder).
- Administration commands of the tree menus (enable / disable triggers and constraints, rebuild
  indexes, gather statistics, refresh materialized views; per database): SQL in
  `lib/treeCommands.ts` (tested), run after a confirmation showing the script by `runTreeCommand`
  (`lib/treeCommandActions.ts`, tab session through `runScript`), menu entries in
  `components/workspace/treeCommandMenus.tsx`; demo: accepted by `MAINTENANCE` in `demo.ts`.
- Runbooks (datanuki-archive#38): `Sheet.runbook` (Markdown text in `sql`, `RUNBOOK_MARK`), `lib/runbook.ts` (tested: cells,
  file detection, template), `RunbookSheet` (cells run by `runStatements` in the tab's session, preview from
  the last run of `store/results`), `newRunbookSheet` in `lib/worksheetActions.ts`, `.md` save in
  `lib/fileActions.ts`; written by the health check: `lib/checkup/runbook.ts`.
- Watched queries (dockable panel `watches`, datanuki-archive#36): `lib/watches.ts` (tested: conditions rows / first
  value / change, digest, due times, read-only check), `lib/watchActions.ts` (own session per run, opened
  then closed, timeout, `startWatches` in `main.tsx`, `requestUserAttention` capability),
  `store/watches.ts` (persisted `datanuki.watches`), `WatchesPanel`, `WatchDialog`; `notify.warning`;
  intervals shown by `everyText` (plurals). Health check watches: see Health check.
- Notification listener (dockable panel `listener`): engine `notifications.rs` (`ListenKind`,
  `for_provider`, tested), `Driver::listen` / `Driver::notify` on a separate connection
  (`Sessions::listen` / `notify`, stopped through `Jobs`): PostgreSQL through the connection's
  messages (`AsyncMessage::Notification`, tested on a real server), SQL Server through
  `WAITFOR (RECEIVE …)`, Oracle in `drivers/oracle_notify.rs` (DBMS_ALERT, DBMS_PIPE, AQ through
  `aq_unstable`, CQN through `odpic-sys` directly: "client initiated" subscription, otherwise
  classic); commands `listen`, `listen_stop`, `notify_send`; `lib/listen.ts` (tested: mechanisms
  per database, sources, sending scripts), `lib/listenActions.ts`, `store/listeners.ts`,
  `ListenerPanel`; demo `demoListen.ts` (tests, CQN on changes, queues being filled).
- PL/SQL debugger (Oracle, datanuki-archive#35, experimental): engine `drivers/oracle_debug.rs` (DBMS_DEBUG: target
  session on its own thread, debug session attached; PL/SQL wrappers name the package constants, never
  their values; `parse_backtrace`, `unit_constants` tested; not yet tried on a real server),
  `Sessions::debug_*` and `unit_source`, commands `debug_start`, `debug_step`, `debug_values`,
  `debug_breakpoints`, `debug_stop`, `unit_source`; UI `lib/plsqlDebug.ts` (tested: variables around a
  line, call block, compile statement), `Sheet.debug`, `DebugSheet`, `openDebugger` (tree menu); demo
  `demoDebug.ts` (simulated interpreter).
- utPLSQL unit tests (Oracle, dock panel `tests`): `lib/utplsql.ts` (tested on the real
  output in `lib/utplsqlSamples.ts`: `get_suites_info` tree, `ut.run` with
  `ut_realtime_reporter`, one XML event per row; installation found in ALL_OBJECTS,
  `INSTALL_SQL` / `detectInstall`, every call qualified with its schema; utPLSQL v2:
  `v2Tree`, `v2RunStatement` through `utplsql.run`, `readV2Output` from DBMS_OUTPUT),
  `lib/utplsqlActions.ts` (named run `utplsql`), `store/unitTests.ts`, `UnitTestsPanel`; demo
  `demoUtplsql.ts`. Setup assistant "Prepare tests…" (utPLSQL installed by the official
  `install_headless.sql` in its own schema, then a dedicated `<APP>_TESTS` schema with grants
  and synonyms, connection saved): engine `src-tauri/src/utplsql_kit.rs` (tested: download
  checked by SHA-256, .zip or folder copied to the cache), commands `utplsql_download` /
  `utplsql_open`; `lib/utplsqlSetup.ts` (tested: names, passwords, scripts),
  `lib/utplsqlSetupActions.ts` (`prepareTests`), `UtplsqlSetupDialog`; passwords only through
  `RunOptions.defines` + `secrets` of `runStatements` (masked everywhere). Next steps in issue
  datanuki-archive#37.
- Oracle without a prior install (datanuki-archive#14, docs/ORACLE_CLIENT.md): `src-tauri/src/oracle_client_kit.rs`
  (Instant Client Basic Light pinned in `PACKAGES`: URL, size, SHA-256 from Oracle's pages; streamed,
  hashed, unpacked with links and modes, `libaio.so.1` link for Ubuntu 24.04+; tested, real download
  in an ignored test), commands `oracle_client_package` / `oracle_client_install` (progress channel),
  `ClientInstaller` in `PrerequisitesDialog`. New version: update `PACKAGES`.
- Third-party licenses (Settings › About, dialog `licenses`): list built with the UI, never committed:
  `scripts/lib/notices.ts` (tested; crates of every target through `cargo tree`, npm packages of `package-lock.json`,
  C / C++ code, Android libraries, logos; `licensesPlugin` of `vite.config.ts`, module `virtual:licenses`), so
  `npm run build` and `npm test` need Cargo. A component without a license or its text fails the build and the
  test: `scripts/lib/noticesNative.ts` holds what no manifest tells (libraries embedded by DuckDB, one entry per
  folder of its `third_party`; Maven groups; copyright of a package without any; logos), standard texts in
  `scripts/notices/`. Code copied into the repository or a new image: an entry there. UI `lib/licenses.ts` (tested),
  `LicensesDialog` (`React.lazy`, with the texts in its own chunk).
- Computer prerequisites: engine `oracle_client.rs` (Instant Client folder of the settings,
  `load` before every Oracle connection, `status`), `src-tauri/src/prerequisites.rs`
  (libaio, keychain, Azure CLI, distribution; tested), Linux relaunch with the folder in
  `LD_LIBRARY_PATH` (`oracle_env.rs`: libnnz.so has no SONAME), commands `prerequisites` and
  `set_oracle_client_directory`; `lib/prerequisites.ts` (tested: steps per system,
  processor, deb / rpm), `PrerequisitesDialog`; setting `oracleClientDirectory`.
- Tab strip: groups (`lib/tabGroups.ts`, tested; `SessionTab.group`, `groups` of
  `store/tabs.ts`), wheel navigation, open-tabs list when overflowing (`TabStrip`). Setting
  `reconnectOnStart` (restored tabs left disconnected, `store/sessions.ts`). Startup: setting
  `startPage` (`home` by default: `startOnHome` in `store/tabs.ts`, no tab shown at launch);
  a tab's workspace is mounted on its first visit only (`visited` in `App.tsx`), then kept.
- Azure SQL firewall (refusal 40615): engine `src-tauri/src/azure.rs` (Azure CLI session, token
  kept in the engine, Resource Graph lookup, ARM firewall rule; formats tested), commands
  `azure_status`, `azure_login`, `azure_find_server`, `azure_add_firewall_rule`;
  `lib/azureFirewall.ts` (tested), `AzureFirewallDialog` (from `ConnectionOverlay` and
  `ConnectionCheckDialog`); demo connection `demo-azure`.
- Run on several databases (arrow or right-click of the split Run button, `runMenu` in `Workspace`, Home › Tools without AI, or "Write with AI" ›
  "For several databases"; script editable in the window): `lib/multiRun.ts` (tested: databases
  of a home folder or tag, or chosen one by one: `MultiTarget` `manual`, `ManualPicker`, skipped ones — read-only,
  Salesforce, missing password —, DDL auto-committed by Oracle / MySQL that a simulation would
  apply, statements per dialect, result preview, report), `lib/multiRunActions.ts` (tested with a
  fake engine: one session per database, 4 at a time, manual commit; simulation rolled back,
  apply committed only if every statement succeeded, rollback on error; `cancel`), Oracle SQL*Plus
  scripts prepared once before the launch by `lib/multiRunScript.ts` (tested: `@` / `@@` / START
  files read once, `&` / DEFINE / ACCEPT asked once, same statements on every database), `store/multiRun.ts`
  (last target), `MultiRunDialog` (+ `MultiTargetPicker`, reused by `SqlAiPanel`); AI: `targets`
  of `AiSqlRequest` (count and kinds only, never names nor data), `targets_rules` in `ai.rs`.
- Administration screens (datanuki-archive#110 phase 3, read and changed through SQL, no engine command): sheet
  `Sheet.admin` (`openAdministration` in `lib/adminActions.ts`, one per tab; schema menu, command
  palette, `ActivityCenter`), `AdminSheet` (sections Parameters, Users & roles, Jobs and
  Storage) and `AdminDialogs`. `lib/admin/` (tested on rows of real servers): `model.ts` (sections per database,
  queries tagged `/* datanuki:admin <id> */`, `AdminScript` with `secrets` masked by `maskSecrets`),
  `parameters.ts` (queries per database and version, readers, scopes, literals, ALTER SYSTEM /
  sp_configure / SET PERSIST scripts), `users.ts` (accounts, roles, memberships; create, drop,
  lock, password, expire, grant, revoke, PostgreSQL attributes), `scram.ts` (PostgreSQL passwords
  sent as a SCRAM-SHA-256 verifier, WebCrypto). `runAdminScript`: masked script confirmed,
  `allowStatements`, own session in auto-commit (`fixSession`), stop at the first error, masked
  history and errors; a script with a secret never opens in a sheet. Jobs (`jobs.ts`: pg_cron,
  SQL Server Agent, DBMS_SCHEDULER, MySQL / MariaDB events; scheduler probe `jobsProbeSql`, a
  refused probe is "unknown"; next run computed by `cronNext` / `eventNext` when the server gives
  none; run / stop / enable / disable / drop scripts) and storage (`storage.ts`: Oracle tablespaces
  and files, SQL Server files of the current database, PostgreSQL tablespaces and databases,
  MySQL / MariaDB schemas and tables; file resize, growth and new file for Oracle and SQL Server),
  both checked on real servers; sections `AdminJobs.tsx` and `AdminStorage.tsx` (`useLoad` in
  `hooks/useLoad.ts`, `SectionState` in `adminCommon.tsx`). Demo: `demoAdmin.ts` and
  `demoAdminJobs.ts` (tested: rows changed by the screens' statements).
- Guided diagnosis (datanuki-archive#110 phase 3, agent; schema menu, palette, `CheckupSheet` button; AI on): sheet
  `Sheet.diagnosis` (`openDiagnosis` in `lib/diagnosisActions.ts`), `DiagnosisSheet`, store
  `store/diagnosis.ts` (in memory). `lib/diagnosis/tools.ts` (tested): closed catalog of reads
  (`diagnosisTools`: health check query checks of the provider, `sessions`, `activityTrend`,
  `structure`, `parameters`, `storage`, `jobs`), `parseReply` (JSON request limited to the catalog and
  `MAX_TOOLS`, otherwise the Markdown diagnosis), result texts sent to the model without data
  (`sessionsBrief` without user / host / program, `jobsBrief` without command or message, literals
  through `stripLiterals` / `withoutData`); `report.ts` (tested: labels, Markdown). Engine task
  `SqlTask::Diagnose` in `ai.rs` (text protocol, no native tool call: works with every provider);
  loop `startDiagnosis` (at most `MAX_STEPS` reading steps, non-live reads never repeated, reads on
  their own session), production connections wait for `answerStep`. Demo: `demoDiagnosis` in
  `demoAi.ts`. A new read: `READ_TOOLS`, its brief (tested), `readStep`, texts `diagnosis.tools.*`.
- Terminal panel (datanuki-archive#112, dock `terminal`, bottom zone, closed by default; shortcut `toggleTerminal`):
  system shells (PowerShell 7, Windows PowerShell, cmd, Git Bash; zsh, bash, fish, sh) through the kit's
  `bestiaire-terminal` crate (pty / ConPTY, Cargo `path` dependency on the submodule, desktop only) and
  `@bestiaire/terminal` (xterm.js kept outside React, `TerminalHost`; peers `@xterm/xterm`,
  `@xterm/addon-fit`, `@xterm/addon-webgl`). Engine `src-tauri/src/terminal.rs` (`TerminalState`, commands
  `terminal_profiles`, `terminal_open` with raw output `Channel<InvokeResponseBody>`, `terminal_write`,
  `terminal_resize`, `terminal_close`; the UI asks for a profile id, never a command line; machine policy
  `DATANUKI_TERMINAL=off`, error codes `terminal*`); UI `lib/terminal.ts` (tested: tab labels,
  `terminalLetsThrough` / `terminalAppKey`: Ctrl alone belongs to the program, `useShortcuts` skips the
  other keys inside `.bl-terminal`), `lib/terminalActions.ts` (views per terminal, closed with their tab,
  look refreshed with the theme), `store/terminals.ts`, `TerminalPanel` (`React.lazy`), `TerminalBadge`;
  ANSI colors `--terminal-*` per family in `themes.css`; demo shell `demoTerminal.ts` (tested). SQL*Plus:
  profile `sqlplus`, generic (`/nolog`) or connected to a saved connection (`connection` of `terminal_open`:
  the engine reads the connection and its keyring password itself); command line built by
  `datanuki_core::sqlplus` (tested: `-L user@"address"`, privilege, start script for the current schema,
  `NLS_LANG` charset, `console_charset`: Instant Client Light refuses the OEM code pages of Windows consoles, ORA-12735, so the start script moves the console to 1252 or UTF-8 first; never a password), password (`password_of`: the one the tab's session was opened with, `Sessions::password` through `session` of
  `terminal_open`, else the keyring's; none: event `no-password`, note in the terminal) written by the kit's
  `Prompt` once echo is off, at the prompt of SQL*Plus's language (`password_prompt`: texts recorded per
  `NLS_LANG` language; `prompt_end` on a Windows console whose accents are garbled) and quoted when needed (`password_answer`: `@`, `/`, spaces are CONNECT syntax) (real SQL*Plus checked by an ignored test, `DATANUKI_TEST_SQLPLUS`); refused for
  read-only or masked connections and under `DATANUKI_MASK=force`, production only with `confirmed`
  (`check_connected`, mirrored by `connectedRefusal` / `terminalChoices` in `lib/terminal.ts`, tested);
  SQL*Plus found in the settings' Instant Client folder, Datanuki's own client, `ORACLE_HOME/bin`, then
  the `PATH` (`find_sqlplus`); download `terminal_sqlplus_install` (`SQLPLUS_PACKAGES` of
  `oracle_client_kit.rs`, same pinned version as the client, added to its folder); demo SQL*Plus in
  `demoTerminal.ts`. Other databases' tools (profiles `tool:psql`, `tool:sqlcmd`, `tool:mysql`,
  `tool:sqlite3`, always connected; none for DuckDB, whose file Datanuki holds, nor SQLcl, whose password
  prompt has no text): arguments and environment by `datanuki_core::dbcli` (tested: connection string or
  fields, TLS mode, `PGOPTIONS` search_path, mysql vs MariaDB client and old vs current sqlcmd told apart
  by `--version` / `-?` through `probe_tool`; password in `PGPASSWORD` / `SQLCMDPASSWORD` or at mysql's
  `Enter password:`; Entra ID refused with `terminalAuth`), programs found by `find_tool` (`PATH`, then
  `tool_dirs`: Program Files, Homebrew, Postgres.app, `/opt/mssql-tools18`; missing: `terminalToolMissing`),
  same refusals; real psql and mariadb checked by an ignored test (`DATANUKI_TEST_PG`,
  `DATANUKI_TEST_MYSQL`); UI `PROVIDER_TOOLS` / `toolName` mirror `Tool::for_provider` (missing tool:
  greyed entry, refusal `missing`); demo tools in `demoTerminal.ts`. "Run in SQL*Plus" (Run button menu `runMenu` of an Oracle worksheet):
  `sqlplusRun` in `lib/terminal.ts` (tested: selection, else the sheet; the linked file itself through `@file`
  when saved as is, else the text started from its folder), `runSheetInSqlplus` in `lib/terminalActions.ts`
  (imported on demand; production confirmed again on restart), `script` of `terminal_open` (`TerminalScript`:
  file checked by `file_access.check_script`, called by its name from its folder so that its `@@` work even
  with a space in the path; text written to the start file after the current schema by
  `datanuki_core::sqlplus::start_script`, in the OEM code page on Windows; start file passed as `@path`
  without quotes, quotes give SP2-0310; real SQL*Plus checked by an ignored test);
  demo SQL*Plus runs it with SQL*Plus rules (`runScript`).
- Database activity (sessions, locks): `Driver::activity` / `Driver::end_session` (queries per
  driver, rows read by `activity_rows` in `drivers/mod.rs`, `kill_id` checked by
  `Session::end_session`), commands `activity` and `end_session`, `ActivityCenter` (next to the
  bell, `TabStrip`); demo: simulated sessions in `demo.ts` (+ passing ones, `demoPassingSessions`).
  Live chart of active sessions (datanuki-archive#110 phase 3): `lib/activityChart.ts` (tested: wait families per
  database, sample per reading, bounded history, stacked areas with gaps), `store/activityHistory.ts`
  (in memory, 15 min per connection), `ActivityChart`; no extra query on the server.
- Dropped connections: Oracle and SQL Server reopen a dropped connection before the next call
  (idle check) and run a worksheet statement again on it when safe (`retrying` in
  `drivers/oracle.rs`: not sent, DPI-1010 / DPI-1080, or read-only; SQL Server: read-only),
  `ExecOutcome.reconnected`; idle sessions checked every 4 minutes and on window focus
  (`Driver::check_alive`, `Sessions::check`, command `check_session`, `lib/sessionHealth.ts`),
  tab dot orange while `TabSession.lost` is set.
- Commit mode: manual by default (setting `autoCommit`, migrated once to manual by
  `migrateSettings`), per database type `autoCommitByProvider` (`autoCommitFor`, applied when a
  session opens; `AutoCommitByProvider` in the settings). Completion inserts names through `completionQuote` (`lib/sql/complete.ts`, tested;
  lang-sql's source re-quoted by `requoted`).
- "+N rows" / "All rows" (`fetchMoreRows` / `fetchAllRows` in `lib/actions.ts`, tested by `lib/fetchMore.test.ts`):
  worksheet runs pass `paged` to `execute` (`Sessions::execute_paged`), the driver keeps the read of a limited
  result open (`Driver::execute_paged`, `fetch_cursor`, `close_cursor`, `make_way`, `cursor_idle`; `pageable` in
  `driver.rs`: one read-only SELECT) and `fetch_more` (`Sessions::fetch_more`) appends the next rows to the same
  result, through its mask; `None` = cursor gone, the UI runs the query again with a raised limit (refused while
  the grid has pending edits: the row order may change). PostgreSQL: `DECLARE … CURSOR` in its own read-only
  transaction, or in the user's; only when the plan announces more rows than the limit (`worth_cursor`).
  SQL Server: a task owns the connection and its stream (`SqlCursor`), never inside a transaction. Oracle:
  `ResultSet` kept, several per connection. SQLite, DuckDB, MySQL / MariaDB: no cursor. A new method using the
  worksheet's connection goes through `Session::main` (closes the cursor first); a new path that writes calls
  `release_locks`. PostgreSQL cancellation: `Progress` / `Running` in `drivers/postgres.rs` (a request received
  between two exchanges is kept and sent again).
- Closing the application: `confirmQuit` (`lib/transactions.ts`) re-reads the transaction state
  with a bounded wait (`TRANSACTION_CHECK` in `session.rs`, Oracle call timeout): a dead
  connection must never block closing.
- Errors: `notify` (`store/toasts.ts`) keeps them in the notification center and in the file log
  (`src-tauri/src/applog.rs`); `record` for the history only.
- Checks: `npm run format:check && npm run lint && npm run typecheck && npm test` and
  `cargo fmt --all --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace`
  (on Linux, `src-tauri` requires `dist/`: `mkdir -p dist && touch dist/index.html`). Real
  PostgreSQL tests: `DATANUKI_TEST_PG=host:port:database:user:password cargo test -p datanuki-core`;
  MySQL / MariaDB: `DATANUKI_TEST_MYSQL=host:port:user:password`; Oracle (SID and service):
  `DATANUKI_TEST_ORACLE=host:port:user:password:SID:service`; SQL Server:
  `DATANUKI_TEST_SQLSERVER=host:port:database:user:password`. Without its variable a test passes silently, unless
  `DATANUKI_TEST_REQUIRED=1` (CI). One end-to-end test per driver (types, errors, metadata, sources, plans,
  cancellation): `src/tests.rs`, `tests/sqlserver.rs`, `tests/oracle.rs`; paged reads: `tests/cursors.rs`.
- Shortcuts: declared once in `src/lib/shortcuts.ts` (`SHORTCUTS`, macOS variant when a function
  key is impractical) and displayed by `shortcutText` / `withShortcut` / `<Keys>` (⌘⇧S on macOS,
  Ctrl+Shift+S elsewhere); never a hard-coded "Ctrl+…" in a text. Key profiles (`PROFILES`:
  SQL Developer, Toad, SSMS, DBeaver) and the user's keys (setting `keymap`, `REBINDABLE`
  commands, Settings › Keyboard `KeyboardSettings`, capture `comboFromEvent`, `conflicts`):
  `comboOf` resolves through `resolveCombo` (tested); the editor binds `editorKeys` in a
  `Compartment` rebuilt when the setting changes; global keys go through `matchesShortcut`
  (`useShortcuts`, silent while `isCapturing`). A new command key: `SHORTCUTS`, `REBINDABLE`,
  its binding through `editorKeys` / `matchesShortcut`, `shortcutNames` of the help.
- Received connections (no duplicates): `SavedConnection.origin` (`Origin`, id and version at the sender's or
  in the collection, held by the engine: kept by `save` whatever the UI sends), `shared_id`,
  `ConnectionStore::receive` / `updated` in `connections.rs` (tested: name, folder, tags, color, protections stay
  local; a local password never follows a changed server, account, TLS mode or tunnel), mirrored by
  `lib/receivedConnections.ts` (tested: `matchAll`, `receivedChanges`; a new field of `ConnectionConfig`: its
  group in `CHANGE_GROUPS`, and `updated` on both sides if it stays local), `SharePick.replace`.
- Team connections (setting `teamConnections`, a folder; no Git embedded): engine `src-tauri/src/collection.rs`
  (tested: `datanuki-connections/collection.json` + one `<id>.dnkc` per connection, content key wrapped by the
  passphrase, entry bound to its collection and id; `expected` version → `Conflict`; `change_passphrase` rotates
  the key), passphrase in the keyring (`collection_key` of `secrets.rs`), commands `read_collection`,
  `open_collection`, `change_collection_passphrase`, `forget_collection`, `publish_connections`,
  `take_connections`, `remove_from_collection`; passwords from and to the keyring by the engine, only on request;
  never an SSH secret nor a Salesforce grant. UI `collectionRows` / `collectionNews` / `publishable` of
  `lib/receivedConnections.ts` (states `update`, `new`, `edited`, `same`), `store/collection.ts` (read at startup, on
  window focus; `seen` persisted), `CollectionDialog`, `CollectionButton` of `Home`; demo `demoCollection.ts` (tested).
- Environment transfer (Settings › Transfer): `src-tauri/src/environment.rs` (encryption through
  ring, tested), commands `export_environment`, `inspect_environment`, `import_environment`,
  `RecordStore::import`; `lib/environmentActions.ts` (local-storage settings),
  `TransferSettings`; demo `demoEnvironment.ts` (same format, WebCrypto). Any new engine store:
  add it to `Environment`.
- Data masking (per connection, `ConnectionConfig.masking`): engine `masking.rs` (tested: rules with `*`,
  sensitive names, value shapes, hide / partial / salted hash), applied in `Sessions::outcome` (every result,
  pages), `export_query` and the data comparison's differences; `ColumnMeta.masked` (grid: read-only cells,
  `key-masked` when a key column is masked); `DATANUKI_MASK=force` (`masking_forced` command);
  `MaskingFields` in the connection dialog; demo mirror `demoMasking.ts`. A new path that returns rows to
  the UI must go through the session's masker. Connection dialog in vertical tabs: `ConnectionTabs`
  (order kept in `datanuki.connectionTabs`, pointer drag).
- Secrets: passwords only in the system keyring (crate `keyring`), never in `connections.json`
  nor sent to the UI.
- File reads and writes for the UI are limited (`src-tauri/src/file_access.rs`): a path is
  readable when the user chose it (pickers opened by the engine: `pick_files` / `pick_folder` /
  `pick_save_path`; the dialog plugin is never called from the UI and has no capability; drag
  and drop), the engine found or wrote it, or it is a SQL script (`SCRIPT_EXTENSIONS`).
  Writable (`check_write`): chosen file or folder content, companions of a chosen EDMX, else a
  script or SPOOL output (`SPOOL_EXTENSIONS`), never `login.sql` / `glogin.sql`; exports,
  binary files and environments: chosen files only (`check_write_chosen`). Otherwise
  `fileNotAllowed`. A new command reading or writing a file for the UI checks
  `state.file_access` first.
- Fluid without a GPU (virtual machines, servers, Remote Desktop): light display
  (`lib/renderMode.ts`, `display.rs`, `data-lite`; taken from Gitsune: fix them together;
  Linux: WebKitGTK masks the WebGL renderer, `DisplayInfo.softwareRendering` from `/dev/dri`,
  `prepare_webview` sets `WEBKIT_DISABLE_DMABUF_RENDERER` for NVIDIA or no GPU) and the
  render budget of docs/ARCHITECTURE.md: never subscribe to the whole `useTabs` store (the text
  of a sheet changes on every keystroke): `useTabShape`, `useSheetValue`, `useSheet`; grid cells
  memoized with `cellHandlers`. Check with Chromium without GPU and a 4× CPU slowdown.
- Touch (iPad, touch screens; docs/TABLET.md, plan of the tablet version): setting `touchMode`, `useTouch` /
  `useRowHeight` (`hooks/useTouch.ts`: every list with a fixed row height goes through it), `data-touch` on <html>,
  `styles/touch.css` (targets of 36 to 44 px; anything shown on hover only: listed there, visible);
  `lib/touch.ts` (tested: long press sent as `contextmenu`, which iOS never sends). A new right-click menu needs
  nothing more; a new drag by pointer goes through `trackDrag` (`lib/pointerDrag.ts`, tested: by touch it starts after
  the long press, before which the finger scrolls) and has a menu entry.
- Tablet, day to day (docs/TABLET.md, phase 2): `lib/drawers.ts` (tested: side zones as drawers under 900 px by
  touch, `drawers` / `drawer` of `store/layout.ts`, never saved; `DrawerVeil`, `DrawerButton` of `Dock.tsx`);
  on-screen keyboard `lib/softKeyboard.ts` (tested; `visualViewport` → `--keyboard`, `--visible-top`,
  `data-keyboard`; place a menu or card with `visibleTop()` / `visibleBottom()` of `store/softKeyboard.ts`,
  system bars included, never `window.innerHeight`; its size: `offsetHeight`, not reduced by the opening animation), SQL keys `KeyBar` / `lib/keyBar.ts` (tested), safe areas `--safe-*`; grid handles
  `GridHandles` / `lib/gridTouch.ts` (tested). Host system: `store/platform.ts` (`useMobile`, `isMobile`, told by
  `DisplayInfo.mobile`; demo: `localStorage['datanuki.demo.mobile'] = 'on'`): anything that needs a folder, a
  command-line tool, the terminal or Oracle is not offered there. Return from the background: `checkOnReturn` in
  `lib/sessionHealth.ts`.
- Modal windows: `Modal` in `components/ui.tsx`; maximize (button, double-click on the title)
  and resize (corner) for every window, size kept by `useModalSize` (`datanuki.modal.<key>`, key:
  `resizable` or the window's first class: give every window one; taken from Gitsune). Main area
  that follows the height (SQL field, list, preview): class `modal-grow` (its wrappers
  `modal-grow-path`, `--grow-min`; styles of `.modal` in `app.css`), the original size unchanged;
  otherwise `.modal.maximized` / `.modal.sized`, variable `--modal-h`.
- Drop-down lists: `Select` (choice from a list) or `Combobox` (free text + suggestions) from
  `src/components/Select.tsx` (taken from Makeneko and Gitsune, logic tested in
  `lib/listbox.ts`) rather than native `<select>` / `<datalist>`, drawn by the system outside
  the theme (forbidden by ESLint); database choice: `ProviderSelect`. Search: `SearchBar`
  (editor: `workspace/editorSearch.ts`, grid: `lib/gridSearch.ts`).
- Themes: palettes as CSS variables (`src/styles/themes.css`, list in `src/lib/themes.ts`);
  never a hard-coded color in components. Object icons: `src/components/objectIcons.tsx`.
- Seasons and holidays (kit `@bestiaire/seasons`, taken from Datanuki's former festive themes:
  calendar, sky, accessories and surprises are fixed in the kit): "Seasons" themes
  (`seasonal-dark`, `seasonal-light`; the palette applied is the variant of the occasion of the
  day, `seasonalPalette` / `SEASONAL_VARIANTS` in `lib/themes.ts`, one
  `[data-palette='seasonal-<kind>-<occasion>']` block per occasion in `themes.css` with the sky's
  `--season-*` colors, WCAG AA contrasts tested in `lib/themes.test.ts`; accessory colors
  `--season-<tone>` in `:root`). Rules in `lib/seasons.ts` (tested: `occasionFor`, `skyState`),
  day and occasion in `hooks/useSeason.ts` (`useToday` changes at midnight, `useOccasion`,
  `useLogoAccessory`), sky state `useSkyState` (`useTheme.ts`, shown by the "Animated sky"
  setting); `SeasonalLayer` mounted by `App` (kit's `<SeasonalSky>` only when the sky is `on`,
  greetings once a day, window icon), `SeasonalLogo` (home and tab logo, five clicks:
  `store/seasons.ts`, tested), `SeasonsSettings` (Settings › Appearance). Settings
  `seasonShown`, `seasonHemisphere`, `seasonCalendar`, `seasonalSky`, `seasonalLogo` (version 3
  of the settings: `festive-*` themes, `snowfall` and `seasonalHat` migrated by
  `migrateSettings`, values checked by `mergeSettings`). Easter eggs stay out of the help texts.
  Window icon drawn by `lib/seasonIcon.ts` (logo + accessory of the occasion, same place as the
  logo's: `ACCESSORY_PLACE`) and set through `backend.setAppIcon`: command `set_app_icon`
  (`src-tauri/src/app_icon.rs`, tested: on Windows `WM_SETICON` big and small, since Tauri's
  `set_icon` only sets the small one, invisible in the taskbar; elsewhere Tauri's icon); demo: the
  tab's favicon. Screenshots: `DATANUKI_SHOTS=saisons npm run screenshots` (fixed occasions).
- Languages:
  - Documentation and instructions in English: this file, READMEs, `docs/`, issue and PR
    templates, label descriptions, workflow comments; commit messages and PR descriptions too.
  - UI texts: French is the typed reference, English and Serbian (Latin) translations are
    mandatory (`src/i18n/locales/`); built-in help in the three languages (see above).
  - `CHANGELOG.md` in English: it is the text of the GitHub releases and of the Bestiaire
    site; the application shows it ("What's new") translated by `src/help/changelog/fr.md` and
    `sr.md` (see Built-in help), to complete in the same pull request.
  - Code comments are in French so far: follow the language of the surrounding file. A few
    "React tip" comments (« astuce React : … ») are welcome (the author is learning React).
- PR titles / commits in Conventional Commits.
- Public repository, maintained by its author alone (CONTRIBUTING.md: outside pull requests
  are not merged; SECURITY.md: private vulnerability reports). License GPL-3.0-or-later (code
  published before stays MIT). Actions logs are public: never print a secret, a server name
  or data in a workflow. Actions pinned by SHA (with the version in a comment; Dependabot
  updates them).
- CI (`.github/workflows/ci.yml`): pull requests (except drafts), main and manual runs; jobs
  chosen from the changed files (`changes`), Rust caches written by main only; engine tests on
  Windows and macOS too; job `drivers` (engine changed): engine tests on PostgreSQL, MariaDB, MySQL,
  SQL Server and Oracle Free containers (throwaway passwords; Instant Client by
  `scripts/ci-oracle-client.sh`, version and SHA-256 read from `oracle_client_kit.rs`); job `screens` (UI
  changed): `npm run screenshots`, images in the `captures` artifact. Still run the checks below locally before pushing: one push, never an
  empty commit. PR title checked by `pr-title.yml` (`pull_request`, read-only token; GitHub
  blocks `pull_request_target` on public repositories by default).
- Windows runtime: `.cargo/config.toml` sets `+crt-static` for MSVC, so the C / C++
  dependencies (DuckDB) are compiled with /MT and `Datanuki.exe` imports neither `MSVCP140.dll`
  nor `VCRUNTIME140.dll` (Tauri's `staticVCRuntime` keeps the UCRT dynamic): no Visual C++
  Redistributable needed to start (Oracle Instant Client still needs it). Check the imports of
  a built exe with `objdump -p` (exe extracted from the .msi by 7-Zip).
- Release (`.github/workflows/release.yml`): tag `v*` (checked against the version in
  package.json) → Windows, Linux x64 and ARM64 (ubuntu-22.04, ubuntu-22.04-arm: AppImage, deb,
  rpm) and macOS (Apple Silicon,
  `--target aarch64-apple-darwin`) installers in a draft, notes taken from
  CHANGELOG.md (`publication.mjs --notes-seules`), published once all have succeeded; manual
  run: systems to choose, tag to complete a release.
  macOS bundle sealed with an ad-hoc signature (`bundle.macOS.signingIdentity` `-`): without it
  macOS calls the downloaded application damaged. Developer ID signature and notarization when the
  `APPLE_*` secrets exist (`scripts/macos-signing.sh`, taken from Gitsune: fix them together;
  docs/MACOS_SIGNING.md). Hardened runtime always on; `src-tauri/Entitlements.plist` lifts library
  validation, which would refuse Oracle Instant Client.
- Automatic updates (GitHub releases): `tauri-plugin-updater` (desktop only), public key and
  endpoint `releases/latest/download/latest.json` in `tauri.conf.json` (`plugins.updater`);
  updater files (`.sig`, macOS `.app.tar.gz`, `latest.json`) produced only by `release.yml` with
  the `TAURI_SIGNING_PRIVATE_KEY` secret, through `src-tauri/tauri.updater.conf.json` (never in
  the main config: local builds have no key; the private key never leaves the secrets). Engine
  `src-tauri/src/updates.rs` (commands `update_status`, `update_check`, `update_download`:
  package verified and kept in memory, `update_install`: install then restart; machine policy
  `DATANUKI_UPDATES=off`, error codes `update*`); UI `lib/updates.ts` (tested: due checks,
  progress, badge), `lib/updateActions.ts` (`startUpdateChecks` in `main.tsx`, automatic failures
  only logged, `confirmQuit` + `saveWorkspaceNow` before installing), `store/updates.ts`
  (skipped version persisted `datanuki.updates`), `UpdateBadge` (tab strip), `UpdateDialog`
  (release notes through `MarkdownView`), `UpdateSettings` (Settings › About), setting
  `updateCheck`; demo: `localStorage['datanuki.demo.update']` simulates one.
- Local publication (without Actions) for the Bestiaire site: `npm run publication`
  (`scripts/publication.mjs`, logic tested in `scripts/lib/publication.mjs`) →
  `publication/historique.json` + `publication/<version>/notes.md` + installers (format of the
  site: `historiqueDepuisReleases` in Bestiaire); `--release` publishes the GitHub release (the
  `verifier` job of `release.yml` then skips the build) and notifies the site. Script shared by
  the applications of the suite (byte-for-byte identical) (own settings: `publication` in package.json): fix it in all
  of them.

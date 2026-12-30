import type { HelpContent } from './types';

/** Help in English (same topics and blocks as fr.ts). */
export const en: HelpContent = {
  title: 'Datanuki Help',
  search: 'Search the help…',
  noResults: 'No matching topic.',
  groups: { use: 'Using Datanuki', advanced: 'Going further' },
  copy: 'Copy',
  copied: 'Copied',
  shortcuts: {
    head: ['Action', 'Shortcut'],
    extra: [
      ['Go to an object’s definition', '{key:mod} + click on its name'],
      ['Accept an autocomplete suggestion', 'Tab or Enter'],
      ['Next field of an inserted snippet or routine', 'Tab'],
      ['Tab n (1 to 9)', '{key:mod} + 1…9'],
      ['Previous tab', 'Shift + {key:nextTab}'],
      ['Close a result tab', 'Middle click'],
      ['Set a cell to NULL (data editing)', 'Delete'],
      ['Select a range of cells (results grid)', 'Drag, or Shift + click'],
      ['Extend the selection (results grid)', 'Shift + arrows'],
    ],
  },
  shortcutNames: {
    run: 'Run the statement under the cursor (or the selection)',
    runAll: 'Run and fetch all rows',
    aiWrite: 'Write a query with AI',
    runScript: 'Run the script',
    explain: 'Execution plan',
    analyze: 'Actual plan (query run, then rolled back)',
    cancel: 'Cancel the running query',
    format: 'Format the SQL',
    foldToggle: 'Fold or unfold the section at the cursor',
    foldAll: 'Fold all the code',
    unfoldAll: 'Unfold all the code',
    definition: 'Go to definition',
    commit: 'Commit the transaction',
    rollback: 'Roll back the transaction',
    complete: 'Open autocomplete',
    save: 'Save the sheet',
    saveAs: 'Save as…',
    open: 'Open a .sql file',
    newSheet: 'New sheet',
    closeSheet: 'Close the sheet',
    nextTab: 'Next tab',
    settings: 'Settings',
    palette: 'Command palette',
    goTo: 'Go to an object, a worksheet or a connection',
    help: 'Help',
    copy: 'Copy the selection (results grid)',
    find: 'Find (sheet or results)',
    findNext: 'Find next',
    replace: 'Replace',
    undo: 'Undo (diagram)',
    selectAll: 'Select all (diagram, results grid)',
    redo: 'Redo (diagram)',
    removeSelection: 'Remove from the diagram',
    dropTable: 'Drop the table from the database (diagram)',
    toggleObjects: 'Show or collapse the objects',
    toggleResults: 'Show or collapse the results',
    toggleConsole: 'Show or collapse the console',
    toggleTerminal: 'Show or collapse the terminal',
  },
  topics: {
    start: {
      title: 'Getting started',
      summary: 'What Datanuki does, and where to begin.',
      keywords: 'begin start introduction getting started tour walkthrough',
      blocks: [
        {
          type: 'p',
          text: 'Datanuki is a desktop database client: SQL Server, PostgreSQL, Oracle, MySQL, MariaDB, SQLite, DuckDB and Salesforce (read-only), with the same editor, the same results grid and the same tools for all of them.',
        },
        { type: 'tour', label: 'Start the guided tour' },
        { type: 'h', text: 'First steps' },
        {
          type: 'steps',
          items: [
            '**Create a connection** from the home page (“New connection”), or import yours from SQL Developer, DBeaver, SSMS… (see [Connections](#connections)).',
            '**Open it** with a double-click: a session tab opens, with the object tree on the left and a SQL sheet in the middle.',
            '**Write a query** and run it with {key:run}: the result appears below the editor (see [SQL editor](#editor) and [Results](#results)).',
            '**Arrange your workspace**: each panel moves by dragging its tab (see [Panels](#panels)).',
          ],
        },
        {
          type: 'tip',
          text: 'Your tabs and their sheets are kept automatically: you pick up your work where you left it at the next launch. The application opens on the **home page**: tabs stay in the strip, each is loaded and connected only when you go to it (**On startup** setting: “Last tab” to get it back right away). Datanuki runs only once: launching it again brings its window to the front. {key:help} opens this help at any time.',
        },
      ],
    },
    connections: {
      title: 'Connections',
      summary: 'Create, organise, import and check your connections.',
      keywords:
        'jump list dock taskbar pin create new database server password keychain folder tag import connection string tns share qr code colleague ssh tunnel jump bastion azure entra active directory encrypted sqlite sqlcipher passphrase key',
      blocks: [
        {
          type: 'p',
          text: 'A connection describes a database: the database type, the address (field by field or through a pasted **connection string**), the account and, if needed, the current schema. Passwords are stored in the **system keychain**, never in a file.',
        },
        {
          type: 'p',
          text: '**Copy string** (connection window): the connection details as a complete string, in ADO.NET, JDBC, URL, libpq, ODP.NET or SQL*Plus form depending on the database; the password only if it was just typed (the one in the keychain never leaves it). Switching to “Connection string” mode writes the string from the fields; “From the fields” writes it again.',
        },
        {
          type: 'p',
          text: '**New database…** (home page › File, the “+” menu or the command palette): creates a **SQLite** database (encrypted if needed) or a **DuckDB** one in a file, or a **PostgreSQL**, **SQL Server**, **MySQL** or **MariaDB** database on the server of a connection you already saved, whose account must be allowed to. The connection to the new database is saved, then opened; “Then model it with AI” continues with [modeling](#ai).',
        },
        { type: 'h', text: 'Organise' },
        {
          type: 'list',
          items: [
            '**Pin** a connection (pin of its tile, in one click, or its menu): it moves to the top of its folder and into the Jump List / Dock menu.',
            '**Nested folders** (“Production/Customers”): created, renamed, collapsed, with connections dragged from one folder to another.',
            '**Selection** (“Select” in the toolbar, or {key:mod} + click; Shift + click for a range, a folder’s box for all its content, {key:mod} + A for everything shown): add or remove tags, set the environment, folder or color, pin, check, share or delete all ticked connections at once; dragging a ticked connection carries the whole selection to a folder, or out of folders. Escape ends the selection.',
            'Connections are sorted **alphabetically** in each folder (pinned ones first).',
            '**Tags**: a filter on the home page, editable from a connection’s menu.',
            '**Colour**: a marker on the tabs (production in red, for example).',
            'Home page as **tiles** or a sortable **list**, with usage statistics; in the list, widen a column by dragging the edge of its title (double-click: original width) and hide columns with the button at the end of the header or a right-click. The “<>” button of the bar stretches the home page to the full window width, “><” centres it again.',
          ],
        },
        { type: 'h', text: 'Taskbar (Windows) and Dock (macOS)' },
        {
          type: 'p',
          text: 'Right-clicking Datanuki’s icon in the Windows **taskbar** (or its Start menu shortcut) opens its **Jump List**; on macOS, right-clicking its **Dock** icon opens the same menu. It holds the **pinned connections**, the **recent connections** and tasks: **New worksheet** (“Files” tab), **Open a SQL file…** and **New connection…**. A chosen connection opens in its tab, starting Datanuki if needed. Connection names are visible there, never a password; an entry removed from the Jump List in Windows does not come back.',
        },
        { type: 'h', text: 'SSH tunnel' },
        {
          type: 'p',
          text: 'For a database reachable only from a **jump server**: tick “Connect through an SSH tunnel” in the connection’s window, then the SSH server, its account and a **password** or a **private key** (OpenSSH or PEM, with its passphrase if any). The database host and port are then the ones the SSH server sees (“localhost”: the SSH server itself). The SSH secret goes to the keychain, like the database password. On the first connection, the **fingerprint** of the SSH server’s key is shown: approve it once checked; a key that changes later is refused. The tunnel needs the connection fields (no connection string) and, for a SQL Server named instance, its port.',
        },
        { type: 'h', text: 'Encrypted SQLite (SQLCipher)' },
        {
          type: 'p',
          text: "Tick “**Encrypted database (SQLCipher)**” under the file (ticked by itself when the file chosen with “Browse…” is encrypted), then give its **passphrase**, or its **raw key** of 64 hexadecimal digits (`x'…'` and `0x…` accepted). It is stored in the system keychain, or asked for each time. Files of SQLCipher versions 1 to 4, with their default settings, are recognized without choosing anything; those with custom settings (page size, iterations…) do not open. Some applications encrypt their database with a key of their own, different from the passphrase you type in them: that passphrase is then rejected here, the raw key is needed. **Vaultee vaults** are the exception: the passphrase or the recovery key is enough, as long as `vaultee.keystore.json` is next to the database (or above the `backups` folder). DuckDB and `sqlite3` cannot read these files: they cannot be attached to a DuckDB tab and have no connected terminal.",
        },
        { type: 'h', text: 'Azure SQL and Microsoft Entra ID' },
        {
          type: 'p',
          text: 'For SQL Server, the **Authentication** choice offers, besides the SQL account and Windows: **Microsoft Entra ID — Azure CLI session** (the “az login” account on this computer, no password in Datanuki, like SSMS’s “Active Directory Default”) and **Microsoft Entra ID — service principal** (application ID, client secret kept in the keychain, and tenant). A connection string with `Authentication=Active Directory Default` or `Active Directory Service Principal` is recognized. Without an Azure CLI session, **Sign in to Azure** under the error opens the sign-in in the browser then retries; without Azure CLI: its installation instructions. The token (valid one hour) is requested again on every reconnection.',
        },
        { type: 'h', text: 'Import from other tools' },
        {
          type: 'p',
          text: '“+” menu or the home page “File” menu › **Import connections**: SQL Developer (TNS aliases, passwords, SQLcl `.backup` archives), DBeaver, DataGrip, SSMS, Azure Data Studio, pgAdmin, MySQL Workbench, Toad for Oracle… Connections are reviewed before the import, with duplicates unticked. **Passwords**: those of SQL Developer, DBeaver, SQLcl archives, SSMS and MySQL Workbench (Windows, same account) and `.pgpass` (PostgreSQL) are carried over; missing ones are typed **once per account** (“APP_USER” for all its aliases, for instance). Afterwards, **Check connections** also gives a typed password to the other connections of the same account that have none.',
        },
        { type: 'h', text: 'Computer prerequisites' },
        {
          type: 'p',
          text: 'Home page **Tools › Computer prerequisites…** menu (or Settings, or under the “Oracle client not found” error): Datanuki really loads **Oracle Instant Client** and shows its version, or why it fails (library not found, libaio missing…); it also checks libaio and the keychain on Linux, and Azure CLI. The steps follow the system, processor and distribution (deb or rpm packages, dmg on macOS, zip on Windows), with links and commands to copy. The **Instant Client folder** can be chosen there: on Linux, Datanuki then relaunches itself once at startup with that folder. Without Instant Client, “**Download and install Instant Client**” fetches it from Oracle (Basic Light 23.26, size and SHA-256 checksum verified) and keeps it in Datanuki’s folder, without administrator rights (on Ubuntu 24.04 and later, the expected libaio.so.1 link is created in that folder); closed network: “From a .zip archive…” with the archive downloaded elsewhere. macOS: manual install (dmg).',
        },
        { type: 'h', text: 'Tabs' },
        {
          type: 'list',
          items: [
            '**Tab groups**: right-click a tab › “New tab group…” or “Add to group”; a tab dropped between two tabs of a group joins it. Clicking the group’s name collapses or expands it; its menu renames it, changes its color, ungroups it or closes its tabs.',
            '**Mouse wheel** over the strip: previous or next tab. When the strip is full, the ⌄ button lists the open tabs, by group.',
          ],
        },
        { type: 'h', text: 'Dropped connection' },
        {
          type: 'p',
          text: 'A firewall, an Oracle profile’s idle timeout or a network outage can close a connection left open for a long time. Datanuki checks idle sessions every 4 minutes and when you come back to the window, and reopens them if needed (which also keeps them open). A statement that hits a dropped connection is run again on the reopened connection by itself when it is safe: a read, or a statement that had not reached the server; otherwise, run it again. The tab’s dot turns **orange** while the connection is dropped. An open transaction is lost with the connection (rolled back by the server): this is always reported. Setting **Reconnect restored tabs automatically** (Settings › Connections): when off, restored tabs stay disconnected as you move between them, until “Connect”, running a query or clicking the connection on the home page.',
        },
        { type: 'h', text: 'Azure SQL firewall' },
        {
          type: 'p',
          text: 'When Azure refuses the connection because this computer’s IP address is not allowed, **Add an Azure firewall rule…** (under the message, or in “Check connections”) creates the rule without leaving Datanuki: **Azure CLI** must be installed on the computer, and its session is used (“Sign in to Azure” runs `az login`). The server is found in your subscriptions; the rule covers your address or a range, then the connection is retried while Azure applies it (up to five minutes). You need the right to change the server’s firewall (“SQL Server Contributor” role or equivalent).',
        },
        { type: 'h', text: 'Service name or SID (Oracle)' },
        {
          type: 'p',
          text: 'An Oracle database typed field by field is designated by its **service name** (the usual case, `host:port/service`) or by the **SID** of its instance (older databases, a given instance of a RAC): the choice is above the field. Imports (SQL Developer, Toad, JDBC URLs `host:port:SID`) and pasted strings keep the SID as is; the home page shows it as `host:port:SID`.',
        },
        { type: 'h', text: 'TNS aliases (Oracle)' },
        {
          type: 'list',
          items: [
            '**TNS alias** mode of the connection window: the alias is picked among those of the machine’s `tnsnames.ora` (`IFILE` includes too), with the address it points to. The connection keeps the alias: a changed `tnsnames.ora` is read again at the next connection.',
            '`tnsnames.ora` is looked up in the folder chosen in the settings (“Oracle”), then `TNS_ADMIN`, `ORACLE_HOME` and the Instant Client’s `network/admin` folder.',
            '**Convert to a direct connection**: host, port and service copied into the fields (service name or SID; the whole descriptor when it has several addresses or options); the connection no longer depends on the file.',
            'A connection imported (Toad, SQL Developer) whose alias was not in the `tnsnames.ora` found at import time keeps the alias and connects as soon as the file is found — pick its folder in the settings, no new import needed.',
            '**Import** a `tnsnames.ora` (“File” menu › Import connections, or the file picked by hand): one connection per alias, with a shared account if needed; “Keep TNS aliases”, or direct connections by turning it off.',
          ],
        },
        { type: 'h', text: 'Share with a colleague' },
        {
          type: 'p',
          text: 'Connection menu › **Share…**: the connection, and its password if you wish, is **encrypted** with a passphrase (suggested, editable) and becomes a text to copy or a **QR code** to show or save as an image. The share can expire after 1 hour, 24 hours or 7 days. **Several connections** are shared together: select them on the home page then **Share…**, or folder menu › **Share the folder’s connections…**.',
        },
        {
          type: 'list',
          items: [
            'Send the text or QR code through one channel and the **passphrase through another** (phone, another messenger): one without the other reveals nothing.',
            'To receive it: “+” menu › **Import a share…** (or the home page “File” menu), then paste the text, open the file you received, a photo or screenshot of the QR code, or paste the copied image. Share text pasted straight onto the home page opens this window too.',
            'Beyond a few connections, the share is too long for a QR code: copy the text or **save it as a file**. A share of several connections needs Datanuki 0.10 or later on the recipient’s side.',
            'When several connections are received, tick the ones to import and rename them if needed; they go back to their folder. The secret of an SSH tunnel is never shared: the recipient types it.',
            'A connection you already have (received before, even renamed, or with the same address and account) is **updated** instead of being added a second time: the window tells what changes, and your name, folder, tags and protections stay. “Add as a new one” keeps a separate copy.',
            'The received connection is shown before importing (the password is never displayed); on import, its password goes to the system keychain.',
          ],
        },
        { type: 'h', text: 'Team connections' },
        {
          type: 'p',
          text: 'A **collection** of connections, in a folder the team shares: clone of a Git repository, network share, synchronized folder. Home page “File” menu › **Team connections…**: choose the folder, then create the collection or open it with the team’s passphrase, kept in the system keychain.',
        },
        {
          type: 'list',
          items: [
            'Everything is encrypted, names and servers included: the folder alone reveals nothing. With Git, Datanuki writes the files; sending them (commit, push) stays with you.',
            '**Publish to the team collection…**: menu of a connection or a folder, or the home page selection. Passwords only leave if you ask for it; without them, everyone keeps their own account. The secret of an SSH tunnel and the Salesforce authorization never leave.',
            'The collection is read again at startup and when you come back to the window. The home page button counts what is new; nothing is applied without you: tick the connections to add or update.',
            'A connection you changed is pointed out: publish your version, or take the team’s. If a colleague published in the meantime, nothing is overwritten: the collection is read again.',
            'Someone leaves the team: **Change the passphrase…** encrypts everything again. Change the database passwords too, which they may have kept.',
          ],
        },
        { type: 'h', text: 'Check' },
        {
          type: 'p',
          text: '“Check connections” (home page “Tools” menu, a folder’s menu) opens each one and closes it again: those that answer, those in error, and those missing a password (not tried, so as not to lock the account). “Test”, in a connection’s window, gives the same result, kept for the connection when it is saved.',
        },
        {
          type: 'tip',
          text: 'Oracle: the connection’s **current schema** is for application accounts whose objects live in another schema; only that schema is shown in the object tree by default.',
        },
      ],
    },
    editor: {
      title: 'SQL editor',
      summary: 'Write, run and find your queries again.',
      keywords:
        'sheet worksheet script run execute autocomplete completion definition format uppercase sql file search find',
      blocks: [
        { type: 'h', text: 'Run' },
        {
          type: 'table',
          head: ['Action', 'Shortcut'],
          rows: [
            ['Statement under the cursor, or the selection', '{key:run}'],
            ['Same, with no row limit', '{key:runAll}'],
            ['Whole script (output console)', '{key:runScript}'],
            ['Cancel the running query', '{key:cancel}'],
          ],
        },
        {
          type: 'p',
          text: 'The statement that {key:run} will run is **outlined** in the gutter. Each connection’s history keeps the statements that were run.',
        },
        {
          type: 'p',
          text: 'The `;` is not required: a **blank line** separates two statements, as does a line that **starts a new statement** (`SELECT`, `INSERT`, `UPDATE`…). A statement is never cut in the middle: blank line after a comma or an `AND`, before `FROM`, `WHERE` or `UNION`, inside parentheses, `INSERT … SELECT`, `CREATE … AS SELECT`, `WITH … SELECT`, PL/SQL blocks and procedures (which keep `/` or `GO`). Used to Toad? Settings › Editor › **A blank line ends the statement**, turned off: a blank line is just white space, only `;`, `/`, `GO` or a new statement at the start of a line ends the statement.',
        },
        { type: 'h', text: 'Write faster' },
        {
          type: 'list',
          items: [
            '**Clause-aware autocomplete**: columns after `SELECT`, `WHERE`, `SET`, tables after `FROM` or `JOIN`, and `ON` conditions suggested from the foreign keys ({key:complete} to open it).',
            "**Column values**: in `WHERE Brand = '`, `<>`, `LIKE` or `IN ('…', '`, the column’s values read from the table (distinct, sorted, 100 at most, filtered by what you typed, ignoring case and accents: `elo` finds “Élodie”); without a quote, {key:complete} inserts the whole value. Settings › Editor › **Suggest column values**.",
            '**Compound keywords** offered whole: `ORD` offers `ORDER BY`, `INN` `INNER JOIN`, `LEFT OU` `LEFT OUTER JOIN`, `IS N` `IS NULL` / `IS NOT NULL`… (and each database’s own: `CONNECT BY`, `CROSS APPLY`, `ON CONFLICT`…).',
            'Oracle: **data dictionary views** (`USER_TABLES`, `ALL_OBJECTS`, `DBA_USERS`, `V$SESSION`…) and their columns, after the schema’s tables.',
            '**Functions, procedures and packages** of the current schema, inserted with their parameters to fill in (Tab).',
            '**Go to definition**: {key:mod} + click on an object’s underlined name, or {key:definition}. A table opens in its designer, in a sheet of the tab (“DDL script” button for its CREATE TABLE); a view or a routine, in its code.',
            '**Structure** (panels menu, on the right): the worksheet’s structure, like DBeaver’s Outline — for PL/SQL, units, procedures and functions with their parameters, declarations (variables, constants, cursors, types, exceptions), blocks, conditions (IF / ELSIF / ELSE, loops, CASE), exception handlers and the code’s queries; for a query, its clauses (WITH, SELECT columns, FROM and joins with their ON, WHERE conditions, GROUP BY, HAVING, ORDER BY). A click puts the cursor on the element; the element under the cursor is highlighted; search field, expand or collapse all.',
            '**Formatting** of the selection or the statement for the database: {key:format}.',
            '**Definition of an object**: a click on a package, procedure, function, trigger, sequence, type… of the object tree shows its code in a **preview sheet** (italic title), reused by the next object; a double-click, an edit or a run keeps it. Oracle: a package or a type unfolds into **Spec** and **Body**; above the code, go from one to the other or show both.',
            '**Code folding**: the arrows next to the line numbers fold a query, a function, a block, a loop, a condition, parentheses or a comment; {key:foldToggle} for the section at the cursor, {key:foldAll} to fold all, {key:unfoldAll} to unfold all (also in the toolbar).',
            '**Object names in color** (Settings › Editor › **Object names**): tables, views, packages, procedures, sequences… take the color of their type in the object tree, with its icon if you wish. Aliases, variables and columns of the same name stay plain.',
            '**Uppercase keywords** as you type (Settings › Editor).',
            '**Find** {key:find} and **replace** {key:replace} (match case, whole word, regular expression).',
          ],
        },
        { type: 'h', text: 'Sheets and files' },
        {
          type: 'list',
          items: [
            '**Saved sheets** ({key:save}): attached to their connection, organised in folders, pinned on the connection’s card.',
            '**.sql files** ({key:open}): opened in the “Files” tab with their dialect’s highlighting, saved in their original encoding; “Link to a connection…” to run them.',
          ],
        },
      ],
    },
    results: {
      title: 'Results',
      summary: 'Grid, export, data editing, sections, formulas and charts.',
      keywords:
        'grid export excel csv json sql markdown insert edit filter column width order move record form sections group formulas sum chart map compare colour',
      blocks: [
        {
          type: 'p',
          text: 'Each query has its own **result tab**: another query, or the same one edited, opens a new one; the **same query** run again (white space aside) **updates its tab** instead of opening one more. **Pin** a result (pin next to Replay, or the tab menu) to keep it: the same query then opens another tab, to compare before and after. The grid can be sorted, resized, copied (value, row, column, as INSERT) and exported (**Export** button) to **Excel**, **CSV**, **JSON**, **Parquet** (typed columns, compressed), **SQL** (one INSERT statement per row, for a table of your choice) or **Markdown**. When the grid has not read everything, **All rows** reads the query again and writes it as it comes, with no limit and without going through the grid (progress shown, Stop button; Excel stops at 1,048,575 rows). A whole table or view is exported from the tree menu (**Export…**).',
        },
        {
          type: 'list',
          items: [
            '**All rows**: the result is limited by the settings; “**+N rows**” fetches the next N rows (N: the row count of the settings) and “All rows” fetches everything left ({key:runAll}). With PostgreSQL, SQL Server and Oracle, the read **resumes where it stopped**, without running the query again, as long as the database keeps it open: one minute at most for PostgreSQL, 30 seconds for SQL Server (a pending read holds locks there), a quarter of an hour for Oracle, and until the tab’s next statement for the first two. Past that, and with the other databases, the query runs again with a higher limit. For a long query, the “1,000 rows” button of the worksheet bar switches to “All rows”: every run of that worksheet then fetches everything at once.',
            '**Edit the data** of a table that includes its primary key: double-click a cell, add or delete rows from the menu, and the script is shown before “Apply”. Reading the data again (same query, “Replay”, a filter or sort of “Edit data”) or closing (result, worksheet, tab, application) asks before discarding changes that are not applied.',
            '**Paste from a spreadsheet** (Excel, LibreOffice, CSV) into an editable grid: from the selected cell, the values replace the existing cells and the extra lines become as many new rows; a first line of headers carrying the column names matches them by name. Numbers like “1 234,56”, dd/mm/yyyy dates, true / yes are recognized; nothing is written before “Apply”.',
            '**Edit journal**: every “Apply” (grid, “Edit data”, paste) is recorded in the History panel › Edits, per connection: table, rows updated, added, deleted, statements sent and an undo script computed from the values read before the change. “Open the undo in a worksheet” gives it to review before running it; what cannot be restored (key generated by the database, masked column) is flagged. In the “Edit data” sheet, the **Journal** button shows the one of its table.',
            '**Editor by type**: a checkbox for a boolean (one click checks or unchecks it), a calendar for a date (with or without time), a time picker, a checked number (an unreadable input is refused); a date with a time zone stays as text.',
            '**Column filters**: the funnel of a header (on hover, or “Filter column…” in its menu) keeps the rows that meet a condition (contains, starts with, =, ≠, <, >, between, empty…) or whose value is ticked in the list; “Filter on this value” and “Exclude this value” in a cell’s menu. Filters add up and are recalled above the grid; they apply to the rows read, without running the query again.',
            '**Column widths and order**: drag a header to move the column; double-click its right edge to fit the content. The layout is remembered per query (per table in “Edit data”) and restored at the next run; “Original widths and order” in the menu forgets it. Copying follows the displayed order.',
            '**Record**: for a very wide table, the “Record” button at the top of the result, a double-click on a row number or “Show as a record” show a single row, its fields one below the other: ← and → go from row to row, ↑ and ↓ from field to field; find a field by name, hide the empty ones, edit a value as in the grid.',
            '**Sections**: a column header’s menu › “Group by…”; rows are gathered under expandable bands, without touching the query.',
            '**When you switch worksheets** (or results, or go to the Console, a chart…), a result keeps its sorting, filters, sections, selection and position: the query is not run again. Running the same query again keeps the sorting, filters and sections.',
            '**Column profile** (header menu): rows, NULLs, distinct values (“all unique”), minimum, maximum, average, text lengths, most frequent values and the distribution of numbers or dates, on the rows read; “Whole result” has the database compute it when the result is truncated. In “Edit data”, clicking a value filters on it. Masked column: counts only.',
            '**Formulas in the grid footer**: click a column’s footer (count, sum, average, minimum, maximum…).',
            '**Conditional formatting**: the header’s menu › colours by value, data bars, colour scales.',
            '**Chart and map**: buttons at the top of the result; the map reads latitude / longitude or geometries (WKT, GeoJSON, WKB).',
            '**Replay**: the ↻ button of the result bar runs again the statement that produced it, even if the editor changed since (text in the tooltip, parameters taken from the worksheet); the new result replaces the old one.',
            '**Compare two results**: keep a result (A), run again or switch database, then compare (B).',
            '**Time travel** (Oracle Flashback, SQL Server temporal tables, MariaDB system-versioned tables): “Row history” in a cell’s menu (successive versions, changed values highlighted); “Compare with the past…” in the Compare menu (the query read again 15 min, 1 h… ago or at a date, compared with the current result). Oracle: FLASHBACK privilege, history limited by the UNDO retention.',
            '**Long texts** (CLOB, NCLOB, LONGTEXT, XML, JSON, nvarchar(max), multi-line texts): the button left of the value or a double-click open the viewer, highlighted for the recognised (JSON, XML, HTML, SQL, Markdown) or chosen language; “Format” indents the text, “Preview” shows Markdown text formatted. In an editable grid, the text is edited there and applied to the cell, along with the other changes.',
            '**Zoned dates** (timestamptz, TIMESTAMP WITH (LOCAL) TIME ZONE, datetimeoffset): shown in this computer’s time with its offset, the stored value in the tooltip; the “Zoned dates in this computer’s time zone” setting shows them as stored.',
            "**Binary values** (BLOB, RAW, bytea, varbinary): the cell shows the kind of content and its size (PNG image, PDF document, Word document, Excel workbook, text…); a short value (64 bytes at most: a hash, a GUID in RAW(16)…) is shown in hexadecimal, as in SQL Developer or SSMS (without `0x` on Oracle), its kind and size in a tooltip; “Copy value” ({key:copy}) copies it as shown, and “Copy as INSERT” or as a list writes it as the database’s binary literal (`HEXTORAW('…')`, `0x…`, `X'…'`). The button on the left, a double-click or “View content…” in the menu open the viewer: image (zoom and rotation with the sliders, zoom also with Ctrl and the mouse wheel); document (PDF drawn in the application, Word and OpenDocument as formatted text, Excel and Calc workbooks as tables, presentations slide by slide, older .doc, .xls and .ppt files read too, the files of a ZIP archive, formatted Markdown); .eml or .msg email (headers, message shown without scripts or remote images, attachments to save); text in the chosen encoding; hexadecimal. The content can be copied, saved to a file or opened with the system’s application. The cell’s second button saves the file directly, named after a neighbouring column (`FILE_NAME`, `FILENAME`…) when there is one. A query on a single table with a primary key does not wait for the documents: the grid shows their size and kind, and their content is read when opened (except DuckDB).",
            '**Code labels**: when a numeric or short-code column describes its values, in its comment (`1 = Permanent, 2 = Fixed-term`, `1:Permanent`, or the other way round `Permanent:1`) or in its CHECK constraint (`IN (0 /* Draft */, 1 /* Approved */)`), each cell shows the label next to the code; the full list is in the header tooltip. The case of the table name in the query does not matter.',
            '**Linked record**: a foreign key column is marked in the header; the button left of the value opens the referenced record, read only at that moment, and its own keys lead further.',
            '**Edit data** (menu of a table or a view): a worksheet without SQL editor, the editable grid over the whole height. Above: a free condition (WHERE, Enter to apply), column filters (=, ≠, <, >, contains, starts with, in, between, empty…, which can be disabled without being lost), sorting by the database (click a header); “Filter on this value” or “Exclude this value” in a cell’s menu. For a dated table, the **timeline** shows the number of rows per hour, day, week, month or year (filters applied): drag over the bars to pick a range. “As query” opens the built query in a SQL worksheet.',
            "**Spreadsheet-style selection**: drag over cells, Shift + click or Shift + arrows for a range, click a row number for the whole row (Shift + click: several), “Select the column” in the header menu, {key:selectAll} for everything. {key:copy} copies the selection without opening the editor (one cell: its value; several: a table that pastes as is into Excel); the bar below the grid shows the number of cells and the sum, average, minimum and maximum of the numbers, and also copies with the column names; the selection’s menu copies it as a list `'a', 'b'`. In an editable grid, Delete sets the selection to NULL, a right-click on the selection or on the row numbers **deletes**, restores or duplicates all its rows (then to be applied), and a paste starts at its top-left corner.",
            '**Search** the grid: {key:find}.',
          ],
        },
      ],
    },
    dataFiles: {
      title: 'Data files',
      summary: 'Query CSV, JSON, Parquet or Excel files in SQL, without importing them.',
      keywords:
        'csv tsv json jsonl parquet excel xlsx ods workbook file data duckdb drag drop join workbench attach postgres mysql sqlite',
      blocks: [
        {
          type: 'p',
          text: 'Drop **CSV, TSV, JSON, Parquet or Excel / OpenDocument** files on the window, or choose “Open a data file…” (Home’s File menu, the application menu, the command palette): they open in the **Data files** tab, an in-memory DuckDB database.',
        },
        {
          type: 'list',
          items: [
            'Each file becomes a **view** named after it (`sales 2024.csv` → `sales_2024`) that reads the file again at each query; a workbook gives one **table** per non-empty sheet (`Budget_Costs`…), with columns typed from its cells.',
            'A starter query opens in the worksheet; the object tree and autocompletion show the columns, as for a database.',
            'Several files in the same tab can be **joined**: `SELECT … FROM sales s JOIN customers c ON c.id = s.customer`. A file dropped while this tab is shown is added to it.',
            'The tab keeps the list of its files and opens them again at startup; a file that was moved or deleted is reported, then removed from the list.',
            'The “Data files” connection is created with the first file opened and appears on Home; a click opens the tab again.',
          ],
        },
        {
          type: 'tip',
          text: 'Files need no download: DuckDB’s CSV, JSON and Parquet readers are built into Datanuki (workbooks are read by Datanuki itself). A result is exported as **Parquet** from the Export button.',
        },
        { type: 'h', text: '“Local data” workbench' },
        {
          type: 'p',
          text: '“Open the “Local data” workbench” (Home’s File menu, the application menu, the palette) opens a DuckDB database **kept on this computer**, in Datanuki’s data folder: files dropped there stay as views, and `CREATE TABLE sales_2024 AS SELECT …` keeps a result from one session to the next.',
        },
        { type: 'h', text: 'Attached databases' },
        {
          type: 'p',
          text: 'In a “Data files” tab or in the workbench, the tree’s **Attach a database…** button (or the palette) attaches a saved **PostgreSQL, MySQL, MariaDB, SQLite or DuckDB** connection, always **read-only**: a single query then joins a production table with a CSV, or two databases together.',
        },
        {
          type: 'list',
          items: [
            'The database is read under a name taken from the connection: `SELECT … FROM sales.public.orders o JOIN customers_csv c ON …`; its default schema can also be written `sales.orders`. The tree shows its schemas as `sales.public`.',
            'The password is read from the keychain by Datanuki and handed to DuckDB through a temporary secret, removed right away: it appears neither in queries nor in `duckdb_secrets()`. The connection’s SSH tunnel is used.',
            'PostgreSQL, MySQL / MariaDB and SQLite need a **DuckDB extension**, which does not ship with Datanuki: it is downloaded once (extensions.duckdb.org), **after you agree**, then kept on this computer.',
            'A connection with **masked** data is never attached (DuckDB would read it in clear); Oracle and SQL Server cannot be attached (no DuckDB extension).',
            'The tab keeps its attached databases and attaches them again the next time it opens.',
          ],
        },
      ],
    },
    copy: {
      title: 'Copy between connections',
      summary: 'Copy tables or a result to another database, from one type to another.',
      keywords:
        'copy table result another connection database transfer migrate target schema oracle postgres sqlite duckdb',
      blocks: [
        {
          type: 'p',
          text: '**Copy to another connection…** (menu of a table or a view, menu of the Tables folder to choose several, button next to Export for a result) writes the rows to another saved database, even of another type: an Oracle table to PostgreSQL, a result to the “Local data” workbench…',
        },
        {
          type: 'list',
          items: [
            'Choose the **destination** (connection and schema), tick the tables and adjust their names. A missing table is **created**; if it exists, the rows are **added** to it, or replace its own (“Empty, then copy”), columns being matched by name regardless of case and accents.',
            '**Created table**: types translated into those of the target database, comments and simple default values; optionally, primary key and numbering, indexes and constraints, foreign keys between the tables copied together. “Show the script” displays it before copying; what has no equivalent is reported.',
            '**All or nothing** per table: an error or “Stop” leaves no row, nor a half-filled table. Tables follow the order of their foreign keys; the copy stops at the first one that fails.',
            'Rows **stream** from one database to the other, with no limit and without going through the grid. For a result, the whole query is read again.',
            'A **read-only** connection is never a destination; a **production** connection asks for confirmation. Columns **masked** at the source are copied masked, never in clear.',
          ],
        },
      ],
    },
    subset: {
      title: 'Extracting related rows',
      summary:
        'A few rows and everything that goes with them, anonymized, to a script or another database.',
      keywords:
        'extract extraction subset test data sample anonymize anonymization gdpr personal data foreign keys insert script',
      blocks: [
        {
          type: 'p',
          text: '**Extract related rows…** (menu of a table, or right-click on the selected rows of an editable result) rebuilds a production case in a test database: the starting rows, those their foreign keys reference and, optionally, those that depend on them (a customer’s orders, then their lines).',
        },
        {
          type: 'list',
          items: [
            '“**Find the rows**” shows the tables reached and how many rows each has; nothing is written yet. Untick a table that depends on the previous ones to leave it out, or change the “Per dependent table” limit (a **+** tells that it is reached). Rows referenced by a foreign key are always included, otherwise nothing could be inserted.',
            '**Sensitive columns**: names, e-mails, phones, addresses, IBANs… are spotted from their name or the shape of their values, and replaced with made-up but plausible values. **Read the list again**: you can choose the replacement of each column, or keep its value; what is not recognized is written in clear.',
            'A value always gets the same replacement within an extraction, and a foreign key follows the column it references: relations and groupings keep their meaning. The replacement key is drawn at random then forgotten: nothing leads back to the real values.',
            '**Destination**: a SQL script (INSERTs in the order of the foreign keys, in a transaction, with the CREATE TABLEs if you ask for them), or another connection, even of another type; missing tables are created there, and rows whose key already exists can be kept as they are.',
            '**All or nothing**: an error or “Stop” writes no row and leaves no file. The real values that are replaced never go through a file. A column **masked** by the connection is never written in clear.',
            'A table without a primary key or a unique index cannot be followed, and Datanuki does not know about relations that no foreign key declares. Tables of another schema that reference these ones are only searched if that schema is itself reached.',
          ],
        },
      ],
    },
    params: {
      title: 'Parameterised queries',
      summary: 'Run a query taken from a log, without its values.',
      keywords: 'parameter placeholder bind :name @name ? $1 log ef core hibernate values',
      blocks: [
        {
          type: 'p',
          text: 'A query copied from a log often contains **placeholders** instead of its values: `:name`, `:1`, `@name`, `?` or `$1`. Datanuki spots them when running and asks for their values once, then keeps them with the sheet.',
        },
        {
          type: 'list',
          items: [
            'Each value has a **kind**: text, number, date, NULL or raw SQL expression, written for the database.',
            'The **Parameters** panel lists the sheet’s placeholders and their values, to change before the next run.',
            '“**Read values from a log**”: paste the log excerpt (EF Core, EF6, Hibernate, Spring, PostgreSQL); values are matched by name.',
          ],
        },
        { type: 'h', text: 'Pick a value from the database' },
        {
          type: 'p',
          text: 'When the parameter is compared with a **foreign key** (`WHERE SqlScriptKey = :key`), a button at the end of the field opens the list of rows of the referenced table: the key and a readable column (`ScriptName`). Picking a row puts its key in the parameter, with the right type. The same goes for the **primary key** of the queried table.',
        },
        {
          type: 'list',
          items: [
            'Rows are only read when the list opens (200 at most); type to search the database, in the readable column as well as the key.',
            'The readable column is guessed (`…Name`, `Label`, `Title`, `Code`…); change it at the top of the list, it is kept for the table.',
            'A value can always be typed by hand.',
          ],
        },
        {
          type: 'code',
          title: 'Example',
          code: 'SELECT * FROM orders\nWHERE customer_id = :customer AND order_date >= :since',
        },
        {
          type: 'tip',
          text: 'The query actually run, values included, appears in the console and the history.',
        },
      ],
    },
    snippets: {
      title: 'Snippets',
      summary: 'Reusable query templates, with fields to fill in.',
      keywords: 'template snippet boilerplate folder colour drag field',
      blocks: [
        {
          type: 'p',
          text: 'A snippet is a query template: inserted into the sheet with a click, or suggested by autocomplete under its name. Its `${name}` fields are then filled in with Tab (fields with the same name change together).',
        },
        {
          type: 'code',
          title: 'Snippet “Duplicates in a column”',
          code: 'SELECT ${column}, COUNT(*) AS total\nFROM ${table}\nGROUP BY ${column}\nHAVING COUNT(*) > 1',
        },
        {
          type: 'list',
          items: [
            '**Scope**: all databases, one database type (every Oracle connection…) or a single connection.',
            '**Tree managed from the panel**: right-click anywhere to create a folder, a subfolder or a snippet, rename, **colour a folder**, delete.',
            '**Drag and drop**: a snippet or a folder can be dragged onto another folder, or below the list to take it out of its folder.',
            '**Order**: at each level, subfolders then snippets, sorted by name, last change or date added (the panel’s sort button).',
            '**Appearance**: an icon from the list or an emoji, and a colour, in the snippet’s window; the colour can also be changed with a right-click.',
            '**Complete with the current schema** (box above the query, remembered from one time to the next): autocompletion with the tables, columns and routines of the current schema of the tab the window was opened from, whatever database the snippet targets; disconnected tab: “Connect” next to it. Unticked: keywords only.',
            '**Parameters**: write `${name}` wherever a value changes (**Insert a parameter** button of the window); on insertion, each parameter is selected in turn (Tab moves to the next one), the same name is filled in everywhere at once, `${1:name}` sets the order.',
            '**Duplicate** (right-click a snippet, personal or team): the copy opens in the window, to be saved in **My snippets** or the **team library** when one is set up.',
            '**Write with AI** (snippet window, when the AI helpers are on): describe the query you want, the AI writes it in the editor with `${name}` parameters for the values to type, and names the snippet if it has no name yet. Opened from a tab of the same database, it knows the structure of its schema (never the data).',
            '“New snippet from selection” takes the selection or the statement under the cursor.',
          ],
        },
        { type: 'h', text: 'Team library' },
        {
          type: 'list',
          items: [
            'Settings › Editor › **Team library** (or right-click in the panel): a folder of shared snippets, usually the **clone of a Git repository**. Its snippets appear in the panel’s “Team” section, and in autocompletion.',
            'One `.sql` file per snippet, its subfolders as folders; optional comment header: `-- name:`, `-- provider:` (oracle, sql-server…), `-- description:`, `-- icon:`, `-- color:`.',
            'Editing, creating or deleting a team snippet writes the file directly: **commit and push it yourself** with Git or Gitsune (Datanuki does not embed Git). After a `git pull`, the library is read again when you come back to the window (or with the ⟳ button).',
            '“Publish to the team library” copies a personal snippet into the folder; “Copy to my snippets” does the opposite, to keep it for yourself.',
            '**Or in a shared database** (“Database” source of the same setting): a saved connection and a table (`DATANUKI_SNIPPETS` by default, created by “Create the table”). No Git: a change is visible to everyone at once; if a colleague changed the same snippet in the meantime, the library is read again and nothing is overwritten.',
          ],
        },
      ],
    },
    panels: {
      title: 'Panels and layout',
      summary: 'Put the panels wherever you like, as in Visual Studio.',
      keywords:
        'dock docking zone group tab layout drag light display slow lag smooth remote desktop rdp virtual machine server graphics card gpu seasons holidays christmas new year easter winter spring summer autumn snow snowflakes petals leaves fireflies theme hemisphere orthodox logo accessory',
      blocks: [
        {
          type: 'p',
          text: 'Objects, sheets, snippets, diagrams, results, console, plan, history, parameters and AI assistant are **dockable panels**. There are four zones: left, right, below the editor, and along the bottom across the full width.',
        },
        {
          type: 'list',
          items: [
            '**Drag a panel’s tab**: guides appear (window edges, a compass in the middle, and the centre of each group) to dock it elsewhere or open it next to another one.',
            '**Dialogs** (all of them: viewers, designers, snippets, imports, confirmations…): maximised with the button in their title bar or a double-click on it, resized from their bottom-right corner (double-click on the corner: original size); the chosen size is kept. Their main area — SQL field, list, preview, script — follows the height of the dialog.',
            'A zone holds one or more **tab groups**; the handle between two groups shares out the space.',
            '**Right-click** a tab: dock it, open it alongside, close it or collapse its zone.',
            'Shortcuts: {key:toggleObjects} (objects), {key:toggleResults} (results), {key:toggleConsole} (console), {key:toggleTerminal} (terminal).',
            '“Panels” button on the toolbar: reopen a closed panel, or go back to the original layout.',
            '**Light display** (Settings › Appearance › Accessibility): no blur, large shadows or animations, to stay smooth when everything is drawn by the processor. **Automatic** turns it on without a graphics card (virtual machine, server) or in a Remote Desktop session; **On** and **Off** force it. The setting’s description says what was detected. On Linux, without a graphics card or with the proprietary NVIDIA driver, Datanuki also turns off WebKitGTK’s DMABUF renderer, a source of heavy slowness (unless `WEBKIT_DISABLE_DMABUF_RENDERER` is already set).',
            '**Touch display** (Settings › Appearance): larger buttons, menus and rows, toolbars that scroll with a finger. **Follow the screen** turns it on for a tablet; a laptop with a touch screen keeps its layout, unless **Always**. With a finger, a **long press** opens the right-click menu.',
            '**Tablet**: held upright, the side panels open as drawers over the editor, from the buttons on either side of the worksheets. Above the on-screen keyboard, a bar gives the SQL characters, Tab, the arrows and Run. In the results, pull the **handles** of the selection to extend it. A **long press**, then a move without lifting the finger, drags a table, a connection or a panel.',
          ],
        },
        { type: 'h', text: 'Command palette and “Go to…”' },
        {
          type: 'p',
          text: '{key:palette} (or the magnifying glass at the top right) opens the **command palette**: actions of the active tab (save, commit, disconnect…) then general ones, panels, connections, open or saved worksheets, objects. {key:goTo} opens **Go to…**, without the commands: tables, views, routines and packages already read from connected tabs, worksheets and connections. The search is approximate (“oi” finds `order_items`, accents ignored); “>” at the start keeps only commands. **Enter** opens (table designer, code of a view or routine), **Shift+Enter** reads the data of a table or view; recently chosen entries come first.',
        },
        { type: 'h', text: 'Seasons and holidays' },
        {
          type: 'p',
          text: 'Settings › Appearance: **Seasons dark** and **Seasons light** change colors with the occasion of the day: **Christmas** (December 1 to 29), **New Year** (December 30 to January 2), **Easter** (Palm Sunday to Easter Monday), otherwise the season (**winter**, **spring**, **summer**, **autumn**, at the equinoxes and solstices). A discreet sky comes with them: snow piling up at the bottom of the window, confetti and fireworks, petals, fireflies or leaves, which move aside as the mouse passes. It never moves without animations or in light display, and the **Animated sky** setting turns it off while keeping the colors. Whatever the theme, the logo and the window icon wear the accessory of the occasion: Santa hat, party hat, bunny ears, woolly hat, flower crown, straw hat or beret (**Seasonal logo** setting; the macOS Dock icon does not change). **Seasons and holidays** section: choose an occasion instead of the date’s, the **hemisphere** (in the south, the seasons are inverted) and the **holiday calendar** (Orthodox: Julian Easter, Christmas on January 7). A few surprises hide in these themes: up to you to find them.',
        },
      ],
    },
    transactions: {
      title: 'Transactions',
      summary: 'Automatic or manual commit, commit and roll back.',
      keywords: 'commit rollback roll back auto autocommit manual close quit',
      blocks: [
        {
          type: 'p',
          text: 'Each tab is in **automatic** commit (each statement is committed straight away) or **manual** commit: the “Auto / Manual” button on the toolbar. Commit is **manual** by default; the settings (“Connections”) change it for every database or **per database type** (automatic for SQLite, manual for Oracle…).',
        },
        {
          type: 'list',
          items: [
            '**Commit**: {key:commit}; **Roll back**: {key:rollback} (as in SQL Developer).',
            'A badge flags uncommitted changes.',
            '**Several sheets at once**: in auto-commit, a query started while another runs in the tab goes to an extra connection (without the settings made in the sheet, `ALTER SESSION`…); in manual commit, a read (SELECT) goes there too while no change is waiting to be committed; otherwise it waits its turn, in the same transaction, and the screen says so. “Cancel query” stops only the sheet’s own query; the elapsed time is shown while it runs.',
            'Before closing the tab, disconnecting or **quitting the application**, Datanuki asks what to do with open transactions.',
          ],
        },
        {
          type: 'tip',
          text: 'Changes made in the results grid follow the tab’s transaction in manual commit.',
        },
      ],
    },
    safeguards: {
      title: 'Production and read-only',
      summary: 'Production connections flagged, risky statements confirmed, read-only.',
      keywords:
        'production prod read-only readonly safeguard update delete where truncate drop confirmation environment',
      blocks: [
        {
          type: 'p',
          text: 'In a connection’s window, **Environment** (development, test, production) and **Read-only** protect sensitive databases. A production connection shows the **PROD** badge on its tab and a red line under the worksheet toolbar.',
        },
        {
          type: 'list',
          items: [
            '**Production**: before being sent, risky statements are shown and confirmed — `UPDATE` or `DELETE` without `WHERE` (a subquery’s `WHERE` does not count), `TRUNCATE`, `DROP`, `ALTER`, `GRANT` / `REVOKE`, and “Commit” ({key:commit}) of a manual transaction. A script run with {key:runScript} asks once for all its risky statements.',
            '**Read-only**: every change is refused (data, structure, permissions, grid edits, designers, import, recompilation). SQLite, PostgreSQL, MySQL and MariaDB also enforce it in the database session; elsewhere, Datanuki enforces it.',
            '**Data masking** (Security tab of the connection, for a demo or a customer database): Datanuki masks the values before any display, copy, export, comparison or sending to the AI — columns whose name denotes personal or secret data (e-mail, phone, IBAN, password, birth, address, name…) or whose values have that shape, and column rules (`EMAIL`, `*_PHONE`): hide entirely, keep the end, or stable token (the same for the same value during the session). Masked columns cannot be edited; a masked primary key makes the grid read-only. Enforced on a machine with the environment variable `DATANUKI_MASK=force`.',
            'To change something anyway, accept “Allow changes for 15 min”, or click the lock in the worksheet toolbar: the end time is shown, and another click restores read-only. Reconnecting restores it too.',
            'Settings › Execution and results: **Confirm risky statements on every connection**, not only on production.',
          ],
        },
        {
          type: 'tip',
          text: 'Choosing “Production” also makes a connection without a color red.',
        },
      ],
    },
    multiRun: {
      title: 'Run on several databases',
      summary:
        'The same script on the databases of a folder, of a tag or chosen one by one, simulated then applied.',
      keywords:
        'sqlplus @ @@ start file package licence define accept several databases all databases multi deployment customers tenants folder tag simulate simulation apply script setting',
      blocks: [
        {
          type: 'p',
          text: 'For an application deployed on several databases (one per customer or country), put their connections in a home **folder** or give them a **tag**. Right-click “Run” › **Run on several databases…**: the selection (otherwise the statement under the cursor) runs on all of them, four at a time, each in its own session.',
        },
        {
          type: 'list',
          items: [
            '**Simulate**: each database runs the script in a transaction **rolled back** afterwards. You see, database by database, the rows changed and the result of a check `SELECT` placed after the change, without changing anything.',
            '**Apply**: confirmed, production databases named; each database is committed only if all its statements succeed, a database in error is rolled back and the others go on.',
            'Skipped: **read-only** databases, Salesforce, those **without a saved password** (enter it in “Check connections”), and in a simulation a DDL that Oracle or MySQL would commit by themselves. A checkbox removes a database from the list.',
            '**Copy the report**: one line per database, for a ticket or a summary.',
            'Without AI or a sheet: Home › **Tools** › **Run on several databases…**, and write the script in the window (it stays editable there in every case).',
            '**Pick**: besides a folder or a tag, tick the databases one by one (search by name, folder, tag or server; tick or untick all).',
            '**SQL*Plus scripts** (Oracle): `@file`, `@@file` and `START` are read **once** at launch and expanded in place, variables (`&name`, `DEFINE`, `ACCEPT`, `&1` arguments) asked once; every database receives the same statements — handy to install a package delivered as files (`@"C:\\Delivery\\licence.sql"`) on all development databases. A relative path starts from the folder of the worksheet’s file. PROMPT, SPOOL, SET… are left out; a compilation error stops that database.',
          ],
        },
        {
          type: 'p',
          text: 'With the [AI helpers](#ai): in “Write with AI” ({key:aiWrite}), turn on **For several databases** and choose the folder or tag, then describe the change (“set the SMTP server URL to smtp.new.com in GlobalSetting…”). The AI writes a script valid for all of them, from the structure of the tab’s database; review it, then **Run on N databases…**. The AI only receives the number and kind of databases, neither their names nor their data, and runs nothing.',
        },
      ],
    },
    watches: {
      title: 'Watched queries',
      summary: 'A query run again at a regular interval, with an alert.',
      keywords:
        'watch alert threshold interval minutes monitoring operations scheduled task health check',
      blocks: [
        {
          type: 'p',
          text: 'The **Watch** panel (panels menu) runs read queries again every N minutes, each on its own connection: the worksheet and its transaction are never touched. Put the cursor on a SELECT of the worksheet, then “Watch the query…”.',
        },
        {
          type: 'list',
          items: [
            '**Alert when** the number of rows, or the first value (first column of the first row), crosses a threshold (`> 0`: as soon as there are rows), or when **the result changes** from one run to the next.',
            'An alert lands in the notification center (a click leads back to the connection), the window flashes in the taskbar when it is not in front; a threshold only alerts when it is crossed, then “back to normal”.',
            'Interval from one minute to one day, maximum duration per run (cancelled beyond it), one run at a time per watch; “Try” runs it right away.',
            'The list is kept between launches (and carried by the environment transfer); a watch can be paused, edited or opened in a worksheet. Only read queries are accepted; a connection whose password is not saved cannot be watched.',
            'The [health check](#checkup) of a schema can be watched too (“Watch” in its worksheet): from every hour to every week, with an alert for new or worse findings since the previous health check.',
          ],
        },
      ],
    },
    runbooks: {
      title: 'Runbooks',
      summary: 'Operations documents with SQL cells, run step by step.',
      keywords: 'runbook procedure operations notebook cell markdown document check fix team',
      blocks: [
        {
          type: 'p',
          text: 'A **runbook** is a Markdown document whose ```sql blocks are cells to run: “check, fix, verify”, explained and repeatable. “New runbook” button next to “+” in the worksheets of a connection tab.',
        },
        {
          type: 'list',
          items: [
            '**Run through**: the formatted text, and “Run” for each SQL cell; “Run all” chains them and stops at the first error. A cell runs in the tab’s session, like a worksheet: parameters (`:id` asked once), production safeguards, transaction (commit or roll back from the bar).',
            'Under each cell: its state (statements succeeded, duration) and a preview of the first rows; the full result is in the Results panel (sorting, chart, export).',
            '**Edit**: the document’s text, in Markdown; a ```sql block (or plsql, tsql…) becomes a cell.',
            'Saved as a worksheet ({key:save}), or “Save as .md…” to a file readable everywhere (GitHub, text editor): to keep in the team’s Git repository. A `.runbook.md` file, or a .md with SQL blocks, opens as a runbook.',
            'The [health check](#checkup) writes one by itself: “**Runbook**” in its worksheet opens the remediation of its findings, to run through.',
          ],
        },
      ],
    },
    terminal: {
      title: 'Terminal',
      summary:
        'PowerShell, cmd, zsh, bash, SQL*Plus, psql, sqlcmd, mysql or sqlite3 in a panel, next to the worksheets.',
      keywords:
        'terminal console command prompt shell powershell pwsh cmd bash zsh fish sh git bash command line copy paste tabs sqlplus sql*plus run in sql*plus script @ start oracle instant client nolog psql postgresql sqlcmd sql server mysql mariadb sqlite3 sqlite client tool',
      blocks: [
        {
          type: 'p',
          text: '“**Terminal**” panel (View menu, command palette or {key:toggleTerminal}): a system shell, opened in your home folder — PowerShell 7, Windows PowerShell, Command Prompt or Git Bash on Windows, your shell (zsh, bash, fish…) on macOS and Linux. With no terminal open, the panel shows them as a **list** (shells, tools for the tab’s database): one click, or the arrow keys then Enter; after that, use the arrow next to **+**.',
        },
        {
          type: 'list',
          items: [
            'Several terminals per tab, each in its own tab of the panel; they stay open while the panel is collapsed or hidden, and close with the connection tab (or the cross, or a middle click).',
            'Copy: Ctrl+Shift+C, or Ctrl+C with a selection (without one, Ctrl+C interrupts the program); paste: Ctrl+Shift+V, Shift+Insert, Ctrl+V on Windows. On macOS: ⌘C and ⌘V.',
            'In the terminal, Ctrl alone belongs to the program (Ctrl+W deletes a word, Ctrl+R searches the history); Datanuki shortcuts with Ctrl+Shift or Ctrl+Alt (palette, panels), F1 and Ctrl+Tab still work. On macOS, ⌘ shortcuts stay with Datanuki.',
            'A program that ended keeps its screen; “**Restart**” opens a new one in the same place, the eraser clears the screen.',
          ],
        },
        {
          type: 'p',
          text: '**SQL*Plus**: for an Oracle connection, “**SQL*Plus · connection name**” opens SQL*Plus already connected to the tab’s database (same address, same account, same SYSDBA… privilege; current schema applied at start), “**SQL*Plus without a connection**” opens it with `/nolog` so you type `CONNECT` yourself. Datanuki writes the password the tab was opened with, otherwise the one from the keychain, at SQL*Plus’s prompt (whatever the language of `NLS_LANG`) once echo is off: never on the command line, never shown. With no password to pass, the terminal says so and you type it.',
        },
        {
          type: 'list',
          items: [
            'It is a **separate session**, not the worksheets’ one: its transactions, variables and locks are its own; a commit or rollback in a worksheet does not affect SQL*Plus, nor the other way round.',
            'On a **production** database, opening it is confirmed first: SQL*Plus runs everything you type, without the worksheets’ safeguards.',
            'No connected SQL*Plus for a **read-only** connection or one with **masked data** (nor under `DATANUKI_MASK=force`): it could change the database or show the data in clear.',
            'SQL*Plus missing: “**Install SQL*Plus**” downloads it from Oracle’s website with Instant Client (size and SHA-256 checksum verified) into Datanuki’s data folder, on Windows and Linux. Otherwise Datanuki looks for it in the Instant Client folder of the settings, in `ORACLE_HOME`, then in the `PATH`.',
          ],
        },
        {
          type: 'p',
          text: '**Run in SQL*Plus**: on an Oracle worksheet, the arrow next to **Run statement** (or a right-click on the button) › “**Run in SQL*Plus**” opens a SQL*Plus connected to the tab’s database that runs the selection, or else the whole worksheet, then stays open for what comes next. SQL*Plus commands (`PROMPT`, `SET`, `SPOOL`, `@script`, `WHENEVER SQLERROR`, `EXIT`…) work as usual.',
        },
        {
          type: 'list',
          items: [
            'Worksheet linked to a saved `.sql` file: SQL*Plus runs the file itself (`@file`) from its folder, so its relative `@` and `@@` find their scripts. Changed worksheet or selection: the text, started from the file’s folder.',
            'The script is read with SQL*Plus rules, not the worksheets’ ones: `;` ends a statement, `/` a PL/SQL block; a final statement with neither is not run.',
            'Same precautions as connected SQL*Plus: separate session, refused when read-only or masked; on a **production** database, the script is confirmed before it runs, and on every “**Restart**”.',
          ],
        },
        {
          type: 'p',
          text: '**Other databases’ tools**: for a PostgreSQL, SQL Server, MySQL, MariaDB or SQLite connection, “**psql · connection name**” (or **sqlcmd**, **mysql**, **mariadb**, **sqlite3**) opens the database’s command-line client, already connected like Datanuki: same connection string or same fields, same TLS mode, same account; for PostgreSQL, the current schema is applied (`search_path`). The saved password is never on the command line: psql and sqlcmd read it from their environment (`PGPASSWORD`, `SQLCMDPASSWORD`), mysql and mariadb get it at their prompt, once echo is off.',
        },
        {
          type: 'list',
          items: [
            'Like SQL*Plus: a **separate session**, confirmation on a **production** database, refused for a **read-only** connection or one with **masked data**.',
            'The tool must be installed on the computer: Datanuki looks for it in the `PATH`, then in the usual places (PostgreSQL, MySQL or MariaDB folders in Program Files, Homebrew and Postgres.app on macOS, `/opt/mssql-tools18`). When it is missing, its entry is greyed out and says what to do.',
            'sqlcmd: sqlcmd 18 or go-sqlcmd (current encryption options), or an older sqlcmd, recognized from its help; SQL Server or Windows authentication (`-E`). Microsoft Entra ID is not offered in the terminal yet.',
            'No tool for DuckDB: only one program can open a DuckDB file, and Datanuki already holds it open.',
          ],
        },
        {
          type: 'tip',
          text: 'Colors and font follow the theme and the code font; in light display mode, the terminal is drawn without the graphics card. On a locked-down computer, the `DATANUKI_TERMINAL=off` environment variable disables terminals.',
        },
      ],
    },
    shortcuts: {
      title: 'Keyboard shortcuts',
      summary: 'Every shortcut, with your system’s keys.',
      keywords: 'keyboard keys shortcut hotkey',
      blocks: [
        {
          type: 'p',
          text: 'On macOS, awkward function keys have a variant with ⌘; the editor accepts both forms everywhere. **Settings › Keyboard**: a key profile (Datanuki, Oracle SQL Developer, Toad for Oracle, SQL Server Management Studio, DBeaver) to run, explain and format as in the tool you are used to, and your own keys for each command: click its keys, then press the combination; a combination already taken is flagged, to swap with the other command. The table below follows these settings.',
        },
        { type: 'shortcuts' },
      ],
    },
    releases: {
      title: 'Updates and release notes',
      summary: 'What’s new in each version, and how to keep Datanuki up to date.',
      keywords: 'new features version changelog update release automatic install github signature',
      blocks: [
        { type: 'h', text: 'Updates' },
        {
          type: 'p',
          text: 'Datanuki looks for a new version shortly after it starts, then every six hours, among the releases published on GitHub. When it finds one, a badge appears in the tab bar next to the bell: click it to see what’s new.',
        },
        {
          type: 'steps',
          items: [
            '**Download**: the package is downloaded while you keep working, then its **signature is verified**; a package that does not match is never installed.',
            '**Restart and install**: you are asked to commit or roll back any open transaction (as when closing), worksheets and tabs are saved, then Datanuki restarts on the new version and shows what’s new.',
          ],
        },
        {
          type: 'list',
          items: [
            '**Settings › About**: automatic checks on or off, “Check now”, and the page of all releases.',
            '**Settings › About › Third-party licenses**: the components shipped with Datanuki, with their version, license and notice.',
            '“Skip this version”: it is no longer announced; the next one will be.',
            'Windows: the installer shows its progress, then starts Datanuki again. Linux: a .deb or .rpm installation asks for the administrator password; the AppImage replaces itself. macOS: the application is replaced in place.',
            'Android tablet: **Download** opens the APK in the browser, and Android installs it over the current version, with your connections and worksheets kept. iPad: the system updates the application.',
          ],
        },
        {
          type: 'tip',
          text: 'A failed automatic check (offline, proxy) stays silent and only leaves a line in the log. On a managed computer, the environment variable `DATANUKI_UPDATES=off` turns all checks off: updates are then deployed by the IT department.',
        },
        { type: 'h', text: 'Release notes' },
        {
          type: 'p',
          text: 'Release notes are shown in the language of the interface, like those of an update; a version not translated yet stays in English.',
        },
        { type: 'releases' },
      ],
    },
    constants: {
      title: 'Constants packages',
      summary:
        'Write `PKG.CONSTANT` in a query: Datanuki replaces it with its value before running it (Oracle).',
      keywords: 'oracle package constant pl/sql ora-06553 value replace specification wrapped',
      blocks: [
        {
          type: 'p',
          text: 'Many Oracle applications keep their codes and types in a **constants package**: `CASETYPE_PATENT CONSTANT INTEGER := 1;` rather than a `1` lost in the code. PL/SQL reads these constants, but **SQL does not**: `WHERE type = PKG.CASETYPE_PATENT` fails with ORA-06553 or ORA-00904. Datanuki fills that gap.',
        },
        {
          type: 'code',
          title: 'Package specification',
          code: "CREATE OR REPLACE PACKAGE APP_CONSTANTS AS\n  CASETYPE_PATENT    CONSTANT INTEGER      := 1;\n  CASETYPE_TRADEMARK CONSTANT INTEGER      := 2;\n  STATUS_ACTIVE      CONSTANT VARCHAR2(10) := 'ACTIVE';\nEND APP_CONSTANTS;",
        },
        { type: 'h', text: 'Mark the package' },
        {
          type: 'steps',
          items: [
            'In the object tree, expand **Packages** and **right-click** the package.',
            'Choose “**Constants package**”: its public constants are read from the specification, and a notification says how many were found.',
            'The package now carries a π badge in the object tree. The marking is kept for the connection.',
          ],
        },
        { type: 'h', text: 'Recognise packages by name' },
        {
          type: 'p',
          text: 'If your constants packages follow a naming rule, there is no need to mark them one by one: in **Settings › Oracle › Constants packages**, write one pattern per line. It applies to every Oracle connection, and recognised packages get the π badge on their own.',
        },
        {
          type: 'table',
          head: ['Pattern', 'Recognises'],
          rows: [
            ['`*CONSTANTS`', '`APP_CONSTANTS`, `CASE_CONSTANTS`… (`*`: any sequence)'],
            ['`PKG_?_CST`', '`PKG_A_CST`, `PKG_B_CST`… (`?`: a single character)'],
            ['`APP.*CONSTANTS`', 'the same, in the `APP` schema only'],
            ['`/^K_.+$/`', 'a regular expression, between slashes'],
          ],
        },
        {
          type: 'p',
          text: 'Case is ignored. A package recognised by a pattern can be unmarked for a connection (right-click › “Constants package”); any other package is still marked by hand.',
        },
        { type: 'h', text: 'Write the query' },
        {
          type: 'p',
          text: 'Write the constant as you would in PL/SQL. After `APP_CONSTANTS.`, autocomplete suggests the package’s constants with their values.',
        },
        {
          type: 'code',
          title: 'SQL sheet',
          code: 'SELECT *\nFROM cases\nWHERE case_type = APP_CONSTANTS.CASETYPE_PATENT\n  AND status = APP_CONSTANTS.STATUS_ACTIVE',
        },
        {
          type: 'p',
          text: "When running, Datanuki replaces each constant with its value: the database receives `WHERE case_type = 1 AND status = 'ACTIVE'`. The **console** shows the values used.",
        },
        { type: 'h', text: 'What is replaced, and what is not' },
        {
          type: 'list',
          items: [
            'Queries and DML (`SELECT`, `INSERT`, `UPDATE`, `DELETE`, `MERGE`): yes, outside strings and comments, whatever the case.',
            '`SCHEMA.PACKAGE.CONSTANT` is recognised; if two schemas have a package with the same name, the one in the current schema wins.',
            'A constant computed from another one in the same package (`C2 CONSTANT NUMBER := C1 * 2`) gets its value.',
            '**PL/SQL blocks** (`BEGIN … END`) and **DDL** (`CREATE`, `ALTER`…) are left as they are: the database reads the constant itself.',
            'An unknown name, a call to a package function or a longer path are not touched.',
          ],
        },
        {
          type: 'tip',
          text: 'A **wrapped** package is unwrapped to read its constants. After changing the package, right-click › “**Reload constants**”.',
        },
      ],
    },
    oracle: {
      title: 'Oracle and SQL*Plus',
      summary: 'SQL*Plus scripts, variables, routines, wrapped PL/SQL.',
      keywords:
        'sqlplus prompt define variable spool show errors describe desc exec @ start plsql wrap unwrap sysdba',
      blocks: [
        {
          type: 'p',
          text: 'Oracle scripts run with their **SQL*Plus commands** ({key:runScript} for the whole script):',
        },
        {
          type: 'list',
          items: [
            '`PROMPT`, `EXEC`, scripts called with `@file`, `@@file` and `START` (with their arguments).',
            'Substitution variables `&name`, `&&name`, `&1` (`DEFINE`, `UNDEFINE`, `ACCEPT`): the value is asked for if it is not defined.',
            'Bind variables (`VARIABLE`, `:name`, `PRINT`, `REFCURSOR` shown in the grid).',
            '`DESC` / `DESCRIBE` of a table, a view (synonyms included), a procedure, a function, a package or a type: columns (name, NOT NULL, type), arguments or attributes in the grid.',
            '`SHOW ERRORS` and compilation errors of procedures, functions and packages (line, column).',
            '`SPOOL` formatted by `COLUMN` and `SET LINESIZE`, `PAGESIZE`…; `SET AUTOCOMMIT`, `SHOW USER`, `WHENEVER SQLERROR`, `EXIT`.',
          ],
        },
        { type: 'h', text: 'Routines and packages' },
        {
          type: 'list',
          items: [
            'A function’s or procedure’s menu › **Run**: enter the parameters (in, out), passed by name; a returned cursor (`SYS_REFCURSOR`, a package’s `REF CURSOR`) is shown in the results grid.',
            '**Wrapped** code (Oracle 10g and later): unwrapped into a new sheet from the object’s menu.',
            '**PL/SQL debugger** (experimental): “Debug…” in the menu of a procedure, a function, a package or a trigger opens a worksheet with its code. A click on a line number sets a breakpoint; complete the proposed call block (parameter values), then “Start”: Continue (up to the next breakpoint), next line, step into the call, step out of the unit, Stop. The call stack (a click shows a level and its variables), the variables (parameters and declarations of the routine) and, at the end, the DBMS_OUTPUT output are shown beside it. Through DBMS_DEBUG, on two connections opened for it (what the program does not commit is rolled back); DEBUG CONNECT SESSION and DEBUG rights on the object; “Compile for debugging” (ALTER … COMPILE DEBUG) makes its variables readable.',
            '**Invalid objects**: schema menu › “Invalid objects…” lists the packages, views, procedures and triggers to recompile with their errors (like SHOW ERRORS); “Recompile” one by one or “Recompile all” in several passes. An object marked invalid in the tree can also be recompiled from its menu. Recompiling uses a separate connection: the sheet’s transaction is not committed.',
            '**Compilation errors in the code**: when an invalid object is opened, or when a CREATE does not compile, the faulty word is underlined, its line and statement tinted; the message shows on hover and in the list below the editor, where each line leads to the error.',
            'Constants packages: see [Constants packages](#constants).',
          ],
        },
      ],
    },
    plans: {
      title: 'Execution plans',
      summary: 'Understand how the database runs a query.',
      keywords:
        'explain plan cost index full scan analyze query plan graph tree statistics autotrace consistent gets redo wal statistics io reads memory sort',
      blocks: [
        {
          type: 'list',
          items: [
            '**Estimated plan**: {key:explain}. **Actual plan**: {key:analyze} (the query is run, then its effects rolled back).',
            'Tree of operations with costs, estimated and actual rows, time and the share of each operation.',
            '**Warnings explained**: full scans, hot spots, estimates far from reality, spills to disk.',
            '“Raw plan”: the plan as the database returned it, ready to copy.',
            '**Statistics** (actual plan): what the query consumed, each figure explained in a tooltip — logical and physical reads, redo or WAL, work memory and granted memory, temporary space, CPU, parallelism; on MySQL and MariaDB, rows scanned, read through an index or sorted, temporary tables; on DuckDB, memory and volume read. In orange, a work memory that was not enough. **Reads by object** (PostgreSQL, SQL Server, Oracle): the blocks read per table, like `STATISTICS IO`. Oracle: difference of the session’s counters (`V$MYSTAT`), like autotrace; without read access to these views, the plan shows without statistics.',
            '**Graph**: the plan as a tree, the result on the left, the tables on the right; the thicker a link, the more rows it carries. Click an operation: its details; button on the edge of a card: collapse the branch; drag to move around, Ctrl (⌘) + wheel to zoom; arrow keys to go from one operation to another, Space to collapse.',
            '**Reads** (actual plan): blocks read by each operation and those below it, already in memory or not (PostgreSQL BUFFERS, SQL Server logical reads, Oracle buffer gets), disk reads in the tooltip. Oracle: the actual plan runs the query with `STATISTICS_LEVEL = ALL` and reads `V$SQL_PLAN_STATISTICS_ALL`, like SQL Developer’s autotrace (read access to these views, otherwise an estimated plan); INSERT, UPDATE and DELETE are not run there, their plan stays estimated.',
            '**Compare** two plans of the worksheet (before / after an index, a rewrite, refreshed statistics): time, cost, reads, full scans, verdict, and the operations that appeared, disappeared or changed. The worksheet’s last 10 plans are kept.',
            '**Suggested indexes**: reported by the database (SQL Server missing indexes, with their estimated gain) or inferred from the filter of a full scan; “Index script” opens the CREATE INDEX statements in a worksheet, to review before running them.',
          ],
        },
        {
          type: 'tip',
          text: 'With AI help turned on, “Optimize” suggests indexes and rewrites, backed by the plan. Salesforce: see [Salesforce](#salesforce).',
        },
      ],
    },
    design: {
      title: 'Design and diagrams',
      summary: 'Tables, views, diagrams, Entity Framework.',
      keywords:
        'trigger table view column index foreign key diagram edmx entity framework ef core comment',
      blocks: [
        {
          type: 'list',
          items: [
            '**Design windows** for tables (columns, primary key, auto-increment, default values — and their automatic update `ON UPDATE CURRENT_TIMESTAMP` on MySQL and MariaDB —, indexes, foreign keys, CHECK, comments) and views: the SQL script is shown in the database’s dialect, then run or copied into the sheet. A table always opens in a sheet of the tab, like a worksheet (one per table); columns show right away, indexes, foreign keys and CHECKs as soon as they arrive.',
            '**Triggers** (tab of the table; SQLite, PostgreSQL, SQL Server, Oracle, MySQL, MariaDB): each trigger with its timing (before, after, instead of), its operations, its level (per row or per statement) and its code, unfolded with a click — on PostgreSQL with the function it calls. Disabling (PostgreSQL, SQL Server, Oracle) or dropping is added to the table’s script and run with the rest; “Edit in a worksheet” opens its code, “New trigger…” a template to complete in the database’s dialect.',
            '**Table statistics** (Oracle, PostgreSQL, SQL Server, MySQL, MariaDB): under its name, when the optimizer statistics were last gathered (server time, and how long ago), the estimated rows and those modified since; “Stale” when the database flags them or more than 10% of the rows changed, “Old” after 30 days, “Locked” on Oracle. “Gathering script” opens the command (`DBMS_STATS.GATHER_TABLE_STATS`, `ANALYZE`, `UPDATE STATISTICS`) in a worksheet, to review before running it.',
            '**Diagrams**: tables dragged from the object tree, relationships drawn with the mouse, alignment, undo / redo, export to PNG, SVG or SQL script.',
            '**Entity Framework 6**: EDMX model generated from a diagram or a schema, updated from the database while keeping the renames made in Visual Studio.',
            '**EF Core**: classes and context like `dotnet ef dbcontext scaffold`.',
          ],
        },
      ],
    },
    compare: {
      title: 'Schema comparison',
      summary:
        'Structure and data differences between two databases, and a synchronisation script.',
      keywords:
        'compare schema data differences synchronise synchronize diff script files folder git export versions report markdown html reference data parameters lookup code list',
      blocks: [
        {
          type: 'steps',
          items: [
            'Open the comparison tab: home page “Tools” menu, “+” menu, or a schema’s menu.',
            'Choose two connections and two schemas (A and B), even from different databases.',
            'Go through the differences: structure (columns, types, indexes, keys…), view and routine definitions side by side, and **data** matched by key.',
            'Generate the **synchronisation script** that makes B match A, to review in a sheet on B before running it.',
          ],
        },
        { type: 'h', text: 'Schema as files' },
        {
          type: 'list',
          items: [
            '**Export as files…** (schema menu): a folder, for example in a Git repository, with `datanuki-schema.json` (tables, columns, indexes, keys, comments) and one `.sql` file per object, filed by kind (`tables/`, `views/`, `packages/`…). Objects are sorted and nothing depends on the date: two exports of the same schema give the same files, and a `git diff` only shows what changed. Exporting again to the same folder only rewrites the changed files and removes those of objects that are gone.',
            'In the comparison, **Schema folder…** (connection list of A or B) takes an exported folder instead of a database: a database compared with the version kept in Git, with the script that realigns it, or two versions (two Git tags) compared without any open database. Definitions of views, routines and triggers are read back from their `.sql` files, so a change made in the repository counts; the `.sql` files of tables are generated from `datanuki-schema.json`, for reading.',
            '**Reference data**: the export window ticks the parameter or code-list tables whose rows go with the schema, in `data/<table>.json` (one table row per line of text, sorted by key: a `git diff` shows each added, removed or changed row). At most 10,000 rows per table; binary columns are left out and a table whose connection masks values is refused. A folder exported before ticks its tables again. In the comparison, tables that have a data file are compared with the database (rows matched by their key, INSERT / UPDATE / DELETE script) or with the other folder.',
            '**Report…** saves the differences as Markdown or as a self-contained HTML page (no script nor external resource, light or dark following the system): summary, added and removed objects, column-by-column changes, indexes, keys, definitions, and compared data with its differing rows (key, values of A and B), to document what changes from one version to the next.',
          ],
        },
      ],
    },
    tools: {
      title: 'Database tools',
      summary: 'Dependencies, activity, data import, bookmarks.',
      keywords:
        'dependencies activity sessions locks import csv excel bookmarks drop delete trigger disable constraint index rebuild statistics recompile active sessions chart live waits',
      blocks: [
        {
          type: 'list',
          items: [
            '**Dependencies…** (an object’s menu): a worksheet of the tab, like the table designer, with what it uses and what uses it as a mini-diagram (a click recentres on another object, “Back” returns to the previous one; reopened at the next launch); “**Drop…**” shows what dropping it affects, before you confirm.',
            '**Database activity** (button next to the bell): sessions, running queries, blocked and blocking sessions; cancel a query or end a session with one click. Above it, the **Active sessions** chart fills in with each reading (every 5 s, while the panel is open): the working sessions, stacked by what they do or wait for (CPU, disk, commits, network, other waits, locks), over 5 or 15 minutes; hovering gives the detail of an instant. Nothing more is read on the server, and the history stays in memory until Datanuki closes.',
            '**Import data…** (a table’s menu): CSV file or Excel workbook, preview, columns matched by name, all or nothing.',
            '**Object status**: in the object tree, an icon after the name marks an object with compilation errors, invalid, unusable, disabled, not validated or stale (explained in its tooltip), depending on what the database can tell. The **funnel** button above the tree keeps only the chosen statuses, one or several, in the expanded schemas; a table is listed when one of its constraints, foreign keys or indexes has that status. Click a chip to remove its status from the filter. **Act on the objects shown** recompiles, enables, validates, rebuilds or refreshes in one go everything the filter shows; a folder’s menu offers it too. A failure does not stop the other objects and is reported by name.',
            '**Scheduled jobs** (Oracle, folder of the schema): their schedule and status (running, failed, disabled); their menu runs, stops, enables, disables or drops them, and leads to their history in the administration.',
            '**Up-to-date tree**: after a CREATE, ALTER, DROP, RENAME, COMMENT… run in a worksheet, the folders concerned that were already read are read again. In manual commit, so are they after COMMIT or ROLLBACK.',
            '**Bookmarks** (the star shown when hovering an object, or its menu): objects kept at the top of the object tree, across schemas; a click on the filled star removes them.',
            '**Administration commands** (right-click in the object tree, depending on the database): enable or disable a trigger, all those of a table (its menu or its Triggers subfolder) or all those of the schema’s Triggers folder (PostgreSQL, SQL Server, Oracle); enable or disable a constraint or a foreign key, one by one or all those of a table (Oracle, SQL Server, which checks the rows again when re-enabling them); rebuild an index or those of a table; gather a table’s statistics; refresh a materialized view or all those of the schema (PostgreSQL, Oracle). The script is shown before it runs in the tab’s session, connection safeguards included, then the tree is read again. Oracle: “Recompile invalid objects” on the schema or on a folder (Packages, Types, Triggers…).',
          ],
        },
      ],
    },
    checkup: {
      title: 'Health check',
      summary: 'The weak spots of a schema, with fixes to review.',
      keywords:
        'health check runbook remediation watch periodic scheduled daily alert history since last time compare trend new resolved worse fix ai explain action plan audit wraparound replication slot vacuum pg_hba trust backup tablespace rman archivelog privileges  dba administration tuning redundant duplicate index foreign key without index primary key diagnosis report',
      blocks: [
        {
          type: 'p',
          text: 'Schema menu › “**Health check…**”: a worksheet of the tab reviews the structure of the schema and lists the **findings** of each check, most severe first. The health check changes nothing on its own: each fix is proposed, to review or to apply after confirmation.',
        },
        {
          type: 'list',
          items: [
            '**Foreign keys without an index**: without an index starting with its columns, every delete or key update in the parent table scans the whole child table (and locks more than needed on Oracle and SQL Server); CREATE INDEX proposed.',
            '**Redundant indexes**: duplicate of another index, start of a longer index, or only the primary key column; DROP INDEX proposed, never for a unique or constraint index.',
            '**Tables without a primary key**, as information when a unique index on required columns could serve as one.',
          ],
        },
        {
          type: 'p',
          text: 'On **PostgreSQL**, **SQL Server**, **Oracle**, **MySQL** and **MariaDB**, the health check also reads the configuration and the administration views, on a separate session (the worksheet’s transaction is never touched), while it reads the structure; results show up as they arrive:',
        },
        {
          type: 'list',
          items: [
            '**PostgreSQL**: risky settings (autovacuum, fsync…), **transaction ID wraparound**, **inactive replication slots** and the WAL they retain, `trust` lines of pg_hba.conf, dead rows, indexes never read, missing pg_stat_statements.',
            '**SQL Server**: server options (memory, parallelism), database options (AUTO_SHRINK, AUTO_CLOSE, PAGE_VERIFY, statistics), full and log backups from msdb, percentage file growth, enabled sa login, indexes never read.',
            '**Oracle**: log not archived, nearly full tablespaces, process and session limits, installation passwords, unusable indexes, failed scheduler jobs, RMAN backups — only V$ and the dictionary, never the views of the paid packs (AWR, ASH).',
            '**MySQL / MariaDB**: settings (InnoDB buffer pool still at 128 MB, slow query log off, InnoDB log not written at every commit, connections close to max_connections), binary log off or never purged, risky accounts (root open to other machines, anonymous accounts, accounts without a password), **replication** stopped or lagging on a replica. A “MySQL” connection to a MariaDB server is recognized by its version.',
          ],
        },
        {
          type: 'p',
          text: 'The same databases also get their **workload**: the **most expensive queries** (a query taking at least 20% of the time; “Script” opens its actual or cached plan; MySQL and MariaDB: from performance_schema, off by default on MariaDB, its text under EXPLAIN) and, except for MySQL and MariaDB, the **dominant waits**, grouped by family (locks, disk, commits, parallelism, CPU, network…), each with its usual cause.',
        },
        {
          type: 'tip',
          text: 'Oracle: the active session history (ASH) and AWR belong to the paid **Diagnostics Pack**. The health check never reads them unless the connection declares it licensed (connection window › Security): it then reads the last hour of ASH. Otherwise it sticks to the V$ views accumulated since startup.',
        },
        {
          type: 'p',
          text: 'A check that needs a privilege the account lacks (superuser, VIEW SERVER STATE, SELECT_CATALOG_ROLE…), or a newer version, is marked “**Not checked**” with the reason: it is not an error. “**Stop**” interrupts the reading.',
        },
        {
          type: 'p',
          text: '“**Fix**” applies the safest fixes in one click: index of a foreign key created, redundant index dropped, VACUUM of a table, settings reloaded without a restart, SQL Server database options and file growth, unusable Oracle index rebuilt, slow query log of MySQL and MariaDB. The script is shown and confirmed (with the connection’s safeguards: read-only, production), run on a separate connection, each statement committed at once, then the check runs again: the finding goes away, or the health check says it is still reported. “**Fix all N**” does the same for a whole check.',
        },
        {
          type: 'tip',
          text: 'What needs a restart (SPFILE, shared_preload_libraries), touches security (sa login, locked or dropped accounts) or needs knowledge of the database (indexes never read, replication slot, VACUUM of the whole database) stays a script to review.',
        },
        {
          type: 'p',
          text: 'With the AI helpers on: “**Explain**” on a finding asks the model what it means for this database, how to fix it on this version (restart, locks, maintenance window) and how to check it; “**AI action plan**” sums up the health check in five actions at most, most urgent first, each with its script to review. Answers arrive in the “AI assistant” panel. The findings, their scripts and the structure of the tables involved are sent, never data: the values of the expensive queries are replaced by `?`. The rules detect; AI only explains and orders.',
        },
        {
          type: 'p',
          text: 'Each health check is kept (30 per schema, with the connection and in the transferred environment; without the text of errors, the values of queries replaced by `?`) and compared with the previous one: “**Since the health check of …**” gives the new, resolved, worse and better findings, each finding carries its mark (“New”, “Worse”…; “Changed” when a value changed, the old one in a tooltip) and the resolved findings are listed at the bottom. The list picks an older health check (last week, before a release); the bin forgets it. A finding fixed by “Fix” updates the saved health check. The Markdown report and the AI action plan take the comparison into account.',
        },
        {
          type: 'p',
          text: '“**Watch**” runs the health check again at regular intervals (every hour, every day, every week…) from the [Watch](#watches) panel, on a separate connection and read-only; each health check run this way is kept in the history like one opened by hand. An alert goes out when new or worse findings appear since the previous health check, from the chosen severity (critical only, critical and warnings, or all); ignored findings do not count. The button becomes “Watched”; a click edits the watch.',
        },
        {
          type: 'p',
          text: '“**Runbook**” opens a remediation runbook in a new worksheet: for each failing check, from the most to the least severe, its explanation and its findings (marked “New”, “Worse”… since the previous health check), **Verify** (the check’s query, when it has one), **Fix** (the findings’ scripts, to review) and **Control**. Ignored findings are left out. Nothing is run on its own: the cells are run one by one in the tab’s session, safeguards included, and the runbook can be saved as .md to be replayed or shared.',
        },
        {
          type: 'p',
          text: '“**Script**” opens the fix of a finding in a new worksheet, “**All scripts**” those of a check: review them, then run them yourself. “**Ignore**” sets a finding aside for this connection, with an optional reason; it can be restored from “Ignored findings”. The report can be copied or saved as **Markdown** (findings, scripts, ignored findings and their reasons).',
        },
        {
          type: 'tip',
          text: 'Before dropping an index reported as redundant, check that no query names it in an optimizer hint; on SQL Server, also compare the included columns.',
        },
      ],
    },
    diagnosis: {
      title: 'Guided diagnosis',
      summary: 'Describe a symptom and let the AI look for its cause, read-only.',
      keywords:
        'guided diagnosis agent ai slow slowness slowdown since blocked locks blocking wait cause symptom investigation sessions activity storage full job failure production approval read-only catalog dba',
      blocks: [
        {
          type: 'p',
          text: 'Schema menu › “**Guided diagnosis…**” (also in the command palette and in the [health check](#checkup) sheet, with the AI helpers turned on): describe what you see — “the database has been slow since 10 am”, “queries stay blocked” — then “**Diagnose**”. PostgreSQL, SQL Server, Oracle, MySQL and MariaDB.',
        },
        {
          type: 'list',
          items: [
            'Step by step, the AI picks **reads** from a closed catalog: current sessions (waits, blocking, longest statements), activity of the last minutes (read by the activity center while it was open), the database’s health check checks (most expensive queries, dominant waits…), structure checks, changed parameters, storage, scheduled jobs.',
            'Datanuki runs them **read-only**, on a separate session, and gives it their results; each step shows what the AI wants to verify, the reads and their result. Unfolding a read shows its findings and the exact text **sent to the AI**.',
            'At most four steps, then the **diagnosis**: the most likely cause, what supports it, what to do (scripts to review, “Insert” opens them in a new sheet) and what could not be checked. The copy icon gives it as Markdown, with the symptom and the reads.',
          ],
        },
        {
          type: 'tip',
          text: 'The AI never runs anything itself and never writes SQL that is run: it only names reads of the catalog, and an unknown name is not run. Nothing sent carries data: metrics, settings and object names, the text of statements without their values (replaced by `?`), never the names of the sessions’ accounts, machines or programs. The `DATANUKI_AI` machine policy applies.',
        },
        {
          type: 'p',
          text: 'On a **production** connection, every step waits for your approval: “**Read**” runs the requested reads, “**Conclude without reading**” asks for the diagnosis from what was already read. “**Stop**” interrupts the diagnosis at any time.',
        },
        {
          type: 'tip',
          text: 'The server’s expensive queries and waits are usually cumulative since it started, and the sessions only show this moment: run the diagnosis during the slowdown, with the activity center open for a few minutes, so that it sees the problem.',
        },
      ],
    },
    admin: {
      title: 'Server administration',
      summary: 'Server parameters, users and roles, scheduled jobs, storage.',
      keywords:
        'administration dba parameters settings configuration alter system scope spfile sp_configure reconfigure set persist pg_settings postgresql.auto.conf restart users accounts logins roles privileges grant revoke lock unlock password expire scram superuser scheduled jobs pg_cron agent sql server dbms_scheduler events event_scheduler run stop history storage tablespace data files datafile tempfile filegroup autoextend grow size maximum',
      blocks: [
        {
          type: 'p',
          text: 'Schema menu › “**Administration…**” (also in the command palette and in Database activity): a sheet of the tab for PostgreSQL, SQL Server, Oracle, MySQL and MariaDB. Every change shows its script before it runs on a separate session, committed at once; “Script” opens it in a new sheet instead.',
        },
        {
          type: 'list',
          items: [
            '**Parameters**: the server’s list, filtered by name, value or description, by category (PostgreSQL), or narrowed to the **modified** ones or those **pending** a restart. The detail gives the value in use, the default and the bounds; the new value goes through ALTER SYSTEM (PostgreSQL, then a reload; Oracle, with its scope: memory, SPFILE or both), sp_configure and RECONFIGURE or the database configurations (SQL Server), SET PERSIST or SET GLOBAL (MySQL, MariaDB).',
            '**Users and roles**: accounts and roles, system ones hidden by default; granted roles and the members of a role, granted or revoked in one click; lock or unlock, change the password, expire it, drop; attributes of a PostgreSQL role (login, superuser…). SQL Server: server logins and users of the current database.',
            '**New user** or **role**: name, password, roles granted right away. The password never appears in clear in the shown script, the history or the errors; PostgreSQL receives it as a SCRAM-SHA-256 verifier.',
            '**Scheduled jobs**: pg_cron jobs, SQL Server Agent jobs, DBMS_SCHEDULER jobs or MySQL / MariaDB events, with their schedule, next and last run, the message of the last failure and the run history; “failed”, “running” and “disabled” filters, system jobs hidden by default. Run now and stop (SQL Server, Oracle), enable, disable, delete; “New job…” opens a template in a sheet. A stopped scheduler (Agent, job_queue_processes, event_scheduler) or pg_cron missing from the database is pointed out; on MySQL and MariaDB, “Start” turns the event scheduler back on.',
            '**Storage**: Oracle tablespaces and data files (used space against the maximum the files can reach), filegroups and log of the current SQL Server database, PostgreSQL tablespaces and databases, MySQL / MariaDB schemas and tables; orange bar at 85 %, red at 95 %. Oracle and SQL Server: grow a file, change its automatic growth and maximum, add a file (path suggested next to the first one); “New tablespace…” opens a template.',
          ],
        },
        {
          type: 'tip',
          text: 'The required privileges depend on the database (superuser or pg_read_all_settings for PostgreSQL, ALTER SETTINGS for SQL Server, ALTER SYSTEM and SELECT_CATALOG_ROLE for Oracle…): a refused screen says so.',
        },
      ],
    },
    notifications: {
      title: 'Notification listener',
      summary: 'Receive the database’s “push” notifications, and send some to try them out.',
      keywords:
        'notifications push listen notify dbms_alert dbms_pipe advanced queuing aq cqn dcn change notification service broker queue alert pipe',
      blocks: [
        {
          type: 'p',
          text: 'The **Listener** panel (panels menu) listens on demand to the notifications the database sends, over a separate connection: the worksheet stays free and its transaction is left alone. Listening stops with “Stop”, when the session or the tab closes, and never resumes on its own.',
        },
        {
          type: 'table',
          head: ['Database', 'Mechanism', 'Sources'],
          rows: [
            ['PostgreSQL', '`LISTEN` / `NOTIFY` (`pg_notify`)', 'Channels (case matters)'],
            ['Oracle', '`DBMS_ALERT` alerts (received on commit)', 'Alert names'],
            ['Oracle', '`DBMS_PIPE` pipes', 'Pipe names'],
            [
              'Oracle',
              'Advanced Queuing queues (RAW or object payload)',
              'One queue; subscriber, browse without removing',
            ],
            ['Oracle', 'CQN / DCN changes (ROWIDs of the rows touched)', 'Registered queries'],
            ['SQL Server', 'Service Broker queues (`RECEIVE`)', 'One queue'],
          ],
        },
        {
          type: 'list',
          items: [
            '**Test**: “Send” publishes a notification to the first source (committed at once, over a separate connection); “Script in the worksheet” inserts a sending script to run or adapt (always there, and the only way for Service Broker and CQN).',
            '**Received**: newest first, to the millisecond, with the sender, the message type or the operation and the row; a click expands the content (indented JSON). “Copy all” gives one line per notification.',
            'Panel closed while listening: its tab counts the notifications not seen yet.',
          ],
        },
        {
          type: 'tip',
          text: 'Oracle privileges: EXECUTE on DBMS_ALERT, DBMS_PIPE or DBMS_AQ, and CHANGE NOTIFICATION for CQN. With Oracle 19.4 and later, the CQN subscription is initiated by this computer: no port to open; otherwise the server must be able to call this computer back. Reading a queue (AQ in normal mode, Service Broker) removes its messages. MySQL, MariaDB, SQLite and DuckDB have no equivalent mechanism.',
        },
      ],
    },
    unitTests: {
      title: 'Unit tests (utPLSQL)',
      summary: 'Run the PL/SQL tests of an Oracle schema and read their results.',
      keywords:
        'utplsql unit tests suite test expect annotation package oracle plsql failure error',
      blocks: [
        {
          type: 'p',
          text: 'The **Tests** panel (panel menu) lists the **utPLSQL** suites (v3, or v2’s test packages) of the current schema: packages annotated with `--%suite`, their contexts and tests (`--%test`), arranged by `--%suitepath`. utPLSQL must be installed in the database (in its own schema, such as UT3, if needed) and reachable by this account; if it is not, the panel says why: not installed in this database (with the account and container it checked: on Oracle 12c and later, it is installed in the pluggable database, not in the root), or installed without EXECUTE for this account. Running tests needs no SYS connection. The `UT_TEST`, `UT_TEST_IMPL`… tables belong to SQL Developer’s unit testing, a different tool. **utPLSQL v2**: `UT_…` packages with `UT_SETUP` and `UT_TEARDOWN`, run through `utplsql.run`, results read from the DBMS_OUTPUT output.',
        },
        {
          type: 'list',
          items: [
            '**Run** runs all the tests of the schema; a row’s ▷ button (or its menu) runs one suite, one context or a single test. “Stop” interrupts the run.',
            'Each test is **passed**, **failed** (an expectation not met), **errored** (an exception) or **disabled** (`--%disabled`), with its duration; the summary counts the run.',
            'Clicking a test shows its details: failed expectations (message and calling line), ORA error stack, `DBMS_OUTPUT` output, warnings.',
            'Double-click (or “Open the code”): the package opens in a worksheet, cursor on the test’s procedure.',
            '**From a package**: object tree menu › “Run its tests (utPLSQL)”, or the button in the bar of a worksheet showing its code: the package if it is a suite, otherwise its test packages (`TEST_NAME`, `UT_NAME`…).',
            '**Re-run failures** runs only the failed or errored tests again; the **tags** list (`--%tags`) narrows the tree and the runs to one tag’s tests; the export button saves the last run as **JUnit XML**.',
          ],
        },
        {
          type: 'p',
          text: '**Prepare tests…** (Tests panel, when utPLSQL is missing or a schema has no suite, and the ✨ button of its bar) prepares a development database in one go, with an administrator account (SYS AS SYSDBA, or a new SYS connection checked before it is saved): utPLSQL **downloaded** (latest published version, SHA-256 sum checked) or taken from a **.zip archive or a folder on this computer** (closed environment), installed by the official `install_headless.sql` script in its own schema (UT3, without DDL trigger, random password then locked account); then a **dedicated test schema** (`APP_TESTS`) granted access to the tables, views, sequences, packages, procedures, functions and types of the application, with their synonyms, whose connection is saved (password in the keychain). Test packages thus live outside the application schema: a database without utPLSQL never receives an invalid test object at deployment. The scripts run in a tab of the administrator account and are followed in its console, without any password showing; running the assistant again grants access to the objects added since.',
        },
        {
          type: 'tip',
          text: 'Tests run through `ut.run` in an autonomous transaction rolled back at the end (on an extra connection when the worksheet is busy): pending changes in the worksheet are neither committed nor seen by the tests. Changing the schema in the worksheet bar reads the suites again.',
        },
      ],
    },
    salesforce: {
      title: 'Salesforce',
      summary: 'Read a Salesforce org with SOQL, read-only.',
      keywords: 'salesforce soql oauth api query plan sobject org',
      blocks: [
        {
          type: 'p',
          text: 'Datanuki reads a Salesforce org through its REST API: objects and fields in the object tree, **SOQL** queries in the sheets (with their own highlighting), results in the grid. Only `SELECT` statements are accepted.',
        },
        {
          type: 'list',
          items: [
            'Sign-in through a connected app of the org and an authorisation in the browser (OAuth “device” flow); the token stays in the keychain.',
            'No `SELECT *`: `SELECT FIELDS(ALL) FROM Account LIMIT 200`, or the list of fields.',
            '{key:explain} shows the **Query Plan**: candidate plans, the chosen plan, non-selective queries flagged.',
          ],
        },
      ],
    },
    ai: {
      title: 'AI help',
      summary: 'Write, explain and optimise queries with an AI model (optional).',
      keywords:
        'ai artificial intelligence claude copilot gemini chatgpt local assistant optimise optimize explain model modeling tables schema',
      blocks: [
        {
          type: 'p',
          text: 'AI help is **turned off by default** (Settings › AI). Once turned on: write a query from a request ({key:aiWrite}), explain an error, a query or a plan, help optimise, document a database, work on an EDMX model.',
        },
        {
          type: 'list',
          items: [
            'Providers: Claude, GitHub Copilot, Gemini, ChatGPT, an OpenAI-compatible service or a local model; keys in the keychain.',
            'By default, only the **structure** is sent (tables, columns, keys, indexes, comments), **never the data**.',
            '**Data sample** (Settings › AI: Never, On request or Always): the “Attach a data sample” checkbox of “Write with AI” and of the chat sends the first rows (3 to 20) of the tables named by the request or linked to them, 5 tables at most, so the AI understands the values (codes, formats) and writes accurate filters. Values shortened, binaries left out, sensitive columns (passwords, tokens, IBAN, card numbers…) masked. An administrator can forbid it on a computer: `DATANUKI_AI=nodata` variable (can be combined: `local,nodata`).',
            '**Chat** (AI helpers menu › “Chat with AI…”, or the “Chat” view of the **AI Assistant** panel): ask anything about databases — an error seen in an application (paste the exact message), a slow query, a design choice. The AI remembers the exchanges of the conversation; “Attach the statement under the cursor” shows it the statement; “New conversation” starts over.',
            '**Kept conversations**: every conversation stays in the connection’s history; the **Conversations** button lists them (search in questions and answers), reopens one to read or continue it, even from another sheet, or deletes it. A sheet reopens its latest conversation, even after a restart.',
            'Answers are kept per connection in the **AI Assistant** panel (“This sheet” / “Chat” / “History”).',
          ],
        },
        { type: 'h', text: 'Modeling a database' },
        {
          type: 'p',
          text: 'Schema menu › “**Model with AI…**” (also in the command palette, and when creating a database): describe what the database must hold, or what must change. The AI proposes changes — tables, columns, foreign keys, indexes, constraints, renames, removals —; it writes no SQL and runs nothing.',
        },
        {
          type: 'list',
          items: [
            '**Choose**: each change can be ticked or left out; what the database would refuse is ruled out beforehand with its reason, and what deletes or converts data is pointed out.',
            '**Preview**: the diagram of the resulting schema, with what is new, changed or dropped; **Script**: the statements Datanuki writes for your database.',
            '**Apply to the database**: the script is shown one last time. PostgreSQL, SQL Server, SQLite and DuckDB run it in a single transaction (all of it, or nothing changes); Oracle, MySQL and MariaDB commit each statement at once. “Open the script” puts it in a worksheet, to review or keep it.',
            '**Refine**: a new request starts from the resulting model, ticked changes included.',
            'Only the structure of the schema is sent: no data, no default values, no constraint conditions.',
          ],
        },
      ],
    },
    transfer: {
      title: 'Environment transfer',
      summary: 'Take your connections and settings to another machine.',
      keywords: 'export import backup migration machine encrypted password transfer',
      blocks: [
        {
          type: 'p',
          text: 'Settings › **Transfer**: connections, saved sheets, snippets, diagrams, AI assistant history and settings in a `.datanuki` file **encrypted with a password**. Connection passwords are only included if you ask for them, and go back to the keychain on import.',
        },
        {
          type: 'tip',
          text: 'The file’s contents are shown before the import: additions, or replacements where the identifier matches.',
        },
      ],
    },
  },
  releases: {
    installed: 'Installed',
    isNew: 'New',
    note: '',
    empty: 'No release notes yet.',
    untranslated: '',
    sections: {
      '✨': 'New features',
      '🐛': 'Fixes',
      '⚡': 'Performance',
      '♻️': 'Refactoring',
      '📚': 'Documentation',
      '📦': 'Build and dependencies',
    },
  },
  tour: {
    title: 'Guided tour',
    step: 'Step {current} of {total}',
    previous: 'Previous',
    next: 'Next',
    skip: 'Skip',
    finish: 'Let’s go',
    steps: [
      {
        icon: 'welcome',
        title: 'Welcome to Datanuki',
        text: 'A fast database client for SQL Server, PostgreSQL, Oracle, MySQL, MariaDB, SQLite, DuckDB and Salesforce. Here are the essentials in a few steps.',
      },
      {
        icon: 'connection',
        title: 'Your connections',
        text: 'Everything starts from the home page: create a connection, or bring in the ones from your current tools.',
        points: [
          'Passwords stored in the system keychain.',
          'Folders, tags and colours to find your way around.',
        ],
        actions: [
          { action: 'newConnection', label: 'New connection' },
          { action: 'importConnections', label: 'Import connections' },
        ],
      },
      {
        icon: 'editor',
        title: 'The SQL editor',
        text: '{key:run} runs the statement under the cursor, {key:runScript} the whole script.',
        points: [
          'Clause-aware autocomplete, with JOIN conditions suggested.',
          '{key:mod} + click on a name: go to its definition.',
        ],
      },
      {
        icon: 'results',
        title: 'The results',
        text: 'A fast grid to sort, filter, export or edit.',
        points: [
          'Sections, formulas in the grid footer, conditional formatting.',
          'Chart, map, and comparison of two results.',
        ],
      },
      {
        icon: 'panels',
        title: 'Your layout',
        text: 'Drag a panel’s tab to dock it wherever you like: left, right, below the editor or along the bottom.',
      },
      {
        icon: 'ai',
        title: 'AI help, if you want it',
        text: 'Turned off by default. Once turned on in the settings, it writes, explains and optimises your queries, without ever seeing your data.',
      },
      {
        icon: 'done',
        title: 'Over to you',
        text: 'Help is always at hand with {key:help}.',
        actions: [
          { action: 'help', label: 'Open the help' },
          { action: 'releases', label: 'See what’s new' },
        ],
      },
    ],
  },
};

# Salesforce in Datanuki

Datanuki reads a Salesforce organization through its **REST API**, **read-only**: objects
(sObjects) and their fields in the object tree, **SOQL** queries in the sheets, paginated
results in the grid (formulas, sections, charts, export), autocompletion of objects and
fields, relationships (reference fields) for diagrams and the AI assistant. No change is ever
sent: only `SELECT` statements are accepted.

## Preparing the organization (once, by an administrator)

Datanuki connects as a **connected app** of the organization (OAuth 2.0, "device" flow: no
password typed into Datanuki).

1. Setup › **App Manager** › **New Connected App** (or _External Client App_).
2. Tick **Enable OAuth Settings**, any callback URL (`http://localhost`, unused).
3. Scopes: **Manage user data via APIs (api)** and **Perform requests at any
   time (refresh_token, offline_access)**.
4. Tick **Enable for Device Flow**.
5. Untick **Require Secret for Refresh Token Flow** (Datanuki has no client secret).
6. Save, then copy the **Consumer Key** (client key).

Depending on the organization's policy, the app may also need to be allowed for the users'
profiles (Manage › _Permitted Users_).

## Connecting

1. New connection › **Salesforce**.
2. Environment: **Production** (`login.salesforce.com`), **Sandbox**
   (`test.salesforce.com`) or **My Domain** (`acme.my.salesforce.com`).
3. Paste the **client key**, then **Authorize in the browser…**: a Salesforce page opens;
   enter the code shown by Datanuki there, sign in and allow.
4. Save. The resulting **refresh token** is stored in the system keychain, like a password; it
   is never shown or written to a file. "Authorize again" replaces it (revocation on the
   Salesforce side: Personal Settings › _Connected Apps OAuth Usage_).

## Writing SOQL

- No `SELECT *`: `SELECT FIELDS(ALL) FROM Account LIMIT 200` (200 at most), or the list of
  fields. "Show data" in the object tree writes it for you.
- No joins: relationships are followed by name (`SELECT Name, Account.Name FROM
Contact`); child relationships as a subquery (`SELECT Name, (SELECT LastName FROM
Contacts) FROM Account`, displayed as JSON).
- Record count: `SELECT COUNT() FROM Account`.
- The editor speaks SOQL: its own highlighting and keywords (`INCLUDES`, `ROLLUP`,
  `WITH SECURITY_ENFORCED`…), functions (`toLabel`, `FIELDS`, `CALENDAR_YEAR`…) and date
  literals (`TODAY`, `LAST_N_DAYS:30`…), strings with `\'`. A `.sql` file containing SOQL is
  recognized ("SOQL (Salesforce)" dialect of the "Files" tab); a `:name` text parameter is
  written with its escapes, a date without quotes (`2026-10-28T08:00:00Z`).
- **Execution plan** (F10): the Salesforce _Query Plan_ (`/query?explain=`), without running
  the query. Plans considered by the optimizer, from least to most expensive, the first one
  **chosen**: leading operation (`Index`, `TableScan`, `Sharing`, `Other`), object and index
  fields, expected records, object total, relative cost and notes (filters discarded, for
  example on a non-indexed field). Warnings: **non-selective** query (relative cost above 1:
  the whole object is scanned) and full scan. No actual plan (F6 gives the estimated plan).
- Queries count against the organization's **API limits** (per 24 h): each page of 2,000
  records is one call.

## AI assistant

On a Salesforce connection, the AI helpers write and explain **SOQL**: dedicated instructions
(no joins but relationships, `FIELDS(…)` instead of `*`, date literals, aggregates,
read-only), relationship names of reference fields added to the structure sent
(`→ AccountId looks up Account (relationship name: Account)`), suitable optimization leads
(selective filters on indexed fields, API limits), based on the _Query Plan_ attached to the
request, rather than `CREATE INDEX`. As elsewhere, only the structure is sent,
never the records.

## Not yet

Writing (editing in the grid, DML), Apex code
(Tooling API), bulk export (Bulk API 2.0).

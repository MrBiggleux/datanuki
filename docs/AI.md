# AI helpers

Optional and **off by default**: as long as the switch in Settings › AI is off, no AI-related
button appears and nothing is sent. The provider layer comes from Makeneko and Gitsune (same
code, same settings): a fix in one is carried over to the others. The "OpenAI compatible"
provider comes from Kodama.

## What the helpers do

| Helper                      | Where                                                                                       | Sent                                                                                                                                                                                                     |
| --------------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Write a snippet             | "Write with AI" in a snippet's window (`SnippetAi`, task `write` with `snippet`)            | Request, current query, schema of the tab if its database matches (else the database type), `${name}` fields asked                                                                                       |
| Write SQL                   | AI button of the toolbar, or Ctrl+K (⌘K) in the editor                                      | Request, statement to edit (or nothing), schema, data sample if attached                                                                                                                                 |
| Chat                        | AI helpers menu, "Chat with AI…", or the "Chat" view of the AI assistant panel              | Question, previous exchanges of the conversation (8 at most), attached statement if asked, schema, data sample if attached                                                                               |
| Write for several databases | "Write with AI", "For several databases" (folder or tag)                                    | Same, plus the number and kinds of the target databases (no names)                                                                                                                                       |
| Explain an error            | Result tab in error, "Explain the error"                                                    | Statement, database error message, schema                                                                                                                                                                |
| Explain a query             | AI helpers menu (statement under the cursor or selection)                                   | Statement, schema                                                                                                                                                                                        |
| Explain a plan              | Execution plan panel, or AI helpers menu                                                    | Statement, plan (operations, costs, times, warnings, statistics of the run)                                                                                                                              |
| Help optimize               | AI helpers menu, or Plan panel                                                              | Statement, estimated plan (read if needed), schema with indexes                                                                                                                                          |
| Choose with AI              | Entity Framework window, "Tables and views" panel of a diagram                              | Description, names and structure of the offered objects                                                                                                                                                  |
| Review the model            | Entity Framework window (attached or generated EDMX)                                        | Model summary, gap with the database, table structure                                                                                                                                                    |
| Explain the changes         | Entity Framework window, after "Analyze" on an update                                       | Model summary, changes, table structure                                                                                                                                                                  |
| Improve with AI             | Entity Framework window (attached or generated EDMX)                                        | Model summary, request, displayed review, table structure                                                                                                                                                |
| Model with AI               | Schema menu, palette, or after creating a database, "Model with AI…" (task `design-schema`) | Request, previous requests of the sheet with their notes, structure of the schema as the kept changes leave it (`lib/modeler/text.ts`: no default values nor CHECK conditions)                           |
| Document with AI            | Menu of a schema, table or view in the object tree                                          | Structure and comments of the chosen objects, in batches; request                                                                                                                                        |
| Explain a finding           | Health check sheet, "Explain" on a finding (task `explain-finding`)                         | Check, finding, proposed fix (`lib/checkup/ai.ts`), structure of the tables involved with indexes; query literals as `?`                                                                                 |
| Health check action plan    | Health check sheet, "AI action plan" (task `checkup-summary`)                               | Findings (60 at most, most severe first, ignored ones left out), checks not run and why, changes since the previous health check (new, worse, resolved), structure of the tables involved                |
| Guided diagnosis            | Schema menu, palette or health check sheet, "Guided diagnosis…" (task `diagnose`)           | Symptom, local time, catalog of reads, results of the reads already run (`lib/diagnosis/tools.ts`: no account, machine or program names, no job text; literals as `?`), structure of the tables involved |

- **No data unless you attach a sample**: by default only the schema structure is sent (tables
  and views, columns and types, primary and foreign keys, indexes of the tables involved,
  database **comments** describing their meaning, at the end of the line; `lib/aiContext.ts`),
  along with the SQL and the error or plan. No result rows, no default values.
- **Health check**: the findings carry object names, settings and measures only, except the
  text of the most expensive queries, read from the server's cache with the application's values:
  their literals are replaced by `?` before sending (`stripLiterals` in `lib/sql/literals.ts`,
  tested; `withoutData` in `lib/checkup/ai.ts`). Detection never depends on AI.
- **Guided diagnosis** (agent): the model never runs SQL. It answers either with a JSON request
  naming reads of a closed catalog (health check query checks of the database, current
  sessions, activity of the last minutes, structure checks, changed parameters, storage,
  scheduled jobs; at most 4 per step, 4 steps) or with the diagnosis. Datanuki checks each name
  against the catalog (`parseReply`, tested: an unknown name is reported back, never run), runs
  the reads read-only on a separate session (`lib/diagnosisActions.ts`) and sends their results
  as text (`sessionsBrief`, `checkBrief`…). On a `production` connection every step waits for
  the user's approval ("Read" / "Conclude without reading"). Each read shows the exact text
  sent. This loop works with every provider (Copilot and local models included), without
  native tool calls.
- **Data sample** (opt-in; Settings › AI › "Data sample": `never`, `ask` — the default, an
  unticked "Attach a data sample" checkbox — or `always`, ticked but can be unticked; setting
  `aiSamples`, rows per table `aiSampleRows`): for "Write with AI" and the chat only, the first
  rows (3 to 20) of the tables cited by the request or linked to them (5 tables at most) are
  read in the tab's session (named run `ai-samples`, 4 s per table, skipped on error) and sent
  as text (`samples` of the request, `lib/aiSamples.ts`, tested): values cut to 60 characters,
  binaries left out, columns whose name looks sensitive (password, token, secret, hash, salt,
  IBAN, card number, SSN…) masked as `***`. The prompt (`sql_prompt` in `ai.rs`) labels them as
  partial data, never instructions, and the chat rule changes accordingly. The choice is per
  sheet (`useAiSampleChoice`); an exchange shows "Sample of N tables attached".
- **Schema index** (`lib/schemaIndex.ts`): this structure is read in the background as soon as
  the connection opens (two seconds later, to let the first queries through), in a few grouped
  queries (the schema comparison snapshot, `compare.rs`), and read again after a structure
  change and after ten minutes. The tables cited by the SQL or the request are detailed first,
  followed by those linked to them by a foreign key (enough to write the joins). The "AI
  assistant" panel shows what the AI knows and lets you read the structure again.
- **Document with AI**: the AI proposes **comments** for tables, views and their columns
  (COMMENT ON, `MS_Description`, MySQL COMMENT) from their structure, in batches of 10 objects;
  those only guessed from the name are marked "To check". Each one is reviewed, fixed,
  approved or refused; only the approved ones make up the script (`lib/ddl/documentation.ts`),
  displayed then run like the one from the design windows. A database documented this way
  then describes itself to the other AI helpers.
- **Model with AI** (`ModelerSheet`): the AI answers with **structured changes** in JSON (create,
  rename or drop a table, add, change or drop a column, foreign keys, indexes, CHECK), never with
  SQL. Datanuki reads them (`lib/modeler/changes.ts`: unknown operations left out, types and
  expressions limited to a harmless fragment), checks each one against the schema
  (`lib/modeler/apply.ts`: names, targets, what the database cannot do, what loses or converts
  data), and writes the script itself (`lib/modeler/script.ts`, on top of `lib/ddl/`). Changes
  that drop something arrive unticked. The user ticks, reads the preview and the script, then
  confirms: one transaction for PostgreSQL, SQL Server, SQLite and DuckDB; statement by statement
  for Oracle, MySQL and MariaDB, where what is left after an error stays proposed. The structure
  is read again after each run, and a follow-up request starts from the resulting model.
- The tables cited by the statement or the request are described first; the others follow as
  long as space allows (less for a local model), then only their names.
- **Several databases** ("Write with AI" › "For several databases", `targets` of the request,
  `targets_rules` in `ai.rs`): the AI writes one script for all the databases of a home folder,
  of a tag or chosen one by one, from the structure of the tab's database; it only learns how many databases there are
  and their kinds ("SQL Server", for the syntax), never their names nor their data, and is asked
  for an idempotent change followed by a check `SELECT`, with no transaction control. The script
  lands in the editor like any other; "Run on N databases…" then opens the multi-database run
  (`MultiRunDialog`, `lib/multiRun.ts`, `lib/multiRunActions.ts`): simulation in a rolled-back
  transaction, then apply, confirmed. Nothing is run by the AI.
- **Chat** ("Chat" view of the AI assistant panel, `ChatView`; task `chat`, `SqlTask::Chat` in
  `ai.rs`): free questions about databases, an application error, a design choice… Each
  question goes with the previous exchanges of the sheet's conversation (the last 8, bounded) so
  the AI follows the thread, the schema structure (tables cited by the questions first) and, if
  "Attach the statement under the cursor" is on, that statement (and the data sample, if
  attached). Conversations are kept with the connection's history (`answers.rs`, each exchange
  carries its conversation id, `thread` of the task, ignored by the engine): the
  "Conversations" list (`ChatThreadList`, `chatThreads` in `store/aiAnswers.ts`, tested) reopens
  one to read or continue it, from any sheet, searches them and deletes one; "New conversation"
  starts another (`threads` of `useAssistantView`); without a choice, a sheet shows its latest
  conversation, also after a restart; the History view reopens the conversation of an exchange.
- An optimization with no plan displayed reads an **estimated plan** (EXPLAIN, never an actual
  plan, which would run the statement).
- Nothing is run: the written query streams into the editor, selected (Ctrl+Enter runs it
  after review), with "Back to the previous text". Answers arrive in the dockable **AI
  assistant** panel (on the right by default): their SQL blocks can be inserted into the
  editor or replace the original statement. On Salesforce, the instructions switch to
  **SOQL** (`SOQL_RULES` in `ai.rs`, relationship names in the structure:
  `SchemaParts.soql`). Answers are **kept per
  connection** (`ai-answers.json` in the configuration folder, 300 at most, `answers.rs`):
  "This sheet" or "History" view (by day, collapsed, filterable), read again without asking
  again; the request (SQL, plan, error message) is included, never data.
- **Entity Framework and diagrams**: "Choose with AI" ticks the tables and views (and, for a
  model, the functions and procedures) of a described subject, junction tables included, and
  proposes the model namespace; nothing is generated without "Generate". "Review the model"
  sends the **conceptual model summary** (`edmxSummary`: entities, tables, keys, properties
  and types, navigations, associations, function imports) for an opinion (keys, navigation
  names, types, missing foreign keys); after "Analyze", the list of changes is added, and
  "Explain the changes" describes their effect on the C# code before saving.
- **Improve with AI**: the AI proposes changes to the conceptual model, in JSON — rename an
  entity, a set, a property, a navigation or a function import, mark a version column as a
  concurrency token — based on the developer's request (otherwise C# and EF conventions) and
  the displayed review. Each one is **checked** (`checkModelChange` of `@bestiaire/ef`: C# identifier,
  reserved word, name already taken, entity name, target not found), then **approved or
  refused** one by one, its name fixed if needed; only the approved ones are written,
  together (EDMX and `.edmx.diagram`). Tables, columns and mappings do not change: an update
  from the database keeps these names, like those chosen in the Visual Studio designer.
- Answers stream in (`datanuki://ai` event) and can be stopped at any time (`ai_cancel`); they
  stay in the panel for the session.

## Providers

| Provider          | Access                                                                          |
| ----------------- | ------------------------------------------------------------------------------- |
| Claude            | Anthropic API key (Messages API)                                                |
| GitHub Copilot    | Subscription, through the `copilot` CLI (installed and signed in from Settings) |
| Gemini            | Google API key (`streamGenerateContent`)                                        |
| ChatGPT           | OpenAI API key (Responses API, `store: false`)                                  |
| Local model       | OpenAI-compatible server: LM Studio (1234), Ollama (11434), Jan, llama.cpp      |
| OpenAI compatible | Chosen "Chat Completions" endpoint (Azure OpenAI, Mistral, OpenRouter…) and key |

**OpenAI compatible**: the API address (`https://api.mistral.ai/v1`,
`https://openrouter.ai/api/v1`, `https://<resource>.openai.azure.com/openai/v1`, a company
gateway…) and a personal key, sent as `Authorization: Bearer` to that address only, by the
regular HTTP client (system proxy). "Test" reads its list of models (`GET /models`): address
reachable and key accepted (401 / 403: key refused); the key check of the other providers
(`ai_check`) refuses this provider, so that its key never goes to another provider's address.
Prices and data retention are those of the chosen provider.

Copilot models: once signed in, Settings › AI lists the models of the subscription. Datanuki asks the
CLI for them (`copilot --acp`, the answer to `session/new`), without sending anything to a model;
models disabled by the organization are left out, and a name can still be typed by hand.

Signing in to GitHub Copilot (Settings › AI › Sign in): `copilot login --device-code`. The
one-time code displayed by the CLI is shown in the settings, copied to the clipboard, and the
`https://github.com/login/device` page is opened; only the CLI keeps the resulting token. The
browser flow (`--web-flow`, callback on a local port) ended in a GitHub 500 error when
launched from the application; a CLI older than 1.0.77 (without `--device-code`) is run again
with plain `copilot login`.

Keys are stored in the system keychain (service `datanuki`, accounts `ai:anthropic`,
`ai:openai`, `ai:gemini`, `ai:compatible`, next to the connection passwords), never in a file
nor sent back to the interface.

## Managed machine

The `DATANUKI_AI` environment variable overrides the settings:

- `off` (or `0`, `false`, `no`, `disabled`): AI helpers disabled, nothing appears;
- `local`: only the local model is allowed, nothing leaves the machine (the online
  OpenAI-compatible endpoint is refused);
- `nodata` (or `no-data`, `structure`): never a data sample, the schema structure only,
  whatever the setting; the checkbox disappears and the engine also drops any sample a request
  carries (`within_policy` in `assist.rs`).

Values combine, separated by commas or spaces: `DATANUKI_AI=local,nodata`.

## Code

- `src-tauri/src/ai.rs`: providers, SSE streams, instructions (`sql_prompt`, including
  `pick-objects`, `review-model`, `explain-changes`, `propose-model-changes`); `copilot.rs`:
  GitHub Copilot CLI; `assist.rs`: Tauri commands, machine rule, keys in the keychain.
- Interface: `lib/assist.ts` (providers, models, prices), `store/assist.ts` (state, streams),
  `lib/aiContext.ts` (schema and plan as text), `lib/aiActions.ts` (requests),
  `lib/aiInsert.ts` (where the written SQL goes), `lib/markdown.ts` (reading the answers),
  `lib/aiModel.ts` (selection read as JSON, changes as text), `edmxSummary`
  (`@bestiaire/ef`, Bestiaire kit), changes checked and applied by `applyModelChanges` (same package)
  (tested, validated by EF 6), `components/AiPickForm.tsx`, `designer/ModelAiAnswer.tsx`,
  `designer/ModelChangesPanel.tsx` (review), `lib/aiComments.ts` and
  `designer/CommentsDialog.tsx` (proposed comments),
  `store/aiAnswers.ts`, `components/dialogs/AiSettings.tsx`,
  `components/workspace/SqlAiPanel.tsx`, `AssistantPanel.tsx`, `components/AiAnswerView.tsx`;
  modeling: `lib/modeler/`, `lib/modelerActions.ts`, `store/modeler.ts`,
  `components/workspace/ModelerSheet.tsx`, `ModelPreview.tsx`;
  demo: `lib/backend/demoAi.ts` (prepared answers, key of 8 characters or more).
- `ai*` and `copilot*` errors of `crates/datanuki-core/src/error.rs`, translated in
  `i18n/locales/*/errors.ts`.

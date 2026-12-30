import type { Messages } from '../../index';

/** AI helpers: settings (provider, model, key), query writing, explanations. */
export const assist: Messages['assist'] = {
  intro:
    'Datanuki can write a query from your request, explain an error, a query or an execution plan, and help optimize a query, with the model of your choice. Nothing is sent until you ask, and only the schema structure (tables, columns, keys, indexes), the SQL and the error or plan: never the data of your databases, except the sample you choose to attach (below).',
  enabled: 'AI features',
  enabledDesc:
    'Query writing, explanations and optimization leads. Turned off, nothing related to AI appears in Datanuki and nothing is sent (default setting).',
  policyOff:
    'AI features are disabled on this computer by its administrator (DATANUKI_AI variable).',
  policyLocal:
    'On this computer, only a local model is allowed (DATANUKI_AI variable): nothing leaves the machine.',
  policyNoData:
    'On this computer, no data is ever sent to the AI (DATANUKI_AI variable): only the schema structure, without a sample.',
  provider: 'Provider',
  providerDesc: 'The provider only receives what you ask it to process.',
  providers: {
    anthropic: 'Claude',
    openai: 'ChatGPT',
    gemini: 'Gemini',
    copilot: 'GitHub Copilot',
    local: 'Local model',
    compatible: 'OpenAI compatible',
  },
  providerHints: {
    anthropic: 'Anthropic, API key',
    openai: 'OpenAI, API key',
    gemini: 'Google, API key',
    copilot: 'Your subscription, through its CLI',
    local: 'LM Studio, Ollama…',
    compatible: 'Your endpoint and its key',
  },
  model: 'Model',
  modelDesc:
    'Price per million tokens (input / output), billed by the provider to your account. A request uses a few thousand (more for a large schema).',
  modelHints: {
    fast: 'The fastest and cheapest',
    balanced: 'Fast and sharper',
    capable: 'The most capable',
  },
  key: 'API key',
  keyDesc: 'Stored in the system keychain, never in a file.',
  keyNotes: {
    anthropic: 'Claude API key, created in the Anthropic console and billed per use.',
    openai: 'OpenAI API key, billed per use: a ChatGPT subscription does not provide one.',
    gemini:
      'Gemini API key, created in Google AI Studio. Launch prices: Google raises them at the end of 2026 (Flash and Argon).',
  },
  keySaved: 'Key stored in the keychain',
  createKey: 'Create a key',
  save: 'Save',
  verify: 'Verify',
  remove: 'Remove the key',
  verified: 'Valid key',
  saved: 'Key saved',
  removed: 'Key removed',
  checkFailed: 'Key not verified',
  saveFailed: 'Could not save the key',
  local: {
    server: 'Server',
    serverDesc:
      'Software running the model on your machine. Start its local server (LM Studio: Developer tab › Start Server; Ollama: starts with the application).',
    custom: 'Other (enter the address)',
    url: 'API address',
    checking: 'Connecting to the server…',
    reachable: {
      one: 'Server reachable: {count} model available',
      other: 'Server reachable: {count} models available',
    },
    connected: {
      one: 'Local server reachable: {count} model',
      other: 'Local server reachable: {count} models',
    },
    test: 'Test',
    download: 'Download {name}',
    modelDesc: 'Model downloaded on the server, to pick in the list or type.',
    modelPlaceholder: 'Choose a model',
    noModels:
      'No model on this server: download one (for example Qwen3 or Gemma 3), then click “Test”.',
    unknownModel:
      'The server does not offer this model: pick one in the list (or load it in the server).',
    note: 'Nothing leaves your machine and no key is needed. A local model is slower and less accurate than an online one: Datanuki sends it less context, and a context window of at least 8,000 tokens (server setting) is recommended.',
  },
  compatible: {
    urlDesc:
      'OpenAI compatible “Chat Completions” endpoint (Azure OpenAI, Mistral, OpenRouter, a company gateway…), with your personal key.',
    examples: 'Examples: {list}',
    modelDesc:
      'Name of the model at this provider; “Test” lists those it offers (and checks the key).',
    note: 'The request goes to this address with your key, stored in the system keychain. Prices and data retention are those of this provider.',
  },
  copilot: {
    cli: 'GitHub Copilot CLI',
    detecting: 'Looking for the CLI…',
    installed: 'Version {version} installed: Datanuki runs it for each request.',
    missing: 'Not found: install it, then click “Look again”.',
    install: 'Install',
    detect: 'Look again',
    login: 'Sign-in',
    loginDesc:
      'With your GitHub account and its Copilot subscription (personal or business): Datanuki sees no token. A GitHub CLI (gh) session also works.',
    loginButton: 'Sign in',
    switchAccount: 'Switch account',
    connected: 'Signed in',
    disconnected: 'Not signed in',
    notConnected: 'No sign-in found.',
    viaLogin:
      'Signed in to GitHub as @{login} (copilot login); if the token has expired, Datanuki will tell you on the first request.',
    viaConfig: 'Signed in to GitHub (token in the Copilot CLI configuration).',
    viaGh: 'Signed in through the GitHub CLI (gh) session as @{login}.',
    viaEnv:
      'Identified by the {variable} environment variable, which takes precedence over any signed-in account.',
    loggingIn: 'Waiting for authorization on GitHub…',
    codeHint:
      'Enter this code on the GitHub page opened in your browser (it is already copied), then authorize access.',
    copyCode: 'Copy the code',
    codeCopied: 'Code copied',
    openGithub: 'Open the GitHub page',
    loggedIn: 'GitHub Copilot CLI signed in',
    loginFailed: 'Could not sign in: run “copilot login” in a terminal',
    modelDesc:
      '“auto” lets Copilot choose; otherwise pick a model of your subscription in the list, or type its name.',
    modelsLoading: 'Reading the models of your subscription…',
    modelsFailed: 'Cannot read the list of models (updating Copilot CLI may be enough): {error}',
    models: {
      one: '{count} model offered by your subscription.',
      other: '{count} models offered by your subscription.',
    },
    note: 'Each request counts in the usage of your Copilot subscription. The model has no tools: it neither reads nor changes anything on your machine.',
  },
  write: {
    generate: 'Write',
    stop: 'Stop',
    close: 'Close the AI helper',
    writing: 'Writing…',
    setup: 'The AI helpers are not set up yet (provider and API key).',
    openSettings: 'Open Settings › AI',
  },
  sql: {
    open: 'Write with AI',
    title: 'What should the query do?',
    titleEdit: 'What should change in the statement?',
    placeholder: 'E.g.: the 10 customers who ordered the most this year, with their city',
    placeholderEdit: 'E.g.: add the department name and sort by salary, highest first',
    modeNew: 'New query',
    modeEdit: 'Edit the statement',
    modeSelection: 'Edit the selection',
    desc: 'The schema structure (tables, columns, keys), the statement to edit and your request are sent to the chosen model, never data. The proposal arrives in the editor: review it before running it.',
    descSamples:
      'The schema structure, a sample of the tables involved (sensitive columns masked), the statement to edit and your request are sent to the chosen model. The proposal arrives in the editor: review it before running it.',
    proposed: 'Query proposed by AI: review it before running it.',
    undo: 'Back to the previous text',
    failed: 'Could not write the query',
  },
  actions: {
    menu: 'AI helpers',
    write: 'Write SQL…',
    explainQuery: 'Explain the query',
    optimize: 'Help optimize the query',
    explainPlan: 'Explain the plan',
    explainError: 'Explain the error',
    chat: 'Chat with AI…',
    noStatement: 'Put the cursor on a statement, or select it.',
  },
  structureFailed: 'Could not read the structure of {schema}: the AI does not know your tables',
  noStructure:
    'No table in schema {schema}: choose the schema of your objects in the toolbar so the AI knows them',
  panel: {
    title: 'AI assistant',
    indexing: 'Reading the structure of {schema}…',
    indexed: '{schema}: {tables} tables and views, {relations} foreign keys known to the AI',
    indexFailed: 'Could not read the structure of {schema}: retried on the next request',
    indexHint:
      'Tables, columns, keys and indexes read in the background for AI requests (never the data)',
    reindex: 'Read the structure again',
    empty: 'AI answers (errors, queries, plans, optimizations) will appear here.',
    emptyHint: 'AI helpers menu of the toolbar, or buttons of the Results and Plan panels.',
    kinds: {
      'explain-error': 'Error explained',
      'explain-query': 'Query explained',
      'explain-plan': 'Plan explained',
      optimize: 'Optimization leads',
      chat: 'Question',
      'explain-finding': 'Finding explained',
      'checkup-summary': 'Health check action plan',
    },
    sheetTitle: 'AI proposal',
    views: { sheet: 'This sheet', chat: 'Chat', history: 'History' },
    historyFilter: 'Filter the history…',
    historyEmpty: 'No answer kept for this connection',
    historyHint:
      'AI answers kept for this connection (up to 300), to read again without asking again.',
    clearHistory: 'Clear the connection’s history',
    confirmClearHistory: 'Clear the assistant history?',
    confirmClearHistoryBody: {
      one: 'The answer kept for this connection will be deleted.',
      other: 'The {count} answers kept for this connection will be deleted.',
    },
    today: 'Today',
    yesterday: 'Yesterday',
    expand: 'Expand the answer',
    collapse: 'Collapse the answer',
    writing: 'The model is writing its answer…',
    stop: 'Stop',
    again: 'Ask again',
    remove: 'Remove this answer',
    clear: 'Clear the answers',
    insert: 'Insert in the editor',
    replace: 'Replace the statement',
    copy: 'Copy',
    copied: 'SQL',
    replaced: 'Statement replaced: review it before running it.',
    notFound: 'Statement not found in the editor: the SQL is inserted at the cursor.',
    note: 'The SQL, the error or plan, and the schema structure are sent to the chosen model, never data. Check its answers.',
    failed: 'AI request failed',
    cancelled: 'Answer interrupted.',
  },
  chat: {
    placeholder:
      'Ask a question about databases: an error seen in an application, a query, a design choice…',
    send: 'Send',
    sendHint: 'Enter sends, Shift+Enter starts a new line',
    attach: 'Attach the statement under the cursor',
    attached: 'Attached statement',
    newThread: 'New conversation',
    newThreadHint:
      'Start over: the AI forgets the previous exchanges (the conversation stays in the list)',
    empty: 'Chat with AI about your databases',
    emptyHint:
      'It knows the structure of {schema} (tables, columns, keys, indexes), never the data. Paste the exact error message for a precise answer.',
    examples: {
      appError:
        'My application gets “Violation of PRIMARY KEY constraint” when inserting an order: where can it come from?',
      timeout: 'What should I check when an application gets timeouts on this database?',
      design: 'How can I keep the history of product price changes?',
    },
    note: 'Your question, the conversation, the attached statement and the schema structure are sent to the chosen model, never any data. Check its answers.',
    you: 'You',
    emptyHintSamples:
      'It knows the structure of {schema} (tables, columns, keys, indexes) and, with the sample ticked, a few rows of the tables involved. Paste the exact error message for a precise answer.',
    noteSamples:
      'Your question, the conversation, the attached statement, the schema structure and a sample of the tables involved (sensitive columns masked) are sent to the chosen model. Check its answers.',
    threads: 'Conversations',
    threadsHint: 'Conversations kept for this connection: reopen one to read or continue it',
    threadsFilter: 'Search conversations…',
    noThreads: 'No conversation kept',
    noThreadsHint: 'Your conversations with the AI are kept here, for this connection.',
    exchanges: { one: '{count} exchange', other: '{count} exchanges' },
    resume: 'Reopen the conversation',
    removeThread: 'Delete the conversation',
    confirmRemoveThread: 'Delete the conversation?',
    confirmRemoveThreadBody: {
      one: '“{title}” and its exchange will be deleted.',
      other: '“{title}” and its {count} exchanges will be deleted.',
    },
    sampled: {
      one: 'Sample of {count} table attached',
      other: 'Sample of {count} tables attached',
    },
  },
  design: {
    pickButton: 'Choose with AI',
    pickTitle: 'Choose with AI',
    pickPlaceholder:
      'Describe the model: “orders, their customers and products”, “payroll without the history”…',
    pickDiagramPlaceholder:
      'Describe the diagram: “orders and their customers”, “everything about employees”…',
    pickDesc:
      'AI ticks the useful objects (and junction tables) from the schema structure; check the boxes before going on.',
    pick: 'Choose',
    picking: 'The model is choosing the objects…',
    picked: { one: '{count} object ticked.', other: '{count} objects ticked.' },
    unknown: 'Not among the objects offered: {names}.',
    unreadable: 'The model’s answer is not a readable selection: rephrase the request.',
    pickFailed: 'AI could not choose',
    review: 'Review the model',
    reviewHint:
      'AI reviews the conceptual model (names, keys, navigations, types) and, after “Analyze”, how it differs from the database.',
    explainChanges: 'Explain the changes',
    improve: 'Improve with AI',
    improveHint:
      'AI proposes changes to the model (renames, concurrency tokens): you approve or refuse each one before saving.',
    improveTitle: 'Model changes proposed by AI',
    improvePlaceholder:
      'What AI should improve (optional): “PascalCase C# names”, “clear navigation names”, “French names”…',
    improveDesc:
      'Renames (entities, sets, properties, navigations, function imports) and concurrency tokens. The database, tables and mappings do not change.',
    withReview: 'The review shown is attached to the request.',
    propose: 'Propose',
    proposing: 'The model is preparing its proposals…',
    proposeFailed: 'AI could not propose changes',
    unreadableChanges:
      'The model’s answer is not a readable list of changes: rephrase the request.',
    noProposal: 'No change proposed: the model already looks right.',
    approvedCount: {
      one: '{count} approved out of {total}',
      other: '{count} approved out of {total}',
    },
    approve: 'Approve',
    refuse: 'Refuse',
    approveAll: 'Approve all',
    refuseAll: 'Refuse all',
    undoDecision: 'Undo the decision',
    decisions: { pending: 'Pending', approved: 'Approved', refused: 'Refused' },
    newName: 'New name of {target}',
    concurrencyLabel: 'concurrency token',
    changeKinds: {
      'rename-entity': 'Entity',
      'rename-set': 'Set',
      'rename-property': 'Property of {entity}',
      'rename-navigation': 'Navigation of {entity}',
      'rename-function': 'Function import',
      concurrency: 'Property of {entity}',
    },
    changeErrors: {
      'not-found': 'Not found in the model.',
      'invalid-name': 'Invalid name: letters, digits and “_”, not starting with a digit.',
      keyword: 'C# keyword.',
      taken: 'Name already used.',
      'same-as-type': 'A member cannot have the name of its entity.',
      unchanged: 'Nothing changes.',
    },
    conflicts: 'Some approved changes conflict with each other: fix their name or refuse them.',
    save: {
      one: 'Save {count} change',
      other: 'Save {count} changes',
    },
    saveHint: 'Only approved changes are written to the EDMX.',
    saved: {
      one: 'Model changed: {count} change saved',
      other: 'Model changed: {count} changes saved',
    },
    saveFailed: 'Could not save the model',
    afterSave:
      'Saved. In Visual Studio, run the T4 templates again (“Run Custom Tool”) to regenerate the classes.',
    kinds: {
      'review-model': 'Model reviewed by AI',
      'explain-changes': 'Changes explained by AI',
    },
    note: 'The model summary (entities, properties, associations) and the table structure are sent to the chosen model, never any data. Check its advice; nothing is changed.',
  },
  comments: {
    menu: 'Document with AI…',
    title: 'Document with AI',
    intro:
      'AI proposes the comments of tables, views and their columns from their structure (names, types, keys, relationships), never their data. Read, fix, approve or refuse each one: only approved comments make up the script.',
    objects: 'Tables and views: {selected} out of {total}',
    undocumented: 'To document',
    missing: { one: '{count} comment missing', other: '{count} comments missing' },
    complete: 'documented',
    placeholder:
      'Context or guidance (optional): “leave management application”, “short sentences”, “every column”…',
    overwrite: 'Also review existing comments',
    propose: 'Propose',
    proposing: 'The model is writing the comments… (batch {batch} of {of})',
    failed: 'AI could not propose comments',
    unreadable: 'The model’s answer is not a readable list of comments: rephrase the request.',
    unknown: {
      one: '{count} proposal discarded (table or column not found).',
      other: '{count} proposals discarded (tables or columns not found).',
    },
    none: 'No comment proposed.',
    objectItself: 'Table or view',
    low: 'To check',
    current: 'Current: {comment}',
    text: 'Comment of {name}',
    execute: { one: 'Set {count} comment', other: 'Set {count} comments' },
    saved: { one: '{count} comment set', other: '{count} comments set' },
  },
  samples: {
    title: 'Data sample',
    mode: 'Attach a sample',
    modes: {
      never: 'Never',
      ask: 'On request, each time',
      always: 'Always (can be unticked)',
      neverDesc:
        'Only the schema structure is sent, never any data: the checkbox appears neither in “Write with AI” nor in the conversation.',
      askDesc:
        'An “Attach a data sample” checkbox, unticked at first, in “Write with AI” and in the conversation: a few rows of the tables involved help the AI understand the values (codes, formats) and write accurate filters.',
      alwaysDesc:
        'The checkbox is ticked at first in “Write with AI” and in the conversation; untick it for a request without data.',
    },
    rows: 'Rows per table',
    rowsDesc:
      'First rows of each table named by the request or linked by a key ({tables} tables at most). Values shortened, binaries left out, sensitive columns (passwords, tokens, IBAN…) masked.',
    rowsCount: { one: '{count} row', other: '{count} rows' },
    attach: 'Attach a data sample',
    hint: '{rows} rows of each table involved ({tables} at most) are read and sent to the model, sensitive columns masked. Settings › AI to change.',
    none: 'Sample: none of the tables named by the request could be read',
  },
  demo: {
    samples: 'Sample received ({count} table(s)): the real model uses it to understand the values.',
    chat: 'Demo answer to “{question}” on {database}: the real model relies on the schema structure and on the {turns} previous exchange(s) of the conversation.\n\nTo check a hypothesis, it suggests a query for you to run:\n\n```sql\n{sql}\n```',
    commentTable: 'Data of “{name}” (written from the name).',
    commentId: 'Unique identifier of the row.',
    commentRef: 'Reference to {table}.',
    commentGeneric: '{name} (guessed from the name).',
    designShop:
      'Demo model: a simple shop. The real model follows your request. To decide: should the price paid be kept on each line?',
    designNote:
      'Demo changes, derived from the name of the table. The real ones follow your request and the structure of the schema.',
    designNext: 'Demo follow-up. The deletion arrives unticked: it deletes data.',
    designTable: 'One table per subject, with its numbered key.',
    designLink: 'Linked by a foreign key, indexed for joins.',
    designDate: 'Know when the row was created.',
    designAuthor: 'Know who wrote the note.',
    designDrop: 'Example of a deletion, to confirm.',
    designCustomers: 'Customers of the shop',
    designProducts: 'Products sold',
    designOrders: 'Orders of the customers',
    designLines: 'Products of an order',
    designNotes: 'Notes about {table}',
    commentsNote:
      'Demo comments, deduced from names and keys. The real ones are written by the chosen model.',
    proposalNote:
      'Demo proposals: PascalCase C# names. The real proposals are made by the chosen model.',
    proposalReason: 'C# convention (PascalCase)',
    proposalSet: 'Plural set, in PascalCase',
    proposalConcurrency: 'Version column: optimistic concurrency check',
    pickNote:
      'Demo choice: the tables whose name recalls the request. The real choice is made by the chosen model.',
    review:
      'Demo answer: the real review is written by the chosen model from the model summary ({count} entities).\n\n- **Suggestion**: check duplicated navigation names (`Customer1`…) and rename them in the Visual Studio designer.\n- **Warning**: a view without a primary key gets a key inferred from its non-NULL columns.',
    changes:
      'Demo answer: {count} pending changes. The real explanation is written by the chosen model.\n\n- Removed properties break the code that uses them: build after saving.\n- A property removed and another added on the same entity may be a renamed column.\n- Run the T4 templates again to regenerate the classes.',
    sqlNote: 'Demo query: the real one is written by the chosen model.',
    error:
      'Demo answer: the database rejected the statement (`{error}`). The real explanation is written by the chosen model from the error and the schema.\n\nHere is the statement, to fix:\n\n```sql\n{sql}\n```\n\n- Check the table and column names in the tree.\n- Run the statement alone ({run}) to reproduce the error.',
    query:
      'Demo answer for {database}: the real explanation is written by the chosen model.\n\n- `FROM`: the tables read, and their joins.\n- `WHERE`: the rows kept.\n- `ORDER BY`: the order of the results.',
    finding:
      'Demo answer: the real explanation is written by the chosen model, from the finding, the {database} version and the structure of the tables involved.\n\n- **What it means**: the “{check}” check reports a risk to handle.\n- **How to fix it**: start from the proposed script, review it, check locks and the maintenance window.\n- **Check**: run the health check again, the finding should be gone.{script}',
    summary:
      'Demo answer: the real action plan is written by the chosen model, from the {count} findings of the health check.\n\n1. **Handle the critical findings first** (risk of outage or data loss).\n2. **Then security**, then performance.\n3. **Group** the findings that share a cause (indexes, database options).\n\nWhat can wait: the information findings.',
    plan: 'Demo answer: the plan starts with `{line}`. The real reading of the plan is written by the chosen model.\n\n- The most expensive operations come first.\n- A full scan of a large table deserves an index.',
    optimize:
      'Demo answer: the real leads are written by the chosen model, based on the plan.\n\n- Read only the useful columns instead of `*`.\n- Index the columns of filters and joins.\n\n```sql\n{sql}\n```\n\n```sql\n{index}\n```',
  },
};

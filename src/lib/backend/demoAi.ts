import { t } from '../../i18n';
import { shortcutText } from '../shortcuts';
import type { EngineError } from '../../i18n/errors';
import type {
  AiChunk,
  AiKeyedService,
  AiOptions,
  AiService,
  AiSqlRequest,
  AiText,
  CopilotDeviceCode,
} from '../types';

/**
 * Aides IA simulées (moteur : src-tauri/src/ai.rs, reprises de Makeneko) : rien n'est envoyé
 * nulle part. Les clés « enregistrées » restent en mémoire, Copilot est « connecté » après
 * « Se connecter », deux serveurs locaux répondent (LM Studio, Ollama), un point d'accès
 * compatible OpenAI répond à toute adresse https avec une clé (repris de Kodama), et les
 * réponses préparées arrivent au fil de l'eau comme celles d'un vrai modèle.
 */

const keys = new Set<AiKeyedService | 'compatible'>();
let copilotLogged = false;
/** Connexion de démonstration annulée (bouton « Annuler »). */
let loginCancelled = false;
const listeners = new Set<(chunk: AiChunk) => void>();
const cancelled = new Set<string>();

const LABELS: Record<AiService, string> = {
  anthropic: 'Claude',
  openai: 'OpenAI',
  gemini: 'Gemini',
  copilot: 'GitHub Copilot',
  local: 'modèle local',
  compatible: "point d'accès compatible OpenAI",
};

/** Serveurs locaux « démarrés » et leurs modèles téléchargés. */
const LOCAL_MODELS: Record<string, string[]> = {
  '1234': ['google/gemma-3-12b', 'mistralai/devstral-small-2', 'qwen/qwen3-coder-30b'],
  '11434': ['gpt-oss:20b', 'llama3.2:3b', 'qwen3:8b'],
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function fail(code: string, subject = ''): never {
  throw { code, subject } satisfies EngineError;
}

function demoLocalModels(endpoint: string | undefined): string[] {
  const url = endpoint?.trim() ?? '';
  const port = /^https?:\/\/(?:localhost|127\.0\.0\.1):(\d+)\/v1\/?$/.exec(url)?.[1];
  return (port && LOCAL_MODELS[port]) || fail('aiServerUnreachable', url);
}

/** Modèles du point d'accès compatible de démonstration (toute adresse https, avec une clé). */
const COMPATIBLE_MODELS = ['gpt-oss-120b', 'mistral-small-latest', 'qwen3-coder'];

function demoCompatibleModels(endpoint: string | undefined, key: string | null | undefined) {
  const url = endpoint?.trim() ?? '';
  if (!/^https?:\/\/\S+$/.test(url)) fail('aiServerUnreachable', url);
  const typed = key?.trim();
  if (!typed && !keys.has('compatible')) fail('aiKeyMissing', LABELS.compatible);
  // Une clé saisie trop courte est refusée, comme le ferait le point d'accès (401).
  if (typed && typed.length < 8) fail('aiKeyRejected', LABELS.compatible);
  return COMPATIBLE_MODELS;
}

/** Fournisseur prêt (clé enregistrée, Copilot connecté, modèle présent), sinon l'erreur. */
function requireAi({ provider, model, endpoint }: AiOptions) {
  if (provider === 'local') {
    if (!demoLocalModels(endpoint).includes(model)) fail('aiModelMissing', model);
  } else if (provider === 'compatible') {
    if (!demoCompatibleModels(endpoint, null).includes(model)) fail('aiModelMissing', model);
  } else if (provider === 'copilot') {
    if (!copilotLogged) fail('copilotLogin');
  } else if (!keys.has(provider)) fail('aiKeyMissing', LABELS[provider]);
}

/** Réponse diffusée par morceaux (quelques mots à la fois), annulable. */
async function stream(opId: string, text: string, delay = 18): Promise<AiText> {
  await sleep(350);
  const parts = text.match(/\S+\s*|\s+/g) ?? [];
  let sent = '';
  for (let i = 0; i < parts.length; i += 3) {
    if (cancelled.delete(opId)) return { text: sent, cancelled: true };
    const chunk = parts.slice(i, i + 3).join('');
    sent += chunk;
    for (const listener of listeners) listener({ opId, text: chunk });
    await sleep(delay);
  }
  return { text, cancelled: false };
}

/** Tables du schéma décrit (`lib/aiContext.ts`) : nom et colonnes détaillées. */
function tablesOf(schema: string) {
  const tables: { name: string; columns: string[] }[] = [];
  for (const line of schema.split('\n')) {
    const table = /^(\S+) \((?:table|view|materialized-view)\)/.exec(line);
    if (table) tables.push({ name: table[1].split('.').pop()!, columns: [] });
    const column = /^ {2}(\S+) /.exec(line);
    if (column && tables.length && !/^ {2}(index|→)/.test(line))
      tables[tables.length - 1].columns.push(column[1]);
  }
  return tables;
}

/** Tables de l'échantillon joint (une par bloc, séparés par une ligne vide). */
const sampledTables = (request: AiSqlRequest) =>
  request.samples?.trim() ? request.samples.trim().split(/\n\s*\n/).length : 0;

/**
 * Requête de démonstration : la table nommée dans la demande (sinon la première) ; pour un
 * snippet, avec un champ `${…}` à remplir après l'insertion.
 */
function demoWrite(
  request: AiSqlRequest,
  instruction: string,
  current: string,
  snippet = false,
): string {
  // Écriture pour plusieurs bases : dit pour combien, comme la consigne du moteur.
  const sampled = sampledTables(request);
  const note = [
    t('assist.demo.sqlNote'),
    request.targets ? ` (${t('multiRun.bases', { count: request.targets.count })})` : '',
    sampled ? ` ${t('assist.demo.samples', { count: sampled })}` : '',
  ].join('');
  if (current.trim()) return `${current.trimEnd()}\n-- ${instruction.trim()}\n-- ${note}\n`;
  const tables = tablesOf(request.tables);
  const words = wordsOf(instruction);
  const table = tables.find((tb) => words.some((w) => sameStart(tb.name, w))) ?? tables[0];
  if (!table)
    return snippet
      ? `-- ${note}\nSELECT *\nFROM \${table}\nWHERE \${column} = \${value};\n`
      : `-- ${note}\nSELECT 1;\n`;
  const columns = table.columns.slice(0, 5);
  const filter = snippet && columns[0] ? `\nWHERE ${columns[0]} = \${${columns[0]}}` : '';
  return `-- ${instruction.trim()}\n-- ${note}\nSELECT ${columns.join(',\n       ') || '*'}\nFROM ${table.name}${filter}\nORDER BY ${columns[0] ?? 1};\n`;
}

/** Mots d'une demande sans accents (« employés » désigne EMPLOYEES) : même début de mot. */
const wordsOf = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^a-z0-9_]+/)
    .filter((w) => w.length >= 4);
const sameStart = (name: string, word: string) =>
  name.toLowerCase().slice(0, 6) === word.slice(0, 6);

/**
 * Sélection de démonstration : les objets dont le nom rappelle la demande, et les tables
 * qu'ils référencent (clés étrangères) ; sinon les trois premiers.
 */
function demoPick(request: AiSqlRequest, instruction: string, model: boolean): string {
  const words = wordsOf(instruction);
  const names: string[] = [];
  const references = new Map<string, string[]>();
  for (const line of `${request.tables}\n${model ? routinesOf(request) : ''}`.split('\n')) {
    const object = /^(\S+) \(/.exec(line);
    if (object) names.push(object[1]);
    const reference = /^ {2}→ .* references (\S+)\(/.exec(line);
    if (reference && names.length)
      references.set(names[names.length - 1], [
        ...(references.get(names[names.length - 1]) ?? []),
        reference[1],
      ]);
  }
  const named = names.filter((n) => words.some((w) => sameStart(n.split('.').pop()!, w)));
  const picked = new Set(named.length ? named : names.slice(0, 3));
  for (const name of [...picked]) for (const r of references.get(name) ?? []) picked.add(r);
  const first = [...picked][0]?.split('.').pop() ?? 'Demo';
  const pascal = first.charAt(0).toUpperCase() + first.slice(1).toLowerCase();
  return JSON.stringify({
    objects: [...picked],
    ...(model ? { namespace: `${pascal.replace(/[^A-Za-z0-9]/g, '')}Model` } : {}),
    note: t('assist.demo.pickNote'),
  });
}

const routinesOf = (request: AiSqlRequest) =>
  request.task.kind === 'pick-objects' ? (request.task.routines ?? '') : '';

/** `customer_orders` → `CustomerOrders`. */
const pascal = (name: string) =>
  name
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');

/**
 * Modifications de démonstration, lues dans le résumé du modèle (`edmxSummary`) : noms C# en
 * PascalCase, colonne de version marquée comme jeton de concurrence.
 */
function demoProposals(model: string): string {
  const changes: Record<string, string>[] = [];
  let entity = '';
  const reason = t('assist.demo.proposalReason');
  const rename = (kind: string, target: string, extra: Record<string, string> = {}) => {
    if (pascal(target) !== target)
      changes.push({ kind, ...extra, target, name: pascal(target), reason });
  };
  for (const line of model.split('\n')) {
    const head = /^Entity (\S+) \(set (\S+)\)/.exec(line);
    if (head) {
      entity = head[1];
      rename('rename-entity', entity);
      if (pascal(head[2]) !== head[2])
        changes.push({
          kind: 'rename-set',
          target: head[2],
          name: pascal(head[2]),
          reason: t('assist.demo.proposalSet'),
        });
      continue;
    }
    const navigation = /^ {2}navigation (\S+) →/.exec(line);
    if (navigation) {
      rename('rename-navigation', navigation[1], { entity });
      continue;
    }
    const property = /^ {2}(\S+) (\S+)(.*)$/.exec(line);
    if (property && property[1] !== 'key:') {
      rename('rename-property', property[1], { entity });
      if (/version/i.test(property[1]) && /^Binary/.test(property[2]) && !/concurrency/.test(line))
        changes.push({
          kind: 'concurrency',
          entity,
          target: property[1],
          reason: t('assist.demo.proposalConcurrency'),
        });
      continue;
    }
    const routine = /^Function import ([^(]+)\(/.exec(line);
    if (routine) rename('rename-function', routine[1]);
  }
  return JSON.stringify({ changes: changes.slice(0, 40), note: t('assist.demo.proposalNote') });
}

/**
 * Commentaires de démonstration, d'après le schéma décrit (`lib/aiContext.ts`) : la table,
 * sa clé, ses clés étrangères ; le reste deviné d'après le nom, « à vérifier ».
 */
function demoComments(request: AiSqlRequest, targets: string[], overwrite: boolean): string {
  const wanted = new Set(targets.map((name) => name.toLowerCase()));
  const comments: Record<string, unknown>[] = [];
  let table = '';
  let skip = true;
  const lines = request.tables.split('\n');
  for (const [i, line] of lines.entries()) {
    const head = /^(\S+) \((?:table|view)\)(.*)$/.exec(line);
    if (head) {
      table = head[1];
      skip = !wanted.has(table.toLowerCase());
      if (!skip && (overwrite || !head[2].includes(' -- ')))
        comments.push({
          table,
          comment: t('assist.demo.commentTable', { name: table.split('.').pop() ?? table }),
          confidence: 'low',
        });
      continue;
    }
    const column = /^ {2}(\S+) (\S+)( PK)?(?: NOT NULL)?( -- .*)?$/.exec(line);
    if (skip || !column || column[1] === 'index' || column[1] === '→') continue;
    if (column[4] && !overwrite) continue;
    // Clé étrangère décrite sous les colonnes : « → (colonne) references TABLE(…) ».
    let fk: RegExpExecArray | null = null;
    for (let j = i + 1; j < lines.length && lines[j].startsWith(' ') && !fk; j++) {
      const m = /^ {2}→ \((\S+)\) references (\S+?)\(/.exec(lines[j]);
      if (m?.[1] === column[1]) fk = m;
    }
    const comment = column[3]
      ? t('assist.demo.commentId')
      : fk
        ? t('assist.demo.commentRef', { table: fk[2] })
        : t('assist.demo.commentGeneric', { name: column[1].toLowerCase().replace(/_/g, ' ') });
    comments.push({
      table,
      column: column[1],
      comment,
      confidence: column[3] || fk ? 'high' : 'low',
    });
  }
  return JSON.stringify({ comments, note: t('assist.demo.commentsNote') });
}

/** Types d'une colonne selon la base décrite. */
function demoTypes(database: string) {
  const is = (name: string) => database.startsWith(name);
  if (is('Oracle'))
    return { id: 'NUMBER(10)', text: 'VARCHAR2(120)', date: 'TIMESTAMP', money: 'NUMBER(10,2)' };
  if (is('SQLite')) return { id: 'INTEGER', text: 'TEXT', date: 'TEXT', money: 'NUMERIC' };
  if (is('SQL Server') || is('Azure'))
    return { id: 'int', text: 'nvarchar(120)', date: 'datetime2', money: 'decimal(10,2)' };
  return {
    id: 'integer',
    text: 'varchar(120)',
    date: /^(MySQL|MariaDB)/.test(database) ? 'datetime' : 'timestamp',
    money: 'decimal(10,2)',
  };
}

/**
 * Modélisation de démonstration : une boutique pour une base vide ; sinon des notes et une date
 * de création pour la table nommée dans la demande (la première à défaut), puis leur suite.
 */
function demoDesign(request: AiSqlRequest, instruction: string, empty: boolean): string {
  const types = demoTypes(request.database);
  const id = { name: 'id', type: types.id, primaryKey: true, autoIncrement: true };
  const column = (name: string, type: string, more: object = {}) => ({ name, type, ...more });
  const required = { nullable: false };
  const link = (name: string) => column(name, types.id, required);
  const reason = (key: 'Table' | 'Link' | 'Date' | 'Author' | 'Drop') =>
    t(`assist.demo.design${key}`);
  if (empty)
    return JSON.stringify({
      note: t('assist.demo.designShop'),
      changes: [
        {
          op: 'create-table',
          table: 'customers',
          comment: t('assist.demo.designCustomers'),
          columns: [
            id,
            column('name', types.text, required),
            column('email', types.text, required),
            column('created_at', types.date, { default: 'CURRENT_TIMESTAMP' }),
          ],
          indexes: [{ columns: ['email'], unique: true }],
          reason: reason('Table'),
        },
        {
          op: 'create-table',
          table: 'products',
          comment: t('assist.demo.designProducts'),
          columns: [
            id,
            column('label', types.text, required),
            column('price', types.money, required),
          ],
          checks: [{ expression: 'price >= 0' }],
          reason: reason('Table'),
        },
        {
          op: 'create-table',
          table: 'orders',
          comment: t('assist.demo.designOrders'),
          columns: [
            id,
            link('customer_id'),
            column('status', types.text, { ...required, default: "'draft'" }),
            column('ordered_at', types.date),
          ],
          foreignKeys: [{ columns: ['customer_id'], refTable: 'customers', refColumns: ['id'] }],
          indexes: [{ columns: ['customer_id'] }],
          reason: reason('Link'),
        },
        {
          op: 'create-table',
          table: 'order_lines',
          comment: t('assist.demo.designLines'),
          columns: [
            { ...link('order_id'), primaryKey: true },
            { ...link('product_id'), primaryKey: true },
            column('quantity', types.id, { ...required, default: '1' }),
          ],
          foreignKeys: [
            { columns: ['order_id'], refTable: 'orders', refColumns: ['id'], onDelete: 'cascade' },
            { columns: ['product_id'], refTable: 'products', refColumns: ['id'] },
          ],
          indexes: [{ columns: ['product_id'] }],
          checks: [{ expression: 'quantity > 0' }],
          reason: reason('Link'),
        },
      ],
    });
  const tables = tablesOf(request.tables);
  const words = wordsOf(instruction);
  const table = tables.find((tb) => words.some((w) => sameStart(tb.name, w))) ?? tables[0];
  const notes = `${table.name}_notes`;
  const known = tables.find((tb) => tb.name.toLowerCase() === notes.toLowerCase());
  const key = new RegExp(
    `^${table.name.replace(/\W/g, '\\$&')} \\((?:.|\\n  )*?\\n  (\\S+) (\\S+) PK`,
    'm',
  ).exec(request.tables);
  if (known)
    return JSON.stringify({
      note: t('assist.demo.designNext'),
      changes: [
        {
          op: 'add-column',
          table: known.name,
          column: column('author', types.text),
          reason: reason('Author'),
        },
        { op: 'drop-column', table: known.name, column: 'note', reason: reason('Drop') },
      ],
    });
  return JSON.stringify({
    note: t('assist.demo.designNote'),
    changes: [
      {
        op: 'create-table',
        table: notes,
        comment: t('assist.demo.designNotes', { table: table.name }),
        columns: [
          id,
          column('parent_id', key?.[2] ?? types.id, required),
          column('note', types.text, required),
          column('created_at', types.date, { default: 'CURRENT_TIMESTAMP' }),
        ],
        foreignKeys: key
          ? [
              {
                columns: ['parent_id'],
                refTable: table.name,
                refColumns: [key[1]],
                onDelete: 'cascade',
              },
            ]
          : [],
        indexes: [{ columns: ['parent_id'] }],
        reason: reason('Link'),
      },
      ...(table.columns.some((c) => c.toLowerCase() === 'created_at')
        ? []
        : [
            {
              op: 'add-column',
              table: table.name,
              column: column('created_at', types.date),
              reason: reason('Date'),
            },
          ]),
    ],
  });
}

function demoAnswer(request: AiSqlRequest): string {
  const task = request.task;
  switch (task.kind) {
    case 'write':
      return demoWrite(request, task.instruction, task.current, task.snippet);
    case 'chat': {
      const table = tablesOf(request.tables)[0];
      const sampled = sampledTables(request);
      const answer = t('assist.demo.chat', {
        question: task.question.trim().slice(0, 120),
        database: request.database,
        turns: task.history.length,
        sql: table ? `SELECT COUNT(*)\nFROM ${table.name};` : 'SELECT 1;',
      });
      return sampled ? `${answer}\n\n${t('assist.demo.samples', { count: sampled })}` : answer;
    }
    case 'explain-error':
      return t('assist.demo.error', {
        error: task.error.split('\n')[0],
        sql: task.sql.trim(),
        run: shortcutText('run', t),
      });
    case 'explain-query':
      return t('assist.demo.query', { database: request.database });
    case 'explain-plan':
      return t('assist.demo.plan', { line: task.plan.split('\n')[0] ?? '' });
    case 'optimize': {
      const table = tablesOf(request.tables)[0];
      return t('assist.demo.optimize', {
        sql: task.sql.trim(),
        index: table
          ? `CREATE INDEX ix_${table.name.toLowerCase()}_${(table.columns[1] ?? 'id').toLowerCase()} ON ${table.name} (${table.columns[1] ?? 'id'});`
          : 'CREATE INDEX ix_example ON example (column);',
      });
    }
    case 'pick-objects':
      return demoPick(request, task.instruction, task.target === 'model');
    case 'review-model':
      return t('assist.demo.review', {
        count: task.model.split('\n').filter((l) => l.startsWith('Entity ')).length,
      });
    case 'explain-changes':
      return t('assist.demo.changes', {
        count: task.changes.split('\n').filter((l) => l.startsWith('- ')).length,
      });
    case 'propose-model-changes':
      return demoProposals(task.model);
    case 'design-schema':
      return demoDesign(request, task.instruction, task.empty);
    case 'propose-comments':
      return demoComments(request, task.targets, !!task.overwrite);
    case 'explain-finding':
      return t('assist.demo.finding', {
        database: request.database,
        check: /^Check: (.+?) \(/m.exec(task.finding)?.[1] ?? '',
        script: task.sql.trim() ? `\n\n\`\`\`sql\n${task.sql.trim()}\n\`\`\`` : '',
      });
    case 'checkup-summary':
      return t('assist.demo.summary', {
        count: /^Findings \((\d+)/m.exec(task.findings)?.[1] ?? '0',
      });
    case 'diagnose':
      return demoDiagnosis(task);
  }
}

/**
 * Diagnostic guidé de démonstration : deux étapes de lecture choisies dans le catalogue reçu
 * (sessions et activité, puis structure et réglages), puis un diagnostic préparé qui cite ce
 * qui a été lu.
 */
function demoDiagnosis(task: Extract<AiSqlRequest['task'], { kind: 'diagnose' }>): string {
  const catalog = new Set([...task.tools.matchAll(/^- (\w+):/gm)].map((m) => m[1]));
  const pick = (ids: string[]) => ids.filter((id) => catalog.has(id)).slice(0, 4);
  const request = (reason: string, tools: string[]) =>
    `\`\`\`json\n${JSON.stringify({ reason, tools })}\n\`\`\``;
  if (!task.last && task.steps.length === 0)
    return request(
      t('diagnosis.demo.reason1'),
      pick([
        'sessions',
        'activityTrend',
        'mssqlTopWaits',
        'oraTopWaits',
        'pgTopSql',
        'mssqlTopSql',
      ]),
    );
  if (!task.last && task.steps.length === 1)
    return request(t('diagnosis.demo.reason2'), pick(['structure', 'parameters', 'jobs']));
  const results = task.steps.map((s) => s.results).join('\n');
  // Sessions lues : leur décompte, dans la langue de l'interface.
  const counts = /(\d+) open, (\d+) active, (\d+) blocked/.exec(results);
  const evidence = counts
    ? t('diagnosis.result.sessions', {
        count: Number(counts[1]),
        active: counts[2],
        blocked: counts[3],
      })
    : '—';
  // Correction proposée par un contrôle lu (index d'une clé étrangère d'abord).
  const fixes = [...results.matchAll(/^ {2}Proposed fix: (.+)$/gm)].map((m) => m[1]);
  const fix = fixes.find((f) => /^CREATE INDEX/i.test(f)) ?? fixes[0];
  return t('diagnosis.demo.answer', {
    evidence,
    sql: fix ?? '-- …',
  });
}

export const demoAi = {
  async openUrl(url: string) {
    window.open(url, '_blank', 'noopener');
  },
  async aiPolicy() {
    return { disabled: false, localOnly: false, noData: false };
  },
  async aiStatus() {
    await sleep(80);
    return {
      anthropicKey: keys.has('anthropic'),
      openaiKey: keys.has('openai'),
      geminiKey: keys.has('gemini'),
      compatibleKey: keys.has('compatible'),
    };
  },
  async setAiKey(provider: AiKeyedService | 'compatible', key: string | null) {
    await sleep(120);
    if (key?.trim()) keys.add(provider);
    else keys.delete(provider);
  },
  async aiCheck(provider: AiKeyedService, key: string | null) {
    await sleep(500);
    const typed = key?.trim();
    if (!typed && !keys.has(provider)) fail('aiKeyMissing', LABELS[provider]);
    // Une clé saisie trop courte est refusée, comme le ferait le service.
    if (typed && typed.length < 8) fail('aiKeyRejected', LABELS[provider]);
  },
  async aiLocalModels(endpoint: string, provider?: AiService, key?: string | null) {
    await sleep(300);
    if (provider === 'compatible') return demoCompatibleModels(endpoint, key);
    return demoLocalModels(endpoint);
  },
  async copilotStatus() {
    await sleep(150);
    return {
      installed: true,
      version: '1.0.103',
      auth: copilotLogged
        ? { source: 'login' as const, login: 'datanuki-demo', detail: 'https://github.com' }
        : null,
    };
  },
  async copilotModels() {
    await sleep(700);
    if (!copilotLogged) fail('copilotLogin');
    return ['auto', 'claude-sonnet-5.6', 'claude-haiku-5.5', 'gpt-5.6', 'gemini-3.8-flash'];
  },
  async copilotLogin(onCode: (code: CopilotDeviceCode) => void) {
    loginCancelled = false;
    await sleep(600);
    onCode({ url: 'https://github.com/login/device', code: 'D4TA-NUK1' });
    // Démonstration : l'autorisation sur github.com est simulée (annulable).
    for (let i = 0; i < 40; i++) {
      await sleep(100);
      if (loginCancelled) fail('aiProvider', 'copilot login');
    }
    copilotLogged = true;
  },
  async copilotLoginCancel() {
    loginCancelled = true;
  },
  async aiSql(request: AiSqlRequest, opId: string) {
    requireAi(request);
    return stream(opId, demoAnswer(request), request.task.kind === 'write' ? 14 : 22);
  },
  async aiCancel(opId: string) {
    cancelled.add(opId);
  },
  onAiChunk(callback: (chunk: AiChunk) => void) {
    listeners.add(callback);
    return () => void listeners.delete(callback);
  },
};

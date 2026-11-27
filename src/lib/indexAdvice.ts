// Index suggérés par un plan d'exécution : ceux que la base signale elle-même (SQL Server :
// `missingIndexes` du plan), puis, pour un parcours complet filtré, les colonnes comparées à
// une valeur dans le filtre (égalités d'abord, puis plages). Le script CREATE INDEX est
// seulement proposé : ouvert dans une feuille, à relire, jamais exécuté d'office. Sans état,
// testé (`indexAdvice.test.ts`).

import { allPlanNodes } from './planCompare';
import { qualifiedName, quoteIdent } from './sql/ident';
import type { MissingIndex, Plan, PlanNode, Provider } from './types';

export interface IndexSuggestion {
  schema: string;
  table: string;
  /** Colonnes de l'index, dans l'ordre. */
  columns: string[];
  /** Colonnes incluses (SQL Server INCLUDE). */
  include: string[];
  /** Signalé par la base, ou déduit d'un filtre sur un parcours complet. */
  source: 'database' | 'filter';
  /** Gain estimé par la base (%). */
  impact?: number;
  script: string;
}

/** Longueur maximale d'un nom d'index selon la base. */
const NAME_LENGTH: Partial<Record<Provider, number>> = {
  oracle: 30,
  postgres: 63,
  mysql: 64,
  mariadb: 64,
  'sql-server': 128,
};

/** Nom d'identifiant sans délimiteurs (`"STATUS"`, `[Total]`, `` `x` ``). */
const bare = (name: string) => name.replace(/^["[`]|["\]`]$/g, '');

/** Nom d'index : `ix_<table>_<colonnes>`, en majuscules sous Oracle, raccourci. */
export function indexName(provider: Provider, table: string, columns: string[]): string {
  const raw = ['ix', table, ...columns]
    .map((p) => p.replace(/[^\p{L}\p{N}_]+/gu, '_'))
    .join('_')
    .replace(/_+/g, '_');
  const name = provider === 'oracle' ? raw.toUpperCase() : raw.toLowerCase();
  return name.slice(0, NAME_LENGTH[provider] ?? 63).replace(/_$/, '');
}

/** CREATE INDEX d'une suggestion, dans la syntaxe de la base. */
export function indexScript(
  provider: Provider,
  s: Pick<IndexSuggestion, 'schema' | 'table' | 'columns' | 'include'>,
): string {
  const name = quoteIdent(provider, indexName(provider, s.table, s.columns));
  const target = s.schema
    ? qualifiedName(provider, { schema: s.schema, name: s.table })
    : quoteIdent(provider, s.table);
  const cols = s.columns.map((c) => quoteIdent(provider, c)).join(', ');
  const include =
    s.include.length && (provider === 'sql-server' || provider === 'postgres')
      ? ` INCLUDE (${s.include.map((c) => quoteIdent(provider, c)).join(', ')})`
      : '';
  const kind = provider === 'sql-server' ? 'NONCLUSTERED INDEX' : 'INDEX';
  return `CREATE ${kind} ${name} ON ${target} (${cols})${include};`;
}

/** Table d'un nœud de plan : `schema.table`, `schema.table · index`, `table`. */
export function planTable(
  object: string | undefined,
  defaultSchema: string,
): { schema: string; table: string } | null {
  if (!object) return null;
  const name = object.split(' · ')[0].trim();
  const parts = name.split('.').map(bare).filter(Boolean);
  if (!parts.length) return null;
  const table = parts[parts.length - 1];
  const schema = parts.length >= 2 ? parts[parts.length - 2] : defaultSchema;
  return { schema, table };
}

const IDENT = String.raw`(?:"[^"]+"|\[[^\]]+\]|\x60[^\x60]+\x60|[\p{L}_][\p{L}\p{N}_$#]*)`;
/** `colonne opérateur valeur` : la valeur est un littéral, un paramètre ou une parenthèse. */
const COMPARISON = new RegExp(
  String.raw`((?:${IDENT}\.)*${IDENT})\s*(=|<>|!=|<=|>=|<|>|\bLIKE\b|\bIN\b|\bBETWEEN\b)\s*(\(|'|-?\d|:|\$|@|\?|N'|(?:TO_DATE|TO_TIMESTAMP|DATE|TIMESTAMP|CAST)\b)`,
  'giu',
);
const KEYWORDS =
  /^(and|or|not|null|is|case|when|then|else|end|true|false|sys_op_c2c|internal_function)$/i;

/** Colonnes d'un filtre comparées à une valeur : égalités, puis plages. */
export function filterColumns(predicate: string): { equality: string[]; range: string[] } {
  const equality: string[] = [];
  const range: string[] = [];
  // Conversions de PostgreSQL : `(status)::text`, `'x'::text`.
  const text = predicate
    .replace(/\(([^()]+)\)::[\w"]+(?:\s+(?:varying|precision|zone))?/g, '$1')
    .replace(/::[\w"]+(?:\[\])?/g, '');
  for (const m of text.matchAll(COMPARISON)) {
    const parts = m[1].split('.');
    const column = bare(parts[parts.length - 1]);
    if (KEYWORDS.test(column) || /^\d/.test(column)) continue;
    const op = m[2].toUpperCase();
    // LIKE '%…' : un index ne sert pas.
    if (op === 'LIKE' && text.slice(m.index + m[0].length - 1).startsWith("'%")) continue;
    const list = op === '=' || op === 'IN' ? equality : range;
    if (![...equality, ...range].some((c) => c.toLowerCase() === column.toLowerCase()))
      list.push(column);
  }
  return { equality, range };
}

/** Filtre d'un nœud (PostgreSQL `Filter:`, Oracle `Filter:`, SQL Server `Predicate:`…). */
const nodeFilter = (node: PlanNode) =>
  (node.details ?? [])
    .filter((d) => /^(Filter|Predicate|Access|Recheck Cond)\s*:/i.test(d))
    .map((d) => d.replace(/^[^:]+:\s*/, ''))
    .join(' AND ');

/**
 * Clause WHERE d'une requête sur une seule table (`FROM t [alias] WHERE …`), pour une base
 * qui ne met pas le filtre dans son plan (SQLite) ; `null` avec une jointure ou sans WHERE.
 */
export function singleTableWhere(sql: string): { table: string; where: string } | null {
  const text = sql.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, ' ');
  const m = text.match(
    /\bFROM\s+((?:[\w$#"[\]`]+\.)*[\w$#"[\]`]+)(?:\s+(?:AS\s+)?\w+)?\s+WHERE\s+([\s\S]+?)(?=\b(?:GROUP\s+BY|ORDER\s+BY|HAVING|LIMIT|FETCH|OFFSET|UNION|FOR\s+UPDATE)\b|;|$)/i,
  );
  if (
    !m ||
    /\bJOIN\b/i.test(text) ||
    /,/.test(text.slice(m.index ?? 0, (m.index ?? 0) + m[0].indexOf(m[2])))
  )
    return null;
  const parts = m[1].split('.');
  return { table: bare(parts[parts.length - 1]), where: m[2] };
}

/**
 * Index suggérés pour un plan, sans doublon (même table, mêmes colonnes en tête). `sql` :
 * la requête, dont le WHERE sert quand le plan ne donne pas le filtre (SQLite).
 */
export function planIndexSuggestions(
  plan: Plan,
  provider: Provider,
  defaultSchema: string,
  sql?: string,
): IndexSuggestion[] {
  const single = sql ? singleTableWhere(sql) : null;
  const out: IndexSuggestion[] = [];
  const add = (s: Omit<IndexSuggestion, 'script'>) => {
    if (!s.columns.length) return;
    const key = `${s.schema}.${s.table}.${s.columns.join(',')}`.toLowerCase();
    if (out.some((o) => `${o.schema}.${o.table}.${o.columns.join(',')}`.toLowerCase() === key))
      return;
    out.push({ ...s, script: indexScript(provider, s) });
  };
  for (const m of plan.missingIndexes ?? []) add(fromMissing(m));
  for (const node of allPlanNodes(plan.root)) {
    if (!node.warnings?.some((w) => w.kind === 'full-scan')) continue;
    const target = planTable(node.object, defaultSchema);
    const filter =
      nodeFilter(node) ||
      (single && target && single.table.toLowerCase() === target.table.toLowerCase()
        ? single.where
        : '');
    if (!target || !filter) continue;
    const { equality, range } = filterColumns(filter);
    add({
      ...target,
      columns: [...equality, ...range].slice(0, 3),
      include: [],
      source: 'filter',
    });
  }
  return out;
}

function fromMissing(m: MissingIndex): Omit<IndexSuggestion, 'script'> {
  return {
    schema: m.schema,
    table: m.table,
    columns: [...m.equality, ...m.inequality],
    include: m.include,
    source: 'database',
    impact: m.impact,
  };
}

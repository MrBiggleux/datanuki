/**
 * Contexte envoyé aux aides IA : la structure du schéma (tables, colonnes, clés, index, et
 * commentaires de la base, qui en décrivent le sens) et le plan d'exécution, en texte
 * compact. Jamais de données : ni lignes, ni valeurs par défaut.
 *
 * Les tables utiles à la demande (citées dans le SQL ou dans la consigne) sont détaillées en
 * premier ; les autres suivent, détaillées ou en une ligne selon la place, jusqu'à `budget`
 * caractères (le moteur borne encore le tout : src-tauri/src/ai.rs).
 */
import { formatStat } from './planStats';
import { statementTables } from './sql/complete';
import type { PlanNode, Plan, Relation, TableColumnInfo, TableDesign } from './types';

export interface SchemaParts {
  tables: TableColumnInfo[];
  /** Nature de chaque table (vue…) ; table par défaut. */
  kinds?: Record<string, string>;
  relations: Relation[];
  /** Index des tables utiles (optimisation), par nom de table. */
  designs?: Record<string, TableDesign>;
  /**
   * Salesforce (SOQL) : objets plutôt que tables, et nom de relation de chaque champ de
   * référence (`Account.Name`, `Compte__r.Name` : SOQL n'a pas de jointure).
   */
  soql?: boolean;
}

/** Place laissée au schéma : moindre pour un modèle local (petite fenêtre de contexte). */
export const schemaBudget = (local: boolean) => (local ? 12_000 : 36_000);

const unquote = (name: string) => name.replace(/^["[`]|["\]`]$/g, '');

/**
 * Tables citées par le SQL (FROM, JOIN, UPDATE…) ou nommées dans la consigne (mot entier,
 * casse indifférente), dans l'ordre du schéma.
 */
export function focusTables(tables: string[], sql: string, instruction = ''): string[] {
  const named = new Set(
    statementTables(sql).map((t) => unquote(t.path[t.path.length - 1]).toLowerCase()),
  );
  const words = new Set(
    `${instruction} ${sql}`
      .toLowerCase()
      .split(/[^\p{L}\p{N}_$#]+/u)
      .filter(Boolean),
  );
  return tables.filter((name) => {
    const lower = name.toLowerCase();
    // « clients » dans la consigne désigne aussi la table CLIENT (et inversement).
    return (
      named.has(lower) ||
      words.has(lower) ||
      words.has(`${lower}s`) ||
      (lower.endsWith('s') && words.has(lower.slice(0, -1)))
    );
  });
}

/**
 * Tables utiles complétées par celles qu'une clé étrangère relie à l'une d'elles (dans un
 * sens ou dans l'autre) : l'IA voit de quoi écrire les jointures.
 */
export function withRelated(focus: string[], relations: Relation[]): string[] {
  const out = [...focus];
  const wanted = new Set(focus);
  for (const r of relations) {
    if (wanted.has(r.table) && !out.includes(r.refTable)) out.push(r.refTable);
    if (wanted.has(r.refTable) && !out.includes(r.table)) out.push(r.table);
  }
  return out;
}

/**
 * Commentaire de la base (COMMENT ON…) en fin de ligne : ce que décrit la table ou la colonne,
 * sur une ligne et borné (un commentaire peut être long).
 */
function note(comment: string | null | undefined, max = 200): string {
  const text = comment?.replace(/\s+/g, ' ').trim();
  if (!text) return '';
  return ` -- ${text.length > max ? `${text.slice(0, max - 1)}…` : text}`;
}

/** Table détaillée : une colonne par ligne, clés étrangères et index. */
function detailed(table: TableColumnInfo, parts: SchemaParts): string {
  const kind = parts.kinds?.[table.table] ?? (parts.soql ? 'object' : 'table');
  const lines = [`${table.table} (${kind})${note(table.comment, 400)}`];
  for (const c of table.columns) {
    const flags = [c.primaryKey && 'PK', !c.primaryKey && !c.nullable && 'NOT NULL']
      .filter(Boolean)
      .join(' ');
    lines.push(`  ${c.name} ${c.dataType || '?'}${flags ? ` ${flags}` : ''}${note(c.comment)}`);
  }
  for (const r of parts.relations.filter((r) => r.table === table.table))
    lines.push(
      parts.soql
        ? `  → ${r.columns.join(', ')} looks up ${r.refTable} (relationship name: ${r.name})`
        : `  → (${r.columns.join(', ')}) references ${r.refTable}(${r.refColumns.join(', ')})`,
    );
  for (const index of parts.designs?.[table.table]?.indexes ?? [])
    lines.push(
      `  index ${index.name} (${index.columns.join(', ')})${index.unique ? ' unique' : ''}`,
    );
  return lines.join('\n');
}

/** Table en une ligne : ses colonnes, sans les types ; son commentaire, abrégé. */
const compact = (table: TableColumnInfo, parts: SchemaParts) =>
  `${table.table} (${parts.kinds?.[table.table] ?? (parts.soql ? 'object' : 'table')}): ${table.columns.map((c) => c.name).join(', ')}${note(table.comment, 120)}`;

/**
 * Schéma en texte pour la consigne : tables utiles d'abord (`focus`), puis les autres tant
 * que la place le permet (détaillées si tout tient, sinon en une ligne).
 */
export function schemaText(parts: SchemaParts, focus: string[], budget: number): string {
  const first = parts.tables.filter((t) => focus.includes(t.table));
  const rest = parts.tables.filter((t) => !focus.includes(t.table));
  const out: string[] = [];
  let used = 0;
  const push = (text: string) => {
    out.push(text);
    used += text.length + 1;
  };
  for (const table of first) push(detailed(table, parts));
  const full = rest.map((t) => detailed(t, parts));
  const fits = used + full.reduce((n, text) => n + text.length + 1, 0) <= budget;
  for (let i = 0; i < rest.length; i++) {
    const text = fits ? full[i] : compact(rest[i], parts);
    if (used + text.length > budget) {
      push(`… ${rest.length - i} more tables not listed`);
      break;
    }
    push(text);
  }
  return out.join('\n');
}

/** Chiffres d'un nœud du plan : coût, lignes estimées et réelles, temps, part du total. */
function figures(node: PlanNode): string {
  const parts: string[] = [];
  if (node.cost !== undefined) parts.push(`cost ${round(node.cost)}`);
  if (node.rows !== undefined) parts.push(`rows ${round(node.rows)}`);
  if (node.actualRows !== undefined) parts.push(`actual rows ${round(node.actualRows)}`);
  if (node.loops !== undefined && node.loops > 1) parts.push(`loops ${node.loops}`);
  if (node.actualMs !== undefined) parts.push(`${round(node.actualMs)} ms`);
  if (node.share !== undefined) parts.push(`${Math.round(node.share * 100)} % of total`);
  return parts.length ? ` [${parts.join(', ')}]` : '';
}

const round = (n: number) => (Math.abs(n) >= 100 ? Math.round(n) : Math.round(n * 100) / 100);

/** Plan en texte indenté (une opération par ligne, détails et points d'attention dessous). */
export function planText(plan: Plan): string {
  const head = [
    plan.analyzed ? 'Actual plan (statement executed)' : 'Estimated plan',
    plan.planningMs !== undefined && `planning ${round(plan.planningMs)} ms`,
    plan.executionMs !== undefined && `execution ${round(plan.executionMs)} ms`,
  ]
    .filter(Boolean)
    .join(', ');
  const lines = [head];
  if (plan.statistics?.length)
    lines.push(
      `Measures: ${plan.statistics.map((s) => `${s.kind.replace(/-/g, ' ')} ${formatStat(s.kind, s.value, 'en')}`).join(', ')}`,
    );
  const walk = (node: PlanNode, depth: number) => {
    const pad = '  '.repeat(depth);
    lines.push(
      `${pad}- ${node.operation}${node.object ? ` on ${node.object}` : ''}${figures(node)}${node.chosen ? ' (chosen plan)' : ''}`,
    );
    for (const detail of node.details ?? []) lines.push(`${pad}    ${detail}`);
    for (const w of node.warnings ?? [])
      lines.push(`${pad}    ! ${w.kind}${w.value !== undefined ? ` (${round(w.value)})` : ''}`);
    for (const child of node.children ?? []) walk(child, depth + 1);
  };
  walk(plan.root, 0);
  return lines.join('\n');
}

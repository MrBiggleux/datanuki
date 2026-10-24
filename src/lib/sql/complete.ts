// Auto-complétion après un point : colonnes de « table. » ou « alias. » (alias déclarés dans
// l'instruction, casse indifférente pour les noms sans guillemets), tables de « schéma. ».

import type { TableColumns } from '../types';

/** Identifiant : entre guillemets, crochets ou accents graves, ou nom simple. */
const IDENT =
  String.raw`(?:"(?:[^"]|"")+"|\[[^\]]+\]|` + '`[^`]+`' + String.raw`|[\p{L}_$#][\p{L}\p{N}_$#]*)`;
const IDENT_RE = new RegExp(IDENT, 'gu');
/** Chemin d'identifiants terminé par un point, puis le début du mot en cours. */
const DOTTED = new RegExp(
  String.raw`(?<![\p{L}\p{N}_$#"\]` + '`' + String.raw`])((?:${IDENT}\.)+)([\p{L}\p{N}_$#]*)$`,
  'u',
);

/** Mots qui suivent une table sans être son alias (« FROM t WHERE … »). */
const NOT_ALIAS = new Set(
  (
    'where on join inner left right full outer cross natural group order having limit union ' +
    'except intersect minus set values select using connect start fetch offset window ' +
    'qualify pivot unpivot for into as with lateral apply partition sample tablesample when'
  ).split(' '),
);

const quoted = (ident: string) => /^["[`]/.test(ident);
const unquote = (ident: string) => (quoted(ident) ? ident.slice(1, -1).replace(/""/g, '"') : ident);
/** Même nom : exact entre guillemets, sans casse sinon (comme la base le résout). */
const sameName = (ident: string, name: string) =>
  quoted(ident) ? unquote(ident) === name : ident.toLowerCase() === name.toLowerCase();

const pathOf = (text: string) => Array.from(text.matchAll(IDENT_RE), (m) => m[0]);

/**
 * Tables de l'instruction et leurs alias : `FROM clients c`, `JOIN hr.employes AS e`,
 * `FROM a x, b y`, `UPDATE t u`… Clé : alias en minuscules (ou entre guillemets, tel quel).
 */
export function tableAliases(statement: string): Map<string, string[]> {
  const aliases = new Map<string, string[]>();
  const path = String.raw`(${IDENT}(?:\s*\.\s*${IDENT})*)`;
  const re = new RegExp(
    String.raw`(?:\b(?:from|join|update|into)\b|,)\s*${path}(?:\s+(?:as\s+)?(${IDENT}))?`,
    'giu',
  );
  for (const m of statement.matchAll(re)) {
    const alias = m[2];
    if (!alias || NOT_ALIAS.has(alias.toLowerCase())) continue;
    aliases.set(quoted(alias) ? unquote(alias) : alias.toLowerCase(), pathOf(m[1]));
  }
  return aliases;
}

export interface DotCompletion {
  /** Début du mot à remplacer, en position dans `before`. */
  from: number;
  kind: 'columns' | 'tables';
  names: string[];
}

/**
 * Complétion pour le texte `before` (de l'instruction jusqu'au curseur) quand il se termine
 * par « nom. » ou « nom.début » : colonnes de la table (nom, alias, schéma.table), ou tables
 * du schéma par défaut. `null` si ce n'est pas le cas ou si le nom est inconnu.
 */
export function dotCompletion(
  before: string,
  statement: string,
  tables: TableColumns[],
  defaultSchema?: string,
): DotCompletion | null {
  const m = DOTTED.exec(before);
  if (!m) return null;
  let path = pathOf(m[1]);
  const from = before.length - m[2].length;
  const findTable = (name: string) => tables.find((t) => sameName(name, t.table));
  if (path.length === 1) {
    const [only] = path;
    const alias = tableAliases(statement).get(quoted(only) ? unquote(only) : only.toLowerCase());
    if (alias) path = alias;
    else if (!findTable(only) && defaultSchema && sameName(only, defaultSchema))
      return { from, kind: 'tables', names: tables.map((t) => t.table) };
  }
  // schéma.table : seules les tables du schéma par défaut sont connues.
  if (path.length > 2) return null;
  if (path.length === 2 && !(defaultSchema && sameName(path[0], defaultSchema))) return null;
  const table = findTable(path[path.length - 1]);
  return table ? { from, kind: 'columns', names: table.columns } : null;
}

/** Le curseur suit-il un point (« t. », « t.co ») ? Les mots-clés n'y ont pas leur place. */
export const afterDot = (before: string) => /\.[\p{L}\p{N}_$#]*$/u.test(before);

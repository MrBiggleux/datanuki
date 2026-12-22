// Erreurs de compilation d'Oracle (ALL_ERRORS) situées dans le texte d'une feuille : l'unité
// créée (PACKAGE BODY, TRIGGER…) est retrouvée dans le script, puis la ligne et la position
// données par la base deviennent un endroit à souligner. Règles relevées sur un Oracle réel :
// - les lignes se comptent depuis celle du type (`PACKAGE BODY x AS`), « CREATE OR REPLACE » et
//   les commentaires qui précèdent n'en font pas partie ;
// - pour un déclencheur, depuis son DECLARE, son BEGIN ou COMPOUND TRIGGER ;
// - pour une vue, pas de position (0/0) : le nom cité dans le message est cherché.
// Sans état et testé (`compileMarks.test.ts`).

import type { CompiledUnit, CompileError, ObjectKind, SourcePart } from '../types';
import { tokenize } from './outline';
import { splitStatements } from './split';

/** Unité créée par une instruction CREATE d'un script. */
export interface CreatedUnit {
  /** Type d'Oracle (« PACKAGE BODY », « VIEW »…). */
  type: string;
  owner?: string;
  name: string;
  /** Instruction entière. */
  from: number;
  to: number;
  /** Début du mot-clé du type : première ligne d'ALL_SOURCE. */
  keyword: number;
}

/** Mots entre CREATE et le type de l'objet. */
const OPTIONS = new Set([
  'OR',
  'REPLACE',
  'EDITIONABLE',
  'NONEDITIONABLE',
  'EDITIONING',
  'FORCE',
  'NO',
  'NOFORCE',
  'AND',
  'COMPILE',
  'RESOLVE',
]);
const TYPES = new Set(['PACKAGE', 'TYPE', 'PROCEDURE', 'FUNCTION', 'TRIGGER', 'VIEW']);

/** Nom comme la base le range : majuscules, sauf entre guillemets. */
const stored = (name: string) => (name.startsWith('"') ? name.slice(1, -1) : name.toUpperCase());

/**
 * Unité créée par une instruction ; `null` si elle ne crée rien qui se compile. Lue par jetons
 * plutôt que par une expression régulière : commentaires sautés, et temps toujours linéaire.
 */
export function createdUnit(sql: string, offset = 0): CreatedUnit | null {
  const tokens = tokenize(sql, offset);
  if (tokens[0]?.up !== 'CREATE') return null;
  let k = 1;
  while (OPTIONS.has(tokens[k]?.up)) k++;
  const keyword = tokens[k];
  let type = keyword?.up;
  if (type === 'MATERIALIZED' && tokens[k + 1]?.up === 'VIEW') {
    type = 'MATERIALIZED VIEW';
    k++;
  } else if (!TYPES.has(type)) return null;
  if ((type === 'PACKAGE' || type === 'TYPE') && tokens[k + 1]?.up === 'BODY') {
    type += ' BODY';
    k++;
  }
  k++;
  // CREATE … IF NOT EXISTS (Oracle 23ai).
  if (tokens[k]?.up === 'IF' && tokens[k + 1]?.up === 'NOT') k += 3;
  const first = tokens[k];
  if (!first || first.kind === 'symbol') return null;
  const second = tokens[k + 1]?.up === '.' ? tokens[k + 2] : undefined;
  return {
    type,
    ...(second ? { owner: stored(first.text) } : {}),
    name: stored((second ?? first).text),
    from: offset,
    to: offset + sql.length,
    keyword: keyword.from,
  };
}

/** Unités créées par un script, dans l'ordre. */
export const createdUnits = (text: string): CreatedUnit[] =>
  splitStatements(text, 'plsql').flatMap((s) => createdUnit(s.text, s.from) ?? []);

/** Sorte d'objet de l'arborescence d'un type d'Oracle (le corps est rangé avec l'en-tête). */
export const kindOfType = (type: string) =>
  type
    .replace(/ BODY$/, '')
    .toLowerCase()
    .replace(' ', '-') as ObjectKind;

/** Partie d'un package ou d'un type que désigne un type d'Oracle. */
export const partOf = (objectType: string): SourcePart | undefined =>
  objectType === 'PACKAGE' || objectType === 'TYPE'
    ? 'spec'
    : objectType.endsWith(' BODY')
      ? 'body'
      : undefined;

/**
 * `error` : la cause, soulignée ; `ignored` : l'instruction qu'Oracle a laissée de côté à cause
 * d'elle (« SQL Statement ignored »), simplement teintée ; `warning` : avertissement (PLW-…).
 */
export type MarkSeverity = 'error' | 'warning' | 'ignored';

export interface LocatedError {
  error: CompileError;
  severity: MarkSeverity;
  /** Endroit à souligner ; absent si l'erreur ne se situe pas dans ce texte. */
  from?: number;
  to?: number;
  /** Ligne de la feuille (à partir de 1), qui n'est pas celle de la base. */
  line?: number;
}

/** Unité d'un objet et ses erreurs ; `shown` : son code est dans la feuille. */
export interface LocatedUnit {
  objectType: string;
  valid: boolean;
  shown: boolean;
  errors: LocatedError[];
}

const IGNORED = /\b(ignored|unit analysis terminated|compilation terminated)\b/i;

function severityOf(error: CompileError): MarkSeverity {
  if (error.warning || /^\s*PLW-/.test(error.text)) return 'warning';
  return IGNORED.test(error.text) ? 'ignored' : 'error';
}

/** Première ligne comptée par la base : le type, ou le bloc d'un déclencheur. */
function anchorOf(text: string, unit: CreatedUnit) {
  if (unit.type !== 'TRIGGER') return unit.keyword;
  const block = tokenize(text.slice(unit.keyword, unit.to), unit.keyword).find(
    (t, i, all) =>
      t.kind === 'word' &&
      (t.up === 'DECLARE' ||
        t.up === 'BEGIN' ||
        (t.up === 'COMPOUND' && all[i + 1]?.up === 'TRIGGER')),
  );
  return block?.from ?? unit.keyword;
}

/** Index du texte à cette ligne et cette position de la base, ramené dans l'unité. */
function indexAt(text: string, unit: CreatedUnit, anchor: number, error: CompileError) {
  let start = anchor;
  for (let line = 1; line < error.line; line++) {
    const next = text.indexOf('\n', start);
    if (next < 0 || next >= unit.to) return unit.to;
    start = next + 1;
  }
  const end = text.indexOf('\n', start);
  const column = Math.max(0, error.position - 1);
  return Math.min(start + column, end < 0 ? text.length : end, unit.to);
}

const NAME = /[\p{L}\p{N}_$#."]/u;

/** Mot (nom qualifié compris) à cet endroit ; dans un blanc ou à la fin, le dernier mot avant. */
function wordAt(text: string, unit: CreatedUnit, at: number): [number, number] {
  let from = at;
  if (from >= unit.to || /\s/.test(text[from])) {
    while (from > unit.keyword && (from >= unit.to || /\s/.test(text[from]))) from--;
    // Remonté au dernier caractère d'un mot : jusqu'à son début.
    while (from > unit.keyword && NAME.test(text[from]) && NAME.test(text[from - 1])) from--;
  }
  let to = from + 1;
  if (NAME.test(text[from])) while (to < unit.to && NAME.test(text[to])) to++;
  return [from, to];
}

/** Fin de l'instruction qui commence là : son `;`, hors parenthèses. */
function statementEnd(text: string, unit: CreatedUnit, from: number) {
  let depth = 0;
  for (const token of tokenize(text.slice(from, unit.to), from)) {
    if (token.up === '(') depth++;
    else if (token.up === ')') depth--;
    else if (token.up === ';' && depth <= 0) return token.to;
  }
  return unit.to;
}

/** Nom cité par le message (`"NOPE"`, `'HR.X'`), cherché dans l'unité. */
function namedIn(text: string, unit: CreatedUnit, message: string): [number, number] | null {
  const quoted = [...message.matchAll(/"([^"]+)"|'([^']+)'/g)].at(-1);
  const name = (quoted?.[1] ?? quoted?.[2])?.split('.').at(-1)?.toUpperCase();
  if (!name) return null;
  // Après l'en-tête : le nom de l'objet lui-même n'est pas la cause.
  const token = tokenize(text.slice(unit.keyword, unit.to), unit.keyword)
    .slice(2)
    .find((t) => (t.kind === 'quoted' ? t.text.slice(1, -1).toUpperCase() : t.up) === name);
  return token ? [token.from, token.to] : null;
}

/** Erreurs de chaque unité d'un objet, situées dans le texte de la feuille. */
export function locateErrors(
  text: string,
  object: { schema: string; name: string },
  units: readonly CompiledUnit[],
): LocatedUnit[] {
  const created = units.some((u) => u.errors.length) ? createdUnits(text) : [];
  return units.map(({ objectType, valid, errors }) => {
    // Plusieurs CREATE du même objet dans la feuille : le dernier exécuté compte.
    const unit = created.findLast(
      (u) =>
        u.type === objectType &&
        u.name === object.name &&
        (u.owner === undefined || u.owner === object.schema),
    );
    if (!unit)
      return {
        objectType,
        valid,
        shown: false,
        errors: errors.map((error) => ({ error, severity: severityOf(error) })),
      };
    const anchor = anchorOf(text, unit);
    return {
      objectType,
      valid,
      shown: true,
      errors: errors.map((error): LocatedError => {
        const severity = severityOf(error);
        let range: [number, number] | null;
        if (error.line > 0) {
          const at = indexAt(text, unit, anchor, error);
          range =
            severity === 'ignored' ? [at, statementEnd(text, unit, at)] : wordAt(text, unit, at);
        } else range = severity === 'ignored' ? null : namedIn(text, unit, error.text);
        if (!range) return { error, severity };
        const [from, to] = range;
        let line = 1;
        for (let i = text.indexOf('\n'); i >= 0 && i < from; i = text.indexOf('\n', i + 1)) line++;
        return { error, severity, from, to, line };
      }),
    };
  });
}

/** Erreurs véritables d'une unité : sans les instructions laissées de côté à cause d'elles. */
export function mainErrors(unit: LocatedUnit): LocatedError[] {
  const main = unit.errors.filter((e) => e.severity !== 'ignored');
  return main.length ? main : unit.errors;
}

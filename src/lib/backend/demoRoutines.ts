// Routines de la démonstration : leurs appels (CALL, EXEC, bloc PL/SQL, SELECT f(…),
// SELECT * FROM f(…)) exécutés dans SQLite par l'émulation déclarée dans demoData (`run`).
// Les fonctions qui renvoient une valeur deviennent des fonctions SQLite (create_function) :
// utilisables partout dans une requête, sur chaque ligne.

import type { Database } from 'sql.js';
import { packageMembers } from '../sql/packages';
import type { RoutineName } from '../types';
import type { DemoObject } from './demoData';

/** Fonctions, procédures, packages et membres des packages (auto-complétion). */
export function routineNames(extra: DemoObject[]): RoutineName[] {
  return extra.flatMap((o): RoutineName[] => {
    if (o.kind === 'function' || o.kind === 'procedure')
      return [
        {
          name: o.name,
          kind: o.kind,
          arguments: (o.params ?? []).filter((p) => p.mode !== 'return').map((p) => p.name),
        },
      ];
    if (o.kind !== 'package') return [];
    return [
      { name: o.name, kind: 'package', arguments: [] },
      ...packageMembers(o.source).map((m) => ({
        name: m.name,
        package: o.name,
        kind: m.kind,
        arguments: m.arguments,
      })),
    ];
  });
}

/** Routines émulées d'une base de démonstration. */
export const emulatedRoutines = (extra: DemoObject[]) =>
  extra.filter((o) => (o.kind === 'function' || o.kind === 'procedure') && o.run);

/** Fonction qui renvoie des lignes (colonnes déclarées) plutôt qu'une valeur. */
export const isTableFunction = (routine: DemoObject) =>
  routine.kind === 'function' && !!routine.columns?.length;

/** Nom d'un paramètre sans préfixe ni casse (@Month → month). */
const bare = (name: string) => name.replace(/^[@:]/, '').toLowerCase();

const inputsOf = (routine: DemoObject) => (routine.params ?? []).filter((p) => p.mode !== 'return');

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Nom de la routine, qualifié ou non, entre guillemets, crochets ou accents graves ou non. */
function namePattern(routine: DemoObject): string {
  const part = (name: string) => `[\\["\`]?${escape(name)}[\\]"\`]?`;
  return `(?<![\\w$#])(?:${part(routine.schema)}\\s*\\.\\s*)?${part(routine.name)}`;
}

/** Position de la parenthèse fermante qui répond à celle de `open` (hors chaînes), sinon -1. */
function closing(text: string, open: number): number {
  let depth = 0;
  let quote: string | null = null;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote) quote = null;
    } else if (c === "'" || c === '"') quote = c;
    else if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return i;
  }
  return -1;
}

/** Arguments séparés par les virgules de premier niveau (hors parenthèses et chaînes). */
export function splitArguments(text: string): string[] {
  const list: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === quote) quote = null;
    } else if (c === "'" || c === '"') quote = c;
    else if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (c === ',' && depth === 0) {
      list.push(text.slice(start, i).trim());
      start = i + 1;
    }
  }
  const last = text.slice(start).trim();
  if (last || list.length) list.push(last);
  return list;
}

/**
 * Valeurs (expressions SQL) dans l'ordre des paramètres d'entrée : arguments nommés
 * (`nom => valeur`, `@nom = valeur`) ou dans l'ordre. Variables de sortie (`@total`,
 * `v_TOTAL`) et paramètres omis : NULL.
 */
export function argumentValues(routine: DemoObject, args: string[]): string[] {
  const inputs = inputsOf(routine);
  const values = inputs.map(() => 'NULL');
  args.forEach((arg, position) => {
    const named =
      /^([A-Za-z_][\w$#]*)\s*=>\s*([\s\S]*)$/.exec(arg) ?? /^(@\w+)\s*=\s*([\s\S]*)$/.exec(arg);
    const index = named ? inputs.findIndex((p) => bare(p.name) === bare(named[1])) : position;
    const value = (named ? named[2] : arg).replace(/\s+OUT(PUT)?$/i, '').trim();
    if (index >= 0 && index < values.length && value)
      values[index] = /^(@\w+|v_\w+)$/i.test(value) ? 'NULL' : value;
  });
  return values;
}

/** Texte de l'émulation, chaque `:nom` remplacé par la valeur du paramètre (entre parenthèses). */
export function substitute(routine: DemoObject, sql: string, values: string[]): string {
  const inputs = inputsOf(routine);
  return sql.replace(/:([A-Za-z_]\w*)/g, (match, name: string) => {
    const index = inputs.findIndex((p) => bare(p.name) === name.toLowerCase());
    return index < 0 ? match : `(${values[index] ?? 'NULL'})`;
  });
}

/** Littéral SQL d'une valeur reçue par une fonction SQLite. */
export function sqlLiteral(value: unknown): string {
  if (value === null || value === undefined || value instanceof Uint8Array) return 'NULL';
  if (typeof value === 'number' || typeof value === 'bigint') return String(value);
  return `'${String(value).replace(/'/g, "''")}'`;
}

export interface ProcedureCall {
  routine: DemoObject;
  /** Valeurs dans l'ordre des paramètres d'entrée. */
  values: string[];
}

/**
 * Instruction qui n'est que l'appel d'une procédure : `CALL p(…)` (PostgreSQL, MySQL),
 * `EXEC p @a = …` (SQL Server), `BEGIN p(…); END;` (Oracle).
 */
export function procedureCall(sql: string, extra: DemoObject[]): ProcedureCall | null {
  for (const routine of emulatedRoutines(extra)) {
    if (routine.kind !== 'procedure') continue;
    const name = namePattern(routine);
    const match =
      new RegExp(
        `^\\s*(?:CALL|EXEC(?:UTE)?)\\s+${name}\\s*(?:\\(([\\s\\S]*)\\)|([\\s\\S]*?))\\s*;?\\s*$`,
        'i',
      ).exec(sql) ??
      new RegExp(
        `^\\s*BEGIN\\s+${name}\\s*(?:\\(([\\s\\S]*?)\\))?\\s*;\\s*END\\s*;?\\s*$`,
        'i',
      ).exec(sql);
    if (match) {
      const args = splitArguments(match[1] ?? match[2] ?? '');
      return { routine, values: argumentValues(routine, args) };
    }
  }
  return null;
}

/**
 * Appels des fonctions ramenés à SQLite : nom sans schéma (fonction SQLite de même nom),
 * arguments nommés remis dans l'ordre des paramètres ; dans un FROM, une fonction qui
 * renvoie des lignes devient sa requête, une fonction qui renvoie une valeur une ligne d'une
 * colonne à son nom (comme `SELECT * FROM f(…)` de PostgreSQL).
 */
export function withFunctionCalls(sql: string, extra: DemoObject[]): string {
  let text = sql;
  for (const routine of emulatedRoutines(extra)) {
    if (routine.kind !== 'function') continue;
    const call = new RegExp(`${namePattern(routine)}\\s*\\(`, 'gi');
    let match: RegExpExecArray | null;
    while ((match = call.exec(text))) {
      const open = match.index + match[0].length - 1;
      const end = closing(text, open);
      if (end < 0) break;
      const values = argumentValues(routine, splitArguments(text.slice(open + 1, end))).map(
        (value) => withFunctionCalls(value, extra),
      );
      const scalar = `${routine.name}(${values.join(', ')})`;
      const inFrom = /\b(FROM|JOIN)\s*$/i.test(text.slice(0, match.index));
      const replacement = !inFrom
        ? scalar
        : isTableFunction(routine)
          ? `(${substitute(routine, routine.run!.sql[0], values)})`
          : `(SELECT ${scalar} AS ${routine.name})`;
      text = text.slice(0, match.index) + replacement + text.slice(end + 1);
      call.lastIndex = match.index + replacement.length;
    }
  }
  return text;
}

/**
 * Fonctions de démonstration qui renvoient une valeur : fonctions SQLite (même nom, même
 * nombre d'arguments) qui exécutent leur émulation.
 */
export function registerFunctions(db: Database, extra: DemoObject[]) {
  for (const routine of emulatedRoutines(extra)) {
    if (routine.kind !== 'function' || isTableFunction(routine)) continue;
    const run = routine.run!;
    const evaluate = (...values: unknown[]) => {
      if (run.error) throw new Error(run.error);
      const sql = substitute(routine, run.sql[0], values.map(sqlLiteral));
      return db.exec(sql)[0]?.values[0]?.[0] ?? null;
    };
    // sql.js déclare la fonction avec `length` arguments : celui des paramètres d'entrée.
    const arity = (routine.params ?? []).filter((p) => p.mode !== 'return').length;
    Object.defineProperty(evaluate, 'length', { value: arity });
    db.create_function(routine.name, evaluate);
  }
}

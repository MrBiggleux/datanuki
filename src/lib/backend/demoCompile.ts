// Compilation simulée des packages, types, procédures… de la démonstration Oracle (SQLite ne
// compile pas le PL/SQL) : une unité qui lit `payroll_rules`, table absente, garde les erreurs
// d'ALL_ERRORS ; le texte corrigé puis exécuté, elle redevient valide. Le vrai :
// `compile_state` et `source_part` de `drivers/oracle.rs`.

import { compiledObject } from '../sql/sqlplus';
import type { CompiledUnit, CompileError, DbObject, ObjectPart, SourcePart } from '../types';
import type { DemoObject } from './demoData';

/** Table citée par le package de paie, qui n'existe pas dans la base. */
const MISSING = /\bpayroll_rules\b/i;

/** Unités d'un code (séparées par une ligne `/`), chacune avec son type d'Oracle. */
export function demoUnits(source: string): { objectType: string; text: string }[] {
  return source
    .split(/^\/[ \t]*$/m)
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .map((text) => ({ objectType: compiledObject(text)?.type ?? '', text }));
}

const isBody = (objectType: string) => objectType.endsWith(' BODY');

/** Code d'une partie seulement, terminé par `/` comme le rend le moteur. */
export function demoPart(source: string, part: SourcePart): string | null {
  const unit = demoUnits(source).find((u) => isBody(u.objectType) === (part === 'body'));
  return unit ? `${unit.text}\n/\n` : null;
}

/**
 * Erreurs d'une unité : lignes comptées depuis celle du type (`PACKAGE BODY …`), comme Oracle.
 */
export function demoErrors(text: string): CompileError[] {
  const found = MISSING.exec(text);
  if (!found) return [];
  const at = (index: number) => {
    const before = text.slice(0, index).split('\n');
    return { line: before.length, position: before.at(-1)!.length + 1 };
  };
  // Instruction qui contient la table : son mot-clé, le dernier avant elle.
  const start = [...text.slice(0, found.index).matchAll(/\b(select|insert|update|delete)\b/gi)]
    .filter((m) => !/\(\s*$/.test(text.slice(0, m.index)))
    .at(-1)?.index;
  // La première ligne d'ALL_SOURCE commence au type : « CREATE OR REPLACE » n'y est pas.
  const prefix = /^\s*create\s+(?:or\s+replace\s+)?(?:(?:non)?editionable\s+)?/i.exec(text)?.[0];
  const shift = (e: { line: number; position: number }) =>
    e.line === 1 ? { ...e, position: e.position - (prefix?.length ?? 0) } : e;
  return [
    ...(start === undefined
      ? []
      : [{ ...shift(at(start)), text: 'PL/SQL: SQL Statement ignored' }]),
    {
      ...shift(at(found.index)),
      text: 'PL/SQL: ORA-00942: table or view "HR"."PAYROLL_RULES" does not exist',
    },
  ];
}

/** État des unités d'un objet ; `stale` : unités invalides sans erreur (à recompiler). */
export const demoCompiledUnits = (object: DemoObject, stale: readonly string[]): CompiledUnit[] =>
  demoUnits(object.source).map(({ objectType, text }) => {
    const errors = demoErrors(text);
    return { objectType, valid: !errors.length && !stale.includes(objectType), errors };
  });

/** Sous-niveaux « Spec » et « Body » : seulement pour un objet qui a un corps. */
export function demoParts(units: CompiledUnit[]): ObjectPart[] | undefined {
  if (!units.some((u) => isBody(u.objectType)) || units.length < 2) return undefined;
  return units.map((u) => ({
    part: isBody(u.objectType) ? 'body' : 'spec',
    ...(u.valid ? {} : { invalid: true }),
  }));
}

/**
 * CREATE exécuté dans une feuille : le code de l'unité est remplacé dans l'objet de la
 * démonstration ; rend l'objet et les erreurs de l'unité (`null` : objet inconnu, sans effet).
 */
export function demoCreate(
  objects: DemoObject[],
  sql: string,
): { object: DbObject; objectType: string; errors: CompileError[] } | null {
  const created = compiledObject(sql);
  const kind = created?.type.replace(/ BODY$/, '').toLowerCase();
  const object = created && objects.find((o) => o.name === created.name && o.kind === kind);
  if (!object) return null;
  const text = sql.trim();
  const units = demoUnits(object.source);
  const index = units.findIndex((u) => u.objectType === created.type);
  if (index < 0) units.push({ objectType: created.type, text });
  else units[index] = { objectType: created.type, text };
  object.source = units.map((u) => `${u.text}\n/\n`).join('\n');
  return { object, objectType: created.type, errors: demoErrors(text) };
}

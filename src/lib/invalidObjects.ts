// Objets invalides (Oracle) : type de la base d'un objet de l'arborescence, et recompilation
// de toute une liste en plusieurs passes (un package se recompile après la vue dont il
// dépend, ou inversement : on recommence tant qu'une passe en répare au moins un). Module
// testé (`invalidObjects.test.ts`).

import type { CompileOutcome, InvalidObject, ObjectKind } from './types';

/** Type Oracle à recompiler pour un objet de l'arborescence (le package : spec et corps). */
export const COMPILE_TYPES: Partial<Record<ObjectKind, string>> = {
  package: 'PACKAGE',
  type: 'TYPE',
  procedure: 'PROCEDURE',
  function: 'FUNCTION',
  trigger: 'TRIGGER',
  view: 'VIEW',
  'materialized-view': 'MATERIALIZED VIEW',
  synonym: 'SYNONYM',
};

/** Clé d'un objet invalide (un package peut l'être deux fois : spécification et corps). */
export const invalidKey = (o: InvalidObject) =>
  `${o.object.schema}.${o.object.name}|${o.objectType}`;

/** Passes au plus de « Tout recompiler ». */
export const MAX_PASSES = 3;

export interface RecompileReport {
  /** Objets redevenus valides. */
  fixed: InvalidObject[];
  /** Objets encore invalides, avec leurs dernières erreurs. */
  remaining: InvalidObject[];
  passes: number;
}

/**
 * Recompile les objets passe après passe : arrêt quand tout est valide, qu'une passe n'en
 * répare aucun, ou après `MAX_PASSES`. `onProgress` suit chaque objet (pour la fenêtre).
 */
export async function recompileAll(
  objects: InvalidObject[],
  compile: (o: InvalidObject) => Promise<CompileOutcome>,
  onProgress?: (o: InvalidObject, outcome: CompileOutcome | null, pass: number) => void,
): Promise<RecompileReport> {
  const fixed: InvalidObject[] = [];
  let remaining = objects;
  let passes = 0;
  while (remaining.length && passes < MAX_PASSES) {
    passes++;
    const still: InvalidObject[] = [];
    for (const o of remaining) {
      onProgress?.(o, null, passes);
      const outcome = await compile(o).catch((error: unknown): CompileOutcome => ({
        valid: false,
        errors: [
          { line: 0, position: 0, text: String((error as { detail?: string })?.detail ?? error) },
        ],
      }));
      onProgress?.(o, outcome, passes);
      if (outcome.valid) fixed.push(o);
      else still.push({ ...o, errors: outcome.errors });
    }
    const progress = still.length < remaining.length;
    remaining = still;
    if (!progress) break;
  }
  return { fixed, remaining, passes };
}

/** Erreur lisible : « 12/5 PLS-00201: … » comme SHOW ERRORS. */
export const errorLine = (e: { line: number; position: number; text: string }) =>
  e.line || e.position ? `${e.line}/${e.position} ${e.text}` : e.text;

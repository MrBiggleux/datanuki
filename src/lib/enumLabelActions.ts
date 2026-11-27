// Sources des libellés de codes (`lib/enumLabels.ts`) : colonnes (commentaires) et contraintes
// CHECK d'une table, lues par les connexions de lecture de la session, une fois toutes les cinq
// minutes au plus par table ; oubliées quand la structure est relue (`forgetStructures`).

import { backend } from './backend';
import type { EnumSource } from './enumLabels';

/** Durée de vie d'une lecture (commentaire changé depuis une autre session). */
const TTL = 5 * 60_000;
const cache = new Map<string, { at: number; source: Promise<EnumSource | null> }>();

export function enumSource(
  sessionId: string,
  schema: string,
  table: string,
): Promise<EnumSource | null> {
  const key = `${sessionId}\n${schema}\n${table}`.toLowerCase();
  const now = Date.now();
  const kept = cache.get(key);
  if (kept && now - kept.at < TTL) return kept.source;
  const source = Promise.all([
    backend.columns(sessionId, schema, table),
    backend.tableDesignPart(sessionId, schema, table, 'checks').catch(() => ({ checks: [] })),
  ])
    .then(([columns, design]): EnumSource => ({ columns, checks: design.checks ?? [] }))
    // Table introuvable (vue d'un autre schéma, alias…) : pas de libellés, sans erreur.
    .catch(() => null);
  cache.set(key, { at: now, source });
  return source;
}

/** Oublie les lectures (structure ou commentaires modifiés). */
export const forgetEnumSources = () => cache.clear();

// Commentaires proposés par l'IA : réponse JSON rapportée aux tables et colonnes du schéma
// (noms inconnus écartés, commentaire identique ignoré), lots de tables envoyés tour à tour.

import type { DocumentedObject } from './ddl/documentation';

/** Commentaire proposé, rapporté à son objet ; `current` : celui qu'il remplacerait. */
export interface CommentProposal {
  object: DocumentedObject;
  column?: string;
  comment: string;
  current: string;
  /** Sens deviné d'après le nom seulement : à vérifier. */
  low: boolean;
}

/** Longueur gardée d'un commentaire (les bases en limitent la taille). */
export const COMMENT_MAX = 1000;

const lower = (text: string) =>
  text
    .trim()
    .replace(/["[\]`]/g, '')
    .toLowerCase();

const textOf = (value: unknown) =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined;

/**
 * Réponse de l'IA (`{"comments": [{table, column, comment, confidence}], "note"}`) rapportée
 * aux objets proposés ; `null` si elle n'est pas lisible.
 */
export function parseComments(
  text: string,
  objects: DocumentedObject[],
): { proposals: CommentProposal[]; unknown: number; note?: string } | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let json: unknown;
  try {
    json = JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
  const list = (json as { comments?: unknown })?.comments;
  if (!Array.isArray(list)) return null;
  const byName = new Map(objects.map((o) => [lower(`${o.schema}.${o.name}`), o]));
  // Nom seul : accepté s'il ne désigne qu'un objet.
  const bare = new Map<string, DocumentedObject[]>();
  for (const o of objects) bare.set(lower(o.name), [...(bare.get(lower(o.name)) ?? []), o]);
  for (const [name, same] of bare)
    if (same.length === 1 && !byName.has(name)) byName.set(name, same[0]);
  const proposals: CommentProposal[] = [];
  const seen = new Set<string>();
  let unknown = 0;
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    const table = textOf(r.table);
    const comment = textOf(r.comment)?.replace(/\s+/g, ' ').slice(0, COMMENT_MAX);
    if (!table || !comment) continue;
    const object = byName.get(lower(table)) ?? byName.get(lower(table).split('.').pop() ?? '');
    const columnName = textOf(r.column);
    const column = columnName
      ? object?.columns.find((c) => lower(c.name) === lower(columnName))
      : undefined;
    if (!object || (columnName && !column)) {
      unknown++;
      continue;
    }
    const key = `${object.schema}.${object.name}.${column?.name ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const current = ((column ? column.comment : object.comment) ?? '').trim();
    if (current === comment) continue;
    proposals.push({
      object,
      column: column?.name,
      comment,
      current,
      low: r.confidence === 'low',
    });
  }
  return { proposals, unknown, note: textOf((json as { note?: unknown }).note) };
}

/** Lots de tables : chaque demande reste dans la fenêtre de contexte du modèle. */
export function batches<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Ce qui manque à un objet : son commentaire, et ceux de ses colonnes. */
export const missingComments = (o: DocumentedObject) =>
  (o.comment?.trim() ? 0 : 1) + o.columns.filter((c) => !c.comment?.trim()).length;

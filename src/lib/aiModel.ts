/**
 * Aides IA des modèles Entity Framework et des diagrammes : textes envoyés au modèle (objets
 * proposés, changements d'une mise à jour) et lecture de sa sélection d'objets (JSON). Jamais
 * de données : des noms et la structure seulement.
 */
import type { SchemaParts } from './aiContext';
import type { EdmxChange } from '@bestiaire/ef';
import type { DbObject } from './types';

/** Objet proposé à l'IA : clé de la case à cocher, schéma et nom. */
export interface PickCandidate {
  key: string;
  schema: string;
  name: string;
}

/** Sélection lue dans la réponse : cases à cocher, et ce que l'IA propose en plus. */
export interface PickResult {
  keys: string[];
  /** Noms cités par l'IA mais introuvables parmi les objets proposés. */
  unknown: string[];
  namespace?: string;
  note?: string;
}

/** Nom sans guillemets ni crochets, en minuscules (`[dbo].[Orders]` → `dbo.orders`). */
const normalized = (name: string) =>
  name
    .trim()
    .replace(/["[\]`]/g, '')
    .toLowerCase();

/** Premier objet JSON de la réponse (les modèles ajoutent parfois un bloc ou une phrase). */
function jsonObject(text: string): Record<string, unknown> | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const value: unknown = JSON.parse(text.slice(start, end + 1));
    return value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/**
 * Sélection de l'IA (`{"objects": […], "namespace": "…", "note": "…"}`) rapportée aux objets
 * proposés : nom qualifié (`schéma.nom`), ou nom seul s'il n'y en a qu'un ; `null` si la
 * réponse n'est pas lisible.
 */
export function parsePick(text: string, candidates: PickCandidate[]): PickResult | null {
  const json = jsonObject(text);
  if (!json || !Array.isArray(json.objects)) return null;
  const qualified = new Map(candidates.map((c) => [normalized(`${c.schema}.${c.name}`), c.key]));
  const byName = new Map<string, string[]>();
  for (const c of candidates) {
    const name = normalized(c.name);
    byName.set(name, [...(byName.get(name) ?? []), c.key]);
  }
  const keys = new Set<string>();
  const unknown: string[] = [];
  for (const value of json.objects) {
    if (typeof value !== 'string' || !value.trim()) continue;
    const name = normalized(value);
    const key = qualified.get(name) ?? onlyOne(byName.get(name.split('.').pop() ?? name));
    if (key) keys.add(key);
    else unknown.push(value.trim());
  }
  const textOf = (value: unknown) =>
    typeof value === 'string' && value.trim() ? value.trim() : undefined;
  const namespace = textOf(json.namespace);
  return {
    keys: [...keys],
    unknown,
    // Espace de noms C# : un identifiant, sinon ignoré.
    namespace: namespace && /^[A-Za-z_][\w.]*$/.test(namespace) ? namespace : undefined,
    note: textOf(json.note),
  };
}

const onlyOne = (keys: string[] | undefined) => (keys?.length === 1 ? keys[0] : undefined);

/** Fonctions et procédures proposées, une par ligne (`dbo.Total (function) — signature`). */
export const routinesText = (routines: DbObject[]) =>
  routines
    .map((r) => `${r.schema}.${r.name} (${r.kind})${r.detail ? ` — ${r.detail}` : ''}`)
    .join('\n');

/** Changements d'une mise à jour du modèle, un par ligne (`- property-removed Customer (Fax)`). */
export const changesText = (changes: EdmxChange[]) =>
  changes.map((c) => `- ${c.kind} ${c.name}${c.detail ? ` (${c.detail})` : ''}`).join('\n');

/**
 * Structures de plusieurs schémas réunies, tables nommées avec leur schéma (`dbo.Orders`),
 * réduites aux tables gardées par `keep`.
 */
export function qualifiedParts(
  bySchema: { schema: string; parts: SchemaParts }[],
  keep: (schema: string, table: string) => boolean,
): SchemaParts {
  const out: SchemaParts = { tables: [], relations: [], kinds: {} };
  for (const { schema, parts } of bySchema) {
    const q = (s: string, table: string) => `${s || schema}.${table}`;
    for (const table of parts.tables) {
      if (!keep(schema, table.table)) continue;
      out.tables.push({ ...table, table: q(schema, table.table) });
      const kind = parts.kinds?.[table.table];
      if (kind) out.kinds![q(schema, table.table)] = kind;
    }
    for (const r of parts.relations)
      if (keep(r.schema || schema, r.table))
        out.relations.push({
          ...r,
          table: q(r.schema, r.table),
          refTable: q(r.refSchema, r.refTable),
        });
  }
  return out;
}

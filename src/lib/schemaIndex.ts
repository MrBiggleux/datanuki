// Index du schéma pour les aides IA : structure complète du schéma (tables et vues, colonnes
// et types, clés primaires et étrangères, index, commentaires) lue en arrière-plan dès la
// connexion, en quelques requêtes groupées (l'instantané de la comparaison de schémas,
// `compare.rs`), et gardée pour la session. Une demande à l'IA s'appuie donc sur toute la
// structure, sans attendre la lecture du catalogue. Jamais de données : la structure seulement.

import { create } from 'zustand';
import { useSettings } from '../store/settings';
import type { SchemaParts } from './aiContext';
import { backend } from './backend';
import type { Relation, SchemaSnapshot, TableDesign } from './types';

export interface SchemaIndexEntry {
  status: 'indexing' | 'ready' | 'error';
  tables: number;
  relations: number;
  /** Fin de la dernière lecture réussie (ms). */
  at: number;
}

interface SchemaIndexState {
  /** Par session et schéma (`indexKey`). */
  byKey: Record<string, SchemaIndexEntry>;
}

/** État des index, pour l'affichage (panneau Assistant IA). */
export const useSchemaIndex = create<SchemaIndexState>()(() => ({ byKey: {} }));

export const indexKey = (sessionId: string, schema: string) => `${sessionId}\n${schema}`;

/** Index relu en arrière-plan au-delà de ce délai (tables créées ou modifiées ailleurs). */
const FRESH_MS = 10 * 60_000;
/** Attente avant l'indexation qui suit la connexion : les premières requêtes passent avant. */
const START_DELAY_MS = 2000;

const indexes = new Map<string, Promise<SchemaParts>>();
const scheduled = new Map<string, ReturnType<typeof setTimeout>>();

/** Structure de l'instantané au format du contexte de l'IA (`aiContext.ts`). */
export function snapshotParts(snapshot: SchemaSnapshot): SchemaParts {
  const relations: Relation[] = [];
  const designs: Record<string, TableDesign> = {};
  for (const table of snapshot.tables) {
    if (!table.design) continue;
    designs[table.name] = table.design;
    for (const fk of table.design.foreignKeys)
      relations.push({
        name: fk.name,
        schema: snapshot.schema,
        table: table.name,
        columns: fk.columns,
        refSchema: fk.refSchema,
        refTable: fk.refTable,
        refColumns: fk.refColumns,
      });
  }
  return {
    tables: snapshot.tables.map((t) => ({
      table: t.name,
      columns: t.columns,
      comment: t.comment ?? null,
    })),
    kinds: Object.fromEntries(snapshot.tables.map((t) => [t.name, t.kind])),
    relations,
    designs,
  };
}

const NEW_ENTRY: SchemaIndexEntry = { status: 'indexing', tables: 0, relations: 0, at: 0 };

function patch(key: string, value: Partial<SchemaIndexEntry>) {
  useSchemaIndex.setState((s) => ({
    byKey: { ...s.byKey, [key]: { ...(s.byKey[key] ?? NEW_ENTRY), ...value } },
  }));
}

/** Lecture : instantané groupé, sinon (pilote ou droits) colonnes et clés étrangères. */
async function read(sessionId: string, schema: string): Promise<SchemaParts> {
  try {
    const snapshot = await backend.compareSnapshot(
      sessionId,
      schema,
      { design: true, programmable: false },
      `index-${crypto.randomUUID()}`,
      () => undefined,
    );
    return snapshotParts(snapshot);
  } catch {
    const [tables, relations] = await Promise.all([
      backend.schemaColumns(sessionId, schema),
      backend.relations(sessionId, schema).catch((): Relation[] => []),
    ]);
    return { tables, relations };
  }
}

/**
 * Structure du schéma : l'index s'il est prêt (relu en arrière-plan s'il date), sinon sa
 * lecture en cours ou une nouvelle. `refresh` : relue maintenant et attendue (commentaires ou
 * tables tout juste changés).
 */
export function schemaIndex(sessionId: string, schema: string, refresh = false) {
  const key = indexKey(sessionId, schema);
  clearTimeout(scheduled.get(key));
  scheduled.delete(key);
  const current = indexes.get(key);
  const entry = useSchemaIndex.getState().byKey[key];
  if (current && !refresh) {
    // Index ancien : gardé pour cette demande, le suivant viendra de la relecture.
    if (entry?.status === 'ready' && Date.now() - entry.at > FRESH_MS)
      start(key, sessionId, schema, current);
    return current;
  }
  return start(key, sessionId, schema);
}

function start(
  key: string,
  sessionId: string,
  schema: string,
  previous?: Promise<SchemaParts>,
): Promise<SchemaParts> {
  patch(key, { status: 'indexing' });
  const reading = read(sessionId, schema).then(
    (parts) => {
      // Session fermée pendant la lecture : rien à garder.
      if (!useSchemaIndex.getState().byKey[key]) return parts;
      indexes.set(key, reading);
      patch(key, {
        status: 'ready',
        tables: parts.tables.length,
        relations: parts.relations.length,
        at: Date.now(),
      });
      return parts;
    },
    (error: unknown) => {
      // Échec : l'index précédent reste, sinon la prochaine demande réessaie.
      if (previous) indexes.set(key, previous);
      else indexes.delete(key);
      if (useSchemaIndex.getState().byKey[key])
        patch(key, { status: previous ? 'ready' : 'error' });
      throw error;
    },
  );
  // Pendant une relecture, les demandes gardent l'index précédent.
  indexes.set(key, previous ?? reading);
  reading.catch(() => undefined);
  return previous ?? reading;
}

/**
 * Indexation en arrière-plan (connexion, schéma choisi, structure modifiée), si les aides
 * IA sont activées ; `refresh` : relue même si l'index est récent.
 */
export function scheduleIndex(sessionId: string, schema: string, refresh = false) {
  if (!useSettings.getState().aiEnabled || !schema) return;
  const key = indexKey(sessionId, schema);
  if (!refresh && indexes.has(key)) return;
  clearTimeout(scheduled.get(key));
  scheduled.set(
    key,
    setTimeout(() => {
      scheduled.delete(key);
      const previous = indexes.get(key);
      start(key, sessionId, schema, previous);
    }, START_DELAY_MS),
  );
}

/** Oublie les index (commentaires changés) : relus à la prochaine demande. */
export function forgetSchemaIndex(sessionId?: string) {
  for (const key of [...indexes.keys()]) {
    if (sessionId && !key.startsWith(`${sessionId}\n`)) continue;
    indexes.delete(key);
    clearTimeout(scheduled.get(key));
    scheduled.delete(key);
  }
  useSchemaIndex.setState((s) => ({
    byKey: Object.fromEntries(
      Object.entries(s.byKey).filter(([key]) => sessionId && !key.startsWith(`${sessionId}\n`)),
    ),
  }));
}

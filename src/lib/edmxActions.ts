// Fenêtre Entity Framework : structure des tables lue dans la base (colonnes, clés
// étrangères), fonctions et procédures (paramètres, lignes renvoyées), options proposées pour
// une connexion.

import { backend } from './backend';
import { EF_PROVIDERS, type EdmRoutine, type EdmTable, type EdmxOptions } from './edmx/edmx';
import { identifier } from './edmx/model';
import type { DbObject, Provider, Relation } from './types';
import { useSessions } from '../store/sessions';

export interface TableRef {
  schema: string;
  name: string;
  kind: 'table' | 'view';
}

/** Colonnes des tables (celles qui n'existent plus sont omises) et leurs clés étrangères. */
export async function readTables(
  tabId: string,
  refs: TableRef[],
): Promise<{ tables: EdmTable[]; relations: Relation[] }> {
  const info = await useSessions.getState().ensure(tabId);
  if (!info) throw new Error('session');
  const tables: EdmTable[] = [];
  for (const ref of refs) {
    const columns = await backend.columns(info.sessionId, ref.schema, ref.name).catch(() => []);
    if (columns.length) tables.push({ ...ref, columns });
  }
  const relations: Relation[] = [];
  for (const schema of new Set(refs.map((r) => r.schema)))
    relations.push(...(await backend.relations(info.sessionId, schema).catch(() => [])));
  return { tables, relations };
}

/** Bases dont les fonctions et procédures peuvent entrer dans un EDMX (paramètres typés). */
export const ROUTINE_PROVIDERS: Provider[] = [
  'sql-server',
  'postgres',
  'oracle',
  'mysql',
  'mariadb',
];

/**
 * Paramètres et lignes renvoyées des fonctions et procédures (celles qui n'existent plus sont
 * omises). Les colonnes d'un RETURNS TABLE de PostgreSQL ne sont pas des paramètres.
 */
export async function readRoutines(tabId: string, refs: DbObject[]): Promise<EdmRoutine[]> {
  const info = await useSessions.getState().ensure(tabId);
  if (!info) throw new Error('session');
  const routines: EdmRoutine[] = [];
  for (const ref of refs) {
    const params = await backend.parameters(info.sessionId, ref).catch(() => null);
    if (!params) continue;
    const columns = await backend.routineColumns(info.sessionId, ref).catch(() => []);
    routines.push({
      schema: ref.schema,
      name: ref.name,
      kind: ref.kind === 'procedure' ? 'procedure' : 'function',
      parameters: params.filter(
        (p) => p.mode !== 'return' && !(p.mode === 'out' && columns.some((c) => c.name === p.name)),
      ),
      returns: params.find((p) => p.mode === 'return')?.dataType,
      columns,
    });
  }
  return routines;
}

/** Options par défaut : « VentesModel », « VentesEntities », fournisseur de la base. */
export function defaultOptions(provider: Provider, base: string): EdmxOptions {
  const name = identifier(base).replace(/^\w/, (c) => c.toUpperCase());
  return {
    namespace: `${name}Model`,
    container: `${name}Entities`,
    provider,
    providerName: EF_PROVIDERS[provider].name,
    providerManifestToken: EF_PROVIDERS[provider].token,
    pluralize: true,
  };
}

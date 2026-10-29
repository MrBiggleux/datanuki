// Listes de choix des paramètres : colonnes des tables (catalogue, gardées le temps de la
// session) et lignes proposées, lues à l'ouverture de la liste dans la session de l'onglet.

import { connectionById } from '../store/connections';
import { sessionOf, useSessions } from '../store/sessions';
import { tabById } from '../store/tabs';
import { backend } from './backend';
import { choicesStatement, type ChoiceSource } from './paramChoices';
import type { ColumnInfo } from './types';

/** Lignes proposées au plus (une page du moteur). */
export const CHOICES_LIMIT = 200;

/** Colonnes lues, par session et table. */
const columnsCache = new Map<string, Promise<ColumnInfo[]>>();

/** Colonnes d'une table (types, clé primaire), lues une fois par session. */
export function tableColumns(tabId: string, schema: string, table: string) {
  const sessionId = sessionOf(tabId)?.info?.sessionId;
  if (!sessionId) return Promise.resolve<ColumnInfo[]>([]);
  const key = `${sessionId}\n${schema}\n${table}`;
  let found = columnsCache.get(key);
  if (!found) {
    found = backend.columns(sessionId, schema, table).catch((error: unknown) => {
      columnsCache.delete(key);
      throw error;
    });
    columnsCache.set(key, found);
  }
  return found;
}

/** Ligne proposée : valeur de la clé (texte) et colonne lisible. */
export interface Choice {
  key: string;
  label: string | null;
}

/**
 * Lignes proposées pour `source` (recherche `search` dans la base) ; `more` : la limite est
 * atteinte, la recherche affinera.
 */
export async function loadChoices(
  tabId: string,
  source: ChoiceSource,
  label: string | null,
  search: string,
): Promise<{ choices: Choice[]; more: boolean }> {
  const connectionId = tabById(tabId)?.connectionId;
  const provider = connectionId ? connectionById(connectionId)?.provider : undefined;
  const info = await useSessions.getState().ensure(tabId);
  if (!info || !provider) return { choices: [], more: false };
  const sql = choicesStatement(provider, source, label, search, CHOICES_LIMIT);
  const outcome = await backend.execute(info.sessionId, sql, CHOICES_LIMIT);
  if (outcome.resultId) void backend.releaseResult(outcome.resultId).catch(() => undefined);
  const text = (value: unknown) => (value === null || value === undefined ? null : String(value));
  return {
    choices: outcome.firstRows.map((row) => ({
      key: text(row[0]) ?? '',
      label: label ? text(row[1]) : null,
    })),
    more: outcome.rowCount >= CHOICES_LIMIT,
  };
}

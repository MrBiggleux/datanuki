// Valeurs d'une colonne pour l'auto-complétion (`WHERE Brand = '|`) : lues dans la session de
// l'onglet, sans en ouvrir une, par une exécution nommée (`RUN`) qui ne bloque pas la feuille
// (connexion de plus si elle est occupée) et qu'on annule si elle tarde (rien n'est alors
// proposé pour cette colonne pendant une minute : pas de relecture à chaque touche). Gardées une minute
// par session, table, colonne et début tapé ; une liste complète sert aussi aux débuts plus
// longs, sans relire la base. Casse et accents ignorés partout (`fold`), comme dans la base.

import { connectionById } from '../store/connections';
import { sessionOf } from '../store/sessions';
import { useSettings } from '../store/settings';
import { tabById } from '../store/tabs';
import { backend } from './backend';
import { fold, valuesStatement, type ValueTarget } from './sql/values';
import type { CellValue } from './types';

/** Valeurs proposées au plus. */
export const VALUES_LIMIT = 100;
/** Exécution nommée des lectures de valeurs (annulée seule). */
const RUN = 'complete-values';
/** Attente au-delà de laquelle la lecture est annulée (table énorme, sans index). */
const WAIT = 3000;
/** Durée de vie d'une liste lue. */
const TTL = 60_000;

/** Valeurs lues ; `more` : la limite est atteinte, un début plus long relira la base. */
export interface ColumnValues {
  values: (string | number | boolean)[];
  more: boolean;
}

const NONE: ColumnValues = { values: [], more: false };
const cache = new Map<string, { at: number; list: Promise<ColumnValues> }>();

/** Valeurs de la colonne visée commençant par `target.prefix` (casse et accents ignorés). */
export async function loadColumnValues(tabId: string, target: ValueTarget): Promise<ColumnValues> {
  if (!useSettings.getState().valueCompletion) return NONE;
  const sessionId = sessionOf(tabId)?.info?.sessionId;
  const connectionId = tabById(tabId)?.connectionId;
  const provider = connectionId ? connectionById(connectionId)?.provider : undefined;
  if (!sessionId || !provider) return NONE;
  const base = [sessionId, target.schema, target.table, target.column].join('\n');
  const prefix = fold(target.prefix);
  const now = Date.now();
  for (const [key, entry] of cache) if (now - entry.at > TTL) cache.delete(key);
  // Liste complète d'un début plus court : filtrée ici.
  for (let n = prefix.length - 1; n >= 0; n--) {
    const shorter = cache.get(`${base}\n${prefix.slice(0, n)}`);
    if (!shorter) continue;
    const list = await shorter.list.catch(() => null);
    if (list && !list.more)
      return {
        values: list.values.filter((v) => fold(String(v)).startsWith(prefix)),
        more: false,
      };
    break;
  }
  const key = `${base}\n${prefix}`;
  let entry = cache.get(key);
  if (!entry) {
    entry = { at: now, list: read(sessionId, provider, target) };
    cache.set(key, entry);
    entry.list.catch(() => cache.delete(key));
  }
  return entry.list.catch(() => NONE);
}

async function read(
  sessionId: string,
  provider: Parameters<typeof valuesStatement>[0],
  target: ValueTarget,
): Promise<ColumnValues> {
  const sql = valuesStatement(provider, target, VALUES_LIMIT);
  if (!sql) return NONE;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), WAIT);
  });
  const outcome = await Promise.race([
    backend.execute(sessionId, sql, VALUES_LIMIT, undefined, RUN),
    late,
  ]).finally(() => clearTimeout(timer));
  if (!outcome) {
    void backend.cancel(sessionId, RUN).catch(() => undefined);
    return NONE;
  }
  if (outcome.resultId) void backend.releaseResult(outcome.resultId).catch(() => undefined);
  const values = outcome.firstRows
    .map((row) => row[0])
    .filter((v): v is Exclude<CellValue, null> => v !== null && v !== undefined);
  return { values, more: outcome.rowCount >= VALUES_LIMIT };
}

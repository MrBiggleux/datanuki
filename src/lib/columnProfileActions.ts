// Profil d'une colonne sur tout le résultat : deux requêtes d'agrégat (`lib/columnProfile.ts`)
// dans la session de l'onglet, sur une exécution nommée à part (la connexion de la feuille
// peut être occupée), résultats relâchés aussitôt. Les lignes reviennent par le moteur, donc
// par le masquage de la connexion.

import { backend } from './backend';
import { profileQueries, serverProfile, type ColumnProfile } from './columnProfile';
import type { ColumnMeta } from './types';
import { connectionById } from '../store/connections';
import { useSessions } from '../store/sessions';
import { tabById } from '../store/tabs';

const PROFILE_RUN = 'column-profile';

/**
 * Fonction qui lit le profil d'une colonne sur tout le résultat de `query`, ou `undefined`
 * quand la base ne s'y prête pas (onglet sans connexion, Salesforce…).
 */
export function profileReader(
  tabId: string,
  query: string,
): ((column: ColumnMeta) => Promise<ColumnProfile>) | undefined {
  const id = tabById(tabId)?.connectionId;
  const provider = id ? connectionById(id)?.provider : undefined;
  if (!provider || provider === 'salesforce') return undefined;
  return async (column) => {
    const queries = profileQueries(provider, query, column);
    if (!queries) throw new Error('profile');
    const info = await useSessions.getState().ensure(tabId);
    if (!info) throw new Error('session');
    const read = async (sql: string, max: number) => {
      const outcome = await backend.execute(info.sessionId, sql, max, undefined, PROFILE_RUN);
      if (outcome.resultId) void backend.releaseResult(outcome.resultId).catch(() => undefined);
      return outcome.firstRows;
    };
    const [summary] = await read(queries.summary, 1);
    const top = queries.top ? await read(queries.top, 50) : [];
    return serverProfile(queries, summary ?? [], top);
  };
}

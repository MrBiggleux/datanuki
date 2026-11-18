// Scripts des fenêtres de conception (tables, vues) : exécutés sur la session de l'onglet,
// une instruction après l'autre, puis arborescence et auto-complétion rechargées.

import { t } from '../i18n';
import { backend } from './backend';
import { allowStatements } from './safeguards';
import { emitSchemaChanged } from './schemaEvents';
import type { ObjectKind } from './types';
import { useHistory } from '../store/history';
import { useSessions } from '../store/sessions';
import { tabById } from '../store/tabs';
import { useTree } from '../store/tree';
import { refreshTransaction } from './transactions';

export interface ScriptFailure {
  /** Rang de l'instruction en échec (à partir de 1). */
  index: number;
  error: unknown;
}

/** Exécute les instructions ; s'arrête à la première erreur, renvoyée. */
export async function runScript(
  tabId: string,
  statements: string[],
): Promise<ScriptFailure | null> {
  // Garde-fous de la connexion : refus dit dans la fenêtre comme une erreur, rien d'envoyé.
  if (!(await allowStatements(tabId, statements)))
    return { index: 0, error: new Error(t('safeguards.cancelled')) };
  const info = await useSessions.getState().ensure(tabId);
  const connectionId = tabById(tabId)?.connectionId;
  if (!info || !connectionId) return { index: 0, error: null };
  for (const [i, sql] of statements.entries()) {
    const started = Date.now();
    try {
      const outcome = await backend.execute(info.sessionId, sql, 1);
      if (outcome.resultId) void backend.releaseResult(outcome.resultId);
      useHistory.getState().add(connectionId, { sql, ms: Date.now() - started, ok: true });
    } catch (error) {
      useHistory.getState().add(connectionId, { sql, ms: Date.now() - started, ok: false });
      void refreshTransaction(tabId);
      return { index: i + 1, error };
    }
  }
  // Validation manuelle : le script attend Valider ou Annuler (indicateur de la barre).
  void refreshTransaction(tabId);
  return null;
}

/** Recharge les dossiers d'un schéma (et les colonnes d'une table) après une modification. */
export function refreshSchema(tabId: string, schema: string, kinds: ObjectKind[], table?: string) {
  const tree = useTree.getState();
  for (const kind of kinds) void tree.loadObjects(tabId, schema, kind, true);
  if (table) void tree.loadColumns(tabId, schema, table, true);
  void useSessions.getState().loadCompletion(tabId, schema, true);
  emitSchemaChanged(tabId, schema, table);
}

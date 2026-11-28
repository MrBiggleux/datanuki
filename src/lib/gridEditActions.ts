// Modification des données d'un résultat : table repérée (catalogue lu en arrière-plan),
// changements appliqués d'un seul tenant dans la session de l'onglet, puis requête relue.

import { t } from '../i18n';
import { connectionById } from '../store/connections';
import { editKey, useGridEdits } from '../store/gridEdits';
import { changeCounts, undoSteps } from './editJournal';
import { useEditJournal } from '../store/editJournal';
import { useHistory } from '../store/history';
import { useResults, type Run } from '../store/results';
import { sessionOf, useSessions } from '../store/sessions';
import { useSettings } from '../store/settings';
import { tabById } from '../store/tabs';
import { notify } from '../store/toasts';
import { runStatements } from './actions';
import { backend } from './backend';
import { allowStatements } from './safeguards';
import { changeStatements, editTarget, singleTable, type EditTarget } from './gridEdit';
import { refreshTransaction } from './transactions';

/** Nom tel que la base le range : Oracle met en majuscules un nom simple, PostgreSQL en minuscules. */
function storedName(provider: string, name: string, quoted: boolean) {
  if (quoted || !/^[A-Za-z_][A-Za-z0-9_$#]*$/.test(name)) return name;
  if (provider === 'oracle') return name.toUpperCase();
  if (provider === 'postgres') return name.toLowerCase();
  return name;
}

/**
 * Cherche (une fois par résultat) la table modifiable d'un résultat : requête simple sur une
 * table dont la clé primaire est dans le résultat.
 */
export async function loadEditTarget(tabId: string, sheetId: string, run: Run) {
  const key = editKey(sheetId, run.id);
  if (useGridEdits.getState().byRun[key]) return;
  const put = useGridEdits.getState().put;
  const tab = tabById(tabId);
  const info = sessionOf(tabId)?.info;
  const provider = tab?.connectionId ? connectionById(tab.connectionId)?.provider : undefined;
  const outcome = run.outcome;
  const path = singleTable(run.sql);
  // Salesforce : lecture seule.
  if (
    !tab ||
    !info ||
    !provider ||
    provider === 'salesforce' ||
    !outcome?.resultId ||
    run.set ||
    !path
  ) {
    put(key, { target: 'query' });
    return;
  }
  put(key, { target: 'loading' });
  const raw = /\bfrom\s+(.+)$/is.exec(run.sql)?.[1] ?? '';
  const quoted = (part: string) => new RegExp(`["[\`]${part}["\\]\`]`).test(raw);
  const schema =
    path.length === 2
      ? storedName(provider, path[0], quoted(path[0]))
      : (tab.schema ?? info.server.defaultSchema);
  const table = storedName(provider, path[path.length - 1], quoted(path[path.length - 1]));
  try {
    const columns = await backend.columns(info.sessionId, schema, table);
    put(key, {
      target: columns.length ? editTarget(schema, table, columns, outcome.columns) : 'query',
    });
  } catch {
    // Table introuvable (synonyme, vue d'un autre schéma…) : lecture seule.
    put(key, { target: 'query' });
  }
}

/**
 * Applique les changements d'un résultat : en validation automatique, tous ensemble dans une
 * transaction (validée seulement si tout passe) ; en validation manuelle, dans la transaction
 * de l'onglet (Valider ou Annuler ensuite). Chaque ligne modifiée ou supprimée doit exister
 * encore. La requête est ensuite relue.
 */
export async function applyGridChanges(tabId: string, sheetId: string, run: Run) {
  const key = editKey(sheetId, run.id);
  const state = useGridEdits.getState().byRun[key];
  const tab = tabById(tabId);
  const provider = tab?.connectionId ? connectionById(tab.connectionId)?.provider : undefined;
  if (!state || typeof state.target !== 'object' || !tab?.connectionId || !provider) return;
  const statements = changeStatements(
    provider,
    state.target as EditTarget,
    run.outcome!.columns,
    run.rows,
    state.changes,
  );
  if (statements.length === 0) return;
  // Annulation calculée avant l'envoi, sur les valeurs lues (journal des modifications).
  const target = state.target as EditTarget;
  const undo = undoSteps(
    provider,
    target,
    run.outcome!.columns,
    run.rows,
    state.changes,
    statements,
  );
  const counts = changeCounts(state.changes);
  // Garde-fous de la connexion (lecture seule, production) avant d'envoyer quoi que ce soit.
  if (!(await allowStatements(tabId, statements))) return;
  const info = await useSessions.getState().ensure(tabId);
  if (!info) return;
  const session = useSessions.getState().byTab[tabId];
  const auto = session?.autoCommit ?? useSettings.getState().autoCommit;
  const put = useGridEdits.getState().put;
  const log = useResults.getState().log;
  put(key, { applying: true });
  let failed = false;
  try {
    if (auto) await backend.setAutoCommit(info.sessionId, false);
    for (const sql of statements) {
      const started = Date.now();
      try {
        const outcome = await backend.execute(info.sessionId, sql, 1);
        if (outcome.resultId) void backend.releaseResult(outcome.resultId);
        // UPDATE ou DELETE sans ligne : modifiée ou supprimée ailleurs entre-temps.
        if (!sql.startsWith('INSERT') && outcome.affected === 0)
          throw new Error(t('workspace.edit.rowGone'));
        useHistory.getState().add(tab.connectionId, { sql, ms: Date.now() - started, ok: true });
        log(sheetId, { level: 'ok', text: t('workspace.edit.applied'), sql });
      } catch (error) {
        useHistory.getState().add(tab.connectionId, { sql, ms: Date.now() - started, ok: false });
        throw error;
      }
    }
    if (auto) await backend.commit(info.sessionId);
  } catch (error) {
    failed = true;
    if (auto) await backend.rollback(info.sessionId).catch(() => undefined);
    notify.error(t(auto ? 'workspace.edit.failedRolledBack' : 'workspace.edit.failed'), error);
  } finally {
    if (auto) await backend.setAutoCommit(info.sessionId, true).catch(() => undefined);
    put(key, { applying: false });
    void refreshTransaction(tabId);
  }
  if (failed) return;
  useEditJournal.getState().add(tab.connectionId, {
    table: `${target.schema}.${target.table}`,
    provider,
    statements,
    undo,
    counts,
    manual: !auto,
  });
  notify.flash(t('workspace.edit.done', { count: statements.length }));
  useGridEdits.getState().forget(key);
  // Valeurs relues (valeurs par défaut, colonnes calculées par la base).
  await runStatements(tabId, sheetId, [run.sql]);
}

/** Instructions des changements en attente (aperçu avant de les appliquer). */
export function pendingStatements(tabId: string, sheetId: string, run: Run): string[] {
  const state = useGridEdits.getState().byRun[editKey(sheetId, run.id)];
  const tab = tabById(tabId);
  const provider = tab?.connectionId ? connectionById(tab.connectionId)?.provider : undefined;
  if (!state || typeof state.target !== 'object' || !provider) return [];
  return changeStatements(provider, state.target, run.outcome!.columns, run.rows, state.changes);
}

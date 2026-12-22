// Modifications en attente dans une grille (pas encore appliquées) : elles sont repérées par la
// place des lignes lues, donc perdues quand leur résultat est remplacé ou fermé (avec sa feuille,
// son onglet, l'application). On demande avant.

import { t } from '../i18n';
import { editKey, useGridEdits } from '../store/gridEdits';
import { resultsOf, useResults, type Run } from '../store/results';
import { useTabs } from '../store/tabs';
import { changeCount } from './gridEdit';
import { ask } from './safeguards';

/** Nombre de modifications en attente dans ces résultats d'une feuille. */
export function pendingEdits(sheetId: string, runs: readonly Run[]) {
  const { byRun } = useGridEdits.getState();
  return runs.reduce((sum, run) => {
    const state = byRun[editKey(sheetId, run.id)];
    return sum + (state ? changeCount(state.changes) : 0);
  }, 0);
}

/** `true` s'il n'y a rien à perdre, ou si l'utilisateur accepte de le perdre. */
async function mayDrop(count: number, action: 'reread' | 'close') {
  return (
    count === 0 ||
    ask({
      title: t('workspace.edit.dropTitle'),
      message: t(action === 'close' ? 'workspace.edit.dropClose' : 'workspace.edit.dropBody', {
        count,
      }),
      confirm: t(
        action === 'close' ? 'workspace.edit.dropCloseConfirm' : 'workspace.edit.dropConfirm',
      ),
      danger: true,
    })
  );
}

/** Avant de relire les données de ces résultats d'une feuille. */
export const mayDropEdits = (sheetId: string, runs: readonly Run[]) =>
  mayDrop(pendingEdits(sheetId, runs), 'reread');

/** Avant de fermer ces résultats ; un refus montre le premier qui a des modifications. */
export async function mayCloseRuns(sheetId: string, runs: readonly Run[]) {
  if (await mayDrop(pendingEdits(sheetId, runs), 'close')) return true;
  reveal(sheetId, runs);
  return false;
}

/** Montre la feuille et son résultat modifié : ils peuvent être dans un autre onglet. */
function reveal(sheetId: string, runs: readonly Run[]) {
  const run = runs.find((r) => pendingEdits(sheetId, [r]) > 0);
  const tabs = useTabs.getState();
  const tab = tabs.tabs.find((x) => x.sheets.some((s) => s.id === sheetId));
  if (!run || !tab) return;
  useResults.getState().patch(sheetId, { activeRun: run.id });
  tabs.activateSheet(tab.id, sheetId);
  tabs.activate(tab.id);
}

/** Feuilles de ces onglets. */
export const sheetsOf = (tabs: readonly { sheets: readonly { id: string }[] }[]) =>
  tabs.flatMap((tab) => tab.sheets.map((s) => s.id));

/** Une de ces feuilles a des modifications en attente. */
export const hasPendingEdits = (sheetIds: readonly string[]) =>
  sheetIds.some((id) => pendingEdits(id, resultsOf(id).runs) > 0);

/** Avant de fermer ces feuilles (une question pour toutes). */
export async function mayCloseSheets(sheetIds: readonly string[]) {
  const count = sheetIds.reduce((sum, id) => sum + pendingEdits(id, resultsOf(id).runs), 0);
  if (await mayDrop(count, 'close')) return true;
  const first = sheetIds.find((id) => hasPendingEdits([id]));
  if (first) reveal(first, resultsOf(first).runs);
  return false;
}

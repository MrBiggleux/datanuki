// Modifications en attente dans une grille (pas encore appliquées) : elles sont repérées par la
// place des lignes lues, donc perdues quand leur résultat est remplacé. On demande avant.

import { t } from '../i18n';
import { editKey, useGridEdits } from '../store/gridEdits';
import type { Run } from '../store/results';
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

/** `true` s'il n'y a rien à perdre dans ces résultats, ou si l'utilisateur accepte de le perdre. */
export async function mayDropEdits(sheetId: string, runs: readonly Run[]) {
  const count = pendingEdits(sheetId, runs);
  return (
    count === 0 ||
    ask({
      title: t('workspace.edit.dropTitle'),
      message: t('workspace.edit.dropBody', { count }),
      confirm: t('workspace.edit.dropConfirm'),
      danger: true,
    })
  );
}

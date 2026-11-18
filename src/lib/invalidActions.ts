// Recompilation d'un objet invalide depuis l'arborescence (menu « Recompiler ») : résultat
// notifié (erreurs de compilation comprises), catégorie de l'objet relue.

import { t } from '../i18n';
import { useSessions } from '../store/sessions';
import { notify } from '../store/toasts';
import { backend } from './backend';
import { allowStatements } from './safeguards';
import { refreshSchema } from './ddlActions';
import { COMPILE_TYPES, errorLine } from './invalidObjects';
import type { DbObject } from './types';

export async function recompileObject(tabId: string, object: DbObject) {
  const objectType = COMPILE_TYPES[object.kind];
  if (!objectType) return;
  const compile = `ALTER ${objectType} ${object.schema}.${object.name} COMPILE`;
  if (!(await allowStatements(tabId, [compile], { confirmRisky: false }))) return;
  const info = await useSessions.getState().ensure(tabId);
  if (!info) return;
  try {
    const outcome = await backend.recompile(info.sessionId, object.schema, object.name, objectType);
    if (outcome.valid) notify.success(t('invalid.valid', { name: object.name }));
    else
      notify.error(
        t('invalid.stillInvalid', { name: object.name }),
        outcome.errors.map(errorLine).join('\n') || t('invalid.noErrors'),
      );
  } catch (error) {
    notify.error(t('invalid.recompile'), error);
  }
  refreshSchema(tabId, object.schema, [object.kind]);
}

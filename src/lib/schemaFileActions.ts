// Export d'un schéma sous forme de fichiers (menu du schéma dans l'arborescence) : dossier
// choisi, instantané groupé de la comparaison (lu sur des connexions de lecture : la session
// de l'onglet reste libre), fichiers préparés par `schemaFiles` et écrits par le moteur.

import { t } from '../i18n';
import { useSessions } from '../store/sessions';
import { notify, useToasts } from '../store/toasts';
import { backend } from './backend';
import { folderName, schemaFiles } from './schemaFiles';

export async function exportSchemaFiles(tabId: string, schema: string) {
  const info = useSessions.getState().byTab[tabId]?.info;
  if (!info) return;
  const folder = await backend.pickDirectory(t('compare.export.pick'));
  if (!folder) return;
  const toasts = useToasts.getState();
  const toast = toasts.push({
    kind: 'progress',
    title: t('compare.export.exporting', { schema }),
    progress: null,
  });
  try {
    const snapshot = await backend.compareSnapshot(
      info.sessionId,
      schema,
      { design: true, programmable: true },
      `schema-files-${crypto.randomUUID()}`,
      (step) => toasts.update(toast, { detail: t(`compare.steps.${step}`) }),
    );
    toasts.update(toast, { detail: t('compare.export.writing') });
    const summary = await backend.writeSchemaFolder(folder, schemaFiles(snapshot));
    toasts.dismiss(toast);
    notify.success(
      t('compare.export.done', { schema, folder: folderName(folder) }),
      t('compare.export.summary', {
        written: summary.written,
        unchanged: summary.unchanged,
        removed: summary.removed,
      }),
    );
  } catch (error) {
    toasts.dismiss(toast);
    notify.error(t('compare.export.failed'), error);
  }
}

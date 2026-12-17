// Actions sur plusieurs connexions de l'accueil (sélection) : étiquettes, environnement,
// dossier, couleur, épingles, suppression. Chaque connexion est réenregistrée sans toucher à
// son mot de passe ; un seul message à la fin, avec le nombre d'échecs.

import { t } from '../i18n';
import { withTag } from './homeSelection';
import { closeConnectionTabs } from './transactions';
import type { ConnectionConfig, ConnectionEnvironment, SavedConnection } from './types';
import { useBookmarks } from '../store/bookmarks';
import { useCheckupIgnored } from '../store/checkup';
import { useConnections } from '../store/connections';
import { useDiagrams } from '../store/diagrams';
import { useHomeSelection } from '../store/homeSelection';
import { useRecentFiles } from '../store/recentFiles';
import { notify } from '../store/toasts';
import { confirm } from '../store/ui';
import { useWorksheets } from '../store/worksheets';

const selected = (ids: readonly string[]) =>
  useConnections.getState().list.filter((c) => ids.includes(c.id));

/** Configuration à enregistrer (sans l'indicateur de mot de passe, qui vient du moteur). */
const configOf = ({ hasPassword: _hasPassword, ...config }: SavedConnection): ConnectionConfig =>
  config;

/**
 * Applique `change` aux connexions ; celles qu'il laisse identiques ne sont pas
 * réenregistrées. Renvoie le nombre de connexions modifiées.
 */
export async function updateConnections(
  ids: readonly string[],
  change: (c: SavedConnection) => Partial<ConnectionConfig>,
): Promise<number> {
  const configs = selected(ids)
    .map((c) => ({ before: c, after: { ...configOf(c), ...change(c) } }))
    .filter(({ before, after }) => JSON.stringify(configOf(before)) !== JSON.stringify(after))
    .map(({ after }) => after);
  if (!configs.length) return 0;
  const failed = await useConnections.getState().saveMany(configs);
  const done = configs.length - failed.length;
  if (failed.length)
    notify.error(t('home.selection.failed', { count: failed.length }), failed[0].error);
  if (done) notify.success(t('home.selection.updated', { count: done }));
  return done;
}

export const addTag = (ids: readonly string[], tag: string) =>
  updateConnections(ids, (c) => ({ tags: withTag(c.tags, tag, true) }));

export const removeTag = (ids: readonly string[], tag: string) =>
  updateConnections(ids, (c) => ({ tags: withTag(c.tags, tag, false) }));

export const setEnvironment = (ids: readonly string[], environment: ConnectionEnvironment | null) =>
  updateConnections(ids, () => ({ environment }));

export const setFolder = (ids: readonly string[], folder: string) =>
  updateConnections(ids, () => ({ folder: folder || null }));

export const setColor = (ids: readonly string[], color: string | null) =>
  updateConnections(ids, () => ({ color }));

/**
 * Supprime les connexions après confirmation : onglets ouverts fermés d'abord (transactions
 * réglées ; une connexion dont l'onglet reste ouvert est gardée), puis mots de passe, feuilles
 * enregistrées, diagrammes, fichiers récents et favoris oubliés.
 */
export function deleteConnections(ids: readonly string[]) {
  const connections = selected(ids);
  if (!connections.length) return;
  const one = connections.length === 1 ? connections[0] : null;
  const names = connections.slice(0, 6).map((c) => `« ${c.name} »`);
  const more = connections.length - names.length;
  confirm({
    title: one
      ? t('home.confirmDelete')
      : t('home.selection.confirmDelete', { count: connections.length }),
    message: one
      ? t('home.confirmDeleteBody', { name: one.name })
      : t('home.selection.confirmDeleteBody', {
          names: names.join(', ') + (more > 0 ? t('home.selection.andMore', { count: more }) : ''),
        }),
    confirm: t('common.delete'),
    danger: true,
    onConfirm: async () => {
      const closed: string[] = [];
      for (const c of connections) if (await closeConnectionTabs(c.id)) closed.push(c.id);
      const failed = await useConnections.getState().removeMany(closed);
      const removed = closed.filter((id) => !failed.some((f) => f.id === id));
      for (const id of removed) {
        useWorksheets.getState().forgetConnection(id);
        useDiagrams.getState().forgetConnection(id);
        useRecentFiles.getState().forgetConnection(id);
        useBookmarks.getState().forgetConnection(id);
        useCheckupIgnored.getState().forgetConnection(id);
      }
      const selection = useHomeSelection.getState();
      selection.set(selection.ids.filter((id) => !removed.includes(id)));
      if (failed.length)
        notify.error(t('home.selection.failed', { count: failed.length }), failed[0].error);
      if (!removed.length) return;
      if (one) notify.success(t('home.deleted'), one.name);
      else notify.success(t('home.selection.deleted', { count: removed.length }));
    },
  });
}

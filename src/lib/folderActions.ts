// Dossiers des connexions (accueil) : créer, renommer, déplacer, supprimer ; ranger une
// connexion. Un dossier n'existe que par ses connexions (`folder`) et la liste des dossiers
// créés vides (`useConnections.folders`) : les deux sont mis à jour ensemble.

import { t } from '../i18n';
import { connectionById, useConnections } from '../store/connections';
import { useHome } from '../store/home';
import { startHomeDrag, type HomeDragged } from '../store/homeDrag';
import { useHomeSelection } from '../store/homeSelection';
import { notify } from '../store/toasts';
import { askText, confirm } from '../store/ui';
import {
  FOLDER_SEP,
  folderName,
  isInside,
  normalizeFolder,
  parentFolder,
  renamedFolder,
  withAncestors,
} from './connectionList';
import { setFolder } from './connectionBulk';
import type { SavedConnection } from './types';

/** Enregistre une connexion dans un autre dossier (mot de passe inchangé). */
async function saveFolder(connection: SavedConnection, folder: string) {
  const { hasPassword: _hasPassword, ...config } = connection;
  await useConnections.getState().save({ ...config, folder: folder || null });
}

/** Garde les dossiers vides connus, sans doublon ni parent manquant. */
function keepFolders(folders: string[]) {
  useConnections
    .getState()
    .setFolders([...new Set(folders.flatMap(withAncestors))].sort((a, b) => a.localeCompare(b)));
}

/** Demande un nom de dossier (sans « / » : un niveau à la fois). */
async function askFolderName(title: string, value = '') {
  const name = await askText({
    title,
    label: t('home.folders.name'),
    value,
    confirm: t('common.save'),
  });
  return name === null ? null : normalizeFolder(name.replaceAll(FOLDER_SEP, ' '));
}

/** Nouveau dossier (dans `parent`), ouvert ; renvoie son chemin. */
export async function createFolder(parent = ''): Promise<string | null> {
  const name = await askFolderName(t('home.folders.new'));
  if (!name) return null;
  const path = normalizeFolder(parent ? `${parent}${FOLDER_SEP}${name}` : name);
  keepFolders([...useConnections.getState().folders, path]);
  useHome.getState().toggleFolder(path, true);
  if (parent) useHome.getState().toggleFolder(parent, true);
  return path;
}

/** Range une connexion dans un dossier (`''` : hors dossier). */
export async function moveConnection(connection: SavedConnection, folder: string) {
  const target = normalizeFolder(folder);
  if (normalizeFolder(connection.folder) === target) return;
  try {
    await saveFolder(connection, target);
    if (target) useHome.getState().toggleFolder(target, true);
  } catch (error) {
    notify.error(connection.name, error);
  }
}

/**
 * Renomme ou déplace le dossier `from` en `to` : ses connexions et sous-dossiers suivent.
 * Refusé dans lui-même ou sur un dossier existant à la même place (fusion évitée).
 */
export async function relocateFolder(from: string, to: string) {
  const target = normalizeFolder(to);
  if (!target || target === from || isInside(target, from)) return;
  const { list, folders } = useConnections.getState();
  const exists = folders.includes(target) || list.some((c) => normalizeFolder(c.folder) === target);
  if (exists) {
    notify.error(t('home.folders.exists', { name: target }));
    return;
  }
  try {
    for (const c of list.filter((c) => isInside(normalizeFolder(c.folder), from)))
      await saveFolder(c, renamedFolder(normalizeFolder(c.folder), from, target));
  } catch (error) {
    notify.error(t('home.folders.failed'), error);
  }
  keepFolders(
    useConnections
      .getState()
      .folders.map((f) => renamedFolder(f, from, target))
      .concat(target),
  );
  const home = useHome.getState();
  home.setCollapsed(home.collapsed.map((p) => renamedFolder(p, from, target)));
}

/** Renomme un dossier (même parent). */
export async function renameFolder(path: string) {
  const name = await askFolderName(t('home.folders.rename'), folderName(path));
  if (!name || name === folderName(path)) return;
  const parent = parentFolder(path);
  await relocateFolder(path, parent ? `${parent}${FOLDER_SEP}${name}` : name);
}

/** Déplace un dossier dans un autre (`''` : à la racine). */
export async function moveFolder(path: string, into: string) {
  const parent = normalizeFolder(into);
  if (parent === parentFolder(path)) return;
  await relocateFolder(
    path,
    parent ? `${parent}${FOLDER_SEP}${folderName(path)}` : folderName(path),
  );
}

/** Supprime un dossier : ses connexions remontent dans le dossier parent, rien n'est perdu. */
export function deleteFolder(path: string) {
  const { list } = useConnections.getState();
  const inside = list.filter((c) => isInside(normalizeFolder(c.folder), path));
  const parent = parentFolder(path);
  const remove = async () => {
    try {
      for (const c of inside)
        await saveFolder(c, renamedFolder(normalizeFolder(c.folder), path, parent));
    } catch (error) {
      notify.error(t('home.folders.failed'), error);
    }
    keepFolders(
      useConnections
        .getState()
        .folders.filter((f) => !isInside(f, path))
        .concat(parent ? [parent] : []),
    );
  };
  if (inside.length === 0) return void remove();
  confirm({
    title: t('home.folders.delete'),
    message: t('home.folders.deleteBody', {
      name: folderName(path),
      count: inside.length,
      parent: parent ? folderName(parent) : t('home.noFolder'),
    }),
    confirm: t('common.delete'),
    onConfirm: remove,
  });
}

/** Dépôt d'une connexion ou d'un dossier sur un dossier (accueil, tuiles et liste). */
export function dropOnFolder(dragged: HomeDragged, folder: string) {
  if (dragged.kind === 'folder') return void moveFolder(dragged.path, folder);
  if (dragged.kind === 'selection') return void setFolder(dragged.ids, folder);
  const connection = connectionById(dragged.id);
  if (connection) void moveConnection(connection, folder);
}

/**
 * Pendant la sélection : glisser une connexion cochée emporte toute la sélection, déposée
 * sur un dossier ou hors dossier.
 */
export function dragSelection(e: React.PointerEvent) {
  const { ids } = useHomeSelection.getState();
  const chosen = useConnections.getState().list.filter((c) => ids.includes(c.id));
  if (!chosen.length) return;
  startHomeDrag(
    e,
    {
      kind: 'selection',
      ids: chosen.map((c) => c.id),
      label: t('home.selection.count', { count: chosen.length }),
      folders: chosen.map((c) => normalizeFolder(c.folder)),
    },
    dropOnFolder,
  );
}

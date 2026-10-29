// Arborescence des snippets depuis leur panneau : dossiers (créer, renommer, supprimer),
// snippets créés dans un dossier ou déplacés. Un dossier n'existe pour le moteur qu'à travers
// les snippets qui y sont rangés ; vide, il est gardé par `useSnippetFolders`.

import { t } from '../i18n';
import { useSnippetFolders, useSnippets } from '../store/snippets';
import { notify } from '../store/toasts';
import { askText, confirm, useUi } from '../store/ui';
import { droppedFolder, inFolder, movedFolder, type SnippetDragged } from './snippets';
import type { SavedConnection, Snippet } from './types';
import { cleanFolder } from './worksheetGroups';

/** Dossiers connus (remplis ou vides), pour les suggestions. */
export function snippetFolders(): string[] {
  const paths = new Set(useSnippetFolders.getState().empty);
  for (const s of useSnippets.getState().list) {
    const parts = cleanFolder(s.folder)?.split('/') ?? [];
    for (let i = 1; i <= parts.length; i++) paths.add(parts.slice(0, i).join('/'));
  }
  return [...paths].sort((a, b) => a.localeCompare(b));
}

/** Brouillon d'un nouveau snippet, proposé pour les bases du type de la connexion. */
export const draftSnippet = (
  connection: SavedConnection | undefined,
  folder: string | null = null,
  sql = '',
): Snippet => ({
  id: '',
  name: '',
  sql,
  folder,
  provider: connection?.provider ?? null,
  connectionId: '',
  createdAt: 0,
  updatedAt: 0,
});

/** Fenêtre d'un snippet (nouveau ou existant), depuis l'onglet `tabId`. */
export function openSnippet(snippet: Snippet, tabId: string, connectionId: string | null) {
  useUi.getState().open({ kind: 'snippet', snippet, connectionId, tabId });
}

/** Nouveau dossier, à la racine ou dans `parent` ; renvoie son chemin. */
export async function newSnippetFolder(parent: string | null): Promise<string | null> {
  const name = await askText({
    title: t(parent ? 'snippets.folders.newSub' : 'snippets.folders.new'),
    label: parent ? t('snippets.folders.inside', { path: parent }) : t('snippets.folders.name'),
    value: '',
    confirm: t('common.create'),
  });
  const path = cleanFolder(parent ? `${parent}/${name ?? ''}` : name);
  if (!name?.trim() || !path) return null;
  useSnippetFolders.getState().add(path);
  return path;
}

/** Range les snippets de `from` (et de ses sous-dossiers) sous `to`. */
async function moveSnippets(from: string, to: string | null) {
  const { list, save } = useSnippets.getState();
  await Promise.all(
    list
      .filter((s) => inFolder(s.folder, from))
      .map((s) => save({ ...s, folder: movedFolder(s.folder, from, to) })),
  );
}

/** Renomme un dossier (ses sous-dossiers et snippets suivent). */
export async function renameSnippetFolder(path: string) {
  const parts = path.split('/');
  const name = await askText({
    title: t('snippets.folders.rename'),
    label: t('snippets.folders.name'),
    value: parts.at(-1) ?? '',
    confirm: t('snippets.folders.renameConfirm'),
  });
  const target = cleanFolder([...parts.slice(0, -1), name ?? ''].join('/'));
  if (!name?.trim() || !target || target === path) return;
  await moveSnippets(path, target);
  useSnippetFolders.getState().move(path, target);
}

/** Supprime un dossier : vide, aussitôt ; sinon après confirmation, avec ses snippets. */
export function deleteSnippetFolder(path: string) {
  const inside = useSnippets.getState().list.filter((s) => inFolder(s.folder, path));
  if (!inside.length) {
    useSnippetFolders.getState().move(path, null);
    return;
  }
  confirm({
    title: t('snippets.folders.confirmDelete'),
    message: t('snippets.folders.confirmDeleteBody', { path, count: inside.length }),
    confirm: t('common.delete'),
    danger: true,
    async onConfirm() {
      await Promise.all(inside.map((s) => useSnippets.getState().remove(s.id)));
      useSnippetFolders.getState().move(path, null);
      notify.flash(t('snippets.folders.deleted'));
    },
  });
}

/** Déplace un snippet dans un autre dossier (vide : à la racine). */
export async function moveSnippet(snippet: Snippet) {
  const answer = await askText({
    title: t('snippets.move'),
    label: t('snippets.folderHint'),
    value: snippet.folder ?? '',
    confirm: t('snippets.moveConfirm'),
    suggestions: snippetFolders(),
  });
  if (answer === null) return;
  const folder = cleanFolder(answer);
  if (folder === (snippet.folder ?? null)) return;
  await useSnippets.getState().save({ ...snippet, folder });
}

/**
 * Glisser-déposer : un snippet rangé dans le dossier `target` (`''` : la racine), ou un
 * dossier déplacé dedans avec ses sous-dossiers, ses snippets et sa couleur.
 */
export async function dropInSnippetFolder(dragged: SnippetDragged, target: string) {
  // Le dossier quitté reste affiché, même vidé (il n'existe sinon que par ses snippets).
  const keep = (folder: string | null | undefined) => {
    if (folder) useSnippetFolders.getState().add(folder);
  };
  if (dragged.kind === 'snippet') {
    const snippet = useSnippets.getState().list.find((s) => s.id === dragged.id);
    if (!snippet) return;
    keep(snippet.folder);
    await useSnippets.getState().save({ ...snippet, folder: target || null });
    return;
  }
  const to = droppedFolder(dragged.path, target);
  if (!to || to === dragged.path) return;
  keep(dragged.path.split('/').slice(0, -1).join('/'));
  await moveSnippets(dragged.path, to);
  useSnippetFolders.getState().move(dragged.path, to);
}

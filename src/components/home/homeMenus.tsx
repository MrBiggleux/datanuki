import {
  Activity,
  CopyPlus,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPen,
  FolderPlus,
  FolderX,
  Pencil,
  Plus,
  Share2,
  Tags,
  Trash2,
} from 'lucide-react';
import type { Translate } from '../../i18n';
import {
  allFolders,
  folderName,
  folderTree,
  isInside,
  normalizeFolder,
} from '../../lib/connectionList';
import {
  createFolder,
  deleteFolder,
  moveConnection,
  moveFolder,
  renameFolder,
} from '../../lib/folderActions';
import type { SavedConnection } from '../../lib/types';
import { closeConnectionTabs } from '../../lib/transactions';
import { useConnections } from '../../store/connections';
import { useDiagrams } from '../../store/diagrams';
import { useBookmarks } from '../../store/bookmarks';
import { useRecentFiles } from '../../store/recentFiles';
import { openTagEditor } from '../../store/tagEditor';
import { notify } from '../../store/toasts';
import { confirm, useUi } from '../../store/ui';
import { useWorksheets } from '../../store/worksheets';
import { openMenuBelow, type MenuItem } from '../Menu';

/** Dossiers où ranger quelque chose : « hors dossier », puis l'arborescence indentée. */
function folderChoices(
  t: Translate,
  current: string,
  exclude: (path: string) => boolean,
  choose: (path: string) => void,
  create: () => void,
): MenuItem[] {
  const { list, folders } = useConnections.getState();
  const paths = allFolders(folderTree(list, folders)).filter((p) => !exclude(p));
  return [
    `#${t('home.folders.moveTo')}`,
    {
      label: t('home.noFolder'),
      icon: <FolderOpen size={15} />,
      disabled: current === '',
      onClick: () => choose(''),
    },
    ...paths.map((path) => ({
      // Espaces insécables : l'indentation montre la profondeur du dossier.
      label: `${'   '.repeat(path.split('/').length - 1)}${folderName(path)}`,
      title: path,
      icon: <Folder size={15} />,
      disabled: path === current,
      onClick: () => choose(path),
    })),
    '-',
    { label: t('home.folders.newEllipsis'), icon: <FolderPlus size={15} />, onClick: create },
  ];
}

/** Menu d'une connexion (accueil, tuile ou ligne). */
export function connectionMenu(
  t: Translate,
  connection: SavedConnection,
  anchor: HTMLElement,
): MenuItem[] {
  const folder = normalizeFolder(connection.folder);
  return [
    {
      label: t('common.edit'),
      icon: <Pencil size={15} />,
      onClick: () => useUi.getState().open({ kind: 'connection', connection }),
    },
    {
      label: t('check.connection'),
      icon: <Activity size={15} />,
      onClick: () => useUi.getState().open({ kind: 'check-connections', ids: [connection.id] }),
    },
    {
      label: t('home.duplicate'),
      icon: <CopyPlus size={15} />,
      onClick: () =>
        useUi.getState().open({
          kind: 'connection',
          connection: {
            ...connection,
            id: '',
            name: t('home.copyName', { name: connection.name }),
            hasPassword: false,
          },
        }),
    },
    {
      label: t('share.menu'),
      icon: <Share2 size={15} />,
      onClick: () => useUi.getState().open({ kind: 'share-connection', connection }),
    },
    {
      label: t('home.tags.edit'),
      icon: <Tags size={15} />,
      onClick: () => openTagEditor(connection.id, anchor),
    },
    {
      label: t('home.folders.moveTo'),
      icon: <FolderInput size={15} />,
      onClick: () => {
        // Second menu, au même endroit : la liste des dossiers.
        const items = folderChoices(
          t,
          folder,
          () => false,
          (path) => void moveConnection(connection, path),
          () =>
            void createFolder().then((path) => {
              if (path !== null) void moveConnection(connection, path);
            }),
        );
        openMenuBelow(anchor, items);
      },
    },
    '-',
    {
      label: t('common.delete'),
      icon: <Trash2 size={15} />,
      danger: true,
      onClick: () =>
        confirm({
          title: t('home.confirmDelete'),
          message: t('home.confirmDeleteBody', { name: connection.name }),
          confirm: t('common.delete'),
          danger: true,
          onConfirm: async () => {
            // Onglets ouverts sur la connexion : leurs transactions réglées d'abord.
            if (!(await closeConnectionTabs(connection.id))) return;
            await useConnections.getState().remove(connection.id);
            useWorksheets.getState().forgetConnection(connection.id);
            useDiagrams.getState().forgetConnection(connection.id);
            useRecentFiles.getState().forgetConnection(connection.id);
            useBookmarks.getState().forgetConnection(connection.id);
            notify.success(t('home.deleted'), connection.name);
          },
        }),
    },
  ];
}

/** Menu d'un dossier : nouvelle connexion ou sous-dossier, renommer, déplacer, supprimer. */
export function folderMenu(t: Translate, path: string, anchor: HTMLElement): MenuItem[] {
  return [
    {
      label: t('home.folders.newConnection'),
      icon: <Plus size={15} />,
      onClick: () => useUi.getState().open({ kind: 'connection', open: true, folder: path }),
    },
    {
      label: t('home.folders.newSub'),
      icon: <FolderPlus size={15} />,
      onClick: () => void createFolder(path),
    },
    {
      label: t('check.folder'),
      icon: <Activity size={15} />,
      onClick: () => {
        // Connexions du dossier et de ses sous-dossiers.
        const ids = useConnections
          .getState()
          .list.filter((c) => isInside(normalizeFolder(c.folder), path))
          .map((c) => c.id);
        useUi.getState().open({ kind: 'check-connections', ids });
      },
    },
    '-',
    {
      label: t('home.folders.rename'),
      icon: <FolderPen size={15} />,
      onClick: () => void renameFolder(path),
    },
    {
      label: t('home.folders.moveTo'),
      icon: <FolderInput size={15} />,
      onClick: () =>
        openMenuBelow(
          anchor,
          folderChoices(
            t,
            path.split('/').slice(0, -1).join('/'),
            (p) => isInside(p, path),
            (into) => void moveFolder(path, into),
            () =>
              void createFolder().then((into) => {
                if (into !== null) void moveFolder(path, into);
              }),
          ),
        ),
    },
    '-',
    {
      label: t('home.folders.delete'),
      icon: <FolderX size={15} />,
      danger: true,
      onClick: () => deleteFolder(path),
    },
  ];
}

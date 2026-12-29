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
  Pin,
  PinOff,
  Plus,
  Share2,
  Tags,
  UsersRound,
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
import { deleteConnections } from '../../lib/connectionBulk';
import type { SavedConnection } from '../../lib/types';
import { useConnections } from '../../store/connections';
import { openTagEditor } from '../../store/tagEditor';
import { useUi } from '../../store/ui';
import { openMenuBelow, type MenuItem } from '../Menu';
import { isMobile } from '../../store/platform';

/** Dossiers où ranger quelque chose : « hors dossier », puis l'arborescence indentée. */
export function folderChoices(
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
  const pinned = useConnections.getState().pinned.includes(connection.id);
  return [
    {
      label: t('common.edit'),
      icon: <Pencil size={15} />,
      onClick: () => useUi.getState().open({ kind: 'connection', connection }),
    },
    {
      label: pinned ? t('home.unpin') : t('home.pin'),
      title: pinned ? undefined : t('home.pinHint'),
      icon: pinned ? <PinOff size={15} /> : <Pin size={15} />,
      onClick: () => useConnections.getState().togglePinned(connection.id),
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
      onClick: () =>
        useUi.getState().open({ kind: 'share-connections', connections: [connection] }),
    },
    !isMobile() && {
      label: t('collection.publishMenu'),
      icon: <UsersRound size={15} />,
      onClick: () => useUi.getState().open({ kind: 'collection', publish: [connection.id] }),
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
      onClick: () => deleteConnections([connection.id]),
    },
  ];
}

/** Menu d'un dossier : nouvelle connexion ou sous-dossier, renommer, déplacer, supprimer. */
export function folderMenu(t: Translate, path: string, anchor: HTMLElement): MenuItem[] {
  // Connexions du dossier et de ses sous-dossiers.
  const inside = useConnections
    .getState()
    .list.filter((c) => isInside(normalizeFolder(c.folder), path));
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
      onClick: () =>
        useUi.getState().open({ kind: 'check-connections', ids: inside.map((c) => c.id) }),
    },
    {
      label: t('share.folder'),
      icon: <Share2 size={15} />,
      disabled: !inside.length,
      onClick: () => useUi.getState().open({ kind: 'share-connections', connections: inside }),
    },
    !isMobile() && {
      label: t('collection.publishMenu'),
      icon: <UsersRound size={15} />,
      disabled: !inside.length,
      onClick: () =>
        useUi.getState().open({ kind: 'collection', publish: inside.map((c) => c.id) }),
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

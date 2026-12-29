import {
  Activity,
  Check,
  CheckCheck,
  Folder,
  Layers,
  Minus,
  Palette,
  Pin,
  PinOff,
  Plus,
  Share2,
  UsersRound,
  Tags,
  Trash2,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useMemo } from 'react';
import { useT, type Translate } from '../../i18n';
import {
  addTag,
  deleteConnections,
  removeTag,
  setColor,
  setEnvironment,
  setFolder,
} from '../../lib/connectionBulk';
import { normalizeFolder, type FolderNode } from '../../lib/connectionList';
import { createFolder } from '../../lib/folderActions';
import {
  common,
  groupState,
  idsInside,
  selectionTags,
  type GroupState,
} from '../../lib/homeSelection';
import { CONNECTION_ENVIRONMENTS, type SavedConnection } from '../../lib/types';
import { useAnimations } from '../../hooks/useTheme';
import { useConnections } from '../../store/connections';
import { useHomeSelection } from '../../store/homeSelection';
import { askText, useUi } from '../../store/ui';
import { openMenuBelow, type MenuItem } from '../Menu';
import { CONNECTION_COLORS, connectionColor } from '../objectIcons';
import { folderChoices } from './homeMenus';
import { useMobile } from '../../store/platform';

/** Case à cocher dessinée (tuile, ligne, dossier) : cochée, partielle ou vide. */
export function SelectBox({ state }: { state: GroupState }) {
  return (
    <span className={`select-box ${state}`} aria-hidden>
      {state === 'all' ? <Check size={12} /> : state === 'some' ? <Minus size={12} /> : null}
    </span>
  );
}

/** Étiquettes : chacune avec le nombre de connexions sélectionnées qui la portent. */
function tagsMenu(t: Translate, ids: string[], all: SavedConnection[]): MenuItem[] {
  const selected = new Set(ids);
  const tags = selectionTags(all, selected);
  return [
    tags.length > 0 && `#${t('home.selection.tagsTitle')}`,
    ...tags.map(({ tag, count }) => ({
      label: count ? `${tag}  (${count})` : tag,
      title: t('home.selection.tagHint', { count }),
      icon:
        count === ids.length ? (
          <Check size={15} />
        ) : count > 0 ? (
          <Minus size={15} />
        ) : (
          <span className="menu-icon-blank" />
        ),
      onClick: () => void (count === ids.length ? removeTag(ids, tag) : addTag(ids, tag)),
    })),
    tags.length > 0 && '-',
    {
      label: t('home.selection.newTag'),
      icon: <Plus size={15} />,
      onClick: () =>
        void askText({
          title: t('home.selection.newTag'),
          label: t('home.selection.newTagLabel'),
          value: '',
          confirm: t('home.selection.add'),
          suggestions: tags.map((x) => x.tag),
        }).then((tag) => {
          if (tag?.trim()) void addTag(ids, tag);
        }),
    },
  ];
}

function environmentMenu(t: Translate, ids: string[], chosen: SavedConnection[]): MenuItem[] {
  const current = common(chosen, (c) => c.environment ?? null);
  const mark = (value: string | null) =>
    current === value ? <Check size={15} /> : <span className="menu-icon-blank" />;
  return [
    `#${t('home.selection.environment')}`,
    ...CONNECTION_ENVIRONMENTS.map((env) => ({
      label: t(`safeguards.environments.${env}`),
      icon: mark(env),
      onClick: () => void setEnvironment(ids, env),
    })),
    {
      label: t('safeguards.environmentNone'),
      icon: mark(null),
      onClick: () => void setEnvironment(ids, null),
    },
  ];
}

/**
 * Barre des actions groupées, en bas de l'accueil pendant la sélection : nombre, tout /
 * aucune, étiquettes, environnement, dossier, couleur, épingles, vérification, partage,
 * suppression.
 */
export function SelectionBar({ visible }: { visible: string[] }) {
  const t = useT();
  const mobile = useMobile();
  const animations = useAnimations();
  const ids = useHomeSelection((s) => s.ids);
  const all = useConnections((s) => s.list);
  const pinned = useConnections((s) => s.pinned);
  const chosen = useMemo(() => all.filter((c) => ids.includes(c.id)), [all, ids]);
  const allPinned = chosen.length > 0 && chosen.every((c) => pinned.includes(c.id));
  const allShown = visible.length > 0 && visible.every((id) => ids.includes(id));
  const none = chosen.length === 0;
  const selection = useHomeSelection.getState;

  const folderMenu = (anchor: HTMLElement) => {
    const folder = common(chosen, (c) => normalizeFolder(c.folder)) ?? null;
    openMenuBelow(
      anchor,
      folderChoices(
        t,
        folder ?? '\u0000',
        () => false,
        (path) => void setFolder(ids, path),
        () =>
          void createFolder().then((path) => {
            if (path !== null) void setFolder(ids, path);
          }),
      ),
    );
  };

  return (
    <motion.div
      className="selection-bar"
      role="toolbar"
      aria-label={t('home.selection.count', { count: chosen.length })}
      initial={animations ? { y: 24, opacity: 0 } : false}
      animate={{ y: 0, opacity: 1 }}
      exit={animations ? { y: 24, opacity: 0 } : undefined}
      transition={{ type: 'spring', stiffness: 420, damping: 34 }}
    >
      <span className="selection-count">
        <SelectBox state={none ? 'none' : allShown ? 'all' : 'some'} />
        {t('home.selection.count', { count: chosen.length })}
      </span>
      <button
        type="button"
        className="btn small ghost"
        onClick={() => selection().set(allShown ? [] : [...new Set([...ids, ...visible])])}
      >
        <CheckCheck size={14} /> {allShown ? t('home.selection.none') : t('home.selection.all')}
      </button>
      <span className="selection-sep" />
      <button
        title={t('home.selection.tags')}
        type="button"
        className="btn small"
        disabled={none}
        aria-haspopup="menu"
        onClick={(e) => openMenuBelow(e.currentTarget, tagsMenu(t, ids, all))}
      >
        <Tags size={14} /> <span className="selection-label">{t('home.selection.tags')}</span>
      </button>
      <button
        title={t('home.selection.environment')}
        type="button"
        className="btn small"
        disabled={none}
        aria-haspopup="menu"
        onClick={(e) => openMenuBelow(e.currentTarget, environmentMenu(t, ids, chosen))}
      >
        <Layers size={14} />{' '}
        <span className="selection-label">{t('home.selection.environment')}</span>
      </button>
      <button
        title={t('home.selection.folderMenu')}
        type="button"
        className="btn small"
        disabled={none}
        aria-haspopup="menu"
        onClick={(e) => folderMenu(e.currentTarget)}
      >
        <Folder size={14} />{' '}
        <span className="selection-label">{t('home.selection.folderMenu')}</span>
      </button>
      <button
        title={t('home.selection.color')}
        type="button"
        className="btn small"
        disabled={none}
        aria-haspopup="menu"
        onClick={(e) =>
          openMenuBelow(e.currentTarget, [
            {
              colors: CONNECTION_COLORS,
              value: common(chosen, (c) => c.color ?? null) ?? null,
              css: (c) => connectionColor(c) ?? '',
              label: (c) =>
                c
                  ? t(`common.colors.${c as (typeof CONNECTION_COLORS)[number]}`)
                  : t('home.selection.color'),
              onPick: (c) => void setColor(ids, c),
            },
          ])
        }
      >
        <Palette size={14} /> <span className="selection-label">{t('home.selection.color')}</span>
      </button>
      <button
        title={allPinned ? t('home.selection.unpin') : t('home.selection.pin')}
        type="button"
        className="btn small"
        disabled={none}
        onClick={() => useConnections.getState().setPinned(ids, !allPinned)}
      >
        {allPinned ? <PinOff size={14} /> : <Pin size={14} />}{' '}
        <span className="selection-label">
          {allPinned ? t('home.selection.unpin') : t('home.selection.pin')}
        </span>
      </button>
      <button
        title={t('home.selection.check')}
        type="button"
        className="btn small"
        disabled={none}
        onClick={() => useUi.getState().open({ kind: 'check-connections', ids })}
      >
        <Activity size={14} /> <span className="selection-label">{t('home.selection.check')}</span>
      </button>
      <button
        title={t('share.menu')}
        type="button"
        className="btn small"
        disabled={none}
        onClick={() => useUi.getState().open({ kind: 'share-connections', connections: chosen })}
      >
        <Share2 size={14} /> <span className="selection-label">{t('share.menu')}</span>
      </button>
      {!mobile && (
        <button
          title={t('collection.publishMenu')}
          aria-label={t('collection.publishMenu')}
          type="button"
          className="btn small"
          disabled={none}
          onClick={() => useUi.getState().open({ kind: 'collection', publish: ids })}
        >
          <UsersRound size={14} />
        </button>
      )}
      <button
        title={t('home.selection.delete')}
        type="button"
        className="btn small danger-outline"
        disabled={none}
        onClick={() => deleteConnections(ids)}
      >
        <Trash2 size={14} /> <span className="selection-label">{t('home.selection.delete')}</span>
      </button>
      <span className="selection-sep" />
      <button
        type="button"
        className="icon-btn small"
        title={t('home.selection.done')}
        aria-label={t('home.selection.done')}
        onClick={() => selection().stop()}
      >
        <X size={15} />
      </button>
    </motion.div>
  );
}

/** Case d'un dossier pendant la sélection : coche ou décoche toutes ses connexions affichées. */
export function FolderSelect({ node }: { node: FolderNode }) {
  const t = useT();
  const active = useHomeSelection((s) => s.active);
  const ids = useMemo(() => idsInside(node), [node]);
  // Astuce React : le sélecteur renvoie une chaîne, comparée par valeur ; la case ne se
  // redessine que si l'état du dossier change.
  const state = useHomeSelection((s) => groupState(ids, new Set(s.ids)));
  if (!active || !ids.length) return null;
  return (
    <button
      type="button"
      className="home-folder-select"
      title={t('home.selection.folder')}
      aria-label={t('home.selection.folder')}
      aria-pressed={state === 'all'}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        const selection = useHomeSelection.getState();
        selection.set(
          state === 'all'
            ? selection.ids.filter((id) => !ids.includes(id))
            : [...selection.ids, ...ids],
        );
      }}
    >
      <SelectBox state={state} />
    </button>
  );
}

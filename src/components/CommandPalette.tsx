import {
  BookmarkCheck,
  ChevronRight,
  FileCode2,
  Network,
  Search,
  SquareTerminal,
  Table2,
  Waypoints,
  HeartPulse,
  Server,
  Stethoscope,
  Wand2,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../i18n';
import {
  highlight,
  rankItems,
  type PaletteItem,
  type PaletteMode,
  type Ranked,
} from '../lib/palette';
import { paletteItems } from '../lib/paletteItems';
import { PROVIDERS, type ObjectKind, type Provider } from '../lib/types';
import { usePalette } from '../store/palette';
import { notify } from '../store/toasts';
import { OBJECT_ICONS, ObjectIcon, ProviderBadge } from './objectIcons';
import { Keys } from './ui';

/**
 * Palette de commandes (mod+Maj+P) et « Aller à… » (mod+P) : une recherche approximative sur
 * les actions, connexions, feuilles et objets déjà connus des onglets connectés (issue #12).
 */
export function CommandPalette() {
  const mode = usePalette((s) => s.mode);
  return <AnimatePresence>{mode && <PaletteWindow key={mode} mode={mode} />}</AnimatePresence>;
}

/** Icône d'une entrée : base, sorte d'objet, ou sorte d'entrée. */
function ItemIcon({ item }: { item: PaletteItem }) {
  const icon = item.icon ?? '';
  if (item.kind === 'connection' && (PROVIDERS as readonly string[]).includes(icon))
    return <ProviderBadge provider={icon as Provider} size={18} />;
  if (item.kind === 'object' && icon in OBJECT_ICONS)
    return <ObjectIcon kind={icon as ObjectKind} size={15} />;
  if (icon === 'diagram') return <Network size={15} />;
  if (icon === 'table') return <Table2 size={15} />;
  if (icon === 'dependencies') return <Waypoints size={15} />;
  if (icon === 'checkup') return <HeartPulse size={15} />;
  if (icon === 'admin') return <Server size={15} />;
  if (icon === 'diagnosis') return <Stethoscope size={15} />;
  if (icon === 'modeler') return <Wand2 size={15} />;
  if (item.kind === 'worksheet') return <BookmarkCheck size={15} />;
  if (item.kind === 'sheet') return <FileCode2 size={15} />;
  return <ChevronRight size={15} />;
}

function PaletteWindow({ mode }: { mode: PaletteMode }) {
  const t = useT();
  const close = usePalette((s) => s.close);
  // Astuce React : l'initialiseur de `useState` n'est appelé qu'au montage ; les entrées sont
  // lues une fois à l'ouverture, sans s'abonner aux stores (la frappe ailleurs ne la redessine
  // pas, et elle ne redessine rien d'autre).
  const [items] = useState(paletteItems);
  const [recent] = useState(() => usePalette.getState().recent);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  // Astuce React : `useDeferredValue` laisse la saisie se mettre à jour tout de suite et
  // recalcule la liste avec une priorité basse ; des milliers d'objets ne ralentissent pas
  // la frappe, même sans carte graphique.
  const deferred = useDeferredValue(query);
  const ranked = useMemo(
    () => rankItems(items, deferred, mode, recent),
    [items, deferred, mode, recent],
  );
  const stale = deferred !== query;
  const list = useRef<HTMLDivElement>(null);
  const hasObjects = useMemo(() => items.some((i) => i.kind === 'object'), [items]);

  // Entrée active toujours visible.
  useEffect(() => {
    list.current
      ?.querySelector<HTMLElement>(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const choose = (entry: Ranked | undefined, secondary = false) => {
    if (!entry) return;
    const action = secondary && entry.item.alt ? entry.item.alt : entry.item.run;
    close();
    usePalette.getState().remember(entry.item.id);
    // Après la fermeture : la fenêtre ou la feuille ouverte par l'action garde le focus.
    queueMicrotask(() => {
      Promise.resolve()
        .then(action)
        .catch((error: unknown) => notify.error(entry.item.label, error));
    });
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const count = ranked.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (count) setActive((i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + count) % count);
    } else if (e.key === 'PageDown' || e.key === 'PageUp') {
      const step = e.key === 'PageDown' ? 8 : -8;
      if (count) setActive((i) => Math.min(count - 1, Math.max(0, i + step)));
    } else if (e.key === 'Enter') {
      choose(ranked[active], e.shiftKey);
    } else if (e.key === 'Escape') {
      close();
    } else {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <motion.div
      className="palette-backdrop"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.12 }}
      onMouseDown={(e) => e.target === e.currentTarget && close()}
    >
      <motion.div
        className="palette"
        role="dialog"
        aria-modal="true"
        aria-label={t(mode === 'goto' ? 'palette.goto' : 'palette.title')}
        initial={{ opacity: 0, y: -8, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: -8, scale: 0.98 }}
        transition={{ duration: 0.14 }}
        onKeyDown={onKeyDown}
      >
        <div className="palette-search">
          <Search size={16} />
          <input
            className="palette-input"
            autoFocus
            value={query}
            spellCheck={false}
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={ranked.length ? `palette-${active}` : undefined}
            placeholder={t(mode === 'goto' ? 'palette.gotoPlaceholder' : 'palette.placeholder')}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
          />
        </div>
        <div
          id="palette-list"
          className={`palette-list${stale ? ' stale' : ''}`}
          role="listbox"
          ref={list}
        >
          {ranked.length === 0 && <div className="palette-empty">{t('palette.empty')}</div>}
          {ranked.map((entry, index) => (
            <div
              key={entry.item.id}
              id={`palette-${index}`}
              data-index={index}
              role="option"
              aria-selected={index === active}
              className={`palette-item${index === active ? ' active' : ''}`}
              onMouseMove={() => index !== active && setActive(index)}
              onClick={(e) => choose(entry, e.shiftKey)}
            >
              <span className="palette-icon">
                <ItemIcon item={entry.item} />
              </span>
              <span className="palette-text">
                <span className="palette-label ellipsis">
                  {highlight(entry.item.label, entry.positions).map((part, i) =>
                    part.hit ? <mark key={i}>{part.text}</mark> : part.text,
                  )}
                </span>
                {entry.item.detail && (
                  <span className="palette-detail ellipsis">{entry.item.detail}</span>
                )}
              </span>
              {entry.item.shortcut && <Keys name={entry.item.shortcut} />}
              <span className="palette-kind">{t(`palette.kinds.${entry.item.kind}`)}</span>
            </div>
          ))}
        </div>
        <div className="palette-footer">
          <span>
            <SquareTerminal size={12} /> {t('palette.hintCommands')}
          </span>
          <span>{t('palette.hintData')}</span>
          {mode === 'goto' && !hasObjects && <span>{t('palette.hintObjects')}</span>}
        </div>
      </motion.div>
    </motion.div>
  );
}

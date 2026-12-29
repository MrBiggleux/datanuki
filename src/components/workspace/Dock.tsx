import { AnimatePresence, motion } from 'motion/react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, SquareStack, X } from 'lucide-react';
import { memo, useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { useAnimations } from '../../hooks/useTheme';
import { useT } from '../../i18n';
import {
  groupActive,
  groupPanels,
  groupShare,
  horizontal,
  openPanels,
  visibleGroups,
  zoneVisible,
  type Available,
  type DockGroup,
  type DockTarget,
  type ToolPanel,
  type Zone,
} from '../../lib/docking';
import { drawerWidth, isDrawerZone, openDrawer, type DrawerZone } from '../../lib/drawers';
import { withShortcut } from '../../lib/shortcuts';
import { beginPanelDrag, useDockDrag, useDockSurface, useDockTarget } from '../../store/dockDrag';
import { PANELS, useLayout } from '../../store/layout';
import { openMenu } from '../Menu';
import { Splitter } from '../Splitter';
import { PANEL_INFO, ZONE_ICONS, panelMenu } from './dockMenu';

/** Ce que l'espace de travail fournit pour ses panneaux ancrables. */
export interface DockContent {
  /** Panneaux disponibles (sans résultats pour un diagramme). */
  available: Available;
  /** Contenu d'un panneau, quelle que soit sa zone. */
  body: (panel: ToolPanel) => ReactNode;
  /** Boutons du panneau affiché, à droite des onglets de son groupe. */
  actions?: (panel: ToolPanel) => ReactNode;
  /** Pastille d'un onglet (nombre d'erreurs, chargement…). */
  badge?: (panel: ToolPanel) => ReactNode;
}

/**
 * Bouton de fermeture d'un groupe : replie la zone s'il est son seul groupe, sinon ferme le
 * groupe (le menu des panneaux ou un raccourci le rouvre à sa place).
 */
function HideButton({
  zone,
  group,
  panel,
  alone,
}: {
  zone: Zone;
  group: string;
  panel: ToolPanel | null;
  alone: boolean;
}) {
  const t = useT();
  const label = t(alone ? 'app.layout.hide' : 'app.layout.group.close');
  const shortcut = alone && panel ? PANEL_INFO[panel].shortcut : undefined;
  const title = shortcut ? withShortcut(label, shortcut, t) : label;
  return (
    <button
      type="button"
      className="icon-btn small dock-hide"
      title={title}
      aria-label={title}
      onClick={() =>
        alone ? useLayout.getState().collapse(zone) : useLayout.getState().hideGroup(group)
      }
    >
      <X size={13} />
    </button>
  );
}

/**
 * Onglets d'un groupe : un clic affiche le panneau, un glisser l'ancre ailleurs (guides de
 * dépôt), un clic droit ouvre son menu. La barre d'onglets reçoit aussi un panneau déposé, à
 * la position marquée.
 */
function GroupTabs({
  tabId,
  group,
  content,
}: {
  tabId: string;
  group: DockGroup;
  content: DockContent;
}) {
  const t = useT();
  const docking = useLayout((s) => s.docking);
  const panels = groupPanels(docking, group, content.available);
  const active = groupActive(docking, group, content.available);
  const surfaceId = `dock-tabs:${tabId}:${group.id}`;
  const target = useDockTarget<number>(surfaceId);

  useDockSurface<number>(surfaceId, {
    over: (x) => {
      const strip = document.querySelector(`[data-dock-surface="${surfaceId}"]`);
      const tabs = [...(strip?.querySelectorAll<HTMLElement>('[data-panel-tab]') ?? [])];
      // Avant le premier onglet dont le milieu est à droite du pointeur, sinon à la fin.
      const at = tabs.findIndex((el) => {
        const rect = el.getBoundingClientRect();
        return x < rect.left + rect.width / 2;
      });
      return at < 0 ? group.panels.length : group.panels.indexOf(panels[at]);
    },
    drop: (panel, index) => useLayout.getState().move(panel, { group: group.id, index }),
  });

  return (
    <div
      className={`dock-tabs${target !== null ? ' drop' : ''}`}
      role="tablist"
      data-dock-surface={surfaceId}
    >
      {panels.map((panel) => {
        const { icon: Icon, label } = PANEL_INFO[panel];
        const marker = target !== null && group.panels.indexOf(panel) === target;
        return (
          <button
            key={panel}
            type="button"
            role="tab"
            data-panel-tab={panel}
            aria-selected={active === panel}
            className={`results-tab dock-tab${active === panel ? ' active' : ''}${marker ? ' drop-before' : ''}`}
            title={t('app.layout.tabHint', { name: t(label) })}
            onClick={() => useLayout.getState().show(panel)}
            onContextMenu={(e) => openMenu(e, panelMenu(t, panel))}
            onPointerDown={(e) => beginPanelDrag(e, panel)}
          >
            {active === panel && (
              // Astuce React (motion) : `layoutDependency` limite la mesure de la pastille au
              // changement d'onglet ; sinon, redimensionner la zone la déplace et motion
              // anime ce déplacement après coup.
              <motion.span
                layoutId={`dock-pill-${tabId}-${group.id}`}
                layoutDependency={active}
                className="results-pill"
              />
            )}
            <Icon size={14} />
            <span className="dock-tab-label">{t(label)}</span>
            {content.badge?.(panel)}
          </button>
        );
      })}
      {target !== null && target >= group.panels.length && <span className="dock-tab-marker" />}
    </div>
  );
}

/**
 * Poignée entre deux groupes d'une zone : partage leur place (glisser, flèches du clavier,
 * double-clic pour une part égale).
 */
function GroupSplitter({ zone, a, b }: { zone: Zone; a: DockGroup; b: DockGroup }) {
  const t = useT();
  const row = horizontal(zone);
  // Astuce React : une ref garde l'état du glissement sans redessiner à chaque pixel.
  const drag = useRef<{ start: number; size: number } | null>(null);
  const resize = (fraction: number) => {
    const total = a.weight + b.weight;
    const first = Math.min(0.9, Math.max(0.1, fraction)) * total;
    useLayout.getState().resizeGroups({ [a.id]: first, [b.id]: total - first });
  };
  const share = a.weight / (a.weight + b.weight);
  return (
    <div
      className={`splitter group-splitter ${row ? 'vertical' : 'horizontal'}`}
      role="separator"
      aria-orientation={row ? 'vertical' : 'horizontal'}
      aria-valuenow={Math.round(share * 100)}
      tabIndex={0}
      title={t('app.resize')}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        // Place des deux groupes : de part et d'autre de la poignée.
        const before = e.currentTarget.previousElementSibling?.getBoundingClientRect();
        const after = e.currentTarget.nextElementSibling?.getBoundingClientRect();
        const size = row
          ? (before?.width ?? 0) + (after?.width ?? 0)
          : (before?.height ?? 0) + (after?.height ?? 0);
        drag.current = { start: (row ? e.clientX : e.clientY) - share * size, size };
        document.body.classList.add(row ? 'resizing-x' : 'resizing-y');
      }}
      onPointerMove={(e) => {
        if (!drag.current || !drag.current.size) return;
        resize(((row ? e.clientX : e.clientY) - drag.current.start) / drag.current.size);
      }}
      onPointerUp={(e) => {
        drag.current = null;
        e.currentTarget.releasePointerCapture(e.pointerId);
        document.body.classList.remove('resizing-x', 'resizing-y');
      }}
      onDoubleClick={() => resize(0.5)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 0.1 : 0.03;
        const more = row ? 'ArrowRight' : 'ArrowDown';
        const less = row ? 'ArrowLeft' : 'ArrowUp';
        if (e.key === more) resize(share + step);
        else if (e.key === less) resize(share - step);
        else if (e.key === 'Home' || e.key === 'Enter') resize(0.5);
        else return;
        e.preventDefault();
      }}
    />
  );
}

type Place = 'before' | 'tabs' | 'after';

/**
 * Guides d'un groupe pendant le glisser d'un onglet : au centre, l'ajouter à ses onglets ;
 * de part et d'autre, ouvrir un nouveau groupe à côté (au-dessus / au-dessous sur les côtés,
 * à gauche / à droite en bas).
 */
function GroupGuides({ tabId, zone, group }: { tabId: string; zone: Zone; group: DockGroup }) {
  const dragging = useDockDrag((s) => s.panel !== null);
  const prefix = `dock-group:${tabId}:${group.id}:`;
  const target = useDockDrag((s) =>
    s.surface?.startsWith(prefix) ? (s.surface.slice(prefix.length) as Place) : null,
  );
  if (!dragging) return null;
  const row = horizontal(zone);
  return (
    <div className={`group-guides ${row ? 'row' : 'column'}`}>
      {target && <div className={`group-preview ${target}`} />}
      <div className="group-compass">
        <GroupGuide prefix={prefix} place="before" group={group.id} row={row} />
        <GroupGuide prefix={prefix} place="tabs" group={group.id} row={row} />
        <GroupGuide prefix={prefix} place="after" group={group.id} row={row} />
      </div>
    </div>
  );
}

function GroupGuide({
  prefix,
  place,
  group,
  row,
}: {
  prefix: string;
  place: Place;
  group: string;
  row: boolean;
}) {
  const t = useT();
  const id = `${prefix}${place}`;
  const active = useDockDrag((s) => s.surface === id);
  const target: DockTarget = place === 'tabs' ? { group } : { group, split: place };
  useDockSurface<Place>(id, {
    over: () => place,
    drop: (panel) => useLayout.getState().move(panel, target),
  });
  const Icon =
    place === 'tabs'
      ? SquareStack
      : row
        ? place === 'before'
          ? ChevronLeft
          : ChevronRight
        : place === 'before'
          ? ChevronUp
          : ChevronDown;
  const label =
    place === 'tabs'
      ? t('app.layout.group.tabs')
      : t(
          `app.layout.group.${row ? (place === 'before' ? 'left' : 'right') : place === 'before' ? 'top' : 'bottom'}`,
        );
  return (
    <div
      className={`dock-guide small${active ? ' active' : ''}`}
      data-dock-surface={id}
      title={label}
      aria-label={label}
    >
      <Icon size={15} />
    </div>
  );
}

/**
 * Zone d'ancrage : ses groupes d'onglets (superposés sur les côtés, côte à côte en bas),
 * chacun avec ses onglets, les boutons du panneau affiché et ses panneaux (tous montés,
 * l'onglet affiché visible : arborescence dépliée et défilement gardés) ; poignée de
 * redimensionnement de la zone, animation d'ouverture.
 */
export const DockZone = memo(function DockZone({
  tabId,
  zone,
  maxHeight,
  content,
}: {
  tabId: string;
  zone: Zone;
  /** Zones du bas : hauteur disponible (l'éditeur garde de la place). */
  maxHeight?: number;
  content: DockContent;
}) {
  const docking = useLayout((s) => s.docking);
  const size = useLayout((s) => s.sizes[zone]);
  // Tiroir (tablette en portrait) : par-dessus l'éditeur, ouvert à la demande.
  const drawers = useLayout((s) => s.drawers) && isDrawerZone(zone);
  const drawer = useLayout((s) => s.drawer);
  const visible = drawers
    ? openDrawer(docking, drawer, content.available) === zone
    : zoneVisible(docking, zone, content.available);
  const groups = visibleGroups(docking, zone, content.available);
  const row = horizontal(zone);
  const height = row ? Math.min(size, maxHeight ?? size) : undefined;
  const axis = row ? 'height' : 'width';
  const away = { x: zone === 'left' ? '-100%' : '100%', opacity: 1 };
  const closed = drawers ? away : { [axis]: 0, opacity: 0 };

  return (
    // Astuce React : AnimatePresence garde la zone le temps de son animation de sortie ; la
    // taille « auto » suit ensuite le redimensionnement sans animation.
    <AnimatePresence initial={false}>
      {visible && (
        <motion.div
          key={drawers ? `${zone}-drawer` : zone}
          className={`dock dock-${zone}${drawers ? ' drawer' : ''}`}
          initial={closed}
          animate={drawers ? { x: 0, opacity: 1 } : { [axis]: 'auto', opacity: 1 }}
          exit={closed}
          transition={{ duration: 0.18, ease: 'easeOut' }}
        >
          {zone === 'right' && !drawers && <Splitter panel="right" edge="start" />}
          {row && (
            <Splitter
              panel={zone}
              edge="start"
              orientation="horizontal"
              max={maxHeight}
              current={height}
            />
          )}
          <div
            className={`dock-panel dock-groups ${row ? 'row' : 'column'}`}
            style={
              row ? { height } : { width: drawers ? drawerWidth(size, window.innerWidth) : size }
            }
          >
            {groups.map((group, i) => {
              const active = groupActive(docking, group, content.available);
              return [
                i > 0 && (
                  <GroupSplitter
                    key={`split-${group.id}`}
                    zone={zone}
                    a={groups[i - 1]}
                    b={group}
                  />
                ),
                <div
                  key={group.id}
                  className="dock-group"
                  style={{ flex: `${groupShare(groups, group)} 1 0` }}
                >
                  <div className="dock-head">
                    <GroupTabs tabId={tabId} group={group} content={content} />
                    <span className="grow" />
                    {active && content.actions?.(active)}
                    <HideButton
                      zone={zone}
                      group={group.id}
                      panel={active}
                      alone={groups.length <= 1}
                    />
                  </div>
                  {groupPanels(docking, group, content.available).map((panel) => (
                    <div key={panel} className="dock-pane" hidden={panel !== active}>
                      {content.body(panel)}
                    </div>
                  ))}
                  <GroupGuides tabId={tabId} zone={zone} group={group} />
                </div>,
              ];
            })}
          </div>
          {zone === 'left' && !drawers && <Splitter panel="left" edge="end" />}
        </motion.div>
      )}
    </AnimatePresence>
  );
});

/** Voile derrière le tiroir ouvert : un appui à côté le referme, comme Échap. */
export function DrawerVeil({ content, active }: { content: DockContent; active: boolean }) {
  const t = useT();
  const open = useLayout((s) => s.drawers && !!openDrawer(s.docking, s.drawer, content.available));
  const shown = open && active;
  useEffect(() => {
    if (!shown) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) useLayout.getState().openDrawer(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shown]);
  return (
    <AnimatePresence>
      {shown && (
        <motion.button
          type="button"
          tabIndex={-1}
          className="drawer-veil"
          aria-label={t('app.layout.drawer.close')}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={() => useLayout.getState().openDrawer(null)}
        />
      )}
    </AnimatePresence>
  );
}

/** Tablette en portrait : ouvre le tiroir d'un côté (rien si aucun panneau n'y est ouvert). */
export function DrawerButton({ zone, content }: { zone: DrawerZone; content: DockContent }) {
  const t = useT();
  const present = useLayout(
    (s) => s.drawers && openPanels(s.docking, zone, content.available).length > 0,
  );
  const open = useLayout((s) => s.drawer === zone);
  if (!present) return null;
  const Icon = ZONE_ICONS[zone];
  const label = t(`app.layout.drawer.${zone}`);
  return (
    <button
      type="button"
      className={`icon-btn drawer-button${open ? ' active' : ''}`}
      title={label}
      aria-label={label}
      aria-expanded={open}
      onClick={() => useLayout.getState().openDrawer(open ? null : zone)}
    >
      <Icon size={17} />
    </button>
  );
}

/**
 * Guides de dépôt pendant le glisser d'un onglet, comme Visual Studio : une flèche au bord
 * gauche, droit et bas de l'espace de travail, et une boussole au centre ; la zone visée se
 * dessine en transparence avant le dépôt.
 */
export function DockGuides({ tabId, active }: { tabId: string; active: boolean }) {
  const t = useT();
  const animations = useAnimations();
  const dragging = useDockDrag((s) => s.panel !== null) && active;
  const target = useDockDrag((s) =>
    s.surface?.startsWith(`dock-guide:${tabId}:`) ? (s.target as Zone | null) : null,
  );
  const sizes = useLayout((s) => s.sizes);
  const docking = useLayout((s) => s.docking);
  // Aperçu de la zone visée, à sa place : les côtés au-dessus de « tout en bas », le bas
  // entre les côtés.
  const shown = (zone: Zone) => (zoneVisible(docking, zone) ? sizes[zone] + 4 : 4);
  const preview = (zone: Zone): CSSProperties => {
    const footer = shown('footer');
    if (zone === 'footer') return { height: Math.min(sizes.footer, PANELS.footer.initial) };
    if (zone === 'bottom')
      return {
        height: Math.min(sizes.bottom, PANELS.bottom.initial),
        left: shown('left'),
        right: shown('right'),
        bottom: footer,
      };
    return { width: sizes[zone], bottom: footer };
  };
  return (
    <AnimatePresence>
      {dragging && (
        <motion.div
          className="dock-guides"
          initial={animations ? { opacity: 0 } : false}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.12 }}
        >
          {target && (
            <motion.div
              key={target}
              className={`dock-preview ${target}`}
              style={preview(target)}
              initial={animations ? { opacity: 0, scale: 0.97 } : false}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.12 }}
            />
          )}
          {/* Bords de l'espace de travail : côtés et tout en bas ; boussole : sous l'éditeur. */}
          {(['left', 'right', 'footer'] as const).map((zone) => (
            <Guide key={zone} tabId={tabId} zone={zone} edge active={target === zone} />
          ))}
          <div className="dock-compass" aria-label={t('app.layout.dockHere')}>
            {(['left', 'bottom', 'right'] as const).map((zone) => (
              <Guide key={zone} tabId={tabId} zone={zone} active={target === zone} />
            ))}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function Guide({
  tabId,
  zone,
  edge = false,
  active,
}: {
  tabId: string;
  zone: Zone;
  edge?: boolean;
  active: boolean;
}) {
  const t = useT();
  const id = `dock-guide:${tabId}:${zone}:${edge ? 'edge' : 'center'}`;
  useDockSurface<Zone>(id, {
    over: () => zone,
    drop: (panel) => useLayout.getState().move(panel, { zone }),
  });
  const Icon = ZONE_ICONS[zone];
  return (
    <div
      className={`dock-guide ${zone}${edge ? ' edge' : ''}${active ? ' active' : ''}`}
      data-dock-surface={id}
      title={t(`app.layout.dock.${zone}`)}
    >
      <Icon size={18} />
    </div>
  );
}

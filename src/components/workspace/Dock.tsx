import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { useAnimations } from '../../hooks/useTheme';
import { useT } from '../../i18n';
import {
  activePanel,
  openPanels,
  zoneVisible,
  type Available,
  type ToolPanel,
  type Zone,
} from '../../lib/docking';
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
  /** Boutons du panneau affiché, à droite des onglets de sa zone. */
  actions?: (panel: ToolPanel) => ReactNode;
  /** Pastille d'un onglet (nombre d'erreurs, chargement…). */
  badge?: (panel: ToolPanel) => ReactNode;
}

/** Bouton qui replie la zone (le menu des panneaux ou un raccourci la rouvre). */
function HideButton({ zone, panel }: { zone: Zone; panel: ToolPanel | null }) {
  const t = useT();
  const shortcut = panel ? PANEL_INFO[panel].shortcut : undefined;
  const title = shortcut ? withShortcut(t('app.layout.hide'), shortcut, t) : t('app.layout.hide');
  return (
    <button
      type="button"
      className="icon-btn small dock-hide"
      title={title}
      aria-label={title}
      onClick={() => useLayout.getState().collapse(zone)}
    >
      <X size={13} />
    </button>
  );
}

/**
 * Onglets d'une zone : un clic affiche le panneau, un glisser l'ancre ailleurs (guides de
 * dépôt), un clic droit ouvre son menu. La barre d'onglets reçoit aussi un panneau déposé
 * (groupe d'onglets), à la position marquée.
 */
function ZoneTabs({ tabId, zone, content }: { tabId: string; zone: Zone; content: DockContent }) {
  const t = useT();
  const docking = useLayout((s) => s.docking);
  const panels = openPanels(docking, zone, content.available);
  const active = activePanel(docking, zone, content.available);
  const surfaceId = `dock-tabs:${tabId}:${zone}`;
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
      return at < 0 ? docking.zones[zone].length : docking.zones[zone].indexOf(panels[at]);
    },
    drop: (panel, index) => useLayout.getState().move(panel, zone, index),
  });

  return (
    <div
      className={`dock-tabs${target !== null ? ' drop' : ''}`}
      role="tablist"
      data-dock-surface={surfaceId}
    >
      {panels.map((panel) => {
        const { icon: Icon, label } = PANEL_INFO[panel];
        const marker = target !== null && docking.zones[zone].indexOf(panel) === target;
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
                layoutId={`dock-pill-${tabId}-${zone}`}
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
      {target !== null && target >= docking.zones[zone].length && (
        <span className="dock-tab-marker" />
      )}
    </div>
  );
}

/**
 * Zone d'ancrage : onglets de ses panneaux, boutons du panneau affiché, panneaux (tous
 * montés, l'onglet affiché visible : arborescence dépliée et défilement gardés), poignée de
 * redimensionnement, animation d'ouverture.
 */
export function DockZone({
  tabId,
  zone,
  maxHeight,
  content,
}: {
  tabId: string;
  zone: Zone;
  /** Zone du bas : hauteur disponible (l'éditeur garde de la place). */
  maxHeight?: number;
  content: DockContent;
}) {
  const docking = useLayout((s) => s.docking);
  const size = useLayout((s) => s.sizes[zone]);
  const visible = zoneVisible(docking, zone, content.available);
  const active = activePanel(docking, zone, content.available);
  const bottom = zone === 'bottom';
  const height = bottom ? Math.min(size, maxHeight ?? size) : undefined;
  const axis = bottom ? 'height' : 'width';

  return (
    // Astuce React : AnimatePresence garde la zone le temps de son animation de sortie ; la
    // taille « auto » suit ensuite le redimensionnement sans animation.
    <AnimatePresence initial={false}>
      {visible && (
        <motion.div
          key={zone}
          className={`dock dock-${zone}`}
          initial={{ [axis]: 0, opacity: 0 }}
          animate={{ [axis]: 'auto', opacity: 1 }}
          exit={{ [axis]: 0, opacity: 0 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
        >
          {zone === 'right' && <Splitter panel="right" edge="start" />}
          {bottom && (
            <Splitter
              panel="bottom"
              edge="start"
              orientation="horizontal"
              max={maxHeight}
              current={height}
            />
          )}
          <div className="dock-panel" style={bottom ? { height } : { width: size }}>
            <div className="dock-head">
              <ZoneTabs tabId={tabId} zone={zone} content={content} />
              <span className="grow" />
              {active && content.actions?.(active)}
              <HideButton zone={zone} panel={active} />
            </div>
            {openPanels(docking, zone, content.available).map((panel) => (
              <div key={panel} className="dock-pane" hidden={panel !== active}>
                {content.body(panel)}
              </div>
            ))}
          </div>
          {zone === 'left' && <Splitter panel="left" edge="end" />}
        </motion.div>
      )}
    </AnimatePresence>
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
              style={
                target === 'bottom'
                  ? { height: Math.min(sizes.bottom, PANELS.bottom.initial) }
                  : { width: sizes[target] }
              }
              initial={animations ? { opacity: 0, scale: 0.97 } : false}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.12 }}
            />
          )}
          {(['left', 'right', 'bottom'] as const).map((zone) => (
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
    drop: (panel) => useLayout.getState().move(panel, zone),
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

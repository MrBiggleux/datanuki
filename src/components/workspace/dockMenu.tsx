import {
  ArrowDownToLine,
  Braces,
  Check,
  ChevronsDownUp,
  Columns2,
  Database,
  FileCode2,
  BellRing,
  ListTree,
  FlaskConical,
  Gauge,
  History,
  Network,
  PanelBottom,
  PanelLeft,
  PanelRight,
  Radio,
  RotateCcw,
  Rows2,
  Rows3,
  Sparkles,
  SquareTerminal,
  Terminal as TerminalIcon,
  Variable,
  X,
  type LucideIcon,
} from 'lucide-react';
import { type MessageKey, type Translate } from '../../i18n';
import {
  horizontal,
  locate,
  zoneOf,
  zoneVisible,
  ZONES,
  type ToolPanel,
  type Zone,
} from '../../lib/docking';
import { isDrawerZone } from '../../lib/drawers';
import { shortcutText, type ShortcutName } from '../../lib/shortcuts';
import { useLayout } from '../../store/layout';
import type { MenuItem } from '../Menu';
import { isMobile } from '../../store/platform';

/** Icône, nom et raccourci de chaque panneau. */
export const PANEL_INFO: Record<
  ToolPanel,
  { icon: LucideIcon; label: MessageKey; shortcut?: ShortcutName }
> = {
  objects: { icon: Database, label: 'worksheets.views.objects', shortcut: 'toggleObjects' },
  worksheets: { icon: FileCode2, label: 'worksheets.views.worksheets' },
  snippets: { icon: Braces, label: 'snippets.panel' },
  diagrams: { icon: Network, label: 'worksheets.views.diagrams' },
  results: { icon: Rows3, label: 'workspace.results.tabs.results', shortcut: 'toggleResults' },
  console: {
    icon: SquareTerminal,
    label: 'workspace.results.tabs.console',
    shortcut: 'toggleConsole',
  },
  plan: { icon: Gauge, label: 'workspace.results.tabs.plan' },
  history: { icon: History, label: 'workspace.results.tabs.history' },
  assistant: { icon: Sparkles, label: 'assist.panel.title' },
  parameters: { icon: Variable, label: 'params.panel' },
  listener: { icon: Radio, label: 'listen.panel' },
  tests: { icon: FlaskConical, label: 'unitTests.panel' },
  watches: { icon: BellRing, label: 'watches.panel' },
  structure: { icon: ListTree, label: 'structure.panel' },
  terminal: { icon: TerminalIcon, label: 'terminal.panel', shortcut: 'toggleTerminal' },
};

export const ZONE_ICONS: Record<Zone, LucideIcon> = {
  left: PanelLeft,
  right: PanelRight,
  bottom: PanelBottom,
  footer: ArrowDownToLine,
};

/** Menu d'un onglet de panneau : l'ancrer ailleurs, le fermer, replier sa zone. */
export function panelMenu(t: Translate, panel: ToolPanel): MenuItem[] {
  const { docking, move, hide, collapse, resetLayout } = useLayout.getState();
  const { zone, group } = locate(docking, panel);
  const Beside = horizontal(zone) ? Columns2 : Rows2;
  return [
    `#${t(PANEL_INFO[panel].label)}`,
    ...ZONES.map((z) => {
      const Icon = ZONE_ICONS[z];
      return {
        label: t(`app.layout.dock.${z}`),
        icon: z === zone ? <Check size={14} /> : <Icon size={14} />,
        disabled: z === zone,
        onClick: () => move(panel, { zone: z }),
      };
    }),
    {
      label: t(horizontal(zone) ? 'app.layout.group.beside' : 'app.layout.group.below'),
      icon: <Beside size={14} />,
      disabled: group.panels.length < 2,
      onClick: () => move(panel, { group: group.id, split: 'after' }),
    },
    '-',
    { label: t('app.layout.close'), icon: <X size={14} />, onClick: () => hide(panel) },
    {
      label: t('app.layout.collapse'),
      icon: <ChevronsDownUp size={14} />,
      onClick: () => collapse(zone),
    },
    '-',
    { label: t('app.layout.reset'), icon: <RotateCcw size={14} />, onClick: resetLayout },
  ];
}

/**
 * Menu Affichage : un panneau par ligne (coché s'il est ouvert), disposition d'origine.
 * `ai` : fonctions IA activées (sinon pas d'assistant IA dans la liste).
 */
export function dockMenu(t: Translate, ai: boolean): MenuItem[] {
  const { docking, show, hide, resetLayout, drawers, drawer } = useLayout.getState();
  const panels = (Object.keys(PANEL_INFO) as ToolPanel[]).filter(
    (p) => (ai || p !== 'assistant') && (p !== 'terminal' || !isMobile()),
  );
  return [
    `#${t('app.layout.panels')}`,
    ...panels.map((panel) => {
      const { icon: Icon, label, shortcut } = PANEL_INFO[panel];
      const zone = zoneOf(docking, panel);
      const visible = drawers && isDrawerZone(zone) ? drawer === zone : zoneVisible(docking, zone);
      const open = !docking.hidden.includes(panel) && visible;
      return {
        label: t(label),
        icon: open ? <Check size={14} /> : <Icon size={14} />,
        shortcut: shortcut ? shortcutText(shortcut, t) : undefined,
        onClick: () => (open ? hide(panel) : show(panel)),
      };
    }),
    '-',
    { label: t('app.layout.reset'), icon: <RotateCcw size={14} />, onClick: resetLayout },
  ];
}

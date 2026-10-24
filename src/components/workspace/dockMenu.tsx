import {
  Check,
  ChevronsDownUp,
  Database,
  FileCode2,
  Gauge,
  History,
  Network,
  PanelBottom,
  PanelLeft,
  PanelRight,
  RotateCcw,
  Rows3,
  SquareTerminal,
  X,
  type LucideIcon,
} from 'lucide-react';
import { type MessageKey, type Translate } from '../../i18n';
import { zoneOf, zoneVisible, type ToolPanel, type Zone } from '../../lib/docking';
import { shortcutText, type ShortcutName } from '../../lib/shortcuts';
import { useLayout } from '../../store/layout';
import type { MenuItem } from '../Menu';

/** Icône, nom et raccourci de chaque panneau. */
export const PANEL_INFO: Record<
  ToolPanel,
  { icon: LucideIcon; label: MessageKey; shortcut?: ShortcutName }
> = {
  objects: { icon: Database, label: 'worksheets.views.objects', shortcut: 'toggleObjects' },
  worksheets: { icon: FileCode2, label: 'worksheets.views.worksheets' },
  diagrams: { icon: Network, label: 'worksheets.views.diagrams' },
  results: { icon: Rows3, label: 'workspace.results.tabs.results', shortcut: 'toggleResults' },
  console: {
    icon: SquareTerminal,
    label: 'workspace.results.tabs.console',
    shortcut: 'toggleConsole',
  },
  plan: { icon: Gauge, label: 'workspace.results.tabs.plan' },
  history: { icon: History, label: 'workspace.results.tabs.history' },
};

export const ZONE_ICONS: Record<Zone, LucideIcon> = {
  left: PanelLeft,
  right: PanelRight,
  bottom: PanelBottom,
};

/** Menu d'un onglet de panneau : l'ancrer ailleurs, le fermer, replier sa zone. */
export function panelMenu(t: Translate, panel: ToolPanel): MenuItem[] {
  const { docking, move, hide, collapse, resetLayout } = useLayout.getState();
  const zone = zoneOf(docking, panel);
  return [
    `#${t(PANEL_INFO[panel].label)}`,
    ...(['left', 'right', 'bottom'] as const).map((z) => {
      const Icon = ZONE_ICONS[z];
      return {
        label: t(`app.layout.dock.${z}`),
        icon: z === zone ? <Check size={14} /> : <Icon size={14} />,
        disabled: z === zone,
        onClick: () => move(panel, z),
      };
    }),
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

/** Menu Affichage : un panneau par ligne (coché s'il est ouvert), disposition d'origine. */
export function dockMenu(t: Translate): MenuItem[] {
  const { docking, show, hide, resetLayout } = useLayout.getState();
  return [
    `#${t('app.layout.panels')}`,
    ...(Object.keys(PANEL_INFO) as ToolPanel[]).map((panel) => {
      const { icon: Icon, label, shortcut } = PANEL_INFO[panel];
      const open = !docking.hidden.includes(panel) && zoneVisible(docking, zoneOf(docking, panel));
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

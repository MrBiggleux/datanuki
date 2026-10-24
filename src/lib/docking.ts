/**
 * Ancrage des panneaux, comme les fenêtres d'outils de Visual Studio : chaque panneau est
 * dans une zone (gauche, droite ou bas) ; plusieurs panneaux d'une zone forment un groupe
 * d'onglets. Un panneau se déplace d'une zone à l'autre (glisser son onglet, ou menu
 * « Ancrer »), se ferme, se rouvre ; une zone se replie sans perdre ses panneaux.
 * Opérations immuables, testées (`docking.test.ts`). Repris de Makeneko.
 */

export const TOOL_PANELS = [
  'objects',
  'worksheets',
  'diagrams',
  'results',
  'console',
  'plan',
  'history',
] as const;
export type ToolPanel = (typeof TOOL_PANELS)[number];

export const ZONES = ['left', 'right', 'bottom'] as const;
export type Zone = (typeof ZONES)[number];

export interface Docking {
  /** Panneaux de chaque zone, dans l'ordre des onglets. */
  zones: Record<Zone, ToolPanel[]>;
  /** Onglet affiché de chaque zone. */
  active: Record<Zone, ToolPanel | null>;
  /** Panneaux fermés (rouverts par le menu Affichage ou leur raccourci). */
  hidden: ToolPanel[];
  /** Zones repliées : leurs panneaux restent en place, la zone est masquée. */
  collapsed: Zone[];
}

/** Disposition d'origine : la base à gauche, les résultats sous l'éditeur, la droite libre. */
export const DEFAULT_DOCKING: Docking = {
  zones: {
    left: ['objects', 'worksheets', 'diagrams'],
    right: [],
    bottom: ['results', 'console', 'plan', 'history'],
  },
  active: { left: 'objects', right: null, bottom: 'results' },
  hidden: [],
  collapsed: [],
};

/**
 * Panneaux propres aux requêtes de la feuille affichée : sans objet pour un diagramme (la
 * zone qui n'a qu'eux s'efface, le diagramme prend la place).
 */
export const SQL_PANELS: readonly ToolPanel[] = ['results', 'console', 'plan', 'history'];

export function zoneOf(docking: Docking, panel: ToolPanel): Zone {
  return ZONES.find((zone) => docking.zones[zone].includes(panel)) ?? 'bottom';
}

/** Panneau disponible dans l'espace de travail (voir `SQL_PANELS`) ; par défaut, tous. */
export type Available = (panel: ToolPanel) => boolean;
const always: Available = () => true;

/** Panneaux ouverts (et disponibles) d'une zone, dans l'ordre. */
export const openPanels = (docking: Docking, zone: Zone, available = always) =>
  docking.zones[zone].filter((p) => !docking.hidden.includes(p) && available(p));

/** Onglet affiché d'une zone : celui choisi s'il est ouvert, sinon le premier ouvert. */
export function activePanel(docking: Docking, zone: Zone, available = always): ToolPanel | null {
  const open = openPanels(docking, zone, available);
  const chosen = docking.active[zone];
  return chosen && open.includes(chosen) ? chosen : (open[0] ?? null);
}

/** Zone visible : au moins un panneau ouvert, et pas repliée. */
export const zoneVisible = (docking: Docking, zone: Zone, available = always) =>
  !docking.collapsed.includes(zone) && openPanels(docking, zone, available).length > 0;

/** Panneau à l'écran : ouvert, onglet affiché de sa zone visible. */
export function panelShown(docking: Docking, panel: ToolPanel) {
  const zone = zoneOf(docking, panel);
  return zoneVisible(docking, zone) && activePanel(docking, zone) === panel;
}

/** Affiche un panneau : rouvert, sa zone dépliée, son onglet au premier plan. */
export function showPanel(docking: Docking, panel: ToolPanel): Docking {
  const zone = zoneOf(docking, panel);
  return {
    ...docking,
    hidden: docking.hidden.filter((p) => p !== panel),
    collapsed: docking.collapsed.filter((z) => z !== zone),
    active: { ...docking.active, [zone]: panel },
  };
}

/** Ferme un panneau (son onglet disparaît de la zone). */
export function hidePanel(docking: Docking, panel: ToolPanel): Docking {
  return docking.hidden.includes(panel)
    ? docking
    : { ...docking, hidden: [...docking.hidden, panel] };
}

/** Replie ou déplie une zone. */
export function setCollapsed(docking: Docking, zone: Zone, collapsed: boolean): Docking {
  const others = docking.collapsed.filter((z) => z !== zone);
  return { ...docking, collapsed: collapsed ? [...others, zone] : others };
}

/**
 * Raccourci d'un panneau (Ctrl+Alt+L, Ctrl+Alt+R…) : l'affiche s'il n'est pas à l'écran,
 * sinon replie sa zone.
 */
export function togglePanel(docking: Docking, panel: ToolPanel): Docking {
  return panelShown(docking, panel)
    ? setCollapsed(docking, zoneOf(docking, panel), true)
    : showPanel(docking, panel);
}

/**
 * Déplace un panneau dans une zone, à la position `index` de ses onglets (à la fin par
 * défaut) : il y devient l'onglet affiché, la zone se déplie.
 */
export function movePanel(docking: Docking, panel: ToolPanel, zone: Zone, index?: number): Docking {
  const from = zoneOf(docking, panel);
  const zones = { ...docking.zones };
  const before = zones[zone].indexOf(panel);
  zones[from] = zones[from].filter((p) => p !== panel);
  const target = [...zones[zone]];
  // Dans la même zone, l'indice visé compte encore le panneau déplacé.
  let at = index ?? target.length;
  if (from === zone && before >= 0 && before < at) at -= 1;
  target.splice(Math.max(0, Math.min(at, target.length)), 0, panel);
  zones[zone] = target;
  const active = { ...docking.active, [zone]: panel };
  if (from !== zone && active[from] === panel) active[from] = null;
  return showPanel({ ...docking, zones, active }, panel);
}

/** Disposition lue (version précédente, panneaux ajoutés depuis) : chaque panneau une fois. */
export function normalizeDocking(saved: Partial<Docking> | undefined): Docking {
  const zones: Record<Zone, ToolPanel[]> = { left: [], right: [], bottom: [] };
  const seen = new Set<ToolPanel>();
  for (const zone of ZONES) {
    for (const panel of saved?.zones?.[zone] ?? []) {
      if ((TOOL_PANELS as readonly string[]).includes(panel) && !seen.has(panel)) {
        zones[zone].push(panel);
        seen.add(panel);
      }
    }
  }
  // Panneaux inconnus de la disposition enregistrée : à leur place d'origine.
  for (const panel of TOOL_PANELS) {
    if (!seen.has(panel)) zones[zoneOf(DEFAULT_DOCKING, panel)].push(panel);
  }
  const valid = <T extends string>(list: unknown, allowed: readonly T[]) =>
    Array.isArray(list) ? (list.filter((x) => allowed.includes(x)) as T[]) : [];
  return {
    zones,
    active: { ...DEFAULT_DOCKING.active, ...(saved?.active ?? {}) },
    hidden: valid(saved?.hidden, TOOL_PANELS),
    collapsed: valid(saved?.collapsed, ZONES),
  };
}

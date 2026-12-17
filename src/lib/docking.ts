/**
 * Ancrage des panneaux, comme les fenêtres d'outils de Visual Studio. Quatre zones : à
 * gauche et à droite (au-dessus de « tout en bas »), en bas (sous l'éditeur) et tout en bas
 * (sur toute la largeur de l'espace de travail). Une zone contient un ou plusieurs **groupes**
 * d'onglets : superposés sur les côtés, côte à côte en bas. Un panneau se déplace d'un groupe
 * à l'autre (glisser son onglet, ou menu « Ancrer »), ouvre un nouveau groupe à côté d'un
 * autre, se ferme, se rouvre à sa place ; une zone se replie sans perdre ses panneaux.
 * Opérations immuables, testées (`docking.test.ts`). Repris de Makeneko (corriger ensemble).
 */

export const TOOL_PANELS = [
  'objects',
  'worksheets',
  'snippets',
  'diagrams',
  'results',
  'console',
  'plan',
  'history',
  'assistant',
  'parameters',
  'listener',
  'tests',
  'watches',
  'structure',
  'terminal',
] as const;
export type ToolPanel = (typeof TOOL_PANELS)[number];

export const ZONES = ['left', 'right', 'bottom', 'footer'] as const;
export type Zone = (typeof ZONES)[number];

/** Zone dont les groupes sont côte à côte (sinon superposés). */
export const horizontal = (zone: Zone) => zone === 'bottom' || zone === 'footer';

/** Groupe d'onglets. */
export interface DockGroup {
  id: string;
  /** Panneaux, dans l'ordre des onglets (fermés compris : ils se rouvrent ici). */
  panels: ToolPanel[];
  /** Onglet affiché. */
  active: ToolPanel | null;
  /** Part de la zone (relative aux autres groupes). */
  weight: number;
}

export interface Docking {
  zones: Record<Zone, DockGroup[]>;
  /** Panneaux fermés (rouverts par le menu Affichage ou leur raccourci). */
  hidden: ToolPanel[];
  /** Zones repliées : leurs panneaux restent en place, la zone est masquée. */
  collapsed: Zone[];
}

const group = (id: string, panels: ToolPanel[], weight = 1): DockGroup => ({
  id,
  panels,
  active: panels[0] ?? null,
  weight,
});

/**
 * Disposition d'origine : la base à gauche, les résultats sous l'éditeur, à droite
 * l'assistant IA, fermé tant qu'aucune réponse n'est demandée, les paramètres et l'écouteur
 * de notifications (fermés) ; les tests utPLSQL et le terminal sous l'éditeur (fermés).
 */
export const DEFAULT_DOCKING: Docking = {
  zones: {
    left: [group('left', ['objects', 'worksheets', 'snippets', 'diagrams'])],
    right: [group('right', ['structure', 'assistant', 'parameters', 'listener', 'watches'])],
    bottom: [group('bottom', ['results', 'console', 'plan', 'history', 'tests', 'terminal'])],
    footer: [],
  },
  hidden: ['structure', 'assistant', 'parameters', 'listener', 'tests', 'watches', 'terminal'],
  collapsed: [],
};

/**
 * Panneaux propres aux requêtes de la feuille affichée : sans objet pour un diagramme (le
 * groupe, ou la zone, qui n'a qu'eux s'efface, le diagramme prend la place).
 */
export const SQL_PANELS: readonly ToolPanel[] = [
  'structure',
  'results',
  'console',
  'plan',
  'history',
  'assistant',
  'parameters',
];

/** Panneau disponible dans l'espace de travail (voir `SQL_PANELS`) ; par défaut, tous. */
export type Available = (panel: ToolPanel) => boolean;
const always: Available = () => true;

let counter = 0;
const newId = () => `g${Date.now().toString(36)}${(counter++).toString(36)}`;

/** Zone et groupe d'un panneau. */
export function locate(docking: Docking, panel: ToolPanel): { zone: Zone; group: DockGroup } {
  for (const zone of ZONES)
    for (const g of docking.zones[zone]) if (g.panels.includes(panel)) return { zone, group: g };
  return { zone: 'bottom', group: docking.zones.bottom[0] ?? group('bottom', []) };
}

export const zoneOf = (docking: Docking, panel: ToolPanel) => locate(docking, panel).zone;

/** Panneaux ouverts (et disponibles) d'un groupe, dans l'ordre. */
export const groupPanels = (docking: Docking, g: DockGroup, available = always) =>
  g.panels.filter((p) => !docking.hidden.includes(p) && available(p));

/** Onglet affiché d'un groupe : celui choisi s'il est ouvert, sinon le premier ouvert. */
export function groupActive(docking: Docking, g: DockGroup, available = always): ToolPanel | null {
  const open = groupPanels(docking, g, available);
  return g.active && open.includes(g.active) ? g.active : (open[0] ?? null);
}

/** Groupes d'une zone qui ont un panneau ouvert. */
export const visibleGroups = (docking: Docking, zone: Zone, available = always) =>
  docking.zones[zone].filter((g) => groupPanels(docking, g, available).length > 0);

/** Panneaux ouverts d'une zone, tous groupes confondus. */
export const openPanels = (docking: Docking, zone: Zone, available = always) =>
  docking.zones[zone].flatMap((g) => groupPanels(docking, g, available));

/** Onglet affiché du groupe d'un panneau. */
export const frontPanel = (docking: Docking, panel: ToolPanel, available = always) =>
  groupActive(docking, locate(docking, panel).group, available);

/** Zone visible : au moins un panneau ouvert, et pas repliée. */
export const zoneVisible = (docking: Docking, zone: Zone, available = always) =>
  !docking.collapsed.includes(zone) && openPanels(docking, zone, available).length > 0;

/** Panneau à l'écran : ouvert, onglet affiché de son groupe, zone visible. */
export function panelShown(docking: Docking, panel: ToolPanel) {
  const { zone } = locate(docking, panel);
  return zoneVisible(docking, zone) && frontPanel(docking, panel) === panel;
}

/** Copie des zones où `f` remplace un groupe (par son identifiant). */
function mapGroup(docking: Docking, id: string, f: (g: DockGroup) => DockGroup): Docking {
  const zones = { ...docking.zones };
  for (const zone of ZONES) zones[zone] = zones[zone].map((g) => (g.id === id ? f(g) : g));
  return { ...docking, zones };
}

/** Affiche un panneau : rouvert, sa zone dépliée, son onglet au premier plan. */
export function showPanel(docking: Docking, panel: ToolPanel): Docking {
  const { zone, group: g } = locate(docking, panel);
  return mapGroup(
    {
      ...docking,
      hidden: docking.hidden.filter((p) => p !== panel),
      collapsed: docking.collapsed.filter((z) => z !== zone),
    },
    g.id,
    (x) => ({ ...x, active: panel }),
  );
}

/** Ferme un panneau (son onglet disparaît de son groupe). */
export function hidePanel(docking: Docking, panel: ToolPanel): Docking {
  return docking.hidden.includes(panel)
    ? docking
    : { ...docking, hidden: [...docking.hidden, panel] };
}

/** Ferme les panneaux d'un groupe (ils se rouvriront dans ce groupe). */
export function hideGroup(docking: Docking, id: string): Docking {
  const g = ZONES.flatMap((z) => docking.zones[z]).find((x) => x.id === id);
  return g ? g.panels.reduce(hidePanel, docking) : docking;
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
 * Où déposer un panneau : dans une zone (premier groupe, ou nouveau groupe si elle est
 * vide), dans un groupe à la position `index` de ses onglets, ou dans un nouveau groupe
 * avant ou après un groupe (au-dessus / au-dessous sur les côtés, à gauche / à droite en bas).
 */
export type DockTarget =
  { zone: Zone } | { group: string; index?: number } | { group: string; split: 'before' | 'after' };

/** Déplace un panneau ; il devient l'onglet affiché de son groupe, la zone se déplie. */
export function movePanel(docking: Docking, panel: ToolPanel, target: DockTarget): Docking {
  const from = locate(docking, panel).group;
  // Nouveau groupe à côté de son propre groupe, dont il est le seul panneau : rien à faire.
  if ('split' in target && target.group === from.id && from.panels.length === 1)
    return showPanel(docking, panel);
  const before = 'index' in target && target.group === from.id ? from.panels.indexOf(panel) : -1;

  // Retiré de son groupe ; un groupe vidé disparaît (sauf s'il est la cible).
  const zones = {} as Record<Zone, DockGroup[]>;
  for (const zone of ZONES)
    zones[zone] = docking.zones[zone]
      .map((g) =>
        g.id === from.id
          ? {
              ...g,
              panels: g.panels.filter((p) => p !== panel),
              active: g.active === panel ? null : g.active,
            }
          : g,
      )
      .filter((g) => g.panels.length > 0 || g.id === ('group' in target ? target.group : ''));

  if ('zone' in target) {
    const list = zones[target.zone];
    const first = list.find((g) => g.panels.some((p) => !docking.hidden.includes(p))) ?? list[0];
    zones[target.zone] = first
      ? list.map((g) => (g === first ? { ...g, panels: [...g.panels, panel] } : g))
      : [group(newId(), [panel])];
  } else {
    for (const zone of ZONES) {
      const index = zones[zone].findIndex((g) => g.id === target.group);
      if (index < 0) continue;
      const g = zones[zone][index];
      const list = [...zones[zone]];
      if ('split' in target) {
        const half = g.weight / 2;
        list[index] = { ...g, weight: half };
        list.splice(
          target.split === 'before' ? index : index + 1,
          0,
          group(newId(), [panel], half),
        );
      } else {
        const panels = [...g.panels];
        // Dans le même groupe, l'indice visé compte encore le panneau déplacé.
        let at = target.index ?? panels.length;
        if (before >= 0 && before < at) at -= 1;
        panels.splice(Math.max(0, Math.min(at, panels.length)), 0, panel);
        list[index] = { ...g, panels };
      }
      zones[zone] = list.filter((x) => x.panels.length > 0);
      break;
    }
  }
  for (const zone of ZONES) zones[zone] = balanced(zones[zone]);
  return showPanel({ ...docking, zones }, panel);
}

/**
 * Parts des groupes ramenées à une moyenne de 1 : un groupe retiré rend sa place aux autres
 * (à proportion de leur part) et les parts ne fondent pas au fil des groupes ouverts à côté.
 */
export function balanced(groups: DockGroup[]): DockGroup[] {
  const total = groups.reduce((sum, g) => sum + g.weight, 0);
  if (!groups.length || total <= 0) return groups;
  const scale = groups.length / total;
  return Math.abs(scale - 1) < 1e-9
    ? groups
    : groups.map((g) => ({ ...g, weight: g.weight * scale }));
}

/**
 * Part d'un groupe dans sa zone, pour `flex-grow` : des `flex-grow` dont la somme est
 * inférieure à 1 ne distribuent qu'une partie de la place (le reste resterait vide) ; les
 * parts des groupes affichés, normalisées, se partagent toute la zone.
 */
export function groupShare(groups: DockGroup[], g: DockGroup): number {
  const total = groups.reduce((sum, x) => sum + x.weight, 0);
  return total > 0 ? g.weight / total : 1 / Math.max(1, groups.length);
}

/** Parts des groupes d'une zone (poignées entre les groupes), par identifiant de groupe. */
export function resizeGroups(docking: Docking, sizes: Record<string, number>): Docking {
  const zones = { ...docking.zones };
  for (const zone of ZONES)
    zones[zone] = zones[zone].map((g) =>
      g.id in sizes ? { ...g, weight: Math.max(0.05, sizes[g.id]) } : g,
    );
  return { ...docking, zones };
}

const isPanel = (p: unknown): p is ToolPanel =>
  typeof p === 'string' && (TOOL_PANELS as readonly string[]).includes(p);

/**
 * Disposition lue : versions précédentes (une liste de panneaux par zone), panneaux ajoutés
 * depuis ; chaque panneau une fois.
 */
export function normalizeDocking(saved: unknown): Docking {
  if (!saved) return DEFAULT_DOCKING;
  const raw = saved as {
    zones?: Record<string, unknown>;
    active?: Record<string, unknown>;
    hidden?: unknown;
    collapsed?: unknown;
  };
  const zones: Record<Zone, DockGroup[]> = { left: [], right: [], bottom: [], footer: [] };
  const seen = new Set<ToolPanel>();
  const take = (list: unknown) =>
    (Array.isArray(list) ? list : []).filter((p): p is ToolPanel => {
      if (!isPanel(p) || seen.has(p)) return false;
      seen.add(p);
      return true;
    });
  for (const zone of ZONES) {
    const value = raw.zones?.[zone];
    if (!Array.isArray(value)) continue;
    if (value.every((x) => typeof x === 'string')) {
      // Version précédente : un groupe par zone.
      const panels = take(value);
      if (panels.length) {
        const g = group(zone, panels);
        const active = raw.active?.[zone];
        zones[zone].push(isPanel(active) && panels.includes(active) ? { ...g, active } : g);
      }
    } else {
      for (const item of value as Partial<DockGroup>[]) {
        const panels = take(item?.panels);
        if (!panels.length) continue;
        zones[zone].push({
          id: typeof item.id === 'string' && item.id ? item.id : newId(),
          panels,
          active: isPanel(item.active) && panels.includes(item.active) ? item.active : panels[0],
          weight: typeof item.weight === 'number' && item.weight > 0 ? item.weight : 1,
        });
      }
    }
  }
  // Panneaux inconnus de la disposition enregistrée : à leur place d'origine (fermés s'ils
  // le sont d'origine, comme l'assistant IA).
  const added: ToolPanel[] = [];
  for (const panel of TOOL_PANELS) {
    if (seen.has(panel)) continue;
    const home = locate(DEFAULT_DOCKING, panel);
    const existing = zones[home.zone].find((g) => g.id === home.group.id) ?? zones[home.zone][0];
    if (existing) existing.panels.push(panel);
    else zones[home.zone].push(group(home.group.id, [panel]));
    if (DEFAULT_DOCKING.hidden.includes(panel)) added.push(panel);
  }
  const valid = <T extends string>(list: unknown, allowed: readonly T[]) =>
    Array.isArray(list) ? (list.filter((x) => allowed.includes(x)) as T[]) : [];
  for (const zone of ZONES) zones[zone] = balanced(zones[zone]);
  return {
    zones,
    hidden: [...valid(raw.hidden, TOOL_PANELS), ...added],
    collapsed: valid(raw.collapsed, ZONES),
  };
}

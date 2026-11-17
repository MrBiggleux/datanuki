// Groupes d'onglets (façon navigateur) : un nom, une couleur, repliables. Les onglets d'un
// groupe restent côte à côte dans la barre ; un groupe sans onglet disparaît. Module sans
// état, testé (`tabGroups.test.ts`).

export interface TabGroup {
  id: string;
  name: string;
  /** Couleur des connexions (`CONNECTION_COLORS`). */
  color: string;
  /** Replié : ses onglets sont cachés (sauf celui affiché). */
  collapsed?: boolean;
}

interface GroupedTab {
  id: string;
  group?: string;
}

/** Élément de la barre : en-tête d'un groupe, ou onglet (avec son groupe éventuel). */
export type StripItem<T extends GroupedTab> =
  | { kind: 'group'; group: TabGroup; count: number }
  | { kind: 'tab'; tab: T; group: TabGroup | null };

/**
 * Éléments de la barre dans l'ordre : chaque groupe à la place de son premier onglet, suivi
 * de ses onglets (ceux d'un groupe replié cachés, sauf l'onglet `activeId`).
 */
export function stripItems<T extends GroupedTab>(
  tabs: readonly T[],
  groups: readonly TabGroup[],
  activeId: string | null,
): StripItem<T>[] {
  const byId = new Map(groups.map((g) => [g.id, g]));
  const items: StripItem<T>[] = [];
  const placed = new Set<string>();
  for (const tab of tabs) {
    const group = tab.group ? byId.get(tab.group) : undefined;
    if (!group) {
      items.push({ kind: 'tab', tab, group: null });
      continue;
    }
    if (placed.has(group.id)) continue;
    placed.add(group.id);
    const members = tabs.filter((t) => t.group === group.id);
    items.push({ kind: 'group', group, count: members.length });
    for (const member of members)
      if (!group.collapsed || member.id === activeId)
        items.push({ kind: 'tab', tab: member, group });
  }
  return items;
}

/** Onglets rangés pour que ceux de chaque groupe se suivent (à la place du premier). */
export function contiguous<T extends GroupedTab>(tabs: readonly T[]): T[] {
  const out: T[] = [];
  const done = new Set<string>();
  for (const tab of tabs) {
    if (!tab.group) {
      out.push(tab);
      continue;
    }
    if (done.has(tab.group)) continue;
    done.add(tab.group);
    out.push(...tabs.filter((t) => t.group === tab.group));
  }
  return out;
}

/** Groupes qui ont encore des onglets. */
export const liveGroups = (groups: readonly TabGroup[], tabs: readonly GroupedTab[]) =>
  groups.filter((g) => tabs.some((t) => t.group === g.id));

/** Couleur d'un nouveau groupe : la première pas encore prise, sinon à la suite. */
export function nextColor(groups: readonly TabGroup[], colors: readonly string[]): string {
  const free = colors.find((c) => !groups.some((g) => g.color === c));
  return free ?? colors[groups.length % colors.length];
}

/**
 * Onglet voisin pour la molette : suivant (`step` 1) ou précédent parmi les onglets visibles
 * (`visible`, dans l'ordre de la barre), sans boucler.
 */
export function neighbour(visible: readonly string[], activeId: string | null, step: 1 | -1) {
  if (!visible.length) return null;
  const at = activeId ? visible.indexOf(activeId) : -1;
  if (at < 0) return step > 0 ? visible[0] : visible[visible.length - 1];
  return visible[Math.min(visible.length - 1, Math.max(0, at + step))];
}

// Résultat groupé en sections, sur une ou plusieurs colonnes (niveaux imbriqués, comme la
// zone de regroupement des grilles de DevExpress) : lignes de chaque groupe rassemblées
// (groupes dans l'ordre de leur première ligne, donc selon le tri en cours), groupes repliés
// retirés (avec leurs sous-groupes), et liste affichée qui intercale le bandeau de chaque
// groupe. Rien n'est demandé à la base. Module sans état, testé (gridGroups.test.ts).

import type { CellValue, Row } from './types';

export interface GridGroup {
  /** Clé du groupe : valeurs de ses niveaux en texte (`\u0000` pour NULL), séparées. */
  key: string;
  /** Niveau (0 : premier regroupement). */
  level: number;
  /** Colonne de ce niveau. */
  column: number;
  value: CellValue;
  count: number;
  /** Lignes du groupe (sous-groupes compris), dans l'ordre affiché : sous-totaux. */
  rows: number[];
  collapsed: boolean;
}

/** Élément de la liste affichée : bandeau d'un groupe, ou ligne (index dans `order`). */
export type GridItem = { kind: 'group'; group: GridGroup } | { kind: 'row'; visual: number };

export const groupKey = (value: CellValue) => (value === null ? '\u0000' : String(value));

const SEPARATOR = '\u0001';

/**
 * Regroupe `order` (lignes dans l'ordre affiché) sur les colonnes `columns`, niveau par
 * niveau. Renvoie l'ordre des lignes visibles (groupes contigus, groupes repliés retirés),
 * tous les groupes, et la liste à afficher.
 */
export function groupRows(
  rows: Row[],
  order: number[],
  columns: number[],
  collapsed: ReadonlySet<string>,
): { order: number[]; groups: GridGroup[]; items: GridItem[] } {
  const visible: number[] = [];
  const items: GridItem[] = [];
  const groups: GridGroup[] = [];
  const split = (members: number[], level: number, parent: string, hidden: boolean) => {
    const column = columns[level];
    const byKey = new Map<string, GridGroup>();
    for (const index of members) {
      const value = rows[index][column] ?? null;
      const key = `${parent}${groupKey(value)}`;
      let group = byKey.get(key);
      if (!group) {
        group = { key, level, column, value, count: 0, rows: [], collapsed: collapsed.has(key) };
        byKey.set(key, group);
      }
      group.count++;
      group.rows.push(index);
    }
    for (const group of byKey.values()) {
      groups.push(group);
      if (hidden) {
        // Sous-groupes d'un groupe replié : connus (repli de tous), jamais affichés.
        if (level + 1 < columns.length) split(group.rows, level + 1, group.key + SEPARATOR, true);
        continue;
      }
      items.push({ kind: 'group', group });
      if (level + 1 < columns.length)
        split(group.rows, level + 1, group.key + SEPARATOR, group.collapsed);
      else if (!group.collapsed)
        for (const index of group.rows) {
          items.push({ kind: 'row', visual: visible.length });
          visible.push(index);
        }
    }
  };
  if (columns.length) split(order, 0, '', false);
  else
    for (const index of order) {
      items.push({ kind: 'row', visual: visible.length });
      visible.push(index);
    }
  return { order: visible, groups, items };
}

/** Position dans la liste affichée de la ligne `visual` (index dans l'ordre visible). */
export function itemIndexOf(items: GridItem[], visual: number): number {
  return items.findIndex((item) => item.kind === 'row' && item.visual === visual);
}

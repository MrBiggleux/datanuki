// Largeurs et ordre des colonnes d'une grille, retenus par requête (issue #8) : la même requête
// (aux blancs près) ou la même table retrouve sa disposition. Module sans état, testé
// (gridLayout.test.ts) ; gardé sur le poste par `store/gridLayouts.ts`.

import type { ColumnMeta } from './types';

/** Disposition choisie par l'utilisateur ; seul ce qu'il a changé y figure. */
export interface GridLayout {
  /** Largeur (px) par colonne. */
  widths?: Record<string, number>;
  /** Colonnes dans l'ordre affiché. */
  order?: string[];
}

/** Nom de chaque colonne, rendu unique (« id », « id#2 ») : une requête peut répéter un nom. */
export function columnKeys(columns: Pick<ColumnMeta, 'name'>[]): string[] {
  const seen = new Map<string, number>();
  return columns.map(({ name }) => {
    const n = (seen.get(name) ?? 0) + 1;
    seen.set(name, n);
    return n === 1 ? name : `${name}#${n}`;
  });
}

/**
 * Colonnes (indices) dans l'ordre affiché. Une colonne absente de l'ordre retenu (ajoutée à la
 * table depuis) se place après sa voisine de gauche ; une colonne disparue est ignorée.
 */
export function displayOrder(keys: string[], wanted: string[] | undefined): number[] {
  const natural = keys.map((_, i) => i);
  if (!wanted?.length) return natural;
  const at = new Map(keys.map((k, i) => [k, i]));
  const order = [...new Set(wanted)].flatMap((k) => at.get(k) ?? []);
  const known = new Set(order);
  for (const i of natural) {
    if (known.has(i)) continue;
    order.splice(i === 0 ? 0 : order.indexOf(i - 1) + 1, 0, i);
    known.add(i);
  }
  return order;
}

/** Déplace l'élément de la position `from` juste avant la position `before` (fin : longueur). */
export function moveTo(order: readonly number[], from: number, before: number): number[] {
  const next = [...order];
  const [moved] = next.splice(from, 1);
  next.splice(before > from ? before - 1 : before, 0, moved);
  return next;
}

/** Disposition avec un nouvel ordre ; l'ordre de la requête n'est pas retenu. */
export function withOrder(layout: GridLayout, keys: string[], order: number[]): GridLayout {
  const { order: _old, ...rest } = layout;
  return order.every((c, i) => c === i) ? rest : { ...rest, order: order.map((i) => keys[i]) };
}

export const withWidth = (layout: GridLayout, key: string, width: number): GridLayout => ({
  ...layout,
  widths: { ...layout.widths, [key]: Math.round(width) },
});

export const isEmptyLayout = (layout: GridLayout | undefined) =>
  !layout?.order?.length && !Object.keys(layout?.widths ?? {}).length;

/** Empreinte courte d'un texte (cyrb53) : la requête elle-même n'est pas écrite. */
export function digest(text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** Clé d'une requête : blancs et point-virgule final sans importance. */
export const queryKey = (sql: string) =>
  `q:${digest(
    sql
      .replace(/\s+/g, ' ')
      .replace(/[\s;]+$/, '')
      .trim(),
  )}`;

/** Clé d'une feuille « Données » : sa table, quels que soient ses filtres et son tri. */
export const tableKey = (schema: string, name: string) => `t:${digest(`${schema}.${name}`)}`;

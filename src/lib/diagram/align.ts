// Alignement des tables sélectionnées d'un diagramme : bords ou centres alignés sur ceux de la
// sélection, ou espaces égaux entre les tables (répartition).

export type Alignment =
  'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom' | 'distribute-x' | 'distribute-y';

export const ALIGNMENTS: Alignment[] = [
  'left',
  'center',
  'right',
  'top',
  'middle',
  'bottom',
  'distribute-x',
  'distribute-y',
];

export interface AlignBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Alignements possibles pour `count` tables : deux au moins, trois pour répartir. */
export const canAlign = (alignment: Alignment, count: number) =>
  count >= (alignment.startsWith('distribute') ? 3 : 2);

/** Nouvelles positions (arrondies) des tables, par identifiant. */
export function align(
  boxes: AlignBox[],
  alignment: Alignment,
): Record<string, { x: number; y: number }> {
  const out: Record<string, { x: number; y: number }> = {};
  if (!canAlign(alignment, boxes.length)) return out;
  const set = (b: AlignBox, x: number, y: number) =>
    (out[b.id] = { x: Math.round(x), y: Math.round(y) });
  const left = Math.min(...boxes.map((b) => b.x));
  const right = Math.max(...boxes.map((b) => b.x + b.width));
  const top = Math.min(...boxes.map((b) => b.y));
  const bottom = Math.max(...boxes.map((b) => b.y + b.height));
  switch (alignment) {
    case 'left':
      boxes.forEach((b) => set(b, left, b.y));
      break;
    case 'right':
      boxes.forEach((b) => set(b, right - b.width, b.y));
      break;
    case 'center':
      boxes.forEach((b) => set(b, (left + right) / 2 - b.width / 2, b.y));
      break;
    case 'top':
      boxes.forEach((b) => set(b, b.x, top));
      break;
    case 'bottom':
      boxes.forEach((b) => set(b, b.x, bottom - b.height));
      break;
    case 'middle':
      boxes.forEach((b) => set(b, b.x, (top + bottom) / 2 - b.height / 2));
      break;
    case 'distribute-x':
    case 'distribute-y': {
      // Dans l'ordre, le même espace entre deux tables voisines : la première reste en place,
      // la sélection garde son étendue.
      const horizontal = alignment === 'distribute-x';
      const start = (b: AlignBox) => (horizontal ? b.x : b.y);
      const size = (b: AlignBox) => (horizontal ? b.width : b.height);
      const sorted = [...boxes].sort((a, b) => start(a) - start(b));
      const total = sorted.reduce((sum, b) => sum + size(b), 0);
      const span = Math.max(...sorted.map((b) => start(b) + size(b))) - start(sorted[0]);
      const gap = (span - total) / (sorted.length - 1);
      let position = start(sorted[0]);
      for (const b of sorted) {
        if (horizontal) set(b, position, b.y);
        else set(b, b.x, position);
        position += size(b) + gap;
      }
      break;
    }
  }
  return out;
}

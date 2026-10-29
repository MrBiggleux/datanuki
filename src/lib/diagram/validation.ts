// Écarts d'un diagramme créé depuis un EDMX avec la base : la liste du panneau de validation
// (dans l'ordre de lecture du diagramme), et la vue qui centre une table.

import { NODE_WIDTH } from './layout';

/** Écart d'une table : absente de la base, colonnes absentes, ou colonnes de plus (info). */
export interface ValidationIssue {
  /** Table (« schéma.nom »). */
  key: string;
  kind: 'table-missing' | 'columns-missing' | 'columns-added';
  columns: string[];
}

/** État d'une table du diagramme comparée à l'EDMX (`DiagramView`). */
export interface ComparedTable {
  status: 'pending' | 'ok' | 'missing' | 'error';
  rows: { name: string; state?: 'missing' | 'added' }[];
}

/**
 * Écarts des tables du modèle, de haut en bas puis de gauche à droite sur le diagramme ;
 * les colonnes de la base absentes de l'EDMX (simple information) en dernier.
 */
export function validationIssues(
  tables: Map<string, ComparedTable>,
  inModel: (key: string) => boolean,
  positions: Map<string, { x: number; y: number }>,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const infos: ValidationIssue[] = [];
  const order = [...tables.keys()].filter(inModel).sort((a, b) => {
    const pa = positions.get(a) ?? { x: 0, y: 0 };
    const pb = positions.get(b) ?? { x: 0, y: 0 };
    return pa.y - pb.y || pa.x - pb.x || a.localeCompare(b);
  });
  for (const key of order) {
    const table = tables.get(key)!;
    if (table.status === 'missing') {
      issues.push({ key, kind: 'table-missing', columns: [] });
      continue;
    }
    if (table.status !== 'ok') continue;
    const missing = table.rows.filter((r) => r.state === 'missing').map((r) => r.name);
    const added = table.rows.filter((r) => r.state === 'added').map((r) => r.name);
    if (missing.length) issues.push({ key, kind: 'columns-missing', columns: missing });
    if (added.length) infos.push({ key, kind: 'columns-added', columns: added });
  }
  return [...issues, ...infos];
}

export interface View {
  x: number;
  y: number;
  zoom: number;
}

/**
 * Vue qui centre une table (position, hauteur) dans le canevas ; un zoom trop faible pour
 * la lire est porté à 1.
 */
export function centeredView(
  view: View,
  node: { x: number; y: number; height: number },
  canvas: { width: number; height: number },
): View {
  const zoom = view.zoom < 0.8 ? 1 : view.zoom;
  // Table plus haute que le canevas : son en-tête reste visible.
  const middle = Math.min(node.height / 2, (canvas.height / zoom - 40) / 2);
  return {
    zoom,
    x: canvas.width / 2 - (node.x + NODE_WIDTH / 2) * zoom,
    y: canvas.height / 2 - (node.y + middle) * zoom,
  };
}

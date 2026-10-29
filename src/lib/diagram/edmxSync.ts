// Tables d'un diagramme reflétant un EDMX (ou l'un de ses diagrammes du concepteur) : les
// tables gardées restent où l'utilisateur les a mises, les nouvelles prennent leur position
// du concepteur (sinon disposées à droite), celles qui ont quitté le modèle sont retirées.

import type { DiagramNode } from '../types';
import { autoLayout, shownHeight } from './layout';

/** Table du modèle (voir `edmxDiagram`). */
export interface ModelTable {
  schema: string;
  name: string;
  kind: 'table' | 'view';
  columns: unknown[];
  position?: { x: number; y: number };
}

const key = (x: { schema: string; name: string }) => `${x.schema}.${x.name}`;

export function mergeEdmxNodes(
  existing: DiagramNode[],
  tables: ModelTable[],
  links: [string, string][],
): { nodes: DiagramNode[]; added: string[]; removed: string[] } {
  const before = new Map(existing.map((n) => [key(n), n]));
  const inModel = new Set(tables.map(key));
  const fresh = tables.filter((x) => !before.has(key(x)));
  // Tables sans position (EDMX sans concepteur, ajoutées hors de Visual Studio) : disposées
  // entre elles, à droite des autres.
  const placed = [
    ...existing.filter((n) => inModel.has(key(n))),
    ...fresh.flatMap((x) => (x.position ? [x.position] : [])),
  ];
  const right = Math.max(0, ...placed.map((p) => p.x + 320));
  const auto = autoLayout(
    fresh
      .filter((x) => !x.position)
      .map((x) => ({ id: key(x), height: shownHeight(x.columns.length) })),
    links,
  );
  const nodes = tables.map((x): DiagramNode => {
    const kept = before.get(key(x));
    if (kept) return { ...kept, kind: x.kind };
    return {
      schema: x.schema,
      name: x.name,
      kind: x.kind,
      ...(x.position ?? {
        x: (auto[key(x)]?.x ?? 0) + (placed.length ? right : 0),
        y: auto[key(x)]?.y ?? 0,
      }),
    };
  });
  return {
    nodes,
    added: fresh.map(key),
    removed: existing.filter((n) => !inModel.has(key(n))).map(key),
  };
}

/** Entrée de la liste des diagrammes : un diagramme seul, ou le groupe des diagrammes d'un EDMX. */
export type DiagramEntry<T> =
  { kind: 'diagram'; diagram: T } | { kind: 'group'; path: string; diagrams: T[] };

/**
 * Diagrammes regroupés par EDMX (à partir de deux diagrammes du même fichier), à la place du
 * premier d'entre eux dans la liste ; les autres restent seuls.
 */
export function diagramEntries<T extends { edmx?: string | null }>(list: T[]): DiagramEntry<T>[] {
  const count = new Map<string, number>();
  for (const d of list) if (d.edmx) count.set(d.edmx, (count.get(d.edmx) ?? 0) + 1);
  const groups = new Map<string, Extract<DiagramEntry<T>, { kind: 'group' }>>();
  const out: DiagramEntry<T>[] = [];
  for (const diagram of list) {
    const path = diagram.edmx;
    if (!path || (count.get(path) ?? 0) < 2) {
      out.push({ kind: 'diagram', diagram });
      continue;
    }
    const group = groups.get(path);
    if (group) group.diagrams.push(diagram);
    else {
      const created = { kind: 'group' as const, path, diagrams: [diagram] };
      groups.set(path, created);
      out.push(created);
    }
  }
  return out;
}

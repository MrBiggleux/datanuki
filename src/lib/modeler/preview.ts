// Aperçu du modèle obtenu : tables et colonnes avec ce qui leur arrive (créée, changée,
// supprimée), et relations entre elles, prêtes à dessiner.

import type { AppliedModel, ModelTable } from './apply';

export type PreviewStatus = 'same' | 'created' | 'changed' | 'dropped';

export interface PreviewColumn {
  name: string;
  type: string;
  primaryKey: boolean;
  foreignKey: boolean;
  required: boolean;
  status: PreviewStatus;
  /** Ancien nom ou ancien type, s'il change. */
  was?: string;
}

export interface PreviewNode {
  /** Nom en base, ou nom voulu d'une table créée : stable d'un aperçu à l'autre. */
  id: string;
  name: string;
  was?: string;
  comment: string;
  status: PreviewStatus;
  columns: PreviewColumn[];
}

export interface PreviewEdge {
  id: string;
  from: string;
  to: string;
  fromRow: number;
  toRow: number;
  status: PreviewStatus;
}

const idOf = (table: ModelTable) => table.original ?? `+${table.name}`;

function nodeOf(table: ModelTable, before: ModelTable | undefined, dropped: boolean): PreviewNode {
  const keys = new Set(table.foreignKeys.flatMap((k) => k.columns));
  const columns = table.columns.map((c): PreviewColumn => {
    const old = before?.columns.find((o) => o.name === c.original);
    const was =
      old && (old.name !== c.name ? old.name : old.type !== c.type ? old.type : undefined);
    const changed =
      !!old &&
      (was !== undefined ||
        old.nullable !== c.nullable ||
        old.defaultValue !== c.defaultValue ||
        old.primaryKey !== c.primaryKey ||
        old.comment !== c.comment);
    return {
      name: c.name,
      type: c.type,
      primaryKey: c.primaryKey,
      foreignKey: keys.has(c.name),
      required: !c.nullable,
      status: dropped
        ? 'dropped'
        : !before
          ? 'same'
          : !old
            ? 'created'
            : changed
              ? 'changed'
              : 'same',
      ...(was !== undefined ? { was } : {}),
    };
  });
  // Colonnes supprimées : montrées barrées, à la suite.
  for (const old of dropped ? [] : (before?.columns ?? []))
    if (!table.columns.some((c) => c.original === old.name))
      columns.push({
        name: old.name,
        type: old.type,
        primaryKey: old.primaryKey,
        foreignKey: false,
        required: !old.nullable,
        status: 'dropped',
      });
  const names = (list: { name: string; original?: string }[]) =>
    list.map((x) => `${x.original ?? '+'}${x.name}`).join('\n');
  const touched =
    !!before &&
    (before.name !== table.name ||
      before.comment !== table.comment ||
      columns.some((c) => c.status !== 'same') ||
      names(before.indexes) !== names(table.indexes) ||
      names(before.checks) !== names(table.checks) ||
      names(before.foreignKeys) !== names(table.foreignKeys));
  return {
    id: idOf(table),
    name: table.name,
    ...(before && before.name !== table.name ? { was: before.name } : {}),
    comment: table.comment,
    status: dropped ? 'dropped' : !before ? 'created' : touched ? 'changed' : 'same',
    columns,
  };
}

/** Tables et relations de l'aperçu ; `changedOnly` : celles qui changent et leurs voisines. */
export function preview(model: AppliedModel, changedOnly = false) {
  const { base, tables, dropped } = model;
  const nodes = [
    ...tables.map((t) =>
      nodeOf(
        t,
        base.find((b) => b.original === t.original && t.original !== undefined),
        false,
      ),
    ),
    ...dropped.map((t) => nodeOf(t, undefined, true)),
  ];
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const edges: PreviewEdge[] = [];
  const link = (table: ModelTable, all: ModelTable[], status?: PreviewStatus) => {
    for (const key of table.foreignKeys) {
      const target = all.find((t) => t.name === key.refTable && t.schema === key.refSchema);
      const from = byId.get(idOf(table));
      const to = target && byId.get(idOf(target));
      if (!from || !to) continue;
      const row = (node: PreviewNode, name: string | undefined) =>
        node.columns.findIndex((c) => c.name === name);
      edges.push({
        id: `${from.id}|${key.original ?? `+${key.name}`}`,
        from: from.id,
        to: to.id,
        fromRow: row(from, key.columns[0]),
        toRow: row(to, key.refColumns[0]),
        status: status ?? (key.original === undefined ? 'created' : 'same'),
      });
    }
  };
  for (const t of tables) link(t, tables);
  for (const t of dropped)
    link(
      base.find((b) => b.original === t.original)!,
      base,
      'dropped',
    );
  if (!changedOnly) return { nodes, edges };
  const shown = new Set(nodes.filter((n) => n.status !== 'same').map((n) => n.id));
  const near = new Set(shown);
  for (const e of edges)
    if (shown.has(e.from) || shown.has(e.to)) {
      near.add(e.from);
      near.add(e.to);
    }
  return {
    nodes: nodes.filter((n) => near.has(n.id)),
    edges: edges.filter((e) => near.has(e.from) && near.has(e.to)),
  };
}

// Script qui mène la base à la structure voulue (`apply.ts`). L'ordre compte entre les tables :
// renommages, clés étrangères retirées, tables supprimées, tables changées, tables créées, puis
// clés étrangères ajoutées, quand toutes leurs cibles existent.

import { dropTables } from '../ddl/drop';
import { byDependencies } from '../ddl/script';
import { alterTable, createStatements, type TableDraft } from '../ddl/table';
import { schemaIdent } from '../sql/ident';
import type { Relation } from '../types';
import { followed, rebuilds, type AppliedModel, type ModelTable } from './apply';

/** Table telle qu'elle est une fois les étapes précédentes passées. */
const settled = (table: ModelTable): ModelTable => ({
  ...table,
  original: table.name,
  columns: table.columns.map((c) => ({ ...c, original: c.name })),
  indexes: table.indexes.map((i) => ({ ...i, original: i.name })),
  checks: table.checks.map((c) => ({ ...c, original: c.name })),
  foreignKeys: table.foreignKeys.map((k) => ({ ...k, original: k.name })),
});

/** Table renommée : son nom en base est le nouveau, ses colonnes gardent le leur. */
const settledName = (table: ModelTable): ModelTable => ({ ...table, original: table.name });

const relationsOf = (table: ModelTable): Relation[] =>
  table.foreignKeys.map((k) => ({
    name: k.original ?? k.name,
    schema: table.schema,
    table: table.name,
    columns: k.columns,
    refSchema: k.refSchema,
    refTable: k.refTable,
    refColumns: k.refColumns,
  }));

export function modelScript(model: AppliedModel): string[] {
  const { provider, base, tables, dropped, sequences } = model;
  const embedded = provider === 'sqlite' || provider === 'duckdb';
  const out: string[] = [];
  const alter = (before: TableDraft, after: TableDraft) =>
    out.push(...alterTable(provider, before, after).statements);

  const kept = tables
    // Même objet que dans la structure lue : table inchangée.
    .filter((t) => t.original !== undefined && !base.includes(t))
    .map((after) => ({
      after,
      before: followed(
        base.find((b) => b.original === after.original)!,
        tables,
        base,
      ),
    }));
  const created = tables.filter((t) => t.original === undefined);

  // Clés étrangères retirées ; `rest` : celles qui restent en place.
  const states = kept.map(({ before, after }) => {
    const rest = before.foreignKeys.filter((k) =>
      after.foreignKeys.some((x) => x.original === k.original),
    );
    if (rest.length < before.foreignKeys.length) alter(before, { ...before, foreignKeys: rest });
    return { now: { ...before, foreignKeys: [] as ModelTable['foreignKeys'] }, after };
  });

  // Tables supprimées, telles qu'elles sont en base, avant les renommages : leur nom se libère.
  if (dropped.length) {
    const doomed = dropped.map((t) => base.find((b) => b.original === t.original)!);
    // SQLite et DuckDB : les tables qui en référencent d'autres partent d'abord.
    const order = embedded ? byDependencies(doomed).reverse() : doomed;
    out.push(...dropTables(provider, order, doomed.flatMap(relationsOf)));
  }

  // DuckDB ne modifie pas une table qui a des index : retirés, puis remis après.
  if (provider === 'duckdb')
    for (const state of states) {
      const { now, after } = state;
      if (!rebuilds(now, after) || now.indexes.every((i) => i.constraint)) continue;
      const constraints = now.indexes.filter((i) => i.constraint);
      alter(now, { ...now, indexes: constraints });
      state.now = { ...now, indexes: constraints };
      state.after = {
        ...after,
        indexes: after.indexes.map((i) => (i.constraint ? i : { ...i, original: undefined })),
      };
    }

  // Renommages : un nom encore pris attend que sa table l'ait quitté (`b` → `c`, puis `a` → `b`).
  let waiting = states.filter(({ now, after }) => now.name !== after.name);
  while (waiting.length) {
    const taken = new Set(states.map((s) => s.now.name.toLowerCase()));
    const free = waiting.filter(
      ({ now, after }) =>
        !taken.has(after.name.toLowerCase()) || now.name.toLowerCase() === after.name.toLowerCase(),
    );
    // Noms échangés entre tables : la base refusera, l'erreur le dira.
    for (const state of free.length ? free : waiting) {
      const next = { ...state.now, name: state.after.name };
      alter(state.now, next);
      state.now = settledName(next);
    }
    waiting = states.filter(({ now, after }) => now.name !== after.name);
  }

  for (const { now, after } of states)
    alter(now, {
      ...after,
      // SQLite écrit la clé d'une colonne ajoutée avec elle ; ailleurs, à la fin.
      foreignKeys: embedded ? after.foreignKeys.filter((k) => k.original === undefined) : [],
    });

  for (const s of sequences) {
    const table = created.find((t) => t.name === s.table);
    if (!table) continue;
    const prefix = table.schema === 'main' ? '' : `${schemaIdent(provider, table.schema)}.`;
    out.push(`CREATE SEQUENCE ${prefix}${s.name}`);
  }
  for (const table of embedded ? byDependencies(created) : created)
    out.push(...createStatements(provider, embedded ? table : { ...table, foreignKeys: [] }));

  if (!embedded)
    for (const table of [...kept.map((k) => k.after), ...created]) {
      const added = table.foreignKeys.filter((k) => k.original === undefined);
      if (added.length)
        alter({ ...settled(table), foreignKeys: [] }, { ...settled(table), foreignKeys: added });
    }
  return out;
}

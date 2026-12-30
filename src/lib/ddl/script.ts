// Script SQL de création des tables et vues d'un diagramme, dans le dialecte de la base :
// tables (colonnes, clé primaire, contraintes CHECK, index), puis clés étrangères, puis vues.

import type { ColumnInfo, Provider, TableDesign } from '../types';
import { alterTable, createStatements, draftColumns, draftDesign, type TableDraft } from './table';

export interface ScriptTable {
  schema: string;
  name: string;
  columns: ColumnInfo[];
  design: TableDesign;
}

export interface ScriptView {
  schema: string;
  name: string;
  /** Définition renvoyée par la base (CREATE VIEW …). */
  source: string;
}

const key = (o: { schema: string; name: string }) => `${o.schema}.${o.name}`;

/**
 * Tables dans l'ordre de leurs dépendances (référencées d'abord), pour les bases qui ne
 * savent pas ajouter une clé étrangère après coup ; une boucle garde l'ordre d'origine.
 */
export function byDependencies<T extends TableDraft>(drafts: T[]): T[] {
  const pending = new Map(drafts.map((d) => [key(d), d]));
  const ordered: T[] = [];
  while (pending.size) {
    const ready = [...pending.values()].filter((d) =>
      (d.foreignKeys ?? []).every((k) => {
        const target = key({ schema: k.refSchema, name: k.refTable });
        return target === key(d) || !pending.has(target);
      }),
    );
    const next = ready.length ? ready : [pending.values().next().value!];
    for (const d of next) {
      ordered.push(d);
      pending.delete(key(d));
    }
  }
  return ordered;
}

/** Instructions de création, sans séparateur final. */
export function creationStatements(
  provider: Provider,
  tables: ScriptTable[],
  views: ScriptView[],
): string[] {
  const drafts: TableDraft[] = tables.map((t) => ({
    schema: t.schema,
    name: t.name,
    columns: draftColumns(t.columns),
    ...draftDesign(t.design),
  }));
  const statements: string[] = [];
  if (provider === 'sqlite' || provider === 'duckdb') {
    // Clés étrangères dans le CREATE TABLE : tables référencées créées d'abord.
    for (const draft of byDependencies(drafts))
      statements.push(...createStatements(provider, draft));
  } else {
    // Tables sans leurs clés étrangères, ajoutées ensuite : ni ordre ni boucle à résoudre.
    const bare = (d: TableDraft): TableDraft => ({ ...d, foreignKeys: [] });
    for (const draft of drafts) statements.push(...createStatements(provider, bare(draft)));
    for (const draft of drafts)
      if (draft.foreignKeys?.length)
        statements.push(...alterTable(provider, bare(draft), draft).statements);
  }
  for (const view of views) {
    // Définition telle que la base l'écrit, sans son séparateur (`;`, `/` d'Oracle, `GO`).
    const source = view.source
      .trim()
      .replace(/(\n\s*(\/|GO))+\s*$/i, '')
      .replace(/;\s*$/, '')
      .trim();
    if (source) statements.push(source);
  }
  return statements;
}

/** Script complet : instructions séparées par `;` (et `GO` pour SQL Server). */
export function creationScript(
  provider: Provider,
  title: string,
  tables: ScriptTable[],
  views: ScriptView[],
): string {
  const statements = creationStatements(provider, tables, views);
  const separator = provider === 'sql-server' ? ';\nGO\n\n' : ';\n\n';
  return `-- ${title}\n\n${statements.join(separator)}${provider === 'sql-server' ? ';\nGO\n' : ';\n'}`;
}

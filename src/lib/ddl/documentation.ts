// Documentation d'un schéma : commentaires de tables, de vues et de colonnes posés en une
// fois (commentaires proposés par l'IA et approuvés), dans la syntaxe de chaque base.

import type { ColumnInfo, Provider } from '../types';
import { commentStatement, COMMENTS } from './comment';
import { alterTable, draftColumns, type TableDraft } from './table';

/** Table ou vue documentée : ses colonnes telles que la base les décrit, commentaires compris. */
export interface DocumentedObject {
  schema: string;
  name: string;
  kind: 'table' | 'view';
  comment?: string | null;
  columns: ColumnInfo[];
}

/** Commentaire à poser : sur l'objet (`column` absent) ou sur une de ses colonnes. */
export interface CommentChange {
  object: DocumentedObject;
  column?: string;
  comment: string;
}

/**
 * Script des commentaires : une table passe par `alterTable` (MySQL redit la définition de la
 * colonne commentée, MODIFY COLUMN), une vue par `commentStatement` ; dans l'ordre des objets.
 */
export function documentationScript(provider: Provider, changes: CommentChange[]): string[] {
  const statements: string[] = [];
  const objects = [...new Set(changes.map((c) => c.object))];
  for (const object of objects) {
    const own = changes.filter((c) => c.object === object);
    const tableComment = own.find((c) => c.column === undefined);
    if (object.kind === 'table') {
      if (!COMMENTS[provider].table) continue;
      const before: TableDraft = {
        schema: object.schema,
        name: object.name,
        comment: object.comment ?? '',
        columns: draftColumns(object.columns),
      };
      const after: TableDraft = {
        ...before,
        comment: tableComment ? tableComment.comment : before.comment,
        columns: before.columns.map((c) => {
          const change = own.find((x) => x.column === c.name);
          return change ? { ...c, comment: change.comment } : c;
        }),
      };
      statements.push(...alterTable(provider, before, after).statements);
      continue;
    }
    if (!COMMENTS[provider].view) continue;
    const target = { schema: object.schema, name: object.name, kind: 'view' as const };
    for (const change of own) {
      const current =
        change.column === undefined
          ? object.comment
          : object.columns.find((c) => c.name === change.column)?.comment;
      const statement = commentStatement(
        provider,
        target,
        change.column,
        change.comment,
        !!current,
      );
      if (statement) statements.push(statement);
    }
  }
  return statements;
}

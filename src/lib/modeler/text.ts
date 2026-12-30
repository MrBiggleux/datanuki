// Texte envoyé au modèle : la structure en cours (changements retenus compris) et les noms des
// contraintes, qu'il faut connaître pour les retirer. Jamais de données : ni lignes, ni valeurs
// par défaut, ni conditions des contraintes CHECK de la base.

import { schemaText, type SchemaParts } from '../aiContext';
import type { ModelTable } from './apply';

const partsOf = (tables: ModelTable[]): SchemaParts => ({
  tables: tables.map((t) => ({
    table: t.name,
    comment: t.comment || undefined,
    columns: t.columns.map((c) => ({
      name: c.name,
      dataType: c.type,
      nullable: c.nullable,
      primaryKey: c.primaryKey,
      comment: c.comment || undefined,
    })),
  })) as SchemaParts['tables'],
  relations: tables.flatMap((t) =>
    t.foreignKeys.map((k) => ({
      name: k.name,
      schema: t.schema,
      table: t.name,
      columns: k.columns,
      refSchema: k.refSchema,
      refTable: k.refTable,
      refColumns: k.refColumns,
    })),
  ),
  designs: Object.fromEntries(
    tables.map((t) => [
      t.name,
      {
        indexes: t.indexes.map((i) => ({
          name: i.name,
          columns: i.columns,
          unique: i.unique,
          constraint: !!i.constraint,
        })),
        foreignKeys: [],
        checks: [],
      },
    ]),
  ),
});

/** Tables citées dans la demande (mot entier, pluriel compris), décrites en premier. */
function focused(tables: ModelTable[], instruction: string): string[] {
  const words = new Set(instruction.toLowerCase().split(/[^\p{L}\p{N}_$#]+/u));
  return tables
    .map((t) => t.name)
    .filter((name) => {
      const lower = name.toLowerCase();
      return words.has(lower) || words.has(`${lower}s`) || words.has(lower.replace(/s$/, ''));
    });
}

/** Structure décrite au modèle, dans la limite de `budget` caractères ; vide sans table. */
export function modelText(tables: ModelTable[], instruction: string, budget: number): string {
  if (!tables.length) return '';
  const constraints = tables
    .filter((t) => t.foreignKeys.length || t.checks.length)
    .map(
      (t) =>
        `  ${t.name}: ${[
          ...t.foreignKeys.map((k) => `${k.name} (foreign key on ${k.columns.join(', ')})`),
          ...t.checks.map((c) => `${c.name} (check)`),
        ].join(', ')}`,
    )
    .join('\n');
  const names = constraints ? `\nConstraint names:\n${constraints}` : '';
  // Les noms ne prennent jamais plus du quart de la place.
  const kept = names.length > budget / 4 ? '' : names;
  return schemaText(partsOf(tables), focused(tables, instruction), budget - kept.length) + kept;
}

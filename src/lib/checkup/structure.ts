// Contrôles de structure du bilan de santé : ils ne lisent que l'instantané du schéma (index,
// clés étrangères, colonnes de la clé primaire), sans droit particulier, sur toutes les bases
// (démonstration comprise). Testés dans `checkup.test.ts`.
//
// Les pilotes ne rendent pas l'index de la clé primaire parmi les index (`TableDesign`) : ses
// colonnes viennent de `ColumnInfo.primaryKey`, dans l'ordre de la table — le plus souvent
// celui de la clé, sans garantie : on n'en tire que des conclusions prudentes.

import { dropIndex } from '../ddl/drop';
import { indexScript } from '../indexAdvice';
import type { IndexInfo, SchemaSnapshot, SnapshotTable } from '../types';
import type { Finding, StructureCheck } from './model';

/** Colonne d'index comparable : sans délimiteurs, sans ASC / DESC, en minuscules. */
export function indexColumn(column: string): string {
  return column
    .trim()
    .replace(/\s+(asc|desc)$/i, '')
    .replace(/^["[`](.*)["\]`]$/, '$1')
    .toLowerCase();
}

const columnsOf = (columns: string[]) => columns.map(indexColumn);

/** Tables (pas les vues) dont la structure a été lue. */
const tablesOf = (snapshot: SchemaSnapshot) =>
  snapshot.tables.filter((t) => t.kind === 'table' && t.design);

const primaryKey = (table: SnapshotTable) =>
  table.columns.filter((c) => c.primaryKey).map((c) => c.name);

/** Les `n` premières colonnes de l'index sont-elles exactement ces colonnes (dans un ordre quelconque) ? */
function leads(index: string[], columns: string[]): boolean {
  if (index.length < columns.length) return false;
  const head = new Set(index.slice(0, columns.length));
  return columns.every((c) => head.has(c));
}

/**
 * Clé étrangère sans index qui commence par ses colonnes : chaque suppression ou modification
 * de la clé dans la table parente parcourt toute la table enfant (et, sous Oracle et
 * SQL Server, peut verrouiller bien plus que nécessaire). Correction : CREATE INDEX.
 */
export const fkWithoutIndex: StructureCheck = {
  id: 'fkWithoutIndex',
  category: 'structure',
  run(snapshot) {
    const findings: Finding[] = [];
    for (const table of tablesOf(snapshot)) {
      const design = table.design!;
      const indexes = design.indexes.map((i) => columnsOf(i.columns));
      const pk = columnsOf(primaryKey(table));
      if (pk.length) indexes.push(pk);
      for (const fk of design.foreignKeys) {
        const columns = columnsOf(fk.columns);
        if (!columns.length || indexes.some((i) => leads(i, columns))) continue;
        findings.push({
          check: 'fkWithoutIndex',
          variant: 'finding',
          severity: 'warning',
          schema: snapshot.schema,
          table: table.name,
          object: fk.name,
          params: {
            table: table.name,
            key: fk.name,
            columns: fk.columns.join(', '),
            parent: fk.refTable,
          },
          script: indexScript(snapshot.provider, {
            schema: snapshot.schema,
            table: table.name,
            columns: fk.columns,
            include: [],
          }),
        });
      }
    }
    return findings;
  },
};

/** L'index peut-il partir sans changer ce que la base garantit ? (ni unique, ni contrainte) */
const droppable = (index: IndexInfo) => !index.unique && !index.constraint;

/**
 * Index redondant : mêmes colonnes qu'un autre index (doublon), début d'un index plus long
 * (préfixe), ou seule colonne de la clé primaire. Il ralentit chaque écriture et occupe de la
 * place sans servir aux lectures. Seuls les index ni uniques ni de contrainte sont proposés à la
 * suppression ; entre deux doublons, on garde celui qui garantit quelque chose, sinon le
 * premier par son nom. Correction : DROP INDEX, après avoir vérifié qu'aucune requête ne le
 * nomme (indication d'optimisation).
 */
export const redundantIndex: StructureCheck = {
  id: 'redundantIndex',
  category: 'structure',
  run(snapshot) {
    const findings: Finding[] = [];
    for (const table of tablesOf(snapshot)) {
      const indexes = [...table.design!.indexes].sort((a, b) => a.name.localeCompare(b.name));
      const pk = primaryKey(table);
      const flagged = new Set<string>();
      const flag = (index: IndexInfo, variant: string, other: string) => {
        flagged.add(index.name);
        findings.push({
          check: 'redundantIndex',
          variant,
          severity: variant === 'prefix' ? 'info' : 'warning',
          schema: snapshot.schema,
          table: table.name,
          object: index.name,
          params: {
            table: table.name,
            index: index.name,
            other,
            columns: index.columns.join(', '),
          },
          script: `${dropIndex(snapshot.provider, snapshot.schema, table.name, index.name)};`,
        });
      };
      // Clé primaire d'une seule colonne : un index sur cette seule colonne la double.
      if (pk.length === 1)
        for (const index of indexes) {
          const cols = columnsOf(index.columns);
          if (droppable(index) && cols.length === 1 && cols[0] === indexColumn(pk[0]))
            flag(index, 'primaryKey', pk[0]);
        }
      for (const a of indexes) {
        if (flagged.has(a.name)) continue;
        const colsA = columnsOf(a.columns);
        for (const b of indexes) {
          if (a === b || flagged.has(b.name)) continue;
          const colsB = columnsOf(b.columns);
          if (colsA.length > colsB.length || colsA.some((c, i) => c !== colsB[i])) continue;
          if (colsA.length === colsB.length) {
            // Doublon : on retire le moins utile des deux (un seul par paire).
            const [drop, keep] =
              droppable(a) && !droppable(b)
                ? [a, b]
                : droppable(b) && !droppable(a)
                  ? [b, a]
                  : [b, a];
            if (!droppable(drop)) continue;
            flag(drop, 'duplicate', keep.name);
            if (drop === a) break;
          } else if (droppable(a)) {
            flag(a, 'prefix', b.name);
            break;
          }
        }
      }
    }
    return findings;
  },
};

/**
 * Table sans clé primaire : ses lignes ne se désignent pas sûrement (modification dans la
 * grille, réplication, comparaison des données, ORM). Moins grave si un index unique sur des
 * colonnes obligatoires peut en tenir lieu. Pas de script : la clé est un choix de conception.
 */
export const noPrimaryKey: StructureCheck = {
  id: 'noPrimaryKey',
  category: 'structure',
  run(snapshot) {
    const findings: Finding[] = [];
    for (const table of tablesOf(snapshot)) {
      if (table.columns.some((c) => c.primaryKey)) continue;
      const required = new Set(
        table.columns.filter((c) => !c.nullable).map((c) => indexColumn(c.name)),
      );
      const candidate = table.design!.indexes.find(
        (i) => i.unique && i.columns.length && columnsOf(i.columns).every((c) => required.has(c)),
      );
      findings.push({
        check: 'noPrimaryKey',
        variant: candidate ? 'withUnique' : 'finding',
        severity: candidate ? 'info' : 'warning',
        schema: snapshot.schema,
        table: table.name,
        params: candidate
          ? { table: table.name, index: candidate.name, columns: candidate.columns.join(', ') }
          : { table: table.name },
      });
    }
    return findings;
  },
};

/** Contrôles de structure, dans l'ordre d'affichage. */
export const STRUCTURE_CHECKS: readonly StructureCheck[] = [
  fkWithoutIndex,
  redundantIndex,
  noPrimaryKey,
];

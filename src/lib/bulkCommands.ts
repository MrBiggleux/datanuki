// Actions groupées sur les objets que montre le filtre par état de l'arborescence : réactiver
// les déclencheurs désactivés, recompiler les objets invalides, reconstruire les index… Chaque
// action ne porte que sur les objets dont l'état s'y prête. Seulement les scripts : l'exécution
// (confirmée) est dans `treeCommandActions.ts`. Testé (`bulkCommands.test.ts`).

import { COMPILE_TYPES } from './invalidObjects';
import { filterObjects, matchesStatus, statusesOf } from './objectState';
import {
  jobStatements,
  rebuildIndex,
  refreshMaterializedView,
  toggleableConstraint,
  toggleConstraints,
  toggleEvents,
  toggleTriggers,
  validateConstraint,
} from './treeCommands';
import { CATEGORIES, type DbObject, type ObjectKind, type Provider } from './types';
import { objectsKey, type TreeTab } from '../store/tree';

export type BulkId =
  | 'recompile'
  | 'enableTriggers'
  | 'disableTriggers'
  | 'enableConstraints'
  | 'validateConstraints'
  | 'enableEvents'
  | 'enableJobs'
  | 'runJobs'
  | 'stopJobs'
  | 'rebuildIndexes'
  | 'refreshViews';

export interface BulkCommand {
  id: BulkId;
  /** Objets concernés. */
  objects: DbObject[];
  /** Script ; vide pour `recompile`, fait par la fenêtre des objets invalides. */
  statements: string[];
}

/**
 * Objets montrés par le filtre par état dans les schémas `schemas` (dépliés et affichés), avec
 * les contraintes, clés et index de leurs tables ; `kind` : un seul dossier.
 */
export function shownObjects(
  tree: TreeTab,
  provider: Provider,
  schemas: string[],
  kind?: ObjectKind,
): DbObject[] {
  const { statuses } = tree;
  if (!statuses.length) return [];
  const found = new Map<string, DbObject>();
  const add = (o: DbObject) => found.set(`${o.schema}|${o.kind}|${o.parent ?? ''}|${o.name}`, o);
  for (const schema of schemas)
    for (const category of kind ? [kind] : CATEGORIES[provider])
      for (const { object, flagged } of filterObjects(
        tree.objects[objectsKey(schema, category)]?.items ?? [],
        tree.filter,
        statuses,
        category === 'table' ? tree.tableStates[schema]?.items : undefined,
      )) {
        if (matchesStatus(object, statuses)) add(object);
        flagged.forEach(add);
      }
  return [...found.values()];
}

/** Une clé étrangère se réactive après la clé primaire ou unique qu'elle vise. */
const enableOrder = (o: DbObject) =>
  o.kind === 'foreign-key' ? 2 : /^(PRIMARY|UNIQUE)\b/i.test(o.detail ?? '') ? 0 : 1;

/** Actions possibles sur ces objets, vides exclues. */
export function bulkCommands(provider: Provider, objects: DbObject[]): BulkCommand[] {
  const having = (kinds: ObjectKind[], ...states: string[]) =>
    objects.filter((o) => kinds.includes(o.kind) && statusesOf(o).some((s) => states.includes(s)));
  const byStatement = (
    id: BulkId,
    list: DbObject[],
    statement: (o: DbObject) => string | string[] | null,
  ): BulkCommand => {
    const kept: DbObject[] = [];
    const statements = list.flatMap((o) => {
      const sql = [statement(o) ?? []].flat();
      if (sql.length) kept.push(o);
      return sql;
    });
    return { id, objects: kept, statements };
  };
  const constraints = (...states: string[]) =>
    having(['constraint', 'foreign-key'], ...states).sort(
      (a, b) => enableOrder(a) - enableOrder(b),
    );
  const invalid =
    provider === 'oracle'
      ? objects.filter((o) => COMPILE_TYPES[o.kind] && (o.invalid || o.states?.includes('error')))
      : [];
  return [
    { id: 'recompile' as const, objects: invalid, statements: [] },
    byStatement('enableTriggers', having(['trigger'], 'disabled'), (o) =>
      toggleTriggers(provider, [o], true),
    ),
    byStatement(
      'disableTriggers',
      objects.filter((o) => o.kind === 'trigger' && !statusesOf(o).includes('disabled')),
      (o) => toggleTriggers(provider, [o], false),
    ),
    byStatement('enableConstraints', constraints('disabled'), (o) =>
      toggleableConstraint(provider, o)
        ? toggleConstraints(provider, o.schema, o.parent ?? '', [o.name], true)
        : null,
    ),
    byStatement(
      'validateConstraints',
      constraints('not-validated').filter((o) => !statusesOf(o).includes('disabled')),
      (o) => validateConstraint(provider, o.schema, o.parent, o.name),
    ),
    byStatement('enableEvents', having(['event'], 'disabled'), (o) =>
      toggleEvents(provider, [o], true),
    ),
    byStatement('enableJobs', having(['job'], 'disabled'), (o) =>
      jobStatements(provider, [o], 'enable'),
    ),
    byStatement('runJobs', having(['job'], 'failed'), (o) => jobStatements(provider, [o], 'run')),
    byStatement('stopJobs', having(['job'], 'running'), (o) =>
      jobStatements(provider, [o], 'stop'),
    ),
    // SQL Server : reconstruire un index désactivé le réactive.
    byStatement('rebuildIndexes', having(['index'], 'unusable', 'invalid', 'disabled'), (o) =>
      rebuildIndex(provider, o.schema, o.parent, o.name),
    ),
    byStatement(
      'refreshViews',
      having(['materialized-view'], 'stale', 'unusable').filter(
        // En erreur de compilation : la rafraîchir échouerait.
        (o) => !statusesOf(o).includes('error'),
      ),
      (o) => refreshMaterializedView(provider, o.schema, o.name),
    ),
  ].filter((command) => command.objects.length > 0);
}

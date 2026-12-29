// Arborescence tenue à jour après du DDL exécuté dans une feuille (`ALTER TRIGGER … DISABLE`,
// `CREATE TABLE`…) : seuls les dossiers déjà lus et concernés (`sql/ddlTargets.ts`) sont relus,
// une fois pour tout un script, avec l'auto-complétion et les diagrammes ouverts.

import { sessionOf, useSessions } from '../store/sessions';
import { tabById } from '../store/tabs';
import { objectsKey, treeOf, useTree, type SchemaChange } from '../store/tree';
import { emitSchemaChanged } from './schemaEvents';
import { ddlTargets, type DdlTarget } from './sql/ddlTargets';
import { catalogName } from './sql/ident';
import { CATEGORIES, type ObjectKind, type Provider } from './types';

/** Sortes d'objets qui se recompilent (Oracle) : celles qu'un changement peut invalider. */
const COMPILED: ObjectKind[] = [
  'view',
  'materialized-view',
  'package',
  'procedure',
  'function',
  'trigger',
  'type',
  'synonym',
];

/** Bases dont le DDL fait partie de la transaction : annulée, elle le défait. */
const TRANSACTIONAL: Provider[] = ['postgres', 'sql-server', 'sqlite', 'duckdb'];

/** Changements à relire quand la transaction de l'onglet se termine. */
const pending = new Map<string, Change[]>();

interface Change extends SchemaChange {
  /** Colonnes de tables ou de vues changées : auto-complétion et diagrammes relus. */
  columns: boolean;
}

/**
 * Changements par schéma : les noms écrits deviennent ceux du catalogue. `current` : schémas où
 * chercher un nom sans schéma (celui de l'onglet, celui du compte). Exporté pour les tests.
 */
export function changesOf(
  targets: DdlTarget[],
  provider: Provider,
  current: string[],
  known: { schemas: string[]; names: (schema: string, kind: ObjectKind) => string[] },
): Change[] {
  const bySchema = new Map<string, Change>();
  const add = (list: string[], name: string) => {
    if (!list.includes(name)) list.push(name);
  };
  for (const target of targets) {
    const schemas = target.schema
      ? [catalogName(target.schema, provider, known.schemas)]
      : [...new Set(current)];
    for (const schema of schemas) {
      let change = bySchema.get(schema);
      if (!change) {
        change = { schema, kinds: [], tables: [], gone: [], names: [], columns: false };
        bySchema.set(schema, change);
      }
      for (const kind of target.kinds)
        if (CATEGORIES[provider].includes(kind) && !change.kinds.includes(kind))
          change.kinds.push(kind);
      if (target.dependents) for (const kind of COMPILED) add(change.kinds, kind);
      if (target.table) {
        const names = [...known.names(schema, 'table'), ...known.names(schema, 'view')];
        const table = catalogName(target.table, provider, names);
        add(target.gone ? change.gone : change.tables, table);
        if (target.kinds.some((k) => k === 'table' || k === 'view' || k === 'materialized-view'))
          change.columns = true;
      } else if (target.name)
        for (const kind of target.kinds)
          if (kind === 'index' || kind === 'trigger')
            add(change.names, catalogName(target.name, provider, known.names(schema, kind)));
    }
  }
  return [...bySchema.values()];
}

function refresh(tabId: string, changes: Change[]) {
  for (const { columns, ...change } of changes) {
    useTree.getState().refreshChanged(tabId, change);
    if (!columns) continue;
    // Auto-complétion : seulement celle d'un schéma déjà lu.
    if (sessionOf(tabId)?.completion[change.schema])
      void useSessions.getState().loadCompletion(tabId, change.schema, true);
    for (const table of [...change.tables, ...change.gone])
      emitSchemaChanged(tabId, change.schema, table);
  }
}

/**
 * Après l'exécution d'instructions dans une feuille. `failed` : l'une a échoué ; PostgreSQL
 * refuse alors toute lecture jusqu'à la fin de la transaction, qui relira ce qui a changé.
 * `later` : l'appelant relit lui-même ce qu'il a changé ; seule une annulation reste à suivre.
 */
export function afterDdl(
  tabId: string,
  provider: Provider,
  statements: string[],
  { failed = false, later = false } = {},
) {
  const session = sessionOf(tabId);
  if (!session?.info) return;
  const targets = statements.flatMap((sql) => ddlTargets(sql, provider));
  if (!targets.length) return;
  const tree = treeOf(tabId);
  const schemas = (tree.schemas?.items ?? []).map((s) => s.name);
  const current = [tabById(tabId)?.schema, session.info.server.defaultSchema].filter(
    (name): name is string => !!name,
  );
  const changes = changesOf(
    targets.filter((target) => !target.schemas),
    provider,
    current,
    {
      schemas,
      names: (schema, kind) =>
        (tree.objects[objectsKey(schema, kind)]?.items ?? []).map((o) => o.name),
    },
  );
  const manual = !session.autoCommit && TRANSACTIONAL.includes(provider);
  if (manual) pending.set(tabId, [...(pending.get(tabId) ?? []), ...changes]);
  if (later || (manual && failed)) return;
  refresh(tabId, changes);
  if (targets.some((target) => target.schemas)) void useTree.getState().loadSchemas(tabId, true);
}

/** Transaction terminée : ce qu'elle avait changé est relu, une annulation l'ayant défait. */
export function afterTransaction(tabId: string) {
  const changes = pending.get(tabId);
  if (!changes) return;
  pending.delete(tabId);
  refresh(tabId, changes);
}

// Commandes d'administration du menu de l'arborescence, par base : activer ou désactiver des
// déclencheurs (un seul, ceux d'une table ou tous ceux d'un dossier) et des contraintes,
// reconstruire des index, rafraîchir une vue matérialisée. Seulement le SQL : l'exécution
// (confirmée, script affiché) est dans `treeCommandActions.ts`.

import { canDisableTrigger, triggerStatements } from './ddl/trigger';
import { jobScript, type JobAction } from './admin/jobs';
import { qualifiedName, quoteIdent } from './sql/ident';
import type { DbObject, Provider } from './types';

/**
 * Activation de déclencheurs de l'arborescence (leur table en `parent`), un par un ; ceux dont
 * la table est inconnue sont laissés de côté sous PostgreSQL et SQL Server (ON table).
 */
export function toggleTriggers(
  provider: Provider,
  triggers: Pick<DbObject, 'schema' | 'name' | 'parent'>[],
  enabled: boolean,
): string[] {
  if (!canDisableTrigger(provider)) return [];
  return triggers.flatMap((trigger) => {
    if (!trigger.parent && provider !== 'oracle') return [];
    return triggerStatements(provider, trigger.schema, trigger.parent ?? '', [
      { name: trigger.name, enabled },
    ]);
  });
}

/** Tous les déclencheurs d'une table en une instruction ; `null` sans désactivation. */
export function toggleTableTriggers(
  provider: Provider,
  schema: string,
  table: string,
  enabled: boolean,
): string | null {
  const target = qualifiedName(provider, { schema, name: table });
  const action = enabled ? 'ENABLE' : 'DISABLE';
  switch (provider) {
    // USER : sans les déclencheurs internes des clés étrangères (réservés au superutilisateur).
    case 'postgres':
      return `ALTER TABLE ${target} ${action} TRIGGER USER`;
    case 'sql-server':
      return `${action} TRIGGER ALL ON ${target}`;
    case 'oracle':
      return `ALTER TABLE ${target} ${action} ALL TRIGGERS`;
    default:
      return null;
  }
}

/** Bases qui désactivent une contrainte sans la supprimer. */
export const canToggleConstraints = (provider: Provider) =>
  provider === 'oracle' || provider === 'sql-server';

/**
 * La contrainte se désactive-t-elle ? Clés étrangères et CHECK ; sous SQL Server, pas une
 * contrainte UNIQUE (NOCHECK ne la concerne pas).
 */
export function toggleableConstraint(provider: Provider, object: DbObject): boolean {
  if (!canToggleConstraints(provider) || !object.parent) return false;
  if (object.kind === 'foreign-key') return true;
  if (object.kind !== 'constraint') return false;
  return provider === 'oracle' || !/^UNIQUE\b/i.test(object.detail ?? '');
}

/**
 * Activation de contraintes d'une table ; SQL Server revérifie les lignes en les réactivant
 * (WITH CHECK), pour que l'optimiseur s'y fie de nouveau.
 */
export function toggleConstraints(
  provider: Provider,
  schema: string,
  table: string,
  names: string[],
  enabled: boolean,
): string[] {
  const target = qualifiedName(provider, { schema, name: table });
  return names.flatMap((name) => {
    const constraint = quoteIdent(provider, name);
    switch (provider) {
      case 'oracle':
        return `ALTER TABLE ${target} ${enabled ? 'ENABLE' : 'DISABLE'} CONSTRAINT ${constraint}`;
      case 'sql-server':
        return enabled
          ? `ALTER TABLE ${target} WITH CHECK CHECK CONSTRAINT ${constraint}`
          : `ALTER TABLE ${target} NOCHECK CONSTRAINT ${constraint}`;
      default:
        return [];
    }
  });
}

/**
 * Vérification des lignes déjà présentes d'une contrainte active (« non validée ») ; `null` pour
 * une base sans cette commande.
 */
export function validateConstraint(
  provider: Provider,
  schema: string,
  table: string | undefined,
  name: string,
): string | null {
  if (!table) return null;
  const target = qualifiedName(provider, { schema, name: table });
  const constraint = quoteIdent(provider, name);
  switch (provider) {
    case 'oracle':
      return `ALTER TABLE ${target} ENABLE VALIDATE CONSTRAINT ${constraint}`;
    case 'postgres':
      return `ALTER TABLE ${target} VALIDATE CONSTRAINT ${constraint}`;
    case 'sql-server':
      return toggleConstraints(provider, schema, table, [name], true)[0];
    default:
      return null;
  }
}

/** Activation d'événements planifiés (MySQL, MariaDB). */
export function toggleEvents(
  provider: Provider,
  events: Pick<DbObject, 'schema' | 'name'>[],
  enabled: boolean,
): string[] {
  if (provider !== 'mysql' && provider !== 'mariadb') return [];
  return events.map(
    (event) => `ALTER EVENT ${qualifiedName(provider, event)} ${enabled ? 'ENABLE' : 'DISABLE'}`,
  );
}

/**
 * Action sur des tâches planifiées de l'arborescence (Oracle), écrite comme dans l'écran
 * d'administration (`admin/jobs.ts`).
 */
export function jobStatements(
  provider: Provider,
  jobs: Pick<DbObject, 'schema' | 'name' | 'kind' | 'states'>[],
  action: JobAction,
): string[] {
  if (provider !== 'oracle') return [];
  return jobs
    .filter((job) => job.kind === 'job')
    .flatMap(
      ({ schema, name, states }) =>
        jobScript(
          { provider, version: null },
          { owner: schema, name, running: !!states?.includes('running') },
          action,
        ).statements,
    );
}

/**
 * Index qu'Oracle refuse de reconstruire (ORA-02327, ORA-28650) : celui d'un LOB (SYS_IL…) et
 * le segment d'une table organisée en index (SYS_IOT_TOP_…), gérés avec leur table.
 */
const SYSTEM_INDEX = /^SYS_(IL|IOT_TOP_)/;

/** Reconstruction d'un index ; `null` pour une base qui ne le fait pas index par index. */
export function rebuildIndex(
  provider: Provider,
  schema: string,
  table: string | undefined,
  name: string,
): string | null {
  const index = qualifiedName(provider, { schema, name });
  switch (provider) {
    case 'oracle':
      return SYSTEM_INDEX.test(name) ? null : `ALTER INDEX ${index} REBUILD`;
    case 'sql-server':
      return table
        ? `ALTER INDEX ${quoteIdent(provider, name)} ON ${qualifiedName(provider, { schema, name: table })} REBUILD`
        : null;
    case 'postgres':
      return `REINDEX INDEX ${index}`;
    case 'sqlite':
      return `REINDEX ${index}`;
    default:
      return null;
  }
}

/**
 * Reconstruction de tous les index d'une table : une instruction quand la base en a une
 * (MySQL et MariaDB : OPTIMIZE TABLE reconstruit la table et ses index), sinon un par un.
 */
export function rebuildTableIndexes(
  provider: Provider,
  schema: string,
  table: string,
  indexes: string[],
): string[] {
  const target = qualifiedName(provider, { schema, name: table });
  switch (provider) {
    case 'sql-server':
      return [`ALTER INDEX ALL ON ${target} REBUILD`];
    case 'postgres':
      return [`REINDEX TABLE ${target}`];
    case 'sqlite':
      return [`REINDEX ${target}`];
    case 'mysql':
    case 'mariadb':
      return [`OPTIMIZE TABLE ${target}`];
    case 'oracle':
      return indexes.flatMap((name) => rebuildIndex(provider, schema, table, name) ?? []);
    default:
      return [];
  }
}

/** Rafraîchissement d'une vue matérialisée ; `null` sans commande. */
export function refreshMaterializedView(
  provider: Provider,
  schema: string,
  name: string,
): string | null {
  const view = qualifiedName(provider, { schema, name });
  switch (provider) {
    case 'postgres':
      return `REFRESH MATERIALIZED VIEW ${view}`;
    case 'oracle':
      return `BEGIN DBMS_MVIEW.REFRESH('${view.replace(/'/g, "''")}'); END;`;
    default:
      return null;
  }
}

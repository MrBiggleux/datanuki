// Commandes d'administration des menus de l'arborescence (schéma, dossiers, sous-dossiers d'une
// table, objets) : recompiler les objets invalides, activer ou désactiver des déclencheurs et des
// contraintes, reconstruire des index, rafraîchir une vue matérialisée, recalculer des
// statistiques. Chaque entrée n'apparaît que pour une base qui sait le faire ; le SQL vient de
// `lib/treeCommands.ts`, son exécution confirmée de `lib/treeCommandActions.ts`.
//
// Astuce React : ces fonctions renvoient des données (libellé, icône, action), pas des
// composants : le menu les dessine. Pas de hook ici, elles s'appellent donc n'importe où, y
// compris dans un gestionnaire d'événement comme `onContextMenu`.

import {
  Gauge,
  Hammer,
  CalendarClock,
  Play,
  Square,
  Trash2,
  Power,
  PowerOff,
  RefreshCcw,
  ShieldCheck,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import type { Translate } from '../../i18n';
import type { JobAction } from '../../lib/admin/jobs';
import { openAdministration } from '../../lib/adminActions';
import { canDisableTrigger } from '../../lib/ddl/trigger';
import { COMPILE_TYPES } from '../../lib/invalidObjects';
import { bulkCommands, type BulkId } from '../../lib/bulkCommands';
import { gatherStatsScript } from '../../lib/tableStats';
import {
  canToggleConstraints,
  jobStatements,
  rebuildIndex,
  rebuildTableIndexes,
  refreshMaterializedView,
  toggleConstraints,
  toggleEvents,
  toggleTableTriggers,
  toggleTriggers,
  toggleableConstraint,
  validateConstraint,
} from '../../lib/treeCommands';
import {
  folderObjects,
  runBulkCommand,
  runTreeCommand,
  rereadJobs,
  scriptStatements,
  tableObjects,
} from '../../lib/treeCommandActions';
import type { DbObject, ObjectKind, Provider } from '../../lib/types';
import { useUi } from '../../store/ui';
import type { MenuItem } from '../Menu';

/** Bases qui reconstruisent les index d'une table. */
const REBUILDS: Provider[] = ['oracle', 'sql-server', 'postgres', 'sqlite', 'mysql', 'mariadb'];

/** « Recompiler les objets invalides » (Oracle) : la fenêtre s'ouvre et recompile aussitôt. */
function recompileItem(
  t: Translate,
  tabId: string,
  schema: string,
  kinds?: ObjectKind[],
): MenuItem {
  return {
    label: t('treeCommands.recompileInvalid'),
    title: t('treeCommands.recompileInvalidHint'),
    icon: <Hammer size={15} />,
    onClick: () =>
      useUi.getState().open({ kind: 'invalid-objects', tabId, schema, kinds, autoRun: true }),
  };
}

/** Menu d'un schéma. */
export function schemaCommands(
  t: Translate,
  tabId: string,
  provider: Provider,
  schema: string,
): MenuItem[] {
  return provider === 'oracle' ? [recompileItem(t, tabId, schema)] : [];
}

/** Paire « activer tout » / « désactiver tout ». */
function togglePair(
  labels: { enable: string; disable: string },
  run: (enabled: boolean) => void,
): MenuItem[] {
  return [
    { label: labels.enable, icon: <Power size={15} />, onClick: () => run(true) },
    { label: labels.disable, icon: <PowerOff size={15} />, onClick: () => run(false) },
  ];
}

/** Menu d'un dossier du schéma (Tables, Déclencheurs, Types…). */
export function categoryCommands(
  t: Translate,
  tabId: string,
  provider: Provider,
  schema: string,
  kind: ObjectKind,
  loaded?: DbObject[],
): MenuItem[] {
  const items: MenuItem[] = [];
  if (provider === 'oracle' && COMPILE_TYPES[kind])
    items.push(recompileItem(t, tabId, schema, [kind]));
  if (kind === 'trigger' && canDisableTrigger(provider))
    items.push(
      ...togglePair(
        {
          enable: t('treeCommands.enableAllTriggers'),
          disable: t('treeCommands.disableAllTriggers'),
        },
        (enabled) =>
          void folderObjects(tabId, schema, kind, loaded).then((triggers) =>
            runTreeCommand(tabId, provider, {
              title: t(
                enabled ? 'treeCommands.enableAllTriggers' : 'treeCommands.disableAllTriggers',
              ),
              statements: toggleTriggers(provider, triggers, enabled),
              refresh: { schema, kinds: ['trigger'] },
            }),
          ),
      ),
    );
  if (kind === 'materialized-view' && refreshMaterializedView(provider, schema, 'x'))
    items.push({
      label: t('treeCommands.refreshAllViews'),
      icon: <RefreshCcw size={15} />,
      onClick: () =>
        void folderObjects(tabId, schema, kind, loaded).then((views) =>
          runTreeCommand(tabId, provider, {
            title: t('treeCommands.refreshAllViews'),
            statements: views.flatMap(
              (view) => refreshMaterializedView(provider, schema, view.name) ?? [],
            ),
            refresh: { schema, kinds: [] },
          }),
        ),
    });
  return items;
}

/** Menu d'un sous-dossier d'une table (Index, Clés étrangères, Contraintes, Déclencheurs). */
export function subfolderCommands(
  t: Translate,
  tabId: string,
  provider: Provider,
  schema: string,
  table: string,
  kind: ObjectKind,
): MenuItem[] {
  const refresh = { schema, kinds: [] as ObjectKind[], table };
  if (kind === 'trigger') return tableTriggerItems(t, tabId, provider, schema, table);
  if (kind === 'index') return rebuildItems(t, tabId, provider, schema, table);
  if ((kind === 'foreign-key' || kind === 'constraint') && canToggleConstraints(provider))
    return togglePair(
      {
        enable: t('treeCommands.enableAllConstraints'),
        disable: t('treeCommands.disableAllConstraints'),
      },
      (enabled) =>
        void tableObjects(tabId, schema, table, kind).then((objects) =>
          runTreeCommand(tabId, provider, {
            title: t(
              enabled ? 'treeCommands.enableAllConstraints' : 'treeCommands.disableAllConstraints',
            ),
            statements: toggleConstraints(
              provider,
              schema,
              table,
              objects.filter((o) => toggleableConstraint(provider, o)).map((o) => o.name),
              enabled,
            ),
            refresh,
          }),
        ),
    );
  return [];
}

/** Tous les déclencheurs d'une table, en une instruction. */
function tableTriggerItems(
  t: Translate,
  tabId: string,
  provider: Provider,
  schema: string,
  table: string,
): MenuItem[] {
  if (!toggleTableTriggers(provider, schema, table, true)) return [];
  return togglePair(
    { enable: t('treeCommands.enableAllTriggers'), disable: t('treeCommands.disableAllTriggers') },
    (enabled) =>
      void runTreeCommand(tabId, provider, {
        title: t(enabled ? 'treeCommands.enableAllTriggers' : 'treeCommands.disableAllTriggers'),
        statements: [toggleTableTriggers(provider, schema, table, enabled) ?? ''].filter(Boolean),
        refresh: { schema, kinds: ['trigger'], table },
      }),
  );
}

/** Reconstruction des index d'une table (Oracle : un par un, lus au moment du clic). */
function rebuildItems(
  t: Translate,
  tabId: string,
  provider: Provider,
  schema: string,
  table: string,
): MenuItem[] {
  if (!REBUILDS.includes(provider)) return [];
  return [
    {
      label: t('treeCommands.rebuildIndexes'),
      icon: <Wrench size={15} />,
      onClick: () =>
        void (
          provider === 'oracle'
            ? tableObjects(tabId, schema, table, 'index')
            : Promise.resolve([] as DbObject[])
        ).then((indexes) =>
          runTreeCommand(tabId, provider, {
            title: t('treeCommands.rebuildIndexes'),
            statements: rebuildTableIndexes(
              provider,
              schema,
              table,
              indexes.map((index) => index.name),
            ),
            refresh: { schema, kinds: [], table },
          }),
        ),
    },
  ];
}

/** Tâche planifiée (Oracle) : la lancer ou l'arrêter, l'activer ou la désactiver, la supprimer. */
function jobItems(t: Translate, tabId: string, provider: Provider, job: DbObject): MenuItem[] {
  if (!jobStatements(provider, [job], 'run').length) return [];
  const running = job.states?.includes('running');
  const disabled = job.states?.includes('disabled');
  const item = (action: JobAction, label: string, icon: ReactNode, danger = false): MenuItem => ({
    label,
    icon,
    danger,
    onClick: () =>
      void runTreeCommand(tabId, provider, {
        title: `${label.replace(/…$/, '')} — ${job.name}`,
        statements: jobStatements(provider, [job], action),
        refresh: { schema: job.schema, kinds: ['job'] },
        danger: danger || action === 'stop',
      }).then(() => {
        if (action === 'run') rereadJobs(tabId, job.schema);
      }),
  });
  return [
    running
      ? item('stop', t('treeCommands.stopJob'), <Square size={15} />)
      : item('run', t('treeCommands.runJob'), <Play size={15} />),
    disabled
      ? item('enable', t('treeCommands.enableJob'), <Power size={15} />)
      : item('disable', t('treeCommands.disableJob'), <PowerOff size={15} />),
    {
      label: t('treeCommands.jobsAdmin'),
      icon: <CalendarClock size={15} />,
      onClick: () => openAdministration(tabId, 'jobs'),
    },
    item('drop', t('treeCommands.dropJob'), <Trash2 size={15} />, true),
  ];
}

const BULK_ICONS: Record<BulkId, LucideIcon> = {
  recompile: Hammer,
  enableTriggers: Power,
  disableTriggers: PowerOff,
  enableConstraints: Power,
  validateConstraints: ShieldCheck,
  enableEvents: Power,
  enableJobs: Power,
  runJobs: Play,
  stopJobs: Square,
  rebuildIndexes: Wrench,
  refreshViews: RefreshCcw,
};

/** Actions groupées sur les objets que montre le filtre par état. */
export function bulkItems(
  t: Translate,
  tabId: string,
  provider: Provider,
  objects: DbObject[],
): MenuItem[] {
  return bulkCommands(provider, objects).flatMap((command) => {
    const Icon = BULK_ICONS[command.id];
    // La fenêtre de recompilation porte sur un schéma : une entrée pour chacun.
    const schemas = [...new Set(command.objects.map((o) => o.schema))];
    const parts =
      command.id === 'recompile' && schemas.length > 1
        ? schemas.map((schema) => ({
            ...command,
            objects: command.objects.filter((o) => o.schema === schema),
          }))
        : [command];
    return parts.map((part) => ({
      label: `${t(`treeCommands.bulk.${part.id}`, { count: part.objects.length })}${
        parts.length > 1 ? ` (${part.objects[0].schema})` : ''
      }`,
      icon: <Icon size={15} />,
      onClick: () => void runBulkCommand(tabId, provider, part),
    }));
  });
}

/** Menu d'un objet (table, déclencheur, index, contrainte, vue matérialisée). */
export function objectCommands(
  t: Translate,
  tabId: string,
  provider: Provider,
  object: DbObject,
): MenuItem[] {
  const { schema, name, parent } = object;
  switch (object.kind) {
    case 'table': {
      const stats = gatherStatsScript(provider, schema, name);
      return [
        ...tableTriggerItems(t, tabId, provider, schema, name),
        ...rebuildItems(t, tabId, provider, schema, name),
        stats && {
          label: t('treeCommands.gatherStats'),
          icon: <Gauge size={15} />,
          onClick: () =>
            void runTreeCommand(tabId, provider, {
              title: t('treeCommands.gatherStats'),
              statements: scriptStatements(provider, stats),
              refresh: { schema, kinds: [] },
            }),
        },
      ];
    }
    case 'trigger':
      if (!canDisableTrigger(provider) || (!parent && provider !== 'oracle')) return [];
      return togglePair(
        { enable: t('treeCommands.enableTrigger'), disable: t('treeCommands.disableTrigger') },
        (enabled) =>
          void runTreeCommand(tabId, provider, {
            title: `${t(enabled ? 'treeCommands.enableTrigger' : 'treeCommands.disableTrigger')} ${name}`,
            statements: toggleTriggers(provider, [object], enabled),
            refresh: { schema, kinds: ['trigger'], table: parent },
          }),
      );
    case 'index': {
      const statement = rebuildIndex(provider, schema, parent, name);
      return statement
        ? [
            {
              label: t('treeCommands.rebuildIndex'),
              icon: <Wrench size={15} />,
              onClick: () =>
                void runTreeCommand(tabId, provider, {
                  title: `${t('treeCommands.rebuildIndex')} ${name}`,
                  statements: [statement],
                  refresh: { schema, kinds: [] },
                }),
            },
          ]
        : [];
    }
    case 'job':
      return jobItems(t, tabId, provider, object);
    case 'event':
      if (!toggleEvents(provider, [object], true).length) return [];
      return togglePair(
        { enable: t('treeCommands.enableEvent'), disable: t('treeCommands.disableEvent') },
        (enabled) =>
          void runTreeCommand(tabId, provider, {
            title: `${t(enabled ? 'treeCommands.enableEvent' : 'treeCommands.disableEvent')} ${name}`,
            statements: toggleEvents(provider, [object], enabled),
            refresh: { schema, kinds: ['event'] },
          }),
      );
    case 'foreign-key':
    case 'constraint': {
      const validate =
        object.states?.includes('not-validated') &&
        !object.states.includes('disabled') &&
        validateConstraint(provider, schema, parent, name);
      const items: MenuItem[] = validate
        ? [
            {
              label: t('treeCommands.validateConstraint'),
              icon: <ShieldCheck size={15} />,
              onClick: () =>
                void runTreeCommand(tabId, provider, {
                  title: `${t('treeCommands.validateConstraint')} ${name}`,
                  statements: [validate],
                  refresh: { schema, kinds: [], table: parent },
                }),
            },
          ]
        : [];
      if (!toggleableConstraint(provider, object) || !parent) return items;
      return items.concat(
        togglePair(
          {
            enable: t('treeCommands.enableConstraint'),
            disable: t('treeCommands.disableConstraint'),
          },
          (enabled) =>
            void runTreeCommand(tabId, provider, {
              title: `${t(enabled ? 'treeCommands.enableConstraint' : 'treeCommands.disableConstraint')} ${name}`,
              statements: toggleConstraints(provider, schema, parent, [name], enabled),
              refresh: { schema, kinds: [], table: parent },
            }),
        ),
      );
    }
    case 'materialized-view': {
      const statement = refreshMaterializedView(provider, schema, name);
      return statement
        ? [
            {
              label: t('treeCommands.refreshView'),
              icon: <RefreshCcw size={15} />,
              onClick: () =>
                void runTreeCommand(tabId, provider, {
                  title: `${t('treeCommands.refreshView')} ${name}`,
                  statements: [statement],
                  refresh: { schema, kinds: [] },
                }),
            },
          ]
        : [];
    }
    default:
      return [];
  }
}

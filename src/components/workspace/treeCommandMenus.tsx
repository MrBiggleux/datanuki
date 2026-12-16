// Commandes d'administration des menus de l'arborescence (schéma, dossiers, sous-dossiers d'une
// table, objets) : recompiler les objets invalides, activer ou désactiver des déclencheurs et des
// contraintes, reconstruire des index, rafraîchir une vue matérialisée, recalculer des
// statistiques. Chaque entrée n'apparaît que pour une base qui sait le faire ; le SQL vient de
// `lib/treeCommands.ts`, son exécution confirmée de `lib/treeCommandActions.ts`.
//
// Astuce React : ces fonctions renvoient des données (libellé, icône, action), pas des
// composants : le menu les dessine. Pas de hook ici, elles s'appellent donc n'importe où, y
// compris dans un gestionnaire d'événement comme `onContextMenu`.

import { Gauge, Hammer, Power, PowerOff, RefreshCcw, Wrench } from 'lucide-react';
import type { Translate } from '../../i18n';
import { canDisableTrigger } from '../../lib/ddl/trigger';
import { COMPILE_TYPES } from '../../lib/invalidObjects';
import { gatherStatsScript } from '../../lib/tableStats';
import {
  canToggleConstraints,
  rebuildIndex,
  rebuildTableIndexes,
  refreshMaterializedView,
  toggleConstraints,
  toggleTableTriggers,
  toggleTriggers,
  toggleableConstraint,
} from '../../lib/treeCommands';
import {
  folderObjects,
  runTreeCommand,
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
    case 'foreign-key':
    case 'constraint':
      if (!toggleableConstraint(provider, object) || !parent) return [];
      return togglePair(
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
      );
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

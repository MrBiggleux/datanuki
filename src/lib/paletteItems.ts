// Entrées de la palette (issue #12), fabriquées à l'ouverture à partir de l'état du moment
// (jamais d'abonnement aux stores : la palette ne redessine rien d'autre). Objets : ceux déjà
// lus par l'auto-complétion des onglets connectés (tables, vues, routines), sans requête.

import { adminSupported } from './admin/model';
import { openAdministration } from './adminActions';
import { openDiagnosis } from './diagnosisActions';
import { modelerSupported, openModeler } from './modelerActions';
import { diagnosisSupported } from './diagnosis/tools';
import { t } from '../i18n';
import { PANEL_INFO } from '../components/workspace/dockMenu';
import { connectionTarget } from './format';
import { TOOL_PANELS } from './docking';
import { editorOf, formatInEditor } from './editors';
import { chooseDataFiles, openWorkbench } from './dataFileActions';
import { openNewDatabase } from './newDatabaseActions';
import { realEngine } from './backend';
import { isDataConnection } from './dataFiles';
import { openSqlFiles } from './fileActions';
import type { PaletteItem } from './palette';
import { allowChanges, restoreReadOnly } from './safeguards';
import { PROVIDER_DIALECTS } from './sql/dialect';
import { confirmCommit, disconnectTab, rollbackTransaction, setAutoCommit } from './transactions';
import type { DbObject, ObjectKind } from './types';
import { closeSheet, openTableDesign, openWorksheet, saveSheet } from './worksheetActions';
import { openSource, showData } from './actions';
import { foldEverything, unfoldEverything } from '../components/workspace/sqlFolding';
import { useAssist } from '../store/assist';
import { connectionById, useConnections } from '../store/connections';
import { useHelp } from '../store/help';
import { useLayout } from '../store/layout';
import { sheetTitle, useSessions } from '../store/sessions';
import { useSettings } from '../store/settings';
import { isEditorSheet, useTabs } from '../store/tabs';
import { useUi } from '../store/ui';
import { useWorksheets } from '../store/worksheets';
import { isMobile } from '../store/platform';

/** Objet ouvert depuis la palette : son onglet d'abord, puis son concepteur ou son code. */
function openObject(tabId: string, object: DbObject) {
  useTabs.getState().activate(tabId);
  if (object.kind === 'table') openTableDesign(tabId, object.schema, object.name);
  else void openSource(tabId, object);
}

/** Commandes : générales, puis celles de l'onglet actif (feuille, transaction, connexion). */
function commands(): PaletteItem[] {
  const ui = useUi.getState();
  const tabs = useTabs.getState();
  const active = tabs.tabs.find((tab) => tab.id === tabs.activeId);
  const connection = active?.connectionId ? connectionById(active.connectionId) : undefined;
  const session = active ? useSessions.getState().byTab[active.id] : undefined;
  const sheet = active?.sheets.find((s) => s.id === active.activeSheet);
  const command = (
    id: string,
    label: string,
    run: () => void | Promise<void>,
    extra: Partial<PaletteItem> = {},
  ): PaletteItem => ({ id: `cmd:${id}`, kind: 'command', label, run, ...extra });

  const list: PaletteItem[] = [
    command('new-connection', t('palette.commands.newConnection'), () =>
      ui.open({ kind: 'connection' }),
    ),
    command('import-connections', t('palette.commands.importConnections'), () =>
      ui.open({ kind: 'import-connections' }),
    ),
    ...(isMobile()
      ? []
      : [
          command('team-connections', t('collection.menu'), () => ui.open({ kind: 'collection' }), {
            keywords: 'team equipe tim shared partage collection connexions',
          }),
        ]),
    command('check-connections', t('palette.commands.checkConnections'), () =>
      ui.open({ kind: 'check-connections' }),
    ),
    command('home', t('palette.commands.home'), () => tabs.activate(null)),
    command('open-file', t('palette.commands.openFile'), () => void openSqlFiles(), {
      shortcut: 'open',
    }),
    command('new-database', t('newDatabase.menu'), () => openNewDatabase(), {
      keywords: 'create database sqlite duckdb postgres mysql sql server créer base',
    }),
    command('open-data-file', t('dataFiles.open'), () => void chooseDataFiles(), {
      keywords: 'csv json parquet excel xlsx duckdb data',
    }),
    command('open-workbench', t('dataFiles.workbenchOpen'), () => void openWorkbench(), {
      keywords: 'duckdb workbench local data atelier',
    }),
    command('settings', t('palette.commands.settings'), () => ui.open({ kind: 'settings' }), {
      shortcut: 'settings',
      keywords: 'settings preferences options',
    }),
    command('help', t('palette.commands.help'), () => useHelp.getState().show(), {
      shortcut: 'help',
    }),
    command('releases', t('palette.commands.releases'), () => useHelp.getState().show('releases')),
  ];
  if (active && realEngine && connection && isDataConnection(connection))
    list.push(
      command(
        'attach-database',
        t('attach.button'),
        () => ui.open({ kind: 'attach-database', tabId: active.id }),
        { keywords: 'attach postgres mysql sqlite duckdb join' },
      ),
    );

  // Panneaux ancrables : affichés, ou leur zone repliée (comme leurs raccourcis).
  const ai = useSettings.getState().aiEnabled && !useAssist.getState().policy.disabled;
  for (const panel of TOOL_PANELS) {
    if (panel === 'assistant' && !ai) continue;
    const info = PANEL_INFO[panel];
    list.push(
      command(
        `panel:${panel}`,
        t('palette.commands.panel', { name: t(info.label) }),
        () => useLayout.getState().toggle(panel),
        { shortcut: info.shortcut, keywords: 'panel panneau' },
      ),
    );
  }

  // Commandes de l'onglet actif (feuille, transaction, connexion) devant les générales.
  const general = list.length;
  const ordered = () => [...list.slice(general), ...list.slice(0, general)];
  if (!active) return ordered();
  list.push(
    command(
      'new-sheet',
      t('palette.commands.newSheet'),
      () => {
        tabs.addSheet(active.id);
      },
      {
        shortcut: 'newSheet',
      },
    ),
    command(
      'close-sheet',
      t('palette.commands.closeSheet'),
      () => closeSheet(active.id, active.activeSheet),
      { shortcut: 'closeSheet' },
    ),
    command(
      'save',
      t('palette.commands.save'),
      () => void saveSheet(active.id, active.activeSheet),
      {
        shortcut: 'save',
      },
    ),
    command(
      'save-as',
      t('palette.commands.saveAs'),
      () => void saveSheet(active.id, active.activeSheet, true),
      { shortcut: 'saveAs' },
    ),
  );
  if (sheet && isEditorSheet(sheet)) {
    const dialect = connection ? PROVIDER_DIALECTS[connection.provider] : (sheet.dialect ?? 'sql');
    list.push(
      command(
        'format',
        t('palette.commands.format'),
        () => {
          const view = editorOf(sheet.id);
          if (view) void formatInEditor(view, dialect, true);
        },
        { keywords: 'format formatter sql' },
      ),
      command(
        'foldAll',
        t('palette.commands.foldAll'),
        () => {
          const view = editorOf(sheet.id);
          if (view) foldEverything(view);
        },
        { shortcut: 'foldAll', keywords: 'fold collapse replier' },
      ),
      command(
        'unfoldAll',
        t('palette.commands.unfoldAll'),
        () => {
          const view = editorOf(sheet.id);
          if (view) unfoldEverything(view);
        },
        { shortcut: 'unfoldAll', keywords: 'unfold expand deplier' },
      ),
    );
  }
  if (!connection) return ordered();
  const connected = session?.status === 'connected';
  if (connected) {
    const autoCommit = session?.autoCommit ?? useSettings.getState().autoCommit;
    list.push(
      command('commit', t('palette.commands.commit'), () => void confirmCommit(active.id), {
        shortcut: 'commit',
      }),
      command(
        'rollback',
        t('palette.commands.rollback'),
        () => void rollbackTransaction(active.id),
        { shortcut: 'rollback' },
      ),
      command(
        'auto-commit',
        t(autoCommit ? 'palette.commands.manualCommit' : 'palette.commands.autoCommit'),
        () => void setAutoCommit(active.id, !autoCommit),
        { keywords: 'commit transaction auto manuel manual' },
      ),
      command('disconnect', t('palette.commands.disconnect'), () => void disconnectTab(active.id)),
    );
    if (adminSupported(connection.provider))
      list.push(
        command('admin', t('admin.menu'), () => openAdministration(active.id), {
          keywords: 'administration dba parameters paramètres users utilisateurs roles rôles',
          icon: 'admin',
        }),
      );
    if (ai && modelerSupported(connection.provider))
      list.push(
        command(
          'modeler',
          t('modeler.menu'),
          () => openModeler(active.id, active.schema || session?.info?.server.defaultSchema || ''),
          {
            keywords: 'model modèle modéliser design schema schéma table ai ia create créer',
            icon: 'modeler',
          },
        ),
      );
    if (ai && diagnosisSupported(connection.provider))
      list.push(
        command(
          'diagnosis',
          t('diagnosis.menu'),
          () =>
            openDiagnosis(active.id, active.schema || session?.info?.server.defaultSchema || ''),
          { keywords: 'diagnosis diagnostic slow lent ai ia dba', icon: 'diagnosis' },
        ),
      );
  } else {
    list.push(
      command(
        'connect',
        t('palette.commands.connect'),
        () => void useSessions.getState().ensure(active.id),
      ),
    );
  }
  if (connection.readOnly)
    list.push(
      session?.writableUntil
        ? command('relock', t('safeguards.relock'), () => void restoreReadOnly(active.id))
        : command('unlock', t('palette.commands.unlock'), () => void allowChanges(active.id)),
    );
  return ordered();
}

/** Connexions enregistrées : ouvertes dans un onglet (celui déjà ouvert, sinon un nouveau). */
function connections(): PaletteItem[] {
  return useConnections.getState().list.map((c) => ({
    id: `cn:${c.id}`,
    kind: 'connection',
    label: c.name,
    detail: connectionTarget(c),
    keywords: [c.folder, ...(c.tags ?? [])].filter(Boolean).join(' '),
    icon: c.provider,
    run: () => {
      useTabs.getState().open(c.id);
    },
  }));
}

/** Feuilles des onglets ouverts. */
function sheets(): PaletteItem[] {
  const { tabs } = useTabs.getState();
  return tabs.flatMap((tab) => {
    const where = tab.connectionId
      ? (connectionById(tab.connectionId)?.name ?? '')
      : t('files.tab');
    return tab.sheets.map((sheet) => ({
      id: `sh:${tab.id}:${sheet.id}`,
      kind: 'sheet' as const,
      label: sheetTitle(sheet.title),
      detail: where,
      icon: sheet.diagramId
        ? 'diagram'
        : sheet.design
          ? 'table'
          : sheet.dependencies
            ? 'dependencies'
            : sheet.checkup
              ? 'checkup'
              : sheet.admin
                ? 'admin'
                : sheet.diagnosis
                  ? 'diagnosis'
                  : sheet.modeler
                    ? 'modeler'
                    : 'sheet',
      run: () => {
        const store = useTabs.getState();
        store.activate(tab.id);
        store.activateSheet(tab.id, sheet.id);
      },
    }));
  });
}

/** Feuilles enregistrées (liste lue à l'ouverture de l'application). */
function worksheets(): PaletteItem[] {
  return useWorksheets.getState().list.map((w) => ({
    id: `ws:${w.id}`,
    kind: 'worksheet',
    label: w.name,
    detail: [connectionById(w.connectionId)?.name, w.folder].filter(Boolean).join(' › '),
    icon: 'worksheet',
    run: () => openWorksheet(w),
  }));
}

/** Objets déjà connus des onglets connectés : tables et vues, routines et packages. */
function objects(): PaletteItem[] {
  const { tabs } = useTabs.getState();
  const byTab = useSessions.getState().byTab;
  const items: PaletteItem[] = [];
  const seen = new Set<string>();
  for (const tab of tabs) {
    const session = byTab[tab.id];
    if (!tab.connectionId || session?.status !== 'connected') continue;
    // Une connexion ouverte dans deux onglets : ses objets une fois.
    const name = connectionById(tab.connectionId)?.name ?? '';
    const add = (object: DbObject) => {
      const id = `ob:${tab.connectionId}:${object.schema}.${object.name}:${object.kind}`;
      if (seen.has(id)) return;
      seen.add(id);
      items.push({
        id,
        kind: 'object',
        label: `${object.schema}.${object.name}`,
        detail: name,
        keywords: object.kind,
        icon: object.kind,
        run: () => openObject(tab.id, object),
        // Tables et vues : Maj+Entrée lit leurs données dans la feuille de l'onglet.
        ...(object.kind === 'table' || object.kind === 'view'
          ? {
              alt: () => {
                useTabs.getState().activate(tab.id);
                return showData(tab.id, object);
              },
            }
          : {}),
      });
    };
    for (const [schema, tables] of Object.entries(session.completion)) {
      for (const table of tables) {
        if (!table.system) add({ schema, name: table.table, kind: table.kind });
      }
    }
    for (const [schema, routines] of Object.entries(session.routines ?? {})) {
      for (const routine of routines) {
        // Membres d'un package : le package seul (son code les contient).
        if (!routine.package) add({ schema, name: routine.name, kind: routine.kind as ObjectKind });
      }
    }
  }
  return items;
}

/** Toutes les entrées de la palette, dans l'état du moment. */
export function paletteItems(): PaletteItem[] {
  // Feuilles enregistrées pas encore lues : demandées pour la prochaine ouverture.
  if (useWorksheets.getState().list.length === 0)
    void useWorksheets
      .getState()
      .load()
      .catch(() => undefined);
  return [...commands(), ...sheets(), ...connections(), ...objects(), ...worksheets()];
}

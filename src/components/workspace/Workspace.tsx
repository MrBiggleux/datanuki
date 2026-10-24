import { AnimatePresence, motion } from 'motion/react';
import {
  Braces,
  CheckCheck,
  CircleStop,
  Copy,
  Database,
  FileCode2,
  FileInput,
  FileText,
  Gauge,
  Hand,
  ListVideo,
  Network,
  Pencil,
  Play,
  Plug,
  Plus,
  RefreshCw,
  Save,
  SaveAll,
  Timer,
  TriangleAlert,
  Undo2,
  Unlink,
  Unplug,
  X,
  Zap,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { cancelRun, explain, runStatements, switchSchema } from '../../lib/actions';
import { backend } from '../../lib/backend';
import { editorOf, insertIntoSheet, statementsToRun } from '../../lib/editors';
import {
  attachToConnection,
  detachFromConnection,
  openSqlFiles,
  saveSheetToFile,
} from '../../lib/fileActions';
import { DIALECTS, PROVIDER_DIALECTS, type Dialect } from '../../lib/sql/dialect';
import { shortcutText, withShortcut } from '../../lib/shortcuts';
import { applyRename, closeSheet, isDirty, saveSheet } from '../../lib/worksheetActions';
import { commitTransaction, rollbackTransaction, setAutoCommit } from '../../lib/transactions';
import type { SavedConnection } from '../../lib/types';
import { useConnections } from '../../store/connections';
import { useLayout } from '../../store/layout';
import { useSettings } from '../../store/settings';
import { EMPTY_RESULTS, useResults } from '../../store/results';
import { sheetTitle, useSessions } from '../../store/sessions';
import { useTabs, type SessionTab, type Sheet } from '../../store/tabs';
import { errorText } from '../../store/toasts';
import { EMPTY_TREE, useTree } from '../../store/tree';
import { useUi } from '../../store/ui';
import { useWorksheets } from '../../store/worksheets';
import { openMenu } from '../Menu';
import { connectionColor, ObjectIcon, ProviderBadge } from '../objectIcons';
import { Splitter } from '../Splitter';
import { Spinner } from '../ui';
import { ObjectTree } from './ObjectTree';
import { ResultsPanel } from './ResultsPanel';
import { SqlEditor, type EditorActions } from './SqlEditor';
import { WorksheetList } from './WorksheetList';
import { DiagramList } from './DiagramList';
import { DiagramView } from '../diagram/DiagramView';
import { renameDiagram } from '../../lib/diagramActions';
import { useDiagrams } from '../../store/diagrams';

/** Espace de travail d'un onglet : celui d'une connexion, ou l'onglet « Fichiers ». */
export function Workspace({ tab, active }: { tab: SessionTab; active: boolean }) {
  // Astuce React : deux composants plutôt qu'un `if` au milieu des hooks — un composant doit
  // appeler les mêmes hooks, dans le même ordre, à chaque rendu.
  return tab.connectionId === null ? (
    <FilesWorkspace tab={tab} active={active} />
  ) : (
    <ConnectionWorkspace tab={tab} active={active} />
  );
}

/** Espace de travail d'une connexion : arborescence, feuilles SQL, résultats. */
function ConnectionWorkspace({ tab, active }: { tab: SessionTab; active: boolean }) {
  const t = useT();
  const connection = useConnections((s) => s.list.find((c) => c.id === tab.connectionId));
  const session = useSessions((s) => s.byTab[tab.id]);
  const treeWidth = useLayout((s) => s.sizes.tree);
  const resultsHeight = useLayout((s) => s.sizes.results);
  const mainRef = useRef<HTMLDivElement>(null);
  const [sidebarView, setSidebarView] = useState<SidebarView>('objects');
  const [mainHeight, setMainHeight] = useState(800);

  // Connexion à l'affichage de l'onglet (sessions restaurées au lancement comprises).
  useEffect(() => {
    // Seulement une session jamais ouverte : après « Se déconnecter », l'onglet reste
    // déconnecté jusqu'à une reconnexion demandée (bouton, exécution d'une requête).
    if (active && connection && (!session || session.status === 'idle')) {
      void useSessions.getState().ensure(tab.id);
    }
  }, [active, connection, session, tab.id]);

  // Le panneau des résultats laisse toujours un peu de place à l'éditeur.
  useLayoutEffect(() => {
    const element = mainRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setMainHeight(entry.contentRect.height));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  if (!connection) return null;
  const maxResults = Math.max(120, mainHeight - 170);
  const shownResults = Math.min(resultsHeight, maxResults);
  const sheet = tab.sheets.find((s) => s.id === tab.activeSheet) ?? tab.sheets[0];
  const color = connectionColor(connection.color);

  return (
    <div
      className="workspace"
      style={color ? ({ '--conn': color } as React.CSSProperties) : undefined}
    >
      <aside className="ws-sidebar" style={{ width: treeWidth }}>
        <div className="ws-connection">
          <ProviderBadge provider={connection.provider} size={30} />
          <div className="grow">
            <div className="ws-connection-name ellipsis">{connection.name}</div>
            <div
              className="ws-connection-version faint ellipsis"
              title={session?.info?.server.version}
            >
              {session?.info?.server.version ?? t(`app.status.${session?.status ?? 'idle'}`)}
            </div>
          </div>
        </div>
        <SidebarSwitch tab={tab} view={sidebarView} onChange={setSidebarView} />
        {sidebarView === 'worksheets' ? (
          <WorksheetList tab={tab} />
        ) : sidebarView === 'diagrams' ? (
          <DiagramList tab={tab} />
        ) : session?.status === 'connected' ? (
          <ObjectTree tabId={tab.id} provider={connection.provider} />
        ) : (
          <div className="ws-tree-placeholder">
            {session?.status === 'connecting' && <Spinner size={16} />}
            {session?.status === 'disconnected' && (
              <button
                type="button"
                className="btn small"
                onClick={() => void useSessions.getState().ensure(tab.id)}
              >
                <Plug size={14} /> {t('workspace.status.reconnect')}
              </button>
            )}
          </div>
        )}
      </aside>
      <Splitter panel="tree" edge="end" />
      <section className="ws-main" ref={mainRef}>
        <SheetBar tab={tab} connection={connection} />
        <DisconnectedBanner tab={tab} connection={connection} />
        <div className="ws-editors">
          {tab.sheets.map((s) =>
            s.diagramId ? (
              // Astuce React : les diagrammes restent montés comme les éditeurs (structure
              // chargée, position du plan gardée) ; seul l'affichage bascule.
              <div key={s.id} className="sheet-editor" hidden={!(s.id === sheet.id && active)}>
                <DiagramView
                  tab={tab}
                  diagramId={s.diagramId}
                  provider={connection.provider}
                  visible={s.id === sheet.id && active}
                />
              </div>
            ) : (
              <SheetEditor
                key={s.id}
                tab={tab}
                sheet={s}
                dialect={PROVIDER_DIALECTS[connection.provider]}
                visible={s.id === sheet.id && active}
              />
            ),
          )}
          <ConnectionOverlay tab={tab} connection={connection} />
        </div>
        {/* Diagramme : pas de résultats, toute la hauteur pour le plan. */}
        {!sheet.diagramId && (
          <>
            <Splitter
              panel="results"
              edge="start"
              orientation="horizontal"
              max={maxResults}
              current={shownResults}
            />
            <div className="ws-results" style={{ height: shownResults }}>
              <ResultsPanel
                tabId={tab.id}
                sheetId={sheet.id}
                connectionId={connection.id}
                sheetTitle={sheet.title}
                onRerun={(sql) => void runStatements(tab.id, sheet.id, [sql])}
                onInsert={(sql) => insertIntoSheet(tab.id, sql)}
              />
            </div>
          </>
        )}
      </section>
    </div>
  );
}

type SidebarView = 'objects' | 'worksheets' | 'diagrams';

/** Bascule de la barre latérale : arborescence des objets ou feuilles enregistrées. */
function SidebarSwitch({
  tab,
  view,
  onChange,
}: {
  tab: SessionTab;
  view: SidebarView;
  onChange: (view: SidebarView) => void;
}) {
  const t = useT();
  const count = useWorksheets(
    (s) => s.list.filter((w) => w.connectionId === tab.connectionId).length,
  );
  const diagrams = useDiagrams(
    (s) => s.list.filter((d) => d.connectionId === tab.connectionId).length,
  );
  return (
    <div className="sidebar-switch" role="tablist">
      {(['objects', 'worksheets', 'diagrams'] as const).map((id) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={view === id}
          className={`sidebar-switch-item${view === id ? ' active' : ''}`}
          onClick={() => onChange(id)}
        >
          {/* Astuce React : un `layoutId` propre à l'onglet, sinon les pastilles des onglets cachés s'animeraient aussi. */}
          {view === id && (
            <motion.span
              layoutId={`sidebar-pill-${tab.id}`}
              layoutDependency={view}
              className="sidebar-pill"
            />
          )}
          {id === 'objects' ? (
            <Database size={13} />
          ) : id === 'worksheets' ? (
            <FileCode2 size={13} />
          ) : (
            <Network size={13} />
          )}
          <span>{t(`worksheets.views.${id}`)}</span>
          {id === 'worksheets' && count > 0 && <span className="tree-count">{count}</span>}
          {id === 'diagrams' && diagrams > 0 && <span className="tree-count">{diagrams}</span>}
        </button>
      ))}
    </div>
  );
}

/**
 * Onglets des feuilles (avec leurs menus) et boutons « nouvelle feuille » / « ouvrir un
 * fichier » : communs aux onglets de connexion et à l'onglet « Fichiers ».
 */
function SheetTabs({ tab }: { tab: SessionTab }) {
  const t = useT();
  const sheet = tab.sheets.find((s) => s.id === tab.activeSheet) ?? tab.sheets[0];
  const [renaming, setRenaming] = useState<string | null>(null);
  const store = useTabs.getState();
  return (
    <div className="sheet-tabs" role="tablist">
      <AnimatePresence initial={false}>
        {tab.sheets.map((s) => {
          const selected = s.id === sheet.id;
          const title = sheetTitle(s.title);
          return (
            <motion.div
              key={s.id}
              layout="position"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95 }}
              transition={{ duration: 0.14 }}
              className={`sheet-tab${selected ? ' active' : ''}`}
              role="tab"
              aria-selected={selected}
              onClick={() => store.activateSheet(tab.id, s.id)}
              onAuxClick={(e) => e.button === 1 && closeSheet(tab.id, s.id)}
              onDoubleClick={() => setRenaming(s.id)}
              onContextMenu={(e) =>
                openMenu(e, [
                  // Diagramme : enregistré automatiquement, sans SQL à copier ni à détacher.
                  !s.diagramId && {
                    label: tab.connectionId ? t('worksheets.save') : t('common.save'),
                    icon: <Save size={15} />,
                    shortcut: shortcutText('save', t),
                    onClick: () => void saveSheet(tab.id, s.id),
                  },
                  !s.diagramId && {
                    label:
                      s.file || !tab.connectionId ? t('files.saveTitle') : t('worksheets.saveAs'),
                    icon: <SaveAll size={15} />,
                    shortcut: shortcutText('saveAs', t),
                    onClick: () => void saveSheet(tab.id, s.id, true),
                  },
                  !s.file &&
                    !s.diagramId &&
                    !!tab.connectionId && {
                      label: t('files.saveToFile'),
                      icon: <FileText size={15} />,
                      onClick: () => void saveSheetToFile(tab.id, s.id, true),
                    },
                  '-',
                  s.diagramId
                    ? null
                    : tab.connectionId
                      ? {
                          label: t('files.detach'),
                          icon: <Unlink size={15} />,
                          onClick: () => detachFromConnection(tab.id, s.id),
                        }
                      : {
                          label: t('files.attach'),
                          icon: <Plug size={15} />,
                          onClick: () => void attachToConnection(tab.id, s.id),
                        },
                  {
                    label: t('workspace.sheets.rename'),
                    icon: <Pencil size={15} />,
                    onClick: () => setRenaming(s.id),
                  },
                  !s.diagramId && {
                    label: t('workspace.sheets.duplicate'),
                    icon: <Plus size={15} />,
                    onClick: () => store.addSheet(tab.id, { sql: s.sql, dialect: s.dialect }),
                  },
                  s.file &&
                    backend.filesByPath && {
                      label: t('workspace.sheets.copyPath'),
                      icon: <Copy size={15} />,
                      onClick: () => void navigator.clipboard.writeText(s.file!.path),
                    },
                  '-',
                  {
                    label: t('workspace.sheets.close'),
                    icon: <X size={15} />,
                    onClick: () => closeSheet(tab.id, s.id),
                  },
                  {
                    label: t('workspace.sheets.closeOthers'),
                    onClick: () => store.closeOtherSheets(tab.id, s.id),
                  },
                ])
              }
              title={
                s.file
                  ? t('files.linked', {
                      path: s.file.path,
                      encoding: t(`files.encodings.${s.file.encoding}`),
                    })
                  : title
              }
            >
              {s.source ? (
                <ObjectIcon kind={s.source.kind as never} size={13} />
              ) : s.diagramId ? (
                <Network size={13} className="sheet-icon diagram" />
              ) : s.file ? (
                <FileText size={13} className="sheet-icon file" />
              ) : (
                <FileCode2 size={13} className="sheet-icon" />
              )}
              {renaming === s.id ? (
                <input
                  className="sheet-rename"
                  autoFocus
                  defaultValue={title}
                  onClick={(e) => e.stopPropagation()}
                  onBlur={(e) => {
                    const value = e.target.value.trim();
                    if (value && value !== title) {
                      store.updateSheet(tab.id, s.id, { title: value });
                      // Feuille enregistrée : le nouveau nom est enregistré aussi.
                      const saved = useWorksheets.getState().list.find((w) => w.id === s.savedId);
                      if (saved) void applyRename(saved, value);
                      // Diagramme : renommé aussi.
                      const diagram = useDiagrams.getState().list.find((d) => d.id === s.diagramId);
                      if (diagram) void renameDiagram(diagram, value);
                    }
                    setRenaming(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur();
                    if (e.key === 'Escape') setRenaming(null);
                  }}
                />
              ) : (
                <span className="ellipsis">{title}</span>
              )}
              {isDirty(s) && (
                <span className="sheet-dirty" title={t('worksheets.unsaved')} aria-hidden />
              )}
              <button
                type="button"
                className="tab-close"
                aria-label={t('workspace.sheets.close')}
                onClick={(e) => {
                  e.stopPropagation();
                  closeSheet(tab.id, s.id);
                }}
              >
                <X size={12} />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
      <button
        type="button"
        className="icon-btn small"
        title={withShortcut(t('workspace.sheets.new'), 'newSheet', t)}
        onClick={() => store.addSheet(tab.id)}
      >
        <Plus size={14} />
      </button>
      <button
        type="button"
        className="icon-btn small"
        title={withShortcut(t('files.open'), 'open', t)}
        onClick={() => void openSqlFiles(tab.connectionId)}
      >
        <FileInput size={14} />
      </button>
    </div>
  );
}

/** Onglets des feuilles et barre d'outils d'exécution. */
function SheetBar({ tab, connection }: { tab: SessionTab; connection: SavedConnection }) {
  const t = useT();
  const sheet = tab.sheets.find((s) => s.id === tab.activeSheet) ?? tab.sheets[0];
  const running = useResults((s) => (s.bySheet[sheet.id] ?? EMPTY_RESULTS).running);
  // Déconnecté : exécuter reconnecte d'abord (comme Ctrl+Entrée dans l'éditeur).
  const connected = useSessions((s) => {
    const status = s.byTab[tab.id]?.status;
    return status === 'connected' || status === 'disconnected';
  });
  const schemas = useTree((s) => (s.byTab[tab.id] ?? EMPTY_TREE).schemas?.items ?? NO_SCHEMAS);

  const run = (all: boolean) => {
    const view = editorOf(sheet.id);
    if (!view) return;
    const statements = statementsToRun(view, PROVIDER_DIALECTS[connection.provider], all);
    void runStatements(
      tab.id,
      sheet.id,
      statements.map((s) => s.text),
    );
  };
  const plan = (analyze: boolean) => {
    const view = editorOf(sheet.id);
    if (!view) return;
    const [statement] = statementsToRun(view, PROVIDER_DIALECTS[connection.provider], false);
    if (statement) void explain(tab.id, sheet.id, statement.text, analyze);
  };

  return (
    <div className="sheet-bar">
      <SheetTabs tab={tab} />
      <div className="sheet-toolbar">
        {/* Diagramme : ses propres outils, pas d’exécution. */}
        {!sheet.diagramId && (
          <>
            <button
              type="button"
              className="btn small primary run-btn"
              disabled={!connected || running}
              onClick={() => run(false)}
              title={withShortcut(t('workspace.toolbar.run'), 'run', t)}
            >
              <Play size={14} /> <span className="toolbar-label">{t('workspace.toolbar.run')}</span>
            </button>
            <button
              type="button"
              className="icon-btn"
              disabled={!connected || running}
              onClick={() => run(true)}
              title={withShortcut(t('workspace.toolbar.runScript'), 'runScript', t)}
            >
              <ListVideo size={16} />
            </button>
            <button
              type="button"
              className="icon-btn"
              disabled={!connected}
              onClick={() => plan(false)}
              title={withShortcut(t('workspace.toolbar.explain'), 'explain', t)}
            >
              <Gauge size={16} />
            </button>
            <button
              type="button"
              className="icon-btn"
              disabled={!connected || running}
              onClick={() => plan(true)}
              title={withShortcut(t('workspace.toolbar.analyze'), 'analyze', t)}
            >
              <Timer size={16} />
            </button>
            <button
              type="button"
              className={`icon-btn${isDirty(sheet) ? ' dirty' : ''}`}
              onClick={() => void saveSheet(tab.id, sheet.id)}
              title={withShortcut(t('worksheets.save'), 'save', t)}
            >
              <Save size={16} />
            </button>
            <TransactionControls tabId={tab.id} sheetId={sheet.id} running={running} />
            <AnimatePresence>
              {running && (
                <motion.button
                  type="button"
                  className="icon-btn cancel-btn"
                  initial={{ opacity: 0, scale: 0.8 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.8 }}
                  onClick={() => void cancelRun(tab.id)}
                  title={withShortcut(t('workspace.toolbar.cancel'), 'cancel', t)}
                >
                  <CircleStop size={16} />
                </motion.button>
              )}
            </AnimatePresence>
          </>
        )}
        {schemas.length > 0 && (
          <label className="schema-select" title={t('workspace.toolbar.schema')}>
            <Database size={13} />
            <select
              value={tab.schema ?? ''}
              onChange={(e) => void switchSchema(tab.id, e.target.value)}
            >
              {schemas.map((s) => (
                <option key={s.name} value={s.name}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
    </div>
  );
}

/**
 * Transaction de l'onglet : validation automatique ou manuelle, valider, annuler ; une
 * pastille signale les modifications non validées.
 *
 * Astuce React : le composant lit deux valeurs simples du store (`autoCommit`,
 * `transaction`) avec deux sélecteurs ; il ne se redessine que si l'une d'elles change, pas à
 * chaque mise à jour de la session (auto-complétion chargée, schéma…).
 */
function TransactionControls({
  tabId,
  sheetId,
  running,
}: {
  tabId: string;
  sheetId: string;
  running: boolean;
}) {
  const t = useT();
  const connected = useSessions((s) => s.byTab[tabId]?.status === 'connected');
  const defaultAutoCommit = useSettings((s) => s.autoCommit);
  const autoCommit = useSessions((s) => s.byTab[tabId]?.autoCommit) ?? defaultAutoCommit;
  const open = useSessions((s) => !!s.byTab[tabId]?.transaction);
  return (
    <div className="tx-controls">
      <button
        type="button"
        className={`tx-mode${autoCommit ? '' : ' manual'}`}
        disabled={running}
        aria-pressed={!autoCommit}
        onClick={() => void setAutoCommit(tabId, !autoCommit)}
        title={t(
          autoCommit ? 'workspace.transaction.autoCommitOn' : 'workspace.transaction.autoCommitOff',
        )}
      >
        {autoCommit ? <Zap size={13} /> : <Hand size={13} />}
        <span>{t(autoCommit ? 'workspace.transaction.auto' : 'workspace.transaction.manual')}</span>
      </button>
      <button
        type="button"
        className={`icon-btn tx-commit${open ? ' pending' : ''}`}
        disabled={!connected || running}
        onClick={() => void commitTransaction(tabId, sheetId)}
        title={`${withShortcut(t('workspace.transaction.commit'), 'commit', t)}${open ? ` — ${t('workspace.transaction.open')}` : ''}`}
      >
        <CheckCheck size={16} />
        <AnimatePresence>
          {open && (
            <motion.span
              className="tx-dot"
              initial={{ scale: 0 }}
              animate={{ scale: 1 }}
              exit={{ scale: 0 }}
            />
          )}
        </AnimatePresence>
      </button>
      <button
        type="button"
        className="icon-btn"
        disabled={!connected || running}
        onClick={() => void rollbackTransaction(tabId, sheetId)}
        title={withShortcut(t('workspace.transaction.rollback'), 'rollback', t)}
      >
        <Undo2 size={16} />
      </button>
    </div>
  );
}

/** Éditeur d'une feuille (monté tant que la feuille existe : historique d'annulation gardé). */
function SheetEditor({
  tab,
  sheet,
  dialect,
  visible,
}: {
  tab: SessionTab;
  sheet: Sheet;
  dialect: Dialect;
  visible: boolean;
}) {
  const tables = useSessions((s) => s.byTab[tab.id]?.completion[tab.schema ?? ''] ?? NO_TABLES);
  // Sans connexion, exécuter (Ctrl+Entrée, F5…) propose d'associer le fichier à une connexion.
  const attach = () => void attachToConnection(tab.id, sheet.id);
  const actions: EditorActions = tab.connectionId
    ? {
        run: (statements) =>
          void runStatements(
            tab.id,
            sheet.id,
            statements.map((s) => s.text),
          ),
        explain: (sql, analyze) => void explain(tab.id, sheet.id, sql, analyze),
        cancel: () => void cancelRun(tab.id),
        commit: () => void commitTransaction(tab.id, sheet.id),
        rollback: () => void rollbackTransaction(tab.id, sheet.id),
      }
    : { run: attach, explain: attach, cancel: () => undefined };

  // Une feuille qui redevient visible : CodeMirror remesure et reprend le focus.
  useEffect(() => {
    if (!visible) return;
    const view = editorOf(sheet.id);
    view?.requestMeasure();
    view?.focus();
  }, [visible, sheet.id]);

  return (
    <div className="sheet-editor" hidden={!visible}>
      <SqlEditor
        sheetId={sheet.id}
        sql={sheet.sql}
        initialSelection={sheet.selection}
        dialect={dialect}
        tables={tables}
        defaultSchema={tab.schema}
        actions={actions}
        onChange={(sql, selection) =>
          useTabs.getState().updateSheet(tab.id, sheet.id, { sql, selection })
        }
      />
    </div>
  );
}

/**
 * Onglet « Fichiers » : scripts ouverts sans connexion, avec la coloration de leur dialecte.
 * Pas d'arborescence ni de résultats ; « Associer à une connexion… » les passe dans l'onglet
 * d'une connexion pour les exécuter.
 */
function FilesWorkspace({ tab, active }: { tab: SessionTab; active: boolean }) {
  const t = useT();
  const sheet = tab.sheets.find((s) => s.id === tab.activeSheet) ?? tab.sheets[0];
  const dialect = sheet.dialect ?? 'sql';
  const lines = sheet.sql ? sheet.sql.split('\n').length : 0;
  return (
    <div className="workspace files-workspace">
      <section className="ws-main">
        <div className="sheet-bar">
          <SheetTabs tab={tab} />
          <div className="sheet-toolbar">
            <label className="schema-select dialect-select" title={t('files.dialect')}>
              <Braces size={13} />
              <select
                value={dialect}
                onChange={(e) =>
                  useTabs
                    .getState()
                    .updateSheet(tab.id, sheet.id, { dialect: e.target.value as Dialect })
                }
              >
                {DIALECTS.map((d) => (
                  <option key={d} value={d}>
                    {t(`files.dialects.${d}`)}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className={`icon-btn${isDirty(sheet) ? ' dirty' : ''}`}
              onClick={() => void saveSheet(tab.id, sheet.id)}
              title={withShortcut(t('common.save'), 'save', t)}
            >
              <Save size={16} />
            </button>
            <button
              type="button"
              className="btn small primary"
              onClick={() => void attachToConnection(tab.id, sheet.id)}
              title={withShortcut(t('files.run'), 'run', t)}
            >
              <Plug size={14} /> <span className="toolbar-label">{t('files.attach')}</span>
            </button>
          </div>
        </div>
        <div className="ws-editors">
          {tab.sheets.map((s) => (
            <SheetEditor
              key={s.id}
              tab={tab}
              sheet={s}
              dialect={s.dialect ?? 'sql'}
              visible={s.id === sheet.id && active}
            />
          ))}
        </div>
        <footer className="files-status">
          <span className="files-status-hint">
            <Unplug size={13} /> {t('files.noConnectionHint')}
          </span>
          <span className="grow" />
          {sheet.file && (
            <span className="mono ellipsis" title={sheet.file.path}>
              {sheet.file.path}
            </span>
          )}
          {sheet.file && <span>{t(`files.encodings.${sheet.file.encoding}`)}</span>}
          <span>{t(`files.dialects.${dialect}`)}</span>
          <span>{t('files.lines', { count: lines })}</span>
        </footer>
      </section>
    </div>
  );
}

// Astuce React (zustand) : un sélecteur doit renvoyer la même référence si rien ne change ;
// un `[]` créé à chaque appel ferait redessiner le composant sans fin.
const NO_TABLES: never[] = [];
const NO_SCHEMAS: never[] = [];

/** Session fermée : bandeau discret, les feuilles restent modifiables. */
function DisconnectedBanner({ tab, connection }: { tab: SessionTab; connection: SavedConnection }) {
  const t = useT();
  const disconnected = useSessions((s) => s.byTab[tab.id]?.status === 'disconnected');
  return (
    <AnimatePresence initial={false}>
      {disconnected && (
        <motion.div
          className="disconnected-banner"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ duration: 0.16 }}
        >
          <Unplug size={14} />
          <span className="grow">
            {t('workspace.status.disconnected', { name: connection.name })}
          </span>
          <button
            type="button"
            className="btn small"
            onClick={() => void useSessions.getState().ensure(tab.id)}
          >
            <Plug size={14} /> {t('workspace.status.reconnect')}
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Connexion en cours ou en échec : par-dessus l'éditeur. */
function ConnectionOverlay({ tab, connection }: { tab: SessionTab; connection: SavedConnection }) {
  const t = useT();
  const session = useSessions((s) => s.byTab[tab.id]);
  const status = session?.status ?? 'idle';
  return (
    <AnimatePresence>
      {(status === 'connecting' || status === 'error') && (
        <motion.div
          className="connection-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <motion.div
            className={`connection-card-status ${status}`}
            initial={{ y: 8, scale: 0.98 }}
            animate={{ y: 0, scale: 1 }}
          >
            {status === 'connecting' ? (
              <>
                <Spinner size={20} />
                <span>{t('workspace.status.connecting', { name: connection.name })}</span>
              </>
            ) : (
              <>
                <TriangleAlert size={20} />
                <strong>{t('workspace.status.failed', { name: connection.name })}</strong>
                <pre>{errorText(session?.error)}</pre>
                <div className="overlay-actions">
                  <button
                    type="button"
                    className="btn"
                    onClick={() => useUi.getState().open({ kind: 'connection', connection })}
                  >
                    <Pencil size={14} /> {t('workspace.status.edit')}
                  </button>
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => {
                      useSessions.setState((s) => ({
                        byTab: { ...s.byTab, [tab.id]: { status: 'idle', completion: {} } },
                      }));
                      void useSessions.getState().ensure(tab.id);
                    }}
                  >
                    <RefreshCw size={14} /> {t('workspace.status.retry')}
                  </button>
                </div>
              </>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

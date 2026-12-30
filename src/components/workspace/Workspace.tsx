import { TableDesigner } from '../designer/TableDesigner';
import { AnimatePresence, motion } from 'motion/react';
import {
  BookOpenCheck,
  Braces,
  BrickWallShield,
  CheckCheck,
  ChevronDown,
  ChevronsDown,
  Rows3,
  CircleStop,
  Copy,
  Database,
  FileCode2,
  FileInput,
  FileText,
  FlaskConical,
  Gauge,
  Hand,
  MessageSquareText,
  MessagesSquare,
  Layers,
  ListVideo,
  Network,
  PanelsTopLeft,
  Pencil,
  Play,
  Plug,
  Plus,
  RefreshCw,
  Save,
  SaveAll,
  Sparkles,
  TextSearch,
  Timer,
  RotateCcw,
  TriangleAlert,
  Undo2,
  Unlink,
  Unplug,
  X,
  Zap,
  LockOpen,
  Lock,
  TextAlignStart,
  Table2,
  ListChecks,
  Waypoints,
  HeartPulse,
  Stethoscope,
  Wand2,
  Server,
  SquareTerminal,
  ChevronsDownUp,
  ChevronsUpDown,
  CircleAlert,
  FoldVertical,
  ListCollapse,
  Pin,
} from 'lucide-react';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { EditorView } from '@codemirror/view';
import { currentLocale, useT, type Translate } from '../../i18n';
import {
  cancelRun,
  explain,
  loadOtherSchema,
  runStatements,
  switchSchema,
  unwrapSheet,
  openSource,
  reloadSource,
} from '../../lib/actions';
import { isWrapped } from '../../lib/sql/unwrap';
import { directoryOf } from '../../lib/sql/sqlplus';
import { firewallBlock } from '../../lib/azureFirewall';
import { AzureSignIn } from '../AzureSignIn';
import { backend } from '../../lib/backend';
import { goToDefinition, knownDefinition, prefetchDefinitions } from '../../lib/definition';
import {
  editorOf,
  formatInEditor,
  insertIntoSheet,
  scriptToRun,
  statementsToRun,
} from '../../lib/editors';
import { openEditorSearch } from './editorSearch';
import {
  attachToConnection,
  detachFromConnection,
  openSqlFiles,
  saveSheetToFile,
} from '../../lib/fileActions';
import { DIALECTS, PROVIDER_DIALECTS, type Dialect } from '../../lib/sql/dialect';
import { connectionFilter, shownSchemas } from '../../lib/schemaFilter';
import { shortcutText, withShortcut } from '../../lib/shortcuts';
import {
  applyRename,
  closeOtherSheets,
  closeSheet,
  newRunbookSheet,
  saveSheet,
} from '../../lib/worksheetActions';
import { confirmCommit, rollbackTransaction, setAutoCommit } from '../../lib/transactions';
import { allowChanges, restoreReadOnly, untilText } from '../../lib/safeguards';
import { isCompiledKind, loadCompileState } from '../../lib/compileActions';
import { normalizeLineEndings } from '../../lib/lineEndings';
import type { ObjectKind, Provider, Relation, SavedConnection } from '../../lib/types';
import { compiledOf, useCompile } from '../../store/compile';
import { connectionById, useConnections } from '../../store/connections';
import { SQL_PANELS } from '../../lib/docking';
import { PANELS, useLayout } from '../../store/layout';
import { useSettings } from '../../store/settings';
import { EMPTY_RESULTS, useResults } from '../../store/results';
import { sheetTitle, useSessions } from '../../store/sessions';
import {
  isEditorSheet,
  sheetText,
  tabById,
  useSheetValue,
  useTabs,
  type SheetShape,
  type TabShape,
} from '../../store/tabs';
import { errorText, notify } from '../../store/toasts';
import { EMPTY_TREE, useTree } from '../../store/tree';
import { isEngineError } from '../../i18n/errors';
import type { ValueTarget } from '../../lib/sql/values';
import { useObjectNames } from '../../hooks/useObjectNames';
import { loadColumnValues } from '../../lib/valueCompletionActions';
import { useUi } from '../../store/ui';
import { useWorksheets } from '../../store/worksheets';
import { openMenu, openMenuBelow, type MenuItem } from '../Menu';
import { connectionColor, ObjectIcon, ProviderBadge } from '../objectIcons';
import { Empty, Spinner } from '../ui';
import { ErrorBoundary } from '../ErrorBoundary';
import { ObjectTree } from './ObjectTree';
import {
  ConsoleBadge,
  ConsoleView,
  HistoryView,
  PlanBadge,
  ResultsActions,
  ResultsView,
} from './ResultsPanel';
import { PlanView } from './PlanView';
import { DockGuides, DockZone, DrawerButton, DrawerVeil, type DockContent } from './Dock';
import { dockMenu } from './dockMenu';
import { AssistantActions, AssistantBadge, AssistantView, PlanAiActions } from './AssistantPanel';
import { SqlAiPanel } from './SqlAiPanel';
import { ListenerBadge, ListenerPanel } from './ListenerPanel';
import { TerminalBadge } from './TerminalBadge';

// Terminal : xterm.js chargé à la première ouverture du panneau, pas au démarrage.
const TerminalPanel = lazy(() => import('./TerminalPanel'));
import { WatchesBadge, WatchesPanel } from './WatchesPanel';
import { StructurePanel } from './StructurePanel';
import { ParametersView } from './ParametersView';
import { UnitTestsPanel } from './UnitTestsPanel';
import { runPackageTests } from '../../lib/utplsqlActions';
import {
  explainQuery,
  openChat,
  optimizeQuery,
  explainPlan as explainPlanAi,
} from '../../lib/aiActions';
import { setAiWritePanel, useAiWritePanel, useAiWriting } from '../../store/aiAnswers';
import { useAiEnabled } from '../../store/assist';
import { partOf } from '../../lib/sql/compileMarks';
import { CompileErrors } from './CompileErrors';
import { foldEverything, toggleFoldAt, unfoldEverything } from './sqlFolding';
import { SqlEditor, type EditorActions } from './SqlEditor';
import { WorksheetList } from './WorksheetList';
import { SnippetList } from './SnippetList';
import { useSnippets } from '../../store/snippets';
import { loadConstants } from '../../lib/constantActions';
import { useConstants } from '../../store/constants';
import { useConstantKeys } from '../../hooks/useConstantPackages';
import { completionSnippets } from '../../lib/snippets';
import { DiagramList } from './DiagramList';
import { DependenciesSheet } from './DependenciesSheet';
import { AdminSheet } from './AdminSheet';
import { CheckupSheet } from './CheckupSheet';
import { DiagnosisSheet } from './DiagnosisSheet';
import { ModelerSheet } from './ModelerSheet';
import { RunbookSheet } from './RunbookSheet';
import { DebugSheet } from './DebugSheet';
import { DataSheet } from './DataSheet';
import { DiagramView } from '../diagram/DiagramView';
import { renameDiagram } from '../../lib/diagramActions';
import { useDiagrams } from '../../store/diagrams';
import { Select } from '../Select';
import { isMobile, useMobile } from '../../store/platform';

/** Espace de travail d'un onglet : celui d'une connexion, ou l'onglet « Fichiers ». */
export function Workspace({ tab, active }: { tab: TabShape; active: boolean }) {
  // Astuce React : deux composants plutôt qu'un `if` au milieu des hooks — un composant doit
  // appeler les mêmes hooks, dans le même ordre, à chaque rendu.
  return tab.connectionId === null ? (
    <FilesWorkspace tab={tab} active={active} />
  ) : (
    <ConnectionWorkspace tab={tab} active={active} />
  );
}

/**
 * Espace de travail d'une connexion : feuilles SQL (ou diagrammes) au centre ; panneaux
 * ancrables à gauche, à droite et sous l'éditeur, façon Visual Studio (base de données,
 * feuilles, diagrammes, résultats, console, plan, historique : voir `Dock.tsx`).
 */
function ConnectionWorkspace({ tab, active }: { tab: TabShape; active: boolean }) {
  const connection = useConnections((s) => s.list.find((c) => c.id === tab.connectionId));
  const session = useSessions((s) => s.byTab[tab.id]);
  const mainRef = useRef<HTMLDivElement>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const [mainHeight, setMainHeight] = useState(800);
  const [workspaceHeight, setWorkspaceHeight] = useState(900);
  const ai = useAiEnabled();
  const writing = useAiWritePanel((s) => !!s.open[tab.activeSheet]);

  // Connexion à l'affichage de l'onglet (sessions restaurées au lancement comprises).
  useEffect(() => {
    // Seulement une session jamais ouverte : après « Se déconnecter », l'onglet reste
    // déconnecté jusqu'à une reconnexion demandée (bouton, exécution d'une requête).
    if (active && connection && (!session || session.status === 'idle')) {
      void useSessions.getState().ensure(tab.id);
    }
  }, [active, connection, session, tab.id]);

  // Les zones du bas laissent toujours un peu de place à l'éditeur.
  useLayoutEffect(() => {
    const main = mainRef.current;
    const workspace = workspaceRef.current;
    if (!main || !workspace) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        // Onglet masqué (`hidden`) : hauteur nulle, sans intérêt ; l'ignorer évite de tout
        // redessiner deux fois à chaque changement d'onglet.
        if (entry.contentRect.height === 0) continue;
        if (entry.target === main) setMainHeight(entry.contentRect.height);
        else setWorkspaceHeight(entry.contentRect.height);
      }
    });
    observer.observe(main);
    observer.observe(workspace);
    return () => observer.disconnect();
  }, [connection?.id]);

  // Tiroir ouvert (tablette en portrait) : il a servi quand la feuille affichée change, ou quand
  // la feuille d'aperçu montre un autre objet ; il se retire pour la laisser voir.
  const shownSheet = tab.sheets.find((s) => s.id === tab.activeSheet);
  const shownKey = active && shownSheet ? sourceKey(shownSheet) : '';
  useEffect(() => {
    if (useLayout.getState().drawer) useLayout.getState().openDrawer(null);
  }, [shownKey]);

  const mobile = useMobile();
  const content = useMemo(
    () => (connection ? dockContent(tab, connection, ai) : null),
    // `mobile` : lu par `dockContent`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tab, connection, ai, mobile],
  );

  if (!connection || !content) return null;
  const maxBottom = Math.max(PANELS.bottom.min, mainHeight - 170);
  const maxFooter = Math.max(PANELS.footer.min, workspaceHeight - 240);
  const sheet = tab.sheets.find((s) => s.id === tab.activeSheet) ?? tab.sheets[0];
  const color = connectionColor(connection.color);

  return (
    <div
      ref={workspaceRef}
      className="workspace docked"
      style={color ? ({ '--conn': color } as React.CSSProperties) : undefined}
    >
      <div className="ws-row">
        <DockZone tabId={tab.id} zone="left" content={content} />
        <section className="ws-main" ref={mainRef}>
          <SheetBar tab={tab} connection={connection} content={content} />
          <DisconnectedBanner tab={tab} connection={connection} />
          <AnimatePresence>
            {ai && writing && isEditorSheet(sheet) && !sheet.runbook && (
              <SqlAiPanel
                key={sheet.id}
                tabId={tab.id}
                sheetId={sheet.id}
                dialect={PROVIDER_DIALECTS[connection.provider]}
              />
            )}
          </AnimatePresence>
          <div className="ws-editors">
            {tab.sheets.map((s) => (
              // Une feuille qui ne peut pas s'afficher ne fait pas tomber le reste.
              <SheetBoundary
                key={s.id}
                tabId={tab.id}
                sheetId={s.id}
                visible={s.id === sheet.id && active}
              >
                {s.design ? (
                  <div key={s.id} className="sheet-editor" hidden={!(s.id === sheet.id && active)}>
                    <TableDesigner
                      // Clé : une exécution (`rev`) ou un renommage relit la table.
                      key={`${s.design.table ?? ''}:${s.design.rev ?? 0}`}
                      tabId={tab.id}
                      provider={connection.provider}
                      schema={s.design.schema}
                      table={s.design.table}
                      foreignKey={s.design.foreignKey}
                      initialTab={s.design.tab}
                      onSaved={(name) =>
                        useTabs.getState().updateSheet(tab.id, s.id, {
                          title: name,
                          // Exécutée : la clé étrangère tracée fait désormais partie de la table.
                          design: {
                            schema: s.design!.schema,
                            table: name,
                            rev: (s.design!.rev ?? 0) + 1,
                          },
                        })
                      }
                      onClose={() => closeSheet(tab.id, s.id)}
                    />
                  </div>
                ) : s.dependencies ? (
                  <div className="sheet-editor" hidden={!(s.id === sheet.id && active)}>
                    <DependenciesSheet
                      tabId={tab.id}
                      provider={connection.provider}
                      object={s.dependencies.object}
                    />
                  </div>
                ) : s.checkup ? (
                  <div key={s.id} className="sheet-editor" hidden={!(s.id === sheet.id && active)}>
                    <CheckupSheet tabId={tab.id} sheetId={s.id} schema={s.checkup.schema} />
                  </div>
                ) : s.diagnosis ? (
                  <div key={s.id} className="sheet-editor" hidden={!(s.id === sheet.id && active)}>
                    <DiagnosisSheet tabId={tab.id} sheetId={s.id} schema={s.diagnosis.schema} />
                  </div>
                ) : s.modeler ? (
                  <div key={s.id} className="sheet-editor" hidden={!(s.id === sheet.id && active)}>
                    <ModelerSheet tabId={tab.id} sheetId={s.id} schema={s.modeler.schema} />
                  </div>
                ) : s.admin ? (
                  <div key={s.id} className="sheet-editor" hidden={!(s.id === sheet.id && active)}>
                    <AdminSheet tabId={tab.id} sheetId={s.id} section={s.admin.section} />
                  </div>
                ) : s.data ? (
                  <div key={s.id} className="sheet-editor" hidden={!(s.id === sheet.id && active)}>
                    <DataSheet tabId={tab.id} sheetId={s.id} provider={connection.provider} />
                  </div>
                ) : s.debug ? (
                  <div key={s.id} className="sheet-editor" hidden={!(s.id === sheet.id && active)}>
                    <DebugSheet
                      tabId={tab.id}
                      sheetId={s.id}
                      object={s.debug.object}
                      unit={s.debug.unit}
                    />
                  </div>
                ) : s.runbook ? (
                  <div key={s.id} className="sheet-editor" hidden={!(s.id === sheet.id && active)}>
                    <RunbookSheet tabId={tab.id} sheetId={s.id} provider={connection.provider} />
                  </div>
                ) : s.diagramId ? (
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
                    // Astuce React : la clé change avec l'objet montré ; la feuille d'aperçu
                    // passe à un autre objet avec un éditeur neuf (annulation, repli, curseur).
                    key={sourceKey(s)}
                    tab={tab}
                    sheet={s}
                    dialect={PROVIDER_DIALECTS[connection.provider]}
                    visible={s.id === sheet.id && active}
                  />
                )}
              </SheetBoundary>
            ))}
            <ConnectionOverlay tab={tab} connection={connection} />
          </div>
          <DockZone tabId={tab.id} zone="bottom" maxHeight={maxBottom} content={content} />
        </section>
        <DrawerVeil content={content} active={active} />
        <DockZone tabId={tab.id} zone="right" content={content} />
      </div>
      <DockZone tabId={tab.id} zone="footer" maxHeight={maxFooter} content={content} />
      <DockGuides tabId={tab.id} active={active} />
    </div>
  );
}

/**
 * Panneaux ancrables d'un onglet : contenu, boutons et pastilles, quelle que soit leur zone.
 * Astuce React : construit dans un `useMemo` (forme de l'onglet, connexion, IA) ; tant que
 * l'objet est le même, les zones (`DockZone`, mémorisées) ne sont pas redessinées, par exemple
 * en revenant sur l'onglet.
 */
function dockContent(tab: TabShape, connection: SavedConnection, ai: boolean): DockContent {
  const sheet = tab.sheets.find((s) => s.id === tab.activeSheet) ?? tab.sheets[0];
  return {
    // Diagramme : pas de résultats, toute la place pour le plan. Assistant IA : seulement
    // avec les fonctions IA activées ; aussi pour le bilan de santé (« Expliquer », plan
    // d'action).
    available: (panel) =>
      (panel !== 'assistant' || ai) &&
      (panel !== 'terminal' || !isMobile()) &&
      (isEditorSheet(sheet) ||
        !SQL_PANELS.includes(panel) ||
        (panel === 'assistant' && !!sheet.checkup)),
    body: (panel) => {
      switch (panel) {
        case 'objects':
          return <ObjectsPanel tab={tab} connection={connection} />;
        case 'worksheets':
          return <WorksheetList tab={tab} />;
        case 'snippets':
          return <SnippetList tab={tab} connection={connection} />;
        case 'diagrams':
          return <DiagramList tab={tab} />;
        case 'results':
          return <ResultsView tabId={tab.id} sheetId={sheet.id} />;
        case 'console':
          return (
            <div className="results-body">
              <ConsoleView sheetId={sheet.id} />
            </div>
          );
        case 'plan':
          return (
            <div className="results-body">
              <SheetPlan tabId={tab.id} sheetId={sheet.id} provider={connection.provider} />
            </div>
          );
        case 'history':
          return (
            <div className="results-body">
              <HistoryView
                connectionId={connection.id}
                onRerun={(sql) => void runStatements(tab.id, sheet.id, [sql])}
                onInsert={(sql) => insertIntoSheet(tab.id, sql)}
                onOpen={(sql) => useTabs.getState().addSheet(tab.id, { sql })}
              />
            </div>
          );
        case 'parameters':
          return (
            <ParametersView
              tabId={tab.id}
              sheetId={sheet.id}
              dialect={PROVIDER_DIALECTS[connection.provider]}
            />
          );
        case 'listener':
          return (
            <ListenerPanel
              tabId={tab.id}
              connectionId={connection.id}
              provider={connection.provider}
            />
          );
        case 'tests':
          return <UnitTestsPanel tabId={tab.id} provider={connection.provider} />;
        case 'watches':
          return <WatchesPanel tabId={tab.id} connection={connection} />;
        case 'terminal':
          return (
            <Suspense fallback={null}>
              <TerminalPanel tabId={tab.id} />
            </Suspense>
          );
        case 'structure':
          return (
            <StructurePanel
              tabId={tab.id}
              sheetId={sheet.id}
              dialect={PROVIDER_DIALECTS[connection.provider]}
              editable={isEditorSheet(sheet) && !sheet.runbook}
            />
          );
        case 'assistant':
          return (
            <AssistantView
              tabId={tab.id}
              sheetId={sheet.id}
              dialect={PROVIDER_DIALECTS[connection.provider]}
            />
          );
      }
    },
    actions: (panel) =>
      panel === 'results' ? (
        <ResultsActions tabId={tab.id} sheetId={sheet.id} sheetTitle={sheet.title} />
      ) : panel === 'plan' ? (
        <PlanAiActions tabId={tab.id} sheetId={sheet.id} />
      ) : panel === 'assistant' ? (
        <AssistantActions connectionId={connection.id} sheetId={sheet.id} />
      ) : null,
    badge: (panel) =>
      panel === 'worksheets' ? (
        <WorksheetCount connectionId={connection.id} />
      ) : panel === 'diagrams' ? (
        <DiagramCount connectionId={connection.id} />
      ) : panel === 'console' ? (
        <ConsoleBadge sheetId={sheet.id} />
      ) : panel === 'plan' ? (
        <PlanBadge sheetId={sheet.id} />
      ) : panel === 'assistant' ? (
        <AssistantBadge connectionId={connection.id} sheetId={sheet.id} />
      ) : panel === 'listener' ? (
        <ListenerBadge tabId={tab.id} />
      ) : panel === 'watches' ? (
        <WatchesBadge />
      ) : panel === 'terminal' ? (
        <TerminalBadge tabId={tab.id} />
      ) : null,
  };
}

/** Panneau « Objets » : la connexion (serveur, version) et l'arborescence de la base. */
function ObjectsPanel({ tab, connection }: { tab: TabShape; connection: SavedConnection }) {
  const t = useT();
  const session = useSessions((s) => s.byTab[tab.id]);
  return (
    <div className="objects-panel">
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
      {session?.status === 'connected' ? (
        <ObjectTree tabId={tab.id} provider={connection.provider} connectionId={connection.id} />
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
    </div>
  );
}

/** Plan d'exécution de la feuille affichée. */
function SheetPlan({
  tabId,
  sheetId,
  provider,
}: {
  tabId: string;
  sheetId: string;
  provider: Provider;
}) {
  const plan = useResults((s) => s.bySheet[sheetId]?.plan);
  const plans = useResults((s) => s.bySheet[sheetId]?.plans);
  const defaultSchema = useSessions(
    (s) => tabById(tabId)?.schema ?? s.byTab[tabId]?.info?.server.defaultSchema ?? '',
  );
  return <PlanView state={plan} context={{ plans, tabId, provider, defaultSchema }} />;
}

/** Nombre de feuilles et de diagrammes enregistrés de la connexion (onglets des panneaux). */
function WorksheetCount({ connectionId }: { connectionId: string }) {
  const count = useWorksheets((s) => s.list.filter((w) => w.connectionId === connectionId).length);
  return count > 0 ? <span className="tree-count">{count}</span> : null;
}

function DiagramCount({ connectionId }: { connectionId: string }) {
  const count = useDiagrams((s) => s.list.filter((d) => d.connectionId === connectionId).length);
  return count > 0 ? <span className="tree-count">{count}</span> : null;
}

/**
 * Onglets des feuilles (avec leurs menus) et boutons « nouvelle feuille » / « ouvrir un
 * fichier » : communs aux onglets de connexion et à l'onglet « Fichiers ».
 */
function SheetTabs({ tab }: { tab: TabShape }) {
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
              className={`sheet-tab${selected ? ' active' : ''}${s.preview ? ' preview' : ''}`}
              role="tab"
              aria-selected={selected}
              onClick={() => store.activateSheet(tab.id, s.id)}
              onAuxClick={(e) => e.button === 1 && closeSheet(tab.id, s.id)}
              // Aperçu : le double-clic le garde ; ensuite, comme partout, il renomme.
              onDoubleClick={() => (s.preview ? store.pinSheet(tab.id, s.id) : setRenaming(s.id))}
              onContextMenu={(e) =>
                openMenu(e, [
                  s.preview && {
                    label: t('workspace.sheets.keep'),
                    icon: <Pin size={15} />,
                    onClick: () => store.pinSheet(tab.id, s.id),
                  },
                  s.source && {
                    label: t('workspace.sheets.reloadSource'),
                    icon: <RefreshCw size={15} />,
                    onClick: () => reloadSource(tab.id, s.id),
                  },
                  !!s.source && '-',
                  // Diagramme : enregistré automatiquement, sans SQL à copier ni à détacher.
                  isEditorSheet(s) && {
                    label: tab.connectionId ? t('worksheets.save') : t('common.save'),
                    icon: <Save size={15} />,
                    shortcut: shortcutText('save', t),
                    onClick: () => void saveSheet(tab.id, s.id),
                  },
                  isEditorSheet(s) && {
                    label:
                      s.file || !tab.connectionId ? t('files.saveTitle') : t('worksheets.saveAs'),
                    icon: <SaveAll size={15} />,
                    shortcut: shortcutText('saveAs', t),
                    onClick: () => void saveSheet(tab.id, s.id, true),
                  },
                  !s.file &&
                    isEditorSheet(s) &&
                    !!tab.connectionId && {
                      label: t('files.saveToFile'),
                      icon: <FileText size={15} />,
                      onClick: () => void saveSheetToFile(tab.id, s.id, true),
                    },
                  '-',
                  !isEditorSheet(s)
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
                  isEditorSheet(s) && {
                    label: t('workspace.sheets.duplicate'),
                    icon: <Plus size={15} />,
                    onClick: () =>
                      store.addSheet(tab.id, { sql: sheetText(tab.id, s.id), dialect: s.dialect }),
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
                    onClick: () => void closeOtherSheets(tab.id, s.id),
                  },
                ])
              }
              title={
                s.file
                  ? t('files.linked', {
                      path: s.file.path,
                      encoding: t(`files.encodings.${s.file.encoding}`),
                    })
                  : s.preview
                    ? t('workspace.sheets.preview', { name: title })
                    : title
              }
            >
              {s.source ? (
                <ObjectIcon kind={s.source.kind as never} size={13} />
              ) : s.diagramId ? (
                <Network size={13} className="sheet-icon diagram" />
              ) : s.design ? (
                <Table2 size={13} className="sheet-icon design" />
              ) : s.dependencies ? (
                <Waypoints size={13} className="sheet-icon dependencies" />
              ) : s.checkup ? (
                <HeartPulse size={13} className="sheet-icon checkup" />
              ) : s.admin ? (
                <Server size={13} className="sheet-icon admin" />
              ) : s.diagnosis ? (
                <Stethoscope size={13} className="sheet-icon diagnosis" />
              ) : s.modeler ? (
                <Wand2 size={13} className="sheet-icon modeler" />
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
                      store.updateSheet(tab.id, s.id, { title: value, preview: false });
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
              {s.dirty && (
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
      {tab.connectionId && (
        <button
          type="button"
          className="icon-btn small"
          title={t('runbooks.new')}
          onClick={() => newRunbookSheet(tab.id)}
        >
          <BookOpenCheck size={14} />
        </button>
      )}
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
function SheetBar({
  tab,
  connection,
  content,
}: {
  tab: TabShape;
  connection: SavedConnection;
  content: DockContent;
}) {
  const t = useT();
  const sheet = tab.sheets.find((s) => s.id === tab.activeSheet) ?? tab.sheets[0];
  const running = useResults((s) => (s.bySheet[sheet.id] ?? EMPTY_RESULTS).running);
  // Déconnecté : exécuter reconnecte d'abord (comme Ctrl+Entrée dans l'éditeur).
  const connected = useSessions((s) => {
    const status = s.byTab[tab.id]?.status;
    return status === 'connected' || status === 'disconnected';
  });
  const schemas = useTree((s) => (s.byTab[tab.id] ?? EMPTY_TREE).schemas?.items ?? NO_SCHEMAS);
  const ai = useAiEnabled();
  const hasPlan = useResults((s) => s.bySheet[sheet.id]?.plan?.status === 'done');

  // Texte sélectionné : c'est lui qui part (bouton et raccourci), le bouton le dit.
  // Astuce React : des valeurs déduites du texte (booléens) plutôt que le texte lui-même ; la
  // barre n'est redessinée que quand elles changent, pas à chaque frappe.
  const selected = !!useSheetValue(
    tab.id,
    sheet.id,
    (x) => !!x.selection && x.selection[0] !== x.selection[1],
  );
  const runLabel = selected ? 'workspace.toolbar.runSelection' : 'workspace.toolbar.run';
  const dialect = PROVIDER_DIALECTS[connection.provider];
  // Code PL/SQL wrappé (source d'un objet Oracle) : bouton pour le déchiffrer.
  const wrapped = !!useSheetValue(tab.id, sheet.id, (x) => isWrapped(x.sql));
  /** `script` : toutes les instructions ; `allRows` : sans la limite de lignes. */
  const run = (script: boolean, allRows = false) => {
    const view = editorOf(sheet.id);
    if (!view) return;
    const statements = statementsToRun(view, PROVIDER_DIALECTS[connection.provider], script);
    void runStatements(
      tab.id,
      sheet.id,
      statements.map((s) => s.text),
      { all: allRows },
    );
  };
  /** « Exécuter sur plusieurs bases » : ce qui partirait (sélection, sinon l'instruction). */
  const openMultiRun = (sheetId: string, d: Dialect) => {
    const view = editorOf(sheetId);
    const sql = view ? scriptToRun(view, d) : '';
    if (!sql.trim()) return notify.flash(t('multiRun.nothing'));
    // Dossier du fichier de la feuille : chemins relatifs des `@script` qu'elle appelle.
    const file = tab.sheets.find((s) => s.id === sheetId)?.file;
    useUi.getState().open({ kind: 'multi-run', sql, dir: file ? directoryOf(file.path) : null });
  };
  /**
   * « Exécuter dans SQL*Plus » : actions du terminal chargées à la demande, comme le panneau.
   * Astuce React : `import()` dans un gestionnaire d'évènement garde ce code hors du paquet de
   * départ, sans `React.lazy` (qui ne sert qu'aux composants).
   */
  const runInSqlplus = (sheetId: string) =>
    void import('../../lib/terminalActions')
      .then((m) => m.runSheetInSqlplus(tab.id, sheetId, connection))
      .catch((error: unknown) => notify.error(t('terminal.failed'), error));
  /** Menu du bouton Exécuter (flèche ou clic droit) : toutes les façons d'exécuter la feuille. */
  const runMenu = (): MenuItem[] => [
    {
      label: t('workspace.toolbar.run'),
      icon: <Play size={15} />,
      shortcut: shortcutText('run', t),
      onClick: () => run(false),
    },
    {
      label: t('workspace.toolbar.runAll'),
      icon: <ChevronsDown size={15} />,
      shortcut: shortcutText('runAll', t),
      onClick: () => run(false, true),
    },
    {
      label: t('workspace.toolbar.runScript'),
      icon: <ListVideo size={15} />,
      shortcut: shortcutText('runScript', t),
      onClick: () => run(true),
    },
    '-',
    {
      label: t('multiRun.menu'),
      title: t('multiRun.menuHint'),
      icon: <Layers size={15} />,
      onClick: () => openMultiRun(sheet.id, dialect),
    },
    connection.provider === 'oracle' &&
      !isMobile() && {
        label: t('terminal.runInSqlplus'),
        title: t('terminal.runInSqlplusHint'),
        icon: <SquareTerminal size={15} />,
        onClick: () => runInSqlplus(sheet.id),
      },
  ];
  const plan = (analyze: boolean) => {
    const view = editorOf(sheet.id);
    if (!view) return;
    const [statement] = statementsToRun(view, PROVIDER_DIALECTS[connection.provider], false);
    if (statement) void explain(tab.id, sheet.id, statement.text, analyze);
  };

  return (
    <div className={`sheet-bar${connection.environment === 'production' ? ' production' : ''}`}>
      <DrawerButton zone="left" content={content} />
      <SheetTabs tab={tab} />
      <DrawerButton zone="right" content={content} />
      <div className="sheet-toolbar">
        {/* Diagramme : ses propres outils, pas d’exécution ; runbook : les siens (cellules). */}
        {sheet.runbook && (
          <TransactionControls tabId={tab.id} sheetId={sheet.id} running={running} />
        )}
        {isEditorSheet(sheet) && !sheet.runbook && (
          <>
            {/* Bouton partagé : exécuter, et sa flèche qui ouvre les autres façons d'exécuter
                (le clic droit sur le bouton les ouvre aussi). */}
            <div className="run-split">
              <button
                type="button"
                className="btn small primary run-btn"
                disabled={!connected || running}
                onClick={() => run(false)}
                onContextMenu={(e) => openMenu(e, runMenu())}
                title={withShortcut(t(runLabel), 'run', t)}
              >
                <Play size={14} /> <span className="toolbar-label">{t(runLabel)}</span>
              </button>
              <button
                type="button"
                className="btn small primary run-menu-btn"
                disabled={!connected || running}
                aria-haspopup="menu"
                title={t('workspace.toolbar.runMenu')}
                aria-label={t('workspace.toolbar.runMenu')}
                onClick={(e) =>
                  openMenuBelow(e.currentTarget.parentElement ?? e.currentTarget, runMenu())
                }
              >
                <ChevronDown size={14} />
              </button>
            </div>
            <button
              type="button"
              className="icon-btn"
              disabled={!connected || running}
              onClick={() => run(true)}
              title={withShortcut(t('workspace.toolbar.runScript'), 'runScript', t)}
            >
              <ListVideo size={16} />
            </button>
            <RowsMode tabId={tab.id} sheetId={sheet.id} allRows={!!sheet.allRows} />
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
              className={`icon-btn${sheet.dirty ? ' dirty' : ''}`}
              onClick={() => void saveSheet(tab.id, sheet.id)}
              title={withShortcut(t('worksheets.save'), 'save', t)}
            >
              <Save size={16} />
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={() => {
                const view = editorOf(sheet.id);
                if (view) openEditorSearch(view);
              }}
              title={withShortcut(t('search.inScript'), 'find', t)}
              aria-label={t('search.inScript')}
            >
              <TextSearch size={16} />
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={() => {
                const view = editorOf(sheet.id);
                if (view) void formatInEditor(view, dialect);
              }}
              onContextMenu={(e) =>
                openMenu(e, [
                  {
                    label: t('workspace.toolbar.format'),
                    icon: <TextAlignStart size={15} />,
                    shortcut: shortcutText('format', t),
                    onClick: () => {
                      const view = editorOf(sheet.id);
                      if (view) void formatInEditor(view, dialect);
                    },
                  },
                  {
                    label: t('workspace.toolbar.formatScript'),
                    icon: <TextAlignStart size={15} />,
                    onClick: () => {
                      const view = editorOf(sheet.id);
                      if (view) void formatInEditor(view, dialect, true);
                    },
                  },
                ])
              }
              title={withShortcut(t('workspace.toolbar.format'), 'format', t)}
              aria-label={t('workspace.toolbar.format')}
            >
              <TextAlignStart size={16} />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-haspopup="menu"
              title={t('workspace.toolbar.folding')}
              aria-label={t('workspace.toolbar.folding')}
              onClick={(e) => openMenuBelow(e.currentTarget, foldMenu(t, sheet.id))}
            >
              <ListCollapse size={16} />
            </button>
            {connection.provider === 'oracle' && sheet.source?.kind === 'package' && (
              <button
                type="button"
                className="icon-btn"
                disabled={!connected}
                onClick={() =>
                  void runPackageTests(tab.id, sheet.source!.schema, sheet.source!.name)
                }
                title={t('unitTests.runPackageHint')}
                aria-label={t('unitTests.runPackage')}
              >
                <FlaskConical size={16} />
              </button>
            )}
            {wrapped && (
              <button
                type="button"
                className="icon-btn"
                onClick={() => void unwrapSheet(tab.id, sheet.id)}
                title={t('workspace.toolbar.unwrap')}
                aria-label={t('workspace.toolbar.unwrap')}
              >
                <LockOpen size={16} />
              </button>
            )}
            {ai && (
              <button
                type="button"
                className="icon-btn ai-toolbar"
                title={t('assist.actions.menu')}
                aria-label={t('assist.actions.menu')}
                onClick={(e) =>
                  openMenuBelow(e.currentTarget, [
                    `#${t('assist.actions.menu')}`,
                    {
                      label: t('assist.actions.write'),
                      icon: <Sparkles size={15} />,
                      shortcut: shortcutText('aiWrite', t),
                      onClick: () => setAiWritePanel(sheet.id, true),
                    },
                    {
                      label: t('assist.actions.chat'),
                      icon: <MessagesSquare size={15} />,
                      onClick: openChat,
                    },
                    {
                      label: t('assist.actions.explainQuery'),
                      icon: <MessageSquareText size={15} />,
                      onClick: () => explainQuery(tab.id, sheet.id),
                    },
                    {
                      label: t('assist.actions.optimize'),
                      icon: <Gauge size={15} />,
                      onClick: () => void optimizeQuery(tab.id, sheet.id),
                    },
                    {
                      label: t('assist.actions.explainPlan'),
                      icon: <Network size={15} />,
                      disabled: !hasPlan,
                      onClick: () => explainPlanAi(tab.id, sheet.id),
                    },
                  ])
                }
              >
                <Sparkles size={16} />
              </button>
            )}
            <SafeguardControls tabId={tab.id} connection={connection} />
            <TransactionControls tabId={tab.id} sheetId={sheet.id} running={running} />
            <AnimatePresence>
              {running && (
                <motion.button
                  type="button"
                  className="icon-btn cancel-btn"
                  initial={{ opacity: 0, scale: 0.8 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.8 }}
                  onClick={() => void cancelRun(tab.id, sheet.id)}
                  title={withShortcut(t('workspace.toolbar.cancel'), 'cancel', t)}
                >
                  <CircleStop size={16} />
                </motion.button>
              )}
            </AnimatePresence>
          </>
        )}
        {schemas.length > 0 && (
          <Select
            className="toolbar-select"
            value={tab.schema ?? ''}
            title={t('workspace.toolbar.schema')}
            aria-label={t('workspace.toolbar.schema')}
            onChange={(schema) => void switchSchema(tab.id, schema)}
            options={shownSchemas(schemas, connectionFilter(connection), tab.schema).map((s) => ({
              value: s.name,
              label: s.name,
              icon: <Database size={13} />,
            }))}
          />
        )}
        <button
          type="button"
          className="icon-btn"
          title={t('app.layout.menu')}
          aria-label={t('app.layout.menu')}
          onClick={(e) => openMenuBelow(e.currentTarget, dockMenu(t, ai))}
        >
          <PanelsTopLeft size={16} />
        </button>
      </div>
    </div>
  );
}

/** Clé de l'éditeur d'une feuille : la feuille, et l'objet qu'elle montre. */
const sourceKey = ({ id, source }: SheetShape) =>
  source ? `${id}|${source.schema}|${source.name}|${source.kind}|${source.part ?? ''}` : id;

/** Menu du repli : section sous le curseur, tout replier, tout déplier. */
const foldMenu = (t: Translate, sheetId: string): MenuItem[] => {
  const command = (run: (view: EditorView) => boolean) => () => {
    const view = editorOf(sheetId);
    if (!view) return;
    run(view);
    view.focus();
  };
  return [
    {
      label: t('workspace.toolbar.foldToggle'),
      icon: <FoldVertical size={15} />,
      shortcut: shortcutText('foldToggle', t),
      onClick: command(toggleFoldAt),
    },
    {
      label: t('workspace.toolbar.foldAll'),
      icon: <ChevronsDownUp size={15} />,
      shortcut: shortcutText('foldAll', t),
      onClick: command(foldEverything),
    },
    {
      label: t('workspace.toolbar.unfoldAll'),
      icon: <ChevronsUpDown size={15} />,
      shortcut: shortcutText('unfoldAll', t),
      onClick: command(unfoldEverything),
    },
  ];
};

/**
 * Package ou type d'Oracle qui a un corps : sa spécification, son corps, ou les deux, dans la
 * même feuille (une autre si son texte a été modifié). Une partie invalide est signalée.
 */
function PartSwitch({ tabId, sheet }: { tabId: string; sheet: SheetShape }) {
  const t = useT();
  const { source } = sheet;
  const units = useCompile((s) => compiledOf(s, sheet.id)).find(
    (c) => source && c.object.name === source.name && c.object.schema === source.schema,
  )?.units;
  // Ouvert par une partie : il a les deux, la barre ne surgit pas une fois l'état lu.
  if (!source || !(source.part || (units && units.length > 1 && partOf(units[0].objectType))))
    return null;
  const parts = (['spec', 'body', undefined] as const).map((part) => ({
    part,
    valid: !part || (units?.find((u) => partOf(u.objectType) === part)?.valid ?? true),
  }));
  return (
    <div className="part-switch">
      <div className="segmented" role="group" aria-label={t('workspace.toolbar.parts')}>
        {parts.map(({ part, valid }) => (
          <button
            key={part ?? 'all'}
            type="button"
            className={source.part === part ? 'active' : ''}
            aria-pressed={source.part === part}
            title={
              valid
                ? t(part ? `workspace.tree.partHint.${part}` : 'workspace.toolbar.partAll')
                : t('workspace.tree.invalidPart')
            }
            onClick={() =>
              source.part !== part &&
              void openSource(
                tabId,
                { schema: source.schema, name: source.name, kind: source.kind as ObjectKind },
                { part, into: sheet.id },
              )
            }
          >
            {part
              ? t(`workspace.tree.parts.${part}`)
              : `${t('workspace.tree.parts.spec')} + ${t('workspace.tree.parts.body')}`}
            {!valid && <CircleAlert size={11} className="tree-invalid" />}
          </button>
        ))}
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
/**
 * Mode de lecture des résultats de la feuille : les N premières lignes (réglage « Lignes max »)
 * ou toutes, d'emblée, pour une requête longue qu'on ne veut pas relancer.
 */
function RowsMode({
  tabId,
  sheetId,
  allRows,
}: {
  tabId: string;
  sheetId: string;
  allRows: boolean;
}) {
  const t = useT();
  const maxRows = useSettings((s) => s.maxRows);
  return (
    <button
      type="button"
      className={`rows-mode${allRows ? ' all' : ''}`}
      aria-pressed={allRows}
      onClick={() => useTabs.getState().updateSheet(tabId, sheetId, { allRows: !allRows })}
      title={t(allRows ? 'workspace.toolbar.rowsAllHint' : 'workspace.toolbar.rowsFirstHint', {
        rows: maxRows.toLocaleString(currentLocale()),
      })}
    >
      {allRows ? <ChevronsDown size={13} /> : <Rows3 size={13} />}
      <span>
        {allRows
          ? t('workspace.toolbar.rowsAll')
          : t('workspace.toolbar.rowsFirst', { rows: maxRows.toLocaleString(currentLocale()) })}
      </span>
    </button>
  );
}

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
        onClick={() => void confirmCommit(tabId, sheetId)}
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

/**
 * Garde-fous de la connexion dans la barre de la feuille : production signalée, lecture seule
 * levée un moment (jusqu'à l'heure affichée) ou rétablie d'un clic.
 */
function SafeguardControls({ tabId, connection }: { tabId: string; connection: SavedConnection }) {
  const t = useT();
  const writableUntil = useSessions((s) => s.byTab[tabId]?.writableUntil);
  const production = connection.environment === 'production';
  if (!production && !connection.readOnly) return null;
  return (
    <div className="safeguard-controls">
      {production && (
        <span className="env-badge" title={t('safeguards.environmentDesc')}>
          {t('safeguards.badge')}
        </span>
      )}
      {connection.readOnly &&
        (writableUntil ? (
          <button
            type="button"
            className="safeguard-lock open"
            title={t('safeguards.relock')}
            onClick={() => void restoreReadOnly(tabId)}
          >
            <LockOpen size={13} />
            <span>{t('safeguards.unlocked', { time: untilText(writableUntil) })}</span>
          </button>
        ) : (
          <button
            type="button"
            className="safeguard-lock"
            title={t('safeguards.readOnlyDesc')}
            onClick={() => void allowChanges(tabId)}
          >
            <Lock size={13} />
            <span>{t('safeguards.readOnlyBadge')}</span>
          </button>
        ))}
    </div>
  );
}

/**
 * Limite d'erreur d'une feuille : une erreur dans son éditeur, son concepteur ou son diagramme
 * ne vide plus la fenêtre (l'espace de travail, rouvert tel quel au démarrage, rendait alors
 * l'application inutilisable) ; la feuille propose de réessayer ou de se fermer.
 */
function SheetBoundary({
  tabId,
  sheetId,
  visible,
  children,
}: {
  tabId: string;
  sheetId: string;
  visible: boolean;
  children: React.ReactNode;
}) {
  const t = useT();
  return (
    <ErrorBoundary
      where="feuille"
      fallback={(error, retry) => (
        <div className="sheet-editor sheet-error" hidden={!visible}>
          <Empty icon={<TriangleAlert size={26} />} title={t('workspace.sheetError.title')}>
            <span className="faint">{t('workspace.sheetError.hint')}</span>
            <code className="sheet-error-detail">{error.message}</code>
            <div className="sheet-error-actions">
              <button type="button" className="btn small" onClick={retry}>
                <RotateCcw size={14} /> {t('workspace.sheetError.retry')}
              </button>
              <button
                type="button"
                className="btn small"
                onClick={() => closeSheet(tabId, sheetId)}
              >
                <X size={14} /> {t('workspace.sheets.close')}
              </button>
            </div>
          </Empty>
        </div>
      )}
    >
      {children}
    </ErrorBoundary>
  );
}

/** Nombre de lignes d'un texte (sans découper le texte en un tableau à chaque frappe). */
function lineCount(text: string) {
  if (!text) return 0;
  let lines = 1;
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) lines++;
  return lines;
}

/** Éditeur d'une feuille (monté tant que la feuille existe : historique d'annulation gardé). */
function SheetEditor({
  tab,
  sheet,
  dialect,
  visible,
}: {
  tab: TabShape;
  sheet: SheetShape;
  dialect: Dialect;
  visible: boolean;
}) {
  // Seul l'éditeur suit le texte de la feuille (modifié aussi hors de l'éditeur : insertion
  // d'un snippet, mise en forme, rédaction par l'IA) ; la sélection n'est lue qu'au montage.
  const text = useSheetValue(tab.id, sheet.id, (x) => x.sql) ?? '';
  const [initialSelection] = useState(
    () => tabById(tab.id)?.sheets.find((x) => x.id === sheet.id)?.selection,
  );
  const tables = useSessions((s) => s.byTab[tab.id]?.completion[tab.schema ?? ''] ?? NO_TABLES);
  // Autres schémas cités dans la feuille (`HR.`, `FROM hr.employees`) : lus à la demande.
  // Astuce React : `useCallback` garde des fonctions stables, l'éditeur n'est pas reconfiguré
  // à chaque rendu ; elles lisent le store au moment de l'appel (toujours à jour).
  const otherSchema = useCallback(
    (name: string) => {
      const loaded = useSessions.getState().byTab[tab.id]?.completion ?? {};
      const key = Object.keys(loaded).find(
        (k) => k === name || k.toLowerCase() === name.toLowerCase(),
      );
      return key ? loaded[key] : undefined;
    },
    [tab.id],
  );
  const loadSchema = useCallback((name: string) => loadOtherSchema(tab.id, name), [tab.id]);
  const reloadTables = useCallback(() => {
    const schema = tabById(tab.id)?.schema;
    if (schema) void useSessions.getState().loadCompletion(tab.id, schema);
  }, [tab.id]);
  const loadValues = useCallback(
    (target: ValueTarget) => loadColumnValues(tab.id, target),
    [tab.id],
  );
  const relations = useSessions(
    (s) => s.byTab[tab.id]?.relations?.[tab.schema ?? ''] ?? NO_RELATIONS,
  );
  const routines = useSessions((s) => s.byTab[tab.id]?.routines?.[tab.schema ?? ''] ?? NO_ROUTINES);
  // Packages de constantes lus pour la session de l'onglet (lus dès la connexion).
  const sessionId = useSessions((s) => s.byTab[tab.id]?.info?.sessionId);
  const loadedConstants = useConstants((s) => (sessionId ? s.loaded[sessionId] : undefined));
  const flagged = useConstantKeys(tab.id, tab.connectionId);
  const constants = useMemo(
    () => (loadedConstants ? Object.values(loadedConstants) : NO_CONSTANTS),
    [loadedConstants],
  );
  useEffect(() => {
    if (sessionId && flagged.length) void loadConstants(tab.id);
  }, [sessionId, flagged, tab.id]);
  // Snippets proposés par l'auto-complétion : ceux de la connexion de l'onglet, personnels
  // et de la bibliothèque d'équipe.
  const allSnippets = useSnippets((s) => s.list);
  const teamSnippets = useSnippets((s) => s.team);
  const provider = tab.connectionId ? (connectionById(tab.connectionId)?.provider ?? null) : null;
  // Noms d'objets en couleurs (réglage) : ceux que l'arborescence a chargés.
  const objects = useObjectNames(tab.id, provider, tab.schema, tables, !!sessionId);
  const snippets = useMemo(
    () =>
      completionSnippets([...allSnippets, ...teamSnippets], {
        connectionId: tab.connectionId,
        provider,
      }),
    [allSnippets, teamSnippets, tab.connectionId, provider],
  );
  // Rédaction par l'IA en cours dans cette feuille : éditeur en lecture seule.
  const writing = useAiWriting((s) => !!s.sheets[sheet.id]);
  const ai = useAiEnabled();
  // Sans connexion, exécuter (Ctrl+Entrée, F5…) propose d'associer le fichier à une connexion.
  const attach = () => void attachToConnection(tab.id, sheet.id);
  const actions: EditorActions = tab.connectionId
    ? {
        run: (statements, allRows) =>
          void runStatements(
            tab.id,
            sheet.id,
            statements.map((s) => s.text),
            { all: allRows },
          ),
        explain: (sql, analyze) => void explain(tab.id, sheet.id, sql, analyze),
        cancel: () => void cancelRun(tab.id, sheet.id),
        commit: () => void confirmCommit(tab.id, sheet.id),
        rollback: () => void rollbackTransaction(tab.id, sheet.id),
        aiWrite: ai ? () => setAiWritePanel(sheet.id, true) : undefined,
        definition: {
          known: (candidates) => !!knownDefinition(tab.id, candidates),
          prefetch: () => prefetchDefinitions(tab.id),
          open: (candidates) => void goToDefinition(tab.id, candidates),
        },
      }
    : { run: attach, explain: attach, cancel: () => undefined };

  // Code d'un objet Oracle : ses erreurs de compilation, relues avec lui.
  const { source } = sheet;
  const compiles = !!source && isCompiledKind(tab.id, source.kind);
  useEffect(() => {
    if (sessionId && source && compiles) void loadCompileState(tab.id, sheet.id, source);
  }, [sessionId, tab.id, sheet.id, source, compiles]);
  const compiled = useCompile((s) => compiledOf(s, sheet.id));
  const errors = useMemo(
    () => compiled.flatMap((c) => c.units.flatMap((u) => (u.shown ? u.errors : []))),
    [compiled],
  );

  // Une feuille qui redevient visible : CodeMirror remesure et reprend le focus. Pas un aperçu :
  // on parcourt l'arborescence, une frappe ne doit pas modifier le code au passage.
  useEffect(() => {
    if (!visible) return;
    const view = editorOf(sheet.id);
    view?.requestMeasure();
    if (!tabById(tab.id)?.sheets.find((x) => x.id === sheet.id)?.preview) view?.focus();
  }, [visible, tab.id, sheet.id]);

  return (
    <div className="sheet-editor" hidden={!visible}>
      <PartSwitch tabId={tab.id} sheet={sheet} />
      <SqlEditor
        sheetId={sheet.id}
        sql={text}
        initialSelection={initialSelection}
        dialect={dialect}
        tables={tables}
        relations={relations}
        snippets={snippets}
        routines={routines}
        constants={constants}
        defaultSchema={tab.schema}
        otherSchema={otherSchema}
        loadSchema={loadSchema}
        reloadTables={reloadTables}
        loadValues={loadValues}
        objects={objects}
        readOnly={writing}
        errors={errors}
        actions={actions}
        onChange={(sql, selection) => {
          const store = useTabs.getState();
          // Aperçu modifié : la feuille est gardée.
          if (sheet.preview && sql !== normalizeLineEndings(sheetText(tab.id, sheet.id)))
            store.pinSheet(tab.id, sheet.id);
          store.updateSheet(tab.id, sheet.id, { sql, selection });
        }}
      />
      <CompileErrors tabId={tab.id} sheetId={sheet.id} />
    </div>
  );
}

/**
 * Onglet « Fichiers » : scripts ouverts sans connexion, avec la coloration de leur dialecte.
 * Pas d'arborescence ni de résultats ; « Associer à une connexion… » les passe dans l'onglet
 * d'une connexion pour les exécuter.
 */
function FilesWorkspace({ tab, active }: { tab: TabShape; active: boolean }) {
  const t = useT();
  const sheet = tab.sheets.find((s) => s.id === tab.activeSheet) ?? tab.sheets[0];
  const dialect = sheet.dialect ?? 'sql';
  const lines = useSheetValue(tab.id, sheet.id, (x) => lineCount(x.sql)) ?? 0;
  return (
    <div className="workspace files-workspace">
      <section className="ws-main">
        <div className="sheet-bar">
          <SheetTabs tab={tab} />
          <div className="sheet-toolbar">
            <Select<Dialect>
              className="toolbar-select dialect-select"
              value={dialect}
              title={t('files.dialect')}
              aria-label={t('files.dialect')}
              onChange={(next) =>
                useTabs.getState().updateSheet(tab.id, sheet.id, { dialect: next })
              }
              options={DIALECTS.map((d) => ({
                value: d,
                label: t(`files.dialects.${d}`),
                icon: <Braces size={13} />,
              }))}
            />
            <button
              type="button"
              className={`icon-btn${sheet.dirty ? ' dirty' : ''}`}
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
            <SheetBoundary
              key={s.id}
              tabId={tab.id}
              sheetId={s.id}
              visible={s.id === sheet.id && active}
            >
              <SheetEditor
                tab={tab}
                sheet={s}
                dialect={s.dialect ?? 'sql'}
                visible={s.id === sheet.id && active}
              />
            </SheetBoundary>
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
const NO_ROUTINES: never[] = [];
const NO_CONSTANTS: never[] = [];
const NO_RELATIONS: Relation[] = [];
const NO_SCHEMAS: never[] = [];

/** Session fermée : bandeau discret, les feuilles restent modifiables. */
function DisconnectedBanner({ tab, connection }: { tab: TabShape; connection: SavedConnection }) {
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
function ConnectionOverlay({ tab, connection }: { tab: TabShape; connection: SavedConnection }) {
  const t = useT();
  const session = useSessions((s) => s.byTab[tab.id]);
  const status = session?.status ?? 'idle';
  // Règle de pare-feu ajoutée par Azure CLI, absente d'une tablette.
  const mobile = useMobile();
  const firewall = status === 'error' && !mobile ? firewallBlock(session?.error) : null;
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
                  {/* Client Oracle introuvable : instructions selon le poste. */}
                  {isEngineError(session?.error) &&
                    session.error.code === 'oracleClientMissing' && (
                      <button
                        type="button"
                        className="btn primary"
                        onClick={() => useUi.getState().open({ kind: 'prerequisites' })}
                      >
                        <ListChecks size={14} /> {t('prerequisites.menu')}
                      </button>
                    )}
                  {/* Entra ID sans session Azure CLI : « az login », puis la connexion. */}
                  <AzureSignIn
                    error={session?.error}
                    onSignedIn={() => {
                      useSessions.setState((s) => ({
                        byTab: { ...s.byTab, [tab.id]: { status: 'idle', completion: {} } },
                      }));
                      void useSessions.getState().ensure(tab.id);
                    }}
                  />
                  {/* Pare-feu d'Azure SQL : règle ajoutée sans quitter Datanuki. */}
                  {firewall && (
                    <button
                      type="button"
                      className="btn primary"
                      onClick={() =>
                        useUi.getState().open({
                          kind: 'azure-firewall',
                          connectionId: connection.id,
                          tabId: tab.id,
                          block: firewall,
                        })
                      }
                    >
                      <BrickWallShield size={14} /> {t('azure.addRule')}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn"
                    onClick={() => useUi.getState().open({ kind: 'connection', connection })}
                  >
                    <Pencil size={14} /> {t('workspace.status.edit')}
                  </button>
                  <button
                    type="button"
                    className={firewall ? 'btn' : 'btn primary'}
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

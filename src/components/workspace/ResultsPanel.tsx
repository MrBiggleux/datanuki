import { AnimatePresence, motion } from 'motion/react';
import {
  ChevronDown,
  ChevronsDown,
  CircleCheck,
  CircleStop,
  Copy,
  CopyPlus,
  Download,
  History as HistoryIcon,
  Play,
  RectangleEllipsis,
  Rows3,
  Search,
  Sparkles,
  SquareTerminal,
  TextCursorInput,
  Trash2,
  TriangleAlert,
  X,
  TextSearch,
  Lock,
  Plus,
  Undo2,
  Check,
  GitCompareArrows,
  ChartColumn,
  Map as MapIcon,
  Table2,
  Pin,
  PinOff,
  RotateCw,
} from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useT, type Translate } from '../../i18n';
import {
  cancelRun,
  closeRuns,
  confirmCloseRuns,
  currentRun,
  fetchAllRows,
  fetchMoreRows,
  runStatements,
} from '../../lib/actions';
import { explainError } from '../../lib/aiActions';
import { blobFileName } from '../../lib/blob';
import { queryKey, tableKey } from '../../lib/gridLayout';
import { downloadCell } from '../../lib/blobActions';
import { backend } from '../../lib/backend';
import { isEngineError } from '../../i18n/errors';
import { useAiEnabled } from '../../store/assist';
import { formatDuration, formatElapsed, relativeTime } from '../../lib/format';
import { openSubset } from '../../lib/subsetActions';
import { openCopy, resultName } from '../../lib/tableCopyActions';
import { withShortcut } from '../../lib/shortcuts';
import { requestGridSearch } from '../../store/gridSearch';
import { useHistory } from '../../store/history';
import { EMPTY_RESULTS, useResults, type ConsoleLine, type Run } from '../../store/results';
import { useSessions } from '../../store/sessions';
import { useSettings } from '../../store/settings';
import { errorText, notify } from '../../store/toasts';
import { openMenu, openMenuBelow } from '../Menu';
import { Empty, Segmented, Spinner } from '../ui';
import { ResultGrid } from './ResultGrid';
import { EditJournalView } from './EditJournalView';
import { LinkedRecordCard } from './LinkedRecord';
import {
  linkTarget,
  useResultEnums,
  useResultLinks,
  type LinkTarget,
} from '../../hooks/useResultLinks';
import { useFollowEnd } from '../../hooks/useFollowEnd';
import type { ResultLink } from '../../lib/foreignKeys';
import type { CellValue, Row } from '../../lib/types';
import { addValueFilter, sortData } from '../../lib/dataViewActions';
import { profileReader } from '../../lib/columnProfileActions';
import {
  changeCount,
  editableColumn,
  NO_CHANGES,
  withInserted,
  type EditTarget,
  type GridChanges,
  rowsCondition,
} from '../../lib/gridEdit';
import { applyGridChanges, loadEditTarget, pendingStatements } from '../../lib/gridEditActions';
import { PROVIDER_DIALECTS } from '../../lib/sql/dialect';
import { connectionById } from '../../store/connections';
import { editKey, useGridEdits } from '../../store/gridEdits';
import { tabById, useSheetValue } from '../../store/tabs';
import { confirm, useUi } from '../../store/ui';
import { useResultCompare, type ComparedResult } from '../../store/resultCompare';
import { useResultViews, type ResultView } from '../../store/resultViews';
import { findGeo } from '../../lib/geo';
import { singleTable } from '../../lib/gridEdit';
import { timeTravelSupported } from '../../lib/timeTravel';
import type { Provider } from '../../lib/types';

/** Base de l'onglet, ou `undefined` sans connexion. */
const providerOfTab = (tabId: string): Provider | undefined => {
  const id = tabById(tabId)?.connectionId;
  return id ? connectionById(id)?.provider : undefined;
};

// Astuce React : `lazy` découpe ces vues dans leur propre fichier, chargé au premier
// affichage d'un graphique ou d'une carte (fond de carte compris) ; la grille n'en paie rien.
const ResultChart = lazy(() => import('./ResultChart'));
const ResultMap = lazy(() => import('./ResultMap'));

/**
 * Panneaux d'une feuille SQL (résultats, console, plan, historique), ancrables
 * (`Dock.tsx`) : `Workspace` les place dans les zones et leur passe la feuille affichée.
 */

/** Requête annulée par l'utilisateur : rien à expliquer. */
const isCancelledError = (error: unknown) => isEngineError(error) && error.code === 'cancelled';

/** Nom de table probable d'une requête (titre d'export, « Copier en INSERT »). */
function tableOf(sql: string) {
  return /\bfrom\s+([\w."[\]]+)/i.exec(sql)?.[1]?.replace(/["[\]]/g, '') ?? 'table';
}

/** Libellé de l'onglet d'un résultat : table lue (ou numéro de l'instruction), jeu. */
function runLabel(run: Run, t: Translate) {
  const table = /\bfrom\s+([\w."[\]]+)/i.exec(run.sql)?.[1]?.replace(/["[\]]/g, '');
  const name = table?.split('.').at(-1) || t('workspace.results.statement', { n: run.index });
  return run.set ? `${name} · ${t('workspace.results.set', { n: run.set })}` : name;
}

/** Résultat affiché d'une feuille : celui choisi, sinon le dernier. */
const activeRun = (sheetId: string) => (s: ReturnType<typeof useResults.getState>) => {
  const results = s.bySheet[sheetId] ?? EMPTY_RESULTS;
  return results.runs.find((r) => r.id === results.activeRun) ?? results.runs.at(-1);
};

/** Épingle ou libère un onglet de résultats (un onglet épinglé n'est jamais remplacé). */
const togglePin = (sheetId: string, run: Run) =>
  useResults.getState().patchRun(sheetId, run.id, { pinned: !run.pinned });

/**
 * Panneau « Résultats » : un onglet par requête (on y revient sans l'exécuter de nouveau) ; la
 * même requête exécutée de nouveau met son onglet à jour, sauf s'il est épinglé, puis la grille.
 */
export function ResultsView({ tabId, sheetId }: { tabId: string; sheetId: string }) {
  const runs = useResults((s) => (s.bySheet[sheetId] ?? EMPTY_RESULTS).runs);
  const run = useResults(activeRun(sheetId));
  // Un seul onglet, épinglé : la bande reste, elle montre l'épingle.
  const tabs = runs.length > 1 || runs.some((r) => r.pinned);
  return (
    <div className="results-body">
      {tabs && <RunTabs sheetId={sheetId} runs={runs} active={run?.id} />}
      <RunView run={run} tabId={tabId} sheetId={sheetId} />
    </div>
  );
}

/** Onglets des résultats : clic pour afficher, × ou clic du milieu pour fermer, menu. */
function RunTabs({ sheetId, runs, active }: { sheetId: string; runs: Run[]; active?: number }) {
  const t = useT();
  const close = (run: Run) =>
    void confirmCloseRuns(sheetId, (r) => r.batch === run.batch && r.index === run.index);
  const menu = (e: React.MouseEvent, run: Run) =>
    openMenu(e, [
      {
        label: t('workspace.results.copySql'),
        icon: <Copy size={15} />,
        onClick: () => {
          void navigator.clipboard.writeText(run.sql);
          notify.flash(t('common.copied', { what: 'SQL' }));
        },
      },
      !!run.outcome?.resultId && {
        label: run.pinned ? t('workspace.results.unpin') : t('workspace.results.pin'),
        icon: run.pinned ? <PinOff size={15} /> : <Pin size={15} />,
        onClick: () => togglePin(sheetId, run),
      },
      '-',
      {
        label: t('workspace.results.close'),
        icon: <X size={15} />,
        onClick: () => close(run),
      },
      {
        label: t('workspace.results.closeOthers'),
        onClick: () => void confirmCloseRuns(sheetId, (r) => r.id !== run.id),
      },
      {
        label: t('workspace.results.closeAll'),
        onClick: () => void confirmCloseRuns(sheetId, () => true),
      },
    ]);
  return (
    <div className="run-chips" role="tablist">
      <AnimatePresence initial={false}>
        {runs.map((r) => (
          <motion.div
            key={r.id}
            layout="position"
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.94 }}
            transition={{ duration: 0.14 }}
            role="tab"
            aria-selected={r.id === active}
            className={`run-chip ${r.status}${r.id === active ? ' active' : ''}${r.pinned ? ' pinned' : ''}`}
            onClick={() => useResults.getState().patch(sheetId, { activeRun: r.id })}
            onAuxClick={(e) => e.button === 1 && close(r)}
            onContextMenu={(e) => menu(e, r)}
            title={r.sql}
          >
            {r.status === 'running' || r.fetching ? (
              <Spinner size={10} />
            ) : r.status === 'error' ? (
              <TriangleAlert size={11} />
            ) : r.outcome?.resultId ? (
              <Rows3 size={11} />
            ) : (
              <CircleCheck size={11} />
            )}
            <span className="ellipsis">{runLabel(r, t)}</span>
            {r.pinned && (
              <Pin size={10} className="run-chip-pin" aria-label={t('workspace.results.pinned')} />
            )}
            {(r.status === 'running' || r.fetching) && <Elapsed run={r} after={1000} />}
            {r.status !== 'running' && !r.fetching && (
              <button
                type="button"
                className="run-chip-close"
                aria-label={t('workspace.results.close')}
                onClick={(e) => {
                  e.stopPropagation();
                  close(r);
                }}
              >
                <X size={11} />
              </button>
            )}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

/** Boutons du panneau « Résultats » : nombre de lignes, toutes les lignes, export. */
export function ResultsActions({
  tabId,
  sheetId,
  sheetTitle,
}: {
  tabId: string;
  sheetId: string;
  sheetTitle: string;
}) {
  const run = useResults(activeRun(sheetId));
  return run ? <RunInfo run={run} sheetId={sheetId} sheetTitle={sheetTitle} tabId={tabId} /> : null;
}

/** Pastilles des onglets : erreurs de la console, plan en cours de calcul. */
export function ConsoleBadge({ sheetId }: { sheetId: string }) {
  const errors = useResults(
    (s) => (s.bySheet[sheetId] ?? EMPTY_RESULTS).console.filter((l) => l.level === 'error').length,
  );
  return errors > 0 ? <span className="results-badge error">{errors}</span> : null;
}

export function PlanBadge({ sheetId }: { sheetId: string }) {
  const loading = useResults((s) => s.bySheet[sheetId]?.plan?.status === 'loading');
  return loading ? <Spinner size={10} /> : null;
}

function RunInfo({
  run,
  sheetId,
  sheetTitle,
  tabId,
}: {
  run: Run;
  sheetId: string;
  sheetTitle: string;
  tabId: string;
}) {
  const t = useT();
  const maxRows = useSettings((s) => s.maxRows);
  const outcome = run.outcome;
  if (run.status === 'running' || run.fetching)
    return (
      <div className="run-info">
        {run.fetching && (
          <>
            <Spinner size={13} />
            <span className="faint">{t('workspace.results.fetching')}</span>
            <Elapsed run={run} after={1000} />
          </>
        )}
        <button
          type="button"
          className="btn small ghost danger-text"
          onClick={() => void cancelRun(tabId, sheetId)}
        >
          <CircleStop size={14} /> {t('workspace.toolbar.cancel')}
        </button>
      </div>
    );
  if (!outcome) return null;
  const name = sheetTitle.startsWith('#') ? tableOf(run.sql) : sheetTitle;
  // Résultat limité qu'on peut relire en entier (simple lecture).
  const partial = outcome.truncated && !!run.query;
  return (
    <div className="run-info">
      {outcome.resultId && !run.set && <EditBar run={run} tabId={tabId} sheetId={sheetId} />}
      {outcome.resultId && (
        <span className="mono run-count">
          {t('common.rows', { count: outcome.rowCount })}
          {outcome.truncated && (
            <span className="badge warn">
              {t('workspace.results.truncated', { count: outcome.rowCount })}
            </span>
          )}
        </span>
      )}
      {partial && (
        <button
          type="button"
          className="btn small ghost"
          title={t('workspace.results.fetchMoreHint', { count: maxRows })}
          onClick={() => void fetchMoreRows(tabId, sheetId, run.id)}
        >
          <ChevronDown size={14} /> {t('workspace.results.fetchMore', { count: maxRows })}
        </button>
      )}
      {partial && (
        <button
          type="button"
          className="btn small ghost"
          title={withShortcut(t('workspace.results.fetchAllHint'), 'runAll', t)}
          onClick={() => void fetchAllRows(tabId, sheetId, run.id)}
        >
          <ChevronsDown size={14} /> {t('workspace.results.fetchAll')}
        </button>
      )}
      <span className="faint mono">{formatDuration(outcome.elapsedMs)}</span>
      {outcome.resultId && <ReplayButton run={run} tabId={tabId} sheetId={sheetId} />}
      {outcome.resultId && (
        <button
          type="button"
          className={`icon-btn small${run.pinned ? ' active' : ''}`}
          title={run.pinned ? t('workspace.results.unpinHint') : t('workspace.results.pinHint')}
          aria-label={run.pinned ? t('workspace.results.unpin') : t('workspace.results.pin')}
          aria-pressed={!!run.pinned}
          onClick={() => togglePin(sheetId, run)}
        >
          {run.pinned ? <PinOff size={14} /> : <Pin size={14} />}
        </button>
      )}
      {outcome.resultId && outcome.columns.length > 0 && (
        <button
          type="button"
          className="icon-btn small"
          title={withShortcut(t('search.inResults'), 'find', t)}
          aria-label={t('search.inResults')}
          onClick={() => requestGridSearch(`${sheetId}:${run.id}`)}
        >
          <TextSearch size={14} />
        </button>
      )}
      {outcome.resultId && outcome.columns.length > 0 && <ViewSwitch run={run} sheetId={sheetId} />}
      {outcome.resultId && <CompareButton run={run} tabId={tabId} />}
      {outcome.resultId && (
        <button
          type="button"
          className="btn small ghost"
          onClick={() =>
            useUi.getState().open({
              kind: 'export',
              source: {
                tabId,
                name,
                resultId: outcome.resultId ?? undefined,
                rowCount: outcome.rowCount,
                partial,
                // Un seul jeu de résultats : la requête peut être relue en flux.
                query: run.set && run.set > 1 ? undefined : run.query,
              },
            })
          }
        >
          <Download size={14} /> {t('workspace.results.export')}
        </button>
      )}
      {/* Un seul jeu de résultats : la requête est relue en flux par la copie. */}
      {outcome.resultId && run.query && !(run.set && run.set > 1) && (
        <button
          type="button"
          className="icon-btn small"
          title={t('copy.menuResult')}
          aria-label={t('copy.menuResult')}
          onClick={() =>
            openCopy(tabId, {
              kind: 'result',
              name: resultName(run.query!),
              query: run.query!,
              columns: outcome.columns,
            })
          }
        >
          <CopyPlus size={14} />
        </button>
      )}
    </div>
  );
}

/** Grille, graphique ou carte (quand le résultat a des géodonnées). */
function ViewSwitch({ run, sheetId }: { run: Run; sheetId: string }) {
  const t = useT();
  const key = `${sheetId}:${run.id}`;
  const view = useResultViews((s) => s.byRun[key] ?? 'grid');
  const columns = run.outcome?.columns;
  const geo = useMemo(() => !!columns && !!findGeo(columns, run.rows), [columns, run.rows]);
  const options: { value: ResultView; label: React.ReactNode; title: string }[] = [
    { value: 'grid', label: <Table2 size={14} />, title: t('chart.views.grid') },
    { value: 'record', label: <RectangleEllipsis size={14} />, title: t('chart.views.record') },
    { value: 'chart', label: <ChartColumn size={14} />, title: t('chart.views.chart') },
    ...(geo || view === 'map'
      ? [{ value: 'map' as const, label: <MapIcon size={14} />, title: t('chart.views.map') }]
      : []),
  ];
  return (
    <Segmented
      value={view}
      options={options}
      onChange={(next) => useResultViews.getState().set(key, next)}
    />
  );
}

/** Côté d'une comparaison : le résultat de l'onglet, avec sa requête et sa connexion. */
function comparedOf(run: Run, tabId: string): ComparedResult | null {
  const outcome = run.outcome;
  if (!outcome?.resultId) return null;
  const connectionId = tabById(tabId)?.connectionId;
  return {
    resultId: outcome.resultId,
    sql: run.sql,
    columns: outcome.columns.map((c) => c.name),
    rows: outcome.rowCount,
    truncated: outcome.truncated,
    connection: (connectionId && connectionById(connectionId)?.name) || '',
    at: run.startedAt,
  };
}

/**
 * « Comparer » : retenir ce résultat (A), puis le comparer à un autre (avant / après une
 * modification, ou d'une base à l'autre).
 */
/** Texte d'une instruction raccourci pour une infobulle. */
const sqlHint = (sql: string) => {
  const text = sql.trim();
  return text.length > 400 ? `${text.slice(0, 399)}…` : text;
};

/**
 * « Rejouer » : exécute de nouveau, dans la feuille, l'instruction qui a donné le résultat
 * affiché — même si l'éditeur a changé depuis. Ses paramètres reprennent les valeurs gardées
 * avec la feuille. Une instruction dont une valeur secrète a été masquée ne peut pas l'être.
 */
function ReplayButton({ run, tabId, sheetId }: { run: Run; tabId: string; sheetId: string }) {
  const t = useT();
  const busy = useResults((s) => !!s.bySheet[sheetId]?.running);
  const secret = run.sql.includes('********');
  const label = secret
    ? t('workspace.results.replaySecret')
    : t('workspace.results.replayHint', { sql: sqlHint(run.sql) });
  const replay = async () => {
    const done = await runStatements(tabId, sheetId, [run.sql]);
    // Rejoué sans erreur : le nouveau résultat (ses jeux de résultats) remplace l'ancien
    // plutôt que de s'y ajouter ; un résultat épinglé reste.
    if (done && done.ok === done.count)
      closeRuns(sheetId, (r) => r.batch === run.batch && r.index === run.index && !r.pinned);
  };
  return (
    <button
      type="button"
      className="icon-btn small"
      disabled={busy || secret}
      title={label}
      aria-label={t('workspace.results.replay')}
      onClick={() => void replay()}
    >
      <RotateCw size={14} />
    </button>
  );
}

function CompareButton({ run, tabId }: { run: Run; tabId: string }) {
  const t = useT();
  const retained = useResultCompare((s) => s.retained);
  const current = comparedOf(run, tabId);
  if (!current) return null;
  // Requête simple sur une table d'une base qui garde l'historique : relue à un instant passé.
  const provider = providerOfTab(tabId);
  const past =
    backend.kind !== 'demo' && timeTravelSupported(provider) && singleTable(run.sql)
      ? provider
      : undefined;
  const sql = (text: string) => {
    const flat = text.replace(/\s+/g, ' ').trim();
    return flat.length > 48 ? `${flat.slice(0, 47)}…` : flat;
  };
  return (
    <button
      type="button"
      className={`btn small ghost${retained ? ' compare-armed' : ''}`}
      title={retained ? t('resultCompare.retainedHint') : undefined}
      onClick={(e) =>
        openMenuBelow(e.currentTarget, [
          retained && {
            label: t('resultCompare.compareWith', { sql: sql(retained.sql) }),
            icon: <GitCompareArrows size={15} />,
            onClick: () =>
              useUi.getState().open({ kind: 'compare-results', a: retained, b: current }),
          },
          {
            label: t('resultCompare.retain'),
            icon: <Pin size={15} />,
            onClick: () =>
              void useResultCompare
                .getState()
                .retain(current)
                .then(() => notify.flash(t('resultCompare.retainedBadge')))
                .catch((e: unknown) => notify.error(t('resultCompare.retain'), e)),
          },
          past && {
            label: t('timeTravel.pastMenu'),
            icon: <HistoryIcon size={15} />,
            onClick: () =>
              useUi
                .getState()
                .open({ kind: 'past-compare', tabId, provider: past, current: current }),
          },
          retained && {
            label: t('resultCompare.forget'),
            icon: <PinOff size={15} />,
            onClick: () => useResultCompare.getState().clear(),
          },
        ])
      }
    >
      <GitCompareArrows size={14} /> {t('resultCompare.menu')}
      {retained && <span className="badge">A</span>}
    </button>
  );
}

/**
 * Temps écoulé d'une exécution en cours (ou de la lecture de toutes les lignes), mis à jour
 * dix fois par seconde ; rien avant `after` ms, pour ne pas faire clignoter les requêtes
 * rapides.
 */
function Elapsed({
  run,
  after = 0,
  className = 'run-chip-elapsed',
}: {
  run: Run;
  after?: number;
  className?: string;
}) {
  const since = run.fetching ? (run.fetchStartedAt ?? run.startedAt) : run.startedAt;
  // astuce React : l'heure courante vit dans un état que l'intervalle met à jour ; le
  // composant seul se redessine, pas tout le panneau des résultats.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(timer);
  }, []);
  const elapsed = Math.max(0, now - since);
  if (elapsed < after) return null;
  return <span className={className}>{formatElapsed(elapsed)}</span>;
}

/**
 * Exécution qui attend la connexion de l'onglet (une autre feuille l'occupe : validation
 * manuelle avec des modifications, plus de connexion libre…) : dit plutôt que de laisser
 * croire que la requête tourne. État relu chaque seconde auprès du moteur.
 */
function WaitingNote({ tabId, sheetId }: { tabId: string; sheetId: string }) {
  const t = useT();
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    const check = () => {
      const sessionId = useSessions.getState().byTab[tabId]?.info?.sessionId;
      const run = currentRun(sheetId);
      if (!sessionId || !run) return;
      backend
        .runState(sessionId, run)
        .then((state) => setWaiting(state === 'waiting'))
        .catch(() => setWaiting(false));
    };
    const timer = window.setInterval(check, 1000);
    check();
    return () => window.clearInterval(timer);
  }, [tabId, sheetId]);
  if (!waiting) return null;
  return <p className="run-waiting faint">{t('workspace.results.waiting')}</p>;
}

function RunView({ run, tabId, sheetId }: { run?: Run; tabId: string; sheetId: string }) {
  const t = useT();
  const ai = useAiEnabled();
  if (!run) return <Empty icon={<Play size={26} />} title={t('workspace.results.empty')} />;
  // Lignes suivantes en cours de lecture (`fetching`) : la grille reste affichée. Astuce React :
  // remplacée par un écran d'attente, elle serait démontée et perdrait sa position et son tri.
  if (run.status === 'running')
    return (
      <Empty icon={<Spinner size={22} />} title={t('workspace.results.running')}>
        <Elapsed run={run} className="run-elapsed" />
        <WaitingNote tabId={tabId} sheetId={sheetId} />
        <button type="button" className="btn small" onClick={() => void cancelRun(tabId, sheetId)}>
          <CircleStop size={14} /> {t('workspace.toolbar.cancel')}
        </button>
      </Empty>
    );
  if (run.status === 'error')
    return (
      <div className="run-error">
        <TriangleAlert size={16} />
        <div>
          <pre>{errorText(run.error)}</pre>
          <pre className="run-error-sql">{run.sql}</pre>
          {ai && !isCancelledError(run.error) && (
            <button
              type="button"
              className="btn small ghost ai-action"
              onClick={() => void explainError(tabId, sheetId, run)}
            >
              <Sparkles size={13} /> {t('assist.actions.explainError')}
            </button>
          )}
        </div>
      </div>
    );
  const outcome = run.outcome!;
  if (!outcome.resultId)
    return (
      <div className="run-done">
        <CircleCheck size={22} />
        <div>
          <strong>
            {outcome.affected !== null
              ? t('workspace.results.affected', { count: outcome.affected })
              : t('workspace.results.done')}
          </strong>
          <div className="faint mono">{formatDuration(outcome.elapsedMs)}</div>
          {outcome.messages.length > 0 && (
            <pre className="run-messages">{outcome.messages.join('\n')}</pre>
          )}
        </div>
      </div>
    );
  if (outcome.rowCount === 0 && outcome.columns.length > 0 && run.rows.length === 0)
    return (
      <>
        <ResultGrid columns={outcome.columns} rows={[]} tableName={tableOf(run.sql)} />
        <div className="grid-empty faint">{t('workspace.results.noRows')}</div>
      </>
    );
  return <ViewedRun run={run} tabId={tabId} sheetId={sheetId} />;
}

/** Résultat affiché en grille (modifiable), en graphique ou sur une carte. */
function ViewedRun({ run, tabId, sheetId }: { run: Run; tabId: string; sheetId: string }) {
  const view = useResultViews((s) => s.byRun[`${sheetId}:${run.id}`] ?? 'grid');
  const columns = run.outcome!.columns;
  // Astuce React : grille et fiche sont le même composant, au même endroit ; il garde son état
  // (sélection, tri, filtres) quand on passe de l'une à l'autre. Ailleurs (autre feuille,
  // console, graphique), la grille est démontée et `store/gridStates.ts` le garde.
  if (view === 'grid' || view === 'record')
    return (
      <EditableGrid
        // Astuce React : sans clé, la même grille servirait au résultat d'une autre feuille et
        // garderait l'état du précédent ; chaque résultat a la sienne.
        key={`${sheetId}:${run.id}`}
        run={run}
        tabId={tabId}
        sheetId={sheetId}
        record={view === 'record'}
      />
    );
  return (
    <Suspense
      fallback={
        <div className="grid-empty">
          <Spinner size={16} />
        </div>
      }
    >
      {view === 'chart' ? (
        <ResultChart columns={columns} rows={run.rows} />
      ) : (
        <ResultMap columns={columns} rows={run.rows} />
      )}
    </Suspense>
  );
}

/**
 * Grille d'un résultat, modifiable si la requête lit une seule table avec sa clé primaire
 * (`lib/gridEditActions.ts`) : cellules, lignes ajoutées ou supprimées, en attente jusqu'à
 * « Appliquer ».
 */
function EditableGrid({
  run,
  tabId,
  sheetId,
  record,
}: {
  run: Run;
  tabId: string;
  sheetId: string;
  record: boolean;
}) {
  const key = editKey(sheetId, run.id);
  // Clés étrangères du résultat ; l'enregistrement lié n'est lu qu'à l'ouverture de sa fiche.
  const links = useResultLinks(tabId, run);
  // Libellés des codes (statut 0, 1, 2…) décrits par un commentaire ou un CHECK.
  const enums = useResultEnums(tabId, run);
  // Feuille « Données » : tri par la base et filtres depuis une cellule.
  const dataSheet = useSheetValue(tabId, sheetId, (s) => !!s.data) ?? false;
  const dataTable = useSheetValue(tabId, sheetId, (s) =>
    s.data ? tableKey(s.data.object.schema, s.data.object.name) : undefined,
  );
  const layoutKey = useMemo(() => dataTable ?? queryKey(run.sql), [dataTable, run.sql]);
  const onRecord = useCallback(
    (on: boolean) => useResultViews.getState().set(`${sheetId}:${run.id}`, on ? 'record' : 'grid'),
    [sheetId, run.id],
  );
  const dataOrder = useSheetValue(tabId, sheetId, (s) => s.data?.order[0]);
  const [linked, setLinked] = useState<{ target: LinkTarget; anchor: DOMRect } | null>(null);
  const openLink = useCallback(
    (link: ResultLink, row: Row, anchor: HTMLElement) => {
      const target = linkTarget(link, row, run.outcome!.columns);
      if (target) setLinked({ target, anchor: anchor.getBoundingClientRect() });
    },
    [run.outcome],
  );
  // Visionneuse d'une valeur binaire : contenu complet lu dans le résultat gardé par le moteur.
  const viewBytes = useCallback(
    (row: number, column: number) => {
      const outcome = run.outcome;
      const meta = outcome?.columns[column];
      if (!outcome?.resultId || !meta) return;
      // Nom proposé à l'enregistrement : celui d'une colonne voisine (`file_name`…), sans
      // extension ici (celle du contenu, connue de la visionneuse).
      const named = blobFileName(outcome.columns, run.rows[row], column, '', row + 1);
      useUi.getState().open({
        kind: 'blob',
        resultId: outcome.resultId,
        row,
        column,
        columnName: meta.name,
        typeName: meta.typeName,
        fileName: named.endsWith('.') ? named.slice(0, -1) : named,
      });
    },
    [run.outcome, run.rows],
  );
  // « Télécharger » d'une cellule binaire : enregistré directement, sans la visionneuse.
  const downloadBytes = useCallback(
    (row: number, column: number) => {
      const outcome = run.outcome;
      if (!outcome?.resultId) return;
      void downloadCell(outcome.resultId, outcome.columns, run.rows[row], row, column);
    },
    [run.outcome, run.rows],
  );
  const state = useGridEdits((s) => s.byRun[key]);
  const historyTarget = typeof state?.target === 'object' ? state.target : null;
  // Historique d'une ligne : table repérée avec sa clé primaire, base qui garde l'historique
  // (pas la démonstration, dont les bases SQLite n'en ont pas).
  const rowHistory = useMemo(
    () =>
      historyTarget && backend.kind !== 'demo' && timeTravelSupported(providerOfTab(tabId))
        ? (row: number) =>
            useUi.getState().open({
              kind: 'row-history',
              tabId,
              target: historyTarget,
              metas: run.outcome!.columns,
              row: run.rows[row],
            })
        : undefined,
    [historyTarget, tabId, run.outcome, run.rows],
  );
  // Astuce React : l'effet lance la recherche de la table hors du rendu (lecture du catalogue).
  useEffect(() => {
    void loadEditTarget(tabId, sheetId, run);
  }, [tabId, sheetId, run]);
  const outcome = run.outcome!;
  // Profil d'une colonne sur tout le résultat : requête relue sans limite, s'il y en a une.
  const profileAll = useMemo(
    () => (outcome.truncated && run.query ? profileReader(tabId, run.query) : undefined),
    [outcome.truncated, run.query, tabId],
  );
  const target = typeof state?.target === 'object' ? state.target : null;
  const editable = useMemo(
    () => (target ? outcome.columns.map((c, i) => editableColumn(target, c, i)) : []),
    [target, outcome.columns],
  );
  // Lignes choisies, désignées par leur clé primaire dans une condition que l'on peut relire.
  const extractRows = useMemo(() => {
    const provider = providerOfTab(tabId);
    if (!target || !provider || provider === 'salesforce') return undefined;
    return (chosen: number[]) =>
      openSubset(tabId, {
        object: { schema: target.schema, name: target.table },
        where: rowsCondition(
          provider,
          target,
          run.outcome!.columns,
          chosen.map((r) => run.rows[r]),
        ),
        rows: chosen.length,
      });
  }, [target, tabId, run.outcome, run.rows]);
  const edit = useMemo(
    () =>
      target && state
        ? {
            target,
            editable,
            changes: state.changes,
            onChange: (changes: GridChanges) => useGridEdits.getState().put(key, { changes }),
          }
        : undefined,
    [target, editable, state, key],
  );
  return (
    <>
      <ResultGrid
        columns={outcome.columns}
        rows={run.rows}
        tableName={tableOf(run.sql)}
        stateKey={key}
        edit={edit}
        connectionId={tabById(tabId)?.connectionId ?? null}
        links={links}
        enums={enums}
        onOpenLink={openLink}
        onViewBytes={viewBytes}
        onDownloadBytes={downloadBytes}
        onRowHistory={rowHistory}
        onExtractRows={extractRows}
        truncated={outcome.truncated}
        onProfileAll={profileAll}
        layoutKey={run.set && run.set > 1 ? `${layoutKey}:${run.set}` : layoutKey}
        record={record}
        onRecord={onRecord}
        {...(dataSheet
          ? {
              serverSort: dataOrder ?? null,
              onServerSort: (column: string, dir?: 'asc' | 'desc' | null) =>
                sortData(tabId, sheetId, column, dir),
              onFilterValue: (column: string, value: CellValue, exclude: boolean) =>
                addValueFilter(tabId, sheetId, column, value, exclude),
            }
          : {})}
      />
      {linked && (
        <LinkedRecordCard
          // Astuce React : la clé recrée la fiche (et sa pile) pour une autre cellule.
          key={`${linked.anchor.left}:${linked.anchor.top}`}
          tabId={tabId}
          start={linked.target}
          anchor={linked.anchor}
          onClose={() => setLinked(null)}
        />
      )}
    </>
  );
}

/** Barre de modification d'un résultat : lecture seule (pourquoi), ou changements en attente. */
function EditBar({ run, tabId, sheetId }: { run: Run; tabId: string; sheetId: string }) {
  const t = useT();
  const key = editKey(sheetId, run.id);
  const state = useGridEdits((s) => s.byRun[key]);
  if (!state || state.target === 'loading') return null;
  if (typeof state.target !== 'object') {
    // Requête qui n'est pas la lecture d'une table : rien à signaler.
    if (state.target === 'query') return null;
    return (
      <span className="edit-readonly faint" title={t(`workspace.edit.readOnly.${state.target}`)}>
        <Lock size={13} />
      </span>
    );
  }
  const count = changeCount(state.changes);
  const apply = () => {
    const tab = tabById(tabId);
    const provider = tab?.connectionId ? connectionById(tab.connectionId)?.provider : undefined;
    if (!provider) return;
    confirm({
      title: t('workspace.edit.applyTitle'),
      message: t('workspace.edit.applyBody', { count }),
      confirm: t('workspace.edit.apply'),
      script: {
        dialect: PROVIDER_DIALECTS[provider],
        statements: pendingStatements(tabId, sheetId, run),
      },
      onConfirm: () => applyGridChanges(tabId, sheetId, run),
    });
  };
  return (
    <div className="edit-bar">
      {count > 0 && (
        <>
          <span className="badge edit-count">{t('workspace.edit.count', { count })}</span>
          <button
            type="button"
            className="icon-btn small"
            title={t('workspace.edit.discard')}
            aria-label={t('workspace.edit.discard')}
            disabled={state.applying}
            onClick={() => useGridEdits.getState().put(key, { changes: NO_CHANGES })}
          >
            <Undo2 size={14} />
          </button>
          <button
            type="button"
            className="btn small primary"
            disabled={state.applying}
            onClick={apply}
          >
            {state.applying ? <Spinner size={12} /> : <Check size={14} />}{' '}
            {t('workspace.edit.apply')}
          </button>
        </>
      )}
      <button
        type="button"
        className="icon-btn small"
        title={t('workspace.edit.addRow')}
        aria-label={t('workspace.edit.addRow')}
        onClick={() =>
          useGridEdits
            .getState()
            .put(key, { changes: withInserted(state.changes, state.target as EditTarget) })
        }
      >
        <Plus size={14} />
      </button>
    </div>
  );
}

export function ConsoleView({ sheetId }: { sheetId: string }) {
  const t = useT();
  const lines = useResults((s) => s.bySheet[sheetId]?.console ?? EMPTY_RESULTS.console);
  if (lines.length === 0)
    return <Empty icon={<SquareTerminal size={26} />} title={t('workspace.console.empty')} />;
  // Clé : chaque feuille suit sa propre console, depuis sa dernière ligne.
  return <ConsoleLines key={sheetId} sheetId={sheetId} lines={lines} />;
}

/** Lignes de la console, défilées jusqu'à la dernière au fil de l'exécution. */
function ConsoleLines({ sheetId, lines }: { sheetId: string; lines: ConsoleLine[] }) {
  const t = useT();
  const running = useResults((s) => !!s.bySheet[sheetId]?.running);
  const follow = useFollowEnd<HTMLDivElement>(lines, running);
  return (
    <div className="console" {...follow}>
      <button
        type="button"
        className="icon-btn small console-clear"
        title={t('workspace.console.clear')}
        onClick={() => useResults.getState().patch(sheetId, { console: [] })}
      >
        <Trash2 size={13} />
      </button>
      <AnimatePresence initial={false}>
        {lines.map((line) => (
          <motion.div
            key={line.id}
            className={`console-line ${line.level}`}
            initial={{ opacity: 0, x: -4 }}
            animate={{ opacity: 1, x: 0 }}
          >
            <span className="console-time mono">{new Date(line.at).toLocaleTimeString()}</span>
            <div className="console-text">
              <span>{line.text}</span>
              {line.sql && (
                <code className="console-sql">{line.sql.replace(/\s+/g, ' ').slice(0, 300)}</code>
              )}
              {line.detail && <pre className="console-detail">{line.detail}</pre>}
            </div>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

/** Vue du panneau Historique : requêtes exécutées, ou journal des modifications. */
type HistoryMode = 'queries' | 'edits';

export function HistoryView({
  connectionId,
  onRerun,
  onInsert,
  onOpen,
}: {
  connectionId: string;
  onRerun: (sql: string) => void;
  onInsert: (sql: string) => void;
  /** Ouvre un script (annulation du journal) dans une nouvelle feuille. */
  onOpen: (sql: string) => void;
}) {
  const t = useT();
  const [mode, setMode] = useState<HistoryMode>('queries');
  const toolbar = (
    <Segmented<HistoryMode>
      value={mode}
      onChange={setMode}
      options={[
        { value: 'queries', label: t('journal.queries'), title: t('journal.queriesHint') },
        { value: 'edits', label: t('journal.edits'), title: t('journal.editsHint') },
      ]}
    />
  );
  return mode === 'edits' ? (
    <EditJournalView connectionId={connectionId} toolbar={toolbar} onOpen={onOpen} />
  ) : (
    <QueryHistory
      connectionId={connectionId}
      toolbar={toolbar}
      onRerun={onRerun}
      onInsert={onInsert}
    />
  );
}

function QueryHistory({
  connectionId,
  toolbar,
  onRerun,
  onInsert,
}: {
  connectionId: string;
  toolbar: React.ReactNode;
  onRerun: (sql: string) => void;
  onInsert: (sql: string) => void;
}) {
  const t = useT();
  const entries = useHistory((s) => s.byConnection[connectionId]);
  const [filter, setFilter] = useState('');
  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return (entries ?? []).filter((e) => !q || e.sql.toLowerCase().includes(q));
  }, [entries, filter]);
  useSettings((s) => s.language);
  return (
    <div className="history">
      <div className="history-toolbar">
        {toolbar}
        <label className="tree-filter">
          <Search size={13} />
          <input
            value={filter}
            placeholder={t('workspace.history.filter')}
            onChange={(e) => setFilter(e.target.value)}
          />
        </label>
        <button
          type="button"
          className="icon-btn small"
          title={t('workspace.history.clear')}
          disabled={!entries?.length}
          onClick={() => useHistory.getState().clear(connectionId)}
        >
          <Trash2 size={13} />
        </button>
      </div>
      {!entries?.length && (
        <Empty icon={<HistoryIcon size={26} />} title={t('workspace.history.empty')} />
      )}
      <div className="history-list">
        {shown.map((entry) => (
          <div
            key={entry.id}
            className={`history-entry${entry.ok ? '' : ' failed'}`}
            onDoubleClick={() => onInsert(entry.sql)}
          >
            {entry.ok ? (
              <CircleCheck size={13} className="history-ok" />
            ) : (
              <TriangleAlert size={13} className="history-ko" />
            )}
            <code className="history-sql">{entry.sql.replace(/\s+/g, ' ')}</code>
            <span className="history-meta faint">
              {entry.rows !== undefined
                ? t('common.rows', { count: entry.rows })
                : entry.affected !== null && entry.affected !== undefined
                  ? t('workspace.results.affected', { count: entry.affected })
                  : ''}
              {' · '}
              {formatDuration(entry.ms)} · {relativeTime(entry.at)}
            </span>
            <button
              type="button"
              className="icon-btn small"
              title={t('workspace.history.insert')}
              onClick={() => onInsert(entry.sql)}
            >
              <TextCursorInput size={13} />
            </button>
            <button
              type="button"
              className="icon-btn small"
              title={t('workspace.history.rerun')}
              onClick={() => onRerun(entry.sql)}
            >
              <Play size={13} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

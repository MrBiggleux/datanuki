import { AnimatePresence, motion } from 'motion/react';
import {
  ChevronsDown,
  CircleCheck,
  CircleStop,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  History as HistoryIcon,
  Play,
  Rows3,
  Search,
  SquareTerminal,
  TextCursorInput,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useT, type Translate } from '../../i18n';
import { cancelRun, closeRuns, exportRun, fetchAllRows } from '../../lib/actions';
import { formatDuration, relativeTime } from '../../lib/format';
import { withShortcut } from '../../lib/shortcuts';
import { useHistory } from '../../store/history';
import { EMPTY_RESULTS, useResults, type Run } from '../../store/results';
import { useSettings } from '../../store/settings';
import { errorText, notify } from '../../store/toasts';
import { openMenu, openMenuBelow } from '../Menu';
import { Empty, Spinner } from '../ui';
import { ResultGrid } from './ResultGrid';

/**
 * Panneaux d'une feuille SQL (résultats, console, plan, historique), ancrables
 * (`Dock.tsx`) : `Workspace` les place dans les zones et leur passe la feuille affichée.
 */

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

/**
 * Panneau « Résultats » : un onglet par résultat (les exécutions précédentes restent
 * ouvertes : on revient à un SELECT sans l'exécuter de nouveau), puis la grille.
 */
export function ResultsView({ tabId, sheetId }: { tabId: string; sheetId: string }) {
  const runs = useResults((s) => (s.bySheet[sheetId] ?? EMPTY_RESULTS).runs);
  const run = useResults(activeRun(sheetId));
  return (
    <div className="results-body">
      {runs.length > 1 && <RunTabs sheetId={sheetId} runs={runs} active={run?.id} />}
      <RunView run={run} tabId={tabId} />
    </div>
  );
}

/** Onglets des résultats : clic pour afficher, × ou clic du milieu pour fermer, menu. */
function RunTabs({ sheetId, runs, active }: { sheetId: string; runs: Run[]; active?: number }) {
  const t = useT();
  const close = (run: Run) => closeRuns(sheetId, (r) => r.id === run.id);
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
      '-',
      {
        label: t('workspace.results.close'),
        icon: <X size={15} />,
        onClick: () => close(run),
      },
      {
        label: t('workspace.results.closeOthers'),
        onClick: () => closeRuns(sheetId, (r) => r.id !== run.id),
      },
      { label: t('workspace.results.closeAll'), onClick: () => closeRuns(sheetId, () => true) },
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
            className={`run-chip ${r.status}${r.id === active ? ' active' : ''}`}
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
  const outcome = run.outcome;
  if (run.status === 'running' || run.fetching)
    return (
      <button
        type="button"
        className="btn small ghost danger-text"
        onClick={() => void cancelRun(tabId)}
      >
        <CircleStop size={14} /> {t('workspace.toolbar.cancel')}
      </button>
    );
  if (!outcome) return null;
  const name = sheetTitle.startsWith('#') ? tableOf(run.sql) : sheetTitle;
  // Résultat limité qu'on peut relire en entier (simple lecture).
  const partial = outcome.truncated && !!run.query;
  return (
    <div className="run-info">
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
          title={withShortcut(t('workspace.results.fetchAllHint'), 'runAll', t)}
          onClick={() => void fetchAllRows(tabId, sheetId, run.id)}
        >
          <ChevronsDown size={14} /> {t('workspace.results.fetchAll')}
        </button>
      )}
      <span className="faint mono">{formatDuration(outcome.elapsedMs)}</span>
      {outcome.resultId && (
        <button
          type="button"
          className="btn small ghost"
          onClick={(e) =>
            openMenuBelow(e.currentTarget, [
              partial && `#${t('workspace.results.exportShown', { count: outcome.rowCount })}`,
              {
                label: t('workspace.results.exportXlsx'),
                icon: <FileSpreadsheet size={15} />,
                onClick: () => void exportRun(run, 'xlsx', name),
              },
              {
                label: t('workspace.results.exportCsv'),
                icon: <FileText size={15} />,
                onClick: () => void exportRun(run, 'csv', name),
              },
              ...(partial
                ? [
                    '-' as const,
                    `#${t('workspace.results.exportAll')}` as const,
                    {
                      label: t('workspace.results.exportXlsx'),
                      icon: <FileSpreadsheet size={15} />,
                      onClick: () => void exportRun(run, 'xlsx', name, { tabId }),
                    },
                    {
                      label: t('workspace.results.exportCsv'),
                      icon: <FileText size={15} />,
                      onClick: () => void exportRun(run, 'csv', name, { tabId }),
                    },
                  ]
                : []),
            ])
          }
        >
          <Download size={14} /> {t('workspace.results.export')}
        </button>
      )}
    </div>
  );
}

function RunView({ run, tabId }: { run?: Run; tabId: string }) {
  const t = useT();
  if (!run) return <Empty icon={<Play size={26} />} title={t('workspace.results.empty')} />;
  if (run.status === 'running' || run.fetching)
    return (
      <Empty
        icon={<Spinner size={22} />}
        title={t(run.fetching ? 'workspace.results.fetching' : 'workspace.results.running')}
      >
        <button type="button" className="btn small" onClick={() => void cancelRun(tabId)}>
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
  return <ResultGrid columns={outcome.columns} rows={run.rows} tableName={tableOf(run.sql)} />;
}

export function ConsoleView({ sheetId }: { sheetId: string }) {
  const t = useT();
  const lines = useResults((s) => s.bySheet[sheetId]?.console ?? EMPTY_RESULTS.console);
  if (lines.length === 0)
    return <Empty icon={<SquareTerminal size={26} />} title={t('workspace.console.empty')} />;
  return (
    <div className="console">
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

export function HistoryView({
  connectionId,
  onRerun,
  onInsert,
}: {
  connectionId: string;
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
  if (!entries?.length)
    return <Empty icon={<HistoryIcon size={26} />} title={t('workspace.history.empty')} />;
  return (
    <div className="history">
      <div className="history-toolbar">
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
          onClick={() => useHistory.getState().clear(connectionId)}
        >
          <Trash2 size={13} />
        </button>
      </div>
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

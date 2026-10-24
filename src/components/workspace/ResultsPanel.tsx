import { AnimatePresence, motion } from 'motion/react';
import {
  CircleCheck,
  CircleStop,
  Download,
  FileSpreadsheet,
  FileText,
  History as HistoryIcon,
  Network,
  Play,
  Rows3,
  Search,
  SquareTerminal,
  TextCursorInput,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { cancelRun, exportRun } from '../../lib/actions';
import { formatDuration, relativeTime } from '../../lib/format';
import { useHistory } from '../../store/history';
import {
  EMPTY_RESULTS,
  useResults,
  type ResultsPanel as Panel,
  type Run,
} from '../../store/results';
import { useSettings } from '../../store/settings';
import { errorText } from '../../store/toasts';
import { openMenuBelow } from '../Menu';
import { Empty, Spinner } from '../ui';
import { PlanView } from './PlanView';
import { ResultGrid } from './ResultGrid';

const TABS: { id: Panel; icon: typeof Rows3 }[] = [
  { id: 'results', icon: Rows3 },
  { id: 'console', icon: SquareTerminal },
  { id: 'plan', icon: Network },
  { id: 'history', icon: HistoryIcon },
];

/** Nom de table probable d'une requête (titre d'export, « Copier en INSERT »). */
function tableOf(sql: string) {
  return /\bfrom\s+([\w."[\]]+)/i.exec(sql)?.[1]?.replace(/["[\]]/g, '') ?? 'table';
}

export function ResultsPanel({
  tabId,
  sheetId,
  connectionId,
  sheetTitle,
  onRerun,
  onInsert,
}: {
  tabId: string;
  sheetId: string;
  connectionId: string;
  sheetTitle: string;
  onRerun: (sql: string) => void;
  onInsert: (sql: string) => void;
}) {
  const t = useT();
  const results = useResults((s) => s.bySheet[sheetId] ?? EMPTY_RESULTS);
  const run = results.runs.find((r) => r.id === results.activeRun) ?? results.runs.at(-1);
  const errors = results.console.filter((l) => l.level === 'error').length;
  const setPanel = (panel: Panel) => useResults.getState().patch(sheetId, { panel });

  return (
    <div className="results-panel">
      <div className="results-tabs" role="tablist">
        {TABS.map(({ id, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={results.panel === id}
            className={`results-tab${results.panel === id ? ' active' : ''}`}
            onClick={() => setPanel(id)}
          >
            {results.panel === id && (
              // Astuce React (motion) : `layoutDependency` limite la mesure de la pastille au
              // changement d'onglet ; sinon, redimensionner le panneau la déplace et motion
              // anime ce déplacement après coup.
              <motion.span
                layoutId={`results-pill-${sheetId}`}
                layoutDependency={results.panel}
                className="results-pill"
              />
            )}
            <Icon size={14} />
            <span>{t(`workspace.results.tabs.${id}`)}</span>
            {id === 'console' && errors > 0 && (
              <span className="results-badge error">{errors}</span>
            )}
            {id === 'plan' && results.plan?.status === 'loading' && <Spinner size={10} />}
          </button>
        ))}
        <span className="grow" />
        {results.panel === 'results' && run && (
          <RunInfo run={run} sheetTitle={sheetTitle} tabId={tabId} />
        )}
      </div>

      <div className="results-body">
        {results.panel === 'results' && (
          <>
            {results.runs.length > 1 && (
              <div className="run-chips">
                {results.runs.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    className={`run-chip ${r.status}${r.id === run?.id ? ' active' : ''}`}
                    onClick={() => useResults.getState().patch(sheetId, { activeRun: r.id })}
                    title={r.sql}
                  >
                    {r.status === 'running' ? (
                      <Spinner size={10} />
                    ) : r.status === 'error' ? (
                      <TriangleAlert size={11} />
                    ) : r.outcome?.resultId ? (
                      <Rows3 size={11} />
                    ) : (
                      <CircleCheck size={11} />
                    )}
                    {t('workspace.results.statement', { n: r.index })}
                    {r.set && (
                      <span className="faint">· {t('workspace.results.set', { n: r.set })}</span>
                    )}
                  </button>
                ))}
              </div>
            )}
            <RunView run={run} tabId={tabId} />
          </>
        )}
        {results.panel === 'console' && <ConsoleView sheetId={sheetId} />}
        {results.panel === 'plan' && <PlanView state={results.plan} />}
        {results.panel === 'history' && (
          <HistoryView connectionId={connectionId} onRerun={onRerun} onInsert={onInsert} />
        )}
      </div>
    </div>
  );
}

function RunInfo({ run, sheetTitle, tabId }: { run: Run; sheetTitle: string; tabId: string }) {
  const t = useT();
  const outcome = run.outcome;
  if (run.status === 'running')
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
  return (
    <div className="run-info">
      {outcome.resultId && (
        <span className="mono">
          {t('common.rows', { count: outcome.rowCount })}
          {outcome.truncated && (
            <span className="badge warn">
              {t('workspace.results.truncated', { count: outcome.rowCount })}
            </span>
          )}
        </span>
      )}
      <span className="faint mono">{formatDuration(outcome.elapsedMs)}</span>
      {outcome.resultId && (
        <button
          type="button"
          className="btn small ghost"
          onClick={(e) =>
            openMenuBelow(e.currentTarget, [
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
  if (run.status === 'running')
    return (
      <Empty icon={<Spinner size={22} />} title={t('workspace.results.running')}>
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

function ConsoleView({ sheetId }: { sheetId: string }) {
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

function HistoryView({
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

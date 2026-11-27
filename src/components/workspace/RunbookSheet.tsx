import { motion } from 'motion/react';
import {
  BookOpenCheck,
  CheckCircle2,
  ChevronsDown,
  CircleStop,
  Eye,
  Pencil,
  Play,
  Save,
  TriangleAlert,
} from 'lucide-react';
import { lazy, Suspense, useMemo, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { cancelRun, runStatements } from '../../lib/actions';
import { formatDuration } from '../../lib/format';
import { saveSheetToFile } from '../../lib/fileActions';
import { parseRunbook, PREVIEW_ROWS, type RunbookCell } from '../../lib/runbook';
import { PROVIDER_DIALECTS, type Dialect } from '../../lib/sql/dialect';
import { splitStatements } from '../../lib/sql/split';
import type { CellValue, ColumnMeta, Provider } from '../../lib/types';
import { saveSheet } from '../../lib/worksheetActions';
import { resultsOf, useResults } from '../../store/results';
import { useSheetValue, useTabs } from '../../store/tabs';
import { MarkdownView } from '../MarkdownView';
import { Segmented, Spinner } from '../ui';

// Éditeur CodeMirror chargé à la demande (comme la visionneuse de textes longs).
const CodeView = lazy(() => import('./TextViewer').then((m) => ({ default: m.CodeView })));

type SqlCell = Extract<RunbookCell, { kind: 'sql' }>;

/** État d'une cellule après son exécution (non gardé : un runbook se rejoue). */
interface CellRun {
  status: 'running' | 'done' | 'error' | 'cancelled';
  ok?: number;
  count?: number;
  ms?: number;
  preview?: { columns: ColumnMeta[]; rows: CellValue[][]; total: number };
  /** Texte de la cellule exécutée : un changement depuis efface l'état. */
  text: string;
}

/**
 * Feuille « runbook » : un document Markdown dont les blocs ```sql sont des cellules à
 * exécuter une à une (« Exécuter ») ou toutes dans l'ordre (« Tout exécuter », arrêt à la
 * première erreur), dans la session de l'onglet — paramètres, garde-fous et transactions
 * compris ; le résultat complet est dans le panneau Résultats, un aperçu sous la cellule.
 * « Modifier » montre le texte du document ; il s'enregistre comme une feuille ou en .md.
 */
export function RunbookSheet({
  tabId,
  sheetId,
  provider,
}: {
  tabId: string;
  sheetId: string;
  provider: Provider;
}) {
  const t = useT();
  const text = useSheetValue(tabId, sheetId, (s) => s.sql) ?? '';
  const running = useResults((s) => !!s.bySheet[sheetId]?.running);
  const [mode, setMode] = useState<'run' | 'edit'>(() => (text.trim() ? 'run' : 'edit'));
  const [runs, setRuns] = useState<Record<number, CellRun>>({});
  const stopAll = useRef(false);
  const cells = useMemo(() => parseRunbook(text), [text]);
  const sqlCells = cells.filter((c): c is SqlCell => c.kind === 'sql');
  const dialect = PROVIDER_DIALECTS[provider];

  const runCell = async (cell: SqlCell): Promise<boolean> => {
    const statements = splitStatements(cell.text, dialect)
      .map((s) => s.text)
      .filter((s) => s.trim());
    if (!statements.length) return true;
    setRuns((r) => ({ ...r, [cell.index]: { status: 'running', text: cell.text } }));
    const started = performance.now();
    const before = Math.max(0, ...resultsOf(sheetId).runs.map((r) => r.id));
    const summary = await runStatements(tabId, sheetId, statements);
    // Dernier jeu de résultats produit par la cellule : son aperçu.
    const produced = resultsOf(sheetId).runs.filter(
      (r) => r.id > before && r.outcome?.columns.length,
    );
    const last = produced.at(-1);
    const ok = !!summary && summary.ok === summary.count && !summary.stopped;
    setRuns((r) => ({
      ...r,
      [cell.index]: {
        status: !summary ? 'cancelled' : ok ? 'done' : 'error',
        ok: summary?.ok,
        count: summary?.count,
        ms: performance.now() - started,
        text: cell.text,
        preview: last?.outcome
          ? {
              columns: last.outcome.columns,
              rows: last.rows.slice(0, PREVIEW_ROWS),
              total: last.outcome.rowCount,
            }
          : undefined,
      },
    }));
    return ok;
  };

  const runAll = async () => {
    stopAll.current = false;
    for (const cell of sqlCells) {
      if (stopAll.current) break;
      if (!(await runCell(cell))) break;
    }
  };

  const save = () => void saveSheet(tabId, sheetId);

  return (
    <div className="runbook-sheet">
      <div className="runbook-bar">
        <BookOpenCheck size={15} className="faint" />
        <Segmented
          value={mode}
          onChange={setMode}
          options={[
            {
              value: 'run',
              label: (
                <>
                  <Eye size={13} /> {t('runbooks.read')}
                </>
              ),
            },
            {
              value: 'edit',
              label: (
                <>
                  <Pencil size={13} /> {t('runbooks.edit')}
                </>
              ),
            },
          ]}
        />
        <span className="grow" />
        {running ? (
          <button
            type="button"
            className="btn small ghost danger-text"
            onClick={() => {
              stopAll.current = true;
              void cancelRun(tabId, sheetId);
            }}
          >
            <CircleStop size={14} /> {t('workspace.toolbar.cancel')}
          </button>
        ) : (
          <button
            type="button"
            className="btn small primary"
            disabled={!sqlCells.length}
            title={t('runbooks.runAllHint')}
            onClick={() => void runAll()}
          >
            <ChevronsDown size={14} /> {t('runbooks.runAll')}
          </button>
        )}
        <button type="button" className="icon-btn small" title={t('runbooks.save')} onClick={save}>
          <Save size={14} />
        </button>
        <button
          type="button"
          className="btn small ghost"
          title={t('runbooks.exportHint')}
          onClick={() => void saveSheetToFile(tabId, sheetId, true)}
        >
          {t('runbooks.export')}
        </button>
      </div>
      <Suspense fallback={<Spinner size={16} />}>
        {mode === 'edit' ? (
          <div className="runbook-source">
            <CodeView
              text={text}
              language="markdown"
              onChange={(sql) => useTabs.getState().updateSheet(tabId, sheetId, { sql })}
            />
          </div>
        ) : (
          <div className="runbook-cells">
            {cells.length === 0 && <p className="faint runbook-empty">{t('runbooks.empty')}</p>}
            {cells.map((cell, i) =>
              cell.kind === 'markdown' ? (
                <div key={`m${i}`} className="runbook-markdown">
                  <MarkdownView text={cell.text} />
                </div>
              ) : (
                <SqlCellView
                  key={`s${cell.index}`}
                  cell={cell}
                  dialect={dialect}
                  run={runs[cell.index]?.text === cell.text ? runs[cell.index] : undefined}
                  disabled={running}
                  onRun={() => void runCell(cell)}
                />
              ),
            )}
          </div>
        )}
      </Suspense>
    </div>
  );
}

function SqlCellView({
  cell,
  dialect,
  run,
  disabled,
  onRun,
}: {
  cell: SqlCell;
  dialect: Dialect;
  run?: CellRun;
  disabled: boolean;
  onRun: () => void;
}) {
  const t = useT();
  return (
    <motion.div
      className={`runbook-cell ${run?.status ?? ''}`}
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
    >
      <div className="runbook-cell-head">
        <span className="runbook-cell-index mono">[{cell.index}]</span>
        <button
          type="button"
          className="btn small"
          disabled={disabled}
          title={t('runbooks.runCellHint')}
          onClick={onRun}
        >
          <Play size={13} /> {t('runbooks.runCell')}
        </button>
        {run && (
          <span className={`runbook-status ${run.status}`}>
            {run.status === 'running' ? (
              <Spinner size={11} />
            ) : run.status === 'done' ? (
              <CheckCircle2 size={13} />
            ) : (
              <TriangleAlert size={13} />
            )}
            {run.status === 'running'
              ? t('runbooks.running')
              : run.status === 'cancelled'
                ? t('runbooks.cancelled')
                : t('runbooks.done', { ok: run.ok ?? 0, count: run.count ?? 0 })}
            {run.ms !== undefined && <span className="faint"> · {formatDuration(run.ms)}</span>}
          </span>
        )}
      </div>
      <div className="runbook-code">
        {/* Clé : le texte — CodeView ne relit pas son texte une fois créé. */}
        <CodeView key={cell.text} text={cell.text} language="sql" dialect={dialect} />
      </div>
      {run?.preview && (
        <div className="runbook-preview">
          <table>
            <thead>
              <tr>
                {run.preview.columns.map((c, i) => (
                  <th key={i}>{c.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {run.preview.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((v, c) => (
                    <td key={c} className={v === null ? 'null' : undefined}>
                      {v === null ? 'NULL' : String(v).slice(0, 120)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {run.preview.total > run.preview.rows.length && (
            <div className="faint runbook-more">
              {t('runbooks.more', { shown: run.preview.rows.length, total: run.preview.total })}
            </div>
          )}
        </div>
      )}
    </motion.div>
  );
}

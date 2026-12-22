import {
  ArrowDown,
  ArrowUp,
  Check,
  Clock,
  Eye,
  EyeOff,
  FileCode2,
  ListFilter,
  NotebookPen,
  Plus,
  RotateCw,
  Table2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../../i18n';
import {
  dataQuery,
  dateColumns,
  dateText,
  FILTER_OPS,
  withPeriod,
  type DataFilter,
  type DataView,
  type FilterOp,
} from '../../lib/dataView';
import {
  kindsOf,
  loadTimeline,
  newFilter,
  refreshData,
  tableColumns,
  updateDataView,
  type Timeline,
} from '../../lib/dataViewActions';
import type { ColumnInfo, Provider } from '../../lib/types';
import { useEditJournal } from '../../store/editJournal';
import { useResults } from '../../store/results';
import { useUi } from '../../store/ui';
import { useSheetValue, useTabs } from '../../store/tabs';
import { Select } from '../Select';
import { Spinner } from '../ui';
import { ResultsActions, ResultsView } from './ResultsPanel';

/** Opérateurs sans valeur à saisir. */
const NO_VALUE: FilterOp[] = ['null', 'not-null'];

/**
 * Feuille « Données » d'une table (« Modifier les données » de l'arborescence) : pas
 * d'éditeur SQL, la grille sur toute la hauteur et modifiable ; au-dessus, une condition
 * libre (WHERE), des filtres par colonne, le tri fait par la base (clic sur un en-tête) et,
 * pour une table datée, une frise du nombre de lignes par période où l'on choisit une plage.
 */
export function DataSheet({
  tabId,
  sheetId,
  provider,
}: {
  tabId: string;
  sheetId: string;
  provider: Provider;
}) {
  const t = useT();
  const view = useSheetValue(tabId, sheetId, (s) => s.data);
  const running = useResults((s) => !!s.bySheet[sheetId]?.running);
  const [columns, setColumns] = useState<ColumnInfo[]>([]);
  const objectKey = view ? `${view.object.schema}.${view.object.name}` : '';
  // Journal des modifications de cette table (bouton « Journal ») : un nombre, pas la liste.
  const connectionId = useTabs((s) => s.tabs.find((x) => x.id === tabId)?.connectionId ?? null);
  const journalCount = useEditJournal(
    (s) =>
      (s.byConnection[connectionId ?? ''] ?? []).filter(
        (e) => e.table.toLowerCase() === objectKey.toLowerCase(),
      ).length,
  );
  useEffect(() => {
    if (!view) return;
    let cancelled = false;
    void tableColumns(tabId, view.object).then((c) => !cancelled && setColumns(c));
    return () => {
      cancelled = true;
    };
    // Astuce React : la clé de l'objet suffit (la vue change à chaque filtre).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabId, objectKey]);
  const [editing, setEditing] = useState<string | null>(null);
  const dates = useMemo(() => dateColumns(columns), [columns]);

  if (!view) return null;
  const update = (patch: Partial<DataView>, refresh = true) =>
    void updateDataView(tabId, sheetId, patch, refresh);
  // Frise : première colonne de date par défaut, masquée si l'utilisateur l'a fermée.
  const timeColumn = view.timeColumn === undefined ? (dates[0] ?? null) : view.timeColumn;
  const order = view.order[0];

  const setFilter = (filter: DataFilter) =>
    update({ filters: view.filters.map((f) => (f.id === filter.id ? filter : f)) });
  const removeFilter = (id: string) => update({ filters: view.filters.filter((f) => f.id !== id) });

  const openAsQuery = () => {
    const sql = dataQuery(provider, view, kindsOf(columns));
    useTabs.getState().addSheet(tabId, { title: view.object.name, sql: `${sql};\n` });
  };

  return (
    <div className="data-sheet">
      <div className="data-bar">
        <Table2 size={15} className="faint" />
        <strong className="mono ellipsis">
          {view.object.schema ? `${view.object.schema}.` : ''}
          {view.object.name}
        </strong>
        <span className="grow" />
        {running && <Spinner size={12} />}
        {dates.length > 0 && (
          <button
            type="button"
            className={`btn small ghost${timeColumn ? ' active' : ''}`}
            title={t('dataView.timelineHint')}
            onClick={() => update({ timeColumn: timeColumn ? null : dates[0] }, false)}
          >
            <Clock size={13} /> {t('dataView.timeline')}
          </button>
        )}
        <button
          type="button"
          className="btn small ghost"
          title={t('journal.buttonHint')}
          disabled={!connectionId}
          onClick={() =>
            connectionId &&
            useUi.getState().open({ kind: 'edit-journal', tabId, connectionId, table: objectKey })
          }
        >
          <NotebookPen size={13} /> {t('journal.button')}
          {journalCount > 0 && <span className="data-count">{journalCount}</span>}
        </button>
        <button
          type="button"
          className="btn small ghost"
          title={t('dataView.asQueryHint')}
          onClick={openAsQuery}
        >
          <FileCode2 size={13} /> {t('dataView.asQuery')}
        </button>
        <button
          type="button"
          className="icon-btn small"
          title={t('common.refresh')}
          aria-label={t('common.refresh')}
          disabled={running}
          onClick={() => void refreshData(tabId, sheetId)}
        >
          <RotateCw size={14} />
        </button>
      </div>

      <div className="data-filters">
        <WhereField value={view.where} onApply={(where) => update({ where })} />
        <div className="data-chips">
          {view.filters.map((f) => (
            <FilterChip
              key={f.id}
              filter={f}
              active={editing === f.id}
              onEdit={() => setEditing(editing === f.id ? null : f.id)}
              onToggle={() => setFilter({ ...f, off: !f.off })}
              onRemove={() => removeFilter(f.id)}
            />
          ))}
          {order && (
            <span className="data-chip order" title={t('dataView.sortHint')}>
              {order.dir === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
              <span className="mono">{order.column}</span>
              <button
                type="button"
                className="data-chip-x"
                aria-label={t('dataView.removeSort')}
                title={t('dataView.removeSort')}
                onClick={() => update({ order: [] })}
              >
                <X size={11} />
              </button>
            </span>
          )}
          <button
            type="button"
            className="btn small ghost"
            disabled={!columns.length}
            onClick={() => {
              const filter = newFilter(columns[0]?.name ?? '');
              update({ filters: [...view.filters, filter] }, false);
              setEditing(filter.id);
            }}
          >
            <Plus size={13} /> {t('dataView.addFilter')}
          </button>
        </div>
        {editing && view.filters.some((f) => f.id === editing) && (
          <FilterEditor
            key={editing}
            filter={view.filters.find((f) => f.id === editing)!}
            columns={columns}
            onApply={(f) => {
              setFilter(f);
              setEditing(null);
            }}
            onCancel={() => setEditing(null)}
          />
        )}
      </div>

      {timeColumn && (
        <TimelineView
          tabId={tabId}
          view={view}
          column={timeColumn}
          columns={dates}
          onColumn={(c) => update({ timeColumn: c }, false)}
          onPick={(from, to, bucket) =>
            update({
              filters: withPeriod(
                view.filters,
                timeColumn,
                from,
                to,
                bucket,
                Math.random().toString(36).slice(2, 10),
              ),
            })
          }
          onClear={() =>
            update({
              filters: view.filters.filter((f) => !(f.column === timeColumn && f.op === 'between')),
            })
          }
        />
      )}

      <div className="data-results">
        <div className="data-results-bar">
          <ResultsActions tabId={tabId} sheetId={sheetId} sheetTitle={view.object.name} />
        </div>
        <ResultsView tabId={tabId} sheetId={sheetId} />
      </div>
    </div>
  );
}

/** Condition libre (sans WHERE), appliquée par Entrée ou en quittant le champ. */
function WhereField({ value, onApply }: { value: string; onApply: (where: string) => void }) {
  const t = useT();
  // Astuce React : brouillon local, réaligné quand la valeur enregistrée change ailleurs.
  const [draft, setDraft] = useState({ base: value, text: value });
  const text = draft.base === value ? draft.text : value;
  const apply = () => {
    if (text.trim() !== value.trim()) onApply(text.trim());
  };
  return (
    <div className="data-where">
      <span className="data-where-label mono">WHERE</span>
      <input
        className="mono"
        value={text}
        spellCheck={false}
        placeholder={t('dataView.wherePlaceholder')}
        aria-label={t('dataView.where')}
        onChange={(e) => setDraft({ base: value, text: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === 'Enter') apply();
          if (e.key === 'Escape') setDraft({ base: value, text: value });
        }}
        onBlur={apply}
      />
      {value && (
        <button
          type="button"
          className="icon-btn small"
          title={t('dataView.clearWhere')}
          aria-label={t('dataView.clearWhere')}
          onClick={() => onApply('')}
        >
          <X size={12} />
        </button>
      )}
    </div>
  );
}

function FilterChip({
  filter,
  active,
  onEdit,
  onToggle,
  onRemove,
}: {
  filter: DataFilter;
  active: boolean;
  onEdit: () => void;
  onToggle: () => void;
  onRemove: () => void;
}) {
  const t = useT();
  const value =
    filter.op === 'between'
      ? `${filter.value || '…'} → ${filter.value2 || '…'}`
      : NO_VALUE.includes(filter.op)
        ? ''
        : (filter.value ?? '');
  return (
    <span className={`data-chip${filter.off ? ' off' : ''}${active ? ' active' : ''}`}>
      <button
        type="button"
        className="data-chip-body"
        title={t('dataView.editFilter')}
        onClick={onEdit}
      >
        <ListFilter size={12} />
        <span className="mono">{filter.column}</span>
        <span className="data-chip-op">{t(`dataView.ops.${filter.op}`)}</span>
        {value && <span className="mono ellipsis data-chip-value">{value}</span>}
      </button>
      <button
        type="button"
        className="data-chip-x"
        title={t(filter.off ? 'dataView.enableFilter' : 'dataView.disableFilter')}
        aria-label={t(filter.off ? 'dataView.enableFilter' : 'dataView.disableFilter')}
        onClick={onToggle}
      >
        {filter.off ? <EyeOff size={11} /> : <Eye size={11} />}
      </button>
      <button
        type="button"
        className="data-chip-x"
        title={t('dataView.removeFilter')}
        aria-label={t('dataView.removeFilter')}
        onClick={onRemove}
      >
        <X size={11} />
      </button>
    </span>
  );
}

/** Édition d'un filtre : colonne, opérateur, valeur(s). */
function FilterEditor({
  filter,
  columns,
  onApply,
  onCancel,
}: {
  filter: DataFilter;
  columns: ColumnInfo[];
  onApply: (filter: DataFilter) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const [draft, setDraft] = useState(filter);
  const apply = () => onApply(draft);
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') apply();
    if (e.key === 'Escape') onCancel();
  };
  return (
    <div className="data-filter-editor">
      <Select
        value={draft.column}
        options={columns.map((c) => ({ value: c.name, label: c.name }))}
        onChange={(column) => setDraft({ ...draft, column })}
        aria-label={t('dataView.column')}
      />
      <Select<FilterOp>
        value={draft.op}
        options={FILTER_OPS.map((op) => ({ value: op, label: t(`dataView.ops.${op}`) }))}
        onChange={(op) => setDraft({ ...draft, op })}
        aria-label={t('dataView.operator')}
      />
      {!NO_VALUE.includes(draft.op) && (
        <input
          className="input mono"
          autoFocus
          value={draft.value ?? ''}
          placeholder={t(
            draft.op === 'in'
              ? 'dataView.inPlaceholder'
              : draft.op === 'between'
                ? 'dataView.from'
                : 'dataView.value',
          )}
          onChange={(e) => setDraft({ ...draft, value: e.target.value })}
          onKeyDown={keys}
        />
      )}
      {draft.op === 'between' && (
        <input
          className="input mono"
          value={draft.value2 ?? ''}
          placeholder={t('dataView.to')}
          onChange={(e) => setDraft({ ...draft, value2: e.target.value })}
          onKeyDown={keys}
        />
      )}
      <button type="button" className="btn small primary" onClick={apply}>
        <Check size={13} /> {t('dataView.apply')}
      </button>
      <button type="button" className="btn small ghost" onClick={onCancel}>
        {t('common.cancel')}
      </button>
    </div>
  );
}

/**
 * Frise d'une colonne de date : barres du nombre de lignes par période (filtres de la feuille
 * appliqués, sauf la plage choisie ici) ; glisser sur les barres choisit une plage, un clic une
 * période.
 */
function TimelineView({
  tabId,
  view,
  column,
  columns,
  onColumn,
  onPick,
  onClear,
}: {
  tabId: string;
  view: DataView;
  column: string;
  columns: string[];
  onColumn: (column: string | null) => void;
  onPick: (from: Date, to: Date, bucket: Timeline['bucket']) => void;
  onClear: () => void;
}) {
  const t = useT();
  // Relue quand les filtres (hors plage de la frise) ou la colonne changent.
  const key = JSON.stringify({
    o: view.object,
    w: view.where,
    f: view.filters.filter((f) => !(f.column === column && f.op === 'between')),
    column,
  });
  const [state, setState] = useState<{
    key: string;
    timeline: Timeline | null;
    error?: boolean;
  } | null>(null);
  useEffect(() => {
    let cancelled = false;
    loadTimeline(tabId, view, column).then(
      (timeline) => !cancelled && setState({ key, timeline }),
      () => !cancelled && setState({ key, timeline: null, error: true }),
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, tabId]);
  const timeline = state?.key === key ? state.timeline : undefined;
  const range = view.filters.find((f) => f.column === column && f.op === 'between' && !f.off);
  const [drag, setDrag] = useState<{ a: number; b: number } | null>(null);
  const svg = useRef<SVGSVGElement>(null);

  const points = timeline?.points ?? [];
  const max = Math.max(1, ...points.map((p) => p.count));
  // Peu de périodes : des barres de largeur raisonnable, centrées.
  const slots = Math.max(points.length, 40);
  const offset = (slots - points.length) / 2;
  const withTime = timeline?.bucket === 'hour';
  const indexAt = (clientX: number) => {
    const box = svg.current?.getBoundingClientRect();
    if (!box || !points.length) return 0;
    return Math.max(
      0,
      Math.min(points.length - 1, Math.floor(((clientX - box.left) / box.width) * points.length)),
    );
  };
  const inRange = (i: number) => {
    if (drag) return i >= Math.min(drag.a, drag.b) && i <= Math.max(drag.a, drag.b);
    if (!range) return false;
    const at = dateText(points[i].at, true);
    return (!range.value || at >= range.value) && (!range.value2 || at <= range.value2);
  };

  return (
    <div className="data-timeline">
      <div className="data-timeline-head">
        <Clock size={13} className="faint" />
        <Select
          value={column}
          options={columns.map((c) => ({ value: c, label: c }))}
          onChange={(c) => onColumn(c)}
          aria-label={t('dataView.timelineColumn')}
        />
        {timeline && (
          <span className="faint">
            {t(`dataView.buckets.${timeline.bucket}`)} · {t('dataView.maxCount', { count: max })}
          </span>
        )}
        <span className="grow" />
        {range && (
          <button type="button" className="btn small ghost" onClick={onClear}>
            <X size={12} /> {t('dataView.clearRange')}
          </button>
        )}
        <button
          type="button"
          className="icon-btn small"
          title={t('dataView.hideTimeline')}
          aria-label={t('dataView.hideTimeline')}
          onClick={() => onColumn(null)}
        >
          <X size={13} />
        </button>
      </div>
      {timeline === undefined ? (
        <div className="data-timeline-empty">
          <Spinner size={13} />
        </div>
      ) : !points.length ? (
        <div className="data-timeline-empty faint">
          {t(state?.error ? 'dataView.timelineFailed' : 'dataView.timelineEmpty')}
        </div>
      ) : (
        <>
          <svg
            ref={svg}
            className="data-timeline-chart"
            viewBox={`0 0 ${slots} 100`}
            preserveAspectRatio="none"
            role="img"
            aria-label={t('dataView.timeline')}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              const i = indexAt(e.clientX);
              setDrag({ a: i, b: i });
            }}
            onPointerMove={(e) => drag && setDrag({ ...drag, b: indexAt(e.clientX) })}
            onPointerUp={() => {
              if (!drag || !timeline) return;
              const from = points[Math.min(drag.a, drag.b)].at;
              const to = points[Math.max(drag.a, drag.b)].at;
              setDrag(null);
              onPick(from, to, timeline.bucket);
            }}
          >
            {points.map((p, i) => {
              const h = Math.max(2, (p.count / max) * 96);
              return (
                <rect
                  key={i}
                  x={offset + i + 0.08}
                  y={100 - h}
                  width={0.84}
                  height={h}
                  className={inRange(i) ? 'picked' : undefined}
                >
                  <title>{`${dateText(p.at, withTime)} : ${p.count.toLocaleString()}`}</title>
                </rect>
              );
            })}
          </svg>
          <div
            className="data-timeline-axis faint mono"
            style={{ padding: `0 ${(offset / slots) * 100}%` }}
          >
            <span>{dateText(points[0].at, withTime)}</span>
            <span>{dateText(points[points.length - 1].at, withTime)}</span>
          </div>
        </>
      )}
    </div>
  );
}

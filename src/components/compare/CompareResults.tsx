import { useVirtualizer } from '@tanstack/react-virtual';
import {
  ChevronDown,
  CircleMinus,
  CirclePlus,
  Equal,
  FileCode2,
  FileText,
  PenLine,
  Rows3,
  Search,
} from 'lucide-react';
import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { dataTables, runData, saveReport } from '../../lib/compareActions';
import { KIND_ORDER, type DiffStatus, type ObjectDiff } from '../../lib/compare/diff';
import { formatDuration } from '../../lib/format';
import type { ObjectKind } from '../../lib/types';
import {
  compareState,
  dataAvailable,
  dataSummary,
  useCompare,
  type CompareState,
  type TableDataState,
} from '../../store/compare';
import type { TabShape } from '../../store/tabs';
import { openMenuBelow } from '../Menu';
import { ObjectIcon } from '../objectIcons';
import { Spinner } from '../ui';
import { ObjectDetail } from './ObjectDetail';
import { ScriptDialog } from './ScriptDialog';

const STATUSES: DiffStatus[] = ['changed', 'only-a', 'only-b', 'same'];

/** Marque d'un état : modifié, seulement dans A (à créer dans B), seulement dans B, identique. */
export function StatusMark({ status, size = 14 }: { status: DiffStatus; size?: number }) {
  const t = useT();
  const Icon =
    status === 'changed'
      ? PenLine
      : status === 'only-a'
        ? CirclePlus
        : status === 'only-b'
          ? CircleMinus
          : Equal;
  return (
    <span className={`compare-mark ${status}`} title={t(`compare.status.${status}`)}>
      <Icon size={size} />
    </span>
  );
}

type Line =
  { type: 'group'; kind: ObjectKind; count: number } | { type: 'object'; object: ObjectDiff };

/**
 * Résultats : bandeau (compteurs qui filtrent, recherche, durée, script), liste virtualisée
 * des objets regroupés par sorte, et détail de l'objet choisi.
 */
export function CompareResults({ tab, state }: { tab: TabShape; state: CompareState }) {
  const t = useT();
  const diff = state.diff!;
  const [shown, setShown] = useState<Set<DiffStatus>>(
    () => new Set<DiffStatus>(['changed', 'only-a', 'only-b']),
  );
  const [query, setQuery] = useState('');
  const [script, setScript] = useState(false);

  // Astuce React : la liste filtrée est recalculée seulement quand ses entrées changent
  // (useMemo), pas à chaque progression de la lecture des données.
  const lines = useMemo(() => {
    const q = query.trim().toLowerCase();
    const visible = diff.objects.filter(
      (o) => shown.has(o.status) && (!q || o.name.toLowerCase().includes(q)),
    );
    const out: Line[] = [];
    for (const kind of [...KIND_ORDER, ...new Set(visible.map((o) => o.kind))]) {
      const group = visible.filter((o) => o.kind === kind);
      if (!group.length || out.some((l) => l.type === 'group' && l.kind === kind)) continue;
      out.push({ type: 'group', kind, count: group.length });
      for (const object of group) out.push({ type: 'object', object });
    }
    return out;
  }, [diff, shown, query]);

  const selected = diff.objects.find((o) => o.key === state.selected);
  // Astuce React : useCallback garde la même fonction d'un rendu à l'autre ; les lignes
  // mémorisées (`memo`) ne se redessinent donc pas pour rien.
  const select = useCallback(
    (key: string) => useCompare.getState().patch(tab.id, { selected: key }),
    [tab.id],
  );
  const toggle = (status: DiffStatus) =>
    setShown((current) => {
      const next = new Set(current);
      if (!next.delete(status)) next.add(status);
      return next;
    });
  const tables = dataTables(diff.objects);
  const dataDone = tables.filter((o) => state.data[o.key]?.status === 'done');
  // Données : seulement entre deux bases (un dossier de schéma n'en a pas).
  const withData = dataAvailable(state);
  const dataDiffering = dataDone.filter((o) => dataSummary(state.data[o.key]) > 0).length;
  const running = state.phase === 'reading' || state.phase === 'data';
  const current = tables.find((o) => state.data[o.key]?.status === 'running');

  return (
    <div className="compare-body">
      <div className="compare-summary">
        <div className="compare-chips" role="group" aria-label={t('compare.filterStatus')}>
          {STATUSES.map((status) => (
            <button
              key={status}
              type="button"
              className={`compare-chip ${status}${shown.has(status) ? ' on' : ''}`}
              aria-pressed={shown.has(status)}
              onClick={() => toggle(status)}
            >
              <StatusMark status={status} size={13} />
              <span>{t(`compare.status.${status}`)}</span>
              <strong>{diff.counts[status]}</strong>
            </button>
          ))}
        </div>
        <label className="tree-filter compare-filter">
          <Search size={13} />
          <input
            value={query}
            placeholder={t('compare.filter')}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className="grow" />
        {state.phase === 'data' && current ? (
          <span className="compare-data-progress">
            <Spinner size={11} />
            {t('compare.data.progress', {
              table: current.name,
              index: dataDone.length + 1,
              count: tables.length,
            })}
          </span>
        ) : dataDone.length > 0 ? (
          <span className={`compare-data-total${dataDiffering ? ' differs' : ''}`}>
            <Rows3 size={13} />
            {t('compare.data.total', { count: dataDiffering, tables: dataDone.length })}
          </span>
        ) : (
          state.elapsed !== undefined && (
            <span className="faint">
              {t('compare.elapsed', { time: formatDuration(state.elapsed) })}
            </span>
          )
        )}
        {!running && withData && tables.length > 0 && dataDone.length === 0 && (
          <button type="button" className="btn small ghost" onClick={() => void runData(tab.id)}>
            <Rows3 size={14} /> {t('compare.data.run')}
          </button>
        )}
        <button
          type="button"
          className="btn small"
          disabled={running}
          onClick={() => setScript(true)}
        >
          <FileCode2 size={14} /> {t('compare.script.open')}
        </button>
        <button
          type="button"
          className="btn small ghost"
          disabled={running}
          title={t('compare.report.openHint')}
          onClick={(e) =>
            openMenuBelow(e.currentTarget, [
              {
                label: t('compare.report.markdown'),
                icon: <FileText size={14} />,
                onClick: () => void saveReport(tab.id, 'md'),
              },
              {
                label: t('compare.report.html'),
                icon: <FileCode2 size={14} />,
                onClick: () => void saveReport(tab.id, 'html'),
              },
            ])
          }
        >
          <FileText size={14} /> {t('compare.report.open')} <ChevronDown size={12} />
        </button>
      </div>
      <div className="compare-split">
        <ObjectList
          tabId={tab.id}
          lines={lines}
          selected={state.selected}
          data={state.data}
          excluded={state.excluded}
          onSelect={select}
          empty={diff.objects.length === 0 ? t('compare.emptySchemas') : t('compare.noDifference')}
        />
        <div className="compare-detail">
          {selected ? (
            <ObjectDetail key={selected.key} tabId={tab.id} object={selected} state={state} />
          ) : (
            <div className="compare-detail-empty faint">{t('compare.pick')}</div>
          )}
        </div>
      </div>
      <ScriptDialog open={script} tab={tab} state={state} onClose={() => setScript(false)} />
    </div>
  );
}

/** Liste virtualisée : en-têtes de sorte et objets ; ↑ ↓ changent l'objet affiché. */
function ObjectList({
  tabId,
  lines,
  selected,
  data,
  excluded,
  onSelect,
  empty,
}: {
  tabId: string;
  lines: Line[];
  selected?: string;
  data: CompareState['data'];
  excluded: string[];
  onSelect: (key: string) => void;
  empty: string;
}) {
  const t = useT();
  const scroller = useRef<HTMLDivElement>(null);
  // La virtualisation se recalcule à chaque rendu (positions de défilement) : rien à
  // mémoïser pour le compilateur React.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtual = useVirtualizer({
    count: lines.length,
    getScrollElement: () => scroller.current,
    estimateSize: (i) => (lines[i].type === 'group' ? 30 : 32),
    overscan: 12,
  });
  const objects = lines.flatMap((l) => (l.type === 'object' ? [l.object.key] : []));
  const move = (delta: number) => {
    const index = objects.indexOf(selected ?? '');
    const next = objects[Math.max(0, Math.min(objects.length - 1, index + delta))];
    if (!next) return;
    onSelect(next);
    virtual.scrollToIndex(
      lines.findIndex((l) => l.type === 'object' && l.object.key === next),
      { align: 'auto' },
    );
  };
  const toggleExcluded = useCallback(
    (key: string) => {
      const set = new Set(compareState(tabId).excluded);
      if (!set.delete(key)) set.add(key);
      useCompare.getState().patch(tabId, { excluded: [...set] });
    },
    [tabId],
  );
  if (!lines.length) return <div className="compare-list compare-list-empty faint">{empty}</div>;
  return (
    <div
      ref={scroller}
      className="compare-list"
      role="listbox"
      tabIndex={0}
      aria-label={t('compare.objectsTitle')}
      onKeyDown={(e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          move(e.key === 'ArrowDown' ? 1 : -1);
        }
      }}
    >
      <div style={{ height: virtual.getTotalSize(), position: 'relative' }}>
        {virtual.getVirtualItems().map((item) => {
          const line = lines[item.index];
          return (
            <div
              key={item.key}
              className="compare-line"
              style={{ transform: `translateY(${item.start}px)`, height: item.size }}
            >
              {line.type === 'group' ? (
                <div className="compare-group">
                  <ObjectIcon kind={line.kind} size={13} />
                  <span>{t(`common.folders.${line.kind}`)}</span>
                  <span className="tree-count">{line.count}</span>
                </div>
              ) : (
                <ObjectRow
                  object={line.object}
                  selected={line.object.key === selected}
                  included={!excluded.includes(line.object.key)}
                  data={data[line.object.key]}
                  onSelect={onSelect}
                  onToggle={toggleExcluded}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Ligne d'un objet ; astuce React : `memo` évite de la redessiner si ses props sont stables. */
const ObjectRow = memo(function ObjectRow({
  object,
  selected,
  included,
  data,
  onSelect,
  onToggle,
}: {
  object: ObjectDiff;
  selected: boolean;
  included: boolean;
  data?: TableDataState;
  onSelect: (key: string) => void;
  onToggle: (key: string) => void;
}) {
  const t = useT();
  const changes = object.columns.length + object.constraints.length;
  const rows = dataSummary(data);
  return (
    <div
      className={`compare-row ${object.status}${selected ? ' selected' : ''}`}
      role="option"
      aria-selected={selected}
      onClick={() => onSelect(object.key)}
    >
      {object.status !== 'same' ? (
        <input
          type="checkbox"
          className="compare-include"
          checked={included}
          title={t('compare.script.include')}
          onClick={(e) => e.stopPropagation()}
          onChange={() => onToggle(object.key)}
        />
      ) : (
        <span className="compare-include-space" />
      )}
      <StatusMark status={object.status} />
      <span className="compare-row-name ellipsis">
        {object.name}
        {object.detail && <span className="faint">{object.detail}</span>}
      </span>
      {changes > 0 && (
        <span className="compare-badge" title={t('compare.changes', { count: changes })}>
          {changes}
        </span>
      )}
      {data?.status === 'running' && <Spinner size={10} />}
      {data?.status === 'done' && (
        <span
          className={`compare-badge data${rows ? ' differs' : ''}`}
          title={t('compare.data.rows', { count: rows })}
        >
          <Rows3 size={11} />
          {rows || <Equal size={11} />}
        </span>
      )}
      {data?.status === 'error' && <span className="compare-badge error">!</span>}
    </div>
  );
});

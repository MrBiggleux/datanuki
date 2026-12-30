import { Filter, Search, X } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAnimations } from '../../hooks/useTheme';
import { currentLocale, useT } from '../../i18n';
import type { EnumLabels } from '../../lib/enumLabels';
import {
  filterOps,
  isComplete,
  type DistinctValue,
  type GridFilter,
  type GridFilterOp,
  type GridFilters,
} from '../../lib/gridFilters';
import { fold } from '../../lib/gridSearch';
import type { ColumnMeta } from '../../lib/types';
import { Select } from '../Select';
import { useSoftKeyboard, visibleBottom, visibleTop } from '../../store/softKeyboard';

/** Valeurs affichées au plus dans la liste ; la recherche porte sur toutes. */
const MAX_SHOWN = 300;
/** Peu de valeurs distinctes : la liste à cocher est proposée d'emblée. */
const FEW_VALUES = 25;

const isList = (op: GridFilterOp) => op === 'in' || op === 'not-in';

/**
 * Filtre d'une colonne, ouvert sous son en-tête : une condition (contient, plus grand que,
 * vide…) ou les valeurs à garder, cochées dans la liste. La grille suit à chaque changement.
 */
export function ColumnFilterCard({
  column,
  filter,
  values,
  labels,
  anchor,
  onChange,
  onClose,
}: {
  column: ColumnMeta;
  filter?: GridFilter;
  /** Valeurs distinctes de la colonne, autres filtres appliqués (lues à l'ouverture). */
  values: () => { values: DistinctValue[]; total: number };
  labels?: EnumLabels;
  anchor: DOMRect;
  onChange: (filter: GridFilter | null) => void;
  onClose: () => void;
}) {
  const t = useT();
  const animations = useAnimations();
  // Astuce React : une fonction passée à `useState` n'est appelée qu'au premier rendu ; la liste
  // des valeurs (toutes les lignes parcourues) n'est donc calculée qu'une fois.
  const [distinct] = useState(values);
  const ops = filterOps(column.kind);
  const [draft, setDraft] = useState<GridFilter>(
    () =>
      filter ?? {
        op: ops.includes('in') && distinct.total <= FEW_VALUES ? 'in' : ops[0],
      },
  );
  const [query, setQuery] = useState('');
  const change = (next: GridFilter) => {
    setDraft(next);
    onChange(next);
  };

  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: anchor.left, top: anchor.bottom + 4 });
  // Clavier à l'écran ouvert sous la carte : replacée au-dessus.
  const covered = useSoftKeyboard((x) => x.covered);
  // Gardée dans la fenêtre ; sa hauteur change avec l'opérateur.
  useLayoutEffect(() => {
    if (!ref.current) return;
    // Tailles sans l'animation d'ouverture (offset*, pas getBoundingClientRect).
    const { offsetWidth: width, offsetHeight: height } = ref.current;
    setPosition({
      left: Math.max(8, Math.min(anchor.left, window.innerWidth - width - 8)),
      top: Math.max(visibleTop() + 8, Math.min(anchor.bottom + 4, visibleBottom() - height - 8)),
    });
  }, [anchor, draft.op, covered]);

  useEffect(() => {
    // La liste déroulante de l'opérateur est dessinée hors de la carte.
    const inList = (target: EventTarget | null) =>
      target instanceof Element && !!target.closest('.select-popover');
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('.select-popover')) return;
      e.stopPropagation();
      onClose();
    };
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node) && !inList(e.target)) onClose();
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('mousedown', onDown, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('mousedown', onDown, true);
    };
  }, [onClose]);

  const text = (value: string | null) =>
    value === null ? 'NULL' : value === '' ? t('gridFilter.emptyText') : value;
  const wanted = fold(query.trim());
  const found = useMemo(
    () =>
      wanted
        ? distinct.values.filter(({ value }) =>
            fold(`${value ?? 'NULL'} ${(value !== null && labels?.[value]) || ''}`).includes(
              wanted,
            ),
          )
        : distinct.values,
    [distinct, wanted, labels],
  );
  const chosen = new Set(draft.values);
  const toggle = (value: string | null) => {
    const next = new Set(chosen);
    if (!next.delete(value)) next.add(value);
    change({ ...draft, values: [...next] });
  };
  const input = (field: 'value' | 'value2', label: string, focus: boolean) => (
    <input
      className="input"
      value={draft[field] ?? ''}
      placeholder={label}
      aria-label={label}
      inputMode={column.kind === 'number' ? 'decimal' : undefined}
      autoFocus={focus}
      onChange={(e) => change({ ...draft, [field]: e.target.value })}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onClose();
      }}
    />
  );
  const locale = currentLocale();

  return createPortal(
    <motion.div
      ref={ref}
      className="column-filter"
      role="dialog"
      aria-label={t('gridFilter.menuOf', { column: column.name })}
      style={position}
      initial={animations ? { opacity: 0, y: -4, scale: 0.98 } : false}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.12 }}
    >
      <header className="profile-head">
        <Filter size={14} className="profile-icon" />
        <div className="profile-title">
          <strong className="ellipsis">{column.name}</strong>
          <span className="faint ellipsis">{column.typeName}</span>
        </div>
        <button
          type="button"
          className="icon-btn small"
          title={t('common.close')}
          aria-label={t('common.close')}
          onClick={onClose}
        >
          <X size={14} />
        </button>
      </header>
      <div className="column-filter-body">
        <Select
          value={draft.op}
          aria-label={t('dataView.operator')}
          options={ops.map((op) => ({ value: op, label: t(`gridFilter.ops.${op}`) }))}
          onChange={(op) => change({ ...draft, op })}
        />
        {draft.op === 'between' ? (
          <div className="column-filter-range">
            {input('value', t('gridFilter.from'), true)}
            {input('value2', t('gridFilter.to'), false)}
          </div>
        ) : (
          !isList(draft.op) &&
          draft.op !== 'empty' &&
          draft.op !== 'not-empty' &&
          input('value', t('dataView.value'), true)
        )}
        {isList(draft.op) && (
          <>
            {distinct.total > 8 && (
              <label className="column-filter-search">
                <Search size={13} />
                <input
                  value={query}
                  placeholder={t('gridFilter.search', { count: distinct.total })}
                  aria-label={t('gridFilter.search', { count: distinct.total })}
                  autoFocus
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
            )}
            <div className="column-filter-values">
              {found.slice(0, MAX_SHOWN).map(({ value, count }) => (
                <label key={value === null ? 'null' : `=${value}`} className="column-filter-value">
                  <input
                    type="checkbox"
                    checked={chosen.has(value)}
                    onChange={() => toggle(value)}
                  />
                  <span className={`ellipsis${value ? '' : ' null'}`} title={text(value)}>
                    {text(value)}
                    {value !== null && labels?.[value] && (
                      <span className="faint"> {labels[value]}</span>
                    )}
                  </span>
                  <span className="faint">{count.toLocaleString(locale)}</span>
                </label>
              ))}
              {found.length > MAX_SHOWN && (
                <p className="faint column-filter-more">
                  {t('gridFilter.more', { count: found.length - MAX_SHOWN })}
                </p>
              )}
              {found.length === 0 && (
                <p className="faint column-filter-more">{t('gridFilter.noValue')}</p>
              )}
            </div>
          </>
        )}
      </div>
      <footer className="column-filter-foot">
        <span className="faint">{t('gridFilter.local')}</span>
        <button
          type="button"
          className="btn small ghost"
          disabled={!isComplete(draft)}
          onClick={() => {
            onChange(null);
            onClose();
          }}
        >
          {t('gridFilter.remove')}
        </button>
      </footer>
    </motion.div>,
    document.body,
  );
}

/** Filtres posés, en étiquettes au-dessus de la grille : un clic règle, la croix retire. */
export function FilterBar({
  filters,
  columns,
  cols,
  enums,
  shown,
  total,
  truncated,
  onOpen,
  onRemove,
  onClear,
}: {
  filters: GridFilters;
  columns: ColumnMeta[];
  /** Colonnes dans l'ordre affiché. */
  cols: readonly number[];
  enums?: Record<number, EnumLabels>;
  shown: number;
  total: number;
  /** Toutes les lignes ne sont pas lues : les filtres n'en voient qu'une partie. */
  truncated: boolean;
  onOpen: (col: number, anchor: DOMRect) => void;
  onRemove: (col: number) => void;
  onClear: () => void;
}) {
  const t = useT();
  const locale = currentLocale();
  const label = (col: number, filter: GridFilter) => {
    const value = (v: string | null) =>
      v === null ? 'NULL' : (enums?.[col]?.[v] ?? (v || t('gridFilter.emptyText')));
    if (isList(filter.op)) {
      const list = filter.values ?? [];
      const text = list.slice(0, 3).map(value).join(', ');
      return list.length > 3 ? `${text}… (${list.length})` : text;
    }
    if (filter.op === 'between') return `${filter.value || '…'} – ${filter.value2 || '…'}`;
    return filter.op === 'empty' || filter.op === 'not-empty' ? '' : (filter.value ?? '');
  };
  return (
    <div className="grid-group-bar grid-filter-bar">
      <Filter size={13} />
      {cols
        .filter((col) => filters[col])
        .map((col) => (
          <span key={col} className="badge grid-filter-chip">
            <button
              type="button"
              title={t('gridFilter.menu')}
              onClick={(e) => onOpen(col, e.currentTarget.getBoundingClientRect())}
            >
              <strong>{columns[col].name}</strong> {t(`gridFilter.ops.${filters[col].op}`)}{' '}
              {label(col, filters[col])}
            </button>
            <button
              type="button"
              className="grid-group-remove"
              title={t('gridFilter.remove')}
              aria-label={`${t('gridFilter.remove')} (${columns[col].name})`}
              onClick={() => onRemove(col)}
            >
              <X size={11} />
            </button>
          </span>
        ))}
      <span className="grow" />
      <span role="status" title={truncated ? t('gridFilter.truncated') : undefined}>
        {t(truncated ? 'gridFilter.countRead' : 'gridFilter.count', {
          shown: shown.toLocaleString(locale),
          total: total.toLocaleString(locale),
        })}
      </span>
      <button type="button" className="btn small ghost" onClick={onClear}>
        {t('gridFilter.clear')}
      </button>
    </div>
  );
}

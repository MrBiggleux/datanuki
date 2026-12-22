import {
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  Search,
  Table2,
  X,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { currentLocale, useT } from '../../i18n';
import { Switch } from '../ui';

/** Barre du mode fiche : ligne montrée, champ cherché, champs vides masqués. */
export function RecordBar({
  row,
  total,
  query,
  hideEmpty,
  fields,
  columns,
  onRow,
  onQuery,
  onHideEmpty,
  onClose,
}: {
  /** Ligne montrée (position affichée, depuis 0) ; -1 : aucune. */
  row: number;
  total: number;
  query: string;
  hideEmpty: boolean;
  /** Champs montrés, sur le nombre de colonnes. */
  fields: number;
  columns: number;
  onRow: (row: number) => void;
  onQuery: (query: string) => void;
  onHideEmpty: (hide: boolean) => void;
  /** Retour à la grille. */
  onClose?: () => void;
}) {
  const t = useT();
  const step = (icon: ReactNode, label: string, to: number) => (
    <button
      type="button"
      className="icon-btn small"
      title={label}
      aria-label={label}
      disabled={total === 0 || to === row || to < 0 || to >= total}
      onClick={() => onRow(to)}
    >
      {icon}
    </button>
  );
  return (
    <div className="grid-group-bar record-bar">
      {step(<ChevronFirst size={14} />, t('gridRecord.first'), 0)}
      {step(<ChevronLeft size={14} />, t('gridRecord.previous'), row - 1)}
      <label className="record-position">
        <span>{t('gridRecord.row')}</span>
        <input
          type="number"
          min={1}
          max={total}
          value={total ? row + 1 : 0}
          disabled={total === 0}
          onChange={(e) => {
            if (e.target.valueAsNumber >= 1) onRow(e.target.valueAsNumber - 1);
          }}
        />
        <span className="faint">/ {total.toLocaleString(currentLocale())}</span>
      </label>
      {step(<ChevronRight size={14} />, t('gridRecord.next'), row + 1)}
      {step(<ChevronLast size={14} />, t('gridRecord.last'), total - 1)}
      <label className="column-filter-search record-search">
        <Search size={13} />
        <input
          value={query}
          placeholder={t('gridRecord.find')}
          aria-label={t('gridRecord.find')}
          onChange={(e) => onQuery(e.target.value)}
        />
        {query && (
          <button
            type="button"
            className="grid-group-remove"
            title={t('gridRecord.clear')}
            aria-label={t('gridRecord.clear')}
            onClick={() => onQuery('')}
          >
            <X size={12} />
          </button>
        )}
      </label>
      <label className="record-switch">
        <Switch on={hideEmpty} onChange={onHideEmpty} label={t('gridRecord.hideEmpty')} />
        <span>{t('gridRecord.hideEmpty')}</span>
      </label>
      {fields < columns && total > 0 && (
        <span className="faint">{t('gridRecord.fields', { shown: fields, total: columns })}</span>
      )}
      <span className="grow" />
      {onClose && (
        <button type="button" className="btn small ghost" onClick={onClose}>
          <Table2 size={13} /> {t('gridRecord.back')}
        </button>
      )}
    </div>
  );
}

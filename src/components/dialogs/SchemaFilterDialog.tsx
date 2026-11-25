import { ListFilter, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { ALL_SCHEMAS, connectionFilter, isActive, isShown } from '../../lib/schemaFilter';
import type { SchemaInfo } from '../../lib/types';
import { connectionById, setSchemaFilter } from '../../store/connections';
import { Modal, Switch } from '../ui';

/**
 * Schémas affichés d'une connexion (arborescence, sélecteurs de schéma, comparaison) : le
 * schéma du compte, quel que soit son nom, et des schémas choisis. Tout coché : aucun filtre,
 * les schémas créés plus tard s'afficheront aussi.
 */
export function SchemaFilterDialog({
  connectionId,
  schemas,
  onClose,
}: {
  connectionId: string;
  schemas: SchemaInfo[];
  onClose: () => void;
}) {
  const t = useT();
  const connection = connectionById(connectionId);
  const initial = connection ? connectionFilter(connection) : null;
  const account = schemas.find((s) => s.isDefault);
  const [current, setCurrent] = useState(isActive(initial) && initial.current);
  // Sans filtre, tout est affiché : tout est coché.
  const [chosen, setChosen] = useState(
    () =>
      new Set(
        schemas.filter((s) => isShown(s, initial) && !(current && s.isDefault)).map((s) => s.name),
      ),
  );
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);

  // Schéma du compte en tête, puis les autres, les schémas système à la fin.
  const sorted = useMemo(
    () =>
      [...schemas].sort(
        (a, b) =>
          Number(b.isDefault) - Number(a.isDefault) || Number(a.isSystem) - Number(b.isSystem),
      ),
    [schemas],
  );
  const needle = search.trim().toLowerCase();
  const visible = needle ? sorted.filter((s) => s.name.toLowerCase().includes(needle)) : sorted;
  const checked = (s: SchemaInfo) => chosen.has(s.name) || (current && s.isDefault);
  const shown = schemas.filter(checked).length;
  const everything = shown === schemas.length;

  const toggle = (name: string) =>
    setChosen((previous) => {
      const next = new Set(previous);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  // « Tous » / « Aucun » portent sur les schémas visibles (après la recherche).
  const setVisible = (on: boolean) =>
    setChosen((previous) => {
      const next = new Set(previous);
      for (const s of visible) {
        if (on) next.add(s.name);
        else next.delete(s.name);
      }
      return next;
    });

  const save = async () => {
    setSaving(true);
    // Tout coché (ou rien) : pas de filtre.
    const names = schemas.filter((s) => chosen.has(s.name) && !(current && s.isDefault));
    await setSchemaFilter(
      connectionId,
      everything || shown === 0 ? ALL_SCHEMAS : { current, names: names.map((s) => s.name) },
    );
    setSaving(false);
    onClose();
  };

  return (
    <Modal
      open
      title={t('schemaFilter.title')}
      icon={<ListFilter size={18} />}
      onClose={onClose}
      width={520}
      className="schema-filter-dialog"
      footer={
        <>
          <span className="faint grow">
            {shown === 0
              ? t('schemaFilter.noneChosen')
              : t('schemaFilter.shown', { shown, count: schemas.length })}
          </span>
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={saving}
            onClick={() => void save()}
          >
            {t('common.save')}
          </button>
        </>
      }
    >
      <p className="schema-filter-intro">
        {t('schemaFilter.intro', { name: connection?.name ?? '' })}
      </p>
      {account && (
        <label className="import-option">
          <Switch on={current} onChange={setCurrent} label={t('schemaFilter.current')} />
          <span>
            {t('schemaFilter.current')}
            <span className="faint">
              {' '}
              — {t('schemaFilter.currentHint', { name: account.name })}
            </span>
          </span>
        </label>
      )}
      <div className="schema-filter-tools">
        <label className="tree-filter grow">
          <Search size={13} />
          <input
            value={search}
            placeholder={t('schemaFilter.search')}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <button type="button" className="btn small ghost" onClick={() => setVisible(true)}>
          {t('schemaFilter.all')}
        </button>
        <button type="button" className="btn small ghost" onClick={() => setVisible(false)}>
          {t('schemaFilter.nothing')}
        </button>
      </div>
      <div className="import-list modal-grow" role="list">
        {visible.map((s) => {
          const locked = current && s.isDefault;
          return (
            <label
              key={s.name}
              role="listitem"
              className={`import-row schema-filter-row${checked(s) ? ' chosen' : ''}`}
            >
              <input
                type="checkbox"
                checked={checked(s)}
                disabled={locked}
                onChange={() => toggle(s.name)}
              />
              <span className={`ellipsis grow${s.isDefault ? ' tree-current' : ''}`}>{s.name}</span>
              {s.isDefault && <span className="import-tag">{t('schemaFilter.account')}</span>}
              {s.isSystem && <span className="import-tag">{t('schemaFilter.system')}</span>}
            </label>
          );
        })}
        {visible.length === 0 && (
          <div className="import-empty faint">{t('schemaFilter.noMatch')}</div>
        )}
      </div>
    </Modal>
  );
}

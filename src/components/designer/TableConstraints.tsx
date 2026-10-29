import { AnimatePresence, motion } from 'motion/react';
import { ArrowDown, ArrowRight, ArrowUp, Plus, Trash2, X } from 'lucide-react';
import { useT } from '../../i18n';
import {
  REFERENTIAL_ACTIONS,
  type CheckDraft,
  type ForeignKeyDraft,
  type IndexDraft,
  type TableDraft,
} from '../../lib/ddl/table';
import type { Provider, ReferentialAction } from '../../lib/types';
import { Select } from '../Select';

/** Table de la base proposée comme référence d'une clé étrangère. */
export interface RefTable {
  schema: string;
  name: string;
  columns: string[];
}

const rowMotion = {
  initial: { opacity: 0, y: -4 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, height: 0 },
  transition: { duration: 0.14 },
} as const;

const DESC = /\s+DESC$/i;

/**
 * Colonnes choisies, dans l'ordre, en pastilles ; la liste déroulante ajoute les autres.
 * Avec `orderable`, chaque pastille bascule entre ordre croissant et décroissant.
 */
function ColumnPicker({
  value,
  options,
  orderable = false,
  onChange,
}: {
  value: string[];
  options: string[];
  orderable?: boolean;
  onChange: (columns: string[]) => void;
}) {
  const t = useT();
  const chosen = new Set(value.map((v) => v.replace(DESC, '')));
  const rest = options.filter((o) => !chosen.has(o));
  return (
    <div className="column-picker">
      {value.map((part, i) => {
        const desc = DESC.test(part);
        const name = part.replace(DESC, '');
        return (
          <span key={`${part}-${i}`} className="column-chip">
            <span className="mono ellipsis">{name}</span>
            {orderable && (
              <button
                type="button"
                className="column-chip-btn"
                title={t('designer.index.order')}
                onClick={() =>
                  onChange(value.map((v, j) => (j === i ? (desc ? name : `${name} DESC`) : v)))
                }
              >
                {desc ? <ArrowDown size={11} /> : <ArrowUp size={11} />}
              </button>
            )}
            <button
              type="button"
              className="column-chip-btn"
              title={t('designer.index.removeColumn')}
              onClick={() => onChange(value.filter((_, j) => j !== i))}
            >
              <X size={11} />
            </button>
          </span>
        );
      })}
      {rest.length > 0 && (
        // astuce React : `value=""` fixe garde la liste sur « Colonne… » après chaque choix :
        // c'est un composant contrôlé dont seul l'événement nous intéresse.
        <Select
          className="column-picker-add"
          value=""
          placeholder={t('designer.index.addColumn')}
          aria-label={t('designer.index.addColumn')}
          onChange={(column) => onChange([...value, column])}
          options={rest.map((o) => ({ value: o, label: o }))}
        />
      )}
    </div>
  );
}

function RemoveButton({ title, onClick }: { title: string; onClick: () => void }) {
  return (
    <button type="button" className="icon-btn small danger" title={title} onClick={onClick}>
      <Trash2 size={13} />
    </button>
  );
}

function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <div className="designer-under">
      <button type="button" className="btn small" onClick={onClick}>
        <Plus size={14} /> {label}
      </button>
    </div>
  );
}

type Patch<T> = (key: string, patch: Partial<T>) => void;

export function IndexList({
  draft,
  invalid,
  onPatch,
  onAdd,
  onRemove,
}: {
  draft: TableDraft;
  invalid: Set<string>;
  onPatch: Patch<IndexDraft>;
  onAdd: () => void;
  onRemove: (key: string) => void;
}) {
  const t = useT();
  const columns = draft.columns.map((c) => c.name.trim()).filter(Boolean);
  const indexes = draft.indexes ?? [];
  return (
    <div className="designer-list">
      {indexes.length > 0 && (
        <div className="designer-row index-row designer-row-head">
          <span>{t('designer.index.name')}</span>
          <span>{t('designer.index.columns')}</span>
          <span className="center">{t('designer.index.unique')}</span>
          <span />
        </div>
      )}
      <AnimatePresence initial={false}>
        {indexes.map((index) => (
          <motion.div
            key={index.key}
            layout="position"
            className={`designer-row index-row${invalid.has(index.key) ? ' invalid' : ''}`}
            {...rowMotion}
          >
            <input
              className="input mono"
              value={index.name}
              title={index.constraint ? t('designer.index.constraint') : undefined}
              onChange={(e) => onPatch(index.key, { name: e.target.value, auto: false })}
            />
            <ColumnPicker
              value={index.columns}
              options={columns}
              orderable
              onChange={(cols) => onPatch(index.key, { columns: cols })}
            />
            <input
              type="checkbox"
              className="center"
              checked={index.unique}
              // Plus unique : ce n'est plus une contrainte UNIQUE, mais un index ordinaire.
              onChange={(e) =>
                onPatch(index.key, {
                  unique: e.target.checked,
                  constraint: e.target.checked && index.constraint,
                })
              }
            />
            <span className="designer-row-actions">
              <RemoveButton
                title={t('designer.index.remove')}
                onClick={() => onRemove(index.key)}
              />
            </span>
          </motion.div>
        ))}
      </AnimatePresence>
      {!indexes.length && <p className="designer-none faint">{t('designer.index.none')}</p>}
      <AddButton label={t('designer.index.add')} onClick={onAdd} />
    </div>
  );
}

export function ForeignKeyList({
  provider,
  draft,
  tables,
  invalid,
  onPatch,
  onReference,
  onAdd,
  onRemove,
}: {
  provider: Provider;
  draft: TableDraft;
  tables: RefTable[];
  invalid: Set<string>;
  onPatch: Patch<ForeignKeyDraft>;
  /** Table référencée choisie : ses colonnes de clé primaire sont proposées. */
  onReference: (key: string, table: RefTable) => void;
  onAdd: () => void;
  onRemove: (key: string) => void;
}) {
  const t = useT();
  const columns = draft.columns.map((c) => c.name.trim()).filter(Boolean);
  const keys = draft.foreignKeys ?? [];
  const actions = REFERENTIAL_ACTIONS[provider];
  const self: RefTable = { schema: draft.schema, name: draft.name.trim(), columns };
  // La table elle-même (clé réflexive), puis celles du schéma.
  const choices = [
    ...(self.name ? [self] : []),
    ...tables.filter((x) => !(x.schema === self.schema && x.name === self.name)),
  ];
  const id = (x: { schema: string; name: string }) => `${x.schema}.${x.name}`;

  const actionSelect = (
    key: ForeignKeyDraft,
    field: 'onDelete' | 'onUpdate',
    list: ReferentialAction[],
  ) => (
    <label className="fk-action">
      <span className="field-label">
        {t(field === 'onDelete' ? 'designer.foreignKey.onDelete' : 'designer.foreignKey.onUpdate')}
      </span>
      <Select<ReferentialAction>
        value={key[field]}
        disabled={list.length < 2}
        aria-label={t(
          field === 'onDelete' ? 'designer.foreignKey.onDelete' : 'designer.foreignKey.onUpdate',
        )}
        onChange={(action) => onPatch(key.key, { [field]: action })}
        options={list.map((a) => ({ value: a, label: t(`designer.foreignKey.actions.${a}`) }))}
      />
    </label>
  );

  return (
    <div className="designer-list">
      <AnimatePresence initial={false}>
        {keys.map((key) => {
          const ref = choices.find(
            (x) => id(x) === id({ schema: key.refSchema, name: key.refTable }),
          );
          const mismatch = key.columns.length !== key.refColumns.length;
          return (
            <motion.div
              key={key.key}
              layout="position"
              className={`fk-card${invalid.has(key.key) ? ' invalid' : ''}`}
              {...rowMotion}
            >
              <div className="fk-line">
                <input
                  className="input mono fk-name"
                  value={key.name}
                  aria-label={t('designer.foreignKey.name')}
                  onChange={(e) => onPatch(key.key, { name: e.target.value, auto: false })}
                />
                {actionSelect(key, 'onDelete', actions.onDelete)}
                {actionSelect(key, 'onUpdate', actions.onUpdate)}
                <RemoveButton
                  title={t('designer.foreignKey.remove')}
                  onClick={() => onRemove(key.key)}
                />
              </div>
              <div className="fk-line">
                <ColumnPicker
                  value={key.columns}
                  options={columns}
                  onChange={(cols) => onPatch(key.key, { columns: cols })}
                />
                <ArrowRight size={14} className="fk-arrow" />
                <Select
                  className="fk-table"
                  value={
                    ref
                      ? id(ref)
                      : key.refTable
                        ? id({ schema: key.refSchema, name: key.refTable })
                        : ''
                  }
                  placeholder={t('designer.foreignKey.pickTable')}
                  aria-label={t('designer.foreignKey.pickTable')}
                  onChange={(value) => {
                    const table = choices.find((x) => id(x) === value);
                    if (table) onReference(key.key, table);
                  }}
                  options={[
                    // Table référencée absente des choix (autre schéma non lu) : gardée affichée.
                    ...(!ref && key.refTable
                      ? [
                          {
                            value: id({ schema: key.refSchema, name: key.refTable }),
                            label: `${key.refSchema}.${key.refTable}`,
                          },
                        ]
                      : []),
                    ...choices.map((x) => ({
                      value: id(x),
                      label: x.schema === draft.schema ? x.name : id(x),
                    })),
                  ]}
                />
                <ColumnPicker
                  value={key.refColumns}
                  options={ref?.columns ?? []}
                  onChange={(cols) => onPatch(key.key, { refColumns: cols })}
                />
              </div>
              {mismatch && key.columns.length > 0 && key.refColumns.length > 0 && (
                <span className="field-error">{t('designer.foreignKey.mismatch')}</span>
              )}
            </motion.div>
          );
        })}
      </AnimatePresence>
      {!keys.length && <p className="designer-none faint">{t('designer.foreignKey.none')}</p>}
      <AddButton label={t('designer.foreignKey.add')} onClick={onAdd} />
    </div>
  );
}

export function CheckList({
  draft,
  invalid,
  onPatch,
  onAdd,
  onRemove,
}: {
  draft: TableDraft;
  invalid: Set<string>;
  onPatch: Patch<CheckDraft>;
  onAdd: () => void;
  onRemove: (key: string) => void;
}) {
  const t = useT();
  const checks = draft.checks ?? [];
  return (
    <div className="designer-list">
      {checks.length > 0 && (
        <div className="designer-row check-row designer-row-head">
          <span>{t('designer.check.name')}</span>
          <span>{t('designer.check.expression')}</span>
          <span />
        </div>
      )}
      <AnimatePresence initial={false}>
        {checks.map((check) => (
          <motion.div
            key={check.key}
            layout="position"
            className={`designer-row check-row${invalid.has(check.key) ? ' invalid' : ''}`}
            {...rowMotion}
          >
            <input
              className="input mono"
              value={check.name}
              onChange={(e) => onPatch(check.key, { name: e.target.value, auto: false })}
            />
            <span className="check-expression">
              <span className="faint mono">CHECK (</span>
              <input
                className="input mono"
                value={check.expression}
                placeholder={t('designer.check.placeholder')}
                autoFocus={!check.expression && !check.original}
                onChange={(e) => onPatch(check.key, { expression: e.target.value })}
              />
              <span className="faint mono">)</span>
            </span>
            <span className="designer-row-actions">
              <RemoveButton
                title={t('designer.check.remove')}
                onClick={() => onRemove(check.key)}
              />
            </span>
          </motion.div>
        ))}
      </AnimatePresence>
      {!checks.length && <p className="designer-none faint">{t('designer.check.none')}</p>}
      <AddButton label={t('designer.check.add')} onClick={onAdd} />
    </div>
  );
}

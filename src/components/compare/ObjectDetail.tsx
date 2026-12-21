import { motion } from 'motion/react';
import { KeyRound, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { useT } from '../../i18n';
import type {
  ColumnChange,
  ColumnField,
  ConstraintChange,
  ObjectDiff,
  SnapshotItem,
} from '../../lib/compare/diff';
import type {
  CheckInfo,
  ColumnInfo,
  ForeignKeyInfo,
  IndexInfo,
  SnapshotTable,
} from '../../lib/types';
import { PROVIDER_DIALECTS } from '../../lib/sql/dialect';
import { useAnimations } from '../../hooks/useTheme';
import type { CompareState } from '../../store/compare';
import { ObjectIcon } from '../objectIcons';
import { Segmented } from '../ui';
import { StatusMark } from './CompareResults';
import { DataDetail } from './DataDetail';
import { SourceDiff } from './SourceDiff';

type View = 'structure' | 'source' | 'data';

const hasColumns = (item: SnapshotItem | undefined): item is SnapshotTable =>
  !!item && 'columns' in item;

/** Détail d'un objet comparé : structure (colonnes, index, clés), définition, données. */
export function ObjectDetail({
  tabId,
  object,
  state,
}: {
  tabId: string;
  object: ObjectDiff;
  state: CompareState;
}) {
  const t = useT();
  const animations = useAnimations();
  const table = hasColumns(object.a ?? object.b);
  const source = object.a?.source !== undefined || object.b?.source !== undefined;
  const data =
    object.kind === 'table' && !!object.a && !!object.b && !!state.a.session && !!state.b.session;
  const views: View[] = [
    ...(table ? (['structure'] as const) : []),
    ...(source ? (['source'] as const) : []),
    ...(data ? (['data'] as const) : []),
  ];
  // Vue de départ : ce qui diffère (la définition d'une vue modifiée, sinon la structure).
  const [view, setView] = useState<View>(() =>
    object.source && views.includes('source') ? 'source' : (views[0] ?? 'structure'),
  );
  const dialect = PROVIDER_DIALECTS[(state.a.snapshot ?? state.b.snapshot)!.provider];
  return (
    <motion.div
      className="compare-object"
      initial={animations ? { opacity: 0, x: 8 } : false}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.16, ease: [0.2, 0.8, 0.2, 1] }}
    >
      <div className="compare-object-head">
        <ObjectIcon kind={object.kind} size={18} />
        <div className="compare-object-title">
          <strong className="ellipsis">
            {object.name}
            {object.detail && <span className="faint">{object.detail}</span>}
          </strong>
          <span className="faint">
            {t(`common.objects.${object.kind}`)} · {t(`compare.statusLong.${object.status}`)}
          </span>
        </div>
        <StatusMark status={object.status} size={16} />
        <div className="grow" />
        {views.length > 1 && (
          <Segmented
            value={view}
            onChange={setView}
            options={views.map((v) => ({ value: v, label: t(`compare.views.${v}`) }))}
          />
        )}
      </div>
      <div className="compare-object-body">
        {view === 'structure' && table && <Structure object={object} />}
        {view === 'source' && (
          <SourceDiff a={object.a?.source} b={object.b?.source} dialect={dialect} />
        )}
        {view === 'data' && <DataDetail tabId={tabId} object={object} state={state} />}
      </div>
    </motion.div>
  );
}

/** Une colonne d'un côté : type, NULL, défaut, clé, auto-incrément, commentaire. */
function ColumnCell({ column, change }: { column: ColumnInfo | undefined; change?: ColumnChange }) {
  const t = useT();
  if (!column) return <div className="compare-cell missing">—</div>;
  const mark = (field: ColumnField) => (change?.fields.includes(field) ? ' changed' : '');
  return (
    <div className="compare-cell">
      <span className={`mono compare-type${mark('type')}`}>{column.dataType}</span>
      <span className={`compare-flag${mark('nullable')}`}>
        {column.nullable ? 'NULL' : 'NOT NULL'}
      </span>
      {column.primaryKey && (
        <span
          className={`compare-flag key${mark('primaryKey')}`}
          title={t('common.objects.primary-key')}
        >
          <KeyRound size={11} />
        </span>
      )}
      {change?.fields.includes('primaryKey') && !column.primaryKey && (
        <span className="compare-flag changed">{t('compare.columns.noKey')}</span>
      )}
      {column.autoIncrement && (
        <span className={`compare-flag${mark('autoIncrement')}`} title={t('compare.columns.auto')}>
          <Sparkles size={11} />
        </span>
      )}
      {(column.default || change?.fields.includes('default')) && (
        <span className={`mono compare-default${mark('default')}`}>= {column.default || '∅'}</span>
      )}
      {change?.fields.includes('comment') && (
        <span className="compare-comment changed" title={column.comment ?? ''}>
          « {column.comment || '∅'} »
        </span>
      )}
      {change?.fields.includes('position') && (
        <span className="compare-flag changed">{t('compare.columns.position')}</span>
      )}
    </div>
  );
}

/** Colonnes alignées A | B, puis index, clés étrangères et contraintes qui diffèrent. */
function Structure({ object }: { object: ObjectDiff }) {
  const t = useT();
  const a = hasColumns(object.a) ? object.a : undefined;
  const b = hasColumns(object.b) ? object.b : undefined;
  // Toutes les colonnes : celles de A dans leur ordre, puis celles de B seulement.
  const rows: { name: string; a?: ColumnInfo; b?: ColumnInfo; change?: ColumnChange }[] = [];
  for (const c of a?.columns ?? []) {
    const change = object.columns.find((x) => (x.a ?? x.b)?.name === c.name);
    const other =
      change?.b ??
      b?.columns.find((x) => x.name === c.name) ??
      b?.columns.find((x) => x.name.toLowerCase() === c.name.toLowerCase());
    rows.push({ name: c.name, a: c, b: change && !change.b ? undefined : other, change });
  }
  for (const change of object.columns.filter((c) => c.status === 'only-b'))
    rows.push({ name: change.name, b: change.b, change });
  if (!a && b) for (const c of b.columns) rows.push({ name: c.name, b: c });
  return (
    <div className="compare-structure">
      {object.comment && (
        <div className="compare-comment-row">
          <span className="faint">{t('designer.comment')}</span>
          <span className="side-a">« {a?.comment || '∅'} »</span>
          <span className="side-b">« {b?.comment || '∅'} »</span>
        </div>
      )}
      <div className="compare-columns" role="table">
        <div className="compare-columns-head" role="row">
          <span>{t('common.objects.column')}</span>
          <span className="side-a">A</span>
          <span className="side-b">B</span>
        </div>
        {rows.map((row) => (
          <div
            key={row.name}
            role="row"
            className={`compare-column-row ${row.change?.status ?? (object.status === 'changed' ? 'same' : object.status)}`}
          >
            <span className="compare-column-name">
              {row.change ? <StatusMark status={row.change.status} size={12} /> : <i />}
              <span className="mono ellipsis">{row.name}</span>
            </span>
            <ColumnCell column={row.a} change={row.change} />
            <ColumnCell column={row.b} change={row.change} />
          </div>
        ))}
      </div>
      {object.constraints.length > 0 && (
        <>
          <div className="compare-section-title">{t('compare.constraints')}</div>
          <div className="compare-constraints">
            {object.constraints.map((c) => (
              <ConstraintRow key={`${c.kind}|${c.name}|${c.status}`} change={c} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** Description d'un index, d'une clé étrangère ou d'une contrainte CHECK. */
function describe(
  change: ConstraintChange,
  item: IndexInfo | ForeignKeyInfo | CheckInfo | undefined,
) {
  if (!item) return '—';
  if (change.kind === 'index') {
    const i = item as IndexInfo;
    return `${i.unique ? 'UNIQUE ' : ''}(${i.columns.join(', ')})`;
  }
  if (change.kind === 'foreign-key') {
    const k = item as ForeignKeyInfo;
    const action = (word: string, value: string) =>
      value === 'no-action' ? '' : ` ${word} ${value.replace('-', ' ').toUpperCase()}`;
    return `(${k.columns.join(', ')}) → ${k.refTable}(${k.refColumns.join(', ')})${action('ON DELETE', k.onDelete)}${action('ON UPDATE', k.onUpdate)}`;
  }
  return (item as CheckInfo).expression;
}

function ConstraintRow({ change }: { change: ConstraintChange }) {
  const t = useT();
  const kind = change.kind === 'check' ? 'constraint' : change.kind;
  const renamed = change.fields.includes('name') && change.a && change.b;
  return (
    <div className={`compare-constraint ${change.status}`}>
      <StatusMark status={change.status} size={12} />
      <ObjectIcon kind={kind} size={13} />
      <span className="mono compare-constraint-name ellipsis" title={change.name}>
        {renamed ? `${change.a!.name} → ${change.b!.name}` : change.name}
      </span>
      <span className="mono side-a ellipsis" title={describe(change, change.a)}>
        {describe(change, change.a)}
      </span>
      <span className="mono side-b ellipsis" title={describe(change, change.b)}>
        {describe(change, change.b)}
      </span>
      {renamed && change.fields.length === 1 && (
        <span className="faint">{t('compare.renamed')}</span>
      )}
    </div>
  );
}

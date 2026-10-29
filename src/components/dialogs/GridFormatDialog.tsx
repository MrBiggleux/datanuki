import { ArrowDown, ArrowUp, Paintbrush, Plus, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useT } from '../../i18n';
import {
  OPERATORS,
  TONES,
  WITHOUT_VALUE,
  type FormatKind,
  type FormatOperator,
  type FormatRule,
  type Tone,
} from '../../lib/gridFormat';
import type { ValueKind } from '../../lib/types';
import { useGridFormats } from '../../store/gridFormats';
import { Select } from '../Select';
import { Field, Modal, Segmented, Switch } from '../ui';

/** Pastille d'une couleur (variable du thème, voir `.fmt-tone-*`). */
function Swatch({
  tone,
  selected,
  onClick,
}: {
  tone: Tone;
  selected?: boolean;
  onClick?: () => void;
}) {
  const t = useT();
  return (
    <button
      type="button"
      className={`fmt-swatch fmt-tone-${tone}${selected ? ' selected' : ''}`}
      title={t(`gridFormat.tones.${tone}`)}
      aria-label={t(`gridFormat.tones.${tone}`)}
      aria-pressed={selected}
      onClick={onClick}
      disabled={!onClick}
    />
  );
}

/**
 * Mise en forme conditionnelle d'une colonne (« Mise en forme conditionnelle… » de son
 * en-tête) : règles qui la concernent, pour cette connexion ou toutes, et ajout d'une règle
 * (condition sur la valeur, cellule ou ligne colorée ; barres de données ou échelle de
 * couleurs pour les nombres).
 */
export function GridFormatDialog({
  column,
  columnKind,
  connectionId,
  onClose,
}: {
  column: string;
  columnKind: ValueKind;
  connectionId: string | null;
  onClose: () => void;
}) {
  const t = useT();
  const all = useGridFormats((s) => s.rules);
  const rules = useMemo(
    () =>
      all.filter(
        (r) =>
          r.column.toLowerCase() === column.toLowerCase() &&
          (!r.connectionId || r.connectionId === connectionId),
      ),
    [all, column, connectionId],
  );
  const numeric = columnKind === 'number';
  const [kind, setKind] = useState<FormatKind>('condition');
  const [operator, setOperator] = useState<FormatOperator>(numeric ? 'gt' : 'eq');
  const [value, setValue] = useState('');
  const [value2, setValue2] = useState('');
  const [tone, setTone] = useState<Tone>('red');
  const [target, setTarget] = useState<'cell' | 'row'>('cell');
  const [bold, setBold] = useState(false);
  const [everywhere, setEverywhere] = useState(false);
  const needsValue = kind === 'condition' && !WITHOUT_VALUE.includes(operator);
  const valid = !needsValue || (value.trim() !== '' && (operator !== 'between' || value2 !== ''));

  const describe = (r: FormatRule) =>
    r.kind === 'condition'
      ? t(`gridFormat.operators.${r.operator ?? 'eq'}`, { a: r.value ?? '', b: r.value2 ?? '' })
      : t(`gridFormat.kinds.${r.kind}`);
  const add = () => {
    useGridFormats.getState().add({
      column,
      kind,
      ...(kind === 'condition'
        ? { operator, value: value.trim(), ...(operator === 'between' ? { value2 } : {}) }
        : {}),
      tone,
      target: kind === 'condition' ? target : 'cell',
      bold: kind === 'condition' ? bold : undefined,
      connectionId: everywhere ? null : connectionId,
    });
    setValue('');
    setValue2('');
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={t('gridFormat.title', { column })}
      icon={<Paintbrush size={18} />}
      width={640}
      className="grid-format-dialog"
      footer={
        <button type="button" className="btn primary" onClick={onClose}>
          {t('common.close')}
        </button>
      }
    >
      <div className="fmt-rules">
        {rules.length === 0 && <p className="faint">{t('gridFormat.none')}</p>}
        {rules.map((r, i) => (
          <div key={r.id} className="fmt-rule">
            <Swatch tone={r.tone} />
            <span className={`fmt-preview fmt-tone-${r.tone}${r.bold ? ' fmt-bold' : ''}`}>
              {describe(r)}
            </span>
            <span className="faint">
              {r.kind === 'condition' && r.target === 'row' ? t('gridFormat.wholeRow') : ''}
              {r.connectionId ? '' : ` · ${t('gridFormat.everywhere')}`}
            </span>
            <span className="grow" />
            <button
              type="button"
              className="icon-btn small"
              title={t('gridFormat.up')}
              aria-label={t('gridFormat.up')}
              disabled={i === 0}
              onClick={() => useGridFormats.getState().move(r.id, -1)}
            >
              <ArrowUp size={13} />
            </button>
            <button
              type="button"
              className="icon-btn small"
              title={t('gridFormat.down')}
              aria-label={t('gridFormat.down')}
              disabled={i === rules.length - 1}
              onClick={() => useGridFormats.getState().move(r.id, 1)}
            >
              <ArrowDown size={13} />
            </button>
            <button
              type="button"
              className="icon-btn small"
              title={t('common.delete')}
              aria-label={t('common.delete')}
              onClick={() => useGridFormats.getState().remove(r.id)}
            >
              <Trash2 size={13} />
            </button>
          </div>
        ))}
      </div>
      <div className="designer-section-title">{t('gridFormat.add')}</div>
      <div className="fmt-form">
        <Field label={t('gridFormat.kind')}>
          <Segmented<FormatKind>
            value={kind}
            options={(numeric
              ? (['condition', 'bars', 'scale'] as const)
              : (['condition'] as const)
            ).map((k) => ({ value: k, label: t(`gridFormat.kinds.${k}`) }))}
            onChange={setKind}
          />
        </Field>
        {kind === 'condition' && (
          <div className="fmt-condition">
            <Select<FormatOperator>
              value={operator}
              aria-label={t('gridFormat.operator')}
              options={OPERATORS.map((o) => ({
                value: o,
                label: t(`gridFormat.operators.${o}`, { a: '…', b: '…' }),
              }))}
              onChange={setOperator}
            />
            {needsValue && (
              <input
                className="input"
                value={value}
                placeholder={t('gridFormat.value')}
                onChange={(e) => setValue(e.target.value)}
              />
            )}
            {needsValue && operator === 'between' && (
              <input
                className="input"
                value={value2}
                placeholder={t('gridFormat.value2')}
                onChange={(e) => setValue2(e.target.value)}
              />
            )}
          </div>
        )}
        <Field label={t('gridFormat.tone')}>
          <div className="fmt-swatches">
            {TONES.map((x) => (
              <Swatch key={x} tone={x} selected={x === tone} onClick={() => setTone(x)} />
            ))}
          </div>
        </Field>
        {kind === 'condition' && (
          <div className="fmt-options">
            <Segmented<'cell' | 'row'>
              value={target}
              options={[
                { value: 'cell', label: t('gridFormat.cell') },
                { value: 'row', label: t('gridFormat.wholeRow') },
              ]}
              onChange={setTarget}
            />
            <label className="fmt-switch">
              <Switch on={bold} onChange={setBold} /> {t('gridFormat.bold')}
            </label>
          </div>
        )}
        <div className="fmt-options">
          <Segmented<'one' | 'all'>
            value={everywhere ? 'all' : 'one'}
            options={[
              { value: 'one', label: t('gridFormat.thisConnection') },
              { value: 'all', label: t('gridFormat.everywhere') },
            ]}
            onChange={(v) => setEverywhere(v === 'all')}
          />
          <span className="grow" />
          <button type="button" className="btn" disabled={!valid} onClick={add}>
            <Plus size={14} /> {t('gridFormat.addRun')}
          </button>
        </div>
        <p className="faint">{t('gridFormat.hint')}</p>
      </div>
    </Modal>
  );
}

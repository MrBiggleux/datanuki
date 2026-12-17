import { BellRing, HeartPulse } from 'lucide-react';
import { useState } from 'react';
import { useT } from '../../i18n';
import { runWatch } from '../../lib/watchActions';
import { SEVERITIES, type Severity } from '../../lib/checkup/model';
import {
  CHECKUP_INTERVALS,
  clampInterval,
  COMPARE_OPS,
  INTERVALS,
  intervalText,
  isReadQuery,
  MAX_TIMEOUT,
  type CompareOp,
  type Watch,
  type WatchCondition,
} from '../../lib/watches';
import { notify } from '../../store/toasts';
import { useWatches } from '../../store/watches';
import { Select } from '../Select';
import { Modal, Switch } from '../ui';

/** Conditions d'une requête (le bilan de santé a la sienne). */
type Kind = Exclude<WatchCondition['kind'], 'checkup'>;

/**
 * Fenêtre d'une surveillance : nom, requête, intervalle, condition d'alerte, délai. Pour le
 * bilan de santé d'un schéma : pas de requête, la gravité à partir de laquelle alerter.
 */
export function WatchDialog({
  watch,
  isNew,
  onClose,
}: {
  watch: Watch;
  isNew: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const [draft, setDraft] = useState(watch);
  const change = (patch: Partial<Watch>) => setDraft((d) => ({ ...d, ...patch }));
  const condition = draft.condition;
  const checkup = condition.kind === 'checkup' ? condition : null;
  const compared = condition.kind === 'rows' || condition.kind === 'value' ? condition : null;
  const threshold = compared?.value ?? 0;
  const op: CompareOp = compared?.op ?? '>';
  const readOnly = !!checkup || isReadQuery(draft.sql);
  const valid = !!draft.name.trim() && readOnly;
  const intervals = [
    ...new Set([...(checkup ? CHECKUP_INTERVALS : INTERVALS), clampInterval(draft.interval)]),
  ].sort((a, b) => a - b);

  const save = (andRun: boolean) => {
    if (!valid) return;
    const saved = { ...draft, name: draft.name.trim(), interval: clampInterval(draft.interval) };
    // La requête ou la condition change : la référence (résultat précédent) repart de zéro.
    const reset =
      saved.sql !== watch.sql ||
      JSON.stringify(saved.condition) !== JSON.stringify(watch.condition);
    useWatches.getState().save(reset ? { ...saved, last: undefined } : saved);
    notify.flash(t('watches.saved'));
    if (andRun) void runWatch(saved.id);
    onClose();
  };

  return (
    <Modal
      open
      className="watch-dialog"
      width={560}
      icon={checkup ? <HeartPulse size={16} /> : <BellRing size={16} />}
      title={t(isNew ? 'watches.dialog.new' : 'watches.dialog.edit')}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn" disabled={!valid} onClick={() => save(true)}>
            {t('watches.dialog.test')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!valid}
            onClick={() => save(false)}
          >
            {t('watches.dialog.save')}
          </button>
        </>
      }
    >
      <label className="field">
        <span className="field-label">{t('watches.dialog.name')}</span>
        <input
          className="input"
          autoFocus
          value={draft.name}
          placeholder={t('watches.dialog.namePlaceholder')}
          onChange={(e) => change({ name: e.target.value })}
        />
      </label>
      {checkup ? (
        <p className="faint watch-checkup-note">
          {t('watches.checkup.description', { schema: checkup.schema })}
        </p>
      ) : (
        <label className="field modal-grow">
          <span className="field-label">{t('watches.dialog.sql')}</span>
          <textarea
            className="textarea mono"
            rows={5}
            value={draft.sql}
            spellCheck={false}
            onChange={(e) => change({ sql: e.target.value })}
          />
          {!readOnly && <span className="field-error">{t('watches.dialog.readOnly')}</span>}
        </label>
      )}
      <div className="watch-fields">
        <label className="field">
          <span className="field-label">{t('watches.dialog.interval')}</span>
          <Select
            value={String(clampInterval(draft.interval))}
            options={intervals.map((m) => ({ value: String(m), label: intervalText(t, m) }))}
            onChange={(v) => change({ interval: Number(v) })}
          />
        </label>
        <label className="field">
          <span className="field-label">{t('watches.dialog.timeout')}</span>
          <input
            className="input"
            type="number"
            min={5}
            max={MAX_TIMEOUT}
            value={draft.timeout}
            onChange={(e) =>
              change({
                timeout: Math.min(MAX_TIMEOUT, Math.max(5, Number(e.target.value) || 30)),
              })
            }
          />
        </label>
      </div>
      {checkup ? (
        <label className="field">
          <span className="field-label">{t('watches.checkup.severity')}</span>
          <Select<Severity>
            value={checkup.severity}
            options={SEVERITIES.map((s) => ({
              value: s,
              label: t(`watches.checkup.severities.${s}`),
            }))}
            onChange={(severity) => change({ condition: { ...checkup, severity } })}
          />
        </label>
      ) : (
        <div className="watch-fields">
          <label className="field grow">
            <span className="field-label">{t('watches.dialog.condition')}</span>
            <Select<Kind>
              value={condition.kind as Kind}
              options={(['rows', 'value', 'change'] as const).map((k) => ({
                value: k,
                label: t(`watches.dialog.kinds.${k}`),
              }))}
              onChange={(kind) =>
                change({
                  condition: kind === 'change' ? { kind } : { kind, op, value: threshold },
                })
              }
            />
          </label>
          {compared && (
            <>
              <label className="field watch-op">
                <span className="field-label">&nbsp;</span>
                <Select<CompareOp>
                  value={op}
                  options={COMPARE_OPS.map((o) => ({ value: o, label: o }))}
                  onChange={(o) => change({ condition: { ...compared, op: o } })}
                />
              </label>
              <label className="field watch-threshold">
                <span className="field-label">{t('watches.dialog.threshold')}</span>
                <input
                  className="input mono"
                  type="number"
                  value={threshold}
                  onChange={(e) =>
                    change({ condition: { ...compared, value: Number(e.target.value) || 0 } })
                  }
                />
              </label>
            </>
          )}
        </div>
      )}
      <label className="field watch-enabled">
        <Switch
          on={draft.enabled}
          onChange={(enabled) => change({ enabled })}
          label={t('watches.dialog.enabled')}
        />
        <span>{t('watches.dialog.enabled')}</span>
      </label>
    </Modal>
  );
}

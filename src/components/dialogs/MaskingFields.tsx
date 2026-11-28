import { EyeOff, Lock, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import type { MaskMethod, MaskingConfig } from '../../lib/types';
import { Select } from '../Select';

const METHODS: MaskMethod[] = ['hide', 'partial', 'hash'];

/**
 * Masquage des données d'une connexion (onglet Sécurité) : activé ou non, détection
 * automatique, règles par colonne. Appliqué par le moteur (`masking.rs`) ; imposé par le poste
 * avec `DATANUKI_MASK=force`.
 */
export function MaskingFields({
  masking,
  onChange,
}: {
  masking: MaskingConfig | null;
  onChange: (masking: MaskingConfig | null) => void;
}) {
  const t = useT();
  const [forced, setForced] = useState(false);
  useEffect(() => {
    void backend.maskingForced().then(setForced, () => undefined);
  }, []);
  const config: MaskingConfig = masking ?? { enabled: false, auto: true, rules: [] };
  const rules = config.rules ?? [];
  const enabled = config.enabled || forced;
  const update = (patch: Partial<MaskingConfig>) => onChange({ ...config, ...patch });

  return (
    <section className="masking-fields">
      <div className="designer-section-title">
        <EyeOff size={13} /> {t('masking.title')}
      </div>
      <label className="check">
        <input
          type="checkbox"
          checked={enabled}
          disabled={forced}
          onChange={(e) => update({ enabled: e.target.checked })}
        />
        <span>
          {t('masking.enabled')}
          <span className="field-help"> — {t('masking.enabledDesc')}</span>
        </span>
      </label>
      {forced && (
        <p className="masking-forced">
          <Lock size={13} /> {t('masking.forced')}
        </p>
      )}
      {enabled && (
        <>
          <label className="check">
            <input
              type="checkbox"
              checked={config.auto || forced}
              disabled={forced}
              onChange={(e) => update({ auto: e.target.checked })}
            />
            <span>
              {t('masking.auto')}
              <span className="field-help"> — {t('masking.autoDesc')}</span>
            </span>
          </label>
          <div className="masking-rules">
            <div className="field-label">{t('masking.rules')}</div>
            {rules.map((rule, i) => (
              <div key={i} className="masking-rule">
                <input
                  className="input mono"
                  value={rule.column}
                  placeholder={t('masking.columnPlaceholder')}
                  aria-label={t('masking.column')}
                  onChange={(e) =>
                    update({
                      rules: rules.map((r, k) => (k === i ? { ...r, column: e.target.value } : r)),
                    })
                  }
                />
                <Select<MaskMethod>
                  value={rule.method}
                  options={METHODS.map((m) => ({ value: m, label: t(`masking.methods.${m}`) }))}
                  onChange={(method) =>
                    update({ rules: rules.map((r, k) => (k === i ? { ...r, method } : r)) })
                  }
                  aria-label={t('masking.method')}
                />
                <button
                  type="button"
                  className="icon-btn small"
                  title={t('masking.removeRule')}
                  aria-label={t('masking.removeRule')}
                  onClick={() => update({ rules: rules.filter((_, k) => k !== i) })}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
            <button
              type="button"
              className="btn small ghost"
              onClick={() => update({ rules: [...rules, { column: '', method: 'hide' }] })}
            >
              <Plus size={13} /> {t('masking.addRule')}
            </button>
          </div>
          <p className="field-help masking-note">{t('masking.note')}</p>
        </>
      )}
    </section>
  );
}

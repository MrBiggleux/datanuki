import { Package } from 'lucide-react';
import { useT } from '../../i18n';
import { EFCORE_PROVIDERS, type EfCoreOptions } from '../../lib/efcore/scaffold';
import { Field } from '../ui';

/** Options du code EF Core : espace de noms, contexte, conventions de nommage. */
export function EfCoreFields({
  options,
  onChange,
}: {
  options: EfCoreOptions;
  onChange: (options: EfCoreOptions) => void;
}) {
  const t = useT();
  const provider = EFCORE_PROVIDERS[options.provider];
  const check = (key: 'pluralize' | 'databaseNames' | 'nullableReferences', label: string) => (
    <label className="check">
      <input
        type="checkbox"
        checked={options[key]}
        onChange={(e) => onChange({ ...options, [key]: e.target.checked })}
      />
      {label}
    </label>
  );
  return (
    <>
      <div className="form-grid">
        <Field label={t('efcore.namespace')}>
          <input
            className="input mono"
            value={options.namespace}
            onChange={(e) => onChange({ ...options, namespace: e.target.value })}
          />
        </Field>
        <Field label={t('efcore.context')}>
          <input
            className="input mono"
            value={options.context}
            onChange={(e) => onChange({ ...options, context: e.target.value })}
          />
        </Field>
      </div>
      <div className="efcore-checks">
        {check('pluralize', t('efcore.pluralize'))}
        {check('databaseNames', t('efcore.databaseNames'))}
        {check('nullableReferences', t('efcore.nullable'))}
      </div>
      <span className="faint edmx-hint">
        <Package size={12} />
        {provider ? t('efcore.package', { name: provider.package }) : t('efcore.unsupported')}
      </span>
    </>
  );
}

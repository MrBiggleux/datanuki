import { ClipboardPaste } from 'lucide-react';
import { useState } from 'react';
import { useT } from '../../i18n';
import {
  matchLogValues,
  parseLogValues,
  type ParamType,
  type ParamValue,
} from '../../lib/sql/params';
import type { ChoiceSource } from '../../lib/paramChoices';
import { Select } from '../Select';
import { ParamChoiceButton } from './ParamChoices';

const TYPES: ParamType[] = ['text', 'number', 'date', 'null', 'raw'];
const EMPTY: ParamValue = { type: 'text', value: '' };

/**
 * Valeurs de paramètres (fenêtre avant l'exécution, panneau « Paramètres ») : nature et
 * valeur de chacun, liste des valeurs possibles d'un paramètre comparé à une clé (`choices`,
 * `useParamChoices`), et lecture des valeurs d'un extrait de journal collé.
 */
export function ParamFields({
  names,
  values,
  onChange,
  autoFocus = false,
  tabId,
  choices,
}: {
  names: string[];
  values: Record<string, ParamValue>;
  onChange: (values: Record<string, ParamValue>) => void;
  autoFocus?: boolean;
  /** Onglet dont la session lit les listes de choix. */
  tabId?: string;
  choices?: Record<string, ChoiceSource>;
}) {
  const t = useT();
  // Libellé de la ligne choisie dans une liste (rappelé à côté de la valeur tant qu'elle
  // n'a pas changé).
  const [picked, setPicked] = useState<Record<string, { key: string; label: string }>>({});
  const [pasting, setPasting] = useState(false);
  const [log, setLog] = useState('');
  const [found, setFound] = useState<number | null>(null);
  const put = (name: string, value: Partial<ParamValue>) =>
    onChange({ ...values, [name]: { ...(values[name] ?? EMPTY), ...value } });
  /** Extrait collé : valeurs relevées rapprochées des paramètres. */
  const readLog = (text: string) => {
    setLog(text);
    const matched = matchLogValues(names, parseLogValues(text));
    setFound(Object.keys(matched).length);
    if (Object.keys(matched).length) onChange({ ...values, ...matched });
  };
  return (
    <div className="param-fields">
      {names.map((name, i) => {
        const value = values[name] ?? EMPTY;
        return (
          <div key={name} className="param-row">
            <code className="param-name" title={name}>
              {name}
            </code>
            <Select<ParamType>
              className="param-type"
              value={value.type}
              aria-label={t('params.type')}
              options={TYPES.map((type) => ({ value: type, label: t(`params.types.${type}`) }))}
              onChange={(type) => put(name, { type })}
            />
            <div className="param-value-box">
              <input
                className="input mono param-value"
                value={value.type === 'null' ? '' : value.value}
                disabled={value.type === 'null'}
                placeholder={
                  value.type === 'null' ? 'NULL' : t(`params.placeholders.${value.type}`)
                }
                aria-label={name}
                autoFocus={autoFocus && i === 0}
                onChange={(e) => put(name, { value: e.target.value })}
              />
              {picked[name] && picked[name].key === value.value && value.type !== 'null' && (
                <span className="param-picked faint ellipsis" title={picked[name].label}>
                  {picked[name].label}
                </span>
              )}
              {tabId && choices?.[name] && (
                <ParamChoiceButton
                  tabId={tabId}
                  name={name}
                  source={choices[name]}
                  value={value.value}
                  onPick={(choice, type) => {
                    put(name, { value: choice.key, type });
                    setPicked((p) => ({
                      ...p,
                      [name]: { key: choice.key, label: choice.label ?? '' },
                    }));
                  }}
                />
              )}
            </div>
          </div>
        );
      })}
      {pasting ? (
        <div className="param-log">
          <textarea
            className="input mono"
            rows={4}
            value={log}
            placeholder={t('params.logPlaceholder')}
            onChange={(e) => readLog(e.target.value)}
          />
          {found !== null && (
            <span className="field-help">{t('params.logFound', { count: found })}</span>
          )}
        </div>
      ) : (
        <button type="button" className="btn small ghost" onClick={() => setPasting(true)}>
          <ClipboardPaste size={14} /> {t('params.fromLog')}
        </button>
      )}
    </div>
  );
}

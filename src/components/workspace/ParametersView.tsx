import { Eraser, Variable } from 'lucide-react';
import { useDeferredValue, useMemo } from 'react';
import { useT } from '../../i18n';
import type { Dialect } from '../../lib/sql/dialect';
import { findParams, paramNames, type ParamValue } from '../../lib/sql/params';
import { splitStatements } from '../../lib/sql/split';
import { useSheet, useTabs } from '../../store/tabs';
import { Empty } from '../ui';
import { ParamFields } from './ParamFields';
import { useParamChoices } from '../../hooks/useParamChoices';

const NO_VALUES: Record<string, ParamValue> = {};

/**
 * Panneau « Paramètres » : marques de paramètres des requêtes de la feuille (`:id`, `@p0`,
 * `?`, `$1`…) et leurs valeurs, gardées avec elle et utilisées à l'exécution sans les
 * redemander.
 */
export function ParametersView({
  tabId,
  sheetId,
  dialect,
}: {
  tabId: string;
  sheetId: string;
  dialect: Dialect;
}) {
  const t = useT();
  // Le panneau suit lui-même le texte de sa feuille (le reste de l'espace de travail, non).
  const sheet = useSheet(tabId, sheetId);
  // Astuce React : `useDeferredValue` laisse la frappe prioritaire ; la liste suit juste après.
  const sql = useDeferredValue(sheet?.sql ?? '');
  const names = useMemo(
    () =>
      paramNames(
        splitStatements(sql, dialect).flatMap((s) =>
          findParams(s.text, dialect).map((p) => ({ ...p, from: s.from + p.from })),
        ),
      ),
    [sql, dialect],
  );
  const values = sheet?.params ?? NO_VALUES;
  const choices = useParamChoices(tabId, sql, dialect);
  if (names.length === 0)
    return (
      <Empty icon={<Variable size={26} />} title={t('params.panelEmpty')}>
        <span className="faint">{t('params.panelHint')}</span>
      </Empty>
    );
  return (
    <div className="params-panel">
      <p className="faint">{t('params.panelHint')}</p>
      <ParamFields
        names={names}
        values={values}
        onChange={(params) => useTabs.getState().updateSheet(tabId, sheetId, { params })}
        tabId={tabId}
        choices={choices}
      />
      {Object.keys(values).length > 0 && (
        <button
          type="button"
          className="btn small ghost"
          onClick={() => useTabs.getState().updateSheet(tabId, sheetId, { params: {} })}
        >
          <Eraser size={14} /> {t('params.clear')}
        </button>
      )}
    </div>
  );
}

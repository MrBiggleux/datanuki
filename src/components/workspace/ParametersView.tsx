import { Eraser, Variable } from 'lucide-react';
import { useDeferredValue, useMemo } from 'react';
import { useT } from '../../i18n';
import type { Dialect } from '../../lib/sql/dialect';
import { findParams, paramNames } from '../../lib/sql/params';
import { splitStatements } from '../../lib/sql/split';
import { useTabs, type Sheet } from '../../store/tabs';
import { Empty } from '../ui';
import { ParamFields } from './ParamFields';
import { useParamChoices } from '../../hooks/useParamChoices';

/**
 * Panneau « Paramètres » : marques de paramètres des requêtes de la feuille (`:id`, `@p0`,
 * `?`, `$1`…) et leurs valeurs, gardées avec elle et utilisées à l'exécution sans les
 * redemander.
 */
export function ParametersView({
  tabId,
  sheet,
  dialect,
}: {
  tabId: string;
  sheet: Sheet;
  dialect: Dialect;
}) {
  const t = useT();
  // Astuce React : `useDeferredValue` laisse la frappe prioritaire ; la liste suit juste après.
  const sql = useDeferredValue(sheet.sql);
  const names = useMemo(
    () =>
      paramNames(
        splitStatements(sql, dialect).flatMap((s) =>
          findParams(s.text, dialect).map((p) => ({ ...p, from: s.from + p.from })),
        ),
      ),
    [sql, dialect],
  );
  const values = sheet.params ?? {};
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
        onChange={(params) => useTabs.getState().updateSheet(tabId, sheet.id, { params })}
        tabId={tabId}
        choices={choices}
      />
      {Object.keys(values).length > 0 && (
        <button
          type="button"
          className="btn small ghost"
          onClick={() => useTabs.getState().updateSheet(tabId, sheet.id, { params: {} })}
        >
          <Eraser size={14} /> {t('params.clear')}
        </button>
      )}
    </div>
  );
}

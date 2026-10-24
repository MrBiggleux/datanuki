import { FileCode2, Play, SquareFunction, Workflow } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { runStatements } from '../../lib/actions';
import { backend } from '../../lib/backend';
import { callStatements, type Argument } from '../../lib/ddl/routine';
import { PROVIDER_DIALECTS } from '../../lib/sql/dialect';
import { joinStatements } from '../../lib/sql/split';
import type { DbObject, Provider } from '../../lib/types';
import { sessionOf } from '../../store/sessions';
import { useTabs } from '../../store/tabs';
import { Modal, Spinner } from '../ui';
import { SqlPreview } from './SqlPreview';

/**
 * Exécution d'une fonction ou d'une procédure : une valeur par paramètre d'entrée, appel
 * généré dans la syntaxe de la base, lancé dans une nouvelle feuille (résultats, console).
 */
export function RoutineRunner({
  tabId,
  provider,
  routine,
  onClose,
}: {
  tabId: string;
  provider: Provider;
  routine: DbObject;
  onClose: () => void;
}) {
  const t = useT();
  const [args, setArgs] = useState<Argument[] | null>(null);
  const [unsupported, setUnsupported] = useState(false);

  useEffect(() => {
    const sessionId = sessionOf(tabId)?.info?.sessionId;
    if (!sessionId) return;
    let cancelled = false;
    backend
      .parameters(sessionId, routine)
      .then((parameters) => {
        if (cancelled) return;
        setArgs(
          parameters.map((parameter) => ({ parameter, value: '', isNull: false, raw: false })),
        );
      })
      .catch(() => {
        if (cancelled) return;
        setUnsupported(true);
        setArgs([]);
      });
    return () => {
      cancelled = true;
    };
  }, [tabId, routine]);

  const statements = useMemo(
    () => (args ? callStatements(provider, routine, args) : []),
    [provider, routine, args],
  );
  const result = args?.find((a) => a.parameter.mode === 'return');
  const inputs = args?.filter((a) => a.parameter.mode !== 'return') ?? [];
  // Fonction de déclencheur (RETURNS trigger) : PostgreSQL refuse de l'appeler directement.
  // Astuce React : valeur dérivée des paramètres, calculée à chaque rendu plutôt que gardée
  // dans un état à synchroniser (pas de useState + useEffect).
  const trigger =
    provider === 'postgres' && /^(event_)?trigger$/i.test(result?.parameter.dataType ?? '');

  const update = (index: number, patch: Partial<Argument>) =>
    setArgs((list) => list && list.map((a, i) => (i === index ? { ...a, ...patch } : a)));

  /** Feuille avec l'appel ; `run` : exécutée aussitôt. */
  const toSheet = (run: boolean) => {
    const sql = `${joinStatements(statements, PROVIDER_DIALECTS[provider])}\n`;
    const sheetId = useTabs.getState().addSheet(tabId, { title: routine.name, sql });
    onClose();
    if (run) void runStatements(tabId, sheetId, statements);
  };

  const Icon = routine.kind === 'procedure' ? Workflow : SquareFunction;
  return (
    <Modal
      open
      onClose={onClose}
      title={t('designer.routine.title', { name: routine.name })}
      icon={<Icon size={18} />}
      width={760}
      className="designer"
      footer={
        <>
          <button
            type="button"
            className="btn ghost footer-start"
            disabled={!args}
            onClick={() => toSheet(false)}
          >
            <FileCode2 size={14} /> {t('designer.routine.toSheet')}
          </button>
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!args || trigger}
            onClick={() => toSheet(true)}
          >
            <Play size={14} /> {t('designer.execute')}
          </button>
        </>
      }
    >
      {!args ? (
        <div className="designer-loading">
          <Spinner size={16} /> {t('designer.loading')}
        </div>
      ) : (
        <>
          <div className="designer-section-title">
            {t('designer.routine.parameters')}
            {result && (
              <span className="faint routine-returns">
                {t('designer.routine.returns', { type: result.parameter.dataType })}
              </span>
            )}
          </div>
          {unsupported && <p className="muted">{t('designer.routine.unsupported')}</p>}
          {trigger && <p className="muted">{t('designer.routine.trigger')}</p>}
          {!unsupported && !trigger && inputs.length === 0 && (
            <p className="muted">{t('designer.routine.none')}</p>
          )}
          <div className="routine-params">
            {args.map((a, index) =>
              a.parameter.mode === 'return' ? null : (
                <div key={index} className="routine-param">
                  <span className="routine-param-name mono ellipsis">
                    {a.parameter.name || `#${index + 1}`}
                  </span>
                  <span className="routine-param-type mono faint ellipsis">
                    {a.parameter.dataType}
                  </span>
                  <span className={`routine-mode ${a.parameter.mode}`}>
                    {t(`designer.routine.modes.${a.parameter.mode}`)}
                  </span>
                  <input
                    className="input mono"
                    value={a.value}
                    disabled={a.isNull || a.parameter.mode === 'out'}
                    placeholder={t('designer.routine.value')}
                    autoFocus={index === args.findIndex((x) => x.parameter.mode === 'in')}
                    onChange={(e) => update(index, { value: e.target.value })}
                  />
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={a.isNull}
                      disabled={a.parameter.mode === 'out'}
                      onChange={(e) => update(index, { isNull: e.target.checked })}
                    />
                    {t('designer.routine.null')}
                  </label>
                  <label className="check" title={t('designer.routine.expressionHelp')}>
                    <input
                      type="checkbox"
                      checked={a.raw}
                      disabled={a.parameter.mode === 'out'}
                      onChange={(e) => update(index, { raw: e.target.checked })}
                    />
                    {t('designer.routine.expression')}
                  </label>
                </div>
              ),
            )}
          </div>
          <SqlPreview
            id={`designer-routine-${tabId}`}
            dialect={PROVIDER_DIALECTS[provider]}
            statements={statements}
          />
        </>
      )}
    </Modal>
  );
}

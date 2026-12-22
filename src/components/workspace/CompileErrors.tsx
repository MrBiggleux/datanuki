import { AnimatePresence, motion } from 'motion/react';
import { ChevronRight, CircleAlert, FileCode2, TriangleAlert, X } from 'lucide-react';
import { useT } from '../../i18n';
import { editorOf } from '../../lib/editors';
import { openInvalid } from '../../lib/invalidActions';
import { mainErrors, type LocatedError, type LocatedUnit } from '../../lib/sql/compileMarks';
import { compiledOf, useCompile, type CompiledObjectState } from '../../store/compile';
import { goToError } from './compileMarks';

/**
 * Erreurs de compilation de la feuille, sous l'éditeur : chaque message mène à l'endroit
 * souligné ; celles d'une partie qui n'est pas dans la feuille (corps d'un package dont on lit la
 * spécification) proposent de l'ouvrir.
 */
export function CompileErrors({ tabId, sheetId }: { tabId: string; sheetId: string }) {
  const t = useT();
  const states = useCompile((s) => compiledOf(s, sheetId));
  const closed = useCompile((s) => !!s.closed[sheetId]);
  const failing = states.flatMap(({ object, units }) =>
    units.filter((u) => u.errors.length).map((unit) => ({ object, unit })),
  );
  return (
    <AnimatePresence initial={false}>
      {!closed && failing.length > 0 && (
        <motion.section
          className="compile-errors"
          aria-label={t('compile.title')}
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ duration: 0.16 }}
        >
          <div className="compile-errors-list">
            {failing.map(({ object, unit }) => (
              <UnitErrors
                key={`${object.schema}.${object.name}|${unit.objectType}`}
                tabId={tabId}
                sheetId={sheetId}
                object={object}
                unit={unit}
              />
            ))}
          </div>
          <button
            type="button"
            className="icon-btn small compile-errors-close"
            title={t('compile.close')}
            aria-label={t('compile.close')}
            onClick={() => useCompile.getState().close(sheetId)}
          >
            <X size={13} />
          </button>
        </motion.section>
      )}
    </AnimatePresence>
  );
}

function UnitErrors({
  tabId,
  sheetId,
  object,
  unit,
}: {
  tabId: string;
  sheetId: string;
  object: CompiledObjectState['object'];
  unit: LocatedUnit;
}) {
  const t = useT();
  const main = mainErrors(unit);
  const failed = main.some((e) => e.severity !== 'warning');
  const go = (error: LocatedError) => {
    const view = editorOf(sheetId);
    if (view) goToError(view, error);
  };
  return (
    <div className={`compile-unit${failed ? '' : ' warning'}`}>
      <div className="compile-unit-head">
        {failed ? <CircleAlert size={14} /> : <TriangleAlert size={14} />}
        <strong className="ellipsis">{object.name}</strong>
        <span className="badge">{unit.objectType}</span>
        <span className="compile-unit-count">
          {t(failed ? 'compile.errors' : 'compile.warnings', { count: main.length })}
        </span>
        {!unit.shown && (
          <button
            type="button"
            className="btn small ghost"
            onClick={() =>
              void openInvalid(tabId, object, {
                objectType: unit.objectType,
                errors: unit.errors.map((e) => e.error),
              })
            }
          >
            <FileCode2 size={13} /> {t('compile.open')}
          </button>
        )}
      </div>
      {unit.shown &&
        unit.errors.map((e, i) =>
          e.from === undefined ? (
            // Sans endroit précis (« Compilation unit analysis terminated »).
            <div key={i} className={`compile-error ${e.severity}`}>
              <span className="compile-error-line" />
              <span>{e.error.text}</span>
            </div>
          ) : (
            <button
              key={i}
              type="button"
              className={`compile-error ${e.severity}`}
              onClick={() => go(e)}
            >
              <span className="compile-error-line">
                {t('compile.line', { line: e.line! })} <ChevronRight size={11} />
              </span>
              <span>{e.error.text}</span>
            </button>
          ),
        )}
    </div>
  );
}

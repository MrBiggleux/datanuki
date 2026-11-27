import {
  ArrowDownToDot,
  ArrowUpFromDot,
  Bug,
  CornerDownRight,
  FastForward,
  Hammer,
  Play,
  Square,
  TriangleAlert,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import {
  blockToRun,
  compileDebugStatement,
  declaredNames,
  sameUnit,
  toggleBreakpoint,
} from '../../lib/plsqlDebug';
import type {
  DbObject,
  DebugAction,
  DebugBreakpoint,
  DebugState,
  DebugUnit,
  DebugValue,
} from '../../lib/types';
import { useSessions } from '../../store/sessions';
import { useSheetValue, useTabs } from '../../store/tabs';
import { notify } from '../../store/toasts';
import { confirm } from '../../store/ui';
import { Spinner } from '../ui';

const unitKey = (unit: DebugUnit | null) =>
  unit ? `${unit.owner}.${unit.name}.${unit.kind}`.toUpperCase() : '';
const unitLabel = (unit: DebugUnit) => `${unit.owner}.${unit.name}`;

/**
 * Débogueur PL/SQL (Oracle) dans une feuille : code de l'unité avec ses points d'arrêt (clic
 * sur un numéro de ligne), bloc d'appel à compléter, puis pas à pas — continuer, ligne
 * suivante, entrer dans l'appel, sortir —, pile d'appels, variables du niveau choisi et
 * sortie DBMS_OUTPUT. Le programme tourne sur deux connexions à part (`oracle_debug.rs`).
 */
export function DebugSheet({
  tabId,
  sheetId,
  object,
  unit,
}: {
  tabId: string;
  sheetId: string;
  object: DbObject;
  unit: DebugUnit;
}) {
  const t = useT();
  const block = useSheetValue(tabId, sheetId, (s) => s.debug?.block) ?? '';
  const breakpoints = useSheetValue(tabId, sheetId, (s) => s.debug?.breakpoints) ?? NO_BREAKPOINTS;
  const sessionId = useSessions((s) => s.byTab[tabId]?.info?.sessionId);
  const [sources, setSources] = useState<Record<string, string[] | 'error'>>({});
  const [debugId, setDebugId] = useState<string | null>(null);
  const [state, setState] = useState<DebugState | null>(null);
  const [frame, setFrame] = useState(0);
  const [busy, setBusy] = useState(false);
  const [values, setValues] = useState<{ key: string; list: DebugValue[] } | null>(null);
  const live = useRef<string | null>(null);

  const patch = (debug: Partial<{ block: string; breakpoints: DebugBreakpoint[] }>) => {
    const sheet = useTabs
      .getState()
      .tabs.find((x) => x.id === tabId)
      ?.sheets.find((s) => s.id === sheetId);
    if (sheet?.debug)
      useTabs.getState().updateSheet(tabId, sheetId, { debug: { ...sheet.debug, ...debug } });
  };

  // Débogage arrêté à la fermeture de la feuille (ses connexions avec).
  useEffect(() => {
    return () => {
      if (live.current) void backend.debugStop(live.current).catch(() => undefined);
    };
  }, []);

  const running = !!debugId && !!state && !state.terminated;
  const current = running ? state.frames[frame] : undefined;
  // Unité affichée : celle du niveau choisi de la pile, sinon celle de la feuille.
  const shownUnit: DebugUnit | null = current ? current.unit : unit;
  const shownKey = unitKey(shownUnit);
  const blockLines = useMemo(() => blockToRun(block).split('\n'), [block]);
  const lines = shownUnit ? sources[shownKey] : blockLines;

  // Code d'une unité lu une fois (ALL_SOURCE).
  useEffect(() => {
    if (!shownUnit || !sessionId || sources[shownKey]) return;
    let cancelled = false;
    backend
      .unitSource(sessionId, shownUnit)
      .then((text) => !cancelled && setSources((s) => ({ ...s, [shownKey]: text })))
      .catch(() => !cancelled && setSources((s) => ({ ...s, [shownKey]: 'error' })));
    return () => {
      cancelled = true;
    };
  }, [shownUnit, shownKey, sessionId, sources]);

  // Variables du niveau choisi, relues à chaque arrêt.
  const valuesKey =
    running && current
      ? `${debugId}:${state.reason}:${frame}:${current.line}:${state.frames.length}`
      : '';
  useEffect(() => {
    if (!valuesKey || !debugId || !current || !Array.isArray(lines)) return;
    const names = declaredNames(lines, current.line);
    if (!names.length) return;
    let cancelled = false;
    backend
      .debugValues(debugId, frame, names)
      .then((list) => !cancelled && setValues({ key: valuesKey, list }))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [valuesKey, debugId, frame, current, lines]);

  // Ligne courante gardée visible.
  const sourceRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    sourceRef.current?.querySelector('.debug-line.current')?.scrollIntoView({ block: 'center' });
  }, [current?.line, shownKey]);

  const show = (next: DebugState) => {
    setState(next);
    setFrame(0);
    if (next.rejected?.length)
      notify.info(
        t('debugger.rejected', { count: next.rejected.length }),
        next.rejected.map((b) => `${unitLabel(b.unit)} : ${b.line}`).join('\n'),
      );
    if (next.terminated) {
      setDebugId(null);
      live.current = null;
    }
  };

  const start = async () => {
    const info = await useSessions.getState().ensure(tabId);
    if (!info) return;
    setBusy(true);
    try {
      const { id, state: first } = await backend.debugStart({
        sessionId: info.sessionId,
        block: blockToRun(block),
        breakpoints,
      });
      if (!first.terminated) {
        setDebugId(id);
        live.current = id;
      }
      show(first);
    } catch (error) {
      notify.error(t('debugger.startFailed'), error);
    } finally {
      setBusy(false);
    }
  };

  const step = async (action: DebugAction) => {
    if (!debugId) return;
    setBusy(true);
    try {
      show(await backend.debugStep(debugId, action));
    } catch (error) {
      notify.error(t('debugger.stepFailed'), error);
    } finally {
      setBusy(false);
    }
  };

  const stop = async () => {
    if (!debugId) return;
    setBusy(true);
    try {
      show(await backend.debugStop(debugId));
    } catch (error) {
      notify.error(t('debugger.stepFailed'), error);
    } finally {
      setBusy(false);
    }
  };

  const toggle = (line: number) => {
    if (!shownUnit) return;
    const next = toggleBreakpoint(breakpoints, shownUnit, line);
    patch({ breakpoints: next });
    // Ajouté pendant le débogage : posé aussitôt.
    if (debugId && next.length > breakpoints.length)
      void backend.debugBreakpoints(debugId, [{ unit: shownUnit, line }]).catch(() => undefined);
  };

  const compile = () =>
    confirm({
      title: t('debugger.compile'),
      message: t('debugger.compileConfirm', { name: unitLabel(unit) }),
      confirm: t('debugger.compile'),
      async onConfirm() {
        const info = await useSessions.getState().ensure(tabId);
        if (!info) return;
        try {
          await backend.execute(info.sessionId, compileDebugStatement(unit), 0);
          notify.success(t('debugger.compiled', { name: unitLabel(unit) }));
        } catch (error) {
          notify.error(t('debugger.compile'), error);
        }
      },
    });

  const visibleValues = values?.key === valuesKey ? values.list : [];
  const hasBreakpoint = (line: number) =>
    !!shownUnit && breakpoints.some((b) => sameUnit(b.unit, shownUnit) && b.line === line);

  return (
    <div className="debug-sheet">
      <div className="debug-bar">
        <Bug size={15} className="faint" />
        <strong className="ellipsis">
          {unitLabel(unit)} <span className="faint">{unit.kind}</span>
        </strong>
        <span className="grow" />
        {!running ? (
          <button
            type="button"
            className="btn small primary"
            disabled={busy}
            onClick={() => void start()}
          >
            {busy ? <Spinner size={12} /> : <Play size={13} />} {t('debugger.start')}
          </button>
        ) : (
          <>
            <button
              type="button"
              className="btn small primary"
              disabled={busy}
              title={t('debugger.continueHint')}
              onClick={() => void step('continue')}
            >
              <FastForward size={13} /> {t('debugger.continue')}
            </button>
            <button
              type="button"
              className="icon-btn"
              disabled={busy}
              title={t('debugger.stepOver')}
              aria-label={t('debugger.stepOver')}
              onClick={() => void step('step-over')}
            >
              <CornerDownRight size={15} />
            </button>
            <button
              type="button"
              className="icon-btn"
              disabled={busy}
              title={t('debugger.stepInto')}
              aria-label={t('debugger.stepInto')}
              onClick={() => void step('step-into')}
            >
              <ArrowDownToDot size={15} />
            </button>
            <button
              type="button"
              className="icon-btn"
              disabled={busy}
              title={t('debugger.stepOut')}
              aria-label={t('debugger.stepOut')}
              onClick={() => void step('step-out')}
            >
              <ArrowUpFromDot size={15} />
            </button>
            <button
              type="button"
              className="btn small ghost danger-text"
              disabled={busy}
              onClick={() => void stop()}
            >
              <Square size={12} /> {t('debugger.stop')}
            </button>
          </>
        )}
        <button
          type="button"
          className="btn small ghost"
          disabled={running}
          title={t('debugger.compileHint')}
          onClick={compile}
        >
          <Hammer size={13} /> {t('debugger.compile')}
        </button>
      </div>
      <div className="debug-status">
        {running && current ? (
          <>
            {busy && <Spinner size={11} />}
            <span>
              {t(
                `debugger.reasons.${REASONS.has(state.reason) ? state.reason : 'other'}` as 'debugger.reasons.line',
                { reason: state.reason },
              )}
            </span>
            <span className="faint">
              {' · '}
              {current.unit ? unitLabel(current.unit) : t('debugger.block')} :{' '}
              {t('debugger.line', { line: current.line })}
            </span>
          </>
        ) : state?.terminated ? (
          <span className={state.error ? 'debug-error' : 'faint'}>
            {state.error ? (
              <>
                <TriangleAlert size={13} /> {state.error}
              </>
            ) : (
              t('debugger.ended')
            )}
          </span>
        ) : (
          <span className="faint">{t('debugger.ready')}</span>
        )}
      </div>
      <div className="debug-main">
        <div className="debug-source mono" ref={sourceRef}>
          {lines === 'error' ? (
            <p className="faint debug-note">{t('debugger.noSource')}</p>
          ) : !lines ? (
            <Spinner size={14} />
          ) : (
            lines.map((text, i) => {
              const n = i + 1;
              return (
                <div
                  key={n}
                  className={`debug-line${current?.line === n ? ' current' : ''}${hasBreakpoint(n) ? ' breakpoint' : ''}`}
                >
                  <button
                    type="button"
                    className="debug-gutter"
                    disabled={!shownUnit}
                    title={
                      shownUnit ? t('debugger.toggleBreakpoint') : t('debugger.blockNoBreakpoint')
                    }
                    onClick={() => toggle(n)}
                  >
                    <span className="debug-dot" />
                    {n}
                  </button>
                  <span className="debug-text">{text || ' '}</span>
                </div>
              );
            })
          )}
        </div>
        <div className="debug-side">
          <section>
            <div className="designer-section-title">{t('debugger.blockTitle')}</div>
            <textarea
              className="textarea mono debug-block"
              rows={6}
              spellCheck={false}
              disabled={running}
              value={block}
              onChange={(e) => patch({ block: e.target.value })}
            />
          </section>
          {running && (
            <section>
              <div className="designer-section-title">{t('debugger.stack')}</div>
              <ul className="debug-stack">
                {state.frames.map((f, i) => (
                  <li key={i}>
                    <button
                      type="button"
                      className={`debug-frame${i === frame ? ' active' : ''}`}
                      onClick={() => setFrame(i)}
                    >
                      {f.unit ? unitLabel(f.unit) : t('debugger.block')}
                      <span className="faint"> : {f.line}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {running && (
            <section>
              <div className="designer-section-title">{t('debugger.variables')}</div>
              {visibleValues.length === 0 ? (
                <p className="faint debug-note">{t('debugger.noVariables')}</p>
              ) : (
                <table className="debug-values">
                  <tbody>
                    {visibleValues.map((v) => (
                      <tr key={v.name} className={v.status}>
                        <th className="mono">{v.name}</th>
                        <td
                          className="mono"
                          title={
                            v.status !== 'ok' && v.status !== 'null'
                              ? t('debugger.valueStatus', { status: v.status })
                              : undefined
                          }
                        >
                          {v.status === 'ok'
                            ? v.value
                            : v.status === 'null'
                              ? 'NULL'
                              : v.status === 'no-debug-info'
                                ? t('debugger.noDebugInfo')
                                : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )}
          {state?.terminated && !!state.output?.length && (
            <section>
              <div className="designer-section-title">{t('debugger.output')}</div>
              <pre className="debug-output">{state.output.join('\n')}</pre>
            </section>
          )}
          <p className="faint debug-note">{t('debugger.note', { object: object.name })}</p>
        </div>
      </div>
    </div>
  );
}

const NO_BREAKPOINTS: DebugBreakpoint[] = [];
const REASONS = new Set([
  'starting',
  'breakpoint',
  'line',
  'enter',
  'return',
  'exception',
  'handler',
  'finish',
]);

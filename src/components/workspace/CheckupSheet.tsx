import { AnimatePresence, motion } from 'motion/react';
import {
  BellRing,
  BookOpenCheck,
  ChevronRight,
  CircleCheck,
  CircleSlash,
  CircleX,
  ClipboardCopy,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  HeartPulse,
  History,
  RefreshCw,
  Sparkles,
  Square,
  Trash2,
  TriangleAlert,
  Wrench,
  Stethoscope,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useLocale, useT } from '../../i18n';
import {
  CHECKUP_CATEGORIES,
  findingKey,
  summarize,
  withoutIgnored,
  type CheckId,
  type CheckResult,
  type Finding,
} from '../../lib/checkup/model';
import { applicable, canApply } from '../../lib/checkup/fixes';
import {
  baselineOf,
  compareWithSnapshot,
  findingMarks,
  readSnapshot,
  type CheckupDiff,
  type FindingMark,
} from '../../lib/checkup/history';
import {
  findingParts,
  findingText,
  sinceText,
  summaryText,
  unavailableText,
} from '../../lib/checkup/report';
import { PROVIDER_DIALECTS } from '../../lib/sql/dialect';
import { openDiagnosis } from '../../lib/diagnosisActions';
import { diagnosisSupported } from '../../lib/diagnosis/tools';
import type { SavedCheckupSnapshot } from '../../lib/types';
import {
  applyFixes,
  cancelCheckup,
  checkupKey,
  chooseBaseline,
  copyCheckupReport,
  deleteCheckupSnapshot,
  explainFinding,
  exportCheckupReport,
  ignoreFinding,
  openFixScript,
  openRemediationRunbook,
  restoreFinding,
  runCheckup,
  summarizeCheckup,
} from '../../lib/checkupActions';
import { useAiEnabled } from '../../store/assist';
import { ignoredOf, useCheckup, useCheckupIgnored, type IgnoredFinding } from '../../store/checkup';
import { useConnections } from '../../store/connections';
import { useSessions } from '../../store/sessions';
import { tabById } from '../../store/tabs';
import {
  CHECKUP_INTERVALS,
  CHECKUP_TIMEOUT,
  checkupWatchOf,
  clampInterval,
  everyText,
  type Watch,
} from '../../lib/watches';
import { useWatches } from '../../store/watches';
import { Select } from '../Select';
import { Spinner } from '../ui';
import { WatchDialog } from './WatchDialog';

/**
 * Bilan de santé d'un schéma (#110) dans une feuille de l'onglet : contrôles groupés par
 * catégorie, constats avec leur correction proposée (ouverte dans une feuille, jamais
 * exécutée), constats ignorés par connexion avec leur motif, rapport Markdown. Lu à
 * l'affichage, relu par « Relancer ».
 */
export function CheckupSheet({
  tabId,
  sheetId,
  schema,
}: {
  tabId: string;
  sheetId: string;
  schema: string;
}) {
  const t = useT();
  const locale = useLocale();
  const key = checkupKey(tabId, sheetId);
  const sessionId = useSessions((s) => s.byTab[tabId]?.info?.sessionId);
  const provider = useSessions((s) => s.byTab[tabId]?.info?.provider);
  // Réglage de la connexion, relu quand la liste des connexions change.
  const diagnosticsPack = useConnections(
    (s) => !!s.list.find((c) => c.id === tabById(tabId)?.connectionId)?.diagnosticsPack,
  );
  const run = useCheckup((s) => s.runs[key]);
  const connectionId = tabById(tabId)?.connectionId;
  // Astuce React : le sélecteur rend un objet stable (`ignoredOf`) tant que la liste de cette
  // connexion ne change pas ; ignorer un constat ailleurs ne redessine pas cette feuille.
  const ignored = useCheckupIgnored((s) => ignoredOf(s, connectionId));
  const [showIgnored, setShowIgnored] = useState(false);

  // Premier affichage (ou session tout juste ouverte) : bilan lancé une fois.
  const started = !!run;
  useEffect(() => {
    if (sessionId && !started) void runCheckup(tabId, sheetId, schema);
  }, [sessionId, started, tabId, sheetId, schema]);
  // Feuille fermée : lecture arrêtée et résultats oubliés.
  useEffect(() => {
    return () => {
      void cancelCheckup(tabId, sheetId);
      useCheckup.getState().forget(checkupKey(tabId, sheetId));
    };
  }, [tabId, sheetId]);

  const isIgnored = (f: Finding) => findingKey(f) in ignored;
  const results = run?.results;
  const summary = useMemo(
    () => (results ? summarize(results, (f) => findingKey(f) in ignored) : null),
    [results, ignored],
  );
  const ignoredFindings = (results ?? []).flatMap((r) => withoutIgnored(r, isIgnored).ignored);
  const reading = run?.phase === 'reading';
  const pending = run?.pending ?? [];
  const fixingKeys = run?.fixing;
  const fixing = useMemo(() => new Set(fixingKeys), [fixingKeys]);
  // Corrections possibles une fois le bilan lu, une session ouverte.
  const canFix = !reading && !!sessionId;
  // Aides IA (désactivables dans les réglages ou par la règle du poste) : expliquer, résumer.
  const ai = useAiEnabled();
  const anyFinding =
    !!summary && summary.counts.critical + summary.counts.warning + summary.counts.info > 0;

  // Depuis la dernière fois : comparaison avec un bilan précédent du schéma (le plus récent,
  // ou celui choisi), une fois le bilan lu.
  const base = baselineOf(run?.history, run?.baseline);
  const done = run?.phase === 'done';
  const diff = useMemo(
    () =>
      done && base && results && provider
        ? compareWithSnapshot(
            base,
            results,
            PROVIDER_DIALECTS[provider],
            (f) => findingKey(f) in ignored,
          )
        : null,
    [done, base, results, provider, ignored],
  );
  const marks = useMemo(() => (diff ? findingMarks(diff) : undefined), [diff]);
  const baseDate = base ? dateText(locale, base.at) : '';
  const [showResolved, setShowResolved] = useState(false);

  // Bilan surveillé : relancé à intervalle régulier (panneau « Surveillance »).
  const watch = useWatches((s) =>
    connectionId ? checkupWatchOf(s.watches, connectionId, schema) : undefined,
  );
  const [editingWatch, setEditingWatch] = useState<Watch | null>(null);
  const editWatch = () => {
    if (!connectionId) return;
    setEditingWatch(
      watch ?? {
        id: crypto.randomUUID(),
        name: t('watches.checkup.name', { schema }),
        connectionId,
        sql: '',
        interval: CHECKUP_INTERVALS[3],
        condition: { kind: 'checkup', schema, severity: 'warning' },
        timeout: CHECKUP_TIMEOUT,
        enabled: true,
        createdAt: Date.now(),
      },
    );
  };

  return (
    <div className="designer-sheet checkup-sheet">
      <div className="designer-sheet-title">
        <HeartPulse size={16} />
        <span className="ellipsis">{t('checkup.title', { schema })}</span>
      </div>
      <div className="designer-sheet-body">
        <div className="checkup-head">
          {summary && !reading && (
            <>
              <SummaryBadges summary={summary} />
              <span className="faint">
                {t('checkup.passedCount', { passed: summary.passed, total: summary.total })}
              </span>
              {summary.unavailable > 0 && (
                <span className="faint">
                  {t('checkup.unavailableCount', { count: summary.unavailable })}
                </span>
              )}
            </>
          )}
          {reading && run.step && (
            <span className="faint checkup-step">
              <Spinner size={12} />
              {t('checkup.reading', { step: t(`compare.steps.${run.step}`).toLowerCase() })}
            </span>
          )}
          {run?.at !== undefined && run.phase === 'done' && (
            <span className="faint">
              {t('checkup.at', {
                time: new Date(run.at).toLocaleTimeString(locale, {
                  hour: '2-digit',
                  minute: '2-digit',
                }),
                elapsed: ((run.elapsed ?? 0) / 1000).toLocaleString(locale, {
                  maximumFractionDigits: 1,
                }),
              })}
            </span>
          )}
          <span className="grow" />
          {connectionId && (
            <button
              type="button"
              className={`btn small${watch?.enabled ? ' checkup-watched' : ''}`}
              title={
                watch
                  ? t('watches.checkup.watchedHint', {
                      interval: everyText(t, clampInterval(watch.interval)),
                    })
                  : t('watches.checkup.watchHint')
              }
              onClick={editWatch}
            >
              <BellRing size={13} />{' '}
              {t(watch?.enabled ? 'watches.checkup.watched' : 'watches.checkup.watch')}
            </button>
          )}
          {ai && (
            <button
              type="button"
              className="btn small"
              disabled={reading || !anyFinding}
              title={t('checkup.ai.summaryHint')}
              onClick={() => summarizeCheckup(tabId, sheetId, schema)}
            >
              <Sparkles size={13} /> {t('checkup.ai.summary')}
            </button>
          )}
          {ai && provider && diagnosisSupported(provider) && (
            <button
              type="button"
              className="btn small"
              title={t('diagnosis.checkupHint')}
              onClick={() => openDiagnosis(tabId, schema)}
            >
              <Stethoscope size={13} /> {t('diagnosis.checkupButton')}
            </button>
          )}
          <button
            type="button"
            className="btn small"
            disabled={reading || !anyFinding}
            title={t('checkup.runbook.hint')}
            onClick={() => openRemediationRunbook(tabId, sheetId, schema)}
          >
            <BookOpenCheck size={13} /> {t('checkup.runbook.button')}
          </button>
          <button
            type="button"
            className="icon-btn"
            disabled={!results || reading}
            title={t('checkup.copy')}
            aria-label={t('checkup.copy')}
            onClick={() => void copyCheckupReport(tabId, sheetId, schema)}
          >
            <ClipboardCopy size={14} />
          </button>
          <button
            type="button"
            className="icon-btn"
            disabled={!results || reading}
            title={t('checkup.export')}
            aria-label={t('checkup.export')}
            onClick={() => void exportCheckupReport(tabId, sheetId, schema)}
          >
            <Download size={14} />
          </button>
          {reading ? (
            <button
              type="button"
              className="btn small"
              onClick={() => void cancelCheckup(tabId, sheetId)}
            >
              <Square size={13} /> {t('checkup.cancel')}
            </button>
          ) : (
            <button
              type="button"
              className="btn small"
              disabled={!sessionId}
              onClick={() => void runCheckup(tabId, sheetId, schema)}
            >
              <RefreshCw size={13} /> {t('checkup.rerun')}
            </button>
          )}
        </div>
        <p className="faint checkup-hint">
          {t('checkup.hint')}
          {provider === 'oracle' && (
            <> {t(diagnosticsPack ? 'checkup.oraclePack' : 'checkup.oracleNoPack')}</>
          )}
          {ai && <> {t('checkup.ai.note')}</>}
        </p>
        <AnimatePresence initial={false}>
          {diff && base && run?.history && (
            <motion.div
              key="since"
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
            >
              <SinceBar
                diff={diff}
                base={base}
                history={run.history}
                onChoose={(id) => chooseBaseline(tabId, sheetId, id)}
                onDelete={(id) => void deleteCheckupSnapshot(tabId, sheetId, id)}
              />
            </motion.div>
          )}
        </AnimatePresence>

        {editingWatch && (
          <WatchDialog watch={editingWatch} isNew={!watch} onClose={() => setEditingWatch(null)} />
        )}
        {!run && (
          <div className="blob-state faint">
            <Spinner size={16} /> {t('checkup.waiting')}
          </div>
        )}
        {run?.phase === 'cancelled' && (
          <div className="blob-state faint">{t('checkup.cancelled')}</div>
        )}

        {results && (
          <>
            {run.phase === 'done' &&
              summary &&
              !summary.counts.critical &&
              !summary.counts.warning &&
              !summary.counts.info && (
                <div className="checkup-clear">
                  <CircleCheck size={18} />
                  <span>{t('checkup.allPassed', { schema })}</span>
                </div>
              )}
            {CHECKUP_CATEGORIES.map((category) => {
              const list = results.filter((r) => r.category === category);
              const waiting = pending.filter((p) => p.category === category);
              if (!list.length && !waiting.length) return null;
              return (
                <section key={category} className="checkup-category">
                  <h3>{t(`checkup.categories.${category}`)}</h3>
                  {list.map((r) => (
                    <CheckCard
                      key={r.id}
                      tabId={tabId}
                      result={r}
                      isIgnored={isIgnored}
                      fixing={fixing}
                      marks={marks}
                      baseDate={baseDate}
                      onExplain={
                        ai ? (f) => explainFinding(tabId, sheetId, f, r.category) : undefined
                      }
                      onFix={
                        canFix
                          ? (title, findings) =>
                              void applyFixes(tabId, sheetId, schema, title, findings)
                          : undefined
                      }
                    />
                  ))}
                  {waiting.map((p) => (
                    <PendingCard key={p.id} id={p.id} />
                  ))}
                </section>
              );
            })}
            {diff && diff.resolved.length > 0 && (
              <section className="checkup-category checkup-resolved">
                <button
                  type="button"
                  className="checkup-toggle"
                  aria-expanded={showResolved}
                  onClick={() => setShowResolved((v) => !v)}
                >
                  <ChevronRight size={14} className={showResolved ? 'rotated' : ''} />
                  <CircleCheck size={14} />
                  {t('checkup.since.resolvedCount', {
                    count: diff.resolved.length,
                    date: baseDate,
                  })}
                </button>
                {showResolved && (
                  <ul className="checkup-findings">
                    {diff.resolved.map(({ finding }) => (
                      <li key={findingKey(finding)} className="checkup-finding resolved">
                        <CircleCheck size={13} className="checkup-resolved-icon" />
                        <span className="faint">
                          {t(`checkup.checks.${finding.check}.title`)} —
                        </span>
                        <FindingText finding={finding} />
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
            {ignoredFindings.length > 0 && (
              <section className="checkup-category checkup-ignored">
                <button
                  type="button"
                  className="checkup-toggle"
                  aria-expanded={showIgnored}
                  onClick={() => setShowIgnored((v) => !v)}
                >
                  <ChevronRight size={14} className={showIgnored ? 'rotated' : ''} />
                  <EyeOff size={14} />
                  {t('checkup.ignored.count', { count: ignoredFindings.length })}
                </button>
                {showIgnored && (
                  <ul className="checkup-findings">
                    {ignoredFindings.map((f) => (
                      <IgnoredRow
                        key={findingKey(f)}
                        tabId={tabId}
                        finding={f}
                        info={ignored[findingKey(f)]}
                      />
                    ))}
                  </ul>
                )}
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function SummaryBadges({ summary }: { summary: ReturnType<typeof summarize> }) {
  const t = useT();
  const { counts } = summary;
  if (!counts.critical && !counts.warning && !counts.info)
    return <span className="badge ok">{summaryText(t, summary)}</span>;
  return (
    <>
      {counts.critical > 0 && (
        <span className="badge error">
          {t('checkup.counts.critical', { count: counts.critical })}
        </span>
      )}
      {counts.warning > 0 && (
        <span className="badge warn">{t('checkup.counts.warning', { count: counts.warning })}</span>
      )}
      {counts.info > 0 && (
        <span className="badge info">{t('checkup.counts.info', { count: counts.info })}</span>
      )}
    </>
  );
}

/** Texte d'un constat, les noms d'objets en police à chasse fixe. */
function FindingText({ finding }: { finding: Finding }) {
  const t = useT();
  return (
    <span className="checkup-text">
      {findingParts(t, finding).map((p, i) =>
        'value' in p ? <code key={i}>{p.value}</code> : <span key={i}>{p.text}</span>,
      )}
    </span>
  );
}

/**
 * Un contrôle : état, pourquoi il compte, constats (déplié s'il en a). `onFix` : corrections
 * sûres appliquées (absent pendant la lecture) ; `fixing` : constats en cours de correction.
 */
function CheckCard({
  tabId,
  result,
  isIgnored,
  fixing,
  marks,
  baseDate,
  onExplain,
  onFix,
}: {
  tabId: string;
  result: CheckResult;
  isIgnored: (f: Finding) => boolean;
  fixing: ReadonlySet<string>;
  /** Constats nouveaux, aggravés… depuis le bilan précédent (`findingKey`), et sa date. */
  marks?: Map<string, FindingMark>;
  baseDate: string;
  /** Explication par l'IA (absent quand les aides IA sont coupées). */
  onExplain?: (finding: Finding) => void;
  onFix?: (title: string, findings: Finding[]) => void;
}) {
  const t = useT();
  const kept = withoutIgnored(result, isIgnored).kept;
  const [open, setOpen] = useState(kept.length > 0);
  const title = t(`checkup.checks.${result.id}.title`);
  const scripts = kept.filter((f) => f.script).length;
  const fixable = applicable(kept).filter((f) => !fixing.has(findingKey(f)));
  const status =
    result.status === 'failed' || result.status === 'unavailable'
      ? result.status
      : kept.some((f) => f.severity === 'critical')
        ? 'critical'
        : kept.some((f) => f.severity === 'warning')
          ? 'warn'
          : kept.length
            ? 'info'
            : 'ok';

  return (
    <div className={`checkup-check status-${status}`}>
      <div className="checkup-check-head">
        <button
          type="button"
          className="checkup-toggle"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          <ChevronRight size={14} className={open ? 'rotated' : ''} />
          {status === 'ok' ? (
            <CircleCheck size={15} className="checkup-status" />
          ) : status === 'failed' ? (
            <CircleX size={15} className="checkup-status" />
          ) : status === 'unavailable' ? (
            <CircleSlash size={15} className="checkup-status" />
          ) : (
            <TriangleAlert size={15} className="checkup-status" />
          )}
          <span className="checkup-check-title">{title}</span>
          {kept.length > 0 && <span className="badge">{kept.length}</span>}
          {status === 'unavailable' && <span className="faint">{t('checkup.notChecked')}</span>}
        </button>
        <span className="grow" />
        {fixable.length > 1 && (
          <button
            type="button"
            className="btn small"
            disabled={!onFix}
            title={t('checkup.fix.tooltip')}
            onClick={() => onFix?.(title, fixable)}
          >
            <Wrench size={13} /> {t('checkup.fix.all', { count: fixable.length })}
          </button>
        )}
        {scripts > 1 && (
          <button
            type="button"
            className="btn small"
            onClick={() => openFixScript(tabId, title, kept)}
          >
            <FileCode2 size={13} /> {t('checkup.openScripts')}
          </button>
        )}
      </div>
      {open && (
        <div className="checkup-check-body">
          <p className="faint">{t(`checkup.checks.${result.id}.why`)}</p>
          {result.status === 'failed' ? (
            <div className="error">
              {t('checkup.failed')} {result.error}
            </div>
          ) : result.status === 'unavailable' ? (
            <div className="checkup-unavailable">{unavailableText(t, result)}</div>
          ) : !kept.length ? (
            <div className="faint">{t('checkup.passed')}</div>
          ) : (
            <ul className="checkup-findings">
              <AnimatePresence initial={false}>
                {kept.map((f) => (
                  <motion.li
                    key={findingKey(f)}
                    layout
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0, height: 0 }}
                    className={`checkup-finding severity-${f.severity}`}
                  >
                    <span className="checkup-dot" title={t(`checkup.severity.${f.severity}`)} />
                    <FindingText finding={f} />
                    <MarkChip mark={marks?.get(findingKey(f))} date={baseDate} />
                    <span className="grow" />
                    {onExplain && (
                      <button
                        type="button"
                        className="btn small ghost"
                        title={t('checkup.ai.explainHint')}
                        onClick={() => onExplain(f)}
                      >
                        <Sparkles size={13} /> {t('checkup.ai.explain')}
                      </button>
                    )}
                    {fixing.has(findingKey(f)) ? (
                      <span className="faint checkup-fixing">
                        <Spinner size={12} /> {t('checkup.fix.running')}
                      </span>
                    ) : (
                      canApply(f) && (
                        <button
                          type="button"
                          className="btn small ghost"
                          disabled={!onFix}
                          title={t('checkup.fix.tooltip')}
                          onClick={() => onFix?.(title, [f])}
                        >
                          <Wrench size={13} /> {t('checkup.fix.button')}
                        </button>
                      )
                    )}
                    {f.script && (
                      <button
                        type="button"
                        className="btn small ghost"
                        onClick={() => openFixScript(tabId, title, [f])}
                      >
                        <FileCode2 size={13} /> {t('checkup.openScript')}
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn small ghost"
                      title={t('checkup.ignoreTitle')}
                      onClick={() => void ignoreFinding(tabId, f)}
                    >
                      <EyeOff size={13} /> {t('checkup.ignore')}
                    </button>
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** Contrôle en cours (les résultats arrivent à mesure). */
function PendingCard({ id }: { id: CheckId }) {
  const t = useT();
  return (
    <div className="checkup-check status-pending">
      <div className="checkup-check-head">
        <span className="checkup-toggle">
          <Spinner size={14} />
          <span className="checkup-check-title">{t(`checkup.checks.${id}.title`)}</span>
        </span>
      </div>
    </div>
  );
}

function IgnoredRow({
  tabId,
  finding,
  info,
}: {
  tabId: string;
  finding: Finding;
  info: IgnoredFinding | undefined;
}) {
  const t = useT();
  return (
    <li className="checkup-finding ignored">
      <span className="checkup-dot" />
      <span>
        <FindingText finding={finding} />
        {info?.reason && <span className="faint"> — {info.reason}</span>}
      </span>
      <span className="grow" />
      <button
        type="button"
        className="btn small ghost"
        onClick={() => restoreFinding(tabId, finding)}
      >
        <Eye size={13} /> {t('checkup.restore')}
      </button>
    </li>
  );
}

/** Date d'un bilan (« 12 déc. 2026, 14:03 »). */
const dateText = (locale: string, at: number) =>
  new Date(at).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });

/**
 * « Depuis le bilan du … » : ce qui a changé, le bilan précédent choisi (les plus récents
 * d'abord, chacun avec son résumé) et de quoi l'oublier.
 */
function SinceBar({
  diff,
  base,
  history,
  onChoose,
  onDelete,
}: {
  diff: CheckupDiff;
  base: SavedCheckupSnapshot;
  history: SavedCheckupSnapshot[];
  onChoose: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  const t = useT();
  const locale = useLocale();
  // Astuce React : les résumés des bilans précédents (jusqu'à 30) ne sont recalculés que
  // lorsque l'historique change, pas à chaque constat ignoré ou corrigé.
  const options = useMemo(
    () =>
      history.map((s) => ({
        value: s.id,
        label: dateText(locale, s.at),
        hint: t('checkup.since.findings', { count: findingCount(readSnapshot(s)) }),
      })),
    [history, locale, t],
  );
  const counts = [
    ['added', diff.added.length, 'warn'],
    ['resolved', diff.resolved.length, 'ok'],
    ['worse', diff.worse.length, 'error'],
    ['better', diff.better.length, 'info'],
  ] as const;
  return (
    <div className="checkup-since">
      <History size={14} className="checkup-since-icon" />
      <span>{t('checkup.since.compare')}</span>
      <Select
        value={base.id}
        options={options}
        onChange={onChoose}
        className="checkup-since-select"
        title={t('checkup.since.compareWith')}
        aria-label={t('checkup.since.compareWith')}
      />
      {!diff.compared || counts.every(([, n]) => !n) ? (
        <span className="faint">{sinceText(t, diff)}</span>
      ) : (
        counts
          .filter(([, n]) => n > 0)
          .map(([k, n, tone]) => (
            <span key={k} className={`badge ${tone}`}>
              {t(`checkup.since.${k}`, { count: n })}
            </span>
          ))
      )}
      <span className="grow" />
      <button
        type="button"
        className="icon-btn"
        title={t('checkup.since.deleteHint')}
        aria-label={t('checkup.since.delete')}
        onClick={() => onDelete(base.id)}
      >
        <Trash2 size={13} />
      </button>
    </div>
  );
}

/** Marque d'un constat depuis le bilan précédent : nouveau, aggravé, amélioré, évolué. */
function MarkChip({ mark, date }: { mark: FindingMark | undefined; date: string }) {
  const t = useT();
  if (!mark) return null;
  const tone = { added: 'warn', worse: 'error', better: 'ok', changed: '' }[mark.kind];
  const title =
    mark.kind === 'added'
      ? t('checkup.since.addedHint', { date })
      : t('checkup.since.before', { date, text: findingText(t, mark.before) });
  return (
    <span className={`badge checkup-mark ${tone}`} title={title}>
      {t(`checkup.since.marks.${mark.kind}`)}
    </span>
  );
}

/** Constats d'un bilan enregistré, ignorés compris (résumé d'une option de la liste). */
const findingCount = (results: { findings: Finding[] }[]) =>
  results.reduce((n, r) => n + r.findings.length, 0);

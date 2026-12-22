import { AnimatePresence, motion } from 'motion/react';
import {
  CircleCheck,
  Database,
  EyeOff,
  FileCode2,
  KeyRound,
  Link2,
  Search,
  ShieldCheck,
  Sparkles,
  Square,
  TriangleAlert,
  Waypoints,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { isEngineError } from '../../i18n/errors';
import { backend } from '../../lib/backend';
import { isProduction } from '../../lib/safeguards';
import {
  columnId,
  fakePlans,
  insertOrder,
  METHOD_EXAMPLES,
  type FakeChoices,
  type FakePlan,
  type ScopeTable,
} from '../../lib/subset';
import {
  analyzeSubset,
  closeSubsetSource,
  forgetSubset,
  loadSubsetSource,
  subsetFileName,
  writeSubset,
  type SubsetAnalysis,
  type SubsetJob,
  type SubsetOrigin,
  type SubsetOutcome,
  type SubsetSource,
  type SubsetTarget,
} from '../../lib/subsetActions';
import { openCopySession, type CopySession } from '../../lib/tableCopyActions';
import type { FakeMethod } from '../../lib/types';
import { connectionById } from '../../store/connections';
import { errorText, notify } from '../../store/toasts';
import { ObjectIcon } from '../objectIcons';
import { Select, type SelectItem } from '../Select';
import { Modal, Segmented, Spinner } from '../ui';
import { ask, targetConnection, useTargetConnections } from './copyTarget';

/** Lignes liées gardées au plus par table ; `none` : toutes. */
const LIMITS = ['100', '1000', '10000', '100000', 'none'] as const;
type Limit = (typeof LIMITS)[number];

/** Lignes de départ au plus : c'est un extrait, pas une copie. */
const MAX_START = 100_000;

const KEEP = 'keep';

const cancelled = (error: unknown) => isEngineError(error) && error.code === 'cancelled';

/**
 * « Extraire des lignes liées… » : d'où partir, ce que les clés étrangères ramènent, ce que
 * deviennent les colonnes sensibles, puis un script SQL ou une autre connexion. Ouverte depuis
 * une table ou des lignes choisies dans une grille.
 */
export function SubsetDialog({
  tabId,
  origin,
  onClose,
}: {
  tabId: string;
  origin: SubsetOrigin;
  onClose: () => void;
}) {
  const t = useT();
  const [source, setSource] = useState<SubsetSource | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const [where, setWhere] = useState(origin.where ?? '');
  const [rows, setRows] = useState(String(origin.rows ?? 10));
  const [linked, setLinked] = useState(true);
  const [limit, setLimit] = useState<Limit>('1000');
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());

  const [analysis, setAnalysis] = useState<(SubsetAnalysis & { key: string }) | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [choices, setChoices] = useState<FakeChoices>({});
  /** Travail en cours, et ses lignes déjà traitées. */
  const [busy, setBusy] = useState<{ kind: 'analyze' | 'write'; rows: number } | null>(null);
  const job = useRef<SubsetJob<unknown> | null>(null);
  const [outcome, setOutcome] = useState<(SubsetOutcome & { target: string | null }) | null>(null);

  const [kind, setKind] = useState<'file' | 'connection'>('file');
  const [create, setCreate] = useState(false);
  const [qualified, setQualified] = useState(false);
  const [targetId, setTargetId] = useState('');
  const [session, setSession] = useState<CopySession | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [schema, setSchema] = useState('');
  const [skipExisting, setSkipExisting] = useState(true);
  const connectionOptions = useTargetConnections();
  const target = targetId ? connectionById(targetId) : undefined;

  const count = Math.min(MAX_START, Math.max(1, Math.trunc(Number(rows)) || 1));
  const key = JSON.stringify([where.trim(), count, linked, limit, [...excluded].sort()]);
  const stale = !!analysis && analysis.key !== key;

  // Structure lue à l'ouverture, avec sa session ; fermées avec la fenêtre.
  useEffect(() => {
    let closed = false;
    let opened: SubsetSource | undefined;
    loadSubsetSource(tabId, origin).then(
      (loaded) => {
        if (closed) return closeSubsetSource(loaded);
        opened = loaded;
        setSource(loaded);
      },
      (error) => {
        if (!closed) setFailure(errorText(error));
      },
    );
    return () => {
      closed = true;
      const last = opened;
      if (!last) return;
      // Fenêtre fermée pendant un travail : il est arrêté d'abord.
      const running = job.current;
      running?.cancel();
      void (running?.done ?? Promise.resolve())
        .catch(() => undefined)
        .then(() => closeSubsetSource(last));
    };
  }, [tabId, origin]);

  // Astuce React : le nettoyage d'un effet reçoit la valeur du rendu qui l'a créé ; ici, le
  // sous-ensemble remplacé est oublié par le moteur dès que le suivant arrive.
  const found = analysis?.found;
  useEffect(() => {
    if (found) return () => forgetSubset(found);
  }, [found]);

  const analyze = useCallback(
    async (from: SubsetSource, without: ReadonlySet<string>) => {
      setOutcome(null);
      setFailure(null);
      setBusy({ kind: 'analyze', rows: 0 });
      const launched = analyzeSubset(
        from,
        {
          where,
          rows: count,
          linked,
          maxRows: limit === 'none' ? null : Number(limit),
          excluded: without,
        },
        (n) => setBusy({ kind: 'analyze', rows: n }),
      );
      job.current = launched;
      try {
        const result = await launched.done;
        setAnalysis({
          ...result,
          key: JSON.stringify([where.trim(), count, linked, limit, [...without].sort()]),
        });
        // Montrée d'abord : une table où il y a des valeurs à remplacer.
        const proposed = fakePlans(from.provider, result.scope, {}, result.found.detected);
        const first =
          result.scope.tables.find(
            (table, i) =>
              result.found.rows[i] > 0 && proposed.get(table.id)!.some((plan) => plan.method),
          ) ?? result.scope.tables[0];
        setSelected((id) =>
          id && result.scope.tables.some((table) => table.id === id) ? id : (first?.id ?? null),
        );
        // Plusieurs schémas : sans eux, deux tables pourraient se confondre.
        if (new Set(result.scope.tables.map((table) => table.schema)).size > 1) setQualified(true);
      } catch (error) {
        if (!cancelled(error)) setFailure(errorText(error));
      } finally {
        job.current = null;
        setBusy(null);
      }
    },
    [where, count, linked, limit],
  );

  // Lignes choisies dans une grille : rien à préciser, la recherche part seule.
  const started = useRef(false);
  useEffect(() => {
    if (!source || !origin.where || started.current) return;
    started.current = true;
    void analyze(source, excluded);
  }, [source, origin, analyze, excluded]);

  // Session sur la connexion cible, fermée quand on en change ou avec la fenêtre.
  useEffect(() => {
    if (!targetId) return;
    let left = false;
    let opened: CopySession | undefined;
    const close = (s: CopySession) => void backend.closeSession(s.sessionId).catch(() => undefined);
    openCopySession(targetId).then(
      (s) => {
        if (left) return close(s);
        opened = s;
        setSession(s);
        setSchema(s.defaultSchema || s.schemas[0] || '');
        setConnecting(false);
      },
      (error) => {
        if (left) return;
        setConnecting(false);
        setTargetId('');
        notify.error(
          t('copy.connectFailed', { name: connectionById(targetId)?.name ?? '' }),
          error,
        );
      },
    );
    return () => {
      left = true;
      const last = opened;
      if (!last) return;
      const running = job.current;
      running?.cancel();
      void (running?.done ?? Promise.resolve()).catch(() => undefined).then(() => close(last));
    };
  }, [targetId, t]);

  const chooseTarget = async (id: string) => {
    try {
      const next = await targetConnection(id);
      if (next === targetId) return;
      setSession(null);
      setConnecting(true);
      setOutcome(null);
      setTargetId(next);
    } catch (error) {
      notify.error(t('dataFiles.connectionFailed'), error);
    }
  };

  const plans = useMemo(
    () =>
      source && analysis
        ? fakePlans(source.provider, analysis.scope, choices, analysis.found.detected)
        : null,
    [source, analysis, choices],
  );
  const order = useMemo(() => (analysis ? insertOrder(analysis.scope) : null), [analysis]);
  const rowsOf = (table: ScopeTable) =>
    analysis ? analysis.found.rows[analysis.scope.tables.indexOf(table)] : 0;
  const total = analysis?.found.rows.reduce((a, b) => a + b, 0) ?? 0;
  const filled = analysis?.found.rows.filter((n) => n > 0).length ?? 0;
  const several = new Set(analysis?.scope.tables.map((table) => table.schema)).size > 1;
  const totals = t('subset.total', {
    rows: t('common.rows', { count: total }),
    tables: t('subset.tables', { count: filled }),
  });

  /** Table liée retirée ou remise : la recherche est refaite aussitôt. */
  const include = (id: string, on: boolean) => {
    const next = new Set(excluded);
    if (on) next.delete(id);
    else next.add(id);
    setExcluded(next);
    if (source) void analyze(source, next);
  };

  const ready =
    !!source &&
    !!analysis &&
    !stale &&
    !busy &&
    total > 0 &&
    (kind === 'file' || (!!session && !!schema));

  const run = async () => {
    if (!ready || !source || !analysis) return;
    let to: SubsetTarget;
    if (kind === 'file') {
      const path = await backend.pickSavePath(t('subset.pickTitle'), subsetFileName(origin), 'sql');
      if (!path) return;
      to = { kind, path, create, qualified: qualified || several };
    } else {
      if (target && isProduction(target)) {
        const ok = await ask({
          title: t('subset.productionTitle'),
          message: t('subset.productionMessage', {
            name: target.name,
            rows: t('common.rows', { count: total }),
          }),
          confirm: t('subset.run'),
          danger: true,
        });
        if (!ok) return;
      }
      to = { kind, connectionId: targetId, session: session!, schema };
    }
    setOutcome(null);
    setFailure(null);
    setBusy({ kind: 'write', rows: 0 });
    const launched = writeSubset(
      source,
      analysis,
      choices,
      to,
      kind === 'connection' && skipExisting,
      (n) => setBusy({ kind: 'write', rows: n }),
    );
    job.current = launched;
    try {
      const result = await launched.done;
      setOutcome({ ...result, target: kind === 'file' ? null : (target?.name ?? '') });
    } catch (error) {
      if (cancelled(error)) notify.flash(t('subset.cancelled'));
      else {
        setFailure(errorText(error));
        notify.error(t('subset.failed'), error);
      }
    } finally {
      job.current = null;
      setBusy(null);
    }
  };

  const current = analysis?.scope.tables.find((table) => table.id === selected);
  const currentPlans = current && plans?.get(current.id);
  const names = (ids: string[]) => ids.map((id) => id.split('.').at(-1)).join(', ');
  const notes = analysis
    ? [
        ...(analysis.scope.keyless.length
          ? [t('subset.keyless', { tables: names(analysis.scope.keyless) })]
          : []),
        ...(analysis.scope.outside.length
          ? [t('subset.outside', { tables: analysis.scope.outside.join(', ') })]
          : []),
        ...(order?.unresolved.length
          ? [
              t('subset.unresolved', {
                names: order.unresolved.map((r) => r.relation.name).join(', '),
              }),
            ]
          : []),
      ]
    : [];

  return (
    <Modal
      open
      onClose={onClose}
      title={
        <>
          {t('subset.title')} <span className="faint subset-origin">{origin.object.name}</span>
        </>
      }
      icon={<Waypoints size={18} />}
      width={900}
      className="subset-dialog"
      footer={
        <>
          <span className="muted subset-privacy" title={t('subset.privacy')}>
            <ShieldCheck size={14} /> <span className="ellipsis">{t('subset.privacy')}</span>
          </span>
          <span className="grow" />
          <button type="button" className={`btn${outcome ? ' primary' : ''}`} onClick={onClose}>
            {t(outcome ? 'common.close' : 'common.cancel')}
          </button>
          {busy ? (
            <button type="button" className="btn" onClick={() => job.current?.cancel()}>
              <Square size={12} /> {t('copy.stop')}
            </button>
          ) : (
            <button
              type="button"
              className={`btn${outcome ? '' : ' primary'}`}
              disabled={!ready}
              onClick={() => void run()}
            >
              <Waypoints size={14} /> {t('subset.run')}
            </button>
          )}
        </>
      }
    >
      <form
        className="subset-start"
        onSubmit={(e) => {
          e.preventDefault();
          if (source && !busy) void analyze(source, excluded);
        }}
      >
        <label className="subset-where">
          <span className="field-label">{t('subset.where')}</span>
          <span className="subset-where-field">
            <span className="mono faint">WHERE</span>
            <input
              className="input mono"
              value={where}
              spellCheck={false}
              autoFocus={!origin.where}
              placeholder={t('subset.wherePlaceholder')}
              onChange={(e) => setWhere(e.target.value)}
            />
          </span>
        </label>
        <label className="subset-rows">
          <span className="field-label">{t('subset.rows')}</span>
          <input
            className="input"
            type="number"
            min={1}
            max={MAX_START}
            value={rows}
            onChange={(e) => setRows(e.target.value)}
          />
        </label>
        <button
          type="submit"
          className={`btn${!analysis || stale ? ' primary' : ''}`}
          disabled={!source || !!busy}
        >
          <Search size={14} /> {t(analysis ? 'subset.analyzeAgain' : 'subset.analyze')}
        </button>
        <div className="subset-linked">
          <label className="copy-option" title={t('subset.linkedHint')}>
            <input
              type="checkbox"
              checked={linked}
              disabled={!!busy}
              onChange={(e) => setLinked(e.target.checked)}
            />
            {t('subset.linked')}
          </label>
          <AnimatePresence initial={false}>
            {linked && (
              <motion.span
                className="subset-limit"
                initial={{ opacity: 0, x: -6 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -6 }}
                transition={{ duration: 0.14 }}
              >
                <span className="faint">{t('subset.limit')}</span>
                <Select
                  value={limit}
                  disabled={!!busy}
                  aria-label={t('subset.limit')}
                  options={LIMITS.map((value) => ({
                    value,
                    label:
                      value === 'none'
                        ? t('subset.limits.none')
                        : t('subset.limits.rows', { count: Number(value) }),
                  }))}
                  onChange={setLimit}
                />
              </motion.span>
            )}
          </AnimatePresence>
        </div>
      </form>

      <div className={`subset-found modal-grow${analysis ? '' : ' empty'}${stale ? ' stale' : ''}`}>
        {analysis && plans && total > 0 ? (
          <>
            <div className="subset-tables" role="listbox" aria-label={totals}>
              <div className="subset-total">{totals}</div>
              {analysis.scope.tables.map((table, i) => (
                <TableRow
                  key={table.id}
                  table={table}
                  rows={rowsOf(table)}
                  truncated={analysis.found.truncated.includes(i)}
                  replaced={plans.get(table.id)!.filter((p) => p.method).length}
                  selected={table.id === selected}
                  disabled={!!busy}
                  onSelect={() => setSelected(table.id)}
                  onExclude={() => include(table.id, false)}
                />
              ))}
              {[...excluded].map((id) => (
                <label key={id} className="subset-table off">
                  <input
                    type="checkbox"
                    checked={false}
                    disabled={!!busy}
                    aria-label={t('subset.exclude', { table: names([id]) })}
                    onChange={() => include(id, true)}
                  />
                  <span className="ellipsis">{names([id])}</span>
                </label>
              ))}
            </div>
            <div className="subset-columns">
              {current &&
                currentPlans?.map((plan) => (
                  <ColumnRow
                    key={`${current.id}.${plan.column.name}`}
                    plan={plan}
                    isKey={current.key.includes(plan.column.name)}
                    disabled={!!busy}
                    onChange={(method) =>
                      setChoices((all) => ({
                        ...all,
                        [columnId(current.id, plan.column.name)]: method,
                      }))
                    }
                  />
                ))}
            </div>
          </>
        ) : (
          <div className="subset-intro muted">
            {failure ? null : !source ? (
              <>
                <Spinner size={16} /> {t('subset.loading')}
              </>
            ) : busy ? (
              <>
                <Spinner size={16} /> {t('subset.analyzing', { count: busy.rows })}
              </>
            ) : (
              <>
                <Waypoints size={26} />
                <p>{t(analysis ? 'subset.nothing' : 'subset.intro')}</p>
              </>
            )}
          </div>
        )}
      </div>

      {failure && (
        <p className="subset-note error" role="alert">
          <TriangleAlert size={14} /> {failure}
        </p>
      )}
      {!failure &&
        total > 0 &&
        notes.map((note) => (
          <p key={note} className="subset-note">
            <TriangleAlert size={14} /> {note}
          </p>
        ))}

      <div className="copy-target subset-target">
        <strong>{t('subset.target')}</strong>
        <Segmented
          value={kind}
          options={[
            {
              value: 'file',
              label: (
                <>
                  <FileCode2 size={14} /> {t('subset.targets.file')}
                </>
              ),
            },
            {
              value: 'connection',
              label: (
                <>
                  <Database size={14} /> {t('subset.targets.connection')}
                </>
              ),
            },
          ]}
          onChange={(next) => {
            setKind(next);
            setOutcome(null);
          }}
        />
        {kind === 'file' ? (
          <>
            <label className="copy-option" title={t('subset.createHint')}>
              <input
                type="checkbox"
                checked={create}
                disabled={!!busy}
                onChange={(e) => setCreate(e.target.checked)}
              />
              {t('subset.create')}
            </label>
            <label className="copy-option">
              <input
                type="checkbox"
                checked={qualified || several}
                disabled={!!busy || several}
                onChange={(e) => setQualified(e.target.checked)}
              />
              {t('subset.qualified')}
            </label>
          </>
        ) : (
          <>
            <Select
              className="copy-target-connection"
              value={targetId}
              options={connectionOptions}
              placeholder={t('copy.chooseConnection')}
              aria-label={t('subset.target')}
              disabled={!!busy}
              onChange={(id) => void chooseTarget(id)}
            />
            {connecting && <Spinner size={14} />}
            {session && (
              <>
                <Select
                  className="copy-target-schema"
                  value={schema}
                  options={(session.schemas.includes(schema) || !schema
                    ? session.schemas
                    : [schema, ...session.schemas]
                  ).map((name) => ({ value: name, label: name, icon: <Database size={13} /> }))}
                  aria-label={t('copy.schema')}
                  title={t('copy.schema')}
                  disabled={!!busy}
                  onChange={setSchema}
                />
                {target && isProduction(target) && (
                  <span className="env-badge" title={t('safeguards.environments.production')}>
                    {t('safeguards.badge')}
                  </span>
                )}
                <label className="copy-option" title={t('subset.skipExistingHint')}>
                  <input
                    type="checkbox"
                    checked={skipExisting}
                    disabled={!!busy}
                    onChange={(e) => setSkipExisting(e.target.checked)}
                  />
                  {t('subset.skipExisting')}
                </label>
                <span className="faint">{t('subset.createsMissing')}</span>
              </>
            )}
          </>
        )}
      </div>

      <AnimatePresence initial={false}>
        {(busy && analysis) || outcome ? (
          <motion.div
            className="subset-outcome"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.16 }}
            aria-live="polite"
          >
            {busy ? (
              <>
                <Spinner size={14} />
                {t(busy.kind === 'write' ? 'subset.writing' : 'subset.analyzing', {
                  count: busy.rows,
                })}
              </>
            ) : (
              outcome && <Outcome outcome={outcome} />
            )}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </Modal>
  );
}

/** Une table trouvée : son rôle, ses lignes, ce qui y est remplacé. */
function TableRow({
  table,
  rows,
  truncated,
  replaced,
  selected,
  disabled,
  onSelect,
  onExclude,
}: {
  table: ScopeTable;
  rows: number;
  truncated: boolean;
  replaced: number;
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
  onExclude: () => void;
}) {
  const t = useT();
  return (
    <div
      role="option"
      aria-selected={selected}
      tabIndex={0}
      className={`subset-table${selected ? ' active' : ''}${rows ? '' : ' none'}`}
      title={t(`subset.roles.${table.role}`)}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
        e.preventDefault();
        onSelect();
      }}
    >
      {table.role === 'linked' ? (
        <input
          type="checkbox"
          checked
          disabled={disabled}
          aria-label={t('subset.exclude', { table: table.name })}
          onClick={(e) => e.stopPropagation()}
          onChange={onExclude}
        />
      ) : table.role === 'start' ? (
        <ObjectIcon kind="table" size={14} />
      ) : (
        <Link2 size={14} className="faint" />
      )}
      <span className="ellipsis">{table.name}</span>
      {replaced > 0 && (
        <span className="badge accent" title={t('subset.replaced', { count: replaced })}>
          <EyeOff size={11} /> {replaced}
        </span>
      )}
      <span
        className={`subset-count${truncated ? ' warn' : ''}`}
        title={truncated ? t('subset.truncated') : undefined}
      >
        {rows.toLocaleString()}
        {truncated && '+'}
      </span>
    </div>
  );
}

/** Une colonne, et ce que deviennent ses valeurs. */
function ColumnRow({
  plan,
  isKey,
  disabled,
  onChange,
}: {
  plan: FakePlan;
  isKey: boolean;
  disabled: boolean;
  onChange: (method: FakeMethod | null) => void;
}) {
  const t = useT();
  const { column, method, methods, follows } = plan;
  const options: SelectItem<string>[] = [
    ...(plan.protected ? [] : [{ value: KEEP, label: t('subset.keep') }, '-' as const]),
    ...methods.map((m) => ({
      value: m,
      label: t(`subset.methods.${m}`),
      hint: METHOD_EXAMPLES[m],
    })),
  ];
  return (
    <div className={`subset-column${method ? ' replaced' : ''}`}>
      <span className="subset-column-name">
        {isKey && <KeyRound size={12} className="faint" />}
        <span className="ellipsis" title={column.comment ?? column.name}>
          {column.name}
        </span>
        <span className="faint ellipsis">{column.dataType}</span>
      </span>
      {plan.protected ? (
        <span title={t('subset.protected')}>
          <EyeOff size={13} className="subset-guarded" />
        </span>
      ) : plan.origin === 'detected' || plan.origin === 'suggested' ? (
        <span title={t(`subset.origins.${plan.origin}`)}>
          <Sparkles size={13} className="subset-guess" />
        </span>
      ) : (
        <span />
      )}
      {follows ? (
        <span className="subset-follows faint ellipsis" title={t('subset.followsHint')}>
          <Link2 size={12} />
          {method
            ? t(`subset.methods.${method}`)
            : t('subset.follows', {
                column: `${follows.table.split('.').at(-1)}.${follows.column}`,
              })}
        </span>
      ) : methods.length ? (
        <Select
          value={method ?? KEEP}
          options={options}
          disabled={disabled}
          aria-label={t('subset.method', { column: column.name })}
          onChange={(value) => onChange(value === KEEP ? null : (value as FakeMethod))}
        />
      ) : (
        <span className="subset-follows faint">{t('subset.keep')}</span>
      )}
    </div>
  );
}

/** Bilan d'une extraction, avec ce qui n'a pas pu suivre. */
function Outcome({ outcome }: { outcome: SubsetOutcome & { target: string | null } }) {
  const t = useT();
  const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
  const { written, target } = outcome;
  const skipped = sum(written.skipped);
  return (
    <>
      <CircleCheck size={16} className="health-icon ok" />
      <strong>
        {target === null ? t('subset.doneFile') : t('subset.doneConnection', { name: target })}
      </strong>
      <span className="muted">
        {t('subset.done', {
          rows: t('common.rows', { count: sum(written.rows) }),
          tables: t('subset.tables', { count: outcome.tables.length }),
        })}
        {skipped > 0 && ` · ${t('subset.skipped', { count: skipped })}`}
      </span>
      {written.protected.length > 0 && (
        <span className="copy-row-note">
          {t('subset.forced', { names: written.protected.join(', ') })}
        </span>
      )}
      {outcome.dropped.map(({ table, names }) => (
        <span key={table} className="copy-row-note">
          {t('subset.dropped', { table, names: names.join(', ') })}
        </span>
      ))}
    </>
  );
}

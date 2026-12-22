import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  CircleCheck,
  CircleDashed,
  CircleSlash,
  CircleX,
  Code,
  CopyPlus,
  Database,
  EyeOff,
  Square,
  Table2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useT, type Translate } from '../../i18n';
import { backend, realEngine } from '../../lib/backend';
import { workbenchConnection } from '../../lib/dataFileActions';
import { isWorkbench } from '../../lib/dataFiles';
import { formatDuration } from '../../lib/format';
import { isProduction } from '../../lib/safeguards';
import { PROVIDER_DIALECTS } from '../../lib/sql/dialect';
import { copyRefusal, targetName, type CopyMode, type CopyOptions } from '../../lib/tableCopy';
import {
  openCopySession,
  planCopies,
  runCopies,
  type CopyItem,
  type CopyJob,
  type CopyOrigin,
  type CopySession,
  type CopyState,
} from '../../lib/tableCopyActions';
import type { DbObject, Provider } from '../../lib/types';
import { connectionById, useConnections } from '../../store/connections';
import { sessionOf } from '../../store/sessions';
import { tabById } from '../../store/tabs';
import { errorText, notify } from '../../store/toasts';
import { confirm } from '../../store/ui';
import { connectionItems } from '../connectionItems';
import { SqlPreview } from '../designer/SqlPreview';
import { ObjectIcon, ProviderBadge } from '../objectIcons';
import { Select, type SelectItem } from '../Select';
import { Modal, Spinner } from '../ui';

/** Atelier « Données locales » pas encore créé : proposé quand même comme destination. */
const NEW_WORKBENCH = '__workbench__';

/** Ce que l'utilisateur a changé sur une ligne ; le reste est proposé. */
interface RowChoice {
  checked?: boolean;
  target?: string;
  mode?: 'append' | 'replace';
}

interface CopyRow {
  key: string;
  object?: DbObject;
  label: string;
  checked: boolean;
  target: string;
  mode: CopyMode;
  problem?: 'sameTable' | 'duplicate' | 'empty';
}

const ask = (confirmation: Omit<Parameters<typeof confirm>[0], 'onConfirm' | 'onCancel'>) =>
  new Promise<boolean>((resolve) =>
    confirm({ ...confirmation, onConfirm: () => resolve(true), onCancel: () => resolve(false) }),
  );

/**
 * « Copier vers une autre connexion… » : destination, tables à copier (créées, ou lignes
 * ajoutées à une table existante), puis avancement de chacune. Ouverte depuis une table, un
 * dossier de tables ou un résultat.
 */
export function CopyTablesDialog({
  tabId,
  origin,
  onClose,
}: {
  tabId: string;
  origin: CopyOrigin;
  onClose: () => void;
}) {
  const t = useT();
  const connections = useConnections((s) => s.list);
  const sourceId = tabById(tabId)?.connectionId ?? null;
  const source = sourceId ? connectionById(sourceId) : undefined;
  const from: Provider = source?.provider ?? 'postgres';
  const isResult = origin.kind === 'result';

  const [targetId, setTargetId] = useState('');
  const [session, setSession] = useState<CopySession | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [schema, setSchema] = useState('');
  /** Tables du schéma cible, avec le schéma lu (une liste en retard est ignorée). */
  const [existing, setExisting] = useState<{ schema: string; names: string[] } | null>(null);
  const [version, setVersion] = useState(0);
  const [tables, setTables] = useState<DbObject[] | null>(isResult ? [] : null);
  const [choices, setChoices] = useState<Record<string, RowChoice>>({});
  const [filter, setFilter] = useState('');
  const [options, setOptions] = useState<CopyOptions>({
    keys: true,
    indexes: true,
    foreignKeys: true,
  });
  const [states, setStates] = useState<Record<string, CopyState>>({});
  const [running, setRunning] = useState(false);
  const [script, setScript] = useState<{ key: string; statements: string[] } | null>(null);
  const [showScript, setShowScript] = useState(false);
  const [maskForced, setMaskForced] = useState(false);
  const job = useRef<CopyJob | null>(null);

  const target = targetId ? connectionById(targetId) : undefined;
  const to = session?.provider ?? target?.provider ?? from;

  useEffect(() => {
    void backend.maskingForced().then(setMaskForced, () => undefined);
  }, []);

  // Tables du schéma source, celles choisies d'abord.
  useEffect(() => {
    if (origin.kind !== 'tables') return;
    const sessionId = sessionOf(tabId)?.info?.sessionId;
    const chosen = new Set(origin.selected.map((o) => o.name));
    let cancelled = false;
    (sessionId
      ? backend.objects(sessionId, origin.schema, 'table')
      : Promise.resolve<DbObject[]>([])
    ).then(
      (list) => {
        if (cancelled) return;
        const others = list
          .filter((o) => !chosen.has(o.name))
          .sort((a, b) => a.name.localeCompare(b.name));
        setTables([...origin.selected, ...others]);
      },
      (error) => {
        if (cancelled) return;
        setTables(origin.selected);
        notify.error(t('copy.readFailed'), error);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [origin, tabId, t]);

  // Session sur la connexion cible, fermée quand on en change ou à la fermeture de la fenêtre.
  // Astuce React : la fonction rendue par l'effet s'exécute avant l'effet suivant et au
  // démontage ; c'est l'endroit où défaire ce que l'effet a ouvert.
  useEffect(() => {
    if (!targetId) return;
    let cancelled = false;
    let opened: CopySession | undefined;
    const close = (s: CopySession) => void backend.closeSession(s.sessionId).catch(() => undefined);
    openCopySession(targetId).then(
      (s) => {
        if (cancelled) return close(s);
        opened = s;
        setSession(s);
        setSchema(s.defaultSchema || s.schemas[0] || '');
        setConnecting(false);
      },
      (error) => {
        if (cancelled) return;
        setConnecting(false);
        setTargetId('');
        notify.error(
          t('copy.connectFailed', { name: connectionById(targetId)?.name ?? '' }),
          error,
        );
      },
    );
    return () => {
      cancelled = true;
      const s = opened;
      if (!s) return;
      // Fenêtre fermée pendant la copie : elle est arrêtée (et annulée) d'abord.
      job.current?.cancel();
      void (job.current?.done ?? Promise.resolve()).then(() => close(s));
    };
  }, [targetId, t]);

  const sessionId = session?.sessionId;
  useEffect(() => {
    if (!sessionId || !schema) return;
    let cancelled = false;
    backend.objects(sessionId, schema, 'table').then(
      (list) => !cancelled && setExisting({ schema, names: list.map((o) => o.name) }),
      (error) => {
        if (!cancelled) notify.error(t('copy.connectFailed', { name: schema }), error);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [sessionId, schema, version, t]);

  const known = existing && existing.schema === schema ? existing.names : null;

  const rows = useMemo((): CopyRow[] => {
    const byName = new Map((known ?? []).map((n) => [n.toLowerCase(), n]));
    const selected = new Set(origin.kind === 'tables' ? origin.selected.map((o) => o.name) : []);
    const sameSchema =
      origin.kind === 'tables' && sourceId === targetId && origin.schema === schema;
    const list = origin.kind === 'tables' ? (tables ?? []) : [undefined];
    const built = list.map((object): CopyRow => {
      const name = object?.name ?? (origin.kind === 'result' ? origin.name : '');
      const key = object?.name ?? 'result';
      const choice = choices[key] ?? {};
      const proposed = targetName(from, to, name);
      // Table de même nom, à la casse près : c'est elle qui reçoit les lignes.
      const usual = sameSchema
        ? `${proposed}_copy`
        : (byName.get(proposed.toLowerCase()) ?? proposed);
      const written = choice.target ?? usual;
      const found = byName.get(written.trim().toLowerCase());
      return {
        key,
        object,
        label: name,
        checked: !object || (choice.checked ?? selected.has(name)),
        target: written,
        mode: found === undefined ? 'create' : (choice.mode ?? 'append'),
        problem: !written.trim()
          ? 'empty'
          : sameSchema && written.trim() === name
            ? 'sameTable'
            : undefined,
      };
    });
    const taken = new Set<string>();
    for (const row of built) {
      if (!row.checked) continue;
      const name = row.target.trim().toLowerCase();
      if (taken.has(name)) row.problem ??= 'duplicate';
      taken.add(name);
    }
    return built;
  }, [origin, tables, choices, known, from, to, schema, sourceId, targetId]);

  const chosen = rows.filter((r) => r.checked);
  const items = chosen.map((r): CopyItem => ({
    key: r.key,
    object: r.object,
    // Table existante : son nom exact (casse comprise).
    target:
      known?.find((n) => n.toLowerCase() === r.target.trim().toLowerCase()) ?? r.target.trim(),
    mode: r.mode,
  }));
  const ready = !!session && !!known && items.length > 0 && chosen.every((r) => !r.problem);
  const creates = items.some((i) => i.mode === 'create');
  const shown = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    return needle ? rows.filter((r) => r.label.toLowerCase().includes(needle)) : rows;
  }, [rows, filter]);

  // Connexions rangées par dossiers comme à l'accueil ; celles qui ne peuvent rien recevoir
  // restent visibles, avec leur raison.
  const connectionOptions = useMemo(
    (): SelectItem<string>[] => [
      ...(realEngine && !connections.some(isWorkbench)
        ? [
            {
              value: NEW_WORKBENCH,
              label: t('dataFiles.workbenchName'),
              icon: <ProviderBadge provider="duckdb" size={16} />,
            },
          ]
        : []),
      ...connectionItems(connections, t).map((item) => {
        if (typeof item !== 'object') return item;
        const refusal = copyRefusal(connections.find((c) => c.id === item.value)!);
        return refusal ? { ...item, hint: t(`copy.refusals.${refusal}`), disabled: true } : item;
      }),
    ],
    [connections, t],
  );

  const chooseTarget = async (id: string) => {
    let next = id;
    if (id === NEW_WORKBENCH) {
      try {
        next = (await workbenchConnection()).id;
      } catch (error) {
        notify.error(t('dataFiles.connectionFailed'), error);
        return;
      }
    }
    setSession(null);
    setExisting(null);
    setSchema('');
    setStates({});
    setConnecting(true);
    setTargetId(next);
  };

  const change = (key: string, choice: RowChoice) => {
    setChoices((all) => ({ ...all, [key]: { ...all[key], ...choice } }));
    setStates(({ [key]: _done, ...others }) => others);
  };
  const checkShown = (checked: boolean) =>
    setChoices((all) => ({
      ...all,
      ...Object.fromEntries(shown.map((r) => [r.key, { ...all[r.key], checked }])),
    }));

  // Script de création : préparé à la demande, puis à chaque changement tant qu'il est affiché.
  const scriptKey = JSON.stringify([targetId, schema, items, options]);
  useEffect(() => {
    if (!showScript || !ready || running || !session) return;
    let cancelled = false;
    planCopies(tabId, origin, items, session, schema, options).then(
      (planned) => {
        if (!cancelled)
          setScript({
            key: scriptKey,
            statements: planned.flatMap(({ plan }) => [...plan.prepare, ...plan.finish]),
          });
      },
      (error) => {
        if (cancelled) return;
        setShowScript(false);
        notify.error(t('copy.scriptFailed'), error);
      },
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showScript, ready, running, scriptKey]);

  const run = async () => {
    if (!ready || !session || !target) return;
    const replaced = items.filter((i) => i.mode === 'replace').map((i) => i.target);
    const production = isProduction(target);
    if (production || replaced.length) {
      const ok = await ask({
        title: t(production ? 'copy.productionTitle' : 'copy.replaceTitle'),
        message: [
          ...(production
            ? [t('copy.productionMessage', { name: target.name, count: items.length })]
            : []),
          ...(replaced.length
            ? [t('copy.replaceMessage', { name: target.name, tables: replaced.join(', ') })]
            : []),
        ].join('\n\n'),
        confirm: t('copy.confirm'),
        danger: true,
      });
      if (!ok) return;
    }
    setShowScript(false);
    setStates({});
    setRunning(true);
    const last: Record<string, CopyState> = {};
    const launched = runCopies(
      tabId,
      target.id,
      origin,
      items,
      session,
      schema,
      options,
      (k, s) => {
        last[k] = s;
        setStates((all) => ({ ...all, [k]: s }));
      },
    );
    job.current = launched;
    await launched.done;
    job.current = null;
    setRunning(false);
    setVersion((v) => v + 1);
    const done = Object.keys(last).filter((k) => last[k].status === 'done');
    if (done.length) {
      notify.success(t('copy.finished', { count: done.length, name: target.name }));
      // Tables copiées décochées : « Copier » ne reprend que celles qui restent.
      if (!isResult)
        setChoices((all) => ({
          ...all,
          ...Object.fromEntries(done.map((k) => [k, { ...all[k], checked: false }])),
        }));
    }
    if (Object.values(last).some((s) => s.status === 'failed')) notify.error(t('copy.failed'));
  };

  const finished = !running && Object.values(states).some((s) => s.status === 'done');
  const everythingDone =
    finished &&
    Object.values(states).every((s) => s.status === 'done') &&
    (isResult || !items.length);
  const option = (key: keyof CopyOptions, label: string, hint: string, disabled = false) => (
    <label className="copy-option" title={hint}>
      <input
        type="checkbox"
        checked={options[key] && !disabled}
        disabled={running || disabled}
        onChange={(e) => setOptions({ ...options, [key]: e.target.checked })}
      />
      {label}
    </label>
  );

  return (
    <Modal
      open
      onClose={onClose}
      title={t(isResult ? 'copy.titleResult' : 'copy.title')}
      icon={<CopyPlus size={18} />}
      width={820}
      className="copy-tables-dialog"
      footer={
        <>
          <button
            type="button"
            className="btn ghost"
            disabled={!ready || running || !creates}
            onClick={() => setShowScript(!showScript)}
          >
            <Code size={14} /> {t(showScript ? 'copy.hideScript' : 'copy.script')}
          </button>
          <span className="grow" />
          <button
            type="button"
            className={`btn${everythingDone ? ' primary' : ''}`}
            onClick={onClose}
          >
            {t(finished ? 'common.close' : 'common.cancel')}
          </button>
          {running ? (
            <button type="button" className="btn" onClick={() => job.current?.cancel()}>
              <Square size={12} /> {t('copy.stop')}
            </button>
          ) : (
            !everythingDone && (
              <button
                type="button"
                className="btn primary"
                disabled={!ready}
                onClick={() => void run()}
              >
                <CopyPlus size={14} />{' '}
                {isResult ? t('copy.runResult') : t('copy.run', { count: items.length })}
              </button>
            )
          )}
        </>
      }
    >
      <div className="copy-target">
        <strong>{t('copy.target')}</strong>
        <Select
          className="copy-target-connection"
          value={targetId}
          options={connectionOptions}
          placeholder={t('copy.chooseConnection')}
          aria-label={t('copy.target')}
          disabled={running}
          onChange={(id) => void chooseTarget(id)}
        />
        {connecting ? (
          <Spinner size={14} />
        ) : (
          session && (
            <Select
              className="copy-target-schema"
              value={schema}
              options={(session.schemas.includes(schema) || !schema
                ? session.schemas
                : [schema, ...session.schemas]
              ).map((name) => ({ value: name, label: name, icon: <Database size={13} /> }))}
              aria-label={t('copy.schema')}
              title={t('copy.schema')}
              disabled={running}
              onChange={(next) => {
                setSchema(next);
                setStates({});
              }}
            />
          )
        )}
        {target && isProduction(target) && (
          <span className="env-badge" title={t('safeguards.environments.production')}>
            {t('safeguards.badge')}
          </span>
        )}
      </div>

      {(source?.masking?.enabled || maskForced) && (
        <p className="copy-note">
          <EyeOff size={14} /> {t('copy.masked')}
        </p>
      )}

      {!isResult && (
        <div className="edmx-sections">
          <strong>
            {t('copy.tables', { selected: chosen.length, total: tables?.length ?? 0 })}
          </strong>
          <span className="grow" />
          <input
            className="input small schema-export-filter"
            value={filter}
            placeholder={t('copy.filter')}
            aria-label={t('copy.filter')}
            onChange={(e) => setFilter(e.target.value)}
          />
          <button
            type="button"
            className="btn small ghost"
            disabled={running}
            onClick={() => checkShown(true)}
          >
            {t('edmx.all')}
          </button>
          <button
            type="button"
            className="btn small ghost"
            disabled={running}
            onClick={() => checkShown(false)}
          >
            {t('edmx.none')}
          </button>
        </div>
      )}

      <div className={`copy-list modal-grow${isResult ? ' single' : ''}`} role="list">
        {tables === null ? (
          <div className="attach-empty">
            <Spinner size={14} />
          </div>
        ) : (
          shown.map((row) => (
            <Row
              key={row.key}
              row={row}
              single={isResult}
              known={!!known}
              state={states[row.key]}
              disabled={running}
              onChange={(choice) => change(row.key, choice)}
            />
          ))
        )}
      </div>

      <AnimatePresence initial={false}>
        {creates && !isResult && (
          <motion.div
            className="copy-options"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.16 }}
          >
            <span className="faint">{t('copy.options')}</span>
            {option('keys', t('copy.keys'), t('copy.keysHint'))}
            {option('indexes', t('copy.indexes'), t('copy.indexesHint'))}
            {option('foreignKeys', t('copy.foreignKeys'), t('copy.foreignKeysHint'), !options.keys)}
          </motion.div>
        )}
      </AnimatePresence>

      {showScript && ready && creates && !running && (
        <div className="copy-script">
          {script?.key === scriptKey ? (
            <SqlPreview
              id={`copy-${tabId}`}
              dialect={PROVIDER_DIALECTS[to]}
              statements={script.statements}
            />
          ) : (
            <Spinner size={14} />
          )}
        </div>
      )}
    </Modal>
  );
}

function StatusIcon({ state }: { state: CopyState }) {
  switch (state.status) {
    case 'running':
      return <Spinner size={14} />;
    case 'done':
      return <CircleCheck size={16} className="health-icon ok" />;
    case 'failed':
      return <CircleX size={16} className="health-icon failed" />;
    case 'waiting':
      return <CircleDashed size={16} className="health-icon unknown" />;
    default:
      return <CircleSlash size={16} className="health-icon unknown" />;
  }
}

/** Texte de l'état d'une table, et ses réserves en infobulle. */
function describe(t: Translate, state: CopyState): { text: string; notes: string[] } {
  switch (state.status) {
    case 'waiting':
      return { text: '', notes: [] };
    case 'running':
      return { text: t('copy.progress', { count: state.rows }), notes: [] };
    case 'failed':
      return { text: errorText(state.error), notes: [] };
    case 'done': {
      const list = (names: string[]) => names.join(', ');
      return {
        text: `${t('copy.done', { count: state.rows })} · ${formatDuration(state.ms)}`,
        notes: [
          ...(state.masked.length ? [t('copy.maskedColumns', { names: list(state.masked) })] : []),
          ...(state.leftOut.length ? [t('copy.leftOut', { names: list(state.leftOut) })] : []),
          ...(state.dropped.length ? [t('copy.dropped', { names: list(state.dropped) })] : []),
        ],
      };
    }
    default:
      return { text: t(`copy.${state.status}`), notes: [] };
  }
}

function Row({
  row,
  single,
  known,
  state,
  disabled,
  onChange,
}: {
  row: CopyRow;
  /** Résultat : une seule ligne, sans case à cocher. */
  single: boolean;
  /** Tables de la cible lues : l'action proposée est sûre. */
  known: boolean;
  state?: CopyState;
  disabled: boolean;
  onChange: (choice: RowChoice) => void;
}) {
  const t = useT();
  const active = row.checked;
  const detail = state && describe(t, state);
  const problem = active && row.problem;
  return (
    <div
      role="listitem"
      className={`copy-row${active || state ? '' : ' off'}${state?.status === 'failed' ? ' failed' : ''}`}
    >
      <label className="copy-row-source" title={row.label}>
        {!single && (
          <input
            type="checkbox"
            checked={row.checked}
            disabled={disabled}
            onChange={(e) => onChange({ checked: e.target.checked })}
          />
        )}
        {single ? <Table2 size={14} /> : <ObjectIcon kind={row.object!.kind} size={14} />}
        <span className="ellipsis">{single ? t('copy.result') : row.label}</span>
      </label>
      {active ? (
        <>
          <ArrowRight size={14} className="faint" />
          <input
            className={`input small mono${problem ? ' invalid' : ''}`}
            value={row.target}
            disabled={disabled}
            spellCheck={false}
            aria-label={t('copy.targetName')}
            title={problem && problem !== 'empty' ? t(`copy.${problem}`) : t('copy.targetName')}
            onChange={(e) => onChange({ target: e.target.value })}
          />
          {!known || state?.status === 'done' ? (
            <span />
          ) : row.mode === 'create' ? (
            <span className="copy-row-create faint">{t('copy.modes.create')}</span>
          ) : (
            <Select
              className="copy-row-mode"
              value={row.mode}
              disabled={disabled}
              aria-label={t('copy.modes.append')}
              options={(['append', 'replace'] as const).map((mode) => ({
                value: mode,
                label: t(`copy.modes.${mode}`),
              }))}
              onChange={(mode) => onChange({ mode })}
            />
          )}
        </>
      ) : null}
      {(state || (problem && problem !== 'empty')) && (
        <motion.div
          className={`copy-row-state${active ? '' : ' beside'}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          aria-live="polite"
        >
          {state && detail ? (
            <>
              <StatusIcon state={state} />
              <span className={state.status === 'failed' ? 'check-error' : 'muted'}>
                {detail.text}
              </span>
              {detail.notes.map((note) => (
                <span key={note} className="copy-row-note" title={note}>
                  {note}
                </span>
              ))}
            </>
          ) : (
            problem &&
            problem !== 'empty' && <span className="check-error">{t(`copy.${problem}`)}</span>
          )}
        </motion.div>
      )}
    </div>
  );
}

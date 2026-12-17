import { AnimatePresence, motion } from 'motion/react';
import {
  CalendarClock,
  CircleAlert,
  Pause,
  Play,
  Plus,
  Power,
  RefreshCw,
  Search,
  Square,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useLocale, useT, type Translate as T } from '../../i18n';
import { formatDuration } from '../../lib/checkup/model';
import {
  filterJobs,
  hasRunHistory,
  jobActions,
  jobScript,
  jobTemplate,
  schedulerScript,
  type JobAction,
  type JobFilter,
  type JobList,
  type JobStatus,
  type ServerJob,
} from '../../lib/admin/jobs';
import { serverTime, type AdminContext } from '../../lib/admin/model';
import { loadJobRuns, loadJobs, openAdminTemplate, runAdminScript } from '../../lib/adminActions';
import { useLoad } from '../../hooks/useLoad';
import { tabById } from '../../store/tabs';
import { Spinner, Switch } from '../ui';
import { SectionState } from './adminCommon';

/**
 * Tâches planifiées du serveur (#110, phase 3) : pg_cron, SQL Server Agent, DBMS_SCHEDULER,
 * événements de MySQL / MariaDB. Liste filtrable, détail avec les dernières exécutions ;
 * lancer, arrêter, activer, désactiver et supprimer passent par un script confirmé.
 */
export function JobsSection({ tabId, context }: { tabId: string; context: AdminContext }) {
  const t = useT();
  const { data, error, loading, reload } = useLoad(() => loadJobs(tabId));
  const [filter, setFilter] = useState<JobFilter>({ search: '', state: 'all', system: false });
  const [selected, setSelected] = useState<string | null>(null);
  const jobs = useMemo(() => data?.jobs ?? [], [data]);
  const shown = useMemo(() => filterJobs(jobs, filter), [jobs, filter]);
  const visible = useMemo(() => jobs.filter((j) => filter.system || !j.system), [jobs, filter]);
  const counts = {
    failed: visible.filter((j) => j.lastStatus === 'failed').length,
    disabled: visible.filter((j) => !j.enabled).length,
    running: visible.filter((j) => j.running).length,
  };
  const hasSystem = jobs.some((j) => j.system);
  const job = jobs.find((j) => j.id === selected) ?? null;
  const set = (patch: Partial<JobFilter>) => setFilter((f) => ({ ...f, ...patch }));
  const chip = (state: 'failed' | 'disabled' | 'running', tone = '') =>
    counts[state] > 0 && (
      <button
        type="button"
        className={`admin-chip${tone}${filter.state === state ? ' active' : ''}`}
        aria-pressed={filter.state === state}
        onClick={() => set({ state: filter.state === state ? 'all' : state })}
      >
        <span className={`admin-status ${state === 'disabled' ? 'off' : state}`} />
        {t(`admin.jobs.filters.${state}`, { count: counts[state] })}
      </button>
    );

  return (
    <>
      <div className="admin-toolbar">
        <label className="tree-filter grow">
          <Search size={13} />
          <input
            value={filter.search}
            placeholder={t('admin.jobs.search')}
            onChange={(e) => set({ search: e.target.value })}
          />
        </label>
        {chip('failed', ' error')}
        {chip('running')}
        {chip('disabled')}
        {hasSystem && (
          <label className="admin-switch" title={t('admin.jobs.systemHint')}>
            <Switch
              on={filter.system}
              onChange={(system) => set({ system })}
              label={t('admin.jobs.system')}
            />
            <span>{t('admin.jobs.system')}</span>
          </label>
        )}
        <span className="faint admin-count">{t('admin.jobs.count', { count: shown.length })}</span>
        <button
          type="button"
          className="btn small"
          title={t('admin.scriptHint')}
          onClick={() =>
            openAdminTemplate(
              tabId,
              t('admin.jobs.newTitle'),
              jobTemplate(context.provider, tabById(tabId)?.schema || null),
            )
          }
        >
          <Plus size={13} /> {t('admin.jobs.new')}
        </button>
        <button
          type="button"
          className="icon-btn"
          title={t('admin.refresh')}
          aria-label={t('admin.refresh')}
          disabled={loading}
          onClick={reload}
        >
          {loading ? <Spinner size={13} /> : <RefreshCw size={14} />}
        </button>
      </div>
      {data && <SchedulerNotice tabId={tabId} context={context} list={data} onChanged={reload} />}
      <SectionState
        t={t}
        provider={context.provider}
        loading={loading}
        error={error}
        hasData={!!data}
        hint={t(`admin.jobs.requires.${context.provider as 'postgres'}`)}
      />
      {data && !data.missing && (
        <div className="admin-split">
          <div className="admin-list" role="listbox" aria-label={t('admin.sections.jobs')}>
            {shown.length === 0 && (
              <div className="faint admin-none">
                {t(jobs.length ? 'admin.jobs.noMatch' : 'admin.jobs.none')}
              </div>
            )}
            {shown.map((j) => (
              <JobRow
                key={j.id}
                t={t}
                job={j}
                selected={j.id === selected}
                onSelect={() => setSelected(j.id)}
              />
            ))}
          </div>
          <div className="admin-detail">
            <AnimatePresence mode="wait" initial={false}>
              {job ? (
                <motion.div
                  key={job.id}
                  initial={{ opacity: 0, x: 8 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.14 }}
                >
                  <JobDetail
                    // Relue après une action : l'historique repart de zéro.
                    key={`${job.lastRun ?? ''}|${job.enabled}|${job.running}`}
                    tabId={tabId}
                    context={context}
                    list={data}
                    job={job}
                    onChanged={reload}
                  />
                </motion.div>
              ) : (
                <motion.p
                  key="none"
                  className="faint admin-pick"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                >
                  {t('admin.jobs.select')}
                </motion.p>
              )}
            </AnimatePresence>
          </div>
        </div>
      )}
    </>
  );
}

/** pg_cron absent, planificateur arrêté, fuseau de pg_cron : ce qu'il faut savoir avant la liste. */
function SchedulerNotice({
  tabId,
  context,
  list,
  onChanged,
}: {
  tabId: string;
  context: AdminContext;
  list: JobList;
  onChanged: () => void;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const { provider } = context;
  if (list.missing === 'pgCronElsewhere')
    return (
      <div className="callout info admin-notice">
        <CalendarClock size={15} />
        <span>{t('admin.jobs.notices.elsewhere', { database: list.cronDatabase ?? '' })}</span>
      </div>
    );
  if (list.missing === 'pgCron')
    return (
      <div className="callout info admin-notice">
        <CalendarClock size={15} />
        <span>
          {t(
            list.scheduler === 'off' ? 'admin.jobs.notices.notLoaded' : 'admin.jobs.notices.noCron',
          )}
        </span>
      </div>
    );
  const start = schedulerScript(context);
  if (list.scheduler === 'off')
    return (
      <div className="callout warn admin-notice">
        <CircleAlert size={15} />
        <span className="grow">{t(`admin.jobs.notices.off.${provider as 'oracle'}`)}</span>
        {start && (
          <button
            type="button"
            className="btn small"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void runAdminScript(tabId, t('admin.jobs.startScheduler'), start)
                .then((ok) => ok && onChanged())
                .finally(() => setBusy(false));
            }}
          >
            {busy ? <Spinner size={12} /> : <Power size={13} />} {t('admin.jobs.startScheduler')}
          </button>
        )}
      </div>
    );
  if (
    provider === 'postgres' &&
    list.cronTimeZone &&
    !/^(utc|gmt|etc\/utc)$/i.test(list.cronTimeZone)
  )
    return (
      <p className="faint admin-hint">
        {t('admin.jobs.notices.timeZone', { zone: list.cronTimeZone })}
      </p>
    );
  if (provider === 'mysql' || provider === 'mariadb')
    return <p className="faint admin-hint">{t('admin.jobs.notices.serverTime')}</p>;
  return null;
}

/** État affiché d'une tâche : en cours, désactivée, ou dernier résultat. */
function jobState(j: ServerJob): JobStatus | 'off' | 'never' | 'scheduled' {
  if (j.running) return 'running';
  if (!j.enabled) return 'off';
  // Événements de MySQL / MariaDB : exécutés, sans résultat gardé.
  return j.lastStatus ?? (j.lastRun ? 'scheduled' : 'never');
}

function JobRow({
  t,
  job: j,
  selected,
  onSelect,
}: {
  t: T;
  job: ServerJob;
  selected: boolean;
  onSelect: () => void;
}) {
  const locale = useLocale();
  const state = jobState(j);
  const next = serverTime(locale, j.nextRun);
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      className={`admin-row job${selected ? ' selected' : ''}${j.enabled ? '' : ' off'}`}
      onClick={onSelect}
    >
      <span className={`admin-status ${state}`} title={t(`admin.jobs.states.${state}`)} />
      <span className="admin-job-name">
        <span className="admin-name ellipsis">
          {j.owner && j.owner !== j.name && j.id.includes('.') ? (
            <span className="faint">{j.owner}.</span>
          ) : null}
          {j.name}
        </span>
        <span className="admin-job-schedule ellipsis">
          {j.oneTime ? t('admin.jobs.oneTime') : (j.schedule ?? t('admin.jobs.noSchedule'))}
        </span>
      </span>
      <span className="admin-value ellipsis" title={t('admin.jobs.fields.nextRun')}>
        {next ?? <span className="faint">—</span>}
      </span>
    </button>
  );
}

const ACTION_ICONS: Record<JobAction, typeof Play> = {
  run: Play,
  stop: Square,
  enable: Play,
  disable: Pause,
  drop: Trash2,
};

function JobDetail({
  tabId,
  context,
  list,
  job: j,
  onChanged,
}: {
  tabId: string;
  context: AdminContext;
  list: JobList;
  job: ServerJob;
  onChanged: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const [busy, setBusy] = useState(false);
  const state = jobState(j);
  const actions = jobActions(context.provider, j);
  const run = async (action: JobAction) => {
    setBusy(true);
    try {
      const script = jobScript(context, j, action, list);
      if (
        await runAdminScript(tabId, t(`admin.jobs.titles.${action}`, { name: j.name }), script, {
          danger: action === 'drop',
        })
      )
        onChanged();
    } finally {
      setBusy(false);
    }
  };
  const fact = (label: string, value: string | null | undefined) =>
    value ? (
      <>
        <dt>{label}</dt>
        <dd>{value}</dd>
      </>
    ) : null;

  return (
    <div className="admin-detail-body">
      <h3 className="admin-detail-title">
        <CalendarClock size={15} />
        <span className="ellipsis">{j.name}</span>
      </h3>
      <div className="admin-badges">
        <span className={`badge ${STATE_BADGES[state]}`}>{t(`admin.jobs.states.${state}`)}</span>
        {j.running && !j.enabled && <span className="badge">{t('admin.jobs.states.off')}</span>}
        {j.oneTime && <span className="badge">{t('admin.jobs.oneTime')}</span>}
        {j.system && <span className="badge">{t('admin.jobs.systemBadge')}</span>}
      </div>
      {j.description && <p className="admin-description">{j.description}</p>}
      <dl className="admin-facts">
        {fact(t('admin.jobs.fields.owner'), j.owner)}
        {fact(t('admin.jobs.fields.database'), j.database !== j.owner ? j.database : null)}
        {fact(t('admin.jobs.fields.schedule'), j.schedule)}
        {fact(t('admin.jobs.fields.nextRun'), serverTime(locale, j.nextRun))}
        {fact(t('admin.jobs.fields.lastRun'), serverTime(locale, j.lastRun))}
        {fact(
          t('admin.jobs.fields.duration'),
          j.lastDuration !== null ? formatDuration(locale, j.lastDuration) : null,
        )}
        {fact(
          t('admin.jobs.fields.runs'),
          j.runs ? t('admin.jobs.runsCount', { count: j.runs, failures: j.failures ?? 0 }) : null,
        )}
        {fact(t('admin.jobs.fields.category'), j.category)}
      </dl>
      {j.lastMessage && (
        <pre className={`admin-job-message${j.lastStatus === 'failed' ? ' failed' : ''}`}>
          {j.lastMessage}
        </pre>
      )}
      {j.command && (
        <section className="admin-block">
          <h4>{t('admin.jobs.command')}</h4>
          <pre className="admin-command">{j.command}</pre>
        </section>
      )}
      <div className="admin-actions">
        {actions
          .filter((a) => a !== 'drop')
          .map((a) => {
            const Icon = ACTION_ICONS[a];
            return (
              <button
                key={a}
                type="button"
                className={`btn small${a === 'run' ? ' primary' : ''}`}
                disabled={busy}
                onClick={() => void run(a)}
              >
                {busy && a === 'run' ? <Spinner size={12} /> : <Icon size={13} />}{' '}
                {t(`admin.jobs.actions.${a}`)}
              </button>
            );
          })}
        <span className="grow" />
        <button
          type="button"
          className="btn small danger"
          disabled={busy}
          onClick={() => void run('drop')}
        >
          <Trash2 size={13} /> {t('admin.jobs.actions.drop')}
        </button>
      </div>
      {hasRunHistory(context.provider) && <JobHistory tabId={tabId} job={j} />}
    </div>
  );
}

const STATE_BADGES: Record<ReturnType<typeof jobState>, string> = {
  succeeded: 'ok',
  failed: 'error',
  running: 'accent',
  retry: 'warn',
  stopped: 'warn',
  unknown: '',
  off: '',
  never: '',
  scheduled: 'info',
};

/** Dernières exécutions, lues à l'ouverture du détail. */
function JobHistory({ tabId, job }: { tabId: string; job: ServerJob }) {
  const t = useT();
  const locale = useLocale();
  const { data, error, loading } = useLoad(() => loadJobRuns(tabId, job));
  return (
    <section className="admin-block">
      <h4>{t('admin.jobs.history')}</h4>
      {loading && !data ? (
        <p className="faint">
          <Spinner size={12} /> {t('admin.loading')}
        </p>
      ) : error ? (
        <p className="faint">{t('admin.unavailable', { error })}</p>
      ) : !data?.length ? (
        <p className="faint">{t('admin.jobs.noHistory')}</p>
      ) : (
        <ol className="admin-runs">
          {data.map((r, i) => (
            <motion.li
              key={r.id}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: Math.min(i, 10) * 0.025 }}
            >
              <span
                className={`admin-status ${r.status}`}
                title={t(`admin.jobs.states.${r.status}`)}
              />
              <span className="admin-run-time">{serverTime(locale, r.start) ?? '—'}</span>
              <span className="faint admin-run-duration">
                {r.duration !== null ? formatDuration(locale, r.duration) : ''}
              </span>
              {r.message && (
                <span className="admin-run-message ellipsis" title={r.message}>
                  {r.message}
                </span>
              )}
            </motion.li>
          ))}
        </ol>
      )}
    </section>
  );
}

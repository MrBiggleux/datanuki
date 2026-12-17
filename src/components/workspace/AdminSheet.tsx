import { AnimatePresence, motion } from 'motion/react';
import {
  CircleAlert,
  Clock,
  FileCode2,
  KeyRound,
  Lock,
  LockOpen,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Server,
  ShieldCheck,
  SlidersHorizontal,
  Timer,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useT, type Translate as T } from '../../i18n';
import { sectionsFor, type AdminContext, type AdminSection } from '../../lib/admin/model';
import {
  canReset,
  categoriesOf,
  checkValue,
  filterParameters,
  parameterScript,
  scopesFor,
  type ParameterList,
  type ParamScope,
  type ServerParameter,
} from '../../lib/admin/parameters';
import {
  PG_ATTRIBUTES,
  attributeScript,
  canExpire,
  canLock,
  canSetPassword,
  dropScript,
  expireScript,
  filterPrincipals,
  grantScript,
  grantableRoles,
  hasAdminOption,
  lockScript,
  membersOf,
  principalKey,
  revokeScript,
  rolesOf,
  type Principal,
  type PrincipalKind,
  type PrincipalList,
} from '../../lib/admin/users';
import {
  adminContext,
  loadParameters,
  loadPrincipals,
  openAdminScript,
  runAdminScript,
} from '../../lib/adminActions';
import { errorText } from '../../store/toasts';
import { useSessions } from '../../store/sessions';
import { useTabs } from '../../store/tabs';
import { Select } from '../Select';
import { Segmented, Spinner, Switch } from '../ui';
import { CreatePrincipalDialog, PasswordDialog } from './AdminDialogs';

/**
 * Administration du serveur de l'onglet (#110, phase 3) dans une feuille : paramètres, comptes
 * et rôles. Rien n'est modifié sans un script affiché et confirmé (secrets masqués), exécuté
 * sur une session à part ; « Script » l'ouvre dans une feuille à la place.
 */
export function AdminSheet({
  tabId,
  sheetId,
  section,
}: {
  tabId: string;
  sheetId: string;
  section: AdminSection;
}) {
  const t = useT();
  const info = useSessions((s) => s.byTab[tabId]?.info);
  const context = useMemo(() => (info ? adminContext(info) : null), [info]);
  const sections = info ? sectionsFor(info.provider) : [];
  const current = sections.includes(section) ? section : (sections[0] ?? 'parameters');
  // Astuce React : chaque section reste montée une fois visitée (masquée sinon), comme les
  // feuilles d'un onglet : revenir à une section ne relit pas le serveur.
  // Astuce React : état ajusté pendant le rendu plutôt que dans un effet (pas de rendu de plus).
  const [visited, setVisited] = useState<AdminSection[]>([current]);
  if (!visited.includes(current)) setVisited([...visited, current]);

  return (
    <div className="designer-sheet admin-sheet">
      <div className="designer-sheet-title">
        <Server size={16} />
        <span className="ellipsis">{t('admin.title')}</span>
        {info && <span className="faint admin-server ellipsis">{info.server.version}</span>}
      </div>
      <div className="designer-sheet-body admin-body">
        {!info || !context ? (
          <div className="blob-state faint">
            <Spinner size={16} /> {t('admin.waiting')}
          </div>
        ) : (
          <>
            <Segmented
              value={current}
              options={sections.map((s) => ({
                value: s,
                label: (
                  <>
                    {s === 'parameters' ? <SlidersHorizontal size={13} /> : <Users size={13} />}{' '}
                    {t(`admin.sections.${s}`)}
                  </>
                ),
              }))}
              onChange={(s) =>
                useTabs.getState().updateSheet(tabId, sheetId, { admin: { section: s } })
              }
            />
            {visited.includes('parameters') && sections.includes('parameters') && (
              <div className="admin-section" hidden={current !== 'parameters'}>
                <ParametersSection tabId={tabId} context={context} />
              </div>
            )}
            {visited.includes('users') && sections.includes('users') && (
              <div className="admin-section" hidden={current !== 'users'}>
                <UsersSection tabId={tabId} context={context} />
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/**
 * Lecture d'une section : lancée au premier affichage, relue par `reload`. Astuce React : une
 * lecture remplacée (relancée avant la fin) est ignorée grâce au compteur `run`.
 */
function useLoad<V>(load: () => Promise<V>) {
  const [state, setState] = useState<{ data?: V; error?: string; loading: boolean }>({
    loading: true,
  });
  const [run, setRun] = useState(0);
  useEffect(() => {
    let live = true;
    load().then(
      (data) => live && setState({ data, loading: false }),
      (error) => live && setState((s) => ({ ...s, error: errorText(error), loading: false })),
    );
    return () => {
      live = false;
    };
    // `load` change à chaque rendu : seul le compteur relance la lecture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run]);
  // Relecture : « en cours » posé ici, dans l'événement, plutôt que dans l'effet.
  const reload = useCallback(() => {
    setState((s) => ({ ...s, loading: true }));
    setRun((r) => r + 1);
  }, []);
  return { ...state, reload };
}

function SectionState({
  t,
  provider,
  loading,
  error,
  hasData,
}: {
  t: T;
  provider: string;
  loading: boolean;
  error?: string;
  hasData: boolean;
}) {
  if (error && !loading)
    return (
      <div className="callout warn admin-error">
        <CircleAlert size={15} />
        <div>
          <div>{t('admin.unavailable', { error })}</div>
          <div className="faint">{t(`admin.requires.${provider as 'postgres'}`)}</div>
        </div>
      </div>
    );
  if (loading && !hasData)
    return (
      <div className="blob-state faint">
        <Spinner size={16} /> {t('admin.loading')}
      </div>
    );
  return null;
}

/* ── Paramètres ─────────────────────────────────────────────────────────── */

function ParametersSection({ tabId, context }: { tabId: string; context: AdminContext }) {
  const t = useT();
  const { data, error, loading, reload } = useLoad(() => loadParameters(tabId));
  const [search, setSearch] = useState('');
  const [modified, setModified] = useState(false);
  const [pending, setPending] = useState(false);
  const [category, setCategory] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const parameters = useMemo(() => data?.parameters ?? [], [data]);
  const categories = useMemo(() => categoriesOf(parameters), [parameters]);
  const shown = useMemo(
    () => filterParameters(parameters, { search, modified, pending, category: category || null }),
    [parameters, search, modified, pending, category],
  );
  const known = parameters.some((p) => p.modified !== null);
  const hasPending = parameters.some((p) => p.pending !== null);
  const parameter = parameters.find((p) => p.name === selected) ?? null;

  return (
    <>
      <div className="admin-toolbar">
        <label className="tree-filter grow">
          <Search size={13} />
          <input
            value={search}
            placeholder={t('admin.params.search')}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        {known && (
          <button
            type="button"
            className={`admin-chip${modified ? ' active' : ''}`}
            aria-pressed={modified}
            onClick={() => setModified((v) => !v)}
          >
            {t('admin.params.modified')}
          </button>
        )}
        {hasPending && (
          <button
            type="button"
            className={`admin-chip warn${pending ? ' active' : ''}`}
            aria-pressed={pending}
            onClick={() => setPending((v) => !v)}
          >
            <Clock size={12} /> {t('admin.params.pending')}
          </button>
        )}
        {categories.length > 0 && (
          <Select
            value={category}
            className="admin-category"
            aria-label={t('admin.params.category')}
            options={[
              { value: '', label: t('admin.params.allCategories') },
              ...categories.map((c) => ({ value: c, label: c })),
            ]}
            onChange={setCategory}
          />
        )}
        <span className="faint admin-count">
          {t('admin.params.count', { count: shown.length })}
        </span>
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
      <ParameterNotes t={t} context={context} list={data} />
      <SectionState
        t={t}
        provider={context.provider}
        loading={loading}
        error={error}
        hasData={!!data}
      />
      {data && (
        <div className="admin-split">
          <div className="admin-list" role="listbox" aria-label={t('admin.sections.parameters')}>
            {shown.length === 0 && <div className="faint admin-none">{t('admin.params.none')}</div>}
            {shown.map((p, i) => (
              <ParameterRow
                key={`${p.level}:${p.name}`}
                t={t}
                parameter={p}
                header={
                  context.provider === 'sql-server' && (i === 0 || shown[i - 1].level !== p.level)
                    ? t(`admin.params.levels.${p.level}`)
                    : undefined
                }
                selected={p.name === selected}
                onSelect={() => setSelected(p.name)}
              />
            ))}
          </div>
          <div className="admin-detail">
            <AnimatePresence mode="wait" initial={false}>
              {parameter ? (
                <motion.div
                  key={`${parameter.level}:${parameter.name}`}
                  initial={{ opacity: 0, x: 8 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.14 }}
                >
                  <ParameterDetail
                    key={`${parameter.value}|${parameter.pending ?? ''}`}
                    tabId={tabId}
                    context={context}
                    list={data}
                    parameter={parameter}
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
                  {t('admin.params.select')}
                </motion.p>
              )}
            </AnimatePresence>
          </div>
        </div>
      )}
    </>
  );
}

/** Ce qu'il faut savoir de la façon dont la base prend un changement. */
function ParameterNotes({
  t,
  context,
  list,
}: {
  t: T;
  context: AdminContext;
  list?: ParameterList;
}) {
  const notes: string[] = [];
  switch (context.provider) {
    case 'postgres':
      notes.push(t('admin.params.notes.postgres'));
      break;
    case 'sql-server':
      notes.push(t('admin.params.notes.sqlServer'));
      break;
    case 'oracle':
      notes.push(t('admin.params.notes.oracle'));
      if (list?.spfile === false) notes.push(t('admin.params.notes.pfile'));
      if (list?.pdb) notes.push(t('admin.params.notes.pdb'));
      break;
    case 'mariadb':
      notes.push(t('admin.params.notes.mariadb'));
      break;
    case 'mysql':
      notes.push(t('admin.params.notes.mysql'));
      break;
  }
  return <p className="faint admin-hint">{notes.join(' ')}</p>;
}

function ParameterRow({
  t,
  parameter: p,
  header,
  selected,
  onSelect,
}: {
  t: T;
  parameter: ServerParameter;
  header?: string;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <>
      {header && <div className="admin-group">{header}</div>}
      <button
        type="button"
        role="option"
        aria-selected={selected}
        className={`admin-row${selected ? ' selected' : ''}${p.readOnly ? ' read-only' : ''}`}
        onClick={onSelect}
      >
        <span className={`admin-dot${p.modified ? ' modified' : ''}`} />
        <span className="admin-name ellipsis">{p.name}</span>
        <span className="admin-value ellipsis" title={p.value}>
          {p.value || <span className="faint">—</span>}
        </span>
        <span className="admin-flags">
          {p.pending !== null && (
            <span className="admin-flag warn" title={t('admin.params.pendingHint')}>
              <Clock size={12} />
            </span>
          )}
          {p.restart && !p.readOnly && (
            <span className="admin-flag" title={t('admin.params.restart')}>
              <RotateCcw size={12} />
            </span>
          )}
          {p.readOnly && (
            <span className="admin-flag" title={t('admin.params.readOnly')}>
              <Lock size={12} />
            </span>
          )}
        </span>
      </button>
    </>
  );
}

const SCOPE_LABELS = (t: T, provider: string): Record<ParamScope, string> =>
  provider === 'oracle'
    ? {
        both: t('admin.params.scopes.oracle.both'),
        memory: t('admin.params.scopes.oracle.memory'),
        file: t('admin.params.scopes.oracle.file'),
      }
    : {
        both: t('admin.params.scopes.mysql.both'),
        memory: t('admin.params.scopes.mysql.memory'),
        file: t('admin.params.scopes.mysql.file'),
      };

function ParameterDetail({
  tabId,
  context,
  list,
  parameter: p,
  onChanged,
}: {
  tabId: string;
  context: AdminContext;
  list: ParameterList;
  parameter: ServerParameter;
  onChanged: () => void;
}) {
  const t = useT();
  const scopes = scopesFor(context, p, list);
  // Astuce React : le détail reçoit une `key` faite de la valeur lue ; une valeur relue change
  // la clé, React remonte le composant et le champ repart de la valeur en vigueur.
  const [value, setValue] = useState(p.value);
  const [scope, setScope] = useState<ParamScope>(scopes[0] ?? 'both');
  const [busy, setBusy] = useState(false);
  const checked = checkValue(context.provider, p, value);
  const changed = checked !== null && value.trim() !== p.value;
  const script = checked !== null ? parameterScript(context, list, p, checked, scope) : null;
  const apply = async (title: string, s: typeof script) => {
    if (!s) return;
    setBusy(true);
    try {
      if (await runAdminScript(tabId, title, s)) onChanged();
    } finally {
      setBusy(false);
    }
  };
  const booleans =
    context.provider === 'oracle'
      ? ['TRUE', 'FALSE']
      : context.provider === 'sql-server' && p.level === 'server'
        ? ['1', '0']
        : context.provider === 'postgres'
          ? ['on', 'off']
          : ['ON', 'OFF'];
  const choices = p.kind === 'enum' ? (p.values ?? []) : p.kind === 'boolean' ? booleans : null;

  return (
    <div className="admin-detail-body">
      <h3 className="admin-detail-title">
        <SlidersHorizontal size={15} />
        <span className="ellipsis">{p.name}</span>
      </h3>
      {p.description && <p className="admin-description">{p.description}</p>}
      <dl className="admin-facts">
        <dt>{t('admin.params.current')}</dt>
        <dd className="admin-code">{p.value || '—'}</dd>
        {p.defaultValue !== null && (
          <>
            <dt>{t('admin.params.default')}</dt>
            <dd className="admin-code">{p.defaultValue || '—'}</dd>
          </>
        )}
        {p.min !== undefined && p.max !== undefined && (
          <>
            <dt>{t('admin.params.rangeLabel')}</dt>
            <dd>{t('admin.params.range', { min: String(p.min), max: String(p.max) })}</dd>
          </>
        )}
        {p.category && (
          <>
            <dt>{t('admin.params.category')}</dt>
            <dd>{p.category}</dd>
          </>
        )}
      </dl>
      <div className="admin-badges">
        {p.modified && <span className="badge accent">{t('admin.params.badges.modified')}</span>}
        {p.restart && !p.readOnly && (
          <span className="badge">
            <RotateCcw size={11} /> {t('admin.params.restart')}
          </span>
        )}
        {p.deferred && (
          <span className="badge">
            <Timer size={11} /> {t('admin.params.deferred')}
          </span>
        )}
        {p.advanced && <span className="badge">{t('admin.params.badges.advanced')}</span>}
      </div>
      {p.pending !== null && (
        <div className="callout warn admin-pending">
          <Clock size={14} />
          <span>
            {p.pending
              ? t('admin.params.pendingValue', { value: p.pending })
              : t('admin.params.pendingHint')}
          </span>
        </div>
      )}
      {p.readOnly || !scopes.length ? (
        <p className="faint admin-hint">
          <Lock size={12} /> {t(p.readOnly ? 'admin.params.readOnly' : 'admin.params.noScope')}
        </p>
      ) : (
        <div className="admin-edit">
          <span className="field-label">{t('admin.params.newValue')}</span>
          {choices ? (
            <Select
              value={choices.find((c) => c.toLowerCase() === value.toLowerCase()) ?? value}
              options={choices.map((c) => ({ value: c, label: c }))}
              onChange={setValue}
              aria-label={t('admin.params.newValue')}
            />
          ) : (
            <input
              className={`input admin-code${checked === null ? ' invalid' : ''}`}
              value={value}
              spellCheck={false}
              aria-invalid={checked === null}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && changed && script)
                  void apply(t('admin.params.changeTitle', { name: p.name }), script);
              }}
            />
          )}
          {checked === null && <span className="field-error">{t('admin.params.invalid')}</span>}
          {scopes.length > 1 && (
            <>
              <span className="field-label">{t('admin.params.scope')}</span>
              <Segmented
                value={scope}
                options={scopes.map((s) => ({
                  value: s,
                  label: SCOPE_LABELS(t, context.provider)[s],
                }))}
                onChange={setScope}
              />
            </>
          )}
          <div className="admin-actions">
            <button
              type="button"
              className="btn primary small"
              disabled={!changed || busy}
              onClick={() => void apply(t('admin.params.changeTitle', { name: p.name }), script)}
            >
              {busy ? <Spinner size={12} /> : <Play size={13} />} {t('admin.params.apply')}
            </button>
            <button
              type="button"
              className="btn small"
              disabled={!changed}
              title={t('admin.scriptHint')}
              onClick={() =>
                script &&
                openAdminScript(tabId, t('admin.params.changeTitle', { name: p.name }), script)
              }
            >
              <FileCode2 size={13} /> {t('admin.script')}
            </button>
            {canReset(context.provider, p) && p.modified !== false && (
              <button
                type="button"
                className="btn small"
                disabled={busy}
                onClick={() =>
                  void apply(
                    t('admin.params.resetTitle', { name: p.name }),
                    parameterScript(context, list, p, null, scope),
                  )
                }
              >
                <RotateCcw size={13} /> {t('admin.params.reset')}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* ── Utilisateurs et rôles ──────────────────────────────────────────────── */

type Creating = { kind: PrincipalKind } | null;

function UsersSection({ tabId, context }: { tabId: string; context: AdminContext }) {
  const t = useT();
  const { data, error, loading, reload } = useLoad(() => loadPrincipals(tabId));
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState<PrincipalKind | 'all'>('all');
  const [system, setSystem] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState<Creating>(null);
  const shown = useMemo(
    () => filterPrincipals(data?.principals ?? [], { search, kind, system }),
    [data, search, kind, system],
  );
  const principal = data?.principals.find((p) => principalKey(p) === selected) ?? null;

  return (
    <>
      <div className="admin-toolbar">
        <label className="tree-filter grow">
          <Search size={13} />
          <input
            value={search}
            placeholder={t('admin.users.search')}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <Segmented
          value={kind}
          options={(['all', 'user', 'role'] as const).map((k) => ({
            value: k,
            label: t(`admin.users.kinds.${k}`),
          }))}
          onChange={setKind}
        />
        <label className="admin-switch" title={t('admin.users.systemHint')}>
          <Switch on={system} onChange={setSystem} label={t('admin.users.system')} />
          <span>{t('admin.users.system')}</span>
        </label>
        <span className="faint admin-count">{t('admin.users.count', { count: shown.length })}</span>
        <button type="button" className="btn small" onClick={() => setCreating({ kind: 'user' })}>
          <Plus size={13} /> {t('admin.users.newUser')}
        </button>
        <button type="button" className="btn small" onClick={() => setCreating({ kind: 'role' })}>
          <Plus size={13} /> {t('admin.users.newRole')}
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
      <SectionState
        t={t}
        provider={context.provider}
        loading={loading}
        error={error}
        hasData={!!data}
      />
      {data && (
        <div className="admin-split">
          <div className="admin-list" role="listbox" aria-label={t('admin.sections.users')}>
            {shown.length === 0 && <div className="faint admin-none">{t('admin.users.none')}</div>}
            {shown.map((p, i) => (
              <PrincipalRow
                key={principalKey(p)}
                t={t}
                principal={p}
                header={
                  context.provider === 'sql-server' && (i === 0 || shown[i - 1].level !== p.level)
                    ? t(`admin.users.levels.${p.level}`)
                    : undefined
                }
                selected={principalKey(p) === selected}
                onSelect={() => setSelected(principalKey(p))}
              />
            ))}
          </div>
          <div className="admin-detail">
            <AnimatePresence mode="wait" initial={false}>
              {principal ? (
                <motion.div
                  key={principalKey(principal)}
                  initial={{ opacity: 0, x: 8 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.14 }}
                >
                  <PrincipalDetail
                    tabId={tabId}
                    context={context}
                    list={data}
                    principal={principal}
                    onChanged={reload}
                    onSelect={setSelected}
                  />
                </motion.div>
              ) : (
                <motion.p
                  key="none"
                  className="faint admin-pick"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                >
                  {t('admin.users.select')}
                </motion.p>
              )}
            </AnimatePresence>
          </div>
        </div>
      )}
      {creating && data && (
        <CreatePrincipalDialog
          tabId={tabId}
          context={context}
          kind={creating.kind}
          list={data}
          onClose={() => setCreating(null)}
          onCreated={() => {
            setCreating(null);
            reload();
          }}
        />
      )}
    </>
  );
}

function PrincipalBadges({ t, principal: p }: { t: T; principal: Principal }) {
  return (
    <>
      {p.locked && (
        <span className="badge error">
          <Lock size={10} />{' '}
          {t(p.status === 'DISABLED' ? 'admin.users.badges.disabled' : 'admin.users.badges.locked')}
        </span>
      )}
      {p.expired && <span className="badge warn">{t('admin.users.badges.expired')}</span>}
      {p.attributes.includes('superuser') && (
        <span className="badge accent">{t('admin.users.badges.superuser')}</span>
      )}
      {p.system && <span className="badge">{t('admin.users.badges.system')}</span>}
    </>
  );
}

function PrincipalRow({
  t,
  principal: p,
  header,
  selected,
  onSelect,
}: {
  t: T;
  principal: Principal;
  header?: string;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <>
      {header && <div className="admin-group">{header}</div>}
      <button
        type="button"
        role="option"
        aria-selected={selected}
        className={`admin-row principal${selected ? ' selected' : ''}${p.locked ? ' locked' : ''}`}
        onClick={onSelect}
      >
        <span className={`admin-kind ${p.kind}`}>
          {p.kind === 'user' ? <User size={13} /> : <ShieldCheck size={13} />}
        </span>
        <span className="admin-name ellipsis">{p.name}</span>
        <span className="admin-flags">
          <PrincipalBadges t={t} principal={p} />
        </span>
      </button>
    </>
  );
}

function PrincipalDetail({
  tabId,
  context,
  list,
  principal: p,
  onChanged,
  onSelect,
}: {
  tabId: string;
  context: AdminContext;
  list: PrincipalList;
  principal: Principal;
  onChanged: () => void;
  onSelect: (key: string) => void;
}) {
  const t = useT();
  const { provider } = context;
  const [busy, setBusy] = useState(false);
  const [grant, setGrant] = useState('');
  const [admin, setAdmin] = useState(false);
  const [password, setPassword] = useState(false);
  const roles = rolesOf(list, p);
  const members = p.kind === 'role' ? membersOf(list, p) : [];
  const grantable = grantableRoles(list, p);
  const byName = (name: string) =>
    list.principals.find((x) => x.name === name && x.level === p.level);
  const run = async (
    title: string,
    script: Parameters<typeof runAdminScript>[2],
    danger = false,
  ) => {
    setBusy(true);
    try {
      if (await runAdminScript(tabId, title, script, { danger })) onChanged();
    } finally {
      setBusy(false);
    }
  };
  const fact = (label: string, value: ReactNode) =>
    value ? (
      <>
        <dt>{label}</dt>
        <dd>{value}</dd>
      </>
    ) : null;
  const schemaLabel =
    provider === 'oracle'
      ? t('admin.users.fields.tablespace')
      : provider === 'sql-server' && p.level === 'server'
        ? t('admin.users.fields.defaultDatabase')
        : t('admin.users.fields.defaultSchema');

  return (
    <div className="admin-detail-body">
      <h3 className="admin-detail-title">
        {p.kind === 'user' ? <User size={15} /> : <ShieldCheck size={15} />}
        <span className="ellipsis">{p.name}</span>
      </h3>
      <div className="admin-badges">
        <span className="badge">{t(`admin.users.kind.${p.kind}`)}</span>
        {provider === 'sql-server' && (
          <span className="badge">{t(`admin.users.levelBadge.${p.level}`)}</span>
        )}
        <PrincipalBadges t={t} principal={p} />
      </div>
      <dl className="admin-facts">
        {fact(
          t('admin.users.fields.status'),
          p.status && p.status !== 'APPLICATION_ROLE' ? p.status : null,
        )}
        {fact(t('admin.users.fields.created'), p.created)}
        {fact(t('admin.users.fields.lastLogin'), p.lastLogin)}
        {fact(t('admin.users.fields.expires'), p.expires)}
        {fact(t('admin.users.fields.authentication'), p.authentication)}
        {fact(schemaLabel, p.defaultSchema)}
        {fact(t('admin.users.fields.profile'), p.profile)}
        {fact(t('admin.users.fields.login'), p.login)}
      </dl>

      {provider === 'postgres' && (
        <section className="admin-block">
          <h4>{t('admin.users.attributes.title')}</h4>
          <div className="admin-attributes">
            <label className="admin-switch">
              <Switch
                on={p.canLogin}
                disabled={busy}
                label={t('admin.users.attributes.canLogin')}
                onChange={(on) =>
                  void run(
                    t(on ? 'admin.users.unlockTitle' : 'admin.users.lockTitle', { name: p.name }),
                    lockScript(context, p, !on),
                  )
                }
              />
              <span>{t('admin.users.attributes.canLogin')}</span>
            </label>
            {PG_ATTRIBUTES.map((a) => (
              <label key={a} className="admin-switch">
                <Switch
                  on={p.attributes.includes(a)}
                  disabled={busy}
                  label={t(`admin.users.attributes.${a}`)}
                  onChange={(on) =>
                    void run(
                      t('admin.users.attributeTitle', {
                        attribute: t(`admin.users.attributes.${a}`),
                        name: p.name,
                      }),
                      attributeScript(p, a, on),
                      a === 'superuser' && on,
                    )
                  }
                />
                <span>{t(`admin.users.attributes.${a}`)}</span>
              </label>
            ))}
          </div>
        </section>
      )}

      <section className="admin-block">
        <h4>{t('admin.users.roles')}</h4>
        {roles.length === 0 ? (
          <p className="faint">{t('admin.users.noRoles')}</p>
        ) : (
          <div className="admin-tags">
            {roles.map((m) => {
              const role = byName(m.role);
              return (
                <span key={m.role} className="admin-tag">
                  <button
                    type="button"
                    className="admin-tag-name"
                    disabled={!role}
                    onClick={() => role && onSelect(principalKey(role))}
                  >
                    <ShieldCheck size={11} /> {m.role}
                  </button>
                  {m.admin && <span className="faint">{t('admin.users.admin')}</span>}
                  {role && (
                    <button
                      type="button"
                      className="admin-tag-remove"
                      title={t('admin.users.revoke', { role: m.role })}
                      aria-label={t('admin.users.revoke', { role: m.role })}
                      disabled={busy}
                      onClick={() =>
                        void run(
                          t('admin.users.revokeTitle', { role: m.role, member: p.name }),
                          revokeScript(context, role, p),
                        )
                      }
                    >
                      <X size={11} />
                    </button>
                  )}
                </span>
              );
            })}
          </div>
        )}
        {grantable.length > 0 && (
          <div className="admin-grant">
            <Select
              value={grant}
              placeholder={t('admin.users.grantPick')}
              options={grantable.map((r) => ({ value: r.name, label: r.name }))}
              onChange={setGrant}
              aria-label={t('admin.users.grant')}
            />
            {hasAdminOption(provider) && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={admin}
                  onChange={(e) => setAdmin(e.target.checked)}
                />
                {t('admin.users.withAdmin')}
              </label>
            )}
            <button
              type="button"
              className="btn small"
              disabled={!grant || busy}
              onClick={() => {
                const role = byName(grant);
                if (!role) return;
                void run(
                  t('admin.users.grantTitle', { role: role.name, member: p.name }),
                  grantScript(context, role, p, admin),
                ).then(() => setGrant(''));
              }}
            >
              <Plus size={13} /> {t('admin.users.grant')}
            </button>
          </div>
        )}
      </section>

      {p.kind === 'role' && (
        <section className="admin-block">
          <h4>{t('admin.users.members')}</h4>
          {members.length === 0 ? (
            <p className="faint">{t('admin.users.noMembers')}</p>
          ) : (
            <div className="admin-tags">
              {members.map((m) => {
                const member = byName(m.member);
                return (
                  <span key={m.member} className="admin-tag">
                    <button
                      type="button"
                      className="admin-tag-name"
                      disabled={!member}
                      onClick={() => member && onSelect(principalKey(member))}
                    >
                      {member?.kind === 'role' ? <ShieldCheck size={11} /> : <User size={11} />}{' '}
                      {m.member}
                    </button>
                  </span>
                );
              })}
            </div>
          )}
        </section>
      )}

      <div className="admin-actions">
        {canLock(provider, p) && provider !== 'postgres' && (
          <button
            type="button"
            className="btn small"
            disabled={busy}
            onClick={() =>
              void run(
                t(p.locked ? 'admin.users.unlockTitle' : 'admin.users.lockTitle', { name: p.name }),
                lockScript(context, p, !p.locked),
              )
            }
          >
            {p.locked ? <LockOpen size={13} /> : <Lock size={13} />}{' '}
            {t(p.locked ? 'admin.users.unlock' : 'admin.users.lock')}
          </button>
        )}
        {canSetPassword(provider, p) && (
          <button
            type="button"
            className="btn small"
            disabled={busy}
            onClick={() => setPassword(true)}
          >
            <KeyRound size={13} /> {t('admin.users.password')}
          </button>
        )}
        {canExpire(provider, p) && (
          <button
            type="button"
            className="btn small"
            disabled={busy}
            onClick={() =>
              void run(t('admin.users.expireTitle', { name: p.name }), expireScript(context, p))
            }
          >
            <Timer size={13} /> {t('admin.users.expire')}
          </button>
        )}
        <span className="grow" />
        <button
          type="button"
          className="btn small danger"
          disabled={busy}
          onClick={() =>
            void run(t('admin.users.dropTitle', { name: p.name }), dropScript(context, p), true)
          }
        >
          <Trash2 size={13} /> {t('admin.users.drop')}
        </button>
      </div>
      {password && (
        <PasswordDialog
          tabId={tabId}
          context={context}
          principal={p}
          onClose={() => setPassword(false)}
          onDone={() => {
            setPassword(false);
            onChanged();
          }}
        />
      )}
    </div>
  );
}

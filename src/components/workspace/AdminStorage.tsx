import { AnimatePresence, motion } from 'motion/react';
import {
  Database,
  FileCode2,
  FilePlus2,
  FolderTree,
  HardDrive,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Table2,
} from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { useLocale, useT, type Translate as T } from '../../i18n';
import { formatBytes, formatNumber } from '../../lib/checkup/model';
import type { AdminContext, AdminScript } from '../../lib/admin/model';
import {
  MIB,
  addFileScript,
  canAddFile,
  fileDraft,
  fileDraftProblem,
  fileScript,
  fillRatio,
  filesEditable,
  newFileDraft,
  tablespaceTemplate,
  type FileDraft,
  type NewFileDraft,
  type StorageGroup,
  type StorageItem,
  type StorageList,
} from '../../lib/admin/storage';
import {
  loadStorage,
  openAdminScript,
  openAdminTemplate,
  runAdminScript,
} from '../../lib/adminActions';
import { useLoad } from '../../hooks/useLoad';
import { Field, Modal, Segmented, Spinner, Switch } from '../ui';
import { SectionState } from './adminCommon';

/**
 * Stockage du serveur (#110, phase 3) : tablespaces et fichiers d'Oracle, groupes de fichiers de
 * la base courante de SQL Server, tablespaces et bases de PostgreSQL, schémas et tables de
 * MySQL / MariaDB. Les fichiers d'Oracle et de SQL Server s'agrandissent ou s'ajoutent par un
 * script confirmé.
 */
export function StorageSection({ tabId, context }: { tabId: string; context: AdminContext }) {
  const t = useT();
  const locale = useLocale();
  const { data, error, loading, reload } = useLoad(() => loadStorage(tabId));
  const mysql = context.provider === 'mysql' || context.provider === 'mariadb';
  const [search, setSearch] = useState('');
  // Schémas système de MySQL masqués d'office ; SYSTEM et SYSAUX d'Oracle comptent.
  const [system, setSystem] = useState(!mysql);
  const [selected, setSelected] = useState<string | null>(null);
  const groups = useMemo(() => data?.groups ?? [], [data]);
  const shown = useMemo(() => {
    const term = search.trim().toLowerCase();
    return groups.filter(
      (g) =>
        (system || !g.system) &&
        (!term ||
          g.name.toLowerCase().includes(term) ||
          g.items.some((i) => `${i.name} ${i.path ?? ''}`.toLowerCase().includes(term))),
    );
  }, [groups, search, system]);
  const largest = Math.max(1, ...groups.map((g) => g.used ?? 0));
  const group = groups.find((g) => g.id === selected) ?? null;
  const template = tablespaceTemplate(context.provider);
  const total = groups.reduce((sum, g) => sum + (g.size ?? 0), 0);

  return (
    <>
      <div className="admin-toolbar">
        <label className="tree-filter grow">
          <Search size={13} />
          <input
            value={search}
            placeholder={t('admin.storage.search')}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        {groups.some((g) => g.system) && (
          <label className="admin-switch" title={t('admin.storage.systemHint')}>
            <Switch on={system} onChange={setSystem} label={t('admin.storage.system')} />
            <span>{t('admin.storage.system')}</span>
          </label>
        )}
        <span className="faint admin-count">
          {t(`admin.storage.count.${context.provider as 'oracle'}`, { count: shown.length })}
          {total > 0 && ` · ${formatBytes(locale, total)}`}
        </span>
        {template && (
          <button
            type="button"
            className="btn small"
            title={t('admin.scriptHint')}
            onClick={() =>
              openAdminTemplate(
                tabId,
                t(`admin.storage.new.${context.provider as 'oracle'}`),
                template,
              )
            }
          >
            <Plus size={13} /> {t(`admin.storage.new.${context.provider as 'oracle'}`)}
          </button>
        )}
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
      <p className="faint admin-hint">
        {context.provider === 'sql-server'
          ? t('admin.storage.notes.sqlServer', { database: data?.database ?? '' })
          : t(`admin.storage.notes.${context.provider as 'oracle'}`)}
      </p>
      <SectionState
        t={t}
        provider={context.provider}
        loading={loading}
        error={error}
        hasData={!!data}
        hint={t(`admin.storage.requires.${context.provider as 'oracle'}`)}
      />
      {data && (
        <div className="admin-split">
          <div className="admin-list" role="listbox" aria-label={t('admin.sections.storage')}>
            {shown.length === 0 && (
              <div className="faint admin-none">{t('admin.storage.none')}</div>
            )}
            {shown.map((g, i) => (
              <GroupRow
                key={g.id}
                t={t}
                group={g}
                largest={largest}
                index={i}
                selected={g.id === selected}
                onSelect={() => setSelected(g.id)}
              />
            ))}
          </div>
          <div className="admin-detail">
            <AnimatePresence mode="wait" initial={false}>
              {group ? (
                <motion.div
                  key={group.id}
                  initial={{ opacity: 0, x: 8 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.14 }}
                >
                  <GroupDetail
                    tabId={tabId}
                    context={context}
                    storage={data}
                    group={group}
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
                  {t('admin.storage.select')}
                </motion.p>
              )}
            </AnimatePresence>
          </div>
        </div>
      )}
    </>
  );
}

/** Groupes sans limite connue (schémas, tablespaces de PostgreSQL) : barre relative au plus gros. */
const relative = (g: Pick<StorageGroup, 'kind'>) => g.kind === 'schema' || g.kind === 'tablespace';

/** Part occupée et sa teinte : alerte à 85 %, critique à 95 %. */
function barOf(entry: Pick<StorageGroup, 'used' | 'size' | 'max'>, largest?: number) {
  const ratio =
    largest !== undefined ? (entry.used !== null ? entry.used / largest : null) : fillRatio(entry);
  const tone =
    largest !== undefined || ratio === null
      ? 'neutral'
      : ratio >= 0.95
        ? 'critical'
        : ratio >= 0.85
          ? 'high'
          : 'normal';
  return { ratio, tone };
}

function UsageBar({
  ratio,
  tone,
  delay = 0,
  large = false,
}: {
  ratio: number | null;
  tone: string;
  delay?: number;
  large?: boolean;
}) {
  return (
    <span className={`admin-bar ${tone}${large ? ' large' : ''}`}>
      {ratio !== null && (
        // Astuce React : `motion` anime la largeur depuis 0 au montage, puis à chaque relecture.
        <motion.span
          className="admin-bar-fill"
          initial={{ width: 0 }}
          animate={{ width: `${Math.max(ratio * 100, ratio > 0 ? 1.5 : 0)}%` }}
          transition={{ duration: 0.5, delay, ease: 'easeOut' }}
        />
      )}
    </span>
  );
}

const GROUP_ICONS: Record<StorageGroup['kind'], ReactNode> = {
  permanent: <HardDrive size={13} />,
  temporary: <HardDrive size={13} />,
  undo: <HardDrive size={13} />,
  log: <FileCode2 size={13} />,
  filegroup: <FolderTree size={13} />,
  tablespace: <HardDrive size={13} />,
  schema: <Database size={13} />,
};

function GroupRow({
  t,
  group: g,
  largest,
  index,
  selected,
  onSelect,
}: {
  t: T;
  group: StorageGroup;
  largest: number;
  index: number;
  selected: boolean;
  onSelect: () => void;
}) {
  const locale = useLocale();
  const { ratio, tone } = barOf(g, relative(g) ? largest : undefined);
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      className={`admin-row storage${selected ? ' selected' : ''}`}
      onClick={onSelect}
    >
      <span className={`admin-kind ${g.kind}`}>{GROUP_ICONS[g.kind]}</span>
      <span className="admin-storage-name">
        <span className="admin-name ellipsis">{g.name}</span>
        <span className="faint admin-storage-kind">
          {t(`admin.storage.kinds.${g.kind}`)}
          {g.status && !/^(online|available)$/i.test(g.status) ? ` · ${g.status}` : ''}
        </span>
      </span>
      <UsageBar ratio={ratio} tone={tone} delay={Math.min(index, 12) * 0.03} />
      <span className="admin-value admin-storage-size">
        <UsageText t={t} locale={locale} entry={g} compact />
      </span>
    </button>
  );
}

/** « 120 Mo / 2 Go » ; sans limite connue, la taille seule. */
function UsageText({
  t,
  locale,
  entry,
  unlimited = false,
  compact = false,
}: {
  t: T;
  locale: string;
  entry: Pick<StorageGroup, 'used' | 'size' | 'max'>;
  unlimited?: boolean;
  compact?: boolean;
}) {
  const bytes = (v: number) => formatBytes(locale, v);
  const { used, size, max } = entry;
  if (used === null && size === null) return <span className="faint">—</span>;
  if (used === null) return <>{bytes(size ?? 0)}</>;
  const limit = max ?? (unlimited ? null : size);
  const percent =
    limit && limit !== used ? ` (${formatNumber(locale, (used / limit) * 100, 0)} %)` : '';
  if (compact)
    return <>{limit && limit !== used ? `${bytes(used)} / ${bytes(limit)}` : bytes(used)}</>;
  return (
    <>
      {limit && limit !== used
        ? t('admin.storage.usage', { used: bytes(used), limit: bytes(limit) }) + percent
        : bytes(used)}
      {unlimited && ` · ${t('admin.storage.unlimited')}`}
    </>
  );
}

function GroupDetail({
  tabId,
  context,
  storage,
  group: g,
  onChanged,
}: {
  tabId: string;
  context: AdminContext;
  storage: StorageList;
  group: StorageGroup;
  onChanged: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const [editing, setEditing] = useState<StorageItem | null>(null);
  const [adding, setAdding] = useState(false);
  const editable = filesEditable(context.provider);
  const unlimited = g.items.some((i) => i.unlimited);
  const { ratio, tone } = barOf(relative(g) ? { ...g, max: null, size: g.used } : g);
  const largestItem = Math.max(1, ...g.items.map((i) => i.size ?? 0));
  const items = useMemo(
    () =>
      g.kind === 'schema' || g.kind === 'tablespace'
        ? [...g.items].sort((a, b) => (b.size ?? 0) - (a.size ?? 0))
        : g.items,
    [g],
  );
  const fact = (label: string, value: ReactNode) =>
    value ? (
      <>
        <dt>{label}</dt>
        <dd>{value}</dd>
      </>
    ) : null;

  return (
    <div className="admin-detail-body">
      <h3 className="admin-detail-title">
        {GROUP_ICONS[g.kind]}
        <span className="ellipsis">{g.name}</span>
      </h3>
      <div className="admin-badges">
        <span className="badge">{t(`admin.storage.kinds.${g.kind}`)}</span>
        {g.status && (
          <span className={`badge${/^(online|available)$/i.test(g.status) ? ' ok' : ' warn'}`}>
            {g.status}
          </span>
        )}
        {g.bigfile && <span className="badge">BIGFILE</span>}
        {g.system && <span className="badge">{t('admin.storage.systemBadge')}</span>}
      </div>
      {!relative(g) && (
        <div className="admin-usage">
          <UsageBar ratio={ratio} tone={tone} large />
          <span className="admin-usage-text">
            <UsageText t={t} locale={locale} entry={g} unlimited={unlimited && g.max === null} />
          </span>
        </div>
      )}
      <dl className="admin-facts">
        {fact(t('admin.storage.fields.used'), g.used !== null ? formatBytes(locale, g.used) : null)}
        {fact(
          t('admin.storage.fields.allocated'),
          !relative(g) && g.size !== null ? formatBytes(locale, g.size) : null,
        )}
        {fact(
          t('admin.storage.fields.max'),
          g.max !== null
            ? formatBytes(locale, g.max)
            : unlimited
              ? t('admin.storage.unlimited')
              : null,
        )}
        {fact(t('admin.storage.fields.owner'), g.owner)}
        {context.provider === 'postgres' &&
          fact(
            t('admin.storage.fields.location'),
            g.location ? (
              <span className="admin-code">{g.location}</span>
            ) : (
              t(g.name === 'pg_global' ? 'admin.storage.globalDir' : 'admin.storage.dataDir')
            ),
          )}
      </dl>

      <section className="admin-block">
        <h4>{t(`admin.storage.items.${context.provider as 'oracle'}`)}</h4>
        {items.length === 0 ? (
          <p className="faint">{t('admin.storage.noItems')}</p>
        ) : (
          <ul className="admin-files">
            {items.map((item) => (
              <ItemRow
                key={item.id}
                t={t}
                locale={locale}
                item={item}
                largest={largestItem}
                onEdit={editable && item.path ? () => setEditing(item) : undefined}
              />
            ))}
          </ul>
        )}
        {g.kind === 'schema' && items.length >= 1000 && (
          <p className="faint">{t('admin.storage.truncated')}</p>
        )}
      </section>
      {canAddFile(context.provider, g) && (
        <div className="admin-actions">
          <button type="button" className="btn small" onClick={() => setAdding(true)}>
            <FilePlus2 size={13} /> {t('admin.storage.addFile')}
          </button>
        </div>
      )}
      {editing && (
        <FileDialog
          tabId={tabId}
          context={context}
          storage={storage}
          item={editing}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            onChanged();
          }}
        />
      )}
      {adding && (
        <AddFileDialog
          tabId={tabId}
          context={context}
          storage={storage}
          group={g}
          onClose={() => setAdding(false)}
          onDone={() => {
            setAdding(false);
            onChanged();
          }}
        />
      )}
    </div>
  );
}

function growthText(t: T, locale: string, item: StorageItem): string | null {
  if (!item.growth) return null;
  if (item.growth.percent !== undefined)
    return t('admin.storage.growthPercent', { value: item.growth.percent });
  if (item.growth.bytes !== undefined)
    return t('admin.storage.growthBy', { value: formatBytes(locale, item.growth.bytes) });
  return t('admin.storage.growthOff');
}

function ItemRow({
  t,
  locale,
  item,
  largest,
  onEdit,
}: {
  t: T;
  locale: string;
  item: StorageItem;
  largest: number;
  onEdit?: () => void;
}) {
  const file = item.kind === 'data' || item.kind === 'temp' || item.kind === 'log';
  const { ratio, tone } = file
    ? barOf({ used: item.used, size: item.size, max: item.unlimited ? null : item.max })
    : barOf({ used: item.size, size: null, max: null }, largest);
  const details = [
    file ? growthText(t, locale, item) : null,
    item.engine,
    item.rows !== undefined && item.rows !== null
      ? t('admin.storage.rows', { count: item.rows })
      : null,
    item.free ? t('admin.storage.free', { value: formatBytes(locale, item.free) }) : null,
    item.status && !/^(online|available)$/i.test(item.status) ? item.status : null,
  ].filter(Boolean);
  return (
    <li className="admin-file">
      <div className="admin-file-head">
        {item.kind === 'table' ? (
          <Table2 size={12} />
        ) : item.kind === 'database' ? (
          <Database size={12} />
        ) : null}
        <span className="admin-code ellipsis" title={item.path ?? item.name}>
          {item.logical ?? item.path ?? item.name}
        </span>
        {onEdit && (
          <button
            type="button"
            className="icon-btn"
            title={t('admin.storage.edit')}
            aria-label={t('admin.storage.edit')}
            onClick={onEdit}
          >
            <Pencil size={12} />
          </button>
        )}
      </div>
      {item.logical && item.path && (
        <span className="faint admin-code admin-file-path ellipsis" title={item.path}>
          {item.path}
        </span>
      )}
      <UsageBar ratio={ratio} tone={tone} />
      <span className="admin-file-facts">
        <span>
          {file ? (
            <UsageText
              t={t}
              locale={locale}
              entry={{ used: item.used, size: item.size, max: item.unlimited ? null : item.max }}
              unlimited={item.unlimited}
            />
          ) : item.size !== null ? (
            formatBytes(locale, item.size)
          ) : (
            '—'
          )}
        </span>
        {details.length > 0 && <span className="faint">{details.join(' · ')}</span>}
      </span>
    </li>
  );
}

/* ── Fenêtres ───────────────────────────────────────────────────────────── */

const numberOf = (value: string) => {
  const n = Number(value.replace(',', '.'));
  return value.trim() === '' || !Number.isFinite(n) ? null : n;
};

/** Pas de croissance et maximum, communs aux deux fenêtres. */
function GrowthFields({
  allowPercent,
  autoextend,
  next,
  percent,
  max,
  onChange,
}: {
  /** Croissance en pour cent possible (SQL Server). */
  allowPercent: boolean;
  autoextend: boolean;
  next: string;
  percent: boolean;
  max: string | null;
  onChange: (patch: {
    autoextend?: boolean;
    next?: string;
    percent?: boolean;
    max?: string | null;
  }) => void;
}) {
  const t = useT();
  return (
    <>
      <label className="check">
        <input
          type="checkbox"
          checked={autoextend}
          onChange={(e) => onChange({ autoextend: e.target.checked })}
        />
        {t('admin.storage.dialogs.autoextend')}
      </label>
      {autoextend && (
        <div className="admin-form-row growth">
          <Field label={t('admin.storage.dialogs.next')}>
            <div className="admin-unit">
              <input
                className="input"
                type="number"
                min={1}
                value={next}
                onChange={(e) => onChange({ next: e.target.value })}
              />
              {allowPercent ? (
                <Segmented
                  value={percent ? 'percent' : 'mb'}
                  options={[
                    { value: 'mb', label: t('admin.storage.dialogs.mb') },
                    { value: 'percent', label: '%' },
                  ]}
                  onChange={(v) => onChange({ percent: v === 'percent' })}
                />
              ) : (
                <span className="faint">{t('admin.storage.dialogs.mb')}</span>
              )}
            </div>
          </Field>
          <Field label={t('admin.storage.dialogs.max')}>
            <div className="admin-unit">
              <input
                className="input"
                type="number"
                min={1}
                disabled={max === null}
                value={max ?? ''}
                placeholder={max === null ? t('admin.storage.unlimited') : ''}
                onChange={(e) => onChange({ max: e.target.value })}
              />
              <label className="check">
                <input
                  type="checkbox"
                  checked={max === null}
                  onChange={(e) => onChange({ max: e.target.checked ? null : '' })}
                />
                {t('admin.storage.unlimited')}
              </label>
            </div>
          </Field>
        </div>
      )}
    </>
  );
}

function DialogFooter({
  t,
  busy,
  ready,
  label,
  onClose,
  onScript,
  onRun,
}: {
  t: T;
  busy: boolean;
  ready: boolean;
  label: string;
  onClose: () => void;
  onScript: () => void;
  onRun: () => void;
}) {
  return (
    <>
      <button
        type="button"
        className="btn"
        disabled={!ready}
        title={t('admin.scriptHint')}
        onClick={onScript}
      >
        <FileCode2 size={13} /> {t('admin.script')}
      </button>
      <span className="grow" />
      <button type="button" className="btn" onClick={onClose}>
        {t('common.cancel')}
      </button>
      <button type="button" className="btn primary" disabled={!ready || busy} onClick={onRun}>
        {busy && <Spinner size={13} />} {label}
      </button>
    </>
  );
}

/** Taille, croissance et maximum d'un fichier ; seul ce qui change part dans le script. */
function FileDialog({
  tabId,
  context,
  storage,
  item,
  onClose,
  onDone,
}: {
  tabId: string;
  context: AdminContext;
  storage: StorageList;
  item: StorageItem;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const initial = fileDraft(item);
  const [size, setSize] = useState('');
  const [autoextend, setAutoextend] = useState(initial.autoextend);
  const [next, setNext] = useState(String(initial.next ?? 64));
  const [percent, setPercent] = useState(!!initial.nextPercent);
  const [max, setMax] = useState<string | null>(initial.max === null ? null : String(initial.max));
  const [busy, setBusy] = useState(false);
  const draft: FileDraft = {
    size: numberOf(size),
    autoextend,
    next: numberOf(next),
    nextPercent: percent,
    max: max === null ? null : numberOf(max),
  };
  const problem =
    max !== null && draft.max === null && autoextend
      ? 'max'
      : fileDraftProblem(context.provider, item, draft);
  const script = fileScript(context, storage, item, draft);
  const ready = !problem && script.statements.length > 0;
  const title = t('admin.storage.editTitle', {
    // Oracle : pas de nom logique, le nom du fichier sans son dossier.
    name: item.logical ?? item.name.replace(/^.*[/\\]/, ''),
  });
  const apply = async () => {
    setBusy(true);
    try {
      if (await runAdminScript(tabId, title, script)) onDone();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      icon={<HardDrive size={18} />}
      width={500}
      className="admin-file-dialog"
      footer={
        <DialogFooter
          t={t}
          busy={busy}
          ready={ready}
          label={t('admin.storage.dialogs.apply')}
          onClose={onClose}
          onScript={() => openAdminScript(tabId, title, script)}
          onRun={() => void apply()}
        />
      }
    >
      <div className="admin-form">
        <p className="faint admin-code admin-file-path">{item.path}</p>
        <Field
          label={t('admin.storage.dialogs.size')}
          help={t('admin.storage.dialogs.sizeHelp', {
            size: item.size !== null ? formatBytes(locale, item.size) : '—',
          })}
        >
          <div className="admin-unit">
            <input
              className="input"
              type="number"
              min={1}
              autoFocus
              value={size}
              placeholder={item.size !== null ? String(Math.round(item.size / MIB)) : ''}
              onChange={(e) => setSize(e.target.value)}
            />
            <span className="faint">{t('admin.storage.dialogs.mb')}</span>
          </div>
        </Field>
        <GrowthFields
          allowPercent={context.provider === 'sql-server'}
          autoextend={autoextend}
          next={next}
          percent={percent}
          max={max}
          onChange={(p) => {
            if (p.autoextend !== undefined) setAutoextend(p.autoextend);
            if (p.next !== undefined) setNext(p.next);
            if (p.percent !== undefined) setPercent(p.percent);
            if (p.max !== undefined) setMax(p.max);
          }}
        />
        {problem && <span className="field-error">{t(`admin.storage.problems.${problem}`)}</span>}
      </div>
    </Modal>
  );
}

/** Nouveau fichier d'un tablespace ou d'un groupe de fichiers. */
function AddFileDialog({
  tabId,
  context,
  storage,
  group,
  onClose,
  onDone,
}: {
  tabId: string;
  context: AdminContext;
  storage: StorageList;
  group: StorageGroup;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useT();
  const proposed = useMemo(
    () => newFileDraft(context.provider, group, storage),
    [context.provider, group, storage],
  );
  const [path, setPath] = useState(proposed.path);
  const [logical, setLogical] = useState(proposed.logical);
  const [size, setSize] = useState(String(proposed.size));
  const [autoextend, setAutoextend] = useState(proposed.autoextend);
  const [next, setNext] = useState(String(proposed.next));
  const [max, setMax] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sqlServer = context.provider === 'sql-server';
  const draft: NewFileDraft = {
    path,
    logical,
    size: numberOf(size) ?? 0,
    autoextend,
    next: numberOf(next) ?? 0,
    max: max === null ? null : numberOf(max),
  };
  const ready =
    draft.size > 0 &&
    (!autoextend || (draft.next > 0 && (max === null || (draft.max ?? 0) >= draft.size))) &&
    (!sqlServer || (!!path.trim() && !!logical.trim()));
  const script: AdminScript = addFileScript(context, storage, group, draft);
  const title = t('admin.storage.addTitle', { name: group.name });
  const add = async () => {
    setBusy(true);
    try {
      if (await runAdminScript(tabId, title, script)) onDone();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      icon={<FilePlus2 size={18} />}
      width={540}
      className="admin-add-file-dialog"
      footer={
        <DialogFooter
          t={t}
          busy={busy}
          ready={ready}
          label={t('admin.storage.dialogs.add')}
          onClose={onClose}
          onScript={() => openAdminScript(tabId, title, script)}
          onRun={() => void add()}
        />
      }
    >
      <div className="admin-form">
        <Field
          label={t('admin.storage.dialogs.path')}
          help={sqlServer ? undefined : t('admin.storage.dialogs.pathHelp')}
        >
          <input
            className="input admin-code"
            spellCheck={false}
            value={path}
            onChange={(e) => setPath(e.target.value)}
          />
        </Field>
        <div className={sqlServer ? 'admin-form-row' : undefined}>
          {sqlServer && (
            <Field label={t('admin.storage.dialogs.logical')}>
              <input
                className="input admin-code"
                spellCheck={false}
                value={logical}
                onChange={(e) => setLogical(e.target.value)}
              />
            </Field>
          )}
          <Field label={t('admin.storage.dialogs.initialSize')}>
            <div className="admin-unit">
              <input
                className="input"
                type="number"
                min={1}
                value={size}
                onChange={(e) => setSize(e.target.value)}
              />
              <span className="faint">{t('admin.storage.dialogs.mb')}</span>
            </div>
          </Field>
        </div>
        <GrowthFields
          allowPercent={false}
          autoextend={autoextend}
          next={next}
          percent={false}
          max={max}
          onChange={(p) => {
            if (p.autoextend !== undefined) setAutoextend(p.autoextend);
            if (p.next !== undefined) setNext(p.next);
            if (p.max !== undefined) setMax(p.max);
          }}
        />
      </div>
    </Modal>
  );
}

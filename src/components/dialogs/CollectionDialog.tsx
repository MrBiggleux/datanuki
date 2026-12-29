import {
  ArrowLeft,
  Check,
  Copy,
  Ellipsis,
  FolderOpen,
  KeyRound,
  LockKeyhole,
  LogOut,
  RefreshCw,
  Search,
  Trash2,
  TriangleAlert,
  Unlock,
  Upload,
  UsersRound,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { currentLocale, useT } from '../../i18n';
import { isEngineError } from '../../i18n/errors';
import { backend } from '../../lib/backend';
import { DEMO_COLLECTION_PASSPHRASE } from '../../lib/backend/demoCollection';
import { connectionTarget } from '../../lib/format';
import {
  collectionRows,
  ENTRY_STATES,
  publishable,
  type CollectionRow,
  type EntryState,
} from '../../lib/receivedConnections';
import { generatePassphrase, MIN_PASSPHRASE, uniqueNames } from '../../lib/share';
import type { SavedConnection } from '../../lib/types';
import { useCollection } from '../../store/collection';
import { useConnections } from '../../store/connections';
import { useSettings } from '../../store/settings';
import { notify } from '../../store/toasts';
import { confirm } from '../../store/ui';
import { openMenuBelow } from '../Menu';
import { ProviderBadge } from '../objectIcons';
import { Empty, Field, Modal, Setting, Spinner, Switch } from '../ui';
import { ReceivedChanges } from './ReceivedChanges';

type View = 'list' | 'publish' | 'passphrase';

/** Le dossier est choisi ; sa collection est lue aussitôt (`App` suit le réglage). */
async function chooseFolder(title: string) {
  const dir = await backend.pickDirectory(title);
  if (dir) useSettings.getState().set({ teamConnections: dir });
}

const dirOf = () => useSettings.getState().teamConnections.trim();

/** Relit la collection et les connexions du poste, après une publication ou une reprise. */
const reload = () =>
  Promise.all([useConnections.getState().load(), useCollection.getState().load()]);

/**
 * Collection d'équipe : connexions partagées dans un dossier et chiffrées par une phrase de passe
 * (moteur : `collection.rs`). On y prend celles qui manquent ou qui ont changé, et on y publie les
 * siennes ; rien n'est appliqué sans un clic.
 */
export function CollectionDialog({
  publish,
  onClose,
}: {
  publish?: string[];
  onClose: () => void;
}) {
  const t = useT();
  const dir = useSettings((s) => s.teamConnections.trim());
  const view = useCollection((s) => s.view);
  const error = useCollection((s) => s.error);
  const loading = useCollection((s) => s.loading);
  const [step, setStep] = useState<View>(publish ? 'publish' : 'list');
  const open = !!view?.exists && !view.locked;

  useEffect(() => {
    void useCollection.getState().load();
  }, []);
  // Vue dans cette fenêtre : ce n'est plus une nouveauté pour l'accueil.
  useEffect(() => {
    if (open) return () => useCollection.getState().markSeen();
  }, [open]);

  if (!dir)
    return (
      <Shell onClose={onClose}>
        <p className="muted share-intro">{t('collection.intro')}</p>
        <button
          type="button"
          className="btn primary collection-start"
          onClick={() => void chooseFolder(t('collection.chooseFolder'))}
        >
          <FolderOpen size={14} /> {t('collection.chooseFolder')}
        </button>
      </Shell>
    );
  if (error)
    return (
      <Shell onClose={onClose} dir={dir}>
        <Empty icon={<TriangleAlert size={26} />} title={t('collection.readFailed')}>
          <button
            type="button"
            className="btn"
            onClick={() => void useCollection.getState().load()}
          >
            <RefreshCw size={14} /> {t('collection.retry')}
          </button>
        </Empty>
      </Shell>
    );
  if (!view)
    return (
      <Shell onClose={onClose} dir={dir}>
        <div className="collection-loading">{loading && <Spinner size={18} />}</div>
      </Shell>
    );
  if (!view.exists || view.locked)
    // `key` : un autre dossier repart d'une saisie vierge.
    return <PassphraseStep key={dir} mode={view.exists ? 'unlock' : 'create'} onClose={onClose} />;
  if (step === 'passphrase')
    return <PassphraseStep mode="change" onClose={onClose} onDone={() => setStep('list')} />;
  if (step === 'publish')
    return <PublishStep initial={publish} onClose={onClose} onBack={() => setStep('list')} />;
  return <CollectionList onClose={onClose} onStep={setStep} loading={loading} />;
}

/** Cadre commun des étapes : titre, dossier, boutons. */
function Shell({
  dir,
  actions,
  footer,
  onClose,
  children,
}: {
  dir?: string;
  actions?: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  const t = useT();
  return (
    <Modal
      open
      title={t('collection.title')}
      icon={<UsersRound size={16} />}
      onClose={onClose}
      width={760}
      className="collection-dialog"
      footer={
        footer ?? (
          <>
            <span className="grow" />
            <button type="button" className="btn" onClick={onClose}>
              {t('common.close')}
            </button>
          </>
        )
      }
    >
      {dir && (
        <div className="collection-folder">
          <FolderOpen size={14} className="faint" />
          <span className="mono ellipsis grow" title={dir}>
            {dir}
          </span>
          {actions ?? (
            <button
              type="button"
              className="btn small"
              onClick={() => void chooseFolder(t('collection.chooseFolder'))}
            >
              {t('collection.changeFolder')}
            </button>
          )}
        </div>
      )}
      {children}
    </Modal>
  );
}

/** Créer la collection, l'ouvrir avec la phrase de l'équipe, ou changer cette phrase. */
function PassphraseStep({
  mode,
  onClose,
  onDone,
}: {
  mode: 'create' | 'unlock' | 'change';
  onClose: () => void;
  onDone?: () => void;
}) {
  const t = useT();
  const dir = dirOf();
  // Une phrase est proposée à qui la choisit ; à qui ouvre, elle est demandée.
  const [passphrase, setPassphrase] = useState(() =>
    mode === 'unlock' ? '' : generatePassphrase(),
  );
  const [busy, setBusy] = useState(false);
  const short = [...passphrase].length < (mode === 'unlock' ? 1 : MIN_PASSPHRASE);

  const run = async () => {
    setBusy(true);
    try {
      if (mode === 'change') await backend.changeCollectionPassphrase(dir, passphrase);
      else await backend.openCollection(dir, passphrase, mode === 'create');
      if (mode !== 'unlock')
        notify.success(t(mode === 'create' ? 'collection.created' : 'collection.changed'));
      await useCollection.getState().load();
      onDone?.();
    } catch (error) {
      const wrong = isEngineError(error) && error.code === 'wrongPassword';
      notify.error(
        t(
          mode === 'create'
            ? 'collection.createFailed'
            : mode === 'change'
              ? 'collection.changeFailed'
              : 'collection.unlockFailed',
        ),
        wrong ? t('collection.wrongPassphrase') : error,
      );
      setBusy(false);
    }
  };

  return (
    <Shell
      dir={dir}
      onClose={onClose}
      footer={
        <>
          {onDone && (
            <button type="button" className="btn" onClick={onDone}>
              <ArrowLeft size={14} /> {t('collection.back')}
            </button>
          )}
          <span className="grow" />
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={busy || short}
            onClick={() => void run()}
          >
            {busy ? (
              <Spinner size={13} />
            ) : mode === 'unlock' ? (
              <Unlock size={14} />
            ) : (
              <LockKeyhole size={14} />
            )}{' '}
            {t(
              mode === 'create'
                ? 'collection.create'
                : mode === 'change'
                  ? 'collection.change'
                  : 'collection.unlock',
            )}
          </button>
        </>
      }
    >
      <h4 className="collection-title">
        {t(
          mode === 'create'
            ? 'collection.createTitle'
            : mode === 'change'
              ? 'collection.changeTitle'
              : 'collection.unlockTitle',
        )}
      </h4>
      <p className="muted share-intro">
        {t(
          mode === 'create'
            ? 'collection.createText'
            : mode === 'change'
              ? 'collection.changeText'
              : 'collection.unlockText',
        )}
      </p>
      <Field
        label={t('collection.passphrase')}
        help={mode === 'unlock' ? undefined : t('share.passphraseHint', { min: MIN_PASSPHRASE })}
      >
        <div className="share-passphrase">
          <KeyRound size={14} className="faint" />
          <input
            className="input mono"
            type={mode === 'unlock' ? 'password' : 'text'}
            value={passphrase}
            autoComplete="off"
            spellCheck={false}
            autoFocus
            onChange={(e) => setPassphrase(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !busy && !short) void run();
            }}
          />
          {mode !== 'unlock' && (
            <>
              <button
                type="button"
                className="icon-btn"
                title={t('share.copyPassphrase')}
                aria-label={t('share.copyPassphrase')}
                onClick={() =>
                  void navigator.clipboard
                    .writeText(passphrase)
                    .then(() => notify.flash(t('share.passphraseCopied')))
                }
              >
                <Copy size={14} />
              </button>
              <button
                type="button"
                className="icon-btn"
                title={t('share.regenerate')}
                aria-label={t('share.regenerate')}
                onClick={() => setPassphrase(generatePassphrase())}
              >
                <RefreshCw size={14} />
              </button>
            </>
          )}
        </div>
      </Field>
      {mode === 'unlock' && backend.kind === 'demo' && (
        <p className="faint">
          {t('collection.demoPassphrase', { passphrase: DEMO_COLLECTION_PASSPHRASE })}
        </p>
      )}
    </Shell>
  );
}

const matches = (query: string, c: SavedConnection | CollectionRow['entry']['config']) => {
  const wanted = query.trim().toLowerCase();
  const target = connectionTarget({ ...c, hasPassword: false });
  return (
    !wanted || [c.name, target, c.folder ?? ''].some((text) => text.toLowerCase().includes(wanted))
  );
};

function Filter({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const t = useT();
  return (
    <label className="collection-filter">
      <Search size={13} className="faint" />
      <input
        className="input"
        value={value}
        placeholder={t('collection.filter')}
        aria-label={t('collection.filter')}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

/** Contenu de la collection, par état ; les mises à jour sont cochées d'avance. */
function CollectionList({
  loading,
  onStep,
  onClose,
}: {
  loading: boolean;
  onStep: (step: View) => void;
  onClose: () => void;
}) {
  const t = useT();
  const dir = dirOf();
  const view = useCollection((s) => s.view);
  const list = useConnections((s) => s.list);
  const rows = useMemo(() => collectionRows(view?.entries ?? [], list), [view, list]);
  const [query, setQuery] = useState('');
  // Choix de l'utilisateur seulement ; sans choix, une mise à jour est cochée. Astuce React :
  // garder ce qui diffère du défaut évite de recopier la liste dans l'état à chaque lecture.
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const canTake = (r: CollectionRow) => r.state === 'update' || r.state === 'new';
  const ticked = (r: CollectionRow) => canTake(r) && (ticks[r.entry.id] ?? r.state === 'update');
  const shown = rows.filter((r) => matches(query, r.entry.config));
  const chosen = rows.filter(ticked);

  const take = async (picked: CollectionRow[]) => {
    setBusy(true);
    try {
      const names = uniqueNames(
        picked.map((r) => r.entry.config.name),
        list.map((c) => c.name),
      );
      const { saved, failed } = await backend.takeConnections(
        dir,
        picked.map((r, i) => ({
          id: r.entry.id,
          ...(r.local ? { replace: r.local.id } : { name: names[i] }),
        })),
      );
      await reload();
      for (const { name, error } of failed)
        notify.error(t('collection.takeFailedFor', { name }), error);
      if (saved.length)
        notify.success(
          t('collection.taken', { count: saved.length }),
          saved.map((c) => c.name).join(', '),
        );
    } catch (error) {
      notify.error(t('collection.takeFailed'), error);
    } finally {
      setBusy(false);
    }
  };

  const remove = (row: CollectionRow) =>
    confirm({
      title: t('collection.removeTitle', { name: row.entry.config.name }),
      message: t('collection.removeText'),
      confirm: t('collection.removeConfirm'),
      danger: true,
      onConfirm: async () => {
        try {
          await backend.removeFromCollection(dir, [row.entry.id]);
          await useCollection.getState().load();
          notify.success(t('collection.removed', { name: row.entry.config.name }));
        } catch (error) {
          notify.error(t('collection.removeFailed'), error);
        }
      },
    });

  const forget = () =>
    confirm({
      title: t('collection.forgetTitle'),
      message: t('collection.forgetText'),
      confirm: t('collection.forgetConfirm'),
      onConfirm: async () => {
        // Dossier injoignable : le réglage est retiré quand même.
        await backend.forgetCollection(dir).catch(() => {});
        useSettings.getState().set({ teamConnections: '' });
      },
    });

  return (
    <Shell
      dir={dir}
      onClose={onClose}
      actions={
        <>
          <button
            type="button"
            className="icon-btn"
            title={t('collection.refresh')}
            aria-label={t('collection.refresh')}
            onClick={() => void useCollection.getState().load()}
          >
            <RefreshCw size={14} className={loading ? 'spinning' : ''} />
          </button>
          <button
            type="button"
            className="icon-btn"
            title={t('collection.more')}
            aria-label={t('collection.more')}
            aria-haspopup="menu"
            onClick={(e) =>
              openMenuBelow(e.currentTarget, [
                {
                  label: t('collection.changePassphrase'),
                  icon: <KeyRound size={15} />,
                  onClick: () => onStep('passphrase'),
                },
                {
                  label: t('collection.changeFolder'),
                  icon: <FolderOpen size={15} />,
                  onClick: () => void chooseFolder(t('collection.chooseFolder')),
                },
                '-',
                {
                  label: t('collection.forget'),
                  icon: <LogOut size={15} />,
                  onClick: forget,
                },
              ])
            }
          >
            <Ellipsis size={15} />
          </button>
        </>
      }
      footer={
        <>
          <button type="button" className="btn" onClick={() => onStep('publish')}>
            <Upload size={14} /> {t('collection.publish')}
          </button>
          <span className="grow" />
          <button type="button" className="btn" onClick={onClose}>
            {t('common.close')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={busy || !chosen.length}
            onClick={() => void take(chosen)}
          >
            {busy ? <Spinner size={13} /> : <Check size={14} />}{' '}
            {chosen.length
              ? t('collection.takeCount', { count: chosen.length })
              : t('collection.take')}
          </button>
        </>
      }
    >
      {!!view?.unreadable && (
        <p className="collection-warning">
          <TriangleAlert size={14} /> {t('collection.unreadable', { count: view.unreadable })}
        </p>
      )}
      {!rows.length ? (
        <Empty icon={<UsersRound size={26} />} title={t('collection.empty')}>
          {t('collection.emptyText')}
        </Empty>
      ) : (
        <>
          {rows.length > 6 && <Filter value={query} onChange={setQuery} />}
          {!shown.length && <p className="faint">{t('collection.noMatch')}</p>}
          <div className="collection-groups modal-grow">
            {ENTRY_STATES.map((state) => {
              const inside = shown.filter((r) => r.state === state);
              return (
                inside.length > 0 && (
                  <Group
                    key={state}
                    state={state}
                    rows={inside}
                    ticked={ticked}
                    tick={(picked, on) =>
                      setTicks((all) => ({
                        ...all,
                        ...Object.fromEntries(picked.map((r) => [r.entry.id, on])),
                      }))
                    }
                    onTake={(row) => void take([row])}
                    onPublish={(row) => void publishRows(t, [row], false)}
                    onRemove={remove}
                    busy={busy}
                  />
                )
              );
            })}
          </div>
        </>
      )}
    </Shell>
  );
}

function Group({
  state,
  rows,
  ticked,
  tick,
  onTake,
  onPublish,
  onRemove,
  busy,
}: {
  state: EntryState;
  rows: CollectionRow[];
  ticked: (row: CollectionRow) => boolean;
  tick: (rows: CollectionRow[], on: boolean) => void;
  onTake: (row: CollectionRow) => void;
  onPublish: (row: CollectionRow) => void;
  onRemove: (row: CollectionRow) => void;
  busy: boolean;
}) {
  const t = useT();
  const choice = state === 'update' || state === 'new';
  const on = rows.filter(ticked).length;
  return (
    <section className="collection-group">
      <label className="collection-group-head" title={t(`collection.stateHints.${state}`)}>
        {choice && (
          <input
            type="checkbox"
            checked={on === rows.length}
            ref={(box) => {
              if (box) box.indeterminate = on > 0 && on < rows.length;
            }}
            onChange={(e) => tick(rows, e.target.checked)}
          />
        )}
        <h4>{t(`collection.states.${state}`)}</h4>
        <span className="badge">{rows.length}</span>
        <span className="faint ellipsis">{t(`collection.stateHints.${state}`)}</span>
      </label>
      <ul className="collection-list">
        <AnimatePresence initial={false}>
          {rows.map((row) => {
            const { config } = row.entry;
            return (
              <motion.li
                key={row.entry.id}
                layout="position"
                className="share-row"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
              >
                {choice && (
                  <input
                    type="checkbox"
                    checked={ticked(row)}
                    aria-label={t('share.pick', { name: config.name })}
                    onChange={(e) => tick([row], e.target.checked)}
                  />
                )}
                <ProviderBadge provider={config.provider} size={18} />
                <span
                  className="grow collection-name"
                  title={t('collection.publishedOn', {
                    date: new Date(row.entry.updatedAt).toLocaleString(currentLocale()),
                  })}
                >
                  <span className="ellipsis">
                    <strong>{config.name}</strong>
                    {config.folder && (
                      <span className="faint"> · {config.folder.replaceAll('/', ' / ')}</span>
                    )}
                    {row.local && row.local.name !== config.name && (
                      <span className="faint">
                        {' '}
                        · {t('collection.localName', { name: row.local.name })}
                      </span>
                    )}
                  </span>
                  <span className="faint mono ellipsis">
                    {connectionTarget({ ...config, hasPassword: row.entry.hasPassword })}
                  </span>
                </span>
                {row.local && state !== 'same' && (
                  <span className="collection-changes">
                    {row.changes.length ? (
                      <ReceivedChanges changes={row.changes} hasPassword={row.entry.hasPassword} />
                    ) : (
                      <span className="faint">{t('collection.passwordOrName')}</span>
                    )}
                  </span>
                )}
                {row.entry.hasPassword && (
                  <span title={t('collection.withPassword')} className="share-row-lock">
                    <LockKeyhole size={13} aria-label={t('collection.withPassword')} />
                  </span>
                )}
                {state === 'edited' && (
                  <button
                    type="button"
                    className="btn small"
                    disabled={busy}
                    onClick={() => onPublish(row)}
                  >
                    <Upload size={13} /> {t('collection.publishMine')}
                  </button>
                )}
                <button
                  type="button"
                  className="icon-btn"
                  title={t('collection.more')}
                  aria-label={t('collection.more')}
                  aria-haspopup="menu"
                  onClick={(e) =>
                    openMenuBelow(e.currentTarget, [
                      state === 'edited' && {
                        label: t('collection.takeTheirs'),
                        icon: <Check size={15} />,
                        onClick: () => onTake(row),
                      },
                      {
                        label: t('collection.remove'),
                        icon: <Trash2 size={15} />,
                        danger: true,
                        onClick: () => onRemove(row),
                      },
                    ])
                  }
                >
                  <Ellipsis size={15} />
                </button>
              </motion.li>
            );
          })}
        </AnimatePresence>
      </ul>
    </section>
  );
}

/** Publie des connexions du poste ; `true` si toutes l'ont été. */
async function publishAll(
  t: ReturnType<typeof useT>,
  items: { connection: SavedConnection; row?: CollectionRow }[],
  passwords: boolean,
): Promise<boolean> {
  try {
    const { saved, failed } = await backend.publishConnections(
      dirOf(),
      items.map(({ connection, row }) => ({
        connectionId: connection.id,
        ...(row ? { expected: row.entry.updatedAt } : {}),
      })),
      passwords,
    );
    await reload();
    for (const { name, error } of failed) {
      const conflict = isEngineError(error) && error.code === 'conflict';
      notify.error(
        t('collection.publishFailedFor', { name }),
        conflict ? t('collection.publishConflict') : error,
      );
    }
    if (saved.length)
      notify.success(
        t('collection.published', { count: saved.length }),
        saved.map((c) => c.name).join(', '),
      );
    return !failed.length;
  } catch (error) {
    notify.error(t('collection.publishFailed'), error);
    return false;
  }
}

const publishRows = (t: ReturnType<typeof useT>, rows: CollectionRow[], passwords: boolean) =>
  publishAll(
    t,
    rows.flatMap((row) => (row.local ? [{ connection: row.local, row }] : [])),
    passwords,
  );

/** Choisir les connexions du poste à publier ; mots de passe seulement à la demande. */
function PublishStep({
  initial,
  onBack,
  onClose,
}: {
  initial?: string[];
  onBack: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const view = useCollection((s) => s.view);
  const list = useConnections((s) => s.list);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set(initial));
  const [passwords, setPasswords] = useState(false);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const items = useMemo(
    () =>
      publishable(collectionRows(view?.entries ?? [], list), list).sort((a, b) =>
        a.connection.name.localeCompare(b.connection.name),
      ),
    [view, list],
  );
  const shown = items.filter((i) => matches(query, i.connection));
  const picked = items.filter((i) => chosen.has(i.connection.id));
  const secrets = picked.filter(
    (i) => i.connection.hasPassword && i.connection.provider !== 'salesforce',
  ).length;

  const run = async () => {
    setBusy(true);
    const done = await publishAll(t, picked, passwords && secrets > 0);
    setBusy(false);
    if (done) onBack();
  };

  return (
    <Shell
      dir={dirOf()}
      actions={<span />}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onBack}>
            <ArrowLeft size={14} /> {t('collection.back')}
          </button>
          <span className="grow" />
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={busy || !picked.length}
            onClick={() => void run()}
          >
            {busy ? <Spinner size={13} /> : <Upload size={14} />}{' '}
            {t('collection.publishCount', { count: picked.length })}
          </button>
        </>
      }
    >
      <h4 className="collection-title">{t('collection.publishTitle')}</h4>
      <p className="muted share-intro">{t('collection.publishText')}</p>
      {items.length > 6 && <Filter value={query} onChange={setQuery} />}
      <ul className="collection-list collection-publish modal-grow">
        {shown.map(({ connection, row }) => (
          <li key={connection.id}>
            <label className="share-row">
              <input
                type="checkbox"
                checked={chosen.has(connection.id)}
                onChange={() =>
                  setChosen((all) => {
                    const next = new Set(all);
                    if (!next.delete(connection.id)) next.add(connection.id);
                    return next;
                  })
                }
              />
              <ProviderBadge provider={connection.provider} size={18} />
              <span className="grow collection-name">
                <strong className="ellipsis">{connection.name}</strong>
                <span className="faint mono ellipsis">{connectionTarget(connection)}</span>
              </span>
              {row && (
                <span
                  className={`badge${row.state === 'update' ? ' warn' : ''}`}
                  title={row.state === 'update' ? t('collection.outdated') : undefined}
                >
                  {t(
                    row.state === 'same'
                      ? 'collection.inCollection'
                      : `collection.states.${row.state}`,
                  )}
                </span>
              )}
            </label>
          </li>
        ))}
      </ul>
      <Setting title={t('collection.passwords')} desc={t('collection.passwordsDesc')}>
        <Switch
          on={passwords && secrets > 0}
          disabled={!secrets}
          label={t('collection.passwords')}
          onChange={setPasswords}
        />
      </Setting>
    </Shell>
  );
}

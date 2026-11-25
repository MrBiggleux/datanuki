import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  CircleAlert,
  Eye,
  EyeOff,
  FileSearch,
  FolderInput,
  Import,
  KeyRound,
  LockOpen,
  TriangleAlert,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import {
  detectTool,
  duplicates,
  missingAccounts,
  passwordFor,
  readConnections,
  withTnsChoice,
  type ImportedConnection,
  type ImportFile,
  type ImportSource,
  type ImportTool,
} from '../../lib/connectionImport';
import { connectionTarget, relativeTime } from '../../lib/format';
import { tnsSummary } from '../../lib/tns';
import { useAnimations } from '../../hooks/useTheme';
import { useConnections } from '../../store/connections';
import { errorText, notify } from '../../store/toasts';
import { ProviderBadge } from '../objectIcons';
import { Modal, Spinner, Switch } from '../ui';

/** Noms des outils (noms propres, non traduits) et monogramme de leur tuile. */
const TOOLS: Record<ImportTool, { name: string; mark: string }> = {
  'sql-developer': { name: 'Oracle SQL Developer', mark: 'SD' },
  dbeaver: { name: 'DBeaver', mark: 'DB' },
  datagrip: { name: 'DataGrip (JetBrains)', mark: 'DG' },
  ssms: { name: 'SQL Server Management Studio', mark: 'SS' },
  'azure-data-studio': { name: 'Azure Data Studio', mark: 'AD' },
  vscode: { name: 'VS Code (mssql)', mark: 'VS' },
  pgadmin: { name: 'pgAdmin 4', mark: 'PG' },
  'mysql-workbench': { name: 'MySQL Workbench', mark: 'WB' },
  toad: { name: 'Toad for Oracle', mark: 'TO' },
  tnsnames: { name: 'tnsnames.ora (Oracle)', mark: 'TN' },
};

/** Source lue : outil, fichier, connexions trouvées (ou erreur de lecture). */
interface Loaded {
  source: ImportSource;
  file?: ImportFile;
  connections: ImportedConnection[];
  /** Mots de passe restés chiffrés (export de SQL Developer protégé par une clé). */
  locked?: number;
  /** Archive chiffrée de SQLcl / SQL Developer (.backup) : connexions lues avec sa clé. */
  archive?: boolean;
  error?: unknown;
}

/** `key` : clé de chiffrement d'un export de SQL Developer. */
async function load(source: ImportSource, file?: ImportFile, key?: string): Promise<Loaded> {
  try {
    const read = file ?? (await backend.readImportSource(source.path, key));
    const { connections, locked, archive } = readConnections(read, source.tool);
    return { source, file: read, connections, locked, archive };
  } catch (error) {
    return { source, connections: [], error };
  }
}

/**
 * Import des connexions d'un autre outil : fichiers trouvés sur ce poste (ou choisis), puis
 * connexions à reprendre, cochées sauf celles déjà présentes. Les mots de passe trouvés
 * (SQL Developer, DBeaver, SSMS, MySQL Workbench, `.pgpass`) vont au trousseau du système,
 * sur demande : ils restent dans le moteur, la fenêtre n'en manipule que les jetons, oubliés
 * par le moteur à sa fermeture.
 */
export function ImportConnectionsDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const animations = useAnimations();
  const [sources, setSources] = useState<Loaded[] | null>(null);
  const [current, setCurrent] = useState<Loaded | null>(null);
  const [picking, setPicking] = useState(false);

  // Astuce React : le chargement asynchrone met l'état à jour dans `.then`, jamais
  // directement dans le corps de l'effet ; `cancelled` ignore une réponse arrivée après la
  // fermeture de la fenêtre.
  useEffect(() => {
    let cancelled = false;
    void backend
      .findImportSources()
      .then((found) => Promise.all(found.map((s) => load(s))))
      .then((loaded) => !cancelled && setSources(loaded))
      .catch(() => !cancelled && setSources([]));
    return () => {
      cancelled = true;
    };
  }, []);

  // Fenêtre fermée (import fait ou abandonné) : le moteur oublie les mots de passe trouvés.
  // Astuce React : la fonction de nettoyage d'un effet sans dépendances s'exécute au
  // démontage du composant, l'équivalent du `ngOnDestroy` d'Angular.
  useEffect(() => {
    return () => {
      void backend.forgetImportSecrets().catch(() => {});
    };
  }, []);

  const pick = async () => {
    setPicking(true);
    try {
      const chosen = await backend.openTextFile(t('import.pickTitle'), {
        name: t('import.formats'),
        // .backup : sauvegarde des connexions de SQL Developer ; tout autre fichier est
        // accepté, le format étant reconnu d'après le contenu.
        extensions: ['json', 'xml', 'backup', 'regsrvr', 'db', 'ora'],
        allFiles: t('import.allFiles'),
      });
      if (!chosen) return;
      // Fichier relu par le moteur quand il le peut : fichiers voisins (identifiants de
      // DBeaver…), base de pgAdmin.
      const file: ImportFile = backend.filesByPath
        ? await backend.readImportSource(chosen.path)
        : { path: chosen.path, name: chosen.name, text: chosen.text, companions: [] };
      const tool = detectTool(file.name, file.text);
      if (!tool) {
        notify.error(t('import.unknownFormat'), chosen.name);
        return;
      }
      setCurrent(await load({ tool, path: file.path, modified: Date.now() }, file));
    } catch (error) {
      notify.error(t('import.readFailed'), error);
    } finally {
      setPicking(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={t('import.title')}
      icon={<FolderInput size={18} />}
      width={860}
      className="import-dialog"
      footer={
        current ? undefined : (
          <>
            <span className="faint grow">{t('import.privacy')}</span>
            <button type="button" className="btn" onClick={onClose}>
              {t('common.close')}
            </button>
          </>
        )
      }
    >
      <AnimatePresence mode="wait" initial={false}>
        {current ? (
          <motion.div
            key="review"
            initial={animations ? { opacity: 0, x: 16 } : false}
            animate={{ opacity: 1, x: 0 }}
            exit={animations ? { opacity: 0, x: 16 } : undefined}
            transition={{ duration: 0.16 }}
          >
            <Review
              loaded={current}
              onReload={setCurrent}
              onBack={() => setCurrent(null)}
              onDone={onClose}
            />
          </motion.div>
        ) : (
          <motion.div
            key="sources"
            initial={animations ? { opacity: 0, x: -16 } : false}
            animate={{ opacity: 1, x: 0 }}
            exit={animations ? { opacity: 0, x: -16 } : undefined}
            transition={{ duration: 0.16 }}
          >
            <p className="import-intro">{t('import.intro')}</p>
            <div className="import-section-title">
              <span>{t('import.found')}</span>
              <button
                type="button"
                className="btn small"
                disabled={picking}
                onClick={() => void pick()}
              >
                {picking ? <Spinner size={12} /> : <FileSearch size={14} />} {t('import.pick')}
              </button>
            </div>
            {!sources ? (
              <div className="import-empty faint">
                <Spinner size={14} /> {t('import.searching')}
              </div>
            ) : sources.length === 0 ? (
              <div className="import-empty faint">{t('import.none')}</div>
            ) : (
              <div className="import-sources">
                {sources.map((s, i) => (
                  <motion.button
                    key={s.source.path}
                    type="button"
                    className="import-source"
                    initial={animations ? { opacity: 0, y: 6 } : false}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: i * 0.04, duration: 0.16 }}
                    disabled={!!s.error || s.connections.length === 0}
                    onClick={() => setCurrent(s)}
                  >
                    <ToolMark tool={s.source.tool} />
                    <span className="import-source-text">
                      <strong>{TOOLS[s.source.tool].name}</strong>
                      <span className="mono faint ellipsis" title={s.source.path}>
                        {s.source.path}
                      </span>
                    </span>
                    <span className="import-source-meta">
                      {s.error ? (
                        <span className="import-error" title={errorText(s.error)}>
                          <CircleAlert size={13} /> {t('import.unreadable')}
                        </span>
                      ) : (
                        <strong>{t('import.count', { count: s.connections.length })}</strong>
                      )}
                      <span className="faint">
                        {t('import.modified', { when: relativeTime(s.source.modified) })}
                      </span>
                    </span>
                  </motion.button>
                ))}
              </div>
            )}
            <div className="import-formats faint">
              {t('import.supported')}{' '}
              {Object.values(TOOLS)
                .map((tool) => tool.name)
                .join(', ')}
              .
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </Modal>
  );
}

/** Tuile d'un outil : monogramme sur une couleur du thème. */
function ToolMark({ tool }: { tool: ImportTool }) {
  return <span className={`import-mark tool-${tool}`}>{TOOLS[tool].mark}</span>;
}

/** Connexions d'une source : choix, options, import. */
function Review({
  loaded,
  onReload,
  onBack,
  onDone,
}: {
  loaded: Loaded;
  /** Source relue (clé d'export saisie) : mêmes connexions, plus de mots de passe. */
  onReload: (loaded: Loaded) => void;
  onBack: () => void;
  onDone: () => void;
}) {
  const t = useT();
  const existing = useConnections((s) => s.list);
  // Alias TNS : gardés (la connexion suit tnsnames.ora) ou convertis en connexions directes.
  const withTns = loaded.connections.some((c) => c.tns);
  const [keepAlias, setKeepAlias] = useState(true);
  // tnsnames.ora : un même compte pour tous les alias, au choix (sinon saisi à la connexion).
  const tnsFile = loaded.source.tool === 'tnsnames';
  const [account, setAccount] = useState('');
  // Astuce React : la liste affichée et importée est dérivée des choix (`useMemo`), jamais
  // recopiée dans un état : changer un choix la recalcule d'elle-même.
  const connections = useMemo(
    () =>
      loaded.connections.map((c) => {
        const chosen = withTnsChoice(c, keepAlias);
        return tnsFile && account.trim() && !chosen.config.username
          ? { ...chosen, config: { ...chosen.config, username: account.trim() } }
          : chosen;
      }),
    [loaded, keepAlias, tnsFile, account],
  );
  const already = useMemo(() => duplicates(connections, existing), [connections, existing]);
  const importable = connections.filter((c) => !c.unsupported);
  const [chosen, setChosen] = useState<Set<string>>(
    () => new Set(importable.filter((c) => !already.has(c.key)).map((c) => c.key)),
  );
  const [folders, setFolders] = useState(true);
  const withPasswords = loaded.connections.some((c) => c.secret);
  const [passwords, setPasswords] = useState(true);
  // Mots de passe manquants, saisis une fois par compte (gardés en mémoire jusqu'à l'import,
  // puis rangés au trousseau par le moteur).
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [reveal, setReveal] = useState(false);
  const accounts = useMemo(
    () => missingAccounts(connections, chosen, passwords),
    [connections, chosen, passwords],
  );
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState('');
  const [unlocking, setUnlocking] = useState(false);

  // Clé d'export de SQL Developer : le moteur relit le fichier et déchiffre avec elle.
  const unlock = async () => {
    setUnlocking(true);
    const next = await load(loaded.source, undefined, key);
    setUnlocking(false);
    if (next.error || (next.locked ?? 0) >= (loaded.locked ?? 0)) {
      notify.error(loaded.archive ? t('import.badArchiveKey') : t('import.badKey'), next.error);
      return;
    }
    setKey('');
    onReload(next);
  };

  const toggle = (key: string) =>
    setChosen((set) => {
      const next = new Set(set);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const run = async () => {
    setBusy(true);
    const save = useConnections.getState().save;
    let count = 0;
    try {
      for (const c of importable.filter((c) => chosen.has(c.key))) {
        await save(
          { ...c.config, id: '', folder: folders ? c.config.folder : null },
          passwordFor(c, typed, passwords),
        );
        count++;
      }
      notify.success(
        t('import.done', { count }),
        `${TOOLS[loaded.source.tool].name} · ${loaded.source.path}`,
      );
      onDone();
    } catch (error) {
      notify.error(t('import.failed', { count }), error);
      setBusy(false);
    }
  };

  return (
    <div className="import-review modal-grow-path">
      <div className="import-review-head">
        <button
          type="button"
          className="icon-btn"
          title={t('import.back')}
          aria-label={t('import.back')}
          onClick={onBack}
        >
          <ArrowLeft size={16} />
        </button>
        <ToolMark tool={loaded.source.tool} />
        <span className="import-source-text">
          <strong>{TOOLS[loaded.source.tool].name}</strong>
          <span className="mono faint ellipsis" title={loaded.source.path}>
            {loaded.source.path}
          </span>
        </span>
        <div className="grow" />
        <button
          type="button"
          className="btn small ghost"
          onClick={() => setChosen(new Set(importable.map((c) => c.key)))}
        >
          {t('import.all')}
        </button>
        <button type="button" className="btn small ghost" onClick={() => setChosen(new Set())}>
          {t('import.nothing')}
        </button>
      </div>
      {/* Archive encore chiffrée : rien à lister avant la clé. */}
      {!(loaded.archive && loaded.locked) && (
        <div className="import-list modal-grow" role="list">
          {connections.map((c) => {
            const duplicate = already.has(c.key);
            return (
              <label
                key={c.key}
                role="listitem"
                className={`import-row${c.unsupported ? ' unsupported' : ''}${chosen.has(c.key) ? ' chosen' : ''}`}
              >
                <input
                  type="checkbox"
                  disabled={!!c.unsupported}
                  checked={chosen.has(c.key)}
                  onChange={() => toggle(c.key)}
                />
                {c.unsupported ? (
                  <span className="import-unknown">?</span>
                ) : (
                  <ProviderBadge provider={c.config.provider} size={18} />
                )}
                <span className="import-row-text">
                  <span className="import-row-name ellipsis">{c.config.name}</span>
                  <span className="mono faint ellipsis">
                    {c.unsupported
                      ? t('import.unsupported', { what: c.unsupported })
                      : [
                          connectionTarget({ ...c.config, hasPassword: false }) ||
                            t('import.incomplete'),
                          // Alias gardé : l'adresse qu'il désigne aujourd'hui.
                          keepAlias && c.tns ? tnsSummary(c.tns.descriptor).text : '',
                        ]
                          .filter(Boolean)
                          .join('  →  ')}
                  </span>
                </span>
                <span className="import-row-tags">
                  {c.config.folder && folders && (
                    <span className="import-tag">{c.config.folder}</span>
                  )}
                  {passwordFor(c, typed, passwords) && (
                    <span className="import-tag key" title={t('import.passwordFound')}>
                      <KeyRound size={11} />
                    </span>
                  )}
                  {c.notes.map((note) => (
                    <span key={note} className="import-tag note" title={t(`import.notes.${note}`)}>
                      <TriangleAlert size={11} /> {t(`import.noteShort.${note}`)}
                    </span>
                  ))}
                  {duplicate && <span className="import-tag same">{t('import.duplicate')}</span>}
                </span>
              </label>
            );
          })}
        </div>
      )}
      {!!loaded.locked && (
        <form
          className="import-locked"
          onSubmit={(e) => {
            e.preventDefault();
            if (key && !unlocking) void unlock();
          }}
        >
          <KeyRound size={14} />
          <span className="grow">
            {loaded.archive
              ? t('import.archiveLocked')
              : t('import.locked', { count: loaded.locked })}
          </span>
          <input
            className="input small"
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder={t('import.key')}
            aria-label={t('import.key')}
            value={key}
            // Archive : rien à montrer sans la clé, le champ la demande d'emblée.
            autoFocus={loaded.archive}
            onChange={(e) => setKey(e.target.value)}
          />
          <button type="submit" className="btn small" disabled={!key || unlocking}>
            {unlocking ? <Spinner size={12} /> : <LockOpen size={13} />} {t('import.unlock')}
          </button>
        </form>
      )}
      <div className="import-options">
        {tnsFile ? (
          <label className="import-option nowrap">
            <span>{t('import.account')}</span>
            <input
              className="input small"
              value={account}
              spellCheck={false}
              autoComplete="off"
              placeholder={t('import.accountPlaceholder')}
              aria-label={t('import.account')}
              onChange={(e) => setAccount(e.target.value)}
            />
          </label>
        ) : (
          <label className="import-option">
            <Switch on={folders} onChange={setFolders} label={t('import.folders')} />
            <span>{t('import.folders')}</span>
          </label>
        )}
        {withTns && (
          <label className="import-option">
            <Switch on={keepAlias} onChange={setKeepAlias} label={t('import.keepAlias')} />
            <span>
              {t('import.keepAlias')}
              <span className="faint">
                {' '}
                — {keepAlias ? t('import.keepAliasHint') : t('import.directHint')}
              </span>
            </span>
          </label>
        )}
        {withPasswords && (
          <label className="import-option">
            <Switch on={passwords} onChange={setPasswords} label={t('import.passwords')} />
            <span>
              {t('import.passwords')}
              <span className="faint"> — {t('import.passwordsHint')}</span>
            </span>
          </label>
        )}
      </div>
      {accounts.length > 0 && (
        <div className="import-accounts">
          <div className="import-accounts-head">
            <KeyRound size={13} />
            <strong>{t('import.accounts.title')}</strong>
            <span className="faint grow">{t('import.accounts.hint')}</span>
            <button
              type="button"
              className={`icon-btn${reveal ? ' active' : ''}`}
              aria-pressed={reveal}
              title={t('import.accounts.show')}
              aria-label={t('import.accounts.show')}
              onClick={() => setReveal((on) => !on)}
            >
              {reveal ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
          </div>
          <div className="import-accounts-list">
            {accounts.map((account) => (
              <label key={account.key} className="import-account">
                <span className="import-account-name mono ellipsis">{account.username}</span>
                <span className="import-account-providers">
                  {account.providers.map((p) => (
                    <ProviderBadge key={p} provider={p} size={14} />
                  ))}
                </span>
                <span className="faint nowrap">
                  {t('import.accounts.count', { count: account.connections.length })}
                </span>
                <input
                  className="input small"
                  type={reveal ? 'text' : 'password'}
                  autoComplete="new-password"
                  spellCheck={false}
                  placeholder={t('import.accounts.placeholder')}
                  aria-label={`${t('import.accounts.placeholder')} · ${account.username}`}
                  value={typed[account.key] ?? ''}
                  onChange={(e) => setTyped((all) => ({ ...all, [account.key]: e.target.value }))}
                />
              </label>
            ))}
          </div>
        </div>
      )}
      <div className="import-actions">
        <span className="faint grow">
          {withPasswords ? t('import.noPasswordsElse') : t('import.noPasswords')}
        </span>
        <button type="button" className="btn" onClick={onBack}>
          {t('import.back')}
        </button>
        <button
          type="button"
          className="btn primary"
          disabled={busy || chosen.size === 0}
          onClick={() => void run()}
        >
          {busy ? <Spinner size={13} /> : <Import size={14} />}{' '}
          {t('import.run', { count: chosen.size })}
        </button>
      </div>
    </div>
  );
}

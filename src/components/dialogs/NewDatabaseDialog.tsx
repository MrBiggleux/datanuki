import { AnimatePresence, motion } from 'motion/react';
import { Database, DatabaseZap, FolderOpen, Server, Sparkles } from 'lucide-react';
import { useId, useMemo, useState, type ReactNode } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { allFolders, folderTree, normalizeFolder } from '../../lib/connectionList';
import { modelWhenReady } from '../../lib/modelerActions';
import {
  createDatabase,
  databaseFileName,
  databaseNameProblem,
  serverRefusal,
  type NewDatabaseKind,
} from '../../lib/newDatabase';
import {
  createFileDatabase,
  createServerDatabase,
  openCreated,
} from '../../lib/newDatabaseActions';
import { isProduction } from '../../lib/safeguards';
import { useAiEnabled } from '../../store/assist';
import { connectionById, useConnections } from '../../store/connections';
import { useMobile } from '../../store/platform';
import { errorText, notify } from '../../store/toasts';
import { connectionItems } from '../connectionItems';
import { ProviderBadge } from '../objectIcons';
import { Combobox, Select } from '../Select';
import { Field, Modal, Spinner } from '../ui';
import { ask } from './copyTarget';

const KINDS: NewDatabaseKind[] = ['sqlite', 'duckdb', 'server'];

/**
 * « Nouvelle base » : un fichier SQLite ou DuckDB, ou une base sur un serveur déjà connu. Sa
 * connexion est enregistrée et ouverte ; la modélisation avec l'IA peut suivre aussitôt.
 */
export function NewDatabaseDialog({ folder, onClose }: { folder?: string; onClose: () => void }) {
  const t = useT();
  const mobile = useMobile();
  const ai = useAiEnabled();
  const connections = useConnections((s) => s.list);
  const knownFolders = useConnections((s) => s.folders);
  const folders = useMemo(
    () => allFolders(folderTree(connections, knownFolders)),
    [connections, knownFolders],
  );
  const [kind, setKind] = useState<NewDatabaseKind>('sqlite');
  const [name, setName] = useState('');
  const [label, setLabel] = useState<string | null>(null);
  const [place, setPlace] = useState(folder ?? '');
  const [path, setPath] = useState<string | null>(null);
  const [encrypted, setEncrypted] = useState(false);
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [sourceId, setSourceId] = useState('');
  const [model, setModel] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const servers = useMemo(
    () =>
      connectionItems(connections, t, (c) => serverRefusal(c) !== 'provider').map((item) => {
        if (typeof item !== 'object') return item;
        const refusal = serverRefusal(connections.find((c) => c.id === item.value)!);
        return refusal
          ? { ...item, hint: t(`newDatabase.refusals.${refusal}`), disabled: true }
          : item;
      }),
    [connections, t],
  );
  const source = kind === 'server' && sourceId ? connectionById(sourceId) : undefined;
  const provider = kind === 'server' ? (source?.provider ?? 'postgres') : kind;
  const problem = databaseNameProblem(provider, name);
  const secret = kind === 'sqlite' && encrypted;
  const keyProblem = secret && (!password || password !== again);
  const ready = !problem && !keyProblem && (kind !== 'server' || !!source);
  const statement = kind === 'server' && source && !problem ? createDatabase(provider, name) : null;

  const choose = (next: NewDatabaseKind) => {
    setKind(next);
    // Le fichier choisi porte l'extension de l'autre sorte de base.
    setPath(null);
    setError(null);
  };
  const pickPath = async (file: 'sqlite' | 'duckdb') => {
    const chosen = await backend.pickSavePath(
      t('newDatabase.filePick'),
      databaseFileName(file, name),
      file,
    );
    if (chosen) setPath(chosen);
    return chosen;
  };

  const create = async () => {
    if (!ready || busy) return;
    setError(null);
    const saved = {
      name: (label ?? name).trim() || name.trim(),
      folder: normalizeFolder(place) || null,
    };
    try {
      let file = path;
      if (kind !== 'server' && !mobile && !file) {
        file = await pickPath(kind);
        if (!file) return;
      }
      if (source && isProduction(source)) {
        const ok = await ask({
          title: t('newDatabase.production', { name: source.name }),
          message: t('newDatabase.productionBody', { database: name.trim() }),
          confirm: t('newDatabase.create'),
          danger: true,
        });
        if (!ok) return;
      }
      setBusy(true);
      const connection =
        kind === 'server'
          ? await createServerDatabase({ sourceId, database: name, ...saved })
          : await createFileDatabase({
              provider: kind,
              path: file,
              password: secret ? password : undefined,
              ...saved,
            });
      notify.success(t('newDatabase.created', { name: name.trim() }));
      onClose();
      const tabId = openCreated(connection);
      if (ai && model) void modelWhenReady(tabId);
    } catch (e) {
      setError(errorText(e));
      // Fichier refusé (déjà rempli) : le suivant est à choisir.
      if (kind !== 'server') setPath(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      title={t('newDatabase.title')}
      icon={<DatabaseZap size={18} />}
      onClose={onClose}
      width={600}
      className="new-database-dialog"
      footer={
        <>
          {ai && (
            <label className="check new-database-model" title={t('newDatabase.modelHint')}>
              <input type="checkbox" checked={model} onChange={(e) => setModel(e.target.checked)} />
              <Sparkles size={14} /> {t('newDatabase.model')}
            </label>
          )}
          <span className="grow" />
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!ready || busy}
            onClick={() => void create()}
          >
            {busy ? <Spinner size={14} /> : <Database size={15} />} {t('newDatabase.create')}
          </button>
        </>
      }
    >
      <div className="new-database-kinds" role="radiogroup" aria-label={t('newDatabase.kind')}>
        {KINDS.map((k) => (
          <KindCard
            key={k}
            active={k === kind}
            icon={k === 'server' ? <Server size={20} /> : <ProviderBadge provider={k} size={22} />}
            title={t(`newDatabase.kinds.${k}.title`)}
            text={t(`newDatabase.kinds.${k}.text`)}
            onSelect={() => choose(k)}
          />
        ))}
      </div>

      {kind === 'server' && (
        <Field label={t('newDatabase.server')} help={t('newDatabase.serverHelp')}>
          {servers.length ? (
            <Select
              value={sourceId}
              options={servers}
              placeholder={t('newDatabase.serverChoose')}
              aria-label={t('newDatabase.server')}
              onChange={setSourceId}
            />
          ) : (
            <span className="field-error">{t('newDatabase.noServer')}</span>
          )}
        </Field>
      )}
      <Field label={t('newDatabase.name')}>
        <input
          className="input"
          autoFocus
          value={name}
          spellCheck={false}
          placeholder={t('newDatabase.namePlaceholder')}
          onChange={(e) => {
            setName(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => e.key === 'Enter' && void create()}
        />
        {name && problem && problem !== 'empty' && (
          <span className="field-error">{t(`newDatabase.problems.${problem}`)}</span>
        )}
      </Field>

      {kind !== 'server' &&
        (mobile ? (
          <p className="field-help">{t('newDatabase.fileMobile')}</p>
        ) : (
          <Field label={t('newDatabase.file')}>
            <div className="input-row">
              <input
                className="input mono"
                readOnly
                value={path ?? ''}
                placeholder={t('newDatabase.fileLater')}
              />
              <button type="button" className="btn" onClick={() => void pickPath(kind)}>
                <FolderOpen size={15} /> {t('connection.browse')}
              </button>
            </div>
          </Field>
        ))}

      {kind === 'sqlite' && (
        <>
          <label className="check">
            <input
              type="checkbox"
              checked={encrypted}
              onChange={(e) => setEncrypted(e.target.checked)}
            />
            {t('newDatabase.encrypt')}
            <span className="field-help"> — {t('newDatabase.encryptHint')}</span>
          </label>
          <AnimatePresence initial={false}>
            {encrypted && (
              <motion.div
                className="form-grid new-database-key"
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
              >
                <Field label={t('connection.encrypted.key')}>
                  <input
                    className="input"
                    type="password"
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </Field>
                <Field label={t('newDatabase.keyAgain')}>
                  <input
                    className="input"
                    type="password"
                    autoComplete="new-password"
                    value={again}
                    onChange={(e) => setAgain(e.target.value)}
                  />
                  {again && again !== password && (
                    <span className="field-error">{t('newDatabase.keyMismatch')}</span>
                  )}
                </Field>
              </motion.div>
            )}
          </AnimatePresence>
        </>
      )}

      <div className="form-grid">
        <Field label={t('connection.name')}>
          <input
            className="input"
            value={label ?? name}
            placeholder={t('newDatabase.labelPlaceholder')}
            onChange={(e) => setLabel(e.target.value)}
          />
        </Field>
        <Field label={t('connection.folder')}>
          <Combobox
            value={place}
            suggestions={folders}
            placeholder={t('connection.folderPlaceholder')}
            aria-label={t('connection.folder')}
            onChange={setPlace}
          />
        </Field>
      </div>
      {statement && <pre className="new-database-sql mono">{statement}</pre>}
      {error && <p className="field-error new-database-error">{error}</p>}
    </Modal>
  );
}

/**
 * Carte d'un choix exclusif. Astuce React : un vrai `<input type="radio">` masqué dans un
 * `<label>` donne les flèches du clavier et les lecteurs d'écran sans une ligne de code.
 */
function KindCard({
  active,
  icon,
  title,
  text,
  onSelect,
}: {
  active: boolean;
  icon: ReactNode;
  title: string;
  text: string;
  onSelect: () => void;
}) {
  const id = useId();
  return (
    <label className={`new-database-kind${active ? ' active' : ''}`} htmlFor={id}>
      <input id={id} type="radio" name="new-database-kind" checked={active} onChange={onSelect} />
      {active && (
        <motion.span
          className="new-database-kind-ring"
          layoutId="new-database-kind"
          transition={{ type: 'spring', stiffness: 500, damping: 38 }}
        />
      )}
      {icon}
      <strong>{title}</strong>
      <span className="faint">{text}</span>
    </label>
  );
}

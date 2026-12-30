import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  ClipboardCopy,
  FolderOpen,
  KeyRound,
  ListChecks,
  Plug,
  PlugZap,
  Route,
  TriangleAlert,
  WandSparkles,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useT } from '../../i18n';
import { withHostTrust } from '../../lib/ssh';
import { AzureSignIn } from '../AzureSignIn';
import { isAndroid } from '../../lib/androidInsets';
import { backend } from '../../lib/backend';
import {
  buildConnectionString,
  parseConnectionString,
  stringFormats,
  type ConnectionFormat,
  type ParsedConnection,
  type StringSource,
} from '../../lib/connectionString';
import { openMenuBelow } from '../Menu';
import {
  CONNECTION_ENVIRONMENTS,
  DEFAULT_PORTS,
  isEncryptedFile,
  isFileProvider,
  ORACLE_PRIVILEGES,
  splitOracleAccount,
  type ConnectionCheck,
  type ConnectionConfig,
  type ConnectionEnvironment,
  type EntraMethod,
  type OraclePrivilege,
  type Provider,
  type SavedConnection,
  type SshAuth,
  type SshTunnel,
  type SslMode,
  type TnsFile,
} from '../../lib/types';
import { aliasFields, directFields, findAlias, isTnsAlias, tnsSummary } from '../../lib/tns';
import { forgetCheck, recordCheck } from '../../store/health';
import { useConnections } from '../../store/connections';
import { formatDuration } from '../../lib/format';
import { useTabs } from '../../store/tabs';
import { isEngineError } from '../../i18n/errors';
import { errorText, notify } from '../../store/toasts';
import {
  allFolders,
  folderTree,
  normalizeFolder,
  normalizeTags,
  tagCounts,
} from '../../lib/connectionList';
import { TagInput } from '../home/Tags';
import { ProviderSelect } from '../ProviderSelect';
import { Combobox, Select } from '../Select';
import { CONNECTION_COLORS, ProviderBadge } from '../objectIcons';
import { Field, Modal, Segmented, Spinner } from '../ui';
import { SalesforceFields } from './SalesforceFields';
import { StatusIcon } from './ConnectionCheckDialog';
import { ConnectionTabs, saveTabOrder, storedTabOrder, type ConnectionTab } from './ConnectionTabs';
import { MaskingFields } from './MaskingFields';

const EMPTY: ConnectionConfig = {
  id: '',
  name: '',
  provider: 'postgres',
  host: 'localhost',
  port: null,
  database: '',
  username: '',
  file: '',
  ssl: 'prefer',
  integrated: false,
  color: null,
  folder: null,
};

const SSL_MODES: SslMode[] = ['disable', 'prefer', 'require', 'verify-full'];

/** Authentification d'une connexion SQL Server (champs `integrated` et `entra`). */
type SqlServerAuth = 'sql' | 'windows' | EntraMethod;

/** Bases dont la connexion peut choisir un schéma courant. */
const SCHEMA_PROVIDERS: Provider[] = ['oracle', 'postgres', 'sql-server'];

/** Schémas proposés dans la fenêtre : lus une fois, à la demande. */
type SchemaChoices =
  | { status: 'idle' | 'loading' | 'done'; names: string[] }
  | { status: 'error'; names: string[]; message: string };
const NO_CHOICES: SchemaChoices = { status: 'idle', names: [] };

/** Saisie de l'adresse : champs séparés, ou chaîne de connexion entière. */
/** Saisie de l'adresse : champs, chaîne de connexion, ou alias TNS (Oracle). */
/** Champs d'une connexion d'où écrire une chaîne (Oracle : alias ou descripteur gardé). */
function stringSourceOf(c: ConnectionConfig): StringSource {
  return {
    ...c,
    entra: c.entra?.method,
    connectionString: c.provider === 'oracle' ? c.connectionString : null,
  };
}

/** Chaîne des champs dans le format que relit le moteur, sans mot de passe ('' : aucun format). */
function engineString(c: ConnectionConfig): string {
  const source = stringSourceOf(c);
  const [format] = stringFormats(source.provider);
  return format ? buildConnectionString(source, format) : '';
}

/** Nom d'un format de chaîne, selon la base (pilotes .NET, SQL*Plus…). */
function formatName(provider: Provider, format: ConnectionFormat, fileLabel: string): string {
  switch (format) {
    case 'ado':
      return provider === 'postgres'
        ? 'Npgsql (.NET)'
        : provider === 'mysql' || provider === 'mariadb'
          ? 'Connector/NET'
          : provider === 'oracle'
            ? 'ODP.NET'
            : 'ADO.NET';
    case 'jdbc':
      return 'JDBC';
    case 'url':
      return 'URL';
    case 'libpq':
      return 'libpq (psql)';
    case 'oracle':
      return 'SQL*Plus / SQLcl';
    default:
      return fileLabel;
  }
}

type Mode = 'fields' | 'string' | 'tns';

/** Ressemble à une chaîne de connexion plutôt qu'à un nom d'hôte (collée dans « Hôte »). */
const looksLikeString = (text: string) => /:\/\/|[;=@(]|^jdbc:/i.test(text.trim());

/** Vérification depuis la fenêtre, présentée comme celle de l'outil « Vérifier » de l'accueil. */
type Test = Omit<ConnectionCheck, 'id' | 'status'> & {
  status: ConnectionCheck['status'] | 'running';
};

/** Création ou modification d'une connexion, avec test avant enregistrement. */
export function ConnectionDialog({
  connection,
  folder,
  openAfter,
  onClose,
}: {
  connection?: SavedConnection;
  folder?: string;
  openAfter?: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const all = useConnections((s) => s.list);
  const knownFolders = useConnections((s) => s.folders);
  // Dossiers et étiquettes déjà utilisés, proposés à la saisie.
  const folders = useMemo(() => allFolders(folderTree(all, knownFolders)), [all, knownFolders]);
  const tags = useMemo(() => tagCounts(all).map((x) => x.tag), [all]);
  const [config, setConfig] = useState<ConnectionConfig>(() => {
    if (!connection) return { ...EMPTY, folder: folder || null };
    const { hasPassword: _hasPassword, hasSshSecret: _hasSshSecret, ...rest } = connection;
    return rest;
  });
  const [password, setPassword] = useState('');
  // Secret du tunnel SSH saisi (mot de passe ou phrase de passe de la clé) ; vide : inchangé.
  const [sshSecret, setSshSecret] = useState('');
  const [mode, setMode] = useState<Mode>(() => {
    if (!connection?.connectionString) return 'fields';
    return connection.provider === 'oracle' && isTnsAlias(connection.connectionString)
      ? 'tns'
      : 'string';
  });
  const [text, setText] = useState(connection?.connectionString ?? '');
  // Nom proposé d'après la chaîne tant que l'utilisateur n'en a pas tapé un.
  const [autoName, setAutoName] = useState(!connection?.name);
  const parsed = useMemo(
    () => parseConnectionString(text, config.provider),
    [text, config.provider],
  );
  const [savePassword, setSavePassword] = useState(true);
  const [forget, setForget] = useState(false);
  const [test, setTest] = useState<Test | null>(null);
  const [saving, setSaving] = useState(false);
  const [touched, setTouched] = useState(false);
  const editing = !!connection?.id;
  const hasPassword = !!connection?.hasPassword && !forget;
  const newFolder =
    normalizeFolder(config.folder) !== '' && !folders.includes(normalizeFolder(config.folder));
  const isFile = isFileProvider(config.provider);
  // Salesforce : ni chaîne de connexion ni mot de passe, une autorisation OAuth.
  const isSalesforce = config.provider === 'salesforce';
  const isOracle = config.provider === 'oracle';
  // Alias TNS : une chaîne de connexion qui n'est qu'un alias, choisi dans tnsnames.ora.
  const tnsMode = mode === 'tns' && isOracle;
  const stringMode = (mode === 'string' || tnsMode) && !isFile && !isSalesforce;
  const shownMode: Mode = mode === 'tns' && !isOracle ? 'fields' : mode;
  // tnsnames.ora du poste : lu en entrant dans le mode TNS (`undefined` : pas encore lu).
  const [tns, setTns] = useState<TnsFile | null | undefined>(undefined);
  useEffect(() => {
    if (!tnsMode || tns !== undefined) return;
    let cancelled = false;
    void backend
      .tnsFile()
      .then((file) => !cancelled && setTns(file))
      .catch(() => !cancelled && setTns(null));
    return () => {
      cancelled = true;
    };
  }, [tnsMode, tns]);
  const descriptor = tnsMode && tns ? findAlias(tns.aliases, text) : undefined;
  // Oracle : authentification du système choisie à part (la chaîne ne la donne pas toujours).
  const integrated = stringMode && !isOracle ? !!parsed?.fields.integrated : config.integrated;
  // SQL Server : Microsoft Entra ID choisi dans la fenêtre, ou nommé par la chaîne.
  const entra: EntraMethod | null =
    config.provider !== 'sql-server'
      ? null
      : stringMode
        ? (parsed?.fields.entra ?? null)
        : (config.entra?.method ?? null);
  // SQLite chiffré (SQLCipher) : la clé du fichier tient lieu de mot de passe.
  const encrypted = isEncryptedFile(config);
  const needsPassword = encrypted || (!isFile && !integrated && entra !== 'azure-cli');
  /** Mot de passe saisi, sinon celui trouvé dans la chaîne. */
  const effectivePassword = password || (stringMode ? (parsed?.password ?? '') : '');
  // Schéma courant à l'ouverture : bases à schémas (MySQL, MariaDB : la base en tient lieu).
  const provider = stringMode && parsed ? parsed.provider : config.provider;
  const withSchema = SCHEMA_PROVIDERS.includes(provider);
  const [schemaChoices, setSchemaChoices] = useState<SchemaChoices>(NO_CHOICES);

  /** Schémas où le compte a accès, lus à la première ouverture de la liste. */
  const loadSchemas = async () => {
    if (schemaChoices.status !== 'idle' || missing.host || missing.string) return;
    setSchemaChoices({ status: 'loading', names: [] });
    try {
      const list = await withHostTrust(() =>
        backend.connectionSchemas(
          effective(),
          effectivePassword || undefined,
          sshSecret || undefined,
        ),
      );
      setSchemaChoices({
        status: 'done',
        names: list.filter((s) => !s.isSystem).map((s) => s.name),
      });
    } catch (error) {
      setSchemaChoices({ status: 'error', names: [], message: errorText(error) });
    }
  };

  const set = (patch: Partial<ConnectionConfig>) => {
    setConfig((c) => ({ ...c, ...patch }));
    setTest(null);
    // Serveur ou compte changés : la liste des schémas est à relire.
    if (!('schema' in patch)) setSchemaChoices(NO_CHOICES);
  };

  // Tunnel SSH : bases réseau saisies par champs (le moteur refuse une chaîne de connexion).
  const tunnelable = !isFile && !isSalesforce;
  const ssh = tunnelable && !stringMode ? (config.ssh ?? null) : null;
  const missing = {
    sshHost: !!ssh && !ssh.host.trim(),
    sshKey: !!ssh && ssh.auth === 'key' && !ssh.keyFile?.trim(),
    name: !config.name.trim(),
    tenant: entra === 'service-principal' && !config.entra?.tenant?.trim(),
    host: !isFile && !stringMode && !isSalesforce && !config.host.trim(),
    clientId: isSalesforce && !config.clientId?.trim(),
    authorization: isSalesforce && !password && !hasPassword,
    file: isFile && !config.file.trim(),
    database: !stringMode && config.provider === 'oracle' && !config.database.trim(),
    string: stringMode && !parsed?.raw,
  };

  /**
   * Configuration enregistrée : en mode chaîne, la chaîne gardée (sans mot de passe) et les
   * champs qu'elle donne (affichage de l'accueil, doublons) ; sinon les champs seuls.
   */
  const effective = (): ConnectionConfig => {
    // Privilège : Oracle seulement.
    const privilege = isOracle ? (config.privilege ?? null) : null;
    const schema = withSchema ? config.schema?.trim() || null : null;
    const clientId = isSalesforce ? config.clientId?.trim() || null : null;
    // SID : Oracle saisi par champs seulement (une chaîne de connexion dit elle-même sa cible).
    const sid = isOracle && !!config.sid;
    // Entra ID : la méthode, et le locataire saisi (une chaîne ne le dit pas).
    const entraAuth = entra
      ? { method: entra, tenant: config.entra?.tenant?.trim() || null }
      : null;
    if (!stringMode || !parsed)
      return {
        ...config,
        encrypted,
        sid,
        privilege,
        schema,
        clientId,
        ssh,
        entra: entraAuth,
        connectionString: null,
      };
    const f = parsed.fields;
    const oracle = parsed.provider === 'oracle';
    // Alias TNS : hôte et service du descripteur affichés (accueil, doublons), l'alias gardé.
    if (tnsMode)
      return {
        ...config,
        ssh: null,
        entra: null,
        ...aliasFields(text, descriptor),
        sid: false,
        privilege: config.privilege ?? null,
        schema,
        clientId: null,
      };
    return {
      ...config,
      encrypted: false,
      provider: parsed.provider,
      host: f.host ?? '',
      port: f.port ?? null,
      database: f.database ?? '',
      sid: oracle && !!f.sid,
      username: f.username || config.username,
      integrated: oracle ? config.integrated : !!f.integrated,
      privilege: oracle ? (config.privilege ?? null) : null,
      schema,
      ...(f.ssl ? { ssl: f.ssl } : {}),
      ssh: null,
      entra: entraAuth,
      connectionString: parsed.raw,
    };
  };

  /** Secret SSH à transmettre : saisi, effacé (plus de tunnel), ou inchangé (`undefined`). */
  const sshSecretToSave = () => {
    if (!ssh) return connection?.hasSshSecret ? '' : undefined;
    return sshSecret || undefined;
  };

  /** Nouvelle chaîne : base reconnue choisie, nom proposé. */
  const changeText = (value: string) => {
    setText(value);
    setTest(null);
    setSchemaChoices(NO_CHOICES);
    const next = parseConnectionString(value, config.provider);
    if (!next) return;
    const patch: Partial<ConnectionConfig> = {};
    if (next.provider !== config.provider)
      Object.assign(patch, { provider: next.provider, port: null });
    // Oracle : « … as sysdba », « User Id=/ » (ODP.NET) repris dans les choix de la fenêtre.
    if (next.fields.privilege) patch.privilege = next.fields.privilege;
    if (next.provider === 'oracle' && next.fields.integrated) patch.integrated = true;
    if (autoName) {
      const f = next.fields;
      const name = f.file?.split(/[\\/]/).pop() || f.database || f.host;
      if (name) patch.name = name;
    }
    if (Object.keys(patch).length) set(patch);
    // Fichier d'une base embarquée : pas de mode chaîne, les champs suffisent.
    if (isFileProvider(next.provider)) fill(next);
  };

  /** Remplit les champs avec ce que donne la chaîne (elle n'est plus gardée). */
  const fill = (from: ParsedConnection) => {
    const f = from.fields;
    set({
      provider: from.provider,
      host: f.host ?? '',
      port: f.port ?? null,
      database: f.database ?? '',
      sid: from.provider === 'oracle' && !!f.sid,
      username: f.username || config.username,
      file: f.file ?? '',
      encrypted: !!f.encrypted,
      integrated: from.provider === 'oracle' ? (f.integrated ?? config.integrated) : !!f.integrated,
      ...(f.privilege ? { privilege: f.privilege } : {}),
      ...(f.ssl ? { ssl: f.ssl } : {}),
      connectionString: null,
    });
    if (from.password) setPassword(from.password);
    setMode('fields');
  };
  const invalid = Object.values(missing).some(Boolean);

  /**
   * Alias TNS converti en connexion directe : hôte, port et service ; descripteur entier en
   * chaîne de connexion s'il en dit plus (adresses de secours, SID, options).
   */
  const toDirect = (from: string) => {
    const { fields, kept } = directFields(from);
    if (kept) {
      setText(fields.connectionString ?? from);
      setMode('string');
    } else {
      setMode('fields');
    }
    set(fields);
  };

  const hasFields = isFile
    ? !!config.file.trim()
    : !!config.host.trim() || !!config.database.trim();
  /** Chaîne écrite depuis les champs, dans le format que relit le moteur (sans mot de passe). */
  const fromFields = () => {
    const text = engineString({ ...config, connectionString: null });
    if (text) changeText(text);
  };

  /** Menu « Copier la chaîne » : chaque format, puis avec le mot de passe saisi s'il y en a un. */
  const copyMenu = (anchor: HTMLElement) => {
    const source = stringSourceOf(effective());
    const name = (format: ConnectionFormat) =>
      formatName(source.provider, format, t('connection.copyString.file'));
    const items = (secret?: string) =>
      stringFormats(source.provider).map((format) => ({
        label: name(format),
        onClick: () =>
          void navigator.clipboard
            .writeText(buildConnectionString(source, format, secret))
            .then(() => notify.flash(t('connection.copyString.copied', { format: name(format) }))),
      }));
    const secret = needsPassword ? effectivePassword : '';
    openMenuBelow(anchor, [
      `#${t('connection.copyString.title')}`,
      ...items(),
      ...(secret
        ? ['-' as const, `#${t('connection.copyString.withPassword')}` as const, ...items(secret)]
        : hasPassword && needsPassword
          ? ['-' as const, `#${t('connection.copyString.savedPassword')}` as const]
          : []),
    ]);
  };

  const switchMode = (value: Mode) => {
    // Vers le mode TNS : une chaîne qui n'est pas un alias n'y a pas de sens.
    if (value === 'tns' && !isTnsAlias(text)) setText('');
    // Vers le mode chaîne sans rien de saisi : chaîne écrite depuis les champs.
    else if (value === 'string' && !text.trim() && hasFields)
      setText(engineString({ ...config, connectionString: null }));
    setMode(value);
    setTest(null);
  };

  /** Mot de passe à transmettre : saisi, effacé, ou inchangé (`undefined`). */
  const passwordToSave = () => {
    // Salesforce : l'autorisation obtenue est toujours gardée (jeton au trousseau).
    if (isSalesforce) return password || undefined;
    if (!needsPassword) return connection?.hasPassword ? '' : undefined;
    if (effectivePassword) return savePassword ? effectivePassword : undefined;
    return forget ? '' : undefined;
  };

  const runTest = async () => {
    setTouched(true);
    if (invalid) return;
    // Comme l'outil de vérification : sans mot de passe (ni saisi ni au trousseau), la base
    // n'est pas essayée, un refus pourrait verrouiller le compte.
    if (needsPassword && !isSalesforce && !effectivePassword && !hasPassword) {
      setTest({ status: 'missing-password', ms: null, version: null, error: null });
      return;
    }
    setTest({ status: 'running', ms: null, version: null, error: null });
    const started = performance.now();
    const ms = () => Math.round(performance.now() - started);
    try {
      // Clé du serveur SSH inconnue : approuvée par l'utilisateur, puis le test est relancé.
      const info = await withHostTrust(() =>
        backend.testConnection(effective(), effectivePassword || undefined, sshSecret || undefined),
      );
      setTest({ status: 'ok', ms: ms(), version: info.version, error: null });
    } catch (error) {
      // Fichier chiffré que rien n'annonçait : la saisie de sa clé s'ouvre d'elle-même.
      if (isEngineError(error) && error.code === 'databaseEncrypted') set({ encrypted: true });
      setTest({ status: 'failed', ms: ms(), version: null, error });
    }
  };

  const save = async () => {
    setTouched(true);
    if (invalid) {
      // Champ à corriger dans un autre onglet : il s'affiche.
      const sshMissing = missing.sshHost || missing.sshKey;
      const connectionMissing = Object.entries(missing).some(
        ([key, value]) => value && key !== 'sshHost' && key !== 'sshKey',
      );
      if (connectionMissing) setPane('connection');
      else if (sshMissing) setPane('network');
      return;
    }
    setSaving(true);
    try {
      const saved = await useConnections.getState().save(
        {
          ...effective(),
          name: config.name.trim(),
          folder: normalizeFolder(config.folder) || null,
          tags: normalizeTags(config.tags),
        },
        passwordToSave(),
        sshSecretToSave(),
      );
      // Vérifiée telle qu'enregistrée (le résultat est effacé à chaque modification) : le
      // résultat devient celui de la connexion, comme après l'outil « Vérifier » ; sinon
      // l'ancienne vérification ne dit plus rien (serveur ou mot de passe changés).
      if (test && test.status !== 'running' && (saved.hasPassword || !needsPassword))
        recordCheck({ ...test, id: saved.id, status: test.status });
      else forgetCheck(saved.id);
      notify.success(t('connection.saved'), saved.name);
      onClose();
      if (openAfter) useTabs.getState().open(saved.id);
    } catch (error) {
      notify.error(t('connection.saved'), error);
    } finally {
      setSaving(false);
    }
  };

  // Onglets du formulaire, dans l'ordre choisi par l'utilisateur (glisser-déposer, gardé).
  const [tabOrder, setTabOrder] = useState<ConnectionTab[]>(storedTabOrder);
  const [pane, setPane] = useState<ConnectionTab>('connection');
  const visibleTabs = tabOrder.filter((tab) => tab !== 'network' || tunnelable);
  const reorderTabs = (next: ConnectionTab[]) => {
    const full = [...next, ...tabOrder.filter((tab) => !next.includes(tab))];
    setTabOrder(full);
    saveTabOrder(full);
  };
  const tabErrors: Partial<Record<ConnectionTab, boolean>> = touched
    ? {
        connection:
          missing.name ||
          missing.host ||
          missing.file ||
          missing.string ||
          missing.tenant ||
          missing.clientId ||
          missing.authorization ||
          missing.database,
        network: missing.sshHost || missing.sshKey,
      }
    : {};

  const passwordOptions = needsPassword && (
    <div className="password-options">
      <label className="check">
        <input
          type="checkbox"
          checked={savePassword}
          onChange={(e) => setSavePassword(e.target.checked)}
        />
        {t(encrypted ? 'connection.encrypted.save' : 'connection.savePassword')}
      </label>
      {connection?.hasPassword && !password && (
        <label className="check">
          <input type="checkbox" checked={forget} onChange={(e) => setForget(e.target.checked)} />
          {t(encrypted ? 'connection.encrypted.forget' : 'connection.forgetPassword')}
        </label>
      )}
    </div>
  );

  const error = (field: keyof typeof missing) =>
    touched && missing[field] ? (
      <span className="field-error">{t('connection.required')}</span>
    ) : null;

  return (
    <Modal
      open
      onClose={onClose}
      title={editing ? t('connection.titleEdit') : t('connection.titleNew')}
      icon={<Plug size={18} />}
      width={760}
      className="connection-dialog"
      footer={
        <>
          {/* Résultat du test dans le pied, toujours visible à côté de « Tester » (en bas du
              contenu, il fallait le faire défiler, surtout sur un petit écran) ; un long message
              d'erreur défile dans une hauteur bornée. */}
          <AnimatePresence>
            {test && (
              <motion.div
                className={`test-result in-footer ${test.status}`}
                role="status"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
              >
                <StatusIcon status={test.status} size={16} />
                <div className="test-result-text">
                  <strong>
                    {t(`check.status.${test.status}`)}
                    {test.status === 'ok' && test.ms !== null && (
                      <span className="check-ms"> · {formatDuration(test.ms)}</span>
                    )}
                  </strong>
                  {test.status === 'ok' && test.version && (
                    <div className="mono">{test.version}</div>
                  )}
                  {test.status === 'failed' && <div className="mono">{errorText(test.error)}</div>}
                  {test.status === 'failed' && (
                    <AzureSignIn error={test.error} onSignedIn={() => void runTest()} />
                  )}
                  {test.status === 'missing-password' && (
                    <div>
                      {t(
                        encrypted ? 'connection.encrypted.missing' : 'connection.testNeedsPassword',
                      )}
                    </div>
                  )}
                </div>
                {test.status !== 'running' && (
                  <button
                    type="button"
                    className="icon-btn small test-result-close"
                    onClick={() => setTest(null)}
                    title={t('common.close')}
                    aria-label={t('common.close')}
                  >
                    <X size={13} />
                  </button>
                )}
              </motion.div>
            )}
          </AnimatePresence>
          <button
            type="button"
            className="btn ghost"
            onClick={runTest}
            disabled={test?.status === 'running'}
          >
            {test?.status === 'running' ? <Spinner size={13} /> : <PlugZap size={15} />}
            {test?.status === 'running' ? t('connection.testing') : t('connection.test')}
          </button>
          <span className="grow" />
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn primary" onClick={save} disabled={saving}>
            {openAfter ? t('connection.saveAndConnect') : t('common.save')}
          </button>
        </>
      }
    >
      <div className="connection-layout">
        <ConnectionTabs
          tabs={visibleTabs}
          active={pane}
          errors={tabErrors}
          onSelect={setPane}
          onReorder={reorderTabs}
        />
        <div className="connection-pane" role="tabpanel">
          {pane === 'connection' && (
            <>
              <div className="form-grid">
                <Field label={t('connection.provider')}>
                  <ProviderSelect
                    value={config.provider}
                    onChange={(provider) => set({ provider, port: null })}
                  />
                </Field>
                <Field label={t('connection.name')}>
                  <input
                    className="input"
                    autoFocus
                    value={config.name}
                    placeholder={t('connection.namePlaceholder')}
                    onChange={(e) => {
                      setAutoName(false);
                      set({ name: e.target.value });
                    }}
                  />
                  {error('name')}
                </Field>
              </div>

              {isFile ? (
                <>
                  <Field
                    label={t('connection.file')}
                    help={
                      config.provider === 'duckdb'
                        ? t('connection.duckdbHelp')
                        : t('connection.sqliteHelp')
                    }
                  >
                    <div className="input-row">
                      <input
                        className="input mono"
                        value={config.file}
                        placeholder={
                          config.provider === 'duckdb'
                            ? 'C:\\data\\ventes.duckdb'
                            : 'C:\\data\\base.db'
                        }
                        onChange={(e) => set({ file: e.target.value })}
                      />
                      <button
                        type="button"
                        className="btn"
                        onClick={async () => {
                          const file = await backend.pickDatabaseFile(
                            t('connection.pickFile'),
                            config.provider,
                          );
                          if (!file) return;
                          // Chiffré ou non : reconnu au début du fichier.
                          const locked =
                            config.provider === 'sqlite' &&
                            (await backend.sqliteEncrypted(file).catch(() => encrypted));
                          set({
                            file,
                            encrypted: locked,
                            name: config.name || file.split(/[\\/]/).pop() || '',
                          });
                        }}
                      >
                        <FolderOpen size={15} /> {t('connection.browse')}
                      </button>
                    </div>
                    {error('file')}
                    {isAndroid() && <span className="faint">{t('connection.imported')}</span>}
                  </Field>
                  {config.provider === 'sqlite' && (
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={encrypted}
                        onChange={(e) => set({ encrypted: e.target.checked })}
                      />
                      {t('connection.encrypted.label')}
                    </label>
                  )}
                  {/* astuce React : AnimatePresence garde l'élément le temps de son animation de
                      sortie, alors que la condition l'a déjà retiré de l'arbre. */}
                  <AnimatePresence initial={false}>
                    {encrypted && (
                      <motion.div
                        key="key"
                        className="encrypted-key"
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                      >
                        <Field
                          label={t('connection.encrypted.key')}
                          help={
                            hasPassword
                              ? t('connection.encrypted.keep')
                              : t('connection.encrypted.keyHelp')
                          }
                        >
                          <input
                            className="input"
                            type="password"
                            value={password}
                            autoComplete="new-password"
                            placeholder={hasPassword ? '••••••••' : ''}
                            onChange={(e) => {
                              setPassword(e.target.value);
                              setTest(null);
                            }}
                          />
                        </Field>
                        {passwordOptions}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </>
              ) : isSalesforce ? (
                <SalesforceFields
                  config={config}
                  set={set}
                  grant={password}
                  saved={hasPassword}
                  touched={touched}
                  onAuthorized={(grant, username) => {
                    setPassword(grant);
                    set({ username: username || config.username });
                  }}
                />
              ) : (
                <>
                  <div className="connection-mode-bar">
                    <div
                      className="segmented connection-mode"
                      role="radiogroup"
                      aria-label={t('connection.mode.label')}
                    >
                      {(isOracle
                        ? (['fields', 'string', 'tns'] as const)
                        : (['fields', 'string'] as const)
                      ).map((value) => (
                        <button
                          key={value}
                          type="button"
                          role="radio"
                          aria-checked={shownMode === value}
                          className={shownMode === value ? 'active' : ''}
                          onClick={() => switchMode(value)}
                        >
                          {t(`connection.mode.${value}`)}
                        </button>
                      ))}
                    </div>
                    {stringMode && !tnsMode && hasFields && (
                      <button
                        type="button"
                        className="btn ghost small"
                        title={t('connection.copyString.fromFieldsHint')}
                        onClick={fromFields}
                      >
                        <WandSparkles size={14} /> {t('connection.copyString.fromFields')}
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn ghost small"
                      title={t('connection.copyString.hint')}
                      onClick={(e) => copyMenu(e.currentTarget)}
                    >
                      <ClipboardCopy size={14} /> {t('connection.copyString.button')}
                    </button>
                  </div>
                  {tnsMode ? (
                    <TnsFields
                      file={tns}
                      alias={text}
                      descriptor={descriptor}
                      invalid={touched && missing.string}
                      onChange={changeText}
                      onDirect={toDirect}
                    />
                  ) : stringMode ? (
                    <>
                      <Field
                        label={t('connection.string.label')}
                        help={t('connection.string.help')}
                      >
                        <textarea
                          className="textarea mono connection-string"
                          rows={3}
                          spellCheck={false}
                          autoComplete="off"
                          value={text}
                          placeholder={t(`connection.string.placeholder.${config.provider}`)}
                          onChange={(e) => changeText(e.target.value)}
                        />
                        {touched && missing.string && !parsed && (
                          <span className="field-error">{t('connection.required')}</span>
                        )}
                      </Field>
                      {parsed ? (
                        <StringSummary parsed={parsed} onFill={() => fill(parsed)} />
                      ) : (
                        text.trim() && (
                          <div className="connection-string-summary warn">
                            <TriangleAlert size={14} /> {t('connection.string.unknown')}
                          </div>
                        )
                      )}
                    </>
                  ) : (
                    <>
                      <div className="form-grid host-grid">
                        <Field label={t('connection.host')}>
                          <input
                            className="input mono"
                            value={config.host}
                            placeholder={t(`connection.hostPlaceholder.${config.provider}`)}
                            onChange={(e) => set({ host: e.target.value })}
                            onPaste={(e) => {
                              const pasted = e.clipboardData.getData('text');
                              if (!looksLikeString(pasted)) return;
                              const next = parseConnectionString(pasted, config.provider);
                              if (!next || isFileProvider(next.provider)) return;
                              e.preventDefault();
                              setMode('string');
                              changeText(pasted.trim());
                            }}
                          />
                          {error('host')}
                        </Field>
                        <Field label={t('connection.port')}>
                          <input
                            className="input mono"
                            inputMode="numeric"
                            value={config.port ?? ''}
                            placeholder={String(DEFAULT_PORTS[config.provider] ?? '')}
                            onChange={(e) => {
                              const port = Number(e.target.value.replace(/\D/g, ''));
                              set({ port: port > 0 && port < 65536 ? port : null });
                            }}
                          />
                        </Field>
                      </div>
                      <div className="form-grid">
                        {isOracle ? (
                          <OracleTarget
                            value={config.database}
                            sid={!!config.sid}
                            onChange={set}
                            error={error('database')}
                          />
                        ) : (
                          <Field label={t('connection.database')}>
                            <input
                              className="input mono"
                              value={config.database}
                              onChange={(e) => set({ database: e.target.value })}
                            />
                            {error('database')}
                          </Field>
                        )}
                        <Field label={t('connection.ssl')} help={t('connection.sslHelp')}>
                          <Select
                            value={config.ssl}
                            options={SSL_MODES.map((mode) => ({
                              value: mode,
                              label: t(`connection.sslModes.${mode}`),
                            }))}
                            disabled={config.provider === 'oracle'}
                            aria-label={t('connection.ssl')}
                            onChange={(ssl) => set({ ssl })}
                          />
                        </Field>
                      </div>
                      {config.provider === 'sql-server' && (
                        <Field
                          label={t('entra.auth')}
                          help={
                            config.integrated
                              ? t('connection.integratedHelp')
                              : config.entra
                                ? t(`entra.help.${config.entra.method}`)
                                : undefined
                          }
                        >
                          <Select<SqlServerAuth>
                            value={config.integrated ? 'windows' : (config.entra?.method ?? 'sql')}
                            aria-label={t('entra.auth')}
                            options={(
                              ['sql', 'windows', 'azure-cli', 'service-principal'] as const
                            ).map((value) => ({ value, label: t(`entra.methods.${value}`) }))}
                            onChange={(value) =>
                              set({
                                integrated: value === 'windows',
                                entra:
                                  value === 'azure-cli' || value === 'service-principal'
                                    ? { method: value, tenant: config.entra?.tenant ?? null }
                                    : null,
                              })
                            }
                          />
                        </Field>
                      )}
                    </>
                  )}
                  {isOracle && (
                    <div className="form-grid oracle-auth">
                      <Field
                        label={t('connection.privilege.label')}
                        help={t('connection.privilege.help')}
                      >
                        <Select<OraclePrivilege | ''>
                          value={config.privilege ?? ''}
                          options={[
                            { value: '', label: t('connection.privilege.none') },
                            ...ORACLE_PRIVILEGES.map((p) => ({ value: p, label: p.toUpperCase() })),
                          ]}
                          aria-label={t('connection.privilege.label')}
                          onChange={(value) => set({ privilege: value || null })}
                        />
                      </Field>
                      <label className="check integrated">
                        <input
                          type="checkbox"
                          checked={config.integrated}
                          onChange={(e) => set({ integrated: e.target.checked })}
                        />
                        <span>
                          {t('connection.osAuth')}
                          <span className="field-help"> — {t('connection.osAuthHelp')}</span>
                        </span>
                      </label>
                    </div>
                  )}
                  {entra === 'service-principal' && (
                    <Field label={t('entra.tenant')} help={t('entra.tenantHelp')}>
                      <input
                        className={`input mono${touched && missing.tenant ? ' invalid' : ''}`}
                        value={config.entra?.tenant ?? ''}
                        autoComplete="off"
                        placeholder="contoso.onmicrosoft.com"
                        onChange={(e) =>
                          set({ entra: { method: 'service-principal', tenant: e.target.value } })
                        }
                      />
                      {touched && missing.tenant && (
                        <span className="field-error">{t('connection.required')}</span>
                      )}
                    </Field>
                  )}
                  {!integrated && entra !== 'azure-cli' && (
                    <div className="form-grid">
                      <Field
                        label={
                          entra === 'service-principal'
                            ? t('entra.clientId')
                            : t('connection.username')
                        }
                      >
                        <input
                          className="input mono"
                          value={config.username}
                          autoComplete="off"
                          placeholder={stringMode ? (parsed?.fields.username ?? '') : ''}
                          onChange={(e) => set({ username: e.target.value })}
                          // « sys as sysdba » tapé comme dans SQL*Plus : privilège choisi à part.
                          onBlur={() => {
                            if (!isOracle) return;
                            const account = splitOracleAccount(config.username);
                            if (account.privilege) set(account);
                          }}
                        />
                      </Field>
                      <Field
                        label={
                          entra === 'service-principal'
                            ? t('entra.secret')
                            : t('connection.password')
                        }
                        help={hasPassword ? t('connection.passwordKeep') : undefined}
                      >
                        <input
                          className="input"
                          type="password"
                          value={password}
                          autoComplete="new-password"
                          placeholder={
                            stringMode && parsed?.password
                              ? t('connection.string.passwordFromString')
                              : hasPassword
                                ? '••••••••'
                                : ''
                          }
                          onChange={(e) => {
                            setPassword(e.target.value);
                            setTest(null);
                            setSchemaChoices(NO_CHOICES);
                          }}
                        />
                      </Field>
                    </div>
                  )}
                  {passwordOptions}
                </>
              )}

              {withSchema && (
                <Field
                  label={t('connection.schema.label')}
                  help={
                    schemaChoices.status === 'loading'
                      ? t('connection.schema.loading')
                      : schemaChoices.status === 'error'
                        ? t('connection.schema.failed', { message: schemaChoices.message })
                        : t('connection.schema.help')
                  }
                >
                  {/* Liste lue sur le serveur à la première ouverture ; saisie libre aussi. */}
                  <Combobox
                    className="mono"
                    value={config.schema ?? ''}
                    suggestions={schemaChoices.names}
                    placeholder={t('connection.schema.placeholder')}
                    aria-label={t('connection.schema.label')}
                    onFocus={() => void loadSchemas()}
                    onChange={(schema) => set({ schema })}
                  />
                </Field>
              )}
            </>
          )}
          {pane === 'network' && (
            <>
              {tunnelable && (
                <SshFields
                  ssh={config.ssh ?? null}
                  stringMode={stringMode}
                  verifyFull={config.ssl === 'verify-full'}
                  secret={sshSecret}
                  hasSecret={!!connection?.hasSshSecret}
                  touched={touched}
                  onChange={(next) => set({ ssh: next })}
                  onSecret={(value) => {
                    setSshSecret(value);
                    setTest(null);
                    setSchemaChoices(NO_CHOICES);
                  }}
                />
              )}
            </>
          )}
          {pane === 'security' && (
            <>
              <div className="form-grid safeguards-fields">
                <Field label={t('safeguards.environment')} help={t('safeguards.environmentDesc')}>
                  <Select<ConnectionEnvironment | ''>
                    value={config.environment ?? ''}
                    aria-label={t('safeguards.environment')}
                    options={[
                      { value: '', label: t('safeguards.environmentNone') },
                      ...CONNECTION_ENVIRONMENTS.map((value) => ({
                        value,
                        label: t(`safeguards.environments.${value}`),
                      })),
                    ]}
                    onChange={(environment) =>
                      set({
                        environment: environment || null,
                        // Production sans couleur : rouge, comme le reste de la suite.
                        ...(environment === 'production' && !config.color ? { color: 'red' } : {}),
                      })
                    }
                  />
                </Field>
              </div>
              <label className="check read-only">
                <input
                  type="checkbox"
                  checked={!!config.readOnly}
                  onChange={(e) => set({ readOnly: e.target.checked })}
                />
                <span>
                  {t('safeguards.readOnly')}
                  <span className="field-help"> — {t('safeguards.readOnlyDesc')}</span>
                </span>
              </label>
              {isOracle && (
                <label className="check read-only">
                  <input
                    type="checkbox"
                    checked={!!config.diagnosticsPack}
                    onChange={(e) => set({ diagnosticsPack: e.target.checked })}
                  />
                  <span>
                    {t('safeguards.diagnosticsPack')}
                    <span className="field-help"> — {t('safeguards.diagnosticsPackDesc')}</span>
                  </span>
                </label>
              )}
              <MaskingFields
                masking={config.masking ?? null}
                onChange={(masking) => set({ masking })}
              />
            </>
          )}
          {pane === 'organisation' && (
            <>
              <Field
                label={t('connection.folder')}
                help={
                  newFolder
                    ? t('connection.folderNew', { name: normalizeFolder(config.folder) })
                    : undefined
                }
              >
                <Combobox
                  value={config.folder ?? ''}
                  suggestions={folders}
                  placeholder={t('connection.folderPlaceholder')}
                  aria-label={t('connection.folder')}
                  onChange={(folder) => set({ folder })}
                />
              </Field>
              <Field label={t('home.tags.label')} help={t('home.tags.help')}>
                <TagInput
                  tags={config.tags ?? []}
                  suggestions={tags}
                  onChange={(next) => set({ tags: next })}
                />
              </Field>
              <Field label={t('connection.color')} help={t('connection.colorHelp')}>
                <div className="color-picker">
                  <button
                    type="button"
                    className={`color-dot none${!config.color ? ' selected' : ''}`}
                    title={t('connection.noColor')}
                    onClick={() => set({ color: null })}
                  />
                  {CONNECTION_COLORS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      className={`color-dot${config.color === color ? ' selected' : ''}`}
                      style={{ background: `var(--tg-${color})` }}
                      title={t(`common.colors.${color}`)}
                      onClick={() => set({ color })}
                    >
                      {config.color === color && <Check size={12} />}
                    </button>
                  ))}
                </div>
              </Field>
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}

/** Ce que dit la chaîne : base, format, champs trouvés, gardée telle quelle ou non. */
/**
 * Mode TNS : alias choisi parmi ceux du tnsnames.ora du poste (ou tapé, le client Oracle le
 * cherchant alors dans sa propre configuration), descripteur résumé, conversion en
 * connexion directe.
 */
function TnsFields({
  file,
  alias,
  descriptor,
  invalid,
  onChange,
  onDirect,
}: {
  /** `undefined` : en cours de lecture ; `null` : aucun tnsnames.ora trouvé. */
  file: TnsFile | null | undefined;
  alias: string;
  descriptor: string | undefined;
  invalid: boolean;
  onChange: (alias: string) => void;
  onDirect: (descriptor: string) => void;
}) {
  const t = useT();
  const names = useMemo(() => file?.aliases.map((a) => a.name) ?? [], [file]);
  const summary = descriptor ? tnsSummary(descriptor) : null;
  return (
    <>
      <Field
        label={t('connection.tns.alias')}
        help={
          file
            ? t('connection.tns.found', { count: names.length, path: file.path })
            : file === null
              ? t('connection.tns.none')
              : t('connection.tns.loading')
        }
      >
        <Combobox
          className="input mono"
          value={alias}
          suggestions={names}
          spellCheck={false}
          autoComplete="off"
          placeholder={names[0] ?? 'ORCL'}
          aria-label={t('connection.tns.alias')}
          onChange={(value) => onChange(value.trim().toUpperCase())}
        />
        {invalid && <span className="field-error">{t('connection.required')}</span>}
      </Field>
      {alias.trim() && file !== undefined && (
        <div className={`connection-string-summary${summary ? '' : ' warn'}`}>
          {summary ? (
            <>
              <div className="connection-string-head">
                <Route size={15} />
                <strong className="mono ellipsis">{summary.text || descriptor}</strong>
                <span className="grow" />
                <button
                  type="button"
                  className="btn small"
                  title={t('connection.tns.directHint')}
                  onClick={() => descriptor && onDirect(descriptor)}
                >
                  <ListChecks size={14} /> {t('connection.tns.direct')}
                </button>
              </div>
              {summary.notes.includes('failover') && (
                <p className="faint">{t('connection.tns.failover')}</p>
              )}
              <p className="faint">{t('connection.tns.kept')}</p>
            </>
          ) : (
            <span>
              <TriangleAlert size={14} /> {t('connection.tns.unknown')}
            </span>
          )}
        </div>
      )}
    </>
  );
}

/**
 * Cible Oracle saisie par champs : nom de service (EZConnect, le cas courant) ou SID de
 * l'instance (anciennes bases, RAC visé sur une instance), choisi à côté du libellé.
 */
function OracleTarget({
  value,
  sid,
  onChange,
  error,
}: {
  value: string;
  sid: boolean;
  onChange: (patch: Partial<ConnectionConfig>) => void;
  error: ReactNode;
}) {
  const t = useT();
  return (
    <div className="field oracle-target">
      {/* Le choix tient lieu de libellé, comme les boutons radio de SQL Developer. */}
      <Segmented<'service' | 'sid'>
        value={sid ? 'sid' : 'service'}
        options={[
          {
            value: 'service',
            label: t('connection.byService'),
            title: t('connection.serviceHint'),
          },
          { value: 'sid', label: t('connection.bySid'), title: t('connection.sidHint') },
        ]}
        onChange={(next) => onChange({ sid: next === 'sid' })}
      />
      <input
        className="input mono"
        aria-label={sid ? t('connection.sid') : t('connection.service')}
        value={value}
        placeholder={sid ? t('connection.sidPlaceholder') : t('connection.servicePlaceholder')}
        onChange={(e) => onChange({ database: e.target.value })}
      />
      {error}
      <span className="field-help">{t('connection.oracleHelp')}</span>
    </div>
  );
}

function StringSummary({ parsed, onFill }: { parsed: ParsedConnection; onFill: () => void }) {
  const t = useT();
  const f = parsed.fields;
  const items: [string, string][] = [
    [t('connection.host'), f.host ?? ''],
    [t('connection.port'), f.port ? String(f.port) : ''],
    [
      parsed.provider !== 'oracle'
        ? t('connection.database')
        : f.sid
          ? t('connection.sid')
          : t('connection.service'),
      f.database ?? '',
    ],
    [t('connection.username'), f.username ?? ''],
    [t('connection.privilege.label'), f.privilege?.toUpperCase() ?? ''],
    [t('connection.ssl'), f.ssl ? t(`connection.sslModes.${f.ssl}`) : ''],
  ];
  return (
    <div className={`connection-string-summary${parsed.raw ? '' : ' warn'}`}>
      <div className="connection-string-head">
        <ProviderBadge provider={parsed.provider} size={18} />
        <strong>
          {t('connection.string.detected', {
            provider: t(`common.providers.${parsed.provider}`),
            format: t(`connection.string.formats.${parsed.format}`),
          })}
        </strong>
        <span className="grow" />
        <button type="button" className="btn small" onClick={onFill}>
          <ListChecks size={14} /> {t('connection.string.fill')}
        </button>
      </div>
      <div className="connection-string-fields">
        {items
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <span key={label}>
              <span className="faint">{label}</span> <span className="mono">{value}</span>
            </span>
          ))}
        {f.integrated && <span>{t('connection.integrated')}</span>}
      </div>
      <p>
        {parsed.raw ? (
          <>
            <Check size={13} /> {t('connection.string.kept')}
          </>
        ) : (
          <>
            <TriangleAlert size={13} />{' '}
            {t('connection.string.notUsable', {
              provider: t(`common.providers.${parsed.provider}`),
            })}
          </>
        )}
      </p>
      {parsed.password && (
        <p>
          <KeyRound size={13} /> {t('connection.string.passwordFound')}
        </p>
      )}
    </div>
  );
}

/**
 * Tunnel SSH d'une connexion (issue #16) : serveur de rebond, compte, mot de passe ou clé
 * privée. Le secret saisi part au trousseau à l'enregistrement, jamais dans la connexion.
 */
function SshFields({
  ssh,
  stringMode,
  verifyFull,
  secret,
  hasSecret,
  touched,
  onChange,
  onSecret,
}: {
  ssh: SshTunnel | null;
  stringMode: boolean;
  verifyFull: boolean;
  secret: string;
  hasSecret: boolean;
  touched: boolean;
  onChange: (ssh: SshTunnel | null) => void;
  onSecret: (value: string) => void;
}) {
  const t = useT();
  // Astuce React : `patch` repart de la valeur reçue en props, pas d'un état local recopié ;
  // le parent reste la seule source de vérité (un seul `set` côté fenêtre).
  const patch = (value: Partial<SshTunnel>) => ssh && onChange({ ...ssh, ...value });
  const chooseKey = async () => {
    const file = await backend.pickKeyFile(t('ssh.browse'));
    if (file) patch({ keyFile: file });
  };
  return (
    <div className="ssh-fields">
      <label className="check">
        <input
          type="checkbox"
          checked={!!ssh}
          disabled={stringMode}
          onChange={(e) =>
            onChange(
              e.target.checked
                ? { host: '', port: null, username: '', auth: 'password', keyFile: null }
                : null,
            )
          }
        />
        <span>
          {t('ssh.enable')}
          <span className="field-help"> — {t('ssh.enableHelp')}</span>
        </span>
      </label>
      {stringMode && <span className="field-help">{t('ssh.stringMode')}</span>}
      <AnimatePresence initial={false}>
        {ssh && !stringMode && (
          <motion.div
            className="ssh-body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18 }}
          >
            <div className="form-grid">
              <Field label={t('ssh.host')}>
                <input
                  className={`input mono${touched && !ssh.host.trim() ? ' invalid' : ''}`}
                  value={ssh.host}
                  autoComplete="off"
                  placeholder="bastion.example.com"
                  onChange={(e) => patch({ host: e.target.value })}
                />
                {touched && !ssh.host.trim() && (
                  <span className="field-error">{t('connection.required')}</span>
                )}
              </Field>
              <Field label={t('ssh.port')}>
                <input
                  className="input mono"
                  inputMode="numeric"
                  value={ssh.port ?? ''}
                  placeholder="22"
                  onChange={(e) => {
                    const port = Number.parseInt(e.target.value, 10);
                    patch({ port: Number.isFinite(port) && port > 0 ? port : null });
                  }}
                />
              </Field>
              <Field label={t('ssh.username')}>
                <input
                  className="input mono"
                  value={ssh.username}
                  autoComplete="off"
                  onChange={(e) => patch({ username: e.target.value })}
                />
              </Field>
              <Field label={t('ssh.auth')}>
                <Select<SshAuth>
                  value={ssh.auth}
                  aria-label={t('ssh.auth')}
                  options={(['password', 'key'] as const).map((value) => ({
                    value,
                    label: t(`ssh.auths.${value}`),
                  }))}
                  onChange={(auth) => patch({ auth })}
                />
              </Field>
              {ssh.auth === 'key' && (
                <Field label={t('ssh.keyFile')}>
                  <div className="input-row">
                    <input
                      className={`input mono${touched && !ssh.keyFile?.trim() ? ' invalid' : ''}`}
                      value={ssh.keyFile ?? ''}
                      placeholder="~/.ssh/id_ed25519"
                      onChange={(e) => patch({ keyFile: e.target.value || null })}
                    />
                    <button
                      type="button"
                      className="icon-btn"
                      title={t('ssh.browse')}
                      aria-label={t('ssh.browse')}
                      onClick={() => void chooseKey()}
                    >
                      <FolderOpen size={15} />
                    </button>
                  </div>
                  {touched && !ssh.keyFile?.trim() && (
                    <span className="field-error">{t('connection.required')}</span>
                  )}
                </Field>
              )}
              <Field
                label={t(ssh.auth === 'key' ? 'ssh.passphrase' : 'ssh.password')}
                help={
                  hasSecret
                    ? t('ssh.keepSecret')
                    : ssh.auth === 'key'
                      ? t('ssh.passphraseHelp')
                      : undefined
                }
              >
                <input
                  className="input"
                  type="password"
                  value={secret}
                  autoComplete="new-password"
                  placeholder={hasSecret ? '••••••••' : ''}
                  onChange={(e) => onSecret(e.target.value)}
                />
              </Field>
            </div>
            <span className="field-help">{t('ssh.targetHelp')}</span>
            {verifyFull && <span className="field-error">{t('ssh.verifyFull')}</span>}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

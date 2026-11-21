import { AnimatePresence, motion } from 'motion/react';
import {
  CircleCheck,
  CircleDashed,
  CircleMinus,
  CircleX,
  CloudDownload,
  FileArchive,
  FlaskConical,
  FolderOpen,
  HardDrive,
  KeyRound,
  Pencil,
  SquareTerminal,
  Wand2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { needsPassword, type SavedConnection } from '../../lib/types';
import { ownerOf } from '../../lib/utplsqlActions';
import {
  nameLimit,
  passwordProblem,
  randomPassword,
  schemaNameProblem,
  testSchemaName,
  UT_OWNER,
} from '../../lib/utplsqlSetup';
import {
  openTestsConnection,
  prepareTests,
  type SetupRequest,
  type SetupSource,
  type SetupStep,
  type StepState,
} from '../../lib/utplsqlSetupActions';
import { useConnections } from '../../store/connections';
import { useLayout } from '../../store/layout';
import { useSessions } from '../../store/sessions';
import { tabById, useTabs } from '../../store/tabs';
import { Select, type SelectItem } from '../Select';
import { Modal, Spinner } from '../ui';

const STEPS: SetupStep[] = ['connect', 'check', 'source', 'install', 'tests', 'connection'];
/** Choix « nouvelle connexion SYS » dans la liste des comptes d'administration. */
const NEW_ADMIN = '+new';

type Progress = Record<SetupStep, { state: StepState; detail?: string }>;
const idle = (): Progress =>
  Object.fromEntries(STEPS.map((s) => [s, { state: 'pending' }])) as Progress;

/**
 * Assistant « Préparer les tests » (Oracle) : utPLSQL installé dans son propre schéma par le
 * script officiel (téléchargé, ou archive / dossier du poste pour un environnement fermé), puis
 * un schéma de tests dédié à l'application, avec les droits sur ses objets et sa connexion.
 * Les scripts s'exécutent dans un onglet du compte d'administration (console visible).
 */
export function UtplsqlSetupDialog({ tabId, onClose }: { tabId: string; onClose: () => void }) {
  const t = useT();
  const appId = useTabs((s) => s.tabs.find((tab) => tab.id === tabId)?.connectionId ?? null);
  const connections = useConnections((s) => s.list);
  const app = connections.find((c) => c.id === appId);
  const version = useSessions((s) => s.byTab[tabId]?.info?.server.version);
  const limit = nameLimit(version);
  // Astuce React : l'initialiseur de `useState` (une fonction) ne s'exécute qu'au premier
  // rendu ; le schéma de l'application est lu une fois, à l'ouverture.
  const [appSchema] = useState(() => (ownerOf(tabId) ?? app?.username ?? '').toUpperCase());

  // Comptes d'administration proposés : connexions Oracle du même serveur d'abord.
  const admins = useMemo(() => {
    const same = (c: SavedConnection) =>
      !!app && c.host === app.host && c.port === app.port && c.database === app.database;
    return connections
      .filter((c) => c.provider === 'oracle' && c.id !== appId)
      .sort((a, b) => Number(same(b)) - Number(same(a)) || a.name.localeCompare(b.name));
  }, [connections, app, appId]);
  const sysLike = admins.find((c) => c.privilege === 'sysdba' && app && c.host === app.host);
  const [admin, setAdmin] = useState<string>(() => sysLike?.id ?? NEW_ADMIN);
  const [adminPassword, setAdminPassword] = useState('');
  // Connexion sans mot de passe enregistré : saisi ici (la fenêtre de mot de passe prendrait
  // la place de l'assistant).
  const chosenAdmin = admins.find((c) => c.id === admin);
  const askAdminPassword =
    admin === NEW_ADMIN ||
    (!!chosenAdmin && !chosenAdmin.hasPassword && needsPassword(chosenAdmin));

  const [sourceKind, setSourceKind] = useState<'download' | 'path'>('download');
  const [path, setPath] = useState('');
  const [owner, setOwner] = useState(UT_OWNER);
  const [tablespace, setTablespace] = useState('');
  const [tests, setTests] = useState(() => testSchemaName(appSchema, limit));
  const [password, setPassword] = useState(() => randomPassword(16));
  const [synonyms, setSynonyms] = useState(true);
  const [saveConnection, setSaveConnection] = useState(true);

  const [progress, setProgress] = useState<Progress | null>(null);
  const [result, setResult] = useState<{ connectionId: string | null; adminTabId: string } | null>(
    null,
  );
  const running = !!progress && !result && STEPS.some((s) => progress[s].state === 'running');
  const failed = !!progress && STEPS.some((s) => progress[s].state === 'failed');
  // Console utile seulement si un script a été lancé (installation, schéma de tests).
  const scriptFailed =
    !!progress && (progress.install.state === 'failed' || progress.tests.state === 'failed');

  const testsProblem = schemaNameProblem(tests, limit);
  const ownerProblem = schemaNameProblem(owner, limit);
  const pwdProblem = passwordProblem(password);
  const invalid =
    !app ||
    !appSchema ||
    !!testsProblem ||
    !!ownerProblem ||
    !!pwdProblem ||
    (askAdminPassword && !adminPassword) ||
    (sourceKind === 'path' && !path);

  const pick = async (directory: boolean) => {
    const chosen = directory
      ? await backend.pickDirectory(t('utplsqlSetup.pickFolder'))
      : await backend.pickZipFile(t('utplsqlSetup.pickZip'));
    if (chosen) setPath(chosen);
  };

  const start = async () => {
    if (!app || invalid) return;
    const source: SetupSource =
      sourceKind === 'download' ? { kind: 'download' } : { kind: 'path', path };
    const request: SetupRequest = {
      appConnectionId: app.id,
      app: appSchema,
      adminConnectionId: admin === NEW_ADMIN ? null : admin,
      adminPassword: askAdminPassword ? adminPassword : undefined,
      source,
      owner: owner.trim().toUpperCase(),
      tablespace,
      tests: tests.trim().toUpperCase(),
      password,
      synonyms,
      saveConnection,
    };
    setResult(null);
    setProgress(idle());
    const done = await prepareTests(
      request,
      (step, state, detail) =>
        setProgress((p) => ({ ...(p ?? idle()), [step]: { state, detail } })),
      // Connexion SYS enregistrée : choisie dans la liste si l'on recommence.
      (id) => setAdmin(id),
    );
    if (done) setResult({ connectionId: done.connection?.id ?? null, adminTabId: done.adminTabId });
  };

  const showConsole = () => {
    const adminTab =
      result?.adminTabId ?? useTabs.getState().tabs.find((x) => x.connectionId === admin)?.id;
    if (adminTab && tabById(adminTab)) {
      useTabs.getState().activate(adminTab);
      useLayout.getState().show('console');
    }
    onClose();
  };

  const adminOptions: SelectItem<string>[] = [
    ...admins.map((c) => ({
      value: c.id,
      label: c.name,
      hint: c.privilege ? `${c.username} AS ${c.privilege.toUpperCase()}` : c.username,
    })),
    ...(admins.length ? (['-'] as const) : []),
    { value: NEW_ADMIN, label: t('utplsqlSetup.adminNew') },
  ];

  const nameError = (problem: ReturnType<typeof schemaNameProblem>) =>
    problem ? t(`utplsqlSetup.nameProblems.${problem}`, { limit }) : null;

  return (
    <Modal
      open
      title={t('utplsqlSetup.title')}
      icon={<FlaskConical size={18} />}
      onClose={running ? () => undefined : onClose}
      width={640}
      className="utplsql-setup"
      footer={
        result ? (
          <>
            <button type="button" className="btn" onClick={showConsole}>
              <SquareTerminal size={14} /> {t('utplsqlSetup.showConsole')}
            </button>
            <span className="grow" />
            {result.connectionId ? (
              <button
                type="button"
                className="btn primary"
                onClick={() => {
                  openTestsConnection(result.connectionId!);
                  onClose();
                }}
              >
                <FlaskConical size={14} /> {t('utplsqlSetup.openTests')}
              </button>
            ) : (
              <button type="button" className="btn primary" onClick={onClose}>
                {t('common.close')}
              </button>
            )}
          </>
        ) : (
          <>
            {scriptFailed && (
              <button type="button" className="btn" onClick={showConsole}>
                <SquareTerminal size={14} /> {t('utplsqlSetup.showConsole')}
              </button>
            )}
            <span className="grow" />
            {failed ? (
              <button type="button" className="btn" onClick={() => setProgress(null)}>
                <Pencil size={14} /> {t('utplsqlSetup.edit')}
              </button>
            ) : (
              <button type="button" className="btn" disabled={running} onClick={onClose}>
                {t('common.cancel')}
              </button>
            )}
            <button
              type="button"
              className="btn primary"
              disabled={invalid || running}
              onClick={() => void start()}
            >
              {running ? <Spinner size={13} /> : <Wand2 size={14} />}{' '}
              {failed ? t('utplsqlSetup.retry') : t('utplsqlSetup.start')}
            </button>
          </>
        )
      }
    >
      <p className="setup-intro faint">
        {t('utplsqlSetup.intro', { app: appSchema, tests: tests || '…', owner })}
      </p>
      <AnimatePresence mode="wait" initial={false}>
        {progress ? (
          <motion.ol
            key="steps"
            className="setup-steps"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
          >
            {STEPS.map((step) => (
              <StepLine
                key={step}
                label={t(`utplsqlSetup.steps.${step}`)}
                state={progress[step].state}
                detail={progress[step].detail}
              />
            ))}
            {result && (
              <motion.li
                className="setup-done"
                initial={{ opacity: 0, scale: 0.97 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.22 }}
              >
                <strong>{t('utplsqlSetup.done')}</strong>
                <span>
                  {t('utplsqlSetup.doneHint', { app: appSchema, tests: tests.toUpperCase() })}
                </span>
              </motion.li>
            )}
          </motion.ol>
        ) : (
          <motion.div
            key="form"
            className="setup-form"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.15 }}
          >
            <section>
              <h4>
                <KeyRound size={14} /> {t('utplsqlSetup.admin')}
              </h4>
              <Select
                value={admin}
                options={adminOptions}
                onChange={setAdmin}
                aria-label={t('utplsqlSetup.admin')}
              />
              {askAdminPassword && (
                <label className="field">
                  <span className="field-label">
                    {admin === NEW_ADMIN
                      ? t('utplsqlSetup.adminPassword')
                      : t('utplsqlSetup.adminPasswordOf', { user: chosenAdmin?.username ?? '' })}
                  </span>
                  <input
                    className="input"
                    type="password"
                    autoComplete="off"
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                  />
                </label>
              )}
              <span className="field-help">{t('utplsqlSetup.adminHint')}</span>
            </section>

            <section>
              <h4>
                <FileArchive size={14} /> {t('utplsqlSetup.source')}
              </h4>
              <div className="segmented" role="radiogroup" aria-label={t('utplsqlSetup.source')}>
                {(['download', 'path'] as const).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    role="radio"
                    aria-checked={sourceKind === kind}
                    className={sourceKind === kind ? 'active' : ''}
                    onClick={() => setSourceKind(kind)}
                  >
                    {kind === 'download' ? <CloudDownload size={14} /> : <HardDrive size={14} />}{' '}
                    {t(kind === 'download' ? 'utplsqlSetup.download' : 'utplsqlSetup.local')}
                  </button>
                ))}
              </div>
              {sourceKind === 'download' ? (
                <span className="field-help">{t('utplsqlSetup.downloadHint')}</span>
              ) : (
                <>
                  <div className="setup-path">
                    <span className={`mono ellipsis ${path ? '' : 'faint'}`} title={path}>
                      {path || t('utplsqlSetup.noPath')}
                    </span>
                    <button type="button" className="btn small" onClick={() => void pick(false)}>
                      <FileArchive size={13} /> {t('utplsqlSetup.pickZip')}
                    </button>
                    <button type="button" className="btn small" onClick={() => void pick(true)}>
                      <FolderOpen size={13} /> {t('utplsqlSetup.pickFolder')}
                    </button>
                  </div>
                  <span className="field-help">{t('utplsqlSetup.localHint')}</span>
                </>
              )}
              <div className="setup-row">
                <label className="field">
                  <span className="field-label">{t('utplsqlSetup.owner')}</span>
                  <input
                    className={`input mono ${ownerProblem ? 'invalid' : ''}`}
                    value={owner}
                    spellCheck={false}
                    onChange={(e) => setOwner(e.target.value.toUpperCase())}
                  />
                  {nameError(ownerProblem) && (
                    <span className="field-error">{nameError(ownerProblem)}</span>
                  )}
                </label>
                <label className="field">
                  <span className="field-label">{t('utplsqlSetup.tablespace')}</span>
                  <input
                    className="input mono"
                    value={tablespace}
                    spellCheck={false}
                    placeholder={t('utplsqlSetup.tablespaceHint', { app: appSchema })}
                    onChange={(e) => setTablespace(e.target.value.toUpperCase())}
                  />
                </label>
              </div>
              <span className="field-help">{t('utplsqlSetup.ownerHint')}</span>
            </section>

            <section>
              <h4>
                <FlaskConical size={14} /> {t('utplsqlSetup.tests')}
              </h4>
              <div className="setup-row">
                <label className="field">
                  <span className="field-label">{t('utplsqlSetup.testsSchema')}</span>
                  <input
                    className={`input mono ${testsProblem ? 'invalid' : ''}`}
                    value={tests}
                    spellCheck={false}
                    onChange={(e) => setTests(e.target.value.toUpperCase())}
                  />
                  {nameError(testsProblem) && (
                    <span className="field-error">{nameError(testsProblem)}</span>
                  )}
                </label>
                <label className="field">
                  <span className="field-label">{t('utplsqlSetup.password')}</span>
                  <div className="setup-password">
                    <input
                      className={`input mono ${pwdProblem ? 'invalid' : ''}`}
                      value={password}
                      spellCheck={false}
                      autoComplete="off"
                      onChange={(e) => setPassword(e.target.value)}
                    />
                    <button
                      type="button"
                      className="icon-btn"
                      title={t('utplsqlSetup.generate')}
                      aria-label={t('utplsqlSetup.generate')}
                      onClick={() => setPassword(randomPassword(16))}
                    >
                      <Wand2 size={14} />
                    </button>
                  </div>
                  {pwdProblem && (
                    <span className="field-error">
                      {t(`utplsqlSetup.passwordProblems.${pwdProblem}`)}
                    </span>
                  )}
                </label>
              </div>
              <span className="field-help">{t('utplsqlSetup.testsHint', { app: appSchema })}</span>
              <label className="check">
                <input
                  type="checkbox"
                  checked={synonyms}
                  onChange={(e) => setSynonyms(e.target.checked)}
                />
                <span>{t('utplsqlSetup.synonyms', { app: appSchema })}</span>
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={saveConnection}
                  onChange={(e) => setSaveConnection(e.target.checked)}
                />
                <span>{t('utplsqlSetup.saveConnection')}</span>
              </label>
            </section>
          </motion.div>
        )}
      </AnimatePresence>
    </Modal>
  );
}

function StepLine({ label, state, detail }: { label: string; state: StepState; detail?: string }) {
  return (
    <li className={`setup-step ${state}`}>
      <span className="setup-step-icon">
        {state === 'running' ? (
          <Spinner size={15} />
        ) : state === 'done' ? (
          <CircleCheck size={16} />
        ) : state === 'failed' ? (
          <CircleX size={16} />
        ) : state === 'skipped' ? (
          <CircleMinus size={16} />
        ) : (
          <CircleDashed size={16} />
        )}
      </span>
      <span className="setup-step-label">{label}</span>
      {detail && <span className="setup-step-detail">{detail}</span>}
    </li>
  );
}

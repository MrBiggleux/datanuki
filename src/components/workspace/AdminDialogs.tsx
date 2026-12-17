import { KeyRound, ShieldCheck, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { useT } from '../../i18n';
import type { AdminContext, AdminScript } from '../../lib/admin/model';
import { scramSha256 } from '../../lib/admin/scram';
import {
  createScript,
  passwordProblem,
  passwordScript,
  type Principal,
  type PrincipalKind,
  type PrincipalList,
} from '../../lib/admin/users';
import { runAdminScript } from '../../lib/adminActions';
import { Field, Modal, Spinner } from '../ui';

/** Mot de passe tel qu'écrit dans l'instruction : PostgreSQL reçoit son empreinte SCRAM. */
const prepared = (context: AdminContext, password: string) =>
  context.provider === 'postgres' ? scramSha256(password) : Promise.resolve(password);

/** Deux champs de mot de passe, avec ce qui les empêche d'être acceptés. */
function PasswordFields({
  context,
  password,
  confirm,
  onPassword,
  onConfirm,
}: {
  context: AdminContext;
  password: string;
  confirm: string;
  onPassword: (v: string) => void;
  onConfirm: (v: string) => void;
}) {
  const t = useT();
  const problem = password ? passwordProblem(context.provider, password) : null;
  const mismatch = !!confirm && confirm !== password;
  return (
    <>
      <Field label={t('admin.dialogs.password')}>
        <input
          className="input"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => onPassword(e.target.value)}
        />
      </Field>
      <Field label={t('admin.dialogs.confirmPassword')}>
        <input
          className="input"
          type="password"
          autoComplete="new-password"
          value={confirm}
          aria-invalid={mismatch}
          onChange={(e) => onConfirm(e.target.value)}
        />
      </Field>
      {problem === 'quote' && (
        <span className="field-error">{t('admin.dialogs.passwordQuote')}</span>
      )}
      {mismatch && <span className="field-error">{t('admin.dialogs.mismatch')}</span>}
      <p className="faint admin-hint">
        {t(
          context.provider === 'postgres' ? 'admin.dialogs.scramNote' : 'admin.dialogs.secretNote',
        )}
      </p>
    </>
  );
}

const passwordReady = (context: AdminContext, password: string, confirm: string) =>
  !passwordProblem(context.provider, password) && password === confirm;

/** Création d'un compte ou d'un rôle, avec les rôles accordés tout de suite. */
export function CreatePrincipalDialog({
  tabId,
  context,
  kind,
  list,
  onClose,
  onCreated,
}: {
  tabId: string;
  context: AdminContext;
  kind: PrincipalKind;
  list: PrincipalList;
  onClose: () => void;
  onCreated: () => void;
}) {
  const t = useT();
  const { provider } = context;
  const [name, setName] = useState('');
  const [host, setHost] = useState('%');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [connect, setConnect] = useState(true);
  const [roles, setRoles] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const user = kind === 'user';
  const mysql = provider === 'mysql' || provider === 'mariadb';
  // Rôles proposés : ceux de la base courante pour SQL Server (l'utilisateur y est créé).
  const level = provider === 'sql-server' && (!user || connect) ? 'database' : 'server';
  const choices = list.principals.filter(
    (p) =>
      p.kind === 'role' &&
      p.level === level &&
      p.name !== 'public' &&
      p.status !== 'APPLICATION_ROLE' &&
      !p.system,
  );
  const systemChoices = list.principals.filter(
    (p) =>
      p.kind === 'role' &&
      p.level === level &&
      p.name !== 'public' &&
      p.status !== 'APPLICATION_ROLE' &&
      p.system,
  );
  const ready =
    !!name.trim() && (!user || passwordReady(context, password, confirm)) && (!mysql || !!host);
  const connectLabel =
    provider === 'oracle'
      ? t('admin.dialogs.connectOracle')
      : provider === 'sql-server'
        ? t('admin.dialogs.connectSqlServer')
        : null;

  const create = async () => {
    setBusy(true);
    try {
      const chosen = [...choices, ...systemChoices].filter((r) => roles.includes(r.name));
      const script: AdminScript = createScript(context, {
        kind,
        name: name.trim(),
        host: host.trim(),
        password: user ? await prepared(context, password) : undefined,
        roles: provider === 'sql-server' && user && !connect ? [] : chosen,
        connect,
      });
      // Mot de passe en clair masqué lui aussi (message d'erreur du serveur, PostgreSQL).
      if (user) script.secrets = [...(script.secrets ?? []), password];
      const title = t(user ? 'admin.dialogs.createUserTitle' : 'admin.dialogs.createRoleTitle', {
        name: name.trim(),
      });
      if (await runAdminScript(tabId, title, script)) onCreated();
    } finally {
      setBusy(false);
    }
  };

  const toggle = (role: string) =>
    setRoles((r) => (r.includes(role) ? r.filter((x) => x !== role) : [...r, role]));

  return (
    <Modal
      open
      onClose={onClose}
      title={t(user ? 'admin.dialogs.newUser' : 'admin.dialogs.newRole')}
      icon={user ? <UserPlus size={18} /> : <ShieldCheck size={18} />}
      width={520}
      className="admin-create-dialog"
      footer={
        <>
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
            {busy && <Spinner size={13} />} {t('admin.dialogs.create')}
          </button>
        </>
      }
    >
      <div className="admin-form">
        <div className={mysql && user ? 'admin-form-row' : undefined}>
          <Field label={t('admin.dialogs.name')}>
            <input
              className="input"
              autoFocus
              spellCheck={false}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          {mysql && user && (
            <Field label={t('admin.dialogs.host')} help={t('admin.dialogs.hostHelp')}>
              <input
                className="input"
                spellCheck={false}
                value={host}
                onChange={(e) => setHost(e.target.value)}
              />
            </Field>
          )}
        </div>
        {user && (
          <PasswordFields
            context={context}
            password={password}
            confirm={confirm}
            onPassword={setPassword}
            onConfirm={setConfirm}
          />
        )}
        {user && connectLabel && (
          <label className="check">
            <input
              type="checkbox"
              checked={connect}
              onChange={(e) => setConnect(e.target.checked)}
            />
            {connectLabel}
          </label>
        )}
        {(choices.length > 0 || systemChoices.length > 0) && (
          <div className="admin-roles-pick">
            <span className="field-label">{t('admin.dialogs.roles')}</span>
            <div className="admin-roles-list">
              {[...choices, ...systemChoices].map((r) => (
                <label key={r.name} className="check">
                  <input
                    type="checkbox"
                    checked={roles.includes(r.name)}
                    onChange={() => toggle(r.name)}
                  />
                  <span className={r.system ? 'faint' : undefined}>{r.name}</span>
                </label>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

/** Nouveau mot de passe d'un compte ; le déverrouille au passage s'il l'est. */
export function PasswordDialog({
  tabId,
  context,
  principal,
  onClose,
  onDone,
}: {
  tabId: string;
  context: AdminContext;
  principal: Principal;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useT();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [unlock, setUnlock] = useState(principal.locked);
  const [busy, setBusy] = useState(false);
  // PostgreSQL : verrouiller retire LOGIN, rien à déverrouiller ici.
  const canUnlock = principal.locked && context.provider !== 'postgres';
  const ready = !!password && passwordReady(context, password, confirm);
  const save = async () => {
    setBusy(true);
    try {
      const script = passwordScript(
        context,
        principal,
        await prepared(context, password),
        canUnlock && unlock,
      );
      script.secrets = [...(script.secrets ?? []), password];
      if (
        await runAdminScript(
          tabId,
          t('admin.users.passwordTitle', { name: principal.name }),
          script,
        )
      )
        onDone();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={t('admin.users.passwordTitle', { name: principal.name })}
      icon={<KeyRound size={18} />}
      width={440}
      className="admin-password-dialog"
      footer={
        <>
          <span className="grow" />
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!ready || busy}
            onClick={() => void save()}
          >
            {busy && <Spinner size={13} />} {t('admin.dialogs.change')}
          </button>
        </>
      }
    >
      <div className="admin-form">
        <PasswordFields
          context={context}
          password={password}
          confirm={confirm}
          onPassword={setPassword}
          onConfirm={setConfirm}
        />
        {canUnlock && (
          <label className="check">
            <input type="checkbox" checked={unlock} onChange={(e) => setUnlock(e.target.checked)} />
            {t('admin.dialogs.unlockToo')}
          </label>
        )}
      </div>
    </Modal>
  );
}

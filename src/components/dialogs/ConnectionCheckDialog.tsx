import { AnimatePresence, motion } from 'motion/react';
import {
  BrickWallShield,
  Activity,
  CircleCheck,
  CircleDashed,
  CircleX,
  KeyRound,
  Pencil,
  RotateCw,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { firewallBlock } from '../../lib/azureFirewall';
import { normalizeFolder } from '../../lib/connectionList';
import { connectionTarget, formatDuration, relativeTime } from '../../lib/format';
import { needsPassword, type ConnectionCheck, type SavedConnection } from '../../lib/types';
import { useConnections } from '../../store/connections';
import { checkConnections, healthStatus, useHealth, type HealthStatus } from '../../store/health';
import { errorText, notify } from '../../store/toasts';
import { useUi } from '../../store/ui';
import { ProviderBadge } from '../objectIcons';
import { Modal, Spinner, Switch } from '../ui';
import { isMobile } from '../../store/platform';

/** Délai d'une vérification (moteur : `check_connections`), rappelé dans l'introduction. */
const TIMEOUT_SECONDS = 15;

/**
 * Vérification des connexions : chacune est ouverte puis refermée par le moteur, les
 * résultats s'affichent au fil de l'eau. Une connexion sans mot de passe enregistré n'est pas
 * essayée ; le mot de passe peut être saisi sur place (rangé dans le trousseau), puis vérifié.
 * `ids` : connexions d'un dossier ou une seule ; sinon toutes.
 */
export function ConnectionCheckDialog({ ids, onClose }: { ids?: string[]; onClose: () => void }) {
  const t = useT();
  const all = useConnections((s) => s.list);
  const results = useHealth((s) => s.results);
  const running = useHealth((s) => s.running);
  const checkedAt = useHealth((s) => s.checkedAt);
  const [problemsOnly, setProblemsOnly] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);

  // Ordre stable (dossier, puis nom) : les lignes ne sautent pas quand les résultats arrivent.
  const connections = useMemo(() => {
    const chosen = ids ? all.filter((c) => ids.includes(c.id)) : all;
    return [...chosen].sort(
      (a, b) =>
        normalizeFolder(a.folder).localeCompare(normalizeFolder(b.folder)) ||
        a.name.localeCompare(b.name),
    );
  }, [all, ids]);

  // Astuce React : un effet sans dépendance changeante ne s'exécute qu'à l'ouverture ; en
  // mode strict il est rejoué, sans effet ici (une connexion en cours n'est pas relancée).
  useEffect(() => {
    void checkConnections(connections.map((c) => c.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const statuses = connections.map((c) => healthStatus(results[c.id], !!running[c.id]));
  const count = (status: HealthStatus) => statuses.filter((s) => s === status).length;
  const busy = count('running') > 0;
  const shown = problemsOnly
    ? connections.filter((_, i) => statuses[i] === 'failed' || statuses[i] === 'missing-password')
    : connections;

  return (
    <Modal
      open
      title={t('check.title')}
      icon={<Activity size={18} />}
      onClose={onClose}
      width={720}
      className="check-dialog"
      footer={
        <>
          <label className="check-problems grow">
            <Switch on={problemsOnly} onChange={setProblemsOnly} label={t('check.problemsOnly')} />
            {t('check.problemsOnly')}
          </label>
          {checkedAt && !busy && (
            <span className="faint">{t('check.checkedAt', { when: relativeTime(checkedAt) })}</span>
          )}
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => void checkConnections(connections.map((c) => c.id))}
          >
            <RotateCw size={14} /> {t('check.again')}
          </button>
          <button type="button" className="btn primary" onClick={onClose}>
            {t('common.close')}
          </button>
        </>
      }
    >
      <p className="check-intro muted">{t('check.intro', { seconds: TIMEOUT_SECONDS })}</p>
      <div className="check-summary" aria-live="polite">
        <SummaryChip
          status="ok"
          count={count('ok')}
          label={t('check.summary.ok', { count: count('ok') })}
        />
        <SummaryChip
          status="failed"
          count={count('failed')}
          label={t('check.summary.failed', { count: count('failed') })}
        />
        <SummaryChip
          status="missing-password"
          count={count('missing-password')}
          label={t('check.summary.missing', { count: count('missing-password') })}
        />
        {busy && (
          <SummaryChip
            status="running"
            count={count('running')}
            label={t('check.summary.running', { count: count('running') })}
          />
        )}
      </div>
      <div className="check-list modal-grow" role="list">
        {/* Astuce React : `AnimatePresence` laisse aux lignes masquées par le filtre le temps
            de leur animation de sortie avant de les retirer du DOM. */}
        <AnimatePresence initial={false}>
          {shown.map((c) => (
            <motion.div
              key={c.id}
              layout
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.16 }}
            >
              <CheckRow
                siblings={editing === c.id ? sameAccount(connections, c) : NONE}
                connection={c}
                check={results[c.id]}
                status={healthStatus(results[c.id], !!running[c.id])}
                editing={editing === c.id}
                onEdit={(on) => setEditing(on ? c.id : null)}
              />
            </motion.div>
          ))}
        </AnimatePresence>
        {shown.length === 0 && (
          <div className="import-empty faint">
            {busy ? t('check.status.running') : t('check.noProblem')}
          </div>
        )}
      </div>
    </Modal>
  );
}

function SummaryChip({
  status,
  count,
  label,
}: {
  status: HealthStatus;
  count: number;
  label: string;
}) {
  return (
    <span className={`check-chip ${status}${count ? '' : ' zero'}`}>
      <StatusIcon status={status} size={14} />
      {label}
    </span>
  );
}

/** Icône d'un état (vert : répond, rouge : erreur, orange : mot de passe manquant). */
export function StatusIcon({ status, size = 16 }: { status: HealthStatus; size?: number }) {
  switch (status) {
    case 'ok':
      return <CircleCheck size={size} className="health-icon ok" />;
    case 'failed':
      return <CircleX size={size} className="health-icon failed" />;
    case 'missing-password':
      return <KeyRound size={size} className="health-icon missing-password" />;
    case 'running':
      return <Spinner size={size - 2} />;
    default:
      return <CircleDashed size={size} className="health-icon unknown" />;
  }
}

const NONE: SavedConnection[] = [];

/** Autres connexions du même compte (casse ignorée) sans mot de passe au trousseau. */
function sameAccount(connections: SavedConnection[], c: SavedConnection): SavedConnection[] {
  const user = c.username.trim().toLowerCase();
  if (!user) return NONE;
  return connections.filter(
    (other) =>
      other.id !== c.id &&
      !other.hasPassword &&
      needsPassword(other) &&
      other.username.trim().toLowerCase() === user,
  );
}

function CheckRow({
  connection,
  siblings,
  check,
  status,
  editing,
  onEdit,
}: {
  connection: SavedConnection;
  /** Connexions du même compte sans mot de passe (saisie commune proposée). */
  siblings: SavedConnection[];
  check?: ConnectionCheck;
  status: HealthStatus;
  editing: boolean;
  onEdit: (on: boolean) => void;
}) {
  const t = useT();
  const folder = normalizeFolder(connection.folder);
  return (
    <div role="listitem" className={`check-row ${status}`}>
      <StatusIcon status={status} />
      <ProviderBadge provider={connection.provider} size={22} />
      <div className="check-row-text">
        <span className="check-row-name ellipsis">
          {folder && <span className="faint">{folder.replaceAll('/', ' / ')} / </span>}
          {connection.name}
        </span>
        <span className="mono faint ellipsis">{connectionTarget(connection)}</span>
      </div>
      <div className="check-row-detail">
        {status === 'ok' && check && (
          <>
            <span className="check-ms">{check.ms === null ? '' : formatDuration(check.ms)}</span>
            <span className="faint ellipsis" title={check.version ?? undefined}>
              {check.version}
            </span>
          </>
        )}
        {status === 'failed' && check && !isMobile() && firewallBlock(check.error) ? (
          // Pare-feu d'Azure SQL : la règle s'ajoute d'ici.
          <button
            type="button"
            className="btn small"
            title={errorText(check.error)}
            onClick={() =>
              useUi.getState().open({
                kind: 'azure-firewall',
                connectionId: connection.id,
                block: firewallBlock(check.error)!,
              })
            }
          >
            <BrickWallShield size={13} /> {t('azure.addRule')}
          </button>
        ) : (
          status === 'failed' &&
          check && (
            <span className="check-error ellipsis" title={errorText(check.error)}>
              {errorText(check.error)}
            </span>
          )
        )}
        {status === 'missing-password' && !editing && (
          <button type="button" className="btn small" onClick={() => onEdit(true)}>
            <KeyRound size={13} /> {t('check.enterPassword')}
          </button>
        )}
        {status === 'running' && <span className="faint">{t('check.status.running')}</span>}
        {status === 'unknown' && <span className="faint">{t('check.status.unknown')}</span>}
      </div>
      <div className="check-row-actions">
        <button
          type="button"
          className="icon-btn small"
          title={t('check.againOne')}
          aria-label={t('check.againOne')}
          disabled={status === 'running'}
          onClick={() => void checkConnections([connection.id])}
        >
          <RotateCw size={14} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          title={t('check.edit')}
          aria-label={t('check.edit')}
          onClick={() => useUi.getState().open({ kind: 'connection', connection })}
        >
          <Pencil size={14} />
        </button>
      </div>
      {editing && (
        <PasswordRow connection={connection} siblings={siblings} onDone={() => onEdit(false)} />
      )}
    </div>
  );
}

/**
 * Mot de passe saisi sur place : rangé dans le trousseau, puis la connexion est vérifiée ; au
 * choix, donné aussi aux autres connexions du même compte qui n'en ont pas (import).
 */
function PasswordRow({
  connection,
  siblings,
  onDone,
}: {
  connection: SavedConnection;
  siblings: SavedConnection[];
  onDone: () => void;
}) {
  const t = useT();
  const [password, setPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [shared, setShared] = useState(true);
  const submit = async () => {
    if (!password) return;
    setSaving(true);
    const targets = [connection, ...(shared ? siblings : [])];
    let saved = 0;
    try {
      for (const target of targets) {
        const { hasPassword: _hasPassword, ...config } = target;
        await useConnections.getState().save(config, password);
        saved++;
      }
      notify.flash(t('check.passwordsSaved', { count: saved }));
      onDone();
      void checkConnections(targets.map((c) => c.id));
    } catch (error) {
      notify.error(targets[saved]?.name ?? connection.name, error);
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="check-password">
      <input
        className="input"
        type="password"
        autoFocus
        value={password}
        placeholder={t('check.password', { user: connection.username || '?' })}
        aria-label={t('check.password', { user: connection.username || '?' })}
        onChange={(e) => setPassword(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') void submit();
          if (e.key === 'Escape') {
            // Échap ferme la saisie, pas la fenêtre.
            e.stopPropagation();
            onDone();
          }
        }}
        data-own-escape
      />
      {siblings.length > 0 && (
        <label className="check-shared" title={siblings.map((c) => c.name).join('\n')}>
          <Switch
            on={shared}
            onChange={setShared}
            label={t('check.sameAccount', { count: siblings.length })}
          />
          <span>{t('check.sameAccount', { count: siblings.length })}</span>
        </label>
      )}
      <button type="button" className="btn small" onClick={onDone}>
        {t('common.cancel')}
      </button>
      <button
        type="button"
        className="btn small primary"
        disabled={!password || saving}
        onClick={() => void submit()}
      >
        {t('check.saveAndCheck')}
      </button>
    </div>
  );
}

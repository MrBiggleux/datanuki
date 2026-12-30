import { CircleCheck, ExternalLink, RefreshCw } from 'lucide-react';
import { useT } from '../../i18n';
import { describeError } from '../../i18n/errors';
import { checkForUpdates, openReleasePage } from '../../lib/updateActions';
import { RELEASES_URL } from '../../lib/updates';
import { useSettings } from '../../store/settings';
import { useUi } from '../../store/ui';
import { useUpdates } from '../../store/updates';
import { Setting, Spinner, Switch } from '../ui';
import { useMobile } from '../../store/platform';

/**
 * Réglages › À propos : recherche automatique des mises à jour, recherche à la demande et son
 * résultat ; message du poste quand elles sont désactivées (`DATANUKI_UPDATES=off`, iPad).
 */
export function UpdateSettings() {
  const t = useT();
  const mobile = useMobile();
  const auto = useSettings((s) => s.updateCheck);
  const status = useUpdates((s) => s.status);
  const phase = useUpdates((s) => s.phase);
  const version = useUpdates((s) => s.info?.version);
  const error = useUpdates((s) => s.error);

  // iPad, Play Store : le système met à jour l'application, rien à en dire.
  if (mobile && !status?.allowed) return null;
  if (status && !status.allowed) {
    return (
      <p className="faint update-settings-note">
        {t(status.policy.disabled ? 'updates.disabled' : 'updates.unsupported')}
      </p>
    );
  }

  const checking = phase === 'checking';
  const found = version && ['available', 'downloading', 'ready', 'installing'].includes(phase);
  return (
    <div className="update-settings">
      <Setting title={t('updates.check')} desc={t('updates.checkDesc')}>
        <Switch on={auto} onChange={(updateCheck) => useSettings.getState().set({ updateCheck })} />
      </Setting>
      <div className="update-settings-row">
        <button
          type="button"
          className="btn"
          disabled={checking || phase === 'downloading' || phase === 'installing'}
          onClick={() => void checkForUpdates(true)}
        >
          {checking ? <Spinner size={13} /> : <RefreshCw size={14} />}{' '}
          {t(checking ? 'updates.checking' : 'updates.checkNow')}
        </button>
        {phase === 'upToDate' && (
          <span className="update-settings-state ok">
            <CircleCheck size={14} /> {t('updates.upToDate')}
          </span>
        )}
        {found && (
          <span className="update-settings-state">
            {t('updates.available', { version })}{' '}
            <button
              type="button"
              className="link-btn"
              onClick={() => useUi.getState().open({ kind: 'update' })}
            >
              {t('updates.show')}
            </button>
          </span>
        )}
        {phase === 'failed' && error !== null && (
          <span className="update-settings-state error">{describeError(error, t)}</span>
        )}
        <span className="grow" />
        <button type="button" className="btn ghost" onClick={() => openReleasePage(RELEASES_URL)}>
          <ExternalLink size={13} /> {t('updates.allReleases')}
        </button>
      </div>
    </div>
  );
}

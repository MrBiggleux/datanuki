import { CircleCheck, Download, ExternalLink, PackageOpen, RotateCw, Sparkles } from 'lucide-react';
import { useLocale, useT } from '../../i18n';
import { describeError } from '../../i18n/errors';
import { formatBytes } from '../../lib/checkup/model';
import {
  installUpdate,
  downloadUpdate,
  openReleasePage,
  skipUpdate,
} from '../../lib/updateActions';
import { progressRatio, releaseDate, releaseUrl, RELEASES_URL } from '../../lib/updates';
import { useUpdates } from '../../store/updates';
import { MarkdownView } from '../MarkdownView';
import { Modal, Spinner } from '../ui';

/**
 * Mise à jour trouvée : versions, notes de la release (Markdown), téléchargement avec son
 * avancement, puis redémarrage pour l'installer ; sur Android, l'APK s'ouvre dans le navigateur. Un échec garde un lien vers la page de la
 * version, pour l'installer à la main.
 */
export function UpdateDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const locale = useLocale();
  const info = useUpdates((s) => s.info);
  const phase = useUpdates((s) => s.phase);
  const progress = useUpdates((s) => s.progress);
  const error = useUpdates((s) => s.error);
  if (!info) return null;

  const date = releaseDate(locale, info.date);
  const ratio = progressRatio(progress);
  const downloading = phase === 'downloading';
  const ready = phase === 'ready' || phase === 'installing';
  const installing = phase === 'installing';

  return (
    <Modal
      open
      title={t('updates.dialogTitle')}
      icon={<Sparkles size={18} />}
      onClose={onClose}
      width={620}
      className="update-dialog"
      footer={
        <>
          {!ready && (
            <button
              type="button"
              className="btn ghost"
              disabled={downloading}
              onClick={() => skipUpdate(info.version)}
            >
              {t('updates.skip')}
            </button>
          )}
          <span className="grow" />
          <button type="button" className="btn" disabled={installing} onClick={onClose}>
            {t('updates.later')}
          </button>
          {ready ? (
            <button
              type="button"
              className="btn primary"
              disabled={installing}
              onClick={() => void installUpdate()}
            >
              {installing ? <Spinner size={13} /> : <RotateCw size={14} />}{' '}
              {t(installing ? 'updates.installing' : 'updates.install')}
            </button>
          ) : (
            <button
              type="button"
              className="btn primary"
              disabled={downloading}
              onClick={() => void downloadUpdate()}
            >
              {downloading ? <Spinner size={13} /> : <Download size={14} />}{' '}
              {t(downloading ? 'updates.downloading' : 'updates.download')}
            </button>
          )}
        </>
      }
    >
      <div className="update-head">
        <div className="update-version">
          <strong>Datanuki {info.version}</strong>
          <span className="faint">
            {t('updates.versions', { current: info.currentVersion, version: info.version })}
            {date && ` · ${t('updates.published', { date })}`}
          </span>
        </div>
        <button
          type="button"
          className="btn ghost small"
          onClick={() => openReleasePage(releaseUrl(info.version))}
        >
          <ExternalLink size={13} /> {t('updates.releasePage')}
        </button>
      </div>
      <div className="update-notes modal-grow" role="region" aria-label={t('updates.whatsNew')}>
        {info.notes ? (
          <MarkdownView text={info.notes} />
        ) : (
          <p className="faint">{t('updates.noNotes')}</p>
        )}
      </div>
      {downloading && (
        <div className="update-progress">
          <div
            className={`prereq-progress${ratio === null ? ' indeterminate' : ''}`}
            role="progressbar"
            aria-valuenow={ratio === null ? undefined : Math.round(ratio * 100)}
          >
            <span style={ratio === null ? undefined : { width: `${Math.round(ratio * 100)}%` }} />
          </div>
          {progress && (
            <span className="faint">
              {progress.total
                ? t('updates.received', {
                    received: formatBytes(locale, progress.received),
                    total: formatBytes(locale, progress.total),
                  })
                : t('updates.receivedUnknown', {
                    received: formatBytes(locale, progress.received),
                  })}
            </span>
          )}
        </div>
      )}
      {ready && (
        <div className="update-ready">
          <CircleCheck size={16} />
          <div>
            <div>{t('updates.verified')}</div>
            <div className="muted">{t('updates.restartNote')}</div>
          </div>
        </div>
      )}
      {info.download && (
        <div className="update-ready">
          <PackageOpen size={16} />
          <div>
            <div>{t('updates.manualSteps')}</div>
            <div className="muted">{t('updates.manualNote')}</div>
          </div>
        </div>
      )}
      {error !== null && error !== undefined && !downloading && (
        <div className="update-error" role="alert">
          <span>{describeError(error, t)}</span>
          <button
            type="button"
            className="btn ghost small"
            onClick={() => openReleasePage(RELEASES_URL)}
          >
            <ExternalLink size={13} /> {t('updates.allReleases')}
          </button>
        </div>
      )}
    </Modal>
  );
}

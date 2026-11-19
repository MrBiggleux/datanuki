// Tunnel SSH (issue #16) : clé d'un serveur SSH inconnue (`sshUnknownHost`, empreinte dans le
// détail de l'erreur) montrée à l'utilisateur, approuvée (écrite dans le `known_hosts` de
// Datanuki par le moteur), puis l'action est relancée. Jamais d'approbation silencieuse.

import { t } from '../i18n';
import { isEngineError } from '../i18n/errors';
import { backend } from './backend';
import { notify } from '../store/toasts';
import { confirm } from '../store/ui';

/** Clé de serveur SSH à approuver : `hôte:port` et empreinte (`SHA256:…`). */
export function unknownHostKey(error: unknown): { host: string; fingerprint: string } | null {
  if (!isEngineError(error) || error.code !== 'sshUnknownHost') return null;
  if (!error.subject || !error.detail) return null;
  return { host: error.subject, fingerprint: error.detail };
}

/**
 * Erreur d'une clé inconnue : empreinte montrée, approuvée si l'utilisateur le veut. `true` :
 * approuvée (l'action peut être relancée) ; `false` : autre erreur, ou refus.
 */
export function trustHostKey(error: unknown): Promise<boolean> {
  const key = unknownHostKey(error);
  if (!key) return Promise.resolve(false);
  return new Promise((resolve) =>
    confirm({
      title: t('ssh.trustTitle'),
      message: t('ssh.trustMessage', key),
      confirm: t('ssh.trustConfirm'),
      onConfirm: async () => {
        try {
          await backend.trustSshHost(key.host, key.fingerprint);
          notify.flash(t('ssh.trusted', { host: key.host }));
          resolve(true);
        } catch (failure) {
          notify.error(t('ssh.trustTitle'), failure);
          resolve(false);
        }
      },
      onCancel: () => resolve(false),
    }),
  );
}

/**
 * Action qui ouvre une connexion : relancée une fois si elle échoue sur une clé de serveur SSH
 * inconnue que l'utilisateur approuve ; sinon l'erreur est rendue telle quelle.
 */
export async function withHostTrust<T>(action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    if (await trustHostKey(error)) return action();
    throw error;
  }
}

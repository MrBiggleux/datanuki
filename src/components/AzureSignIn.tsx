import { ListChecks, LogIn } from 'lucide-react';
import { useState } from 'react';
import { useT } from '../i18n';
import { isEngineError } from '../i18n/errors';
import { backend } from '../lib/backend';
import { notify } from '../store/toasts';
import { useUi } from '../store/ui';
import { Spinner } from './ui';
import { useMobile } from '../store/platform';

/**
 * Connexion Microsoft Entra ID refusée faute de session Azure CLI : « Se connecter à Azure »
 * (`az login`, dans le navigateur) puis `onSignedIn` relance la connexion ; Azure CLI absente :
 * les prérequis du poste (installation). Rien pour une autre erreur.
 */
export function AzureSignIn({
  error,
  onSignedIn,
  primary = true,
}: {
  error: unknown;
  onSignedIn: () => void;
  primary?: boolean;
}) {
  const t = useT();
  const mobile = useMobile();
  const [busy, setBusy] = useState(false);
  // Azure CLI n'existe pas sur une tablette.
  if (mobile || !isEngineError(error)) return null;
  if (error.code === 'azureCliMissing')
    return (
      <button
        type="button"
        className={`btn small${primary ? ' primary' : ''}`}
        onClick={() => useUi.getState().open({ kind: 'prerequisites' })}
      >
        <ListChecks size={14} /> {t('azure.install')}
      </button>
    );
  if (error.code !== 'azureLogin') return null;
  return (
    <button
      type="button"
      className={`btn small${primary ? ' primary' : ''}`}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await backend.azureLogin();
          onSignedIn();
        } catch (failure) {
          notify.error(t('azure.login'), failure);
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? <Spinner size={13} /> : <LogIn size={14} />}{' '}
      {busy ? t('azure.signingIn') : t('azure.login')}
    </button>
  );
}

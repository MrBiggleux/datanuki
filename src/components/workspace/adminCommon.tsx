import { CircleAlert } from 'lucide-react';
import type { Translate as T } from '../../i18n';
import { Spinner } from '../ui';

// Pièces communes aux sections de la feuille « Administration ».

export function SectionState({
  t,
  provider,
  loading,
  error,
  hasData,
  hint,
}: {
  t: T;
  provider: string;
  loading: boolean;
  error?: string;
  hasData: boolean;
  /** Droits nécessaires à la section (sinon ceux des paramètres et des comptes). */
  hint?: string;
}) {
  if (error && !loading)
    return (
      <div className="callout warn admin-error">
        <CircleAlert size={15} />
        <div>
          <div>{t('admin.unavailable', { error })}</div>
          <div className="faint">{hint ?? t(`admin.requires.${provider as 'postgres'}`)}</div>
        </div>
      </div>
    );
  if (loading && !hasData)
    return (
      <div className="blob-state faint">
        <Spinner size={16} /> {t('admin.loading')}
      </div>
    );
  return null;
}

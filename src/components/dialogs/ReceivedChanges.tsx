import { useT, type Translate } from '../../i18n';
import type { ChangeGroup } from '../../lib/receivedConnections';

/** Ce qu'une connexion reçue change à celle du poste, en quelques mots. */
export const changesText = (t: Translate, changes: ChangeGroup[]) =>
  t('share.changes', { list: changes.map((c) => t(`share.changed.${c}`)).join(', ') });

export function ReceivedChanges({
  changes,
  hasPassword,
}: {
  changes: ChangeGroup[];
  hasPassword: boolean;
}) {
  const t = useT();
  if (changes.length) return <span className="received-changes">{changesText(t, changes)}</span>;
  return <span className="faint">{t(hasPassword ? 'share.onlyPassword' : 'share.identical')}</span>;
}

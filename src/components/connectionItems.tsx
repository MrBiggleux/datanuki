import type { useT } from '../i18n';
import { connectionGroups } from '../lib/connectionList';
import { connectionTarget } from '../lib/format';
import type { SavedConnection } from '../lib/types';
import { ProviderBadge } from './objectIcons';
import type { SelectItem } from './Select';

/**
 * Options d'une liste de choix de connexion, rangées comme sur l'accueil : un titre par dossier
 * (chemin complet, « Clients › Acme »), connexions dans l'ordre de l'utilisateur, celles sans
 * dossier à la fin. Pas de titre quand aucune connexion n'est rangée.
 */
export function connectionItems(
  connections: SavedConnection[],
  t: ReturnType<typeof useT>,
  keep?: (c: SavedConnection) => boolean,
): SelectItem<string>[] {
  const groups = connectionGroups(connections, keep);
  const titled = groups.some((g) => g.folder !== '');
  return groups.flatMap((g): SelectItem<string>[] => [
    ...(titled
      ? [`#${g.folder ? g.folder.split('/').join(' › ') : t('home.noFolder')}` as const]
      : []),
    ...g.connections.map((c) => ({
      value: c.id,
      label: c.name,
      icon: <ProviderBadge provider={c.provider} size={16} />,
      hint: connectionTarget(c),
    })),
  ]);
}

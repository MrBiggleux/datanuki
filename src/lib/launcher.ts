// Contenu de la Jump List de Windows et du menu du Dock de macOS : tâches (nouvelle feuille,
// ouvrir un fichier, nouvelle connexion), connexions épinglées (dans l'ordre d'épinglage),
// puis les connexions récentes qui ne sont pas épinglées. Module sans état, testé
// (`launcher.test.ts`) ; envoyé au moteur par `lib/launcherActions.ts`.

import type { Translate } from '../i18n';
import { connectionTarget } from './format';
import type { Launcher, LaunchItem, SavedConnection } from './types';

/** Connexions épinglées affichées (Windows en montre une dizaine par défaut). */
export const PINNED_MAX = 8;
/** Connexions récentes affichées, en plus des épinglées. */
export const RECENT_MAX = 5;

/** Entrée d'une connexion : son nom, en info-bulle sa base et sa cible. */
function connectionItem(t: Translate, c: SavedConnection): LaunchItem {
  const target = connectionTarget(c);
  const provider = t(`common.providers.${c.provider}`);
  return {
    action: { kind: 'connect', id: c.id },
    title: c.name,
    hint: target ? `${provider} · ${target}` : provider,
  };
}

/**
 * Entrées à inscrire : `pinned` dans l'ordre d'épinglage (connexions disparues ignorées),
 * `lastUsed` pour les récentes (jamais ouvertes : absentes).
 */
export function launcherEntries(
  t: Translate,
  connections: SavedConnection[],
  pinned: readonly string[],
  lastUsed: Record<string, number>,
): Launcher {
  const byId = new Map(connections.map((c) => [c.id, c]));
  const pins = pinned
    .map((id) => byId.get(id))
    .filter((c): c is SavedConnection => c !== undefined)
    .slice(0, PINNED_MAX);
  const shown = new Set(pins.map((c) => c.id));
  const recent = connections
    .filter((c) => !shown.has(c.id) && lastUsed[c.id])
    .sort((a, b) => lastUsed[b.id] - lastUsed[a.id])
    .slice(0, RECENT_MAX);
  const groups: Launcher['groups'] = [];
  if (pins.length)
    groups.push({
      title: t('home.launcher.pinned'),
      items: pins.map((c) => connectionItem(t, c)),
    });
  if (recent.length)
    groups.push({
      title: t('home.launcher.recent'),
      items: recent.map((c) => connectionItem(t, c)),
    });
  return {
    tasks: [
      {
        action: { kind: 'new-sheet' },
        title: t('home.launcher.newSheet'),
        hint: t('home.launcher.newSheetHint'),
      },
      {
        action: { kind: 'open-file' },
        title: t('home.launcher.openFile'),
        hint: t('home.launcher.openFileHint'),
      },
      {
        action: { kind: 'new-connection' },
        title: t('home.launcher.newConnection'),
        hint: t('home.launcher.newConnectionHint'),
      },
    ],
    groups,
  };
}

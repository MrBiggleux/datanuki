/**
 * Mises à jour automatiques, logique pure (testée) : moments des vérifications, avancement,
 * pastille de la barre d'onglets, pages des versions. Moteur : `src-tauri/src/updates.rs` ;
 * actions : `lib/updateActions.ts` ; état : `store/updates.ts`.
 */
import type { UpdateInfo, UpdateProgress } from './types';

/** Page des versions publiées (téléchargement manuel, notes). */
export const RELEASES_URL = 'https://github.com/MrBiggleux/datanuki/releases';

/** Page d'une version (tag `v0.9.0`). */
export const releaseUrl = (version: string) => `${RELEASES_URL}/tag/v${version}`;

/** Politique de confidentialité (exigée par les magasins d'applications, aussi dans l'application). */
export const PRIVACY_URL = 'https://github.com/MrBiggleux/datanuki/blob/main/docs/PRIVACY.md';

/** Première vérification après le lancement : l'application d'abord, le réseau ensuite. */
export const FIRST_CHECK_MS = 15_000;
/** Vérifications suivantes, application restée ouverte. */
export const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
/** Intervalle auquel l'échéance est comparée à l'horloge. */
export const TICK_MS = 30 * 60 * 1000;

/**
 * Étapes d'une mise à jour : `checking` (recherche), `upToDate`, `available` (release plus
 * récente), `downloading`, `ready` (paquet téléchargé et vérifié), `installing`, `failed`.
 */
export type UpdatePhase =
  | 'idle'
  | 'checking'
  | 'upToDate'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'installing'
  | 'failed';

/** Étapes pendant lesquelles aucune autre action ne doit partir. */
export const isBusy = (phase: UpdatePhase) =>
  phase === 'checking' || phase === 'downloading' || phase === 'installing';

/** Vérification automatique due : jamais faite, ou faite il y a plus de `CHECK_EVERY_MS`. */
export function checkDue(last: number | null, now: number): boolean {
  return last === null || now - last >= CHECK_EVERY_MS;
}

/** Part téléchargée entre 0 et 1 ; `null` : taille inconnue (barre indéterminée). */
export function progressRatio(progress: UpdateProgress | null): number | null {
  if (!progress?.total) return null;
  return Math.min(1, Math.max(0, progress.received / progress.total));
}

/** Pastille de la barre d'onglets. */
export type UpdateNotice = 'none' | 'available' | 'downloading' | 'ready';

/**
 * Pastille à montrer : une version ignorée par l'utilisateur ne s'annonce plus, sauf une fois
 * le téléchargement lancé (il l'a donc voulue).
 */
export function updateNotice(
  phase: UpdatePhase,
  info: UpdateInfo | null,
  skipped: string | null,
): UpdateNotice {
  if (!info) return 'none';
  if (phase === 'downloading') return 'downloading';
  if (phase === 'ready' || phase === 'installing') return 'ready';
  if (phase === 'available' && info.version !== skipped) return 'available';
  return 'none';
}

/**
 * Date de publication lisible (`latest.json` : RFC 3339) ; texte vide si elle est absente ou
 * illisible.
 */
export function releaseDate(locale: string, date: string | null): string {
  if (!date) return '';
  const value = new Date(date);
  return Number.isNaN(value.getTime())
    ? ''
    : value.toLocaleDateString(locale, { dateStyle: 'long' });
}

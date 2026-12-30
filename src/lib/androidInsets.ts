// Android : ce qui recouvre la page (barres du système, encoche, clavier), dit par l'activité
// (`MainActivity.kt`). Les WebView ne remplissent pas toutes `env(safe-area-inset-*)`, et selon leur
// version le clavier réduit la page ou non : une seule source, la même partout.

declare global {
  interface Window {
    DatanukiAndroid?: { insets(): string };
  }
}

/** Envoyé par l'activité à chaque changement. */
export const INSETS_EVENT = 'datanuki:insets';

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
  /** Hauteur du clavier à l'écran, barre de navigation comprise ; 0 fermé. */
  keyboard: number;
}

/** « haut,droite,bas,gauche,clavier » en px CSS ; `null` si ce n'est pas cela. */
export function parseInsets(text: string): Insets | null {
  const values = text.split(',').map(Number);
  if (values.length !== 5 || values.some((v) => !Number.isFinite(v) || v < 0)) return null;
  const [top, right, bottom, left, keyboard] = values;
  return { top, right, bottom, left, keyboard };
}

/** Application Android (et non iPad ni ordinateur). */
export const isAndroid = () => window.DatanukiAndroid !== undefined;

/** Marges actuelles ; `null` ailleurs que sur Android. */
export const androidInsets = () =>
  window.DatanukiAndroid ? parseInsets(window.DatanukiAndroid.insets()) : null;

/** Variables `--safe-*` : clavier ouvert, il recouvre déjà la barre du bas. */
export const safeAreas = ({ top, right, bottom, left, keyboard }: Insets) => ({
  '--safe-top': `${top}px`,
  '--safe-right': `${right}px`,
  '--safe-bottom': `${keyboard ? 0 : bottom}px`,
  '--safe-left': `${left}px`,
});

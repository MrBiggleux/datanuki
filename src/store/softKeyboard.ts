// Place prise par le clavier à l'écran, tenue à jour par `lib/softKeyboard.ts`. À part : menus et
// cartes s'y placent sans dépendre des éditeurs.

import { create } from 'zustand';

interface SoftKeyboard {
  /** Hauteur recouverte en bas de la page, en px. */
  covered: number;
  /** Décalage de la partie visible (page poussée par iOS). */
  top: number;
  /** Feuille dont l'éditeur a la saisie, clavier à l'écran ouvert ; `null` sinon. */
  sheet: string | null;
}

export const useSoftKeyboard = create<SoftKeyboard>(() => ({ covered: 0, top: 0, sheet: null }));

/** Place d'une barre du système (`--safe-top`, `--safe-bottom` de app.css), en px. */
const safe = (side: 'top' | 'bottom') =>
  parseFloat(getComputedStyle(document.documentElement).getPropertyValue(`--safe-${side}`)) || 0;

/** Haut de la partie visible, sous la barre d'état d'une tablette. */
export const visibleTop = () => safe('top');

/**
 * Bas de la partie visible : à la place de `window.innerHeight` pour placer menus et cartes. Le
 * clavier recouvre déjà la barre du bas : l'un ou l'autre, jamais les deux.
 */
export const visibleBottom = () =>
  window.innerHeight - Math.max(useSoftKeyboard.getState().covered, safe('bottom'));

// Clavier à l'écran (iPad, tablettes) : iOS le pose par-dessus la page sans la réduire ; seule
// `visualViewport` dit ce qui reste visible. L'application prend cette hauteur (`--keyboard`,
// `--visible-top`), pour que l'éditeur, ses suggestions et les fenêtres restent au-dessus. Règles
// testées ; branchement dans `startSoftKeyboard`.

import { useSoftKeyboard } from '../store/softKeyboard';
import { androidInsets, INSETS_EVENT, safeAreas } from './androidInsets';
import { focusedSheet, revealCursor } from './editors';

/** Partie visible de la page (`window.visualViewport`). */
export interface Visible {
  height: number;
  offsetTop: number;
  scale: number;
}

/**
 * En dessous, ce n'est pas le clavier : barre de raccourcis d'un clavier physique (55 à 70 px),
 * que l'application évite aussi, sans montrer ses propres touches.
 */
export const KEYBOARD_MIN = 120;

/** Hauteur recouverte en bas de la page ; 0 pendant un zoom (la page dépasse de tous côtés). */
export const coveredHeight = (pageHeight: number, visible: Visible | null) =>
  !visible || visible.scale > 1.01
    ? 0
    : Math.max(0, Math.round(pageHeight - visible.height - visible.offsetTop));

/** Suit le clavier ; rend la fonction qui débranche tout. */
export function startSoftKeyboard(): () => void {
  const viewport = window.visualViewport;
  if (!viewport) return () => {};
  const root = document.documentElement;
  let frame = 0;

  const read = () => {
    // Android : l'activité le dit (marges comprises) ; ailleurs, déduit de la partie visible.
    const insets = androidInsets();
    if (insets)
      for (const [name, value] of Object.entries(safeAreas(insets)))
        root.style.setProperty(name, value);
    const covered = insets ? insets.keyboard : coveredHeight(window.innerHeight, viewport);
    // Page ni zoomée ni recouverte : aucun décalage, même pendant le rebond du défilement.
    const top = covered ? Math.max(0, Math.round(viewport.offsetTop)) : 0;
    const sheet = covered >= KEYBOARD_MIN ? focusedSheet() : null;
    const before = useSoftKeyboard.getState();
    if (before.covered === covered && before.top === top && before.sheet === sheet) return;
    root.style.setProperty('--keyboard', `${covered}px`);
    root.style.setProperty('--visible-top', `${top}px`);
    // `editor` : panneaux du bas cachés le temps de la frappe (styles/touch.css).
    if (covered) root.dataset.keyboard = sheet ? 'editor' : 'open';
    else delete root.dataset.keyboard;
    useSoftKeyboard.setState({ covered, top, sheet });
    // L'éditeur vient de rétrécir : la ligne en cours a pu passer sous le bord.
    if (sheet) requestAnimationFrame(() => revealCursor(sheet));
  };
  // Une lecture par image : iOS envoie des dizaines d'évènements pendant l'ouverture.
  const changed = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(read);
  };

  viewport.addEventListener('resize', changed);
  viewport.addEventListener('scroll', changed);
  window.addEventListener(INSETS_EVENT, changed);
  document.addEventListener('focusin', changed);
  document.addEventListener('focusout', changed);
  changed();
  return () => {
    cancelAnimationFrame(frame);
    viewport.removeEventListener('resize', changed);
    viewport.removeEventListener('scroll', changed);
    window.removeEventListener(INSETS_EVENT, changed);
    document.removeEventListener('focusin', changed);
    document.removeEventListener('focusout', changed);
    root.style.removeProperty('--keyboard');
    root.style.removeProperty('--visible-top');
    delete root.dataset.keyboard;
    useSoftKeyboard.setState({ covered: 0, top: 0, sheet: null });
  };
}

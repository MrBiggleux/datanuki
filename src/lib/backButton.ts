// Geste (ou touche) retour d'Android : ferme ce qui est au-dessus, comme Échap au clavier ; sinon
// revient à l'accueil ; de l'accueil, laisse l'application en arrière-plan, sessions ouvertes.
// Jamais de fermeture : une transaction en cours ne doit pas tenir à un geste.

import { useTabs } from '../store/tabs';
import { backend } from './backend';

/** Ce qui se ferme par Échap et recouvre l'écran, ou retient la main (sélection de l'accueil). */
export const LAYERS = [
  '.modal-backdrop',
  '.menu',
  '.palette-backdrop',
  '.tour-backdrop',
  '.help-backdrop',
  '.notifications',
  '.activity',
  '.linked-record',
  '.column-filter',
  '.column-profile',
  '.param-choices',
  '.compare-settings',
  '.tag-editor',
  '.drawer-veil',
  '.selection-bar',
].join(', ');

export type BackStep = 'closed' | 'home' | 'leave';

/**
 * Envoie Échap à l'élément actif, comme un clavier : chaque fenêtre décide déjà de ce qu'elle en
 * fait (la plus haute d'abord, jamais pendant un travail qui ne s'interrompt pas).
 */
function pressEscape(): boolean {
  const event = new KeyboardEvent('keydown', {
    key: 'Escape',
    code: 'Escape',
    keyCode: 27,
    bubbles: true,
    cancelable: true,
  });
  (document.activeElement ?? document.body).dispatchEvent(event);
  // `cancelBubble` dit si un gestionnaire a arrêté l'évènement : il s'en est donc servi.
  return event.defaultPrevented || event.cancelBubble;
}

export function goBack(): BackStep {
  // Lu avant : la touche peut fermer la couche aussitôt.
  const layered = document.querySelector(LAYERS) !== null;
  if (pressEscape() || layered) return 'closed';
  if (useTabs.getState().activeId !== null) {
    useTabs.getState().activate(null);
    return 'home';
  }
  void backend.leaveApp();
  return 'leave';
}

export const startBackButton = () => backend.onBackButton(goBack);

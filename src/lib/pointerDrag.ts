// Suivi d'un glisser-déposer aux évènements du pointeur, commun à l'arborescence, à l'accueil, aux
// snippets et aux panneaux ancrables. À la souris, il part au-delà de quelques pixels. Au doigt,
// ce geste fait défiler : il part après un appui long, qui a ouvert le menu contextuel (lib/touch.ts) ;
// bouger alors referme le menu et emporte l'élément, relâcher sur place garde le menu. Testé.

/** Distance qui distingue un glisser d'un clic (souris). */
const THRESHOLD = 6;
/** Au doigt, menu ouvert : un tremblement ne suffit pas. */
const HELD_THRESHOLD = 12;

export interface DragTracker {
  /** Le glisser commence (une fois). */
  start?: () => void;
  move: (x: number, y: number) => void;
  /** Fin ; `dropped` faux : interrompu (défilement, Échap), rien à déposer. */
  end: (dropped: boolean, x: number, y: number) => void;
}

type Down = Pick<PointerEvent, 'button' | 'clientX' | 'clientY' | 'pointerType'>;

/** `closeMenu` : referme le menu ouvert par l'appui long. */
export function trackDrag(e: Down, tracker: DragTracker, closeMenu: () => void) {
  if (e.button !== 0) return;
  const touch = e.pointerType === 'touch';
  const from = { x: e.clientX, y: e.clientY };
  let held = !touch;
  let active = false;
  const options = { capture: true, passive: false } as const;

  const move = (ev: PointerEvent) => {
    if (!held) return;
    const { clientX: x, clientY: y } = ev;
    if (!active) {
      if (Math.hypot(x - from.x, y - from.y) < (touch ? HELD_THRESHOLD : THRESHOLD)) return;
      active = true;
      if (touch) closeMenu();
      tracker.start?.();
    }
    ev.preventDefault();
    tracker.move(x, y);
  };
  // Appui long : le menu vient de s'ouvrir, le doigt est encore posé.
  const menu = () => (held = true);
  // Défilement refusé une fois l'élément tenu ; avant, il interrompt le suivi (`pointercancel`).
  const touchMove = (ev: Event) => {
    if (held && ev.cancelable) ev.preventDefault();
  };
  const finish = (dropped: boolean, x: number, y: number) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', cancel);
    window.removeEventListener('contextmenu', menu, true);
    window.removeEventListener('touchmove', touchMove, options);
    window.removeEventListener('keydown', key, true);
    if (!active) return;
    // Le clic qui suit aussitôt le relâchement ne doit pas agir sur l'élément de départ.
    const swallow = (c: Event) => {
      c.stopPropagation();
      c.preventDefault();
    };
    window.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', swallow, true));
    tracker.end(dropped, x, y);
  };
  const up = (ev: PointerEvent) => finish(true, ev.clientX, ev.clientY);
  const cancel = (ev: PointerEvent) => finish(false, ev.clientX, ev.clientY);
  const key = (ev: KeyboardEvent) => {
    if (ev.key !== 'Escape' || !active) return;
    ev.preventDefault();
    ev.stopPropagation();
    finish(false, from.x, from.y);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', cancel);
  window.addEventListener('keydown', key, true);
  if (touch) {
    window.addEventListener('contextmenu', menu, true);
    window.addEventListener('touchmove', touchMove, options);
  }
}

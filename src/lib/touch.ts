// Usage au doigt (iPad, tablettes, écrans tactiles) : cibles plus grandes (`data-touch` sur
// <html>, styles/touch.css) et appui long qui ouvre le menu contextuel. Sans état d'interface ;
// règles testées (`touch.test.ts`), branchement dans `startLongPress`.

/** Cibles agrandies : selon l'écran, toujours, ou jamais. */
export type TouchMode = 'auto' | 'on' | 'off';
export const TOUCH_MODES: TouchMode[] = ['auto', 'on', 'off'];

/** Hauteur minimale d'une ligne (arborescence, résultats) au doigt. */
export const TOUCH_ROW_HEIGHT = 40;

/**
 * `coarse` : le pointeur principal est un doigt. Un portable à écran tactile garde sa présentation :
 * agrandir au premier contact ferait bouger ce qu'on est en train de toucher.
 */
export const touchActive = (mode: TouchMode, coarse: boolean) =>
  mode === 'on' || (mode === 'auto' && coarse);

export const rowHeightFor = (height: number, touch: boolean) =>
  touch ? Math.max(height, TOUCH_ROW_HEIGHT) : height;

/** Durée d'un appui long : un peu plus que celle d'Android, dont le menu natif passe avant. */
export const LONG_PRESS_MS = 550;
/** Au-delà, le doigt fait défiler ou glisse quelque chose. */
export const MOVE_TOLERANCE = 10;

/** Là où l'appui long appartient au système : sélection et loupe du texte. */
const NATIVE = 'input, textarea, select, [contenteditable="true"], .xterm';

/**
 * Appui long du doigt → évènement `contextmenu` sous le doigt : iOS n'en envoie aucun, et tous les
 * menus de l'application s'ouvrent ainsi. Android envoie le sien : il passe alors tel quel.
 * Rend la fonction qui débranche tout.
 */
export function startLongPress(root: Document = document): () => void {
  let press: { id: number; x: number; y: number; target: Element; timer: number } | null = null;
  /** Le menu vient de s'ouvrir : le doigt qui se lève ne doit pas cliquer ni le refermer. */
  let opened = false;

  const cancel = () => {
    if (press) clearTimeout(press.timer);
    press = null;
  };
  const down = (e: PointerEvent) => {
    cancel();
    opened = false;
    // Deux doigts : pincement, pas un appui long.
    if (e.pointerType !== 'touch' || !e.isPrimary || !(e.target instanceof Element)) return;
    if (e.target.closest(NATIVE)) return;
    const { pointerId: id, clientX: x, clientY: y, target } = e;
    const timer = window.setTimeout(() => {
      press = null;
      // Refusé (`preventDefault`) : quelqu'un a ouvert son menu.
      opened = !target.dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX: x,
          clientY: y,
          button: 2,
        }),
      );
    }, LONG_PRESS_MS);
    press = { id, x, y, target, timer };
  };
  const move = (e: PointerEvent) => {
    if (press?.id !== e.pointerId) return;
    if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > MOVE_TOLERANCE) cancel();
  };
  // Menu natif (Android) : le nôtre n'a plus lieu d'être.
  const native = (e: Event) => {
    if (!e.isTrusted || !press) return;
    cancel();
    opened = true;
  };
  // Sans ceci, le navigateur rejoue un clic de souris sous le doigt, qui refermerait le menu.
  const end = (e: Event) => {
    if (opened && e.cancelable) e.preventDefault();
    opened = false;
  };

  const passive = { capture: true, passive: true };
  root.addEventListener('pointerdown', down, passive);
  root.addEventListener('pointermove', move, passive);
  root.addEventListener('pointerup', cancel, passive);
  root.addEventListener('pointercancel', cancel, passive);
  root.addEventListener('contextmenu', native, true);
  root.addEventListener('touchend', end, { capture: true, passive: false });
  return () => {
    cancel();
    root.removeEventListener('pointerdown', down, true);
    root.removeEventListener('pointermove', move, true);
    root.removeEventListener('pointerup', cancel, true);
    root.removeEventListener('pointercancel', cancel, true);
    root.removeEventListener('contextmenu', native, true);
    root.removeEventListener('touchend', end, true);
  };
}

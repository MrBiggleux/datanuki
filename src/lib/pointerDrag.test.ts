import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { trackDrag, type DragTracker } from './pointerDrag';

// Sans DOM dans les tests : `window` n'est qu'une cible d'évènements.
describe('suivi d’un glisser-déposer', () => {
  let win: EventTarget;
  let log: string[];
  let tracker: DragTracker;
  const closeMenu = () => void log.push('menu refermé');

  const send = (type: string, init: Record<string, unknown> = {}) => {
    const event = Object.assign(new Event(type, { cancelable: true }), init);
    win.dispatchEvent(event);
    return event.defaultPrevented;
  };
  const at = (clientX: number, clientY: number) => ({ clientX, clientY });
  const down = (pointerType: string, button = 0) =>
    trackDrag({ pointerType, button, clientX: 100, clientY: 100 }, tracker, closeMenu);

  beforeEach(() => {
    vi.useFakeTimers();
    win = new EventTarget();
    vi.stubGlobal('window', win);
    log = [];
    tracker = {
      start: () => void log.push('début'),
      move: (x, y) => void log.push(`${x},${y}`),
      end: (dropped, x, y) => void log.push(`${dropped ? 'déposé' : 'interrompu'} ${x},${y}`),
    };
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('à la souris : part après quelques pixels, le clic qui suit est écarté', () => {
    down('mouse');
    send('pointermove', at(103, 100));
    expect(log).toEqual([]);
    send('pointermove', at(110, 100));
    send('pointerup', at(120, 100));
    expect(log).toEqual(['début', '110,100', 'déposé 120,100']);
    expect(send('click')).toBe(true);
    expect(send('click')).toBe(false);
  });

  it('un simple clic reste un clic, le bouton droit ne glisse rien', () => {
    down('mouse');
    send('pointerup', at(100, 100));
    down('mouse', 2);
    send('pointermove', at(200, 100));
    expect(log).toEqual([]);
    expect(send('click')).toBe(false);
  });

  it('au doigt : le geste fait défiler tant que le menu n’est pas ouvert', () => {
    down('touch');
    expect(send('touchmove')).toBe(false);
    send('pointermove', at(100, 180));
    send('pointercancel', at(100, 180));
    expect(log).toEqual([]);
  });

  it('au doigt : après l’appui long, bouger emporte l’élément', () => {
    down('touch');
    send('contextmenu');
    expect(send('touchmove')).toBe(true);
    send('pointermove', at(106, 100));
    expect(log).toEqual([]);
    send('pointermove', at(100, 130));
    send('pointerup', at(100, 150));
    expect(log).toEqual(['menu refermé', 'début', '100,130', 'déposé 100,150']);
  });

  it('au doigt : relâcher sur place garde le menu', () => {
    down('touch');
    send('contextmenu');
    send('pointerup', at(101, 100));
    expect(log).toEqual([]);
    // Suivi terminé : le doigt suivant défile à nouveau.
    expect(send('touchmove')).toBe(false);
  });

  it('Échap interrompt sans rien déposer', () => {
    down('mouse');
    send('pointermove', at(150, 100));
    send('keydown', { key: 'Escape' });
    send('pointerup', at(150, 100));
    expect(log).toEqual(['début', '150,100', 'interrompu 100,100']);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LONG_PRESS_MS,
  MOVE_TOLERANCE,
  rowHeightFor,
  startLongPress,
  TOUCH_ROW_HEIGHT,
  touchActive,
} from './touch';

it('présentation au doigt : selon l’écran, toujours, ou jamais', () => {
  expect(touchActive('auto', true)).toBe(true);
  expect(touchActive('auto', false)).toBe(false);
  expect(touchActive('on', false)).toBe(true);
  expect(touchActive('off', true)).toBe(false);
  expect(rowHeightFor(26, true)).toBe(TOUCH_ROW_HEIGHT);
  expect(rowHeightFor(26, false)).toBe(26);
});

// Sans DOM dans les tests : juste ce qu'il faut d'éléments et d'évènements.
class FakeElement extends EventTarget {
  constructor(private readonly editable = false) {
    super();
  }
  closest() {
    return this.editable ? this : null;
  }
}
class FakeMouseEvent extends Event {
  clientX: number;
  clientY: number;
  constructor(type: string, init: MouseEventInit = {}) {
    super(type, init);
    this.clientX = init.clientX ?? 0;
    this.clientY = init.clientY ?? 0;
  }
}

describe('appui long', () => {
  let stop: () => void;
  let menus: { x: number; y: number }[];
  let root: EventTarget;
  let row: FakeElement;
  let field: FakeElement;

  /** Évènement vu par le document (phase de capture), visant cet élément. */
  const pointer = (type: string, target: FakeElement, init: PointerEventInit = {}) => {
    const event = Object.assign(new FakeMouseEvent(type, init), {
      pointerType: init.pointerType ?? 'touch',
      pointerId: init.pointerId ?? 1,
      isPrimary: init.isPrimary ?? true,
    });
    Object.defineProperty(event, 'target', { value: target });
    root.dispatchEvent(event);
  };
  /** Fin du contact ; `true` si le clic de souris qui suit est bien écarté. */
  const lift = () => {
    pointer('pointerup', row);
    return !root.dispatchEvent(new Event('touchend', { cancelable: true }));
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('Element', FakeElement);
    vi.stubGlobal('MouseEvent', FakeMouseEvent);
    vi.stubGlobal('window', globalThis);
    root = new EventTarget();
    row = new FakeElement();
    field = new FakeElement(true);
    menus = [];
    row.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const { clientX: x, clientY: y } = e as unknown as FakeMouseEvent;
      menus.push({ x, y });
    });
    stop = startLongPress(root as Document);
  });
  afterEach(() => {
    stop();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('ouvre le menu sous le doigt, une fois, sans clic ensuite', () => {
    pointer('pointerdown', row, { clientX: 30, clientY: 40 });
    vi.advanceTimersByTime(LONG_PRESS_MS - 1);
    expect(menus).toEqual([]);
    vi.advanceTimersByTime(1000);
    expect(menus).toEqual([{ x: 30, y: 40 }]);
    expect(lift()).toBe(true);
    // Le contact suivant clique normalement.
    pointer('pointerdown', row);
    expect(lift()).toBe(false);
  });

  it('pas après un appui bref, un défilement, à deux doigts ni à la souris', () => {
    pointer('pointerdown', row);
    expect(lift()).toBe(false);
    vi.advanceTimersByTime(1000);

    pointer('pointerdown', row);
    pointer('pointermove', row, { clientY: MOVE_TOLERANCE + 1 });
    vi.advanceTimersByTime(1000);

    pointer('pointerdown', row);
    pointer('pointerdown', row, { pointerId: 2, isPrimary: false });
    vi.advanceTimersByTime(1000);

    pointer('pointerdown', row, { pointerType: 'mouse' });
    vi.advanceTimersByTime(1000);
    expect(menus).toEqual([]);
  });

  it('un léger tremblement ne l’annule pas', () => {
    pointer('pointerdown', row);
    pointer('pointermove', row, { clientX: 4, clientY: 4 });
    vi.advanceTimersByTime(1000);
    expect(menus).toHaveLength(1);
  });

  it('le texte garde l’appui long du système', () => {
    const seen = vi.fn();
    field.addEventListener('contextmenu', seen);
    pointer('pointerdown', field);
    vi.advanceTimersByTime(1000);
    expect(seen).not.toHaveBeenCalled();
  });
});

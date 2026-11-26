import { describe, expect, it } from 'vitest';
import { columnSpan, horizontalScrollFor } from './gridScroll';

const widths = [100, 150, 200, 120, 400];
const STICKY = 52;

describe('défilement horizontal de la grille', () => {
  it('position d’une colonne après la colonne des numéros', () => {
    expect(columnSpan(widths, 0, STICKY)).toEqual({ left: 52, right: 152 });
    expect(columnSpan(widths, 2, STICKY)).toEqual({ left: 302, right: 502 });
  });

  it('colonne déjà visible : rien ne bouge', () => {
    expect(horizontalScrollFor(widths, 1, { scrollLeft: 0, clientWidth: 500 }, STICKY)).toBeNull();
  });

  it('vers la droite : la colonne arrive entière au bord droit', () => {
    // Colonne 3 : de 502 à 622 ; vue de 500 px.
    expect(horizontalScrollFor(widths, 3, { scrollLeft: 0, clientWidth: 500 }, STICKY)).toBe(122);
  });

  it('vers la gauche : la colonne ne reste pas sous les numéros figés', () => {
    // Colonne 1 : de 152 à 302 ; défilée à 150, elle commencerait sous les numéros (202).
    expect(horizontalScrollFor(widths, 1, { scrollLeft: 150, clientWidth: 500 }, STICKY)).toBe(100);
    expect(horizontalScrollFor(widths, 0, { scrollLeft: 300, clientWidth: 500 }, STICKY)).toBe(0);
  });

  it('colonne plus large que la place libre : montrée par son début', () => {
    // Colonne 4 : de 622 à 1022, plus large que 400 - 52.
    expect(horizontalScrollFor(widths, 4, { scrollLeft: 0, clientWidth: 400 }, STICKY)).toBe(570);
    expect(
      horizontalScrollFor(widths, 4, { scrollLeft: 570, clientWidth: 400 }, STICKY),
    ).toBeNull();
  });
});

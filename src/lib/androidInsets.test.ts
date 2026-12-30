import { expect, it } from 'vitest';
import { parseInsets, safeAreas } from './androidInsets';

it('marges envoyées par l’activité', () => {
  const insets = parseInsets('24,0,20,0,0');
  expect(insets).toEqual({ top: 24, right: 0, bottom: 20, left: 0, keyboard: 0 });
  expect(safeAreas(insets!)['--safe-bottom']).toBe('20px');
  // Clavier ouvert : la barre du bas est dessous, pas de place comptée deux fois.
  expect(safeAreas(parseInsets('24,0,20,0,380')!)).toEqual({
    '--safe-top': '24px',
    '--safe-right': '0px',
    '--safe-bottom': '0px',
    '--safe-left': '0px',
  });
  for (const wrong of ['', '1,2,3', '1,2,3,4,x', '1,2,3,4,-5'])
    expect(parseInsets(wrong)).toBeNull();
});

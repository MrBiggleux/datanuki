import { expect, it } from 'vitest';
import { coveredHeight, KEYBOARD_MIN } from './softKeyboard';

it('hauteur recouverte par le clavier à l’écran', () => {
  // Rien d'ouvert, ou navigateur sans `visualViewport`.
  expect(coveredHeight(1180, { height: 1180, offsetTop: 0, scale: 1 })).toBe(0);
  expect(coveredHeight(1180, null)).toBe(0);
  // Clavier d'un iPad en portrait, la page poussée ou non.
  expect(coveredHeight(1180, { height: 780, offsetTop: 0, scale: 1 })).toBe(400);
  expect(coveredHeight(1180, { height: 780, offsetTop: 150, scale: 1 })).toBe(250);
  // Barre d'un clavier physique : évitée, mais ce n'est pas le clavier.
  const bar = coveredHeight(820, { height: 765, offsetTop: 0, scale: 1 });
  expect(bar).toBe(55);
  expect(bar).toBeLessThan(KEYBOARD_MIN);
  // Zoom : la partie visible est petite sans que rien ne la recouvre.
  expect(coveredHeight(1180, { height: 590, offsetTop: 0, scale: 2 })).toBe(0);
});

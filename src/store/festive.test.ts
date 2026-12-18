import { beforeEach, describe, expect, it } from 'vitest';
import { BLIZZARD_MS } from '../lib/festive';
import { useFestive } from './festive';

describe('surprises des fêtes', () => {
  beforeEach(() =>
    useFestive.setState({ hat: null, clicks: [], blizzardUntil: 0, sleighRequested: false }),
  );

  it('met le bonnet au cinquième clic rapproché, puis l’ôte au cinquième suivant', () => {
    const { clickLogo } = useFestive.getState();
    expect([1, 2, 3, 4].map((i) => clickLogo(i * 100, false))).toEqual([
      false,
      false,
      false,
      false,
    ]);
    expect(clickLogo(500, false)).toBe(true);
    expect(useFestive.getState().hat).toBe(true);
    for (let i = 0; i < 4; i++) clickLogo(1000 + i * 100, true);
    expect(clickLogo(1500, true)).toBe(false);
    expect(useFestive.getState().hat).toBe(false);
  });

  it('ôte le bonnet de saison au cinquième clic', () => {
    const { clickLogo } = useFestive.getState();
    for (let i = 0; i < 4; i++) clickLogo(i * 100, true);
    expect(clickLogo(400, true)).toBe(false);
    expect(useFestive.getState().hat).toBe(false);
  });

  it('ne compte pas des clics trop espacés', () => {
    const { clickLogo } = useFestive.getState();
    for (let i = 0; i < 5; i++) clickLogo(i * 1000, false);
    expect(useFestive.getState().hat).toBeNull();
  });

  it('déclenche la tempête et un seul passage du traîneau', () => {
    useFestive.getState().storm(1000);
    expect(useFestive.getState().blizzardUntil).toBe(1000 + BLIZZARD_MS);
    expect(useFestive.getState().takeSleigh()).toBe(true);
    expect(useFestive.getState().takeSleigh()).toBe(false);
  });
});

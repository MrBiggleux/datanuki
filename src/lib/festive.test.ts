import { describe, expect, it } from 'vitest';
import {
  BLIZZARD_FACTOR,
  dayKey,
  flakeCount,
  HAT_CLICKS,
  hatSeason,
  isFestive,
  KONAMI,
  konamiNext,
  logoClick,
  makeFlake,
  makeRidge,
  melt,
  RIDGE_MAX,
  ridgeAt,
  seasonGreeting,
  settle,
  sleighDelay,
  sleighPosition,
  stepFlakes,
  type Weather,
} from './festive';
import { THEMES } from './themes';

/** Suite pseudo-aléatoire reproductible. */
function seeded(seed = 7) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

const calm: Weather = { wind: 0, pointer: null, blizzard: false, time: 0 };

describe('thèmes des fêtes', () => {
  it('deux palettes, une par famille, déclarées dans la liste des thèmes', () => {
    const festive = THEMES.filter((t) => isFestive(t.id));
    expect(festive.map((t) => [t.id, t.kind])).toEqual([
      ['festive-dark', 'dark'],
      ['festive-light', 'light'],
    ]);
    expect(isFestive('datanuki-dark')).toBe(false);
  });

  it('neige discrète, plafonnée ; quatre fois plus en tempête', () => {
    expect(flakeCount(1280, 800)).toBe(47);
    expect(flakeCount(7680, 4320)).toBe(140);
    expect(flakeCount(1280, 800, true)).toBe(47 * BLIZZARD_FACTOR);
    expect(flakeCount(0, 0)).toBe(0);
  });

  it('flocons dans la fenêtre, ou juste au-dessus quand ils repartent', () => {
    const rand = seeded();
    for (let i = 0; i < 50; i++) {
      const f = makeFlake(800, 600, rand);
      expect(f.x).toBeGreaterThanOrEqual(0);
      expect(f.x).toBeLessThanOrEqual(800);
      expect(f.y).toBeGreaterThanOrEqual(0);
      // Les gros flocons (proches) tombent plus vite.
      expect(f.vy).toBeCloseTo(18 + ((f.r - 1) / 2.2) * 42, 5);
      expect(makeFlake(800, 600, rand, true).y).toBeLessThan(0);
    }
  });

  it('un flocon tombe, se pose sur la neige tassée et repart du haut', () => {
    const rand = seeded();
    const ridge = makeRidge(600);
    const flake = { ...makeFlake(600, 400, rand), x: 300, y: 390, vx: 0, sway: 0 };
    stepFlakes([flake], ridge, 0.5, 600, 400, calm, rand);
    expect(ridgeAt(ridge, 300)).toBeGreaterThan(0);
    expect(flake.y).toBeLessThan(0);
    // Ailleurs, rien de tassé.
    expect(ridgeAt(ridge, 10)).toBe(0);
  });

  it('neige tassée limitée à un liseré, étalée sur les voisines, puis fondue', () => {
    const ridge = makeRidge(60);
    for (let i = 0; i < 100; i++) settle(ridge, 30, 1);
    expect(ridgeAt(ridge, 30)).toBe(RIDGE_MAX);
    expect(ridgeAt(ridge, 24)).toBeGreaterThan(0);
    expect(ridgeAt(ridge, 0)).toBe(0);
    melt(ridge, 1000);
    expect(Math.max(...ridge)).toBe(0);
  });

  it('la souris écarte les flocons proches, pas les lointains', () => {
    const rand = seeded();
    const ridge = makeRidge(800);
    const near = { ...makeFlake(800, 600, rand), x: 410, y: 300, vx: 0, sway: 0 };
    const far = { ...makeFlake(800, 600, rand), x: 100, y: 100, vx: 0, sway: 0 };
    stepFlakes(
      [near, far],
      ridge,
      1 / 30,
      800,
      600,
      { ...calm, pointer: { x: 400, y: 300 } },
      rand,
    );
    expect(near.vx).toBeGreaterThan(0);
    expect(far.vx).toBe(0);
  });

  it('un flocon sorti par un côté revient de l’autre', () => {
    const rand = seeded();
    const flake = { ...makeFlake(800, 600, rand), x: 805, y: 100, vx: 0, sway: 0 };
    stepFlakes([flake], makeRidge(800), 1, 800, 600, { ...calm, wind: 200 }, rand);
    expect(flake.x).toBeGreaterThanOrEqual(-10);
    expect(flake.x).toBeLessThan(200);
  });

  it('code Konami : complet, interrompu, repris', () => {
    const run = (keys: string[]) => keys.reduce(konamiNext, 0);
    expect(run([...KONAMI])).toBe(KONAMI.length);
    expect(run([...KONAMI.slice(0, -1), 'A'])).toBe(KONAMI.length);
    expect(run(['ArrowUp', 'ArrowUp', 'ArrowUp', ...KONAMI.slice(2)])).toBe(KONAMI.length);
    expect(run(['ArrowUp', 'x'])).toBe(0);
    expect(run(['ArrowUp', 'ArrowDown'])).toBe(0);
    expect(run(['ArrowDown', 'ArrowUp'])).toBe(1);
  });

  it('bonnet sur le logo après cinq clics rapprochés', () => {
    let state = { clicks: [] as number[], hat: false };
    for (let i = 0; i < HAT_CLICKS - 1; i++) state = logoClick(state.clicks, i * 300);
    expect(state.hat).toBe(false);
    state = logoClick(state.clicks, 1500);
    expect(state).toEqual({ clicks: [], hat: true });
    // Trop espacés : jamais.
    let slow = { clicks: [] as number[], hat: false };
    for (let i = 0; i < 10; i++) slow = logoClick(slow.clicks, i * 1000);
    expect(slow.hat).toBe(false);
  });

  it('vœux selon la date locale', () => {
    expect(seasonGreeting(new Date(2026, 11, 23))).toBeNull();
    expect(seasonGreeting(new Date(2026, 11, 24))).toBe('christmas');
    expect(seasonGreeting(new Date(2026, 11, 26))).toBe('christmas');
    expect(seasonGreeting(new Date(2026, 11, 31))).toBe('newYear');
    expect(seasonGreeting(new Date(2027, 0, 1))).toBe('newYear');
    expect(seasonGreeting(new Date(2027, 0, 2))).toBeNull();
    expect(dayKey(new Date(2027, 0, 1))).toBe('2027-01-01');
  });

  it('traîneau : rare, traverse de gauche à droite en haut de la fenêtre', () => {
    const rand = seeded();
    for (let i = 0; i < 20; i++) {
      const delay = sleighDelay(rand);
      expect(delay).toBeGreaterThanOrEqual(6 * 60_000);
      expect(delay).toBeLessThanOrEqual(14 * 60_000);
    }
    const start = sleighPosition(0, 1000, 800)!;
    const end = sleighPosition(1, 1000, 800)!;
    expect(start.x).toBeLessThan(0);
    expect(end.x).toBeGreaterThan(1000);
    expect(start.y).toBeLessThan(150);
    expect(sleighPosition(1.2, 1000, 800)).toBeNull();
  });

  it('porte le bonnet de saison du 1er décembre au 6 janvier', () => {
    expect(hatSeason(new Date(2026, 10, 30))).toBe(false);
    expect(hatSeason(new Date(2026, 11, 1))).toBe(true);
    expect(hatSeason(new Date(2026, 11, 31, 23, 59))).toBe(true);
    expect(hatSeason(new Date(2027, 0, 6, 22))).toBe(true);
    expect(hatSeason(new Date(2027, 0, 7))).toBe(false);
    expect(hatSeason(new Date(2027, 6, 14))).toBe(false);
  });
});

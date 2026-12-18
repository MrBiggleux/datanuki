// Thèmes des fêtes : neige qui tombe et quelques surprises. Logique pure, testée
// (festive.test.ts) ; le dessin est dans components/Snowfall.tsx, les couleurs dans
// styles/themes.css (palettes `festive-dark` et `festive-light`, variables `--snow*`).

/** Palettes des fêtes (lib/themes.ts) : les seules où la neige tombe. */
export const FESTIVE_THEMES: ReadonlySet<string> = new Set(['festive-dark', 'festive-light']);

export const isFestive = (palette: string) => FESTIVE_THEMES.has(palette);

/* ── Flocons ─────────────────────────────────────────────────────────────────── */

export interface Flake {
  x: number;
  y: number;
  /** Rayon (px). */
  r: number;
  /** Vitesse de chute (px/s), plus grande pour les gros flocons (effet de profondeur). */
  vy: number;
  /** Vitesse horizontale (px/s), poussée par le vent et la souris, amortie ensuite. */
  vx: number;
  /** Phase et ampleur du balancement. */
  phase: number;
  sway: number;
  opacity: number;
}

/** Densité ordinaire : un flocon pour tant de pixels carrés ; plafond pour les grands écrans. */
const AREA_PER_FLAKE = 22_000;
const MAX_FLAKES = 140;
/** Tempête de neige : quatre fois plus de flocons, plus gros et plus rapides. */
export const BLIZZARD_FACTOR = 4;
export const BLIZZARD_MS = 10_000;

/** Nombre de flocons pour une fenêtre (discret : la neige ne doit pas gêner la lecture). */
export function flakeCount(width: number, height: number, blizzard = false): number {
  const base = Math.min(MAX_FLAKES, Math.round((width * height) / AREA_PER_FLAKE));
  return Math.max(0, blizzard ? base * BLIZZARD_FACTOR : base);
}

/** Nouveau flocon : n'importe où (au départ) ou juste au-dessus de la fenêtre. */
export function makeFlake(
  width: number,
  height: number,
  rand: () => number,
  fromTop = false,
  blizzard = false,
): Flake {
  const depth = rand();
  const r = (blizzard ? 1.4 : 1) * (1 + depth * 2.2);
  return {
    x: rand() * width,
    y: fromTop ? -r * 2 - rand() * 40 : rand() * height,
    r,
    vy: (blizzard ? 1.8 : 1) * (18 + depth * 42),
    vx: 0,
    phase: rand() * Math.PI * 2,
    sway: 8 + rand() * 18,
    opacity: 0.45 + depth * 0.5,
  };
}

/* ── Neige tassée en bas de la fenêtre ──────────────────────────────────────── */

/** Largeur d'une colonne de neige tassée (px). */
export const RIDGE_STEP = 6;
/** Hauteur maximale de la neige tassée (px) : un liseré, jamais un mur. */
export const RIDGE_MAX = 7;
/** Fonte (px/s) : la neige tassée disparaît doucement quand il ne neige plus. */
const MELT_RATE = 0.06;

export const makeRidge = (width: number) =>
  new Float32Array(Math.max(1, Math.ceil(width / RIDGE_STEP)));

/** Hauteur de la neige tassée sous une abscisse. */
export function ridgeAt(ridge: Float32Array, x: number): number {
  const i = Math.min(ridge.length - 1, Math.max(0, Math.floor(x / RIDGE_STEP)));
  return ridge[i];
}

/** Un flocon se pose : sa colonne monte, ses voisines un peu (la neige s'étale). */
export function settle(ridge: Float32Array, x: number, amount: number) {
  const i = Math.min(ridge.length - 1, Math.max(0, Math.floor(x / RIDGE_STEP)));
  const add = (j: number, share: number) => {
    if (j >= 0 && j < ridge.length) ridge[j] = Math.min(RIDGE_MAX, ridge[j] + amount * share);
  };
  add(i, 0.6);
  add(i - 1, 0.2);
  add(i + 1, 0.2);
}

export function melt(ridge: Float32Array, dt: number) {
  for (let i = 0; i < ridge.length; i++) ridge[i] = Math.max(0, ridge[i] - MELT_RATE * dt);
}

/* ── Un pas de l'animation ──────────────────────────────────────────────────── */

export interface Weather {
  /** Vent (px/s, positif vers la droite). */
  wind: number;
  /** Position de la souris, si elle est dans la fenêtre : elle écarte les flocons. */
  pointer: { x: number; y: number } | null;
  blizzard: boolean;
  /** Temps écoulé depuis le début (s), pour le balancement. */
  time: number;
}

/** Rayon d'action de la souris (px) et force de la poussée (px/s). */
const POINTER_RADIUS = 90;
const POINTER_PUSH = 260;
/** Amortissement de la vitesse horizontale (par seconde). */
const DAMPING = 2.5;

/**
 * Fait avancer les flocons de `dt` secondes (modifiés sur place : pas d'allocation à chaque
 * image). Un flocon qui touche la neige tassée s'y pose et repart du haut.
 */
export function stepFlakes(
  flakes: Flake[],
  ridge: Float32Array,
  dt: number,
  width: number,
  height: number,
  weather: Weather,
  rand: () => number,
) {
  const { pointer } = weather;
  for (const f of flakes) {
    if (pointer) {
      const dx = f.x - pointer.x;
      const dy = f.y - pointer.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < POINTER_RADIUS * POINTER_RADIUS && d2 > 0.01) {
        const d = Math.sqrt(d2);
        const strength = (1 - d / POINTER_RADIUS) * POINTER_PUSH * dt;
        f.vx += (dx / d) * strength * 4;
        f.y += (dy / d) * strength * 0.5;
      }
    }
    f.vx -= f.vx * Math.min(1, DAMPING * dt);
    const sway = Math.sin(weather.time * 1.3 + f.phase) * f.sway;
    f.x += (f.vx + weather.wind * (f.r / 3) + sway * 0.6) * dt;
    f.y += f.vy * dt;
    // Sortie par un côté : réapparaît de l'autre.
    if (f.x < -10) f.x += width + 20;
    else if (f.x > width + 10) f.x -= width + 20;
    if (f.y + f.r >= height - ridgeAt(ridge, f.x)) {
      settle(ridge, f.x, f.r * 0.35);
      Object.assign(f, makeFlake(width, height, rand, true, weather.blizzard));
    }
  }
}

/* ── Surprises ──────────────────────────────────────────────────────────────── */

/** Le code Konami : ↑ ↑ ↓ ↓ ← → ← → B A. */
export const KONAMI = [
  'ArrowUp',
  'ArrowUp',
  'ArrowDown',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ArrowLeft',
  'ArrowRight',
  'b',
  'a',
] as const;

/**
 * Avancée dans le code Konami après une touche : nouvelle position (la longueur du code :
 * code complet). Une erreur repart de zéro, ou de un si la touche ouvre le code.
 */
export function konamiNext(progress: number, key: string): number {
  const k = key.length === 1 ? key.toLowerCase() : key;
  if (k === KONAMI[progress]) return progress + 1;
  // ↑ ↑ ↑ : on reste sur le deuxième ↑.
  if (k === 'ArrowUp' && progress === 2) return 2;
  return k === KONAMI[0] ? 1 : 0;
}

/** Clics rapprochés sur le logo qui le coiffent d'un bonnet (5 en 2 s). */
export const HAT_CLICKS = 5;
const HAT_WINDOW_MS = 2_000;

/** Clics gardés (les plus récents dans la fenêtre de temps) et bonnet mérité ou non. */
export function logoClick(
  clicks: readonly number[],
  now: number,
): { clicks: number[]; hat: boolean } {
  const recent = [...clicks.filter((at) => now - at < HAT_WINDOW_MS), now];
  return recent.length >= HAT_CLICKS ? { clicks: [], hat: true } : { clicks: recent, hat: false };
}

export type Greeting = 'christmas' | 'newYear';

/** Vœux du jour (date locale) : Noël du 24 au 26 décembre, nouvel an le 31 et le 1er. */
export function seasonGreeting(date: Date): Greeting | null {
  const month = date.getMonth();
  const day = date.getDate();
  if (month === 11 && day >= 24 && day <= 26) return 'christmas';
  if ((month === 11 && day === 31) || (month === 0 && day === 1)) return 'newYear';
  return null;
}

/** Jour local `AAAA-MM-JJ` : les vœux ne s'affichent qu'une fois par jour. */
export const dayKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/** Attente avant le prochain passage du traîneau (ms) : rare, entre 6 et 14 minutes. */
export const sleighDelay = (rand: () => number) => (6 + rand() * 8) * 60_000;
/** Durée d'une traversée (ms). */
export const SLEIGH_MS = 9_000;

/**
 * Position du traîneau à l'instant `t` (0 → 1) de sa traversée, de gauche à droite en haut
 * de la fenêtre, avec une légère ondulation ; `null` hors de la traversée.
 */
export function sleighPosition(
  t: number,
  width: number,
  height: number,
): { x: number; y: number } | null {
  if (t < 0 || t > 1) return null;
  const margin = 120;
  const x = -margin + t * (width + 2 * margin);
  const top = Math.min(90, height * 0.12);
  // Monte doucement en traversant, en ondulant.
  const y = top + 26 * (1 - t) + Math.sin(t * Math.PI * 6) * 6;
  return { x, y };
}

/* ── Bonnet de saison ───────────────────────────────────────────────────────── */

/**
 * Période du bonnet de saison (date locale) : du 1er décembre au 6 janvier (Épiphanie)
 * inclus, quel que soit le thème.
 */
export function hatSeason(date: Date): boolean {
  const month = date.getMonth();
  return month === 11 || (month === 0 && date.getDate() <= 6);
}

/**
 * Bonnet du Père Noël, dans un repère de 40 × 34 : cône rouge, bord et pompon blancs. Dessiné
 * en SVG sur le logo (FestiveLogo.tsx) et sur l'icône de la fenêtre (lib/seasonIcon.ts).
 */
export const SANTA_HAT = {
  width: 40,
  height: 34,
  cone: 'M6 26 C8 14 16 5 27 4 C33 4 36 8 35 14 C31 10 27 11 25 15 L33 26 Z',
  brim: { x: 3, y: 23, width: 32, height: 8, radius: 4 },
  pompom: { cx: 35, cy: 16, r: 4.2 },
} as const;

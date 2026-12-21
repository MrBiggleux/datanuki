import { describe, expect, it } from 'vitest';
import { ACCESSORY_TONES, OCCASIONS } from '@bestiaire/seasons';
import css from '../styles/themes.css?raw';
import {
  DEFAULT_THEMES,
  HIGH_CONTRAST_THEMES,
  isSeasonal,
  LEGACY_THEMES,
  SEASONAL_THEMES,
  SEASONAL_VARIANTS,
  seasonalPalette,
  THEMES,
  themeFor,
} from './themes';

/** Corps d'une règle de themes.css, par son sélecteur exact. */
function rule(selector: string): string {
  const escaped = selector.replace(/[[\]^'()]/g, (c) => `\\${c}`);
  return new RegExp(`${escaped} \\{([^}]*)\\}`).exec(css)?.[1] ?? '';
}

/** Variables `#rrggbb` d'un bloc de palette de themes.css. */
function block(id: string): Record<string, string> {
  return Object.fromEntries(
    [...rule(`[data-palette='${id}']`).matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [
      m[1],
      m[2],
    ]),
  );
}

/** Variables d'une palette ; une variante « Saisons » complète la base de sa famille. */
function palette(id: string): Record<string, string> {
  const base = SEASONAL_VARIANTS.includes(id) ? id.split('-').slice(0, 2).join('-') : null;
  return base ? { ...block(base), ...block(id) } : block(id);
}

/** Rapport de contraste WCAG entre deux couleurs. */
function contrast(a: string, b: string) {
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Variables que définit chaque palette (celles de la famille, `--source-*`… sont héritées). */
const REQUIRED = [
  ...['bg', 'bg-elev', 'bg-elev-2', 'bg-hover', 'border', 'border-strong'],
  ...['text', 'text-muted', 'text-faint', 'highlight', 'highlight-text', 'accent'],
  ...['error', 'warn', 'info', 'ok'],
  ...['keyword', 'string', 'number', 'comment', 'type', 'method', 'key', 'constant', 'path'].map(
    (name) => `syn-${name}`,
  ),
];

/** Texte sur l'accent : foncé pour les « Saisons » sombres (règle après `[data-palette]`). */
function onAccent(id: string) {
  if (!id.startsWith(SEASONAL_THEMES.dark)) return '#ffffff';
  const family =
    /\[data-palette\^='seasonal-dark-'\],\s*\[data-palette='seasonal-dark'\] \{([^}]*)\}/g;
  for (const [, body] of css.matchAll(family)) {
    const color = /--on-accent:\s*(#[0-9a-f]{6})/i.exec(body)?.[1];
    if (color) return color;
  }
  return undefined;
}

describe('thèmes', () => {
  it('chaque thème a sa palette dans themes.css, avec chaque variable', () => {
    for (const theme of THEMES) {
      expect(css).toContain(`[data-palette='${theme.id}']`);
      const v = palette(theme.id);
      for (const name of REQUIRED) expect(v[name], `${theme.id} : --${name}`).toBeDefined();
    }
    for (const id of SEASONAL_VARIANTS) {
      const v = palette(id);
      for (const name of REQUIRED) expect(v[name], `${id} : --${name}`).toBeDefined();
    }
  });

  it('aucune palette hors de la liste (et des variantes des thèmes « Saisons »)', () => {
    const ids = [...css.matchAll(/\[data-palette='([\w-]+)'\]/g)].map((m) => m[1]);
    for (const id of ids) expect([...THEMES.map((t) => t.id), ...SEASONAL_VARIANTS]).toContain(id);
    for (const id of SEASONAL_VARIANTS) expect(css).toContain(`[data-palette='${id}'] {`);
  });

  it('thèmes « Saisons » : la variante de l’occasion, les autres thèmes inchangés', () => {
    expect(THEMES.filter((t) => isSeasonal(t.id)).map((t) => [t.id, t.kind])).toEqual([
      ['seasonal-dark', 'dark'],
      ['seasonal-light', 'light'],
    ]);
    expect(seasonalPalette(SEASONAL_THEMES.dark, 'christmas')).toBe('seasonal-dark-christmas');
    expect(seasonalPalette(SEASONAL_THEMES.light, 'autumn')).toBe('seasonal-light-autumn');
    expect(seasonalPalette('datanuki-dark', 'easter')).toBe('datanuki-dark');
    expect(SEASONAL_VARIANTS).toHaveLength(2 * OCCASIONS.length);
    expect(isSeasonal('seasonal-light-spring')).toBe(true);
    expect(isSeasonal('datanuki-light')).toBe(false);
    // Les thèmes des fêtes d'avant passent aux « Saisons », dans la même famille.
    for (const [legacy, id] of Object.entries(LEGACY_THEMES)) {
      expect(themeFor(legacy.endsWith('dark') ? 'dark' : 'light', id)).toBe(id);
      expect(css).not.toContain(`'${legacy}'`);
    }
  });

  it('le ciel et les accessoires du kit ont leurs couleurs', () => {
    for (const id of SEASONAL_VARIANTS) {
      const body = rule(`[data-palette='${id}']`);
      for (const name of ['particle-1', 'particle-2', 'particle-3', 'ridge', 'passer', 'glow'])
        expect(body, `${id} : --season-${name}`).toContain(`--season-${name}:`);
    }
    const root = rule(':root').concat(css);
    for (const tone of ACCESSORY_TONES) expect(root).toContain(`--season-${tone}:`);
    expect(css).toContain('--season-shadow:');
  });

  it('thèmes par défaut et de contraste élevé de la bonne famille', () => {
    for (const kind of ['dark', 'light'] as const) {
      expect(THEMES.find((t) => t.id === DEFAULT_THEMES[kind])?.kind).toBe(kind);
      expect(THEMES.find((t) => t.id === HIGH_CONTRAST_THEMES[kind])?.kind).toBe(kind);
    }
    expect(themeFor('light', 'seasonal-dark')).toBe('datanuki-light');
    expect(themeFor('dark', 'inconnu')).toBe('datanuki-dark');
  });

  it.each(SEASONAL_VARIANTS)('%s : contrastes WCAG AA', (id) => {
    const v = palette(id);
    for (const bg of ['bg', 'bg-elev', 'bg-elev-2']) {
      expect(contrast(v['text'], v[bg]), `text / ${bg}`).toBeGreaterThanOrEqual(7);
      expect(contrast(v['text-muted'], v[bg]), `text-muted / ${bg}`).toBeGreaterThanOrEqual(4.5);
      // Numéros de ligne, indications : discrets, mais visibles.
      expect(contrast(v['text-faint'], v[bg]), `text-faint / ${bg}`).toBeGreaterThanOrEqual(3);
      // L'accent sert de texte (liens) et de contour du focus.
      expect(contrast(v['accent'], v[bg]), `accent / ${bg}`).toBeGreaterThanOrEqual(4.5);
      // Couleurs d'état et coloration syntaxique (l'éditeur est sur --bg).
      for (const [name, color] of Object.entries(v))
        if (/^(syn-|error$|warn$|info$|ok$)/.test(name))
          expect(contrast(color, v[bg]), `${name} / ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(v['text'], v['bg-hover']), 'text / bg-hover').toBeGreaterThanOrEqual(4.5);
    const on = onAccent(id);
    expect(on, 'on-accent').toBeDefined();
    expect(contrast(v['accent'], on!), 'on-accent').toBeGreaterThanOrEqual(4.5);
    expect(contrast(v['highlight-text'], v['highlight']), 'highlight').toBeGreaterThanOrEqual(4.5);
  });
});

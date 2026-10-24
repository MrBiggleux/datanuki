import { Eye, KeyRound, Link2, Table2, type LucideIcon } from 'lucide-react';
import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import type { ExportIcons, ExportPalette, Measure } from '../../lib/diagram/svg';

/**
 * Couleur CSS (variable du thème, color-mix…) ramenée à `rgb()` / `rgba()` : une image
 * exportée ne connaît ni les variables ni color-mix. Le canevas fait la conversion.
 */
function resolveColor(css: string, context: CanvasRenderingContext2D): string {
  const probe = document.createElement('span');
  probe.style.color = css;
  probe.style.display = 'none';
  document.body.append(probe);
  const computed = getComputedStyle(probe).color;
  probe.remove();
  context.clearRect(0, 0, 1, 1);
  context.fillStyle = computed;
  context.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
  return a === 255 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${(a / 255).toFixed(3)})`;
}

/** Couleurs et polices du thème affiché. */
export function themePalette(): ExportPalette {
  const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  const color = (css: string) => resolveColor(css, context);
  const style = getComputedStyle(document.documentElement);
  return {
    background: color('var(--bg)'),
    surface: color('var(--bg-elev)'),
    header: color('var(--bg-elev-2)'),
    border: color('var(--border)'),
    borderStrong: color('var(--border-strong)'),
    rowAlt: color('var(--row-alt)'),
    text: color('var(--text)'),
    faint: color('var(--text-faint)'),
    table: color('var(--ft-blue)'),
    view: color('var(--ft-cyan)'),
    key: color('var(--ft-yellow)'),
    foreignKey: color('var(--ft-purple)'),
    fontUi: style.getPropertyValue('--font-ui').trim() || 'sans-serif',
    fontCode: style.getPropertyValue('--font-code').trim() || 'monospace',
  };
}

/**
 * Tracés des icônes Lucide de l'interface, pour les reprendre dans l'image.
 * Astuce React : `flushSync` force le rendu immédiat dans un conteneur détaché, dont on
 * lit ensuite le HTML produit.
 */
export function iconMarkup(): ExportIcons {
  const markup = (Icon: LucideIcon) => {
    const host = document.createElement('div');
    const root = createRoot(host);
    flushSync(() => root.render(createElement(Icon, { size: 24 })));
    const inner = host.querySelector('svg')?.innerHTML ?? '';
    root.unmount();
    return inner;
  };
  return { table: markup(Table2), view: markup(Eye), key: markup(KeyRound), link: markup(Link2) };
}

/** Mesure des textes par le canevas (mêmes polices que l'image). */
export function canvasMeasure(): Measure {
  const context = document.createElement('canvas').getContext('2d')!;
  return (text, font) => {
    context.font = font;
    return context.measureText(text).width;
  };
}

/**
 * PNG du SVG, à `scale` fois sa taille (2 : net sur un écran haute densité), réduit si
 * l'image dépasserait la taille maximale d'un canevas.
 */
export async function svgToPng(
  svg: string,
  width: number,
  height: number,
  scale = 2,
): Promise<Uint8Array> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    scale = Math.min(scale, 16000 / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const context = canvas.getContext('2d')!;
    context.scale(scale, scale);
    context.drawImage(image, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('PNG');
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}

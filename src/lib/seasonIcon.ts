import { ACCESSORIES, ACCESSORY_HEIGHT, ACCESSORY_WIDTH, type Occasion } from '@bestiaire/seasons';
import type { CSSProperties } from 'react';

/** Taille de l'icône dessinée (px) : le système la réduit pour la barre des tâches. */
const SIZE = 256;

/**
 * Place de l'accessoire de saison sur le logo de Datanuki, en fractions de la largeur du logo :
 * posé sur le haut de la tête du tanuki, un peu penché. Seule source de la place : le logo de
 * l'accueil et de l'onglet (variables `--season-accessory-*` du kit, `accessoryStyle`) et
 * l'icône de la fenêtre (`drawAppIcon`).
 */
export const ACCESSORY_PLACE = { width: 0.74, left: 0.1, top: -0.3, rotate: -10 } as const;

/** Variables CSS du kit (`seasons.css`) pour le conteneur `.seasonal-logo`. */
export const accessoryStyle = {
  '--season-accessory-width': `${ACCESSORY_PLACE.width * 100}%`,
  '--season-accessory-left': `${ACCESSORY_PLACE.left * 100}%`,
  '--season-accessory-top': `${ACCESSORY_PLACE.top * 100}%`,
  '--season-accessory-rotate': `${ACCESSORY_PLACE.rotate}deg`,
} as CSSProperties;

/** Couleur d'une variable du thème (teinte de l'accessoire), avec sa valeur de secours. */
function themeColor(name: string, fallback: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

/**
 * Icône de la fenêtre dessinée à partir du logo (`/datanuki.svg`), coiffée ou non de
 * l'accessoire de l'occasion (formes `ACCESSORIES` du kit `@bestiaire/seasons`, couleurs
 * `--season-<teinte>` du thème). Avec l'accessoire, le logo est un peu réduit et descendu pour
 * lui laisser la place dans le carré de l'icône.
 */
export async function drawAppIcon(occasion: Occasion | null): Promise<HTMLCanvasElement> {
  const logo = new Image();
  logo.src = '/datanuki.svg';
  await logo.decode();
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  if (!occasion) {
    ctx.drawImage(logo, 0, 0, SIZE, SIZE);
    return canvas;
  }
  // Logo réduit de façon que l'accessoire le plus haut (oreilles de lapin) tienne dans le carré.
  const size = SIZE * 0.74;
  const x = (SIZE - size) / 2;
  const y = SIZE - size;
  ctx.drawImage(logo, x, y, size, size);

  // Même place que sur le logo de l'accueil (seasons.css du kit : rotation autour de 50 % 80 %).
  const width = size * ACCESSORY_PLACE.width;
  const scale = width / ACCESSORY_WIDTH;
  const height = ACCESSORY_HEIGHT * scale;
  const left = x + size * ACCESSORY_PLACE.left;
  const top = y + size * ACCESSORY_PLACE.top;
  ctx.save();
  ctx.translate(left + width * 0.5, top + height * 0.8);
  ctx.rotate((ACCESSORY_PLACE.rotate * Math.PI) / 180);
  ctx.translate(-width * 0.5, -height * 0.8);
  ctx.scale(scale, scale);
  ctx.shadowColor = themeColor('--season-shadow', 'rgba(0, 0, 0, 0.3)');
  ctx.shadowBlur = 2;
  ctx.shadowOffsetY = 1;
  for (const part of ACCESSORIES[occasion]) {
    ctx.fillStyle = themeColor(`--season-${part.tone}`, 'gray');
    ctx.fill(new Path2D(part.d));
  }
  ctx.restore();
  return canvas;
}

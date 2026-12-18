import { SANTA_HAT } from './festive';

/** Taille de l'icône dessinée (px) : le système la réduit pour la barre des tâches. */
const SIZE = 256;

/** Couleur d'une variable du thème (bonnet), avec sa valeur de secours. */
function themeColor(name: string, fallback: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

/**
 * Icône de la fenêtre dessinée à partir du logo (`/datanuki.svg`), coiffée ou non du bonnet
 * de saison (lib/festive.ts). Avec le bonnet, le logo est un peu réduit pour lui laisser la
 * place dans le carré de l'icône.
 */
export async function drawAppIcon(hat: boolean): Promise<HTMLCanvasElement> {
  const logo = new Image();
  logo.src = '/datanuki.svg';
  await logo.decode();
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  if (!hat) {
    ctx.drawImage(logo, 0, 0, SIZE, SIZE);
    return canvas;
  }
  const scale = 0.84;
  ctx.drawImage(logo, SIZE * (1 - scale), SIZE * (1 - scale), SIZE * scale, SIZE * scale);

  // Bonnet penché sur le coin supérieur gauche, comme sur le logo de l'accueil.
  const width = SIZE * 0.66;
  ctx.save();
  ctx.translate(SIZE * 0.04, SIZE * 0.17);
  ctx.rotate((-16 * Math.PI) / 180);
  ctx.scale(width / SANTA_HAT.width, width / SANTA_HAT.width);
  ctx.shadowColor = 'rgba(0, 0, 0, 0.3)';
  ctx.shadowBlur = 2;
  ctx.shadowOffsetY = 1;
  ctx.fillStyle = themeColor('--festive-red', '#d23a4b');
  ctx.fill(new Path2D(SANTA_HAT.cone));
  ctx.fillStyle = themeColor('--festive-fur', '#f8faf8');
  const { brim, pompom } = SANTA_HAT;
  ctx.beginPath();
  ctx.roundRect(brim.x, brim.y, brim.width, brim.height, brim.radius);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(pompom.cx, pompom.cy, pompom.r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  return canvas;
}

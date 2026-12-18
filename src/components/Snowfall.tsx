import { useEffect, useRef } from 'react';
import { useSantaHat } from '../hooks/useSantaHat';
import { useFestiveTheme, useSnowState, useThemePalette } from '../hooks/useTheme';
import { useT } from '../i18n';
import {
  KONAMI,
  RIDGE_STEP,
  SLEIGH_MS,
  dayKey,
  flakeCount,
  konamiNext,
  makeFlake,
  makeRidge,
  melt,
  seasonGreeting,
  sleighDelay,
  sleighPosition,
  stepFlakes,
  type Flake,
} from '../lib/festive';
import { backend } from '../lib/backend';
import { drawAppIcon } from '../lib/seasonIcon';
import { useFestive } from '../store/festive';
import { useToasts } from '../store/toasts';

/** Clé des vœux déjà montrés (le jour, `AAAA-MM-JJ`). */
const GREETED_KEY = 'datanuki.festive.greeted';
/** 30 images par seconde suffisent à des flocons, et ménagent le processeur. */
const FRAME_MS = 1000 / 30;

/**
 * Surprises des fêtes, montées par `App` : neige (thème des fêtes, si les animations le
 * permettent et que le réglage `snowfall` est actif), vœux du jour (24 au 26 décembre,
 * 31 décembre et 1er janvier, une fois par jour) et icône de la fenêtre coiffée du bonnet
 * quand le logo le porte.
 */
export function Festive() {
  const festive = useFestiveTheme();
  const snowing = useSnowState() === 'falling';
  const hat = useSantaHat();
  const t = useT();
  // Icône changée au moins une fois : sans bonnet, on ne touche pas à celle d'origine.
  const iconChanged = useRef(false);

  useEffect(() => {
    if (!hat && !iconChanged.current) return;
    iconChanged.current = true;
    let current = true;
    void drawAppIcon(hat)
      .then((icon) => (current ? backend.setAppIcon(icon) : undefined))
      // L'icône d'origine reste ; noté dans le journal pour comprendre pourquoi.
      .catch((error: unknown) => {
        void backend
          .logFrontend('warn', `Icône de saison non posée : ${String(error)}`)
          .catch(() => {});
      });
    return () => {
      current = false;
    };
  }, [hat]);

  useEffect(() => {
    if (!festive) return;
    const now = new Date();
    const greeting = seasonGreeting(now);
    if (!greeting || localStorage.getItem(GREETED_KEY) === dayKey(now)) return;
    localStorage.setItem(GREETED_KEY, dayKey(now));
    // Hors du centre de notifications : des vœux, pas un évènement à retrouver.
    useToasts.getState().push(
      {
        kind: 'info',
        title: t(`app.festive.${greeting}`),
        detail: t(`app.festive.${greeting}Detail`),
      },
      7000,
    );
  }, [festive, t]);

  return snowing ? <Snowfall /> : null;
}

/** Lit une variable CSS du thème (couleur de la neige, du traîneau). */
function cssVar(name: string, fallback: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

/**
 * Neige dessinée sur un canevas posé au-dessus de l'application (sans capter la souris, sous
 * les fenêtres modales) : flocons écartés par la souris, liseré de neige tassée en bas, code
 * Konami (tempête de neige) et, rarement, le traîneau qui passe.
 */
function Snowfall() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const palette = useThemePalette();
  const t = useT();

  // Code Konami : touches seulement observées (jamais `preventDefault`), où que soit le focus.
  useEffect(() => {
    let progress = 0;
    const onKey = (event: KeyboardEvent) => {
      progress = konamiNext(progress, event.key);
      if (progress === KONAMI.length) {
        progress = 0;
        useFestive.getState().storm(performance.now());
        useToasts.getState().push({ kind: 'success', title: t('app.festive.blizzard') }, 3000);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [t]);

  // Astuce React : la boucle d'animation vit dans un effet, hors du rendu ; ses données
  // (flocons, neige tassée) sont des variables locales modifiées sur place, jamais un état
  // React : 30 images par seconde sans un seul rendu de composant.
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const snow = cssVar('--snow', 'rgba(255,255,255,0.9)');
    const ridgeColor = cssVar('--snow-ridge', 'rgba(240,246,255,0.85)');
    const sleighColor = cssVar('--festive-sleigh', 'rgba(255,255,255,0.5)');
    const gold = cssVar('--festive-gold', '#f2c14e');

    let width = 0;
    let height = 0;
    let ridge = makeRidge(1);
    const flakes: Flake[] = [];
    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // La neige tassée suit la largeur ; celle déjà tombée est gardée là où elle reste.
      const next = makeRidge(width);
      next.set(ridge.subarray(0, Math.min(ridge.length, next.length)));
      ridge = next;
    };
    resize();
    const count = flakeCount(width, height);
    for (let i = 0; i < count; i++) flakes.push(makeFlake(width, height, Math.random));

    let pointer: { x: number; y: number } | null = null;
    const onMove = (event: PointerEvent) => {
      pointer = { x: event.clientX, y: event.clientY };
    };
    const onLeave = () => {
      pointer = null;
    };

    const start = performance.now();
    let last = start;
    // Premier passage du traîneau plus tôt que les suivants, pour qu'on ait une chance de le voir.
    let nextSleigh = start + sleighDelay(Math.random) / 3;
    let sleighStart = -1;
    let frame = 0;

    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      if (now - last < FRAME_MS) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const time = (now - start) / 1000;
      const festive = useFestive.getState();
      const blizzard = now < festive.blizzardUntil;

      // Nombre de flocons voulu : on en ajoute par le haut, on retire ceux qui sortent.
      const wanted = flakeCount(width, height, blizzard);
      for (let i = flakes.length; i < wanted && i < flakes.length + 12; i++) {
        flakes.push(makeFlake(width, height, Math.random, true, blizzard));
      }
      if (flakes.length > wanted) {
        for (let i = flakes.length - 1; i >= wanted; i--) {
          if (flakes[i].y > height * 0.8) flakes.splice(i, 1);
        }
      }

      const wind = blizzard ? 70 + Math.sin(time * 0.7) * 25 : Math.sin(time * 0.11) * 10;
      stepFlakes(flakes, ridge, dt, width, height, { wind, pointer, blizzard, time }, Math.random);
      melt(ridge, dt);

      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = snow;
      for (const f of flakes) {
        ctx.globalAlpha = f.opacity;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      drawRidge(ctx, ridge, width, height, ridgeColor);

      if (festive.takeSleigh() && sleighStart < 0) sleighStart = now;
      if (sleighStart < 0 && now >= nextSleigh) sleighStart = now;
      if (sleighStart >= 0) {
        const pos = sleighPosition((now - sleighStart) / SLEIGH_MS, width, height);
        if (pos) drawSleigh(ctx, pos.x, pos.y, time, sleighColor, gold);
        else {
          sleighStart = -1;
          nextSleigh = now + sleighDelay(Math.random);
        }
      }
    };

    // Fenêtre cachée ou réduite : plus aucune image.
    const onVisibility = () => {
      cancelAnimationFrame(frame);
      if (!document.hidden) {
        last = performance.now();
        frame = requestAnimationFrame(draw);
      }
    };

    frame = requestAnimationFrame(draw);
    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', onMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('pointerleave', onLeave);
      document.removeEventListener('visibilitychange', onVisibility);
    };
    // La palette relance la boucle : couleurs relues (passage nuit ↔ matin).
  }, [palette]);

  return <canvas ref={canvasRef} className="snowfall" aria-hidden="true" />;
}

/** Liseré de neige tassée, adouci par des courbes entre les colonnes. */
function drawRidge(
  ctx: CanvasRenderingContext2D,
  ridge: Float32Array,
  width: number,
  height: number,
  color: string,
) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, height);
  ctx.lineTo(0, height - ridge[0]);
  for (let i = 1; i < ridge.length; i++) {
    const x0 = (i - 0.5) * RIDGE_STEP;
    const x1 = (i + 0.5) * RIDGE_STEP;
    ctx.quadraticCurveTo(x0, height - ridge[i - 1], (x0 + x1) / 2, height - ridge[i]);
  }
  ctx.lineTo(width, height - ridge[ridge.length - 1]);
  ctx.lineTo(width, height);
  ctx.closePath();
  ctx.fill();
}

/**
 * Traîneau et deux rennes en silhouette (vers la droite), avec une traînée d'étincelles
 * dorées ; `x`, `y` : avant du premier renne.
 */
function drawSleigh(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  time: number,
  color: string,
  gold: string,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1.3, 1.3);
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';

  // Rennes : corps, cou, tête, bois, pattes au galop.
  for (const [dx, phase] of [
    [-20, 0],
    [-58, 1.3],
  ] as const) {
    const gallop = Math.sin(time * 14 + phase) * 3;
    ctx.beginPath();
    ctx.ellipse(dx, 0, 11, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(dx + 8, -2);
    ctx.lineTo(dx + 13, -9);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(dx + 15, -10, 4, 2.6, -0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(dx + 13, -12);
    ctx.lineTo(dx + 11, -18);
    ctx.lineTo(dx + 8, -20);
    ctx.moveTo(dx + 11, -18);
    ctx.lineTo(dx + 14, -21);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(dx - 7, 3);
    ctx.lineTo(dx - 9 - gallop, 11);
    ctx.moveTo(dx + 7, 3);
    ctx.lineTo(dx + 9 + gallop, 11);
    ctx.stroke();
  }

  // Rênes, du traîneau aux rennes.
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(-96, -6);
  ctx.quadraticCurveTo(-75, 2, -58, -2);
  ctx.quadraticCurveTo(-40, 2, -22, -2);
  ctx.stroke();

  // Traîneau : caisse, patin recourbé, et le passager.
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-128, -10);
  ctx.lineTo(-100, -10);
  ctx.quadraticCurveTo(-94, -10, -94, -4);
  ctx.lineTo(-96, 2);
  ctx.lineTo(-124, 2);
  ctx.quadraticCurveTo(-130, 0, -128, -10);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-130, 8);
  ctx.lineTo(-96, 8);
  ctx.quadraticCurveTo(-88, 8, -90, 1);
  ctx.moveTo(-122, 2);
  ctx.lineTo(-122, 8);
  ctx.moveTo(-102, 2);
  ctx.lineTo(-102, 8);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(-114, -15, 5.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-119, -19);
  ctx.lineTo(-111, -19);
  ctx.lineTo(-121, -27);
  ctx.closePath();
  ctx.fill();

  // Étincelles dorées derrière le traîneau.
  ctx.fillStyle = gold;
  for (let i = 0; i < 9; i++) {
    const age = (time * 2.2 + i / 9) % 1;
    ctx.globalAlpha = (1 - age) * 0.8;
    ctx.beginPath();
    ctx.arc(
      -134 - age * 60 - i * 3,
      4 + Math.sin(i * 2.1 + time * 3) * 6 + age * 10,
      1.4 * (1 - age) + 0.4,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
  ctx.restore();
}

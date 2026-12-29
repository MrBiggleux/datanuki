import { useEffect, useRef, type RefObject } from 'react';
import type { Bounds, GridCell, GridRange } from '../../lib/gridSelection';
import { itemIndexOf, type GridItem } from '../../lib/gridGroups';
import { cellAt, columnLeft, edgeScroll, type GridGeometry } from '../../lib/gridTouch';

/**
 * Poignées de la sélection, au doigt : l'une à chaque coin, à tirer pour étendre la plage ; près
 * d'un bord, la grille défile. Placées dans le corps de la grille, elles défilent avec lui.
 */
export function GridHandles({
  bounds,
  grid,
  scroller,
  header,
  footer,
  onSelect,
}: {
  bounds: Bounds;
  grid: GridGeometry & { items?: GridItem[] };
  scroller: RefObject<HTMLDivElement | null>;
  /** Hauteurs de l'en-tête et du pied, qui restent en place. */
  header: number;
  footer: number;
  onSelect: (range: GridRange) => void;
}) {
  const layer = useRef<HTMLDivElement>(null);
  // Astuce React : la boucle de défilement vit hors du rendu ; la ref lui donne la grille du
  // dernier rendu, et sa fonction d'arrêt est appelée si la grille disparaît pendant le geste.
  const latest = useRef({ grid, onSelect });
  useEffect(() => {
    latest.current = { grid, onSelect };
  });
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => {
    return () => stop.current?.();
  }, []);

  const grab = (e: React.PointerEvent, anchor: GridCell) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    stop.current?.();
    const id = e.pointerId;
    const finger = { x: e.clientX, y: e.clientY };
    let last: GridCell | null = null;
    let frame = 0;
    const follow = () => {
      const view = scroller.current;
      const body = layer.current?.getBoundingClientRect();
      if (!view || !body) return;
      const box = view.getBoundingClientRect();
      view.scrollTop += edgeScroll(finger.y, box.top + header, box.bottom - footer);
      view.scrollLeft += edgeScroll(
        finger.x,
        box.left + latest.current.grid.numberWidth,
        box.right,
      );
      // Doigt sur l'en-tête, le pied ou au-delà : la dernière cellule visible, pas celle qu'ils cachent.
      const x = Math.min(
        box.right - 1,
        Math.max(box.left + latest.current.grid.numberWidth, finger.x),
      );
      const y = Math.min(box.bottom - footer - 1, Math.max(box.top + header, finger.y));
      const cell = cellAt(x - body.left, y - body.top, latest.current.grid);
      if (cell && (cell.row !== last?.row || cell.col !== last?.col)) {
        last = cell;
        latest.current.onSelect({ anchor, focus: cell });
      }
      frame = requestAnimationFrame(follow);
    };
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      finger.x = ev.clientX;
      finger.y = ev.clientY;
      // La boucle ne part qu'au premier mouvement : poser le doigt ne change rien.
      if (!frame) frame = requestAnimationFrame(follow);
    };
    const end = (ev?: PointerEvent) => {
      if (ev && ev.pointerId !== id) return;
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      stop.current = null;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    stop.current = end;
  };

  const rowTop = (visual: number) =>
    (grid.items ? Math.max(0, itemIndexOf(grid.items, visual)) : visual) * grid.rowHeight;
  const { top, bottom, left, right } = bounds;
  return (
    <div className="grid-handles" ref={layer} aria-hidden>
      <span
        className="grid-handle"
        style={{ left: columnLeft(left, grid), top: rowTop(top) }}
        onPointerDown={(e) => grab(e, { row: bottom, col: right })}
        onMouseDown={(e) => e.preventDefault()}
      />
      <span
        className="grid-handle"
        style={{ left: columnLeft(right + 1, grid), top: rowTop(bottom) + grid.rowHeight }}
        onPointerDown={(e) => grab(e, { row: top, col: left })}
        onMouseDown={(e) => e.preventDefault()}
      />
    </div>
  );
}

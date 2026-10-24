import { createPortal } from 'react-dom';
import { useT } from '../i18n';
import { useDockDrag } from '../store/dockDrag';
import { useObjectDrag } from '../store/objectDrag';
import { ObjectIcon } from './objectIcons';
import { PANEL_INFO } from './workspace/dockMenu';

/**
 * Objet glissé depuis l'arborescence, ou onglet d'un panneau ancrable : étiquette qui suit le
 * pointeur, marquée quand elle survole une cible qui l'accepte.
 * Astuce React : `createPortal` la rend dans <body>, au-dessus de tout, sans dépendre de la
 * mise en page (ni des `overflow: hidden`) du composant qui l'affiche.
 */
export function DragGhost() {
  const t = useT();
  const { dragged, x, y, over } = useObjectDrag();
  const panel = useDockDrag((s) => s.panel);
  // Astuce React (zustand) : un sélecteur par valeur simple ; un objet créé à chaque appel
  // ferait redessiner sans fin.
  const panelX = useDockDrag((s) => s.x);
  const panelY = useDockDrag((s) => s.y);
  const panelOver = useDockDrag((s) => s.target !== null);
  if (panel) {
    const { icon: Icon, label } = PANEL_INFO[panel];
    return createPortal(
      <div
        className={`drag-ghost${panelOver ? ' over' : ''}`}
        style={{ transform: `translate(${panelX + 14}px, ${panelY + 10}px)` }}
      >
        <Icon size={14} />
        <span className="ellipsis">{t(label)}</span>
      </div>,
      document.body,
    );
  }
  if (!dragged) return null;
  return createPortal(
    <div
      className={`drag-ghost${over ? ' over' : ''}`}
      style={{ transform: `translate(${x + 14}px, ${y + 10}px)` }}
    >
      <ObjectIcon kind={dragged.object.kind} size={14} />
      <span className="ellipsis">{dragged.object.name}</span>
    </div>,
    document.body,
  );
}

import { createPortal } from 'react-dom';
import { useObjectDrag } from '../store/objectDrag';
import { ObjectIcon } from './objectIcons';

/**
 * Objet glissé depuis l'arborescence : étiquette qui suit le pointeur, marquée quand elle
 * survole une cible qui l'accepte.
 * Astuce React : `createPortal` la rend dans <body>, au-dessus de tout, sans dépendre de la
 * mise en page (ni des `overflow: hidden`) du composant qui l'affiche.
 */
export function DragGhost() {
  const { dragged, x, y, over } = useObjectDrag();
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

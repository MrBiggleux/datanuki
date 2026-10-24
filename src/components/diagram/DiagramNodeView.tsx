import { TriangleAlert } from 'lucide-react';
import { memo } from 'react';
import { useT } from '../../i18n';
import { HEADER_HEIGHT, NODE_WIDTH } from '../../lib/diagram/layout';
import type { DiagramNode } from '../../lib/types';
import { ObjectIcon } from '../objectIcons';
import { NodeBody, type DiagramRow, type StartLink } from './NodeBody';

/** Gestionnaires des tables du diagramme : un seul objet, stable d'un rendu à l'autre. */
export interface NodeEvents {
  pointerDown: (e: React.PointerEvent, node: DiagramNode) => void;
  pointerMove: (e: React.PointerEvent) => void;
  pointerUp: (e: React.PointerEvent) => void;
  menu: (e: React.MouseEvent, node: DiagramNode) => void;
  hover: (key: string | null) => void;
  open: (node: DiagramNode) => void;
  startLink: StartLink;
  edgeDown: (e: React.PointerEvent, id: string) => void;
  edgeMenu: (e: React.MouseEvent, id: string) => void;
}

/**
 * Une table du diagramme (en-tête et colonnes).
 *
 * Astuce React : mémorisée, elle n'est redessinée que si ses propriétés changent. Déplacer une
 * table remplace son objet `node` (nouvelle position) et garde les autres : sur 400 tables,
 * une seule est recalculée par mouvement. Les gestionnaires passent par `events`, un objet
 * créé une fois qui appelle la dernière version des fonctions du diagramme.
 */
export const DiagramNodeView = memo(function DiagramNodeView({
  node,
  nodeKey,
  height,
  selected,
  missing,
  rows,
  pending,
  linkable,
  connected,
  showSchema,
  foreignKeys,
  headerTarget,
  linkTarget,
  linkSource,
  events,
}: {
  node: DiagramNode;
  nodeKey: string;
  height: number;
  selected: boolean;
  /** Table de l'EDMX absente de la base. */
  missing: boolean;
  rows: DiagramRow[];
  pending: boolean;
  linkable: boolean;
  connected: boolean;
  /** Diagramme de plusieurs schémas : schéma affiché dans l'en-tête. */
  showSchema: boolean;
  foreignKeys: Set<string>;
  /** En-tête visé par une nouvelle relation (clé primaire). */
  headerTarget: boolean;
  linkTarget?: string | null;
  linkSource?: string | null;
  events: NodeEvents;
}) {
  const t = useT();
  return (
    <div
      className={`diagram-node ${node.kind}${selected ? ' selected' : ''}${missing ? ' missing' : ''}`}
      style={{ left: node.x, top: node.y, width: NODE_WIDTH, height }}
      onPointerEnter={() => events.hover(nodeKey)}
      onPointerLeave={() => events.hover(null)}
      onContextMenu={(e) => events.menu(e, node)}
    >
      <div
        className={`diagram-node-header${headerTarget ? ' link-target' : ''}`}
        data-link-node={nodeKey}
        style={{ height: HEADER_HEIGHT }}
        onPointerDown={(e) => events.pointerDown(e, node)}
        onPointerMove={events.pointerMove}
        onPointerUp={events.pointerUp}
        onDoubleClick={() => events.open(node)}
        title={missing ? `${nodeKey} — ${t('diagram.validation.tableMissing')}` : nodeKey}
      >
        <ObjectIcon kind={node.kind} size={14} />
        <span className="ellipsis">{node.name}</span>
        {showSchema && <span className="faint diagram-node-schema">{node.schema}</span>}
        {missing && <TriangleAlert size={13} className="diagram-node-warning" />}
      </div>
      <NodeBody
        nodeKey={nodeKey}
        rows={rows}
        pending={pending}
        linkable={linkable}
        connected={connected}
        foreignKeys={foreignKeys}
        linkTarget={linkTarget}
        linkSource={linkSource}
        onStartLink={events.startLink}
      />
    </div>
  );
});

/**
 * Une relation : liaison visible (pattes d'oie), puis tracé large et transparent qui reçoit
 * le clic. Mémorisée comme les tables : seules les liaisons d'une table déplacée changent.
 */
export const EdgeView = memo(function EdgeView({
  id,
  path,
  title,
  active,
  selected,
  markers,
  events,
}: {
  id: string;
  path: string;
  title: string;
  active: boolean;
  selected: boolean;
  /** Suffixe des marqueurs SVG du diagramme (`many-…`, `one-…`). */
  markers: string;
  events: NodeEvents;
}) {
  return (
    <g
      className={`diagram-relation${selected ? ' selected' : ''}`}
      onPointerDown={(e) => events.edgeDown(e, id)}
      onContextMenu={(e) => events.edgeMenu(e, id)}
    >
      <path
        d={path}
        className={`diagram-edge${active ? ' active' : ''}`}
        markerStart={`url(#many-${markers})`}
        markerEnd={`url(#one-${markers})`}
      />
      <path d={path} className="diagram-edge-hit">
        <title>{title}</title>
      </path>
    </g>
  );
});

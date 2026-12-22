import { motion } from 'motion/react';
import { ChevronRight, Maximize, Minus, Plus, X } from 'lucide-react';
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { useAnimations } from '../../hooks/useTheme';
import { useT } from '../../i18n';
import { formatCompact, formatDuration } from '../../lib/format';
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  fitView,
  layoutPlan,
  neighbour,
  reveal,
  rowsOut,
  zoomAt,
  type Direction,
  type GraphView,
  type PlanGraphLayout,
} from '../../lib/planGraph';
import type { Plan, PlanNode } from '../../lib/types';
import { WARNING_ICONS, advice, heatOf, operationIcon, percent } from './planParts';

const ARROWS: Record<string, Direction> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
};

/** Déplacement du pointeur (px) à partir duquel un appui est un glissement, plus un clic. */
const DRAG_THRESHOLD = 4;

/** Largeur du détail, à droite du graphe. */
const DETAILS_WIDTH = 290;

/**
 * Plan en graphe : la racine à gauche, les accès aux tables à droite, des liens d'autant plus
 * épais qu'ils transmettent de lignes. Même navigation que les diagrammes : le fond se fait
 * glisser, la molette déplace, Ctrl (⌘) + molette zoome. Disposition : `lib/planGraph.ts`.
 */
export function PlanGraph({
  plan,
  collapsed,
  onToggle,
}: {
  plan: Plan;
  collapsed: Set<number>;
  onToggle: (id: number) => void;
}) {
  const t = useT();
  const frame = useRef<HTMLDivElement>(null);
  const layout = useMemo(() => layoutPlan(plan.root, collapsed), [plan, collapsed]);
  const [view, setView] = useState<GraphView | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const node = layout.nodes.find((n) => n.node.id === selected)?.node;

  const size = useCallback(() => {
    const el = frame.current;
    return { width: el?.clientWidth ?? 0, height: el?.clientHeight ?? 0 };
  }, []);

  // Le plan reste cadré tant qu'on n'y a pas touché (panneau agrandi, comparaison ouverte…) ;
  // ensuite, la vue choisie garde son milieu. L'observateur passe avant l'affichage, à
  // l'ouverture aussi.
  const touched = useRef(false);
  const lastHeight = useRef(0);
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      const { width, height } = size();
      if (!width || !height) return;
      const shift = (height - lastHeight.current) / 2;
      lastHeight.current = height;
      if (!touched.current) setView(fitView(layout, { width, height }));
      else if (shift) setView((v) => v && { ...v, y: v.y + shift });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [layout, size]);

  const move = useCallback((next: (v: GraphView) => GraphView) => {
    touched.current = true;
    setView((v) => v && next(v));
  }, []);

  // Écouteur non passif (astuce React : `onWheel` l'est, `preventDefault` y serait ignoré).
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const at = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      move((v) =>
        e.ctrlKey || e.metaKey
          ? zoomAt(v, Math.exp(-e.deltaY * 0.0015), at)
          : { ...v, x: v.x - e.deltaX, y: v.y - e.deltaY },
      );
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [move]);

  const zoomBy = (factor: number) => {
    const { width, height } = size();
    move((v) => zoomAt(v, factor, { x: width / 2, y: height / 2 }));
  };

  // Glissement du fond : la position de départ, tant que le bouton est enfoncé.
  const drag = useRef<{ x: number; y: number; from: GraphView; moved: boolean } | null>(null);
  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 || !view) return;
    if ((e.target as Element).closest('.plan-graph-tools')) return;
    drag.current = { x: e.clientX, y: e.clientY, from: view, moved: false };
  };
  const onPointerMove = (e: PointerEvent) => {
    const start = drag.current;
    if (!start) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (!start.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    if (!start.moved) e.currentTarget.setPointerCapture(e.pointerId);
    start.moved = true;
    move(() => ({ ...start.from, x: start.from.x + dx, y: start.from.y + dy }));
  };
  const onPointerUp = (e: PointerEvent) => {
    const start = drag.current;
    drag.current = null;
    // Simple clic sur le fond : plus rien de sélectionné.
    if (start && !start.moved && !(e.target as Element).closest('.plan-node')) setSelected(null);
  };

  // Le détail prend sa place à côté du graphe : la carte choisie est ramenée dans ce qui reste.
  const select = useCallback(
    (id: number) => {
      const placed = layout.nodes.find((n) => n.node.id === id);
      if (!placed) return;
      const { width, height } = size();
      const opening = selected === null ? DETAILS_WIDTH : 0;
      setSelected(id);
      move((v) => reveal(v, placed, { width: width - opening, height }));
    },
    [layout, selected, size, move],
  );

  // Replier garde la vue : la carte cliquée ne file pas sous le pointeur.
  const toggle = useCallback(
    (id: number) => {
      touched.current = true;
      onToggle(id);
    },
    [onToggle],
  );

  const onKeyDown = (e: KeyboardEvent) => {
    const direction = ARROWS[e.key];
    if (direction) {
      e.preventDefault();
      const next =
        selected === null ? layout.nodes[0].node.id : neighbour(layout, selected, direction);
      if (next !== undefined) select(next);
    } else if (e.key === 'Escape' && selected !== null) {
      e.stopPropagation();
      setSelected(null);
    } else if (e.key === ' ' && node && e.target === frame.current) {
      e.preventDefault();
      if (node.children?.length) toggle(node.id);
    }
  };

  return (
    <div className="plan-graph-area">
      <div
        ref={frame}
        className="plan-graph"
        role="tree"
        tabIndex={0}
        aria-label={t('plan.graph.label')}
        aria-activedescendant={node ? `plan-node-${node.id}` : undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onKeyDown={onKeyDown}
      >
        {view && (
          <div
            className="plan-graph-world"
            style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}
          >
            <GraphContent
              layout={layout}
              analyzed={plan.analyzed}
              selected={selected}
              onSelect={select}
              onToggle={toggle}
            />
          </div>
        )}
        <div className="plan-graph-tools">
          <span className="plan-graph-help faint">{t('plan.graph.help')}</span>
          <button
            type="button"
            className="icon-btn small"
            title={t('plan.graph.zoomOut')}
            aria-label={t('plan.graph.zoomOut')}
            onClick={() => zoomBy(1 / 1.2)}
          >
            <Minus size={14} />
          </button>
          <span className="diagram-zoom mono">{Math.round((view?.zoom ?? 1) * 100)} %</span>
          <button
            type="button"
            className="icon-btn small"
            title={t('plan.graph.zoomIn')}
            aria-label={t('plan.graph.zoomIn')}
            onClick={() => zoomBy(1.2)}
          >
            <Plus size={14} />
          </button>
          <button
            type="button"
            className="icon-btn small"
            title={t('plan.graph.fit')}
            aria-label={t('plan.graph.fit')}
            onClick={() => {
              touched.current = false;
              setView(fitView(layout, size(), true));
            }}
          >
            <Maximize size={14} />
          </button>
        </div>
      </div>
      {node && <NodeDetails key={node.id} node={node} onClose={() => setSelected(null)} />}
    </div>
  );
}

/**
 * Cartes et liens. Astuce React : `memo` les met à l'abri des déplacements et du zoom, qui ne
 * changent que la transformation du conteneur ; sans lui, chaque pixel de glissement
 * recalculerait tout le plan.
 */
const GraphContent = memo(function GraphContent({
  layout,
  analyzed,
  selected,
  onSelect,
  onToggle,
}: {
  layout: PlanGraphLayout;
  analyzed: boolean;
  selected: number | null;
  onSelect: (id: number) => void;
  onToggle: (id: number) => void;
}) {
  const t = useT();
  const animations = useAnimations();
  const transition = animations ? { duration: 0.22 } : { duration: 0 };
  return (
    <>
      <svg className="plan-links" width={layout.width} height={layout.height} aria-hidden>
        {layout.links.map((link) => (
          <motion.path
            key={link.id}
            className="plan-link"
            initial={animations ? { opacity: 0, d: link.path } : false}
            animate={{ opacity: 1, d: link.path, strokeWidth: link.width }}
            transition={transition}
          >
            <title>
              {link.rows === undefined
                ? t('plan.graph.linkUnknown')
                : t('plan.graph.link', { rows: formatCompact(link.rows) })}
            </title>
          </motion.path>
        ))}
        {layout.links.map((link) => (
          <text key={link.id} className="plan-link-rows" x={link.label.x} y={link.label.y}>
            {formatCompact(link.rows)}
          </text>
        ))}
      </svg>
      {layout.nodes.map(({ node, x, y, hidden }) => {
        const Icon = operationIcon(node.operation);
        const rows = analyzed ? node.actualRows : node.rows;
        const figures = [
          node.actualMs !== undefined
            ? formatDuration(node.actualMs)
            : node.cost !== undefined && `${t('plan.columns.cost')} ${formatCompact(node.cost)}`,
          rows !== undefined &&
            `${t(analyzed ? 'plan.columns.actualRows' : 'plan.columns.rows')} ${formatCompact(rows)}`,
        ].filter(Boolean);
        const branch = !!node.children?.length;
        return (
          <motion.div
            key={node.id}
            id={`plan-node-${node.id}`}
            className={`plan-node ${heatOf(node.share)}${node.id === selected ? ' selected' : ''}`}
            role="treeitem"
            aria-selected={node.id === selected}
            aria-expanded={branch ? hidden === 0 : undefined}
            style={{ width: CARD_WIDTH, height: CARD_HEIGHT }}
            initial={animations ? { opacity: 0, x: x + 12, y } : false}
            animate={{ opacity: 1, x, y }}
            transition={transition}
            onClick={() => onSelect(node.id)}
          >
            <div className="plan-node-title">
              <Icon size={14} className="plan-icon" />
              <span className="plan-operation ellipsis" title={node.operation}>
                {node.operation}
              </span>
              {node.share !== undefined && (
                <span className={`plan-node-share ${heatOf(node.share)}`}>
                  {percent(node.share)}
                </span>
              )}
            </div>
            <div className="plan-node-object">
              {/* Sans objet (jointure, tri) : sa première condition. */}
              <span
                className={`${node.object ? 'plan-object' : 'plan-node-condition'} mono ellipsis`}
                title={node.object ?? node.details?.join('\n')}
              >
                {node.object ?? node.details?.[0]}
              </span>
              {node.warnings?.map((w) => {
                const WarningIcon = WARNING_ICONS[w.kind];
                return (
                  <span
                    key={w.kind}
                    className={`plan-warning ${w.kind}`}
                    title={advice(t, node, w.kind, w.value)}
                  >
                    <WarningIcon size={11} />
                  </span>
                );
              })}
            </div>
            <div className="plan-node-figures ellipsis">{figures.join(' · ')}</div>
            <div className="plan-node-bar">
              <span style={{ width: `${(node.share ?? 0) * 100}%` }} />
            </div>
            {branch && (
              <button
                type="button"
                className="plan-node-toggle"
                tabIndex={-1}
                title={
                  hidden ? t('plan.graph.expand', { count: hidden }) : t('plan.graph.collapse')
                }
                onClick={(e) => {
                  e.stopPropagation();
                  onToggle(node.id);
                }}
              >
                {hidden ? `+${hidden}` : <ChevronRight size={12} className="plan-node-chevron" />}
              </button>
            )}
          </motion.div>
        );
      })}
    </>
  );
});

/** Détail de l'opération sélectionnée : chiffres, conseils, conditions. */
function NodeDetails({ node, onClose }: { node: PlanNode; onClose: () => void }) {
  const t = useT();
  const animations = useAnimations();
  const total = rowsOut(node);
  const figures: [string, string | undefined][] = [
    [t('plan.columns.share'), node.share !== undefined ? percent(node.share) : undefined],
    [
      t('plan.columns.time'),
      node.actualMs !== undefined ? formatDuration(node.actualMs) : undefined,
    ],
    [t('plan.columns.cost'), formatCompact(node.cost)],
    [t('plan.columns.rows'), formatCompact(node.rows)],
    [t('plan.columns.actualRows'), formatCompact(node.actualRows)],
    ...((node.loops ?? 1) > 1
      ? ([
          [t('plan.graph.loops'), formatCompact(node.loops)],
          [t('plan.graph.totalRows'), formatCompact(total)],
        ] as [string, string][])
      : []),
    [
      t('plan.columns.buffers'),
      node.buffers &&
        t('plan.buffersValue', {
          logical: formatCompact(node.buffers.logical),
          physical: formatCompact(node.buffers.physical),
        }),
    ],
  ];
  return (
    <motion.aside
      className="plan-node-details"
      style={{ width: DETAILS_WIDTH }}
      initial={animations ? { opacity: 0, x: 12 } : false}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.16 }}
    >
      <div className="plan-node-details-head">
        <strong>{node.operation}</strong>
        <button
          type="button"
          className="icon-btn small"
          title={t('plan.graph.close')}
          aria-label={t('plan.graph.close')}
          onClick={onClose}
        >
          <X size={14} />
        </button>
      </div>
      {node.object && <div className="plan-object mono">{node.object}</div>}
      <dl>
        {figures.map(
          ([name, value]) =>
            value && (
              <div key={name}>
                <dt>{name}</dt>
                <dd className="mono">{value}</dd>
              </div>
            ),
        )}
      </dl>
      {node.warnings?.map((w) => {
        const Icon = WARNING_ICONS[w.kind];
        return (
          <div key={w.kind} className={`plan-issue ${w.kind}`}>
            <Icon size={14} />
            <span>{advice(t, node, w.kind, w.value)}</span>
          </div>
        );
      })}
      {!!node.details?.length && (
        <pre className="plan-node-conditions">{node.details.join('\n')}</pre>
      )}
    </motion.aside>
  );
}

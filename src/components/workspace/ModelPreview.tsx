import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { KeyRound, Link2, Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  autoLayout,
  bounds,
  HEADER_HEIGHT,
  MAX_ROWS,
  NODE_WIDTH,
  relationPath,
  ROW_HEIGHT,
  shownHeight,
} from '@bestiaire/diagram';
import { useT } from '../../i18n';
import type { AppliedModel } from '../../lib/modeler/apply';
import { preview, type PreviewNode } from '../../lib/modeler/preview';
import { ObjectIcon } from '../objectIcons';

const MARGIN = 24;
/** Au-delà, l'aperçu s'ouvre sur les tables changées seulement. */
const MANY_TABLES = 25;

/**
 * Aperçu du modèle obtenu : tables et relations, ce qui est nouveau, changé ou supprimé mis en
 * avant. `focus` : table à montrer (changement sur lequel on vient de cliquer).
 */
export function ModelPreview({
  model,
  focus,
}: {
  model: AppliedModel;
  focus: { table: string; n: number } | null;
}) {
  const t = useT();
  const still = useReducedMotion();
  const markers = useId();
  const box = useRef<HTMLDivElement>(null);
  const [choice, setChoice] = useState<boolean | null>(null);
  // `null` : ajusté à la fenêtre, à chaque changement du modèle comme de la taille.
  const [zoom, setZoom] = useState<number | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const changedOnly = choice ?? model.tables.length > MANY_TABLES;

  // Astuce React : la disposition se calcule pendant le rendu, à partir du modèle ; `useMemo`
  // évite de la refaire quand seul le zoom change. Pas d'effet, donc pas de rendu en retard.
  const plan = useMemo(() => {
    const { nodes, edges } = preview(model, changedOnly);
    const placed = autoLayout(
      nodes.map((n) => ({ id: n.id, height: shownHeight(n.columns.length) })),
      edges.map((e) => [e.from, e.to]),
    );
    const area = bounds(
      nodes.map((n) => ({ ...placed[n.id], height: shownHeight(n.columns.length) })),
    );
    return { nodes, edges, placed, area };
  }, [model, changedOnly]);

  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(() =>
      setSize({ width: element.clientWidth, height: element.clientHeight }),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const width = plan.area.width + MARGIN * 2;
  const height = plan.area.height + MARGIN * 2;
  const fitted = size.width
    ? Math.min(1, Math.max(0.35, Math.min(size.width / width, size.height / height)))
    : 1;
  const scale = zoom ?? fitted;

  useEffect(() => {
    if (!focus) return;
    const name = focus.table.toLowerCase();
    const node = [...(box.current?.querySelectorAll<HTMLElement>('[data-names]') ?? [])].find((e) =>
      e.dataset.names!.split('\n').includes(name),
    );
    node?.scrollIntoView({
      block: 'nearest',
      inline: 'nearest',
      behavior: still ? 'auto' : 'smooth',
    });
  }, [focus, still]);

  const focused = focus?.table.toLowerCase();
  return (
    <div className="modeler-preview">
      <div className="modeler-preview-bar">
        <label className="check">
          <input
            type="checkbox"
            checked={changedOnly}
            onChange={(e) => setChoice(e.target.checked)}
          />
          {t('modeler.changedOnly')}
        </label>
        <span className="grow" />
        {(['created', 'changed', 'dropped'] as const).map((status) => (
          <span key={status} className={`modeler-legend ${status}`}>
            {t(`modeler.status.${status}`)}
          </span>
        ))}
        <button
          type="button"
          className="icon-btn"
          title={t('modeler.zoomOut')}
          aria-label={t('modeler.zoomOut')}
          onClick={() => setZoom(Math.max(0.35, scale / 1.2))}
        >
          <ZoomOut size={14} />
        </button>
        <button
          type="button"
          className="icon-btn"
          title={t('modeler.zoomIn')}
          aria-label={t('modeler.zoomIn')}
          onClick={() => setZoom(Math.min(1.6, scale * 1.2))}
        >
          <ZoomIn size={14} />
        </button>
        <button
          type="button"
          className="icon-btn"
          title={t('modeler.fit')}
          aria-label={t('modeler.fit')}
          disabled={zoom === null}
          onClick={() => setZoom(null)}
        >
          <Maximize2 size={14} />
        </button>
      </div>
      <div className="modeler-canvas" ref={box}>
        {plan.nodes.length === 0 ? (
          <p className="modeler-canvas-empty faint">
            {t(model.tables.length ? 'modeler.previewUnchanged' : 'modeler.previewEmpty')}
          </p>
        ) : (
          <div style={{ width: width * scale, height: height * scale }}>
            <div
              className="modeler-world"
              style={{
                width,
                height,
                transform: `scale(${scale}) translate(${MARGIN}px, ${MARGIN}px)`,
              }}
            >
              <svg className="diagram-edges" width="1" height="1" aria-hidden>
                <defs>
                  <marker
                    id={`many-${markers}`}
                    viewBox="-12 -7 13 14"
                    markerWidth="13"
                    markerHeight="14"
                    markerUnits="userSpaceOnUse"
                    orient="auto-start-reverse"
                  >
                    <path
                      className="diagram-marker"
                      d="M -11 0 L 0 -6 M -11 0 L 0 0 M -11 0 L 0 6"
                    />
                  </marker>
                </defs>
                {plan.edges.map((e) => (
                  <motion.path
                    key={e.id}
                    className={`diagram-edge modeler-edge ${e.status}`}
                    markerStart={`url(#many-${markers})`}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    d={relationPath(plan.placed[e.from], e.fromRow, plan.placed[e.to], e.toRow)}
                  />
                ))}
              </svg>
              <AnimatePresence initial={false}>
                {plan.nodes.map((node) => (
                  <motion.div
                    key={node.id}
                    className={`diagram-node modeler-node ${node.status}${
                      focused && names(node).includes(focused) ? ' selected' : ''
                    }`}
                    data-names={names(node).join('\n')}
                    title={node.comment || undefined}
                    initial={{ opacity: 0, scale: 0.94, ...plan.placed[node.id] }}
                    animate={{ opacity: 1, scale: 1, ...plan.placed[node.id] }}
                    exit={{ opacity: 0, scale: 0.94 }}
                    transition={still ? { duration: 0 } : { duration: 0.25 }}
                    style={{ width: NODE_WIDTH, height: shownHeight(node.columns.length) }}
                  >
                    <div className="diagram-node-header" style={{ height: HEADER_HEIGHT }}>
                      <ObjectIcon kind="table" size={14} />
                      <span className="ellipsis" title={node.name}>
                        {node.name}
                      </span>
                      {node.status !== 'same' && (
                        <span
                          className={`modeler-legend ${node.status}`}
                          title={node.was && t('modeler.was', { name: node.was })}
                        >
                          {t(`modeler.status.${node.status}`)}
                        </span>
                      )}
                    </div>
                    {node.columns.slice(0, MAX_ROWS).map((c) => (
                      <div
                        key={`${c.status === 'dropped' ? '-' : ''}${c.name}`}
                        className={`diagram-node-row ${c.status}${c.primaryKey ? ' pk' : ''}`}
                        style={{ height: ROW_HEIGHT }}
                        title={c.was && t('modeler.was', { name: c.was })}
                      >
                        <span className="diagram-key">
                          {c.primaryKey ? (
                            <KeyRound size={11} />
                          ) : (
                            c.foreignKey && <Link2 size={11} className="fk" />
                          )}
                        </span>
                        <span className="ellipsis">{c.name}</span>
                        <span className="diagram-type faint ellipsis">
                          {c.type}
                          {!c.required && '?'}
                        </span>
                      </div>
                    ))}
                    {node.columns.length > MAX_ROWS && (
                      <div className="diagram-node-row faint" style={{ height: ROW_HEIGHT }}>
                        <span />+{' '}
                        {t('modeler.detail.columns', { count: node.columns.length - MAX_ROWS })}
                      </div>
                    )}
                  </motion.div>
                ))}
              </AnimatePresence>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** Noms sous lesquels un changement peut citer la table : avant et après renommage. */
const names = (node: PreviewNode) =>
  [node.name, node.was, node.id].filter((n): n is string => !!n).map((n) => n.toLowerCase());

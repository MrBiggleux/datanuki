import { AnimatePresence, motion } from 'motion/react';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useT } from '../../i18n';
import { NODE_HEIGHT, NODE_WIDTH, dependencyLayout, edgePath } from '../../lib/dependencies';
import type { DbObject, Dependencies, ObjectDependency, Provider } from '../../lib/types';
import type { Found } from '../../hooks/useDependencies';
import { ObjectIcon } from '../objectIcons';
import { Spinner } from '../ui';
import { TriangleAlert } from 'lucide-react';

// Mini-diagramme et listes des dépendances d'un objet : communs à la feuille des dépendances
// (`workspace/DependenciesSheet.tsx`) et à la fenêtre de suppression (`DependenciesDialog`).

/** Bases dont les dépendances sont relevées par le texte du code (pas de catalogue). */
const TEXTUAL: Provider[] = ['sqlite', 'duckdb', 'mysql', 'mariadb'];

/**
 * Dépendances de l'objet affiché : erreur, lecture en cours, ou mini-diagramme centré sur lui
 * (à gauche ce qu'il emploie, à droite ce qui l'emploie ; un clic recentre) et listes complètes,
 * chaque sens dès qu'il arrive.
 */
export function DependencyOverview({
  provider,
  center,
  result,
  label,
  onPick,
  split = false,
}: {
  provider: Provider;
  center: DbObject;
  result: Found | undefined;
  label: (o: { schema: string; name: string }) => string;
  onPick: (dep: ObjectDependency) => void;
  /**
   * Feuille des dépendances : diagramme et listes séparés par une poignée (hauteur du
   * diagramme gardée), les listes prenant toute la hauteur restante.
   */
  split?: boolean;
}) {
  const t = useT();
  // Ce qui est arrivé, l'autre sens vide en attendant.
  const deps: Dependencies | null =
    result?.uses || result?.usedBy
      ? { uses: result.uses ?? [], usedBy: result.usedBy ?? [] }
      : null;
  if (result?.error && !deps)
    return (
      <div className="designer-warning">
        <TriangleAlert size={14} /> {t('dependencies.failed')} {result.error}
      </div>
    );
  if (!deps)
    return (
      <div className="dependencies-empty">
        <Spinner size={14} /> {t('dependencies.loading')}
      </div>
    );
  const graph = (
    <DependencyGraph
      key={`${center.kind}|${center.schema}|${center.name}`}
      center={center}
      deps={deps}
      label={label}
      onPick={onPick}
    />
  );
  return (
    <>
      {split ? <SplitGraph>{graph}</SplitGraph> : graph}
      <div className={`dependencies-lists${split ? ' fill' : ''}`}>
        <DependencyList
          title={t('dependencies.uses')}
          hint={t('dependencies.usesHint', { name: center.name })}
          list={deps.uses}
          loading={!result?.uses && !result?.error}
          label={label}
          onPick={onPick}
        />
        <DependencyList
          title={t('dependencies.usedBy')}
          hint={t('dependencies.usedByHint', { name: center.name })}
          list={deps.usedBy}
          loading={!result?.usedBy && !result?.error}
          label={label}
          onPick={onPick}
        />
      </div>
      {TEXTUAL.includes(provider) && (
        <p className="faint dependencies-note">{t('dependencies.textual')}</p>
      )}
    </>
  );
}

/** Hauteur du diagramme de la feuille, gardée pour ce poste. */
const GRAPH_KEY = 'datanuki.dependencies.graphHeight';
const GRAPH_DEFAULT = 320;
const GRAPH_MIN = 120;

const storedHeight = () => {
  try {
    const value = Number(localStorage.getItem(GRAPH_KEY));
    return value >= GRAPH_MIN ? value : GRAPH_DEFAULT;
  } catch {
    return GRAPH_DEFAULT;
  }
};

/**
 * Diagramme à la hauteur réglable : poignée glissée (souris ou tactile), flèches du clavier,
 * double-clic pour revenir à la hauteur d'origine.
 */
function SplitGraph({ children }: { children: ReactNode }) {
  const t = useT();
  const [height, setHeight] = useState(storedHeight);
  // Astuce React : une ref garde le glissement en cours sans redessiner à chaque pixel.
  const drag = useRef<{ start: number; height: number } | null>(null);
  const apply = (value: number) => {
    const next = Math.max(GRAPH_MIN, Math.round(value));
    setHeight(next);
    try {
      localStorage.setItem(GRAPH_KEY, String(next));
    } catch {
      // Stockage indisponible : la hauteur vaut pour cette fois.
    }
  };
  return (
    <>
      <div className="dep-split-graph" style={{ height }}>
        {children}
      </div>
      <div
        className="splitter horizontal dep-splitter"
        role="separator"
        aria-orientation="horizontal"
        aria-valuenow={height}
        tabIndex={0}
        title={t('app.resize')}
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { start: e.clientY, height };
          document.body.classList.add('resizing-y');
        }}
        onPointerMove={(e) => {
          if (drag.current) apply(drag.current.height + e.clientY - drag.current.start);
        }}
        onPointerUp={(e) => {
          drag.current = null;
          e.currentTarget.releasePointerCapture(e.pointerId);
          document.body.classList.remove('resizing-y');
        }}
        onDoubleClick={() => apply(GRAPH_DEFAULT)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            apply(height + (e.key === 'ArrowUp' ? -20 : 20));
          }
        }}
      />
    </>
  );
}

/** Mini-diagramme : nœuds en HTML (icônes, ellipse, focus) au-dessus des courbes en SVG. */
export function DependencyGraph({
  center,
  deps,
  label,
  onPick,
}: {
  center: DbObject;
  deps: Dependencies;
  label: (o: { schema: string; name: string }) => string;
  onPick: (dep: ObjectDependency) => void;
}) {
  const t = useT();
  const layout = useMemo(() => dependencyLayout(deps), [deps]);
  const [, ...sides] = layout.nodes;
  const centerNode = layout.nodes[0];
  return (
    <div className="dep-graph-scroll">
      <div className="dep-graph" style={{ width: layout.width, height: layout.height + 24 }}>
        <svg width={layout.width} height={layout.height + 24} aria-hidden>
          <defs>
            <marker
              id="dep-arrow"
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="7"
              markerHeight="7"
              orient="auto-start-reverse"
            >
              <path d="M 0 0 L 10 5 L 0 10 z" className="dep-arrow" />
            </marker>
          </defs>
          <g transform="translate(0 12)">
            {sides.map((node, i) => (
              <motion.path
                key={`${node.side}-${i}`}
                d={edgePath(layout, node)}
                className={`dep-edge via-${node.dep!.via}`}
                markerEnd="url(#dep-arrow)"
                initial={{ pathLength: 0, opacity: 0 }}
                animate={{ pathLength: 1, opacity: 1 }}
                transition={{ duration: 0.35, delay: 0.05 + i * 0.02 }}
              />
            ))}
          </g>
        </svg>
        <div
          className="dep-node center"
          style={{
            left: centerNode.x,
            top: centerNode.y + 12,
            width: NODE_WIDTH,
            height: NODE_HEIGHT,
          }}
          title={label(center)}
        >
          <ObjectIcon kind={center.kind} size={14} />
          <span className="ellipsis">{center.name}</span>
        </div>
        <AnimatePresence>
          {sides.map((node, i) => {
            const dep = node.dep!;
            return (
              <motion.button
                key={`${node.side}-${dep.kind}-${dep.schema}-${dep.name}`}
                type="button"
                className={`dep-node via-${dep.via}`}
                style={{ left: node.x, top: node.y + 12, width: NODE_WIDTH, height: NODE_HEIGHT }}
                title={`${label(dep)} · ${t(`dependencies.via.${dep.via}`)}${dep.detail ? ` (${dep.detail})` : ''}\n${t('dependencies.recenter')}`}
                onClick={() => onPick(dep)}
                initial={{ opacity: 0, x: node.side === 'uses' ? 12 : -12 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.2, delay: i * 0.02 }}
              >
                <ObjectIcon kind={dep.kind} size={14} />
                <span className="ellipsis">{label(dep)}</span>
              </motion.button>
            );
          })}
        </AnimatePresence>
        {deps.uses.length === 0 && (
          <span className="dep-side-empty faint" style={{ left: 0, width: NODE_WIDTH }}>
            {t('dependencies.none')}
          </span>
        )}
        {deps.usedBy.length === 0 && (
          <span
            className="dep-side-empty faint"
            style={{ left: layout.width - NODE_WIDTH, width: NODE_WIDTH }}
          >
            {t('dependencies.none')}
          </span>
        )}
      </div>
      {(layout.hidden.uses > 0 || layout.hidden.usedBy > 0) && (
        <p className="faint dependencies-note">
          {t('dependencies.more', { count: layout.hidden.uses + layout.hidden.usedBy })}
        </p>
      )}
      <div className="dep-legend">
        {[...new Set([...deps.uses, ...deps.usedBy].map((d) => d.via))].map((via) => (
          <span key={via} className={`dep-legend-item via-${via}`}>
            <i aria-hidden /> {t(`dependencies.via.${via}`)}
          </span>
        ))}
      </div>
    </div>
  );
}

export function DependencyList({
  title,
  hint,
  list,
  loading,
  label,
  onPick,
}: {
  title: string;
  hint: string;
  list: ObjectDependency[];
  /** Ce sens n'est pas encore arrivé. */
  loading?: boolean;
  label: (o: { schema: string; name: string }) => string;
  onPick: (dep: ObjectDependency) => void;
}) {
  const t = useT();
  return (
    <section className="dependencies-list">
      <div className="designer-section-title" title={hint}>
        {title} {loading ? <Spinner size={11} /> : <span className="faint">({list.length})</span>}
      </div>
      {loading ? (
        <p className="faint">{t('dependencies.loading')}</p>
      ) : list.length === 0 ? (
        <p className="faint">{t('dependencies.none')}</p>
      ) : (
        <ul>
          {list.map((dep) => (
            <li key={`${dep.kind}-${dep.schema}-${dep.name}-${dep.detail ?? ''}`}>
              <button type="button" onClick={() => onPick(dep)} title={t('dependencies.recenter')}>
                <ObjectIcon kind={dep.kind} size={14} />
                <span className="mono ellipsis">{label(dep)}</span>
                {dep.parent && dep.kind === 'trigger' && (
                  <span className="faint ellipsis">{dep.parent}</span>
                )}
                <span className="grow" />
                <span className={`dep-via via-${dep.via}`}>
                  {t(`dependencies.via.${dep.via}`)}
                  {dep.via === 'foreign-key' && dep.detail ? ` · ${dep.detail}` : ''}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

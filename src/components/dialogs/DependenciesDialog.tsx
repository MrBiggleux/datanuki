import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, FileCode2, Network, Trash2, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { openSource } from '../../lib/actions';
import { backend } from '../../lib/backend';
import { canDropForeignKey } from '../../lib/ddl/drop';
import { refreshSchema, runScript } from '../../lib/ddlActions';
import {
  NODE_HEIGHT,
  NODE_WIDTH,
  brokenBy,
  dependencyLayout,
  dependencyObject,
  dropScript,
  edgePath,
} from '../../lib/dependencies';
import { PROVIDER_DIALECTS } from '../../lib/sql/dialect';
import type {
  DbObject,
  Dependencies,
  DependencyDirection,
  ObjectDependency,
  Provider,
} from '../../lib/types';
import { useSessions } from '../../store/sessions';
import { errorText, notify } from '../../store/toasts';
import { SqlPreview } from '../designer/SqlPreview';
import { ObjectIcon } from '../objectIcons';
import { Modal, Spinner } from '../ui';

/** Bases dont les dépendances sont relevées par le texte du code (pas de catalogue). */
const TEXTUAL: Provider[] = ['sqlite', 'duckdb', 'mysql', 'mariadb'];

/** Dépendances d'un objet lues jusqu'ici : chaque sens dès qu'il arrive, ou l'erreur. */
interface Found {
  uses?: ObjectDependency[];
  usedBy?: ObjectDependency[];
  error?: string;
}

const DIRECTIONS: DependencyDirection[] = ['uses', 'used-by'];

/** Les deux sens lus : de quoi dessiner la suppression. */
const complete = (f: Found | undefined): Dependencies | null =>
  f?.uses && f.usedBy ? { uses: f.uses, usedBy: f.usedBy } : null;

const keyOf = (o: DbObject) =>
  [o.kind, o.schema, o.name, o.parent ?? '', o.detail ?? ''].join('\u0001');

/**
 * Dépendances d'un objet : mini-diagramme centré sur lui (à gauche ce qu'il emploie, à droite
 * ce qui l'emploie ; un clic recentre sur un autre objet), listes complètes, et suppression
 * avec ce qu'elle touche (clés supprimées d'abord, objets invalidés) et son script.
 */
export function DependenciesDialog({
  tabId,
  provider,
  object,
  drop: dropAtOpen = false,
  onClose,
}: {
  tabId: string;
  provider: Provider;
  object: DbObject;
  /** Ouverte pour supprimer l'objet (menu « Supprimer… »). */
  drop?: boolean;
  onClose: () => void;
}) {
  const t = useT();
  const [trail, setTrail] = useState<DbObject[]>([object]);
  const current = trail[trail.length - 1];
  const [found, setFound] = useState<Map<string, Found>>(() => new Map());
  // Lectures déjà lancées (objet et sens) : revenir sur un objet ne relit rien.
  const requested = useRef(new Set<string>());
  const [dropTarget, setDropTarget] = useState<DbObject | null>(dropAtOpen ? object : null);
  const [cascade, setCascade] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Dépendances de l'objet affiché (et de celui à supprimer), lues une fois chacune : « Emploie »
  // et « Employé par » en même temps, chacun sur une connexion de lecture, affichés dès qu'ils
  // arrivent (le second, qui parcourt tout le schéma, est souvent le plus lent).
  // Astuce React : l'état n'est écrit qu'à l'arrivée des réponses, jamais dans le corps de
  // l'effet ; ce qui a déjà été demandé est noté dans une référence, pas dans l'état.
  const wanted = useMemo(
    () => [current, ...(dropTarget ? [dropTarget] : [])],
    [current, dropTarget],
  );
  useEffect(() => {
    const sessionId = useSessions.getState().byTab[tabId]?.info?.sessionId;
    if (!sessionId) return;
    for (const target of wanted)
      for (const direction of DIRECTIONS) {
        const key = keyOf(target);
        if (requested.current.has(`${key}|${direction}`)) continue;
        requested.current.add(`${key}|${direction}`);
        void backend
          .dependenciesPart(sessionId, target, direction)
          .then((deps): Found =>
            direction === 'uses' ? { uses: deps.uses } : { usedBy: deps.usedBy },
          )
          .catch((e: unknown): Found => ({ error: errorText(e) }))
          .then((value) => setFound((m) => new Map(m).set(key, { ...m.get(key), ...value })));
      }
  }, [tabId, wanted]);

  const result = found.get(keyOf(current));
  // Ce qui est arrivé, l'autre sens vide en attendant.
  const deps: Dependencies | null =
    result?.uses || result?.usedBy
      ? { uses: result.uses ?? [], usedBy: result.usedBy ?? [] }
      : null;
  const dropResult = dropTarget ? found.get(keyOf(dropTarget)) : undefined;
  const dropDeps = complete(dropResult);

  const recenter = (dep: ObjectDependency) => setTrail((list) => [...list, dependencyObject(dep)]);
  const back = () => setTrail((list) => list.slice(0, -1));

  const statements = useMemo(
    () => (dropTarget && dropDeps ? dropScript(provider, dropTarget, dropDeps, cascade) : []),
    [provider, dropTarget, dropDeps, cascade],
  );

  const run = async () => {
    if (!dropTarget || !statements.length) return;
    setRunning(true);
    setError(null);
    const failed = await runScript(tabId, statements);
    setRunning(false);
    if (failed) {
      setError(errorText(failed.error));
      return;
    }
    notify.success(t('dependencies.dropped', { name: dropTarget.name }));
    const kinds = new Set([dropTarget.kind, ...(cascade ? (['view', 'function'] as const) : [])]);
    refreshSchema(tabId, dropTarget.schema, [...kinds]);
    onClose();
  };

  const name = (o: { schema: string; name: string }) =>
    o.schema === object.schema ? o.name : `${o.schema}.${o.name}`;

  return (
    <Modal
      open
      onClose={onClose}
      title={
        dropTarget
          ? t('dependencies.dropTitle', { name: dropTarget.name })
          : t('dependencies.title', { name: object.name })
      }
      icon={dropTarget ? <Trash2 size={18} /> : <Network size={18} />}
      width={800}
      className="dependencies-dialog"
      footer={
        <>
          {!dropTarget && (
            <button
              type="button"
              className="btn danger-outline"
              onClick={() => setDropTarget(current)}
            >
              <Trash2 size={14} /> {t('dependencies.dropFor', { name: current.name })}
            </button>
          )}
          <span className="grow" />
          <button
            type="button"
            className="btn"
            onClick={() => (dropTarget && !dropAtOpen ? setDropTarget(null) : onClose())}
          >
            {t(dropTarget ? 'common.cancel' : 'common.close')}
          </button>
          {dropTarget && (
            <button
              type="button"
              className="btn danger"
              disabled={running || !statements.length}
              onClick={() => void run()}
            >
              {running ? <Spinner size={12} /> : <Trash2 size={14} />} {t('dependencies.dropRun')}
            </button>
          )}
        </>
      }
    >
      <div className="dependencies-head">
        {trail.length > 1 && (
          <button
            type="button"
            className="btn small"
            onClick={back}
            title={t('dependencies.back', { name: trail[trail.length - 2].name })}
          >
            <ArrowLeft size={14} /> {trail[trail.length - 2].name}
          </button>
        )}
        <ObjectIcon kind={current.kind} />
        <strong className="mono ellipsis">{name(current)}</strong>
        <span className="faint">{t(`common.objects.${current.kind}`)}</span>
        <span className="grow" />
        {current.kind !== 'column' && (
          <button
            type="button"
            className="btn small"
            onClick={() => {
              void openSource(tabId, current);
              onClose();
            }}
          >
            <FileCode2 size={14} /> {t('dependencies.open')}
          </button>
        )}
      </div>

      {result?.error && !deps ? (
        <div className="designer-warning">
          <TriangleAlert size={14} /> {t('dependencies.failed')} {result.error}
        </div>
      ) : !deps ? (
        <div className="dependencies-empty">
          <Spinner size={14} /> {t('dependencies.loading')}
        </div>
      ) : (
        deps && (
          <>
            <DependencyGraph
              key={keyOf(current)}
              center={current}
              deps={deps}
              label={name}
              onPick={recenter}
            />
            <div className="dependencies-lists">
              <DependencyList
                title={t('dependencies.uses')}
                hint={t('dependencies.usesHint', { name: current.name })}
                list={deps.uses}
                loading={!result?.uses && !result?.error}
                label={name}
                onPick={recenter}
              />
              <DependencyList
                title={t('dependencies.usedBy')}
                hint={t('dependencies.usedByHint', { name: current.name })}
                list={deps.usedBy}
                loading={!result?.usedBy && !result?.error}
                label={name}
                onPick={recenter}
              />
            </div>
            {TEXTUAL.includes(provider) && (
              <p className="faint dependencies-note">{t('dependencies.textual')}</p>
            )}
          </>
        )
      )}

      {dropTarget && (
        <DropSummary
          provider={provider}
          target={dropTarget}
          deps={dropDeps}
          statements={statements}
          cascade={cascade}
          onCascade={setCascade}
          label={name}
          error={dropResult?.error ?? error}
        />
      )}
    </Modal>
  );
}

/** Mini-diagramme : nœuds en HTML (icônes, ellipse, focus) au-dessus des courbes en SVG. */
function DependencyGraph({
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

function DependencyList({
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

/** Ce que la suppression touche, puis son script. */
function DropSummary({
  provider,
  target,
  deps,
  statements,
  cascade,
  onCascade,
  label,
  error,
}: {
  provider: Provider;
  target: DbObject;
  deps: Dependencies | null;
  statements: string[];
  cascade: boolean;
  onCascade: (on: boolean) => void;
  label: (o: { schema: string; name: string }) => string;
  error: string | null;
}) {
  const t = useT();
  if (!deps)
    return error ? (
      <div className="designer-warning">
        <TriangleAlert size={14} /> {error}
      </div>
    ) : (
      <div className="dependencies-empty">
        <Spinner size={14} />
      </div>
    );
  const keys = deps.usedBy.filter((d) => d.via === 'foreign-key').length;
  const triggers = deps.usedBy.filter((d) => d.via === 'trigger').length;
  const broken = brokenBy(deps);
  const warnings = [
    target.kind === 'table' &&
      keys > 0 &&
      !cascade &&
      canDropForeignKey(provider) &&
      t('dependencies.dropKeys', { count: keys }),
    target.kind === 'table' && triggers > 0 && t('dependencies.dropTriggers', { count: triggers }),
    broken.length > 0 &&
      t(cascade ? 'dependencies.dropCascade' : 'dependencies.dropBroken', {
        count: broken.length,
        name: target.name,
        names: broken.map(label).join(', '),
      }),
  ].filter((w): w is string => !!w);
  return (
    <div className="dependencies-drop">
      {warnings.length === 0 && (
        <p className="faint">{t('dependencies.dropClean', { name: target.name })}</p>
      )}
      {provider === 'postgres' && deps.usedBy.length > 0 && (
        <label className="check danger-text">
          <input type="checkbox" checked={cascade} onChange={(e) => onCascade(e.target.checked)} />
          {t('dependencies.cascade')}
        </label>
      )}
      <SqlPreview
        id={`drop-${target.kind}-${target.name}`}
        dialect={PROVIDER_DIALECTS[provider]}
        statements={statements}
        warnings={warnings}
      />
      {error && (
        <div className="designer-warning">
          <TriangleAlert size={14} /> {t('dependencies.dropFailed')} : {error}
        </div>
      )}
    </div>
  );
}

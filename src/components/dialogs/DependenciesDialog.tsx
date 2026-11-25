import { ArrowLeft, FileCode2, Network, Trash2, TriangleAlert } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { openSource } from '../../lib/actions';
import { canDropForeignKey } from '../../lib/ddl/drop';
import { refreshSchema, runScript } from '../../lib/ddlActions';
import { brokenBy, dependencyObject, dropScript } from '../../lib/dependencies';
import { PROVIDER_DIALECTS } from '../../lib/sql/dialect';
import type { DbObject, Dependencies, ObjectDependency, Provider } from '../../lib/types';
import { completeDependencies, dependencyKey, useDependencies } from '../../hooks/useDependencies';
import { errorText, notify } from '../../store/toasts';
import { DependencyOverview } from '../dependencies/DependencyViews';
import { SqlPreview } from '../designer/SqlPreview';
import { ObjectIcon } from '../objectIcons';
import { Modal, Spinner } from '../ui';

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
  const [dropTarget, setDropTarget] = useState<DbObject | null>(dropAtOpen ? object : null);
  const [cascade, setCascade] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const wanted = useMemo(
    () => [current, ...(dropTarget ? [dropTarget] : [])],
    [current, dropTarget],
  );
  const { found } = useDependencies(tabId, wanted);

  const result = found.get(dependencyKey(current));
  const dropResult = dropTarget ? found.get(dependencyKey(dropTarget)) : undefined;
  const dropDeps = completeDependencies(dropResult);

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

      <DependencyOverview
        provider={provider}
        center={current}
        result={result}
        label={name}
        onPick={recenter}
      />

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
    <div className="dependencies-drop modal-grow-path">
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

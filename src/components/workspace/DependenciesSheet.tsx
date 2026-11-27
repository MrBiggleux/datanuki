import { ArrowLeft, FileCode2, RefreshCw, Trash2, Waypoints } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { openSource } from '../../lib/actions';
import { dependencyObject } from '../../lib/dependencies';
import type { DbObject, ObjectDependency, Provider } from '../../lib/types';
import { dependencyKey, useDependencies } from '../../hooks/useDependencies';
import { useUi } from '../../store/ui';
import { DependencyOverview } from '../dependencies/DependencyViews';
import { ObjectIcon } from '../objectIcons';

/**
 * Dépendances d'un objet dans une feuille de l'onglet (menu « Dépendances… » de l'arborescence),
 * comme le concepteur d'une table : mini-diagramme et listes, un clic recentre sur un autre
 * objet (« Revenir » reprend le précédent). La suppression reste une fenêtre de confirmation
 * (`DependenciesDialog`), ouverte depuis la feuille.
 */
export function DependenciesSheet({
  tabId,
  provider,
  object,
}: {
  tabId: string;
  provider: Provider;
  object: DbObject;
}) {
  const t = useT();
  const [trail, setTrail] = useState<DbObject[]>([object]);
  const current = trail[trail.length - 1];
  // Astuce React : un tableau stable (`useMemo`) ; recréé à chaque rendu, il relancerait
  // l'effet de lecture du hook à chaque fois.
  const wanted = useMemo(() => [current], [current]);
  const { found, reload } = useDependencies(tabId, wanted);
  const result = found.get(dependencyKey(current));

  const recenter = (dep: ObjectDependency) => setTrail((list) => [...list, dependencyObject(dep)]);
  const back = () => setTrail((list) => list.slice(0, -1));
  const name = (o: { schema: string; name: string }) =>
    o.schema === object.schema ? o.name : `${o.schema}.${o.name}`;

  return (
    <div className="designer-sheet dependencies-sheet">
      <div className="designer-sheet-title">
        <Waypoints size={16} />
        <span className="ellipsis">{t('dependencies.title', { name: name(current) })}</span>
      </div>
      <div className="designer-sheet-body">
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
          <button
            type="button"
            className="icon-btn"
            onClick={reload}
            title={t('common.refresh')}
            aria-label={t('common.refresh')}
          >
            <RefreshCw size={14} />
          </button>
          {current.kind !== 'column' && (
            <button
              type="button"
              className="btn small"
              onClick={() => void openSource(tabId, current)}
            >
              <FileCode2 size={14} /> {t('dependencies.open')}
            </button>
          )}
          <button
            type="button"
            className="btn small danger-outline"
            onClick={() =>
              useUi.getState().open({ kind: 'dependencies', tabId, object: current, drop: true })
            }
          >
            <Trash2 size={14} /> {t('dependencies.dropFor', { name: current.name })}
          </button>
        </div>
        <DependencyOverview
          provider={provider}
          center={current}
          result={result}
          label={name}
          onPick={recenter}
          split
        />
      </div>
    </div>
  );
}

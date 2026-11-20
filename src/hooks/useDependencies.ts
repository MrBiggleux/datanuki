import { useEffect, useRef, useState } from 'react';
import { backend } from '../lib/backend';
import type { DbObject, Dependencies, DependencyDirection, ObjectDependency } from '../lib/types';
import { useSessions } from '../store/sessions';
import { errorText } from '../store/toasts';

/** Dépendances d'un objet lues jusqu'ici : chaque sens dès qu'il arrive, ou l'erreur. */
export interface Found {
  uses?: ObjectDependency[];
  usedBy?: ObjectDependency[];
  error?: string;
}

const DIRECTIONS: DependencyDirection[] = ['uses', 'used-by'];

/** Les deux sens lus : de quoi dessiner la suppression. */
export const completeDependencies = (f: Found | undefined): Dependencies | null =>
  f?.uses && f.usedBy ? { uses: f.uses, usedBy: f.usedBy } : null;

/** Clé d'un objet (sorte, schéma, nom, table d'un déclencheur ou d'un index, détail). */
export const dependencyKey = (o: DbObject) =>
  [o.kind, o.schema, o.name, o.parent ?? '', o.detail ?? ''].join('\u0001');

/**
 * Dépendances des objets voulus, lues une fois chacune : « Emploie » et « Employé par » en même
 * temps, chacun sur une connexion de lecture, rendus dès qu'ils arrivent (le second, qui
 * parcourt tout le schéma, est souvent le plus lent). Attend la session de l'onglet (feuille
 * rouverte au démarrage, avant la connexion) ; `reload` relit tout (après une modification).
 *
 * Astuce React : l'état n'est écrit qu'à l'arrivée des réponses, jamais dans le corps de
 * l'effet ; ce qui a déjà été demandé est noté dans une référence, pas dans l'état.
 */
export function useDependencies(tabId: string, wanted: DbObject[]) {
  const sessionId = useSessions((s) => s.byTab[tabId]?.info?.sessionId);
  const [found, setFound] = useState<Map<string, Found>>(() => new Map());
  const requested = useRef(new Set<string>());
  // Relecture demandée : change la dépendance de l'effet, qui reprend tout.
  const [generation, setGeneration] = useState(0);

  useEffect(() => {
    if (!sessionId) return;
    for (const target of wanted)
      for (const direction of DIRECTIONS) {
        const key = dependencyKey(target);
        const asked = `${generation}|${key}|${direction}`;
        if (requested.current.has(asked)) continue;
        requested.current.add(asked);
        void backend
          .dependenciesPart(sessionId, target, direction)
          .then((deps): Found =>
            direction === 'uses' ? { uses: deps.uses } : { usedBy: deps.usedBy },
          )
          .catch((e: unknown): Found => ({ error: errorText(e) }))
          .then((value) => setFound((m) => new Map(m).set(key, { ...m.get(key), ...value })));
      }
  }, [sessionId, wanted, generation]);

  const reload = () => {
    setFound(new Map());
    setGeneration((g) => g + 1);
  };
  return { found, reload };
}

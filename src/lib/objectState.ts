// État des objets de l'arborescence (désactivé, invalide, en erreur…) : ce que chaque base
// sait dire, et filtre de l'arborescence par état. Lu avec les objets par le moteur
// (`DbObject.invalid` et `states`), il n'est jamais déduit ici.

import type { DbObject, ObjectState, Provider } from './types';

/** État affiché : ceux du moteur, plus « invalide » (à recompiler, sans erreur connue). */
export type ObjectStatus = ObjectState | 'invalid';

/** Choix du filtre : un état, ou les objets qui n'en ont aucun (actifs et valides). */
export type StatusChoice = ObjectStatus | 'normal';

/** Choix proposés par base, du plus au moins grave ; vide : la base n'a pas ces états. */
export const STATUS_CHOICES: Record<Provider, StatusChoice[]> = {
  oracle: [
    'error',
    'invalid',
    'failed',
    'unusable',
    'disabled',
    'not-validated',
    'stale',
    'running',
    'normal',
  ],
  postgres: ['invalid', 'unusable', 'disabled', 'not-validated', 'normal'],
  'sql-server': ['disabled', 'not-validated', 'normal'],
  mysql: ['disabled', 'normal'],
  mariadb: ['disabled', 'normal'],
  sqlite: [],
  duckdb: [],
  salesforce: [],
};

type Stateful = Pick<DbObject, 'invalid' | 'states'>;

/** États d'un objet ; un objet en erreur est aussi invalide : l'erreur suffit à le dire. */
export function statusesOf(object: Stateful): ObjectStatus[] {
  const states = object.states ?? [];
  return object.invalid && !states.includes('error') ? ['invalid', ...states] : states;
}

/** L'objet a-t-il un des états choisis ? Sans choix, tous passent. */
export function matchesStatus(object: Stateful, choices: readonly StatusChoice[]): boolean {
  if (!choices.length) return true;
  const statuses = statusesOf(object);
  return statuses.length ? statuses.some((s) => choices.includes(s)) : choices.includes('normal');
}

/** Objet retenu par les filtres ; `flagged` : ses contraintes, clés et index qui le sont. */
export interface FilteredObject {
  object: DbObject;
  flagged: DbObject[];
}

/**
 * Objets d'une catégorie retenus par le nom et par l'état. `children` : contraintes, clés et
 * index du schéma qui ont un état (`backend.tableStates`) ; une table qui en a un de retenu
 * l'est aussi, elle qui n'a pas d'état propre. Le nom cherché vaut pour la table ou pour lui.
 */
export function filterObjects(
  objects: DbObject[],
  name: string,
  choices: readonly StatusChoice[],
  children: DbObject[] = [],
): FilteredObject[] {
  const text = name.trim().toLowerCase();
  const named = (o: DbObject) => o.name.toLowerCase().includes(text);
  const byTable = new Map<string, DbObject[]>();
  if (choices.length)
    for (const child of children) {
      if (!child.parent || !matchesStatus(child, choices)) continue;
      const list = byTable.get(child.parent);
      if (list) list.push(child);
      else byTable.set(child.parent, [child]);
    }
  return objects.flatMap((object) => {
    const own = named(object);
    const flagged = (byTable.get(object.name) ?? []).filter((child) => own || named(child));
    return flagged.length || (own && matchesStatus(object, choices)) ? [{ object, flagged }] : [];
  });
}

// États simulés des objets de la démonstration (SQLite n'en a pas) : clés étrangères
// désactivées et index inutilisables, changés par les commandes de l'arborescence. Les
// déclencheurs désactivés sont dans `demo.ts`, les objets invalides dans `demoCompile.ts`.

import type { DbObject, ObjectState } from '../types';

const states = new Map<string, Map<string, ObjectState>>();

/** Au départ, la base RH d'Oracle a une clé désactivée et un index à reconstruire. */
function statesFor(connectionId: string) {
  let map = states.get(connectionId);
  if (!map) {
    map = new Map<string, ObjectState>(
      connectionId === 'demo-oracle'
        ? [
            ['fk_job_history_employees', 'disabled'],
            ['emp_name_ix', 'unusable'],
          ]
        : [],
    );
    states.set(connectionId, map);
  }
  return map;
}

const bare = (name: string) =>
  name
    .split('.')
    .pop()!
    .replace(/^["`[]|["`\]]$/g, '')
    .toLowerCase();

/** `ENABLE | DISABLE CONSTRAINT` d'Oracle, `CHECK | NOCHECK CONSTRAINT` de SQL Server. */
const CONSTRAINT =
  /^\s*alter\s+table\s+\S+\s+(?:with\s+check\s+)?(enable|disable|check|nocheck)\s+constraint\s+(\S+?)\s*;?\s*$/i;
const REBUILD =
  /^\s*(?:alter\s+index\s+(\S+)\s+(?:on\s+\S+\s+)?rebuild|reindex\s+index\s+(\S+?))\s*;?\s*$/i;

/** Retient l'effet d'une commande de maintenance (acceptée ensuite sans autre effet). */
export function demoStateChange(connectionId: string, sql: string) {
  const constraint = CONSTRAINT.exec(sql);
  if (constraint) {
    const off = /^(disable|nocheck)$/i.test(constraint[1]);
    if (off) statesFor(connectionId).set(bare(constraint[2]), 'disabled');
    else statesFor(connectionId).delete(bare(constraint[2]));
  }
  const rebuilt = REBUILD.exec(sql);
  if (rebuilt) statesFor(connectionId).delete(bare(rebuilt[1] ?? rebuilt[2]));
}

/** L'objet avec son état, s'il en a un. */
export function withDemoState<T extends DbObject>(connectionId: string, object: T): T {
  const state = statesFor(connectionId).get(object.name.toLowerCase());
  return state ? { ...object, states: [state] } : object;
}

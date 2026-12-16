// Exécution d'un script sur plusieurs bases (`lib/multiRun.ts`) : une session par base,
// ouverte pour l'occasion puis refermée (les onglets ouverts ne sont pas touchés). Script qui
// modifie : en validation manuelle, chaque base dans sa transaction — annulée en simulation
// (on voit les lignes touchées sans rien changer), validée seulement si toutes ses
// instructions ont réussi ; une erreur annule la base et passe à la suivante.

import { backend } from './backend';
import {
  autoCommits,
  resultPreview,
  scriptStatements,
  skipReason,
  type BaseOutcome,
} from './multiRun';
import type { Provider, SavedConnection } from './types';

/** `read` : script sans modification ; `simulate` : transaction annulée ; `apply` : validée. */
export type MultiRunMode = 'read' | 'simulate' | 'apply';

/** Bases traitées en même temps (assez pour aller vite, peu pour ne charger aucun serveur). */
const PARALLEL = 4;
/** Lignes lues par instruction : de quoi faire l'aperçu, le reste n'est pas gardé. */
const PREVIEW_LIMIT = 10;

/** Exécution en cours : `cancel` arrête les bases en cours (annulées) et n'en lance plus. */
export interface MultiRunJob {
  done: Promise<void>;
  cancel: () => void;
}

/**
 * Lance `sql` sur `connections` ; chaque changement d'état d'une base est donné à `update`.
 * Les bases à laisser de côté (lecture seule, mot de passe manquant…) le sont sans connexion.
 * `prepared` : instructions déjà préparées par type de base (`prepareScript` : scripts
 * appelés déroulés, variables remplacées) ; sinon `sql` est découpé pour chaque base.
 */
export function runOnConnections(
  connections: SavedConnection[],
  sql: string,
  mode: MultiRunMode,
  update: (id: string, outcome: BaseOutcome) => void,
  prepared?: Partial<Record<Provider, string[]>>,
): MultiRunJob {
  let cancelled = false;
  const running = new Map<string, string>();
  const queue = [...connections];

  const one = async (connection: SavedConnection) => {
    const writes = mode !== 'read';
    const skip = skipReason(connection, writes);
    if (skip) return update(connection.id, { status: 'skipped', skip });
    const statements =
      prepared?.[connection.provider] ?? scriptStatements(connection.provider, sql).statements;
    // Simulation : un DDL validé d'office (Oracle, MySQL) l'appliquerait pour de bon.
    if (mode === 'simulate' && statements.some((s) => autoCommits(connection.provider, s)))
      return update(connection.id, { status: 'skipped', skip: 'auto-commit' });
    update(connection.id, { status: 'running' });
    const started = performance.now();
    let sessionId: string | null = null;
    let affected: number | null = null;
    let rows: number | null = null;
    let preview: string | null = null;
    let index = 0;
    try {
      sessionId = (await backend.openSession(connection.id)).sessionId;
      running.set(connection.id, sessionId);
      if (cancelled) throw new Error('cancelled');
      if (writes) await backend.setAutoCommit(sessionId, false);
      for (const statement of statements) {
        index++;
        const outcome = await backend.execute(sessionId, statement, PREVIEW_LIMIT);
        if (outcome.resultId) void backend.releaseResult(outcome.resultId).catch(() => undefined);
        if (outcome.affected !== null && outcome.affected >= 0)
          affected = (affected ?? 0) + outcome.affected;
        if (outcome.columns.length) {
          rows = outcome.rowCount;
          preview = resultPreview(outcome);
        }
        if (cancelled) throw new Error('cancelled');
      }
      if (mode === 'apply') await backend.commit(sessionId);
      else if (mode === 'simulate') await backend.rollback(sessionId);
      update(connection.id, {
        status: 'done',
        affected,
        rows,
        preview,
        ms: performance.now() - started,
      });
    } catch (error) {
      // Rien de validé sur cette base : sa transaction est annulée.
      if (sessionId && writes) await backend.rollback(sessionId).catch(() => undefined);
      update(
        connection.id,
        cancelled
          ? { status: 'cancelled', ms: performance.now() - started }
          : {
              status: 'failed',
              error,
              statement: index || undefined,
              ms: performance.now() - started,
            },
      );
    } finally {
      running.delete(connection.id);
      if (sessionId) await backend.closeSession(sessionId).catch(() => undefined);
    }
  };

  // Astuce : quelques « ouvriers » qui piochent dans la même file, pour en traiter
  // `PARALLEL` à la fois sans tout lancer d'un coup.
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      if (cancelled) update(next.id, { status: 'cancelled' });
      else await one(next);
    }
  };
  for (const c of connections) update(c.id, { status: 'waiting' });
  const done = Promise.all(Array.from({ length: Math.min(PARALLEL, queue.length) }, worker)).then(
    () => undefined,
  );
  return {
    done,
    cancel: () => {
      cancelled = true;
      for (const sessionId of running.values())
        void backend.cancel(sessionId).catch(() => undefined);
    },
  };
}

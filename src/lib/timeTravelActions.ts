// Voyage dans le temps, côté actions : historique d'une ligne lu dans la session de l'onglet
// (période de la table cherchée d'abord pour SQL Server et MariaDB), et requête relue à un
// instant passé puis comparée au résultat actuel (fenêtre de comparaison des résultats).

import { connectionById } from '../store/connections';
import type { ComparedResult } from '../store/resultCompare';
import { useSessions } from '../store/sessions';
import { useSettings } from '../store/settings';
import { tabById } from '../store/tabs';
import { allRows } from './actions';
import { backend } from './backend';
import type { EditTarget } from './gridEdit';
import {
  asOfStatement,
  periodStatement,
  readPeriod,
  rowHistoryStatement,
  rowVersions,
  type RowKey,
  type RowVersion,
} from './timeTravel';
import type { ColumnMeta, Provider, Row } from './types';

/** Versions gardées au plus pour l'historique d'une ligne. */
const MAX_VERSIONS = 500;

const providerOf = (tabId: string): Provider | undefined => {
  const id = tabById(tabId)?.connectionId;
  return id ? connectionById(id)?.provider : undefined;
};

/**
 * Requête exécutée dans la session de l'onglet, toutes ses lignes (le moteur n'envoie que la
 * première page) ; son résultat est libéré aussitôt lu.
 */
async function query(tabId: string, sql: string, maxRows: number) {
  const info = await useSessions.getState().ensure(tabId);
  if (!info) throw new Error('session');
  const outcome = await backend.execute(info.sessionId, sql, maxRows);
  try {
    return { ...outcome, firstRows: await allRows(outcome) };
  } finally {
    if (outcome.resultId) void backend.releaseResult(outcome.resultId);
  }
}

/** Clé primaire d'une ligne du résultat (colonnes de la table rapprochées). */
export function rowKey(target: EditTarget, metas: ColumnMeta[], row: Row): RowKey[] {
  return target.columns
    .filter((c) => c.primaryKey)
    .map((column) => {
      const index = target.mapping.indexOf(column);
      return { column, value: row[index], meta: metas[index] };
    });
}

export type RowHistory =
  | { status: 'not-versioned' }
  | { status: 'done'; columns: string[]; versions: RowVersion[]; sql: string };

/** Versions successives d'une ligne, des plus anciennes aux plus récentes. */
export async function loadRowHistory(
  tabId: string,
  target: EditTarget,
  metas: ColumnMeta[],
  row: Row,
): Promise<RowHistory> {
  const provider = providerOf(tabId);
  if (!provider) return { status: 'not-versioned' };
  const lookup = periodStatement(provider, target.schema, target.table);
  const period = lookup ? readPeriod(provider, (await query(tabId, lookup, 1)).firstRows[0]) : null;
  const sql = rowHistoryStatement(
    provider,
    target.schema,
    target.table,
    target.columns,
    rowKey(target, metas, row),
    period,
  );
  if (!sql) return { status: 'not-versioned' };
  const outcome = await query(tabId, sql, MAX_VERSIONS);
  return {
    status: 'done',
    columns: target.columns.map((c) => c.name),
    versions: rowVersions(outcome.firstRows),
    sql,
  };
}

/**
 * Requête relue `minutes` avant maintenant, gardée par le moteur comme côté A d'une
 * comparaison ; `current` (le résultat affiché) devient le côté B.
 */
export async function pastResults(
  tabId: string,
  current: ComparedResult,
  minutes: number,
): Promise<{ a: ComparedResult; b: ComparedResult }> {
  const provider = providerOf(tabId);
  const sql = provider ? asOfStatement(provider, current.sql, minutes) : null;
  if (!sql) throw new Error('time-travel');
  const info = await useSessions.getState().ensure(tabId);
  if (!info) throw new Error('session');
  const outcome = await backend.execute(info.sessionId, sql, useSettings.getState().maxRows);
  if (!outcome.resultId) throw new Error('result');
  // Le résultat affiché est gardé à part : réexécuter la requête ne le libère pas.
  const kept = await backend.retainResult(current.resultId);
  return {
    a: {
      resultId: outcome.resultId,
      sql,
      columns: outcome.columns.map((c) => c.name),
      rows: outcome.rowCount,
      truncated: outcome.truncated,
      connection: current.connection,
      at: Date.now() - minutes * 60_000,
    },
    b: { ...current, resultId: kept },
  };
}

// Export d'un schéma sous forme de fichiers (menu du schéma dans l'arborescence, fenêtre
// `SchemaExportDialog`) : instantané groupé de la comparaison (lu sur des connexions de
// lecture), données de référence des tables cochées (lues sur une session à part, comme les
// contrôles du bilan de santé : une lecture refusée n'annule pas la transaction d'une
// feuille), fichiers préparés par `schemaFiles` et écrits par le moteur.

import { t } from '../i18n';
import { querySession } from './checkupActions';
import { useSessions } from '../store/sessions';
import { tabById } from '../store/tabs';
import { notify, useToasts } from '../store/toasts';
import { useUi } from '../store/ui';
import { backend } from './backend';
import {
  MAX_REFERENCE_ROWS,
  referenceFrom,
  referenceQuery,
  type ReferenceData,
  type ReferenceRefusal,
} from './referenceData';
import { folderName, schemaFiles } from './schemaFiles';
import type { ColumnMeta, Provider, Row, SnapshotTable } from './types';

/** Run nommé des lectures de l'export (session de l'onglet, faute d'une session à part). */
const RUN = 'schema-files';
const PAGE = 2000;

/** Ouvre la fenêtre d'export du schéma. */
export function openSchemaExport(tabId: string, schema: string) {
  useUi.getState().open({ kind: 'schema-export', tabId, schema });
}

const lastFolderKey = (tabId: string, schema: string) =>
  `datanuki.schemaExport.${tabById(tabId)?.connectionId ?? ''}|${schema}`;

/** Dernier dossier où ce schéma a été exporté (proposé de nouveau). */
export function lastExportFolder(tabId: string, schema: string): string | null {
  try {
    return localStorage.getItem(lastFolderKey(tabId, schema));
  } catch {
    return null;
  }
}

function rememberFolder(tabId: string, schema: string, folder: string) {
  try {
    localStorage.setItem(lastFolderKey(tabId, schema), folder);
  } catch {
    // Stockage plein ou refusé : le dossier sera simplement redemandé.
  }
}

/**
 * Lignes d'une requête, toutes pages lues, au plus `MAX_REFERENCE_ROWS` + 1 (`truncated` :
 * il y en avait plus) ; le résultat est libéré ensuite.
 */
export async function readAllRows(
  sessionId: string,
  sql: string,
  run?: string,
): Promise<{ columns: ColumnMeta[]; rows: Row[]; truncated: boolean }> {
  const outcome = await backend.execute(sessionId, sql, MAX_REFERENCE_ROWS + 1, undefined, run);
  try {
    let rows = outcome.firstRows;
    while (outcome.resultId && rows.length < outcome.rowCount) {
      const page = await backend.resultPage(outcome.resultId, rows.length, PAGE);
      if (!page.length) break;
      rows = [...rows, ...page];
    }
    return {
      columns: outcome.columns,
      rows,
      truncated: outcome.truncated || rows.length > MAX_REFERENCE_ROWS,
    };
  } finally {
    if (outcome.resultId) void backend.releaseResult(outcome.resultId).catch(() => undefined);
  }
}

/** Données de référence d'une table, ou la raison du refus. */
export async function readReferenceTable(
  sessionId: string,
  provider: Provider,
  schema: string,
  table: SnapshotTable,
  run?: string,
): Promise<ReferenceData | { refused: ReferenceRefusal }> {
  const query = referenceQuery(provider, schema, table);
  if (!query) return { refused: 'no-columns' };
  const read = await readAllRows(sessionId, query.sql, run);
  return referenceFrom(table.name, read.columns, query.key, read.rows, read.truncated);
}

/**
 * Exporte le schéma dans `folder`, avec les données de référence des tables `dataTables` ;
 * `true` une fois écrit.
 */
export async function exportSchemaFiles(
  tabId: string,
  schema: string,
  folder: string,
  dataTables: string[] = [],
): Promise<boolean> {
  const info = useSessions.getState().byTab[tabId]?.info;
  if (!info) return false;
  const toasts = useToasts.getState();
  const toast = toasts.push({
    kind: 'progress',
    title: t('compare.export.exporting', { schema }),
    progress: null,
  });
  try {
    const snapshot = await backend.compareSnapshot(
      info.sessionId,
      schema,
      { design: true, programmable: true },
      `schema-files-${crypto.randomUUID()}`,
      (step) => toasts.update(toast, { detail: t(`compare.steps.${step}`) }),
    );
    const wanted = new Set(dataTables);
    const tables = snapshot.tables.filter((table) => wanted.has(table.name));
    const data: ReferenceData[] = [];
    const refused: string[] = [];
    const session = tables.length
      ? await querySession(tabById(tabId)?.connectionId ?? null, info.sessionId, info.provider)
      : null;
    // Transaction PostgreSQL ouverte dans l'onglet, sans session à part : rien n'est écrit
    // (des fichiers de données déjà exportés seraient retirés).
    if (tables.length && !session) {
      toasts.dismiss(toast);
      notify.warning(t('compare.export.failed'), t('compare.export.transaction'));
      return false;
    }
    try {
      for (const [i, table] of session ? [...tables.entries()] : []) {
        toasts.update(toast, {
          detail: t('compare.export.readingData', { table: table.name }),
          progress: i / tables.length,
        });
        const read = await readReferenceTable(
          session!.sessionId,
          snapshot.provider,
          snapshot.schema,
          table,
          session!.own ? undefined : RUN,
        );
        if ('refused' in read)
          refused.push(
            t('compare.export.refusedTable', {
              table: table.name,
              reason: t(`compare.export.refusal.${read.refused}`, { max: MAX_REFERENCE_ROWS }),
            }),
          );
        else data.push(read);
      }
    } finally {
      if (session?.own) void backend.closeSession(session.sessionId).catch(() => undefined);
    }
    toasts.update(toast, { detail: t('compare.export.writing'), progress: null });
    const summary = await backend.writeSchemaFolder(folder, schemaFiles(snapshot, data));
    toasts.dismiss(toast);
    rememberFolder(tabId, schema, folder);
    notify.success(
      t('compare.export.done', { schema, folder: folderName(folder) }),
      t('compare.export.summary', {
        written: summary.written,
        unchanged: summary.unchanged,
        removed: summary.removed,
      }),
    );
    if (refused.length) notify.warning(t('compare.export.refused'), refused.join('\n'));
    return true;
  } catch (error) {
    toasts.dismiss(toast);
    notify.error(t('compare.export.failed'), error);
    return false;
  }
}

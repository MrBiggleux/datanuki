// Export d'un résultat ou d'une table (issue #8) : lignes lues de la grille, ou toute la
// requête relue en flux par le moteur (`exportQuery`, jamais gardée en mémoire), dans l'un des
// formats de `export.rs` ; fenêtre `components/dialogs/ExportDialog.tsx`.

import { t } from '../i18n';
import { backend } from './backend';
import { statementTables } from './sql/complete';
import type { ExportFormat, ExportOptions, ExportSummary } from './types';
import { useSessions } from '../store/sessions';

/** Extension du fichier de chaque format. */
export const EXPORT_EXTENSIONS: Record<ExportFormat, string> = {
  xlsx: 'xlsx',
  csv: 'csv',
  json: 'json',
  sql: 'sql',
  markdown: 'md',
  parquet: 'parquet',
};

/** Ce qui est exporté : un résultat de la grille, une requête, ou les deux. */
export interface ExportSource {
  tabId: string;
  /** Nom proposé pour le fichier (et la feuille Excel). */
  name: string;
  /** Résultat lu par la grille (export des lignes lues). */
  resultId?: string;
  /** Lignes lues par la grille. */
  rowCount?: number;
  /** La grille n'a pas tout lu : « toutes les lignes » relit la requête. */
  partial?: boolean;
  /** Requête relue en flux pour « toutes les lignes » (absente : lignes lues seulement). */
  query?: string;
  /** Table proposée pour les INSERT (SQL), citée et qualifiée. */
  table?: string;
}

/** Table proposée pour les INSERT : la seule table de la requête, sinon « export ». */
export function defaultTable(query: string | undefined): string {
  if (!query) return 'export';
  const tables = statementTables(query);
  return tables.length === 1 ? tables[0].path.join('.') : 'export';
}

/** Nom de fichier sans caractère interdit par Windows. */
export const safeFileName = (name: string) =>
  name.replace(/[\\/:*?"<>|#]+/g, '_').trim() || 'resultats';

/** Identifiant d'un export complet (pour l'annuler). */
let counter = 0;
export const newExportId = () => `export-${Date.now().toString(36)}-${++counter}`;

/**
 * Exporte : chemin choisi par l'utilisateur, puis lignes lues ou requête entière relue en
 * flux (`all`). `null` si l'utilisateur renonce au choix du fichier.
 */
export async function runExport(
  source: ExportSource,
  all: boolean,
  options: ExportOptions,
  opId: string,
  onProgress: (rows: number) => void,
): Promise<(ExportSummary & { path: string }) | null> {
  const extension = EXPORT_EXTENSIONS[options.format];
  const path = await backend.pickSavePath(
    t('exports.pickTitle'),
    `${safeFileName(source.name)}.${extension}`,
    extension,
  );
  if (!path) return null;
  if (all && source.query) {
    const session = await useSessions.getState().ensure(source.tabId);
    if (!session) return null;
    const summary = await backend.exportQuery(
      session.sessionId,
      source.query,
      path,
      options,
      opId,
      onProgress,
    );
    return { ...summary, path };
  }
  if (!source.resultId) return null;
  const rows = await backend.exportResult(source.resultId, path, options);
  return { rows, truncated: false, path };
}

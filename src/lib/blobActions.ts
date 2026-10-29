// Valeurs binaires des résultats : contenu enregistré dans un fichier (visionneuse, bouton
// « Télécharger » d'une cellule), sous le nom proposé par `blobFileName`.

import { t } from '../i18n';
import { notify } from '../store/toasts';
import { backend } from './backend';
import { blobFileName, blobInfo, type BlobInfo } from './blob';
import type { ColumnMeta, Row } from './types';

/** Enregistre un contenu dans un fichier choisi (nom et extension proposés). */
export async function saveBlob(bytes: Uint8Array, info: BlobInfo, name: string) {
  const path = await backend.pickSavePath(t('workspace.blob.saveTitle'), name, info.extension);
  if (!path) return;
  try {
    await backend.writeBinaryFile(path, bytes);
    notify.success(t('workspace.blob.saved'), path);
  } catch (error) {
    notify.error(t('workspace.blob.saveFailed'), error);
  }
}

/** « Télécharger » d'une cellule : contenu lu dans le résultat gardé par le moteur. */
export async function downloadCell(
  resultId: string,
  columns: ColumnMeta[],
  row: Row | undefined,
  rowIndex: number,
  column: number,
) {
  try {
    const bytes = await backend.cellBytes(resultId, rowIndex, column);
    if (!bytes.length) return;
    const info = blobInfo(bytes);
    await saveBlob(bytes, info, blobFileName(columns, row, column, info.extension, rowIndex + 1));
  } catch (error) {
    notify.error(t('workspace.blob.saveFailed'), error);
  }
}

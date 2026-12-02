// Fichiers .sql : ouverture (dialogue, glisser-déposer, fichiers récents) dans une feuille liée
// au fichier — dans l'onglet « Fichiers », sans connexion, sauf demande explicite —,
// enregistrement dans son encodage d'origine, rechargement quand une autre application le
// modifie, association à une connexion pour l'exécuter.

import { t } from '../i18n';
import { isEngineError } from '../i18n/errors';
import { backend } from './backend';
import { isRunbookFile } from './runbook';
import { detectDialect, PROVIDER_DIALECTS } from './sql/dialect';
import type { FileEncoding, SqlFile } from './types';
import { showInSheet, isDirty } from './worksheetActions';
import { connectionById, useConnections } from '../store/connections';
import { useRecentFiles, type RecentFile } from '../store/recentFiles';
import { sheetTitle } from '../store/sessions';
import { tabById, useTabs, type Sheet } from '../store/tabs';
import { notify } from '../store/toasts';
import { askConnection, confirm, useUi } from '../store/ui';

const linkOf = (
  file: { path: string; name: string; modified: number },
  encoding: FileEncoding,
) => ({
  path: file.path,
  name: file.name,
  encoding,
  modified: file.modified,
});

/** Feuille ouverte sur ce fichier, dans n'importe quel onglet. */
function sheetOfFile(path: string) {
  // Dans le navigateur, le « chemin » n'est que le nom : deux fichiers peuvent le partager.
  if (!backend.filesByPath) return undefined;
  for (const tab of useTabs.getState().tabs) {
    const sheet = tab.sheets.find((s) => s.file?.path === path);
    if (sheet) return { tab, sheet };
  }
  return undefined;
}

/** Ouvre les fichiers dans des feuilles de l'onglet ; un fichier déjà ouvert est affiché. */
export function openFilesInTab(tabId: string, files: SqlFile[]) {
  const tab = tabById(tabId);
  if (!tab) return;
  const tabs = useTabs.getState();
  for (const file of files) {
    const open = sheetOfFile(file.path);
    if (open) {
      tabs.activate(open.tab.id);
      tabs.activateSheet(open.tab.id, open.sheet.id);
      continue;
    }
    tabs.activate(tabId);
    showInSheet(tabId, {
      title: file.name,
      sql: file.text,
      savedSql: file.text,
      file: linkOf(file, file.encoding),
      selection: [0, 0],
      // Sans connexion, le dialecte (coloration, découpage) est deviné : PL/SQL, T-SQL…
      dialect: tab.connectionId ? undefined : detectDialect(file.name, file.text),
      ...(isRunbookFile(file.name, file.text) ? { runbook: true } : {}),
    });
    if (backend.filesByPath)
      useRecentFiles
        .getState()
        .add({ path: file.path, name: file.name, connectionId: tab.connectionId });
  }
}

/**
 * Ouvre des fichiers dans l'onglet « Fichiers », sans connexion ; ou dans l'onglet de la
 * connexion indiquée (bouton d'ouverture d'un onglet de connexion, fichier récent associé).
 */
export function openFiles(files: SqlFile[], connectionId?: string | null) {
  if (!files.length) return;
  const tabs = useTabs.getState();
  const tabId =
    connectionId && connectionById(connectionId) ? tabs.open(connectionId) : tabs.openFilesTab();
  openFilesInTab(tabId, files);
  if (files.length > 1) notify.success(t('files.opened', { count: files.length }));
}

/** Nouveau script vide, sans connexion, dans l'onglet « Fichiers » (menu « + », Jump List). */
export function newScript() {
  const tabs = useTabs.getState();
  const tabId = tabs.openFilesTab();
  const tab = useTabs.getState().tabs.find((x) => x.id === tabId);
  // L'onglet tout juste créé a déjà une feuille vide : elle sert.
  const blank = tab?.sheets.length === 1 && !tab.sheets[0].sql && !tab.sheets[0].file;
  if (!blank) tabs.addSheet(tabId);
}

/** Dialogue d'ouverture (Ctrl+O, menu « + »). */
export async function openSqlFiles(connectionId?: string | null) {
  try {
    openFiles(await backend.openSqlFiles(t('files.openTitle')), connectionId);
  } catch (error) {
    notify.error(t('files.open'), error);
  }
}

/** Fichier récent : relu sur le disque et rouvert là où il l'avait été (connexion ou non). */
export async function openRecentFile(recent: RecentFile) {
  try {
    const file = await backend.readSqlFile(recent.path);
    openFiles([file], recent.connectionId);
  } catch (error) {
    // Fichier non choisi dans cette version (lectures limitées par le moteur) : il existe
    // toujours, l'entrée reste ; le message dit de le rouvrir par « Ouvrir… ».
    if (isEngineError(error) && error.code === 'fileNotAllowed') {
      notify.error(t('files.open'), error);
      return;
    }
    useRecentFiles.getState().remove(recent.path);
    notify.error(t('files.missing'), error);
  }
}

/**
 * Associe une feuille de l'onglet « Fichiers » à une connexion choisie : elle passe dans
 * l'onglet de cette connexion pour être exécutée (le lien au fichier est gardé).
 */
export async function attachToConnection(tabId: string, sheetId: string) {
  const sheet = tabById(tabId)?.sheets.find((s) => s.id === sheetId);
  if (!sheet) return;
  const { list } = useConnections.getState();
  if (list.length === 0) {
    notify.info(t('files.noConnection'));
    useUi.getState().open({ kind: 'connection', open: true });
    return;
  }
  const chosen = await askConnection({
    title: t('files.attachTitle'),
    message: t('files.attachBody', { name: sheetTitle(sheet.title) }),
  });
  if (!chosen) return;
  const tabs = useTabs.getState();
  tabs.moveSheet(tabId, sheetId, tabs.open(chosen));
  if (sheet.file && backend.filesByPath)
    useRecentFiles
      .getState()
      .add({ path: sheet.file.path, name: sheet.file.name, connectionId: chosen });
}

/** Sort une feuille de sa connexion : elle rejoint l'onglet « Fichiers », sans connexion. */
export function detachFromConnection(tabId: string, sheetId: string) {
  const tab = tabById(tabId);
  const sheet = tab?.sheets.find((s) => s.id === sheetId);
  if (!tab?.connectionId || !sheet) return;
  const provider = connectionById(tab.connectionId)?.provider;
  const tabs = useTabs.getState();
  // Une feuille enregistrée appartient à sa connexion : la copie détachée n'y est plus liée.
  tabs.updateSheet(tabId, sheetId, {
    dialect: provider ? PROVIDER_DIALECTS[provider] : 'sql',
    ...(sheet.savedId ? { savedId: undefined, savedSql: undefined } : {}),
  });
  const files = tabs.openFilesTab();
  tabs.moveSheet(tabId, sheetId, files);
  if (sheet.file && backend.filesByPath)
    useRecentFiles
      .getState()
      .add({ path: sheet.file.path, name: sheet.file.name, connectionId: null });
}

/** Extension d'enregistrement : .md pour un runbook, .sql sinon. */
const extensionOf = (sheet: Pick<Sheet, 'runbook'>) => (sheet.runbook ? 'md' : 'sql');

/** Ajoute l'extension quand le dialogue d'enregistrement ne l'a pas fait (Linux). */
const withExtension = (path: string, extension = 'sql') =>
  /\.[^\\/.]+$/.test(path) ? path : `${path}.${extension}`;

/** Nom de fichier proposé pour une feuille : son titre sans caractères interdits. */
const fileName = (sheet: Sheet) =>
  `${
    sheetTitle(sheet.title)
      .replace(/[\\/:*?"<>|]+/g, '_')
      .trim() || 'requete'
  }.${extensionOf(sheet)}`;

/**
 * Écrit la feuille dans son fichier (Ctrl+S d'une feuille liée), ou dans un fichier à choisir
 * (`as`, ou feuille pas encore liée à un fichier). La feuille devient liée au fichier.
 */
export async function saveSheetToFile(tabId: string, sheetId: string, as = false) {
  const sheet = tabById(tabId)?.sheets.find((s) => s.id === sheetId);
  if (!sheet) return;
  const encoding = sheet.file?.encoding ?? 'utf-8';
  let path = sheet.file && !as ? sheet.file.path : null;
  if (!path) {
    const chosen = await backend.pickSavePath(
      t('files.saveTitle'),
      sheet.file?.path ?? fileName(sheet),
      extensionOf(sheet),
    );
    if (!chosen) return;
    path = withExtension(chosen, extensionOf(sheet));
  } else if (backend.filesByPath && sheet.file) {
    // Modifié par une autre application depuis l'ouverture : on demande avant de l'écraser.
    const modified = await backend.fileModified(path).catch(() => null);
    if (modified && modified > sheet.file.modified) {
      const target = path;
      confirm({
        title: t('files.overwriteTitle'),
        message: t('files.overwriteBody', { name: sheet.file.name }),
        confirm: t('files.overwrite'),
        danger: true,
        onConfirm: () => writeSheet(tabId, sheetId, target, encoding),
      });
      return;
    }
  }
  await writeSheet(tabId, sheetId, path, encoding);
}

async function writeSheet(tabId: string, sheetId: string, path: string, encoding: FileEncoding) {
  const tab = tabById(tabId);
  const sheet = tab?.sheets.find((s) => s.id === sheetId);
  if (!tab || !sheet) return;
  const text = sheet.sql;
  try {
    const info = await backend.writeSqlFile(path, text, encoding);
    // Lien au fichier à la place d'une éventuelle feuille enregistrée.
    useTabs.getState().updateSheet(tabId, sheetId, {
      file: linkOf(info, encoding),
      savedSql: text,
      savedId: undefined,
      title: info.name,
    });
    if (backend.filesByPath)
      useRecentFiles
        .getState()
        .add({ path: info.path, name: info.name, connectionId: tab.connectionId });
    notify.success(t('files.saved'), info.path);
  } catch (error) {
    notify.error(t('files.saveTitle'), error);
  }
}

/**
 * Enregistrement automatique (lib/autoSave.ts) : fichier réécrit sans rien demander, sauf s'il
 * a été modifié ailleurs depuis (la question est posée au retour sur la fenêtre).
 * Renvoie `false` si le fichier n'a pas été écrit.
 */
export async function autoSaveFile(tabId: string, sheetId: string): Promise<boolean> {
  const sheet = tabById(tabId)?.sheets.find((s) => s.id === sheetId);
  const file = sheet?.file;
  if (!sheet || !file || !backend.filesByPath) return false;
  const modified = await backend.fileModified(file.path).catch(() => null);
  if (modified && modified > file.modified) return false;
  const text = sheet.sql;
  const info = await backend.writeSqlFile(file.path, text, file.encoding);
  useTabs.getState().updateSheet(tabId, sheetId, {
    file: linkOf(info, file.encoding),
    savedSql: text,
  });
  return true;
}

let checking = false;

/**
 * Au retour sur la fenêtre : les fichiers modifiés par une autre application sont rechargés
 * (sans modifications dans la feuille), ou une confirmation est demandée.
 */
export async function checkChangedFiles() {
  if (!backend.filesByPath || checking) return;
  checking = true;
  try {
    for (const tab of useTabs.getState().tabs) {
      for (const sheet of tab.sheets) {
        if (!sheet.file) continue;
        const modified = await backend.fileModified(sheet.file.path).catch(() => null);
        if (!modified || modified <= sheet.file.modified) continue;
        const file = sheet.file;
        const link = { ...file, modified };
        const reload = async () => {
          const fresh = await backend.readSqlFile(file.path);
          useTabs.getState().updateSheet(tab.id, sheet.id, {
            sql: fresh.text,
            savedSql: fresh.text,
            file: linkOf(fresh, fresh.encoding),
          });
          notify.info(t('files.reloaded'), file.name);
        };
        if (!isDirty(sheet)) {
          await reload().catch((error) => void notify.error(t('files.reload'), error));
          continue;
        }
        // Une seule question à la fois : les autres fichiers seront vus au prochain retour.
        if (useUi.getState().confirmation) return;
        // Changement vu : refuser garde la feuille, et Ctrl+S l'écrasera sans redemander.
        useTabs.getState().updateSheet(tab.id, sheet.id, { file: link });
        confirm({
          title: t('files.changedTitle'),
          message: t('files.changedBody', { name: file.name }),
          confirm: t('files.reload'),
          danger: true,
          onConfirm: () => reload().catch((error) => void notify.error(t('files.reload'), error)),
        });
        return;
      }
    }
  } finally {
    checking = false;
  }
}

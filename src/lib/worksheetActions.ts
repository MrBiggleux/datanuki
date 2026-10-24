// Feuilles enregistrées : enregistrer une feuille (rattachée à la connexion de son onglet),
// la rouvrir plus tard dans un onglet de cette connexion, la renommer ou la supprimer.

import { t } from '../i18n';
import { saveSheetToFile } from './fileActions';
import { shortcutText } from './shortcuts';
import { sheetTitle } from '../store/sessions';
import { tabById, useTabs, type Sheet } from '../store/tabs';
import { notify } from '../store/toasts';
import { askText, confirm } from '../store/ui';
import { useWorksheets } from '../store/worksheets';
import type { SavedWorksheet } from './types';

/**
 * La feuille a-t-elle des modifications non enregistrées ? (seulement si elle est liée à une
 * feuille enregistrée ou à un fichier .sql)
 */
export const isDirty = (sheet: Sheet) =>
  (!!sheet.savedId || !!sheet.file) && sheet.sql !== sheet.savedSql;

/**
 * Affiche un contenu dans une nouvelle feuille de l'onglet ; la feuille active est réutilisée
 * si elle est vide (onglet tout juste ouvert).
 */
export function showInSheet(tabId: string, content: Partial<Sheet>) {
  const tabs = useTabs.getState();
  const tab = tabById(tabId);
  if (!tab) return;
  const active = tab.sheets.find((s) => s.id === tab.activeSheet);
  if (
    active &&
    !active.sql.trim() &&
    !active.source &&
    !active.savedId &&
    !active.file &&
    !active.diagramId
  ) {
    tabs.updateSheet(tabId, active.id, content);
  } else {
    tabs.addSheet(tabId, content);
  }
}

/**
 * Enregistre la feuille (Ctrl+S). Feuille liée à un fichier .sql : le fichier est écrit.
 * Sinon, première fois ou `as` (Ctrl+Maj+S) : le nom est demandé (ou un fichier choisi) et une
 * nouvelle feuille enregistrée est créée ; sinon la même est mise à jour.
 */
export async function saveSheet(tabId: string, sheetId: string, as = false) {
  const tab = tabById(tabId);
  const sheet = tab?.sheets.find((s) => s.id === sheetId);
  if (!tab || !sheet) return;
  // Diagramme : enregistré automatiquement.
  if (sheet.diagramId) return;
  if (sheet.file) return saveSheetToFile(tabId, sheetId, as);
  // Onglet « Fichiers » : pas de connexion à laquelle rattacher une feuille enregistrée.
  const connectionId = tab.connectionId;
  if (!connectionId) return saveSheetToFile(tabId, sheetId, true);
  const existing = sheet.savedId
    ? useWorksheets.getState().list.find((w) => w.id === sheet.savedId)
    : undefined;

  let name = existing?.name ?? sheetTitle(sheet.title);
  if (!existing || as) {
    const answer = await askText({
      title: as ? t('worksheets.saveAs') : t('worksheets.save'),
      label: t('worksheets.name'),
      value: existing && as ? t('worksheets.copyName', { name }) : name,
      confirm: t('common.save'),
      alternative: {
        label: t('files.toFile'),
        onSelect: () => void saveSheetToFile(tabId, sheetId, true),
      },
    });
    if (answer === null || !answer.trim()) return;
    name = answer.trim();
  }
  try {
    const saved = await useWorksheets.getState().save({
      id: existing && !as ? existing.id : '',
      connectionId,
      name,
      sql: sheet.sql,
      schema: tab.schema ?? null,
      createdAt: 0,
      updatedAt: 0,
    });
    useTabs.getState().updateSheet(tabId, sheetId, {
      savedId: saved.id,
      savedSql: sheet.sql,
      title: saved.name,
    });
    notify.success(t('worksheets.saved'), saved.name);
  } catch (error) {
    notify.error(t('worksheets.save'), error);
  }
}

/**
 * Ouvre une feuille enregistrée dans un onglet de sa connexion (créé si besoin) ; si elle y est
 * déjà ouverte, elle est simplement affichée.
 */
export function openWorksheet(worksheet: SavedWorksheet) {
  const tabs = useTabs.getState();
  const tabId = tabs.open(worksheet.connectionId);
  const tab = tabById(tabId);
  if (!tab) return;
  const already = tab.sheets.find((s) => s.savedId === worksheet.id);
  if (already) {
    tabs.activateSheet(tabId, already.id);
    return;
  }
  showInSheet(tabId, {
    title: worksheet.name,
    sql: worksheet.sql,
    savedId: worksheet.id,
    savedSql: worksheet.sql,
    selection: [0, 0],
  });
  if (worksheet.schema && !tab.schema) tabs.setSchema(tabId, worksheet.schema);
}

export async function renameWorksheet(worksheet: SavedWorksheet) {
  const name = await askText({
    title: t('worksheets.rename'),
    label: t('worksheets.name'),
    value: worksheet.name,
    confirm: t('worksheets.rename'),
  });
  if (!name?.trim() || name.trim() === worksheet.name) return;
  await applyRename(worksheet, name.trim());
}

/** Renomme la feuille enregistrée et les feuilles ouvertes qui lui sont liées. */
export async function applyRename(worksheet: SavedWorksheet, name: string) {
  try {
    const saved = await useWorksheets.getState().save({ ...worksheet, name });
    const tabs = useTabs.getState();
    for (const tab of tabs.tabs) {
      for (const sheet of tab.sheets.filter((s) => s.savedId === saved.id)) {
        tabs.updateSheet(tab.id, sheet.id, { title: saved.name });
      }
    }
  } catch (error) {
    notify.error(t('worksheets.rename'), error);
  }
}

export function deleteWorksheet(worksheet: SavedWorksheet) {
  confirm({
    title: t('worksheets.confirmDelete'),
    message: t('worksheets.confirmDeleteBody', { name: worksheet.name }),
    confirm: t('common.delete'),
    danger: true,
    async onConfirm() {
      await useWorksheets.getState().remove(worksheet.id);
      // Les feuilles ouvertes gardent leur texte, sans lien avec l'enregistrement supprimé.
      const tabs = useTabs.getState();
      for (const tab of tabs.tabs) {
        for (const sheet of tab.sheets.filter((s) => s.savedId === worksheet.id)) {
          tabs.updateSheet(tab.id, sheet.id, { savedId: undefined, savedSql: undefined });
        }
      }
      notify.success(t('worksheets.deleted'), worksheet.name);
    },
  });
}

/** Fermeture d'une feuille : confirmation si des modifications ne sont pas enregistrées. */
export function closeSheet(tabId: string, sheetId: string) {
  const sheet = tabById(tabId)?.sheets.find((s) => s.id === sheetId);
  if (!sheet || !isDirty(sheet)) {
    useTabs.getState().closeSheet(tabId, sheetId);
    return;
  }
  confirm({
    title: t('worksheets.closeDirty'),
    message: t('worksheets.closeDirtyBody', {
      name: sheetTitle(sheet.title),
      keys: shortcutText('save', t),
    }),
    confirm: t('worksheets.closeAnyway'),
    danger: true,
    onConfirm: () => useTabs.getState().closeSheet(tabId, sheetId),
  });
}

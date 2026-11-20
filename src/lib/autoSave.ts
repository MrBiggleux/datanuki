// Enregistrement automatique (Réglages › Éditeur) : une feuille liée à une feuille
// enregistrée, ou à un fichier .sql si le réglage le permet, est réécrite après une courte
// pause dans la frappe. Les autres feuilles sont gardées avec l'espace de travail
// (store/tabs.ts, `workspace.json`) et rouvertes au démarrage.

import { t } from '../i18n';
import { useSettings } from '../store/settings';
import { isEditorSheet, tabById, useTabs, type Sheet } from '../store/tabs';
import { notify } from '../store/toasts';
import { useWorksheets } from '../store/worksheets';
import { autoSaveFile } from './fileActions';
import { isDirty } from './worksheetActions';

/** Pause dans la frappe avant d'enregistrer (ms). */
const DELAY = 1500;

const timers = new Map<string, ReturnType<typeof setTimeout>>();

/** La feuille est-elle enregistrée automatiquement avec ce réglage ? */
export function autoSaved(sheet: Sheet, mode = useSettings.getState().autoSave) {
  if (mode === 'off' || !isEditorSheet(sheet)) return false;
  return sheet.file ? mode === 'all' : !!sheet.savedId;
}

async function save(tabId: string, sheetId: string) {
  timers.delete(sheetId);
  const tab = tabById(tabId);
  const sheet = tab?.sheets.find((s) => s.id === sheetId);
  if (!tab || !sheet || !isDirty(sheet) || !autoSaved(sheet)) return;
  try {
    if (sheet.file) {
      await autoSaveFile(tabId, sheetId);
      return;
    }
    const existing = useWorksheets.getState().list.find((w) => w.id === sheet.savedId);
    // Feuille enregistrée supprimée entre-temps : rien à mettre à jour.
    if (!existing) return;
    const text = sheet.sql;
    await useWorksheets.getState().save({ ...existing, sql: text });
    useTabs.getState().updateSheet(tabId, sheetId, { savedSql: text });
  } catch (error) {
    notify.error(t('worksheets.autoSaveFailed', { name: sheet.title }), error);
  }
}

/**
 * Surveille les feuilles : chaque modification d'une feuille enregistrée automatiquement
 * relance son délai. Renvoie de quoi arrêter (astuce React : appelé dans un `useEffect`, dont
 * la fonction de nettoyage le défait).
 */
export function startAutoSave(): () => void {
  const stop = useTabs.subscribe((state, previous) => {
    if (state.tabs === previous.tabs || useSettings.getState().autoSave === 'off') return;
    for (const tab of state.tabs) {
      const before = previous.tabs.find((x) => x.id === tab.id);
      for (const sheet of tab.sheets) {
        if (!isDirty(sheet) || !autoSaved(sheet)) continue;
        if (before?.sheets.find((x) => x.id === sheet.id)?.sql === sheet.sql) continue;
        clearTimeout(timers.get(sheet.id));
        timers.set(
          sheet.id,
          setTimeout(() => void save(tab.id, sheet.id), DELAY),
        );
      }
    }
  });
  return () => {
    stop();
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
  };
}

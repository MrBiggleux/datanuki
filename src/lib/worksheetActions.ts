// Feuilles enregistrées : enregistrer une feuille (rattachée à la connexion de son onglet),
// la rouvrir plus tard dans un onglet de cette connexion, la renommer ou la supprimer.

import { t } from '../i18n';
import { saveSheetToFile } from './fileActions';
import { mayCloseSheets } from './pendingEdits';
import { ask } from './safeguards';
import { shortcutText } from './shortcuts';
import { sessionOf, sheetTitle } from '../store/sessions';
import { isEditorSheet, tabById, useTabs, type Sheet } from '../store/tabs';
import { isRunbookText, newRunbook } from './runbook';
import { debugBlock, debugUnitOf, sameUnit } from './plsqlDebug';
import { notify } from '../store/toasts';
import { askText, confirm, type NewForeignKey, type TableDesignerTab } from '../store/ui';
import { useWorksheets } from '../store/worksheets';
import type { DbObject, SavedWorksheet } from './types';
import { backend } from './backend';
import { cleanFolder, sqlFileName, worksheetFolders } from './worksheetGroups';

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
export function showInSheet(tabId: string, content: Partial<Sheet>): string | undefined {
  const tabs = useTabs.getState();
  const tab = tabById(tabId);
  if (!tab) return undefined;
  const active = tab.sheets.find((s) => s.id === tab.activeSheet);
  if (
    active &&
    !active.sql.trim() &&
    !active.source &&
    !active.savedId &&
    !active.file &&
    !active.runbook &&
    isEditorSheet(active)
  ) {
    tabs.updateSheet(tabId, active.id, content);
    return active.id;
  }
  return tabs.addSheet(tabId, content);
}

/**
 * Concepteur d'une table, toujours dans une feuille de l'onglet (menus de l'arbre, diagrammes,
 * « Aller à la définition ») : la feuille de cette table si elle est déjà ouverte, sinon une
 * nouvelle. Sans `table` : nouvelle table, une feuille à chaque fois.
 */
export function openTableDesign(
  tabId: string,
  schema: string,
  table?: string,
  options: { foreignKey?: NewForeignKey; tab?: TableDesignerTab } = {},
) {
  const tab = tabById(tabId);
  if (!tab) return;
  const open =
    table !== undefined &&
    tab.sheets.find((s) => s.design?.schema === schema && s.design.table === table);
  if (open) {
    const tabs = useTabs.getState();
    tabs.activateSheet(tabId, open.id);
    // Nouvelle clé étrangère ou onglet demandé : la feuille est relue avec eux (`rev`).
    if (options.foreignKey || options.tab)
      tabs.updateSheet(tabId, open.id, {
        design: { ...open.design!, ...options, rev: (open.design!.rev ?? 0) + 1 },
      });
    return;
  }
  showInSheet(tabId, {
    title: table ?? t('designer.table.new'),
    sql: '',
    design: { schema, table, ...options },
  });
}

/** Même objet de la base (sorte, schéma, nom, table d'un déclencheur ou d'un index). */
const sameObject = (a: DbObject, b: DbObject) =>
  a.kind === b.kind &&
  a.schema === b.schema &&
  a.name === b.name &&
  (a.parent ?? '') === (b.parent ?? '');

/**
 * Dépendances d'un objet dans une feuille de l'onglet (comme le concepteur d'une table) : la
 * feuille déjà ouverte pour cet objet est réutilisée.
 */
export function openDependencies(tabId: string, object: DbObject) {
  const tab = tabById(tabId);
  if (!tab) return;
  const open = tab.sheets.find((s) => s.dependencies && sameObject(s.dependencies.object, object));
  if (open) {
    useTabs.getState().activateSheet(tabId, open.id);
    return;
  }
  showInSheet(tabId, { title: object.name, sql: '', dependencies: { object } });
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
  if (!isEditorSheet(sheet)) return;
  useTabs.getState().pinSheet(tabId, sheetId);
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
    ...(isRunbookText(worksheet.sql) ? { runbook: true } : {}),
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

/** Épingle ou désépingle la feuille : en tête de la liste et sur la carte de l'accueil. */
export async function pinWorksheet(worksheet: SavedWorksheet, pinned: boolean) {
  try {
    await useWorksheets.getState().save({ ...worksheet, pinned });
  } catch (error) {
    notify.error(t(pinned ? 'worksheets.pin' : 'worksheets.unpin'), error);
  }
}

/** Range la feuille dans un dossier (« a/b » : imbriqués ; vide : à la racine). */
export async function moveWorksheet(worksheet: SavedWorksheet) {
  const answer = await askText({
    title: t('worksheets.move'),
    label: t('worksheets.folder'),
    value: worksheet.folder ?? '',
    confirm: t('worksheets.moveConfirm'),
    raw: true,
    suggestions: worksheetFolders(useWorksheets.getState().list, worksheet.connectionId),
  });
  if (answer === null) return;
  const folder = cleanFolder(answer);
  if (folder === cleanFolder(worksheet.folder)) return;
  try {
    await useWorksheets.getState().save({ ...worksheet, folder });
  } catch (error) {
    notify.error(t('worksheets.move'), error);
  }
}

/** Renomme (ou déplace) un dossier : ses feuilles et celles de ses sous-dossiers suivent. */
export async function renameWorksheetFolder(connectionId: string, path: string) {
  const answer = await askText({
    title: t('worksheets.renameFolder'),
    label: t('worksheets.folder'),
    value: path,
    confirm: t('worksheets.rename'),
    raw: true,
  });
  if (answer === null) return;
  const target = cleanFolder(answer);
  if (target === path) return;
  const store = useWorksheets.getState();
  try {
    for (const w of store.list) {
      const folder = cleanFolder(w.folder);
      if (w.connectionId !== connectionId || !folder) continue;
      if (folder !== path && !folder.startsWith(`${path}/`)) continue;
      const rest = folder.slice(path.length);
      await store.save({ ...w, folder: cleanFolder(`${target ?? ''}${rest}`) });
    }
  } catch (error) {
    notify.error(t('worksheets.renameFolder'), error);
  }
}

/**
 * Enregistre des feuilles en fichiers .sql (à versionner, à partager) : une seule, au chemin
 * choisi ; plusieurs (un dossier), dans le dossier choisi, un fichier par feuille.
 */
export async function exportWorksheets(worksheets: SavedWorksheet[]) {
  if (!worksheets.length) return;
  try {
    if (worksheets.length === 1) {
      const [w] = worksheets;
      const path = await backend.pickSavePath(t('worksheets.export'), sqlFileName(w.name), 'sql');
      if (!path) return;
      const info = await backend.writeSqlFile(path, w.sql, 'utf-8');
      notify.success(t('files.saved'), info.path);
      return;
    }
    const dir = await backend.pickDirectory(t('worksheets.exportFolder'));
    if (!dir) return;
    const separator = dir.includes('\\') && !dir.includes('/') ? '\\' : '/';
    const used = new Set<string>();
    for (const w of worksheets) {
      let name = sqlFileName(w.name);
      for (let n = 2; used.has(name.toLowerCase()); n++) name = sqlFileName(`${w.name} (${n})`);
      used.add(name.toLowerCase());
      await backend.writeSqlFile(
        `${dir.replace(/[\\/]+$/, '')}${separator}${name}`,
        w.sql,
        'utf-8',
      );
    }
    notify.success(t('worksheets.exported', { count: worksheets.length }), dir);
  } catch (error) {
    notify.error(t('worksheets.export'), error);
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

/**
 * Fermeture d'une feuille : confirmation si son texte n'est pas enregistré, ou si une grille a des
 * modifications pas encore appliquées.
 */
export function closeSheet(tabId: string, sheetId: string) {
  void (async () => {
    if (!(await mayCloseSheets([sheetId]))) return;
    const sheet = tabById(tabId)?.sheets.find((s) => s.id === sheetId);
    if (
      sheet &&
      isDirty(sheet) &&
      !(await ask({
        title: t('worksheets.closeDirty'),
        message: t('worksheets.closeDirtyBody', {
          name: sheetTitle(sheet.title),
          keys: shortcutText('save', t),
        }),
        confirm: t('worksheets.closeAnyway'),
        danger: true,
      }))
    )
      return;
    useTabs.getState().closeSheet(tabId, sheetId);
  })();
}

/** Ferme les autres feuilles de l'onglet (modifications d'une grille en attente : demandé). */
export async function closeOtherSheets(tabId: string, sheetId: string) {
  const others = tabById(tabId)?.sheets.filter((s) => s.id !== sheetId) ?? [];
  if (await mayCloseSheets(others.map((s) => s.id)))
    useTabs.getState().closeOtherSheets(tabId, sheetId);
}

/** Nouveau runbook dans l'onglet (modèle à compléter, ouvert en modification). */
export function newRunbookSheet(tabId: string) {
  showInSheet(tabId, {
    title: t('runbooks.newTitle'),
    sql: newRunbook({
      title: t('runbooks.newTitle'),
      intro: t('runbooks.template.intro'),
      check: t('runbooks.template.check'),
      fix: t('runbooks.template.fix'),
    }),
    runbook: true,
    selection: [0, 0],
  });
}

/**
 * Débogueur PL/SQL d'un objet (Oracle) dans une feuille de l'onglet ; une feuille déjà ouverte
 * sur le même objet est affichée. Le bloc d'appel est proposé d'après ses paramètres.
 */
export async function openDebugger(tabId: string, object: DbObject) {
  const tab = tabById(tabId);
  if (!tab) return;
  const unit = debugUnitOf(object);
  const open = tab.sheets.find((s) => s.debug && sameUnit(s.debug.unit, unit));
  if (open) {
    useTabs.getState().activateSheet(tabId, open.id);
    return;
  }
  const sessionId = sessionOf(tabId)?.info?.sessionId;
  const parameters =
    sessionId && (object.kind === 'procedure' || object.kind === 'function')
      ? await backend.parameters(sessionId, object).catch(() => [])
      : [];
  showInSheet(tabId, {
    title: object.name,
    sql: '',
    debug: { object, unit, block: debugBlock(object, parameters), breakpoints: [] },
  });
}

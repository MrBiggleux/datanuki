// Fichiers de données ouverts comme une base (issue #15) : déposés sur la fenêtre ou choisis
// (« Ouvrir un fichier de données… »), ils entrent dans l'onglet de données actif (« Fichiers
// de données » ou atelier « Données locales »), sinon dans celui de la connexion DuckDB en
// mémoire, créée au premier usage. Chaque fichier y devient une vue (une table par feuille d'un
// classeur). En mémoire, la liste est gardée par l'onglet et rattachée de nouveau à chaque
// ouverture de sa session ; dans l'atelier, les vues sont gardées par son fichier.

import { t } from '../i18n';
import { connectionById, useConnections } from '../store/connections';
import { onSessionOpened, useSessions } from '../store/sessions';
import { tabById, useTabs } from '../store/tabs';
import { notify } from '../store/toasts';
import { backend } from './backend';
import { reattach } from './attachActions';
import {
  dataConnectionDraft,
  fileName,
  isDataConnection,
  isMemoryData,
  isWorkbench,
  starterQuery,
  withDataFiles,
  workbenchDraft,
} from './dataFiles';
import { refreshSchema } from './ddlActions';
import type { AttachedFile, SavedConnection } from './types';
import { showInSheet } from './worksheetActions';

/** Connexion « Fichiers de données » : la première DuckDB en mémoire, sinon créée. */
async function dataConnection(): Promise<SavedConnection> {
  const existing = useConnections.getState().list.find(isMemoryData);
  if (existing) return existing;
  return useConnections.getState().save(dataConnectionDraft(t('dataFiles.connectionName')));
}

/** Connexion de l'atelier « Données locales », créée à sa première ouverture. */
export async function workbenchConnection(): Promise<SavedConnection> {
  const existing = useConnections.getState().list.find(isWorkbench);
  if (existing) return existing;
  return useConnections.getState().save(workbenchDraft(t('dataFiles.workbenchName')));
}

const tabConnection = (tabId: string | null) => {
  const connectionId = tabId ? tabById(tabId)?.connectionId : null;
  return connectionId ? connectionById(connectionId) : undefined;
};

/** Onglet d'une connexion de données (« Fichiers de données » ou atelier). */
export const isDataTab = (tabId: string | null) => {
  const connection = tabConnection(tabId);
  return !!connection && isDataConnection(connection);
};

/** Ouvre l'atelier « Données locales » (base DuckDB gardée sur le poste). */
export async function openWorkbench() {
  try {
    useTabs.getState().open((await workbenchConnection()).id);
  } catch (error) {
    notify.error(t('dataFiles.connectionFailed'), error);
  }
}

/**
 * Ouvre des fichiers de données : dans l'onglet actif s'il est un onglet « Fichiers de
 * données », sinon dans celui de la connexion (ouvert au besoin).
 */
export async function openDataFiles(paths: string[]) {
  if (!paths.length) return;
  const tabs = useTabs.getState();
  let tabId = tabs.activeId;
  if (!isDataTab(tabId)) {
    try {
      tabId = tabs.open((await dataConnection()).id);
    } catch (error) {
      notify.error(t('dataFiles.connectionFailed'), error);
      return;
    }
  } else if (tabId) tabs.activate(tabId);
  if (tabId) await addDataFiles(tabId, paths);
}

/** Sélecteur de fichiers, puis `openDataFiles`. */
export async function chooseDataFiles() {
  try {
    await openDataFiles(await backend.pickOpenDataFiles(t('dataFiles.pickTitle')));
  } catch (error) {
    notify.error(t('dataFiles.attachFailed', { name: '' }), error);
  }
}

/** Fichiers à annoncer (objets créés, requête de départ) quand ils seront rattachés. */
const announce = new Set<string>();
const key = (tabId: string, path: string) => `${tabId}\n${path}`;

/** Ajoute des fichiers à l'onglet ; sa session, ouverte au besoin, les rattache. */
async function addDataFiles(tabId: string, paths: string[]) {
  const tab = tabById(tabId);
  if (!tab) return;
  // Atelier : les vues restent dans son fichier, rien à rattacher à la prochaine session.
  const connection = tabConnection(tabId);
  if (connection && isWorkbench(connection)) {
    const info = await useSessions.getState().ensure(tabId);
    if (!info) return;
    for (const path of paths) announce.add(key(tabId, path));
    await attach(tabId, info.sessionId, info.server.defaultSchema, paths, false);
    return;
  }
  const fresh = paths.filter((p) => !tab.dataFiles?.includes(p));
  if (!fresh.length) {
    notify.flash(t('dataFiles.alreadyOpen'));
    return;
  }
  for (const path of fresh) announce.add(key(tabId, path));
  const sessions = useSessions.getState();
  const connected = sessions.byTab[tabId]?.status === 'connected';
  useTabs.getState().setDataFiles(tabId, withDataFiles(tab.dataFiles, fresh));
  // Session à ouvrir : elle rattache tous les fichiers de l'onglet (`onSessionOpened`).
  if (!connected) {
    await sessions.ensure(tabId);
    return;
  }
  const info = sessions.byTab[tabId]?.info;
  if (info) await attach(tabId, info.sessionId, info.server.defaultSchema, fresh);
}

/**
 * Rattache des fichiers à la session : les objets créés sont annoncés pour les fichiers qui
 * viennent d'être ouverts ; un fichier en échec (déplacé, illisible) quitte la liste.
 */
async function attach(
  tabId: string,
  sessionId: string,
  fallbackSchema: string,
  paths: string[],
  kept = true,
) {
  const attached: AttachedFile[] = [];
  const failed: string[] = [];
  for (const path of paths) {
    const announced = announce.delete(key(tabId, path));
    try {
      const file = await backend.attachDataFile(sessionId, path);
      if (announced) attached.push(file);
    } catch (error) {
      failed.push(path);
      notify.error(t('dataFiles.attachFailed', { name: fileName(path) }), error);
    }
  }
  if (failed.length && kept) {
    const list = tabById(tabId)?.dataFiles ?? [];
    useTabs.getState().setDataFiles(
      tabId,
      list.filter((p) => !failed.includes(p)),
    );
  }
  if (failed.length < paths.length) {
    const schema = tabById(tabId)?.schema || fallbackSchema;
    refreshSchema(tabId, schema, ['table', 'view']);
  }
  const objects = attached.flatMap((f) => f.objects);
  if (attached.length && !objects.length) notify.info(t('dataFiles.empty'));
  if (!objects.length) return;
  notify.success(t('dataFiles.opened', { count: attached.length }), objects.join(', '));
  showInSheet(tabId, {
    ...(attached.length === 1 ? { title: fileName(attached[0].path) } : {}),
    sql: starterQuery(objects),
  });
}

// Session ouverte (nouvel onglet, reconnexion, redémarrage) : la base en mémoire est vide,
// les fichiers de l'onglet y sont rattachés de nouveau ; les bases attachées (en mémoire comme
// dans l'atelier : un ATTACH ne dure que le temps de la session) aussi.
onSessionOpened(async (tabId, info) => {
  const files = tabById(tabId)?.dataFiles;
  if (files?.length) await attach(tabId, info.sessionId, info.server.defaultSchema, files);
  await reattach(tabId, info.sessionId);
});

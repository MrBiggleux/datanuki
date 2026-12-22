// Bases attachées à un onglet de données (issue #15, phase 2) : une connexion enregistrée
// (PostgreSQL, MySQL / MariaDB, SQLite, fichier DuckDB) rattachée en lecture seule à la base
// DuckDB de l'onglet (« Fichiers de données » ou atelier), pour la joindre à des fichiers ou à
// une autre base dans une seule requête. Le moteur lit le mot de passe dans le trousseau ;
// l'extension DuckDB de la base n'est téléchargée qu'avec l'accord de l'utilisateur. La liste
// est gardée par l'onglet et attachée de nouveau à chaque ouverture de sa session.

import { t } from '../i18n';
import { connectionById } from '../store/connections';
import { useSessions } from '../store/sessions';
import { tabById, useTabs } from '../store/tabs';
import { notify } from '../store/toasts';
import { useTree } from '../store/tree';
import { confirm } from '../store/ui';
import { backend } from './backend';
import { attachedQuery, withAttachment, type TabAttachment } from './dataFiles';
import type { AttachedDatabase } from './types';
import { showInSheet } from './worksheetActions';

const codeOf = (error: unknown) => (error as { code?: string } | null)?.code;
const subjectOf = (error: unknown) => (error as { subject?: string } | null)?.subject ?? '';

/** Accord pour télécharger l'extension DuckDB d'une base (depuis extensions.duckdb.org). */
function askDownload(extension: string, name: string) {
  return new Promise<boolean>((resolve) =>
    confirm({
      title: t('attach.downloadTitle'),
      message: t('attach.downloadMessage', { extension, name }),
      confirm: t('attach.download'),
      onConfirm: () => resolve(true),
      onCancel: () => resolve(false),
    }),
  );
}

/**
 * Attache la connexion à la session ; extension absente : téléchargée après accord (`ask`),
 * sinon l'erreur remonte. `null` : l'utilisateur a refusé le téléchargement.
 */
async function attachOnce(
  sessionId: string,
  connectionId: string,
  ask: boolean,
): Promise<AttachedDatabase | null> {
  try {
    return await backend.attachConnection(sessionId, connectionId, false);
  } catch (error) {
    if (codeOf(error) !== 'extensionMissing' || !ask) throw error;
    const name = connectionById(connectionId)?.name ?? '';
    if (!(await askDownload(subjectOf(error), name))) return null;
    return backend.attachConnection(sessionId, connectionId, true);
  }
}

/** Schémas relus (les bases attachées y figurent en `base.schéma`), et la complétion. */
function refreshTree(tabId: string, alias?: string) {
  void useTree.getState().loadSchemas(tabId, true);
  if (alias) void useSessions.getState().loadCompletion(tabId, alias, true);
}

/**
 * Attache une connexion à l'onglet (session ouverte au besoin), puis montre ses tables dans
 * une feuille. Rend son nom dans les requêtes, `null` en cas d'abandon ou d'échec (dit).
 */
export async function attachToTab(tabId: string, connectionId: string): Promise<string | null> {
  const connection = connectionById(connectionId);
  if (!connection) return null;
  const info = await useSessions.getState().ensure(tabId);
  if (!info) return null;
  try {
    const attached = await attachOnce(info.sessionId, connectionId, true);
    if (!attached) return null;
    const list = tabById(tabId)?.attached;
    useTabs
      .getState()
      .setAttached(tabId, withAttachment(list, { connectionId, alias: attached.alias }));
    refreshTree(tabId, attached.alias);
    notify.success(
      t('attach.attached', { name: connection.name }),
      t('attach.attachedDetail', { alias: attached.alias }),
    );
    showInSheet(tabId, { title: attached.alias, sql: attachedQuery(attached.alias) });
    return attached.alias;
  } catch (error) {
    notify.error(t('attach.failed', { name: connection.name }), error);
    return null;
  }
}

/** Détache une base de l'onglet. */
export async function detachFromTab(tabId: string, attachment: TabAttachment) {
  const info = useSessions.getState().byTab[tabId]?.info;
  try {
    if (info) await backend.detachDatabase(info.sessionId, attachment.alias);
  } catch (error) {
    notify.error(t('attach.detachFailed', { alias: attachment.alias }), error);
    return;
  }
  const list = tabById(tabId)?.attached ?? [];
  useTabs.getState().setAttached(
    tabId,
    list.filter((a) => a.connectionId !== attachment.connectionId),
  );
  refreshTree(tabId);
}

/**
 * Session de l'onglet ouverte (nouvel onglet, reconnexion, redémarrage) : ses bases attachées
 * le sont de nouveau, sans rien demander (extension déjà installée) ; une base en échec
 * (serveur injoignable, connexion supprimée) quitte la liste, ce qui est dit.
 */
export async function reattach(tabId: string, sessionId: string) {
  const list = tabById(tabId)?.attached;
  if (!list?.length) return;
  const kept: TabAttachment[] = [];
  for (const attachment of list) {
    const connection = connectionById(attachment.connectionId);
    try {
      if (!connection) throw new Error('connection removed');
      const attached = await attachOnce(sessionId, attachment.connectionId, false);
      if (attached) kept.push({ connectionId: attachment.connectionId, alias: attached.alias });
    } catch (error) {
      notify.error(t('attach.failed', { name: connection?.name ?? attachment.alias }), error);
    }
  }
  useTabs.getState().setAttached(tabId, kept);
  if (kept.length) refreshTree(tabId);
}

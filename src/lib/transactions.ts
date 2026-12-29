// Transactions d'un onglet : validation automatique ou manuelle, valider (commit), annuler
// (rollback), état relu après chaque exécution, et transaction ouverte réglée avant de
// fermer l'onglet ou sa session (sinon la base l'annulerait sans prévenir).

import { t } from '../i18n';
import { isEngineError } from '../i18n/errors';
import { useResults } from '../store/results';
import { sessionOf, useSessions } from '../store/sessions';
import { connectionById } from '../store/connections';
import { tabById, useTabs, type SessionTab } from '../store/tabs';
import { errorText, notify } from '../store/toasts';
import { askChoice } from '../store/ui';
import { backend } from './backend';
import { afterTransaction } from './ddlRefresh';
import { hasPendingEdits, mayCloseSheets, sheetsOf } from './pendingEdits';
import { allowCommit } from './safeguards';

/** Transaction perdue avec la connexion (rouverte par le moteur, le serveur l'a annulée). */
const transactionLost = (error: unknown) =>
  isEngineError(error) && error.code === 'transactionLost';

/** Relit l'état de la transaction de l'onglet (après une exécution). */
export async function refreshTransaction(tabId: string) {
  const info = sessionOf(tabId)?.info;
  if (!info) return;
  try {
    const transaction = await backend.inTransaction(info.sessionId);
    useSessions.getState().setTransaction(tabId, { transaction });
    if (!transaction) afterTransaction(tabId);
  } catch (error) {
    // Connexion coupée puis rouverte : plus de transaction, ce qui est dit (les modifications
    // sont perdues). Autre erreur (session perdue, pas de réponse) : l'indicateur garde sa
    // valeur.
    if (transactionLost(error)) {
      useSessions.getState().setTransaction(tabId, { transaction: false });
      notify.error(t('workspace.transaction.lost'), error);
    }
  }
}

/**
 * Valide (`commit`) ou annule (`rollback`) la transaction ; message dans la console. Réglée
 * (`true`) aussi quand elle a été perdue avec la connexion : il n'y a plus rien à attendre,
 * l'erreur dit que les modifications sont perdues. `quiet` : erreur laissée à l'appelant.
 */
async function end(
  tabId: string,
  action: 'commit' | 'rollback',
  sheetId?: string,
  quiet?: (error: unknown) => void,
) {
  const info = sessionOf(tabId)?.info;
  if (!info) return false;
  const label = t(`workspace.transaction.${action}`);
  try {
    await backend[action](info.sessionId);
    useSessions.getState().setTransaction(tabId, { transaction: false });
    afterTransaction(tabId);
    const sheet = sheetId ?? tabById(tabId)?.activeSheet;
    if (sheet)
      useResults.getState().log(sheet, {
        level: action === 'commit' ? 'ok' : 'info',
        text: t(`workspace.transaction.${action === 'commit' ? 'committed' : 'rolledBack'}`),
      });
    return true;
  } catch (error) {
    if (transactionLost(error)) {
      useSessions.getState().setTransaction(tabId, { transaction: false });
      notify.error(t('workspace.transaction.lost'), error);
      return true;
    }
    if (quiet) quiet(error);
    else notify.error(label, error);
    void refreshTransaction(tabId);
    return false;
  }
}

export const commitTransaction = (tabId: string, sheetId?: string) => end(tabId, 'commit', sheetId);

/** Bouton et raccourci « Valider » : confirmé d'abord en production. */
export async function confirmCommit(tabId: string, sheetId?: string) {
  if (await allowCommit(tabId)) await commitTransaction(tabId, sheetId);
}
export const rollbackTransaction = (tabId: string, sheetId?: string) =>
  end(tabId, 'rollback', sheetId);

/**
 * Transaction ouverte : la valider, l'annuler, ou renoncer (`false`). `action` décrit ce qui
 * attend (fermer l'onglet, se déconnecter, repasser en validation automatique).
 */
export async function settleTransaction(
  tabId: string,
  action: 'close' | 'disconnect' | 'autoCommit',
): Promise<boolean> {
  const session = sessionOf(tabId);
  if (!session?.info) return true;
  // État relu : une modification a pu ouvrir une transaction depuis la dernière lecture.
  await refreshTransaction(tabId);
  if (!sessionOf(tabId)?.transaction) return true;
  const connectionId = tabById(tabId)?.connectionId;
  const name = (connectionId && connectionById(connectionId)?.name) || '';
  const choice = await askChoice({
    title: t('workspace.transaction.pendingTitle'),
    message: t(`workspace.transaction.pending.${action}`, { name }),
    cancel: t(`workspace.transaction.keep.${action}`),
    warning: true,
    choices: [
      {
        value: 'commit',
        label: t('workspace.transaction.commit'),
        detail: t('workspace.transaction.commitDetail'),
      },
      {
        value: 'rollback',
        label: t('workspace.transaction.rollback'),
        detail: t('workspace.transaction.rollbackDetail'),
      },
    ],
  });
  if (choice === 'commit') return commitTransaction(tabId);
  if (choice === 'rollback') return rollbackTransaction(tabId);
  return false;
}

/**
 * Validation automatique ou manuelle pour l'onglet (bouton de la barre d'outils, SET
 * AUTOCOMMIT d'un script Oracle) ; `false` si le changement n'a pas eu lieu. Repasser en automatique avec une
 * transaction ouverte demande d'abord de la valider ou de l'annuler (MySQL la validerait
 * d'office, Oracle à la prochaine modification).
 */
export async function setAutoCommit(tabId: string, on: boolean): Promise<boolean> {
  const info = sessionOf(tabId)?.info;
  if (!info) {
    // Pas encore de session : le choix s'appliquera à l'ouverture.
    useSessions.getState().setTransaction(tabId, { autoCommit: on });
    return true;
  }
  if (on && !(await settleTransaction(tabId, 'autoCommit'))) return false;
  try {
    await backend.setAutoCommit(info.sessionId, on);
    useSessions.getState().setTransaction(tabId, { autoCommit: on });
    return true;
  } catch (error) {
    notify.error(t('workspace.transaction.autoCommit'), error);
    return false;
  }
}

/** Onglets qu'on va fermer : modifications d'une grille pas encore appliquées, demandé avant. */
const mayClose = (tabs: SessionTab[]) => mayCloseSheets(sheetsOf(tabs));

/** Ferme l'onglet, après avoir réglé sa transaction ouverte. */
export async function closeTab(tabId: string) {
  const tab = tabById(tabId);
  if (tab && !(await mayClose([tab]))) return;
  if (await settleTransaction(tabId, 'close')) useTabs.getState().close(tabId);
}

/** Ferme les autres onglets, chacun après avoir réglé sa transaction ouverte. */
export async function closeOtherTabs(tabId: string) {
  const others = useTabs.getState().tabs.filter((tab) => tab.id !== tabId);
  if (!(await mayClose(others))) return;
  for (const other of others) {
    if (!(await settleTransaction(other.id, 'close'))) return;
    useTabs.getState().close(other.id);
  }
  useTabs.getState().activate(tabId);
}

/**
 * Ferme les onglets d'une connexion (supprimée), chacun après avoir réglé sa transaction
 * ouverte ; `false` si l'utilisateur renonce.
 */
export async function closeConnectionTabs(connectionId: string) {
  const tabs = useTabs.getState().tabs.filter((x) => x.connectionId === connectionId);
  if (!(await mayClose(tabs))) return false;
  for (const tab of tabs) {
    if (!(await settleTransaction(tab.id, 'close'))) return false;
    useTabs.getState().close(tab.id);
  }
  return true;
}

/** Onglets dont la session a une transaction ouverte (dernier état lu). */
export const pendingTabs = () =>
  useTabs.getState().tabs.filter((tab) => sessionOf(tab.id)?.transaction);

/** Quitter l'application perdrait quelque chose : transaction ouverte, grille modifiée. */
export const hasPendingWork = () =>
  pendingTabs().length > 0 || hasPendingEdits(sheetsOf(useTabs.getState().tabs));

/** Attente au plus des connexions avant de fermer (le moteur répond en 4 s au plus). */
const QUIT_CHECK_MS = 5000;

/**
 * Quitter l'application : modifications d'une grille pas encore appliquées, puis transactions
 * ouvertes de toutes les sessions validées ou annulées ensemble, ou fermeture abandonnée
 * (`false`, aussi si une validation échoue).
 */
export async function confirmQuit(): Promise<boolean> {
  if (!(await mayClose(useTabs.getState().tabs))) return false;
  const open = useTabs.getState().tabs.filter((tab) => sessionOf(tab.id)?.info);
  // État relu, mais jamais plus de quelques secondes : une connexion morte (coupée par un
  // pare-feu après une longue inactivité) ne doit pas empêcher de fermer l'application. Sans
  // réponse, c'est le dernier état connu qui compte.
  await Promise.race([
    Promise.all(open.map((tab) => refreshTransaction(tab.id))),
    new Promise((resolve) => setTimeout(resolve, QUIT_CHECK_MS)),
  ]);
  const pending = pendingTabs();
  if (!pending.length) return true;
  const names = pending
    .map((tab) => (tab.connectionId && connectionById(tab.connectionId)?.name) || '')
    .join(', ');
  const choice = await askChoice({
    title: t('workspace.transaction.pendingTitle'),
    message: t('workspace.transaction.pendingQuit', { count: pending.length, names }),
    cancel: t('workspace.transaction.keep.quit'),
    warning: true,
    choices: [
      {
        value: 'commit',
        label: t('workspace.transaction.commit'),
        detail: t('workspace.transaction.commitDetail'),
      },
      {
        value: 'rollback',
        label: t('workspace.transaction.rollback'),
        detail: t('workspace.transaction.rollbackDetail'),
      },
    ],
  });
  if (choice !== 'commit' && choice !== 'rollback') return false;
  for (const tab of pending) {
    let failure: unknown = null;
    if (await end(tab.id, choice, undefined, (error) => (failure = error))) continue;
    // Échec (validation refusée par la base, serveur injoignable) : quitter quand même ou
    // rester, jamais bloqué sans issue.
    const name = (tab.connectionId && connectionById(tab.connectionId)?.name) || '';
    const anyway = await askChoice({
      title: t('workspace.transaction.quitFailedTitle'),
      message: t('workspace.transaction.quitFailed', { name, error: errorText(failure) }),
      cancel: t('workspace.transaction.keep.quit'),
      warning: true,
      choices: [
        {
          value: 'quit',
          label: t('workspace.transaction.quitAnyway'),
          detail: t('workspace.transaction.quitAnywayDetail'),
        },
      ],
    });
    if (anyway !== 'quit') return false;
  }
  return true;
}

/** Ferme la session de l'onglet, après avoir réglé sa transaction ouverte. */
export async function disconnectTab(tabId: string) {
  if (await settleTransaction(tabId, 'disconnect')) await useSessions.getState().disconnect(tabId);
}

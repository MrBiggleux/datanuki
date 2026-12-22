// Garde-fous des connexions (issue #55) : connexion de production signalée et ses instructions
// risquées confirmées (UPDATE / DELETE sans WHERE, TRUNCATE, DROP, ALTER, GRANT, COMMIT) ;
// connexion en lecture seule, dont les modifications sont refusées ou autorisées un moment le
// temps de la session de l'onglet. Le moteur refuse aussi les modifications là où la base a un
// réglage de session (`Driver::set_read_only`) : une instruction mal classée ici échoue quand
// même sur SQLite, PostgreSQL, MySQL et MariaDB.

import { currentLocale, t } from '../i18n';
import { backend } from './backend';
import { PROVIDER_DIALECTS } from './sql/dialect';
import { statementRisk, type RiskKind } from './sql/risk';
import { parseSqlPlus } from './sql/sqlplus';
import type { SavedConnection } from './types';
import { connectionById } from '../store/connections';
import { useSessions } from '../store/sessions';
import { useSettings } from '../store/settings';
import { tabById } from '../store/tabs';
import { notify } from '../store/toasts';
import { confirm, type Confirmation } from '../store/ui';

/** Durée pendant laquelle une connexion en lecture seule accepte les modifications. */
export const UNLOCK_MINUTES = 15;

/** Retour à la lecture seule prévu, par onglet. */
const relocks = new Map<string, ReturnType<typeof setTimeout>>();

export const isProduction = (connection: SavedConnection | undefined) =>
  connection?.environment === 'production';

/** Connexion de l'onglet, s'il en a une. */
const connectionOf = (tabId: string) => {
  const id = tabById(tabId)?.connectionId;
  return id ? connectionById(id) : undefined;
};

/** Modifications autorisées en ce moment sur la session de l'onglet (lecture seule levée). */
export function isWritable(tabId: string) {
  const until = useSessions.getState().byTab[tabId]?.writableUntil;
  return until !== undefined && until > Date.now();
}

/** Heure de fin d'une autorisation, écrite à la façon du poste (14:32). */
export const untilText = (until: number) =>
  new Date(until).toLocaleTimeString(currentLocale(), { hour: '2-digit', minute: '2-digit' });

/** Confirmation attendue : `true` si l'utilisateur accepte. */
export const ask = (confirmation: Omit<Confirmation, 'onConfirm' | 'onCancel'>) =>
  new Promise<boolean>((resolve) =>
    confirm({ ...confirmation, onConfirm: () => resolve(true), onCancel: () => resolve(false) }),
  );

/** Nature des instructions ; commandes SQL*Plus sans effet sur la base laissées de côté. */
function classify(connection: SavedConnection, statements: string[]) {
  const oracle = connection.provider === 'oracle';
  return statements.flatMap((sql) => {
    const command = oracle ? parseSqlPlus(sql) : null;
    // EXEC : un bloc PL/SQL ; @script : ses instructions sont vérifiées à leur tour.
    if (command && command.kind !== 'exec') return [];
    return [{ sql, ...statementRisk(command?.kind === 'exec' ? command.sql : sql) }];
  });
}

/** Libellés des risques présents, dans l'ordre de leur première apparition. */
function riskWarnings(kinds: RiskKind[]) {
  return [...new Set(kinds)].map((kind) => t(`safeguards.risks.${kind}`));
}

/**
 * Lecture seule levée pour la session de l'onglet pendant `UNLOCK_MINUTES` (moteur compris),
 * puis rétablie d'elle-même. `false` si la session n'a pas pu être ouverte ou changée.
 */
export async function allowChanges(tabId: string): Promise<boolean> {
  const info = await useSessions.getState().ensure(tabId);
  if (!info) return false;
  try {
    await backend.setSessionWritable(info.sessionId, true);
  } catch (error) {
    notify.error(t('safeguards.unlockFailed'), error);
    return false;
  }
  const until = Date.now() + UNLOCK_MINUTES * 60_000;
  patchSession(tabId, info.sessionId, until);
  clearTimeout(relocks.get(tabId));
  relocks.set(
    tabId,
    setTimeout(() => void restoreReadOnly(tabId), until - Date.now()),
  );
  return true;
}

/** Lecture seule rétablie sur la session de l'onglet (fin du délai, ou à la demande). */
export async function restoreReadOnly(tabId: string, announce = true) {
  clearTimeout(relocks.get(tabId));
  relocks.delete(tabId);
  const session = useSessions.getState().byTab[tabId];
  if (!session?.info || session.writableUntil === undefined) return;
  const sessionId = session.info.sessionId;
  try {
    await backend.setSessionWritable(sessionId, false);
  } catch (error) {
    notify.error(t('safeguards.relockFailed'), error);
    return;
  }
  patchSession(tabId, sessionId, undefined);
  const connection = connectionOf(tabId);
  if (announce && connection) notify.info(t('safeguards.relocked', { name: connection.name }));
}

/** `writableUntil` de l'onglet, si sa session est toujours la même. */
function patchSession(tabId: string, sessionId: string, until: number | undefined) {
  useSessions.setState((s) => {
    const current = s.byTab[tabId];
    if (!current || current.info?.sessionId !== sessionId) return s;
    const { writableUntil: _, ...rest } = current;
    return {
      byTab: {
        ...s.byTab,
        [tabId]: until === undefined ? rest : { ...rest, writableUntil: until },
      },
    };
  });
}

/**
 * Instructions sur le point d'être envoyées par l'onglet : refusées sur une connexion en
 * lecture seule (sauf si l'utilisateur autorise les modifications un moment), confirmées si
 * elles sont risquées en production (ou partout, selon le réglage). `false` : ne rien envoyer.
 */
export async function allowStatements(
  tabId: string,
  statements: string[],
  /** `confirmRisky: false` : lecture seule vérifiée seulement (recompilation, import). */
  options: { confirmRisky?: boolean } = {},
): Promise<boolean> {
  const connection = connectionOf(tabId);
  if (!connection || statements.length === 0) return true;
  const classified = classify(connection, statements);
  const dialect = PROVIDER_DIALECTS[connection.provider];
  const name = connection.name;

  const writes = classified.filter((s) => s.writes);
  // Lecture seule levée seulement une fois tout confirmé (production comprise) : renoncer à la
  // seconde confirmation ne laisse pas la connexion modifiable.
  const unlock = connection.readOnly && writes.length > 0 && !isWritable(tabId);
  if (unlock) {
    const accepted = await ask({
      title: t('safeguards.readOnlyTitle'),
      message: t('safeguards.readOnlyMessage', { name }),
      confirm: t('safeguards.unlock', { minutes: UNLOCK_MINUTES }),
      danger: true,
      script: {
        dialect,
        statements: writes.map((s) => s.sql),
        warnings: riskWarnings(writes.flatMap((s) => (s.risk ? [s.risk] : []))),
      },
    });
    if (!accepted) return false;
  }

  const production = isProduction(connection);
  const risky = classified.filter((s) => s.risk);
  const confirmRisky = options.confirmRisky ?? true;
  if (
    confirmRisky &&
    risky.length &&
    (production || useSettings.getState().confirmRiskyEverywhere)
  ) {
    const accepted = await ask({
      title: t(production ? 'safeguards.riskyTitle' : 'safeguards.riskyTitleAny'),
      message: t(production ? 'safeguards.riskyMessage' : 'safeguards.riskyMessageAny', { name }),
      confirm: t('safeguards.riskyConfirm'),
      danger: true,
      script: {
        dialect,
        statements: risky.map((s) => s.sql),
        warnings: riskWarnings(risky.map((s) => s.risk!)),
      },
    });
    if (!accepted) return false;
  }
  return !unlock || allowChanges(tabId);
}

/** Validation (bouton, raccourci) d'une transaction en production : confirmée d'abord. */
export async function allowCommit(tabId: string): Promise<boolean> {
  const connection = connectionOf(tabId);
  if (!isProduction(connection)) return true;
  return ask({
    title: t('safeguards.commitTitle'),
    message: t('safeguards.commitMessage', { name: connection!.name }),
    confirm: t('safeguards.commitConfirm'),
    danger: true,
  });
}

// Feuille « Administration » (#110, phase 3) : lecture des paramètres, des comptes et des rôles
// sur une session à part, modifications confirmées puis exécutées sur une session en validation
// automatique. La logique (requêtes, lecture, scripts) est dans `lib/admin/` (testée).

import { t } from '../i18n';
import { useHistory } from '../store/history';
import { useSessions } from '../store/sessions';
import { errorText, notify } from '../store/toasts';
import { confirm } from '../store/ui';
import { useTabs, tabById } from '../store/tabs';
import { backend } from './backend';
import { fixSession, querySession } from './checkupActions';
import { majorVersion, rowObjects, type CheckRow } from './checkup/model';
import {
  maskSecrets,
  shownStatements,
  type AdminContext,
  type AdminScript,
  type AdminSection,
} from './admin/model';
import { parametersSql, readParameters, type ParameterList } from './admin/parameters';
import { membershipsSql, principalsSql, readPrincipals, type PrincipalList } from './admin/users';
import {
  jobRunsSql,
  jobsProbeSql,
  jobsSql,
  readJobRuns,
  readJobs,
  readJobsProbe,
  type JobList,
  type JobRun,
  type JobsProbe,
  type ServerJob,
} from './admin/jobs';
import { readStorage, storageItemsSql, storageSql, type StorageList } from './admin/storage';
import { allowStatements } from './safeguards';
import { PROVIDER_DIALECTS } from './sql/dialect';
import { joinStatements } from './sql/split';
import type { SessionInfo } from './types';

/** Nom des lectures (annulables sans toucher aux feuilles). */
const RUN = 'admin';
/** Lignes lues au plus par requête (un serveur a quelques centaines de paramètres). */
const MAX_ROWS = 5000;

const connectionOf = (tabId: string) => tabById(tabId)?.connectionId ?? null;

/** Ce que les lectures savent du serveur de l'onglet. */
export const adminContext = (info: Pick<SessionInfo, 'provider' | 'server'>): AdminContext => ({
  provider: info.provider,
  version: majorVersion(info.provider, info.server.version),
});

/** Ouvre la feuille « Administration » de l'onglet (la même si elle est ouverte). */
export function openAdministration(tabId: string, section?: AdminSection) {
  const tab = tabById(tabId);
  if (!tab) return;
  const open = tab.sheets.find((s) => s.admin);
  const store = useTabs.getState();
  if (open) {
    store.activate(tabId);
    store.activateSheet(tabId, open.id);
    if (section && open.admin?.section !== section)
      store.updateSheet(tabId, open.id, { admin: { section } });
    return;
  }
  store.activate(tabId);
  store.addSheet(tabId, {
    title: t('admin.sheetTitle'),
    sql: '',
    admin: { section: section ?? 'parameters' },
  });
}

/**
 * Lit des requêtes l'une après l'autre sur une session à part (fermée ensuite) : une lecture
 * refusée n'annule jamais la transaction d'une feuille.
 */
async function readAll(tabId: string, queries: string[]): Promise<CheckRow[][]> {
  const info = useSessions.getState().byTab[tabId]?.info;
  if (!info) throw new Error(t('admin.notConnected'));
  const session = await querySession(connectionOf(tabId), info.sessionId, info.provider);
  if (!session) throw new Error(t('checkup.transactionOpen'));
  try {
    const out: CheckRow[][] = [];
    for (const sql of queries) {
      const outcome = await backend.execute(session.sessionId, sql, MAX_ROWS, undefined, RUN);
      if (outcome.resultId) void backend.releaseResult(outcome.resultId).catch(() => undefined);
      out.push(rowObjects(outcome.columns, outcome.firstRows));
    }
    return out;
  } finally {
    if (session.own) void backend.closeSession(session.sessionId).catch(() => undefined);
  }
}

/** Paramètres du serveur de l'onglet. */
export async function loadParameters(tabId: string): Promise<ParameterList> {
  const info = useSessions.getState().byTab[tabId]?.info;
  if (!info) throw new Error(t('admin.notConnected'));
  const [rows] = await readAll(tabId, [parametersSql(adminContext(info))]);
  return readParameters(info.provider, rows);
}

/** Comptes, rôles et rôles accordés du serveur de l'onglet. */
export async function loadPrincipals(tabId: string): Promise<PrincipalList> {
  const info = useSessions.getState().byTab[tabId]?.info;
  if (!info) throw new Error(t('admin.notConnected'));
  const context = adminContext(info);
  const [principals, memberships] = await readAll(tabId, [
    principalsSql(context),
    membershipsSql(context),
  ]);
  return readPrincipals(info.provider, principals, memberships);
}

/**
 * Tâches planifiées du serveur de l'onglet. La sonde du planificateur (pg_cron installé ?
 * Agent démarré ?) peut être refusée : état inconnu, la liste est lue quand même.
 */
export async function loadJobs(tabId: string): Promise<JobList> {
  const info = useSessions.getState().byTab[tabId]?.info;
  if (!info) throw new Error(t('admin.notConnected'));
  const context = adminContext(info);
  let probe: JobsProbe;
  try {
    const [rows] = await readAll(tabId, [jobsProbeSql(context)]);
    probe = readJobsProbe(info.provider, rows);
  } catch {
    probe = { scheduler: 'unknown' };
  }
  // pg_cron absent de cette base : rien à lire.
  if (probe.missing) return { ...probe, jobs: [] };
  const [rows] = await readAll(tabId, [jobsSql(context, probe)]);
  return readJobs(info.provider, rows, probe);
}

/** Dernières exécutions d'une tâche. */
export async function loadJobRuns(tabId: string, job: ServerJob): Promise<JobRun[]> {
  const info = useSessions.getState().byTab[tabId]?.info;
  if (!info) throw new Error(t('admin.notConnected'));
  const sql = jobRunsSql(adminContext(info), job);
  if (!sql) return [];
  const [rows] = await readAll(tabId, [sql]);
  return readJobRuns(info.provider, rows);
}

/** Tablespaces, groupes de fichiers ou schémas, avec leurs fichiers (ou bases, ou tables). */
export async function loadStorage(tabId: string): Promise<StorageList> {
  const info = useSessions.getState().byTab[tabId]?.info;
  if (!info) throw new Error(t('admin.notConnected'));
  const context = adminContext(info);
  const groups = storageSql(context);
  const rows = await readAll(tabId, [...(groups ? [groups] : []), storageItemsSql(context)]);
  return readStorage(info.provider, groups ? rows[0] : [], rows[rows.length - 1]);
}

/** Script ou modèle ouvert tel quel dans une nouvelle feuille de l'onglet. */
export function openAdminTemplate(tabId: string, title: string, sql: string) {
  if (!sql) return;
  useTabs.getState().addSheet(tabId, { title, sql });
}

/**
 * Exécute un script d'administration : confirmé (secrets masqués), garde-fous de la connexion
 * (lecture seule, production), puis instructions une à une sur une session à part en
 * validation automatique (ALTER SYSTEM, sp_configure, CREATE LOGIN… refusent une transaction
 * ouverte), arrêt à la première erreur. L'historique garde le script sans ses secrets.
 * Rend `true` si tout est passé.
 */
export async function runAdminScript(
  tabId: string,
  title: string,
  script: AdminScript,
  options: { message?: string; danger?: boolean } = {},
): Promise<boolean> {
  const info = useSessions.getState().byTab[tabId]?.info;
  if (!info || !script.statements.length) return false;
  const shown = shownStatements(script);
  const ok = await new Promise<boolean>((resolve) =>
    confirm({
      title,
      message: options.message ?? t('admin.confirm', { count: shown.length }),
      confirm: t('admin.run'),
      danger: options.danger,
      script: { dialect: PROVIDER_DIALECTS[info.provider], statements: shown },
      onConfirm: () => resolve(true),
      onCancel: () => resolve(false),
    }),
  );
  if (!ok || !(await allowStatements(tabId, shown))) return false;

  const session = await fixSession(tabId, info.sessionId);
  if (!session) {
    notify.error(title, t('checkup.fix.transactionOpen'));
    return false;
  }
  const connectionId = connectionOf(tabId);
  try {
    for (const [i, sql] of script.statements.entries()) {
      const started = Date.now();
      const record = (ok: boolean) =>
        connectionId &&
        useHistory.getState().add(connectionId, {
          sql: maskSecrets(sql, script.secrets),
          ms: Date.now() - started,
          ok,
        });
      try {
        const outcome = await backend.execute(session.sessionId, sql, 1);
        if (outcome.resultId) void backend.releaseResult(outcome.resultId).catch(() => undefined);
        record(true);
      } catch (error) {
        record(false);
        notify.error(
          t('admin.failed', { title, index: i + 1, count: script.statements.length }),
          // Le message du serveur peut citer l'instruction : sans ses secrets.
          maskSecrets(errorText(error), script.secrets),
        );
        return false;
      }
    }
  } finally {
    if (session.own) void backend.closeSession(session.sessionId).catch(() => undefined);
  }
  notify.success(title, t('admin.done', { count: script.statements.length }));
  return true;
}

/** Script ouvert dans une nouvelle feuille, à relire (jamais pour un script à secrets). */
export function openAdminScript(tabId: string, title: string, script: AdminScript) {
  const info = useSessions.getState().byTab[tabId]?.info;
  if (!info || !script.statements.length || script.secrets?.length) return;
  useTabs.getState().addSheet(tabId, {
    title,
    sql: `${joinStatements(script.statements, PROVIDER_DIALECTS[info.provider])}\n`,
  });
}

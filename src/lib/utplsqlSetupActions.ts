// Assistant « Préparer les tests » (Oracle), côté actions : étapes enchaînées dans un onglet du
// compte d'administration, scripts visibles dans une feuille et suivis dans sa console
// (installation officielle d'utPLSQL, schéma de tests), connexion du schéma de tests
// enregistrée. Les mots de passe ne passent que par des variables secrètes (`runStatements`).

import { t } from '../i18n';
import { connectionById, useConnections } from '../store/connections';
import { useLayout } from '../store/layout';
import { useSessions } from '../store/sessions';
import { tabById, useTabs } from '../store/tabs';
import { errorText } from '../store/toasts';
import { ALL_ROWS, allRows, runStatements } from './actions';
import { backend } from './backend';
import { splitStatements } from './sql/split';
import type { ConnectionConfig, Row, SavedConnection, UtplsqlSource } from './types';
import { loadTests } from './utplsqlActions';
import {
  CONTAINER_SQL,
  installCheck,
  installCheckStatement,
  installDefines,
  installScript,
  precheckStatement,
  randomPassword,
  readPrecheck,
  setupProblem,
  testSchemaScript,
  TESTS_PASSWORD,
  type Precheck,
  type SetupProblem,
} from './utplsqlSetup';
import { showInSheet } from './worksheetActions';

/** Provenance des sources d'utPLSQL. */
export type SetupSource = { kind: 'download' } | { kind: 'path'; path: string };

/** Demande de l'assistant. */
export interface SetupRequest {
  /** Connexion de l'application (onglet d'où l'assistant est ouvert). */
  appConnectionId: string;
  /** Schéma de l'application. */
  app: string;
  /**
   * Connexion du compte d'administration (SYS AS SYSDBA ou DBA) ; `null` : nouvelle connexion
   * SYS AS SYSDBA sur le serveur de l'application, vérifiée puis enregistrée (`adminPassword`).
   */
  adminConnectionId: string | null;
  /** Mot de passe saisi dans l'assistant (nouvelle connexion, ou connexion sans mot de passe). */
  adminPassword?: string;
  source: SetupSource;
  /** Schéma d'utPLSQL (s'il faut l'installer). */
  owner: string;
  /** Tablespace des schémas créés ; vide : celui de l'application. */
  tablespace: string;
  tests: string;
  password: string;
  synonyms: boolean;
  /** Connexion du schéma de tests enregistrée (mot de passe au trousseau). */
  saveConnection: boolean;
}

export type SetupStep = 'connect' | 'check' | 'source' | 'install' | 'tests' | 'connection';
export type StepState = 'pending' | 'running' | 'done' | 'skipped' | 'failed';

/** Avancement d'une étape (texte de détail déjà traduit). */
export type StepReport = (step: SetupStep, state: StepState, detail?: string) => void;

/** Résultat : connexion des tests enregistrée (si demandée), onglet d'administration. */
export interface SetupResult {
  connection: SavedConnection | null;
  adminTabId: string;
}

/** Connexion d'administration enregistrée par l'assistant (reprise si l'on recommence). */
export type AdminSaved = (connectionId: string) => void;

/** Arrêt de l'assistant sur une étape (le détail est déjà affiché). */
class Stop extends Error {}

/** Instruction lue dans la session de l'onglet, toutes ses lignes. */
async function rows(tabId: string, sql: string): Promise<Row[]> {
  const info = await useSessions.getState().ensure(tabId);
  if (!info) throw new Stop();
  const outcome = await backend.execute(info.sessionId, sql, ALL_ROWS);
  try {
    return await allRows(outcome);
  } finally {
    if (outcome.resultId) void backend.releaseResult(outcome.resultId);
  }
}

/** Connexion « compte d'administration » proposée : celle de l'application, en SYS AS SYSDBA. */
export function adminDraft(app: SavedConnection): ConnectionConfig {
  return {
    ...copyOf(app),
    name: t('utplsqlSetup.adminName', { name: app.name }),
    username: 'SYS',
    privilege: 'sysdba',
    readOnly: false,
  };
}

/** Connexion du schéma de tests : le serveur de celle de l'application, un autre compte. */
export function testsDraft(app: SavedConnection, tests: string): ConnectionConfig {
  return {
    ...copyOf(app),
    name: t('utplsqlSetup.testsName', { name: app.name }),
    username: tests,
    privilege: null,
    readOnly: false,
  };
}

/** Copie d'une connexion enregistrée, prête à être enregistrée comme une nouvelle. */
function copyOf(app: SavedConnection): ConnectionConfig {
  const { hasPassword: _password, hasSshSecret: _ssh, ...config } = app;
  return { ...config, id: '', schema: null, schemaFilter: null, integrated: false };
}

/** Explication d'une préparation impossible (`setupProblem`). */
export function problemText(problem: SetupProblem, values: Record<string, string>): string {
  return t(`utplsqlSetup.problems.${problem}`, values);
}

/**
 * Prépare la base : connexion d'administration, état de la base, sources d'utPLSQL (si non
 * installé), installation, schéma de tests, connexion des tests. `null` : arrêt sur une étape
 * (son détail le dit) ; les scripts restent dans la feuille de l'onglet d'administration.
 */
export async function prepareTests(
  request: SetupRequest,
  report: StepReport,
  adminSaved?: AdminSaved,
): Promise<SetupResult | null> {
  let step: SetupStep = 'connect';
  const fail = (detail?: string): never => {
    report(step, 'failed', detail);
    throw new Stop();
  };
  try {
    // 1. Session du compte d'administration, dans son propre onglet.
    report(step, 'running');
    let adminId = request.adminConnectionId;
    if (!adminId) {
      // Nouvelle connexion SYS : vérifiée avant d'être enregistrée (un mauvais mot de passe
      // ne laisse pas de connexion inutilisable derrière lui).
      const app = connectionById(request.appConnectionId);
      if (!app) return fail();
      const draft = adminDraft(app);
      try {
        await backend.testConnection(draft, request.adminPassword ?? '');
        adminId = (await useConnections.getState().save(draft, request.adminPassword ?? '')).id;
      } catch (error) {
        return fail(errorDetail(error));
      }
      adminSaved?.(adminId);
    }
    // Onglet neuf, donc session neuve : les DDL valident implicitement la transaction de leur
    // session, jamais celle d'un onglet du même compte ouvert par l'utilisateur.
    const adminTabId = useTabs.getState().open(adminId, true);
    // Mot de passe saisi dans l'assistant : pas de fenêtre de mot de passe, qui prendrait la
    // place de l'assistant (une seule fenêtre à la fois).
    const info = await useSessions
      .getState()
      .ensure(adminTabId, request.adminPassword || undefined);
    if (!info) {
      // Refus de la session (mot de passe, réseau…) : son erreur, sinon « connexion impossible ».
      const error = useSessions.getState().byTab[adminTabId]?.error;
      // Onglet ouvert pour l'assistant, inutile sans session.
      useTabs.getState().close(adminTabId);
      fail(error ? errorDetail(error) : t('utplsqlSetup.notConnected'));
    }
    report(step, 'done', connectionById(adminId)?.name);

    // 2. État de la base : conteneur, schémas, utPLSQL déjà installé.
    step = 'check';
    report(step, 'running');
    const container = await rows(adminTabId, CONTAINER_SQL).then(
      (r) => (r[0]?.[0] === null || r[0]?.[0] === undefined ? null : String(r[0][0])),
      () => null,
    );
    let check: Precheck;
    try {
      const found = await rows(
        adminTabId,
        precheckStatement(request.app, request.tests, request.owner),
      );
      check = readPrecheck(found[0]);
    } catch (error) {
      return fail(t('utplsqlSetup.noDba', { error: errorDetail(error) }));
    }
    const problem = setupProblem(check, container, request.app, request.tests, true);
    if (problem)
      fail(
        problemText(problem, {
          app: request.app,
          owner: request.owner,
          container: container ?? '',
        }),
      );
    const tablespace = request.tablespace.trim().toUpperCase() || check.tablespace || 'USERS';
    report(
      step,
      'done',
      check.installed
        ? t('utplsqlSetup.alreadyInstalled', { owner: check.installed })
        : container
          ? t('utplsqlSetup.ready', { container })
          : undefined,
    );

    // 3 et 4. Sources puis installation officielle, sauf si utPLSQL est déjà là.
    let lock: string | null = null;
    if (check.installed) {
      report('source', 'skipped');
      report('install', 'skipped', t('utplsqlSetup.alreadyInstalled', { owner: check.installed }));
    } else {
      step = 'source';
      report(step, 'running');
      let source: UtplsqlSource;
      try {
        source =
          request.source.kind === 'download'
            ? await backend.utplsqlDownload()
            : await backend.utplsqlOpen(request.source.path);
      } catch (error) {
        return fail(errorDetail(error));
      }
      report(step, 'done', source.version ?? undefined);

      step = 'install';
      report(step, 'running');
      const script = installScript(source.dir, source.version, t('utplsqlSetup.installHeader'));
      showInSheet(adminTabId, { title: 'utPLSQL', sql: script });
      const sheetId = tabById(adminTabId)!.activeSheet;
      // Mot de passe aléatoire : le compte d'utPLSQL est verrouillé à la fin.
      const summary = await runStatements(
        adminTabId,
        sheetId,
        statementsOf(script),
        installDefines(request.owner, randomPassword(), tablespace),
      );
      const verified = installCheck(
        (await rows(adminTabId, installCheckStatement(request.owner)).catch(() => []))[0],
      );
      if (!summary || !verified.ok)
        fail(
          verified.invalid
            ? t('utplsqlSetup.invalidObjects', { count: verified.invalid, owner: request.owner })
            : t('utplsqlSetup.seeConsole'),
        );
      lock = request.owner;
      report(step, 'done', source.version ?? undefined);
    }

    // 5. Schéma de tests : création, droits, synonymes, verrouillage d'utPLSQL.
    step = 'tests';
    report(step, 'running');
    const testsScript = testSchemaScript(
      { app: request.app, tests: request.tests, tablespace, synonyms: request.synonyms, lock },
      {
        header: t('utplsqlSetup.testsHeader'),
        failed: t('utplsqlSetup.objectFailed'),
        summary: t('utplsqlSetup.summary'),
      },
    );
    showInSheet(adminTabId, { title: request.tests, sql: testsScript });
    const sheetId = tabById(adminTabId)!.activeSheet;
    const summary = await runStatements(adminTabId, sheetId, statementsOf(testsScript), {
      defines: { [TESTS_PASSWORD]: request.password },
      secrets: [TESTS_PASSWORD],
    });
    if (!summary || summary.stopped || summary.ok < summary.count)
      fail(t('utplsqlSetup.seeConsole'));
    report(
      step,
      'done',
      check.tests ? t('utplsqlSetup.testsUpdated') : t('utplsqlSetup.testsCreated'),
    );

    // 6. Connexion du schéma de tests (mot de passe au trousseau).
    step = 'connection';
    let connection: SavedConnection | null = null;
    const app = connectionById(request.appConnectionId);
    if (request.saveConnection && app) {
      report(step, 'running');
      const existing = useConnections
        .getState()
        .list.find(
          (c) =>
            c.provider === 'oracle' &&
            c.username.toUpperCase() === request.tests &&
            c.host === app.host &&
            c.port === app.port &&
            c.database === app.database &&
            (c.connectionString ?? '') === (app.connectionString ?? ''),
        );
      const draft = existing ? { ...existing } : testsDraft(app, request.tests);
      try {
        connection = await useConnections.getState().save(draft, request.password);
      } catch (error) {
        return fail(errorDetail(error));
      }
      report(step, 'done', connection.name);
    } else report(step, 'skipped');
    // Panneau des tests de l'onglet de l'application relu (utPLSQL désormais trouvé).
    for (const tab of useTabs.getState().tabs)
      if (tab.connectionId === request.appConnectionId) void loadTests(tab.id);
    return { connection, adminTabId };
  } catch (error) {
    if (!(error instanceof Stop)) report(step, 'failed', errorDetail(error));
    return null;
  }
}

/** Onglet de la connexion des tests ouvert, panneau des tests affiché. */
export function openTestsConnection(connectionId: string) {
  useTabs.getState().open(connectionId);
  useLayout.getState().show('tests');
}

// Scripts écrits ici : découpés selon leurs propres règles, quel que soit le réglage de la ligne vide.
const statementsOf = (script: string) =>
  splitStatements(script, 'plsql', { blankLines: true }).map((s) => s.text);

/** Erreur du moteur traduite (code, sujet, détail). */
const errorDetail = (error: unknown) => errorText(error);

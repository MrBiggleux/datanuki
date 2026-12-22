// Tests utPLSQL, côté actions : version et suites du schéma courant lues dans la session de
// l'onglet ; exécution nommée (`utplsql`) qui part sur une connexion de plus quand la feuille
// occupe la sienne, annulable seule ; résultats fusionnés avec ceux des exécutions précédentes.

import { isEngineError } from '../i18n/errors';
import { connectionById } from '../store/connections';
import { useSessions } from '../store/sessions';
import { tabById } from '../store/tabs';
import { notify } from '../store/toasts';
import { useTree } from '../store/tree';
import { unitTestsOf, useUnitTests } from '../store/unitTests';
import { t } from '../i18n';
import { ALL_ROWS, allRows, openSource } from './actions';
import { backend } from './backend';
import type { Row } from './types';
import { useLayout } from '../store/layout';
import {
  detectInstall,
  failedTests,
  INSTALL_SQL,
  junitReport,
  procedureOffset,
  readRun,
  readV2Output,
  reportText,
  runStatement,
  suiteTree,
  SUITE_LEVELS,
  suitesForPackage,
  suitesStatement,
  testsOf,
  v2RunStatement,
  v2SuitesStatement,
  v2Tree,
  versionStatement,
  type UtInstall,
  type UtItem,
  type UtResult,
  ACCOUNT_SQL,
  ACCOUNT_SQL_LEGACY,
  SQL_DEVELOPER_SQL,
  diagnoseMissing,
  type UtMissing,
} from './utplsql';

/** Nom de l'exécution des tests dans la session (annulation sans toucher aux feuilles). */
const RUN = 'utplsql';

/** Schéma dont on lit les tests : celui choisi dans l'onglet, sinon celui du compte. */
export function ownerOf(tabId: string): string | null {
  const tab = tabById(tabId);
  if (tab?.schema) return tab.schema;
  const schemas = useTree.getState().byTab[tabId]?.schemas?.items ?? [];
  const fallback = schemas.find((s) => s.isDefault)?.name;
  if (fallback) return fallback;
  const connection = tab?.connectionId ? connectionById(tab.connectionId) : undefined;
  return connection?.schema || connection?.username || null;
}

/**
 * Instruction lue dans la session de l'onglet, toutes ses lignes (le moteur n'envoie que la
 * première page) ; son résultat est libéré aussitôt lu.
 */
async function query(tabId: string, sql: string, run?: string) {
  const info = await useSessions.getState().ensure(tabId);
  if (!info) throw new Error('session');
  const outcome = await backend.execute(info.sessionId, sql, ALL_ROWS, undefined, run);
  try {
    return { ...outcome, rows: await allRows(outcome) };
  } finally {
    if (outcome.resultId) void backend.releaseResult(outcome.resultId);
  }
}

/**
 * Pourquoi utPLSQL n'est pas trouvé : compte et conteneur de la session (le conteneur avant la
 * 12c n'existe pas : le nom de la base), synonyme sans package (droit manquant), référentiel de
 * tests de SQL Developer. Chaque lecture est facultative : ce qui échoue est laissé de côté.
 */
async function diagnose(tabId: string, installRows: Row[]): Promise<UtMissing> {
  const rows = async (...statements: string[]) => {
    for (const sql of statements) {
      try {
        return (await query(tabId, sql)).rows;
      } catch {
        // Instruction suivante (CON_NAME inconnu avant la 12c).
      }
    }
    return [];
  };
  return diagnoseMissing(
    installRows,
    await rows(ACCOUNT_SQL, ACCOUNT_SQL_LEGACY),
    await rows(SQL_DEVELOPER_SQL),
  );
}

/**
 * Version d'utPLSQL puis suites du schéma (`owner` : un autre que celui de l'onglet, pour un
 * package choisi dans l'arborescence) ; « absent » quand utPLSQL n'est pas installé.
 */
export async function loadTests(tabId: string, owner = ownerOf(tabId)) {
  const store = useUnitTests.getState();
  if (!owner) return;
  store.patch(tabId, { status: 'loading', owner, error: undefined });
  // Installation cherchée dans ALL_OBJECTS : v3 ou v2, dans quel schéma (avec ou sans
  // synonymes publics).
  // Une erreur de cette lecture (session coupée…) est montrée telle quelle : elle ne doit pas
  // passer pour un utPLSQL absent.
  let installRows: Row[];
  try {
    installRows = (await query(tabId, INSTALL_SQL)).rows;
  } catch (error) {
    store.patch(tabId, {
      status: 'error',
      tree: [],
      install: undefined,
      missing: undefined,
      error,
    });
    return;
  }
  const install = detectInstall(installRows);
  if (!install) {
    store.patch(tabId, {
      status: 'missing',
      tree: [],
      install: undefined,
      missing: await diagnose(tabId, installRows),
    });
    return;
  }
  let version: string | undefined;
  try {
    version = String((await query(tabId, versionStatement(install))).rows[0]?.[0] ?? '');
  } catch {
    // Version illisible (droit EXECUTE manquant…) : la suite le dira si elle échoue aussi.
    version = undefined;
  }
  if (install.flavor === 'v2') {
    try {
      const outcome = await query(tabId, v2SuitesStatement(owner));
      store.patch(tabId, {
        status: 'ready',
        version: version ? `v2 ${version}` : 'v2',
        install,
        tree: v2Tree(owner, outcome.rows),
      });
    } catch (error) {
      store.patch(tabId, { status: 'error', version, install, error });
    }
    return;
  }
  // Colonnes des versions récentes d'abord ; une colonne inconnue d'une version plus ancienne
  // (TAGS, DISABLED_REASON) fait passer au niveau suivant.
  let error: unknown;
  for (const level of SUITE_LEVELS) {
    try {
      const outcome = await query(tabId, suitesStatement(owner, level, install));
      store.patch(tabId, {
        status: 'ready',
        version,
        install,
        tree: suiteTree(outcome.columns, outcome.rows),
      });
      return;
    } catch (e) {
      error = e;
    }
  }
  store.patch(tabId, { status: 'error', version, install, error });
}

/**
 * Exécute des suites, contextes ou tests ; tout le schéma sans élément. Le tag choisi dans le
 * panneau limite l'exécution à ses tests.
 */
export async function runTests(tabId: string, items: UtItem[]) {
  const state = unitTestsOf(tabId);
  if (state.running.length) return;
  const owner = items[0]?.owner || state.owner;
  // Tout le schéma : exécuté par son nom, l'arbre entier « en cours ».
  const paths = items.map((i) => i.path);
  const shown = paths.length ? paths : state.tree.map((i) => i.path);
  const tags = state.tag.trim();
  if (!owner || !shown.length) return;
  const store = useUnitTests.getState();
  // Résultats des éléments relancés effacés : leur état « en cours » se voit dans l'arbre.
  const kept = Object.fromEntries(
    Object.entries(state.results).filter(([path]) => !shown.some((p) => covers(p, path))),
  );
  store.patch(tabId, { running: shown, results: kept });
  const install = state.install;
  if (install?.flavor === 'v2') {
    await runV2(tabId, install, owner, items.length ? items : state.tree);
    return;
  }
  try {
    // v3 sans rapport en temps réel (3.0) : résultats illisibles, dit plutôt que muet.
    if (install && !install.realtime) throw new Error(t('unitTests.tooOld'));
    const outcome = await query(tabId, runStatement(owner, paths, tags, install), RUN);
    const run = readRun(reportText(outcome.rows));
    store.patch(tabId, {
      results: { ...unitTestsOf(tabId).results, ...run.results },
      last: { summary: run.summary, paths: shown, at: Date.now() },
    });
  } catch (error) {
    if (!(isEngineError(error) && error.code === 'cancelled'))
      notify.error(t('unitTests.runFailed'), error);
  } finally {
    store.patch(tabId, { running: [] });
  }
}

/**
 * utPLSQL v2 : un appel par package de test (une procédure seule pour un test choisi), les
 * résultats lus dans la sortie DBMS_OUTPUT.
 */
async function runV2(tabId: string, install: UtInstall, owner: string, items: UtItem[]) {
  const store = useUnitTests.getState();
  const suites = unitTestsOf(tabId).tree;
  // Par package : tous ses tests, ou ceux choisis.
  const plan = new Map<string, { suite: UtItem; tests: UtItem[] | null }>();
  for (const item of items) {
    const suite = suites.find((s) => s.object === item.object);
    if (!suite) continue;
    const entry = plan.get(suite.object) ?? { suite, tests: [] };
    if (item.kind === 'suite') entry.tests = null;
    else if (entry.tests) entry.tests.push(...testsOf(item));
    plan.set(suite.object, entry);
  }
  const results: Record<string, UtResult> = {};
  let summary: UtResult | null = null;
  try {
    for (const { suite, tests } of plan.values()) {
      const runs = tests
        ? tests.map((test) => ({ test, part: { ...suite, children: [test] } }))
        : [];
      if (!tests) runs.push({ test: suite, part: suite });
      for (const { test, part } of runs) {
        const sql = v2RunStatement(install, owner, suite.object, tests ? test.name : undefined);
        const outcome = await query(tabId, sql, RUN);
        const run = readV2Output(outcome.messages, part);
        Object.assign(results, run.results);
        summary = run.summary;
        store.patch(tabId, { results: { ...unitTestsOf(tabId).results, ...run.results } });
      }
    }
    store.patch(tabId, {
      last: {
        summary: plan.size === 1 ? summary : null,
        paths: items.map((i) => i.path),
        at: Date.now(),
      },
    });
  } catch (error) {
    if (!(isEngineError(error) && error.code === 'cancelled'))
      notify.error(t('unitTests.runFailed'), error);
  } finally {
    store.patch(tabId, { running: [] });
  }
}

/** Le chemin `path` est sous `parent` (ou est lui). */
export const covers = (parent: string, path: string) =>
  path === parent || path.startsWith(`${parent}.`);

export async function cancelTests(tabId: string) {
  const sessionId = useSessions.getState().byTab[tabId]?.info?.sessionId;
  if (sessionId) await backend.cancel(sessionId, RUN).catch(() => undefined);
}

/** Ouvre le package d'un test (ou d'une suite), curseur sur la procédure du test. */
export function openTest(tabId: string, item: UtItem) {
  if (!item.object) return;
  void openSource(
    tabId,
    { schema: item.owner, name: item.object, kind: 'package' },
    item.kind === 'test' ? { at: (sql) => procedureOffset(sql, item.name) } : {},
  );
}

/** Relance les tests en échec ou en erreur à la dernière exécution. */
export function runFailed(tabId: string) {
  const state = unitTestsOf(tabId);
  const failed = failedTests(state.tree, state.results);
  if (failed.length) void runTests(tabId, failed);
}

/**
 * Tests d'un package (menu de l'arborescence, barre d'une feuille qui montre son code) : le
 * package lui-même s'il est une suite, sinon ses packages de tests (`TEST_NOM`…) ; le panneau
 * Tests s'affiche, les suites du schéma du package y sont lues au besoin.
 */
export async function runPackageTests(tabId: string, schema: string, name: string) {
  useLayout.getState().show('tests');
  let state = unitTestsOf(tabId);
  if (state.status !== 'ready' || state.owner.toUpperCase() !== schema.toUpperCase()) {
    await loadTests(tabId, schema);
    state = unitTestsOf(tabId);
  }
  if (state.status !== 'ready') return;
  const suites = suitesForPackage(state.tree, schema, name);
  if (!suites.length) {
    notify.flash(t('unitTests.noSuite', { name }));
    return;
  }
  useUnitTests.getState().patch(tabId, { selected: suites[0].path });
  await runTests(tabId, suites);
}

/** Enregistre la dernière exécution en JUnit XML (intégration continue, rapports). */
export async function exportJunit(tabId: string) {
  const state = unitTestsOf(tabId);
  const path = await backend.pickSavePath(
    t('unitTests.export'),
    `utplsql-${state.owner.toLowerCase() || 'tests'}.xml`,
    'xml',
  );
  if (!path) return;
  try {
    const xml = junitReport(state.tree, state.results);
    await backend.writeBinaryFile(path, new TextEncoder().encode(xml));
    notify.flash(t('unitTests.exported'));
  } catch (error) {
    notify.error(t('unitTests.export'), error);
  }
}

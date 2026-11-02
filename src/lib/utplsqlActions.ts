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
import { useLayout } from '../store/layout';
import {
  failedTests,
  junitReport,
  procedureOffset,
  readRun,
  reportText,
  runStatement,
  suiteTree,
  SUITE_LEVELS,
  suitesForPackage,
  suitesStatement,
  UT_VERSION_SQL,
  type UtItem,
} from './utplsql';

/** Nom de l'exécution des tests dans la session (annulation sans toucher aux feuilles). */
const RUN = 'utplsql';

/** Schéma dont on lit les tests : celui choisi dans l'onglet, sinon celui du compte. */
function ownerOf(tabId: string): string | null {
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
 * Version d'utPLSQL puis suites du schéma (`owner` : un autre que celui de l'onglet, pour un
 * package choisi dans l'arborescence) ; « absent » quand utPLSQL n'est pas installé.
 */
export async function loadTests(tabId: string, owner = ownerOf(tabId)) {
  const store = useUnitTests.getState();
  if (!owner) return;
  store.patch(tabId, { status: 'loading', owner, error: undefined });
  let version: string | undefined;
  try {
    version = String((await query(tabId, UT_VERSION_SQL)).rows[0]?.[0] ?? '');
  } catch {
    // ut.version() inconnu (ORA-00904, PLS-00201) : utPLSQL n'est pas installé, ou pas accordé.
    store.patch(tabId, { status: 'missing', tree: [] });
    return;
  }
  // Colonnes des versions récentes d'abord ; une colonne inconnue d'une version plus ancienne
  // (TAGS, DISABLED_REASON) fait passer au niveau suivant.
  let error: unknown;
  for (const level of SUITE_LEVELS) {
    try {
      const outcome = await query(tabId, suitesStatement(owner, level));
      store.patch(tabId, {
        status: 'ready',
        version,
        tree: suiteTree(outcome.columns, outcome.rows),
      });
      return;
    } catch (e) {
      error = e;
    }
  }
  store.patch(tabId, { status: 'error', version, error });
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
  try {
    const outcome = await query(tabId, runStatement(owner, paths, tags), RUN);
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
    item.kind === 'test' ? (sql) => procedureOffset(sql, item.name) : undefined,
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

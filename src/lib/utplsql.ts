// Tests unitaires PL/SQL avec utPLSQL (v3) : requêtes de détection, de découverte des suites
// (`ut_runner.get_suites_info`) et d'exécution (`ut.run` avec `ut_realtime_reporter`), arbre
// des suites et lecture des résultats. Les résultats arrivent en documents XML (un par
// évènement : pre-run, post-test, post-suite, post-run), jamais du texte libre à deviner.
// Module testé (`utplsql.test.ts`, sur une sortie réelle d'Oracle 23 avec utPLSQL 3.2.3).

import type { ColumnMeta, Row } from './types';
import { elements, find, parseXml, type XmlNode } from './xml';

/** Version d'utPLSQL installée (erreur ORA-00904 / PLS-00201 si elle ne l'est pas). */
/**
 * Où utPLSQL est installé : ses objets visibles du compte (packages, types, synonymes), v3
 * (UT_RUNNER) comme v2 (UTPLSQL). Une installation sans synonymes publics (schéma UT3 accordé
 * à quelques comptes) n'est trouvée qu'ainsi.
 */
export const INSTALL_SQL = `SELECT owner, object_name, object_type FROM all_objects
WHERE object_name IN ('UT', 'UT_RUNNER', 'UT_REALTIME_REPORTER', 'UTPLSQL', 'UTASSERT')
  AND object_type IN ('PACKAGE', 'TYPE', 'SYNONYM')`;

/** Installation trouvée : génération (v3 : annotations ; v2 : packages UT_…) et schéma. */
export interface UtInstall {
  flavor: 'v3' | 'v2';
  /** Schéma propriétaire des objets d'utPLSQL (UT3, UTP…), toujours cité dans les appels. */
  schema: string;
  /** v3 : rapport en temps réel disponible (3.1 et suivantes). */
  realtime: boolean;
}

/** Installation d'utPLSQL d'après les lignes d'`INSTALL_SQL` ; `null` : rien de visible. */
export function detectInstall(rows: Row[]): UtInstall | null {
  const found = rows.map((r) => ({
    owner: String(r[0] ?? ''),
    name: String(r[1] ?? '').toUpperCase(),
    type: String(r[2] ?? '').toUpperCase(),
  }));
  const owner = (name: string, type: string) =>
    found.find((o) => o.name === name && o.type === type && o.owner !== 'PUBLIC')?.owner;
  const v3 = owner('UT_RUNNER', 'PACKAGE') ?? owner('UT', 'PACKAGE');
  if (v3)
    return {
      flavor: 'v3',
      schema: v3,
      realtime: found.some((o) => o.name === 'UT_REALTIME_REPORTER' && o.type === 'TYPE'),
    };
  const v2 = owner('UTPLSQL', 'PACKAGE');
  return v2 ? { flavor: 'v2', schema: v2, realtime: false } : null;
}

/** Compte et conteneur de la session (12c et suivantes : CON_NAME, la base pluggable). */
export const ACCOUNT_SQL = `SELECT user, sys_context('USERENV', 'CON_NAME') FROM dual`;
/** Même chose avant la 12c (pas de conteneur : le nom de la base). */
export const ACCOUNT_SQL_LEGACY = `SELECT user, sys_context('USERENV', 'DB_NAME') FROM dual`;

/**
 * Référentiel des tests unitaires de SQL Developer (tables UT_TEST, UT_TEST_IMPL…), qu'on
 * prend facilement pour utPLSQL à cause du préfixe UT_ : un autre outil, dont SQL Developer
 * exécute lui-même les tests.
 */
export const SQL_DEVELOPER_SQL = `SELECT owner FROM all_objects
WHERE object_name = 'UT_TEST_IMPL' AND object_type = 'TABLE'`;

/** Pourquoi utPLSQL n'est pas trouvé, pour le dire précisément. */
export interface UtMissing {
  /**
   * `not-installed` : aucun objet d'utPLSQL visible ; `no-access` : un synonyme vers utPLSQL
   * est visible, mais pas son package (droit EXECUTE manquant).
   */
  reason: 'not-installed' | 'no-access';
  /** Compte de la session, et son conteneur (ou sa base avant la 12c), s'ils ont pu être lus. */
  account?: string;
  container?: string;
  /** Schéma qui contient le référentiel de tests de SQL Developer, s'il y en a un de visible. */
  sqlDeveloper?: string;
}

/**
 * Diagnostic d'une installation introuvable, d'après les lignes d'`INSTALL_SQL` (sans package
 * d'utPLSQL), celles d'`ACCOUNT_SQL` et celles de `SQL_DEVELOPER_SQL`.
 */
export function diagnoseMissing(
  installRows: Row[],
  accountRows: Row[],
  sqlDeveloperRows: Row[],
): UtMissing {
  // ALL_OBJECTS montre les synonymes publics même sans droit sur leur cible : un synonyme
  // d'utPLSQL sans son package, c'est un utPLSQL installé mais pas accordé à ce compte.
  const synonym = installRows.some(
    (r) =>
      String(r[2] ?? '').toUpperCase() === 'SYNONYM' &&
      ['UT', 'UT_RUNNER', 'UTPLSQL'].includes(String(r[1] ?? '').toUpperCase()),
  );
  const text = (value: unknown) =>
    value === null || value === undefined || value === '' ? undefined : String(value);
  const sqlDeveloper = sqlDeveloperRows.map((r) => text(r[0])).find(Boolean);
  return {
    reason: synonym ? 'no-access' : 'not-installed',
    account: text(accountRows[0]?.[0]),
    container: text(accountRows[0]?.[1]),
    ...(sqlDeveloper && { sqlDeveloper }),
  };
}

/** Nom qualifié d'un objet d'utPLSQL (`"UT3".ut`). */
const qualified = (install: UtInstall | undefined, name: string) =>
  install ? `${quoteName(install.schema)}.${name}` : name;

const quoteName = (name: string) => `"${name.replace(/"/g, '""')}"`;

/** Version d'utPLSQL (v3 : `ut.version()`, v2 : `utplsql.version`). */
export function versionStatement(install?: UtInstall): string {
  return install?.flavor === 'v2'
    ? `SELECT ${qualified(install, 'utplsql.version')} AS version FROM dual`
    : `SELECT ${qualified(install, 'ut.version()')} AS version FROM dual`;
}

export const UT_VERSION_SQL = versionStatement();

export type UtKind = 'logical' | 'suite' | 'context' | 'test';

/** Élément de l'arbre : suite logique (`--%suitepath`), package de tests, contexte ou test. */
export interface UtItem {
  /** Chemin de la suite (`hr.payroll.test_salary.raise_ten`), identifiant de l'élément. */
  path: string;
  kind: UtKind;
  /** Nom (procédure, package, contexte) ; `description` : texte de l'annotation. */
  name: string;
  description: string | null;
  owner: string;
  /** Package qui porte l'élément (vide pour une suite logique). */
  object: string;
  /** Ligne de l'annotation dans la spécification du package. */
  line: number | null;
  disabled: boolean;
  disabledReason: string | null;
  /** Tags de l'élément (`--%tags`), sans ceux hérités de ses suites. */
  tags: string[];
  children: UtItem[];
}

const literal = (text: string) => `'${text.replace(/'/g, "''")}'`;

/** Colonnes de `get_suites_info` présentes depuis utPLSQL 3.1. */
const SUITE_COLUMNS = [
  'object_owner',
  'object_name',
  'item_name',
  'item_description',
  'item_type',
  'item_line_no',
  'path',
  'disabled_flag',
];

/**
 * Colonnes lues, des versions récentes aux plus anciennes : `TAGS` (liste séparée par des
 * virgules en 3.2), `DISABLED_REASON` (3.1.11), puis le socle. Un essai qui échoue (colonne
 * inconnue, collection illisible) passe au niveau suivant.
 */
export const SUITE_LEVELS = ['tags', 'reason', 'base'] as const;
export type SuiteLevel = (typeof SUITE_LEVELS)[number];

/** Suites et tests d'un schéma, colonnes nommées selon le niveau. */
export function suitesStatement(
  owner: string,
  level: SuiteLevel = 'tags',
  install?: UtInstall,
): string {
  const columns = [
    ...SUITE_COLUMNS,
    ...(level === 'base' ? [] : ['disabled_reason']),
    ...(level === 'tags' ? ['tags'] : []),
  ];
  return `SELECT ${columns.join(', ')} FROM TABLE(${qualified(install, 'ut_runner')}.get_suites_info(${literal(owner.toUpperCase())}, NULL))`;
}

/**
 * Exécution de suites, contextes ou tests (`SCHEMA:chemin`), ou de tout le schéma sans
 * chemin ; un rapport par évènement. La
 * fonction `ut.run` s'exécute dans une transaction autonome annulée à la fin : la transaction
 * de la feuille n'est pas touchée. `tags` : seuls les tests de ces tags (`--%tags`, expression
 * d'utPLSQL : `fast,smoke`, `-slow`…).
 */
export function runStatement(
  owner: string,
  paths: string[],
  tags = '',
  install?: UtInstall,
): string {
  // Sans chemin : tout le schéma, par son nom (un chemin sans test du tag demandé ferait
  // échouer l'exécution : ORA-20204).
  const list = paths.length
    ? paths.map((p) => literal(`${owner.toUpperCase()}:${p}`)).join(', ')
    : literal(owner.toUpperCase());
  const filter = tags.trim() ? `, a_tags => ${literal(tags.trim())}` : '';
  const q = (name: string) => qualified(install, name);
  return `SELECT * FROM TABLE(${q('ut')}.run(${q('ut_varchar2_list')}(${list}), ${q('ut_realtime_reporter')}()${filter}))`;
}

const KINDS: Record<string, UtKind> = {
  UT_LOGICAL_SUITE: 'logical',
  UT_SUITE: 'suite',
  UT_SUITE_CONTEXT: 'context',
  UT_TEST: 'test',
};

/** Parent d'un chemin : le plus long préfixe connu (`a.b.c` → `a.b`, sinon `a`). */
function parentOf(path: string, known: Map<string, UtItem>): UtItem | undefined {
  let at = path.lastIndexOf('.');
  while (at > 0) {
    const parent = known.get(path.slice(0, at));
    if (parent) return parent;
    at = path.lastIndexOf('.', at - 1);
  }
  return undefined;
}

/** Arbre des suites, dans l'ordre de `get_suites_info` (ordre des annotations). */
export function suiteTree(columns: ColumnMeta[], rows: Row[]): UtItem[] {
  const index = (name: string) => columns.findIndex((c) => c.name.toUpperCase() === name);
  const at = {
    owner: index('OBJECT_OWNER'),
    object: index('OBJECT_NAME'),
    name: index('ITEM_NAME'),
    description: index('ITEM_DESCRIPTION'),
    type: index('ITEM_TYPE'),
    line: index('ITEM_LINE_NO'),
    path: index('PATH'),
    disabled: index('DISABLED_FLAG'),
    reason: index('DISABLED_REASON'),
    tags: index('TAGS'),
  };
  const text = (row: Row, i: number) => (i >= 0 && row[i] !== null ? String(row[i]) : null);
  const roots: UtItem[] = [];
  const known = new Map<string, UtItem>();
  for (const row of rows) {
    const path = text(row, at.path);
    const kind = KINDS[text(row, at.type)?.toUpperCase() ?? ''];
    if (!path || !kind || known.has(path)) continue;
    const line = Number(text(row, at.line));
    const item: UtItem = {
      path,
      kind,
      name: text(row, at.name) ?? path.split('.').pop()!,
      description: text(row, at.description),
      owner: text(row, at.owner) ?? '',
      object: kind === 'logical' ? '' : (text(row, at.object) ?? ''),
      line: Number.isFinite(line) && line > 0 ? line : null,
      disabled: Number(text(row, at.disabled)) === 1,
      disabledReason: text(row, at.reason),
      tags: (text(row, at.tags) ?? '')
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean),
      children: [],
    };
    known.set(path, item);
    const parent = parentOf(path, known);
    (parent ? parent.children : roots).push(item);
  }
  return roots;
}

/** Tous les tests sous un élément (lui compris). */
export function testsOf(item: UtItem): UtItem[] {
  return item.kind === 'test' ? [item] : item.children.flatMap(testsOf);
}

/** Libellé d'un élément : sa description, sinon son nom. */
export const itemLabel = (item: UtItem) => item.description?.trim() || item.name;

/* ── Résultats ───────────────────────────────────────────────────────────── */

export type UtStatus = 'success' | 'failure' | 'error' | 'disabled';

export interface UtCounter {
  disabled: number;
  success: number;
  failure: number;
  error: number;
  warning: number;
}

export interface UtExpectation {
  description: string | null;
  message: string;
  /** Appel de l'expectation (`at "HR.TEST_SALARY.RAISE_ROUNDS", line 8 …`). */
  caller: string | null;
}

/** Résultat d'un test ou d'une suite (compteurs de ses tests). */
export interface UtResult {
  status: UtStatus;
  /** Durée en secondes. */
  seconds: number;
  counter: UtCounter;
  expectations: UtExpectation[];
  errorStack: string | null;
  serverOutput: string | null;
  warnings: string | null;
}

export interface UtRun {
  /** Résultats par chemin (tests et suites). */
  results: Record<string, UtResult>;
  /** Résumé de l'exécution entière (évènement post-run). */
  summary: UtResult | null;
  /** Nombre de tests annoncé au départ (pre-run). */
  total: number;
}

const ZERO: UtCounter = { disabled: 0, success: 0, failure: 0, error: 0, warning: 0 };

export function statusOf(counter: UtCounter): UtStatus {
  if (counter.error > 0) return 'error';
  if (counter.failure > 0) return 'failure';
  if (counter.success === 0 && counter.disabled > 0) return 'disabled';
  return 'success';
}

const textOf = (node: XmlNode | undefined): string | null => {
  if (!node) return null;
  const value = node.children
    .map((c) => (typeof c === 'string' ? c : textOf(c)))
    .join('')
    .trim();
  return value || null;
};

const child = (node: XmlNode, name: string) => elements(node, name)[0];

function readResult(node: XmlNode): UtResult {
  const counterNode = child(node, 'counter');
  const counter = { ...ZERO };
  if (counterNode)
    for (const key of Object.keys(ZERO) as (keyof UtCounter)[])
      counter[key] = Number(textOf(child(counterNode, key))) || 0;
  const failed = child(node, 'failedExpectations');
  return {
    status: statusOf(counter),
    seconds: Number(textOf(child(node, 'executionTime'))) || 0,
    counter,
    expectations: failed
      ? elements(failed, 'expectation').map((e) => ({
          description: textOf(child(e, 'description')),
          message: textOf(child(e, 'message')) ?? '',
          caller: textOf(child(e, 'caller')),
        }))
      : [],
    errorStack: textOf(child(node, 'errorStack')),
    serverOutput: textOf(child(node, 'serverOutput')),
    warnings: textOf(child(node, 'warnings')),
  };
}

/**
 * Lignes rendues par `ut.run` (une ou plusieurs par évènement : un document de plus de 4 000
 * caractères est découpé à ses fins de ligne) rassemblées en texte.
 */
export const reportText = (rows: Row[]) => rows.map((r) => String(r[0] ?? '')).join('\n');

/** Résultats d'une exécution, lus évènement par évènement. */
export function readRun(text: string): UtRun {
  const run: UtRun = { results: {}, summary: null, total: 0 };
  for (const doc of text.split(/<\?xml[^>]*\?>/)) {
    if (!doc.trim()) continue;
    const event = find(parseXml(doc), 'event');
    if (!event) continue;
    const type = event.attrs.type;
    if (type === 'pre-run') {
      run.total = Number(textOf(child(event, 'totalNumberOfTests'))) || 0;
    } else if (type === 'post-test' || type === 'post-suite') {
      const node = child(event, type === 'post-test' ? 'test' : 'suite');
      if (node?.attrs.id) run.results[node.attrs.id] = readResult(node);
    } else if (type === 'post-run') {
      const node = child(event, 'run');
      if (node) run.summary = readResult(node);
    }
  }
  return run;
}

/** Ligne de la procédure de test dans le code (spécification puis corps) : sa déclaration dans le corps. */
export function procedureOffset(source: string, procedure: string): number | null {
  const pattern = new RegExp(`\\bprocedure\\s+"?${procedure.replace(/\W/g, '')}"?\\b`, 'gi');
  const body = source.search(/\bpackage\s+body\b/i);
  let found: number | null = null;
  for (const match of source.matchAll(pattern)) {
    if (body < 0 || match.index >= body) return match.index;
    found ??= match.index;
  }
  return found;
}

/* ── Choix des tests ──────────────────────────────────────────────────────── */

/** Tests en échec ou en erreur à la dernière exécution, dans l'ordre de l'arbre. */
export function failedTests(tree: UtItem[], results: Record<string, UtResult>): UtItem[] {
  return tree
    .flatMap(testsOf)
    .filter((t) => ['failure', 'error'].includes(results[t.path]?.status ?? ''));
}

/** Tous les tags de l'arbre, triés. */
export function allTags(tree: UtItem[]): string[] {
  const out = new Set<string>();
  const walk = (items: UtItem[]) =>
    items.forEach((i) => {
      i.tags.forEach((tag) => out.add(tag));
      walk(i.children);
    });
  walk(tree);
  return [...out].sort((a, b) => a.localeCompare(b));
}

/**
 * Arbre réduit aux éléments d'un tag : ceux qui le portent (avec tout leur contenu, les tags
 * d'une suite valant pour ses tests) et leurs parents.
 */
export function withTag(tree: UtItem[], tag: string): UtItem[] {
  const wanted = tag.trim().toLowerCase();
  if (!wanted) return tree;
  return tree.flatMap((item): UtItem[] => {
    if (item.tags.some((t) => t.toLowerCase() === wanted)) return [item];
    const children = withTag(item.children, tag);
    return children.length ? [{ ...item, children }] : [];
  });
}

/**
 * Suites à exécuter pour un package : lui-même s'il en est une, sinon ses packages de tests
 * selon les noms usuels (`TEST_NOM`, `UT_NOM`, `NOM_TEST`, `TST_NOM`).
 */
export function suitesForPackage(tree: UtItem[], owner: string, name: string): UtItem[] {
  const suites: UtItem[] = [];
  const walk = (items: UtItem[]) =>
    items.forEach((i) => {
      if (i.kind === 'suite') suites.push(i);
      else walk(i.children);
    });
  walk(tree);
  const same = (a: string, b: string) => a.toUpperCase() === b.toUpperCase();
  const ofOwner = suites.filter((s) => same(s.owner, owner));
  const itself = ofOwner.filter((s) => same(s.object, name));
  if (itself.length) return itself;
  const names = [`TEST_${name}`, `UT_${name}`, `${name}_TEST`, `TST_${name}`];
  return ofOwner.filter((s) => names.some((n) => same(s.object, n)));
}

/* ── Rapport JUnit ────────────────────────────────────────────────────────── */

const xmlText = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    // Caractères de contrôle interdits en XML 1.0 (sauf tabulation et fins de ligne).
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

const seconds = (value: number) => value.toFixed(3);

/**
 * Rapport JUnit XML des tests exécutés (un `testsuite` par package de tests, ses contextes
 * compris), lisible par les outils d'intégration continue et les rapports de tests.
 */
export function junitReport(tree: UtItem[], results: Record<string, UtResult>): string {
  const suites: UtItem[] = [];
  const walk = (items: UtItem[]) =>
    items.forEach((i) => (i.kind === 'suite' ? suites.push(i) : walk(i.children)));
  walk(tree);
  const blocks: string[] = [];
  const total = { tests: 0, failures: 0, errors: 0, skipped: 0, time: 0 };
  for (const suite of suites) {
    const tests = testsOf(suite).filter((t) => results[t.path]);
    if (!tests.length) continue;
    const count = (status: UtStatus) =>
      tests.filter((t) => results[t.path].status === status).length;
    const time = tests.reduce((sum, t) => sum + results[t.path].seconds, 0);
    const failures = count('failure');
    const errors = count('error');
    const skipped = count('disabled');
    total.tests += tests.length;
    total.failures += failures;
    total.errors += errors;
    total.skipped += skipped;
    total.time += time;
    const cases = tests.map((test) => {
      const r = results[test.path];
      const parent = test.path.slice(0, test.path.lastIndexOf('.'));
      const open = `    <testcase classname="${xmlText(parent)}" name="${xmlText(itemLabel(test))}" time="${seconds(r.seconds)}"`;
      const body: string[] = [];
      if (r.status === 'disabled') body.push('      <skipped/>');
      for (const e of r.status === 'failure' ? r.expectations : [])
        body.push(
          `      <failure message="${xmlText(e.message)}">${xmlText([e.description, e.message, e.caller].filter(Boolean).join('\n'))}</failure>`,
        );
      if (r.status === 'failure' && !r.expectations.length)
        body.push(`      <failure message="${xmlText(r.errorStack ?? '')}"/>`);
      if (r.status === 'error') {
        const stack = r.errorStack ?? '';
        body.push(
          `      <error message="${xmlText(stack.split('\n')[0] ?? '')}">${xmlText(stack)}</error>`,
        );
      }
      if (r.serverOutput) body.push(`      <system-out>${xmlText(r.serverOutput)}</system-out>`);
      return body.length ? `${open}>\n${body.join('\n')}\n    </testcase>` : `${open}/>`;
    });
    blocks.push(
      `  <testsuite name="${xmlText(itemLabel(suite))}" id="${xmlText(suite.path)}" package="${xmlText(`${suite.owner}.${suite.object}`)}" tests="${tests.length}" failures="${failures}" errors="${errors}" skipped="${skipped}" time="${seconds(time)}">\n${cases.join('\n')}\n  </testsuite>`,
    );
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<testsuites tests="${total.tests}" failures="${total.failures}" errors="${total.errors}" skipped="${total.skipped}" time="${seconds(total.time)}">
${blocks.join('\n')}
</testsuites>
`;
}

/* ── utPLSQL v2 (packages UT_…, utplsql.run) ──────────────────────────────── */

/**
 * Packages de tests v2 d'un schéma et leurs procédures : un package de test a UT_SETUP et
 * UT_TEARDOWN ; ses autres procédures sont les tests.
 */
export function v2SuitesStatement(owner: string): string {
  const o = literal(owner.toUpperCase());
  return `SELECT p.object_name, p.procedure_name, p.subprogram_id FROM all_procedures p
WHERE p.owner = ${o} AND p.object_type = 'PACKAGE' AND p.procedure_name IS NOT NULL
  AND p.object_name IN (SELECT object_name FROM all_procedures
    WHERE owner = ${o} AND object_type = 'PACKAGE' AND procedure_name = 'UT_SETUP')
ORDER BY p.object_name, p.subprogram_id`;
}

const V2_FIXTURES = new Set(['UT_SETUP', 'UT_TEARDOWN']);

/** Arbre v2 : un élément « suite » par package de test, ses procédures comme tests. */
export function v2Tree(owner: string, rows: Row[]): UtItem[] {
  const suites = new Map<string, UtItem>();
  const base = { description: null, owner, line: null, disabled: false, disabledReason: null };
  for (const row of rows) {
    const object = String(row[0] ?? '');
    const procedure = String(row[1] ?? '');
    if (!object) continue;
    let suite = suites.get(object);
    if (!suite) {
      suite = {
        ...base,
        path: object.toLowerCase(),
        kind: 'suite',
        name: object,
        object,
        tags: [],
        children: [],
      };
      suites.set(object, suite);
    }
    if (!procedure || V2_FIXTURES.has(procedure.toUpperCase())) continue;
    // Surcharges : un seul test par nom.
    const path = `${suite.path}.${procedure.toLowerCase()}`;
    if (suite.children.some((c) => c.path === path)) continue;
    suite.children.push({
      ...base,
      path,
      kind: 'test',
      name: procedure,
      object,
      tags: [],
      children: [],
    });
  }
  return [...suites.values()];
}

/**
 * Exécution v2 d'un package de test (`utplsql.run`, sans recompiler), limitée à une procédure
 * avec `subprogram`. Les résultats arrivent par DBMS_OUTPUT (`readV2Output`).
 */
export function v2RunStatement(
  install: UtInstall,
  owner: string,
  object: string,
  subprogram?: string,
): string {
  const only = subprogram ? `, subprogram_in => ${literal(subprogram.toUpperCase())}` : '';
  return `BEGIN ${qualified(install, 'utplsql')}.run(testpackage_in => ${literal(object.toUpperCase())}, owner_in => ${literal(owner.toUpperCase())}${only}); END;`;
}

/**
 * Résultats v2 lus dans la sortie DBMS_OUTPUT du rapport par défaut : une ligne par assertion
 * (`SUCCESS - BETWNSTR.UT_BETWNSTR: EQ "normal" Expected "cde" and got "cde"`), le verdict du
 * package (`FAILURE: "betwnstr"`) et le journal des erreurs (« Errors recorded … »).
 */
export function readV2Output(lines: string[], suite: UtItem): UtRun {
  const run: UtRun = { results: {}, summary: null, total: suite.children.length };
  const byName = new Map(suite.children.map((c) => [c.name.toUpperCase(), c]));
  const outcome = new Map<string, { failures: UtExpectation[]; seen: boolean }>();
  const errors: string[] = [];
  let verdict: UtStatus | null = null;
  let inErrors = false;
  for (const raw of lines) {
    const line = raw.replace(/^[>.\s]+/, '').trimEnd();
    if (/^Errors recorded in utPLSQL Error Log/i.test(line)) {
      inErrors = true;
      continue;
    }
    const assertion = /^(SUCCESS|FAILURE)\s+-\s+(?:[\w$#]+\.)?([\w$#]+)\s*:\s*(.*)$/i.exec(line);
    if (assertion) {
      inErrors = false;
      const name = assertion[2].toUpperCase();
      const entry = outcome.get(name) ?? { failures: [], seen: false };
      entry.seen = true;
      if (assertion[1].toUpperCase() === 'FAILURE')
        entry.failures.push({ description: null, message: assertion[3], caller: null });
      outcome.set(name, entry);
      continue;
    }
    const overall = /^(SUCCESS|FAILURE)\s*:/i.exec(line);
    if (overall) {
      verdict = overall[1].toUpperCase() === 'SUCCESS' ? 'success' : 'failure';
      continue;
    }
    if (inErrors && line && !/^NONE FOUND$/i.test(line)) errors.push(line);
  }
  const counter: UtCounter = { ...ZERO };
  for (const test of suite.children) {
    const entry = outcome.get(test.name.toUpperCase());
    // Test sans ligne d'assertion : réussi si le package a réussi, en erreur sinon.
    const status: UtStatus = entry?.failures.length
      ? 'failure'
      : entry?.seen || verdict === 'success' || (!errors.length && verdict === null)
        ? 'success'
        : 'error';
    counter[status === 'failure' ? 'failure' : status === 'error' ? 'error' : 'success']++;
    run.results[test.path] = {
      ...EMPTY_RESULT,
      status,
      counter: { ...ZERO, [status]: 1 },
      expectations: entry?.failures ?? [],
      errorStack: status === 'error' && errors.length ? errors.join('\n') : null,
    };
  }
  // Assertions d'une procédure inconnue de l'arbre (nommée autrement) : comptées au package.
  for (const [name, entry] of outcome)
    if (!byName.has(name) && entry.failures.length) counter.failure++;
  const status = errors.length && !counter.failure ? 'error' : statusOf(counter);
  const result: UtResult = {
    ...EMPTY_RESULT,
    status: verdict === 'failure' && status === 'success' ? 'failure' : status,
    counter,
    errorStack: errors.length ? errors.join('\n') : null,
    serverOutput: lines.join('\n') || null,
  };
  run.results[suite.path] = result;
  run.summary = result;
  return run;
}

const EMPTY_RESULT: UtResult = {
  status: 'success',
  seconds: 0,
  counter: ZERO,
  expectations: [],
  errorStack: null,
  serverOutput: null,
  warnings: null,
};

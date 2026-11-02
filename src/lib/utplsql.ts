// Tests unitaires PL/SQL avec utPLSQL (v3) : requêtes de détection, de découverte des suites
// (`ut_runner.get_suites_info`) et d'exécution (`ut.run` avec `ut_realtime_reporter`), arbre
// des suites et lecture des résultats. Les résultats arrivent en documents XML (un par
// évènement : pre-run, post-test, post-suite, post-run), jamais du texte libre à deviner.
// Module testé (`utplsql.test.ts`, sur une sortie réelle d'Oracle 23 avec utPLSQL 3.2.3).

import type { ColumnMeta, Row } from './types';
import { elements, find, parseXml, type XmlNode } from './xml';

/** Version d'utPLSQL installée (erreur ORA-00904 / PLS-00201 si elle ne l'est pas). */
export const UT_VERSION_SQL = 'SELECT ut.version() AS version FROM dual';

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
export function suitesStatement(owner: string, level: SuiteLevel = 'tags'): string {
  const columns = [
    ...SUITE_COLUMNS,
    ...(level === 'base' ? [] : ['disabled_reason']),
    ...(level === 'tags' ? ['tags'] : []),
  ];
  return `SELECT ${columns.join(', ')} FROM TABLE(ut_runner.get_suites_info(${literal(owner.toUpperCase())}, NULL))`;
}

/**
 * Exécution de suites, contextes ou tests (`SCHEMA:chemin`), ou de tout le schéma sans
 * chemin ; un rapport par évènement. La
 * fonction `ut.run` s'exécute dans une transaction autonome annulée à la fin : la transaction
 * de la feuille n'est pas touchée. `tags` : seuls les tests de ces tags (`--%tags`, expression
 * d'utPLSQL : `fast,smoke`, `-slow`…).
 */
export function runStatement(owner: string, paths: string[], tags = ''): string {
  // Sans chemin : tout le schéma, par son nom (un chemin sans test du tag demandé ferait
  // échouer l'exécution : ORA-20204).
  const list = paths.length
    ? paths.map((p) => literal(`${owner.toUpperCase()}:${p}`)).join(', ')
    : literal(owner.toUpperCase());
  const filter = tags.trim() ? `, a_tags => ${literal(tags.trim())}` : '';
  return `SELECT * FROM TABLE(ut.run(ut_varchar2_list(${list}), ut_realtime_reporter()${filter}))`;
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

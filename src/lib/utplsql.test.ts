import { describe, expect, it } from 'vitest';
import type { ColumnMeta, Row } from './types';
import {
  allTags,
  failedTests,
  itemLabel,
  junitReport,
  procedureOffset,
  readRun,
  reportText,
  runStatement,
  statusOf,
  suiteTree,
  suitesForPackage,
  suitesStatement,
  testsOf,
  withTag,
} from './utplsql';
import { REALTIME_SAMPLE, SUITES_COLUMNS, SUITES_ROWS } from './utplsqlSamples';

const columns = (names: string[]) => names.map((name) => ({ name }) as ColumnMeta);

// Lignes de `get_suites_info` lues sur Oracle 23 (utPLSQL 3.2.3), plus une suite sans
// chemin ; lues par le nom des colonnes.
const COLUMNS = columns(SUITES_COLUMNS);
const ROWS: Row[] = [
  ...SUITES_ROWS,
  ['HR', 'TEST_ORDERS', 'TEST_ORDERS', null, 'UT_SUITE', 2, 'test_orders', 0, null, 'fast, orders'],
  ['HR', 'TEST_ORDERS', 'TOTAL', null, 'UT_TEST', 4, 'test_orders.total', 0, null, 'smoke'],
];

describe('utPLSQL : requêtes', () => {
  it('découvre les suites du schéma et exécute des chemins qualifiés', () => {
    expect(suitesStatement('hr')).toBe(
      "SELECT object_owner, object_name, item_name, item_description, item_type, item_line_no, path, disabled_flag, disabled_reason, tags FROM TABLE(ut_runner.get_suites_info('HR', NULL))",
    );
    expect(suitesStatement('hr', 'reason')).not.toContain('tags');
    expect(suitesStatement('hr', 'base')).not.toContain('disabled_reason');
    expect(runStatement('hr', ['hr.payroll', "o'brien.t"])).toBe(
      "SELECT * FROM TABLE(ut.run(ut_varchar2_list('HR:hr.payroll', 'HR:o''brien.t'), ut_realtime_reporter()))",
    );
    expect(runStatement('hr', [], ' smoke,-slow ')).toBe(
      "SELECT * FROM TABLE(ut.run(ut_varchar2_list('HR'), ut_realtime_reporter(), a_tags => 'smoke,-slow'))",
    );
  });
});

describe('utPLSQL : arbre des suites', () => {
  const tree = suiteTree(COLUMNS, ROWS);

  it('range suites logiques, packages, contextes et tests par chemin', () => {
    expect(tree.map((i) => i.path)).toEqual(['hr', 'test_orders']);
    const suite = tree[0].children[0].children[0];
    expect([suite.kind, suite.object, suite.line, itemLabel(suite)]).toEqual([
      'suite',
      'TEST_SALARY',
      2,
      'Salary rules',
    ]);
    expect(suite.children.map((c) => `${c.kind}:${c.name}`)).toEqual([
      'test:RAISE_TEN',
      'test:RAISE_ROUNDS',
      'test:EMPLOYEE_COUNT',
      'test:BROKEN',
      'test:LATER',
      'context:NEGATIVE',
    ]);
    expect(suite.children[4]).toMatchObject({
      disabled: true,
      disabledReason: 'Waiting for the new grid',
    });
    expect(tree[0].object).toBe('');
    expect(itemLabel(tree[1].children[0])).toBe('TOTAL');
  });

  it('liste les tests sous un élément', () => {
    expect(testsOf(tree[0]).map((t) => t.name)).toEqual([
      'RAISE_TEN',
      'RAISE_ROUNDS',
      'EMPLOYEE_COUNT',
      'BROKEN',
      'LATER',
      'LOWERS',
    ]);
  });

  it('lit une version ancienne sans DISABLED_REASON', () => {
    const old = suiteTree(
      columns(['PATH', 'ITEM_TYPE', 'ITEM_NAME', 'OBJECT_NAME', 'DISABLED_FLAG']),
      [
        ['t', 'UT_SUITE', 'T', 'T', 0],
        ['t.a', 'UT_TEST', 'A', 'T', 1],
      ],
    );
    expect(old[0].children[0]).toMatchObject({ disabled: true, disabledReason: null, line: null });
  });
});

describe('utPLSQL : résultats du rapport en temps réel', () => {
  // Une ligne par évènement, comme le moteur les rend.
  const rows: Row[] = REALTIME_SAMPLE.split(/(?=<\?xml)/).map((doc) => [doc.trimEnd()]);
  const run = readRun(reportText(rows));

  it('lit chaque test : statut, durée, expectations, pile d’erreur', () => {
    expect(run.total).toBe(6);
    const r = run.results;
    expect(r['hr.payroll.test_salary.raise_ten']).toMatchObject({ status: 'success' });
    expect(r['hr.payroll.test_salary.raise_ten'].seconds).toBeCloseTo(0.036943);
    expect(r['hr.payroll.test_salary.raise_rounds'].status).toBe('failure');
    expect(r['hr.payroll.test_salary.raise_rounds'].expectations).toEqual([
      {
        description: null,
        message: 'Actual: 1033.33 (number) was expected to equal: 1033.34 (number)',
        caller:
          'at "HR.TEST_SALARY.RAISE_ROUNDS", line 8 ut.expect(raise_salary(1000, 3.333)).to_equal(1033.34);',
      },
    ]);
    expect(r['hr.payroll.test_salary.broken'].status).toBe('error');
    expect(r['hr.payroll.test_salary.broken'].errorStack).toMatch(
      /^ORA-01403: no data found\nORA-06512/,
    );
    expect(r['hr.payroll.test_salary.later'].status).toBe('disabled');
    expect(r['hr.payroll.test_salary.negative.lowers'].status).toBe('success');
  });

  it('lit les suites et le résumé de l’exécution', () => {
    expect(run.results['hr.payroll.test_salary'].counter).toEqual({
      disabled: 1,
      success: 3,
      failure: 1,
      error: 1,
      warning: 0,
    });
    expect(run.results['hr.payroll.test_salary'].status).toBe('error');
    expect(run.summary?.counter.success).toBe(3);
  });

  it('accepte un évènement découpé en plusieurs lignes', () => {
    const split: Row[] = REALTIME_SAMPLE.split('\n').map((line) => [line]);
    expect(Object.keys(readRun(reportText(split)).results)).toEqual(Object.keys(run.results));
  });

  it('déduit le statut des compteurs', () => {
    const zero = { disabled: 0, success: 0, failure: 0, error: 0, warning: 0 };
    expect(statusOf({ ...zero, success: 2, failure: 1 })).toBe('failure');
    expect(statusOf({ ...zero, disabled: 2 })).toBe('disabled');
    expect(statusOf({ ...zero, success: 1, disabled: 2 })).toBe('success');
  });
});

describe('utPLSQL : aller au test', () => {
  const source = `CREATE OR REPLACE PACKAGE test_salary AS
  --%test(Raise)
  PROCEDURE raise_ten;
END;
/
CREATE OR REPLACE PACKAGE BODY test_salary AS
  procedure raise_ten is
  begin null; end;
END;`;

  it('trouve la procédure dans le corps, sinon dans la spécification', () => {
    expect(procedureOffset(source, 'RAISE_TEN')).toBe(source.indexOf('procedure raise_ten'));
    expect(procedureOffset(source.split('/')[0], 'raise_ten')).toBe(source.indexOf('PROCEDURE'));
    expect(procedureOffset(source, 'missing')).toBeNull();
  });
});

describe('utPLSQL : choix des tests et rapport JUnit', () => {
  const tree = suiteTree(COLUMNS, ROWS);
  const rows: Row[] = REALTIME_SAMPLE.split(/(?=<\?xml)/).map((doc) => [doc.trimEnd()]);
  const run = readRun(reportText(rows));

  it('lit les tags, les liste et filtre l’arbre (tags d’une suite valant pour ses tests)', () => {
    expect(tree[1].tags).toEqual(['fast', 'orders']);
    expect(allTags(tree)).toEqual(['fast', 'orders', 'smoke']);
    expect(withTag(tree, 'SMOKE').map((i) => [i.path, i.children.map((c) => c.path)])).toEqual([
      ['test_orders', ['test_orders.total']],
    ]);
    expect(withTag(tree, 'orders')[0]).toBe(tree[1]);
    expect(withTag(tree, ' ')).toBe(tree);
  });

  it('retrouve les tests en échec ou en erreur', () => {
    expect(failedTests(tree, run.results).map((t) => t.name)).toEqual(['RAISE_ROUNDS', 'BROKEN']);
  });

  it('trouve les suites d’un package : lui-même, sinon ses packages de tests', () => {
    expect(suitesForPackage(tree, 'hr', 'test_salary').map((s) => s.object)).toEqual([
      'TEST_SALARY',
    ]);
    expect(suitesForPackage(tree, 'HR', 'SALARY').map((s) => s.object)).toEqual(['TEST_SALARY']);
    expect(suitesForPackage(tree, 'HR', 'ORDERS').map((s) => s.object)).toEqual(['TEST_ORDERS']);
    expect(suitesForPackage(tree, 'SCOTT', 'SALARY')).toEqual([]);
  });

  it('écrit un rapport JUnit des tests exécutés', () => {
    const xml = junitReport(tree, run.results);
    expect(xml).toContain('<testsuites tests="6" failures="1" errors="1" skipped="1"');
    expect(xml).toContain(
      '<testsuite name="Salary rules" id="hr.payroll.test_salary" package="HR.TEST_SALARY" tests="6"',
    );
    expect(xml).toContain(
      '<testcase classname="hr.payroll.test_salary" name="Raise of 10 percent" time="0.037"/>',
    );
    expect(xml).toContain(
      '<failure message="Actual: 1033.33 (number) was expected to equal: 1033.34 (number)">',
    );
    expect(xml).toContain('at &quot;HR.TEST_SALARY.RAISE_ROUNDS&quot;, line 8');
    expect(xml).toContain('<error message="ORA-01403: no data found">ORA-01403');
    expect(xml).toContain('<skipped/>');
    expect(xml).toContain(
      'classname="hr.payroll.test_salary.negative" name="A negative raise lowers the salary"',
    );
    // Suite jamais exécutée : absente du rapport.
    expect(xml).not.toContain('test_orders');
  });
});

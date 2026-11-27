import { describe, expect, it } from 'vitest';
import {
  blockToRun,
  compileDebugStatement,
  debugBlock,
  debugUnitOf,
  declaredNames,
  toggleBreakpoint,
} from './plsqlDebug';
import type { RoutineParameter } from './types';

const body = `PACKAGE BODY emp_pkg AS
  g_count NUMBER := 0;
  PROCEDURE raise_salary(p_employee_id IN employees.employee_id%TYPE, p_pct IN NUMBER) IS
    v_old NUMBER;
    c_max CONSTANT NUMBER := 30; -- plafond ; en %
    e_limit EXCEPTION;
    CURSOR c_emp IS SELECT * FROM employees;
  BEGIN
    UPDATE employees SET salary = salary * (1 + p_pct / 100)
     WHERE employee_id = p_employee_id;
  END raise_salary;

  FUNCTION annual_salary(p_employee_id IN NUMBER) RETURN NUMBER IS
    v_salary employees.salary%TYPE;
  BEGIN
    RETURN v_salary;
  END annual_salary;
END emp_pkg;`.split('\n');

const param = (name: string, dataType: string, mode: RoutineParameter['mode'] = 'in') =>
  ({ name, dataType, mode, position: 0 }) as RoutineParameter;

describe('débogueur PL/SQL', () => {
  it('trouve les variables de la routine qui contient la ligne', () => {
    expect(declaredNames(body, 9)).toEqual(['p_employee_id', 'p_pct', 'v_old', 'c_max']);
    expect(declaredNames(body, 16)).toEqual(['p_employee_id', 'v_salary']);
    const block = `DECLARE
  v_result VARCHAR2(4000);
  n PLS_INTEGER := 1;
BEGIN
  v_result := 'x';
END;`.split('\n');
    expect(declaredNames(block, 5)).toEqual(['v_result', 'n']);
    const proc = `PROCEDURE secure_dml IS
BEGIN
  NULL;
END;`.split('\n');
    expect(declaredNames(proc, 3)).toEqual([]);
  });

  it('propose un bloc d’appel', () => {
    const object = { schema: 'HR', name: 'ADD_JOB', kind: 'procedure' as const };
    expect(debugBlock(object, [param('P_EMP_ID', 'NUMBER'), param('P_JOB', 'VARCHAR2')])).toBe(
      'BEGIN\n  HR.ADD_JOB(\n    p_emp_id => NULL /* NUMBER */,\n    p_job => NULL /* VARCHAR2 */\n  );\nEND;',
    );
    expect(
      debugBlock({ schema: 'HR', name: 'F', kind: 'function' }, [param('', 'NUMBER', 'return')]),
    ).toContain('v_result := HR.F;');
    expect(debugBlock({ schema: 'HR', name: 'EMP_PKG', kind: 'package' }, [])).toContain(
      'HR.EMP_PKG.<membre>',
    );
    expect(blockToRun('BEGIN\n  NULL;\nEND;\n/\n')).toBe('BEGIN\n  NULL;\nEND;');
  });

  it('gère unités, points d’arrêt et compilation', () => {
    const unit = debugUnitOf({ schema: 'HR', name: 'EMP_PKG', kind: 'package' });
    expect(unit).toEqual({ owner: 'HR', name: 'EMP_PKG', kind: 'PACKAGE BODY' });
    expect(compileDebugStatement(unit)).toBe('ALTER PACKAGE HR.EMP_PKG COMPILE DEBUG BODY');
    expect(compileDebugStatement({ owner: 'HR', name: 'P', kind: 'PROCEDURE' })).toBe(
      'ALTER PROCEDURE HR.P COMPILE DEBUG',
    );
    let list = toggleBreakpoint([], unit, 9);
    expect(list).toHaveLength(1);
    list = toggleBreakpoint(list, { ...unit, owner: 'hr' }, 9);
    expect(list).toHaveLength(0);
  });
});

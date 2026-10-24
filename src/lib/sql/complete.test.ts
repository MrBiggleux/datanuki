import { describe, expect, it } from 'vitest';
import type { TableColumns } from '../types';
import { afterDot, dotCompletion, tableAliases } from './complete';

const tables: TableColumns[] = [
  { table: 'EMPLOYEES', kind: 'table', columns: ['EMPLOYEE_ID', 'FIRST_NAME'] },
  { table: 'DEPARTMENTS', kind: 'table', columns: ['DEPARTMENT_ID', 'NAME'] },
  { table: 'Order Lines', kind: 'table', columns: ['Qty'] },
];
const complete = (sql: string, schema = 'HR') => dotCompletion(sql, sql, tables, schema);

describe('complétion après un point', () => {
  it('colonnes d’une table, casse indifférente', () => {
    expect(complete('SELECT * FROM employees WHERE employees.')).toEqual({
      from: 40,
      kind: 'columns',
      names: ['EMPLOYEE_ID', 'FIRST_NAME'],
    });
    // Mot commencé : remplacé depuis son début.
    expect(complete('SELECT EMPLOYEES.fi')?.from).toBe(17);
  });

  it('alias, avec ou sans AS, plusieurs tables', () => {
    const sql =
      'SELECT e.first_name, d. FROM employees e JOIN hr.departments AS d ON d.department_id = 1';
    const at = sql.indexOf('d.') + 2;
    expect(dotCompletion(sql.slice(0, at), sql, tables, 'HR')?.names).toEqual([
      'DEPARTMENT_ID',
      'NAME',
    ]);
    expect(complete('SELECT * FROM employees x, departments y WHERE x.')?.names).toEqual([
      'EMPLOYEE_ID',
      'FIRST_NAME',
    ]);
    expect([...tableAliases('SELECT * FROM employees WHERE 1 = 1').keys()]).toEqual([]);
  });

  it('nom qualifié par le schéma, et tables du schéma', () => {
    expect(complete('SELECT hr.employees.')?.names).toEqual(['EMPLOYEE_ID', 'FIRST_NAME']);
    expect(complete('SELECT * FROM hr.')).toMatchObject({
      kind: 'tables',
      names: ['EMPLOYEES', 'DEPARTMENTS', 'Order Lines'],
    });
    // Autre schéma : ses tables ne sont pas connues.
    expect(complete('SELECT sales.employees.')).toBeNull();
  });

  it('identifiants entre guillemets : casse exacte', () => {
    expect(complete('SELECT "Order Lines".')?.names).toEqual(['Qty']);
    expect(complete('SELECT "order lines".')).toBeNull();
    expect(complete('SELECT o. FROM "Order Lines" o')).toBeNull();
    const sql = 'SELECT o. FROM "Order Lines" o';
    expect(dotCompletion('SELECT o.', sql, tables, 'HR')?.names).toEqual(['Qty']);
  });

  it('pas de point, nombre ou nom inconnu : rien', () => {
    expect(complete('SELECT empl')).toBeNull();
    expect(complete('SELECT 1.')).toBeNull();
    expect(complete('SELECT inconnue.')).toBeNull();
    expect(afterDot('SELECT e.fi')).toBe(true);
    expect(afterDot('SELECT fi')).toBe(false);
  });
});

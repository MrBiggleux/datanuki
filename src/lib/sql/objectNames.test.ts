import { describe, expect, it } from 'vitest';
import type { ObjectKind } from '../types';
import { sameName, type NamePart } from './definition';
import type { Dialect } from './dialect';
import { findObjectNames, localNames, type ObjectNames, type TokenAt } from './objectNames';

const OBJECTS: Record<string, Record<string, ObjectKind>> = {
  HR: {
    EMPLOYEES: 'table',
    ORDERS: 'table',
    DEPARTMENT: 'table',
    USERS: 'table',
    V_ACTIVE: 'view',
    PAYROLL: 'package',
    EMP_SEQ: 'sequence',
    T_MONEY: 'type',
    'Mixed Case': 'table',
    RUN$DAY: 'procedure',
    EMPLOYÉS: 'table',
  },
  SALES: { INVOICES: 'table' },
  'base.main': { clients: 'table' },
};
const COLUMNS = ['DEPARTMENT', 'NAME'];

const names: ObjectNames = {
  object(schema, name) {
    const objects = OBJECTS[schema ?? 'HR'];
    if (!objects) return undefined;
    return objects[Object.keys(objects).find((o) => sameName(name, o)) ?? ''] ?? null;
  },
  schema: (parts) =>
    [...Object.keys(OBJECTS), 'FINANCE'].find((s) =>
      sameName({ ...parts[0], text: parts.map((p) => p.text).join('.') } as NamePart, s),
    ) ?? null,
  column: (name) => COLUMNS.some((c) => sameName(name, c)),
};

const read = (
  sql: string,
  dialect: Dialect = 'plsql',
  tokenAt?: (pos: number) => TokenAt,
  unread?: Set<string>,
) =>
  findObjectNames(sql, 0, dialect, names, tokenAt, unread).map(
    (m) => `${sql.slice(m.from, m.to)}:${m.kind}`,
  );

describe('findObjectNames', () => {
  it('reconnaît les objets, quelle que soit la casse, avec leur nature', () => {
    expect(
      read('SELECT emp_seq.nextval, payroll.net(e.id)\nFROM Employees e\nJOIN v_active a ON 1 = 1'),
    ).toEqual(['emp_seq:sequence', 'payroll:package', 'Employees:table', 'v_active:view']);
    expect(read('exec run$day; -- fini')).toEqual(['run$day:procedure']);
    expect(read('select * from employés')).toEqual(['employés:table']);
  });

  it('donne les endroits dans le document entier', () => {
    expect(findObjectNames('from\n  orders', 100, 'plsql', names)).toEqual([
      { from: 107, to: 113, kind: 'table' },
    ]);
  });

  it('suit les schémas écrits devant le nom', () => {
    expect(read('from hr.employees, sales.invoices, "HR"."ORDERS"')).toEqual([
      'employees:table',
      'invoices:table',
      '"ORDERS":table',
    ]);
    // base.schéma.objet, schéma.table.colonne, base rattachée (DuckDB).
    expect(read('from [srv].[HR].[ORDERS]', 'tsql')).toEqual(['[ORDERS]:table']);
    expect(read('select hr.employees.name')).toEqual(['employees:table']);
    expect(read('from base.main.clients', 'postgres')).toEqual(['clients:table']);
  });

  it('signale les schémas pas encore lus', () => {
    const unread = new Set<string>();
    expect(read('from finance.accounts, inconnu.t', 'plsql', undefined, unread)).toEqual([]);
    expect([...unread]).toEqual(['FINANCE']);
  });

  it('respecte les délimiteurs de chaque base', () => {
    expect(read('from "Mixed Case", "mixed case"')).toEqual(['"Mixed Case":table']);
    expect(read('select "ORDERS" from `ORDERS`', 'mysql')).toEqual(['`ORDERS`:table']);
    // Un indice de tableau n'est pas un nom.
    expect(read('select t[orders]', 'postgres')).toEqual(['orders:table']);
    expect(read('from [ORDERS]', 'tsql')).toEqual(['[ORDERS]:table']);
  });

  it('laisse les colonnes, alias, paramètres et variables', () => {
    expect(read('select department, e.orders from employees e')).toEqual(['employees:table']);
    expect(read('select count(*) orders, sum(x) as orders')).toEqual([]);
    expect(read('payroll.net(orders => 1)')).toEqual(['payroll:package']);
    expect(read('where x = :orders and y = &employees or z = :new.orders')).toEqual([]);
    expect(read('select @orders from #orders', 'tsql')).toEqual([]);
    expect(read('from employees@orders')).toEqual(['employees:table']);
  });

  it('garde l’objet là où une table est attendue, et les types convertis', () => {
    expect(read('select department from department')).toEqual(['department:table']);
    expect(read('from\n  department')).toEqual(['department:table']);
    expect(read('select department.name')).toEqual(['department:table']);
    expect(read('cast(x as t_money)')).toEqual(['t_money:type']);
    expect(read('x::t_money', 'postgres')).toEqual(['t_money:type']);
  });

  it('laisse les noms donnés dans le texte : alias, curseurs, variables, WITH', () => {
    const local = (sql: string) =>
      findObjectNames(sql, 0, 'plsql', names, undefined, undefined, localNames(sql)).map((m) =>
        sql.slice(m.from, m.to),
      );
    expect(local('FOR users IN (SELECT * FROM employees) LOOP x := users.id; END LOOP;')).toEqual([
      'employees',
    ]);
    expect(local('CURSOR users IS SELECT 1 FROM users; users.id')).toEqual(['users']);
    expect(local('SELECT users.id FROM employees users')).toEqual(['employees']);
    expect(local('SELECT users.id FROM employees e, orders users WHERE 1 = 1')).toEqual([
      'employees',
      'orders',
    ]);
    expect(local('users employees%ROWTYPE; BEGIN users.id := 1;')).toEqual(['employees']);
    expect(local('PROCEDURE p(orders IN NUMBER) IS BEGIN f(orders);')).toEqual([]);
    expect(
      local(
        'WITH orders AS (SELECT 1 FROM employees), users (a) AS (SELECT 2) SELECT * FROM orders, users',
      ),
    ).toEqual(['employees']);
    // Un alias n'efface pas les autres objets, ni le même nom avec son schéma.
    expect(local('SELECT payroll.x FROM hr.users users JOIN orders o ON 1 = 1')).toEqual([
      'payroll',
      'users',
      'orders',
    ]);
  });

  it('relit vite un long script', () => {
    const text = 'SELECT a.b, c FROM employees e WHERE x IN (1, 2) -- note\n'.repeat(3500);
    const start = performance.now();
    localNames(text);
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it('ignore les chaînes et les commentaires', () => {
    expect(read("select 'orders' || '5\"', orders.x, '\"' -- employees")).toEqual(['orders:table']);
    expect(read('/* orders */ payroll.x /* employees')).toEqual(['payroll:package']);
    // Commentaire sur plusieurs lignes, chaîne : dits par l'analyseur de l'éditeur.
    expect(read('orders', 'plsql', () => 'text')).toEqual([]);
  });

  it('ne prend un mot-clé pour un objet que là où une table est attendue', () => {
    const keyword = () => 'keyword' as const;
    expect(read('select users', 'plsql', keyword)).toEqual([]);
    expect(read('select 1 from users', 'plsql', keyword)).toEqual(['users:table']);
    expect(read('hr.users', 'plsql', keyword)).toEqual(['users:table']);
  });
});

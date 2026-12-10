import { describe, expect, it } from 'vitest';
import type { Relation, TableColumns } from '../types';
import {
  afterDot,
  clauseCompletion,
  dotCompletion,
  joinConditions,
  neededSchemas,
  packageAfterDot,
  statementTables,
  tableAliases,
  completionQuote,
} from './complete';

const tables: TableColumns[] = [
  { table: 'EMPLOYEES', kind: 'table', columns: ['EMPLOYEE_ID', 'FIRST_NAME'] },
  { table: 'DEPARTMENTS', kind: 'table', columns: ['DEPARTMENT_ID', 'NAME'] },
  { table: 'Order Lines', kind: 'table', columns: ['Qty'] },
];
const complete = (sql: string, schema = 'HR') => dotCompletion(sql, sql, tables, schema);

describe('autres schémas que celui par défaut', () => {
  const sales: TableColumns[] = [
    { table: 'ORDERS', kind: 'table', columns: ['ORDER_ID', 'TOTAL'] },
  ];
  const other = (schema: string) => (schema.toUpperCase() === 'SALES' ? sales : undefined);

  it('« schéma. » propose ses tables, « schéma.table. » et l’alias ses colonnes', () => {
    expect(
      dotCompletion('SELECT * FROM sales.', 'SELECT * FROM sales.', tables, 'HR', other)?.names,
    ).toEqual(['ORDERS']);
    const sql = 'SELECT o. FROM sales.orders o';
    expect(dotCompletion('SELECT o.', sql, tables, 'HR', other)?.names).toEqual([
      'ORDER_ID',
      'TOTAL',
    ]);
    expect(dotCompletion('SELECT sales.orders.', sql, tables, 'HR', other)?.names).toEqual([
      'ORDER_ID',
      'TOTAL',
    ]);
    // Schéma pas encore lu : rien (il le sera à la demande).
    expect(dotCompletion('SELECT * FROM compta.', 'x', tables, 'HR', other)).toBeNull();
  });

  it('colonnes d’une table d’un autre schéma selon la clause', () => {
    const sql = 'SELECT * FROM sales.orders WHERE ';
    expect(clauseCompletion(sql, sql, tables, 'HR', other)).toEqual({
      kind: 'columns',
      columns: [
        { name: 'ORDER_ID', table: 'ORDERS' },
        { name: 'TOTAL', table: 'ORDERS' },
      ],
    });
    expect(clauseCompletion(sql, sql, tables, 'HR')).toBeNull();
  });

  it('schémas à lire : sous le curseur et dans l’instruction', () => {
    expect(neededSchemas('SELECT * FROM compta.', 'SELECT * FROM compta.', tables, 'HR')).toEqual([
      'compta',
    ]);
    expect(neededSchemas('SELECT * FROM employees.', 'x', tables, 'HR')).toEqual([]);
    expect(neededSchemas('SELECT * FROM hr.', 'x', tables, 'HR')).toEqual([]);
    const sql = 'SELECT o. FROM sales.orders o JOIN employees e ON 1 = 1';
    expect(neededSchemas('SELECT o.', sql, tables, 'HR')).toEqual(['sales']);
    expect(neededSchemas('SELECT ', 'SELECT * FROM "Ventes".x', tables, 'HR')).toEqual(['Ventes']);
  });
});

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

  it('dernière colonne de la liste suivie de FROM : le mot-clé n’est pas pris pour un alias', () => {
    // Cas réel : « ib.CreationDate FROM … AS ib » avalait le FROM, `ib.` restait inconnu.
    const sql = [
      'SELECT',
      '    ib.ItemId,',
      '    ib.CreationDate',
      'FROM ASSETS_Items_Base AS ib',
      'INNER JOIN ASSETS_ItemData_Types AS it',
      '    ON it.ItemId = ib.ItemId',
      'INNER JOIN ASSETS_UserLists_Types AS t',
      '    ON t.TypeId = it.TypeId',
      "WHERE ib.ItemTypeKey = N'Books'",
      'ORDER BY ib.Title;',
    ].join('\n');
    expect([...tableAliases(sql)]).toEqual([
      ['ib', ['ASSETS_Items_Base']],
      ['it', ['ASSETS_ItemData_Types']],
      ['t', ['ASSETS_UserLists_Types']],
    ]);
    const assets: TableColumns[] = [
      { table: 'ASSETS_Items_Base', kind: 'table', columns: ['ItemId', 'Title', 'ItemTypeKey'] },
    ];
    const at = sql.indexOf('ib.ItemTypeKey') + 3;
    expect(dotCompletion(sql.slice(0, at), sql, assets)?.names).toEqual([
      'ItemId',
      'Title',
      'ItemTypeKey',
    ]);
    // Même chose sur une ligne, et avec un mot-clé d'expression après le nom.
    expect(complete('SELECT e.first_name FROM employees AS e WHERE e.')?.names).toContain(
      'FIRST_NAME',
    );
    expect(tableAliases('UPDATE employees SET x = 1 WHERE y IN (1)').size).toBe(0);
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

describe('complétion selon la clause', () => {
  const at = (sql: string, marker = '|') => {
    const i = sql.indexOf(marker);
    const text = sql.replace(marker, '');
    return clauseCompletion(text.slice(0, i), text, tables, 'HR');
  };
  const columns = (sql: string) => {
    const found = at(sql);
    return found?.kind === 'columns' ? found.columns.map((c) => c.name) : found;
  };

  it('UPDATE … SET : colonnes de la table mise à jour', () => {
    expect(columns('UPDATE employees SET |')).toEqual(['EMPLOYEE_ID', 'FIRST_NAME']);
    expect(columns('UPDATE hr.employees e SET e.first_name = 1, fi|')).toEqual([
      'EMPLOYEE_ID',
      'FIRST_NAME',
    ]);
    expect(columns("UPDATE employees SET first_name = 'x' WHERE |")).toEqual([
      'EMPLOYEE_ID',
      'FIRST_NAME',
    ]);
  });

  it('SELECT, WHERE, ON, ORDER BY : colonnes de toutes les tables, FROM écrit après', () => {
    const found = at('SELECT | FROM employees e JOIN departments d ON 1 = 1');
    expect(found).toMatchObject({ kind: 'columns' });
    expect(found?.kind === 'columns' && found.columns).toEqual([
      { name: 'EMPLOYEE_ID', table: 'EMPLOYEES' },
      { name: 'FIRST_NAME', table: 'EMPLOYEES' },
      { name: 'DEPARTMENT_ID', table: 'DEPARTMENTS' },
      { name: 'NAME', table: 'DEPARTMENTS' },
    ]);
    expect(columns('SELECT * FROM departments ORDER BY |')).toEqual(['DEPARTMENT_ID', 'NAME']);
    expect(columns('SELECT * FROM "Order Lines" o WHERE o.qty > 1 AND |')).toEqual(['Qty']);
  });

  it('FROM, JOIN, INTO, liste après une virgule : tables', () => {
    expect(at('SELECT * FROM |')).toMatchObject({ kind: 'tables' });
    expect(at('SELECT * FROM employees e JOIN em|')).toMatchObject({ kind: 'tables' });
    expect(at('SELECT * FROM employees e, |')).toMatchObject({ kind: 'tables' });
    expect(at('DELETE FROM |')).toMatchObject({ kind: 'tables' });
    // Alias en cours d'écriture : ni tables ni colonnes.
    expect(at('SELECT * FROM employees |')).toBeNull();
  });

  it('INSERT INTO t ( … : colonnes de la table ; VALUES : rien', () => {
    expect(columns('INSERT INTO departments (|')).toEqual(['DEPARTMENT_ID', 'NAME']);
    expect(columns('INSERT INTO departments (name, |) VALUES (1, 2)')).toEqual([
      'DEPARTMENT_ID',
      'NAME',
    ]);
    expect(at('INSERT INTO departments (name) VALUES (|')).toBeNull();
  });

  it('sous-requête, chaînes et commentaires', () => {
    expect(
      columns('SELECT * FROM employees WHERE employee_id IN (SELECT | FROM departments)'),
    ).toEqual(['EMPLOYEE_ID', 'FIRST_NAME', 'DEPARTMENT_ID', 'NAME']);
    expect(at("SELECT 'FROM ' || -- FROM\n |")).toBeNull();
    expect(at("SELECT * FROM employees WHERE x = '(' AND |")).toMatchObject({ kind: 'columns' });
    // Table inconnue : rien à proposer.
    expect(at('UPDATE inconnue SET |')).toBeNull();
  });

  it('tables nommées et alias', () => {
    expect(
      statementTables('SELECT * FROM hr.employees AS e LEFT JOIN departments ON 1 = 1'),
    ).toEqual([{ path: ['hr', 'employees'], alias: 'e' }, { path: ['departments'] }]);
    expect(statementTables('SELECT * FROM a x, b y WHERE 1 = 1')).toEqual([
      { path: ['a'], alias: 'x' },
      { path: ['b'], alias: 'y' },
    ]);
    expect(statementTables('UPDATE ONLY t SET a = 1')).toEqual([{ path: ['t'] }]);
  });
});

describe('conditions des JOIN', () => {
  const relations: Relation[] = [
    {
      name: 'fk_orders_customer',
      schema: 'main',
      table: 'orders',
      columns: ['customer_id'],
      refSchema: 'main',
      refTable: 'customers',
      refColumns: ['id'],
    },
    {
      name: 'fk_lines_order',
      schema: 'main',
      table: 'order_lines',
      columns: ['order_id', 'shop'],
      refSchema: 'main',
      refTable: 'orders',
      refColumns: ['id', 'shop'],
    },
  ];
  const conditions = (before: string) =>
    joinConditions(before, relations, (n) => n, 'ON', 'main').map((c) => c.text);

  it('après la table jointe (avec ON) ou après son ON, dans les deux sens', () => {
    expect(conditions('SELECT * FROM customers c JOIN orders o ')).toEqual([
      'ON o.customer_id = c.id',
    ]);
    expect(conditions('SELECT * FROM orders JOIN customers ON ')).toEqual([
      'customers.id = orders.customer_id',
    ]);
    expect(conditions('SELECT * FROM customers c JOIN orders o ON o')).toEqual([
      'o.customer_id = c.id',
    ]);
  });

  it('clé à plusieurs colonnes, table la plus proche d’abord', () => {
    expect(
      conditions(
        'SELECT * FROM customers c JOIN orders o ON o.customer_id = c.id JOIN order_lines l ',
      ),
    ).toEqual(['ON l.order_id = o.id AND l.shop = o.shop']);
  });

  it('rien ailleurs ni sans clé étrangère', () => {
    expect(conditions('SELECT * FROM customers c, orders o ')).toEqual([]);
    expect(conditions('SELECT * FROM customers c JOIN products p ')).toEqual([]);
    expect(conditions('SELECT * FROM customers c JOIN orders o ON o.customer_id = ')).toEqual([]);
    expect(conditions('SELECT * FROM customers c JOIN other.orders o ')).toEqual([]);
  });
});

describe('membres d’un package', () => {
  const packages = ['EMP_PKG', 'HR_CONSTANTS'];
  it('après « package. » ou « schéma.package. »', () => {
    expect(packageAfterDot('SELECT emp_pkg.ann', packages, 'HR')).toEqual({
      from: 15,
      package: 'EMP_PKG',
    });
    expect(packageAfterDot('SELECT hr.hr_constants.', packages, 'HR')).toEqual({
      from: 23,
      package: 'HR_CONSTANTS',
    });
    expect(packageAfterDot('SELECT hr.', packages, 'HR')).toEqual({ from: 10, schema: true });
    expect(packageAfterDot('SELECT x.', packages, 'HR')).toBeNull();
    expect(packageAfterDot('SELECT "emp_pkg".', packages, 'HR')).toBeNull();
    expect(packageAfterDot('SELECT other.emp_pkg.', packages, 'HR')).toBeNull();
  });
});

describe('nom inséré par la complétion', () => {
  it('délimite seulement ce que la base exige', () => {
    // Oracle : noms rangés en majuscules ; PostgreSQL : en minuscules.
    expect(completionQuote('EMPLOYEES', 'plsql')).toBeUndefined();
    expect(completionQuote('EMP$HIST#', 'plsql')).toBeUndefined();
    expect(completionQuote('Employees', 'plsql')).toBe('"Employees"');
    expect(completionQuote('customers', 'postgres')).toBeUndefined();
    expect(completionQuote('Customers', 'postgres')).toBe('"Customers"');
    // SQL Server, MySQL, SQLite : casse ignorée.
    expect(completionQuote('Customers', 'tsql')).toBeUndefined();
    expect(completionQuote('CUSTOMERS', 'sqlite')).toBeUndefined();
    expect(completionQuote('Order Details', 'tsql')).toBe('[Order Details]');
    expect(completionQuote('order-lines', 'mysql')).toBe('`order-lines`');
    expect(completionQuote('Compte__c', 'soql')).toBeUndefined();
  });
});

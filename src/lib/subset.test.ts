import { describe, expect, it } from 'vitest';
import {
  buildScope,
  collectRequest,
  columnId,
  engineFakes,
  fakePlans,
  insertOrder,
  startQuery,
  suggestMethod,
  tableKey,
  writeTables,
  type SourceTable,
} from './subset';
import { planAppend, planCreate } from './tableCopy';
import type { ColumnInfo, Relation } from './types';

const col = (name: string, dataType = 'integer', more: Partial<ColumnInfo> = {}): ColumnInfo => ({
  name,
  dataType,
  nullable: true,
  primaryKey: false,
  ...more,
});
const pk = (name = 'id', dataType = 'integer') =>
  col(name, dataType, { primaryKey: true, nullable: false });
const table = (name: string, columns: ColumnInfo[], indexes?: SourceTable['indexes']) => ({
  schema: 'app',
  name,
  columns,
  indexes,
});
const fk = (from: string, column: string, to: string, key = 'id'): Relation => ({
  name: `fk_${from}_${column}`,
  schema: 'app',
  table: from,
  columns: [column],
  refSchema: to.includes('.') ? to.split('.')[0] : 'app',
  refTable: to.split('.').at(-1)!,
  refColumns: [key],
});

const TABLES = [
  table('countries', [pk('code', 'varchar(2)'), col('name', 'text')]),
  table('customers', [
    pk(),
    col('name', 'varchar(80)'),
    col('email', 'varchar(120)'),
    col('country', 'varchar(2)'),
    col('sponsor_id'),
  ]),
  table('departments', [pk(), col('manager_id')]),
  table('employees', [
    pk(),
    col('last_name', 'text'),
    col('department_id', 'integer', { nullable: false }),
  ]),
  table('orders', [pk(), col('customer_id'), col('seller_id')]),
  table('order_lines', [pk('order_id'), pk('line'), col('product_id')]),
  table('products', [pk(), col('name', 'text')]),
  table('reviews', [col('product_id'), col('body', 'text')]),
];
const RELATIONS = [
  fk('customers', 'country', 'countries', 'code'),
  fk('customers', 'sponsor_id', 'customers'),
  fk('departments', 'manager_id', 'employees'),
  fk('employees', 'department_id', 'departments'),
  fk('orders', 'customer_id', 'customers'),
  fk('orders', 'seller_id', 'employees'),
  fk('order_lines', 'order_id', 'orders'),
  fk('order_lines', 'product_id', 'products'),
  fk('reviews', 'product_id', 'products'),
  fk('products', 'supplier_id', 'other.suppliers'),
];
const scopeOf = (start: string, linked = true, excluded?: string[]) =>
  buildScope('postgres', TABLES, RELATIONS, `app.${start}`, {
    linked,
    excluded: excluded && new Set(excluded.map((e) => `app.${e}`)),
  });
const roles = (scope: ReturnType<typeof scopeOf>) =>
  Object.fromEntries(scope.tables.map((t) => [t.name, t.role]));

describe('portée', () => {
  it('suit les clés dans les deux sens sans tout ramener', () => {
    const scope = scopeOf('orders');
    expect(roles(scope)).toEqual({
      orders: 'start',
      order_lines: 'linked',
      customers: 'referenced',
      employees: 'referenced',
      departments: 'referenced',
      countries: 'referenced',
      products: 'referenced',
    });
    // Les commandes du client ne suivent pas ; les lignes de la commande, si.
    const down = scope.relations.filter((r) => r.down).map((r) => r.relation.name);
    expect(down).toEqual(['fk_order_lines_order_id']);
    expect(scope.outside).toEqual(['other.suppliers']);
    expect(scope.keyless).toEqual([]);
  });

  it('se limite aux lignes désignées', () => {
    const scope = scopeOf('customers', false);
    expect(roles(scope)).toEqual({ customers: 'start', countries: 'referenced' });
    expect(scope.relations.every((r) => !r.down)).toBe(true);
    expect(scopeOf('customers', true, ['orders']).tables.map((t) => t.name)).toEqual([
      'customers',
      'countries',
    ]);
  });

  it('laisse de côté une table liée sans clé', () => {
    expect(scopeOf('products').keyless).toEqual(['app.reviews']);
  });

  it('trouve une clé sans clé primaire', () => {
    const required = (name: string, type = 'integer') => col(name, type, { nullable: false });
    const unique = { name: 'u', columns: ['ref'], unique: true, constraint: false };
    expect(tableKey('postgres', table('t', [required('ref'), col('x')], [unique]))).toEqual([
      'ref',
    ]);
    expect(tableKey('postgres', table('t', [col('ref'), col('x')], [unique]))).toEqual([]);
    // Table de liaison : ses deux colonnes.
    expect(tableKey('postgres', table('t', [required('a'), required('b')]))).toEqual(['a', 'b']);
    expect(tableKey('postgres', table('t', [required('a'), required('b', 'text')]))).toEqual([]);
  });

  it('écrit la demande au moteur', () => {
    const scope = scopeOf('orders');
    const request = collectRequest('postgres', 's', scope, 'SELECT 1', 100);
    const at = (name: string) => scope.tables.findIndex((t) => t.name === name);
    expect(request.start).toBe(0);
    expect(request.tables[at('order_lines')]).toMatchObject({
      name: 'app.order_lines',
      key: [0, 1],
    });
    expect(request.tables[at('customers')].columns[1]).toEqual({
      name: 'name',
      label: 'name',
      kind: 'text',
      sample: true,
    });
    expect(request.relations).toContainEqual({
      table: at('orders'),
      columns: [1],
      refTable: at('customers'),
      refColumns: [0],
      down: false,
    });
  });

  it('écrit la requête de départ', () => {
    const start = scopeOf('order_lines').tables[0];
    expect(startQuery('postgres', start, '', 10)).toBe(
      'SELECT order_id, line\nFROM app.order_lines\nLIMIT 10',
    );
    expect(startQuery('sql-server', start, 'WHERE line = 1 -- a;', 5)).toContain(
      'WHERE (line = 1 -- a\n)',
    );
  });
});

describe('ordre', () => {
  it('écrit les lignes désignées d’abord et reporte une boucle', () => {
    const { order, deferred, unresolved } = insertOrder(scopeOf('orders'));
    const names = order.map((t) => t.name);
    for (const r of scopeOf('orders').relations)
      if (!deferred.some((d) => d.relation === r.relation) && r.table !== r.refTable)
        expect(names.indexOf(r.relation.refTable)).toBeLessThan(names.indexOf(r.relation.table));
    // `employees.department_id` est obligatoire : c'est l'autre clé qui attend.
    expect(deferred.map((r) => r.relation.name)).toEqual(['fk_departments_manager_id']);
    expect(unresolved).toEqual([]);
  });

  it('signale une boucle obligatoire', () => {
    const required = (name: string) => col(name, 'integer', { nullable: false });
    const scope = buildScope(
      'postgres',
      [table('a', [pk(), required('b')]), table('b', [pk(), required('a')])],
      [fk('a', 'b', 'b'), fk('b', 'a', 'a')],
      'app.a',
      { linked: false },
    );
    const { order, unresolved } = insertOrder(scope);
    expect(order).toHaveLength(2);
    expect(unresolved).toHaveLength(1);
  });
});

describe('remplacements proposés', () => {
  const method = (name: string, type = 'varchar(80)', of = 'orders') =>
    suggestMethod('postgres', of, col(name, type));

  it('reconnaît les noms de colonnes', () => {
    expect(method('EMAIL_ADDRESS')).toBe('email');
    expect(method('PhoneNumber')).toBe('phone');
    expect(method('tel1')).toBe('phone');
    expect(method('hotel')).toBeNull();
    expect(method('DateNaissance', 'date')).toBe('birth-date');
    expect(method('date_of_birth', 'timestamp')).toBe('birth-date');
    expect(method('lieu_naissance')).toBe('city');
    expect(method('Prénom')).toBe('first-name');
    expect(method('nom')).toBe('last-name');
    expect(method('nom_produit')).toBeNull();
    expect(method('adresa')).toBe('address');
    expect(method('ip_address')).toBe('shape');
    expect(method('postal_code')).toBe('shape');
    expect(method('password_hash')).toBe('random');
    expect(method('notes', 'text')).toBe('text');
    expect(method('name')).toBeNull();
    expect(method('name', 'text', 'app_users')).toBe('full-name');
  });

  it('respecte le type et ce qui entoure le nom', () => {
    expect(method('email_id', 'integer')).toBeNull();
    expect(method('email_verified_at', 'timestamp')).toBeNull();
    expect(method('phone_type')).toBeNull();
    expect(method('phone', 'bigint')).toBe('shape');
    expect(method('email', 'boolean')).toBeNull();
    expect(method('notes', 'jsonb')).toBeNull();
  });
});

describe('plan des remplacements', () => {
  const scope = scopeOf('orders');
  const at = (t: string, c: string) => {
    const index = scope.tables.findIndex((x) => x.name === t);
    return { table: index, column: scope.tables[index].columns.findIndex((x) => x.name === c) };
  };
  const plan = (plans: ReturnType<typeof fakePlans>, t: string, c: string) =>
    plans.get(`app.${t}`)!.find((p) => p.column.name === c)!;

  it('propose, détecte et laisse choisir', () => {
    let plans = fakePlans('postgres', scope, {});
    expect(plan(plans, 'customers', 'email')).toMatchObject({
      method: 'email',
      origin: 'suggested',
      max: 120,
    });
    expect(plan(plans, 'products', 'name').method).toBeNull();
    plans = fakePlans('postgres', scope, { [columnId('app.customers', 'email')]: null }, [
      { ...at('products', 'name'), shape: 'phone' },
    ]);
    expect(plan(plans, 'customers', 'email')).toMatchObject({ method: null, origin: 'chosen' });
    expect(plan(plans, 'products', 'name')).toMatchObject({ method: 'phone', origin: 'detected' });
  });

  it('ne laisse jamais en clair une colonne protégée', () => {
    const plans = fakePlans('postgres', scope, { [columnId('app.products', 'name')]: null }, [
      { ...at('products', 'name'), shape: null },
    ]);
    expect(plan(plans, 'products', 'name')).toMatchObject({ method: 'shape', protected: true });
  });

  it('fait suivre une clé étrangère', () => {
    const plans = fakePlans('postgres', scope, { [columnId('app.countries', 'code')]: 'shape' });
    const root = plan(plans, 'countries', 'code');
    const follower = plan(plans, 'customers', 'country');
    expect(root).toMatchObject({ method: 'shape', unique: true, max: 2 });
    expect(follower).toMatchObject({
      method: 'shape',
      domain: root.domain,
      follows: { table: 'app.countries', column: 'code' },
    });
    expect(root.methods).not.toContain('empty');
    // Clés numériques : gardées, sans domaine partagé avec une autre table.
    expect(plan(plans, 'orders', 'id').method).toBeNull();
    expect(plan(plans, 'orders', 'id').domain).not.toBe(plan(plans, 'products', 'id').domain);
  });

  it('écrit les valeurs neutres des colonnes obligatoires', () => {
    const fakes = engineFakes(
      'postgres',
      ['text', 'integer', 'date', 'jsonb'].map((type) => ({
        column: col('x', type, { nullable: false }),
        method: 'empty' as const,
        origin: 'chosen' as const,
        methods: [],
        protected: false,
        unique: false,
      })),
    );
    expect(fakes.map((f) => f.neutral)).toEqual(['-', '0', '1970-01-01', '{}']);
  });
});

describe('écriture', () => {
  it('remplit à la fin les clés d’une boucle', () => {
    const scope = scopeOf('customers');
    const order = insertOrder(scope);
    const plans = new Map(
      scope.tables
        .filter((t) => t.name !== 'products')
        .map((t) => {
          const source = { name: t.name, query: '', columns: t.columns };
          const target = { provider: 'postgres' as const, schema: 'test', name: t.name };
          return [t.id, planAppend(source, target, t.columns, 'append')];
        }),
    );
    const written = writeTables('postgres', scope, order, fakePlans('postgres', scope, {}), plans);
    const find = (name: string) => written.find((w) => w.table === `test.${name}`)!;
    expect(find('customers').own).toEqual([[4]]);
    expect(find('customers').deferred).toEqual([]);
    expect(find('departments').deferred).toEqual([[1]]);
    expect(find('departments').own).toEqual([]);
    // Table sans ligne trouvée : pas écrite.
    expect(find('products')).toBeUndefined();
    expect(scope.tables[find('customers').index].name).toBe('customers');
  });

  it('crée tables, index et clés avant les lignes, et reprend la numérotation après', () => {
    const source = {
      name: 'orders',
      query: '',
      columns: [{ ...pk(), autoIncrement: true }, col('customer_id')],
      design: {
        indexes: [{ name: 'ix', columns: ['customer_id'], unique: false, constraint: false }],
        foreignKeys: [],
        checks: [],
      },
    };
    const plan = planCreate(
      'postgres',
      source,
      { provider: 'postgres', schema: 'test', name: 'orders' },
      { keys: true, indexes: true, foreignKeys: true },
    );
    const scope = buildScope('postgres', [table('orders', source.columns)], [], 'app.orders', {
      linked: true,
    });
    const [written] = writeTables(
      'postgres',
      scope,
      insertOrder(scope),
      fakePlans('postgres', scope, {}),
      new Map([['app.orders', plan]]),
    );
    expect(written.prepare.join('\n')).toMatch(/CREATE TABLE[^]*CREATE INDEX/);
    expect(written.finish).toHaveLength(1);
    expect(written.finish[0]).toContain('setval');
    expect(written.undo).toEqual(['DROP TABLE test.orders']);
  });
});

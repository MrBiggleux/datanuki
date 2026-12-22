import { describe, expect, it } from 'vitest';
import {
  copyKind,
  copyOrder,
  copyRefusal,
  planAppend,
  planCreate,
  resultColumns,
  tableQuery,
  targetDefault,
  targetName,
  targetType,
  type CopySource,
} from './tableCopy';
import type { ColumnInfo, SavedConnection } from './types';

const col = (name: string, dataType: string, more: Partial<ColumnInfo> = {}): ColumnInfo => ({
  name,
  dataType,
  nullable: true,
  primaryKey: false,
  ...more,
});

const ALL = { keys: true, indexes: true, foreignKeys: true };

describe('types', () => {
  it('traduit les types d’Oracle', () => {
    const pg = (type: string) => targetType('oracle', 'postgres', type);
    expect(pg('NUMBER(10,2)')).toBe('numeric(10,2)');
    expect(pg('NUMBER')).toBe('numeric');
    expect(pg('NUMBER(9)')).toBe('integer');
    expect(pg('NUMBER(18)')).toBe('bigint');
    expect(pg('NUMBER(38)')).toBe('numeric(38,0)');
    expect(pg('VARCHAR2(50 CHAR)')).toBe('varchar(50)');
    expect(pg('CLOB')).toBe('text');
    expect(pg('BLOB')).toBe('bytea');
    // La DATE d'Oracle porte une heure.
    expect(pg('DATE')).toBe('timestamp(0)');
    expect(pg('TIMESTAMP(6)')).toBe('timestamp');
    expect(pg('TIMESTAMP(6) WITH TIME ZONE')).toBe('timestamptz');
    expect(targetType('oracle', 'mysql', 'VARCHAR2(4000)')).toBe('longtext');
    expect(targetType('oracle', 'sqlite', 'NUMBER(9)')).toBe('INTEGER');
    // Type inconnu (objet, géométrie) : un texte.
    expect(pg('SDO_GEOMETRY')).toBe('text');
  });

  it('traduit vers Oracle et SQL Server', () => {
    expect(targetType('postgres', 'oracle', 'character varying(80)')).toBe('VARCHAR2(80 CHAR)');
    expect(targetType('postgres', 'oracle', 'text')).toBe('CLOB');
    expect(targetType('postgres', 'oracle', 'text', { keyed: true })).toBe('VARCHAR2(1000 CHAR)');
    expect(targetType('postgres', 'oracle', 'boolean')).toBe('NUMBER(1)');
    expect(targetType('postgres', 'sql-server', 'uuid')).toBe('uniqueidentifier');
    expect(targetType('postgres', 'sql-server', 'integer[]')).toBe('nvarchar(max)');
    expect(targetType('mysql', 'sql-server', 'varchar(9000)')).toBe('nvarchar(max)');
    expect(targetType('mysql', 'postgres', 'tinyint(1)')).toBe('boolean');
    expect(targetType('mysql', 'postgres', 'bigint(20) unsigned')).toBe('numeric(20,0)');
    // Décimal sans précision (colonne d'un résultat) : jamais arrondi à l'entier.
    expect(targetType('sql-server', 'mysql', 'decimaln')).toBe('decimal(38,10)');
    expect(targetType('sql-server', 'mysql', 'datetime2(7)')).toBe('datetime(6)');
    expect(targetType('sql-server', 'mysql', 'datetimeoffset(7)')).toBe('datetime(6)');
  });

  it('garde le type entre deux bases du même type, sauf ce qui ne s’y recrée pas', () => {
    expect(targetType('postgres', 'postgres', 'integer[]')).toBe('integer[]');
    expect(targetType('postgres', 'postgres', 'inet')).toBe('inet');
    expect(targetType('postgres', 'postgres', 'humeur')).toBe('text');
    expect(targetType('mysql', 'mariadb', "enum('a','b')")).toBe("enum('a','b')");
    expect(targetType('sql-server', 'sql-server', 'timestamp')).toBe('binary(8)');
    // Colonnes d'un résultat : noms internes des pilotes, sans longueur.
    expect(targetType('sql-server', 'sql-server', 'intn', { exact: false })).toBe('bigint');
    expect(targetType('sqlite', 'postgres', '', { kind: 'number' })).toBe('numeric');
  });

  it('écrit les valeurs selon le type de la cible', () => {
    expect(copyKind('oracle', 'NUMBER(1)')).toBe('number');
    expect(copyKind('sql-server', 'bit')).toBe('bool');
    expect(copyKind('sql-server', 'timestamp')).toBe('binary');
    expect(copyKind('postgres', 'time without time zone')).toBe('text');
    expect(copyKind('postgres', 'timestamp with time zone')).toBe('date');
    expect(copyKind('mysql', 'json')).toBe('text');
  });
});

it('adapte la casse des noms et les valeurs par défaut', () => {
  expect(targetName('oracle', 'postgres', 'EMPLOYEE_ID')).toBe('employee_id');
  expect(targetName('oracle', 'postgres', 'EmployeeId')).toBe('EmployeeId');
  expect(targetName('postgres', 'oracle', 'employee_id')).toBe('EMPLOYEE_ID');
  expect(targetName('sql-server', 'sqlite', 'Clients')).toBe('Clients');

  expect(targetDefault('oracle', 'postgres', 'SYSDATE', 'timestamp(0)')).toBe('CURRENT_TIMESTAMP');
  expect(targetDefault('oracle', 'postgres', 'SYSDATE', 'date')).toBe('');
  expect(targetDefault('postgres', 'mysql', 'now()', 'datetime(6)')).toBe('CURRENT_TIMESTAMP(6)');
  expect(
    targetDefault('postgres', 'oracle', "'neuf'::character varying", 'VARCHAR2(20 CHAR)'),
  ).toBe("'neuf'");
  expect(targetDefault('postgres', 'oracle', 'true', 'NUMBER(1)')).toBe('1');
  expect(targetDefault('mysql', 'postgres', '0', 'boolean')).toBe('FALSE');
  expect(targetDefault('sql-server', 'postgres', 'NEWID()', 'uuid')).toBe('');
  expect(targetDefault('postgres', 'postgres', "nextval('t_id_seq'::regclass)", 'integer')).toBe(
    '',
  );
  expect(targetDefault('postgres', 'postgres', 'gen_random_uuid()', 'uuid')).toBe(
    'gen_random_uuid()',
  );
});

const orders: CopySource = {
  name: 'ORDERS',
  query: 'SELECT 1',
  comment: 'Commandes',
  columns: [
    col('ID', 'NUMBER', { nullable: false, primaryKey: true, autoIncrement: true }),
    col('CUSTOMER_ID', 'NUMBER(10)', { nullable: false }),
    col('LABEL', 'VARCHAR2(80)', { default: "'x'" }),
    col('NOTE', 'CLOB'),
  ],
  design: {
    indexes: [
      {
        name: 'IX_ORDERS_CUSTOMER',
        columns: ['CUSTOMER_ID DESC'],
        unique: false,
        constraint: false,
      },
      { name: 'UQ_ORDERS_LABEL', columns: ['LABEL'], unique: true, constraint: true },
      { name: 'IX_UPPER', columns: ['UPPER("LABEL")'], unique: false, constraint: false },
    ],
    foreignKeys: [
      {
        name: 'FK_ORDERS_CUSTOMERS',
        columns: ['CUSTOMER_ID'],
        refSchema: 'HR',
        refTable: 'CUSTOMERS',
        refColumns: ['ID'],
        onDelete: 'cascade',
        onUpdate: 'no-action',
      },
    ],
    checks: [{ name: 'CK', expression: '"ID" > 0' }],
  },
};

describe('table créée', () => {
  it('traduit la table entière d’Oracle vers PostgreSQL', () => {
    const plan = planCreate(
      'oracle',
      orders,
      { provider: 'postgres', schema: 'boutique', name: 'orders' },
      ALL,
      new Map([['CUSTOMERS', { name: 'customers', types: new Map([['ID', 'integer']]) }]]),
    );
    expect(plan.prepare).toEqual([
      `CREATE TABLE boutique.orders (
    id bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL,
    customer_id integer NOT NULL,
    label varchar(80) DEFAULT 'x',
    note text,
    PRIMARY KEY (id),
    CONSTRAINT uq_orders_label UNIQUE (label)
)`,
      `COMMENT ON TABLE boutique.orders IS 'Commandes'`,
    ]);
    expect(plan.finish).toEqual([
      "SELECT setval(pg_get_serial_sequence('boutique.orders', 'id'), GREATEST(MAX(id), nextval(pg_get_serial_sequence('boutique.orders', 'id')))) FROM boutique.orders",
      'CREATE INDEX ix_orders_customer ON boutique.orders (customer_id DESC)',
      'ALTER TABLE boutique.orders ADD CONSTRAINT fk_orders_customers FOREIGN KEY (customer_id) REFERENCES boutique.customers (id) ON DELETE CASCADE',
    ]);
    expect(plan.undo).toEqual(['DROP TABLE boutique.orders']);
    // Index sur une expression et CHECK : écrits dans la syntaxe d'Oracle, non repris.
    expect(plan.dropped).toEqual(['IX_UPPER', 'CK']);
    expect(plan.columns.map((c) => [c.name, c.kind])).toEqual([
      ['id', 'number'],
      ['customer_id', 'number'],
      ['label', 'text'],
      ['note', 'text'],
    ]);
  });

  it('sans clé ni index, et sans clé étrangère vers une table laissée de côté', () => {
    const target = { provider: 'sqlite', schema: 'main', name: 'orders' } as const;
    const bare = planCreate('oracle', orders, target, {
      keys: false,
      indexes: false,
      foreignKeys: false,
    });
    expect(bare.prepare.join()).not.toMatch(/PRIMARY|UNIQUE|REFERENCES/);
    expect(bare.finish).toEqual([]);
    expect(planCreate('oracle', orders, target, ALL).dropped).toContain('FK_ORDERS_CUSTOMERS');
    const linked = planCreate(
      'oracle',
      orders,
      target,
      ALL,
      new Map([['CUSTOMERS', { name: 'clients', types: new Map() }]]),
    );
    expect(linked.prepare[0]).toContain('REFERENCES clients (id)');
  });

  it('garde les valeurs d’une identité de SQL Server, renomme les contraintes d’une copie', () => {
    const plan = planCreate(
      'oracle',
      orders,
      { provider: 'sql-server', schema: 'dbo', name: 'orders_2026' },
      ALL,
    );
    expect(plan.identity).toBe(true);
    expect(plan.prepare[0]).toContain('id bigint IDENTITY(1,1) NOT NULL');
    expect(plan.prepare[0]).toContain('uq_orders_2026_label');
    expect(plan.finish[0]).toMatch(/CREATE INDEX ix_orders_2026_customer_id/);
  });

  it('crée la table d’un résultat, aux noms de colonnes uniques', () => {
    const source: CopySource = {
      name: 'bilan',
      query: 'SELECT …',
      ...resultColumns([
        { name: 'id', typeName: 'int4', kind: 'number' },
        { name: '?column?', typeName: 'numeric', kind: 'number' },
        { name: 'ID', typeName: 'varchar', kind: 'text' },
      ]),
    };
    const plan = planCreate(
      'postgres',
      source,
      { provider: 'postgres', schema: 'public', name: 'bilan' },
      ALL,
    );
    expect(plan.prepare[0]).toBe(
      'CREATE TABLE public.bilan (\n    id integer,\n    column_2 numeric,\n    "ID_2" text\n)',
    );
  });
});

it('ajoute à une table existante, colonnes rapprochées par leur nom', () => {
  const plan = planAppend(
    orders,
    { provider: 'sql-server', schema: 'dbo', name: 'Orders' },
    [
      col('Id', 'int', { autoIncrement: true, primaryKey: true, nullable: false }),
      col('Version', 'rowversion'),
      col('Label', 'nvarchar(80)'),
      col('Created', 'datetime'),
      col('CustomerId', 'int'),
    ],
    'replace',
  );
  expect(plan.columns.map((c) => [c.name, c.source])).toEqual([
    ['Id', 0],
    ['Label', 2],
    ['CustomerId', 1],
  ]);
  expect(plan).toMatchObject({ identity: true, emptyFirst: true, prepare: [], undo: [] });
  expect(plan.leftOut).toEqual(['NOTE']);
  const dates = planAppend(
    { ...orders, columns: [col('CREATED', 'TIMESTAMP(6)')] },
    { provider: 'sql-server', schema: 'dbo', name: 'Orders' },
    [col('Created', 'datetime')],
    'append',
  );
  expect(dates.columns[0].fraction).toBe(3);
});

it('range les tables selon leurs clés étrangères, même en boucle', () => {
  const table = (name: string, ...refs: string[]) => ({
    name,
    design: {
      indexes: [],
      checks: [],
      foreignKeys: refs.map((refTable) => ({
        ...orders.design!.foreignKeys[0],
        refTable,
      })),
    },
  });
  const names = (list: { name: string }[]) => list.map((s) => s.name);
  expect(names(copyOrder([table('c', 'b'), table('b', 'a', 'b'), table('a')]))).toEqual([
    'a',
    'b',
    'c',
  ]);
  expect(names(copyOrder([table('a', 'b'), table('b', 'a')]))).toEqual(['a', 'b']);
});

it('écarte les connexions qui ne peuvent rien recevoir', () => {
  const c = (more: Partial<SavedConnection>) =>
    copyRefusal({ provider: 'postgres', file: '', hasPassword: true, integrated: false, ...more });
  expect(c({})).toBeNull();
  expect(c({ hasPassword: false })).toBe('password');
  expect(c({ readOnly: true })).toBe('read-only');
  expect(c({ provider: 'salesforce' })).toBe('provider');
  expect(c({ provider: 'duckdb', file: ':memory:', hasPassword: false })).toBe('memory');
  expect(c({ provider: 'duckdb', file: ':workbench:', hasPassword: false })).toBeNull();
});

it('lit une table colonne par colonne', () => {
  expect(
    tableQuery('sql-server', { schema: 'dbo', name: 'Order' }, [
      col('Id', 'int'),
      col('Key', 'int'),
    ]),
  ).toBe('SELECT Id, [Key] FROM dbo.[Order]');
});

// Exemples de code EF Core (SQL Server, PostgreSQL) écrits dans le dossier
// DATANUKI_EFCORE_SAMPLES, pour les compiler et les exécuter avec EF Core lui-même :
//   DATANUKI_EFCORE_SAMPLES=/tmp/efcore npx vitest run src/lib/efcore
//   dotnet run --project tools/efcore-check -- /tmp/efcore/sqlserver
// Sans la variable, rien n'est écrit (test ignoré).

import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, it } from 'vitest';
import type { EdmRoutine, EdmTable } from '../edmx/model';
import type { ColumnInfo, Relation } from '../types';
import { scaffoldEfCore, type EfCoreOptions } from './scaffold';

const c = (name: string, dataType: string, extra: Partial<ColumnInfo> = {}): ColumnInfo => ({
  name,
  dataType,
  nullable: true,
  primaryKey: false,
  default: null,
  ...extra,
});
const out = process.env.DATANUKI_EFCORE_SAMPLES ?? '';

const write = (
  dir: string,
  files: { name: string; text: string }[],
  extra: Record<string, string> = {},
) => {
  mkdirSync(`${out}/${dir}`, { recursive: true });
  for (const f of files) writeFileSync(`${out}/${dir}/${f.name}`, f.text);
  for (const [name, text] of Object.entries(extra)) writeFileSync(`${out}/${dir}/${name}`, text);
};

describe.skipIf(!out)('exemples pour EF Core', () => {
  it('SQL Server', () => {
    const options: EfCoreOptions = {
      namespace: 'Ventes.Data',
      context: 'VentesContext',
      provider: 'sql-server',
      pluralize: true,
      databaseNames: false,
      nullableReferences: true,
    };
    const tables: EdmTable[] = [
      {
        schema: 'dbo',
        name: 'Customers',
        kind: 'table',
        columns: [
          c('Id', 'int', { nullable: false, primaryKey: true }),
          c('Name', 'nvarchar(100)', { nullable: false }),
          c('Notes', 'nvarchar(max)'),
          c('Photo', 'varbinary(max)'),
          c('Code', 'char(3)'),
          c('Created', 'datetime2(7)', { nullable: false, default: '(sysdatetime())' }),
          c('Offset', 'datetimeoffset(7)'),
          c('Vip', 'bit', { nullable: false, default: '((0))' }),
          c('Guid', 'uniqueidentifier'),
          c('Version', 'timestamp', { nullable: false }),
          c('Owner', 'sysname'),
          c('Ratio', 'float'),
          c('Price', 'money'),
          c('Legacy', 'text'),
          c('Born', 'date'),
          c('At', 'time(7)'),
          c('Customer', 'nvarchar(10)'),
        ],
      },
      {
        schema: 'dbo',
        name: 'Orders',
        kind: 'table',
        columns: [
          c('Id', 'int', { nullable: false, primaryKey: true }),
          c('CustomerId', 'int', { nullable: false }),
          c('ParentId', 'int'),
          c('BillingCustomerId', 'int'),
          c('Total', 'decimal(12,2)'),
        ],
      },
      {
        schema: 'sales',
        name: 'order_lines',
        kind: 'table',
        columns: [
          c('order_id', 'int', { nullable: false, primaryKey: true }),
          c('line_no', 'int', { nullable: false, primaryKey: true }),
          c('qty', 'int', { nullable: false }),
        ],
      },
      {
        schema: 'dbo',
        name: 'CustomerTotals',
        kind: 'view',
        columns: [c('CustomerId', 'int'), c('Revenue', 'money')],
      },
    ];
    const relations: Relation[] = [
      {
        name: 'FK_Orders_Customers',
        schema: 'dbo',
        table: 'Orders',
        columns: ['CustomerId'],
        refSchema: 'dbo',
        refTable: 'Customers',
        refColumns: ['Id'],
      },
      {
        name: 'FK_Orders_Billing',
        schema: 'dbo',
        table: 'Orders',
        columns: ['BillingCustomerId'],
        refSchema: 'dbo',
        refTable: 'Customers',
        refColumns: ['Id'],
      },
      {
        name: 'FK_Orders_Parent',
        schema: 'dbo',
        table: 'Orders',
        columns: ['ParentId'],
        refSchema: 'dbo',
        refTable: 'Orders',
        refColumns: ['Id'],
      },
      {
        name: 'FK_order_lines_Orders',
        schema: 'sales',
        table: 'order_lines',
        columns: ['order_id'],
        refSchema: 'dbo',
        refTable: 'Orders',
        refColumns: ['Id'],
      },
    ];
    const routines: EdmRoutine[] = [
      {
        schema: 'dbo',
        name: 'usp_MonthlyReport',
        kind: 'procedure',
        parameters: [{ name: '@Month', dataType: 'char(7)', mode: 'in' }],
        columns: [
          c('city', 'nvarchar(80)'),
          c('orders', 'int', { nullable: false }),
          c('revenue', 'decimal(38,2)'),
        ],
      },
      {
        schema: 'dbo',
        name: 'usp_Archive',
        kind: 'procedure',
        parameters: [{ name: '@Before', dataType: 'date', mode: 'in' }],
        columns: [],
      },
      {
        schema: 'dbo',
        name: 'usp_Count',
        kind: 'procedure',
        parameters: [{ name: '@Count', dataType: 'int', mode: 'in-out' }],
        columns: [],
      },
      {
        schema: 'dbo',
        name: 'fn_CustomerOrders',
        kind: 'function',
        parameters: [{ name: '@CustomerId', dataType: 'int', mode: 'in' }],
        columns: [c('Id', 'int', { nullable: false }), c('Total', 'decimal(12,2)')],
      },
      {
        schema: 'dbo',
        name: 'fn_CustomerLevel',
        kind: 'function',
        parameters: [{ name: '@Revenue', dataType: 'decimal(12,2)', mode: 'in' }],
        returns: 'varchar(10)',
        columns: [],
      },
    ];
    const { files, notes } = scaffoldEfCore(tables, relations, routines, options);
    write('sqlserver', files, {
      'notes.json': JSON.stringify(notes, null, 1),
      'provider.txt': 'sql-server',
    });
  });

  it('PostgreSQL (exécutable sur une vraie base : schema.sql)', () => {
    const options: EfCoreOptions = {
      namespace: 'Boutique.Data',
      context: 'BoutiqueContext',
      provider: 'postgres',
      pluralize: true,
      databaseNames: false,
      nullableReferences: true,
    };
    const s = 'efcore_check';
    const tables: EdmTable[] = [
      {
        schema: s,
        name: 'items',
        kind: 'table',
        columns: [
          c('id', 'integer', {
            nullable: false,
            primaryKey: true,
            default: `nextval('${s}.items_id_seq'::regclass)`,
          }),
          c('label', 'character varying(80)', { nullable: false }),
          c('price', 'numeric(12,2)'),
          c('qty', 'bigint'),
          c('tags', 'text[]'),
          c('meta', 'jsonb'),
          c('uid', 'uuid'),
          c('seen', 'timestamp with time zone'),
          c('day', 'date'),
          c('span', 'interval'),
          c('ok', 'boolean', { nullable: false, default: 'true' }),
          c('code', 'character(3)'),
          c('ratio', 'double precision'),
          c('raw', 'bytea'),
          c('at', 'timestamp without time zone'),
          c('note', 'text'),
        ],
      },
      {
        schema: s,
        name: 'lines',
        kind: 'table',
        columns: [
          c('id', 'integer', {
            nullable: false,
            primaryKey: true,
            default: `nextval('${s}.lines_id_seq'::regclass)`,
          }),
          c('item_id', 'integer'),
          c('qty', 'integer', { nullable: false }),
          c('parent_id', 'integer'),
        ],
      },
      {
        schema: s,
        name: 'item_totals',
        kind: 'view',
        columns: [c('item_id', 'integer'), c('total', 'bigint')],
      },
    ];
    const relations: Relation[] = [
      {
        name: 'lines_item_id_fkey',
        schema: s,
        table: 'lines',
        columns: ['item_id'],
        refSchema: s,
        refTable: 'items',
        refColumns: ['id'],
      },
      {
        name: 'lines_parent_id_fkey',
        schema: s,
        table: 'lines',
        columns: ['parent_id'],
        refSchema: s,
        refTable: 'lines',
        refColumns: ['id'],
      },
    ];
    const routines: EdmRoutine[] = [
      {
        schema: s,
        name: 'labels',
        kind: 'function',
        parameters: [{ name: 'p', dataType: 'text', mode: 'in' }],
        returns: 'TABLE(id integer, label character varying)',
        columns: [c('id', 'integer'), c('label', 'character varying')],
      },
      {
        schema: s,
        name: 'twice',
        kind: 'function',
        parameters: [{ name: 'x', dataType: 'integer', mode: 'in' }],
        returns: 'integer',
        columns: [],
      },
      {
        schema: s,
        name: 'touch',
        kind: 'procedure',
        parameters: [{ name: 'before', dataType: 'date', mode: 'in' }],
        columns: [],
      },
    ];
    const schema = `
DROP SCHEMA IF EXISTS ${s} CASCADE;
CREATE SCHEMA ${s};
CREATE TABLE ${s}.items (id serial PRIMARY KEY, label character varying(80) NOT NULL, price numeric(12,2), qty bigint,
  tags text[], meta jsonb, uid uuid, seen timestamp with time zone, day date, span interval, ok boolean NOT NULL DEFAULT true,
  code character(3), ratio double precision, raw bytea, at timestamp without time zone, note text);
CREATE TABLE ${s}.lines (id serial PRIMARY KEY, item_id integer CONSTRAINT lines_item_id_fkey REFERENCES ${s}.items(id),
  qty integer NOT NULL, parent_id integer CONSTRAINT lines_parent_id_fkey REFERENCES ${s}.lines(id));
CREATE VIEW ${s}.item_totals AS SELECT item_id, sum(qty)::bigint AS total FROM ${s}.lines GROUP BY item_id;
CREATE FUNCTION ${s}.labels(p text) RETURNS TABLE (id integer, label character varying)
  LANGUAGE sql AS $$ SELECT id, label FROM ${s}.items WHERE label LIKE p $$;
CREATE FUNCTION ${s}.twice(x integer) RETURNS integer LANGUAGE sql AS $$ SELECT x * 2 $$;
CREATE PROCEDURE ${s}.touch(before date) LANGUAGE sql AS $$ UPDATE ${s}.items SET day = before WHERE day IS NULL $$;
INSERT INTO ${s}.items (label, price, tags, meta, day) VALUES ('Café', 12.5, ARRAY['a','b'], '{"k": 1}', NULL), ('Thé', 3, NULL, NULL, '2026-10-22');
INSERT INTO ${s}.lines (item_id, qty) VALUES (1, 2), (1, 3), (2, 1);
UPDATE ${s}.lines SET parent_id = 1 WHERE id = 2;
`;
    const { files, notes } = scaffoldEfCore(tables, relations, routines, options);
    write('postgres', files, {
      'schema.sql': schema,
      'notes.json': JSON.stringify(notes, null, 1),
      'provider.txt': 'postgres',
    });
  });

  it('MySQL (exécutable sur une vraie base efcore_check : schema.sql)', () => {
    const options: EfCoreOptions = {
      namespace: 'Boutique.Data',
      context: 'BoutiqueContext',
      provider: 'mysql',
      pluralize: true,
      databaseNames: false,
      nullableReferences: true,
    };
    const s = 'efcore_check';
    const tables: EdmTable[] = [
      {
        schema: s,
        name: 'items',
        kind: 'table',
        columns: [
          c('id', 'int', { nullable: false, primaryKey: true }),
          c('label', 'varchar(80)', { nullable: false }),
          c('price', 'decimal(12,2)'),
          c('ok', 'tinyint(1)', { nullable: false, default: '1' }),
          c('seen', 'datetime'),
          c('day', 'date'),
          c('meta', 'json'),
          c('note', 'text'),
          c('big', 'bigint'),
        ],
      },
      {
        schema: s,
        name: 'lines',
        kind: 'table',
        columns: [
          c('id', 'int', { nullable: false, primaryKey: true }),
          c('item_id', 'int'),
          c('qty', 'int', { nullable: false }),
        ],
      },
      {
        schema: s,
        name: 'item_totals',
        kind: 'view',
        columns: [c('item_id', 'int'), c('total', 'decimal(32,0)')],
      },
    ];
    const relations: Relation[] = [
      {
        name: 'fk_lines_items',
        schema: s,
        table: 'lines',
        columns: ['item_id'],
        refSchema: s,
        refTable: 'items',
        refColumns: ['id'],
      },
    ];
    const routines: EdmRoutine[] = [
      {
        schema: s,
        name: 'items_by_label',
        kind: 'procedure',
        parameters: [{ name: 'p', dataType: 'varchar(80)', mode: 'in' }],
        columns: [],
      },
      {
        schema: s,
        name: 'twice',
        kind: 'function',
        parameters: [{ name: 'x', dataType: 'int', mode: 'in' }],
        returns: 'int',
        columns: [],
      },
    ];
    const schema = `
DROP VIEW IF EXISTS item_totals;
DROP TABLE IF EXISTS \`lines\`;
DROP TABLE IF EXISTS items;
DROP PROCEDURE IF EXISTS items_by_label;
DROP FUNCTION IF EXISTS twice;
CREATE TABLE items (id int AUTO_INCREMENT PRIMARY KEY, label varchar(80) NOT NULL, price decimal(12,2),
  ok tinyint(1) NOT NULL DEFAULT 1, seen datetime, day date, meta json, note text, big bigint);
CREATE TABLE \`lines\` (id int AUTO_INCREMENT PRIMARY KEY, item_id int, qty int NOT NULL,
  CONSTRAINT fk_lines_items FOREIGN KEY (item_id) REFERENCES items (id));
CREATE VIEW item_totals AS SELECT item_id, SUM(qty) AS total FROM \`lines\` GROUP BY item_id;
CREATE PROCEDURE items_by_label(IN p varchar(80)) SELECT id, label FROM items WHERE label LIKE p;
CREATE FUNCTION twice(x int) RETURNS int DETERMINISTIC RETURN x * 2;
INSERT INTO items (label, price, meta, day) VALUES ('Café', 12.5, '{"k": 1}', NULL), ('Thé', 3, NULL, '2026-10-22');
INSERT INTO \`lines\` (item_id, qty) VALUES (1, 2), (1, 3), (2, 1);
`;
    const { files, notes } = scaffoldEfCore(tables, relations, routines, options);
    write('mysql', files, {
      'schema.sql': schema,
      'notes.json': JSON.stringify(notes, null, 1),
      'provider.txt': 'mysql',
    });
  });
});

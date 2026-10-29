// Exemples d'EDMX (SQL Server, PostgreSQL, mise à jour) écrits dans le dossier
// DATANUKI_EDMX_SAMPLES, pour les faire valider par Entity Framework 6 lui-même :
//   DATANUKI_EDMX_SAMPLES=/tmp/edmx npx vitest run src/lib/edmx
//   dotnet run --project tools/edmx-check -- /tmp/edmx/*.edmx
// Sans la variable, rien n'est écrit (test ignoré).

import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, it } from 'vitest';
import type { ColumnInfo } from '../types';
import { generateEdmx, updateEdmx, type EdmRoutine, type EdmTable, type EdmxOptions } from './edmx';
import { applyModelChanges } from './refactor';

const c = (name: string, dataType: string, extra: Partial<ColumnInfo> = {}): ColumnInfo => ({
  name,
  dataType,
  nullable: true,
  primaryKey: false,
  default: null,
  ...extra,
});
const out = process.env.DATANUKI_EDMX_SAMPLES ?? '';

describe.skipIf(!out)('exemples pour Entity Framework 6', () => {
  it('SQL Server', () => {
    mkdirSync(out, { recursive: true });
    const options: EdmxOptions = {
      namespace: 'VentesModel',
      container: 'VentesEntities',
      provider: 'sql-server',
      providerName: 'System.Data.SqlClient',
      providerManifestToken: '2012',
      pluralize: true,
    };
    const tables: EdmTable[] = [
      {
        schema: 'dbo',
        name: 'Customers',
        kind: 'table',
        columns: [
          c('Id', 'int', { nullable: false, primaryKey: true, default: null }),
          c('Name', 'nvarchar(100)', { nullable: false }),
          c('Notes', 'nvarchar(max)'),
          c('Photo', 'varbinary(max)'),
          c('Code', 'char(3)'),
          c('Created', 'datetime2(7)', { nullable: false }),
          c('Offset', 'datetimeoffset(7)'),
          c('Vip', 'bit', { nullable: false }),
          c('Guid', 'uniqueidentifier'),
          c('Version', 'timestamp', { nullable: false }),
          c('Owner', 'sysname'),
          c('Ratio', 'float'),
          c('Price', 'money'),
          c('Legacy', 'text'),
          c('Born', 'date'),
          c('At', 'time(7)'),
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
          c('Total', 'decimal(12,2)'),
        ],
      },
      {
        schema: 'dbo',
        name: 'CustomerTotals',
        kind: 'view',
        columns: [c('CustomerId', 'int'), c('Revenue', 'money')],
      },
    ];
    const relations = [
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
        name: 'FK_Orders_Parent',
        schema: 'dbo',
        table: 'Orders',
        columns: ['ParentId'],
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
        parameters: [
          { name: '@Before', dataType: 'date', mode: 'in' },
          { name: '@Count', dataType: 'int', mode: 'in-out' },
        ],
        columns: [],
      },
      {
        schema: 'dbo',
        name: 'fn_CustomerOrders',
        kind: 'function',
        parameters: [{ name: '@CustomerId', dataType: 'int', mode: 'in' }],
        columns: [
          c('Id', 'int', { nullable: false }),
          c('Total', 'decimal(12,2)'),
          c('Note', 'nvarchar(max)'),
        ],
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
    writeFileSync(
      `${out}/sqlserver.edmx`,
      generateEdmx(tables, relations, options, new Map(), routines).xml,
    );
  });

  it('PostgreSQL', () => {
    const options: EdmxOptions = {
      namespace: 'BoutiqueModel',
      container: 'BoutiqueEntities',
      provider: 'postgres',
      providerName: 'Npgsql',
      providerManifestToken: '8.1.3',
      pluralize: true,
    };
    const items: EdmTable = {
      schema: 'public',
      name: 'items',
      kind: 'table',
      columns: [
        c('id', 'integer', {
          nullable: false,
          primaryKey: true,
          default: "nextval('items_id_seq'::regclass)",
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
        c('ok', 'boolean'),
        c('ip', 'inet'),
        c('code', 'character(3)'),
        c('ratio', 'double precision'),
        c('small', 'smallint'),
        c('raw', 'bytea'),
        c('at', 'timestamp(3) without time zone'),
        c('mood', 'mood'),
      ],
    };
    const lines: EdmTable = {
      schema: 'public',
      name: 'lines',
      kind: 'table',
      columns: [
        c('id', 'integer', { nullable: false, primaryKey: true }),
        c('item_id', 'integer'),
        c('qty', 'integer', { nullable: false }),
      ],
    };
    const view: EdmTable = {
      schema: 'public',
      name: 'item_totals',
      kind: 'view',
      columns: [c('item_id', 'integer'), c('total', 'numeric')],
    };
    const relations = [
      {
        name: 'lines_item_id_fkey',
        schema: 'public',
        table: 'lines',
        columns: ['item_id'],
        refSchema: 'public',
        refTable: 'items',
        refColumns: ['id'],
      },
    ];
    const routines: EdmRoutine[] = [
      {
        schema: 'public',
        name: 'labels',
        kind: 'function',
        parameters: [{ name: 'p', dataType: 'text', mode: 'in' }],
        returns: 'TABLE(id integer, label text)',
        columns: [c('id', 'integer'), c('label', 'text')],
      },
      {
        schema: 'public',
        name: 'archive_orders',
        kind: 'procedure',
        parameters: [{ name: 'before', dataType: 'date', mode: 'in' }],
        columns: [],
      },
      {
        schema: 'public',
        name: 'twice',
        kind: 'function',
        parameters: [{ name: 'x', dataType: 'integer', mode: 'in' }],
        returns: 'integer',
        columns: [],
      },
    ];
    const first = generateEdmx([items, lines, view], relations, options, new Map(), routines).xml;
    writeFileSync(`${out}/postgres.edmx`, first);
    // Mise à jour : colonne ajoutée, table retirée, fonction modifiée, procédure retirée.
    const updated = updateEdmx(
      first,
      [{ ...items, columns: [...items.columns, c('note', 'text')] }, view],
      [],
      options,
      new Map(),
      [
        { ...routines[0], columns: [...routines[0].columns, c('price', 'numeric(12,2)')] },
        routines[2],
      ],
    );
    writeFileSync(`${out}/postgres-updated.edmx`, updated.xml);
    writeFileSync(`${out}/postgres-updated.changes.json`, JSON.stringify(updated.changes, null, 1));
    // Modifications du modèle conceptuel (aides IA) : noms C#, concurrence ; puis mise à jour.
    const renamed = applyModelChanges(first, [
      { kind: 'rename-entity', target: 'item', name: 'Item' },
      { kind: 'rename-entity', target: 'line', name: 'OrderLine' },
      { kind: 'rename-set', target: 'lines', name: 'OrderLines' },
      { kind: 'rename-property', entity: 'item', target: 'id', name: 'Id' },
      { kind: 'rename-property', entity: 'line', target: 'item_id', name: 'ItemId' },
      { kind: 'rename-navigation', entity: 'line', target: 'item', name: 'Product' },
      { kind: 'rename-navigation', entity: 'item', target: 'lines', name: 'OrderLines' },
      { kind: 'rename-function', target: 'labels', name: 'Labels' },
      { kind: 'concurrency', entity: 'line', target: 'qty' },
    ]);
    const failed = renamed.results.filter((r) => r.error);
    if (failed.length) throw new Error(JSON.stringify(failed));
    writeFileSync(`${out}/postgres-renamed.edmx`, renamed.xml);
    writeFileSync(
      `${out}/postgres-renamed-updated.edmx`,
      updateEdmx(
        renamed.xml,
        [{ ...items, columns: [...items.columns, c('note', 'text')] }, lines, view],
        relations,
        options,
        new Map(),
        routines,
      ).xml,
    );
  });
});

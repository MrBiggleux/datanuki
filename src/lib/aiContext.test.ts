import { describe, expect, it } from 'vitest';
import { focusTables, planText, schemaText, type SchemaParts } from './aiContext';
import type { ColumnInfo } from './types';

const col = (name: string, dataType: string, extra: Partial<ColumnInfo> = {}): ColumnInfo => ({
  name,
  dataType,
  nullable: true,
  primaryKey: false,
  ...extra,
});

const parts: SchemaParts = {
  tables: [
    {
      table: 'customers',
      columns: [
        col('id', 'integer', { primaryKey: true }),
        col('name', 'text', { nullable: false }),
      ],
    },
    {
      table: 'orders',
      columns: [col('id', 'integer', { primaryKey: true }), col('customer_id', 'integer')],
    },
    { table: 'products', columns: [col('id', 'integer'), col('label', 'text')] },
  ],
  kinds: { products: 'view' },
  relations: [
    {
      name: 'fk_orders_customer',
      schema: 'public',
      table: 'orders',
      columns: ['customer_id'],
      refSchema: 'public',
      refTable: 'customers',
      refColumns: ['id'],
    },
  ],
  designs: {
    orders: {
      indexes: [
        { name: 'ix_orders_customer', columns: ['customer_id'], unique: false, constraint: false },
      ],
      foreignKeys: [],
      checks: [],
    },
  },
};

describe('contexte des aides IA', () => {
  it('tables utiles : citées par le SQL ou nommées dans la consigne', () => {
    const names = parts.tables.map((t) => t.table);
    expect(focusTables(names, 'SELECT * FROM public.orders o JOIN "customers" c ON 1 = 1')).toEqual(
      ['customers', 'orders'],
    );
    // Singulier ou pluriel, casse indifférente.
    expect(focusTables(names, '', 'Les PRODUCT les plus vendus')).toEqual(['products']);
    expect(focusTables(names, '', 'chiffre par customer')).toEqual(['customers']);
  });

  it('schéma détaillé : tables utiles en premier, types, clés et index', () => {
    const text = schemaText(parts, ['orders'], 10_000);
    expect(text.split('\n').slice(0, 5)).toEqual([
      'orders (table)',
      '  id integer PK',
      '  customer_id integer',
      '  → (customer_id) references customers(id)',
      '  index ix_orders_customer (customer_id)',
    ]);
    expect(text).toContain('  name text NOT NULL');
    expect(text).toContain('products (view)');
  });

  it('commentaires de la base : en fin de ligne, sur une ligne, bornés', () => {
    const commented: SchemaParts = {
      ...parts,
      tables: parts.tables.map((t) =>
        t.table === 'customers'
          ? {
              ...t,
              comment: 'Clients\nactifs et anciens',
              columns: t.columns.map((c) =>
                c.name === 'name' ? { ...c, comment: 'x'.repeat(300) } : c,
              ),
            }
          : t,
      ),
    };
    const lines = schemaText(commented, ['customers'], 10_000).split('\n');
    expect(lines[0]).toBe('customers (table) -- Clients actifs et anciens');
    expect(lines[2]).toBe(`  name text NOT NULL -- ${'x'.repeat(199)}…`);
    expect(schemaText(commented, [], 100)).toContain(
      'customers (table): id, name -- Clients actifs et anciens',
    );
  });

  it('place limitée : autres tables en une ligne, puis le compte des tables omises', () => {
    const compact = schemaText(parts, ['orders'], 200);
    expect(compact).toContain('customers (table): id, name');
    expect(schemaText(parts, ['orders'], 150)).toMatch(/… 2 more tables not listed$/);
  });

  it('Salesforce : objets et noms de relation des champs de référence', () => {
    const soql: SchemaParts = {
      tables: [
        {
          table: 'Contact',
          columns: [col('Id', 'id', { primaryKey: true }), col('AccountId', 'reference(Account)')],
          comment: 'Contact',
        },
        {
          table: 'Account',
          columns: [col('Id', 'id', { primaryKey: true }), col('Name', 'string(255)')],
        },
      ],
      relations: [
        {
          name: 'Account',
          schema: 'Salesforce',
          table: 'Contact',
          columns: ['AccountId'],
          refSchema: 'Salesforce',
          refTable: 'Account',
          refColumns: ['Id'],
        },
      ],
      soql: true,
    };
    const lines = schemaText(soql, ['Contact'], 10_000).split('\n');
    expect(lines[0]).toBe('Contact (object) -- Contact');
    expect(lines).toContain('  → AccountId looks up Account (relationship name: Account)');
    expect(schemaText(soql, ['Contact'], 170)).toContain('Account (object): Id, Name');
  });

  it('plan en texte : opérations, chiffres, détails et points d’attention', () => {
    const text = planText({
      raw: '',
      format: 'json',
      analyzed: true,
      executionMs: 12.345,
      statistics: [
        { kind: 'logical-reads', value: 420 },
        { kind: 'work-memory', value: 65536 },
      ],
      root: {
        id: 0,
        operation: 'Hash Join',
        cost: 1234.5,
        rows: 1000,
        actualRows: 980,
        actualMs: 10.5,
        share: 0.8,
        children: [
          {
            id: 1,
            operation: 'Seq Scan',
            object: 'orders',
            details: ['Filter: (total > 100)'],
            warnings: [{ kind: 'full-scan' }],
          },
        ],
      },
    });
    expect(text.split('\n')).toEqual([
      'Actual plan (statement executed), execution 12.35 ms',
      'Measures: logical reads 420, work memory 64 KB',
      '- Hash Join [cost 1235, rows 1000, actual rows 980, 10.5 ms, 80 % of total]',
      '  - Seq Scan on orders',
      '      Filter: (total > 100)',
      '      ! full-scan',
    ]);
  });
});

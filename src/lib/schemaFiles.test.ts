import { describe, expect, it } from 'vitest';
import { diffSchemas } from './compare/diff';
import type { ReferenceData } from './referenceData';
import {
  MANIFEST,
  fileName,
  folderData,
  manifestDataTables,
  limitSnapshot,
  readSchemaFolder,
  schemaFiles,
  tableScript,
} from './schemaFiles';
import type { SchemaFile, SchemaSnapshot } from './types';

const snapshot = (overrides: Partial<SchemaSnapshot> = {}): SchemaSnapshot => ({
  provider: 'postgres',
  schema: 'app',
  elapsed: 1234,
  tables: [
    {
      name: 'orders',
      kind: 'table',
      comment: 'Commandes',
      columns: [
        { name: 'id', dataType: 'integer', nullable: false, primaryKey: true, autoIncrement: true },
        {
          name: 'customer_id',
          dataType: 'integer',
          nullable: false,
          primaryKey: false,
          default: null,
          comment: null,
        },
      ],
      design: {
        indexes: [
          { name: 'orders_z', columns: ['customer_id'], unique: false, constraint: false },
          { name: 'orders_a', columns: ['id', 'customer_id'], unique: true, constraint: true },
        ],
        foreignKeys: [
          {
            name: 'fk_orders_customer',
            columns: ['customer_id'],
            refSchema: 'app',
            refTable: 'customers',
            refColumns: ['id'],
            onDelete: 'cascade',
            onUpdate: 'no-action',
          },
        ],
        checks: [],
      },
    },
    {
      name: 'customers',
      kind: 'table',
      columns: [{ name: 'id', dataType: 'integer', nullable: false, primaryKey: true }],
      design: { indexes: [], foreignKeys: [], checks: [] },
    },
    {
      name: 'v_orders',
      kind: 'view',
      columns: [{ name: 'id', dataType: 'integer', nullable: true, primaryKey: false }],
      source: 'CREATE VIEW app.v_orders AS\r\nSELECT id FROM app.orders;   \r\n\r\n',
    },
  ],
  objects: [
    {
      name: 'total',
      kind: 'function',
      detail: 'integer',
      source: 'CREATE FUNCTION total(integer) …',
    },
    { name: 'total', kind: 'function', detail: 'text', source: 'CREATE FUNCTION total(text) …' },
    { name: 'Total', kind: 'procedure', source: 'CREATE PROCEDURE "Total"() …' },
    { name: 'orders_seq', kind: 'sequence' },
    {
      name: 'trg_orders',
      kind: 'trigger',
      parent: 'orders',
      source: 'CREATE TRIGGER trg_orders …',
    },
  ],
  ...overrides,
});

const byPath = (files: SchemaFile[]) => Object.fromEntries(files.map((f) => [f.path, f.text]));

describe('schéma sous forme de fichiers', () => {
  it('noms de fichiers sûrs sur tous les systèmes', () => {
    expect(fileName('CLIENTS')).toBe('CLIENTS');
    expect(fileName('a/b:c*d?')).toBe('a_b_c_d_');
    expect(fileName('  .cache. ')).toBe('cache');
    expect(fileName('CON')).toBe('_CON');
    expect(fileName('nul.txt')).toBe('_nul.txt');
    expect(fileName('...')).toBe('_');
    expect(fileName('x'.repeat(300))).toHaveLength(120);
  });

  it('un fichier par objet, rangé par sorte ; définitions normalisées', () => {
    const files = byPath(schemaFiles(snapshot()));
    expect(Object.keys(files)).toEqual([
      MANIFEST,
      'tables/customers.sql',
      'tables/orders.sql',
      'views/v_orders.sql',
      'functions/total(integer).sql',
      'functions/total(text).sql',
      'procedures/Total.sql',
      'triggers/trg_orders.sql',
    ]);
    expect(files['views/v_orders.sql']).toBe(
      'CREATE VIEW app.v_orders AS\nSELECT id FROM app.orders;\n',
    );
    // Script d'une table : sa clé étrangère avec elle.
    expect(files['tables/orders.sql']).toContain('CREATE TABLE');
    expect(files['tables/orders.sql']).toContain('fk_orders_customer');
  });

  it('manifeste stable : trié, sans durée, deux exports identiques', () => {
    const one = schemaFiles(snapshot());
    const shuffled = snapshot();
    shuffled.tables.reverse();
    shuffled.objects.reverse();
    shuffled.elapsed = 9;
    expect(schemaFiles(shuffled)).toEqual(one);
    const manifest = JSON.parse(one[0].text);
    expect(manifest.format).toBe('datanuki-schema');
    expect(manifest.elapsed).toBeUndefined();
    expect(manifest.tables.map((t: { name: string }) => t.name)).toEqual([
      'customers',
      'orders',
      'v_orders',
    ]);
    // Index triés par nom, champs vides retirés, définitions dans les fichiers.
    const orders = manifest.tables[1];
    expect(orders.design.indexes.map((i: { name: string }) => i.name)).toEqual([
      'orders_a',
      'orders_z',
    ]);
    expect(orders.columns[1]).toEqual({
      name: 'customer_id',
      dataType: 'integer',
      nullable: false,
      primaryKey: false,
    });
    expect(manifest.tables[2].source).toBeUndefined();
    expect(manifest.tables[2].file).toBe('views/v_orders.sql');
    expect(one[0].text.endsWith('}\n')).toBe(true);
  });

  it('noms qui ne diffèrent que par la casse : fichiers distincts', () => {
    const files = schemaFiles(
      snapshot({
        tables: [],
        objects: [
          { name: 'calc', kind: 'function', source: 'a' },
          { name: 'CALC', kind: 'function', source: 'b' },
        ],
      }),
    ).map((f) => f.path);
    expect(files).toEqual([MANIFEST, 'functions/CALC.sql', 'functions/calc~2.sql']);
  });

  it('relu, le dossier redonne le même schéma', () => {
    const original = snapshot();
    const files = byPath(schemaFiles(original));
    const { [MANIFEST]: manifest, ...sql } = files;
    const read = readSchemaFolder(manifest, sql, '/depot/app');
    expect(read.provider).toBe('postgres');
    expect(read.schema).toBe('app');
    const diff = diffSchemas(original, read);
    expect(diff.counts).toEqual({ same: 8, changed: 0, 'only-a': 0, 'only-b': 0 });
    // Séquence sans définition : pas de fichier, pas de définition.
    expect(read.objects.find((o) => o.kind === 'sequence')?.source).toBeUndefined();
  });

  it('une définition modifiée dans le dépôt compte dans la comparaison', () => {
    const original = snapshot();
    const files = byPath(schemaFiles(original));
    const { [MANIFEST]: manifest, ...sql } = files;
    sql['triggers/trg_orders.sql'] = 'CREATE TRIGGER trg_orders AFTER INSERT …\n';
    // Fins de ligne de Windows (Git) : sans effet.
    sql['views/v_orders.sql'] = sql['views/v_orders.sql'].replace(/\n/g, '\r\n');
    const diff = diffSchemas(original, readSchemaFolder(manifest, sql, 'x'));
    expect(diff.objects.filter((o) => o.status === 'changed').map((o) => o.name)).toEqual([
      'trg_orders',
    ]);
  });

  it('données de référence : un .json par table cochée, cité par le manifeste et relu', () => {
    const customers: ReferenceData = {
      table: 'customers',
      columns: ['id'],
      kinds: ['number'],
      key: 1,
      rows: [[2], [1]],
    };
    const files = byPath(schemaFiles(snapshot(), [customers]));
    expect(Object.keys(files).at(-1)).toBe('data/customers.json');
    expect(files['data/customers.json']).toContain('"rows": [\n    [1],\n    [2]\n  ]');
    const manifest = files[MANIFEST];
    expect(
      JSON.parse(manifest).tables.find((t: { name: string }) => t.name === 'customers').data,
    ).toBe('data/customers.json');
    expect(manifestDataTables(manifest)).toEqual(['customers']);
    expect(folderData(manifest, files)).toEqual({
      customers: { ...customers, rows: [[1], [2]], path: 'data/customers.json' },
    });
    // Fichier retiré à la main : la table n'a plus de données ; manifeste illisible : aucune.
    const { ['data/customers.json']: _removed, ...rest } = files;
    expect(folderData(manifest, rest)).toEqual({});
    expect(manifestDataTables('{')).toEqual([]);
    // Sans données cochées, l'export reste celui d'avant.
    expect(Object.keys(byPath(schemaFiles(snapshot()))).some((p) => p.startsWith('data/'))).toBe(
      false,
    );
  });

  it('manifeste illisible, d’un autre format ou d’une version future : erreur codée', () => {
    for (const text of [
      '{',
      '[]',
      '{"format":"autre"}',
      '{"format":"datanuki-schema","version":2}',
    ])
      expect(() => readSchemaFolder(text, {}, '/x')).toThrow(
        expect.objectContaining({ code: 'schemaFolder', subject: '/x' }),
      );
  });

  it('réduit à ce que l’autre côté lit', () => {
    const limited = limitSnapshot(snapshot(), { design: false, programmable: false });
    expect(limited.tables.every((t) => !t.design && !t.source)).toBe(true);
    expect(limited.objects).toEqual([]);
    expect(limitSnapshot(snapshot(), { design: true, programmable: true })).toEqual(snapshot());
  });

  it('script d’une table : GO pour SQL Server, clés dans CREATE TABLE pour SQLite', () => {
    const table = snapshot().tables[0];
    expect(tableScript('sql-server', 'dbo', table).every((s) => s.endsWith(';\nGO\n'))).toBe(true);
    const sqlite = tableScript('sqlite', 'main', table).join('\n');
    expect(sqlite).toMatch(/CREATE TABLE[\s\S]*REFERENCES/);
    expect(sqlite).not.toContain('ALTER TABLE');
  });
});

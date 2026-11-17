import { describe, expect, it } from 'vitest';
import type { ColumnInfo, SchemaSnapshot, SnapshotTable } from '../types';
import { commonColumns, diffSchemas, normalizeSource, DEFAULT_COMPARE_OPTIONS } from './diff';
import { retarget, scriptText, syncScript } from './script';
import { dataPlan, dataStatements, sqlLiteral } from './data';

const col = (name: string, dataType: string, extra: Partial<ColumnInfo> = {}): ColumnInfo => ({
  name,
  dataType,
  nullable: true,
  primaryKey: false,
  default: null,
  ...extra,
});

const items = (schema: string, extra: Partial<SnapshotTable> = {}): SnapshotTable => ({
  name: 'items',
  kind: 'table',
  columns: [
    col('id', 'integer', { primaryKey: true, nullable: false }),
    col('label', 'text', { nullable: false }),
    col('qty', 'integer', { default: '0' }),
  ],
  design: {
    indexes: [{ name: 'items_label', columns: ['label'], unique: false, constraint: false }],
    foreignKeys: [
      {
        name: 'fk_items_owner',
        columns: ['qty'],
        refSchema: schema,
        refTable: 'owners',
        refColumns: ['id'],
        onDelete: 'no-action',
        onUpdate: 'no-action',
      },
    ],
    checks: [{ name: 'ck_qty', expression: '(qty >= 0)' }],
  },
  ...extra,
});

const snapshot = (
  schema: string,
  tables: SnapshotTable[],
  objects: SchemaSnapshot['objects'] = [],
  provider: SchemaSnapshot['provider'] = 'postgres',
): SchemaSnapshot => ({ provider, schema, tables, objects, elapsed: 0 });

describe('différences entre deux schémas', () => {
  it('rien ne diffère entre deux schémas identiques (schéma cité, écritures différentes)', () => {
    const a = snapshot('dev', [
      items('dev'),
      {
        name: 'v',
        kind: 'view',
        columns: [],
        source: 'CREATE OR REPLACE VIEW dev.v AS\n SELECT * FROM dev.items;',
      },
    ]);
    const b = snapshot('prod', [
      items('prod', {
        columns: [
          col('id', 'INTEGER', { primaryKey: true, nullable: false }),
          col('label', 'text', { nullable: false }),
          col('qty', 'integer', { default: '((0))' }),
        ],
      }),
      {
        name: 'v',
        kind: 'view',
        columns: [],
        source: 'CREATE OR REPLACE VIEW "prod".v AS SELECT * FROM prod.items;',
      },
    ]);
    const diff = diffSchemas(a, b);
    expect(diff.counts).toEqual({ same: 2, changed: 0, 'only-a': 0, 'only-b': 0 });
  });

  it('colonnes, index renommés, contraintes et objets d’un seul côté', () => {
    const a = snapshot(
      's',
      [items('s'), { name: 'only_a', kind: 'table', columns: [] }],
      [
        {
          name: 'f',
          kind: 'function',
          detail: '(x integer)',
          source: 'CREATE FUNCTION f(x integer)',
        },
        { name: 'f', kind: 'function', detail: '(x text)', source: 'CREATE FUNCTION f(x text)' },
      ],
    );
    const changed = items('s');
    changed.columns = [
      col('id', 'integer', { primaryKey: true, nullable: false }),
      col('label', 'varchar(20)', { nullable: false }),
      col('extra', 'text'),
    ];
    changed.design!.indexes = [
      { name: 'idx_auto_123', columns: ['label'], unique: false, constraint: false },
    ];
    changed.design!.checks = [];
    const b = snapshot(
      's',
      [changed],
      [
        {
          name: 'f',
          kind: 'function',
          detail: '(x integer)',
          source: 'CREATE FUNCTION f(x integer) -- v2',
        },
      ],
    );
    const diff = diffSchemas(a, b);
    const table = diff.objects.find((o) => o.name === 'items')!;
    expect(table.status).toBe('changed');
    expect(table.columns.map((c) => [c.name, c.status, c.fields])).toEqual([
      ['label', 'changed', ['type']],
      ['qty', 'only-a', []],
      ['extra', 'only-b', []],
    ]);
    expect(table.constraints.map((c) => [c.kind, c.name, c.status, c.fields])).toEqual([
      ['index', 'items_label', 'changed', ['name']],
      ['check', 'ck_qty', 'only-a', []],
    ]);
    expect(diff.objects.filter((o) => o.kind === 'function').map((o) => o.status)).toEqual([
      'changed',
      'only-a',
    ]);
    expect(diff.counts).toEqual({ same: 0, changed: 2, 'only-a': 2, 'only-b': 0 });
  });

  it('casse des noms ignorée sur demande (Oracle ↔ PostgreSQL)', () => {
    const a = snapshot('HR', [{ name: 'EMP', kind: 'table', columns: [col('ID', 'NUMBER')] }]);
    const b = snapshot('hr', [{ name: 'emp', kind: 'table', columns: [col('id', 'NUMBER')] }]);
    expect(diffSchemas(a, b).counts['only-a']).toBe(1);
    expect(diffSchemas(a, b, { ...DEFAULT_COMPARE_OPTIONS, ignoreCase: true }).counts.same).toBe(1);
    expect(commonColumns(a.tables[0], b.tables[0], true)).toHaveLength(1);
  });

  it('définitions : DEFINER de MySQL, GO, espaces', () => {
    const x = normalizeSource(
      'CREATE DEFINER=`app`@`%` PROCEDURE p()\nBEGIN  END\nGO\n',
      's',
      true,
    );
    const y = normalizeSource(
      'CREATE DEFINER=`root`@`localhost` PROCEDURE p() BEGIN END',
      's',
      true,
    );
    expect(x).toBe(y);
    expect(normalizeSource('a\n  b', '', false)).toBe('a\n  b');
  });
});

describe('script de synchronisation', () => {
  it('B mis à l’image de A (PostgreSQL)', () => {
    const a = snapshot(
      'dev',
      [
        items('dev', {
          columns: [
            col('id', 'integer', { primaryKey: true, nullable: false }),
            col('label', 'varchar(80)', { nullable: false }),
            col('qty', 'integer', { default: '0' }),
            col('note', 'text'),
          ],
        }),
        {
          name: 'owners',
          kind: 'table',
          columns: [col('id', 'integer', { primaryKey: true, nullable: false })],
          design: { indexes: [], foreignKeys: [], checks: [] },
        },
        {
          name: 'v',
          kind: 'view',
          columns: [],
          source: 'CREATE OR REPLACE VIEW dev.v AS\n SELECT id FROM dev.items;',
        },
      ],
      [
        {
          name: 'twice',
          kind: 'function',
          detail: '(x integer)',
          source:
            'CREATE OR REPLACE FUNCTION dev.twice(x integer)\n RETURNS integer AS $$ SELECT x * 2 $$ LANGUAGE sql\n',
        },
      ],
    );
    const b = snapshot('prod', [
      items('prod'),
      {
        name: 'v',
        kind: 'view',
        columns: [],
        source: 'CREATE OR REPLACE VIEW prod.v AS\n SELECT 1 AS id;',
      },
      {
        name: 'legacy',
        kind: 'table',
        columns: [col('id', 'integer')],
        design: { indexes: [], foreignKeys: [], checks: [] },
      },
    ]);
    const diff = diffSchemas(a, b);
    const script = syncScript(diff, a, b, { drop: false })!;
    const sql = script.statements.map((s) => s.sql);
    expect(sql).toEqual([
      'CREATE TABLE prod.owners (\n    id integer NOT NULL,\n    PRIMARY KEY (id)\n)',
      'ALTER TABLE prod.items ALTER COLUMN label TYPE varchar(80)',
      'ALTER TABLE prod.items ADD COLUMN note text',
      'CREATE OR REPLACE VIEW prod.v AS\n SELECT id FROM prod.items',
      'CREATE OR REPLACE FUNCTION prod.twice(x integer)\n RETURNS integer AS $$ SELECT x * 2 $$ LANGUAGE sql',
    ]);
    // Suppression demandée : la table de B seulement part, d'abord.
    const dropping = syncScript(diff, a, b, { drop: true })!;
    expect(dropping.statements[0].sql).toBe('DROP TABLE prod.legacy');
    expect(scriptText('postgres', dropping.statements.slice(0, 1))).toBe(
      'DROP TABLE prod.legacy;\n',
    );
  });

  it('MySQL : ON UPDATE CURRENT_TIMESTAMP comparé et repris avec la valeur par défaut', () => {
    const table = (onUpdate?: string) => ({
      name: 't',
      kind: 'table' as const,
      columns: [
        col('id', 'int', { primaryKey: true, nullable: false }),
        col('maj', 'datetime(3)', { default: 'CURRENT_TIMESTAMP(3)', onUpdate }),
      ],
      design: { indexes: [], foreignKeys: [], checks: [] },
    });
    const a = snapshot('shop', [table('CURRENT_TIMESTAMP(3)')], [], 'mysql');
    const b = snapshot('shop', [table()], [], 'mysql');
    const diff = diffSchemas(a, b);
    expect(diff.objects[0].columns?.[0]).toMatchObject({ name: 'maj', fields: ['default'] });
    const script = syncScript(diff, a, b, { drop: false })!;
    expect(script.statements.map((s) => s.sql)).toEqual([
      'ALTER TABLE shop.t MODIFY COLUMN maj datetime(3) DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)',
    ]);
    expect(diffSchemas(a, a).objects.filter((o) => o.status !== 'same')).toEqual([]);
  });

  it('SQL Server : CREATE OR ALTER et GO ; bases différentes : pas de script', () => {
    const proc = (text: string) => ({ name: 'p', kind: 'procedure' as const, source: text });
    const a = snapshot('dbo', [], [proc('CREATE PROCEDURE dbo.p AS SELECT 2\nGO\n')], 'sql-server');
    const b = snapshot('dbo', [], [proc('CREATE PROCEDURE dbo.p AS SELECT 1\nGO\n')], 'sql-server');
    const script = syncScript(diffSchemas(a, b), a, b, { drop: false })!;
    expect(scriptText('sql-server', script.statements)).toBe(
      'CREATE OR ALTER PROCEDURE dbo.p AS SELECT 2;\nGO\n',
    );
    expect(
      syncScript(diffSchemas(a, b), a, { ...b, provider: 'postgres' }, { drop: false }),
    ).toBeNull();
  });

  it('Oracle : un package donne deux blocs PL/SQL', () => {
    const pkg = (body: string) => ({
      name: 'PKG',
      kind: 'package' as const,
      source: `CREATE OR REPLACE PACKAGE pkg AS\n  x NUMBER;\nEND;\n/\n\nCREATE OR REPLACE PACKAGE BODY pkg AS\n${body}\nEND;\n/\n`,
    });
    const a = snapshot('HR', [], [pkg('  -- v2')], 'oracle');
    const b = snapshot('HR', [], [pkg('  -- v1')], 'oracle');
    const script = syncScript(diffSchemas(a, b), a, b, { drop: false })!;
    expect(script.statements.map((s) => s.block)).toEqual([true, true]);
    expect(scriptText('oracle', script.statements)).toContain('END;\n/\n');
  });

  it('le schéma cité change de nom, entre guillemets ou non', () => {
    expect(retarget('sql-server', 'SELECT * FROM [dev].t JOIN dev.u', 'dev', 'prod')).toBe(
      'SELECT * FROM prod.t JOIN prod.u',
    );
    expect(retarget('postgres', 'FROM "Dev".t, devx.t', 'Dev', 'Prod')).toBe(
      'FROM "Prod".t, devx.t',
    );
  });
});

describe('données', () => {
  const table: SnapshotTable = {
    name: 'items',
    kind: 'table',
    columns: [
      col('label', 'text'),
      col('id', 'int', { primaryKey: true, autoIncrement: true }),
      col('price', 'numeric'),
    ],
  };

  it('requêtes : clé primaire d’abord, colonnes communes, tri par la clé', () => {
    const plan = dataPlan(
      [
        { provider: 'sql-server', schema: 'dbo', table },
        {
          provider: 'sql-server',
          schema: 'dbo',
          table: { ...table, columns: table.columns.slice(0, 2) },
        },
      ],
      false,
    )!;
    expect(plan.columns).toEqual(['id', 'label']);
    expect(plan.keyKind).toBe('primary');
    expect(plan.sqlA).toBe('SELECT id, label\nFROM dbo.items\nORDER BY id');
    const noKey = { ...table, columns: table.columns.map((c) => ({ ...c, primaryKey: false })) };
    expect(
      dataPlan(
        [
          { provider: 'postgres', schema: 'public', table: noKey },
          { provider: 'postgres', schema: 'public', table: noKey },
        ],
        false,
      )!.keyKind,
    ).toBe('row');
  });

  it('script : suppressions et mises à jour, puis insertions (IDENTITY_INSERT)', () => {
    const statements = dataStatements(
      {
        rowsA: 3,
        rowsB: 3,
        same: 0,
        changed: 1,
        onlyA: 1,
        onlyB: 1,
        duplicates: 0,
        truncated: false,
        elapsed: 0,
        differences: [
          { kind: 'changed', a: [1, "l'eau", 2.5], b: [1, "l'eau", 3], changed: [2] },
          { kind: 'only-a', a: [2, 'b', null] },
          { kind: 'only-b', b: [3, 'c', '1.00'] },
        ],
      },
      {
        provider: 'sql-server',
        schema: 'dbo',
        table: 'items',
        columns: ['id', 'label', 'price'],
        keyColumns: 1,
        identity: ['id'],
        drop: true,
      },
    );
    expect(statements).toEqual([
      'UPDATE dbo.items\nSET price = 2.5\nWHERE id = 1',
      'DELETE FROM dbo.items\nWHERE id = 3',
      'SET IDENTITY_INSERT dbo.items ON',
      "INSERT INTO dbo.items (id, label, price)\nVALUES (2, 'b', NULL)",
      'SET IDENTITY_INSERT dbo.items OFF',
    ]);
    expect(sqlLiteral('mysql', 'C:\\temp')).toBe("'C:\\\\temp'");
    expect(sqlLiteral('postgres', true)).toBe('TRUE');
  });
});

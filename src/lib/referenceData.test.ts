import { describe, expect, it } from 'vitest';
import { compareValues } from './compare/rows';
import {
  MAX_REFERENCE_ROWS,
  readReference,
  referenceFrom,
  referencePlan,
  referenceQuery,
  referenceRows,
  referenceText,
  type ReferenceData,
} from './referenceData';
import type { ColumnMeta, SnapshotTable } from './types';

const col = (name: string, kind: ColumnMeta['kind'] = 'text', masked?: boolean): ColumnMeta => ({
  name,
  typeName: kind,
  kind,
  ...(masked ? { masked } : {}),
});

const table: SnapshotTable = {
  name: 'statuses',
  kind: 'table',
  columns: [
    { name: 'code', dataType: 'integer', nullable: false, primaryKey: true },
    { name: 'label', dataType: 'varchar(50)', nullable: false, primaryKey: false },
    { name: 'icon', dataType: 'bytea', nullable: true, primaryKey: false },
  ],
};

const data = (overrides: Partial<ReferenceData> = {}): ReferenceData => ({
  table: 'statuses',
  columns: ['code', 'label'],
  kinds: ['number', 'text'],
  key: 1,
  rows: [
    [1, 'Brouillon'],
    [2, 'Validé'],
  ],
  ...overrides,
});

describe('données de référence', () => {
  it('requête : clé primaire d’abord, triée par elle', () => {
    const query = referenceQuery('postgres', 'app', table)!;
    expect(query.sql).toBe('SELECT code, label, icon\nFROM app.statuses\nORDER BY code');
    expect(query.key).toBe(1);
  });

  it('colonnes binaires laissées, lignes triées par clé numérique', () => {
    const read = referenceFrom(
      'statuses',
      [col('code', 'number'), col('label'), col('icon', 'binary')],
      1,
      [
        [10, 'Archivé', '0x00'],
        ['9', 'Validé', null],
        [null, 'Sans code', null],
      ],
      false,
    );
    expect(read).toEqual({
      table: 'statuses',
      columns: ['code', 'label'],
      kinds: ['number', 'text'],
      key: 1,
      rows: [
        [null, 'Sans code'],
        ['9', 'Validé'],
        [10, 'Archivé'],
      ],
    });
  });

  it('refus : valeurs masquées, clé binaire, trop de lignes, rien de lisible', () => {
    const rows = [[1, 'a']];
    expect(referenceFrom('t', [col('id'), col('secret', 'text', true)], 1, rows, false)).toEqual({
      refused: 'masked',
    });
    expect(referenceFrom('t', [col('id', 'binary'), col('a')], 1, rows, false)).toEqual({
      refused: 'binary-key',
    });
    expect(referenceFrom('t', [col('id'), col('a')], 1, rows, true)).toEqual({
      refused: 'too-many',
    });
    const many = Array.from({ length: MAX_REFERENCE_ROWS + 1 }, (_, i) => [i, 'a']);
    expect(referenceFrom('t', [col('id'), col('a')], 1, many, false)).toEqual({
      refused: 'too-many',
    });
    expect(referenceFrom('t', [col('img', 'binary')], 0, [['0x01']], false)).toEqual({
      refused: 'no-columns',
    });
  });

  it('fichier stable : une ligne de la table par ligne de texte, relu à l’identique', () => {
    const text = referenceText(
      data({
        rows: [
          [2, 'Validé'],
          [1, 'Brou"illon'],
        ],
      }),
    );
    expect(text).toBe(
      [
        '{',
        '  "table": "statuses",',
        '  "columns": ["code","label"],',
        '  "kinds": ["number","text"],',
        '  "key": 1,',
        '  "rows": [',
        '    [1,"Brou\\"illon"],',
        '    [2,"Validé"]',
        '  ]',
        '}',
        '',
      ].join('\n'),
    );
    expect(readReference(text, 'data/statuses.json')).toEqual(
      data({
        rows: [
          [1, 'Brou"illon'],
          [2, 'Validé'],
        ],
      }),
    );
    expect(referenceText(data({ rows: [] }))).toContain('"rows": []');
  });

  it('fichier illisible ou d’une autre forme : erreur codée avec son chemin', () => {
    const error = { code: 'schemaFolder', subject: 'data/x.json' };
    expect(() => readReference('{', 'data/x.json')).toThrow(expect.objectContaining(error));
    expect(() =>
      readReference('{"table":"x","columns":["a"],"key":1,"rows":[[1,2]]}', 'data/x.json'),
    ).toThrow(expect.objectContaining(error));
    expect(() =>
      readReference('{"table":"x","columns":["a"],"key":1,"rows":[[{"o":1}]]}', 'data/x.json'),
    ).toThrow(expect.objectContaining(error));
    // Natures absentes (fichier écrit à la main) : comparées comme du texte.
    expect(readReference('{"table":"x","columns":["a"],"key":1,"rows":[[1]]}', 'p').kinds).toEqual([
      'other',
    ]);
  });

  it('lignes dans l’ordre des colonnes demandées, sans la casse sur demande', () => {
    expect(referenceRows(data(), ['LABEL', 'CODE'], true)).toEqual({
      rows: [
        ['Brouillon', 1],
        ['Validé', 2],
      ],
      kinds: ['text', 'number'],
    });
    expect(referenceRows(data(), ['LABEL'], false)).toBeNull();
  });

  it('plan avec un dossier : colonnes du fichier, chemin à la place de la requête', () => {
    const plan = referencePlan(
      [
        { provider: 'postgres', schema: 'app', table },
        {
          provider: 'postgres',
          schema: 'app',
          table,
          folder: { data: data({ path: 'data/statuses.json' }) },
        },
      ],
      false,
    )!;
    expect(plan.columns).toEqual(['code', 'label']);
    expect(plan.keyColumns).toBe(1);
    expect(plan.sqlA).toBe('SELECT code, label\nFROM app.statuses\nORDER BY code');
    expect(plan.sqlB).toBe('-- data/statuses.json');
  });

  it('plan avec un dossier : sans fichier ou sans la clé, la table est sautée', () => {
    const db = { provider: 'postgres' as const, schema: 'app', table };
    expect(referencePlan([db, { ...db, folder: {} }], false)).toBeNull();
    const noKey = data({ columns: ['label'], kinds: ['text'], rows: [['a']] });
    expect(referencePlan([db, { ...db, folder: { data: noKey } }], false)).toBeNull();
  });

  it('ordre des valeurs : NULL d’abord, nombres par valeur, puis texte', () => {
    expect(compareValues(null, 1, true)).toBe(-1);
    expect(compareValues('10', '9', true)).toBe(1);
    expect(compareValues('10.50', 10.5, true)).toBe(0);
    expect(compareValues('10', '9', false)).toBe(-1);
    expect(compareValues('b', 'a', false)).toBe(1);
  });
});

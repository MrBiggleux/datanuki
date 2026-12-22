import { describe, expect, it } from 'vitest';

import { documentQuery } from './documentQuery';
import type { Provider } from './types';

const read = (sql: string, provider: Provider = 'postgres') =>
  documentQuery(sql, provider, 'public');

describe('lecture différée des documents', () => {
  it('découpe la requête d’une table entière', () => {
    expect(read('SELECT * FROM documents;')).toEqual({
      schema: 'public',
      table: 'documents',
      source: 'documents',
      before: 'SELECT ',
      items: [{ text: '*', qualifier: '', star: true }],
      after: 'FROM documents',
    });
  });

  it('garde filtres, tri et limites tels quels', () => {
    const query = read(
      "select d.id, d.photo as img, upper(name) n from Rh.Docs d where x = 'a, from b' order by 1 limit 5",
    );
    expect(query).toMatchObject({
      schema: 'rh',
      table: 'docs',
      source: 'Rh.Docs',
      after: "from Rh.Docs d where x = 'a, from b' order by 1 limit 5",
      orderBy: 'order by 1 limit 5',
      items: [
        { text: 'd.id', column: 'id', expression: 'd.id' },
        { text: 'd.photo as img', column: 'photo', expression: 'd.photo', alias: 'img' },
        { text: 'upper(name) n' },
      ],
    });
    expect(query?.items[2].column).toBeUndefined();
  });

  it('reprend TOP, les indications et les noms délimités', () => {
    expect(read('SELECT TOP (10) * FROM [dbo].[Images] WITH (NOLOCK)', 'sql-server')).toMatchObject(
      { schema: 'dbo', table: 'Images', source: '[dbo].[Images]', before: 'SELECT TOP (10) ' },
    );
    expect(read('SELECT TOP 10 Id, [Data] FROM Images', 'sql-server')?.items).toHaveLength(2);
    const oracle = read('select /*+ full(d) */ d.* from docs d where rownum <= 5', 'oracle');
    expect(oracle).toMatchObject({ table: 'DOCS', before: 'select /*+ full(d) */ ' });
    expect(oracle?.items).toEqual([{ text: 'd.*', qualifier: 'd.', star: true }]);
  });

  it('reconnaît les requêtes d’« Modifier les données » et du menu des tables', () => {
    const queries: [Provider, string][] = [
      ['oracle', 'SELECT * FROM "RH"."DOCS" ORDER BY "ID" DESC FETCH FIRST 1000 ROWS ONLY'],
      ['sql-server', "SELECT TOP 1000 * FROM [dbo].[Docs] WHERE [Name] LIKE N'%a%'"],
      ['postgres', 'SELECT * FROM "public"."docs" LIMIT 100'],
      ['mysql', 'SELECT * FROM `test`.`docs` LIMIT 5'],
      ['sqlite', 'SELECT *\nFROM "main"."docs"\nLIMIT 100'],
    ];
    for (const [provider, sql] of queries)
      expect(read(sql, provider)?.table, sql).toMatch(/^docs$/i);
  });

  it('laisse telle quelle toute autre requête', () => {
    for (const sql of [
      'SELECT * FROM a, b',
      'SELECT * FROM a JOIN b ON a.id = b.id',
      'SELECT DISTINCT * FROM a',
      'SELECT count(*) FROM a GROUP BY x',
      'SELECT * FROM (SELECT * FROM a) q',
      'SELECT * FROM a FOR UPDATE',
      'SELECT * INTO b FROM a',
      'SELECT id /* note */, data FROM a',
      'SELECT id, FROM a',
      "SELECT * FROM a WHERE x = E'l\\'été'",
      'SELECT * FROM lire(3)',
      'SELECT * FROM a TABLESAMPLE SYSTEM (10)',
      'UPDATE a SET x = 1',
    ])
      expect(read(sql), sql).toBeNull();
    expect(read('SELECT * FROM a', 'duckdb')).toBeNull();
    expect(read('SELECT * FROM a', 'salesforce')).toBeNull();
    expect(read('SELECT TOP 10 PERCENT * FROM a', 'sql-server')).toBeNull();
  });
});

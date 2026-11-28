import { describe, expect, it } from 'vitest';
import {
  HISTOGRAM_BINS,
  localProfile,
  profileQueries,
  serverProfile,
  share,
  withoutOrderBy,
} from './columnProfile';
import type { ColumnMeta } from './types';

const col = (name: string, kind: ColumnMeta['kind'], typeName: string = kind, masked = false) =>
  ({ name, kind, typeName, ...(masked ? { masked } : {}) }) as ColumnMeta;

describe('profil d’une colonne', () => {
  it('compte les NULL, les valeurs distinctes, les plus fréquentes et les longueurs', () => {
    const rows = [['Paris'], ['Lyon'], [null], ['Paris'], ['  '], ['Lille'], ['Paris']];
    const p = localProfile(col('city', 'text'), rows, 0);
    expect(p).toMatchObject({
      scope: 'loaded',
      total: 7,
      nulls: 1,
      distinct: 4,
      blanks: 1,
      min: '  ',
      max: 'Paris',
      lengths: { min: 2, max: 5 },
      histogram: null,
    });
    expect(p.top.slice(0, 2)).toEqual([
      { value: 'Paris', count: 3 },
      { value: '  ', count: 1 },
    ]);
  });

  it('nombres : ordre numérique, moyenne et répartition quand les valeurs sont nombreuses', () => {
    const rows = Array.from({ length: 40 }, (_, i) => [String(i * 2.5)]);
    const p = localProfile(col('amount', 'number', 'numeric'), rows, 0);
    expect(p.min).toBe('0');
    expect(p.max).toBe('97.5');
    expect(p.avg).toBeCloseTo(48.75);
    expect(p.histogram?.kind).toBe('number');
    expect(p.histogram?.bins).toHaveLength(HISTOGRAM_BINS);
    expect(p.histogram?.bins.reduce((s, b) => s + b.count, 0)).toBe(40);
    // Peu de valeurs : les plus fréquentes suffisent.
    expect(localProfile(col('n', 'number'), [[1], [2], [2]], 0).histogram).toBeNull();
  });

  it('dates : minimum, maximum et répartition dans le temps', () => {
    const rows = Array.from({ length: 30 }, (_, i) => [
      `2026-01-${String(i + 1).padStart(2, '0')} 10:00:00`,
    ]);
    const p = localProfile(col('created', 'date', 'timestamp'), rows, 0);
    expect(p.min).toBe('2026-01-01 10:00:00');
    expect(p.max).toBe('2026-01-30 10:00:00');
    expect(p.histogram?.kind).toBe('date');
  });

  it('colonne masquée : ni minimum, ni moyenne, ni répartition', () => {
    const rows = [['#a1'], ['#b2'], ['#a1']];
    const p = localProfile(col('email', 'text', 'varchar', true), rows, 0);
    expect(p.min).toBeNull();
    expect(p.distinct).toBeNull();
    expect(p.top[0]).toEqual({ value: '#a1', count: 2 });
  });

  it('retire l’ORDER BY final, sauf quand une limite en dépend', () => {
    expect(withoutOrderBy('SELECT * FROM t ORDER BY a DESC;')).toBe('SELECT * FROM t');
    expect(
      withoutOrderBy("SELECT * FROM (SELECT a FROM t ORDER BY a) x WHERE b = 'order by'"),
    ).toBe("SELECT * FROM (SELECT a FROM t ORDER BY a) x WHERE b = 'order by'");
    expect(withoutOrderBy('SELECT TOP 5 * FROM t ORDER BY a')).toBe(
      'SELECT TOP 5 * FROM t ORDER BY a',
    );
    expect(withoutOrderBy('SELECT * FROM t ORDER BY a LIMIT 3')).toBe(
      'SELECT * FROM t ORDER BY a LIMIT 3',
    );
  });

  it('requêtes sur tout le résultat, selon la base et la colonne', () => {
    const q = profileQueries(
      'sql-server',
      'SELECT * FROM orders ORDER BY id',
      col('status', 'text', 'varchar'),
    )!;
    expect(q.fields).toEqual([
      'total',
      'filled',
      'distinct',
      'min',
      'max',
      'lenMin',
      'lenMax',
      'blanks',
    ]);
    expect(q.summary).toContain('MIN(LEN(status))');
    expect(q.summary).toContain('FROM (\nSELECT * FROM orders\n) q');
    expect(q.top).toMatch(/^SELECT TOP 8 status AS status, COUNT\(\*\) AS p_count/);
    const oracle = profileQueries('oracle', 'SELECT * FROM t', col('AMOUNT', 'number', 'NUMBER'))!;
    expect(oracle.summary).toContain('AVG(AMOUNT * 1.0)');
    expect(oracle.top).toContain('FETCH FIRST 8 ROWS ONLY');
    // Grand objet : seulement les comptages, pas de valeurs regroupées.
    const clob = profileQueries('oracle', 'SELECT * FROM t', col('NOTES', 'text', 'CLOB'))!;
    expect(clob.fields).toEqual(['total', 'filled']);
    expect(clob.top).toBeNull();
    // Masquée : comptages, valeurs sous le nom de la colonne (masquées par le moteur).
    const masked = profileQueries(
      'postgres',
      'SELECT * FROM t',
      col('email', 'text', 'text', true),
    )!;
    expect(masked.fields).toEqual(['total', 'filled', 'distinct']);
    expect(masked.top).toContain('email AS email');
    expect(
      profileQueries('sql-server', 'WITH x AS (SELECT 1 a) SELECT * FROM x', col('a', 'number')),
    ).toBeNull();
    expect(profileQueries('salesforce', 'SELECT Id FROM Account', col('Id', 'text'))).toBeNull();
  });

  it('lit les agrégats et réunit les valeurs égales une fois masquées', () => {
    const column = col('email', 'text', 'text', true);
    const q = profileQueries('postgres', 'SELECT * FROM t', column)!;
    const p = serverProfile(
      q,
      ['1200', '1100', '950'],
      [
        ['•••', 3],
        ['•••', 2],
        [null, 100],
      ],
    );
    expect(p).toMatchObject({ scope: 'all', total: 1200, nulls: 100, distinct: 950, blanks: null });
    expect(p.top).toEqual([
      { value: null, count: 100 },
      { value: '•••', count: 5 },
    ]);
  });

  it('arrondit les parts', () => {
    expect(share(1, 1000)).toBe('< 1');
    expect(share(999, 1000)).toBe('> 99');
    expect(share(250, 1000)).toBe('25');
    expect(share(0, 0)).toBe('0');
  });
});

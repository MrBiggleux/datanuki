import { describe, expect, it } from 'vitest';
import { chartData, columnNature, guessChart, niceTicks, timeTicks, toNumber } from './chart';
import type { ColumnMeta, Row } from './types';

const col = (name: string, kind: ColumnMeta['kind'] = 'text'): ColumnMeta => ({
  name,
  typeName: '',
  kind,
});

describe('nature des colonnes', () => {
  it('nombres en texte (décimaux exacts), dates ISO, catégories', () => {
    const rows: Row[] = [
      ['2026-01-01', '12.50', 'Paris', 1],
      ['2026-01-02 10:00:00', '7', 'Lyon', 2],
    ];
    expect(columnNature(col('jour'), rows, 0)).toBe('time');
    expect(columnNature(col('total'), rows, 1)).toBe('number');
    expect(columnNature(col('ville'), rows, 2)).toBe('category');
    expect(columnNature(col('n', 'number'), rows, 3)).toBe('number');
    expect(toNumber(' 1e3 ')).toBe(1000);
    expect(toNumber('12a')).toBeNull();
  });
});

describe('guessChart', () => {
  it('dates en X : courbe ; catégories : barres ; nombres : nuage', () => {
    const columns = [col('id', 'number'), col('jour', 'date'), col('total', 'number')];
    expect(guessChart(columns, [[1, '2026-01-01', 3]])).toEqual({ type: 'line', x: 1, ys: [2] });
    const bars = [col('ville'), col('ventes', 'number'), col('clients', 'number')];
    expect(guessChart(bars, [['Paris', 3, 1]])).toEqual({ type: 'bar', x: 0, ys: [1, 2] });
    const scatter = [col('poids', 'number'), col('taille', 'number')];
    expect(guessChart(scatter, [[70, 180]])).toEqual({ type: 'scatter', x: 0, ys: [1] });
    expect(guessChart([col('nom')], [['a']])).toBeNull();
    // Ordres de grandeur trop éloignés : une seule série d'emblée.
    const scales = [col('jour', 'date'), col('chiffre', 'number'), col('commandes', 'number')];
    expect(guessChart(scales, [['2026-01-01', 2500, 6]])?.ys).toEqual([1]);
  });
});

describe('chartData', () => {
  const columns = [col('ville'), col('ventes', 'number')];

  it('additionne par catégorie, regroupe le reste dans « Autres »', () => {
    const rows: Row[] = Array.from({ length: 40 }, (_, i) => [`v${i}`, 1]);
    rows.push(['v0', 4]);
    const data = chartData(columns, rows, { type: 'bar', x: 0, ys: [1] });
    expect(data.categories).toHaveLength(30);
    expect(data.categories.at(-1)).toBe('Autres');
    expect(data.folded).toBe(11);
    expect(data.series[0].points[0].y).toBe(5);
    expect(data.series[0].points.at(-1)!.y).toBe(11);
    expect(data.yMin).toBe(0);
  });

  it('secteurs : plus grandes parts d’abord', () => {
    const rows: Row[] = [
      ['a', 1],
      ['b', 9],
      ['c', 3],
    ];
    const data = chartData(columns, rows, { type: 'pie', x: 0, ys: [1] });
    expect(data.categories).toEqual(['b', 'c', 'a']);
  });

  it('dates triées, lignes illisibles ignorées', () => {
    const rows: Row[] = [
      ['2026-01-03', '2'],
      ['2026-01-01', '1'],
      [null, '5'],
    ];
    const data = chartData([col('jour'), col('n')], rows, { type: 'line', x: 0, ys: [1] });
    expect(data.axis).toBe('time');
    expect(data.series[0].points.map((p) => p.y)).toEqual([1, 2]);
    expect(data.skipped).toBe(1);
  });
});

describe('graduations', () => {
  it('rondes', () => {
    expect(niceTicks(0, 97, 5)).toEqual([0, 20, 40, 60, 80, 100]);
    expect(niceTicks(5, 5)).toEqual([0, 2, 4, 6, 8, 10]);
  });

  it('dates : mois sur une année', () => {
    const ticks = timeTicks(Date.UTC(2026, 0, 15), Date.UTC(2026, 11, 20), 6);
    expect(ticks.length).toBeGreaterThanOrEqual(5);
    expect(new Date(ticks[0]).getUTCDate()).toBe(1);
  });
});

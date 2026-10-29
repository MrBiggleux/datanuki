import { describe, expect, it } from 'vitest';
import {
  findGeo,
  mercator,
  visibleTiles,
  parseShape,
  parseWkbHex,
  parseWkt,
  rowShapes,
} from './geo';
import type { ColumnMeta, Row } from './types';

describe('WKT', () => {
  it('points, lignes, polygones et MULTI', () => {
    expect(parseWkt('POINT(2.35 48.85)')).toEqual([{ kind: 'point', at: [2.35, 48.85] }]);
    expect(parseWkt('SRID=4326;POINT Z (1 2 3)')).toEqual([{ kind: 'point', at: [1, 2] }]);
    expect(parseWkt('MULTIPOINT((1 2), (3 4))')).toHaveLength(2);
    expect(parseWkt('MULTIPOINT(1 2, 3 4)')).toHaveLength(2);
    expect(parseWkt('LINESTRING(0 0, 1 1, 2 0)')).toEqual([
      {
        kind: 'line',
        path: [
          [0, 0],
          [1, 1],
          [2, 0],
        ],
      },
    ]);
    const poly = parseWkt('POLYGON((0 0, 4 0, 4 4, 0 0), (1 1, 2 1, 1 2, 1 1))');
    expect(poly?.[0].kind === 'polygon' && poly[0].rings.length).toBe(2);
    expect(parseWkt('MULTIPOLYGON(((0 0, 1 0, 1 1, 0 0)), ((5 5, 6 5, 6 6, 5 5)))')).toHaveLength(
      2,
    );
    expect(parseWkt('Paris')).toBeNull();
  });
});

describe('GeoJSON et WKB', () => {
  it('GeoJSON', () => {
    expect(parseShape('{"type":"Point","coordinates":[2.35,48.85]}')).toEqual([
      { kind: 'point', at: [2.35, 48.85] },
    ]);
    expect(
      parseShape('{"type":"Feature","geometry":{"type":"LineString","coordinates":[[0,0],[1,1]]}}'),
    ).toHaveLength(1);
    expect(parseShape('{"nom":"x"}')).toBeNull();
  });

  it('EWKB de PostGIS (SRID 4326)', () => {
    // ST_AsEWKB(ST_SetSRID(ST_MakePoint(2.35, 48.85), 4326)) en hexadécimal.
    const hex = '0101000020E6100000CDCCCCCCCCCC0240CDCCCCCCCC6C4840';
    expect(parseWkbHex(hex)).toEqual([{ kind: 'point', at: [2.35, 48.85] }]);
    expect(parseShape(hex)).toHaveLength(1);
    expect(parseWkbHex('00ff')).toBeNull();
  });
});

const col = (name: string, kind: ColumnMeta['kind'] = 'text'): ColumnMeta => ({
  name,
  typeName: '',
  kind,
});

describe('findGeo', () => {
  it('latitude / longitude par leur nom', () => {
    const columns = [col('nom'), col('latitude', 'number'), col('lng', 'number')];
    const rows: Row[] = [
      ['Paris', 48.85, 2.35],
      ['Lyon', '45.76', '4.83'],
    ];
    const source = findGeo(columns, rows);
    expect(source).toEqual({ kind: 'latlon', lat: 1, lon: 2 });
    expect(rowShapes(rows, source!)).toHaveLength(2);
  });

  it('colonne de géométries', () => {
    const columns = [col('id', 'number'), col('geom')];
    const rows: Row[] = [
      [1, 'POINT(1 2)'],
      [2, 'POINT(3 4)'],
    ];
    expect(findGeo(columns, rows)).toEqual({ kind: 'shape', column: 1 });
    expect(findGeo([col('nom')], [['Paris']])).toBeNull();
  });
});

describe('mercator', () => {
  it('Greenwich à l’équateur au centre', () => {
    expect(mercator([0, 0])).toEqual([0.5, 0.5]);
    const [, north] = mercator([0, 60]);
    expect(north).toBeLessThan(0.5);
  });
});

describe('visibleTiles', () => {
  it('monde entier à 256 px : la tuile 0/0/0', () => {
    expect(visibleTiles({ x: 0, y: 0, k: 0.256 }, 256, 256, 1000).map((t) => t.url)).toEqual([
      'https://tile.openstreetmap.org/0/0/0.png',
    ]);
  });

  it('zoom plus fort : tuiles de la zone, colonnes ramenées dans le monde', () => {
    const tiles = visibleTiles({ x: -2000, y: -1000, k: 4.096 }, 800, 600, 1000);
    expect(tiles.every((t) => t.z === 4)).toBe(true);
    expect(tiles.length).toBeGreaterThan(4);
    expect(tiles.length).toBeLessThanOrEqual(48);
    const wrapped = visibleTiles({ x: 300, y: 0, k: 0.512 }, 800, 512, 1000);
    expect(wrapped.some((t) => t.x < 0 && t.url.includes('/1/1/'))).toBe(true);
  });
});

// Géodonnées d'un résultat : colonnes latitude / longitude, ou géométries écrites en WKT
// (`POINT(2.35 48.85)`, `SRID=4326;…`), en GeoJSON ou en WKB hexadécimal (PostGIS) ;
// projection de Mercator pour la carte. Module sans état, testé (geo.test.ts).

import type { CellValue, ColumnMeta, Row } from './types';
import { toNumber } from './chart';

/** Longitude, latitude (degrés). */
export type LonLat = [number, number];

/** Géométrie simplifiée : des points, des lignes, des polygones (anneaux). */
export type Shape =
  | { kind: 'point'; at: LonLat }
  | { kind: 'line'; path: LonLat[] }
  | { kind: 'polygon'; rings: LonLat[][] };

/* ── Lecture des géométries ──────────────────────────────────────────────── */

const valid = ([lon, lat]: LonLat) =>
  Number.isFinite(lon) && Number.isFinite(lat) && Math.abs(lat) <= 90 && Math.abs(lon) <= 540;

/** Géométrie WKT (ou EWKT) : POINT, LINESTRING, POLYGON et leurs MULTI. */
export function parseWkt(text: string): Shape[] | null {
  const m =
    /^\s*(?:SRID=\d+;\s*)?(MULTI)?(POINT|LINESTRING|POLYGON)\s*(?:Z|M|ZM)?\s*(\(.*\))\s*$/is.exec(
      text,
    );
  if (!m) return null;
  const tree = nested(m[3]);
  if (!tree) return null;
  const multi = !!m[1];
  const type = m[2].toUpperCase();
  const pair = (node: Node): LonLat | null =>
    typeof node === 'string' ? toPair(node) : node.length === 1 ? pair(node[0]) : null;
  const path = (node: Node): LonLat[] =>
    typeof node === 'string'
      ? node.split(',').flatMap((p) => (toPair(p) ? [toPair(p)!] : []))
      : node.flatMap((n) => path(n));
  const shapes: Shape[] = [];
  const items = multi ? (typeof tree === 'string' ? [tree] : tree) : [tree];
  for (const item of items) {
    if (type === 'POINT') {
      // MULTIPOINT(1 2, 3 4) ou MULTIPOINT((1 2), (3 4)).
      for (const at of typeof item === 'string' ? path(item) : [pair(item)])
        if (at && valid(at)) shapes.push({ kind: 'point', at });
    } else if (type === 'LINESTRING') {
      const line = path(item);
      if (line.length) shapes.push({ kind: 'line', path: line });
    } else {
      const rings = (typeof item === 'string' ? [item] : item).map(path).filter((r) => r.length);
      if (rings.length) shapes.push({ kind: 'polygon', rings });
    }
  }
  return shapes.length ? shapes : null;
}

type Node = string | Node[];

/** « ((1 2, 3 4), (5 6)) » → arbre des parenthèses, feuilles en texte. */
function nested(text: string): Node | null {
  let i = 0;
  const read = (): Node | null => {
    if (text[i] !== '(') return null;
    i++;
    const children: Node[] = [];
    let leaf = '';
    while (i < text.length) {
      const c = text[i];
      if (c === '(') {
        const child = read();
        if (child === null) return null;
        children.push(child);
      } else if (c === ')') {
        i++;
        return children.length ? children : leaf.trim();
      } else {
        if (c !== ',' || leaf.trim() || !children.length) leaf += c;
        i++;
      }
    }
    return null;
  };
  return read();
}

function toPair(text: string): LonLat | null {
  const parts = text.trim().split(/\s+/).map(Number);
  return parts.length >= 2 && parts.every(Number.isFinite) ? [parts[0], parts[1]] : null;
}

/** GeoJSON : géométrie, Feature ou FeatureCollection. */
export function parseGeoJson(value: unknown): Shape[] | null {
  if (!value || typeof value !== 'object') return null;
  const g = value as {
    type?: string;
    coordinates?: unknown;
    geometry?: unknown;
    features?: unknown;
  };
  const pt = (c: unknown): LonLat | null =>
    Array.isArray(c) && typeof c[0] === 'number' && typeof c[1] === 'number' ? [c[0], c[1]] : null;
  const line = (c: unknown): LonLat[] =>
    Array.isArray(c)
      ? c.flatMap((p): LonLat[] => {
          const at = pt(p);
          return at ? [at] : [];
        })
      : [];
  const poly = (c: unknown): LonLat[][] =>
    Array.isArray(c) ? c.map(line).filter((r) => r.length) : [];
  const list = (c: unknown): unknown[] => (Array.isArray(c) ? c : []);
  let shapes: Shape[];
  switch (g.type) {
    case 'Point':
      shapes = pt(g.coordinates) ? [{ kind: 'point', at: pt(g.coordinates)! }] : [];
      break;
    case 'MultiPoint':
      shapes = line(g.coordinates).map((at) => ({ kind: 'point', at }));
      break;
    case 'LineString':
      shapes = [{ kind: 'line', path: line(g.coordinates) }];
      break;
    case 'MultiLineString':
      shapes = list(g.coordinates).map((c) => ({ kind: 'line', path: line(c) }));
      break;
    case 'Polygon':
      shapes = [{ kind: 'polygon', rings: poly(g.coordinates) }];
      break;
    case 'MultiPolygon':
      shapes = list(g.coordinates).map((c) => ({ kind: 'polygon', rings: poly(c) }));
      break;
    case 'Feature':
      return parseGeoJson(g.geometry);
    case 'FeatureCollection':
      shapes = list(g.features).flatMap((f) => parseGeoJson(f) ?? []);
      break;
    default:
      return null;
  }
  shapes = shapes.filter((s) =>
    s.kind === 'point' ? valid(s.at) : s.kind === 'line' ? s.path.length > 0 : s.rings.length > 0,
  );
  return shapes.length ? shapes : null;
}

/** WKB (ou EWKB de PostGIS) en hexadécimal : « 0101000020E6100000… ». */
export function parseWkbHex(hex: string): Shape[] | null {
  const text = hex.trim();
  if (text.length < 18 || text.length % 2 || !/^[0-9a-f]+$/i.test(text)) return null;
  const bytes = new Uint8Array(text.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(text.slice(i * 2, i * 2 + 2), 16);
  const view = new DataView(bytes.buffer);
  let at = 0;
  const shapes: Shape[] = [];
  const read = (): boolean => {
    if (at + 5 > bytes.length) return false;
    const little = bytes[at] === 1;
    at++;
    const raw = view.getUint32(at, little);
    at += 4;
    // Indicateurs EWKB (SRID, Z, M) ou codes ISO (1000 : Z, 2000 : M, 3000 : ZM).
    const hasSrid = (raw & 0x20000000) !== 0;
    let dims = 2 + ((raw & 0x80000000) !== 0 ? 1 : 0) + ((raw & 0x40000000) !== 0 ? 1 : 0);
    let type = raw & 0x0fffffff;
    if (type > 1000) {
      const iso = Math.floor(type / 1000);
      dims = iso === 3 ? 4 : 3;
      type %= 1000;
    }
    if (hasSrid) at += 4;
    const u32 = () => {
      const v = view.getUint32(at, little);
      at += 4;
      return v;
    };
    const point = (): LonLat => {
      const p: LonLat = [view.getFloat64(at, little), view.getFloat64(at + 8, little)];
      at += dims * 8;
      return p;
    };
    const points = () => Array.from({ length: u32() }, point);
    try {
      switch (type) {
        case 1: {
          const p = point();
          if (valid(p)) shapes.push({ kind: 'point', at: p });
          return true;
        }
        case 2:
          shapes.push({ kind: 'line', path: points() });
          return true;
        case 3:
          shapes.push({ kind: 'polygon', rings: Array.from({ length: u32() }, points) });
          return true;
        case 4:
        case 5:
        case 6:
        case 7: {
          const count = u32();
          for (let i = 0; i < count; i++) if (!read()) return false;
          return true;
        }
        default:
          return false;
      }
    } catch {
      return false;
    }
  };
  return read() && shapes.length ? shapes : null;
}

/** Géométrie d'une cellule, quelle que soit son écriture ; null sinon. */
export function parseShape(value: CellValue): Shape[] | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (text.startsWith('{')) {
    try {
      return parseGeoJson(JSON.parse(text));
    } catch {
      return null;
    }
  }
  if (/^[0-9a-f]{18,}$/i.test(text)) return parseWkbHex(text);
  return parseWkt(text);
}

/* ── Colonnes géographiques ──────────────────────────────────────────────── */

export type GeoSource =
  { kind: 'latlon'; lat: number; lon: number } | { kind: 'shape'; column: number };

const LAT = /^(lat|latitude|y_?lat|.*_lat|.*_latitude)$/i;
const LON = /^(lon|lng|long|longitude|x_?lon|.*_lon|.*_lng|.*_longitude)$/i;

/**
 * Où sont les géodonnées : un couple latitude / longitude (par leur nom, valeurs dans les
 * bornes), sinon une colonne de géométries (≥ 80 % d'un échantillon lisible).
 */
export function findGeo(columns: ColumnMeta[], rows: Row[]): GeoSource | null {
  const sample = rows.slice(0, 100);
  const inRange = (index: number, limit: number) => {
    const values = sample.map((r) => toNumber(r[index])).filter((v) => v !== null);
    return values.length > 0 && values.every((v) => Math.abs(v!) <= limit);
  };
  const lat = columns.findIndex((c) => LAT.test(c.name));
  const lon = columns.findIndex((c) => LON.test(c.name));
  if (lat >= 0 && lon >= 0 && inRange(lat, 90) && inRange(lon, 180))
    return { kind: 'latlon', lat, lon };
  for (const [i, column] of columns.entries()) {
    if (column.kind === 'number' || column.kind === 'bool' || column.kind === 'date') continue;
    const values = sample.map((r) => r[i]).filter((v) => v !== null && v !== '');
    if (!values.length) continue;
    const read = values.filter((v) => parseShape(v) !== null).length;
    if (read / values.length >= 0.8) return { kind: 'shape', column: i };
  }
  return null;
}

/** Formes de chaque ligne (index de la ligne gardé pour l'infobulle). */
export function rowShapes(rows: Row[], source: GeoSource): { row: number; shapes: Shape[] }[] {
  const out: { row: number; shapes: Shape[] }[] = [];
  rows.forEach((r, row) => {
    if (source.kind === 'latlon') {
      const lat = toNumber(r[source.lat]);
      const lon = toNumber(r[source.lon]);
      if (lat !== null && lon !== null && valid([lon, lat]))
        out.push({ row, shapes: [{ kind: 'point', at: [lon, lat] }] });
    } else {
      const shapes = parseShape(r[source.column]);
      if (shapes) out.push({ row, shapes });
    }
  });
  return out;
}

/* ── Projection ──────────────────────────────────────────────────────────── */

const MAX_LAT = 85.0511;

/** Mercator : [0, 1] × [0, 1], le nord en haut. */
export function mercator([lon, lat]: LonLat): [number, number] {
  const phi = (Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)) * Math.PI) / 180;
  return [(lon + 180) / 360, (1 - Math.log(Math.tan(phi) + 1 / Math.cos(phi)) / Math.PI) / 2];
}

/** Emprise projetée de formes (x, y min et max), ou null. */
export function projectedBounds(
  shapes: Shape[],
): { x0: number; y0: number; x1: number; y1: number } | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const add = (p: LonLat) => {
    const [x, y] = mercator(p);
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  };
  for (const s of shapes) {
    if (s.kind === 'point') add(s.at);
    else if (s.kind === 'line') s.path.forEach(add);
    else s.rings.forEach((r) => r.forEach(add));
  }
  return Number.isFinite(x0) ? { x0, y0, x1, y1 } : null;
}

/** Chemin SVG d'une forme projetée (coordonnées × `scale`). */
export function shapePath(shape: Shape, scale: number): string {
  const xy = (p: LonLat) => {
    const [x, y] = mercator(p);
    return `${(x * scale).toFixed(2)} ${(y * scale).toFixed(2)}`;
  };
  if (shape.kind === 'line') return shape.path.map((p, i) => `${i ? 'L' : 'M'}${xy(p)}`).join('');
  if (shape.kind === 'polygon')
    return shape.rings
      .map((ring) => ring.map((p, i) => `${i ? 'L' : 'M'}${xy(p)}`).join('') + 'Z')
      .join('');
  return '';
}

/* ── Tuiles d'OpenStreetMap (fond en ligne, en option) ───────────────────── */

export interface Tile {
  z: number;
  /** Colonne et rangée (la colonne peut sortir de [0, 2^z[ : le monde se répète). */
  x: number;
  y: number;
  url: string;
}

/** Tuiles affichées au plus (au-delà, on reste à un niveau de zoom plus faible). */
const MAX_TILES = 48;

/**
 * Tuiles qui couvrent la vue : `world` unités pour le monde entier, déplacé de (`x`, `y`)
 * pixels et agrandi `k` fois ; niveau de zoom choisi pour des tuiles d'environ 256 pixels.
 */
export function visibleTiles(
  view: { x: number; y: number; k: number },
  width: number,
  height: number,
  world: number,
): Tile[] {
  let z = Math.max(0, Math.min(19, Math.round(Math.log2((world * view.k) / 256))));
  for (;;) {
    const n = 2 ** z;
    const size = world / n;
    const x0 = Math.floor(-view.x / view.k / size);
    const x1 = Math.ceil((width - view.x) / view.k / size) - 1;
    const y0 = Math.max(0, Math.floor(-view.y / view.k / size));
    const y1 = Math.min(n - 1, Math.ceil((height - view.y) / view.k / size) - 1);
    const count = (x1 - x0 + 1) * Math.max(0, y1 - y0 + 1);
    if (count > MAX_TILES && z > 0) {
      z--;
      continue;
    }
    const tiles: Tile[] = [];
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const wrapped = ((x % n) + n) % n;
        tiles.push({ z, x, y, url: `https://tile.openstreetmap.org/${z}/${wrapped}/${y}.png` });
      }
    return tiles;
  }
}

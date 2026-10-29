import { Layers, Maximize, Minus, Plus } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { feature } from 'topojson-client';
import { useT } from '../../i18n';
import { seriesColor } from '../../lib/chart';
import {
  findGeo,
  mercator,
  parseGeoJson,
  projectedBounds,
  rowShapes,
  shapePath,
  visibleTiles,
  type Shape,
} from '../../lib/geo';
import { useSettings } from '../../store/settings';
import type { CellValue, ColumnMeta, Row } from '../../lib/types';
import { Empty, Spinner } from '../ui';

/** Côté du monde projeté, en unités du SVG. */
const WORLD = 1000;
/** Lignes placées au plus (au-delà, la carte resterait lisible mais lente). */
const MAX_SHAPES = 10_000;

// Fond de carte (pays de Natural Earth, 1:50 000 000, domaine public) : lu une fois, à la
// première carte, depuis le paquet world-atlas embarqué. Rien n'est demandé au réseau.
let world: Promise<string> | null = null;
function worldPath(): Promise<string> {
  world ??= import('world-atlas/countries-50m.json').then((module) => {
    const topology = module.default as unknown as Parameters<typeof feature>[0];
    const countries = feature(topology, topology.objects.countries);
    return (parseGeoJson(countries) ?? []).map((s) => shapePath(s, WORLD)).join('');
  });
  return world;
}

interface View {
  x: number;
  y: number;
  k: number;
}

/**
 * Carte des géodonnées d'un résultat : latitude / longitude, ou géométries (WKT, GeoJSON,
 * WKB de PostGIS) sur un fond de carte embarqué ; molette pour zoomer, glisser pour se
 * déplacer, survol pour lire la ligne. Chargée à la demande (`React.lazy`).
 */
export default function ResultMap({ columns, rows }: { columns: ColumnMeta[]; rows: Row[] }) {
  const t = useT();
  // Fond OpenStreetMap : réglage désactivé par défaut (la zone affichée part sur le réseau).
  const tiles = useSettings((s) => s.mapTiles);
  const source = useMemo(() => findGeo(columns, rows), [columns, rows]);
  const placed = useMemo(
    () => (source ? rowShapes(rows, source).slice(0, MAX_SHAPES) : []),
    [rows, source],
  );
  const [base, setBase] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void worldPath().then((path) => live && setBase(path));
    return () => {
      live = false;
    };
  }, []);

  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const fit = useMemo(() => {
    const bounds = projectedBounds(placed.flatMap((p) => p.shapes));
    return (width: number, height: number): View => {
      if (!bounds || !width || !height) return { x: 0, y: 0, k: Math.min(width, height) / WORLD };
      // Un seul point (ou presque) : une échelle de ville, pas l'infini.
      const span = Math.max(bounds.x1 - bounds.x0, bounds.y1 - bounds.y0, 0.002) * WORLD;
      const k = Math.min(width, height) / (span * 1.25);
      const cx = ((bounds.x0 + bounds.x1) / 2) * WORLD;
      const cy = ((bounds.y0 + bounds.y1) / 2) * WORLD;
      return { x: width / 2 - cx * k, y: height / 2 - cy * k, k };
    };
  }, [placed]);
  const [view, setView] = useState<View | null>(null);
  // Vue ajustée aux données dès que la taille est connue (et à chaque nouveau résultat).
  const [fitted, setFitted] = useState<typeof fit | null>(null);
  if (size.width && fitted !== fit) {
    // Une fonction passée à un setState serait appelée comme mise à jour : on l'enveloppe.
    setFitted(() => fit);
    setView(fit(size.width, size.height));
  }

  const [hover, setHover] = useState<{ x: number; y: number; row: number } | null>(null);
  const drag = useRef<{ x: number; y: number; view: View } | null>(null);

  if (!source) return <Empty title={t('chart.map.nothing')} />;
  const v = view ?? { x: 0, y: 0, k: 1 };
  const zoom = (factor: number, cx = size.width / 2, cy = size.height / 2) =>
    setView((current) => {
      const c = current ?? v;
      const k = Math.min(Math.max(c.k * factor, 0.05), 5_000_000 / WORLD);
      const f = k / c.k;
      return { k, x: cx - (cx - c.x) * f, y: cy - (cy - c.y) * f };
    });
  const shown = new Set(columns.map((_, i) => i));
  if (source.kind === 'latlon') {
    shown.delete(source.lat);
    shown.delete(source.lon);
  } else shown.delete(source.column);
  const tip = hover ? rows[hover.row] : null;

  return (
    <div className="result-map">
      <div
        className="result-map-canvas"
        ref={box}
        onWheel={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          zoom(e.deltaY < 0 ? 1.25 : 0.8, e.clientX - rect.left, e.clientY - rect.top);
        }}
        onPointerDown={(e) => {
          // Boutons de la carte : un clic, pas un déplacement.
          if ((e.target as Element).closest('button')) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY, view: v };
        }}
        onPointerMove={(e) => {
          const start = drag.current;
          if (!start) return;
          setHover(null);
          setView({
            ...start.view,
            x: start.view.x + e.clientX - start.x,
            y: start.view.y + e.clientY - start.y,
          });
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
        onPointerLeave={() => setHover(null)}
      >
        {size.width > 0 && (
          <svg width={size.width} height={size.height}>
            <g transform={`translate(${v.x} ${v.y}) scale(${v.k})`}>
              {base && <path className="map-land" d={base} vectorEffect="non-scaling-stroke" />}
              {tiles &&
                visibleTiles(v, size.width, size.height, WORLD).map((tile) => {
                  const side = WORLD / 2 ** tile.z;
                  return (
                    <image
                      key={`${tile.z}/${tile.x}/${tile.y}`}
                      className="map-tile"
                      href={tile.url}
                      x={tile.x * side}
                      y={tile.y * side}
                      // Un soupçon de plus : pas de joint visible entre deux tuiles.
                      width={side * 1.002}
                      height={side * 1.002}
                    />
                  );
                })}
              {placed.map(({ row, shapes }) =>
                shapes.map((shape, i) => (
                  <MapShape
                    key={`${row}-${i}`}
                    shape={shape}
                    k={v.k}
                    onHover={(x, y) => !drag.current && setHover({ x, y, row })}
                  />
                )),
              )}
            </g>
          </svg>
        )}
        {!base && (
          <div className="result-map-loading">
            <Spinner size={16} />
          </div>
        )}
        {tip && hover && (
          <div
            className="chart-tooltip"
            style={{
              left: hover.x * v.k + v.x + 12,
              top: Math.max(4, hover.y * v.k + v.y - 12),
            }}
          >
            {[...shown].slice(0, 6).map((i) => (
              <div key={i} className="chart-tooltip-line">
                <span>{columns[i].name}</span>
                <strong className="mono">{cellText(tip[i])}</strong>
              </div>
            ))}
          </div>
        )}
        <div className="result-map-tools">
          <button
            type="button"
            className={`icon-btn small${tiles ? ' active' : ''}`}
            title={t(tiles ? 'chart.map.tilesOff' : 'chart.map.tilesOn')}
            aria-pressed={tiles}
            onClick={() => useSettings.getState().set({ mapTiles: !tiles })}
          >
            <Layers size={14} />
          </button>
          <button
            type="button"
            className="icon-btn small"
            title={t('chart.map.zoomIn')}
            onClick={() => zoom(1.5)}
          >
            <Plus size={14} />
          </button>
          <button
            type="button"
            className="icon-btn small"
            title={t('chart.map.zoomOut')}
            onClick={() => zoom(1 / 1.5)}
          >
            <Minus size={14} />
          </button>
          <button
            type="button"
            className="icon-btn small"
            title={t('chart.map.fit')}
            onClick={() => setView(fit(size.width, size.height))}
          >
            <Maximize size={14} />
          </button>
        </div>
        <div className="result-map-credit faint">
          {t(tiles ? 'chart.map.creditOsm' : 'chart.map.credit')}
        </div>
      </div>
      <div className="result-chart-note faint">
        {t('chart.map.placed', { count: placed.length })}
        {rows.length > placed.length &&
          ` · ${t('chart.map.unplaced', { count: rows.length - placed.length })}`}
        {' · '}
        {source.kind === 'latlon'
          ? `${columns[source.lat].name}, ${columns[source.lon].name}`
          : columns[source.column].name}
      </div>
    </div>
  );
}

/** Forme projetée : point (rayon constant à l'écran), ligne ou polygone. */
function MapShape({
  shape,
  k,
  onHover,
}: {
  shape: Shape;
  k: number;
  onHover: (x: number, y: number) => void;
}) {
  if (shape.kind === 'point') {
    const [x, y] = mercator(shape.at).map((c) => c * WORLD);
    return (
      <circle
        className="map-point"
        cx={x}
        cy={y}
        r={5 / k}
        fill={seriesColor(0)}
        strokeWidth={1.5 / k}
        onPointerEnter={() => onHover(x, y)}
      />
    );
  }
  const d = shapePath(shape, WORLD);
  return (
    <path
      className={shape.kind === 'line' ? 'map-line' : 'map-area'}
      d={d}
      stroke={seriesColor(0)}
      fill={shape.kind === 'polygon' ? seriesColor(0) : 'none'}
      vectorEffect="non-scaling-stroke"
      onPointerEnter={(e) => {
        const svg = e.currentTarget.ownerSVGElement;
        const ctm = e.currentTarget.getScreenCTM();
        if (!svg || !ctm) return;
        const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
        onHover(p.x, p.y);
      }}
    />
  );
}

const cellText = (v: CellValue) => (v === null ? 'NULL' : String(v));

import { ChartColumn, ChartLine, ChartPie, ChartScatter } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { currentLocale, useT } from '../../i18n';
import {
  chartData,
  columnNature,
  guessChart,
  MAX_SERIES,
  niceTicks,
  seriesColor,
  shortNumber,
  timeTicks,
  type ChartData,
  type ChartSpec,
  type ChartType,
} from '../../lib/chart';
import type { CellValue, ColumnMeta, Row } from '../../lib/types';
import { Select } from '../Select';
import { Empty, Segmented } from '../ui';

const MARGIN = { top: 12, right: 18, bottom: 34, left: 56 };

/**
 * Graphique instantané d'un résultat, calculé sur les lignes déjà lues : courbe, barres,
 * secteurs ou nuage de points, axes devinés (dates en X, nombres en Y) et modifiables.
 * Chargé à la demande (`React.lazy`) : rien n'est lu tant qu'on reste sur la grille.
 */
export default function ResultChart({ columns, rows }: { columns: ColumnMeta[]; rows: Row[] }) {
  const t = useT();
  const guessed = useMemo(() => guessChart(columns, rows), [columns, rows]);
  const [spec, setSpec] = useState<ChartSpec | null>(guessed);
  const numeric = useMemo(
    () => columns.flatMap((c, i) => (columnNature(c, rows, i) === 'number' ? [i] : [])),
    [columns, rows],
  );
  const data = useMemo(
    () => (spec ? chartData(columns, rows, spec, t('chart.other')) : null),
    [columns, rows, spec, t],
  );
  if (!spec || !data) return <Empty icon={<ChartColumn size={26} />} title={t('chart.nothing')} />;
  // Couleur attachée à la colonne (son rang parmi les colonnes de nombres), pas à son rang
  // parmi les séries affichées : en retirer une ne repeint pas les autres.
  const colorOf = (column: number) => seriesColor(Math.max(0, numeric.indexOf(column)));

  const setType = (type: ChartType) =>
    setSpec((s) => s && { ...s, type, ys: type === 'pie' ? s.ys.slice(0, 1) : s.ys });
  const toggleY = (column: number) =>
    setSpec((s) => {
      if (!s) return s;
      if (s.type === 'pie') return { ...s, ys: [column] };
      const ys = s.ys.includes(column) ? s.ys.filter((y) => y !== column) : [...s.ys, column];
      return ys.length && ys.length <= MAX_SERIES ? { ...s, ys } : s;
    });

  return (
    <div className="result-chart">
      <div className="result-chart-bar">
        <Segmented
          value={spec.type}
          options={[
            { value: 'line', label: <ChartLine size={14} />, title: t('chart.types.line') },
            { value: 'bar', label: <ChartColumn size={14} />, title: t('chart.types.bar') },
            { value: 'pie', label: <ChartPie size={14} />, title: t('chart.types.pie') },
            {
              value: 'scatter',
              label: <ChartScatter size={14} />,
              title: t('chart.types.scatter'),
            },
          ]}
          onChange={setType}
        />
        <span className="faint">{t(spec.type === 'pie' ? 'chart.slices' : 'chart.x')}</span>
        <Select
          value={String(spec.x)}
          aria-label={t('chart.x')}
          options={columns.map((c, i) => ({ value: String(i), label: c.name }))}
          onChange={(v) =>
            setSpec((s) => s && { ...s, x: Number(v), ys: s.ys.filter((y) => y !== Number(v)) })
          }
        />
        <span className="faint">{t('chart.y')}</span>
        <div className="result-chart-ys">
          {numeric
            .filter((i) => i !== spec.x)
            .map((i) => {
              const on = spec.ys.includes(i);
              return (
                <button
                  key={i}
                  type="button"
                  className={`chip${on ? ' active' : ''}`}
                  aria-pressed={on}
                  onClick={() => toggleY(i)}
                >
                  {on && (
                    <i
                      className="result-chart-swatch"
                      style={{ background: colorOf(i) }}
                      aria-hidden
                    />
                  )}
                  {columns[i].name}
                </button>
              );
            })}
        </div>
      </div>
      {(data.folded > 0 || data.skipped > 0) && (
        <div className="result-chart-note faint">
          {data.folded > 0 && t('chart.folded', { count: data.folded })}{' '}
          {data.skipped > 0 && t('chart.skipped', { count: data.skipped })}
        </div>
      )}
      {spec.type !== 'pie' && data.series.length > 1 && (
        <div className="result-chart-legend">
          {data.series.map((s) => (
            <span key={s.column}>
              <i style={{ background: colorOf(s.column) }} aria-hidden /> {s.name}
            </span>
          ))}
        </div>
      )}
      <Plot type={spec.type} data={data} rows={rows} columns={columns} colorOf={colorOf} />
    </div>
  );
}

interface Hover {
  x: number;
  y: number;
  lines: { color?: string; label: string; value: string }[];
  title: string;
}

function Plot({
  type,
  data,
  rows,
  columns,
  colorOf,
}: {
  type: ChartType;
  data: ChartData;
  rows: Row[];
  columns: ColumnMeta[];
  colorOf: (column: number) => string;
}) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [hover, setHover] = useState<Hover | null>(null);
  // Astuce React : la taille se mesure après le rendu (useLayoutEffect, avant l'affichage)
  // puis suit le panneau grâce à un ResizeObserver défait au démontage.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const locale = currentLocale();
  const { width, height } = size;
  const w = Math.max(0, width - MARGIN.left - MARGIN.right);
  const h = Math.max(0, height - MARGIN.top - MARGIN.bottom);

  const xLabel = (x: number) =>
    data.axis === 'category'
      ? (data.categories[x] ?? '')
      : data.axis === 'time'
        ? new Date(x).toLocaleDateString(locale, { timeZone: 'UTC' })
        : shortNumber(x, locale);
  const value = (v: number) => v.toLocaleString(locale, { maximumFractionDigits: 4 });

  const yTicks = niceTicks(data.yMin, data.yMax, Math.max(2, Math.round(h / 50)));
  const y0 = yTicks[0];
  const y1 = yTicks[yTicks.length - 1];
  const sy = (v: number) => MARGIN.top + h - ((v - y0) / (y1 - y0 || 1)) * h;
  const categoryAxis = data.axis === 'category';
  const n = data.categories.length;
  const band = categoryAxis ? w / Math.max(n, 1) : 0;
  const xTicks = categoryAxis
    ? data.categories.map((_, i) => i)
    : data.axis === 'time'
      ? timeTicks(data.xMin, data.xMax, Math.max(2, Math.round(w / 110)))
      : niceTicks(data.xMin, data.xMax, Math.max(2, Math.round(w / 90)));
  const x0 = categoryAxis ? 0 : Math.min(data.xMin, xTicks[0] ?? data.xMin);
  const x1 = categoryAxis ? n : Math.max(data.xMax, xTicks[xTicks.length - 1] ?? data.xMax);
  const sx = (v: number) =>
    MARGIN.left + (categoryAxis ? (v + 0.5) * band : ((v - x0) / (x1 - x0 || 1)) * w);
  // Étiquettes de catégories : une sur `skip` si elles se chevaucheraient.
  const skip = categoryAxis ? Math.max(1, Math.ceil(n / Math.max(1, w / 70))) : 1;

  const rowTitle = (row: number) => {
    const r = rows[row];
    return r
      ? columns
          .slice(0, 3)
          .map((c, i) => `${c.name} : ${cellText(r[i])}`)
          .join(' · ')
      : '';
  };

  // Survol d'une courbe : la date (ou valeur) la plus proche, toutes séries confondues.
  const onLineMove = (e: React.PointerEvent<SVGRectElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left + MARGIN.left;
    let best: number | null = null;
    for (const s of data.series)
      for (const p of s.points)
        if (best === null || Math.abs(sx(p.x) - px) < Math.abs(sx(best) - px)) best = p.x;
    if (best === null) return setHover(null);
    const at = best;
    setHover({
      x: sx(at),
      y: e.clientY - rect.top + MARGIN.top,
      title: xLabel(at),
      lines: data.series.flatMap((s) => {
        const p = s.points.find((q) => q.x === at);
        return p ? [{ color: colorOf(s.column), label: s.name, value: value(p.y) }] : [];
      }),
    });
  };

  const bars = type === 'bar' && categoryAxis;
  const groups = data.series.length;
  const barWidth = bars ? Math.max(2, (band * 0.72) / groups - 2) : 0;

  return (
    <div className="result-chart-plot" ref={box} onPointerLeave={() => setHover(null)}>
      {type === 'pie' && width > 0 && (
        <Pie data={data} width={width} height={height} onHover={setHover} />
      )}
      {type !== 'pie' && width > 0 && (
        <svg width={width} height={height} role="img" aria-label={t('chart.title')}>
          {yTicks.map((v) => (
            <g key={v}>
              <line
                className={v === 0 ? 'chart-baseline' : 'chart-grid'}
                x1={MARGIN.left}
                x2={MARGIN.left + w}
                y1={sy(v)}
                y2={sy(v)}
              />
              <text
                className="chart-tick"
                x={MARGIN.left - 8}
                y={sy(v)}
                dy="0.32em"
                textAnchor="end"
              >
                {shortNumber(v, locale)}
              </text>
            </g>
          ))}
          {xTicks.map((v, i) =>
            i % skip ? null : (
              <text
                key={v}
                className="chart-tick"
                x={sx(v)}
                y={MARGIN.top + h + 18}
                textAnchor="middle"
              >
                {ellipsize(
                  xLabel(v),
                  categoryAxis ? Math.max(4, Math.floor((band * skip) / 7)) : 20,
                )}
              </text>
            ),
          )}
          {bars &&
            data.series.map((s, si) =>
              s.points.map((p) => {
                const left =
                  MARGIN.left +
                  p.x * band +
                  (band - groups * (barWidth + 2)) / 2 +
                  si * (barWidth + 2);
                const top = sy(Math.max(p.y, 0));
                const bottom = sy(Math.min(p.y, 0));
                return (
                  <path
                    key={`${s.column}-${p.x}`}
                    className="chart-bar"
                    d={barPath(left, top, barWidth, bottom - top, p.y >= 0)}
                    fill={colorOf(s.column)}
                    onPointerEnter={() =>
                      setHover({
                        x: left + barWidth / 2,
                        y: top,
                        title: xLabel(p.x),
                        lines: [{ color: colorOf(s.column), label: s.name, value: value(p.y) }],
                      })
                    }
                  />
                );
              }),
            )}
          {type === 'line' &&
            data.series.map((s) => (
              <g key={s.column}>
                <path
                  className="chart-line"
                  stroke={colorOf(s.column)}
                  d={s.points.map((p, i) => `${i ? 'L' : 'M'}${sx(p.x)} ${sy(p.y)}`).join('')}
                />
                {s.points.length <= 60 &&
                  s.points.map((p) => (
                    <circle
                      key={p.row}
                      className="chart-dot"
                      cx={sx(p.x)}
                      cy={sy(p.y)}
                      r={3}
                      fill={colorOf(s.column)}
                    />
                  ))}
              </g>
            ))}
          {(type === 'scatter' || (type === 'bar' && !categoryAxis)) &&
            data.series.map((s) =>
              s.points.slice(0, 5000).map((p) => (
                <circle
                  key={`${s.column}-${p.row}`}
                  className="chart-point"
                  cx={sx(p.x)}
                  cy={sy(p.y)}
                  r={4}
                  fill={colorOf(s.column)}
                  onPointerEnter={() =>
                    setHover({
                      x: sx(p.x),
                      y: sy(p.y),
                      title: rowTitle(p.row),
                      lines: [
                        { label: t('chart.x'), value: xLabel(p.x) },
                        { color: colorOf(s.column), label: s.name, value: value(p.y) },
                      ],
                    })
                  }
                />
              )),
            )}
          {type === 'line' && (
            <>
              {hover && (
                <line
                  className="chart-crosshair"
                  x1={hover.x}
                  x2={hover.x}
                  y1={MARGIN.top}
                  y2={MARGIN.top + h}
                />
              )}
              <rect
                x={MARGIN.left}
                y={MARGIN.top}
                width={w}
                height={h}
                fill="transparent"
                onPointerMove={onLineMove}
              />
            </>
          )}
        </svg>
      )}
      {hover && <Tooltip hover={hover} width={width} />}
    </div>
  );
}

/** Secteurs (anneau), parts séparées par un trait de la couleur du fond. */
function Pie({
  data,
  width,
  height,
  onHover,
}: {
  data: ChartData;
  width: number;
  height: number;
  onHover: (hover: Hover | null) => void;
}) {
  const locale = currentLocale();
  const series = data.series[0];
  const values = series?.points.map((p) => Math.max(0, p.y)) ?? [];
  const total = values.reduce((a, b) => a + b, 0) || 1;
  const r = Math.max(0, Math.min(width * 0.5, height) / 2 - 14);
  const cx = Math.min(width / 2, r + 24);
  const cy = height / 2;
  // Angles de début de chaque part, cumulés à l'avance (rien n'est modifié pendant le rendu).
  const starts = values.map(
    (_, i) => -Math.PI / 2 + (values.slice(0, i).reduce((a, b) => a + b, 0) / total) * Math.PI * 2,
  );
  if (!series) return null;
  return (
    <>
      <svg width={width} height={height}>
        {values.map((v, i) => {
          const start = starts[i];
          const end = start + (v / total) * Math.PI * 2;
          return (
            <path
              key={i}
              className="chart-slice"
              d={arc(cx, cy, r, r * 0.58, start, end)}
              fill={seriesColor(i)}
              onPointerEnter={() =>
                onHover({
                  x: cx + Math.cos((start + end) / 2) * r * 0.8,
                  y: cy + Math.sin((start + end) / 2) * r * 0.8,
                  title: data.categories[i],
                  lines: [
                    {
                      color: seriesColor(i),
                      label: series.name,
                      value: `${v.toLocaleString(locale)} (${((v / total) * 100).toLocaleString(locale, { maximumFractionDigits: 1 })} %)`,
                    },
                  ],
                })
              }
            />
          );
        })}
      </svg>
      {
        <ul className="result-chart-pie-legend" style={{ left: cx + r + 32 }}>
          {data.categories.map((c, i) => (
            <li key={c}>
              <i style={{ background: seriesColor(i) }} aria-hidden />
              <span className="ellipsis">{c}</span>
              <span className="faint mono">
                {((values[i] / total) * 100).toLocaleString(locale, { maximumFractionDigits: 1 })} %
              </span>
            </li>
          ))}
        </ul>
      }
    </>
  );
}

function Tooltip({ hover, width }: { hover: Hover; width: number }) {
  const right = hover.x > width - 220;
  return (
    <div
      className="chart-tooltip"
      style={{
        left: right ? undefined : hover.x + 12,
        right: right ? width - hover.x + 12 : undefined,
        top: Math.max(4, hover.y - 12),
      }}
    >
      {hover.title && <div className="chart-tooltip-title">{hover.title}</div>}
      {hover.lines.map((l) => (
        <div key={l.label} className="chart-tooltip-line">
          {l.color && <i style={{ background: l.color }} aria-hidden />}
          <span>{l.label}</span>
          <strong className="mono">{l.value}</strong>
        </div>
      ))}
    </div>
  );
}

const cellText = (v: CellValue) => (v === null ? 'NULL' : String(v));
const ellipsize = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, Math.max(1, max - 1))}…` : text;

/** Barre aux extrémités arrondies du côté de la valeur (4 px), posée sur la ligne de base. */
function barPath(x: number, y: number, w: number, h: number, up: boolean) {
  const r = Math.min(4, w / 2, Math.abs(h));
  if (h <= 0) return '';
  return up
    ? `M${x} ${y + h}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h}Z`
    : `M${x} ${y}V${y + h - r}Q${x} ${y + h} ${x + r} ${y + h}H${x + w - r}Q${x + w} ${y + h} ${x + w} ${y + h - r}V${y}Z`;
}

/** Part d'anneau entre deux angles. */
function arc(cx: number, cy: number, r: number, inner: number, a0: number, a1: number) {
  if (a1 - a0 >= Math.PI * 2 - 1e-6) a1 = a0 + Math.PI * 2 - 1e-4;
  const p = (radius: number, a: number) =>
    `${cx + Math.cos(a) * radius} ${cy + Math.sin(a) * radius}`;
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M${p(r, a0)}A${r} ${r} 0 ${large} 1 ${p(r, a1)}L${p(inner, a1)}A${inner} ${inner} 0 ${large} 0 ${p(inner, a0)}Z`;
}

// Primitives de graphiques (Recharts). Un seul axe Y par graphique, tracés fins, grille discrète, une infobulle
// listant chaque série, une légende dès qu'il y a deux séries, et une vue tableau pour qu'aucune
// valeur ne soit accessible uniquement au survol.
import { useMemo, useState, type ReactNode } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChartLine, Table2 } from 'lucide-react';
import { dayTime, formatDay, formatDayYear, formatMonth } from '../lib/dates.ts';
import { formatNumber } from '../lib/format.ts';
import type { Period } from '../lib/periods.ts';
import { Empty } from './ui.tsx';

export interface SeriesDef {
  key: string;
  label: string;
  /** Couleur CSS, normalement l'un des tokens --series-N. */
  color: string;
}

export const SERIES_COLORS = [
  'var(--series-1)',
  'var(--series-2)',
  'var(--series-3)',
  'var(--series-4)',
  'var(--series-5)',
  'var(--series-6)',
  'var(--series-7)',
  'var(--series-8)',
];

type Formatter = (value: number) => string;
const defaultFormat: Formatter = (v) => formatNumber(v, 1);
// Animations des graphiques désactivées : les requêtes live redessinent les graphiques à chaque synchro, ce qui relançait
// l'animation à chaque fois et laissait les graphiques à moitié tracés. Les données sont lisibles immédiatement à la place.
const ANIMATE = false;

const AXIS_LINE = { stroke: 'var(--chart-axis)' };
const MARGIN = { top: 8, right: 10, bottom: 0, left: 0 };

// ---------- Carte avec légende + bascule tableau ----------

export interface ChartTable {
  columns: string[];
  rows: Array<Array<string | number>>;
}

export function ChartCard(props: {
  title: string;
  subtitle?: ReactNode;
  series?: SeriesDef[];
  legendShape?: 'line' | 'box';
  table?: ChartTable;
  empty?: boolean;
  emptyText?: string;
  footer?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  const [showTable, setShowTable] = useState(false);
  const hasTable = Boolean(props.table && props.table.rows.length);
  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2 className="card-title">{props.title}</h2>
          {props.subtitle && <p className="card-sub">{props.subtitle}</p>}
        </div>
        <div className="row tight">
          {props.action}
          {hasTable && !props.empty && (
            <button
              type="button"
              className="btn ghost icon sm"
              aria-pressed={showTable}
              aria-label={showTable ? 'Afficher le graphique' : 'Afficher les données en tableau'}
              title={showTable ? 'Graphique' : 'Tableau'}
              onClick={() => setShowTable((v) => !v)}
            >
              {showTable ? <ChartLine size={18} aria-hidden /> : <Table2 size={18} aria-hidden />}
            </button>
          )}
        </div>
      </div>
      {props.empty ? (
        <Empty compact title="Pas encore de données">
          {props.emptyText ?? 'Les graphiques apparaîtront dès les premières saisies sur cette période.'}
        </Empty>
      ) : showTable && props.table ? (
        <div className="table-wrap" style={{ maxHeight: 280, overflowY: 'auto' }}>
          <table className="table">
            <thead>
              <tr>
                {props.table.columns.map((c) => (
                  <th key={c} scope="col">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {props.table.rows.map((row, i) => (
                <tr key={i}>
                  {row.map((cell, j) => (
                    <td key={j}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="stack tight">
          {props.series && props.series.length >= 2 && (
            <div className="chart-legend">
              {props.series.map((s) => (
                <span key={s.key}>
                  <i className={`key ${props.legendShape === 'box' ? 'box' : ''}`} style={{ ['--c' as string]: s.color }} />
                  {s.label}
                </span>
              ))}
            </div>
          )}
          {props.children}
        </div>
      )}
      {props.footer && !props.empty && <div style={{ marginTop: 12 }}>{props.footer}</div>}
    </section>
  );
}

// ---------- Infobulle ----------

interface TooltipEntry {
  dataKey?: string | number;
  value?: number | string | null;
  color?: string;
}

function ChartTooltip(props: {
  active?: boolean;
  payload?: TooltipEntry[];
  label?: string | number;
  series: SeriesDef[];
  format: Formatter;
  unit?: string;
  formatLabel: (label: string | number) => string;
  shape: 'line' | 'box';
}) {
  if (!props.active || !props.payload?.length) return null;
  const rows = props.series
    .map((s) => ({ s, entry: props.payload!.find((p) => p.dataKey === s.key) }))
    .filter((r) => r.entry && r.entry.value != null);
  if (rows.length === 0) return null;
  return (
    <div className="chart-tooltip">
      <div className="tt-title">{props.label != null ? props.formatLabel(props.label) : ''}</div>
      {rows.map(({ s, entry }) => (
        <div key={s.key} className="tt-row">
          <i className={`key ${props.shape === 'box' ? 'box' : ''}`} style={{ ['--c' as string]: s.color }} />
          <strong>
            {props.format(Number(entry!.value))}
            {props.unit ? ` ${props.unit}` : ''}
          </strong>
          {props.series.length > 1 && <span className="tt-name">{s.label}</span>}
        </div>
      ))}
    </div>
  );
}

// ---------- Séries temporelles ----------

export interface TimePoint {
  date: string;
  [key: string]: string | number | null;
}

/** Pas arrondi (1, 2, 2,5 ou 5 × 10^n) donnant environ `count` intervalles sur `span`. */
function niceStep(span: number, count: number): number {
  const raw = span / count;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const residual = raw / magnitude;
  const factor = residual <= 1 ? 1 : residual <= 2 ? 2 : residual <= 2.5 ? 2.5 : residual <= 5 ? 5 : 10;
  return factor * magnitude;
}

/** Graduations rondes régulièrement espacées couvrant les valeurs (et zéro si `fromZero`). */
export function niceTicks(values: number[], fromZero: boolean, count = 4): number[] {
  if (values.length === 0) return [0, 1];
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (fromZero) min = Math.min(0, min);
  if (min === max) {
    const pad = Math.abs(min) * 0.05 || 1;
    if (!fromZero) min -= pad;
    max += pad;
  }
  const step = niceStep(max - min, count);
  const start = Math.floor(min / step) * step;
  const end = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= end + step / 2; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
  return ticks;
}

/** Graphique en ligne ou en aire sur des jours calendaires. Toutes les séries partagent une unité et un axe. */
export function TimeChart(props: {
  data: TimePoint[];
  series: SeriesDef[];
  period?: Period;
  height?: number;
  kind?: 'line' | 'area';
  unit?: string;
  format?: Formatter;
  /** Faire démarrer l'axe Y à zéro (totaux) au lieu de l'ajuster aux données (mesures). */
  fromZero?: boolean;
  /** Référence horizontale, par ex. un objectif. */
  target?: { value: number; label: string };
  ariaLabel: string;
}) {
  const format = props.format ?? defaultFormat;
  const rows = useMemo(() => props.data.map((d) => ({ ...d, t: dayTime(d.date) })), [props.data]);
  const values = useMemo(() => {
    const out: number[] = [];
    for (const row of props.data) for (const s of props.series) if (typeof row[s.key] === 'number') out.push(row[s.key] as number);
    if (props.target) out.push(props.target.value);
    return out;
  }, [props.data, props.series, props.target]);

  const xDomain: [number, number] = props.period
    ? [dayTime(props.period.from), dayTime(props.period.to)]
    : rows.length
      ? [rows[0]!.t, rows[rows.length - 1]!.t]
      : [0, 1];
  const spanDays = (xDomain[1] - xDomain[0]) / 86_400_000;
  const tickFormat = (t: number) => {
    const d = new Date(t);
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return spanDays > 200 ? formatMonth(day) : formatDay(day);
  };
  const yTicks = niceTicks(values, props.fromZero ?? false);
  const showDots = rows.length <= 45;
  const Chart = props.kind === 'area' ? AreaChart : LineChart;

  return (
    <div className="chart" role="img" aria-label={props.ariaLabel} style={{ height: props.height ?? 220 }}>
      <ResponsiveContainer width="100%" height="100%">
        <Chart data={rows} margin={MARGIN}>
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
          <XAxis
            dataKey="t"
            type="number"
            scale="time"
            domain={xDomain}
            tickFormatter={tickFormat}
            tickLine={false}
            axisLine={AXIS_LINE}
            minTickGap={36}
            tickMargin={6}
          />
          <YAxis
            width={44}
            domain={[yTicks[0]!, yTicks[yTicks.length - 1]!]}
            ticks={yTicks}
            tickFormatter={(v: number) => format(v)}
            tickLine={false}
            axisLine={false}
          />
          <Tooltip
            isAnimationActive={false}
            cursor={{ stroke: 'var(--chart-axis)', strokeWidth: 1 }}
            content={
              <ChartTooltip
                series={props.series}
                format={format}
                unit={props.unit}
                shape="line"
                formatLabel={(t) => {
                  const d = new Date(Number(t));
                  return formatDayYear(
                    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
                  );
                }}
              />
            }
          />
          {props.target && (
            <ReferenceLine
              y={props.target.value}
              stroke="var(--text-3)"
              strokeDasharray="4 4"
              label={{ value: props.target.label, position: 'insideTopRight', fill: 'var(--text-3)', fontSize: 11 }}
            />
          )}
          {props.series.map((s) =>
            props.kind === 'area' ? (
              <Area
                key={s.key}
                type="linear"
                dataKey={s.key}
                stroke={s.color}
                strokeWidth={2}
                fill={s.color}
                fillOpacity={0.1}
                connectNulls
                dot={showDots ? { r: 3, fill: s.color, stroke: 'var(--surface-1)', strokeWidth: 1.5 } : false}
                activeDot={{ r: 5, fill: s.color, stroke: 'var(--surface-1)', strokeWidth: 2 }}
                isAnimationActive={ANIMATE}
                animationDuration={400}
              />
            ) : (
              <Line
                key={s.key}
                type="linear"
                dataKey={s.key}
                stroke={s.color}
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                connectNulls
                dot={showDots ? { r: 3, fill: s.color, stroke: 'var(--surface-1)', strokeWidth: 1.5 } : false}
                activeDot={{ r: 5, fill: s.color, stroke: 'var(--surface-1)', strokeWidth: 2 }}
                isAnimationActive={ANIMATE}
                animationDuration={400}
              />
            ),
          )}
        </Chart>
      </ResponsiveContainer>
    </div>
  );
}

// ---------- Barres par intervalles ----------

export interface BarPoint {
  label: string;
  [key: string]: string | number | null;
}

/** Barres verticales sur des catégories ordonnées (semaines, mois…). Empilées s'il y a plusieurs séries. */
export function BarsChart(props: {
  data: BarPoint[];
  series: SeriesDef[];
  height?: number;
  unit?: string;
  format?: Formatter;
  target?: { value: number; label: string };
  ariaLabel: string;
}) {
  const format = props.format ?? ((v: number) => formatNumber(v, 0));
  const stacked = props.series.length > 1;
  return (
    <div className="chart" role="img" aria-label={props.ariaLabel} style={{ height: props.height ?? 200 }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={props.data} margin={MARGIN} barCategoryGap="22%">
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
          <XAxis dataKey="label" tickLine={false} axisLine={AXIS_LINE} minTickGap={12} tickMargin={6} interval="preserveStartEnd" />
          <YAxis width={44} tickCount={5} tickFormatter={(v: number) => format(v)} tickLine={false} axisLine={false} />
          <Tooltip
            isAnimationActive={false}
            cursor={{ fill: 'var(--surface-2)' }}
            content={
              <ChartTooltip series={props.series} format={format} unit={props.unit} shape="box" formatLabel={(l) => String(l)} />
            }
          />
          {props.target && (
            <ReferenceLine
              y={props.target.value}
              stroke="var(--text-3)"
              strokeDasharray="4 4"
              label={{ value: props.target.label, position: 'insideTopRight', fill: 'var(--text-3)', fontSize: 11 }}
            />
          )}
          {props.series.map((s, i) => (
            <Bar
              key={s.key}
              dataKey={s.key}
              stackId={stacked ? 'stack' : undefined}
              fill={s.color}
              maxBarSize={24}
              // Extrémité arrondie uniquement sur le segment du haut ; un espace couleur surface sépare les segments.
              radius={!stacked || i === props.series.length - 1 ? [4, 4, 0, 0] : 0}
              stroke={stacked ? 'var(--surface-1)' : undefined}
              strokeWidth={stacked ? 2 : 0}
              isAnimationActive={ANIMATE}
              animationDuration={400}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

// ---------- Nuage de points (deux mesures des mêmes jours) ----------

export function ScatterPlot(props: {
  points: Array<{ x: number; y: number; date: string }>;
  xLabel: string;
  yLabel: string;
  formatX?: Formatter;
  formatY?: Formatter;
  height?: number;
  ariaLabel: string;
}) {
  const fx = props.formatX ?? defaultFormat;
  const fy = props.formatY ?? ((v: number) => formatNumber(v, 0));
  return (
    <div className="chart" role="img" aria-label={props.ariaLabel} style={{ height: props.height ?? 220 }}>
      <ResponsiveContainer width="100%" height="100%">
        <ScatterChart margin={{ ...MARGIN, bottom: 14 }}>
          <CartesianGrid stroke="var(--chart-grid)" />
          <XAxis
            dataKey="x"
            type="number"
            domain={['dataMin', 'dataMax']}
            tickFormatter={(v: number) => fx(v)}
            tickLine={false}
            axisLine={AXIS_LINE}
            tickMargin={6}
            label={{ value: props.xLabel, position: 'insideBottom', offset: -10, fill: 'var(--text-3)', fontSize: 11 }}
          />
          <YAxis
            dataKey="y"
            type="number"
            width={48}
            tickFormatter={(v: number) => fy(v)}
            tickLine={false}
            axisLine={false}
            domain={['auto', 'auto']}
          />
          <Tooltip
            isAnimationActive={false}
            cursor={{ stroke: 'var(--chart-axis)' }}
            content={({ active, payload }) => {
              const point = active ? (payload?.[0]?.payload as { x: number; y: number; date: string } | undefined) : undefined;
              if (!point) return null;
              return (
                <div className="chart-tooltip">
                  <div className="tt-title">{formatDayYear(point.date)}</div>
                  <div className="tt-row">
                    <strong>{fx(point.x)}</strong>
                    <span className="tt-name">{props.xLabel}</span>
                  </div>
                  <div className="tt-row">
                    <strong>{fy(point.y)}</strong>
                    <span className="tt-name">{props.yLabel}</span>
                  </div>
                </div>
              );
            }}
          />
          <Scatter
            data={props.points}
            fill="var(--series-1)"
            stroke="var(--surface-1)"
            strokeWidth={2}
            isAnimationActive={false}
            shape={(shapeProps: { cx?: number; cy?: number }) => (
              <g>
                {/* Zone de clic transparente de 24px autour du point visible de 10px. */}
                <circle cx={shapeProps.cx} cy={shapeProps.cy} r={12} fill="transparent" />
                <circle cx={shapeProps.cx} cy={shapeProps.cy} r={5} fill="var(--series-1)" stroke="var(--surface-1)" strokeWidth={2} />
              </g>
            )}
          />
        </ScatterChart>
      </ResponsiveContainer>
    </div>
  );
}

// ---------- Sparkline (tuiles de stats) ----------

export function Sparkline({ values, width = 96, height = 28 }: { values: number[]; width?: number; height?: number }) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const step = (width - 6) / (values.length - 1);
  const points = values.map((v, i) => [3 + i * step, 3 + (height - 6) * (1 - (v - min) / span)] as const);
  const last = points[points.length - 1]!;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden>
      <polyline
        points={points.map((p) => p.join(',')).join(' ')}
        fill="none"
        stroke="var(--series-muted)"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx={last[0]} cy={last[1]} r={3} fill="var(--accent)" />
    </svg>
  );
}

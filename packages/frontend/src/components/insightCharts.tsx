import type { FoodCategory } from '@mbft/shared';
import { INTAKE } from './charts';

const FONT = '500 10px Inter, system-ui, sans-serif';
const grid = { stroke: 'rgb(var(--c-slate-200))' };

/** A round axis maximum with four even steps, starting at zero. */
export function niceScale(v: number): { max: number; ticks: number[] } {
  if (!(v > 0)) return { max: 100, ticks: [0, 25, 50, 75, 100] };
  const raw = v / 4;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? raw;
  return { max: step * 4, ticks: [0, 1, 2, 3, 4].map((i) => step * i) };
}

export interface Bar {
  key: string;
  /** Short axis label, or undefined to leave the slot unlabelled. */
  tick?: string;
  status: 'none' | 'complete' | 'partial';
  estimated: boolean;
  kcal: number;
  by: Record<FoodCategory, number>;
}

/**
 * Logged calories as stacked bars: breast milk, solids, formula. A slot with nothing logged is a gap with a dash, never a bar at zero.
 * A bar whose total is only the known part is hatched and marked with "?". Selection is driven from outside, so the same
 * selection can be moved with real buttons for keyboard and screen-reader users.
 */
/** A dashed horizontal reference line with its label: the family's set target, or the period average. */
export interface RefLine {
  value: number;
  label: string;
}
function RefLines({ lines, y, x1, x2 }: { lines: RefLine[]; y: (v: number) => number; x1: number; x2: number }) {
  return (
    <>
      {lines.map((l, i) => (
        <g key={l.label}>
          <line x1={x1} x2={x2} y1={y(l.value)} y2={y(l.value)} strokeWidth="1.5" strokeDasharray={i === 0 ? '5 4' : '2 3'} style={{ stroke: 'rgb(var(--c-slate-500))' }} />
          <text x={i === 0 ? x2 : x1 + 2} y={y(l.value) - 4} textAnchor={i === 0 ? 'end' : 'start'} className="fill-slate-700" style={{ font: '600 10px Inter, system-ui, sans-serif' }}>
            {l.label}
          </text>
        </g>
      ))}
    </>
  );
}

export function StackedKcalChart({ bars, lines = [], selected, onSelect, label, height = 190 }: { bars: Bar[]; lines?: RefLine[]; selected?: string; onSelect: (key: string) => void; label: string; height?: number }) {
  const W = 340;
  const H = height;
  const pad = { l: 34, r: 8, t: 16, b: 22 };
  const { max, ticks } = niceScale(Math.max(0, ...lines.map((l) => l.value), ...bars.map((b) => b.kcal)));
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const slot = iw / Math.max(1, bars.length);
  const bw = Math.max(2, Math.min(28, slot * 0.7));
  const y = (v: number) => pad.t + ih - (v / max) * ih;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={label}>
      <defs>
        <pattern id="kcal-hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="5" strokeWidth="2" style={{ stroke: 'rgb(var(--c-surface-DEFAULT))' }} />
        </pattern>
      </defs>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} strokeWidth="1" style={grid} />
          <text x={pad.l - 6} y={y(t) + 3.5} textAnchor="end" className="fill-slate-600" style={{ font: FONT }}>
            {Math.round(t)}
          </text>
        </g>
      ))}
      {bars.map((b, i) => {
        const cx = pad.l + slot * i + slot / 2;
        const on = b.key === selected;
        let top = y(0);
        return (
          <g key={b.key} onClick={() => onSelect(b.key)} style={{ cursor: 'pointer' }}>
            {/* A full-height hit area, so thin bars and gaps are easy to touch */}
            <rect x={cx - slot / 2} y={pad.t} width={slot} height={ih + pad.b} fill="transparent" />
            {on && <rect x={cx - slot / 2 + 0.5} y={pad.t - 6} width={Math.max(slot - 1, 3)} height={ih + 8} rx="4" style={{ fill: 'rgb(var(--c-slate-200) / 0.7)' }} />}
            {b.status === 'none' ? (
              <line x1={cx - Math.min(bw, 10) / 2} x2={cx + Math.min(bw, 10) / 2} y1={y(0) - 4} y2={y(0) - 4} strokeWidth="2" strokeLinecap="round" style={{ stroke: 'rgb(var(--c-slate-400))' }} />
            ) : (
              <>
                {INTAKE.map((s) => {
                  const v = b.by[s.key];
                  if (!(v > 0)) return null;
                  const h = (v / max) * ih;
                  top -= h;
                  return <rect key={s.key} x={cx - bw / 2} width={bw} y={top} height={Math.max(h, 0.8)} style={{ fill: s.color }} />;
                })}
                {b.kcal <= 0 && <rect x={cx - bw / 2} width={bw} y={y(0) - 2} height={2} style={{ fill: 'rgb(var(--c-slate-500))' }} />}
                {b.status === 'partial' && b.kcal > 0 && <rect x={cx - bw / 2} width={bw} y={y(b.kcal)} height={y(0) - y(b.kcal)} fill="url(#kcal-hatch)" opacity="0.55" />}
                {b.status === 'partial' && bw >= 7 && (
                  <text x={cx} y={Math.min(y(b.kcal), y(0) - 2) - 3} textAnchor="middle" className="fill-slate-700" style={{ font: '700 10px Inter, system-ui, sans-serif' }}>
                    ?
                  </text>
                )}
              </>
            )}
            {b.tick && (
              <text x={cx} y={H - 6} textAnchor="middle" className={on ? 'fill-slate-900' : 'fill-slate-600'} style={{ font: on ? '700 10px Inter, system-ui, sans-serif' : FONT }}>
                {b.tick}
              </text>
            )}
          </g>
        );
      })}
      <RefLines lines={lines} y={y} x1={pad.l} x2={W - pad.r} />
    </svg>
  );
}

/** A ring split by source. The centre and the legend beside it carry the numbers; the ring alone is never the only cue. */
export function Donut({ by, center, sub }: { by: Record<FoodCategory, number>; center: string; sub: string }) {
  const total = by.breast_milk + by.formula + by.solid;
  const R = 42;
  const C = 2 * Math.PI * R;
  let offset = 0;
  return (
    <svg viewBox="0 0 110 110" width="110" height="110" aria-hidden className="shrink-0">
      <circle cx="55" cy="55" r={R} fill="none" strokeWidth="13" style={{ stroke: 'rgb(var(--c-slate-200))' }} />
      {total > 0 &&
        INTAKE.map((s) => {
          const len = (by[s.key] / total) * C;
          if (!(len > 0)) return null;
          const el = <circle key={s.key} cx="55" cy="55" r={R} fill="none" strokeWidth="13" strokeDasharray={`${Math.max(len - 1.5, 0.5)} ${C}`} strokeDashoffset={-offset} transform="rotate(-90 55 55)" style={{ stroke: s.color }} />;
          offset += len;
          return el;
        })}
      <text x="55" y="55" textAnchor="middle" className="fill-slate-900" style={{ font: '700 19px Inter, system-ui, sans-serif' }}>
        {center}
      </text>
      <text x="55" y="69" textAnchor="middle" className="fill-slate-600" style={{ font: '500 9px Inter, system-ui, sans-serif' }}>
        {sub}
      </text>
    </svg>
  );
}

export interface LinePoint {
  key: string;
  /** Position on the time axis, in days. */
  x: number;
  /** Undefined is a gap. */
  value?: number;
}

/**
 * Points over real elapsed days. A line joins two points only when `joined` says they belong together
 * (neighbouring days for feeding trends, consecutive observations for growth). Nothing is drawn where there is no value.
 */
export function LineTrend({
  points,
  joined,
  color,
  zero,
  lines = [],
  selected,
  onSelect,
  label,
  ticks: tickLabels,
  format = (v) => String(Math.round(v)),
  height = 170,
}: {
  points: LinePoint[];
  joined: (a: LinePoint, b: LinePoint) => boolean;
  color: string;
  /** Start the value axis at zero (amounts) or fit it to the data (weights). */
  zero: boolean;
  lines?: RefLine[];
  selected?: string;
  onSelect: (key: string) => void;
  label: string;
  ticks: [string, string];
  format?: (v: number) => string;
  height?: number;
}) {
  const W = 340;
  const pad = { l: 38, r: 12, t: 12, b: 22 };
  const iw = W - pad.l - pad.r;
  const ih = height - pad.t - pad.b;
  const have = points.filter((p) => p.value !== undefined) as Array<LinePoint & { value: number }>;
  const minX = Math.min(...points.map((p) => p.x));
  const maxX = Math.max(...points.map((p) => p.x));
  let lo = 0;
  let hi = 1;
  let ticks: number[] = [];
  if (zero) {
    const s = niceScale(Math.max(0, ...lines.map((l) => l.value), ...have.map((p) => p.value)));
    hi = s.max;
    ticks = s.ticks;
  } else if (have.length) {
    const a = Math.min(...have.map((p) => p.value));
    const b = Math.max(...have.map((p) => p.value));
    const span = Math.max(b - a, Math.abs(b) * 0.02, 0.2);
    lo = a - span * 0.2;
    hi = b + span * 0.2;
    ticks = [0, 1, 2, 3].map((i) => lo + ((hi - lo) * (i + 0.5)) / 4);
  }
  const x = (v: number) => (maxX === minX ? pad.l + iw / 2 : pad.l + ((v - minX) / (maxX - minX)) * iw);
  const y = (v: number) => pad.t + ih - ((v - lo) / (hi - lo)) * ih;
  const segments: Array<[LinePoint & { value: number }, LinePoint & { value: number }]> = [];
  for (let i = 1; i < have.length; i++) if (joined(have[i - 1], have[i])) segments.push([have[i - 1], have[i]]);
  const hit = Math.max(8, Math.min(22, iw / Math.max(1, points.length) / 2));
  return (
    <svg viewBox={`0 0 ${W} ${height}`} className="w-full" role="img" aria-label={label}>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} strokeWidth="1" style={grid} />
          <text x={pad.l - 6} y={y(t) + 3.5} textAnchor="end" className="fill-slate-600" style={{ font: FONT }}>
            {format(t)}
          </text>
        </g>
      ))}
      {zero && <RefLines lines={lines} y={y} x1={pad.l} x2={W - pad.r} />}
      {selected !== undefined && points.some((p) => p.key === selected && p.value === undefined) && (
        <line x1={x(points.find((p) => p.key === selected)!.x)} x2={x(points.find((p) => p.key === selected)!.x)} y1={pad.t} y2={pad.t + ih} strokeWidth="1.5" strokeDasharray="2 3" style={{ stroke: 'rgb(var(--c-slate-400))' }} />
      )}
      {segments.map(([a, b]) => (
        <line key={a.key + b.key} x1={x(a.x)} y1={y(a.value)} x2={x(b.x)} y2={y(b.value)} strokeWidth="2.25" strokeLinecap="round" style={{ stroke: color }} />
      ))}
      {have.map((p) => (
        <g key={p.key} onClick={() => onSelect(p.key)} style={{ cursor: 'pointer' }}>
          <circle cx={x(p.x)} cy={y(p.value)} r={hit} fill="transparent" />
          {p.key === selected && <circle cx={x(p.x)} cy={y(p.value)} r="8" style={{ fill: color, opacity: 0.25 }} />}
          <circle cx={x(p.x)} cy={y(p.value)} r={p.key === selected ? 5 : 3.5} strokeWidth="2" style={{ fill: color, stroke: 'rgb(var(--c-surface-DEFAULT))' }} />
        </g>
      ))}
      <text x={pad.l} y={height - 6} textAnchor="start" className="fill-slate-600" style={{ font: FONT }}>
        {tickLabels[0]}
      </text>
      {maxX !== minX && (
        <text x={W - pad.r} y={height - 6} textAnchor="end" className="fill-slate-600" style={{ font: FONT }}>
          {tickLabels[1]}
        </text>
      )}
    </svg>
  );
}

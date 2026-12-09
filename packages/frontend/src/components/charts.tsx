import type { RangeDay } from '@mbft/shared';
import { formatDate } from '@/lib/dates';

const INTAKE = [
  { key: 'breast_milk', label: 'Breast milk', color: 'rgb(var(--c-milk))', cls: 'bg-milk' },
  { key: 'solid', label: 'Solids', color: 'rgb(var(--c-solid))', cls: 'bg-solid' },
  { key: 'formula', label: 'Formula', color: 'rgb(var(--c-formula))', cls: 'bg-formula' },
] as const;
export { INTAKE };

/** One bar split by source. Each part is also listed as text beside it, so colour is never the only cue. */
export function StackedBar({ by, className }: { by: Record<'breast_milk' | 'formula' | 'solid', number>; className?: string }) {
  const total = by.breast_milk + by.formula + by.solid;
  if (!(total > 0)) return <div aria-hidden className={`h-2 rounded-full bg-slate-100 ${className ?? ''}`} />;
  return (
    <div aria-hidden className={`flex h-2 gap-0.5 overflow-hidden rounded-full ${className ?? ''}`}>
      {INTAKE.filter((s) => by[s.key] > 0).map((s) => (
        <span key={s.key} className={`${s.cls} h-full rounded-full`} style={{ width: `${(by[s.key] / total) * 100}%`, minWidth: 6 }} />
      ))}
    </div>
  );
}

const niceMax = (v: number) => {
  if (v <= 0) return 100;
  const step = v <= 250 ? 50 : v <= 600 ? 100 : 250;
  return Math.ceil(v / step) * step;
};

/**
 * Logged calories per day. A day with nothing logged is drawn as a gap with a small dash, not a bar at zero.
 * A day with unknown items is hatched and marked, because its bar is only the known part.
 */
export function DailyKcalChart({ days, target, onPick }: { days: RangeDay[]; target?: number; onPick?: (date: string) => void }) {
  const W = 340;
  const H = 170;
  const pad = { l: 34, r: 8, t: 12, b: 22 };
  const max = niceMax(Math.max(target ?? 0, ...days.map((d) => d.kcal)));
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const slot = iw / days.length;
  const bw = Math.max(2, Math.min(26, slot * 0.68));
  const y = (v: number) => pad.t + ih - (v / max) * ih;
  const ticks = [0, max / 2, max];
  const labelEvery = days.length <= 7 ? 1 : days.length <= 31 ? 5 : 15;
  const logged = days.filter((d) => d.status !== 'none').length;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Logged calories per day for ${days.length} days. ${logged} days have logs. The table below has the numbers.`}>
      <defs>
        <pattern id="hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="5" height="5" style={{ fill: 'rgb(var(--c-milk) / 0.35)' }} />
          <line x1="0" y1="0" x2="0" y2="5" strokeWidth="2.4" style={{ stroke: 'rgb(var(--c-milk))' }} />
        </pattern>
      </defs>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} strokeWidth="1" style={{ stroke: 'rgb(var(--c-slate-200))' }} />
          <text x={pad.l - 6} y={y(t) + 3.5} textAnchor="end" className="fill-slate-600" style={{ font: '500 10px Inter, system-ui, sans-serif' }}>
            {Math.round(t)}
          </text>
        </g>
      ))}
      {days.map((d, i) => {
        const cx = pad.l + slot * i + slot / 2;
        const showLabel = i % labelEvery === 0 || i === days.length - 1;
        return (
          <g key={d.date} onClick={onPick ? () => onPick(d.date) : undefined} style={onPick ? { cursor: 'pointer' } : undefined}>
            <title>{`${formatDate(d.date, { month: 'short', day: 'numeric' })}: ${d.status === 'none' ? 'nothing logged' : `${Math.round(d.kcal)} kcal${d.status === 'partial' ? ' known, incomplete' : ''}`}`}</title>
            {d.status === 'none' ? (
              <line x1={cx - bw / 3} x2={cx + bw / 3} y1={y(0) - 4} y2={y(0) - 4} strokeWidth="2" strokeLinecap="round" style={{ stroke: 'rgb(var(--c-slate-400))' }} />
            ) : (
              <rect
                x={cx - bw / 2}
                width={bw}
                y={Math.min(y(d.kcal), y(0) - 2)}
                height={Math.max(y(0) - y(d.kcal), 2)}
                rx={Math.min(4, bw / 2)}
                fill={d.status === 'partial' ? 'url(#hatch)' : undefined}
                style={d.status === 'partial' ? undefined : { fill: 'rgb(var(--c-milk))' }}
              />
            )}
            {showLabel && (
              <text x={cx} y={H - 6} textAnchor="middle" className="fill-slate-600" style={{ font: '500 10px Inter, system-ui, sans-serif' }}>
                {Number(d.date.slice(8))}
              </text>
            )}
          </g>
        );
      })}
      {target !== undefined && target > 0 && (
        <g>
          <line x1={pad.l} x2={W - pad.r} y1={y(target)} y2={y(target)} strokeWidth="1.5" strokeDasharray="5 4" style={{ stroke: 'rgb(var(--c-formula))' }} />
          <text x={W - pad.r} y={y(target) - 4} textAnchor="end" style={{ font: '600 10px Inter, system-ui, sans-serif', fill: 'rgb(var(--c-formula))' }}>
            {Math.round(target)} target
          </text>
        </g>
      )}
    </svg>
  );
}

/** Weights over time as dots joined by a line. One weight is drawn as one dot: no line, no direction. */
export function WeightChart({ points, height = 150 }: { points: Array<{ date: string; kg: number }>; height?: number }) {
  const W = 340;
  const pad = { l: 38, r: 12, t: 12, b: 22 };
  const iw = W - pad.l - pad.r;
  const ih = height - pad.t - pad.b;
  const day = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10))) / 864e5;
  const xs = points.map((p) => day(p.date));
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const kgs = points.map((p) => p.kg);
  const lo = Math.min(...kgs);
  const hi = Math.max(...kgs);
  const span = Math.max(hi - lo, 0.2);
  const minY = lo - span * 0.25;
  const maxY = hi + span * 0.25;
  const x = (d: string) => (maxX === minX ? pad.l + iw / 2 : pad.l + ((day(d) - minX) / (maxX - minX)) * iw);
  const y = (kg: number) => pad.t + ih - ((kg - minY) / (maxY - minY)) * ih;
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.date).toFixed(1)},${y(p.kg).toFixed(1)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${height}`} className="w-full" role="img" aria-label={points.length === 1 ? `One weight recorded: ${points[0].kg} kg` : `${points.length} weights from ${points[0].kg} kg to ${points[points.length - 1].kg} kg. The list below has each one.`}>
      {[minY + (maxY - minY) * 0.15, (minY + maxY) / 2, maxY - (maxY - minY) * 0.15].map((t) => (
        <g key={t}>
          <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} strokeWidth="1" style={{ stroke: 'rgb(var(--c-slate-200))' }} />
          <text x={pad.l - 6} y={y(t) + 3.5} textAnchor="end" className="fill-slate-600" style={{ font: '500 10px Inter, system-ui, sans-serif' }}>
            {t.toFixed(2)}
          </text>
        </g>
      ))}
      {points.length > 1 && <path d={path} fill="none" strokeWidth="2.25" strokeLinejoin="round" strokeLinecap="round" style={{ stroke: 'rgb(var(--c-milk))' }} />}
      {points.map((p) => (
        <circle key={p.date + p.kg} cx={x(p.date)} cy={y(p.kg)} r="4" strokeWidth="2" style={{ fill: 'rgb(var(--c-milk))', stroke: 'rgb(var(--c-surface-DEFAULT))' }}>
          <title>{`${formatDate(p.date)}: ${p.kg} kg`}</title>
        </circle>
      ))}
      {[points[0], ...(points.length > 1 ? [points[points.length - 1]] : [])].map((p, i) => (
        <text key={i} x={x(p.date)} y={height - 6} textAnchor={points.length === 1 ? 'middle' : i === 0 ? 'start' : 'end'} className="fill-slate-600" style={{ font: '500 10px Inter, system-ui, sans-serif' }}>
          {formatDate(p.date, { month: 'short', day: 'numeric' })}
        </text>
      ))}
    </svg>
  );
}

/** Tiny line for the Today card. Rendered only with two or more weights. */
export function Sparkline({ values }: { values: number[] }) {
  const W = 120;
  const H = 40;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo || 1;
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * (W - 6) + 3).toFixed(1)},${(H - 5 - ((v - lo) / span) * (H - 10)).toFixed(1)}`);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden className="shrink-0">
      <polyline points={pts.join(' ')} fill="none" strokeWidth="2.25" strokeLinejoin="round" strokeLinecap="round" style={{ stroke: 'rgb(var(--c-milk))' }} />
    </svg>
  );
}

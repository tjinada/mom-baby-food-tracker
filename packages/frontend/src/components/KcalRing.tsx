/** Progress ring. With no target it is a plain ring around the logged total; with nothing logged it stays empty. */
export function KcalRing({ value, target, size = 112, empty }: { value: number; target?: number; size?: number; empty?: boolean }) {
  const r = 50;
  const c = 2 * Math.PI * r;
  const pct = empty ? 0 : target && target > 0 ? Math.min(value / target, 1) : value > 0 ? 1 : 0;
  const label = empty ? 'No intake logged' : target ? `${Math.round(value)} of ${Math.round(target)} calories logged` : `${Math.round(value)} calories logged`;
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" role="img" aria-label={label} className="shrink-0">
      <circle cx="60" cy="60" r={r} fill="none" strokeWidth="11" style={{ stroke: 'rgb(var(--ring-track))' }} />
      {pct > 0 && (
        <circle
          cx="60"
          cy="60"
          r={r}
          fill="none"
          strokeWidth="11"
          strokeLinecap="round"
          strokeDasharray={`${c * pct} ${c}`}
          transform="rotate(-90 60 60)"
          style={{ stroke: target && value >= target ? 'rgb(var(--c-ok))' : 'rgb(var(--c-milk))', transition: 'stroke-dasharray 400ms ease' }}
        />
      )}
      <text x="60" y={empty ? 66 : 62} textAnchor="middle" className="fill-slate-900" style={{ font: '700 30px Inter, system-ui, sans-serif', fontVariantNumeric: 'tabular-nums' }}>
        {empty ? '–' : Math.round(value)}
      </text>
      {!empty && (
        <text x="60" y="80" textAnchor="middle" className="fill-slate-600" style={{ font: '500 11.5px Inter, system-ui, sans-serif' }}>
          {target ? `of ${Math.round(target)} kcal` : 'kcal logged'}
        </text>
      )}
    </svg>
  );
}

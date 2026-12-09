export function KcalRing({ value, target, size = 116 }: { value: number; target: number; size?: number }) {
  const r = size / 2 - 10;
  const c = 2 * Math.PI * r;
  const pct = target > 0 ? Math.min(value / target, 1) : 0;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${Math.round(value)} of ${target} calories`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#e0f2fe" strokeWidth="12" />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={value >= target ? '#16a34a' : '#0284c7'}
        strokeWidth="12"
        strokeLinecap="round"
        strokeDasharray={`${pct * c} ${c}`}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
      <text x="50%" y={size / 2 - 2} textAnchor="middle" fontSize="24" fontWeight="700" fill="#0f172a">
        {Math.round(value)}
      </text>
      <text x="50%" y={size / 2 + 16} textAnchor="middle" fontSize="12" fill="#475569">
        of {target} kcal
      </text>
    </svg>
  );
}

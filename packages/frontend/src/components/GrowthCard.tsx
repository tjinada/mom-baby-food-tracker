import { Link } from 'react-router-dom';
import { ChevronRight, Scale } from 'lucide-react';
import type { Growth } from '@mbft/shared';
import { useGrowth } from '@/api/hooks';

const fmtDate = (d: string) => new Date(d.slice(0, 10) + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

function daysAgo(d: string) {
  const n = Math.round((Date.now() - new Date(d.slice(0, 10) + 'T12:00:00').getTime()) / 86400000);
  return n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`;
}

/** Latest value of a field and the one before it. */
function lastTwo(list: Growth[], key: 'weightKg' | 'lengthCm') {
  const withVal = list.filter((g) => g[key] !== undefined && g[key] !== null);
  return { cur: withVal[withVal.length - 1], prev: withVal[withVal.length - 2] };
}

function Delta({ cur, prev, unit, digits }: { cur?: number; prev?: number; unit: string; digits: number }) {
  if (cur === undefined || prev === undefined) return null;
  const d = cur - prev;
  const txt = `${d > 0 ? '+' : d < 0 ? '−' : '±'}${Math.abs(d).toFixed(digits)} ${unit}`;
  return <span className={d > 0 ? 'text-emerald-600 dark:text-emerald-400' : d < 0 ? 'text-red-700' : 'text-slate-500'}>{txt}</span>;
}

export function GrowthCard() {
  const { data: growth } = useGrowth();
  if (!growth) return null;
  const sorted = [...growth].sort((a, b) => a.date.localeCompare(b.date));
  const w = lastTwo(sorted, 'weightKg');
  const l = lastTwo(sorted, 'lengthCm');
  const latest = sorted[sorted.length - 1];

  return (
    <Link to="/settings#weigh-ins" className="card flex items-center gap-3 p-4 hover:bg-slate-50">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary-100 text-primary-700">
        <Scale className="h-5 w-5" />
      </span>
      {latest ? (
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-xs text-slate-600">
            Last weigh-in · {fmtDate(latest.date)} ({daysAgo(latest.date)})
          </span>
          <span className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5 text-[15px] font-semibold">
            {w.cur && (
              <span>
                {w.cur.weightKg!.toFixed(2)} kg{' '}
                <span className="text-xs font-medium"><Delta cur={w.cur.weightKg} prev={w.prev?.weightKg} unit="kg" digits={2} /></span>
              </span>
            )}
            {l.cur && (
              <span>
                {l.cur.lengthCm!.toFixed(1)} cm{' '}
                <span className="text-xs font-medium"><Delta cur={l.cur.lengthCm} prev={l.prev?.lengthCm} unit="cm" digits={1} /></span>
              </span>
            )}
          </span>
        </span>
      ) : (
        <span className="flex-1 text-sm text-slate-600">No weigh-ins yet. Tap to add one.</span>
      )}
      <ChevronRight className="h-5 w-5 shrink-0 text-slate-400" />
    </Link>
  );
}

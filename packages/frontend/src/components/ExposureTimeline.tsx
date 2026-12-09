import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { classifyExposures, elapsedText, entryFeedKind, type Allergen, type Entry } from '@mbft/shared';
import { useLookback } from '@/api/hooks';
import { formatTime } from '@/lib/dates';
import { qtyText } from '@/lib/format';
import { AllergenChips, Badge, Skeleton } from './ui';
import { KIND, KindIcon } from './feed';

const dayTime = (d: Date) => d.toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });

function entryTitle(e: Entry): string {
  if (e.kind === 'nursing') return 'Nursing';
  if (e.label) return e.label;
  const names = e.items.map((i) => i.foodName.split(',')[0]);
  return names.length > 3 ? `${names.slice(0, 3).join(', ')} +${names.length - 3} more` : names.join(', ');
}

/**
 * Foods and feeds logged before a reaction, in time order. Shows the look-back window in clock times,
 * and what falls in the excluded recent part, with a way to include it for this view. The saved window
 * in Settings is never changed from here. This lists what was recorded: it does not say what caused anything.
 */
export function ExposureTimeline({ at, compact }: { at: string; compact?: boolean }) {
  const { data, isLoading, isError } = useLookback(at);
  const [includeRecent, setIncludeRecent] = useState(false);
  const onset = new Date(at);

  const all = useMemo(() => (data ? classifyExposures(data.entries, at, data.window) : []), [data, at]);
  const recent = all.filter((x) => x.tooRecent);
  const shown = includeRecent ? all : all.filter((x) => x.inWindow);
  const tags = [...new Set(shown.flatMap((x) => x.entry.allergens))] as Allergen[];

  if (isLoading) return <Skeleton className="h-36" />;
  if (isError || !data)
    return <p className="card p-4 text-sm text-slate-700">The food history could not be loaded. Your reaction can still be saved; open it again later to see what was logged before it.</p>;

  const w = data.window;
  const from = new Date(onset.getTime() - w.max * 36e5);
  const to = new Date(onset.getTime() - (includeRecent ? 0 : w.min) * 36e5);

  return (
    <section className="card flex flex-col gap-3 p-4" aria-label="Foods logged before this reaction">
      <div>
        <h2 className="section-title">Foods logged before this reaction</h2>
        <p className="hint mt-0.5">
          Showing {includeRecent ? 0 : w.min} to {w.max} hours before: <span className="num">{dayTime(from)}</span> to <span className="num">{dayTime(to)}</span>.
        </p>
      </div>

      {w.min > 0 && (
        <div className="flex flex-col gap-2 rounded-xl bg-elevated p-3">
          <p className="text-sm">
            {includeRecent ? (
              <span className="font-semibold">The last {w.min} hours are included for this view.</span>
            ) : (
              <>
                <span className="font-semibold">The last {w.min} hours before the reaction are left out</span>
                <span className="text-slate-700">
                  {recent.length ? `, which hides ${recent.length} logged item${recent.length === 1 ? '' : 's'}.` : '. Nothing was logged in that time.'}
                </span>
              </>
            )}
          </p>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            <button type="button" className="min-h-[44px] text-sm font-semibold text-primary-700" aria-pressed={includeRecent} onClick={() => setIncludeRecent(!includeRecent)}>
              {includeRecent ? `Leave out the last ${w.min} hours again` : `Include the last ${w.min} hours`}
            </button>
            <Link to="/settings#look-back" className="flex min-h-[44px] items-center text-sm font-semibold text-primary-700">
              Change the window
            </Link>
          </div>
        </div>
      )}

      {shown.length === 0 ? (
        <p className="text-sm text-slate-700">
          Nothing was logged between those times.{' '}
          {recent.length > 0 && !includeRecent ? 'There are items in the excluded recent hours above.' : 'If a meal is missing, add it with its real time and it will appear here.'}
        </p>
      ) : (
        <ol className="flex flex-col">
          {shown.slice(0, compact ? 6 : 200).map((x, i, arr) => {
            const kind = entryFeedKind(x.entry);
            return (
              <li key={x.entry._id} className="relative flex gap-3 pb-3 last:pb-0">
                {i < arr.length - 1 && <span aria-hidden className="absolute left-4 top-9 h-[calc(100%-2.25rem)] w-px bg-slate-200" />}
                <KindIcon kind={kind} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-semibold leading-snug">
                    <span className="num">{formatTime(x.entry.time)}</span> · {entryTitle(x.entry)}
                  </p>
                  <p className="break-words text-[13px] text-slate-600">
                    {x.entry.who === 'mom' ? "Mom's food" : `Baby · ${KIND[kind].label.toLowerCase()}`}
                    {x.entry.kind === 'meal' && x.entry.items.length > 1 && ` · ${x.entry.items.map((it) => it.foodName).join(', ')}`}
                    {x.entry.kind === 'meal' && x.entry.items.length === 1 && ` · ${qtyText(x.entry.items[0].qty, x.entry.items[0].unit)}`}
                  </p>
                  <p className={`num text-[13px] font-medium ${KIND[kind].text}`}>
                    {elapsedText(x.hoursBefore)}
                    {x.tooRecent && ' · outside the saved window'}
                  </p>
                  <AllergenChips allergens={x.entry.allergens} className="mt-1" />
                </div>
                {x.tooRecent && <Badge>Recent</Badge>}
              </li>
            );
          })}
        </ol>
      )}

      {tags.length > 0 && (
        <div className="flex flex-col gap-1.5 border-t border-slate-200 pt-3">
          <span className="eyebrow">Allergens recorded in these foods</span>
          <AllergenChips allergens={tags} />
        </div>
      )}
      <p className="hint">Timing alone does not establish a cause. Review suspected reactions with your clinician.</p>
    </section>
  );
}

import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, SlidersHorizontal } from 'lucide-react';
import { REACTION_LABELS, REACTION_TYPES, SEVERITY_LABELS, type Reaction, type ReactionType } from '@mbft/shared';
import { useReactions, type RangeChoice } from '@/api/hooks';
import { dayRange, formatDate, formatTime, localDate } from '@/lib/dates';
import { ExposureTimeline } from '@/components/ExposureTimeline';
import { KindIcon } from '@/components/feed';
import { Disclosure, EmptyState, Field, Sheet, Skeleton } from '@/components/ui';
import { RangeControl, choiceDates, plural, spanText } from './shared';

const label = (r: Reaction) => r.types.map((t) => (t === 'other' && r.otherText ? r.otherText : REACTION_LABELS[t])).join(', ');

export function Reactions({ choice, onChoice }: { choice: RangeChoice; onChoice: (c: RangeChoice) => void }) {
  const navigate = useNavigate();
  const dates = choiceDates(choice);
  // All time starts well before any record this app could hold
  const range = useMemo(() => ({ from: dayRange(dates.from ?? '2000-01-01').from, to: dayRange(dates.to).to }), [dates.from, dates.to]);
  const { data, isLoading, isError, refetch, isFetching } = useReactions(range.from, range.to);
  const [symptom, setSymptom] = useState<ReactionType | 'all'>('all');
  const [minSeverity, setMinSeverity] = useState(1);
  const [sheet, setSheet] = useState(false);
  const [draft, setDraft] = useState<{ symptom: ReactionType | 'all'; minSeverity: number }>({ symptom: 'all', minSeverity: 1 });
  const [open, setOpen] = useState<string>();

  const active = (symptom !== 'all' ? 1 : 0) + (minSeverity > 1 ? 1 : 0);
  const reset = () => {
    setSymptom('all');
    setMinSeverity(1);
  };
  const all = useMemo(() => [...(data ?? [])].sort((a, b) => a.time.localeCompare(b.time)), [data]);
  const shown = all.filter((r) => (symptom === 'all' || r.types.includes(symptom)) && r.severity >= minSeverity);
  const symptomCounts = useMemo(() => {
    const m = new Map<ReactionType, number>();
    for (const r of shown) for (const t of r.types) m.set(t, (m.get(t) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [shown]);
  const severityCounts = [1, 2, 3, 4, 5].map((n) => ({ n, count: shown.filter((r) => r.severity === n).length })).filter((x) => x.count > 0);
  const filterText = [symptom !== 'all' ? REACTION_LABELS[symptom] : '', minSeverity > 1 ? (minSeverity === 5 ? 'severity 5 only' : `severity ${minSeverity} and above`) : ''].filter(Boolean).join(', ');
  const span = dates.from ? spanText(dates.from, dates.to) : `All time, up to ${formatDate(dates.to, { month: 'short', day: 'numeric' })}`;

  return (
    <>
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <p className="num text-[15px] font-semibold">{span}</p>
          <p className="text-[13px] text-slate-600">{active ? `Filtered: ${filterText}` : 'All recorded reactions, today included'}</p>
        </div>
        <RangeControl choice={choice} onChange={onChoice} />
        <button
          type="button"
          aria-label={active ? `Filter reactions. ${plural(active, 'filter')} on: ${filterText}` : 'Filter reactions. No filters on'}
          className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface text-slate-700 ring-1 ring-slate-300 hover:bg-slate-100"
          onClick={() => {
            setDraft({ symptom, minSeverity });
            setSheet(true);
          }}
        >
          <SlidersHorizontal className="h-5 w-5" aria-hidden />
          {active > 0 && (
            <span aria-hidden className="num absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary-600 px-1 text-[11px] font-bold text-white">
              {active}
            </span>
          )}
        </button>
      </div>

      {isLoading ? (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-20 rounded-2xl" />
          <Skeleton className="h-20 rounded-2xl" />
        </div>
      ) : isError || !data ? (
        <EmptyState title="Reactions could not be loaded" actions={<button type="button" className="btn-secondary" disabled={isFetching} onClick={() => refetch()}>Try again</button>}>
          This is a loading problem, not an empty record. Your period and filters are kept.
        </EmptyState>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            <div className="card min-w-0 p-3.5">
              <p className="eyebrow">{active ? 'Matching events' : 'Recorded events'}</p>
              <p className="num text-2xl font-bold leading-tight text-rx">{shown.length}</p>
              <p className="text-[13px] leading-snug text-slate-600">{active ? `of ${all.length} recorded` : 'Recorded events only'}</p>
            </div>
            <div className="card min-w-0 p-3.5">
              <p className="eyebrow">Symptoms</p>
              <p className="num text-2xl font-bold leading-tight">{symptomCounts.length ? plural(symptomCounts.length, 'type') : 'None'}</p>
              <p className="text-[13px] leading-snug text-slate-600">Logged only</p>
            </div>
          </div>

          {shown.length > 0 && (
            <Disclosure summary="Symptom and severity counts" className="card px-4 py-1">
              <div className="flex flex-col gap-3 pb-3 text-[13px]">
                <ul className="num flex flex-col gap-1">
                  {symptomCounts.map(([t, n]) => (
                    <li key={t} className="flex justify-between gap-3">
                      <span>{REACTION_LABELS[t]}</span>
                      <span className="font-semibold">{plural(n, 'event')}</span>
                    </li>
                  ))}
                </ul>
                <ul className="num flex flex-col gap-1 border-t border-slate-200 pt-2">
                  {severityCounts.map((s) => (
                    <li key={s.n} className="flex justify-between gap-3">
                      <span>
                        Severity {s.n}, {SEVERITY_LABELS[s.n].toLowerCase()}
                      </span>
                      <span className="font-semibold">{plural(s.count, 'event')}</span>
                    </li>
                  ))}
                </ul>
                <p className="text-slate-600">An event with several symptoms is counted once under each, so symptom counts can add up to more than the {plural(shown.length, 'event')}. Severity is as recorded by the person logging.</p>
              </div>
            </Disclosure>
          )}

          <h2 className="section-title -mb-2">Reaction history</h2>
          {all.length === 0 ? (
            <EmptyState icon={<AlertTriangle className="h-5 w-5" aria-hidden />} title="No reactions logged">
              Nothing was recorded for {span}. That means none were logged, not that no symptoms occurred. Recorded reactions and the foods logged before them will appear here.
            </EmptyState>
          ) : shown.length === 0 ? (
            <EmptyState title="No reactions match these filters" actions={<button type="button" className="btn-secondary" onClick={reset}>Reset filters</button>}>
              {plural(all.length, 'recorded reaction')} in this period {all.length === 1 ? 'is' : 'are'} hidden by the filters ({filterText}).
            </EmptyState>
          ) : (
            <>
              {active > 0 && (
                <p className="flex flex-wrap items-center gap-x-2 text-[13px] text-slate-600">
                  Showing {shown.length} of {all.length}.
                  <button type="button" className="min-h-[44px] font-semibold text-primary-700" onClick={reset}>
                    Reset filters
                  </button>
                </p>
              )}
              <ul className="flex flex-col gap-2" data-reaction-list>
                {shown.map((r) => (
                  <li key={r._id} className="card p-3">
                    <div className="flex items-start gap-3">
                      <KindIcon kind="reaction" />
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-[15px] font-semibold leading-snug">
                          {label(r)} · {SEVERITY_LABELS[r.severity]}
                        </p>
                        <p className="num text-[13px] text-slate-600">
                          {formatDate(localDate(new Date(r.time)), { weekday: 'short', month: 'short', day: 'numeric' })} · {formatTime(r.time)} · severity {r.severity} of 5{(r.episodes?.length ?? 0) > 1 ? ` · ${r.episodes!.length} episodes` : ''}
                        </p>
                        {r.notes && <p className="break-words text-[13px] text-slate-700">{r.notes}</p>}
                      </div>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-x-4">
                      <button type="button" aria-expanded={open === r._id} className="min-h-[44px] text-sm font-semibold text-primary-700" onClick={() => setOpen(open === r._id ? undefined : r._id)}>
                        {open === r._id ? 'Hide what was logged before' : 'View what was logged before'}
                      </button>
                      <button type="button" className="min-h-[44px] min-w-[44px] text-sm font-semibold text-primary-700" onClick={() => navigate(`/log/reaction?id=${r._id}`)} aria-label={`Open details of the reaction on ${formatDate(localDate(new Date(r.time)), { month: 'short', day: 'numeric' })}`}>
                        Details
                      </button>
                    </div>
                    {open === r._id && (
                      <div className="mt-1 flex flex-col gap-2">
                        <ExposureTimeline at={r.time} linkDays />
                        <p className="text-[13px] text-slate-600">Timing does not establish a cause. Only logged foods and feeds are listed, so something missing here is not proof it was not eaten.</p>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
              <p className="hint">Oldest first, as recorded. This is a record of what was logged. It does not show what caused a reaction.</p>
            </>
          )}
        </>
      )}

      <Sheet open={sheet} onClose={() => setSheet(false)} title="Filter reactions" subtitle={span}>
        <div className="flex flex-col gap-4">
          <Field label="Symptom">
            <select className="input px-3" value={draft.symptom} onChange={(e) => setDraft({ ...draft, symptom: e.target.value as ReactionType | 'all' })}>
              <option value="all">All symptoms</option>
              {REACTION_TYPES.map((t) => (
                <option key={t} value={t}>
                  {REACTION_LABELS[t]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Severity">
            <select className="input px-3" value={draft.minSeverity} onChange={(e) => setDraft({ ...draft, minSeverity: Number(e.target.value) })}>
              <option value={1}>Any severity</option>
              {[2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n === 5 ? '5 only' : `${n} and above`} ({SEVERITY_LABELS[n]})
                </option>
              ))}
            </select>
          </Field>
          <div className="flex items-center gap-3">
            <button
              type="button"
              className="min-h-[44px] px-2 text-sm font-semibold text-primary-700"
              onClick={() => {
                reset();
                setSheet(false);
              }}
            >
              Reset
            </button>
            <button
              type="button"
              className="btn-primary flex-1"
              onClick={() => {
                setSymptom(draft.symptom);
                setMinSeverity(draft.minSeverity);
                setSheet(false);
              }}
            >
              Apply filters
            </button>
          </div>
        </div>
      </Sheet>
    </>
  );
}

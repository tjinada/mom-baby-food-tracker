import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, Bookmark, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, Copy, HelpCircle, ListFilter, Pencil, Plus, Scale, Soup, StickyNote, Trash2, Utensils, X } from 'lucide-react';
import {
  ALLERGEN_LABELS,
  REACTION_LABELS,
  SEVERITY_LABELS,
  ageText,
  entryFeedKind,
  itemCategory,
  entryStatus,
  entryUnknownCount,
  summarizeDay,
  type DayTotals,
  type Entry,
  type Reaction,
} from '@mbft/shared';
import { useDay, useGrowth, useSettings, useWrite } from '@/api/hooks';
import { addDays, dayRange, formatDate, formatTime, localDate, toLocalInput, fromLocalInput } from '@/lib/dates';
import { setSelectedDate, useSelectedDate } from '@/lib/appState';
import { kcal, num, qtyText, unitLabel } from '@/lib/format';
import { cn } from '@/lib/utils';
import { KcalRing } from '@/components/KcalRing';
import { INTAKE, StackedBar } from '@/components/charts';
import { KindIcon } from '@/components/feed';
import { AllergenChips, Badge, EmptyState, Field, Sheet, Skeleton, UnknownBadge } from '@/components/ui';
import { confirmDialog, promptDialog, toast } from '@/components/feedback';
import { apiClient, getErrorMessage } from '@/api/client';
import { keys } from '@/api/hooks';
import { useQueryClient } from '@tanstack/react-query';

type Row = { t: number; kind: 'entry'; e: Entry } | { t: number; kind: 'reaction'; r: Reaction };
type Filter = 'all' | 'baby' | 'mom' | 'reactions';
const FILTERS: Array<{ value: Filter; label: string; short: string; icon: typeof Soup; tone: string }> = [
  { value: 'all', label: 'All activity', short: 'All', icon: ListFilter, tone: 'text-slate-700' },
  { value: 'baby', label: 'Baby feedings', short: 'Baby', icon: Soup, tone: 'text-solid' },
  { value: 'mom', label: 'Mom’s meals', short: 'Mom', icon: Utensils, tone: 'text-momc' },
  { value: 'reactions', label: 'Reactions', short: 'Reactions', icon: AlertTriangle, tone: 'text-rx' },
];

export function TodayPage() {
  const date = useSelectedDate();
  const setDate = setSelectedDate;
  const { data: day, isLoading, isError, refetch } = useDay(date);
  const { data: settings } = useSettings();
  const [filter, setFilter] = useState<Filter>('all');
  const [filterOpen, setFilterOpen] = useState(false);
  const today = localDate();
  const isToday = date === today;
  const dateInput = useRef<HTMLInputElement>(null);

  // An installed app can stay open for days: when it comes back to the front, follow the calendar.
  useEffect(() => {
    let lastSeen = localDate();
    const onShow = () => {
      if (document.visibilityState !== 'visible') return;
      const now = localDate();
      if (now !== lastSeen && date === lastSeen) setDate(now);
      lastSeen = now;
    };
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, [date, setDate]);

  const rows = useMemo<Row[]>(() => {
    if (!day) return [];
    return [
      ...day.entries.map((e) => ({ t: +new Date(e.time), kind: 'entry' as const, e })),
      ...day.reactions.map((r) => ({ t: +new Date(r.time), kind: 'reaction' as const, r })),
    ].sort((a, b) => b.t - a.t);
  }, [day]);
  const shown = rows.filter((r) => filter === 'all' || (filter === 'reactions' ? r.kind === 'reaction' : r.kind === 'entry' && r.e.who === filter));

  // Totals from the server; worked out here from the entries if an older server did not send them
  const totals: DayTotals | undefined = day ? (day.totals ?? summarizeDay(day.entries)) : undefined;
  // Which kinds of intake have anything logged at all, so an empty one reads "Not logged" and not a confirmed zero
  const loggedCats = useMemo(() => new Set((day?.entries ?? []).filter((e) => e.who === 'baby').flatMap((e) => (e.kind === 'nursing' ? [] : e.items.map((i) => itemCategory(i))))), [day]);
  const showTarget = settings?.showKcalTarget !== false;
  const target = showTarget ? (day?.target ?? settings?.dailyKcalTarget) : undefined;
  const age = settings?.birthDate ? ageText(settings.birthDate, dayRange(date).from) : undefined;
  const openPicker = () => {
    const el = dateInput.current;
    if (!el) return;
    try {
      el.showPicker();
    } catch {
      el.focus();
      el.click();
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <header className="flex items-start justify-between gap-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
        <div className="relative min-w-0">
          <button type="button" onClick={openPicker} aria-label={`${isToday ? 'Today' : formatDate(date, { weekday: 'long' })}, ${formatDate(date, { weekday: 'long', month: 'long', day: 'numeric' })}. Choose another day`} className="rounded-lg text-left">
            <h1 className="text-[24px] font-bold leading-tight tracking-tight">{isToday ? 'Today' : date === addDays(today, -1) ? 'Yesterday' : formatDate(date, { weekday: 'long' })}</h1>
            <p className="flex items-center gap-1.5 text-[13px] text-slate-600">
              {formatDate(date, { weekday: 'long', month: 'long', day: 'numeric' })}
              <CalendarDays className="h-4 w-4" aria-hidden />
            </p>
          </button>
          {/* The real date field sits under the title so the phone's own picker opens from it */}
          <input
            ref={dateInput}
            type="date"
            tabIndex={-1}
            aria-hidden
            className="pointer-events-none absolute bottom-0 left-0 h-px w-px opacity-0"
            max={today}
            value={date}
            onChange={(e) => e.target.value && e.target.value <= today && setDate(e.target.value)}
          />
        </div>
        <div className="flex shrink-0 items-center">
          <button type="button" aria-label="Previous day" className="icon-btn" onClick={() => setDate(addDays(date, -1))}>
            <ChevronLeft className="h-6 w-6" />
          </button>
          <button type="button" aria-label="Next day" disabled={isToday} className="icon-btn disabled:text-slate-300" onClick={() => setDate(addDays(date, 1))}>
            <ChevronRight className="h-6 w-6" />
          </button>
        </div>
      </header>

      <div className="-mt-1 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary-100 text-base font-bold text-primary-800">
            {(settings?.babyName ?? 'B').slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-0">
            <p className="truncate text-[15px] font-semibold leading-tight">{settings?.babyName ?? 'Baby'}</p>
            <p className="text-[13px] text-slate-600">{age ?? <Link to="/settings" className="font-medium text-primary-700">Add a birth date</Link>}</p>
            <WeightLine date={date} isToday={isToday} />
          </div>
        </div>
        {!isToday && (
          <button type="button" className="min-h-[44px] shrink-0 px-1 text-sm font-semibold text-primary-700" onClick={() => setDate(today)}>
            Back to today
          </button>
        )}
      </div>

      {isError ? (
        <EmptyState title="This day could not be loaded" actions={<button type="button" className="btn-secondary" onClick={() => refetch()}>Try again</button>}>
          Check the connection to your server. Nothing has been lost.
        </EmptyState>
      ) : !totals ? (
        <Skeleton className="h-[188px] rounded-2xl" />
      ) : (
        <IntakeCard totals={totals} target={target} isToday={isToday} logged={loggedCats} />
      )}

      <section aria-label="Timeline" className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="section-title flex min-w-0 items-baseline gap-2">
            Timeline
            {rows.length > 0 && (
              <span className="num truncate text-[13px] font-medium text-slate-600">
                {filter === 'all' ? `${rows.length} entr${rows.length === 1 ? 'y' : 'ies'}` : `${FILTERS.find((f) => f.value === filter)!.short} · ${shown.length} of ${rows.length}`}
              </span>
            )}
          </h2>
          {rows.length > 0 && (
            <div className="flex shrink-0 items-center gap-1">
              {filter !== 'all' && (
                <button type="button" className="min-h-[44px] px-2 text-sm font-semibold text-primary-700" onClick={() => setFilter('all')}>
                  Show all
                </button>
              )}
              <button
                type="button"
                aria-label={`Filter timeline. Showing ${FILTERS.find((f) => f.value === filter)!.label}`}
                aria-haspopup="dialog"
                className={cn('icon-btn rounded-xl ring-1', filter === 'all' ? 'ring-slate-200' : 'bg-primary-100 text-primary-800 ring-primary-500')}
                onClick={() => setFilterOpen(true)}
              >
                <ListFilter className="h-5 w-5" aria-hidden />
              </button>
            </div>
          )}
        </div>
        {isLoading ? (
          <div className="flex flex-col gap-2">
            <Skeleton className="h-16 rounded-2xl" />
            <Skeleton className="h-16 rounded-2xl" />
          </div>
        ) : rows.length === 0 && !isError ? (
          <EmptyState title={isToday ? 'Nothing logged yet today' : 'Nothing logged on this day'}>
            {isToday ? 'Use the Log button below to add the first one.' : 'To add something you missed, use the Log button below. It will be saved on this day.'}
          </EmptyState>
        ) : shown.length === 0 ? (
          <EmptyState title="Nothing matches this filter" actions={<button type="button" className="btn-secondary" onClick={() => setFilter('all')}>Show all {rows.length}</button>}>
            This day has {rows.length} record{rows.length === 1 ? '' : 's'} of other kinds.
          </EmptyState>
        ) : (
          <ul className="flex flex-col gap-2">
            {shown.map((row) => (row.kind === 'entry' ? <EntryRow key={row.e._id} e={row.e} /> : <ReactionRow key={row.r._id} r={row.r} />))}
          </ul>
        )}
      </section>
      <Sheet open={filterOpen} onClose={() => setFilterOpen(false)} title="Filter timeline" subtitle="This changes the list only. The day's totals stay the same.">
        <div role="radiogroup" aria-label="Show in the timeline" className="flex flex-col divide-y divide-slate-100">
          {FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              role="radio"
              aria-checked={filter === f.value}
              className="flex min-h-[56px] items-center gap-3 text-left text-[15px] font-medium"
              onClick={() => { setFilter(f.value); setFilterOpen(false); }}
            >
              <f.icon className={cn('h-5 w-5 shrink-0', f.tone)} aria-hidden />
              <span className="flex-1">{f.label}</span>
              <span aria-hidden className={cn('flex h-5 w-5 items-center justify-center rounded-full ring-2', filter === f.value ? 'bg-primary-600 text-white ring-primary-600' : 'ring-slate-400')}>
                {filter === f.value && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
              </span>
            </button>
          ))}
        </div>
      </Sheet>
    </div>
  );
}

/** The latest weigh-in on or before the day being viewed, never a later one, and never a trend. */
function WeightLine({ date, isToday }: { date: string; isToday: boolean }) {
  const { data: growth, isLoading } = useGrowth();
  if (isLoading) return null;
  const weights = (growth ?? []).filter((g) => g.weightKg).sort((a, b) => a.date.localeCompare(b.date));
  const upTo = weights.filter((w) => w.date.slice(0, 10) <= date);
  const last = upTo[upTo.length - 1];
  const when = last ? formatDate(last.date, { month: 'short', day: 'numeric' }) : '';
  const cls = '-my-1.5 flex min-h-[44px] items-center gap-1.5 text-[13px] font-semibold text-primary-700';
  if (!last)
    return (
      <Link to="/insights?tab=growth" className={cls} aria-label={weights.length ? 'No weight recorded by this day. Open growth history' : 'Add a weight in growth history'}>
        {weights.length ? <><Scale className="h-4 w-4" aria-hidden /> No weight by this day</> : <><Plus className="h-4 w-4" aria-hidden /> Add weight</>}
      </Link>
    );
  return (
    <Link to="/insights?tab=growth" className={cls} aria-label={`${isToday ? 'Latest weight' : 'Latest weight as of this day'}: ${last.weightKg} kilograms, measured ${formatDate(last.date)}. Open growth history`}>
      <Scale className="h-4 w-4 shrink-0" aria-hidden />
      <span className="num">{last.weightKg} kg</span>
      <span className="font-medium text-slate-600">· {isToday ? when : `as of ${when}`}</span>
      <ChevronRight className="h-4 w-4 shrink-0" aria-hidden />
    </Link>
  );
}

/** Logged intake for the day: honest about empty and incomplete days, with the target as a secondary detail. */
function IntakeCard({ totals, target, isToday, logged }: { totals: DayTotals; target?: number; isToday: boolean; logged: Set<string> }) {
  const none = totals.status === 'none';
  const partial = totals.status === 'partial';
  const pct = target && target > 0 ? Math.round((totals.kcal / target) * 100) : undefined;
  return (
    <section className="card p-3.5" aria-label="Logged intake">
      <div className="flex items-center gap-3.5">
        <KcalRing value={totals.kcal} target={target} empty={none} size={96} />
        <div className="min-w-0 flex-1">
          <p className="eyebrow">Logged intake</p>
          {none ? (
            <>
              <p className="text-xl font-bold leading-snug">No intake logged</p>
              <p className="hint mt-0.5">{isToday ? 'Nothing recorded yet today.' : 'Nothing was recorded on this day, so there is no total to compare with a target.'}</p>
            </>
          ) : (
            <>
              <p className="num text-[26px] font-bold leading-tight">{partial ? `At least ${kcal(totals.kcal)} kcal` : pct !== undefined ? `${pct}%` : `${kcal(totals.kcal)} kcal`}</p>
              {target !== undefined && (
                <p className="num text-[15px] font-semibold">
                  {totals.kcal >= target ? 'Set target reached' : partial ? 'Total not known, so not compared with the target' : isToday ? `${kcal(target - totals.kcal)} kcal to target` : `of the ${kcal(target)} kcal target`}
                </p>
              )}
              <p className="hint mt-0.5">
                {[totals.estimated ? 'Includes estimates' : undefined, target !== undefined ? 'Target set by you' : undefined].filter(Boolean).join(' · ') || 'From your logged entries'}
              </p>
            </>
          )}
          {partial && (
            <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[13px] text-amber-900">
              <UnknownBadge count={totals.unknownItems} />
              <span className="text-slate-700">The real total is higher: {totals.unknownItems} item{totals.unknownItems === 1 ? ' has' : 's have'} no calories.</span>
            </p>
          )}
        </div>
      </div>
      {!none && (
        <div className="mt-2.5 border-t border-slate-200 pt-2.5">
          <dl className="grid grid-cols-3 gap-2">
            {INTAKE.map((s) => (
              <div key={s.key} className="min-w-0">
                <dt className="flex items-center gap-1.5 text-[13px] text-slate-600">
                  <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${s.cls}`} />
                  <span className="truncate">{s.label}</span>
                </dt>
                <dd className="num text-lg font-bold leading-tight">
                  {logged.has(s.key) ? (
                    <>{kcal(totals.by[s.key])} <span className="text-[13px] font-medium text-slate-600">kcal</span></>
                  ) : (
                    <span className="text-[13px] font-medium text-slate-600">Not logged</span>
                  )}
                </dd>
              </div>
            ))}
          </dl>
          <StackedBar by={totals.by} className="mt-2" />
          {logged.has('formula') && logged.has('solid') && <p className="hint mt-2">Split by ingredient: formula or milk mixed into a bowl counts under its own colour, not under Solids.</p>}
          {totals.nursingSessions > 0 && (
            <p className="hint mt-2">
              {totals.nursingSessions} nursing session{totals.nursingSessions === 1 ? '' : 's'}
              {totals.nursingMinutes ? `, ${num(totals.nursingMinutes)} min` : ''}: intake at the breast is not measured, so it is not in these numbers.
            </p>
          )}
        </div>
      )}
    </section>
  );
}

/** A title from the stored food names as they are: the first two, then how many more. Names are never shortened or rewritten. */
function shortList(names: string[]): string {
  return names.length > 2 ? `${names.slice(0, 2).join(' & ')} +${names.length - 2} more` : names.join(' & ');
}

function EntryRow({ e }: { e: Entry }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const del = useWrite('delete', () => `/entries/${e._id}`);
  const kind = entryFeedKind(e);
  const isBaby = e.who === 'baby';
  const status = entryStatus(e);
  const unknown = entryUnknownCount(e);
  const bottle = kind === 'breast_milk' || kind === 'formula';
  const it = e.items[0];
  const bowl = e.groups?.[0];

  const title =
    kind === 'nursing'
      ? `Nursing${e.nursing?.side ? `, ${e.nursing.side === 'both' ? 'both sides' : e.nursing.side}` : ''}`
      : bottle && e.items.length === 1
        ? kind === 'breast_milk' ? 'Breast milk' : it.foodName
        : e.label || shortList(e.items.map((i) => i.foodName));
  const sub =
    kind === 'nursing'
      ? [e.nursing?.minutes ? `${num(e.nursing.minutes)} min` : undefined, e.nursing?.volumeMl ? `${num(e.nursing.volumeMl)} ml measured` : 'Intake not measured'].filter(Boolean).join(' · ')
      : bottle && e.items.length === 1
        ? `${num(it.qty, 2)} ${unitLabel(it.unit)} drunk${e.feed?.offered !== undefined ? ` of ${num(e.feed.offered, 2)} offered` : ''} · Bottle`
        : isBaby
          ? [
              e.items.map((i) => `${qtyText(i.qty, i.unit)} ${i.foodName.split(',')[0].toLowerCase()}`).join(', '),
              bowl?.prepared && bowl.eaten ? `${num(bowl.eaten.qty, 2)} of ${num(bowl.prepared.qty, 2)} ${unitLabel(bowl.prepared.unit)} eaten` : e.fractionEaten < 0.995 && !(e.groups && e.groups.length > 1) ? `${Math.round(e.fractionEaten * 100)}% eaten` : undefined,
            ].filter(Boolean).join(' · ')
          : e.items.map((i) => i.foodName).join(', ');
  const editTo = kind === 'nursing' || (bottle && e.items.length === 1 && e.feed) ? `/log/milk?id=${e._id}` : `/log/meal?id=${e._id}`;

  const groups = e.groups ?? [{ kind: 'bowl' as const, fraction: e.fractionEaten }];
  const eatenText = bowl?.prepared && bowl.eaten ? `${num(bowl.eaten.qty, 2)} of ${num(bowl.prepared.qty, 2)} ${unitLabel(bowl.prepared.unit)} (${Math.round((bowl.fraction ?? e.fractionEaten) * 100)}%)` : `${Math.round((bowl?.fraction ?? e.fractionEaten) * 100)}% of the ${e.items.filter((i) => (i.group ?? 0) === 0).length > 1 ? 'bowl' : 'amount'}`;
  const list = !(kind === 'nursing' || (bottle && e.items.length === 1));
  const allergenText = e.allergens.map((a) => ALLERGEN_LABELS[a] ?? a).join(', ');
  // Second line when closed: time, then what helps tell this record from its neighbours
  const summary = [
    formatTime(e.time),
    !list ? sub : e.label ? `${e.items.length} ingredient${e.items.length === 1 ? '' : 's'}` : !isBaby ? "Mom's meal" : undefined,
    list && isBaby && (bowl?.fraction ?? e.fractionEaten) < 0.995 ? `${Math.round((bowl?.fraction ?? e.fractionEaten) * 100)}% eaten` : undefined,
    allergenText || undefined,
    isBaby && e.kcalEstimated && status !== 'unknown' ? 'Estimated' : undefined,
    isBaby && status === 'partial' ? `${unknown} unknown` : undefined,
  ].filter(Boolean).join(' · ');
  const qc = useQueryClient();
  const remove = async () => {
    if (!(await confirmDialog({ title: 'Delete this entry?', body: `${formatTime(e.time)} · ${title}`, confirmLabel: 'Delete', danger: true }))) return;
    del.mutate(undefined, { onSuccess: () => toast('Entry deleted'), onError: () => toast('Could not delete. Try again.', 'error') });
  };
  const saveMeal = async () => {
    const name = await promptDialog({ title: 'Save as a reusable meal', label: 'Name', initial: e.label ?? '', placeholder: isBaby ? 'Morning cereal bowl' : 'Usual breakfast' });
    if (!name?.trim()) return;
    try {
      const raws = e.items.map((i) => i.raw || `${i.qty} ${i.unit} ${i.foodName}`);
      const pins = Object.fromEntries(e.items.map((i, n) => [raws[n], i.foodId]).filter(([, id]) => id) as Array<[string, string]>);
      await apiClient.post('/meals/saved', { name: name.trim().slice(0, 80), who: e.who, text: raws.join('\n'), ...(Object.keys(pins).length ? { pins } : {}) });
      await qc.invalidateQueries({ queryKey: keys.saved });
      toast(`Saved “${name.trim()}” to Foods`);
    } catch (err) {
      toast(getErrorMessage(err), 'error');
    }
  };

  return (
    <li className="card overflow-hidden">
      <button type="button" data-row-toggle aria-expanded={open} className="flex min-h-[56px] w-full items-center gap-3 px-3 py-2 text-left" onClick={() => setOpen(!open)}>
        <KindIcon kind={kind} size="sm" />
        <span className="min-w-0 flex-1">
          <span className={cn('block break-words text-[15px] font-semibold leading-snug', !open && 'line-clamp-2')}>{title}</span>
          <span className={cn('block break-words text-[13px] text-slate-600', !open && 'line-clamp-2')}>{summary}</span>
        </span>
        {isBaby && (
          <span className="num shrink-0 text-[15px] font-semibold">
            {status === 'unknown' ? <span className="text-slate-600">Unknown</span> : `${e.kcalEstimated ? '~' : ''}${kcal(e.totalKcal)} kcal`}
          </span>
        )}
        <ChevronDown aria-hidden className={cn('h-5 w-5 shrink-0 text-slate-500 transition-transform motion-reduce:transition-none', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="flex flex-col gap-2.5 border-t border-slate-100 px-3 pb-3 pt-2.5">
          {list ? (
            <ul className="flex flex-col gap-1.5">
              {e.items.map((i, n) => (
                <li key={n} className="flex items-start justify-between gap-3">
                  <span className="min-w-0">
                    <span className="block break-words text-[14px] font-medium">{i.foodName}</span>
                    {isBaby && (
                      <span className="num block text-[13px] text-slate-600">
                        {qtyText(i.qty, i.unit)}
                        {(i.group ?? 0) > 0 ? ` · given separately, ${Math.round((groups[i.group ?? 0]?.fraction ?? 1) * 100)}% taken` : ''}
                        {i.estimated ? ' · typical value' : i.manualKcal ? ' · typed by hand' : ''}
                      </span>
                    )}
                  </span>
                  {isBaby && <span className="num shrink-0 text-[14px] font-semibold">{i.kcalKnown === false ? 'Unknown' : `${kcal(i.kcal)} kcal`}</span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="break-words text-[14px] text-slate-700">{sub}</p>
          )}
          {list && isBaby && (
            <dl className="flex flex-col gap-1 border-t border-slate-100 pt-2 text-[13px]">
              <div className="flex justify-between gap-3">
                <dt className="text-slate-600">Consumed</dt>
                <dd className="num text-right font-semibold">{eatenText}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-slate-600">Calories counted</dt>
                <dd className="num text-right font-semibold">
                  {status === 'unknown' ? 'Unknown' : `${e.kcalEstimated ? 'about ' : ''}${num(e.totalKcal, 1)} kcal${status === 'partial' ? ' known' : ''}`}
                </dd>
              </div>
            </dl>
          )}
          {list && isBaby && e.items.length > 1 && status !== 'unknown' && (
            <p className="hint">Each line shows the whole amount that went in, rounded. The total is added up before rounding, so it can differ by 1.</p>
          )}
          {(e.allergens.length > 0 || e.items.some((i) => i.allergensUnsure)) && (
            <div className="flex flex-wrap items-center gap-1 text-[13px] text-slate-600">
              <span className="mr-1">Recorded allergens</span>
              <AllergenChips allergens={e.allergens} />
              {e.items.some((i) => i.allergensUnsure) && <Badge tone="warn" icon={<HelpCircle className="h-3 w-3" aria-hidden />}>Allergens not sure</Badge>}
            </div>
          )}
          {(isBaby && status === 'partial') || (isBaby && e.kcalEstimated && status !== 'unknown') ? (
            <div className="flex flex-wrap items-center gap-1">
              {status === 'partial' && <UnknownBadge count={unknown} />}
              {e.kcalEstimated && <Badge>Estimate</Badge>}
            </div>
          ) : null}
          {e.notes && (
            <p className="flex items-start gap-1.5 break-words text-[13px] text-slate-600">
              <StickyNote className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden /> {e.notes}
            </p>
          )}
          <div className={cn('grid gap-2', list ? 'grid-cols-3' : 'grid-cols-2')}>
            <button type="button" aria-label={`Edit ${title}`} className="btn-secondary px-2" onClick={() => navigate(editTo)}>
              <Pencil className="h-4 w-4" aria-hidden /> Edit
            </button>
            {list && (
              <button type="button" aria-label={`Repeat ${title} as a new draft`} className="btn-secondary px-2" onClick={() => navigate(`/log/meal?repeat=${e._id}`)}>
                <Copy className="h-4 w-4" aria-hidden /> Repeat
              </button>
            )}
            {list && (
              <button type="button" aria-label={`Save ${title} as a reusable meal`} className="btn-secondary px-2" onClick={saveMeal}>
                <Bookmark className="h-4 w-4" aria-hidden /> Save meal
              </button>
            )}
            {!list && (
              <button type="button" aria-label={`Delete ${title}`} className="btn-secondary px-2 text-red-700" onClick={remove}>
                <Trash2 className="h-4 w-4" aria-hidden /> Delete
              </button>
            )}
          </div>
          {list && (
            <button type="button" aria-label={`Delete ${title}`} className="btn-ghost min-h-[44px] self-start text-sm text-red-700" onClick={remove}>
              <Trash2 className="h-4 w-4" aria-hidden /> Delete this entry
            </button>
          )}
        </div>
      )}
    </li>
  );
}

function ReactionRow({ r }: { r: Reaction }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const del = useWrite('delete', () => `/reactions/${r._id}`);
  const labels = r.types.map((t) => (t === 'other' && r.otherText ? r.otherText : REACTION_LABELS[t])).filter(Boolean).join(', ') || 'Reaction';
  const remove = async () => {
    if (!(await confirmDialog({ title: 'Delete this reaction?', body: labels, confirmLabel: 'Delete', danger: true }))) return;
    del.mutate(undefined, { onSuccess: () => toast('Reaction deleted'), onError: () => toast('Could not delete. Try again.', 'error') });
  };
  return (
    <li className="card overflow-hidden ring-rx/50">
      <button type="button" data-row-toggle aria-expanded={open} className="flex min-h-[56px] w-full items-center gap-3 px-3 py-2 text-left" onClick={() => setOpen(!open)}>
        <KindIcon kind="reaction" size="sm" />
        <span className="min-w-0 flex-1">
          <span className={cn('block text-[15px] font-semibold leading-snug', open ? 'break-words' : 'truncate')}>{labels}</span>
          <span className="block truncate text-[13px] text-slate-600">
            <span className="num">{formatTime(r.time)}</span> · <span className="font-medium text-rx">Reaction · severity {r.severity} of 5</span>
          </span>
        </span>
        <ChevronDown aria-hidden className={cn('h-5 w-5 shrink-0 text-slate-500 transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="flex flex-col gap-2 border-t border-slate-100 px-3 pb-2 pt-2.5">
          <p className="text-[13px] font-medium text-rx">Severity {r.severity} of 5, {SEVERITY_LABELS[r.severity]?.toLowerCase()}</p>
          {r.endTime && <p className="num text-[13px] text-slate-600">Settled at {formatTime(r.endTime)}</p>}
          {r.notes && <p className="break-words text-[13px] text-slate-600">{r.notes}</p>}
          {r.types.includes('vomiting') && <VomitEpisodes r={r} />}
          <Link to={`/log/reaction?id=${r._id}`} className="flex min-h-[44px] items-center text-sm font-semibold text-primary-700">
            Foods logged before this reaction
          </Link>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" aria-label="Edit reaction and see foods logged before it" className="btn-secondary" onClick={() => navigate(`/log/reaction?id=${r._id}`)}>
              <Pencil className="h-4 w-4" aria-hidden /> Edit
            </button>
            <button type="button" aria-label="Delete reaction" className="btn-secondary text-red-700" onClick={remove}>
              <Trash2 className="h-4 w-4" aria-hidden /> Delete
            </button>
          </div>
        </div>
      )}
    </li>
  );
}

/** Each vomit during a reaction: a count, the list with times and notes, and a big button to add one more. */
function VomitEpisodes({ r }: { r: Reaction }) {
  const episodes = r.episodes ?? [];
  const add = useWrite<{ note?: string; time: string }>('post', `/reactions/${r._id}/episodes`);
  const remove = useWrite<string>('delete', (id) => `/reactions/${r._id}/episodes/${id}`);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [when, setWhen] = useState('');

  const first = episodes[0];
  const last = episodes[episodes.length - 1];
  const spanMin = first && last ? Math.round((+new Date(last.time) - +new Date(first.time)) / 60000) : 0;
  const span = spanMin >= 90 ? `${(spanMin / 60).toFixed(1)} h` : `${spanMin} min`;

  const save = async () => {
    if (add.isPending) return;
    try {
      const res = (await add.mutateAsync({ time: when ? fromLocalInput(when) : new Date().toISOString(), note: note.trim() || undefined })) as { queued?: boolean };
      toast(res?.queued ? 'Saved on this phone. Will sync when online.' : `Vomit ${episodes.length + 1} recorded`, res?.queued ? 'queued' : 'ok');
      setNote('');
      setOpen(false);
    } catch {
      toast('Could not save. Try again.', 'error');
    }
  };

  return (
    <div className="mt-2 rounded-xl bg-elevated p-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[15px] font-semibold">{episodes.length === 0 ? 'No vomits recorded' : `Vomited ${episodes.length} time${episodes.length === 1 ? '' : 's'}`}</p>
          {episodes.length > 1 && <p className="num text-[13px] text-slate-600">Over {span} · last at {formatTime(last.time)}</p>}
        </div>
        <button type="button" className="btn-primary shrink-0 px-3" onClick={() => { setWhen(toLocalInput(new Date())); setOpen(true); }}>
          <Plus className="h-5 w-5" aria-hidden /> Vomit
        </button>
      </div>
      {episodes.length > 0 && (
        <ol className="mt-2 flex flex-col divide-y divide-slate-200 text-[13px]">
          {episodes.map((ep, i) => (
            <li key={ep._id ?? i} className="flex min-h-[44px] items-center gap-2">
              <span className="num w-5 shrink-0 text-slate-600">{i + 1}.</span>
              <span className="num w-[70px] shrink-0 font-semibold">{formatTime(ep.time)}</span>
              <span className="min-w-0 flex-1 break-words text-slate-600">{ep.note}</span>
              {ep._id && (
                <button
                  type="button"
                  aria-label={`Remove vomit ${i + 1}`}
                  className="icon-btn hover:bg-red-50 hover:text-red-700"
                  onClick={async () => {
                    if (await confirmDialog({ title: `Remove vomit ${i + 1} (${formatTime(ep.time)})?`, confirmLabel: 'Remove', danger: true })) remove.mutate(ep._id);
                  }}
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </li>
          ))}
        </ol>
      )}
      <Sheet open={open} onClose={() => setOpen(false)} title="Record a vomit">
        <div className="flex flex-col gap-4">
          <Field label="Time" hint="Set to now. Change it to add one you could not record at the time.">
            <input type="datetime-local" className="input" value={when} max={toLocalInput(new Date(Date.now() + 60000))} onChange={(e) => setWhen(e.target.value)} />
          </Field>
          <Field label="Note (optional)">
            <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Small amount, mostly milk…" />
          </Field>
          <button type="button" className={cn('btn-primary')} disabled={add.isPending} aria-busy={add.isPending} onClick={save}>
            {add.isPending ? 'Saving…' : 'Add vomit'}
          </button>
        </div>
      </Sheet>
    </div>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, HelpCircle, Pencil, Plus, StickyNote, Trash2, X } from 'lucide-react';
import {
  ALLERGEN_LABELS,
  REACTION_LABELS,
  SEVERITY_LABELS,
  ageText,
  entryFeedKind,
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
import { INTAKE, Sparkline, StackedBar } from '@/components/charts';
import { KIND, KindIcon } from '@/components/feed';
import { AllergenChips, Badge, EmptyState, Field, Segmented, Sheet, Skeleton, UnknownBadge } from '@/components/ui';
import { confirmDialog, toast } from '@/components/feedback';

type Row = { t: number; kind: 'entry'; e: Entry } | { t: number; kind: 'reaction'; r: Reaction };
type Filter = 'all' | 'baby' | 'mom' | 'reactions';

export function TodayPage() {
  const date = useSelectedDate();
  const setDate = setSelectedDate;
  const { data: day, isLoading, isError, refetch } = useDay(date);
  const { data: settings } = useSettings();
  const [filter, setFilter] = useState<Filter>('all');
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
    <div className="flex flex-col gap-4">
      <header className="flex items-start justify-between gap-2 pt-[max(1rem,env(safe-area-inset-top))]">
        <div className="relative min-w-0">
          <button type="button" onClick={openPicker} aria-label={`${isToday ? 'Today' : formatDate(date, { weekday: 'long' })}, ${formatDate(date, { weekday: 'long', month: 'long', day: 'numeric' })}. Choose another day`} className="rounded-lg text-left">
            <h1 className="text-[28px] font-bold leading-tight tracking-tight">{isToday ? 'Today' : date === addDays(today, -1) ? 'Yesterday' : formatDate(date, { weekday: 'long' })}</h1>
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
        <IntakeCard totals={totals} target={target} isToday={isToday} />
      )}

      <WeightCard />

      <section aria-label="Timeline" className="flex flex-col gap-2">
        <h2 className="section-title">Timeline</h2>
        {rows.length > 0 && (
          <Segmented
            label="Show"
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: 'All' },
              { value: 'baby', label: 'Baby' },
              { value: 'mom', label: 'Mom' },
              { value: 'reactions', label: 'Reactions' },
            ]}
          />
        )}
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
    </div>
  );
}

/** Logged intake for the day: honest about empty and incomplete days, with the target as a secondary detail. */
function IntakeCard({ totals, target, isToday }: { totals: DayTotals; target?: number; isToday: boolean }) {
  const none = totals.status === 'none';
  const partial = totals.status === 'partial';
  const pct = target && target > 0 ? Math.round((totals.kcal / target) * 100) : undefined;
  return (
    <section className="card p-4" aria-label="Logged intake">
      <div className="flex items-center gap-4">
        <KcalRing value={totals.kcal} target={target} empty={none} />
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
                  {totals.kcal >= target ? 'Set target reached' : partial ? 'Total not known, so not compared with the target' : `${kcal(target - totals.kcal)} kcal to target`}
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
        <div className="mt-3 border-t border-slate-200 pt-3">
          <dl className="grid grid-cols-3 gap-2">
            {INTAKE.map((s) => (
              <div key={s.key} className="min-w-0">
                <dt className="flex items-center gap-1.5 text-[13px] text-slate-600">
                  <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${s.cls}`} />
                  <span className="truncate">{s.label}</span>
                </dt>
                <dd className="num text-lg font-bold leading-tight">
                  {kcal(totals.by[s.key])} <span className="text-[13px] font-medium text-slate-600">kcal</span>
                </dd>
              </div>
            ))}
          </dl>
          <StackedBar by={totals.by} className="mt-2" />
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

function WeightCard() {
  const { data: growth, isLoading } = useGrowth();
  if (isLoading) return <Skeleton className="h-[76px] rounded-2xl" />;
  const weights = (growth ?? []).filter((g) => g.weightKg).sort((a, b) => a.date.localeCompare(b.date));
  const last = weights[weights.length - 1];
  return (
    <Link to="/insights?tab=growth" className="card flex items-center gap-3 p-4 transition active:scale-[0.99]" aria-label={last ? `Latest weight ${last.weightKg} kilograms on ${formatDate(last.date)}. View growth history` : 'No weight recorded yet. Add one in growth history'}>
      <div className="min-w-0 flex-1">
        <p className="eyebrow">{last ? `Latest weight · ${formatDate(last.date, { month: 'short', day: 'numeric' })}` : 'Weight'}</p>
        {last ? (
          <p className="num text-2xl font-bold leading-tight">
            {last.weightKg} <span className="text-sm font-medium text-slate-600">kg</span>
          </p>
        ) : (
          <p className="text-[15px] font-semibold">No weight recorded yet</p>
        )}
        <p className="text-[13px] text-slate-600">{!last ? 'Add a weigh-in' : weights.length === 1 ? 'One measurement. View growth history' : 'View growth history'}</p>
      </div>
      {/* A trend line only when there is more than one weight to draw it from */}
      {weights.length > 1 && <Sparkline values={weights.slice(-8).map((w) => w.weightKg as number)} />}
      <ChevronRight className="h-5 w-5 shrink-0 text-slate-500" aria-hidden />
    </Link>
  );
}

/** "Rice cereal, Formula +3 more" using the part of each name before the first comma. */
function shortList(names: string[]): string {
  const short = names.map((n) => n.split(',')[0].split(' (')[0]);
  return short.length > 2 ? `${short.slice(0, 2).join(', ')} +${short.length - 2} more` : short.join(', ');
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

  const eatenText = bowl?.prepared && bowl.eaten ? `${num(bowl.eaten.qty, 2)} of ${num(bowl.prepared.qty, 2)} ${unitLabel(bowl.prepared.unit)} eaten` : e.fractionEaten < 0.995 && !(e.groups && e.groups.length > 1) ? `${Math.round(e.fractionEaten * 100)}% eaten` : undefined;
  const list = !(kind === 'nursing' || (bottle && e.items.length === 1));
  const remove = async () => {
    if (!(await confirmDialog({ title: 'Delete this entry?', body: `${formatTime(e.time)} · ${title}`, confirmLabel: 'Delete', danger: true }))) return;
    del.mutate(undefined, { onSuccess: () => toast('Entry deleted'), onError: () => toast('Could not delete. Try again.', 'error') });
  };

  return (
    <li className="card overflow-hidden">
      <button type="button" data-row-toggle aria-expanded={open} className="flex min-h-[56px] w-full items-center gap-3 px-3 py-2 text-left" onClick={() => setOpen(!open)}>
        <KindIcon kind={kind} size="sm" />
        <span className="min-w-0 flex-1">
          <span className={cn('block text-[15px] font-semibold leading-snug', open ? 'break-words' : 'truncate')}>{title}</span>
          <span className="block truncate text-[13px] text-slate-600">
            <span className="num">{formatTime(e.time)}</span> · <span className={cn('font-medium', KIND[kind].text)}>{isBaby ? KIND[kind].label : "Mom's meal"}</span>
            {e.allergens.length > 0 && !open ? ` · ${e.allergens.map((a) => ALLERGEN_LABELS[a] ?? a).join(', ')}` : ''}
          </span>
        </span>
        {isBaby && (
          <span className="num shrink-0 text-[15px] font-semibold">
            {status === 'unknown' ? <span className="text-slate-600">Unknown</span> : `${e.kcalEstimated ? '~' : ''}${kcal(e.totalKcal)} kcal`}
          </span>
        )}
        <ChevronDown aria-hidden className={cn('h-5 w-5 shrink-0 text-slate-500 transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="flex flex-col gap-2 border-t border-slate-100 px-3 pb-2 pt-2.5">
          {list ? (
            <ul className="flex flex-col gap-0.5 text-[14px] text-slate-700">
              {e.items.map((i, n) => (
                <li key={n} className="break-words">{isBaby ? `${qtyText(i.qty, i.unit)} ` : ''}{i.foodName}</li>
              ))}
            </ul>
          ) : (
            <p className="break-words text-[14px] text-slate-700">{sub}</p>
          )}
          {list && isBaby && eatenText && <p className="num text-[13px] text-slate-600">{eatenText}</p>}
          <div className="flex flex-wrap items-center gap-1">
            {isBaby && status === 'partial' && <UnknownBadge count={unknown} />}
            {isBaby && e.kcalEstimated && status !== 'unknown' && <Badge>Estimate</Badge>}
            {e.items.some((i) => i.allergensUnsure) && <Badge tone="warn" icon={<HelpCircle className="h-3 w-3" aria-hidden />}>Allergens not sure</Badge>}
            <AllergenChips allergens={e.allergens} />
          </div>
          {e.notes && (
            <p className="flex items-start gap-1.5 break-words text-[13px] text-slate-600">
              <StickyNote className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden /> {e.notes}
            </p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" aria-label={`Edit ${title}`} className="btn-secondary" onClick={() => navigate(editTo)}>
              <Pencil className="h-4 w-4" aria-hidden /> Edit
            </button>
            <button type="button" aria-label={`Delete ${title}`} className="btn-secondary text-red-700" onClick={remove}>
              <Trash2 className="h-4 w-4" aria-hidden /> Delete
            </button>
          </div>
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

import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, ChevronLeft, ChevronRight, Pencil, Plus, Soup, Trash2, Utensils, X } from 'lucide-react';
import { REACTION_LABELS, type Entry, type Reaction } from '@mbft/shared';
import { useDay, useLastDays, useSettings, useWrite } from '@/api/hooks';
import { addDays, formatDayTitle, formatTime, localDate } from '@/lib/dates';
import { kcal, qtyText } from '@/lib/format';
import { KcalRing } from '@/components/KcalRing';
import { GrowthCard } from '@/components/GrowthCard';
import { AllergenChips, Sheet, Spinner } from '@/components/ui';
import { confirmDialog, toast } from '@/components/feedback';

type Row = { t: number; kind: 'entry'; e: Entry } | { t: number; kind: 'reaction'; r: Reaction };

export function TodayPage() {
  const [date, setDate] = useState(localDate());
  const { data: day, isLoading } = useDay(date);
  const { data: settings } = useSettings();
  const { data: week } = useLastDays(7);
  const isToday = date === localDate();

  // An installed app can stay open for days: when it comes back to the front, follow the calendar.
  useEffect(() => {
    let lastSeen = localDate();
    const onShow = () => {
      if (document.visibilityState !== 'visible') return;
      const now = localDate();
      if (now !== lastSeen) setDate((d) => (d === lastSeen ? now : d));
      lastSeen = now;
    };
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, []);
  const dateParam = isToday ? '' : `&date=${date}`;

  const rows = useMemo<Row[]>(() => {
    if (!day) return [];
    return [
      ...day.entries.map((e) => ({ t: +new Date(e.time), kind: 'entry' as const, e })),
      ...day.reactions.map((r) => ({ t: +new Date(r.time), kind: 'reaction' as const, r })),
    ].sort((a, b) => b.t - a.t);
  }, [day]);

  const weekAvg = useMemo(() => {
    const past = week?.days.filter((d) => d.date !== localDate()) ?? [];
    const logged = past.filter((d) => d.kcal > 0);
    return logged.length ? Math.round(logged.reduce((s, d) => s + d.kcal, 0) / logged.length) : undefined;
  }, [week]);

  const target = day?.target ?? settings?.dailyKcalTarget ?? 850;
  const eaten = day?.babyKcal ?? 0;

  return (
    <div className="flex flex-col gap-4">
      <header className="flex items-center justify-between pt-[max(1rem,env(safe-area-inset-top))]">
        <button type="button" aria-label="Previous day" className="flex h-11 w-11 items-center justify-center rounded-xl hover:bg-slate-100" onClick={() => setDate(addDays(date, -1))}>
          <ChevronLeft className="h-6 w-6" />
        </button>
        <div className="text-center">
          <h1 className="text-2xl font-bold">{formatDayTitle(date)}</h1>
          {isToday ? (
            settings?.babyName && <p className="text-[13px] text-slate-600">{settings.babyName}</p>
          ) : (
            <button type="button" className="text-[13px] font-medium text-primary-700 underline-offset-2 hover:underline" onClick={() => setDate(localDate())}>
              Back to today
            </button>
          )}
        </div>
        <button
          type="button"
          aria-label="Next day"
          disabled={isToday}
          className="flex h-11 w-11 items-center justify-center rounded-xl hover:bg-slate-100 disabled:opacity-30"
          onClick={() => setDate(addDays(date, 1))}
        >
          <ChevronRight className="h-6 w-6" />
        </button>
      </header>

      <section className="card flex items-center gap-4 p-4">
        <KcalRing value={eaten} target={target} />
        <div className="flex flex-1 flex-col gap-1.5 text-[13px]">
          <div className="text-[15px] font-semibold">
            {eaten >= target ? 'Target reached' : isToday ? `${Math.round(target - eaten)} kcal to go` : `${Math.round(target - eaten)} kcal short`}
          </div>
          <div className="flex justify-between"><span className="text-slate-600">{isToday ? 'Eaten today' : 'Eaten'}</span><span>{Math.round(eaten)} kcal</span></div>
          {weekAvg !== undefined && (
            <div className="flex justify-between"><span className="text-slate-600">7-day avg</span><span>{weekAvg} kcal</span></div>
          )}
        </div>
      </section>

      <GrowthCard />

      <section className="grid grid-cols-3 gap-2">
        <QuickLink to={`/log/meal?who=baby${dateParam}`} icon={<Soup className="h-[22px] w-[22px]" />} label="Baby meal" primary />
        <QuickLink to={`/log/meal?who=mom${dateParam}`} icon={<Utensils className="h-[22px] w-[22px] text-mom-600" />} label="Mom meal" />
        <QuickLink to={`/log/reaction${dateParam.replace("&", "?")}`} icon={<AlertTriangle className="h-[22px] w-[22px] text-red-700" />} label="Reaction" />
      </section>

      <div className="flex items-baseline justify-between">
        <h2 className="text-base font-semibold">Timeline</h2>
        <span className="text-xs text-slate-600">
          <span className="text-primary-600">●</span> Baby <span className="ml-2 text-mom-600">●</span> Mom
        </span>
      </div>

      {isLoading ? (
        <Spinner />
      ) : rows.length === 0 ? (
        <p className="card p-6 text-center text-sm text-slate-600">
          Nothing logged {isToday ? 'yet today' : 'on this day'}. Use the buttons above to add a meal or a reaction.
        </p>
      ) : (
        <ul className="card divide-y divide-slate-100">
          {rows.map((row) => (row.kind === 'entry' ? <EntryRow key={row.e._id} e={row.e} /> : <ReactionRow key={row.r._id} r={row.r} />))}
        </ul>
      )}
    </div>
  );
}

/** "Rice cereal, Formula +3 more" using the part of each name before the first comma. */
function shortList(names: string[]): string {
  const short = names.map((n) => n.split(',')[0].split(' (')[0]);
  return short.length > 2 ? `${short.slice(0, 2).join(', ')} +${short.length - 2} more` : short.join(', ');
}

function QuickLink({ to, icon, label, primary }: { to: string; icon: React.ReactNode; label: string; primary?: boolean }) {
  return (
    <Link
      to={to}
      className={`flex min-h-[72px] flex-col items-center justify-center gap-1.5 rounded-2xl text-xs font-semibold ${
        primary ? 'bg-primary-600 text-white' : 'card text-slate-900'
      }`}
    >
      {icon}
      {label}
    </Link>
  );
}

function EntryRow({ e }: { e: Entry }) {
  const navigate = useNavigate();
  const del = useWrite('delete', () => `/entries/${e._id}`);
  const isBaby = e.who === 'baby';
  const title =
    e.kind === 'nursing'
      ? `Nursing, ${e.nursing?.side}`
      : e.label || shortList(e.items.map((i) => i.foodName));
  const sub =
    e.kind === 'nursing'
      ? `${e.nursing?.minutes} min`
      : e.items.map((i) => `${qtyText(i.qty, i.unit)} ${i.foodName.toLowerCase()}`).join(' · ');
  return (
    <li className="flex gap-3 px-4 py-3">
      <div className={`w-1 shrink-0 rounded ${isBaby ? 'bg-primary-600' : 'bg-mom-600'}`} />
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <div className="text-sm font-medium">{title}</div>
          {isBaby && (
            <div className={`shrink-0 text-sm font-semibold ${e.kcalEstimated ? 'text-slate-600' : ''}`}>
              {e.kcalEstimated ? '~' : ''}
              {kcal(e.totalKcal)} kcal
            </div>
          )}
        </div>
        <div className="mt-0.5 text-xs text-slate-600">
          {formatTime(e.time)}
          {!isBaby && ' · Mom'}
          {isBaby && e.kind === 'meal' && e.fractionEaten < 1 && ` · ate ${Math.round(e.fractionEaten * 100)}%`}
        </div>
        <div className="mt-0.5 line-clamp-2 text-xs text-slate-500">{sub}</div>
        <div className="mt-1 flex items-center justify-between">
          <AllergenChips allergens={e.allergens} />
          <div className="ml-auto flex gap-1">
            {e.kind === 'meal' && (
              <button type="button" aria-label="Edit" className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100" onClick={() => navigate(`/log/meal?id=${e._id}`)}>
                <Pencil className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              aria-label="Delete"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-700"
              onClick={async () => {
                if (!(await confirmDialog({ title: 'Delete this entry?', body: title, confirmLabel: 'Delete', danger: true }))) return;
                del.mutate(undefined, { onSuccess: () => toast('Entry deleted') });
              }}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </li>
  );
}

function ReactionRow({ r }: { r: Reaction }) {
  const navigate = useNavigate();
  const del = useWrite('delete', () => `/reactions/${r._id}`);
  const labels = r.types.map((t) => REACTION_LABELS[t]).filter(Boolean).join(', ') || 'Reaction';
  return (
    <li className="flex gap-3 bg-red-50/40 px-4 py-3">
      <div className="w-1 shrink-0 rounded bg-red-700" />
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <div className="text-sm font-medium text-red-900">{labels}</div>
          <span className="chip shrink-0 bg-red-100 text-red-800">Severity {r.severity}/5</span>
        </div>
        <div className="mt-0.5 text-xs text-slate-600">{formatTime(r.time)}</div>
        {r.notes && <div className="mt-0.5 text-xs text-slate-600">{r.notes}</div>}
        {r.types.includes('vomiting') && <VomitEpisodes r={r} />}
        <div className="flex justify-end gap-1">
          <button type="button" aria-label="Edit reaction" className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100" onClick={() => navigate(`/log/reaction?id=${r._id}`)}>
            <Pencil className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label="Delete reaction"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-700"
            onClick={async () => {
              if (!(await confirmDialog({ title: 'Delete this reaction?', body: labels, confirmLabel: 'Delete', danger: true }))) return;
              del.mutate(undefined, { onSuccess: () => toast('Reaction deleted') });
            }}
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>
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

  const first = episodes[0];
  const last = episodes[episodes.length - 1];
  const spanMin = first && last ? Math.round((+new Date(last.time) - +new Date(first.time)) / 60000) : 0;
  const span = spanMin >= 90 ? `${(spanMin / 60).toFixed(1)} h` : `${spanMin} min`;

  const save = async () => {
    const res = (await add.mutateAsync({ time: new Date().toISOString(), note: note.trim() || undefined })) as { queued?: boolean };
    toast(res?.queued ? 'Saved on this phone. Will sync when online.' : `Vomit ${episodes.length + 1} recorded`, res?.queued ? 'queued' : 'ok');
    setNote('');
    setOpen(false);
  };

  return (
    <div className="mt-2 rounded-xl bg-surface p-3 ring-1 ring-red-200">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-semibold">
            {episodes.length === 0 ? 'No vomits recorded' : `Vomited ${episodes.length} time${episodes.length === 1 ? '' : 's'}`}
          </div>
          {episodes.length > 1 && <div className="text-xs text-slate-600">Over {span} · last at {formatTime(last.time)}</div>}
        </div>
        <button type="button" className="btn-primary shrink-0 px-3 text-sm" onClick={() => setOpen(true)}>
          <Plus className="h-5 w-5" /> Vomit
        </button>
      </div>
      {episodes.length > 0 && (
        <ol className="mt-2 flex flex-col divide-y divide-slate-100 text-xs">
          {episodes.map((ep, i) => (
            <li key={ep._id ?? i} className="flex items-center gap-2 py-1">
              <span className="w-5 shrink-0 text-slate-500">{i + 1}.</span>
              <span className="w-[68px] shrink-0 font-medium">{formatTime(ep.time)}</span>
              <span className="min-w-0 flex-1 text-slate-600">{ep.note}</span>
              {ep._id && (
                <button
                  type="button"
                  aria-label={`Remove vomit ${i + 1}`}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-700"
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
          <p className="text-sm text-slate-600">Recorded at the current time, {formatTime(new Date())}.</p>
          <label className="label flex flex-col gap-1.5">
            Note (optional)
            <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Small amount, mostly milk…" />
          </label>
          <button type="button" className="btn-primary" disabled={add.isPending} onClick={save}>
            {add.isPending ? 'Saving…' : 'Add vomit'}
          </button>
        </div>
      </Sheet>
    </div>
  );
}

import { useMemo, useState, type ReactNode } from 'react';
import { Download, Printer } from 'lucide-react';
import { ALLERGEN_LABELS, REACTION_LABELS, itemAllergenStatus, SEVERITY_LABELS, ageText, entryFeedKind, entryStatus, itemKnown, rangeStats, weightChanges, type Entry, type Growth, type RangeDay, type Reaction } from '@mbft/shared';
import { useEntriesBetween, useGrowth, useRangeChoice, useReactions, useSettings } from '@/api/hooks';
import { dayRange, formatDate, formatTime, localDate } from '@/lib/dates';
import { kcal, num, unitLabel } from '@/lib/format';
import { EmptyState, PageHeader, Spinner } from '@/components/ui';
import { RangeControl, choiceDates, spanText, useInsightsScope } from './insights/shared';
import { toast } from '@/components/feedback';

type SectionKey = 'intake' | 'daily' | 'reactions' | 'growth' | 'entries';
const SECTIONS: Array<{ key: SectionKey; label: string; hint: string }> = [
  { key: 'intake', label: 'Intake summary', hint: 'Averages on days with logs, and where calories came from' },
  { key: 'daily', label: 'Day by day table', hint: 'One row per day, gaps left blank' },
  { key: 'reactions', label: 'Reactions', hint: 'Time, symptoms, severity and notes' },
  { key: 'growth', label: 'Growth', hint: 'Weights and lengths you recorded' },
  { key: 'entries', label: 'Every feed and meal (CSV file only)', hint: 'The full log, one line per food' },
];

const STATUS_WORDS = { checked: 'checked', guessed: 'suggested, not checked', unsure: 'not sure', not_recorded: 'not recorded' } as const;
const symptoms = (r: Reaction) => r.types.map((t) => (t === 'other' && r.otherText ? r.otherText : REACTION_LABELS[t])).join(', ');
const stamp = (iso: string) => `${formatDate(localDate(new Date(iso)), { month: 'short', day: 'numeric' })}, ${formatTime(iso)}`;

/** One CSV cell: quoted when needed, and never starting with a character a spreadsheet would run as a formula. */
function cell(v: string | number | undefined): string {
  if (v === undefined) return '';
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s) && typeof v !== 'number') s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const row = (...cells: Array<string | number | undefined>) => cells.map(cell).join(',');

/**
 * A summary to bring to a pediatrician or dietitian: preview first, then print (or save as PDF) or download a CSV.
 * Built on this device from the same totals the rest of the app shows. Nothing is sent anywhere.
 */
export function ReportPage() {
  // The same period and "include today" choice as Insights, kept in the same place, so the summary covers what was just reviewed
  const { choice, setChoice, includeToday, setIncludeToday } = useInsightsScope();
  const [on, setOn] = useState<Record<SectionKey, boolean>>({ intake: true, daily: true, reactions: true, growth: true, entries: false });
  const range = useRangeChoice(choice, choice.kind === 'days' && !includeToday);
  const today = range.data?.today ?? localDate();
  const hasToday = !!range.data?.days.some((d) => d.date === today);
  const dayRows = useMemo(() => (range.data ? (includeToday ? range.data.days : range.data.days.filter((d) => d.date !== today)) : []), [range.data, includeToday, today]);
  const todayIn = includeToday && hasToday;
  // One pair of end dates for the preview, the printout and the CSV file
  const fallback = choiceDates(choice, today);
  const start = dayRows[0]?.date ?? fallback.from ?? fallback.to;
  const end = dayRows[dayRows.length - 1]?.date ?? fallback.to;
  const days = dayRows.length;
  const from = useMemo(() => dayRange(start).from, [start]);
  const to = useMemo(() => dayRange(end).to, [end]);

  const { data: settings } = useSettings();
  const reactions = useReactions(from, to);
  const growth = useGrowth();
  const entries = useEntriesBetween(from, to, on.entries);

  const loading = range.isLoading || reactions.isLoading || growth.isLoading;
  const failed = range.isError || reactions.isError || growth.isError;
  const stats = useMemo(() => (range.data ? rangeStats(dayRows) : undefined), [range.data, dayRows]);
  const growthIn = useMemo(() => [...(growth.data ?? [])].filter((g) => g.date.slice(0, 10) >= start && g.date.slice(0, 10) <= end).sort((a, b) => a.date.localeCompare(b.date)), [growth.data, start, end]);
  const rx = useMemo(() => [...(reactions.data ?? [])].sort((a, b) => a.time.localeCompare(b.time)), [reactions.data]);
  const target = range.data?.showTarget ? range.data.target : undefined;
  const name = settings?.babyName ?? 'Baby';
  const period = `${formatDate(start)} to ${formatDate(end)}`;
  const todayNote = hasToday || choice.kind !== 'custom' ? (todayIn ? 'includes today, which may not be finished' : 'today left out') : undefined;

  const downloadCsv = () => {
    if (!range.data || !stats) return;
    if (on.entries && !entries.data) return toast('The full log is still loading. Try again in a moment.', 'error');
    const out: string[] = [];
    out.push(row('Feeding and growth summary'), row('Name', name), row('Period', period), row('Days in period', days), ...(todayNote ? [row('Today', todayNote)] : []), row('Created', formatDate(localDate())), row('Note', 'Recorded by a parent. Blank cells mean not recorded or not known, never zero.'), '');
    if (on.intake) {
      out.push(row('INTAKE SUMMARY'));
      out.push(row('Days in period', stats.days), row('Days with logs', stats.loggedDays), row('Days with incomplete logs', stats.partialDays), row('Days with no logs', stats.missingDays));
      out.push(row('Average logged kcal per logged day', stats.avgKcal === undefined ? undefined : num(stats.avgKcal)));
      out.push(row('Breast milk kcal (total logged)', num(stats.by.breast_milk)), row('Formula kcal (total logged)', num(stats.by.formula)), row('Solids kcal (total logged)', num(stats.by.solid)));
      out.push(row('Nursing sessions without measured volume', stats.nursingSessions), row('Items with unknown calories', stats.unknownItems));
      if (target) out.push(row('Daily target set by the family (kcal)', target));
      out.push('');
    }
    if (on.daily) {
      out.push(row('DAY BY DAY'), row('Date', 'Status', 'Logged kcal', 'Breast milk kcal', 'Formula kcal', 'Solids kcal', 'Expressed milk ml', 'Formula ml', 'Nursing sessions', 'Unknown items', 'Reactions'));
      for (const d of dayRows) {
        const none = d.status === 'none';
        out.push(
          row(d.date, none ? 'nothing logged' : d.status === 'partial' ? 'incomplete' : 'complete', none ? undefined : num(d.kcal), none ? undefined : num(d.by.breast_milk), none ? undefined : num(d.by.formula), none ? undefined : num(d.by.solid), none ? undefined : num(d.milkMl), none ? undefined : num(d.formulaMl), none ? undefined : d.nursingSessions, none ? undefined : d.unknownItems, d.reactions)
        );
      }
      out.push('');
    }
    if (on.reactions) {
      out.push(row('REACTIONS'), row('Date', 'Time', 'Symptoms', 'Severity (1-5)', 'Severity word', 'Ended', 'Episodes', 'Notes'));
      for (const r of rx) out.push(row(localDate(new Date(r.time)), formatTime(r.time), symptoms(r), r.severity, SEVERITY_LABELS[r.severity], r.endTime ? stamp(r.endTime) : undefined, r.episodes?.length || undefined, r.notes));
      out.push('');
    }
    if (on.growth) {
      out.push(row('GROWTH'), row('Date', 'Weight kg', 'Length cm', 'Notes'));
      for (const g of growthIn) out.push(row(g.date, g.weightKg, g.lengthCm, g.notes));
      out.push('');
    }
    if (on.entries && entries.data) {
      out.push(row('EVERY FEED AND MEAL'), row('Date', 'Time', 'Who', 'Type', 'Food', 'Amount', 'Unit', 'Share eaten', 'kcal eaten', 'Calories known', 'Estimate', 'Allergen tags', 'Allergen tag status when logged'));
      out.push(row('Note', 'Allergen tag status: checked = a person reviewed the tags; suggested = from the food name only; not recorded = logged before status was kept. A blank tag does not show the food is free of allergens.'));
      for (const e of [...entries.data].sort((a, b) => a.time.localeCompare(b.time))) out.push(...entryRows(e));
    }
    const blob = new Blob(['﻿' + out.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `feeding-summary-${start}-to-${end}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('CSV file downloaded to this device');
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="no-print flex flex-col gap-4">
        <PageHeader title="Visit summary" subtitle="The same period as Insights. Preview, then print or download." back="/insights" />
        <section className="card flex flex-col gap-2 p-4" aria-label="Report period">
          <div className="flex flex-wrap items-center gap-2">
            <div className="min-w-[7.5rem] flex-1" aria-live="polite">
              <h2 className="section-title">Report period</h2>
              <p className="num text-[15px] font-semibold leading-tight" data-report-period>{range.data ? `${spanText(start, end)} · ${days} day${days === 1 ? '' : 's'}` : 'Loading…'}</p>
            </div>
            <RangeControl choice={choice} onChange={setChoice} />
          </div>
          {(hasToday || choice.kind !== 'custom') && (
            <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-sm">
              <input type="checkbox" className="h-5 w-5 shrink-0 accent-primary-600" checked={includeToday} onChange={(e) => setIncludeToday(e.target.checked)} />
              <span>Include today <span className="text-slate-600">(it may not be finished)</span></span>
            </label>
          )}
          <p className="hint" data-report-scope>
            {todayNote ? `${todayNote.replace(/^./, (c) => c.toUpperCase())}. ` : ''}This is the period chosen on Insights. Changing it here changes it there too. The preview, the printout and the CSV file all use these dates.
          </p>
        </section>
        <fieldset className="card divide-y divide-slate-100">
          <legend className="sr-only">What to include</legend>
          {SECTIONS.map((s) => (
            <label key={s.key} className="flex min-h-[56px] cursor-pointer items-center gap-3 px-4 py-2">
              <input type="checkbox" className="h-5 w-5 shrink-0 accent-primary-600" checked={on[s.key]} onChange={(e) => setOn({ ...on, [s.key]: e.target.checked })} />
              <span className="min-w-0">
                <span className="block text-[15px] font-semibold">{s.label}</span>
                <span className="block text-[13px] text-slate-600">{s.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <p className="hint">The summary is made on this phone and stays here until you print or share it yourself. It contains health information: check who you send it to.</p>
      </div>

      {loading ? (
        <Spinner label="Building the summary" />
      ) : failed || !range.data || !stats ? (
        <EmptyState title="The summary could not be built" actions={<button type="button" className="btn-secondary" onClick={() => { range.refetch(); reactions.refetch(); growth.refetch(); }}>Try again</button>}>Check the connection to your server.</EmptyState>
      ) : (
        <>
          <h2 className="section-title no-print">Preview</h2>
          <article id="report" aria-label="Summary preview" className="report rounded-2xl bg-[#ffffff] p-5 text-[13px] leading-relaxed text-[#111827] ring-1 ring-slate-200">
            <header className="border-b border-[#d1d5db] pb-3">
              <h1 className="text-xl font-bold leading-tight">Feeding and growth summary</h1>
              <p className="mt-1">
                <strong>{name}</strong>
                {settings?.birthDate ? `, ${ageText(settings.birthDate) ?? ''} (born ${formatDate(settings.birthDate)})` : ''}
              </p>
              <p>{period} · {days} day{days === 1 ? '' : 's'}{todayNote ? ` · ${todayNote}` : ''} · created {formatDate(localDate())}</p>
              <p className="mt-1 text-[#4b5563]">Recorded at home by a parent in a food-tracking app. It lists what was logged. It is not a medical assessment, and gaps mean "not recorded", never "nothing eaten".</p>
            </header>

            {on.intake && (
              <Block title="Intake summary">
                {stats.loggedDays === 0 ? (
                  <p>No feeds or meals were logged in this period.</p>
                ) : (
                  <>
                    <Facts
                      rows={[
                        ['Days with logs', `${stats.loggedDays} of ${stats.days} (${stats.completeDays} with known calories for all logged items, ${stats.partialDays} with a known subtotal, ${stats.missingDays} with nothing logged)`],
                        ['Average logged intake', `${kcal(stats.avgKcal)} kcal per logged day`],
                        ['From breast milk (expressed)', share(stats.by.breast_milk, stats.totalKcal)],
                        ['From formula', share(stats.by.formula, stats.totalKcal)],
                        ['From solids', share(stats.by.solid, stats.totalKcal)],
                        ['Expressed milk', stats.avgMilkMl ? `${Math.round(stats.avgMilkMl)} ml per logged day` : 'None logged'],
                        ['Prepared formula', stats.avgFormulaMl ? `${Math.round(stats.avgFormulaMl)} ml per logged day` : 'None logged'],
                        ['Nursing at the breast', `${stats.nursingSessions} session${stats.nursingSessions === 1 ? '' : 's'}, intake not measured and not included in calories`],
                        ['Items with unknown calories', `${stats.unknownItems}${stats.unknownItems ? ', so totals on those days are a known subtotal. The missing amount is not known' : ''}`],
                        ...(target ? ([['Daily target set by the family', `${target} kcal`]] as Array<[string, string]>) : []),
                      ]}
                    />
                    <p className="mt-2 text-[#4b5563]">Averages use only the days with logs. Breast milk calories use a typical value per ml, not a measurement of this mother's milk.</p>
                  </>
                )}
              </Block>
            )}

            {on.daily && (
              <Block title="Day by day (kcal logged)">
                <DailyTable days={dayRows} />
                <p className="mt-2 text-[#4b5563]">A "+" after a total means some items that day had unknown calories. That total is a known subtotal: how much is missing is not known.</p>
              </Block>
            )}

            {on.reactions && (
              <Block title={`Reactions (${rx.length})`}>
                {rx.length === 0 ? (
                  <p>No reactions were logged in this period.</p>
                ) : (
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="border-b border-[#d1d5db] text-[#4b5563]">
                        <th scope="col" className="py-1 pr-2 font-semibold">When</th>
                        <th scope="col" className="py-1 pr-2 font-semibold">Symptoms</th>
                        <th scope="col" className="py-1 font-semibold">Severity</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rx.map((r) => (
                        <tr key={r._id} className="border-b border-[#e5e7eb] align-top">
                          <td className="num whitespace-nowrap py-1.5 pr-2">{stamp(r.time)}</td>
                          <td className="break-words py-1.5 pr-2">
                            {symptoms(r)}
                            {(r.episodes?.length ?? 0) > 1 ? ` (${r.episodes!.length} episodes)` : ''}
                            {r.endTime ? `. Settled ${stamp(r.endTime)}` : ''}
                            {r.notes ? <span className="block text-[#4b5563]">{r.notes}</span> : null}
                          </td>
                          <td className="py-1.5">{r.severity} of 5, {SEVERITY_LABELS[r.severity]?.toLowerCase()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                <p className="mt-2 text-[#4b5563]">Severity is the parent's own 1 to 5 rating. The app records what was eaten before each reaction but does not identify a cause.</p>
              </Block>
            )}

            {on.growth && (
              <Block title="Growth">
                <GrowthTable rows={growthIn} />
              </Block>
            )}
          </article>

          <div className="no-print flex flex-col gap-2">
            <button type="button" className="btn-primary" onClick={() => window.print()}>
              <Printer className="h-5 w-5" aria-hidden /> Print or save as PDF
            </button>
            <button type="button" className="btn-secondary" onClick={downloadCsv}>
              <Download className="h-5 w-5" aria-hidden /> Download CSV
            </button>
            <p className="hint">To get a PDF, choose "Save as PDF" as the printer in the print screen.</p>
          </div>
        </>
      )}
    </div>
  );
}

const share = (part: number, total: number) => (total > 0 ? `${Math.round((part / total) * 100)}% of logged calories (${Math.round(part)} kcal in total)` : 'None logged');

function entryRows(e: Entry): string[] {
  const date = localDate(new Date(e.time));
  const time = formatTime(e.time);
  const kind = entryFeedKind(e);
  const type = { breast_milk: 'Breast milk', formula: 'Formula', nursing: 'Nursing', solid: 'Solid meal', mom: "Mom's meal" }[kind];
  if (e.kind === 'nursing') {
    const n = e.nursing;
    const desc = [n?.side ? `${n.side} side` : undefined, n?.minutes ? `${n.minutes} min` : undefined].filter(Boolean).join(' ');
    return [row(date, time, e.who, type, `Nursing ${desc}`.trim(), n?.volumeMl, n?.volumeMl ? 'ml' : undefined, undefined, entryStatus(e) === 'complete' && n?.volumeMl ? num(e.totalKcal) : undefined, n?.volumeMl ? 'yes' : 'no, volume not measured', n?.volumeMl ? 'yes' : undefined)];
  }
  return e.items.map((it) => {
    const g = e.groups?.[it.group ?? 0];
    const fraction = g ? g.fraction : e.fractionEaten;
    const known = itemKnown(it);
    return row(date, time, e.who, type, it.foodName, num(it.qty, 3), unitLabel(it.unit), fraction === undefined ? undefined : num(fraction, 3), known ? num(it.kcal * (fraction ?? 1)) : undefined, known ? 'yes' : 'no', it.estimated ? 'yes' : undefined, it.allergens.map((a) => ALLERGEN_LABELS[a]).join('; '), STATUS_WORDS[itemAllergenStatus(it)]);
  });
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-4 break-inside-avoid-page">
      <h2 className="mb-1.5 text-[15px] font-bold">{title}</h2>
      {children}
    </section>
  );
}

function Facts({ rows }: { rows: Array<[string, string]> }) {
  return (
    <dl>
      {rows.map(([k, v]) => (
        <div key={k} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3 border-b border-[#e5e7eb] py-1">
          <dt className="text-[#4b5563]">{k}</dt>
          <dd className="num font-medium">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function DailyTable({ days }: { days: RangeDay[] }) {
  // Runs of days with nothing logged become one line, so a month of gaps does not bury the days that have data
  const rows: Array<{ day: RangeDay } | { from: string; to: string; count: number; reactions: number }> = [];
  for (const d of days) {
    const last = rows[rows.length - 1];
    if (d.status !== 'none') rows.push({ day: d });
    else if (last && 'count' in last) Object.assign(last, { to: d.date, count: last.count + 1, reactions: last.reactions + d.reactions });
    else rows.push({ from: d.date, to: d.date, count: 1, reactions: d.reactions });
  }
  const short = (d: string) => formatDate(d, { month: 'short', day: 'numeric' });
  return (
    <table className="num w-full border-collapse text-left text-[12px]">
      <thead>
        <tr className="border-b border-[#d1d5db] text-[#4b5563]">
          <th scope="col" className="py-1 pr-1 font-semibold">Day</th>
          <th scope="col" className="py-1 pr-1 text-right font-semibold">kcal</th>
          <th scope="col" className="py-1 pr-1 text-right font-semibold">Milk</th>
          <th scope="col" className="py-1 pr-1 text-right font-semibold">Formula</th>
          <th scope="col" className="py-1 text-right font-semibold">Solids</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          if ('count' in r)
            return (
              <tr key={r.from} className="border-b border-[#e5e7eb] text-[#4b5563]">
                <th scope="row" className="whitespace-nowrap py-1 pr-1 font-medium">{r.count === 1 ? short(r.from) : `${short(r.from)} to ${short(r.to)}`}</th>
                <td colSpan={4} className="py-1 text-right">
                  Nothing logged{r.count > 1 ? ` (${r.count} days)` : ''}{r.reactions ? `, ${r.reactions} reaction${r.reactions === 1 ? '' : 's'}` : ''}
                </td>
              </tr>
            );
          const d = r.day;
          const notes = [d.status === 'partial' ? `incomplete, ${d.unknownItems} item${d.unknownItems === 1 ? '' : 's'} unknown` : '', d.nursingSessions ? `${d.nursingSessions} nursing, not measured` : '', d.reactions ? `${d.reactions} reaction${d.reactions === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ');
          return (
            <tr key={d.date} className="border-b border-[#e5e7eb] align-top">
              <th scope="row" className="py-1 pr-1 font-medium">
                <span className="whitespace-nowrap">{formatDate(d.date, { weekday: 'short', month: 'short', day: 'numeric' })}</span>
                {notes && <span className="block font-normal text-[#4b5563]">{notes}</span>}
              </th>
              <td className="py-1 pr-1 text-right font-semibold">{kcal(d.kcal)}{d.status === 'partial' ? '+' : ''}</td>
              <td className="py-1 pr-1 text-right">{kcal(d.by.breast_milk)}</td>
              <td className="py-1 pr-1 text-right">{kcal(d.by.formula)}</td>
              <td className="py-1 text-right">{kcal(d.by.solid)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function GrowthTable({ rows }: { rows: Growth[] }) {
  if (rows.length === 0) return <p>No weight or length was recorded in this period.</p>;
  const changes = weightChanges(rows);
  const weights = rows.filter((g) => g.weightKg);
  const overall = weights.length > 1 ? weightChanges([weights[0], weights[weights.length - 1]])[0] : undefined;
  return (
    <>
      <table className="num w-full border-collapse text-left">
        <thead>
          <tr className="border-b border-[#d1d5db] text-[#4b5563]">
            <th scope="col" className="py-1 pr-2 font-semibold">Date</th>
            <th scope="col" className="py-1 pr-2 text-right font-semibold">Weight</th>
            <th scope="col" className="py-1 pr-2 text-right font-semibold">Length</th>
            <th scope="col" className="py-1 text-right font-semibold">Change</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((g) => {
            const c = changes.find((x) => x.to === g.date);
            return (
              <tr key={g._id} className="border-b border-[#e5e7eb]">
                <th scope="row" className="whitespace-nowrap py-1 pr-2 font-medium">{formatDate(g.date)}</th>
                <td className="py-1 pr-2 text-right">{g.weightKg ? `${g.weightKg} kg` : '–'}</td>
                <td className="py-1 pr-2 text-right">{g.lengthCm ? `${g.lengthCm} cm` : '–'}</td>
                <td className="py-1 text-right">{c && g.weightKg ? `${c.grams >= 0 ? '+' : '−'}${Math.abs(Math.round(c.grams))} g / ${c.days} d` : '–'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {overall ? (
        <p className="mt-2">Over the {overall.days} days between the first and last weight: {overall.grams >= 0 ? '+' : '−'}{Math.abs(Math.round(overall.grams))} g, an average of {num(overall.gramsPerDay)} g per day.</p>
      ) : (
        <p className="mt-2 text-[#4b5563]">One weight in this period, so no change can be worked out.</p>
      )}
      <p className="mt-1 text-[#4b5563]">Change is since the previous weight. Home measurements. No percentiles are calculated.</p>
    </>
  );
}

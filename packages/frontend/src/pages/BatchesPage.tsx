import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CookingPot, Plus, Trash2 } from 'lucide-react';
import { batchBalance, type Batch } from '@mbft/shared';
import { apiClient, apiGet, getErrorMessage } from '@/api/client';
import { keys } from '@/api/hooks';
import { EmptyState, ErrorText, Field, PageHeader, Sheet, Skeleton } from '@/components/ui';
import { confirmDialog, toast } from '@/components/feedback';
import { formatDate, formatTime, fromLocalInput, localDate, toLocalInput } from '@/lib/dates';
import { num, parseAmount, unitLabel } from '@/lib/format';

export const useBatches = () => useQuery({ queryKey: keys.batches, queryFn: () => apiGet<Batch[]>('/batches') });

const when = (iso: string) => {
  const d = new Date(iso);
  return `${localDate(d) === localDate() ? 'Today' : formatDate(localDate(d), { month: 'short', day: 'numeric' })}, ${formatTime(d)}`;
};

/**
 * Prepared batches: food made once with a measured amount and eaten over several feedings.
 * Making a batch counts nothing. Each portion logged from it is an ordinary entry at its own time.
 */
export function BatchesPage() {
  const qc = useQueryClient();
  const { data, isLoading, isError, refetch } = useBatches();
  const [portion, setPortion] = useState<Batch | null>(null);
  const [discard, setDiscard] = useState<Batch | null>(null);

  const refresh = () => {
    for (const k of [keys.batches, ['day'], keys.days, keys.entries]) qc.invalidateQueries({ queryKey: k as unknown[] });
  };

  const remove = async (b: Batch) => {
    const n = b.portions?.length ?? 0;
    const ok = await confirmDialog({
      title: `Remove “${b.name}”?`,
      body: n > 0 ? `The ${n} portion${n === 1 ? '' : 's'} already logged from it stay in the timeline. Only the batch record is removed.` : 'Nothing was logged from this batch, so no day changes.',
      confirmLabel: 'Remove batch',
      danger: true,
    });
    if (!ok) return;
    try {
      await apiClient.delete(`/batches/${b._id}`);
      toast('Batch removed');
      refresh();
    } catch (e) {
      toast(getErrorMessage(e), 'error');
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title="Prepared batches" subtitle="Food made once and eaten over several feedings" back="/" />

      {isLoading && <Skeleton className="h-40" />}
      {isError && (
        <EmptyState title="Batches could not be loaded" actions={<button type="button" className="btn-secondary" onClick={() => refetch()}>Try again</button>}>
          Check the connection to your server.
        </EmptyState>
      )}
      {data && data.length === 0 && (
        <EmptyState icon={<CookingPot className="h-7 w-7" aria-hidden />} title="No prepared batches yet" actions={<Link to="/log/meal" className="btn-primary">Start a solid meal</Link>}>
          Build the food in the solid meal screen, then choose “Save as a prepared batch”. Nothing is counted until you log a portion from it.
        </EmptyState>
      )}

      {data?.map((b) => {
        const { logged, discarded, remaining } = batchBalance(b);
        const u = unitLabel(b.yield.unit);
        const perUnit = b.yield.qty > 0 ? b.wholeKcal / b.yield.qty : 0;
        return (
          <section key={b._id} className="card flex flex-col gap-3 p-4" aria-label={b.name} data-batch>
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <h2 className="text-[17px] font-semibold leading-snug">{b.name}</h2>
                <p className="text-[13px] text-slate-600">Prepared {when(b.preparedAt)}</p>
              </div>
              <button type="button" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100" aria-label={`Remove batch ${b.name}`} onClick={() => remove(b)}>
                <Trash2 className="h-5 w-5" aria-hidden />
              </button>
            </div>

            <dl className="grid grid-cols-3 gap-2 text-center">
              {[
                ['Prepared', b.yield.qty],
                ['Logged', logged],
                ['Remaining*', remaining],
              ].map(([label, v]) => (
                <div key={label as string} className="rounded-xl bg-slate-100 px-2 py-2">
                  <dt className="text-[13px] text-slate-600">{label}</dt>
                  <dd className="num text-lg font-bold leading-tight">
                    {num(v as number, 2)} <span className="text-[13px] font-medium text-slate-600">{u}</span>
                  </dd>
                </div>
              ))}
            </dl>
            <p className="text-[13px] leading-snug text-slate-600">
              {b.kcalStatus === 'unknown'
                ? 'Calories for this batch are not known.'
                : `Whole batch ${num(b.wholeKcal, 0)} kcal${b.kcalStatus === 'partial' ? ' known so far (some ingredients have no calories)' : ''}, about ${num(perUnit, 1)} kcal per ${u}.`}
              {discarded > 0 && ` ${num(discarded, 2)} ${u} recorded as thrown away.`}
            </p>

            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-primary flex-1" disabled={remaining <= 0} onClick={() => setPortion(b)}>
                <Plus className="h-4 w-4" aria-hidden /> Log a portion
              </button>
              <button type="button" className="btn-secondary" disabled={remaining <= 0} onClick={() => setDiscard(b)}>
                Thrown away
              </button>
            </div>
            {remaining <= 0 && <p className="text-[13px] text-slate-600">Everything prepared is accounted for.</p>}

            {(b.portions?.length ?? 0) > 0 && (
              <div>
                <h3 className="eyebrow mb-1">Portions logged</h3>
                <ul className="divide-y divide-slate-200">
                  {b.portions!.map((p) => (
                    <li key={p.entryId} className="flex items-center gap-2 py-2 text-[15px]">
                      <span className="flex-1">{when(p.time)}</span>
                      <span className="num text-slate-700">
                        {num(p.qty, 2)} {u}
                      </span>
                      <span className="num w-16 text-right font-medium">{b.kcalStatus === 'unknown' ? '? kcal' : `${num(p.kcal, 0)} kcal`}</span>
                      <Link to={`/log/meal?id=${p.entryId}`} className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg px-2 text-[13px] font-medium text-primary-700 hover:bg-slate-100" aria-label={`Edit the portion from ${when(p.time)}`}>
                        Edit
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        );
      })}

      {data && data.length > 0 && (
        <p className="text-[13px] leading-snug text-slate-600">
          * Remaining is a bookkeeping balance: prepared, minus logged, minus thrown away. It is not a food-safety indicator and does not say whether food is still good to serve.
        </p>
      )}

      <PortionSheet batch={portion} onClose={() => setPortion(null)} onDone={refresh} />
      <DiscardSheet batch={discard} onClose={() => setDiscard(null)} onDone={refresh} />
    </div>
  );
}

function PortionSheet({ batch, onClose, onDone }: { batch: Batch | null; onClose: () => void; onDone: () => void }) {
  return (
    <Sheet open={!!batch} onClose={onClose} title="Log a portion" subtitle={batch?.name}>
      {batch && <PortionForm key={batch._id} batch={batch} onClose={onClose} onDone={onDone} />}
    </Sheet>
  );
}

function PortionForm({ batch, onClose, onDone }: { batch: Batch; onClose: () => void; onDone: () => void }) {
  const { remaining } = batchBalance(batch);
  const u = unitLabel(batch.yield.unit);
  const [qty, setQty] = useState('');
  const [time, setTime] = useState(toLocalInput());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [clientId] = useState(() => crypto.randomUUID());
  const n = parseAmount(qty);
  const over = n !== undefined && n > remaining + 1e-9;
  const valid = n !== undefined && n > 0 && !over;
  const kcalNow = valid && batch.yield.qty > 0 ? (batch.wholeKcal * n) / batch.yield.qty : undefined;

  const save = async () => {
    if (!valid) return;
    setBusy(true);
    setError('');
    try {
      await apiClient.post(`/batches/${batch._id}/portions`, { qty: n, time: fromLocalInput(time), clientId });
      toast(`Logged ${num(n, 2)} ${u} of ${batch.name}`);
      onDone();
      onClose();
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <Field label={`Amount eaten (${u})`} hint={`${num(remaining, 2)} ${u} left in this batch.`} error={over ? `Only ${num(remaining, 2)} ${u} is left in this batch.` : undefined}>
        <input className="input num h-12" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="2" autoFocus />
      </Field>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Quick portion amounts">
        {[0.5, 1, 1.5, 2, 3].filter((v) => v <= remaining).map((v) => (
          <button key={v} type="button" className="num min-h-[44px] min-w-[44px] rounded-xl bg-elevated px-3 text-sm font-semibold ring-1 ring-slate-200" onClick={() => setQty(String(v))}>
            {v === 0.5 ? '½' : v}
          </button>
        ))}
        <button type="button" className="min-h-[44px] rounded-xl bg-elevated px-3 text-sm font-semibold ring-1 ring-slate-200" onClick={() => setQty(String(remaining))}>
          All that is left
        </button>
      </div>
      <Field label="Time eaten">
        <input type="datetime-local" className="input h-12" value={time} max={toLocalInput(new Date(Date.now() + 5 * 60000))} onChange={(e) => setTime(e.target.value)} />
      </Field>
      <p className="text-[15px]" aria-live="polite">
        {kcalNow !== undefined
          ? batch.kcalStatus === 'unknown'
            ? 'Calories for this batch are not known, so this portion is logged without calories.'
            : `This portion counts ${num(kcalNow, 1)} kcal${batch.kcalStatus === 'partial' ? ' from the ingredients with known calories' : ''}.`
          : 'Enter how much was eaten to see the calories.'}
      </p>
      <ErrorText>{error}</ErrorText>
      <button type="button" className="btn-primary w-full" disabled={!valid || busy} onClick={save}>
        {busy ? 'Logging…' : 'Log this portion'}
      </button>
    </div>
  );
}

function DiscardSheet({ batch, onClose, onDone }: { batch: Batch | null; onClose: () => void; onDone: () => void }) {
  return (
    <Sheet open={!!batch} onClose={onClose} title="Thrown away or spilled" subtitle={batch?.name}>
      {batch && <DiscardForm key={batch._id} batch={batch} onClose={onClose} onDone={onDone} />}
    </Sheet>
  );
}

function DiscardForm({ batch, onClose, onDone }: { batch: Batch; onClose: () => void; onDone: () => void }) {
  const { remaining } = batchBalance(batch);
  const u = unitLabel(batch.yield.unit);
  const [qty, setQty] = useState(String(remaining));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const n = parseAmount(qty);
  const over = n !== undefined && n > remaining + 1e-9;
  const valid = n !== undefined && n > 0 && !over;
  const save = async () => {
    if (!valid) return;
    setBusy(true);
    setError('');
    try {
      await apiClient.post(`/batches/${batch._id}/discards`, { qty: n });
      toast(`Recorded ${num(n, 2)} ${u} as thrown away`);
      onDone();
      onClose();
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-4">
      <Field label={`Amount not eaten (${u})`} hint="This counts no calories. It only keeps the balance of the batch honest." error={over ? `Only ${num(remaining, 2)} ${u} is left in this batch.` : undefined}>
        <input className="input num h-12" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} />
      </Field>
      <ErrorText>{error}</ErrorText>
      <button type="button" className="btn-primary w-full" disabled={!valid || busy} onClick={save}>
        {busy ? 'Saving…' : 'Record as thrown away'}
      </button>
    </div>
  );
}

import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle } from 'lucide-react';
import { MAX_KCAL_PER_100G, type Allergen, type EnergyFlag, type Food, type Unit } from '@mbft/shared';
import { apiClient, apiGet, getErrorMessage, type ApiResponse } from '@/api/client';
import { keys } from '@/api/hooks';
import { num, parseAmount, unitLabel } from '@/lib/format';
import { AllergenChips, Badge, Disclosure, EmptyState, ErrorText, Field, Spinner } from '@/components/ui';

interface UsdaHit {
  fdcId: number;
  description: string;
  dataType: string;
  brandOwner?: string;
  kcalPer100g?: number;
  energyNeedsReview?: boolean;
}
interface UsdaPreview {
  fdcId: number;
  name: string;
  kcalPer100g?: number;
  gramsPer: Partial<Record<Unit, number>>;
  allergens: Allergen[];
  alreadyImported?: string;
  energyFlags?: EnergyFlag[];
  energyNeedsReview?: boolean;
  source?: {
    kcalPer100g?: number;
    kjPer100g?: number;
    kcalNutrientId?: number;
    fatG?: number;
    carbG?: number;
    proteinG?: number;
    servingSize?: number;
    servingSizeUnit?: string;
    householdServing?: string;
    labelKcalPerServing?: number;
  };
}

/**
 * USDA search, then a read-only preview. A food is added only by the Import button.
 * Only the words typed in the search box are sent to USDA: never a meal, a date or anything about the baby.
 * Rendered inside whichever sheet opens it (the Foods tab, or the meal's ingredient picker).
 */
export function UsdaLookup({ query, onImported, onOpenExisting }: { query: string; onImported: (f: Food) => void; onOpenExisting?: (id: string) => void }) {
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [asked, setAsked] = useState('');
  const [hits, setHits] = useState<UsdaHit[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [picked, setPicked] = useState<UsdaHit>();
  const [verified, setVerified] = useState('');

  const search = async (text: string) => {
    const t = text.trim();
    if (!t) return;
    setBusy(true);
    setError(undefined);
    setPicked(undefined);
    try {
      setHits(await apiGet<UsdaHit[]>('/foods/usda/search', { q: t }));
      setAsked(t);
    } catch (e) {
      setHits(undefined);
      setError(getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  // Opened with words already typed elsewhere: carry them over and search straight away
  useEffect(() => {
    setQ(query);
    setHits(undefined);
    setPicked(undefined);
    setError(undefined);
    if (query.trim()) void search(query);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const preview = useQuery({
    queryKey: ['usda-preview', picked?.fdcId],
    queryFn: () => apiGet<UsdaPreview>(`/foods/usda/${picked!.fdcId}`),
    enabled: !!picked,
    staleTime: 5 * 60_000,
    retry: false,
  });

  const d = preview.data;
  const needsReview = !!d?.energyNeedsReview;
  const typed = verified.trim() === '' ? undefined : parseAmount(verified);
  const verifiedOk = typed !== undefined && typed >= 0 && typed <= MAX_KCAL_PER_100G;
  const verifiedError = verified.trim() !== '' && !verifiedOk ? `Enter calories per 100 g between 0 and ${MAX_KCAL_PER_100G}.` : undefined;

  const importPicked = async () => {
    if (!picked || busy || !d) return;
    if (needsReview && !verifiedOk) return;
    setBusy(true);
    setError(undefined);
    try {
      const res = await apiClient.post<ApiResponse<Food>>('/foods/usda/import', { fdcId: picked.fdcId, aliases: [], ...(needsReview ? { verifiedKcalPer100g: typed } : {}) });
      await qc.invalidateQueries({ queryKey: keys.foods });
      onImported({ ...res.data.data, _id: String(res.data.data._id) });
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const portions = d ? (Object.entries(d.gramsPer) as Array<[Unit, number]>) : [];
  const blocking = d?.energyFlags?.filter((f) => f.blocking) ?? [];
  const notes = d?.energyFlags?.filter((f) => !f.blocking) ?? [];
  const src = d?.source;

  if (picked) {
    return (
      <div className="flex flex-col gap-3" data-usda-review>
        <div className="card p-3">
          <p className="break-words text-[15px] font-semibold leading-snug">{picked.description}</p>
          <p className="text-[13px] text-slate-600">{picked.brandOwner ?? picked.dataType} · USDA result, check before importing</p>
        </div>
        {preview.isLoading ? (
          <Spinner label="Getting the details" />
        ) : preview.isError || !d ? (
          <ErrorText>{getErrorMessage(preview.error)}</ErrorText>
        ) : (
          <>
            <dl className="card divide-y divide-slate-100 text-sm">
              <div className="flex justify-between gap-3 px-3 py-2.5">
                <dt className="text-slate-600">{needsReview ? 'Calories as USDA lists them' : 'Calories'}</dt>
                <dd className="num text-right font-semibold">{d.kcalPer100g !== undefined ? `${num(d.kcalPer100g)} kcal / 100 g` : 'Not listed'}</dd>
              </div>
              <div className="flex justify-between gap-3 px-3 py-2.5">
                <dt className="text-slate-600">Portion weights</dt>
                <dd className="num text-right font-semibold">{portions.length ? portions.map(([u, g]) => `1 ${unitLabel(u)} = ${num(g)} g`).join(', ') : 'None listed'}</dd>
              </div>
              <div className="flex justify-between gap-3 px-3 py-2.5">
                <dt className="text-slate-600">Allergens</dt>
                <dd className="text-right">{d.allergens.length ? <AllergenChips allergens={d.allergens} tone="inferred" detail className="justify-end" /> : <span className="font-semibold">None suggested</span>}</dd>
              </div>
            </dl>
            {needsReview && (
              <div role="alert" data-energy-review className="flex flex-col gap-2 rounded-2xl bg-amber-50 p-3.5 text-amber-900">
                <p className="flex items-center gap-2 text-[15px] font-semibold">
                  <AlertCircle className="h-5 w-5 shrink-0" aria-hidden /> Energy value needs review
                </p>
                {blocking.map((f) => (
                  <p key={f.code} className="text-[13px]">{f.message}</p>
                ))}
                <p className="text-[13px]">The app does not convert or correct this value. It can be imported only with the calories you read from the package.</p>
              </div>
            )}
            {notes.map((f) => (
              <p key={f.code} className="hint" role="note">{f.message}</p>
            ))}
            {src && (
              <Disclosure summary="View source details" defaultOpen={false}>
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 pb-1 text-[13px] text-slate-700" data-usda-source>
                  <dt className="text-slate-600">Energy, kcal</dt>
                  <dd className="num">{src.kcalPer100g !== undefined ? `${num(src.kcalPer100g, 1)} kcal per 100 g (USDA nutrient ${src.kcalNutrientId}, unit kcal)` : 'Not listed'}</dd>
                  <dt className="text-slate-600">Energy, kJ</dt>
                  <dd className="num">{src.kjPer100g !== undefined ? `${num(src.kjPer100g, 1)} kJ per 100 g` : 'Not listed'}</dd>
                  <dt className="text-slate-600">Fat</dt>
                  <dd className="num">{src.fatG !== undefined ? `${num(src.fatG, 1)} g per 100 g` : 'Not listed'}</dd>
                  <dt className="text-slate-600">Carbohydrate</dt>
                  <dd className="num">{src.carbG !== undefined ? `${num(src.carbG, 1)} g per 100 g` : 'Not listed'}</dd>
                  <dt className="text-slate-600">Protein</dt>
                  <dd className="num">{src.proteinG !== undefined ? `${num(src.proteinG, 1)} g per 100 g` : 'Not listed'}</dd>
                  <dt className="text-slate-600">Serving</dt>
                  <dd className="num">{src.servingSize !== undefined ? `${num(src.servingSize, 1)} ${src.servingSizeUnit ?? ''}${src.householdServing ? ` (${src.householdServing})` : ''}` : 'Not listed'}</dd>
                  <dt className="text-slate-600">Label calories</dt>
                  <dd className="num">{src.labelKcalPerServing !== undefined ? `${num(src.labelKcalPerServing, 1)} per serving, as filed with USDA` : 'Not listed'}</dd>
                  <dt className="text-slate-600">Record</dt>
                  <dd className="num">FoodData Central #{d.fdcId}</dd>
                </dl>
              </Disclosure>
            )}
            {needsReview && !d.alreadyImported && (
              <Field label="Calories per 100 g from the product label" error={verifiedError} hint="Leave this empty if you do not have the package. Unchecked energy stays out of your foods: nothing is guessed.">
                <input className="input num" inputMode="decimal" value={verified} onChange={(e) => setVerified(e.target.value)} placeholder="Not verified" aria-invalid={!!verifiedError || undefined} />
              </Field>
            )}
            <p className="hint">
              {portions.length === 0 ? 'USDA lists no spoon or cup weight for this food, so you will log it in grams or add a weight yourself. ' : ''}
              Allergens are suggested from the name and stay marked as not checked until you review them.
            </p>
            {d.alreadyImported && <p className="rounded-xl bg-primary-100 px-3 py-2.5 text-[13px] text-primary-800">This food is already in your library.</p>}
          </>
        )}
        <ErrorText>{error}</ErrorText>
        <div className="flex gap-2">
          <button type="button" className="btn-secondary flex-1" onClick={() => { setPicked(undefined); setVerified(''); }}>Back to results</button>
          {d?.alreadyImported && onOpenExisting ? (
            <button type="button" className="btn-primary flex-[1.3]" onClick={() => onOpenExisting(d.alreadyImported!)}>Open it</button>
          ) : (
            <button type="button" className="btn-primary flex-[1.3]" disabled={busy || !d || !!d.alreadyImported || (needsReview && !verifiedOk)} aria-busy={busy} onClick={importPicked}>
              {busy ? 'Importing…' : d?.alreadyImported ? 'Already in your foods' : needsReview ? (verifiedOk ? 'Import with the label value' : 'Review required') : 'Import this food'}
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <>
      <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); void search(q); }}>
        <label className="label flex min-w-0 flex-1 flex-col gap-1.5">
          Food to look up
          <input data-autofocus className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. barley baby cereal" autoComplete="off" enterKeyHint="search" />
        </label>
        <button type="submit" className="btn-primary shrink-0" disabled={busy || !q.trim()}>Search</button>
      </form>
      <div className="mt-3 flex flex-col gap-3">
        <ErrorText>{error}</ErrorText>
        {error && <button type="button" className="btn-secondary self-start" onClick={() => search(q)}>Try again</button>}
        {busy && <Spinner label="Searching USDA" />}
        {hits && !busy && hits.length === 0 && <EmptyState title={`USDA has no match for “${asked}”`}>Try fewer or simpler words, or add the food from its label instead.</EmptyState>}
        {hits && !busy && hits.length > 0 && (
          <>
            <p className="hint" role="status">{hits.length} result{hits.length === 1 ? '' : 's'} for “{asked}”. Tap one to see it.</p>
            <ul className="card divide-y divide-slate-100 overflow-hidden">
              {hits.map((h) => (
                <li key={h.fdcId}>
                  <button type="button" className="flex min-h-[56px] w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-slate-100" onClick={() => { setVerified(''); setPicked(h); }}>
                    <span className="min-w-0 break-words text-sm font-medium">
                      {h.description}
                      <span className="block text-[13px] font-normal text-slate-600">{h.brandOwner ?? h.dataType}</span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-0.5">
                      <span className="num text-[13px] text-slate-600">{h.kcalPer100g !== undefined ? `${Math.round(h.kcalPer100g)} kcal/100 g` : ''}</span>
                      {h.energyNeedsReview && <Badge tone="warn">Check energy</Badge>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bookmark, ChevronRight, Copy, Pencil, Plus, ScanBarcode, Search, Star, Trash2, X } from 'lucide-react';
import { UNITS, foodCategory, foodPrep, isEstimatedFood, matchScore, parseMealText, type Allergen, type BarcodeLookup, type Food, type SavedMeal, type Unit, type Who } from '@mbft/shared';
import { apiClient, apiGet, getErrorMessage, type ApiResponse } from '@/api/client';
import { keys, useFoods, useRecentEntries, useSavedMeals } from '@/api/hooks';
import { dateQuery, useSelectedDate } from '@/lib/appState';
import { formatDate } from '@/lib/dates';
import { num, parseAmount, unitLabel } from '@/lib/format';
import { cn } from '@/lib/utils';
import { FoodForm, type FoodFormProps } from '@/components/FoodForm';
import { BarcodeScanner, productToInitial } from '@/components/BarcodeScanner';
import { AllergenChips, Badge, EmptyState, ErrorText, Field, PageHeader, Segmented, Sheet, Skeleton, Spinner, Tabs } from '@/components/ui';
import { confirmDialog, toast } from '@/components/feedback';

type Tab = 'all' | 'favorites' | 'recent' | 'meals';
const TABS: Tab[] = ['all', 'favorites', 'recent', 'meals'];

interface UsdaHit {
  fdcId: number;
  description: string;
  dataType: string;
  brandOwner?: string;
  kcalPer100g?: number;
}
interface UsdaPreview {
  fdcId: number;
  name: string;
  kcalPer100g: number;
  gramsPer: Partial<Record<Unit, number>>;
  allergens: Allergen[];
  alreadyImported?: string;
}

const sourceText = (f: Food) =>
  f.source === 'usda' ? 'USDA' : f.source === 'barcode' ? 'Scanned' : f.source === 'custom' ? 'Added by you' : 'Starter list';

export function FoodsPage() {
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const tab = (TABS.includes(params.get('tab') as Tab) ? params.get('tab') : 'all') as Tab;
  const setTab = (t: Tab) => setParams(t === 'all' ? {} : { tab: t }, { replace: true });
  const { data: foods = [], isLoading, isError, refetch } = useFoods();
  const { data: recent = [] } = useRecentEntries(14);
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<Food | 'new'>();
  const [newInitial, setNewInitial] = useState<FoodFormProps['initial']>();
  const [usda, setUsda] = useState<string>();
  const [scanOpen, setScanOpen] = useState(false);

  const openNew = (initial?: FoodFormProps['initial']) => {
    setNewInitial(initial);
    setEdit('new');
  };

  // Deep link from the formula screen: open a blank formula form. Opening it saves nothing.
  useEffect(() => {
    if (params.get('new') === 'formula') {
      openNew({ category: 'formula', prep: 'prepared' });
      setParams({}, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onScanned = (r: BarcodeLookup) => {
    setScanOpen(false);
    if (r.found === 'food') return setEdit({ ...r.food, _id: String(r.food._id) });
    openNew(productToInitial(r.product));
  };

  const term = q.trim().toLowerCase();
  const recentIds = useMemo(() => {
    const ids: string[] = [];
    for (const e of recent) for (const it of e.items) if (it.foodId && !ids.includes(it.foodId)) ids.push(it.foodId);
    return ids;
  }, [recent]);

  const list = useMemo(() => {
    let base = foods;
    if (tab === 'favorites') base = foods.filter((f) => f.favorite);
    if (tab === 'recent') base = recentIds.map((id) => foods.find((f) => f._id === id)).filter((f): f is Food => !!f);
    if (term) base = base.filter((f) => [f.name, ...f.aliases].some((n) => n.toLowerCase().includes(term) || matchScore(term, n) >= 0.5));
    if (tab === 'all' && !term) base = [...base].sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite) || a.name.localeCompare(b.name));
    return base;
  }, [foods, tab, term, recentIds]);

  const toggleFavorite = async (f: Food) => {
    try {
      await apiClient.put(`/foods/${f._id}`, { favorite: !f.favorite });
      qc.invalidateQueries({ queryKey: keys.foods });
    } catch (e) {
      toast(getErrorMessage(e), 'error');
    }
  };

  const removeFood = async (f: Food) => {
    if (!(await confirmDialog({ title: `Delete ${f.name}?`, body: 'Meals already logged keep their calories. Saved meals that use it will ask for a food next time.', confirmLabel: 'Delete', danger: true }))) return;
    try {
      await apiClient.delete(`/foods/${f._id}`);
      setEdit(undefined);
      qc.invalidateQueries({ queryKey: keys.foods });
      toast('Food deleted');
    } catch (e) {
      toast(getErrorMessage(e), 'error');
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Foods"
        subtitle="Your foods, formulas and saved meals"
        right={
          <button type="button" className="icon-btn text-slate-900" aria-label="Scan a package" onClick={() => setScanOpen(true)}>
            <ScanBarcode className="h-6 w-6" />
          </button>
        }
      />

      <Tabs
        label="Show"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'all', label: 'All' },
          { value: 'favorites', label: 'Favourites' },
          { value: 'recent', label: 'Recent' },
          { value: 'meals', label: 'Meals' },
        ]}
      />

      {tab === 'meals' ? (
        <SavedMeals />
      ) : (
        <>
          <div className="relative">
            <label htmlFor="food-search" className="sr-only">Search foods</label>
            <Search className="pointer-events-none absolute left-3.5 top-3.5 h-5 w-5 text-slate-500" aria-hidden />
            <input id="food-search" className="input pl-11 pr-12" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a food or brand" autoComplete="off" enterKeyHint="search" />
            {q && (
              <button type="button" aria-label="Clear search" className="icon-btn absolute right-0.5 top-0.5" onClick={() => setQ('')}>
                <X className="h-5 w-5" />
              </button>
            )}
          </div>

          {isLoading ? (
            <div className="flex flex-col gap-2" role="status" aria-label="Loading foods">
              {[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-16 rounded-2xl" />)}
            </div>
          ) : isError ? (
            <EmptyState title="Foods could not be loaded" actions={<button type="button" className="btn-secondary" onClick={() => refetch()}>Try again</button>}>Check the connection to your server.</EmptyState>
          ) : list.length > 0 ? (
            <>
              <p className="hint -mb-2" role="status">
                {term ? `${list.length} of your foods match` : tab === 'favorites' ? `${list.length} favourite${list.length === 1 ? '' : 's'}` : tab === 'recent' ? 'Used in the last 14 days, newest first' : `${list.length} foods`}
              </p>
              <ul className="flex flex-col gap-2">
                {list.map((f) => (
                  <FoodRow key={f._id} food={f} onOpen={() => setEdit(f)} onFavorite={() => toggleFavorite(f)} />
                ))}
              </ul>
            </>
          ) : term ? (
            <EmptyState icon={<Search className="h-5 w-5" aria-hidden />} title={`None of your foods match “${q.trim()}”`}>
              Look for it in the USDA database, scan the package, or add it from the label. Nothing is added until you choose to.
            </EmptyState>
          ) : tab === 'favorites' ? (
            <EmptyState icon={<Star className="h-5 w-5" aria-hidden />} title="No favourites yet">Tap the star on a food to keep it at the top of your list.</EmptyState>
          ) : tab === 'recent' ? (
            <EmptyState title="Nothing logged in the last 14 days">Foods you use in meals will be listed here.</EmptyState>
          ) : (
            <EmptyState title="No foods yet">Add your first food from its label, or scan the package.</EmptyState>
          )}

          <section className="flex flex-col gap-2" aria-label="Add or look up a food">
            {term && (
              <button type="button" className="btn-secondary justify-start text-left" onClick={() => setUsda(q.trim())}>
                <Search className="h-5 w-5 shrink-0" aria-hidden />
                <span className="min-w-0 truncate">Search USDA for “{q.trim()}”</span>
              </button>
            )}
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className="btn-secondary" onClick={() => setScanOpen(true)}>
                <ScanBarcode className="h-5 w-5" aria-hidden /> Scan
              </button>
              <button type="button" className="btn-primary" onClick={() => openNew(term ? { name: q.trim() } : undefined)}>
                <Plus className="h-5 w-5" aria-hidden /> Add food
              </button>
            </div>
            {!term && (
              <button type="button" className="min-h-[44px] self-start text-sm font-semibold text-primary-700" onClick={() => setUsda('')}>
                Look up a food in the USDA database
              </button>
            )}
          </section>
        </>
      )}

      <Sheet open={!!edit} onClose={() => setEdit(undefined)} title={edit === 'new' ? 'Add a food' : 'Edit food'} subtitle={edit && edit !== 'new' ? sourceText(edit) : 'Nothing is saved until you press Add food'}>
        {edit && (
          <>
            {edit !== 'new' && isEstimatedFood(edit) && (
              <p className="mb-3 rounded-xl bg-amber-50 px-3 py-2.5 text-[13px] text-amber-900">
                This is a typical value from the starter list, not your own product. Saving it with your label's numbers makes it yours. Meals already logged keep the values they were saved with.
              </p>
            )}
            <FoodForm
              key={edit === 'new' ? `new-${newInitial?.barcode ?? ''}-${newInitial?.name ?? ''}` : edit._id}
              food={edit === 'new' ? undefined : edit}
              initial={edit === 'new' ? newInitial : undefined}
              onSaved={(f) => {
                setQ('');
                toast(`Saved ${f.name}`);
                // A formula tin read from a photo has a second figure: offer the other form (powder or mixed) straight away
                const both = edit === 'new' ? newInitial?.byType : undefined;
                const other = f.prep === 'powder' ? 'formula_prepared' : f.prep === 'prepared' ? 'formula_powder' : undefined;
                const v = other && both?.formula_powder && both?.formula_prepared ? both[other] : undefined;
                if (other && v) {
                  const stem = f.name.replace(/[,\s]*\b(dry powder|powder|mixed|prepared)\b\s*$/i, '').trim();
                  return openNew({
                    name: other === 'formula_prepared' ? `${stem}, mixed` : `${stem} powder`,
                    category: 'formula',
                    prep: other === 'formula_prepared' ? 'prepared' : 'powder',
                    kcalPer100g: v.kcalPer100g,
                    label: v.label,
                    allergens: f.allergens,
                    notes: f.notes,
                    checkNote:
                      other === 'formula_prepared'
                        ? `${f.name} is saved as dry powder. The same tin also gives the calories once mixed, filled in below. Add this second food to log by ml or fl oz, or cancel if you only log scoops.`
                        : `${f.name} is saved as mixed formula. The same tin also gives the calories of the dry powder, filled in below. Add this second food to log by scoops or grams, or cancel if you only log ml.`,
                  });
                }
                setEdit(undefined);
              }}
              onCancel={() => setEdit(undefined)}
            />
            {edit !== 'new' && (
              <button type="button" className="btn-danger mt-3 w-full" onClick={() => removeFood(edit)}>
                <Trash2 className="h-4 w-4" aria-hidden /> Delete food
              </button>
            )}
          </>
        )}
      </Sheet>

      <Sheet open={scanOpen} onClose={() => setScanOpen(false)} title="Add from a package" subtitle="Nothing is added until you save it">
        {scanOpen && <BarcodeScanner onResult={onScanned} onNotFound={(code) => { setScanOpen(false); openNew({ barcode: code }); }} onManual={() => { setScanOpen(false); openNew(term ? { name: q.trim() } : undefined); }} />}
      </Sheet>

      <UsdaSheet
        query={usda}
        onClose={() => setUsda(undefined)}
        onImported={(f) => {
          setUsda(undefined);
          setQ('');
          setEdit(f);
          toast(`Imported ${f.name}`);
        }}
        onOpenExisting={(id) => {
          const f = foods.find((x) => x._id === id);
          setUsda(undefined);
          if (f) setEdit(f);
        }}
      />
    </div>
  );
}

function FoodRow({ food: f, onOpen, onFavorite }: { food: Food; onOpen: () => void; onFavorite: () => void }) {
  const category = foodCategory(f);
  const prep = category === 'formula' ? foodPrep(f) : undefined;
  const perTbsp = f.gramsPer?.tbsp ? (f.kcalPer100g * f.gramsPer.tbsp) / 100 : undefined;
  return (
    <li className="card flex items-stretch">
      <button type="button" className="flex min-w-0 flex-1 items-center gap-3 rounded-l-2xl py-3 pl-4 pr-1 text-left hover:bg-slate-100" onClick={onOpen}>
        <span className="min-w-0 flex-1">
          <span className="block break-words text-[15px] font-semibold leading-snug">{f.name}</span>
          <span className="num block text-[13px] text-slate-600">
            {f.noWeightBasis && f.perUnit
              ? `${num(f.perUnit.kcal)} kcal / ${unitLabel(f.perUnit.unit)}${f.perUnit.ml ? ` · ${num(f.perUnit.ml)} ml` : ''}`
              : `${num(f.kcalPer100g)} kcal / 100 g${perTbsp !== undefined ? ` · ${Math.round(perTbsp)} kcal / tbsp` : ''}`}
          </span>
          <span className="mt-1 flex flex-wrap items-center gap-1">
            {category === 'formula' && <Badge tone="info">{prep === 'powder' ? 'Formula powder' : 'Prepared formula'}</Badge>}
            {category === 'breast_milk' && <Badge tone="info">Breast milk</Badge>}
            {isEstimatedFood(f) ? <Badge tone="warn">Estimate</Badge> : <Badge>{sourceText(f)}</Badge>}
            <AllergenChips allergens={f.allergens} tone={f.allergensReviewed ? 'confirmed' : 'inferred'} />
          </span>
        </span>
        <ChevronRight className="h-5 w-5 shrink-0 text-slate-500" aria-hidden />
      </button>
      <button type="button" aria-pressed={!!f.favorite} aria-label={`Favourite ${f.name}`} className="flex w-12 shrink-0 items-center justify-center rounded-r-2xl text-slate-500 hover:bg-slate-100" onClick={onFavorite}>
        <Star className={cn('h-5 w-5', f.favorite && 'fill-formula text-formula')} />
      </button>
    </li>
  );
}

/** USDA search, then a read-only preview. A food is added only by the Import button. */
function UsdaSheet({ query, onClose, onImported, onOpenExisting }: { query?: string; onClose: () => void; onImported: (f: Food) => void; onOpenExisting: (id: string) => void }) {
  const qc = useQueryClient();
  const open = query !== undefined;
  const [q, setQ] = useState('');
  const [asked, setAsked] = useState('');
  const [hits, setHits] = useState<UsdaHit[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [picked, setPicked] = useState<UsdaHit>();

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

  // Opened from the library search: carry the words over and search straight away
  useEffect(() => {
    if (query === undefined) return;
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

  const importPicked = async () => {
    if (!picked || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const res = await apiClient.post<ApiResponse<Food>>('/foods/usda/import', { fdcId: picked.fdcId, aliases: [] });
      await qc.invalidateQueries({ queryKey: keys.foods });
      onImported({ ...res.data.data, _id: String(res.data.data._id) });
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const portions = preview.data ? (Object.entries(preview.data.gramsPer) as Array<[Unit, number]>) : [];

  return (
    <Sheet open={open} onClose={onClose} title={picked ? 'Check before importing' : 'USDA food database'} subtitle={picked ? 'Nothing is added until you press Import' : 'Searching does not add anything'}>
      {picked ? (
        <div className="flex flex-col gap-3">
          <div className="card p-3">
            <p className="break-words text-[15px] font-semibold leading-snug">{picked.description}</p>
            <p className="text-[13px] text-slate-600">{picked.brandOwner ?? picked.dataType}</p>
          </div>
          {preview.isLoading ? (
            <Spinner label="Getting the details" />
          ) : preview.isError || !preview.data ? (
            <ErrorText>{getErrorMessage(preview.error)}</ErrorText>
          ) : (
            <>
              <dl className="card divide-y divide-slate-100 text-sm">
                <div className="flex justify-between gap-3 px-3 py-2.5"><dt className="text-slate-600">Calories</dt><dd className="num font-semibold">{num(preview.data.kcalPer100g)} kcal / 100 g</dd></div>
                <div className="flex justify-between gap-3 px-3 py-2.5">
                  <dt className="text-slate-600">Portion weights</dt>
                  <dd className="num text-right font-semibold">{portions.length ? portions.map(([u, g]) => `1 ${unitLabel(u)} = ${num(g)} g`).join(', ') : 'None listed'}</dd>
                </div>
                <div className="flex justify-between gap-3 px-3 py-2.5">
                  <dt className="text-slate-600">Allergens</dt>
                  <dd className="text-right">{preview.data.allergens.length ? <AllergenChips allergens={preview.data.allergens} tone="inferred" className="justify-end" /> : <span className="font-semibold">None guessed</span>}</dd>
                </div>
              </dl>
              <p className="hint">
                {portions.length === 0 ? 'USDA lists no spoon or cup weight for this food, so you will log it in grams or add a weight yourself. ' : ''}
                Allergens are a guess from the name and stay marked as unchecked until you review them.
              </p>
              {preview.data.alreadyImported && <p className="rounded-xl bg-primary-100 px-3 py-2.5 text-[13px] text-primary-800">This food is already in your library.</p>}
            </>
          )}
          <ErrorText>{error}</ErrorText>
          <div className="flex gap-2">
            <button type="button" className="btn-secondary flex-1" onClick={() => setPicked(undefined)}>Back to results</button>
            {preview.data?.alreadyImported ? (
              <button type="button" className="btn-primary flex-[1.3]" onClick={() => onOpenExisting(preview.data!.alreadyImported!)}>Open it</button>
            ) : (
              <button type="button" className="btn-primary flex-[1.3]" disabled={busy || !preview.data} aria-busy={busy} onClick={importPicked}>
                {busy ? 'Importing…' : 'Import this food'}
              </button>
            )}
          </div>
        </div>
      ) : (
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
            {hits && !busy && hits.length === 0 && (
              <EmptyState title={`USDA has no match for “${asked}”`}>Try fewer or simpler words, or close this and add the food from its label.</EmptyState>
            )}
            {hits && !busy && hits.length > 0 && (
              <>
                <p className="hint" role="status">{hits.length} result{hits.length === 1 ? '' : 's'} for “{asked}”. Tap one to see it.</p>
                <ul className="card divide-y divide-slate-100 overflow-hidden">
                  {hits.map((h) => (
                    <li key={h.fdcId}>
                      <button type="button" className="flex min-h-[56px] w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-slate-100" onClick={() => setPicked(h)}>
                        <span className="min-w-0 break-words text-sm font-medium">
                          {h.description}
                          <span className="block text-[13px] font-normal text-slate-600">{h.brandOwner ?? h.dataType}</span>
                        </span>
                        <span className="num shrink-0 text-[13px] text-slate-600">{h.kcalPer100g !== undefined ? `${Math.round(h.kcalPer100g)} kcal/100 g` : ''}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </>
      )}
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// Saved meals and recipes
// ---------------------------------------------------------------------------

function SavedMeals() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const date = useSelectedDate();
  const { data: saved, isLoading, isError, refetch } = useSavedMeals();
  const [who, setWho] = useState<Who | 'all'>('all');
  const [edit, setEdit] = useState<SavedMeal | 'new'>();

  if (isLoading) return <div className="flex flex-col gap-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-28 rounded-2xl" />)}</div>;
  if (isError || !saved)
    return <EmptyState title="Saved meals could not be loaded" actions={<button type="button" className="btn-secondary" onClick={() => refetch()}>Try again</button>}>Check the connection to your server.</EmptyState>;

  const shown = saved.filter((m) => who === 'all' || m.who === who);

  const remove = async (m: SavedMeal) => {
    if (!(await confirmDialog({ title: `Delete saved meal “${m.name}”?`, body: 'Meals already logged from it are not changed.', confirmLabel: 'Delete', danger: true }))) return;
    try {
      await apiClient.delete(`/meals/saved/${m._id}`);
      qc.invalidateQueries({ queryKey: keys.saved });
      toast('Saved meal deleted');
    } catch (e) {
      toast(getErrorMessage(e), 'error');
    }
  };

  const duplicate = async (m: SavedMeal) => {
    try {
      await apiClient.post('/meals/saved', { name: `${m.name} (copy)`.slice(0, 80), who: m.who, text: m.text, ...(m.yield ? { yield: m.yield } : {}), ...(m.pins ? { pins: m.pins } : {}) });
      qc.invalidateQueries({ queryKey: keys.saved });
      toast('Copy made. Edit it to change the recipe.');
    } catch (e) {
      toast(getErrorMessage(e), 'error');
    }
  };

  return (
    <>
      <Segmented label="Whose meals" value={who} onChange={setWho} options={[{ value: 'all', label: 'All' }, { value: 'baby', label: 'Baby' }, { value: 'mom', label: 'Mom' }]} />
      {date && dateQuery('?', date) && <p className="hint -mb-2">Using a meal opens it for {formatDate(date, { weekday: 'short', month: 'short', day: 'numeric' })}, the day selected on Today.</p>}
      {shown.length === 0 ? (
        <EmptyState icon={<Bookmark className="h-5 w-5" aria-hidden />} title={saved.length ? 'No saved meals for this filter' : 'No saved meals yet'}>
          Save a recipe you make often, such as a cereal bowl, and log it later in two taps. You can also save any meal from the logging screen.
        </EmptyState>
      ) : (
        <ul className="flex flex-col gap-3">
          {shown.map((m) => {
            const lines = m.text.split('\n').map((l) => l.trim()).filter(Boolean);
            return (
              <li key={m._id} className="card flex flex-col gap-2 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="break-words text-[15px] font-semibold leading-snug">{m.name}</h3>
                    <p className="text-[13px] text-slate-600">
                      {m.who === 'baby' ? 'Baby' : 'Mom'} · {lines.length} ingredient{lines.length === 1 ? '' : 's'}
                      {m.yield ? ` · makes ${num(m.yield.qty, 2)} ${unitLabel(m.yield.unit)}` : ''}
                      {m.useCount ? ` · used ${m.useCount}×` : ''}
                    </p>
                  </div>
                  <Badge tone={m.who === 'baby' ? 'info' : 'neutral'}>{m.who === 'baby' ? 'Baby' : 'Mom'}</Badge>
                </div>
                <p className="whitespace-pre-line break-words text-[13px] leading-relaxed text-slate-700">{lines.join('\n')}</p>
                {m.who === 'baby' && !m.yield && <p className="hint">No batch amount set: when you use it, you say what share was eaten. Add one under Edit to log by amount eaten.</p>}
                <div className="mt-1 flex items-center gap-1">
                  <button type="button" className="btn-primary h-11 flex-1" onClick={() => navigate(`/log/meal?who=${m.who}&saved=${m._id}${dateQuery('&', date)}`)}>
                    Use this meal
                  </button>
                  <button type="button" className="icon-btn" aria-label={`Edit ${m.name}`} onClick={() => navigate(`/log/meal?recipe=${m._id}`)}><Pencil className="h-[18px] w-[18px]" /></button>
                  <button type="button" className="icon-btn" aria-label={`Duplicate ${m.name}`} onClick={() => duplicate(m)}><Copy className="h-[18px] w-[18px]" /></button>
                  <button type="button" className="icon-btn hover:bg-red-50 hover:text-red-700" aria-label={`Delete ${m.name}`} onClick={() => remove(m)}><Trash2 className="h-[18px] w-[18px]" /></button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <button type="button" className="btn-secondary" onClick={() => setEdit('new')}>
        <Plus className="h-5 w-5" aria-hidden /> New saved meal
      </button>
      <SavedMealSheet meal={edit} defaultWho={who === 'mom' ? 'mom' : 'baby'} onClose={() => setEdit(undefined)} />
    </>
  );
}

const YIELD_UNITS: Unit[] = UNITS.filter((u) => !['kg', 'l', 'serving', 'piece', 'slice', 'scoop'].includes(u));

function SavedMealSheet({ meal, defaultWho, onClose }: { meal?: SavedMeal | 'new'; defaultWho: Who; onClose: () => void }) {
  const qc = useQueryClient();
  const existing = meal && meal !== 'new' ? meal : undefined;
  const [name, setName] = useState('');
  const [who, setWho] = useState<Who>(defaultWho);
  const [text, setText] = useState('');
  const [yQty, setYQty] = useState('');
  const [yUnit, setYUnit] = useState<Unit>('tbsp');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!meal) return;
    setName(existing?.name ?? '');
    setWho(existing?.who ?? defaultWho);
    setText(existing?.text ?? '');
    setYQty(existing?.yield ? String(existing.yield.qty) : '');
    setYUnit(existing?.yield?.unit ?? 'tbsp');
    setError(undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meal]);

  const parsed = useMemo(() => parseMealText(text), [text]);

  const save = async () => {
    if (busy) return;
    if (!name.trim()) return setError('Give the meal a name.');
    if (parsed.length === 0) return setError('Add at least one ingredient line, for example "1 tbsp rice cereal".');
    const y = yQty.trim() ? parseAmount(yQty) : undefined;
    if (yQty.trim() && !(y !== undefined && y > 0)) return setError('The batch amount must be a number above 0, or left empty.');
    const body = { name: name.trim(), who, text: text.trim(), yield: y ? { qty: y, unit: yUnit } : existing ? null : undefined };
    setBusy(true);
    setError(undefined);
    try {
      if (existing) await apiClient.put(`/meals/saved/${existing._id}`, body);
      else await apiClient.post('/meals/saved', body);
      qc.invalidateQueries({ queryKey: keys.saved });
      toast(existing ? 'Saved meal updated' : 'Meal saved');
      onClose();
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={!!meal} onClose={onClose} title={existing ? 'Edit saved meal' : 'New saved meal'} subtitle="A saved meal is a recipe. It is not counted until you use it and log it.">
      <div className="flex flex-col gap-4">
        <Field label="Name">
          <input data-autofocus={existing ? undefined : true} className="input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="e.g. Morning cereal bowl" />
        </Field>
        <div className="flex flex-col gap-1.5">
          <span className="label">For</span>
          <Segmented label="Who the meal is for" value={who} onChange={setWho} options={[{ value: 'baby', label: 'Baby' }, { value: 'mom', label: 'Mom' }]} />
        </div>
        <Field label="Ingredients, one per line" hint={parsed.length ? `${parsed.length} ingredient${parsed.length === 1 ? '' : 's'} read. Foods and calories are matched when you use the meal.` : 'Amount, unit, food. For example: 3.5 tbsp prepared formula'}>
          <textarea className="input h-auto min-h-[8.5rem] py-3 leading-relaxed" rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder={'1 tbsp rice cereal\n3.5 tbsp prepared formula\n1 tbsp banana puree'} />
        </Field>
        {who === 'baby' && (
          <div className="flex flex-col gap-1.5">
            <span className="label">The finished batch makes (optional)</span>
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2">
              <input className="input num" inputMode="decimal" aria-label="Batch amount" value={yQty} onChange={(e) => setYQty(e.target.value)} placeholder="e.g. 6" />
              <select className="input px-3" aria-label="Batch unit" value={yUnit} onChange={(e) => setYUnit(e.target.value as Unit)}>
                {YIELD_UNITS.map((u) => (
                  <option key={u} value={u}>{unitLabel(u)}</option>
                ))}
              </select>
            </div>
            <span className="hint">Measure the mixed bowl once. Later you enter how much was eaten in the same unit, and the share is worked out from the two amounts.</span>
          </div>
        )}
        <ErrorText>{error}</ErrorText>
        <div className="flex gap-2">
          <button type="button" className="btn-secondary flex-1" onClick={onClose}>Cancel</button>
          <button type="button" className="btn-primary flex-[1.4]" disabled={busy} aria-busy={busy} onClick={save}>{busy ? 'Saving…' : existing ? 'Save changes' : 'Save meal'}</button>
        </div>
      </div>
    </Sheet>
  );
}

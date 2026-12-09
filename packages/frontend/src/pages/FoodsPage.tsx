import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Plus, ScanBarcode, Search, Trash2 } from 'lucide-react';
import { matchScore, type BarcodeLookup, type Food } from '@mbft/shared';
import { apiClient, apiGet, getErrorMessage, type ApiResponse } from '@/api/client';
import { keys, useFoods, useSavedMeals } from '@/api/hooks';
import { FoodForm, type FoodFormProps } from '@/components/FoodForm';
import { BarcodeScanner, productToInitial } from '@/components/BarcodeScanner';
import { AllergenChips, ErrorText, PageHeader, Sheet, Spinner } from '@/components/ui';
import { confirmDialog, toast } from '@/components/feedback';

interface UsdaHit {
  fdcId: number;
  description: string;
  dataType: string;
  brandOwner?: string;
  kcalPer100g?: number;
}

export function FoodsPage() {
  const qc = useQueryClient();
  const { data: foods = [], isLoading } = useFoods();
  const { data: saved = [] } = useSavedMeals();
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<Food | 'new'>();
  const [newInitial, setNewInitial] = useState<FoodFormProps['initial']>();
  const [usdaOpen, setUsdaOpen] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);

  const openNew = (initial?: FoodFormProps['initial']) => {
    setNewInitial(initial);
    setEdit('new');
  };

  const onScanned = (r: BarcodeLookup) => {
    setScanOpen(false);
    if (r.found === 'food') return setEdit(r.food);
    openNew(productToInitial(r.product));
  };

  const list = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return foods;
    return foods.filter((f) => [f.name, ...f.aliases].some((n) => n.toLowerCase().includes(term) || matchScore(term, n) >= 0.5));
  }, [foods, q]);

  const removeFood = async (f: Food) => {
    if (!(await confirmDialog({ title: `Delete ${f.name}?`, body: 'Past entries keep their calories.', confirmLabel: 'Delete', danger: true }))) return;
    await apiClient.delete(`/foods/${f._id}`);
    setEdit(undefined);
    qc.invalidateQueries({ queryKey: keys.foods });
    toast('Food deleted');
  };

  const removeSaved = async (id: string, name: string) => {
    if (!(await confirmDialog({ title: `Delete saved meal “${name}”?`, confirmLabel: 'Delete', danger: true }))) return;
    await apiClient.delete(`/meals/saved/${id}`);
    qc.invalidateQueries({ queryKey: keys.saved });
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Foods"
        right={
          <div className="flex gap-2">
            <button type="button" className="btn-secondary px-3 text-sm" onClick={() => setScanOpen(true)}>
              <ScanBarcode className="h-4 w-4" /> Scan
            </button>
            <button type="button" className="btn-primary px-3 text-sm" onClick={() => openNew()}>
              <Plus className="h-4 w-4" /> Add
            </button>
          </div>
        }
      />
      <label className="relative block">
        <span className="sr-only">Search foods</span>
        <Search className="absolute left-3 top-3.5 h-5 w-5 text-slate-400" />
        <input className="input pl-10" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your foods" />
      </label>
      <button type="button" className="btn-secondary text-sm" onClick={() => setUsdaOpen(true)}>
        Look up a food in the USDA database
      </button>

      {isLoading ? (
        <Spinner />
      ) : (
        <ul className="card divide-y divide-slate-100">
          {list.map((f) => (
            <li key={f._id}>
              <button type="button" className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-slate-50" onClick={() => setEdit(f)}>
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{f.name}</span>
                  <span className="block text-xs text-slate-600">
                    {Math.round(f.kcalPer100g)} kcal/100 g
                    {f.gramsPer?.tbsp ? ` · ${Math.round((f.kcalPer100g * f.gramsPer.tbsp) / 100)} kcal/tbsp` : ''}
                    {f.source === 'usda' ? ' · USDA' : f.source === 'barcode' ? ' · scanned' : f.source === 'custom' ? ' · yours' : ''}
                  </span>
                </span>
                <AllergenChips allergens={f.allergens} className="shrink-0 justify-end" />
              </button>
            </li>
          ))}
          {list.length === 0 && <li className="px-4 py-4 text-sm text-slate-600">No foods match.</li>}
        </ul>
      )}

      {saved.length > 0 && (
        <>
          <h2 className="mt-2 text-base font-semibold">Saved meals</h2>
          <ul className="card divide-y divide-slate-100">
            {saved.map((m) => (
              <li key={m._id} className="flex items-start justify-between gap-2 px-4 py-3">
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{m.name} <span className="font-normal text-slate-500">· {m.who}</span></span>
                  <span className="block whitespace-pre-line text-xs text-slate-600">{m.text}</span>
                </span>
                <button type="button" aria-label={`Delete ${m.name}`} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-700" onClick={() => removeSaved(m._id, m.name)}>
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      <Sheet open={!!edit} onClose={() => setEdit(undefined)} title={edit === 'new' ? 'New food' : 'Edit food'}>
        {edit && (
          <>
            <FoodForm key={edit === 'new' ? `new-${newInitial?.barcode ?? ''}` : edit._id} food={edit === 'new' ? undefined : edit} initial={edit === 'new' ? newInitial : undefined} onSaved={(f) => { setEdit(undefined); toast(`Saved ${f.name}`); }} onCancel={() => setEdit(undefined)} />
            {edit !== 'new' && (
              <button type="button" className="btn-danger mt-3 w-full" onClick={() => removeFood(edit)}>
                <Trash2 className="h-4 w-4" /> Delete food
              </button>
            )}
          </>
        )}
      </Sheet>

      <Sheet open={scanOpen} onClose={() => setScanOpen(false)} title="Scan a package">
        {scanOpen && <BarcodeScanner onResult={onScanned} onNotFound={(code) => { setScanOpen(false); openNew({ barcode: code }); }} />}
      </Sheet>

      <UsdaSheet open={usdaOpen} onClose={() => setUsdaOpen(false)} onImported={(f) => { setUsdaOpen(false); setEdit(f); }} />
    </div>
  );
}

function UsdaSheet({ open, onClose, onImported }: { open: boolean; onClose: () => void; onImported: (f: Food) => void }) {
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<UsdaHit[]>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const search = async () => {
    if (!q.trim()) return;
    setBusy(true);
    setError(undefined);
    try {
      setHits(await apiGet<UsdaHit[]>('/foods/usda/search', { q }));
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const importHit = async (h: UsdaHit) => {
    setBusy(true);
    try {
      const res = await apiClient.post<ApiResponse<Food>>('/foods/usda/import', { fdcId: h.fdcId, aliases: [q.trim().toLowerCase()] });
      await qc.invalidateQueries({ queryKey: keys.foods });
      onImported({ ...res.data.data, _id: String(res.data.data._id) });
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="USDA lookup">
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); search(); }}>
        <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. barley baby cereal" aria-label="Food to look up" />
        <button type="submit" className="btn-primary" disabled={busy}>Search</button>
      </form>
      <p className="mt-2 text-xs text-slate-600">Importing adds the food with its calories and tbsp/cup weights when USDA lists them. You can edit it after.</p>
      <ErrorText>{error}</ErrorText>
      {busy && <Spinner />}
      {hits && !busy && (
        <ul className="mt-3 divide-y divide-slate-100 rounded-2xl ring-1 ring-slate-200">
          {hits.map((h) => (
            <li key={h.fdcId}>
              <button type="button" className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left hover:bg-slate-50" onClick={() => importHit(h)}>
                <span className="min-w-0 text-sm">
                  {h.description}
                  <span className="block text-xs text-slate-500">{h.brandOwner ?? h.dataType}</span>
                </span>
                <span className="shrink-0 text-xs text-slate-600">{h.kcalPer100g !== undefined ? `${Math.round(h.kcalPer100g)} kcal/100 g` : ''}</span>
              </button>
            </li>
          ))}
          {hits.length === 0 && <li className="px-3 py-3 text-sm text-slate-600">No results.</li>}
        </ul>
      )}
    </Sheet>
  );
}

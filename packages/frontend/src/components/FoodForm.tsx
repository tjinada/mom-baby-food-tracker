import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ALLERGENS, COUNT_UNITS, UNITS, UNIT_LABELS, VOLUME_ML, guessAllergens, type Allergen, type Food, type Unit } from '@mbft/shared';
import { apiClient, getErrorMessage, type ApiResponse } from '@/api/client';
import { keys } from '@/api/hooks';
import { allergenLabel } from '@/lib/format';
import { ErrorText } from './ui';

const WEIGHT_UNITS: Unit[] = ['tbsp', 'tsp', 'cup', 'scoop', 'pouch', 'jar', 'piece', 'slice', 'serving'];

export interface FoodFormProps {
  food?: Food;
  /** Prefill for a new food, e.g. from an unmatched meal line. */
  initial?: {
    name?: string;
    alias?: string;
    qty?: number;
    unit?: Unit;
    /** From a scanned product */
    kcalPer100g?: number;
    servingGrams?: number;
    unitGrams?: { unit: Unit; grams: number };
    barcode?: string;
    allergens?: Allergen[];
    notes?: string;
  };
  onSaved: (food: Food) => void;
  onCancel?: () => void;
}

export function FoodForm({ food, initial, onSaved, onCancel }: FoodFormProps) {
  const qc = useQueryClient();
  const isNew = !food;
  const [name, setName] = useState(food?.name ?? initial?.name ?? '');
  const [aliases, setAliases] = useState((food?.aliases ?? (initial?.alias ? [initial.alias] : [])).join(', '));
  const [kcal100, setKcal100] = useState<string>(food ? String(food.kcalPer100g) : initial?.kcalPer100g !== undefined ? String(initial.kcalPer100g) : '');
  const [density, setDensity] = useState<string>(food?.density ? String(food.density) : '');
  const [gramsPer, setGramsPer] = useState<Partial<Record<Unit, string>>>(
    Object.fromEntries(
      Object.entries(food?.gramsPer ?? { ...(initial?.servingGrams ? { serving: initial.servingGrams } : {}), ...(initial?.unitGrams ? { [initial.unitGrams.unit]: initial.unitGrams.grams } : {}) }).map(([k, v]) => [k, String(v)])
    )
  );
  const [barcode, setBarcode] = useState(food?.barcode ?? initial?.barcode ?? '');
  const [allergens, setAllergens] = useState<Allergen[]>(food?.allergens ?? initial?.allergens ?? guessAllergens(initial?.name ?? ''));
  const [notes, setNotes] = useState(food?.notes ?? initial?.notes ?? '');

  // "From the label" helper: X kcal per amount unit (optionally weighing N g)
  const [hKcal, setHKcal] = useState('');
  const [hAmount, setHAmount] = useState(String(initial?.qty ?? 1));
  const [hUnit, setHUnit] = useState<Unit>(initial?.unit ?? 'tbsp');
  const [hGrams, setHGrams] = useState('');
  const [showHelper, setShowHelper] = useState(isNew && initial?.kcalPer100g === undefined);

  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);

  const applyHelper = (): number | undefined => {
    const k = parseFloat(hKcal);
    const amt = parseFloat(hAmount) || 1;
    const g = parseFloat(hGrams);
    if (!(k >= 0)) {
      setError('Enter the calories from the label');
      return undefined;
    }
    setError(undefined);
    const nextGramsPer = { ...gramsPer };
    let per100: number;
    if (hUnit === 'g' || hUnit === 'kg') {
      per100 = (k / (hUnit === 'kg' ? amt * 1000 : amt)) * 100;
    } else if (g > 0) {
      per100 = (k / g) * 100;
      nextGramsPer[hUnit] = String(Math.round((g / amt) * 100) / 100);
    } else if (VOLUME_ML[hUnit]) {
      const d = parseFloat(density) || 1;
      per100 = (k / (amt * (VOLUME_ML[hUnit] as number) * d)) * 100;
    } else {
      // Count unit with unknown weight: treat one unit as 100 g so calories come out right
      nextGramsPer[hUnit] = '100';
      per100 = k / amt;
    }
    setKcal100(String(Math.round(per100 * 10) / 10));
    setGramsPer(nextGramsPer);
    return per100;
  };

  const save = async () => {
    let per100 = parseFloat(kcal100);
    if (showHelper && hKcal) per100 = applyHelper() ?? per100;
    if (!name.trim()) return setError('Give the food a name');
    if (!(per100 >= 0)) return setError('Enter calories per 100 g, or use the label helper');
    const body = {
      name: name.trim(),
      aliases: aliases.split(',').map((a) => a.trim()).filter(Boolean),
      kcalPer100g: per100,
      density: parseFloat(density) > 0 ? parseFloat(density) : undefined,
      gramsPer: Object.fromEntries(
        Object.entries(gramsPer)
          .map(([k, v]) => [k, parseFloat(v ?? '')])
          .filter(([, v]) => (v as number) > 0)
      ),
      allergens,
      notes: notes.trim() || undefined,
      barcode: barcode.replace(/\D/g, '') || undefined,
      ...(isNew && initial?.barcode ? { source: 'barcode' as const } : {}),
    };
    setSaving(true);
    try {
      const res = isNew
        ? await apiClient.post<ApiResponse<Food>>('/foods', body)
        : await apiClient.put<ApiResponse<Food>>(`/foods/${food._id}`, body);
      await qc.invalidateQueries({ queryKey: keys.foods });
      onSaved({ ...res.data.data, _id: String(res.data.data._id) });
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <label className="label flex flex-col gap-1.5">
        Name
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Gerber barley cereal" />
      </label>
      <label className="label flex flex-col gap-1.5">
        Other names (comma separated)
        <input className="input" value={aliases} onChange={(e) => setAliases(e.target.value)} placeholder="barley pouch, barley mix" />
      </label>

      {showHelper ? (
        <fieldset className="flex flex-col gap-2 rounded-2xl bg-primary-50 p-3">
          <legend className="sr-only">Calories from a label</legend>
          <p className="text-[13px] font-medium text-primary-800">Calories from the label</p>
          <div className="grid grid-cols-[1fr_auto_1fr_1fr] items-center gap-2">
            <input className="input" inputMode="decimal" aria-label="Calories" placeholder="kcal" value={hKcal} onChange={(e) => setHKcal(e.target.value)} />
            <span className="text-sm text-slate-600">per</span>
            <input className="input" inputMode="decimal" aria-label="Amount" value={hAmount} onChange={(e) => setHAmount(e.target.value)} />
            <select className="input px-2" aria-label="Unit" value={hUnit} onChange={(e) => setHUnit(e.target.value as Unit)}>
              {UNITS.map((u) => (
                <option key={u} value={u}>{UNIT_LABELS[u]}</option>
              ))}
            </select>
          </div>
          {hUnit !== 'g' && hUnit !== 'kg' && (
            <label className="flex items-center gap-2 text-[13px] text-slate-700">
              Weighs (optional)
              <input className="input h-10 w-24" inputMode="decimal" value={hGrams} onChange={(e) => setHGrams(e.target.value)} placeholder="g" />
              g
            </label>
          )}
          <button type="button" className="btn-secondary self-start text-sm" onClick={applyHelper}>
            Work out kcal per 100 g
          </button>
        </fieldset>
      ) : (
        <button type="button" className="self-start text-sm font-medium text-primary-700" onClick={() => setShowHelper(true)}>
          Enter calories from a label instead
        </button>
      )}

      <label className="label flex flex-col gap-1.5">
        Calories per 100 g
        <input className="input" inputMode="decimal" value={kcal100} onChange={(e) => setKcal100(e.target.value)} />
      </label>

      <details className="rounded-2xl ring-1 ring-slate-200">
        <summary className="cursor-pointer px-3 py-3 text-[13px] font-medium text-slate-700">Portion weights (g)</summary>
        <div className="grid grid-cols-3 gap-2 px-3 pb-3">
          {WEIGHT_UNITS.map((u) => (
            <label key={u} className="flex flex-col gap-1 text-xs text-slate-600">
              1 {UNIT_LABELS[u]}
              <input
                className="input h-10"
                inputMode="decimal"
                value={gramsPer[u] ?? ''}
                placeholder={COUNT_UNITS.includes(u) ? '' : 'auto'}
                onChange={(e) => setGramsPer({ ...gramsPer, [u]: e.target.value })}
              />
            </label>
          ))}
          <label className="flex flex-col gap-1 text-xs text-slate-600">
            Density g/ml
            <input className="input h-10" inputMode="decimal" value={density} placeholder="1" onChange={(e) => setDensity(e.target.value)} />
          </label>
        </div>
      </details>

      <div className="flex flex-col gap-2">
        <span className="label">Allergens</span>
        <div className="flex flex-wrap gap-2">
          {ALLERGENS.map((a) => {
            const on = allergens.includes(a);
            return (
              <button
                key={a}
                type="button"
                aria-pressed={on}
                onClick={() => setAllergens(on ? allergens.filter((x) => x !== a) : [...allergens, a])}
                className={`h-9 rounded-full px-3 text-sm ${on ? 'bg-mom-600 font-semibold text-white' : 'bg-surface ring-1 ring-slate-300'}`}
              >
                {allergenLabel(a)}
              </button>
            );
          })}
        </div>
      </div>

      <label className="label flex flex-col gap-1.5">
        Barcode (optional)
        <input className="input" inputMode="numeric" value={barcode} onChange={(e) => setBarcode(e.target.value)} placeholder="Scan or type the digits" />
      </label>

      <label className="label flex flex-col gap-1.5">
        Notes
        <input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </label>

      <ErrorText>{error}</ErrorText>
      <div className="flex gap-2">
        {onCancel && (
          <button type="button" className="btn-secondary flex-1" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button type="button" className="btn-primary flex-1" disabled={saving} onClick={save}>
          {saving ? 'Saving…' : isNew ? 'Add food' : 'Save food'}
        </button>
      </div>
    </div>
  );
}

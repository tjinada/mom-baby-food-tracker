import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Star } from 'lucide-react';
import {
  ALLERGENS,
  COUNT_UNITS,
  UNITS,
  VOLUME_ML,
  categoryFromName,
  foodCategory,
  foodPrep,
  guessAllergens,
  type Allergen,
  type Food,
  type LabelBasis,
  type PerUnitBasis,
  type FoodCategory,
  type PrepState,
  type Unit,
  MAX_KCAL_PER_100G,
} from '@mbft/shared';
import { apiClient, getErrorMessage, type ApiResponse } from '@/api/client';
import { keys } from '@/api/hooks';
import { allergenLabel, num, parseAmount, unitLabel } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Disclosure, ErrorText, Field, Segmented } from './ui';

const WEIGHT_UNITS: Unit[] = ['tbsp', 'tsp', 'cup', 'scoop', 'pouch', 'jar', 'piece', 'slice', 'serving'];

export type FoodType = 'solid' | 'formula_powder' | 'formula_prepared' | 'breast_milk';
const TYPE_LABELS: Record<FoodType, string> = {
  solid: 'Solid food or ingredient',
  formula_powder: 'Formula, dry powder',
  formula_prepared: 'Formula, prepared (ready to drink)',
  breast_milk: 'Breast milk',
};
const typeOf = (category: FoodCategory, prep?: PrepState): FoodType =>
  category === 'breast_milk' ? 'breast_milk' : category === 'formula' ? (prep === 'powder' ? 'formula_powder' : 'formula_prepared') : 'solid';

export interface FoodFormProps {
  food?: Food;
  /** Prefill for a new food, e.g. from an unmatched meal line. */
  initial?: {
    name?: string;
    /** The source had no product name (a label photo without the front of the package): the form asks for it. */
    nameMissing?: boolean;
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
    category?: FoodCategory;
    prep?: PrepState;
    /**
     * A formula tin prints two sets of calories: per 100 g of powder and per 100 ml once mixed.
     * Each belongs to one type only; choosing the type in the form fills in its own figure, never the other's.
     */
    byType?: Partial<Record<FoodType, { kcalPer100g?: number; label?: LabelBasis }>>;
    /** Calories as printed on the package, e.g. from a scan: opens the form on "From the label" with these filled in. */
    label?: LabelBasis;
    /** Shown at the top when the values came from somewhere other than the parent. */
    checkNote?: string;
  };
  onSaved: (food: Food) => void;
  onCancel?: () => void;
}

/**
 * Add or edit a food. The quick path is name, type and the calories as printed on the package:
 * the per-100 g value is worked out as you type. Everything else is under Advanced.
 */
export function FoodForm({ food, initial, onSaved, onCancel }: FoodFormProps) {
  const qc = useQueryClient();
  const isNew = !food;
  const [name, setName] = useState(food?.name ?? initial?.name ?? '');
  const [type, setType] = useState<FoodType>(() => {
    if (food) return typeOf(foodCategory(food), foodPrep(food));
    if (initial?.category) return typeOf(initial.category, initial.prep);
    const guess = categoryFromName(initial?.name ?? '');
    return typeOf(guess, guess === 'formula' ? foodPrep({ name: initial?.name ?? '' }) : undefined);
  });
  const [typeTouched, setTypeTouched] = useState(!isNew || !!initial?.category);
  const [aliases, setAliases] = useState((food?.aliases ?? (initial?.alias ? [initial.alias] : [])).join(', '));
  const [mode, setMode] = useState<'label' | 'per100'>(food ? (food.label ? 'label' : 'per100') : initial?.label ? 'label' : initial?.kcalPer100g !== undefined ? 'per100' : 'label');
  const [kcal100, setKcal100] = useState<string>(food ? String(food.kcalPer100g) : initial?.kcalPer100g !== undefined ? String(initial.kcalPer100g) : '');
  const [density, setDensity] = useState<string>(food?.density ? String(food.density) : '');
  const [gramsPer, setGramsPer] = useState<Partial<Record<Unit, string>>>(
    Object.fromEntries(
      Object.entries(food?.gramsPer ?? { ...(initial?.servingGrams ? { serving: initial.servingGrams } : {}), ...(initial?.unitGrams ? { [initial.unitGrams.unit]: initial.unitGrams.grams } : {}) }).map(([k, v]) => [k, String(v)])
    )
  );
  const [barcode, setBarcode] = useState(food?.barcode ?? initial?.barcode ?? '');
  const [allergens, setAllergens] = useState<Allergen[]>(food?.allergens ?? initial?.allergens ?? guessAllergens(initial?.name ?? ''));
  const [allergensTouched, setAllergensTouched] = useState(!isNew || !!initial?.allergens);
  const [reviewed, setReviewed] = useState(!!food?.allergensReviewed);
  const [notes, setNotes] = useState(food?.notes ?? initial?.notes ?? '');
  const [favorite, setFavorite] = useState(!!food?.favorite);

  // Calories exactly as printed: X kcal per <amount> <unit>, weighing N g
  const label0 = food?.label ?? initial?.label;
  const [lKcal, setLKcal] = useState(label0 ? String(label0.kcal) : '');
  const [lAmount, setLAmount] = useState(String(label0?.qty ?? initial?.qty ?? 1));
  const [lUnit, setLUnit] = useState<Unit>(label0?.unit ?? initial?.unit ?? (type === 'formula_powder' ? 'scoop' : type === 'solid' ? 'tbsp' : 'ml'));
  const [lGrams, setLGrams] = useState(label0?.grams ? String(label0.grams) : '');
  const [lMl, setLMl] = useState(label0?.ml ? String(label0.ml) : '');

  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);

  const liquid = type === 'formula_prepared' || type === 'breast_milk';
  const isWeight = lUnit === 'g' || lUnit === 'kg';
  const isVolume = !!VOLUME_ML[lUnit];

  /** The label turned into per-100 g, or the reason it cannot be yet. Full precision: rounding is for display only. */
  const isCount = COUNT_UNITS.includes(lUnit);
  const fromLabel = useMemo((): { per100?: number; gramsPerUnit?: number; density?: number; note?: string; missing?: string; perUnit?: PerUnitBasis } => {
    const k = parseAmount(lKcal);
    const amt = parseAmount(lAmount);
    const g = lGrams.trim() ? parseAmount(lGrams) : undefined;
    if (k === undefined || k < 0) return { missing: lKcal.trim() ? 'Calories must be a number, 0 or more.' : undefined };
    if (!(amt !== undefined && amt > 0)) return { missing: 'Enter the amount the calories are for.' };
    if (lGrams.trim() && !(g !== undefined && g > 0)) return { missing: 'The weight must be a number above 0.' };
    const holds = isCount && lMl.trim() ? parseAmount(lMl) : undefined;
    if (isCount && lMl.trim() && !(holds !== undefined && holds > 0)) return { missing: 'The volume must be a number above 0.' };
    if (isWeight) return { per100: (k / (lUnit === 'kg' ? amt * 1000 : amt)) * 100 };
    if (g) return { per100: (k / g) * 100, gramsPerUnit: g / amt };
    if (isVolume && liquid) {
      // A liquid given per volume: keep it per 100 ml. Exact whenever it is logged by volume; no weight is invented.
      return { per100: (k / (amt * (VOLUME_ML[lUnit] as number))) * 100, density: 1, note: 'per 100 ml' };
    }
    // No weight on the label: keep the calories per pouch, jar or spoon exactly as printed. No weight is invented.
    return { perUnit: { unit: lUnit, kcal: k / amt, ...(holds ? { ml: holds / amt } : {}) } };
  }, [lKcal, lAmount, lUnit, lGrams, lMl, isWeight, isVolume, isCount, liquid]);

  const onName = (v: string) => {
    setName(v);
    if (isNew && !allergensTouched) setAllergens(guessAllergens(v));
    if (isNew && !typeTouched) {
      const guess = categoryFromName(v);
      setType(typeOf(guess, guess === 'formula' ? foodPrep({ name: v }) : undefined));
    }
  };

  const save = async () => {
    if (saving) return;
    if (!name.trim()) return setError('Give the food a name.');
    let per100: number | undefined;
    let nextGramsPer = { ...gramsPer };
    let nextDensity = density.trim() ? parseAmount(density) : undefined;
    if (mode === 'label') {
      if (fromLabel.per100 === undefined && !fromLabel.perUnit) return setError(fromLabel.missing ?? 'Enter the calories from the label.');
      per100 = fromLabel.per100 ?? 0;
      if (fromLabel.gramsPerUnit) nextGramsPer = { ...nextGramsPer, [lUnit]: String(fromLabel.gramsPerUnit) };
      if (fromLabel.density && !nextDensity) nextDensity = fromLabel.density;
    } else {
      per100 = parseAmount(kcal100);
      if (!(per100 !== undefined && per100 >= 0)) return setError('Enter calories per 100 g as a number, 0 or more.');
    }
    if (per100 > MAX_KCAL_PER_100G) return setError(`That works out to ${Math.round(per100)} kcal per 100 g. No food has more than about ${MAX_KCAL_PER_100G} (pure fat). Check that the label value is in kcal and not kJ, and that the serving size is right.`);
    if (density.trim() && !(nextDensity !== undefined && nextDensity > 0 && nextDensity <= 3)) return setError('Density must be between 0 and 3 g per ml.');
    const code = barcode.replace(/\D/g, '');
    if (code && (code.length < 6 || code.length > 14)) return setError('A barcode has 6 to 14 digits.');
    const category: FoodCategory = type === 'breast_milk' ? 'breast_milk' : type === 'solid' ? 'solid' : 'formula';
    const body = {
      name: name.trim(),
      aliases: aliases.split(',').map((a) => a.trim()).filter(Boolean),
      kcalPer100g: per100,
      density: nextDensity ?? null,
      gramsPer: Object.fromEntries(
        Object.entries(nextGramsPer)
          .map(([k, v]) => [k, parseAmount(v ?? '')])
          .filter(([, v]) => typeof v === 'number' && v > 0)
      ),
      allergens,
      allergensReviewed: reviewed,
      category,
      prep: type === 'formula_powder' ? ('powder' as const) : type === 'formula_prepared' ? ('prepared' as const) : null,
      favorite,
      // A person typed these from their own package, so they stop being a generic estimate
      estimated: false,
      label:
        mode === 'label'
          ? { kcal: parseAmount(lKcal) as number, qty: parseAmount(lAmount) as number, unit: lUnit, ...(lGrams.trim() ? { grams: parseAmount(lGrams) as number } : {}), ...(isCount && lMl.trim() ? { ml: parseAmount(lMl) as number } : {}) }
          : null,
      perUnit: mode === 'label' && fromLabel.perUnit ? fromLabel.perUnit : null,
      noWeightBasis: mode === 'label' && !!fromLabel.perUnit,
      notes: notes.trim() || undefined,
      barcode: code || undefined,
      ...(isNew && initial?.barcode ? { source: 'barcode' as const } : {}),
    };
    setSaving(true);
    setError(undefined);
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
      {isNew && initial?.checkNote && <p className="rounded-xl bg-amber-50 px-3 py-2.5 text-[13px] text-amber-900">{initial.checkNote}</p>}
      <Field label="Name" hint={isNew && initial?.nameMissing && !name.trim() ? 'The product name was not in the photo. Type it the way you would look for it later.' : undefined}>
        <input data-autofocus={isNew && !initial?.name ? true : undefined} className="input" value={name} onChange={(e) => onName(e.target.value)} placeholder="e.g. Gerber barley cereal" autoComplete="off" />
      </Field>

      <Field
        label="Type"
        hint={
          isNew && initial?.byType?.formula_powder && initial?.byType?.formula_prepared
            ? (type === 'formula_powder' ? 'This is the dry powder, used when you log scoops or grams. ' : type === 'formula_prepared' ? 'This is the formula once mixed, used when you log ml or fl oz. ' : '') + 'The tin gives one figure for powder and another for mixed formula. Changing the type switches to its own figure.'
            : type === 'formula_powder'
            ? 'Used when you log scoops or grams of dry powder.'
            : type === 'formula_prepared'
              ? 'Used when you log ml or fl oz of mixed formula.'
              : undefined
        }
      >
        <select
          className="input px-3"
          value={type}
          onChange={(e) => {
            const next = e.target.value as FoodType;
            setType(next);
            setTypeTouched(true);
            // A scanned tin has different calories for powder and for mixed formula: switch to the figure that belongs to this type
            const v = isNew ? initial?.byType?.[next] : undefined;
            if (v?.label) {
              setMode('label');
              setLKcal(String(v.label.kcal));
              setLAmount(String(v.label.qty));
              setLUnit(v.label.unit);
              setLGrams(v.label.grams ? String(v.label.grams) : '');
              setLMl(v.label.ml ? String(v.label.ml) : '');
            } else if (v?.kcalPer100g !== undefined) {
              setMode('per100');
              setKcal100(String(v.kcalPer100g));
            } else if (isNew && initial?.byType && (next === 'formula_powder' || next === 'formula_prepared')) {
              // The tin did not give a figure for this type: leave it empty rather than keep the other type's number
              setMode(next === 'formula_powder' ? 'per100' : 'label');
              setKcal100('');
              setLKcal('');
            }
          }}
        >
          {(Object.keys(TYPE_LABELS) as FoodType[]).map((t) => (
            <option key={t} value={t}>{TYPE_LABELS[t]}</option>
          ))}
        </select>
      </Field>

      <div className="flex flex-col gap-2">
        <span className="label">Calories</span>
        <Segmented label="How to enter calories" value={mode} onChange={setMode} options={[{ value: 'label', label: 'From the label' }, { value: 'per100', label: 'Per 100 g' }]} />
      </div>

      {mode === 'label' ? (
        <fieldset className="flex flex-col gap-3 rounded-2xl bg-elevated/60 p-3 ring-1 ring-slate-200">
          <legend className="sr-only">Calories as printed on the package</legend>
          <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,0.8fr)_minmax(0,1.1fr)] items-end gap-2">
            <label className="flex min-w-0 flex-col gap-1 text-[13px] font-medium text-slate-700">
              Calories
              <input className="input num px-3" inputMode="decimal" placeholder="kcal" value={lKcal} onChange={(e) => setLKcal(e.target.value)} />
            </label>
            <span className="pb-3.5 text-sm text-slate-600">per</span>
            <label className="flex min-w-0 flex-col gap-1 text-[13px] font-medium text-slate-700">
              Amount
              <input className="input num px-3" inputMode="decimal" value={lAmount} onChange={(e) => setLAmount(e.target.value)} />
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-[13px] font-medium text-slate-700">
              Unit
              <select className="input px-2" value={lUnit} onChange={(e) => setLUnit(e.target.value as Unit)}>
                {UNITS.map((u) => (
                  <option key={u} value={u}>{unitLabel(u)}</option>
                ))}
              </select>
            </label>
          </div>
          {!isWeight && (
            <div className={cn('grid gap-2', isCount && 'grid-cols-2')}>
              <label className="flex min-w-0 flex-col gap-1 text-[13px] font-medium text-slate-700">
                Weighs (g), if printed
                <input className="input num px-3" inputMode="decimal" value={lGrams} onChange={(e) => setLGrams(e.target.value)} placeholder={isCount ? 'e.g. 113' : 'e.g. 32'} />
              </label>
              {isCount && (
                <label className="flex min-w-0 flex-col gap-1 text-[13px] font-medium text-slate-700">
                  Holds (ml), if printed
                  <input className="input num px-3" inputMode="decimal" value={lMl} onChange={(e) => setLMl(e.target.value)} placeholder="e.g. 128" disabled={!!lGrams.trim()} />
                </label>
              )}
            </div>
          )}
          <p role="status" className={cn('text-[13px]', fromLabel.per100 !== undefined || fromLabel.perUnit ? 'font-semibold text-slate-900' : 'text-slate-600')}>
            {fromLabel.per100 !== undefined
              ? `= ${num(fromLabel.per100)} kcal ${fromLabel.note ?? 'per 100 g'}${fromLabel.gramsPerUnit ? `, and 1 ${unitLabel(lUnit)} = ${num(fromLabel.gramsPerUnit, 2)} g` : ''}`
              : fromLabel.perUnit
                ? `= ${num(fromLabel.perUnit.kcal)} kcal per ${unitLabel(lUnit)}${fromLabel.perUnit.ml ? `, ${num(fromLabel.perUnit.ml)} ml each` : ''}`
                : fromLabel.missing ?? 'Type the numbers from the nutrition label. The conversion appears here.'}
          </p>
          {fromLabel.perUnit && (
            <p className="hint">
              {fromLabel.perUnit.ml || isVolume
                ? `Log it by the ${unitLabel(lUnit)}, or by spoon or ml, which are worked out as a share of that volume.`
                : `Log it by the ${unitLabel(lUnit)}, for example "1 ${unitLabel(lUnit)}" and then how much was eaten.`}{' '}
              With no weight on the label, an amount in grams will ask you for the weight rather than guess it.
            </p>
          )}
        </fieldset>
      ) : (
        <Field label="Calories per 100 g" hint={liquid ? 'For a liquid, per 100 ml is close enough only if you also set its density under Advanced.' : 'If the package gives calories per pouch, jar or serving, use "From the label" and type it as printed.'}>
          <input className="input num" inputMode="decimal" value={kcal100} onChange={(e) => setKcal100(e.target.value)} />
        </Field>
      )}

      <fieldset className="flex flex-col gap-2">
        <legend className="label mb-2">Allergens it contains</legend>
        <div className="flex flex-wrap gap-2">
          {ALLERGENS.map((a) => {
            const on = allergens.includes(a);
            return (
              <button
                key={a}
                type="button"
                role="checkbox"
                aria-checked={on}
                onClick={() => {
                  setAllergens(on ? allergens.filter((x) => x !== a) : [...allergens, a]);
                  setAllergensTouched(true);
                }}
                className={cn('min-h-[44px] rounded-full px-3.5 text-sm', on ? 'bg-mom-600 font-semibold text-white' : 'bg-surface text-slate-800 ring-1 ring-slate-300')}
              >
                {on ? '✓ ' : ''}
                {allergenLabel(a)}
              </button>
            );
          })}
        </div>
        <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-sm">
          <input type="checkbox" className="h-5 w-5 shrink-0 accent-primary-600" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} />
          <span>I checked these against the ingredients list</span>
        </label>
        {!reviewed && <p className="hint -mt-1">Until you tick this, the tags are shown as a guess from the name{allergens.length === 0 ? ', and "none" is not treated as confirmed' : ''}.</p>}
      </fieldset>

      <Disclosure summary="Advanced: other names, portion weights, barcode" className="rounded-2xl px-3 ring-1 ring-slate-200">
        <div className="flex flex-col gap-4 pb-3">
          <Field label="Other names (comma separated)" hint="What you type in a meal for this food, e.g. barley pouch.">
            <input className="input" value={aliases} onChange={(e) => setAliases(e.target.value)} placeholder="barley pouch, barley mix" />
          </Field>
          <div>
            <p className="label">Portion weights (g)</p>
            <p className="hint mb-2">Leave a box empty when you have not weighed it. Spoons and cups then need the density below, and other units ask you when you log.</p>
            <div className="grid grid-cols-3 gap-2">
              {WEIGHT_UNITS.map((u) => (
                <label key={u} className="flex min-w-0 flex-col gap-1 text-[13px] text-slate-700">
                  1 {unitLabel(u)}
                  <input className="input num h-11 px-3" inputMode="decimal" value={gramsPer[u] ?? ''} onChange={(e) => setGramsPer({ ...gramsPer, [u]: e.target.value })} />
                </label>
              ))}
              <label className="flex min-w-0 flex-col gap-1 text-[13px] text-slate-700">
                Density g/ml
                <input className="input num h-11 px-3" inputMode="decimal" value={density} onChange={(e) => setDensity(e.target.value)} />
              </label>
            </div>
          </div>
          <Field label="Barcode (optional)">
            <input className="input num" inputMode="numeric" value={barcode} onChange={(e) => setBarcode(e.target.value)} placeholder="Digits under the bars" />
          </Field>
          <Field label="Notes">
            <input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-sm">
            <input type="checkbox" className="h-5 w-5 shrink-0 accent-primary-600" checked={favorite} onChange={(e) => setFavorite(e.target.checked)} />
            <span className="flex items-center gap-1.5"><Star className="h-4 w-4" aria-hidden /> Favourite: show it first in the food library</span>
          </label>
        </div>
      </Disclosure>

      <ErrorText>{error}</ErrorText>
      <div className="flex gap-2">
        {onCancel && (
          <button type="button" className="btn-secondary flex-1" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button type="button" className="btn-primary flex-[1.4]" disabled={saving} aria-busy={saving} onClick={save}>
          {saving ? 'Saving…' : isNew ? 'Add food' : 'Save food'}
        </button>
      </div>
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Check, ScanBarcode, Search } from 'lucide-react';
import {
  guessAllergens,
  matchScore,
  parseMealText,
  resolveLines,
  type Allergen,
  type Food,
  type ResolvedLine,
  type Unit,
  type Who,
} from '@mbft/shared';
import { apiClient } from '@/api/client';
import { keys, useEntry, useFoods, useSavedMeals, useWrite } from '@/api/hooks';
import { defaultEntryTime, fromLocalInput, toLocalInput } from '@/lib/dates';
import { kcal, qtyText } from '@/lib/format';
import { getErrorMessage } from '@/api/client';
import { FoodForm, type FoodFormProps } from '@/components/FoodForm';
import { BarcodeScanner, productToInitial } from '@/components/BarcodeScanner';
import { AllergenChips, ErrorText, PageHeader, Segmented, Sheet, Spinner, StickyActions } from '@/components/ui';
import { promptDialog, toast } from '@/components/feedback';

const FRACTIONS = [
  { value: 0.25, label: '¼' },
  { value: 0.5, label: '½' },
  { value: 0.75, label: '¾' },
  { value: 1, label: 'All' },
];

interface LineView extends ResolvedLine {
  manualKcal?: number;
  finalKcal?: number;
  finalAllergens: Allergen[];
}

export function LogMealPage() {
  const [params] = useSearchParams();
  const editId = params.get('id') ?? undefined;
  const navigate = useNavigate();
  const qc = useQueryClient();

  const { data: foods = [], isLoading: foodsLoading } = useFoods();
  const { data: saved = [] } = useSavedMeals();
  const { data: editing } = useEntry(editId);

  const [who, setWho] = useState<Who>((params.get('who') as Who) || 'baby');
  const [text, setText] = useState('');
  const [pins, setPins] = useState<Record<string, string>>({}); // raw line -> food id
  const [manual, setManual] = useState<Record<string, number>>({}); // raw line -> kcal
  const [fraction, setFraction] = useState(1);
  const [customPct, setCustomPct] = useState('');
  const [time, setTime] = useState(() => defaultEntryTime(params.get('date')));
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string>();
  const [lineSheet, setLineSheet] = useState<LineView>();

  // Load an entry for editing
  useEffect(() => {
    if (!editing) return;
    setWho(editing.who);
    setText(editing.items.map((i) => i.raw || `${i.qty} ${i.unit} ${i.foodName}`).join('\n'));
    setPins(Object.fromEntries(editing.items.filter((i) => i.foodId && i.raw).map((i) => [i.raw, i.foodId!])));
    setManual(Object.fromEntries(editing.items.filter((i) => i.manualKcal && i.raw).map((i) => [i.raw, i.kcal])));
    setFraction(editing.fractionEaten);
    setCustomPct(FRACTIONS.some((f) => f.value === editing.fractionEaten) ? '' : String(Math.round(editing.fractionEaten * 100)));
    setTime(toLocalInput(editing.time));
    setNotes(editing.notes ?? '');
  }, [editing]);

  const lines: LineView[] = useMemo(() => {
    const parsed = parseMealText(text);
    const indexPins: Record<number, string> = {};
    parsed.forEach((p, i) => pins[p.raw] && (indexPins[i] = pins[p.raw]));
    return resolveLines(parsed, foods, indexPins).map((l) => {
      const m = manual[l.raw];
      const finalKcal = m ?? l.kcal;
      return {
        ...l,
        manualKcal: m,
        finalKcal,
        // What the food is tagged with, plus anything the typed words give away ("tofu stir fry with soy sauce")
        finalAllergens: [...new Set([...(l.food ? l.allergens : []), ...guessAllergens(l.foodText)])] as Allergen[],
      };
    });
  }, [text, foods, pins, manual]);

  const total = lines.reduce((s, l) => s + (l.finalKcal ?? 0), 0);
  const missing = lines.filter((l) => l.finalKcal === undefined).length;
  const allergens = [...new Set(lines.flatMap((l) => l.finalAllergens))];
  const eaten = who === 'baby' ? total * fraction : total;
  const label = lines[0]?.label;

  const save = useWrite<unknown>(editId ? 'put' : 'post', editId ? `/entries/${editId}` : '/entries');
  const saveMeal = useWrite<unknown>('post', '/meals/saved', [keys.saved]);

  const submit = async () => {
    setError(undefined);
    if (!lines.length) return setError('Type at least one food');
    const body = {
      who,
      kind: 'meal',
      time: fromLocalInput(time),
      label,
      fractionEaten: who === 'baby' ? fraction : 1,
      notes: notes.trim() || undefined,
      items: lines.map((l) => ({
        raw: l.raw,
        foodId: l.food?._id,
        // For mom, keep her own words: "tofu stir fry with soy sauce" says more than the matched "Tofu"
        foodName: who === 'mom' ? l.foodText : (l.food?.name ?? l.foodText),
        qty: l.qty,
        unit: l.unit,
        ...(l.manualKcal !== undefined ? { kcal: l.manualKcal, manualKcal: true } : {}),
        allergens: l.finalAllergens,
      })),
    };
    try {
      const res = (await save.mutateAsync(body)) as { queued?: boolean };
      toast(
        res?.queued ? 'Saved on this phone. Will sync when online.' : editId ? 'Meal updated' : who === 'baby' ? `Logged ${Math.round(eaten)} kcal` : "Mom's meal logged",
        res?.queued ? 'queued' : 'ok'
      );
      navigate('/');
    } catch (e) {
      setError(getErrorMessage(e));
    }
  };

  const saveAsMeal = async () => {
    const name = await promptDialog({
      title: 'Save as a meal',
      label: 'Name, so you can log it again with one tap',
      initial: label ?? '',
      placeholder: who === 'baby' ? 'Morning cereal bowl' : 'Usual breakfast',
    });
    if (!name?.trim()) return;
    try {
      await saveMeal.mutateAsync({ name: name.trim(), who, text: lines.map((l) => l.raw).join('\n') });
      toast(`Saved “${name.trim()}”`);
    } catch (e) {
      setError(getErrorMessage(e));
    }
  };

  const useSaved = (id: string, mealText: string) => {
    setText(mealText);
    apiClient.post(`/meals/saved/${id}/used`).catch(() => undefined);
  };

  const pinFood = async (line: LineView, food: Food, remember: boolean) => {
    setPins((p) => ({ ...p, [line.raw]: food._id }));
    setManual(({ [line.raw]: _, ...rest }) => rest);
    setLineSheet(undefined);
    const known = [food.name, ...food.aliases].some((n) => matchScore(line.foodText, n) >= 0.99);
    if (remember && !known) {
      try {
        await apiClient.put(`/foods/${food._id}`, { aliases: [...food.aliases, line.foodText.toLowerCase()] });
        qc.invalidateQueries({ queryKey: keys.foods });
      } catch {
        /* alias is a nice-to-have */
      }
    }
  };

  const savedForWho = saved.filter((s) => s.who === who);

  if (editId && !editing) return <Spinner />;

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={editId ? 'Edit meal' : 'Log a meal'} back />

      {!editId && (
        <Segmented
          options={[
            { value: 'baby', label: 'Baby' },
            { value: 'mom', label: 'Mom' },
          ]}
          value={who}
          onChange={setWho}
        />
      )}

      {savedForWho.length > 0 && (
        <div className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1">
          {savedForWho.map((m) => (
            <button key={m._id} type="button" onClick={() => useSaved(m._id, m.text)} className="h-9 shrink-0 rounded-full bg-surface px-3 text-[13px] ring-1 ring-slate-300 hover:ring-primary-500">
              {m.name}
            </button>
          ))}
        </div>
      )}

      <label className="label flex flex-col gap-1.5">
        Ingredients, one per line
        <textarea
          className="input h-36 resize-none py-2.5 leading-snug"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={who === 'baby' ? '120 ml breast milk\n1 tbsp rice cereal\n3.5 tbsp formula\n1 tbsp banana puree' : 'tofu stir fry\n1 cup rice'}
          autoFocus={!editId}
        />
      </label>

      {who === 'mom' && (
        <p className="-mt-2 text-xs text-slate-600">No amounts needed for mom. The app tags likely allergens from the words; tap a line to correct it.</p>
      )}

      {foodsLoading && <Spinner />}

      {lines.length > 0 && (
        <section className="card divide-y divide-slate-100" aria-label="Matched foods">
          {lines.map((l, i) => (
            <button key={`${l.raw}-${i}`} type="button" onClick={() => setLineSheet(l)} className="grid w-full grid-cols-[72px_1fr_auto] items-center gap-2 px-4 py-2.5 text-left hover:bg-slate-50">
              <span className="text-sm text-slate-600">{who === 'mom' && l.unitAssumed && l.qty === 1 ? '' : qtyText(l.qty, l.unit)}</span>
              <span className="min-w-0">
                {who === 'mom' ? (
                  <span className="text-sm">{l.foodText}</span>
                ) : l.food ? (
                  <span className="text-sm">{l.food.name}</span>
                ) : (
                  <span className="flex items-center gap-1 text-sm text-amber-800">
                    <AlertCircle className="h-4 w-4 shrink-0" /> “{l.foodText}” not found
                  </span>
                )}
                {who === 'baby' && l.problem === 'unit_unknown' && l.manualKcal === undefined && (
                  <span className="block text-xs text-amber-800">Tap to set how much 1 {l.unit} weighs</span>
                )}
                <AllergenChips allergens={l.finalAllergens} className="ml-1.5 mt-0.5 align-middle" />
              </span>
              <span className={`text-right text-sm font-semibold ${l.finalKcal === undefined ? 'text-amber-800' : ''}`}>
                {who === 'mom' ? '' : `${kcal(l.finalKcal)}`}
              </span>
            </button>
          ))}
          {who === 'baby' && (
            <div className="flex justify-between rounded-b-2xl bg-slate-50 px-4 py-2.5 text-sm font-semibold">
              <span>Whole {lines.length > 1 ? 'bowl' : 'portion'}</span>
              <span>{Math.round(total)} kcal{missing ? ` + ${missing} unknown` : ''}</span>
            </div>
          )}
        </section>
      )}

      {who === 'baby' && lines.length > 0 && (
        <div className="flex flex-col gap-2">
          <span className="label">How much was eaten?</span>
          <div className="grid grid-cols-5 gap-1.5">
            {FRACTIONS.map((f) => (
              <button key={f.value} type="button" aria-pressed={fraction === f.value && !customPct} className={fraction === f.value && !customPct ? 'seg-on' : 'seg'} onClick={() => { setFraction(f.value); setCustomPct(''); }}>
                {f.label}
              </button>
            ))}
            <input
              className={`h-11 min-w-0 rounded-xl bg-surface text-center text-base text-slate-900 ring-1 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-primary-500 ${customPct ? 'bg-primary-50 ring-primary-500' : 'ring-slate-300'}`}
              inputMode="numeric"
              placeholder="%"
              aria-label="Percent eaten"
              value={customPct}
              onChange={(e) => {
                setCustomPct(e.target.value);
                const n = parseFloat(e.target.value);
                if (n >= 0 && n <= 100) setFraction(n / 100);
              }}
            />
          </div>
        </div>
      )}

      <div className="flex flex-col gap-4">
        <label className="label flex flex-col gap-1.5">
          Time
          <input type="datetime-local" className="input" value={time} onChange={(e) => setTime(e.target.value)} />
        </label>
        <label className="label flex flex-col gap-1.5">
          Notes
          <input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="optional" />
        </label>
      </div>

      {allergens.length > 0 && (
        <p className="flex flex-wrap items-center gap-1 text-[13px] text-slate-700">
          Contains: <AllergenChips allergens={allergens} />
        </p>
      )}

      <ErrorText>{error}</ErrorText>

      <StickyActions>
        <button type="button" className="btn-secondary flex-1 px-2" disabled={!lines.length || saveMeal.isPending} onClick={saveAsMeal}>
          {saveMeal.isSuccess ? <><Check className="h-4 w-4" /> Saved</> : 'Save as meal'}
        </button>
        <button type="button" className="btn-primary flex-[1.4] px-2" disabled={!lines.length || save.isPending} onClick={submit}>
          {save.isPending ? 'Saving…' : editId ? 'Save changes' : who === 'baby' ? `Log ${Math.round(eaten)} kcal${missing ? ' +?' : ''}` : 'Log meal'}
        </button>
      </StickyActions>

      <LineSheet line={lineSheet} foods={foods} onClose={() => setLineSheet(undefined)} onPin={pinFood} onManual={(l, k) => {
        setManual((m) => ({ ...m, [l.raw]: k }));
        setLineSheet(undefined);
      }} />
    </div>
  );
}

function LineSheet({
  line,
  foods,
  onClose,
  onPin,
  onManual,
}: {
  line?: LineView;
  foods: Food[];
  onClose: () => void;
  onPin: (l: LineView, f: Food, remember: boolean) => void;
  onManual: (l: LineView, kcal: number) => void;
}) {
  const [q, setQ] = useState('');
  const [remember, setRemember] = useState(true);
  const [manualKcal, setManualKcal] = useState('');
  const [creating, setCreating] = useState<FoodFormProps['initial'] | false>(false);
  const [scanning, setScanning] = useState(false);

  useEffect(() => {
    setQ(line?.foodText ?? '');
    setManualKcal(line?.manualKcal !== undefined ? String(line.manualKcal) : '');
    setCreating(false);
    setScanning(false);
  }, [line]);

  const blankInitial = (): FoodFormProps['initial'] =>
    line && { name: line.foodText.replace(/^\w/, (c) => c.toUpperCase()), alias: line.foodText.toLowerCase(), qty: line.qty, unit: line.unit };

  const results = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return foods.slice(0, 30);
    return foods
      .map((f) => ({ f, s: Math.max(...[f.name, ...f.aliases].map((n) => Math.max(matchScore(term, n), n.toLowerCase().includes(term) ? 0.7 : 0))) }))
      .filter((x) => x.s > 0.2)
      .sort((a, b) => b.s - a.s)
      .slice(0, 12)
      .map((x) => x.f);
  }, [q, foods]);

  if (!line) return null;
  return (
    <Sheet open={!!line} onClose={onClose} title={creating ? 'New food' : scanning ? 'Scan the package' : `“${line.raw}”`}>
      {creating ? (
        <FoodForm
          key={creating.barcode ?? 'blank'}
          initial={creating}
          onCancel={() => setCreating(false)}
          onSaved={(f) => onPin(line, f, false)}
        />
      ) : scanning ? (
        <div className="flex flex-col gap-3">
          <BarcodeScanner
            onResult={(r) => {
              setScanning(false);
              if (r.found === 'food') onPin(line, r.food, remember);
              else setCreating({ ...productToInitial(r.product, line.foodText.toLowerCase()), qty: line.qty, unit: line.unit });
            }}
            onNotFound={(code) => {
              setScanning(false);
              setCreating({ ...blankInitial(), barcode: code });
            }}
          />
          <button type="button" className="btn-secondary" onClick={() => setScanning(false)}>
            Back
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {line.food && line.problem === 'unit_unknown' && <UnitWeight food={line.food} unit={line.unit} onSaved={onClose} />}
          <label className="relative block">
            <span className="sr-only">Search foods</span>
            <Search className="absolute left-3 top-3.5 h-5 w-5 text-slate-400" />
            <input className="input pl-10" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your foods" />
          </label>
          <ul className="max-h-64 divide-y divide-slate-100 overflow-y-auto rounded-2xl ring-1 ring-slate-200">
            {results.map((f) => (
              <li key={f._id}>
                <button type="button" onClick={() => onPin(line, f, remember)} className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left hover:bg-slate-50">
                  <span className="text-sm">
                    {f.name}
                    {line.food?._id === f._id && <Check className="ml-1 inline h-4 w-4 text-primary-600" />}
                  </span>
                  <span className="shrink-0 text-xs text-slate-600">{Math.round(f.kcalPer100g)} kcal/100 g</span>
                </button>
              </li>
            ))}
            {results.length === 0 && <li className="px-3 py-3 text-sm text-slate-600">No match in your foods.</li>}
          </ul>
          <label className="flex items-center gap-2 text-[13px] text-slate-700">
            <input type="checkbox" className="h-5 w-5" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            Remember “{line.foodText}” for this food next time
          </label>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn-secondary text-sm" onClick={() => setScanning(true)}>
              <ScanBarcode className="h-4 w-4" /> Scan package
            </button>
            <button type="button" className="btn-secondary text-sm" onClick={() => setCreating(blankInitial() ?? {})}>
              Add as new food
            </button>
          </div>
          <div className="flex items-end gap-2">
            <label className="label flex flex-1 flex-col gap-1.5">
              Or just enter calories for {qtyText(line.qty, line.unit)}
              <input className="input" inputMode="decimal" value={manualKcal} onChange={(e) => setManualKcal(e.target.value)} placeholder="kcal" />
            </label>
            <button type="button" className="btn-primary" disabled={!(parseFloat(manualKcal) >= 0)} onClick={() => onManual(line, parseFloat(manualKcal))}>
              Use
            </button>
          </div>
        </div>
      )}
    </Sheet>
  );
}


/** "1 scoop of yogurt weighs __ g": fills the missing portion weight so calories can be worked out. */
function UnitWeight({ food, unit, onSaved }: { food: Pick<Food, '_id' | 'name' | 'gramsPer'>; unit: Unit; onSaved: () => void }) {
  const qc = useQueryClient();
  const [grams, setGrams] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const save = async () => {
    setBusy(true);
    try {
      await apiClient.put(`/foods/${food._id}`, { gramsPer: { ...food.gramsPer, [unit]: parseFloat(grams) } });
      await qc.invalidateQueries({ queryKey: keys.foods });
      toast(`Saved: 1 ${unit} of ${food.name.toLowerCase()} = ${parseFloat(grams)} g`);
      onSaved();
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-amber-50 p-3">
      <label className="text-[13px] font-medium text-amber-900" htmlFor="unit-weight">
        How much does 1 {unit} of {food.name.toLowerCase()} weigh?
      </label>
      <div className="flex items-center gap-2">
        <input id="unit-weight" className="input flex-1" inputMode="decimal" placeholder="grams" value={grams} onChange={(e) => setGrams(e.target.value)} />
        <button type="button" className="btn-primary" disabled={busy || !(parseFloat(grams) > 0)} onClick={save}>
          Save
        </button>
      </div>
      <p className="text-xs text-amber-900">Saved with the food, so you only do this once.</p>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}

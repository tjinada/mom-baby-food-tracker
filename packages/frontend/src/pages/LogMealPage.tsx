import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Bookmark, Calculator, Check, ChevronRight, CookingPot, HelpCircle, Minus, Pencil, Plus, RotateCcw, ScanBarcode, Search, Trash2 } from 'lucide-react';
import {
  ALLERGENS,
  COUNT_UNITS,
  computeEntry,
  explainKcal,
  weightPromptUnit,
  foodCategory,
  foodPrep,
  VOLUME_ML,
  ownFirst,
  formulaIntent,
  kcalFor,
  guessAllergens,
  matchScore,
  parseMealText,
  resolveLines,
  type Allergen,
  type ConsumptionGroup,
  type EntryBody,
  type Food,
  type ResolvedLine,
  type Unit,
  type Who,
} from '@mbft/shared';
import { apiClient, getErrorMessage } from '@/api/client';
import { keys, useEntry, useFoods, useRecentEntries, useSavedMeals, useSettings, useWrite } from '@/api/hooks';
import { defaultEntryTime, formatDate, formatTime, fromLocalInput, localDate, toLocalInput } from '@/lib/dates';
import { clearDraft, loadDraft, newClientId, saveDraft } from '@/lib/drafts';
import { MEASURE_NOTE, allergenLabel, kcal, num, parseAmount, qtyText, unitLabel } from '@/lib/format';
import { cn } from '@/lib/utils';
import { FoodForm, type FoodFormProps } from '@/components/FoodForm';
import { BarcodeScanner, productToInitial } from '@/components/BarcodeScanner';
import { UsdaLookup } from '@/components/UsdaLookup';
import { AllergenChips, AllergenSummary, Badge, Disclosure, ErrorText, Field, FieldError, PageHeader, Segmented, Sheet, Skeleton, Spinner, StickyActions } from '@/components/ui';
import { promptDialog, toast } from '@/components/feedback';

const FRACTIONS = [
  { value: 0.25, label: '¼', ariaLabel: 'One quarter' },
  { value: 0.5, label: '½', ariaLabel: 'Half' },
  { value: 0.75, label: '¾', ariaLabel: 'Three quarters' },
  { value: 1, label: 'All', ariaLabel: 'All of it' },
];
const AMOUNT_UNITS: Unit[] = ['tbsp', 'tsp', 'g', 'ml', 'oz', 'cup'];

interface LineView extends ResolvedLine {
  index: number;
  manualKcal?: number;
  /** Calories for the full amount written, when known. */
  finalKcal?: number;
  finalAllergens: Allergen[];
  inferredAllergens: Allergen[];
  reviewed: boolean;
  unsure: boolean;
  separate: boolean;
}

interface AllergenOverride {
  allergens: Allergen[];
  unsure?: boolean;
}

/** Everything a half-typed meal needs to come back exactly as it was. */
interface MealDraft {
  who: Who;
  text: string;
  pins: Record<string, string>;
  manual: Record<string, number>;
  separate: Record<string, number>;
  bowlMode: 'fraction' | 'amount';
  fraction: number;
  customPct: string;
  prepQty: string;
  eatenQty: string;
  amountUnit: Unit;
  notes: string;
  overrides: Record<string, AllergenOverride>;
  clientId: string;
  time: string;
  /** True while the share eaten has not been chosen yet (a draft from a saved or repeated meal). */
  portionAsked?: boolean;
  prepFrom?: 'saved' | 'repeat';
}

const draftKey = (who: Who) => `meal-${who}`;

export function LogMealPage() {
  const [params] = useSearchParams();
  const editId = params.get('id') ?? undefined;
  const savedId = params.get('saved') ?? undefined;
  // A saved meal opened to change its recipe: same rows and amount editor, nothing is logged
  const recipeId = params.get('recipe') ?? undefined;
  const [recipeName, setRecipeName] = useState('');
  const [recipeBusy, setRecipeBusy] = useState(false);
  const navigate = useNavigate();
  const qc = useQueryClient();

  const { data: foods = [], isLoading: foodsLoading } = useFoods();
  const formulaSpoons = useSettings().data?.formulaSpoons;
  const { data: saved = [] } = useSavedMeals();
  const { data: editing } = useEntry(editId);
  // An earlier meal opened as a new draft: same ingredients and amounts, a new time, and nothing logged until Log is pressed
  const repeatId = params.get('repeat') ?? undefined;
  const { data: repeating } = useEntry(editId ? undefined : repeatId);
  const [repeatedFrom, setRepeatedFrom] = useState<string>();

  const [who, setWho] = useState<Who>((params.get('who') as Who) || 'baby');
  const [text, setText] = useState('');
  const [pins, setPins] = useState<Record<string, string>>({}); // line text -> food id
  const [manual, setManual] = useState<Record<string, number>>({}); // line text -> kcal typed by hand
  const [separate, setSeparate] = useState<Record<string, number>>({}); // line text -> share drunk, for a feed given beside the bowl
  const [bowlMode, setBowlMode] = useState<'fraction' | 'amount'>('fraction');
  const [fraction, setFraction] = useState(1);
  const [customPct, setCustomPct] = useState('');
  const [prepQty, setPrepQtyRaw] = useState('');
  const [batchBusy, setBatchBusy] = useState(false);
  // Until the bowl size is typed, loaded or restored, it follows the ingredients added up
  const [prepTouched, setPrepTouched] = useState(false);
  const setPrepQty = (v: string) => { setPrepQtyRaw(v); setPrepTouched(v.trim() !== ''); };
  // A draft opened from a saved meal or an earlier meal: the share eaten is for the person to say, never assumed
  const [portionAsked, setPortionAsked] = useState(false);
  // Where a prefilled prepared amount came from, shown until it is edited
  const [prepFrom, setPrepFrom] = useState<'saved' | 'repeat'>();
  const [eatenQty, setEatenQty] = useState('');
  // The list box is for pasting a texted note; adding by search is the main way
  const [pasteOpen, setPasteOpen] = useState(false);
  const [amountUnit, setAmountUnit] = useState<Unit>('tbsp');
  const [time, setTime] = useState(() => defaultEntryTime(params.get('date')));
  const [notes, setNotes] = useState('');
  const [overrides, setOverrides] = useState<Record<string, AllergenOverride>>({});
  const [clientId, setClientId] = useState(newClientId);
  const [refreshBasis, setRefreshBasis] = useState(false);
  const [usedSavedId, setUsedSavedId] = useState<string>();
  const [error, setError] = useState<string>();
  const [lineSheet, setLineSheet] = useState<LineView>();
  const [reopenRaw, setReopenRaw] = useState<string>();
  const [allergenSheet, setAllergenSheet] = useState<LineView>();
  const [addOpen, setAddOpen] = useState(false);
  const [pendingDraft, setPendingDraft] = useState<{ data: MealDraft; savedAt: Date }>();
  const dirty = useRef(false);
  const textRef = useRef<HTMLTextAreaElement>(null);

  const applyDraft = (d: MealDraft) => {
    setWho(d.who);
    setText(d.text);
    setPins(d.pins ?? {});
    setManual(d.manual ?? {});
    setSeparate(d.separate ?? {});
    setBowlMode(d.bowlMode ?? 'fraction');
    setFraction(d.fraction ?? 1);
    setCustomPct(d.customPct ?? '');
    setPrepQty(d.prepQty ?? '');
    setEatenQty(d.eatenQty ?? '');
    setAmountUnit(d.amountUnit ?? 'tbsp');
    setNotes(d.notes ?? '');
    setOverrides(d.overrides ?? {});
    setClientId(d.clientId ?? newClientId());
    setPortionAsked(!!d.portionAsked);
    setPrepFrom(d.prepFrom);
    if (d.time) setTime(d.time);
    dirty.current = true;
  };

  // Offer back a meal that was typed but never saved (not when editing or opening a saved meal)
  useEffect(() => {
    if (editId || savedId || recipeId || repeatId) return;
    const d = loadDraft<MealDraft>(draftKey(who));
    setPendingDraft(d?.data.text?.trim() ? d : undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [who, editId, savedId]);

  // Load an entry for editing
  useEffect(() => {
    if (!editing) return;
    setWho(editing.who);
    const raws = editing.items.map((i) => i.raw || `${i.qty} ${i.unit} ${i.foodName}`);
    setText(raws.join('\n'));
    setPins(Object.fromEntries(editing.items.map((i, n) => [raws[n], i.foodId]).filter(([, id]) => id) as Array<[string, string]>));
    setManual(Object.fromEntries(editing.items.map((i, n) => [raws[n], i] as const).filter(([, i]) => i.manualKcal).map(([r, i]) => [r, i.kcal])));
    const groups = editing.groups ?? [{ kind: 'bowl' as const, fraction: editing.fractionEaten }];
    setSeparate(Object.fromEntries(editing.items.map((i, n) => [raws[n], i] as const).filter(([, i]) => (i.group ?? 0) > 0).map(([r, i]) => [r, groups[i.group ?? 0]?.fraction ?? 1])));
    const bowl = groups[0];
    if (bowl?.prepared && bowl.eaten) {
      setBowlMode('amount');
      setPrepQty(String(bowl.prepared.qty));
      setEatenQty(String(bowl.eaten.qty));
      setAmountUnit(bowl.prepared.unit);
    } else {
      setBowlMode('fraction');
      const f = bowl?.fraction ?? 1;
      setFraction(f);
      setCustomPct(FRACTIONS.some((x) => x.value === f) ? '' : String(Math.round(f * 100)));
    }
    setOverrides(
      Object.fromEntries(
        editing.items.map((i, n) => [raws[n], i] as const).filter(([, i]) => i.allergensReviewed || i.allergensUnsure).map(([r, i]) => [r, { allergens: i.allergens, unsure: i.allergensUnsure }])
      )
    );
    setTime(toLocalInput(editing.time));
    setNotes(editing.notes ?? '');
  }, [editing]);

  useEffect(() => {
    if (!repeating || repeatedFrom === repeating._id) return;
    setWho(repeating.who);
    const raws = repeating.items.map((i) => i.raw || `${i.qty} ${i.unit} ${i.foodName}`);
    setText(raws.join('\n'));
    setPins(Object.fromEntries(repeating.items.map((i, n) => [raws[n], i.foodId]).filter(([, id]) => id) as Array<[string, string]>));
    setManual(Object.fromEntries(repeating.items.map((i, n) => [raws[n], i] as const).filter(([, i]) => i.manualKcal).map(([r, i]) => [r, i.kcal])));
    // The amount eaten is for the person to choose again: it is not carried over
    setSeparate(Object.fromEntries(repeating.items.map((i, n) => [raws[n], i] as const).filter(([, i]) => (i.group ?? 0) > 0).map(([r]) => [r, 1])));
    // What was made can be the same again, so a measured prepared amount comes along, marked as copied and open to change.
    // What was eaten never does: it has to be entered for this meal.
    const made = (repeating.groups ?? [])[0]?.prepared;
    if (repeating.who === 'baby' && made && made.qty > 0 && AMOUNT_UNITS.includes(made.unit)) {
      setBowlMode('amount');
      setPrepQty(String(made.qty));
      setAmountUnit(made.unit);
      setPrepFrom('repeat');
    } else {
      setBowlMode('fraction');
      setPrepQty('');
      setPrepFrom(undefined);
    }
    setEatenQty('');
    setFraction(1);
    setCustomPct('');
    setPortionAsked(repeating.who === 'baby');
    setPendingDraft(undefined);
    setRepeatedFrom(repeating._id);
    dirty.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repeating]);

  // Open a saved meal as a new draft. Nothing is logged until Log is pressed.
  useEffect(() => {
    const id = recipeId ?? savedId;
    if (!id || editId) return;
    const m = saved.find((s) => s._id === id);
    if (m && usedSavedId !== m._id) {
      loadSaved(m._id);
      if (recipeId) {
        setRecipeName(m.name);
        setBowlMode('fraction');
        setFraction(1);
        setPortionAsked(false);
        setPrepFrom(undefined);
        dirty.current = false;
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedId, recipeId, saved]);

  const loadSaved = (id: string) => {
    const m = saved.find((s) => s._id === id);
    if (!m) return;
    setWho(m.who);
    setText(m.text);
    setPins(m.pins ?? {});
    setManual({});
    setSeparate({});
    setOverrides({});
    setUsedSavedId(m._id);
    setPendingDraft(undefined);
    if (m.yield) {
      setBowlMode('amount');
      setPrepQty(String(m.yield.qty));
      setEatenQty('');
      setAmountUnit(m.yield.unit);
      setPrepFrom('saved');
    } else {
      setBowlMode('fraction');
      setPrepQty('');
      setEatenQty('');
      setFraction(1);
      setCustomPct('');
      setPrepFrom(undefined);
    }
    setPortionAsked(m.who === 'baby');
    dirty.current = true;
  };

  const lines: LineView[] = useMemo(() => {
    const parsed = parseMealText(text);
    const indexPins: Record<number, string> = {};
    parsed.forEach((p, i) => pins[p.raw] && (indexPins[i] = pins[p.raw]));
    return resolveLines(parsed, foods, indexPins, { formulaSpoons }).map((l, index) => {
      const m = manual[l.raw];
      // What the food is tagged with, plus anything the typed words give away ("tofu stir fry with soy sauce")
      // When the line is simply one of the foods by name, that food's own tags are the record: a word in its name
      // ("formula" suggests dairy) must not add a tag the product does not have
      const own = l.food ? foods.find((f) => f._id === l.food!._id) : undefined;
      const isNamedFood = !!own && [own.name, ...own.aliases].some((n) => matchScore(l.foodText, n) >= 0.99);
      const inferred = [...new Set([...(l.food ? l.allergens : []), ...(isNamedFood ? [] : guessAllergens(l.foodText))])] as Allergen[];
      const o = overrides[l.raw];
      return {
        ...l,
        index,
        manualKcal: m,
        finalKcal: m ?? l.kcal,
        inferredAllergens: inferred,
        finalAllergens: o ? o.allergens : inferred,
        reviewed: !!o && !o.unsure,
        unsure: !!o?.unsure,
        separate: who === 'baby' && separate[l.raw] !== undefined,
      };
    });
  }, [text, foods, pins, manual, overrides, separate, who, formulaSpoons]);

  const isBaby = who === 'baby';
  const label = lines[0]?.label;
  const bowlLines = lines.filter((l) => !l.separate);
  const sepLines = lines.filter((l) => l.separate);

  // The bowl's share eaten, from a fraction or from measured amounts
  // The bowl's size from its ingredients, in the chosen unit, when every ingredient is a known volume
  const autoPrep = useMemo(() => {
    const per = VOLUME_ML[amountUnit];
    if (!per || bowlLines.length === 0) return undefined;
    let ml = 0;
    for (const l of bowlLines) {
      const v = VOLUME_ML[l.unit];
      const pu = l.food?.perUnit;
      if (v) ml += l.qty * v;
      else if (pu?.ml && pu.unit === l.unit) ml += l.qty * pu.ml;
      else return undefined;
    }
    return Math.round((ml / per) * 100) / 100;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines, amountUnit]);
  const prepText = prepTouched ? prepQty : autoPrep !== undefined ? String(autoPrep) : '';
  const prep = parseAmount(prepText);
  const eatenAmt = parseAmount(eatenQty);
  const pct = customPct.trim() === '' ? undefined : parseAmount(customPct);
  const bowlGroup: ConsumptionGroup =
    bowlMode === 'amount'
      ? { kind: 'bowl', fraction: 1, prepared: { qty: prep ?? 0, unit: amountUnit }, eaten: { qty: eatenAmt ?? -1, unit: amountUnit } }
      : { kind: 'bowl', fraction: customPct.trim() !== '' ? (pct === undefined ? -1 : pct / 100) : fraction };
  const portionUnanswered = isBaby && !recipeId && portionAsked && bowlMode === 'fraction' && customPct.trim() === '' && bowlLines.length > 0;
  const amountIncomplete = (isBaby && bowlMode === 'amount' && bowlLines.length > 0 && (prep === undefined || eatenAmt === undefined)) || portionUnanswered;

  const body: EntryBody = useMemo(() => {
    const sepIndex = new Map(sepLines.map((l, i) => [l.raw, i + 1]));
    return {
      who,
      kind: 'meal',
      time: (() => {
        try {
          return fromLocalInput(time);
        } catch {
          return new Date().toISOString();
        }
      })(),
      label,
      notes: notes.trim() || undefined,
      groups: isBaby ? [bowlGroup, ...sepLines.map((l) => ({ kind: 'separate' as const, fraction: separate[l.raw] ?? 1 }))] : [{ kind: 'bowl', fraction: 1 }],
      items: lines.map((l) => ({
        raw: l.raw,
        foodId: l.food?._id,
        // For mom, keep her own words: "tofu stir fry with soy sauce" says more than the matched "Tofu"
        foodName: who === 'mom' ? l.foodText : (l.food?.name ?? l.foodText),
        qty: l.qty,
        unit: l.unit,
        ...(l.manualKcal !== undefined ? { kcal: l.manualKcal, manualKcal: true } : {}),
        allergens: l.finalAllergens,
        allergensInferred: l.inferredAllergens,
        ...(l.reviewed ? { allergensReviewed: true } : {}),
        ...(l.unsure ? { allergensUnsure: true } : {}),
        ...(sepIndex.has(l.raw) ? { group: sepIndex.get(l.raw) } : {}),
      })),
      ...(editId ? { refreshBasis } : { clientId }),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [who, time, label, notes, lines, separate, bowlMode, fraction, customPct, prepText, eatenQty, amountUnit, clientId, refreshBasis, editId]);

  // The same engine the server stores with, so the preview and the saved entry cannot disagree
  const preview = useMemo(() => computeEntry({ ...body, acknowledgeUnknown: true }, foods, editing), [body, foods, editing]);
  const entry = preview.entry;
  const unknown = isBaby ? (entry.unknownCount ?? 0) : 0;
  const needsPrep = lines.filter((l) => l.problem === 'needs_prep' && l.manualKcal === undefined);
  const groupProblem = (g: number) => (g === 0 && amountIncomplete ? undefined : preview.problems.find((p) => p.group === g)?.message);
  const bowlWhole = entry.items.filter((i) => (i.group ?? 0) === 0 && i.kcalKnown !== false).reduce((s, i) => s + i.kcal, 0);
  const bowlFraction = entry.groups?.[0]?.fraction ?? 1;
  const allergens = entry.allergens;

  // When editing: would today's food values give a different total than the one logged?
  const refreshed = useMemo(
    () => (editing && !refreshBasis ? computeEntry({ ...body, refreshBasis: true, acknowledgeUnknown: true }, foods, editing).entry.totalKcal : undefined),
    [body, foods, editing, refreshBasis]
  );
  const basisChanged = refreshed !== undefined && Math.abs(refreshed - entry.totalKcal) >= 0.5;

  // Keep the draft on the phone while typing
  useEffect(() => {
    if (editId || recipeId || !dirty.current) return;
    if (!text.trim()) return clearDraft(draftKey(who));
    saveDraft<MealDraft>(draftKey(who), { who, text, pins, manual, separate, bowlMode, fraction, customPct, prepQty, eatenQty, amountUnit, notes, overrides, clientId, time, portionAsked, prepFrom });
  }, [editId, who, text, pins, manual, separate, bowlMode, fraction, customPct, prepQty, eatenQty, amountUnit, notes, overrides, clientId, time, portionAsked, prepFrom]);

  const touch = () => {
    dirty.current = true;
    setError(undefined);
  };

  const save = useWrite<EntryBody>(editId ? 'put' : 'post', editId ? `/entries/${editId}` : '/entries');
  const saveMeal = useWrite<unknown>('post', '/meals/saved', [keys.saved]);

  const blocking = preview.problems.filter((p) => p.code !== 'unknown_unacknowledged');
  const firstUnresolved = lines.find((l) => l.finalKcal === undefined);

  const submit = async (acknowledgeUnknown: boolean) => {
    if (save.isPending) return;
    setError(undefined);
    if (!lines.length) return setError('Add at least one food.');
    if (isBaby && needsPrep.length) return setError('Choose prepared or powder for the formula line first.');
    if (portionUnanswered) return setError('Choose how much of it was eaten. This is a copy, so the amount eaten is not carried over.');
    if (amountIncomplete) return setError('Enter both the prepared and the eaten amount, or switch to a fraction.');
    if (blocking.length) return setError(blocking[0].message);
    try {
      const res = (await save.mutateAsync({ ...body, acknowledgeUnknown })) as { queued?: boolean };
      if (usedSavedId) apiClient.post(`/meals/saved/${usedSavedId}/used`).then(() => qc.invalidateQueries({ queryKey: keys.saved })).catch(() => undefined);
      clearDraft(draftKey(who));
      toast(
        res?.queued
          ? 'Saved on this phone. Will sync when online.'
          : editId
            ? 'Meal updated'
            : isBaby
              ? unknown
                ? `Logged ${kcal(entry.totalKcal)} kcal known, ${unknown} unknown`
                : `Logged ${kcal(entry.totalKcal)} kcal`
              : "Mom's meal logged",
        res?.queued ? 'queued' : 'ok'
      );
      navigate('/');
    } catch (e) {
      // The form stays exactly as typed, and the same save can be sent again without being stored twice
      setError(`${getErrorMessage(e)} Nothing was lost: check and try again.`);
    }
  };

  const recipeMeal = recipeId ? saved.find((x) => x._id === recipeId) : undefined;
  const recipeTextChanged = !!recipeMeal && lines.map((l) => l.raw).join('\n') !== recipeMeal.text.trim();
  const saveRecipe = async () => {
    const m = recipeMeal;
    if (!m || recipeBusy) return;
    setError(undefined);
    if (!recipeName.trim()) return setError('Give the meal a name.');
    if (!lines.length) return setError('Add at least one ingredient.');
    // The typical prepared amount is optional. It is kept exactly as typed and never worked out from the ingredients.
    const typed = prepTouched ? prepQty.trim() : '';
    const y = typed ? parseAmount(typed) : undefined;
    if (typed && !(y !== undefined && y > 0)) return setError('The typical prepared amount must be a number above 0, or left empty.');
    setRecipeBusy(true);
    try {
      const usedPins = Object.fromEntries(lines.filter((l) => pins[l.raw]).map((l) => [l.raw, pins[l.raw]]));
      const nextText = lines.map((l) => l.raw).join('\n');
      await apiClient.put(`/meals/saved/${m._id}`, { name: recipeName.trim(), who: m.who, text: nextText, pins: usedPins, ...(m.who === 'baby' ? { yield: y ? { qty: y, unit: amountUnit } : null } : {}) });
      await qc.invalidateQueries({ queryKey: keys.saved });
      toast(`Saved “${recipeName.trim()}”`);
      navigate('/foods?tab=meals');
    } catch (e) {
      setError(`${getErrorMessage(e)} Nothing was lost: check and try again.`);
    } finally {
      setRecipeBusy(false);
    }
  };

  // A prepared batch keeps this food and its measured amount without logging anything
  const saveAsBatch = async () => {
    setError('');
    const amount = prep ?? autoPrep;
    if (!amount || amount <= 0) {
      setError('A batch needs its prepared amount. Choose “By amount” under “How much was eaten” and enter how much was made.');
      return;
    }
    if (sepLines.length > 0) {
      setError('A batch is one mixed food. Move the separately served items back into the bowl, or log them on their own.');
      return;
    }
    const name = await promptDialog({ title: 'Save as a prepared batch', label: 'Name', initial: label ?? saved.find((s) => s._id === usedSavedId)?.name ?? '', placeholder: 'Oatmeal with banana', confirmLabel: 'Save batch' });
    if (!name?.trim()) return;
    setBatchBusy(true);
    try {
      await apiClient.post('/batches', {
        name: name.trim(),
        preparedAt: body.time,
        items: body.items.map((i) => ({ raw: i.raw, foodId: i.foodId, foodName: i.foodName, qty: i.qty, unit: i.unit, ...(i.manualKcal ? { kcal: i.kcal, manualKcal: true } : {}) })),
        yield: { qty: amount, unit: amountUnit },
      });
      qc.invalidateQueries({ queryKey: keys.batches });
      clearDraft(draftKey(who));
      toast(`Saved the batch “${name.trim()}”. Nothing is logged yet.`);
      navigate('/batches');
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setBatchBusy(false);
    }
  };

  const saveAsMeal = async () => {
    const name = await promptDialog({
      title: 'Save as a reusable meal',
      label: 'Name',
      initial: label ?? saved.find((s) => s._id === usedSavedId)?.name ?? '',
      placeholder: isBaby ? 'Morning cereal bowl' : 'Usual breakfast',
    });
    if (!name?.trim()) return;
    try {
      const usedPins = Object.fromEntries(lines.filter((l) => pins[l.raw]).map((l) => [l.raw, pins[l.raw]]));
      await saveMeal.mutateAsync({
        name: name.trim(),
        who,
        text: lines.map((l) => l.raw).join('\n'),
        ...(Object.keys(usedPins).length ? { pins: usedPins } : {}),
        ...(isBaby && bowlMode === 'amount' && prep ? { yield: { qty: prep, unit: amountUnit } } : {}),
      });
      toast(`Saved “${name.trim()}” to Foods`);
    } catch (e) {
      setError(getErrorMessage(e));
    }
  };

  const pinFood = async (line: LineView, food: Food, remember: boolean) => {
    touch();
    setPins((p) => ({ ...p, [line.raw]: food._id }));
    setManual(({ [line.raw]: _, ...rest }) => rest);
    setLineSheet(undefined);
    // "formula" alone must keep asking, so it is never remembered as one product
    const ambiguous = formulaIntent(line.foodText, line.unit) === 'ask';
    const known = [food.name, ...food.aliases].some((n) => matchScore(line.foodText, n) >= 0.99);
    if (remember && !known && !ambiguous && who === 'baby') {
      try {
        await apiClient.put(`/foods/${food._id}`, { aliases: [...food.aliases, line.foodText.toLowerCase()] });
        qc.invalidateQueries({ queryKey: keys.foods });
      } catch {
        /* alias is a nice-to-have */
      }
    }
  };

  const formulaFoods = (prepState: 'prepared' | 'powder') => ownFirst(foods.filter((f) => foodCategory(f) === 'formula' && foodPrep(f) === prepState));
  const choosePrep = (line: LineView, prepState: 'prepared' | 'powder') => {
    const options = formulaFoods(prepState);
    if (options.length === 1) return pinFood(line, options[0], false);
    // No product, or several: let the person pick or add one
    setLineSheet({ ...line, foodText: prepState === 'powder' ? 'formula powder' : 'prepared formula' });
  };

  /** Rewrite one line's amount and unit in the text, keeping its food, its bowl/separate choice and its allergen review. */
  useEffect(() => {
    if (!reopenRaw) return;
    const l = lines.find((x) => x.raw.trim() === reopenRaw.trim());
    if (l) { setLineSheet(l); setReopenRaw(undefined); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reopenRaw, lines]);

  const changeAmount = (line: LineView, qty: number, unit: Unit) => {
    const next = `${num(qty, 2)} ${unit} ${line.foodText}`;
    setLineSheet(undefined);
    if (next === line.raw) return;
    // A spoon whose weight is not known yet: come straight back to ask for it
    if (line.food && kcalFor(line.food, qty, unit).kcal === undefined) setReopenRaw(next);
    touch();
    setText((t) => {
      const rows = t.split('\n');
      const at = rows.findIndex((r) => r.trim() === line.raw.trim());
      if (at < 0) return t;
      rows[at] = next;
      return rows.join('\n');
    });
    const move = <T,>(m: Record<string, T>): Record<string, T> => {
      if (!(line.raw in m)) return m;
      const { [line.raw]: v, ...rest } = m;
      return { ...rest, [next]: v };
    };
    setPins((m) => (line.food ? { ...move(m), [next]: m[line.raw] ?? line.food._id } : move(m)));
    setSeparate(move);
    setOverrides(move);
    // Calories typed by hand were for the old amount
    setManual(({ [line.raw]: _, ...rest }) => rest);
  };

  /** Take one ingredient out of the meal. Nothing else changes. */
  const removeLine = (line: LineView) => {
    touch();
    setLineSheet(undefined);
    setText((t) => {
      const rows = t.split('\n');
      const at = rows.findIndex((r) => r.trim() === line.raw.trim());
      if (at >= 0) rows.splice(at, 1);
      return rows.join('\n');
    });
    // Another identical line keeps its settings
    if (lines.filter((l) => l.raw === line.raw).length > 1) return;
    const drop = <T,>({ [line.raw]: _, ...rest }: Record<string, T>): Record<string, T> => rest;
    setPins(drop);
    setSeparate(drop);
    setOverrides(drop);
    setManual(drop);
  };

  const addLine = (lineText: string, foodId?: string) => {
    touch();
    setText((t) => (t.trim() ? `${t.replace(/\s+$/, '')}\n${lineText}` : lineText));
    if (foodId) setPins((p) => ({ ...p, [lineText]: foodId }));
    // Once the sheet and the keyboard are gone, show the new row instead of wherever the page landed
    window.setTimeout(() => document.getElementById('meal-rows')?.lastElementChild?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 350);
  };

  const savedForWho = saved.filter((s) => s.who === who);
  const dateNote = !editId && params.get('date') && params.get('date') !== localDate() ? `For ${formatDate(params.get('date')!, { weekday: 'short', month: 'short', day: 'numeric' })}` : undefined;

  if (editId && !editing) return <Spinner label="Loading meal" />;

  return (
    <div className="flex min-h-[calc(100dvh-5rem)] flex-col gap-4">
      <PageHeader title={recipeId ? 'Edit saved meal' : editId ? 'Edit meal' : isBaby ? 'Solid meal' : "Log mom's meal"} subtitle={dateNote} back />

      {pendingDraft && !dirty.current && (
        <div role="status" className="card flex flex-col gap-2 p-3">
          <p className="text-sm">
            <span className="font-semibold">Unsaved {isBaby ? 'meal' : "mom's meal"} from {formatTime(pendingDraft.savedAt)}.</span>{' '}
            <span className="text-slate-600">{pendingDraft.data.text.split('\n')[0]}{pendingDraft.data.text.includes('\n') ? '…' : ''}</span>
            {pendingDraft.data.time && pendingDraft.data.time.slice(0, 10) !== time.slice(0, 10) && (
              <span className="block text-slate-700" data-draft-day>It was started for {formatDate(pendingDraft.data.time.slice(0, 10), { weekday: 'short', month: 'short', day: 'numeric' })}. Restoring it keeps that date and time, which you can change.</span>
            )}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn-secondary" onClick={() => { clearDraft(draftKey(who)); setPendingDraft(undefined); }}>
              Discard
            </button>
            <button type="button" className="btn-primary" onClick={() => { applyDraft(pendingDraft.data); setPendingDraft(undefined); }}>
              Restore
            </button>
          </div>
        </div>
      )}

      {repeatedFrom && repeating && !editId && (
        <p role="status" className="rounded-2xl bg-elevated/60 p-3 text-[13px] text-slate-700 ring-1 ring-slate-200">
          A copy of the {formatTime(repeating.time)} meal from {formatDate(repeating.time, { month: 'short', day: 'numeric' })}. Nothing is logged until you press Log, and the earlier meal is not changed. {prepFrom === 'repeat' ? 'The prepared amount is copied. ' : ''}How much was eaten is not copied: enter it for this meal. Calories are worked out from your foods as they are now.
        </p>
      )}

      {usedSavedId && !recipeId && !editId && !repeatedFrom && isBaby && portionAsked && (
        <p role="status" className="rounded-2xl bg-elevated/60 p-3 text-[13px] text-slate-700 ring-1 ring-slate-200" data-saved-draft>
          New draft from the saved meal “{saved.find((x) => x._id === usedSavedId)?.name}”. Nothing is logged yet. {prepFrom === 'saved' ? 'The prepared amount comes from the saved meal. ' : ''}Enter how much was eaten.
        </p>
      )}

      {recipeId && (
        <>
          <p className="hint -mt-2">This changes the recipe for next time. Nothing is logged, and meals already logged stay as they are.</p>
          <Field label="Name">
            <input className="input" value={recipeName} maxLength={80} onChange={(e) => { touch(); setRecipeName(e.target.value); }} />
          </Field>
        </>
      )}

      {!editId && !recipeId && (
        <Segmented
          label="Who ate"
          options={[
            { value: 'baby', label: 'Baby' },
            { value: 'mom', label: 'Mom' },
          ]}
          value={who}
          onChange={(w) => { setWho(w); dirty.current = false; }}
        />
      )}

      {savedForWho.length > 0 && !editId && !recipeId && (
        <div className="flex flex-col gap-1.5">
          <span className="eyebrow">Saved meals</span>
          <div className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1">
            {savedForWho.map((m) => (
              <button
                key={m._id}
                type="button"
                aria-pressed={usedSavedId === m._id}
                onClick={() => loadSaved(m._id)}
                className={cn('flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl px-3 text-sm ring-1', usedSavedId === m._id ? 'bg-primary-100 font-semibold text-primary-800 ring-primary-400' : 'bg-elevated ring-slate-200')}
              >
                <Bookmark className="h-4 w-4 text-solid" aria-hidden />
                {m.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {isBaby && <h2 className="label -mb-2">Ingredients</h2>}

      <div id="meal-text-box" className={cn('flex flex-col gap-1.5', isBaby && !pasteOpen && 'hidden')}>
        <label htmlFor="meal-text" className="label">
          {isBaby ? 'Ingredients, one per line' : 'What mom ate, one food per line'}
        </label>
        <textarea
          id="meal-text"
          ref={textRef}
          className="input h-32 resize-none py-2.5 leading-snug"
          value={text}
          onChange={(e) => { touch(); setText(e.target.value); }}
          placeholder={isBaby ? '1 tbsp rice cereal\n3 tbsp prepared formula\n1 tbsp banana puree' : 'tofu stir fry\ntoast with butter'}
          aria-describedby="meal-text-hint"
        />
        <p id="meal-text-hint" className="hint">
          {isBaby ? 'Type or paste the way you would text it. It stays in step with the ingredients below. A separate bottle is quicker from Log, then Breast milk or Formula.' : 'No amounts needed. Likely allergens are tagged from the words; tap a line to check them.'}
        </p>
      </div>

      {foodsLoading && lines.length > 0 && <Skeleton className="h-24" />}

      {lines.length > 0 && !foodsLoading && (
        <section id="meal-rows" className="card scroll-mt-4 divide-y divide-slate-100 overflow-hidden" aria-label={isBaby ? 'Ingredients' : 'Foods and allergens'}>
          {lines.map((l) =>
            isBaby ? (
              <BabyRow key={`${l.raw}-${l.index}`} l={l} hasBowl={lines.length > 1} onOpen={() => setLineSheet(l)} onPrep={(p) => choosePrep(l, p)} />
            ) : (
              <button key={`${l.raw}-${l.index}`} type="button" onClick={() => setAllergenSheet(l)} className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-slate-100">
                <span className="min-w-0 break-words text-[15px]">{l.foodText}</span>
                <span className="flex shrink-0 flex-wrap justify-end gap-1">
                  {l.unsure ? (
                    <Badge tone="warn" icon={<HelpCircle className="h-3 w-3" aria-hidden />}>Not sure</Badge>
                  ) : l.finalAllergens.length ? (
                    <AllergenChips allergens={l.finalAllergens} tone={l.reviewed ? 'confirmed' : 'inferred'} detail className="justify-end" />
                  ) : (
                    <span className="text-[13px] text-slate-600">{l.reviewed ? 'No allergens, checked' : 'None found, not checked'}</span>
                  )}
                </span>
              </button>
            )
          )}
        </section>
      )}

      {isBaby && (
        <div className="flex flex-col gap-1">
          <button type="button" className={cn(lines.length ? 'btn-secondary' : 'btn-primary')} onClick={() => setAddOpen(true)}>
            <Plus className="h-5 w-5" aria-hidden /> {lines.length ? 'Add more ingredients' : 'Add ingredients'}
          </button>
          {lines.length === 0 && !pasteOpen && <p className="hint">Pick several foods at once and set each amount. Tap an ingredient afterwards to change or remove it.</p>}
          <button type="button" className="btn-ghost min-h-[44px] self-start text-sm" aria-expanded={pasteOpen} aria-controls="meal-text-box" onClick={() => setPasteOpen((o) => !o)}>
            {pasteOpen ? 'Hide the list box' : 'Paste or type a list'}
          </button>
        </div>
      )}

      {!isBaby && lines.length > 0 && (
        <p className="hint -mt-2">“Suggested” tags are the app's guess from the words. “Checked” means you reviewed that line. Tap a line to check it.</p>
      )}

      {isBaby && lines.length > 0 && (
        <>
          {unknown > 0 || needsPrep.length > 0 ? (
            <div role="status" className="flex flex-col gap-2 rounded-2xl bg-amber-50 p-3.5">
              <p className="flex items-center gap-2 text-[15px] font-semibold text-amber-900">
                <AlertCircle className="h-5 w-5 shrink-0" aria-hidden />
                Calories incomplete · {unknown} item{unknown === 1 ? '' : 's'} need{unknown === 1 ? 's' : ''} review
              </p>
              <p className="text-[13px] text-amber-900">
                Known so far: <span className="num font-semibold">{kcal(entry.wholeKcal)} kcal</span> prepared. Items without calories are kept as unknown, never counted as zero.
              </p>
              {firstUnresolved && (
                <button type="button" className="btn-secondary self-start" onClick={() => (firstUnresolved.problem === 'needs_prep' ? document.getElementById('meal-rows')?.scrollIntoView({ block: 'center' }) : setLineSheet(firstUnresolved))}>
                  Resolve items
                </button>
              )}
            </div>
          ) : null}

          {recipeId && (
            <section className="card flex flex-col gap-2 p-4" aria-label="Typical prepared amount" data-recipe-yield>
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="section-title">Typical prepared amount</h2>
                <span className="text-[13px] text-slate-600">Optional</span>
              </div>
              <div className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-2">
                <Field label="Amount">
                  <input className="input num h-12" inputMode="decimal" value={prepTouched ? prepQty : ''} onChange={(e) => { touch(); setPrepQty(e.target.value); }} placeholder={autoPrep !== undefined ? `e.g. ${num(autoPrep, 2)}` : 'e.g. 6'} />
                </Field>
                <Field label="Unit">
                  <select className="input h-12 px-2" value={amountUnit} onChange={(e) => { touch(); setAmountUnit(e.target.value as Unit); }}>
                    {AMOUNT_UNITS.map((u) => (
                      <option key={u} value={u}>{unitLabel(u)}</option>
                    ))}
                  </select>
                </Field>
              </div>
              <p className="hint">
                How much the finished bowl usually makes. It fills in the prepared amount of the next draft, where you can still change it. It is not a record of what was made or eaten on any day. Leave it empty to say what share was eaten instead.
                {autoPrep !== undefined ? ` The ingredients add up to ${num(autoPrep, 2)} ${unitLabel(amountUnit)}.` : ''}
              </p>
              {recipeTextChanged && prepTouched && prepQty.trim() !== '' && (
                <p role="status" className="text-[13px] font-medium text-amber-900" data-yield-review>You changed the ingredients. Check that this amount still fits.</p>
              )}
            </section>
          )}
          {recipeId && (
            <p className="num text-sm text-slate-700">Whole recipe: {kcal(bowlWhole)} kcal{lines.some((l) => l.finalKcal === undefined) ? ' known' : ''}</p>
          )}
          {!recipeId && bowlLines.length > 0 && (
            <section className="card flex flex-col gap-3 p-4" aria-label="How much was eaten">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="section-title">How much did {sepLines.length ? 'he eat from the bowl' : 'baby eat'}?</h2>
                <span className="num text-sm text-slate-600">{bowlLines.length > 1 ? 'Whole bowl' : 'All of it'}: {kcal(bowlWhole)} kcal{bowlLines.some((l) => l.finalKcal === undefined) ? ' known' : ''}</span>
              </div>
              <Segmented
                label="How to say how much was eaten"
                options={[
                  { value: 'fraction', label: 'By fraction' },
                  { value: 'amount', label: 'By amount' },
                ]}
                value={bowlMode}
                onChange={(m) => { touch(); setBowlMode(m); }}
              />
              {bowlMode === 'fraction' ? (
                <div className="grid grid-cols-5 gap-1.5">
                  <div className="col-span-4">
                    <Segmented label="Share of the bowl eaten" options={FRACTIONS} value={customPct.trim() || portionAsked ? undefined : fraction} onChange={(f) => { touch(); setFraction(f); setCustomPct(''); setPortionAsked(false); }} />
                  </div>
                  <input
                    className={cn('num min-h-[44px] min-w-0 rounded-xl bg-surface text-center text-base text-slate-900 ring-1 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-primary-500', customPct ? 'ring-primary-500' : 'ring-slate-300')}
                    inputMode="decimal"
                    placeholder="%"
                    aria-label="Percent eaten"
                    aria-invalid={!!groupProblem(0) || undefined}
                    value={customPct}
                    onChange={(e) => { touch(); setCustomPct(e.target.value); }}
                  />
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 items-end gap-2">
                    <Field label="Prepared amount">
                      <input className="input num h-12" inputMode="decimal" value={prepText} onChange={(e) => { touch(); setPrepQtyRaw(e.target.value); setPrepTouched(true); setPrepFrom(undefined); }} placeholder="8" />
                    </Field>
                    <Field label="Consumed amount">
                      <input className="input num h-12" inputMode="decimal" value={eatenQty} aria-invalid={!!groupProblem(0) || undefined} onChange={(e) => { touch(); setEatenQty(e.target.value); }} placeholder="4" />
                    </Field>
                  </div>
                  <label className="flex items-center gap-2 text-sm text-slate-700">
                    Both measured in
                    <select aria-label="Unit" className="input h-12 w-[6rem] px-2" value={amountUnit} onChange={(e) => { touch(); setAmountUnit(e.target.value as Unit); }}>
                      {AMOUNT_UNITS.map((u) => (
                        <option key={u} value={u}>{unitLabel(u)}</option>
                      ))}
                    </select>
                  </label>
                  <div role="group" aria-label="Quick consumed amounts" className="flex flex-wrap gap-1.5">
                    {[0.5, 1, 1.5, 2, 3].filter((q) => prep === undefined || q <= prep).map((q) => (
                      <button key={q} type="button" aria-pressed={eatenAmt === q} className={cn('num min-h-[44px] min-w-[44px] rounded-xl px-3 text-sm font-semibold ring-1', eatenAmt === q ? 'bg-primary-600 text-white ring-primary-600' : 'bg-elevated ring-slate-300')} onClick={() => { touch(); setEatenQty(String(q)); }}>
                        {q === 0.5 ? '½' : q}
                      </button>
                    ))}
                    {prep !== undefined && (
                      <button type="button" aria-pressed={eatenAmt === prep} className={cn('min-h-[44px] min-w-[44px] rounded-xl px-3 text-sm font-semibold ring-1', eatenAmt === prep ? 'bg-primary-600 text-white ring-primary-600' : 'bg-elevated ring-slate-300')} onClick={() => { touch(); setEatenQty(String(prep)); }}>
                        All
                      </button>
                    )}
                  </div>
                </>
              )}
              <FieldError>{groupProblem(0)}</FieldError>
              {bowlMode === 'amount' && !groupProblem(0) && prep !== undefined && eatenAmt !== undefined && (
                <>
                  <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-slate-200">
                    <div className="h-full rounded-full bg-solid" style={{ width: `${Math.min(100, Math.max(0, bowlFraction * 100))}%` }} />
                  </div>
                  <p className="num flex flex-wrap justify-between gap-x-3 text-sm text-slate-700">
                    <span>{num(eatenAmt, 2)} of {num(prep, 2)} {unitLabel(amountUnit)} eaten · {num(bowlFraction * 100, 1)}%</span>
                    <span className="text-slate-600">{num(Math.max(0, prep - eatenAmt), 2)} {unitLabel(amountUnit)} not eaten</span>
                  </p>
                </>
              )}
              {bowlMode === 'amount' && <PreparedNote autoPrep={autoPrep} prep={prep} prepTouched={prepTouched} eaten={eatenAmt} unit={amountUnit} copied={prepFrom} onUseSum={() => { touch(); setPrepQty(''); setPrepFrom(undefined); }} />}
              {portionUnanswered && <p className="hint" data-portion-ask>Choose a share, or switch to “By amount”. Nothing is assumed for a copied meal.</p>}
            </section>
          )}

          {!recipeId && sepLines.map((l, i) => (
            <section key={l.raw} className="card flex flex-col gap-3 p-4" aria-label={`Separate feed: ${l.food?.name ?? l.foodText}`}>
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="section-title">Separate feed · {l.food?.name ?? l.foodText}</h2>
                <span className="num text-sm text-slate-600">{qtyText(l.qty, l.unit)}</span>
              </div>
              <Segmented label={`Share of ${l.food?.name ?? l.foodText} taken`} options={FRACTIONS} value={separate[l.raw]} onChange={(f) => { touch(); setSeparate((s) => ({ ...s, [l.raw]: f })); }} />
              <FieldError>{groupProblem(i + 1)}</FieldError>
              <p className="hint">Its own share, so a finished bottle is not reduced because the bowl was half eaten.</p>
            </section>
          ))}

          <section className={cn('card p-4', recipeId && 'hidden')} aria-live="polite">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="eyebrow">{unknown ? 'Known calories eaten' : entry.kcalEstimated ? 'Estimated calories eaten' : 'Calories eaten'}</p>
                <p className="num text-[28px] font-bold leading-tight text-primary-700">{amountIncomplete ? '–' : `${kcal(entry.totalKcal)} kcal`}</p>
                {amountIncomplete && <p className="text-[13px] text-slate-600">{portionUnanswered ? 'Not calculated yet. Choose how much was eaten above.' : 'Enter the prepared and eaten amounts above.'}</p>}
              </div>
              <div className="flex flex-col items-end gap-1">
                {unknown > 0 && <Badge tone="warn">+ {unknown} unknown</Badge>}
                {entry.kcalEstimated && <Badge>Estimate</Badge>}
                {bowlLines.length > 0 && !amountIncomplete && <span className="num text-sm text-slate-600">{Math.round(bowlFraction * 100)}% of {bowlMode === 'amount' ? 'prepared' : 'bowl'}</span>}
              </div>
            </div>
            <Disclosure summary={<><Calculator className="h-4 w-4" aria-hidden /> How calculated</>} className="mt-1">
              <ul className="flex flex-col gap-2.5 pb-1 text-[13px] text-slate-700">
                {entry.items.map((it, i) => {
                  const share = amountIncomplete && (it.group ?? 0) === 0 ? undefined : (entry.groups?.[it.group ?? 0]?.fraction ?? 1);
                  return (
                    <li key={i}>
                      <p className="font-semibold text-slate-900">{qtyText(it.qty, it.unit)} {it.foodName}{it.estimated ? ' · typical value, not from your label' : ''}</p>
                      {it.kcalKnown === false ? (
                        <p>Not known yet, so it adds nothing to the total.</p>
                      ) : it.manualKcal ? (
                        <p className="num">{num(it.kcal)} kcal typed by hand{share !== undefined && share !== 1 ? ` × ${Math.round(share * 100)}% eaten = ${num(it.kcal * share)} kcal` : ''}</p>
                      ) : it.basis ? (
                        explainKcal(it.basis, it.qty, it.unit, share).steps.map((s, n) => <p key={n} className="num">{s}</p>)
                      ) : (
                        <p className="num">{num(it.kcal)} kcal as logged{share !== undefined && share !== 1 ? ` × ${Math.round(share * 100)}% eaten = ${num(it.kcal * share)} kcal` : ''}</p>
                      )}
                    </li>
                  );
                })}
                {!amountIncomplete && <li className="num border-t border-slate-200 pt-2 font-semibold text-slate-900">Total {num(entry.totalKcal, 1)} kcal, shown as {entry.kcalEstimated ? 'about ' : ''}{kcal(entry.totalKcal)}</li>}
                {entry.items.some((it) => ['tbsp', 'tsp', 'cup', 'oz'].includes(it.unit)) && <li className="text-slate-600" data-measure-note>{MEASURE_NOTE}</li>}
                {!amountIncomplete && entry.items.length > 1 && <li className="text-slate-600">Every line is kept at full precision and rounded only when shown, so rounded lines can add up to 1 more or less than the total.</li>}
              </ul>
            </Disclosure>
          </section>
        </>
      )}

      {basisChanged && (
        <div role="status" className="card flex flex-col gap-2 p-3.5">
          <p className="text-sm">
            <span className="font-semibold">A food in this meal has been edited since it was logged.</span> This meal keeps the values from then ({kcal(entry.totalKcal)} kcal). With today's values it would be {kcal(refreshed)} kcal.
          </p>
          <button type="button" className="btn-secondary self-start" onClick={() => setRefreshBasis(true)}>
            <RotateCcw className="h-4 w-4" aria-hidden /> Use today's values
          </button>
        </div>
      )}

      <div className={cn('flex flex-col gap-4', recipeId && 'hidden')}>
        <Field label="Time">
          <input type="datetime-local" className="input" value={time} onChange={(e) => { touch(); setTime(e.target.value); }} />
        </Field>
        <Field label="Notes (optional)">
          <input className="input" value={notes} onChange={(e) => { touch(); setNotes(e.target.value); }} placeholder="Add a note…" />
        </Field>
      </div>

      {lines.length > 0 && (allergens.length > 0 || !isBaby || entry.items.some((i) => i.allergensUnsure)) && (
        <section className="card flex flex-col gap-2 p-4" aria-label="Recorded allergen tags">
          <h2 className="section-title">Recorded allergen tags</h2>
          <AllergenSummary items={entry.items} />
          {!isBaby && (
            <button type="button" className="min-h-[44px] self-start text-sm font-semibold text-primary-700" onClick={() => { const el = document.querySelector<HTMLElement>('#meal-rows button'); el?.scrollIntoView({ block: 'center' }); el?.focus(); }}>
              Review foods above
            </button>
          )}
          <p className="hint">Checked means the tags were reviewed, by you on this line or on the saved food. Suggested tags come from the name only. A food with no tag is not shown to be free of allergens, and timing does not establish a cause.</p>
        </section>
      )}

      {lines.length > 0 && !recipeId && (
        <button type="button" className="btn-ghost self-start" disabled={saveMeal.isPending} onClick={saveAsMeal}>
          <Bookmark className="h-4 w-4" aria-hidden /> {saveMeal.isSuccess ? 'Saved. Save again as another meal' : 'Save as a reusable meal'}
        </button>
      )}

      {isBaby && lines.length > 0 && !recipeId && !editId && (
        <div className="flex flex-col gap-1">
          <button type="button" className="btn-ghost self-start" disabled={batchBusy} onClick={saveAsBatch}>
            <CookingPot className="h-4 w-4" aria-hidden /> Save as a prepared batch
          </button>
          <p className="hint">For food made once and eaten over several feedings. Saving a batch counts nothing. You log each portion from it when it is eaten.</p>
        </div>
      )}

      <ErrorText>{error}</ErrorText>

      <StickyActions>
        <button
          type="button"
          className="btn-primary flex-1"
          disabled={(!lines.length && !isBaby) || save.isPending || recipeBusy}
          aria-busy={save.isPending || recipeBusy}
          onClick={() => (!lines.length ? setAddOpen(true) : recipeId ? saveRecipe() : submit(unknown > 0))}
        >
          {save.isPending || recipeBusy
            ? 'Saving…'
            : !lines.length && isBaby
              ? 'Add ingredients to continue'
            : recipeId
              ? 'Save changes'
              : editId
              ? unknown ? 'Save with unknown calories' : 'Save changes'
              : !isBaby
                ? 'Log meal'
                : unknown
                  ? 'Save with unknown calories'
                  : portionUnanswered
                    ? 'Choose how much was eaten'
                  : amountIncomplete
                    ? 'Log meal'
                    : `Log meal · ${kcal(entry.totalKcal)} kcal`}
        </button>
      </StickyActions>

      <LineSheet
        line={lineSheet}
        foods={foods}
        isSeparate={!!lineSheet && separate[lineSheet.raw] !== undefined}
        canSeparate={isBaby && lines.length > 1}
        onSeparate={(l, on) => { touch(); setSeparate(({ [l.raw]: _, ...rest }) => (on ? { ...rest, [l.raw]: 1 } : rest)); }}
        onClose={() => setLineSheet(undefined)}
        onPin={pinFood}
        onAmount={changeAmount}
        onRemove={removeLine}
        onManual={(l, k) => {
          touch();
          setManual((m) => ({ ...m, [l.raw]: k }));
          setLineSheet(undefined);
        }}
      />
      <AllergenSheet
        line={allergenSheet}
        onClose={() => setAllergenSheet(undefined)}
        onSave={(l, o) => { touch(); setOverrides(({ [l.raw]: _, ...rest }) => (o ? { ...rest, [l.raw]: o } : rest)); setAllergenSheet(undefined); }}
        onMatchFood={(l) => { setAllergenSheet(undefined); setLineSheet(l); }}
      />
      <AddIngredientSheet open={addOpen} foods={foods} onClose={() => setAddOpen(false)} onAdd={(items) => { items.forEach((i) => addLine(i.text, i.foodId)); setAddOpen(false); }} />
    </div>
  );
}

/** One ingredient: what it matched, its amount, calories, and anything that needs fixing. */
function BabyRow({ l, hasBowl, onOpen, onPrep }: { l: LineView; hasBowl: boolean; onOpen: () => void; onPrep: (p: 'prepared' | 'powder') => void }) {
  if (l.problem === 'needs_prep' && l.manualKcal === undefined) {
    return (
      <div className="flex flex-col gap-2 bg-amber-50/60 px-4 py-3">
        <p className="text-[15px]">
          <span className="font-semibold">{qtyText(l.qty, l.unit)} {l.foodText}</span>
        </p>
        <p className="text-[13px] text-amber-900">Is this formula already mixed with water, or dry powder? They differ about eightfold in calories, so the app does not guess. If your spoons are always mixed formula, you can set that once in Settings.</p>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className="btn-secondary" onClick={() => onPrep('prepared')}>Prepared (liquid)</button>
          <button type="button" className="btn-secondary" onClick={() => onPrep('powder')}>Dry powder</button>
        </div>
      </div>
    );
  }
  const status =
    l.manualKcal !== undefined ? undefined : l.problem === 'no_food' ? 'Not in your foods. Tap to match or add it.' : l.problem === 'unit_unknown' ? `Tap to set how much 1 ${unitLabel(l.food ? weightPromptUnit(l.food, l.unit) : l.unit)} weighs` : undefined;
  return (
    <button type="button" onClick={onOpen} className="flex min-h-[56px] w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-slate-100">
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
          <span className={cn('break-words text-[15px] font-medium', !l.food && l.manualKcal === undefined && 'text-amber-900')}>{l.food?.name ?? `“${l.foodText}”`}</span>
          {l.food?.prep && <Badge>{l.food.prep === 'powder' ? 'Dry powder' : 'Prepared'}</Badge>}
          {l.separate && hasBowl && <Badge tone="info">Separate feed</Badge>}
        </span>
        <span className="num block text-[13px] text-slate-600">
          {qtyText(l.qty, l.unit)}
          {l.unit === 'serving' ? (l.qty === 1 ? ' serving' : ' servings') : ''}
          {l.manualKcal !== undefined ? ' · calories typed by hand' : l.food?.estimated ? ' · typical value' : ''}
        </span>
        {status && (
          <span className="flex items-center gap-1 text-[13px] font-medium text-amber-900">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden /> {status}
          </span>
        )}
        <AllergenChips allergens={l.finalAllergens} className="mt-1" />
      </span>
      <span className={cn('num shrink-0 text-right text-[15px] font-semibold', l.finalKcal === undefined && 'text-amber-900')}>
        {l.finalKcal === undefined ? 'Unknown' : `${kcal(l.finalKcal)} kcal`}
      </span>
    </button>
  );
}

function LineSheet({
  line,
  foods,
  isSeparate,
  canSeparate,
  onSeparate,
  onClose,
  onPin,
  onAmount,
  onRemove,
  onManual,
}: {
  line?: LineView;
  foods: Food[];
  isSeparate: boolean;
  canSeparate: boolean;
  onSeparate: (l: LineView, on: boolean) => void;
  onClose: () => void;
  onPin: (l: LineView, f: Food, remember: boolean) => void;
  onAmount: (l: LineView, qty: number, unit: Unit) => void;
  onRemove: (l: LineView) => void;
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
  const ambiguous = formulaIntent(line.foodText, line.unit) === 'ask';
  return (
    <Sheet open={!!line} onClose={onClose} title={creating ? 'New food' : scanning ? 'Add from a package' : `“${line.raw}”`}>
      {creating ? (
        <FoodForm key={creating.barcode ?? 'blank'} initial={creating} onCancel={() => setCreating(false)} onSaved={(f) => onPin(line, f, false)} />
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
            onManual={() => {
              setScanning(false);
              setCreating(blankInitial() ?? {});
            }}
          />
          <button type="button" className="btn-secondary" onClick={() => setScanning(false)}>
            Back
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {line.food && <AmountEditor key={line.raw} line={line} onSave={(q, u) => onAmount(line, q, u)} />}
          {line.food && line.problem === 'unit_unknown' && <UnitWeight food={line.food} unit={weightPromptUnit(line.food, line.unit)} onSaved={onClose} />}
          {canSeparate && (
            <div className="flex flex-col gap-1.5">
              <span className="label">Where did this go?</span>
              <Segmented
                label="Mixed into the bowl or given separately"
                options={[
                  { value: 'bowl', label: 'Mixed into this bowl' },
                  { value: 'separate', label: 'Separate feed' },
                ]}
                value={isSeparate ? 'separate' : 'bowl'}
                onChange={(v) => onSeparate(line, v === 'separate')}
              />
            </div>
          )}
          <label className="relative block">
            <span className="sr-only">Search your foods</span>
            <Search className="absolute left-3 top-3.5 h-5 w-5 text-slate-400" aria-hidden />
            <input data-autofocus className="input pl-10" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your foods" />
          </label>
          <ul className="max-h-[max(9rem,min(16rem,calc(var(--vvh,100dvh)-12rem)))] divide-y divide-slate-100 overflow-y-auto rounded-2xl ring-1 ring-slate-200">
            {results.map((f) => (
              <li key={f._id}>
                <button type="button" onClick={() => onPin(line, f, remember)} className="flex min-h-[48px] w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-slate-100">
                  <span className="text-[15px]">
                    {f.name}
                    {line.food?._id === f._id && <Check className="ml-1 inline h-4 w-4 text-primary-700" aria-label="current match" />}
                  </span>
                  <span className="num shrink-0 text-[13px] text-slate-600">{f.noWeightBasis && f.perUnit ? `${Math.round(f.perUnit.kcal)} kcal/${unitLabel(f.perUnit.unit)}` : `${Math.round(f.kcalPer100g)} kcal/100 g`}</span>
                </button>
              </li>
            ))}
            {results.length === 0 && <li className="px-3 py-3 text-sm text-slate-600">Nothing in your foods matches “{q}”. Scan it or add it below.</li>}
          </ul>
          {!ambiguous && (
            <label className="flex min-h-[44px] items-center gap-2.5 text-sm text-slate-700">
              <input type="checkbox" className="h-5 w-5 accent-[rgb(var(--c-primary-600))]" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
              Remember “{line.foodText}” for the food I pick
            </label>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn-secondary" onClick={() => setScanning(true)}>
              <ScanBarcode className="h-4 w-4" aria-hidden /> Scan package
            </button>
            <button type="button" className="btn-secondary" onClick={() => setCreating(blankInitial() ?? {})}>
              Add as new food
            </button>
          </div>
          <div className="flex items-end gap-2">
            <Field label={`Or type the calories for ${qtyText(line.qty, line.unit)}`} className="flex-1">
              <input className="input num" inputMode="decimal" value={manualKcal} onChange={(e) => setManualKcal(e.target.value)} placeholder="kcal" />
            </Field>
            <button type="button" className="btn-primary" disabled={!(parseAmount(manualKcal) !== undefined)} onClick={() => onManual(line, parseAmount(manualKcal)!)}>
              Use
            </button>
          </div>
          <button type="button" className="btn-danger" onClick={() => onRemove(line)}>
            <Trash2 className="h-4 w-4" aria-hidden /> Remove from this meal
          </button>
        </div>
      )}
    </Sheet>
  );
}

/** Mom's line: review the allergen tags. No grams, calories or serving weights are asked for here. */
function AllergenSheet({
  line,
  onClose,
  onSave,
  onMatchFood,
}: {
  line?: LineView;
  onClose: () => void;
  onSave: (l: LineView, o: AllergenOverride | undefined) => void;
  onMatchFood: (l: LineView) => void;
}) {
  const [picked, setPicked] = useState<Allergen[]>([]);
  const [unsure, setUnsure] = useState(false);
  useEffect(() => {
    setPicked(line?.finalAllergens ?? []);
    setUnsure(!!line?.unsure);
  }, [line]);
  if (!line) return null;
  const guessed = new Set(line.inferredAllergens);
  return (
    <Sheet open onClose={onClose} title={`Allergens in “${line.foodText}”`} subtitle="Tick what this food contained. This records an exposure, not a cause.">
      <div className="flex flex-col gap-4">
        <div role="group" aria-label="Allergens" className="grid grid-cols-2 gap-2">
          {ALLERGENS.map((a) => {
            const on = picked.includes(a) && !unsure;
            return (
              <button
                key={a}
                type="button"
                role="checkbox"
                aria-checked={on}
                disabled={unsure}
                onClick={() => setPicked(on ? picked.filter((x) => x !== a) : [...picked, a])}
                className={cn('flex min-h-[48px] items-center gap-2 rounded-xl px-3 text-left text-sm ring-1 transition-colors', on ? 'bg-mom-100 font-semibold text-mom-700 ring-momc' : 'bg-elevated ring-slate-200', unsure && 'text-slate-400')}
              >
                <span className={cn('flex h-5 w-5 shrink-0 items-center justify-center rounded-md ring-1', on ? 'bg-mom-600 text-white ring-mom-600' : 'ring-slate-300')} aria-hidden>
                  {on && <Check className="h-3.5 w-3.5" />}
                </span>
                <span className="min-w-0">
                  {allergenLabel(a)}
                  {guessed.has(a) && <span className="block text-xs font-normal text-slate-600">guessed from the words</span>}
                </span>
              </button>
            );
          })}
        </div>
        <label className="flex min-h-[44px] items-center gap-2.5 text-sm text-slate-800">
          <input type="checkbox" className="h-5 w-5 accent-[rgb(var(--c-primary-600))]" checked={unsure} onChange={(e) => setUnsure(e.target.checked)} />
          Not sure what was in it
        </label>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className="btn-secondary" onClick={() => onSave(line, undefined)}>
            Back to the guess
          </button>
          <button type="button" className="btn-primary" onClick={() => onSave(line, { allergens: unsure ? [] : picked, unsure })}>
            {unsure ? 'Mark not sure' : 'Confirm'}
          </button>
        </div>
        <button type="button" className="btn-ghost self-start text-sm" onClick={() => onMatchFood(line)}>
          Match to one of your foods instead
        </button>
      </div>
    </Sheet>
  );
}

/** Search a food, give an amount, and add it as a line. The typing box stays available for everything else. */
type Pick1 = { qty: string; unit: Unit; spoonG: string };
const STEP: Partial<Record<Unit, number>> = { tbsp: 0.5, tsp: 0.5, g: 5, ml: 10, oz: 0.5, cup: 0.25 };
const QUICK = [0.25, 0.5, 1, 1.5, 2, 3];
const isSpoon = (u: Unit) => u === 'tbsp' || u === 'tsp';

/**
 * Build a meal: pick several foods in one go and set each amount with − and +.
 * Nothing reaches the meal until "Add" is pressed, and the meal behind this sheet is left as it is.
 */
/**
 * Pick several foods at once. A food that is not in the list yet can be scanned, looked up or typed in from here:
 * the tools open inside this sheet, and the search words, the picked foods and their amounts are all still here afterwards.
 * A food made this way is only shown at the top of the list. It joins the meal when the person adds it, like any other.
 * Only the search words go to USDA, and only the photographed package goes to the label reader: nothing about the meal does.
 */
function AddIngredientSheet({ open, foods, onClose, onAdd }: { open: boolean; foods: Food[]; onClose: () => void; onAdd: (items: Array<{ text: string; foodId?: string }>) => void }) {
  const qc = useQueryClient();
  const { data: recent = [] } = useRecentEntries(14);
  const [q, setQ] = useState('');
  const [tab, setTab] = useState<'recent' | 'favorites' | 'all'>('recent');
  const [sel, setSel] = useState<Record<string, Pick1>>({});
  const [detail, setDetail] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [tool, setTool] = useState<'scan' | 'usda' | 'manual'>();
  const [creating, setCreating] = useState<FoodFormProps['initial']>();
  // Foods made from this sheet, newest first, and typed names to sort out in the meal itself
  const [added, setAdded] = useState<string[]>([]);
  const [drafts, setDrafts] = useState<string[]>([]);
  const term0 = q.trim();
  const titled = term0.replace(/^\w/, (c) => c.toUpperCase());

  const backToPicker = () => {
    setTool(undefined);
    setCreating(undefined);
  };
  /** A food was saved, imported or recognised: come back to the same list with it on top. It is not picked for the person. */
  const returnWith = async (f: Food) => {
    await qc.invalidateQueries({ queryKey: keys.foods });
    setAdded((a) => [f._id, ...a.filter((id) => id !== f._id)]);
    backToPicker();
    toast(`${f.name} is in your foods. Tap + to add it to this meal.`);
    window.setTimeout(() => document.querySelector<HTMLElement>(`[data-just-added="${f._id}"] button`)?.focus(), 80);
  };

  // The amount and unit each food was last logged with, newest first
  const last = useMemo(() => {
    const m = new Map<string, { qty: number; unit: Unit }>();
    for (const e of [...recent].sort((a, b) => b.time.localeCompare(a.time))) {
      if (e.who !== 'baby' || e.kind !== 'meal') continue;
      for (const it of e.items) if (it.foodId && !m.has(it.foodId)) m.set(it.foodId, { qty: it.qty, unit: it.unit });
    }
    return m;
  }, [recent]);
  const recentFoods = useMemo(() => [...last.keys()].map((id) => foods.find((f) => f._id === id)).filter((f): f is Food => !!f), [last, foods]);

  useEffect(() => {
    if (!open) return;
    setQ('');
    setSel({});
    setDetail(undefined);
    setError(undefined);
    setTool(undefined);
    setCreating(undefined);
    setAdded([]);
    setDrafts([]);
    setTab(recentFoods.length ? 'recent' : 'all');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const unitsFor = (f: Food): Unit[] =>
    (['tbsp', 'tsp', 'g', 'ml', 'oz', 'cup', ...COUNT_UNITS] as Unit[]).filter((u) => kcalFor(f, 1, u).kcal !== undefined || (!f.noWeightBasis && isSpoon(u)));
  const needsWeight = (f: Food, u: Unit) => !f.noWeightBasis && isSpoon(u) && kcalFor(f, 1, u).kcal === undefined;
  const kcalOf = (f: Food, p: Pick1): number | undefined => {
    const amount = parseAmount(p.qty);
    if (amount === undefined || !(amount > 0)) return undefined;
    if (!needsWeight(f, p.unit)) return kcalFor(f, amount, p.unit).kcal;
    const g = parseAmount(p.spoonG);
    return g !== undefined && g > 0 ? (amount * g * f.kcalPer100g) / 100 : undefined;
  };
  const start = (f: Food): Pick1 => {
    const us = unitsFor(f);
    const was = last.get(f._id);
    if (was && us.includes(was.unit)) return { qty: String(was.qty), unit: was.unit, spoonG: '' };
    const liquid = foodCategory(f) !== 'solid' && foodPrep(f) !== 'powder';
    // Spoons first: this is how most baby food is measured. A food with no spoon conversion falls back to its label's own unit.
    const unit: Unit = liquid && us.includes('ml') ? 'ml' : f.noWeightBasis && f.perUnit && !us.includes('tbsp') ? f.perUnit.unit : 'tbsp';
    return { qty: liquid && unit === 'ml' ? '30' : '1', unit, spoonG: '' };
  };
  const add = (f: Food) => {
    const p = start(f);
    setSel((s0) => ({ ...s0, [f._id]: p }));
    // A spoon of a food that only has calories per 100 g: ask its weight straight away
    setDetail(needsWeight(f, p.unit) ? f._id : undefined);
    // The keyboard has done its job once a food is picked
    (document.activeElement as HTMLElement | null)?.blur?.();
  };
  const patch = (id: string, change: Partial<Pick1>) => setSel((s0) => ({ ...s0, [id]: { ...s0[id], ...change } }));
  const drop = (id: string) => {
    setSel(({ [id]: _, ...rest }) => rest);
    if (detail === id) setDetail(undefined);
  };
  const bump = (f: Food, dir: 1 | -1) => {
    const p = sel[f._id];
    const step = STEP[p.unit] ?? 0.5;
    const next = Math.round(((parseAmount(p.qty) ?? 0) + dir * step) * 100) / 100;
    if (next <= 0) return drop(f._id);
    patch(f._id, { qty: String(next) });
  };

  const list = useMemo(() => {
    const term = q.trim().toLowerCase();
    const fresh = added.map((id) => foods.find((f) => f._id === id)).filter((f): f is Food => !!f);
    if (term) {
      const hits = foods
        .map((f) => ({ f, s: Math.max(...[f.name, ...f.aliases].map((n) => Math.max(matchScore(term, n), n.toLowerCase().includes(term) ? 0.7 : 0))) }))
        .filter((x) => x.s > 0.2 && !fresh.includes(x.f))
        .sort((a, b) => b.s - a.s)
        .slice(0, 30)
        .map((x) => x.f);
      return [...fresh, ...hits];
    }
    const pool0 = tab === 'recent' ? recentFoods : tab === 'favorites' ? foods.filter((f) => f.favorite) : [...foods].filter((f) => f.name !== 'Water').sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite) || a.name.localeCompare(b.name));
    const pool = pool0.filter((f) => !fresh.includes(f));
    // Foods already picked stay in view whichever tab is open
    const picked = foods.filter((f) => sel[f._id] && !pool.includes(f) && !fresh.includes(f));
    return [...fresh, ...picked, ...pool].slice(0, 60);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, tab, foods, recentFoods, Object.keys(sel).join(','), added.join(',')]);

  const chosen = foods.filter((f) => sel[f._id]);
  const totals = chosen.map((f) => kcalOf(f, sel[f._id]));
  const ready = chosen.length + drafts.length > 0 && totals.every((k) => k !== undefined);
  const picks = chosen.length + drafts.length;
  const sum = totals.reduce<number>((a, k) => a + (k ?? 0), 0);
  const anyEstimate = chosen.some((f) => f.estimated);

  const confirm = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const weigh = chosen.filter((f) => needsWeight(f, sel[f._id].unit));
      for (const f of weigh) await apiClient.put(`/foods/${f._id}`, { gramsPer: { ...f.gramsPer, [sel[f._id].unit]: parseAmount(sel[f._id].spoonG) } });
      if (weigh.length) await qc.invalidateQueries({ queryKey: keys.foods });
      onAdd([...chosen.map((f) => ({ text: `${num(parseAmount(sel[f._id].qty)!, 2)} ${sel[f._id].unit} ${f.name}`, foodId: f._id })), ...drafts.map((d) => ({ text: `1 tbsp ${d}` }))]);
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const perLabel = (f: Food) => {
    const u = sel[f._id]?.unit ?? start(f).unit;
    const k = kcalFor(f, 1, u).kcal;
    return k !== undefined ? `${num(k, 1)} kcal / ${unitLabel(u)}` : f.noWeightBasis && f.perUnit ? `${Math.round(f.perUnit.kcal)} kcal / ${unitLabel(f.perUnit.unit)}` : `${Math.round(f.kcalPer100g)} kcal / 100 g`;
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={creating ? 'New food' : tool === 'scan' ? 'Add from a package' : tool === 'usda' ? 'USDA food database' : 'Add ingredients'}
      subtitle={tool || creating ? `Your meal and the ${chosen.length ? `${chosen.length} ingredient${chosen.length === 1 ? '' : 's'} you picked` : 'ingredient list'} are kept. Nothing is added to the meal from here.` : 'Pick as many as you need, then add them together'}
      full
    >
      {(tool || creating) && (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain pb-2" data-picker-tool={creating ? 'manual' : tool}>
          {creating ? (
            <FoodForm key={`${creating.barcode ?? ''}-${creating.name ?? ''}`} initial={creating} onCancel={backToPicker} onSaved={returnWith} />
          ) : tool === 'scan' ? (
            <BarcodeScanner
              onResult={(r) => (r.found === 'food' ? void returnWith(r.food) : setCreating(productToInitial(r.product, term0.toLowerCase() || undefined)))}
              onNotFound={(code) => setCreating({ ...(term0 ? { name: titled } : {}), barcode: code })}
              onManual={() => setCreating(term0 ? { name: titled } : {})}
            />
          ) : (
            <UsdaLookup query={term0} onImported={returnWith} onOpenExisting={(id) => { const f = foods.find((x) => x._id === id); if (f) void returnWith(f); }} />
          )}
          {!creating && (
            <button type="button" className="btn-secondary shrink-0" onClick={backToPicker}>
              Back to ingredients
            </button>
          )}
        </div>
      )}
      <div className={cn('flex min-h-0 flex-1 flex-col', (tool || creating) && 'hidden')}>
      <label className="relative block shrink-0">
        <span className="sr-only">Search your foods</span>
        <Search className="absolute left-3 top-3.5 h-5 w-5 text-slate-400" aria-hidden />
        <input data-autofocus={recentFoods.length ? undefined : true} className="input pl-10" enterKeyHint="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your foods" />
      </label>
      {!q.trim() && (
        <div role="radiogroup" aria-label="Which foods to show" className="mt-2 flex shrink-0 gap-1.5">
          {([['recent', 'Recent'], ['favorites', 'Favourites'], ['all', 'All foods']] as const).map(([v, l]) => (
            <button key={v} type="button" role="radio" aria-checked={tab === v} className={cn('min-h-[44px] rounded-xl px-3 text-sm font-semibold ring-1', tab === v ? 'bg-primary-600 text-white ring-primary-600' : 'bg-elevated ring-slate-300')} onClick={() => setTab(v)}>
              {l}
            </button>
          ))}
        </div>
      )}
      <ul data-builder-list className="mt-2 flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto overscroll-contain pb-2">
        {list.map((f) => {
          const p = sel[f._id];
          const amount = p ? parseAmount(p.qty) : undefined;
          return (
            <li key={f._id} data-just-added={added.includes(f._id) ? f._id : undefined} className={cn('rounded-2xl ring-1', p ? 'bg-elevated/60 ring-primary-500/60' : 'ring-slate-200')}>
              <div className="flex min-h-[56px] items-center gap-2 px-3 py-1.5">
                <div className="min-w-0 flex-1">
                  <p className="break-words text-[15px] font-medium leading-snug">{f.name}{added.includes(f._id) && <> <Badge tone="info">Just added</Badge></>}</p>
                  <p className="num text-[13px] text-slate-600">{perLabel(f)}{f.estimated ? ' · typical value' : ''}</p>
                </div>
                {p ? (
                  <div className="flex shrink-0 items-center gap-1">
                    <button type="button" aria-label={`Less ${f.name}`} className="icon-btn rounded-xl ring-1 ring-slate-300" onClick={() => bump(f, -1)}>
                      <Minus className="h-5 w-5" aria-hidden />
                    </button>
                    <button type="button" aria-expanded={detail === f._id} aria-label={`${qtyText(amount ?? 0, p.unit)} of ${f.name}. Change the amount`} className="num flex min-h-[44px] min-w-[3.25rem] flex-col items-center justify-center rounded-xl px-1 leading-tight" onClick={() => setDetail(detail === f._id ? undefined : f._id)}>
                      <span className="text-[15px] font-bold">{p.qty || '–'}</span>
                      <span className="text-[12px] text-slate-600">{unitLabel(p.unit)}</span>
                    </button>
                    <button type="button" aria-label={`More ${f.name}`} className="icon-btn rounded-xl ring-1 ring-slate-300" onClick={() => bump(f, 1)}>
                      <Plus className="h-5 w-5" aria-hidden />
                    </button>
                  </div>
                ) : (
                  <button type="button" aria-label={`Add ${f.name}`} className="icon-btn shrink-0 rounded-xl bg-primary-600 text-white" onClick={() => add(f)}>
                    <Plus className="h-5 w-5" aria-hidden />
                  </button>
                )}
              </div>
              {p && detail === f._id && (
                <div className="flex flex-col gap-2 border-t border-slate-200 px-3 pb-3 pt-2">
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="Amount">
                      <input className="input num h-12" inputMode="decimal" value={p.qty} onChange={(e) => patch(f._id, { qty: e.target.value })} />
                    </Field>
                    <Field label="Unit">
                      <select className="input h-12 px-2" value={p.unit} onChange={(e) => patch(f._id, { unit: e.target.value as Unit })}>
                        {unitsFor(f).map((u) => (
                          <option key={u} value={u}>{unitLabel(u)}</option>
                        ))}
                      </select>
                    </Field>
                  </div>
                  <div role="group" aria-label="Quick amounts" className="flex flex-wrap gap-1.5">
                    {QUICK.map((v) => (
                      <button key={v} type="button" aria-pressed={amount === v} className={cn('num min-h-[44px] min-w-[44px] rounded-xl px-2.5 text-sm font-semibold ring-1', amount === v ? 'bg-primary-600 text-white ring-primary-600' : 'bg-surface ring-slate-300')} onClick={() => patch(f._id, { qty: String(v) })}>
                        {qtyText(v, 'g').replace(/\s*g$/, '')}
                      </button>
                    ))}
                  </div>
                  {needsWeight(f, p.unit) && (
                    <div className="flex flex-col gap-1.5 rounded-2xl bg-amber-50 p-3">
                      <label className="text-sm font-semibold text-amber-900" htmlFor={`spoon-${f._id}`}>
                        How much does 1 {unitLabel(p.unit)} of {f.name.toLowerCase()} weigh?
                      </label>
                      <input id={`spoon-${f._id}`} data-spoon-weight className="input num" inputMode="decimal" placeholder="grams" value={p.spoonG} onChange={(e) => patch(f._id, { spoonG: e.target.value })} />
                      <p className="text-[13px] text-amber-900">Weigh one level spoon on a kitchen scale. This is asked once and remembered for this food.</p>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <p className="num text-[13px] text-slate-700" aria-live="polite">{kcalOf(f, p) !== undefined ? `${num(kcalOf(f, p)!, 1)} kcal for this amount` : needsWeight(f, p.unit) ? 'Enter the spoon weight to see the calories.' : 'Enter an amount above 0.'}</p>
                    <button type="button" className="min-h-[44px] px-1 text-sm font-semibold text-red-700" onClick={() => drop(f._id)}>
                      Remove
                    </button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
        {drafts.map((d) => (
          <li key={`draft-${d}`} data-draft-line className="flex min-h-[56px] items-center gap-2 rounded-2xl bg-elevated/60 px-3 py-1.5 ring-1 ring-primary-500/60">
            <div className="min-w-0 flex-1">
              <p className="break-words text-[15px] font-medium leading-snug">{d}</p>
              <p className="text-[13px] text-slate-600">Typed name. Its amount and calories are set in the meal, and stay unknown until then.</p>
            </div>
            <button type="button" className="min-h-[44px] px-1 text-sm font-semibold text-red-700" aria-label={`Remove ${d}`} onClick={() => setDrafts((x) => x.filter((y) => y !== d))}>
              Remove
            </button>
          </li>
        ))}
        {list.length === 0 && !term0 && (
          <li className="px-1 py-3 text-sm text-slate-600">
            {tab === 'recent' ? 'Nothing logged in the last 14 days. Try All foods.' : tab === 'favorites' ? 'No favourites yet. Star a food in the Foods tab.' : 'No foods yet. Search for a name to add one.'}
          </li>
        )}
        {term0 && (
          <li className="flex flex-col gap-2 pt-1" data-no-match={list.length === 0 ? 'none' : 'some'}>
            <div className="px-1">
              <p className="text-[15px] font-semibold" role="status">{list.length === 0 ? 'No matching food' : 'Not in the list?'}</p>
              <p className="text-[13px] text-slate-600">
                {chosen.length ? `Your ${chosen.length} selected ingredient${chosen.length === 1 ? '' : 's'} and ${chosen.length === 1 ? 'its amount stays' : 'their amounts stay'} in this meal.` : 'Add “' + term0 + '” without leaving this meal.'}
              </p>
            </div>
            <div className="flex flex-col gap-1.5" role="group" aria-label={`Ways to add ${term0}`}>
              {([
                { key: 'scan', icon: ScanBarcode, title: 'Scan package', sub: 'Barcode or a photo of the nutrition label', go: () => setTool('scan') },
                { key: 'usda', icon: Search, title: 'Search USDA', sub: `Looks up “${term0}” only, then you review it`, go: () => setTool('usda') },
                { key: 'manual', icon: Plus, title: 'Add food manually', sub: 'Starts with this name filled in', go: () => { setTool('manual'); setCreating({ name: titled }); } },
                { key: 'draft', icon: Pencil, title: 'Use as ingredient draft', sub: 'Goes in by name. Calories stay unknown until you resolve it.', go: () => { setDrafts((x) => (x.some((y) => y.toLowerCase() === term0.toLowerCase()) ? x : [...x, term0])); setQ(''); } },
              ] as const).map((a) => (
                <button key={a.key} type="button" data-missing-action={a.key} className="flex min-h-[56px] w-full items-center gap-3 rounded-2xl bg-surface px-3 py-2 text-left ring-1 ring-slate-200 hover:bg-slate-100" onClick={a.go}>
                  <span className="tile text-primary-700"><a.icon className="h-5 w-5" aria-hidden /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold">{a.title}</span>
                    <span className="block break-words text-[13px] text-slate-600">{a.sub}</span>
                  </span>
                  <ChevronRight className="h-5 w-5 shrink-0 text-slate-500" aria-hidden />
                </button>
              ))}
            </div>
          </li>
        )}
      </ul>
      <div className="shrink-0 border-t border-slate-200 pt-2">
        <FieldError>{error}</FieldError>
        <div className="flex items-baseline justify-between gap-2 pb-2">
          <p className="text-[13px] text-slate-600" data-picker-count>{picks ? `${chosen.length} ingredient${chosen.length === 1 ? '' : 's'} selected${drafts.length ? `, ${drafts.length} typed name${drafts.length === 1 ? '' : 's'} to resolve` : ''}` : 'Tap + to pick a food. Tap its amount to change the unit.'}</p>
          {chosen.length > 0 && <p className="num text-lg font-bold" aria-live="polite">{ready ? `${anyEstimate ? '~' : ''}${kcal(sum)} kcal` : 'Amount needed'}</p>}
        </div>
        <button type="button" className="btn-primary w-full" disabled={!ready || busy} aria-busy={busy} onClick={confirm}>
          {busy ? 'Adding…' : picks ? `Add ${picks} ingredient${picks === 1 ? '' : 's'}` : 'Add ingredients'}
        </button>
      </div>
      </div>
    </Sheet>
  );
}

/** Units a food's calories can be worked out for, spoons first. */
const usableUnits = (food: Parameters<typeof kcalFor>[0]): Unit[] =>
  (['tbsp', 'tsp', 'g', 'ml', 'oz', 'cup', ...COUNT_UNITS] as Unit[]).filter((u) => kcalFor(food, 1, u).kcal !== undefined);

/** Change how much of one ingredient went in, in any unit the food's calories are known for. */
function AmountEditor({ line, onSave }: { line: LineView; onSave: (qty: number, unit: Unit) => void }) {
  const food = line.food!;
  const units = useMemo(() => {
    const us = usableUnits(food);
    // Spoons are always offered for a weighed food: the weight of one spoon is asked once, then remembered
    const spoons = food.noWeightBasis ? [] : (['tbsp', 'tsp'] as Unit[]).filter((u) => !us.includes(u));
    const all = [...spoons, ...us];
    return all.includes(line.unit) ? all : [line.unit, ...all];
  }, [food, line.unit]);
  const [qty, setQty] = useState(String(Math.round(line.qty * 100) / 100));
  const [unit, setUnit] = useState<Unit>(line.unit);
  const amount = parseAmount(qty);
  const cals = amount !== undefined && amount > 0 ? kcalFor(food, amount, unit).kcal : undefined;
  const changed = amount !== undefined && (amount !== line.qty || unit !== line.unit);
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-elevated/60 p-3 ring-1 ring-slate-200">
      <span className="label">How much went in?</span>
      <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
        <Field label="Amount">
          <input className="input num" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} />
        </Field>
        <Field label="Unit">
          <select className="input px-2" value={unit} onChange={(e) => setUnit(e.target.value as Unit)}>
            {units.map((u) => (
              <option key={u} value={u}>{unitLabel(u)}</option>
            ))}
          </select>
        </Field>
        <button type="button" className="btn-primary" disabled={!changed || !(amount! > 0)} onClick={() => onSave(amount!, unit)}>
          Update
        </button>
      </div>
      <p className="num text-[13px] text-slate-700" aria-live="polite">
        {!(amount !== undefined && amount > 0) ? 'Enter an amount above 0.' : cals !== undefined ? `${kcal(cals)} kcal for this amount` : (unit === 'tbsp' || unit === 'tsp') && !food.noWeightBasis ? `Tap Update, then enter once how much 1 ${unitLabel(unit)} of this food weighs.` : `Calories for 1 ${unitLabel(unit)} of this food are not known yet.`}
      </p>
    </div>
  );
}

/** "1 scoop of this formula weighs __ g": fills the missing portion weight so calories can be worked out. */
function UnitWeight({ food, unit, onSaved }: { food: Pick<Food, '_id' | 'name' | 'gramsPer'>; unit: Unit; onSaved: () => void }) {
  const qc = useQueryClient();
  const [grams, setGrams] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const g = parseAmount(grams);
  const save = async () => {
    setBusy(true);
    try {
      await apiClient.put(`/foods/${food._id}`, { gramsPer: { ...food.gramsPer, [unit]: g } });
      await qc.invalidateQueries({ queryKey: keys.foods });
      toast(`Saved: 1 ${unitLabel(unit)} of ${food.name.toLowerCase()} = ${g} g`);
      onSaved();
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-amber-50 p-3">
      <label className="text-sm font-semibold text-amber-900" htmlFor="unit-weight">
        How much does 1 {unitLabel(unit)} of {food.name.toLowerCase()} weigh?
      </label>
      <div className="flex items-center gap-2">
        <input id="unit-weight" data-autofocus className="input num flex-1" inputMode="decimal" placeholder="grams" value={grams} onChange={(e) => setGrams(e.target.value)} />
        <button type="button" className="btn-primary" disabled={busy || !(g !== undefined && g > 0)} onClick={save}>
          Save
        </button>
      </div>
      <p className="text-[13px] text-amber-900">
        This differs from food to food{unit === 'scoop' ? ' and from tin to tin: use the scoop weight printed on yours' : ''}, so the app asks instead of assuming. Saved with the food, so you only do this once.
      </p>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}

/**
 * What the app is doing with the prepared amount, in a line or two. A measured amount is used as it is:
 * a small gap from the ingredients added up is normal (spoons are not exact, food sticks to the bowl) and gets no warning.
 */
function PreparedNote({ autoPrep, prep, prepTouched, eaten, unit, copied, onUseSum }: { autoPrep?: number; prep?: number; prepTouched: boolean; eaten?: number; unit: Unit; copied?: 'saved' | 'repeat'; onUseSum: () => void }) {
  const u = unitLabel(unit);
  const sum = autoPrep !== undefined ? `${num(autoPrep, 2)} ${u}` : undefined;
  const typed = prepTouched && prep !== undefined && prep > 0;
  const differs = typed && autoPrep !== undefined && prep !== autoPrep;
  // More than a tenth below the ingredients added up: likely the served part was typed instead of everything made
  const muchLess = differs && prep! < autoPrep! * 0.9;
  return (
    <div className="flex flex-col gap-0.5" data-prepared-note>
      {!prepTouched && sum ? (
        <p className="text-[13px] text-slate-700">Prepared amount filled in from the ingredients added up ({sum}). Type over it if you measured the finished food.</p>
      ) : typed ? (
        <>
          <p className={cn('flex items-center gap-1.5 text-[13px] font-semibold', muchLess ? 'text-amber-900' : 'text-ok')} data-prepared-status={muchLess ? 'check' : 'ok'}>
            {muchLess ? <AlertCircle className="h-4 w-4 shrink-0" aria-hidden /> : <Check className="h-4 w-4 shrink-0" aria-hidden />}
            {muchLess ? 'Check the prepared amount' : copied ? <span data-prep-from>Using the prepared amount copied from the {copied === 'saved' ? 'saved meal' : 'earlier meal'}</span> : 'Using your measured amount'}
          </p>
          {muchLess ? (
            <p className="text-[13px] text-amber-900">The ingredients add up to {sum}, and {copied ? <span data-prep-from>the prepared amount copied from the {copied === 'saved' ? 'saved meal' : 'earlier meal'} is</span> : 'you entered'} {num(prep!, 2)} {u}. The prepared amount is everything that was made, not only the part served. {copied ? 'It is used as copied unless you change it.' : 'Your number is used as typed.'}</p>
          ) : differs ? (
            <p className="text-[13px] text-slate-700">The ingredients add up to {sum}.{copied ? ' Check it if you changed the ingredients.' : ''}</p>
          ) : copied ? (
            <p className="text-[13px] text-slate-700">Check it if you changed the ingredients.</p>
          ) : null}
        </>
      ) : (
        <p className="text-[13px] text-slate-700">Enter how much food was made in total, in the same unit you counted what was eaten.</p>
      )}
      <Disclosure summary="For evenly mixed food. Details">
        <div className="flex flex-col gap-2 pb-1 text-[13px] text-slate-700">
          <p>
            The share eaten is the consumed amount divided by the prepared amount{typed && eaten !== undefined && eaten <= prep! ? ` (${num(eaten, 2)} ÷ ${num(prep!, 2)})` : ''}, kept at full precision and rounded only when shown. The calories are shared evenly through the food, so this suits a well mixed bowl.
          </p>
          <p>The prepared amount is everything that was made. A measured amount is always used as you typed it: it is never replaced by the ingredients added up.</p>
          {differs && (
            <button type="button" className="btn-ghost min-h-[44px] self-start text-sm" onClick={onUseSum}>
              Use {sum} from the ingredients
            </button>
          )}
        </div>
      </Disclosure>
    </div>
  );
}

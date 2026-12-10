import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Bookmark, Calculator, Check, HelpCircle, Plus, RotateCcw, ScanBarcode, Search, Trash2 } from 'lucide-react';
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
import { keys, useEntry, useFoods, useSavedMeals, useSettings, useWrite } from '@/api/hooks';
import { defaultEntryTime, formatDate, formatTime, fromLocalInput, localDate, toLocalInput } from '@/lib/dates';
import { clearDraft, loadDraft, newClientId, saveDraft } from '@/lib/drafts';
import { allergenLabel, kcal, num, parseAmount, qtyText, unitLabel } from '@/lib/format';
import { cn } from '@/lib/utils';
import { FoodForm, type FoodFormProps } from '@/components/FoodForm';
import { BarcodeScanner, productToInitial } from '@/components/BarcodeScanner';
import { AllergenChips, Badge, Disclosure, ErrorText, Field, FieldError, PageHeader, Segmented, Sheet, Skeleton, Spinner, StickyActions } from '@/components/ui';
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
  const [dropYield, setDropYield] = useState(false);
  const navigate = useNavigate();
  const qc = useQueryClient();

  const { data: foods = [], isLoading: foodsLoading } = useFoods();
  const formulaSpoons = useSettings().data?.formulaSpoons;
  const { data: saved = [] } = useSavedMeals();
  const { data: editing } = useEntry(editId);

  const [who, setWho] = useState<Who>((params.get('who') as Who) || 'baby');
  const [text, setText] = useState('');
  const [pins, setPins] = useState<Record<string, string>>({}); // line text -> food id
  const [manual, setManual] = useState<Record<string, number>>({}); // line text -> kcal typed by hand
  const [separate, setSeparate] = useState<Record<string, number>>({}); // line text -> share drunk, for a feed given beside the bowl
  const [bowlMode, setBowlMode] = useState<'fraction' | 'amount'>('fraction');
  const [fraction, setFraction] = useState(1);
  const [customPct, setCustomPct] = useState('');
  const [prepQty, setPrepQtyRaw] = useState('');
  // Until the bowl size is typed, loaded or restored, it follows the ingredients added up
  const [prepTouched, setPrepTouched] = useState(false);
  const setPrepQty = (v: string) => { setPrepQtyRaw(v); setPrepTouched(v.trim() !== ''); };
  const [eatenQty, setEatenQty] = useState('');
  // The total box stays out of the way while the ingredients give the total
  const [totalOpen, setTotalOpen] = useState(false);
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
    if (d.time) setTime(d.time);
    dirty.current = true;
  };

  // Offer back a meal that was typed but never saved (not when editing or opening a saved meal)
  useEffect(() => {
    if (editId || savedId || recipeId) return;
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
    } else {
      setBowlMode('fraction');
      setFraction(1);
      setCustomPct('');
    }
    dirty.current = true;
  };

  const lines: LineView[] = useMemo(() => {
    const parsed = parseMealText(text);
    const indexPins: Record<number, string> = {};
    parsed.forEach((p, i) => pins[p.raw] && (indexPins[i] = pins[p.raw]));
    return resolveLines(parsed, foods, indexPins, { formulaSpoons }).map((l, index) => {
      const m = manual[l.raw];
      // What the food is tagged with, plus anything the typed words give away ("tofu stir fry with soy sauce")
      const inferred = [...new Set([...(l.food ? l.allergens : []), ...guessAllergens(l.foodText)])] as Allergen[];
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
  const showTotal = totalOpen || prepTouched || autoPrep === undefined;
  const eatenAmt = parseAmount(eatenQty);
  const pct = customPct.trim() === '' ? undefined : parseAmount(customPct);
  const bowlGroup: ConsumptionGroup =
    bowlMode === 'amount'
      ? { kind: 'bowl', fraction: 1, prepared: { qty: prep ?? 0, unit: amountUnit }, eaten: { qty: eatenAmt ?? -1, unit: amountUnit } }
      : { kind: 'bowl', fraction: customPct.trim() !== '' ? (pct === undefined ? -1 : pct / 100) : fraction };
  const amountIncomplete = isBaby && bowlMode === 'amount' && bowlLines.length > 0 && (prep === undefined || eatenAmt === undefined);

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
    saveDraft<MealDraft>(draftKey(who), { who, text, pins, manual, separate, bowlMode, fraction, customPct, prepQty, eatenQty, amountUnit, notes, overrides, clientId, time });
  }, [editId, who, text, pins, manual, separate, bowlMode, fraction, customPct, prepQty, eatenQty, amountUnit, notes, overrides, clientId, time]);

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

  const recipeYield = recipeId ? saved.find((x) => x._id === recipeId)?.yield : undefined;
  const saveRecipe = async () => {
    const m = saved.find((x) => x._id === recipeId);
    if (!m || recipeBusy) return;
    setError(undefined);
    if (!recipeName.trim()) return setError('Give the meal a name.');
    if (!lines.length) return setError('Add at least one ingredient.');
    setRecipeBusy(true);
    try {
      const usedPins = Object.fromEntries(lines.filter((l) => pins[l.raw]).map((l) => [l.raw, pins[l.raw]]));
      // A batch size typed for the old ingredients would be wrong for the new ones, so the total goes back to the ingredients added up
      const nextText = lines.map((l) => l.raw).join('\n');
      await apiClient.put(`/meals/saved/${m._id}`, { name: recipeName.trim(), who: m.who, text: nextText, pins: usedPins, ...(m.yield && (dropYield || nextText !== m.text.trim()) ? { yield: null } : {}) });
      await qc.invalidateQueries({ queryKey: keys.saved });
      toast(`Saved “${recipeName.trim()}”`);
      navigate('/foods?tab=meals');
    } catch (e) {
      setError(`${getErrorMessage(e)} Nothing was lost: check and try again.`);
    } finally {
      setRecipeBusy(false);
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
      <PageHeader title={recipeId ? 'Edit saved meal' : editId ? 'Edit meal' : isBaby ? 'Mixed bowl' : "Log mom's meal"} subtitle={dateNote} back />

      {pendingDraft && !dirty.current && (
        <div role="status" className="card flex flex-col gap-2 p-3">
          <p className="text-sm">
            <span className="font-semibold">Unsaved {isBaby ? 'meal' : "mom's meal"} from {formatTime(pendingDraft.savedAt)}.</span>{' '}
            <span className="text-slate-600">{pendingDraft.data.text.split('\n')[0]}{pendingDraft.data.text.includes('\n') ? '…' : ''}</span>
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

      {isBaby && (
        <div className="flex flex-col gap-2">
          <h2 className="label">Ingredients</h2>
          <button type="button" className={cn(lines.length ? 'btn-secondary' : 'btn-primary')} onClick={() => setAddOpen(true)}>
            <Plus className="h-5 w-5" aria-hidden /> {lines.length ? 'Add another ingredient' : 'Add an ingredient'}
          </button>
          {lines.length === 0 && !pasteOpen && <p className="hint">Search your foods and add them one at a time. Tap an ingredient afterwards to change its amount or remove it.</p>}
          <button type="button" className="btn-ghost min-h-[44px] self-start text-sm" aria-expanded={pasteOpen} aria-controls="meal-text-box" onClick={() => setPasteOpen((o) => !o)}>
            {pasteOpen ? 'Hide the list box' : 'Paste or type a list'}
          </button>
        </div>
      )}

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
                    <AllergenChips allergens={l.finalAllergens} tone={l.reviewed ? 'confirmed' : 'inferred'} className="justify-end" />
                  ) : (
                    <span className="text-[13px] text-slate-600">{l.reviewed ? 'No allergens, checked' : 'None found, not checked'}</span>
                  )}
                </span>
              </button>
            )
          )}
        </section>
      )}

      {!isBaby && lines.length > 0 && (
        <p className="hint -mt-2">Dashed tags are the app's guess from the words. A tick means you checked that line.</p>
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

          {recipeId && recipeYield && !dropYield && (
            <div className="flex flex-col gap-1">
              <p className="text-sm text-slate-700">This meal has a fixed batch size of {num(recipeYield.qty, 2)} {unitLabel(recipeYield.unit)}. It is removed if you change the ingredients, so the total follows them.</p>
              <button type="button" className="btn-ghost min-h-[44px] self-start text-sm" onClick={() => { touch(); setDropYield(true); }}>
                Remove the batch size
              </button>
            </div>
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
                  { value: 'fraction', label: 'Part of the bowl' },
                  { value: 'amount', label: 'Spoons' },
                ]}
                value={bowlMode}
                onChange={(m) => { touch(); setBowlMode(m); }}
              />
              {bowlMode === 'fraction' ? (
                <div className="grid grid-cols-5 gap-1.5">
                  <div className="col-span-4">
                    <Segmented label="Share of the bowl eaten" options={FRACTIONS} value={customPct.trim() ? undefined : fraction} onChange={(f) => { touch(); setFraction(f); setCustomPct(''); }} />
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
                <div className={cn('grid items-end gap-2', showTotal ? 'grid-cols-[1fr_auto_1fr]' : 'grid-cols-[1fr_auto]')}>
                  <Field label="Baby ate">
                    <input className="input num" inputMode="decimal" value={eatenQty} aria-invalid={!!groupProblem(0) || undefined} onChange={(e) => { touch(); setEatenQty(e.target.value); }} placeholder="4" />
                  </Field>
                  <Field label="Unit">
                    <select className="input w-[5.5rem] px-2" value={amountUnit} onChange={(e) => { touch(); setAmountUnit(e.target.value as Unit); }}>
                      {AMOUNT_UNITS.map((u) => (
                        <option key={u} value={u}>{unitLabel(u)}</option>
                      ))}
                    </select>
                  </Field>
                  {showTotal && (
                  <Field label="Total you mixed">
                    <input className="input num" inputMode="decimal" value={prepText} onChange={(e) => { touch(); setPrepQtyRaw(e.target.value); setPrepTouched(true); }} placeholder="8" />
                  </Field>
                  )}
                </div>
              )}
              <FieldError>{groupProblem(0)}</FieldError>
              {bowlMode === 'amount' && !groupProblem(0) && prep !== undefined && eatenAmt !== undefined && (
                <p className="num text-sm text-slate-700">
                  {num(eatenAmt, 2)} of {num(prep, 2)} {unitLabel(amountUnit)} eaten · {Math.round(bowlFraction * 100)}% of everything mixed
                </p>
              )}
              {bowlMode === 'amount' && (
                <p className="hint">
                  {!prepTouched && autoPrep !== undefined
                    ? `Out of ${num(autoPrep, 2)} ${unitLabel(amountUnit)} mixed, added up from the ingredients. Count only what he swallowed. What stayed in his bowl or the pot is left out.`
                    : prepTouched && autoPrep !== undefined && prep !== undefined && prep < autoPrep
                      ? `The ingredients add up to ${num(autoPrep, 2)} ${unitLabel(amountUnit)}, and you entered less. Enter everything you mixed, not only the part you served him.`
                      : prepTouched && autoPrep !== undefined && prep !== autoPrep
                        ? `The ingredients add up to ${num(autoPrep, 2)} ${unitLabel(amountUnit)}. You entered a different total, and that is what is used.`
                        : 'Enter how much the whole mix came to, in the same spoon you counted with, not only the part you served him.'}{' '}
                  The calories are shared evenly through the mix.
                </p>
              )}
              {bowlMode === 'amount' && !showTotal && (
                <button type="button" className="btn-ghost min-h-[44px] self-start text-sm" onClick={() => setTotalOpen(true)}>
                  Change the total ({num(autoPrep ?? 0, 2)} {unitLabel(amountUnit)})
                </button>
              )}
              {bowlMode === 'amount' && autoPrep !== undefined && showTotal && (!prepTouched || prep !== autoPrep) && (
                <button type="button" className="btn-ghost min-h-[44px] self-start text-sm" onClick={() => { touch(); setPrepQty(''); setTotalOpen(false); }}>
                  Use {num(autoPrep, 2)} {unitLabel(amountUnit)} from the ingredients
                </button>
              )}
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
                {amountIncomplete && <p className="text-[13px] text-slate-600">Enter the prepared and eaten amounts above.</p>}
              </div>
              <div className="flex flex-col items-end gap-1">
                {unknown > 0 && <Badge tone="warn">+ {unknown} unknown</Badge>}
                {entry.kcalEstimated && <Badge>Estimate</Badge>}
                {bowlLines.length > 0 && !amountIncomplete && <span className="num text-sm text-slate-600">{Math.round(bowlFraction * 100)}% of {bowlMode === 'amount' ? 'the mix' : 'bowl'}</span>}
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
                {!amountIncomplete && <li className="num border-t border-slate-200 pt-2 font-semibold text-slate-900">Total {num(entry.totalKcal)} kcal, shown as {kcal(entry.totalKcal)}</li>}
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

      {allergens.length > 0 && (
        <p className="flex flex-wrap items-center gap-1.5 text-[13px] text-slate-700">
          Contains: <AllergenChips allergens={allergens} />
        </p>
      )}

      {lines.length > 0 && !recipeId && (
        <button type="button" className="btn-ghost self-start" disabled={saveMeal.isPending} onClick={saveAsMeal}>
          <Bookmark className="h-4 w-4" aria-hidden /> {saveMeal.isSuccess ? 'Saved. Save again as another meal' : 'Save as a reusable meal'}
        </button>
      )}

      <ErrorText>{error}</ErrorText>

      <StickyActions>
        <button
          type="button"
          className="btn-primary flex-1"
          disabled={!lines.length || save.isPending || recipeBusy}
          aria-busy={save.isPending || recipeBusy}
          onClick={() => (recipeId ? saveRecipe() : submit(unknown > 0))}
        >
          {save.isPending || recipeBusy
            ? 'Saving…'
            : recipeId
              ? 'Save changes'
              : editId
              ? unknown ? 'Save with unknown calories' : 'Save changes'
              : !isBaby
                ? 'Log meal'
                : unknown
                  ? 'Save with unknown calories'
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
      <AddIngredientSheet open={addOpen} foods={foods} onClose={() => setAddOpen(false)} onAdd={(t, id) => { addLine(t, id); setAddOpen(false); }} />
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
function AddIngredientSheet({ open, foods, onClose, onAdd }: { open: boolean; foods: Food[]; onClose: () => void; onAdd: (lineText: string, foodId: string) => void }) {
  const [q, setQ] = useState('');
  const [food, setFood] = useState<Food>();
  const [qty, setQty] = useState('1');
  const [unit, setUnit] = useState<Unit>('tbsp');
  useEffect(() => {
    if (open) {
      setQ('');
      setFood(undefined);
      setQty('1');
    }
  }, [open]);
  const results = useMemo(() => {
    const term = q.trim().toLowerCase();
    const pool = foods.filter((f) => f.name !== 'Water' || term);
    if (!term) return [...pool].sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite)).slice(0, 40);
    return pool
      .map((f) => ({ f, s: Math.max(...[f.name, ...f.aliases].map((n) => Math.max(matchScore(term, n), n.toLowerCase().includes(term) ? 0.7 : 0))) }))
      .filter((x) => x.s > 0.2)
      .sort((a, b) => b.s - a.s)
      .slice(0, 20)
      .map((x) => x.f);
  }, [q, foods]);
  const units = useMemo<Unit[]>(() => {
    if (!food) return [];
    const base: Unit[] = ['tbsp', 'tsp', 'g', 'ml', 'oz', 'cup'];
    // Spoons are always offered for a weighed food: the weight of one spoon is asked here once, then remembered
    return [...base, ...COUNT_UNITS].filter((u) => kcalFor(food, 1, u).kcal !== undefined || (!food.noWeightBasis && (u === 'tbsp' || u === 'tsp')));
  }, [food]);
  const qc = useQueryClient();
  const [spoonG, setSpoonG] = useState('');
  const [busy, setBusy] = useState(false);
  const [addError, setAddError] = useState<string>();
  const amount = parseAmount(qty);
  const pick = (f: Food) => {
    setFood(f);
    const liquid = foodCategory(f) !== 'solid' && foodPrep(f) !== 'powder';
    const us = (['tbsp', 'tsp', 'g', 'ml', 'oz', 'cup', ...COUNT_UNITS] as Unit[]).filter((u) => kcalFor(f, 1, u).kcal !== undefined);
    // Spoons first: this is how most baby food is measured. A food with no spoon conversion falls back to its label's own unit.
    setUnit(liquid && us.includes('ml') ? 'ml' : f.noWeightBasis && f.perUnit && !us.includes('tbsp') ? f.perUnit.unit : 'tbsp');
    setQty(liquid ? '30' : '1');
    setSpoonG('');
    setAddError(undefined);
  };
  const known = food && amount !== undefined ? kcalFor(food, amount, unit) : undefined;
  const needsWeight = !!food && !food.noWeightBasis && (unit === 'tbsp' || unit === 'tsp') && kcalFor(food, 1, unit).kcal === undefined;
  const g = parseAmount(spoonG);
  const cals = needsWeight ? (food && amount !== undefined && g !== undefined && g > 0 ? { kcal: (amount * g * food.kcalPer100g) / 100 } : undefined) : known;
  const add = async () => {
    if (!food) return;
    const line = `${num(amount!, 2)} ${unit} ${food.name}`;
    if (!needsWeight) return onAdd(line, food._id);
    setBusy(true);
    setAddError(undefined);
    try {
      await apiClient.put(`/foods/${food._id}`, { gramsPer: { ...food.gramsPer, [unit]: g } });
      await qc.invalidateQueries({ queryKey: keys.foods });
      onAdd(line, food._id);
    } catch (e) {
      setAddError(getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open={open} onClose={onClose} title={food ? food.name : 'Add an ingredient'}>
      {!food ? (
        <div className="flex flex-col gap-3">
          <label className="relative block">
            <span className="sr-only">Search your foods</span>
            <Search className="absolute left-3 top-3.5 h-5 w-5 text-slate-400" aria-hidden />
            <input data-autofocus className="input pl-10" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your foods" />
          </label>
          <ul className="max-h-[max(9rem,min(50dvh,calc(var(--vvh,100dvh)-12rem)))] divide-y divide-slate-100 overflow-y-auto rounded-2xl ring-1 ring-slate-200">
            {results.map((f) => (
              <li key={f._id}>
                <button type="button" onClick={() => pick(f)} className="flex min-h-[48px] w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-slate-100">
                  <span className="text-[15px]">{f.name}</span>
                  <span className="num shrink-0 text-[13px] text-slate-600">{f.noWeightBasis && f.perUnit ? `${Math.round(f.perUnit.kcal)} kcal/${unitLabel(f.perUnit.unit)}` : f.gramsPer?.tbsp ? `${Math.round((f.kcalPer100g * f.gramsPer.tbsp) / 100)} kcal/tbsp` : `${Math.round(f.kcalPer100g)} kcal/100 g`}</span>
                </button>
              </li>
            ))}
            {results.length === 0 && <li className="px-3 py-3 text-sm text-slate-600">Nothing matches “{q}”. Close this and type the line instead: you can add the food from there.</li>}
          </ul>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-2">
            <Field label="Amount">
              <input data-autofocus className="input num" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} />
            </Field>
            <Field label="Unit">
              <select className="input px-2" value={unit} onChange={(e) => setUnit(e.target.value as Unit)}>
                {units.map((u) => (
                  <option key={u} value={u}>{unitLabel(u)}</option>
                ))}
              </select>
            </Field>
          </div>
          {needsWeight && (
            <div className="flex flex-col gap-1.5 rounded-2xl bg-amber-50 p-3">
              <label className="text-sm font-semibold text-amber-900" htmlFor="spoon-weight">
                How much does 1 {unitLabel(unit)} of {food.name.toLowerCase()} weigh?
              </label>
              <input id="spoon-weight" className="input num" inputMode="decimal" placeholder="grams" value={spoonG} onChange={(e) => setSpoonG(e.target.value)} />
              <p className="text-[13px] text-amber-900">Weigh one level spoon on a kitchen scale. This is asked once and remembered for this food.</p>
            </div>
          )}
          <FieldError>{addError}</FieldError>
          <p className="num text-sm text-slate-700" aria-live="polite">
            {cals?.kcal !== undefined ? `${kcal(cals.kcal)} kcal for the whole amount` : needsWeight ? `Enter the weight of 1 ${unitLabel(unit)} to see the calories.` : 'Enter an amount'}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn-secondary" onClick={() => setFood(undefined)}>
              Back
            </button>
            <button type="button" className="btn-primary" disabled={busy || cals?.kcal === undefined || !(amount! > 0)} onClick={add}>
              Add to meal
            </button>
          </div>
        </div>
      )}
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

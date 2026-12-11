// In-memory stand-in for the API, used only for browser tests. Calorie maths, summaries and validation come from
// the same shared package the real server uses; only storage is faked.
import express from 'express';
import * as S from '../packages/shared/dist/index.mjs';
import path from 'path';
const app = express(); app.use(express.json({ limit: '12mb' }));
let id = 1; const nid = () => String(id++);
let failNext = 0; let delayMs = 0;
const settings = { babyName: 'Kai', birthDate: '2026-01-27', sex: 'male', dailyKcalTarget: 850, showKcalTarget: true, nursingKcalPerMinute: 5, reactionWindowHours: { min: 2, max: 48 } };
// Like production: starter foods were seeded before category/prep existed, so strip them to test the fallback by name
const foods = S.BUILTIN_FOODS.map(f => { const { category, prep, ...rest } = f; return { ...rest, _id: nid() }; });
const pristine = JSON.stringify(foods);
let saved = []; let entries = []; let reactions = []; let growth = [];
const ok = (res, data, code = 200) => res.status(code).json({ status: 'success', data });
const bad = (res, message, code = 400) => res.status(code).json({ status: 'error', message });
let proxy502 = 0; app.post('/api/_proxy502', (q, r) => { proxy502 = q.body.count ?? 1; ok(r, {}); });
app.use('/api', (q, r, next) => { if (q.method !== 'GET' && proxy502 > 0 && !q.path.startsWith('/_')) { proxy502--; return r.status(502).type('html').send('<html><body>502 Bad Gateway</body></html>'); } next(); });
app.use('/api', (q, r, next) => { if (q.method !== 'GET' && failNext > 0 && !q.path.startsWith('/_')) { failNext--; return bad(r, 'Test failure: the server could not save this', 500); } delayMs ? setTimeout(next, delayMs) : next(); });
app.post('/api/_reset', (q, r) => { foods.splice(0, foods.length, ...JSON.parse(pristine)); saved = []; entries = []; reactions = []; growth = []; batches = []; ok(r, {}); });
app.post('/api/_fail', (q, r) => { failNext = q.body.count ?? 1; ok(r, {}); });
app.post('/api/_delay', (q, r) => { delayMs = q.body.ms ?? 0; ok(r, {}); });
app.get('/api/_dump', (q, r) => ok(r, { entries, reactions, saved, growth, foods, labelImages, batches }));
app.get('/api/settings', (q, r) => ok(r, settings));
app.put('/api/settings', (q, r) => { Object.assign(settings, q.body); ok(r, settings); });
let xs = { apiKey: false, signedIn: false, pending: null, error: null }; let polls = 0;
app.get('/api/xai/status', (q, r) => { if (xs.pending && ++polls > 2) { xs = { ...xs, signedIn: true, pending: null }; } ok(r, xs); });
app.post('/api/xai/login', (q, r) => { polls = 0; xs.pending = { userCode: 'ABCD-1234', url: 'https://accounts.x.ai/device?user_code=ABCD-1234', expiresAt: Date.now() + 1800000 }; ok(r, xs.pending); });
app.post('/api/xai/logout', (q, r) => { xs = { ...xs, signedIn: false }; ok(r, xs); });
app.get('/api/foods/label/status', (q, r) => ok(r, { enabled: xs.signedIn }));
let labelImages = 0; let labelNoName = false; let labelTin = false; app.post('/api/_label', (q, r) => { labelNoName = !!q.body.noName; labelTin = !!q.body.tin; ok(r, {}); });
app.post('/api/foods/label', (q, r) => { labelImages = (q.body.images ?? []).length; if (labelTin) return ok(r, { found: 'product', product: { barcode: '', name: 'Rice Infant Formula', brand: 'Modilac', kcalPer100g: 504, kcalPer100ml: 68, allergens: ['soy', 'corn'], ingredients: 'Maltodextrins, vegetable oils, partially hydrolyzed rice proteins, corn starch, soy lecithin. Contains: soy.', source: 'label', category: 'formula', prep: 'powder' } }); return ok(r, { found: 'product', product: { barcode: '', name: labelNoName ? '' : 'Veggie Beef Bolognese & Pasta', brand: labelNoName ? undefined : 'Baby Gourmet', kcalPerServing: 120, servingMl: 128, servingText: 'Per 1 pouch (128 mL)', allergens: ['wheat', 'gluten'], ingredients: 'Water, organic tomato, organic carrot, organic beef, organic pasta. Contains: Wheat.', source: 'label', images: labelImages } }); });
app.get('/api/foods/barcode/:code', (q, r) => { const c = S.normalizeBarcode(q.params.code); const f = foods.find(x => x.barcode === c); if (f) return ok(r, { found: 'food', food: f }); if (c === '0628619300030') return ok(r, { found: 'product', product: { barcode: c, name: 'Veggie Beef Bolognese & Pasta', brand: 'Baby Gourmet', kcalPer100ml: 93.8, kcalPerServing: 120, servingMl: 128, servingText: '1 pouch (128 ml)', allergens: ['gluten', 'wheat'], source: 'openfoodfacts' } }); if (c === '0064420000019') return ok(r, { found: 'product', product: { barcode: c, name: 'Smooth Almond Butter', brand: 'Kirkland', kcalPer100g: 625, servingGrams: 32, servingText: '2 tbsp (32 g)', allergens: ['tree_nut'], source: 'openfoodfacts' } }); bad(r, 'No product found for barcode ' + c + '. You can add it by hand.', 404); });
const USDA = [{ fdcId: 111, description: 'Babyfood, cereal, barley, dry', dataType: 'SR Legacy', kcalPer100g: 367 }, { fdcId: 112, description: 'Babyfood, cereal, barley, prepared with whole milk', dataType: 'SR Legacy', kcalPer100g: 111 }, { fdcId: 113, description: 'OATMEAL', dataType: 'Branded', brandOwner: 'Example Mills', kcalPer100g: 1578, energyNeedsReview: true }, { fdcId: 114, description: 'Oat porridge, kilojoule label', dataType: 'Branded', brandOwner: 'Example Mills', kcalPer100g: 377.6 }, { fdcId: 115, description: 'Oat drink, no energy listed', dataType: 'Branded', brandOwner: 'Example Mills' }];
// The raw nutrient lists the detail endpoint would get from USDA, run through the same reader and checks as the real server
const USDA_RAW = { 113: [{ nutrient: { id: 1008, number: '208', unitName: 'kcal' }, amount: 1578 }, { nutrient: { id: 1004, unitName: 'g' }, amount: 6.67 }, { nutrient: { id: 1005, unitName: 'g' }, amount: 66.67 }], 114: [{ nutrient: { id: 1062, number: '268', unitName: 'kJ' }, amount: 1580 }], 115: [{ nutrient: { id: 1004, unitName: 'g' }, amount: 1.5 }] };
const usdaFood = (h) => { const facts = S.readUsdaEnergy(USDA_RAW[h.fdcId] ?? [{ nutrient: { id: 1008, unitName: 'kcal' }, amount: h.kcalPer100g }]); const rv = S.reviewEnergy(facts); return { name: h.description, ...(rv.kcalPer100 !== undefined ? { kcalPer100g: Math.round(rv.kcalPer100 * 10) / 10 } : {}), gramsPer: { tbsp: 2.4 }, energyFlags: rv.flags, energyNeedsReview: rv.needsReview, source: { kcalPer100g: facts.kcalNutrientId ? facts.kcalPer100 : undefined, kjPer100g: facts.kjPer100, kcalNutrientId: facts.kcalNutrientId, fatG: facts.fatG, carbG: facts.carbG, proteinG: facts.proteinG, ...(h.fdcId === 113 ? { servingSize: 45, servingSizeUnit: 'g', householdServing: '45 GRM', labelKcalPerServing: 710 } : {}) } }; };
app.get('/api/foods/usda/search', (q, r) => { if (/fail/.test(q.query.q)) return bad(r, 'USDA lookup limit reached. Try again in an hour or add a USDA_API_KEY.', 429); ok(r, /zzz/.test(q.query.q) ? [] : USDA); });
app.get('/api/foods/usda/:id', (q, r) => { const h = USDA.find(x => x.fdcId === Number(q.params.id)); const ex = foods.find(f => f.fdcId === h.fdcId); ok(r, { fdcId: h.fdcId, ...usdaFood(h), allergens: ['gluten'], alreadyImported: ex?._id }); });
app.post('/api/foods/usda/import', (q, r) => { const h = USDA.find(x => x.fdcId === q.body.fdcId); const ex = foods.find(f => f.fdcId === h.fdcId); if (ex) return ok(r, ex); const u = usdaFood(h); const v = q.body.verifiedKcalPer100g; if (u.energyNeedsReview && v === undefined) return bad(r, (u.energyFlags.find(f => f.blocking)?.message ?? 'The energy value needs checking.') + ' Enter the calories from the product label to import it.', 422); if (v !== undefined && !(v >= 0 && v <= S.MAX_KCAL_PER_100G)) return bad(r, 'Invalid calories', 400); const f = { _id: nid(), name: h.description, aliases: q.body.aliases ?? [], source: 'usda', fdcId: h.fdcId, kcalPer100g: v ?? u.kcalPer100g, gramsPer: { tbsp: 2.4 }, allergens: ['gluten'], notes: 'USDA FoodData Central #' + h.fdcId + (v !== undefined ? '. Calories entered from the product label (' + v + ' kcal per 100 g). USDA listed ' + (u.source.kcalPer100g ?? 'no') + ' kcal per 100 g.' : '') }; foods.push(f); ok(r, f, 201); });
app.get('/api/foods', (q, r) => ok(r, [...foods].sort((a, b) => a.name.localeCompare(b.name))));
app.post('/api/foods', (q, r) => { const b = Object.fromEntries(Object.entries(q.body).filter(([, v]) => v !== null)); const f = { source: 'custom', aliases: [], gramsPer: {}, ...b, allergens: b.allergens ?? S.guessAllergens(b.name), _id: nid() }; foods.push(f); ok(r, f, 201); });
app.put('/api/foods/:id', (q, r) => { const f = foods.find(x => x._id === q.params.id); for (const [k, v] of Object.entries(q.body)) { if (v === null) delete f[k]; else f[k] = v; } ok(r, f); });
app.delete('/api/foods/:id', (q, r) => { foods.splice(foods.findIndex(e => e._id === q.params.id), 1); r.status(204).end(); });
app.get('/api/meals/saved', (q, r) => ok(r, saved));
app.post('/api/meals/saved', (q, r) => { const m = { ...q.body, _id: nid(), useCount: 0 }; if (!m.yield) delete m.yield; saved.push(m); ok(r, m, 201); });
app.put('/api/meals/saved/:id', (q, r) => { const m = saved.find(e => e._id === q.params.id); Object.assign(m, q.body); if (q.body.yield === null) delete m.yield; ok(r, m); });
app.post('/api/meals/saved/:id/used', (q, r) => { const m = saved.find(e => e._id === q.params.id); if (m) { m.useCount++; m.lastUsedAt = new Date().toISOString(); } ok(r, m ?? {}); });
app.delete('/api/meals/saved/:id', (q, r) => { saved.splice(saved.findIndex(e => e._id === q.params.id), 1); r.status(204).end(); });
function compute(body, previous) { const { entry, problems } = S.computeEntry(body, foods, previous); if (problems.length) throw Object.assign(new Error(problems[0].message), { status: 400 }); return entry; }
app.post('/api/entries', (q, r) => { try { if (q.body.clientId) { const ex = entries.find(e => e.clientId === q.body.clientId); if (ex) return ok(r, ex); } const e = { ...compute(q.body), _id: nid() }; entries.push(e); ok(r, e, 201); } catch (e) { bad(r, e.message, e.status ?? 500); } });
app.get('/api/entries', (q, r) => { const to = q.query.to ? new Date(q.query.to) : new Date(); const from = q.query.from ? new Date(q.query.from) : new Date(to - 7 * 864e5); ok(r, entries.filter(e => new Date(e.time) >= from && new Date(e.time) < to && (!q.query.who || e.who === q.query.who)).sort((a, b) => new Date(b.time) - new Date(a.time))); });
app.get('/api/entries/food/:foodId', (q, r) => ok(r, entries.filter(e => e.items.some(i => i.foodId === q.params.foodId)).sort((a, b) => b.time.localeCompare(a.time))));
app.get('/api/entries/:id', (q, r) => { const e = entries.find(e => e._id === q.params.id); e ? ok(r, e) : bad(r, 'Entry not found', 404); });
app.put('/api/entries/:id', (q, r) => { try { const i = entries.findIndex(e => e._id === q.params.id); const prev = entries[i]; const next = { ...compute({ ...q.body, clientId: prev.clientId }, prev), _id: q.params.id, ...(prev.batchId ? { batchId: prev.batchId } : {}) };
  const b = prev.batchId && batches.find(b => b._id === prev.batchId);
  if (b) { const full = withPortions(b); const room = S.batchBalance(full).remaining + S.portionQty(prev, b.yield); if (S.portionQty(next, b.yield) > room + 1e-9) return bad(r, `Only ${room} ${b.yield.unit} of the batch “${b.name}” is available for this portion.`, 400); }
  entries[i] = next; ok(r, entries[i]); } catch (e) { bad(r, e.message, e.status ?? 500); } });
// Prepared batches: same rules as the backend module
let batches = [];
const withPortions = (b) => ({ ...b, portions: entries.filter(e => e.batchId === b._id).sort((x, y) => new Date(y.time) - new Date(x.time)).map(e => ({ entryId: e._id, time: new Date(e.time).toISOString(), qty: S.portionQty(e, b.yield), kcal: e.totalKcal })) });
app.get('/api/batches', (q, r) => ok(r, [...batches].sort((a, b) => new Date(b.preparedAt) - new Date(a.preparedAt)).map(withPortions)));
app.post('/api/batches', (q, r) => { try { const { name, preparedAt, items, yield: y } = q.body; if (!name?.trim() || !items?.length || !(y?.qty > 0)) return bad(r, 'A batch needs a name, ingredients and a prepared amount.', 400);
  const c = compute({ who: 'baby', kind: 'meal', time: preparedAt, items, groups: [{ kind: 'bowl', fraction: 1 }], acknowledgeUnknown: true });
  const b = { _id: nid(), name: name.trim(), preparedAt, items: c.items, wholeKcal: c.wholeKcal ?? c.totalKcal, kcalStatus: S.entryStatus(c), kcalEstimated: c.kcalEstimated, allergens: c.allergens, yield: y, discards: [] };
  batches.push(b); ok(r, withPortions(b), 201); } catch (e) { bad(r, e.message, e.status ?? 500); } });
app.post('/api/batches/:id/portions', (q, r) => { try { const { qty, time, clientId } = q.body; if (clientId) { const ex = entries.find(e => e.clientId === clientId); if (ex) return ok(r, ex); }
  const b = batches.find(b => b._id === q.params.id); if (!b) return bad(r, 'Batch not found', 404); if (!(qty > 0)) return bad(r, 'Enter an amount above zero.', 400);
  const { remaining } = S.batchBalance(withPortions(b)); if (qty > remaining + 1e-9) return bad(r, `Only ${remaining} ${b.yield.unit} of this batch is left to log.`, 400);
  const c = compute({ who: 'baby', kind: 'meal', time, label: b.name, items: b.items.map(i => ({ raw: i.raw, foodId: i.foodId, foodName: i.foodName, qty: i.qty, unit: i.unit, ...(i.manualKcal ? { kcal: i.kcal, manualKcal: true } : {}), allergens: i.allergens })), groups: [{ kind: 'bowl', fraction: 1, prepared: b.yield, eaten: { qty, unit: b.yield.unit } }], clientId, acknowledgeUnknown: true }, { items: b.items });
  const e = { ...c, _id: nid(), batchId: b._id }; entries.push(e); ok(r, e, 201); } catch (e) { bad(r, e.message, e.status ?? 500); } });
app.post('/api/batches/:id/discards', (q, r) => { const b = batches.find(b => b._id === q.params.id); if (!b) return bad(r, 'Batch not found', 404); const { remaining } = S.batchBalance(withPortions(b)); if (!(q.body.qty > 0) || q.body.qty > remaining + 1e-9) return bad(r, `Only ${remaining} ${b.yield.unit} of this batch is left.`, 400); b.discards.push({ qty: q.body.qty, at: new Date().toISOString() }); ok(r, withPortions(b)); });
app.delete('/api/batches/:id', (q, r) => { batches = batches.filter(b => b._id !== q.params.id); r.status(204).end(); });
app.delete('/api/entries/:id', (q, r) => { entries.splice(entries.findIndex(e => e._id === q.params.id), 1); r.status(204).end(); });
app.get('/api/summary/day', (q, r) => { const f = new Date(q.query.from), t = new Date(q.query.to); const inR = x => new Date(x.time) >= f && new Date(x.time) < t; const es = entries.filter(inR).sort((a, b) => new Date(b.time) - new Date(a.time)); const totals = S.summarizeDay(es); ok(r, { date: q.query.from, target: settings.dailyKcalTarget, babyKcal: Math.round(totals.kcal), babyKcalMeals: Math.round(totals.kcal), babyKcalNursing: 0, totals, entries: es, reactions: reactions.filter(inR) }); });
app.get('/api/summary/range', (q, r) => { const tz = Number(q.query.tzOffset) || 0; const ymd = v => /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v ?? '')); const m = ymd(q.query.end); const ln = new Date(Date.now() - tz * 60000); const endDay = m ? Date.UTC(+m[1], +m[2] - 1, +m[3] + 1) : Date.UTC(ln.getUTCFullYear(), ln.getUTCMonth(), ln.getUTCDate() + 1); const end = new Date(endDay + tz * 60000);
  let days = Math.min(Math.max(Number(q.query.days) || 7, 1), 731); const baby = entries.filter(e => e.who === 'baby'); let extra = {};
  if (q.query.all === '1') { const first = baby.map(e => new Date(e.time)).sort((a, b) => a - b)[0]; days = first ? Math.min(731, Math.max(1, Math.ceil((end - first) / 864e5))) : 1; extra = { allTime: true, truncated: false }; }
  else { const s = ymd(q.query.start); if (s) { const sd = Date.UTC(+s[1], +s[2] - 1, +s[3]); if (sd >= endDay) return bad(r, 'The start date must not be after the end date.', 400); days = Math.round((endDay - sd) / 864e5); if (days > 731) return bad(r, 'Choose a period of two years or less.', 400); } }
  const start = new Date(end - days * 864e5); if (failRange > 0) { failRange--; return bad(r, 'Server unavailable', 503); }
  ok(r, { target: settings.dailyKcalTarget, showTarget: settings.showKcalTarget !== false, from: start, to: end, today: S.localDateFor(tz), ...extra, days: S.summarizeRange(baby, reactions, start, days, tz) }); });
let failRange = 0; app.post('/api/_failRange', (q, r) => { failRange = Number(q.body.n) || 0; ok(r, {}); });
const rxOk = b => { if (!b.types?.length) return 'Pick at least one symptom'; if (!(b.severity >= 1 && b.severity <= 5)) return 'severity Required'; if (b.types.includes('other') && !b.otherText) return 'Describe what "Other" was'; };
app.get('/api/reactions', (q, r) => { const to = q.query.to ? new Date(q.query.to) : new Date(); const from = q.query.from ? new Date(q.query.from) : new Date(to - 30 * 864e5); ok(r, reactions.filter(e => new Date(e.time) >= from && new Date(e.time) < to).sort((a, b) => new Date(b.time) - new Date(a.time))); });
app.get('/api/reactions/lookback', (q, r) => { const at = new Date(q.query.at || Date.now()); const w = settings.reactionWindowHours; const from = new Date(at - w.max * 36e5); ok(r, { from, to: at, window: w, entries: entries.filter(e => new Date(e.time) >= from && new Date(e.time) <= at).sort((a, b) => new Date(b.time) - new Date(a.time)) }); });
app.post('/api/reactions/:id/episodes', (q, r) => { const x = reactions.find(e => e._id === q.params.id); x.episodes = [...(x.episodes || []), { _id: nid(), time: q.body.time || new Date().toISOString(), note: q.body.note }].sort((a, b) => new Date(a.time) - new Date(b.time)); ok(r, x, 201); });
app.delete('/api/reactions/:id/episodes/:eid', (q, r) => { const x = reactions.find(e => e._id === q.params.id); x.episodes = x.episodes.filter(e => e._id !== q.params.eid); ok(r, x); });
app.post('/api/reactions', (q, r) => { const err = rxOk(q.body); if (err) return bad(r, err); if (q.body.clientId) { const ex = reactions.find(e => e.clientId === q.body.clientId); if (ex) return ok(r, ex); } const x = { ...q.body, _id: nid(), episodes: q.body.types.includes('vomiting') ? [{ _id: nid(), time: q.body.time }] : [] }; reactions.push(x); ok(r, x, 201); });
app.get('/api/reactions/:id', (q, r) => { const e = reactions.find(e => e._id === q.params.id); e ? ok(r, e) : bad(r, 'Reaction not found', 404); });
app.put('/api/reactions/:id', (q, r) => { const err = rxOk(q.body); if (err) return bad(r, err); const i = reactions.findIndex(e => e._id === q.params.id); const { episodes, clientId } = reactions[i]; reactions[i] = { ...q.body, episodes, clientId, _id: q.params.id }; ok(r, reactions[i]); });
app.delete('/api/reactions/:id', (q, r) => { reactions.splice(reactions.findIndex(e => e._id === q.params.id), 1); r.status(204).end(); });
app.get('/api/growth', (q, r) => ok(r, [...growth].sort((a, b) => a.date.localeCompare(b.date))));
const growthDate = (b) => b.date > S.localDateFor(b.tzOffset ?? -840) ? 'A measurement cannot be dated in the future. Check the date.' : undefined;
const growthFields = (b) => JSON.parse(JSON.stringify({ date: b.date, weightKg: b.weightKg, lengthCm: b.lengthCm, notes: b.notes }));
app.post('/api/growth', (q, r) => { if (q.body.weightKg === undefined && q.body.lengthCm === undefined) return bad(r, 'Enter a weight or a length'); const e = growthDate(q.body); if (e) return bad(r, e, 400); const g = { ...growthFields(q.body), _id: nid() }; growth.push(g); ok(r, g, 201); });
app.put('/api/growth/:id', (q, r) => { const i = growth.findIndex(e => e._id === q.params.id); if (i < 0) return bad(r, 'Measurement not found', 404); if (q.body.weightKg === undefined && q.body.lengthCm === undefined) return bad(r, 'Enter a weight or a length'); const e = growthDate(q.body); if (e) return bad(r, e, 400); growth[i] = { ...growthFields(q.body), _id: q.params.id }; ok(r, growth[i]); });
// Test fixture only: a record as an older version could have stored it, with no date check
app.post('/api/_legacyGrowth', (q, r) => { const g = { ...growthFields(q.body), _id: nid() }; growth.push(g); ok(r, g, 201); });
app.delete('/api/growth/:id', (q, r) => { growth.splice(growth.findIndex(e => e._id === q.params.id), 1); r.status(204).end(); });
app.post('/api/_seed', (q, r) => { xs.signedIn = true; ok(r, {}); });
const dist = path.resolve(import.meta.dirname, '../packages/frontend/dist');
app.use(express.static(dist)); app.get('*', (q, r) => r.sendFile(path.join(dist, 'index.html')));
app.listen(5099, () => console.log('mock on 5099'));

import { chromium } from 'playwright';
import { B, seed, api, day } from './seed.mjs';
let pass = 0; const fails = [];
const check = (name, ok, extra = '') => { ok ? pass++ : fails.push(name + ' ' + extra); console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : ' :: ' + String(extra).slice(0, 300))); };
const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: 'dark', timezoneId: 'America/Toronto', acceptDownloads: true });
const p = await ctx.newPage(); p.setDefaultTimeout(6000);
const errs = []; p.on('pageerror', e => errs.push(String(e))); p.on('console', m => m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text()) && errs.push(m.text()));
p.on('dialog', d => { errs.push('NATIVE DIALOG: ' + d.message()); d.dismiss(); });
const w = ms => p.waitForTimeout(ms);
const fillMeal = async (t) => { const box = p.locator('#meal-text'); if (!(await box.isVisible())) await p.getByRole('button', { name: 'Paste or type a list' }).click(); await box.fill(t); };
const body = () => p.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
const has = async (t) => (await body()).includes(t);
const dump = async () => (await api('GET', '/_dump'));
const only = process.argv[2];
const step = async (name, fn) => { if (only && !name.includes(only)) return; try { await fn(); } catch (e) { check(name, false, String(e).split('\n').slice(0, 2).join(' ')); await p.screenshot({ path: `./shots/FAIL-${name.replace(/\W+/g, '_')}.png` }); } };
const fresh = async () => { await api('POST', '/_reset'); await api('PUT', '/settings', { babyName: 'Kai', birthDate: '2026-01-27', dailyKcalTarget: 850, showKcalTarget: true, formulaSpoons: 'ask', reactionWindowHours: { min: 2, max: 48 } }); for (const f of (await api('GET', '/foods')).filter(f => f.favorite)) await api('PUT', `/foods/${f._id}`, { favorite: false }); await p.goto(B + '/'); await p.evaluate(() => localStorage.clear()); };

await step('01 formula is never guessed', async () => {
  await fresh(); await p.goto(B + '/log/meal?who=baby'); await w(500);
  await fillMeal('3.5 tbsp formula'); await w(600);
  check('01 asks prepared or powder', await p.getByRole('button', { name: 'Prepared (liquid)' }).count() === 1 && await p.getByRole('button', { name: 'Dry powder' }).count() === 1);
  const btn = p.locator('button.btn-primary').last(); const label = await btn.innerText();
  check('01 no calorie total before the choice', !/\d+ kcal/.test(label), label);
  await btn.click(); await w(400);
  check('01 save is blocked until chosen', (await dump()).entries.length === 0 && await has('Choose prepared or powder'));
  await p.getByRole('button', { name: 'Prepared (liquid)' }).click(); await w(500);
  const prepared = await p.locator('button.btn-primary').last().innerText();
  check('01 prepared 3.5 tbsp = 35 kcal', /35 kcal/.test(prepared), prepared);
  await fillMeal('3.5 tbsp formula powder'); await w(600);
  const powder = await p.locator('button.btn-primary').last().innerText();
  check('01 powder 3.5 tbsp = 143 kcal', /143 kcal/.test(powder), powder);
  await fillMeal('2 scoops formula'); await w(600);
  check('01 scoops mean powder without asking', await p.getByRole('button', { name: 'Prepared (liquid)' }).count() === 0 && /89 kcal/.test(await p.locator('button.btn-primary').last().innerText()), await p.locator('button.btn-primary').last().innerText());
});

await step('02 unknown is not zero', async () => {
  await fresh(); await p.goto(B + '/log/meal?who=baby'); await w(500);
  await fillMeal('2 tbsp mystery stew\n1 tbsp banana puree'); await w(700);
  check('02 status says incomplete', await has('Calories incomplete'));
  const btn = p.locator('button.btn-primary').last();
  check('02 button names the unknown', (await btn.innerText()) === 'Save with unknown calories', await btn.innerText());
  await btn.click(); await w(800);
  const e = (await dump()).entries[0];
  check('02 stored as partial, not 0', e && e.kcalStatus === 'partial' && e.unknownCount === 1 && e.items[0].kcalKnown === false && Math.round(e.totalKcal) === 13, JSON.stringify(e && { s: e.kcalStatus, u: e.unknownCount, t: e.totalKcal }));
  await p.goto(B + '/'); await w(800); const t = await body();
  check('02 Today marks the day incomplete', /Incomplete/.test(t) && /At least 13 kcal/.test(t) && /1 item has no calories/.test(t), t.slice(0, 400));
  check('17 no "to target" shortfall on an incomplete day', !/kcal to target/.test(t), t.slice(0, 300));
  const direct = await fetch(B + '/api/entries', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ who: 'baby', kind: 'meal', time: new Date().toISOString(), items: [{ foodName: 'Mystery', qty: 1, unit: 'tbsp' }], groups: [{ kind: 'bowl', fraction: 1 }] }) });
  check('02 server refuses unknowns without acknowledgement', direct.status === 400, direct.status);
});

await step('03 bowl and bottle have their own share', async () => {
  await fresh(); await p.goto(B + '/log/meal?who=baby'); await w(500);
  await fillMeal('2 tbsp rice cereal\n1 tbsp banana puree\n120 ml breast milk'); await w(700);
  await p.getByRole('button', { name: /^Breast milk 120 ml/ }).click(); await w(400);
  await p.getByRole('radio', { name: /separate/i }).click(); await w(200);
  const done = p.getByRole('button', { name: /^(Done|Apply|Save)$/ }); if (await done.count()) await done.first().click(); else await p.keyboard.press('Escape'); await w(400);
  check('03 separate feed section appears', await has('Separate feed'));
  await p.getByRole('radiogroup', { name: /bowl/i }).getByRole('radio', { name: 'Half' }).click(); await w(400);
  const label = await p.locator('button.btn-primary').last().innerText();
  // bowl: (30 + 13.35) / 2 = 21.7 ; milk 120 ml * 1.03 * 0.7 = 86.5 ; total 108.2
  check('03 half the bowl plus the whole bottle = 108 kcal', /108 kcal/.test(label), label);
  await p.locator('button.btn-primary').last().click(); await w(700);
  const e = (await dump()).entries[0];
  check('03 stored with two groups', e?.groups?.length === 2 && e.groups[0].fraction === 0.5 && e.groups[1].fraction === 1 && e.groups[1].kind === 'separate', JSON.stringify(e?.groups));
  check('03 by category: milk 86.5, solid 21.7', Math.abs(e.kcalBy.breast_milk - 86.52) < 0.01 && Math.abs(e.kcalBy.solid - 21.675) < 0.01, JSON.stringify(e.kcalBy));
});

await step('03b eaten more than prepared is rejected', async () => {
  await fresh(); await p.goto(B + '/log/meal?who=baby'); await w(500);
  await fillMeal('2 tbsp rice cereal'); await w(600);
  await p.getByRole('radio', { name: 'By amount' }).click(); await w(200);
  await p.getByLabel('Prepared amount', { exact: true }).fill('4'); await p.getByLabel('Consumed amount', { exact: true }).fill('5'); await w(400);
  check('03b message explains', /more than|cannot be more/i.test(await body()), (await body()).slice(300, 700));
  await p.locator('button.btn-primary').last().click(); await w(500);
  check('03b nothing saved', (await dump()).entries.length === 0);
  await p.getByLabel('Consumed amount', { exact: true }).fill('1'); await w(400);
  check('03b 1 of 4 tbsp = 25% = 8 kcal', /8 kcal/.test(await p.locator('button.btn-primary').last().innerText()) && await has('25%'), await p.locator('button.btn-primary').last().innerText());
});

await step('04 calculation is explained', async () => {
  await fresh(); await p.goto(B + '/log/meal?who=baby'); await w(500); await fillMeal('2 tbsp rice cereal'); await w(600);
  await p.getByRole('radiogroup', { name: /bowl/i }).getByRole('radio', { name: 'One quarter' }).click(); await w(300);
  await p.getByText('How calculated').click(); await w(300); const t = await body();
  check('04 shows the steps', /3\.75 g/.test(t) && /400 kcal/.test(t) && /25%/.test(t), t.slice(t.indexOf('How calculated'), t.indexOf('How calculated') + 400));
});

await step('05+16 reaction form', async () => {
  await fresh();
  const t0 = new Date(Date.now() - 60 * 60000).toISOString(), t1 = new Date(Date.now() - 5 * 36e5).toISOString();
  const foods = await api('GET', '/foods'); const bp = foods.find(f => f.name === 'Banana puree'), tofu = foods.find(f => f.name === 'Tofu');
  await api('POST', '/entries', { who: 'baby', kind: 'meal', time: t0, items: [{ foodId: bp._id, foodName: bp.name, qty: 1, unit: 'tbsp' }], groups: [{ kind: 'bowl', fraction: 1 }] });
  await api('POST', '/entries', { who: 'mom', kind: 'meal', time: t1, items: [{ foodId: tofu._id, foodName: tofu.name, qty: 1, unit: 'cup' }], fractionEaten: 1 });
  await p.goto(B + '/log/reaction'); await w(900);
  check('16 no severity preselected', await p.getByRole('radiogroup', { name: /sever/i }).getByRole('radio', { checked: true }).count() === 0);
  check('05 symptoms are checkboxes', await p.getByRole('checkbox', { name: 'Hives' }).count() === 1);
  await p.getByRole('checkbox', { name: 'Hives' }).click();
  await p.locator('button.btn-primary').last().click(); await w(400);
  check('16 cannot save without severity', (await dump()).reactions.length === 0 && /severe|severity/i.test(await body()));
  let t = await body();
  check('05 window shown, recent hours explained', /last 2 hours before the reaction are left out/i.test(t), t.slice(0, 600));
  check('05 mom food in window is listed', /Tofu|Mom's food/.test(t));
  check('05 excluded food is counted, not hidden silently', /1 (food|entry|item|feed)/i.test(t) || /Include the last 2 hours/.test(t), t);
  await p.getByRole('button', { name: /Include the last 2 hours/ }).click(); await w(400); t = await body();
  check('05 including recent hours shows the banana', /Banana puree|Recent/.test(t), t.slice(0, 900));
  check('05 setting itself unchanged', (await api('GET', '/settings')).reactionWindowHours.min === 2);
  check('05 no causal claim', /does not establish a cause/i.test(t));
  await p.getByRole('checkbox', { name: 'Other' }).click(); await w(200);
  await p.getByRole('radiogroup', { name: /sever/i }).getByRole('radio').nth(2).click();
  await p.locator('button.btn-primary').last().click(); await w(400);
  check('05 "Other" needs a description', (await dump()).reactions.length === 0);
  await p.getByLabel(/other/i).last().fill('Red cheeks'); await p.locator('button.btn-primary').last().click(); await w(700);
  const r = (await dump()).reactions[0];
  check('16 reaction saved with chosen severity', r?.severity === 3 && r.otherText === 'Red cheeks', JSON.stringify(r));
});

await step('06 dialogs trap and return focus', async () => {
  await fresh(); await p.goto(B + '/'); await w(600);
  const logBtn = p.getByRole('navigation').getByRole('button', { name: /Log/ }); await logBtn.focus(); await p.keyboard.press('Enter'); await w(500);
  check('06 sheet is a labelled modal dialog', await p.getByRole('dialog', { name: 'Quick log' }).count() === 1 && await p.locator('[role=dialog][aria-modal=true]').count() === 1);
  check('06 focus moved into the dialog', await p.evaluate(() => !!document.activeElement?.closest('[role=dialog]')));
  check('06 page behind is inert', await p.evaluate(() => document.getElementById('root').inert === true));
  let inside = true; for (let i = 0; i < 30; i++) { await p.keyboard.press('Tab'); inside &&= await p.evaluate(() => !!document.activeElement?.closest('[role=dialog]')); }
  check('06 Tab stays inside (30 presses)', inside);
  for (let i = 0; i < 5; i++) { await p.keyboard.press('Shift+Tab'); inside &&= await p.evaluate(() => !!document.activeElement?.closest('[role=dialog]')); }
  check('06 Shift+Tab stays inside', inside);
  await p.keyboard.press('Escape'); await w(400);
  check('06 Escape closes', await p.locator('[role=dialog]').count() === 0);
  check('06 focus returns to the Log button', await p.evaluate(() => document.activeElement?.textContent?.includes('Log')));
  check('06 opening the sheet created nothing', (await dump()).entries.length === 0);
});

await step('08+20 quick log keeps the selected day', async () => {
  await fresh(); await p.goto(B + '/'); await w(600);
  await p.getByRole('button', { name: /Previous day/i }).click(); await p.getByRole('button', { name: /Previous day/i }).click(); await w(400);
  await p.getByRole('navigation').getByRole('button', { name: /Log/ }).click(); await w(400);
  const n = await p.getByRole('dialog').getByRole('button').count();
  check('08 seven options in the sheet', n >= 8, n);
  await p.getByRole('dialog').getByRole('button', { name: 'Bottle', exact: true }).click(); await w(700);
  check('20 URL carries the day', p.url().includes('date=' + day(2)), p.url());
  const v = await p.getByLabel('Time').inputValue();
  check('20 time field is on the selected day', v.startsWith(day(2)), v);
  await p.getByRole('button', { name: 'Increase' }).click().catch(async () => { await p.getByRole('button', { name: /\+|more|add 10/i }).first().click(); }); await w(200);
});

await step('09 milk bottle', async () => {
  await fresh(); await p.goto(B + '/log/milk?type=breast_milk'); await w(700);
  const amount = p.getByLabel(/Amount drunk/i).first();
  await amount.fill('120'); await w(400);
  let t = await body();
  check('09 preview 120 ml = 87 kcal, marked estimate', /87 kcal/.test(t) && /Estimate/.test(t), t.slice(0, 500));
  await p.getByRole('radio', { name: 'fl oz' }).click(); await w(300);
  check('09 switching unit keeps the quantity (4.06 fl oz)', /^4\.0[56]/.test(await amount.inputValue()) && /87 kcal/.test(await body()), await amount.inputValue());
  await p.getByRole('radio', { name: 'ml', exact: true }).click(); await w(200);
  check('09 and back to 120 ml', (await amount.inputValue()) === '120', await amount.inputValue());
  await api('POST', '/_delay', { ms: 600 });
  const btn = p.locator('button.btn-primary').last(); await btn.dblclick({ delay: 30 }); await btn.click({ force: true }).catch(() => {}); await w(1800);
  await api('POST', '/_delay', { ms: 0 });
  const d = await dump();
  check('22 triple tap stores one bottle', d.entries.length === 1, d.entries.length);
  check('09 stored as a bottle feed', d.entries[0]?.feed?.type === 'breast_milk' && Math.abs(d.entries[0].totalKcal - 86.52) < 0.01, JSON.stringify(d.entries[0]?.feed));
  const again = await fetch(B + '/api/entries', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ who: 'baby', kind: 'meal', time: d.entries[0].time, items: d.entries[0].items.map(({ foodId, foodName, qty, unit }) => ({ foodId, foodName, qty, unit, group: 0 })), groups: [{ kind: 'separate', fraction: 1 }], clientId: d.entries[0].clientId }) });
  check('22 same clientId is not stored twice', (await dump()).entries.length === 1 && again.ok);
});

await step('09 nursing', async () => {
  await fresh(); await p.goto(B + '/log/milk?type=nursing'); await w(700);
  await p.getByRole('button', { name: '10 min' }).click(); await p.getByRole('radio', { name: 'Left' }).click(); await w(200);
  check('09 says calories are not estimated from time', await has('Calories are not estimated from time'));
  await p.locator('button.btn-primary').last().click(); await w(800);
  const e = (await dump()).entries[0];
  check('09 nursing saved with unknown calories', e?.kind === 'nursing' && e.nursing.minutes === 10 && e.nursing.side === 'left' && e.totalKcal === 0 && e.kcalStatus === 'unknown', JSON.stringify(e && { k: e.kind, n: e.nursing, t: e.totalKcal, s: e.kcalStatus }));
  await p.goto(B + '/'); await w(800); const t = await body();
  check('09 Today lists the session without calories', /Nursing/.test(t) && /10 min/.test(t) && !/~?\d+ kcal\s+(Edit)?\s*Nursing/.test(t), t.slice(0, 600));
});

await step('10+11 saved meal with batch amount', async () => {
  await fresh(); const m = await api('POST', '/meals/saved', { name: 'Morning cereal bowl', who: 'baby', text: '2 tbsp rice cereal\n3.5 tbsp prepared formula\n1 tbsp banana puree', yield: { qty: 6, unit: 'tbsp' } });
  await p.goto(B + '/foods?tab=meals'); await w(700);
  check('10 saved meals have a home with yield shown', await has('Morning cereal bowl') && await has('makes 6 tbsp'));
  check('10 opening the list logs nothing', (await dump()).entries.length === 0);
  await p.getByRole('button', { name: 'Use this meal' }).click(); await w(1000);
  check('10 still nothing logged after opening the draft', (await dump()).entries.length === 0);
  check('11 prepared amount comes from the recipe', (await p.getByLabel('Prepared amount', { exact: true }).inputValue()) === '6', await p.getByLabel('Prepared amount', { exact: true }).inputValue().catch(() => 'no field'));
  await p.getByLabel('Consumed amount', { exact: true }).fill('3'); await w(500);
  // whole = 30 + 34.67 + 13.35 = 78.02 ; half = 39.0
  const label = await p.locator('button.btn-primary').last().innerText();
  check('11 3 of 6 tbsp eaten = 39 kcal', /39 kcal/.test(label) && await has('50%'), label);
  await p.locator('button.btn-primary').last().click(); await w(800);
  const e = (await dump()).entries[0];
  check('11 prepared and eaten are both stored', e?.groups?.[0]?.prepared?.qty === 6 && e.groups[0].eaten.qty === 3 && e.groups[0].fraction === 0.5 && Math.abs(e.wholeKcal - 78.02) < 0.05, JSON.stringify(e?.groups));
  await p.goto(B + '/foods?tab=meals'); await w(600);
  await p.getByRole('button', { name: 'Duplicate Morning cereal bowl' }).click(); await w(600);
  check('10 duplicate makes a copy', (await dump()).saved.length === 2 && await has('Morning cereal bowl (copy)'));
  await p.getByRole('button', { name: 'Edit Morning cereal bowl (copy)' }).click(); await w(900);
  check('10 a saved meal opens in the ingredient editor, not a text form', await has('Edit saved meal') && await has('Nothing is logged') && await p.locator('#meal-rows > *').count() >= 2 && !(await p.locator('#meal-text').isVisible()) && !(await has('How much did baby eat?')) && await p.getByLabel('Time').count() === 0 || !(await p.getByLabel('Time').isVisible()));
  await p.getByRole('button', { name: 'Remove the batch size' }).click(); await p.getByRole('button', { name: 'Save changes' }).click(); await w(800);
  check('10 edit can clear the batch amount', (await dump()).saved.find(s => /copy/.test(s.name)).yield === undefined);
  check('10 saving goes back to the saved meals and logs nothing', /tab=meals/.test(p.url()) && (await dump()).entries.length === 1, p.url());
  await p.getByRole('button', { name: 'Edit Morning cereal bowl', exact: true }).click(); await w(900);
  const before = (await dump()).saved.find(s => s.name === 'Morning cereal bowl');
  await p.locator('#meal-rows button').first().click(); await w(500);
  const sh = p.locator('[data-sheet-panel]');
  await sh.getByLabel('Amount', { exact: true }).fill('7'); await sh.getByRole('button', { name: 'Update', exact: true }).click(); await w(600);
  await p.getByLabel('Name', { exact: true }).fill('Morning bowl, bigger'); await p.getByRole('button', { name: 'Save changes' }).click(); await w(800);
  const after = (await dump()).saved.find(s => s._id === before._id);
  check('10 an ingredient amount is changed by tapping its row', after.name === 'Morning bowl, bigger' && /^7 /.test(after.text) && after.text.split('\n').length === before.text.split('\n').length && after.yield === undefined, JSON.stringify(after));
});

await step('12+13 food lookup and creation', async () => {
  await fresh(); await p.goto(B + '/foods'); await w(700);
  const before = (await dump()).foods.length;
  await p.getByLabel('Search foods').fill('quinoa'); await w(400);
  check('12 no local match offers next steps', await has('None of your foods match') && await p.getByRole('button', { name: /Search USDA for/ }).count() === 1);
  await p.getByRole('button', { name: /Search USDA for/ }).click(); await w(900);
  check('12 the words carry over to USDA', (await p.getByLabel('Food to look up').inputValue()) === 'quinoa');
  check('12 searching imports nothing', (await dump()).foods.length === before);
  await p.getByRole('dialog').locator('ul button').first().click(); await w(800);
  check('12 preview shown before import', await has('Check before importing') && await has('kcal / 100 g') && (await dump()).foods.length === before);
  await p.getByRole('button', { name: 'Import this food' }).click(); await w(900);
  check('12 import happens only on the explicit button', (await dump()).foods.length === before + 1);
  await p.keyboard.press('Escape'); await w(300);
  await p.getByLabel('Search foods').fill('failword'); await p.getByRole('button', { name: /Search USDA for/ }).click(); await w(900);
  check('12 a lookup failure is explained with a retry', await has('USDA lookup limit reached') && await p.getByRole('button', { name: 'Try again' }).count() === 1);
  await p.keyboard.press('Escape'); await w(300);
  await p.getByRole('button', { name: 'Add food' }).click(); await w(500);
  check('13 the search words prefill the name', (await p.getByLabel('Name', { exact: true }).inputValue()) === 'failword');
  await p.getByLabel('Name', { exact: true }).fill('Oat pouch');
  await p.getByLabel('Calories', { exact: true }).fill('70'); await p.getByLabel('Unit').selectOption('pouch'); await w(200);
  check('13 no weight on the label: calories are kept per pouch, nothing invented', await has('= 70 kcal per pouch') && await has('will ask you for the weight rather than guess'));
  await p.getByLabel(/Weighs \(g\)/).fill('113'); await w(300);
  check('13 conversion is shown live', await has('= 61.9 kcal per 100 g, and 1 pouch = 113 g'));
  await p.getByRole('dialog').getByRole('button', { name: 'Add food', exact: true }).click(); await w(800);
  const f = (await dump()).foods.find(x => x.name === 'Oat pouch');
  check('13 stored at full precision with its label', f && Math.abs(f.kcalPer100g - 7000 / 113) < 1e-9 && f.gramsPer.pouch === 113 && f.label?.kcal === 70 && f.allergensReviewed === false, JSON.stringify(f));
});

await step('13b calories per pouch with no weight', async () => {
  await fresh(); await p.goto(B + '/foods'); await w(600);
  await p.getByRole('button', { name: 'Add food' }).click(); await w(500);
  await p.getByLabel('Name', { exact: true }).fill('Veggie beef bolognese pouch');
  await p.getByLabel('Calories', { exact: true }).fill('120'); await p.getByLabel('Unit').selectOption('pouch'); await p.getByLabel(/Holds \(ml\)/).fill('128'); await w(300);
  check('13b label line reads back as printed', await has('= 120 kcal per pouch, 128 ml each'));
  await p.getByRole('dialog').getByRole('button', { name: 'Add food', exact: true }).click(); await w(800);
  const f = (await dump()).foods.find(x => x.name === 'Veggie beef bolognese pouch');
  check('13b stored per pouch with no weight basis', f && f.noWeightBasis === true && f.perUnit.kcal === 120 && f.perUnit.ml === 128 && f.perUnit.unit === 'pouch' && !f.gramsPer.pouch, JSON.stringify(f));
  check('13b list shows kcal per pouch, not 0 per 100 g', await has('120 kcal / pouch') && !/Veggie beef bolognese pouch 0 kcal/.test(await body()));
  await p.goto(B + '/log/meal?who=baby'); await w(500);
  await fillMeal('1 pouch veggie beef bolognese'); await w(700);
  await p.getByRole('radiogroup', { name: /bowl|eaten/i }).getByRole('radio', { name: 'Half' }).click(); await w(300);
  check('13b half a pouch = 60 kcal', /60 kcal/.test(await p.locator('button.btn-primary').last().innerText()), await p.locator('button.btn-primary').last().innerText());
  await p.getByText('How calculated').click(); await w(200);
  check('13b explained from the label', await has('120 kcal per pouch (from the label)'));
  await fillMeal('4 tbsp veggie beef bolognese'); await w(700);
  check('13b 4 tbsp is a share of the 128 ml pouch = 28 kcal at half', /28 kcal/.test(await p.locator('button.btn-primary').last().innerText()), await p.locator('button.btn-primary').last().innerText());
  await fillMeal('50 g veggie beef bolognese'); await w(700);
  check('13b grams are unknown and ask for the pouch weight', await has('Tap to set how much 1 pouch weighs') && (await p.locator('button.btn-primary').last().innerText()) === 'Save with unknown calories', (await body()).slice(200, 600));
});

await step('13c a scan fills in the pouch values', async () => {
  await fresh(); await p.goto(B + '/foods'); await w(600);
  await p.getByRole('button', { name: 'Scan a package' }).click(); await w(400);
  await p.getByLabel('Or type the digits').fill('628619300030'); await p.getByRole('button', { name: 'Look up', exact: true }).click(); await w(900);
  check('13c nothing is saved by a scan', !(await dump()).foods.some(f => /Bolognese/.test(f.name)));
  check('13c says where the values came from', await has('Filled in from Open Food Facts') && await has('check the name, calories and allergens against your package'));
  check('13c opens on From the label', await p.getByRole('radio', { name: 'From the label' }).getAttribute('aria-checked') === 'true');
  const v = [await p.getByLabel('Calories', { exact: true }).inputValue(), await p.getByLabel('Amount', { exact: true }).inputValue(), await p.getByLabel('Unit').inputValue(), await p.getByLabel(/Holds \(ml\)/).inputValue(), await p.getByLabel(/Weighs \(g\)/).inputValue()];
  check('13c 120 kcal per 1 pouch, 128 ml, no weight invented', v.join('|') === '120|1|pouch|128|', v.join('|'));
  check('13c allergens from the scan are a guess until ticked', await p.getByRole('checkbox', { name: /Wheat/ }).getAttribute('aria-checked') === 'true' && !(await p.getByLabel('I checked these against the ingredients list').isChecked()));
  await p.getByRole('dialog').getByRole('button', { name: 'Add food', exact: true }).click(); await w(800);
  const f = (await dump()).foods.find(x => /Bolognese/.test(x.name));
  check('13c saved per pouch with its barcode', f && f.perUnit.kcal === 120 && f.perUnit.ml === 128 && f.noWeightBasis === true && f.barcode === '0628619300030' && f.source === 'barcode', JSON.stringify(f));
});

await step('13d a label photo is read as soon as it is taken', async () => {
  await fresh(); await api('POST', '/_seed', {}); await p.goto(B + '/foods'); await w(600);
  await p.getByRole('button', { name: 'Scan a package' }).click(); await w(500);
  check('13d one button, no separate read step', await p.getByRole('button', { name: 'Take a photo of the label' }).count() === 1 && await p.getByRole('button', { name: 'Read label' }).count() === 0 && await p.getByRole('button', { name: 'Add photo' }).count() === 0);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await api('POST', '/_fail', { count: 1 });
  await p.locator('input[data-label-input=one]').setInputFiles({ name: 'label.png', mimeType: 'image/png', buffer: png }); await w(1200);
  check('13d a failed read is explained and can be retried', await p.getByRole('button', { name: 'Try the same photo again' }).count() === 1 && await p.getByRole('button', { name: 'Take another photo' }).count() === 1, (await body()).slice(-500));
  await p.getByRole('button', { name: 'Try the same photo again' }).click(); await w(1200);
  check('13d the result opens in the food form without another tap', await has('Filled in from your label photos') && await p.getByLabel('Name', { exact: true }).inputValue() === 'Baby Gourmet Veggie Beef Bolognese & Pasta', (await body()).slice(0, 500));
  const v = [await p.getByLabel('Calories', { exact: true }).inputValue(), await p.getByLabel('Amount', { exact: true }).inputValue(), await p.getByLabel('Unit').inputValue(), await p.getByLabel(/Holds \(ml\)/).inputValue(), await p.getByLabel(/Weighs \(g\)/).inputValue()];
  check('13d 120 kcal per 1 pouch, 128 ml, ml not used as grams', v.join('|') === '120|1|pouch|128|', v.join('|'));
  check('13d nothing is saved by reading a photo', !(await dump()).foods.some(f => /Bolognese/.test(f.name)));
});

await step('13e a label photo without the product name asks for it', async () => {
  await fresh(); await api('POST', '/_seed', {}); await api('POST', '/_label', { noName: true }); await p.goto(B + '/foods'); await w(600);
  await p.getByRole('button', { name: 'Scan a package' }).click(); await w(500);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await p.locator('input[data-label-input=one]').setInputFiles({ name: 'label.png', mimeType: 'image/png', buffer: png }); await w(1200);
  const nameBox = p.getByRole('dialog').locator('input.input').first();
  check('13e the name is left empty, not invented', await nameBox.inputValue() === '' && !(await has('Scanned product')), await nameBox.inputValue());
  check('13e the form says the name was not in the photo', await has('The product name was not in the photo'));
  check('13e the calories are still filled in', await p.getByLabel('Calories', { exact: true }).inputValue() === '120');
  await p.getByRole('dialog').getByRole('button', { name: 'Add food', exact: true }).click(); await w(500);
  check('13e it cannot be saved without a name', await has('Give the food a name.') && (await dump()).foods.every(f => f.name));
  await nameBox.fill('Beef bolognese pouch'); await w(200);
  check('13e the hint goes once a name is typed', !(await has('The product name was not in the photo')));
  await p.getByRole('dialog').getByRole('button', { name: 'Add food', exact: true }).click(); await w(800);
  const f = (await dump()).foods.find(x => x.name === 'Beef bolognese pouch');
  check('13e saved under the typed name, per pouch', f && f.perUnit?.kcal === 120 && f.perUnit?.ml === 128, JSON.stringify(f));
  await api('POST', '/_label', { noName: false });
});

await step('13f several label photos, and feedback while waiting', async () => {
  await fresh(); await api('POST', '/_seed', {}); await p.goto(B + '/foods'); await w(600);
  await p.getByRole('button', { name: 'Scan a package' }).click(); await w(500);
  const png = { name: 'label.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64') };
  await p.getByRole('button', { name: 'Use several photos' }).click(); await w(300);
  check('13f nothing can be read before a photo is added', await p.getByRole('button', { name: 'Read the photo' }).isDisabled());
  const several = p.locator('input[data-label-input=several]');
  await several.setInputFiles(png); await w(500);
  await several.setInputFiles([png, png]); await w(500);
  check('13f photos are collected, not read yet', await p.getByAltText(/Label photo \d/).count() === 3 && await p.getByRole('button', { name: 'Read 3 photos' }).count() === 1 && await p.getByRole('dialog', { name: 'Add a food' }).count() === 0);
  await p.getByRole('button', { name: 'Remove photo 3' }).click(); await w(300);
  check('13f a photo can be removed', await p.getByAltText(/Label photo \d/).count() === 2 && await p.getByRole('button', { name: 'Read 2 photos' }).count() === 1);
  await several.setInputFiles([png, png, png]); await w(500);
  check('13f at most four photos', await p.getByAltText(/Label photo \d/).count() === 4 && await p.getByRole('button', { name: 'Add another' }).isDisabled() && await has('most photos that can be read at once'));
  await api('POST', '/_delay', { ms: 3500 });
  await p.getByRole('button', { name: 'Read 4 photos' }).click(); await w(1500);
  const t = await body();
  check('13f waiting shows what is happening and a running time', /Reading 4 photos… \d+ s/.test(t) && t.includes('This usually takes 5 to 20 seconds') && await p.getByRole('button', { name: 'Cancel', exact: true }).count() >= 1, t.slice(-600));
  await p.getByRole('button', { name: 'Cancel', exact: true }).last().click(); await w(600);
  check('13f cancel stops the wait and keeps the photos', await has('Stopped. Nothing was read or saved.') && await p.getByAltText(/Label photo \d/).count() === 4 && await p.getByRole('button', { name: 'Read 4 photos' }).count() === 1);
  await api('POST', '/_delay', { ms: 0 }); await w(3600);
  check('13f a cancelled read does not open the form later', await p.getByLabel('Calories', { exact: true }).count() === 0);
  await p.getByRole('button', { name: 'Read 4 photos' }).click(); await w(1500);
  check('13f all four photos were sent and the form opens', (await dump()).labelImages === 4 && await has('Filled in from your label photos') && await p.getByLabel('Calories', { exact: true }).inputValue() === '120');
});

await step('13g a formula tin: powder and mixed figures are never swapped', async () => {
  await fresh(); await api('POST', '/_seed', {}); await api('POST', '/_label', { tin: true }); await p.goto(B + '/foods'); await w(600);
  await p.getByRole('button', { name: 'Scan a package' }).click(); await w(500);
  const png = { name: 'label.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64') };
  await p.locator('input[data-label-input=one]').setInputFiles(png); await w(1200);
  const d = p.getByRole('dialog');
  const typeSel = d.locator('select').first();
  check('13g opens as dry powder with the per 100 g figure', await typeSel.inputValue() === 'formula_powder' && await p.getByLabel('Calories per 100 g').inputValue() === '504', await typeSel.inputValue());
  check('13g says the tin has two figures', await has('one figure for powder and another for mixed formula'));
  await typeSel.selectOption('formula_prepared'); await w(300);
  const v = [await p.getByLabel('Calories', { exact: true }).inputValue(), await p.getByLabel('Amount', { exact: true }).inputValue(), await p.getByLabel('Unit').inputValue()];
  check('13g choosing prepared switches to 68 kcal per 100 ml, never 504', v.join('|') === '68|100|ml' && await has('= 68 kcal per 100 ml'), v.join('|'));
  await typeSel.selectOption('formula_powder'); await w(300);
  check('13g and back to 504 per 100 g for powder', await p.getByLabel('Calories per 100 g').inputValue() === '504');
  await d.getByRole('button', { name: 'Add food', exact: true }).click(); await w(900);
  let foods = (await dump()).foods;
  const pw = foods.find(f => f.name === 'Modilac Rice Infant Formula');
  check('13g powder saved at 504 kcal per 100 g', pw && pw.kcalPer100g === 504 && pw.prep === 'powder' && pw.category === 'formula', JSON.stringify(pw));
  check('13g the mixed version is offered next, not saved by itself', await has('is saved as dry powder') && !foods.some(f => /Modilac.*mixed$/.test(f.name)) && await d.locator('input.input').first().inputValue() === 'Modilac Rice Infant Formula, mixed');
  check('13g offered at 68 kcal per 100 ml', await d.locator('select').first().inputValue() === 'formula_prepared' && await p.getByLabel('Calories', { exact: true }).inputValue() === '68');
  await d.getByRole('button', { name: 'Add food', exact: true }).click(); await w(900);
  foods = (await dump()).foods;
  const mx = foods.find(f => f.name === 'Modilac Rice Infant Formula, mixed');
  check('13g mixed saved at 68 kcal per 100 ml', mx && Math.abs(mx.kcalPer100g - 68) < 1e-9 && mx.prep === 'prepared' && mx.density === 1, JSON.stringify(mx));
  check('13g no third form is offered', await p.getByRole('dialog', { name: 'Add a food' }).count() === 0);
  await api('POST', '/_label', {});
});

await step('01b spoons of formula can be set to mean mixed formula', async () => {
  await fresh(); await p.goto(B + '/log/meal'); await w(700);
  const note = '1 tbsp rice cereal\n4 tbsp formula\n1 tbsp almond butter\n1 tbsp water\n1 tbsp banana puree';
  await fillMeal(note); await w(800);
  check('01b by default the formula line asks, and points to the setting', await p.getByRole('button', { name: 'Prepared (liquid)' }).count() === 1 && await has('you can set that once in Settings'));
  await p.goto(B + '/settings'); await w(700);
  const sw = p.getByRole('switch', { name: 'Spoons of formula are already mixed' });
  check('01b the setting is off until chosen', !(await sw.isChecked()));
  await sw.check(); await w(200);
  check('01b the setting says how to still log powder', await has('Write "formula powder", or use scoops'));
  await p.getByRole('button', { name: /^Save/ }).last().click(); await w(900);
  check('01b saved on the server', (await api('GET', '/settings')).formulaSpoons === 'prepared');
  await p.goto(B + '/log/meal'); await w(700);
  await fillMeal(note); await w(900);
  const t = await body();
  check('01b the line is read as prepared without asking, and tagged', await p.getByRole('button', { name: 'Prepared (liquid)' }).count() === 0 && t.includes('Formula, mixed') && /Prepared/.test(t), t.slice(0, 700));
  check('01b 4 tbsp of mixed formula is about 40 kcal, not powder', /40 kcal/.test(t) && !/3\d\d kcal\n/.test(t.split('Formula, mixed')[1]?.slice(0, 60) ?? ''), t.split('Formula, mixed')[1]?.slice(0, 120));
  await fillMeal('1 tbsp formula powder'); await w(800);
  check('01b "formula powder" is still powder', await has('Dry powder') && await has('Formula powder'));
  await fillMeal('10 g formula'); await w(800);
  check('01b grams of formula still ask', await p.getByRole('button', { name: 'Prepared (liquid)' }).count() === 1);
  await api('PUT', '/settings', { formulaSpoons: 'ask' });
});

await step('13h a pouch can be logged in tablespoons, and an amount changed from its row', async () => {
  await fresh();
  await api('POST', '/foods', { name: 'Baby Gourmet Just Banana', aliases: [], kcalPer100g: 0, gramsPer: {}, allergens: [], perUnit: { unit: 'serving', kcal: 110, ml: 128 }, noWeightBasis: true, label: { kcal: 110, qty: 1, unit: 'serving', ml: 128 } });
  await p.goto(B + '/log/meal'); await w(700);
  check('13h adding by search is the main action and the list box is tucked away', await p.getByRole('button', { name: 'Add ingredients', exact: true }).count() === 1 && !(await p.locator('#meal-text').isVisible()) && await p.getByRole('button', { name: 'Paste or type a list' }).getAttribute('aria-expanded') === 'false');
  check('13h with nothing added the footer asks for ingredients, not Log meal 0 kcal', await p.getByRole('button', { name: 'Add ingredients to continue' }).count() === 1 && !(await has('Log meal')));
  await p.getByRole('button', { name: 'Add ingredients', exact: true }).click(); await w(400);
  await p.getByPlaceholder('Search your foods').last().fill('just banana'); await w(400);
  const d = p.getByRole('dialog');
  await d.getByRole('button', { name: 'Add Baby Gourmet Just Banana' }).click(); await w(400);
  await d.getByRole('button', { name: /of Baby Gourmet Just Banana\. Change/ }).click(); await w(300);
  check('13h spoons are offered first for a pouch with a volume', await d.getByLabel('Unit').inputValue() === 'tbsp', await d.getByLabel('Unit').inputValue());
  await d.getByLabel('Unit').selectOption('serving'); await w(200);
  await d.getByRole('button', { name: 'Add 1 ingredient', exact: true }).click(); await w(700);
  let t = await body();
  check('13h a whole serving is 110 kcal and the row names its unit', /110 kcal/.test(t) && /1 serving/.test(t.split('Baby Gourmet Just Banana').pop().slice(0, 40)), t.split('Baby Gourmet Just Banana').pop().slice(0, 60));
  await p.getByRole('button', { name: /Baby Gourmet Just Banana/ }).first().click(); await w(500);
  const s = p.getByRole('dialog');
  check('13h the row opens with its amount', await s.getByLabel('Amount', { exact: true }).inputValue() === '1' && await s.getByLabel('Unit').inputValue() === 'serving');
  await s.getByLabel('Amount', { exact: true }).fill('2'); await s.getByLabel('Unit').selectOption('tbsp'); await w(300);
  check('13h 2 tbsp of a 128 ml pouch is previewed as 25 kcal', await has('25 kcal for this amount'), (await s.innerText()).slice(0, 300));
  await s.getByRole('button', { name: 'Update', exact: true }).click(); await w(700);
  t = await body();
  check('13h the line now reads 2 tbsp and is still the same food', (await p.locator('#meal-text').inputValue()) === '2 tbsp Baby Gourmet Just Banana' && /2 tbsp/.test(t) && /25 kcal/.test(t) && !t.includes('Not in your foods'), await p.locator('#meal-text').inputValue());
  await p.getByRole('button', { name: 'Add more ingredients' }).click(); await w(400);
  const d2 = p.getByRole('dialog');
  await p.getByPlaceholder('Search your foods').last().fill('banana puree'); await w(400);
  await d2.getByRole('button', { name: 'Add Banana puree', exact: true }).click(); await w(300);
  await p.getByPlaceholder('Search your foods').last().fill('rice cereal'); await w(400);
  await d2.getByRole('button', { name: /^Add Rice cereal/ }).first().click(); await w(300);
  await d2.getByRole('button', { name: /^More Rice cereal/ }).click(); await d2.getByRole('button', { name: /^More Rice cereal/ }).click(); await w(300);
  check('13h two foods are picked in one sheet, with + raising the amount by half a spoon', await d2.getByRole('button', { name: 'Add 2 ingredients', exact: true }).count() === 1 && await d2.getByRole('button', { name: /^2 tbsp of Rice cereal/ }).count() === 1 && await has('2 ingredients selected'));
  check('13h the meal behind the sheet is untouched until Add', (await p.locator('#meal-text').inputValue()).split('\n').length === 1);
  await d2.getByRole('button', { name: /^Less Rice cereal/ }).click(); await d2.getByRole('button', { name: /^Less Rice cereal/ }).click(); await d2.getByRole('button', { name: /^Less Rice cereal/ }).click(); await d2.getByRole('button', { name: /^Less Rice cereal/ }).click(); await w(300);
  check('13h − down to nothing takes the food back out', await d2.getByRole('button', { name: 'Add 1 ingredient', exact: true }).count() === 1);
  await d2.getByRole('button', { name: 'Add 1 ingredient', exact: true }).click(); await w(700);
  await w(600);
  check('13h the new ingredient row is in view after adding', await p.locator('#meal-rows > *').last().evaluate((el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight; }));
  check('13h a second ingredient joins the bowl', (await p.locator('#meal-text').inputValue()).split('\n').length === 2 && await has('How much did baby eat?') && await has('Whole bowl:'));
  await p.getByRole('button', { name: /Baby Gourmet Just Banana/ }).first().click(); await w(500);
  await p.getByRole('dialog').getByRole('button', { name: 'Remove from this meal' }).click(); await w(600);
  check('13h an ingredient can be removed from its row', (await p.locator('#meal-text').inputValue()) === '1 tbsp Banana puree' && !(await has('Baby Gourmet Just Banana')), await p.locator('#meal-text').inputValue());
  await p.getByRole('button', { name: 'Paste or type a list' }).click(); await w(300);
  check('13h the list box opens with the same ingredients, for pasting', await p.locator('#meal-text').isVisible() && await p.getByRole('button', { name: 'Hide the list box' }).count() === 1);
});

await step('24c spoons can be picked for a food with only a weight', async () => {
  await fresh(); await api('POST', '/foods', { name: 'Ground beef, cooked', aliases: [], source: 'custom', kcalPer100g: 250, gramsPer: {}, allergens: [] });
  await p.goto(B + '/log/meal?who=baby'); await w(500);
  await fillMeal('30 g ground beef'); await w(800);
  await p.getByRole('button', { name: /Ground beef, cooked/ }).first().click(); await w(500);
  const s = p.locator('[data-sheet-panel]');
  const opts = await s.getByLabel('Unit').locator('option').allTextContents();
  check('24c tbsp and tsp are offered first', opts[0] === 'tbsp' && opts[1] === 'tsp', opts.join(','));
  await s.getByLabel('Amount', { exact: true }).fill('2'); await s.getByLabel('Unit').selectOption('tbsp'); await w(300);
  check('24c it says the spoon weight is asked once', await has('then enter once how much 1 tbsp of this food weighs'));
  await s.getByRole('button', { name: 'Update', exact: true }).click(); await w(700);
  check('24c the weight of one tbsp is asked', await has('How much does 1 tbsp of ground beef, cooked weigh?'));
  await p.locator('#unit-weight').fill('10'); await p.locator('[data-sheet-panel]').getByRole('button', { name: 'Save', exact: true }).click(); await w(900);
  check('24c 2 tbsp at 10 g each is 50 kcal', await has('50 kcal'), (await body()).slice(0, 600));
});

await step('24e adding a food with only a weight starts on tbsp and asks the spoon weight there', async () => {
  await fresh(); await api('POST', '/foods', { name: 'Ground beef, cooked', aliases: [], source: 'custom', kcalPer100g: 250, gramsPer: {}, allergens: [] });
  await p.goto(B + '/log/meal?who=baby'); await w(500);
  await p.getByRole('button', { name: 'Add ingredients', exact: true }).click(); await w(400);
  await p.getByPlaceholder('Search your foods').last().fill('ground beef'); await w(400);
  const d = p.getByRole('dialog');
  await d.getByRole('button', { name: 'Add Ground beef, cooked' }).click(); await w(400);
  check('24e the unit starts on tbsp', await d.getByLabel('Unit').inputValue() === 'tbsp', await d.getByLabel('Unit').inputValue());
  check('24e the weight of one tbsp is asked, and adding waits for it', await has('How much does 1 tbsp of ground beef, cooked weigh?') && await d.getByRole('button', { name: 'Add 1 ingredient', exact: true }).isDisabled());
  await d.getByLabel('Amount', { exact: true }).fill('2'); await p.locator('[data-spoon-weight]').fill('10'); await w(300);
  check('24e 2 tbsp at 10 g each is 50 kcal', await has('50 kcal for this amount'));
  await d.getByRole('button', { name: 'Add 1 ingredient', exact: true }).click(); await w(900);
  const f = (await api('GET', '/foods')).find((x) => x.name === 'Ground beef, cooked');
  check('24e the spoon weight is remembered on the food', f?.gramsPer?.tbsp === 10, JSON.stringify(f?.gramsPer));
  check('24e the row shows 2 tbsp and 50 kcal', /2 tbsp/.test(await body()) && await has('50 kcal'));
});

await step('24d Today: no quick log row, timeline rows open on tap', async () => {
  await seed(); await p.goto(B + '/'); await w(1000);
  check('24d the Quick log row is gone', !(await has('Quick log')) && await p.getByRole('region', { name: 'Quick log' }).count() === 0);
  const rows = p.locator('[data-row-toggle]');
  const n = await rows.count();
  check('24d the day has rows, all closed', n > 0 && await p.locator('[data-row-toggle][aria-expanded="true"]').count() === 0, String(n));
  const hs = await rows.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
  check('24d a closed row stays short, two lines of text at most', Math.max(...hs) <= 84, hs.join(','));
  check('24d edit and delete are tucked inside', await p.getByRole('button', { name: /^Delete / }).count() === 0);
  await rows.first().click(); await w(300);
  check('24d a tapped row shows its details and actions', await rows.first().getAttribute('aria-expanded') === 'true' && await p.getByRole('button', { name: /^Edit / }).count() === 1 && await p.getByRole('button', { name: /^Delete / }).count() === 1);
  await rows.first().click(); await w(300);
  check('24d tapping again closes it', await p.getByRole('button', { name: /^Delete / }).count() === 0);
});

await step('24f Today: weight under the age, one filter control, repeat opens a draft', async () => {
  await seed(); await p.goto(B + '/'); await w(1000);
  check('24f the weight sits under the age and opens Growth, with no separate card', await p.getByRole('link', { name: /^Latest weight: .* kilograms, measured/ }).count() === 1 && !(await has('View growth history')) && !(await has('Latest weight ·')));
  check('24f the four filter buttons are gone, one filter control remains', await p.getByRole('radio', { name: 'Reactions' }).count() === 0 && await p.getByRole('button', { name: /^Filter timeline/ }).count() === 1);
  const ring = await p.getByRole('img', { name: /calories logged/ }).getAttribute('aria-label');
  const all = await p.locator('[data-row-toggle]').count();
  await p.getByRole('button', { name: /^Filter timeline/ }).click(); await w(400);
  check('24f the filter opens as a dialog with four choices, All checked', await p.getByRole('dialog', { name: 'Filter timeline' }).count() === 1 && await p.getByRole('radio').count() === 4 && await p.getByRole('radio', { name: 'All activity' }).getAttribute('aria-checked') === 'true');
  await p.getByRole('radio', { name: 'Baby feedings' }).click(); await w(500);
  const some = await p.locator('[data-row-toggle]').count();
  check('24f choosing one closes the sheet, narrows the list and shows what is active', await p.getByRole('dialog').count() === 0 && some > 0 && some <= all && await has('Baby · ' + some + ' of ' + all) && await p.getByRole('button', { name: 'Filter timeline. Showing Baby feedings' }).count() === 1, `${some} of ${all}`);
  check('24f the totals do not change with the filter', await p.getByRole('img', { name: /calories logged/ }).getAttribute('aria-label') === ring);
  await p.getByRole('button', { name: 'Show all', exact: true }).click(); await w(300);
  check('24f Show all puts every record back', await p.locator('[data-row-toggle]').count() === all);
  await p.goto(B + '/?'); await w(300);
  const before = (await dump()).entries.length;
  const bowl = p.locator('[data-row-toggle]').filter({ hasText: 'Breakfast bowl' }).first();
  await bowl.click(); await w(300);
  check('24f an open meal shows each ingredient with its amount and calories, what was eaten and the allergens', await has('Consumed') && await has('Calories counted') && await has('Recorded allergens') && await p.getByRole('button', { name: /^Repeat Breakfast bowl/ }).count() === 1 && await p.getByRole('button', { name: /^Save Breakfast bowl/ }).count() === 1);
  await p.getByRole('button', { name: /^Repeat Breakfast bowl/ }).click(); await w(1200);
  check('24f Repeat opens a draft with the same ingredients and logs nothing', /repeat=/.test(p.url()) && await has('Nothing is logged until you press Log') && await p.locator('#meal-rows > *').count() >= 2 && (await dump()).entries.length === before, p.url());
  await p.goBack(); await w(600);
  check('24f leaving the draft still logs nothing', (await dump()).entries.length === before);
  await p.goto(B + '/?date=' + day(40)); await w(400);
});

await step('24g a food named with the word formula keeps only its own allergen tags', async () => {
  await fresh(); await api('PUT', '/settings', { formulaSpoons: 'prepared' }); await api('POST', '/foods', { name: 'Formula - Rice Test', aliases: [], source: 'custom', kcalPer100g: 68, density: 1, gramsPer: {}, allergens: ['soy', 'corn'], category: 'formula', prep: 'prepared' });
  await p.goto(B + '/log/meal?who=baby'); await w(500);
  await fillMeal('4 tbsp Formula - Rice Test'); await w(800);
  const row = await p.locator('#meal-rows').innerText();
  check('24g soy and corn are shown, dairy is not guessed from the name', /Soy/.test(row) && /Corn/.test(row) && !/Dairy/.test(row), row.replace(/\n/g, ' | '));
  await p.locator('button.btn-primary').last().click(); await w(900);
  const e = (await dump()).entries[0];
  check('24g the logged meal stores soy and corn only', JSON.stringify([...(e?.allergens ?? [])].sort()) === '["corn","soy"]', JSON.stringify(e?.allergens));
});

await step('25 mixed bowl: ingredients, then how much baby ate', async () => {
  await fresh(); await p.goto(B + '/'); await w(600);
  await p.getByRole('navigation').getByRole('button', { name: /Log/ }).click(); await w(400);
  const names = (await p.getByRole('dialog').getByRole('button').allInnerTexts()).map(t => t.trim());
  check('25 the menu offers six tiles, with weight on its own row', ['Bottle', 'Nursing', 'Solid meal', 'Saved meal', 'Mom meal', 'Reaction'].every(n => names.includes(n)) && !names.includes('Mixed bowl') && !names.includes('Weight') && !names.includes('Formula') && names.includes('Log weight or length'), names.join(' | '));
  await p.getByRole('dialog').getByRole('button', { name: 'Solid meal' }).click(); await w(700);
  check('25 opens the solid meal screen with no main menu behind the save bar', await p.getByRole('heading', { name: 'Solid meal' }).count() === 1 && !(await p.getByRole('navigation', { name: 'Main' }).isVisible()));
  await fillMeal('1 tbsp rice cereal\n4 tbsp prepared formula\n1 tbsp almond butter\n1 tbsp water\n1 tbsp banana puree'); await w(900);
  check('25 asks how much baby ate, in plain words', await has('How much did baby eat?') && !(await has('Mixed into one bowl')) && await p.getByRole('radio', { name: 'By fraction' }).count() === 1);
  await p.getByRole('radio', { name: 'By amount' }).click(); await w(300);
  check('25 the prepared amount starts from the ingredients added up', await p.getByLabel('Prepared amount', { exact: true }).inputValue() === '8' && await has('filled in from the ingredients added up (8 tbsp)'));
  await p.getByLabel('Consumed amount', { exact: true }).fill('4'); await w(500);
  const whole = Number(/Whole bowl: (\d+) kcal/.exec(await body())?.[1]);
  const btn = await p.locator('button.btn-primary').last().innerText();
  check('25 4 of 8 tbsp is half the bowl', await has('4 of 8 tbsp eaten · 50% of the prepared amount') && await has('4 tbsp not eaten') && Math.abs(Number(/(\d+) kcal/.exec(btn)?.[1]) - whole / 2) <= 1, btn + ' / whole ' + whole);
  await p.getByLabel('Prepared amount', { exact: true }).fill('10'); await w(400);
  check('25 a different finished bowl size can be typed, and put back', await has('40% of the prepared amount') && await p.getByRole('button', { name: 'Use 8 tbsp from the ingredients' }).count() === 1);
  await p.getByLabel('Prepared amount', { exact: true }).fill('4'); await w(400);
  check('25 a total smaller than the ingredients is questioned', await has('everything that was made, not only the part you served him'));
  await p.getByRole('button', { name: 'Use 8 tbsp from the ingredients' }).click(); await w(400);
  check('25 back to the ingredients total', await p.getByLabel('Prepared amount', { exact: true }).inputValue() === '8' && await has('50% of the prepared amount'));
  await p.getByLabel('Prepared amount', { exact: true }).fill('4'); await p.getByRole('group', { name: 'Quick consumed amounts' }).getByRole('button', { name: '1.5', exact: true }).click(); await w(400);
  const whole2 = Number(/Whole bowl: (\d+)/.exec(await body())?.[1]);
  check('25 1.5 of a measured 4 tbsp is 37.5% of the bowl', await has('37.5% of the prepared amount') && await has('2.5 tbsp not eaten') && Math.abs(Number(/(\d+) kcal/.exec(await p.locator('button.btn-primary').last().innerText())?.[1]) - whole2 * 0.375) <= 1);
  await p.getByRole('button', { name: 'Use 8 tbsp from the ingredients' }).click(); await p.getByLabel('Consumed amount', { exact: true }).fill('4'); await w(400);
  await p.locator('button.btn-primary').last().click(); await w(900);
  const e = (await dump()).entries[0];
  check('25 saved as 4 of 8 tbsp', e && e.groups[0].prepared.qty === 8 && e.groups[0].eaten.qty === 4 && Math.abs(e.fractionEaten - 0.5) < 1e-9, JSON.stringify(e?.groups));
});

await step('26 bottle is one choice, breast milk or formula inside', async () => {
  await fresh(); await p.goto(B + '/'); await w(600);
  await p.getByRole('navigation').getByRole('button', { name: /Log/ }).click(); await w(400);
  await p.getByRole('dialog').getByRole('button', { name: 'Bottle', exact: true }).click(); await w(700);
  const tabs = (await p.getByRole('radiogroup', { name: 'What is in the bottle' }).getByRole('radio').allInnerTexts()).join('|');
  check('26 the bottle screen chooses breast milk or formula', await p.getByRole('heading', { name: 'Log a bottle' }).count() === 1 && tabs === 'Breast milk|Formula', tabs);
  await p.goto(B + '/'); await w(500);
  await p.getByRole('navigation').getByRole('button', { name: /Log/ }).click(); await w(400);
  await p.getByRole('dialog').getByRole('button', { name: 'Nursing', exact: true }).click(); await w(700);
  check('26 nursing is its own screen', await p.getByRole('heading', { name: 'Log nursing' }).count() === 1 && await p.getByRole('radiogroup', { name: 'What is in the bottle' }).count() === 0);
});

await step('27 panels stay above the on-screen keyboard', async () => {
  // A headless browser has no on-screen keyboard. This shrinks the visible area the way an iPhone keyboard does
  // (the app reads it from the visual viewport) and checks that panels fit inside what is left.
  await fresh(); await p.setViewportSize({ width: 390, height: 844 }); await p.goto(B + '/log/meal'); await w(700);
  const kb = async (on) => p.evaluate((on) => { const r = document.documentElement; r.style.setProperty('--vvh', on ? '420px' : `${innerHeight}px`); r.style.setProperty('--vvt', '0px'); r.toggleAttribute('data-keyboard', on); }, on);
  const fits = async (loc) => { const b = await loc.boundingBox(); return !!b && b.y >= 0 && b.y + b.height <= 421; };
  await p.getByRole('button', { name: 'Add ingredients', exact: true }).click(); await w(400);
  const panel = p.locator('[data-sheet-panel]').last();
  const search = p.getByPlaceholder('Search your foods').last();
  check('27 without a keyboard the panel sits at the bottom of the screen', Math.round((await panel.boundingBox()).y + (await panel.boundingBox()).height) === 844);
  await kb(true); await search.fill('bana'); await w(400);
  check('27 with the keyboard up the whole panel is in the visible part', await fits(panel), JSON.stringify(await panel.boundingBox()));
  check('27 the search box and the first result can be seen', await fits(search) && await fits(p.getByRole('dialog').getByRole('button', { name: 'Add Banana puree', exact: true })), JSON.stringify(await search.boundingBox()));
  await p.getByRole('dialog').getByRole('button', { name: 'Add Banana puree', exact: true }).click(); await w(400);
  check('27 the results scroll inside the panel and the add button stays in view', await fits(p.getByRole('dialog').getByRole('button', { name: 'Add 1 ingredient', exact: true })) && await p.locator('[data-builder-list]').evaluate(el => getComputedStyle(el).overflowY === 'auto'));
  await p.getByRole('dialog').getByRole('button', { name: /of Banana puree\. Change/ }).click(); await w(300);
  const ab = await p.getByRole('dialog').getByLabel('Amount', { exact: true }).boundingBox(); const ub = await p.getByRole('dialog').getByLabel('Unit').boundingBox();
  check('27 the amount box and the unit box are the same height', Math.abs(ab.height - ub.height) < 1 && await p.getByRole('dialog').getByLabel('Amount', { exact: true }).getAttribute('inputmode') === 'decimal', `${ab.height} / ${ub.height}`);
  await p.getByRole('dialog').getByRole('button', { name: 'Add 1 ingredient', exact: true }).click(); await w(600);
  await p.getByRole('button', { name: /Banana puree/ }).first().click(); await w(500);
  check('27 the ingredient panel fits and scrolls inside itself', await fits(p.locator('[data-sheet-panel]').last()) && await p.locator('[data-sheet-panel]').last().evaluate(el => el.scrollHeight > el.clientHeight));
  await p.keyboard.press('Escape'); await kb(false); await w(300);
  await p.goto(B + '/foods'); await w(600); await kb(true);
  await p.getByRole('button', { name: /Add food/ }).click(); await w(500);
  const form = p.locator('[data-sheet-panel]').last();
  check('27 the add food form fits above the keyboard', await fits(form) && await fits(p.getByRole('dialog').locator('input.input').first()), JSON.stringify(await form.boundingBox()));
  await p.keyboard.press('Escape'); await kb(false);
});

await step('13i a 502 from a proxy in front of the server', async () => {
  await fresh(); await api('POST', '/_seed', {}); await p.goto(B + '/foods'); await w(600);
  await p.getByRole('button', { name: 'Scan a package' }).click(); await w(500);
  const png = { name: 'label.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64') };
  await api('POST', '/_proxy502', { count: 1 });
  await p.locator('input[data-label-input=one]').setInputFiles(png); await w(2800);
  check('13i one dropped request is sent again without bothering the parent', await has('Filled in from your label photos') && !(await has('502')), (await body()).slice(0, 300));
  await p.keyboard.press('Escape'); await w(300);
  await p.goto(B + '/foods'); await w(600);
  await p.getByRole('button', { name: 'Scan a package' }).click(); await w(500);
  await api('POST', '/_proxy502', { count: 2 });
  await p.locator('input[data-label-input=one]').setInputFiles(png); await w(2800);
  const t = await body();
  check('13i if it drops twice the message is in plain words and the photo is kept', t.includes('The connection to your server dropped before it could answer (502)') && !t.includes('Request failed with status code') && await p.getByRole('button', { name: 'Try the same photo again' }).count() === 1, t.slice(-400));
  await p.getByRole('button', { name: 'Try the same photo again' }).click(); await w(1500);
  check('13i trying again then works', await has('Filled in from your label photos'));
});

await step('14b package screen: by hand, then label photo, then barcode', async () => {
  await fresh(); await api('POST', '/_seed', {}); await p.goto(B + '/foods'); await w(600);
  await p.getByRole('button', { name: 'Scan a package' }).click(); await w(500);
  const d = p.getByRole('dialog');
  const y = async (loc) => (await loc.boundingBox()).y;
  const order = [await y(d.getByRole('button', { name: 'Enter it by hand' })), await y(d.getByRole('button', { name: 'Take a photo of the label' })), await y(d.getByRole('button', { name: 'Scan with the camera' })), await y(d.getByRole('button', { name: 'Take a photo of the barcode' })), await y(d.getByLabel('Or type the digits'))];
  check('14b the three ways are in the order asked for', order.every((v, i) => i === 0 || v > order[i - 1]), order.map(Math.round).join(' < '));
  check('14b every barcode way is still there', await d.getByRole('button', { name: 'Look up', exact: true }).count() === 1);
  await d.getByRole('button', { name: 'Enter it by hand' }).click(); await w(500);
  check('14b by hand opens a blank food form and saves nothing', await p.getByRole('dialog', { name: 'Add a food' }).count() === 1 && await p.getByRole('dialog').locator('input.input').first().inputValue() === '' && (await dump()).foods.every(f => f.name));
});

await step('14 camera unavailable', async () => {
  await p.goto(B + '/foods'); await w(600); await p.getByRole('button', { name: 'Scan a package' }).click(); await w(500);
  check('14 camera does not start by itself', await p.getByRole('button', { name: 'Scan with the camera' }).count() === 1);
  await p.getByRole('button', { name: 'Scan with the camera' }).click(); await w(1500);
  const t = await body();
  check('14 failure is explained with ways forward', /(Camera permission is off|The camera could not start)/.test(t) && await p.getByRole('button', { name: 'Take a photo of the barcode' }).count() === 1 && await p.getByLabel('Or type the digits').count() === 1, t.slice(0, 400));
  await p.getByLabel('Or type the digits').fill('123456789012'); await p.getByRole('button', { name: 'Look up', exact: true }).click(); await w(800);
  check('14 unknown barcode: clear message, nothing saved', await has('No product found for') && await has('Nothing has been saved'));
});

await step('15 mom meal allergen review', async () => {
  await fresh(); await p.goto(B + '/log/meal?who=mom'); await w(500);
  await fillMeal('1 cup tofu\n1 tbsp peanut butter'); await w(800);
  const t = await body();
  check('15 allergens are shown as a guess to review', /guess|review|check/i.test(t) && /Soy/.test(t) && /Peanut/.test(t), t.slice(0, 700));
  check('15 mom meal shows no calorie total', !/Log meal · \d+ kcal/.test(t));
  await p.locator('button.btn-primary').last().click(); await w(800);
  const e = (await dump()).entries[0];
  check('15 saved with allergens and a reviewed flag per item', e?.who === 'mom' && e.allergens.includes('soy') && e.allergens.includes('peanut') && e.items.every(i => 'allergensReviewed' in i || 'allergensInferred' in i), JSON.stringify(e?.items?.map(i => ({ a: i.allergens, r: i.allergensReviewed, inf: i.allergensInferred }))));
});

await step('17+19 insights', async () => {
  await seed(); await p.goto(B + '/insights'); await w(1000); let t = await body();
  check('17 average names its denominator', /Mean of the 6 days with logs, out of 7/.test(t), t.slice(0, 500));
  check('17 missing day is left out, not zero', /1 day has no logs and is left out, not counted as zero/.test(t));
  check('19 chart has a text alternative', await p.locator('svg[role=img][aria-label]').count() >= 1);
  await p.getByText('Show the numbers as a table').click(); await w(300); t = await body();
  check('19 table shows the gap as "Nothing logged"', /Nothing logged/.test(t) && await p.locator('table').count() === 1);
  await p.getByRole('radio', { name: '30 days' }).click(); await w(900);
  check('19 30-day range loads', /out of 30/.test(await body()));
  await p.getByRole('radio', { name: 'Reactions' }).click(); await w(900); t = await body();
  check('19 reaction history lists both reactions', /2 of 2 reactions/.test(t) && /Vomiting/.test(t) && /Hives/.test(t), t.slice(0, 500));
  await p.getByLabel('Symptom').selectOption('vomiting'); await w(300);
  check('19 symptom filter works', /1 of 2 reactions/.test(await body()));
  await p.getByRole('button', { name: 'Foods logged before' }).first().click(); await w(900);
  check('19 exposure history opens from a reaction', /does not establish a cause/i.test(await body()));
});

await step('18 growth lives in Insights', async () => {
  await p.goto(B + '/settings'); await w(700);
  check('18 Settings has no weigh-in form', await p.getByLabel(/Weight/).count() === 0 && await has('Weights and lengths now live under Insights'));
  await p.goto(B + '/insights?tab=growth'); await w(900); let t = await body();
  check('18 latest weight and changes', /6\.9 kg/.test(t) && /\+190 g/.test(t) && /g\/day/.test(t), t.slice(0, 600));
  check('18 no percentiles claimed', /Percentiles and WHO curves are not shown/.test(t));
  await p.getByRole('button', { name: 'Add measurement' }).click(); await w(400);
  await p.getByRole('button', { name: 'Save measurement' }).click(); await w(300);
  check('18 empty measurement refused', await has('Enter a weight, a length, or both.'));
  await p.getByLabel('Weight (kg)').fill('7.02'); await p.getByRole('button', { name: 'Save measurement' }).click(); await w(800);
  check('18 measurement added', (await dump()).growth.length === 4 && await has('7.02 kg'));
  await fresh(); await api('POST', '/growth', { date: day(1), weightKg: 6.9 }); await p.goto(B + '/insights?tab=growth'); await w(800);
  check('18 one weight shows no trend', await has('a single weight says nothing about direction or rate'));
});

await step('22 failed save keeps the form, drafts survive', async () => {
  await fresh(); await p.goto(B + '/log/meal?who=baby'); await w(500);
  await fillMeal('2 tbsp rice cereal\n1 tbsp banana puree'); await w(700);
  await p.reload(); await w(900);
  check('22 unsaved meal is offered back after a reload', /Unsaved meal from/.test(await body()));
  await p.getByRole('button', { name: /Restore|Continue|Resume/ }).click(); await w(500);
  check('22 draft restored', (await p.locator('#meal-text').inputValue()).includes('rice cereal'));
  check('22 a draft is not an entry', (await dump()).entries.length === 0);
  await api('POST', '/_fail', { count: 1 });
  await p.locator('button.btn-primary').last().click(); await w(900);
  check('22 failure is shown and the form is intact', await p.getByRole('alert').count() >= 1 && (await p.locator('#meal-text').inputValue()).includes('rice cereal') && (await dump()).entries.length === 0, (await body()).slice(0, 300));
  await p.locator('button.btn-primary').last().click(); await w(900);
  check('22 retry saves exactly once', (await dump()).entries.length === 1);
  await p.goto(B + '/log/meal?who=baby'); await w(700);
  check('22 draft cleared after saving', !/Unsaved meal from/.test(await body()));
});

await step('22b history is not silently recalculated', async () => {
  const e0 = (await dump()).entries[0]; const rc = (await dump()).foods.find(f => f.name === 'Rice cereal, infant, dry');
  await api('PUT', `/foods/${rc._id}`, { kcalPer100g: 800 });
  check('22b stored entry unchanged after food edit', Math.abs((await dump()).entries[0].totalKcal - e0.totalKcal) < 1e-9);
  await p.goto(B + `/log/meal?id=${e0._id}`); await w(1000); let t = await body();
  check('22b edit screen keeps logged values and says so', /logged|since this meal|today's values/i.test(t), t.slice(0, 600));
  const before = await p.locator('button.btn-primary').last().innerText();
  await p.getByLabel('Notes (optional)').fill('note only'); await p.locator('button.btn-primary').last().click(); await w(800);
  const e1 = (await dump()).entries[0];
  check('22b saving a note keeps the logged calories', Math.abs(e1.totalKcal - e0.totalKcal) < 1e-9 && e1.notes === 'note only', `${e0.totalKcal} -> ${e1.totalKcal} (${before})`);
  await p.goto(B + `/log/meal?id=${e0._id}`); await w(1000);
  await p.getByRole('button', { name: /Use today's values/ }).click(); await w(400);
  await p.locator('button.btn-primary').last().click(); await w(800);
  const e2 = (await dump()).entries[0];
  check('22b recalculation only on request', Math.abs(e2.totalKcal - (60 + 13.35)) < 0.01, e2.totalKcal);
});

await step('23 empty states', async () => {
  await fresh();
  for (const [url, text] of [['/', /Nothing logged/i], ['/insights', /Nothing logged in the last 7 days/], ['/insights?tab=reactions', /No reactions logged/], ['/insights?tab=growth', /No weight recorded yet/], ['/foods?tab=meals', /No saved meals yet/], ['/foods?tab=favorites', /No favourites yet/]]) {
    await p.goto(B + url); await w(700); const t = await body(); check('23 empty state ' + url, text.test(t), t.slice(0, 200));
  }
  await p.goto(B + '/'); await w(600); const t = await body();
  check('17 empty day shows no shortfall and no 0%', !/kcal to target/.test(t) && !/\b0%/.test(t), t.slice(0, 300));
});

await step('24 visit summary', async () => {
  await seed(); await p.goto(B + '/insights/report'); await w(1200); const t = await body();
  check('24 preview before export', /Feeding and growth summary/.test(t) && /Kai/.test(t) && /Day by day/.test(t) && /Reactions \(2\)/.test(t));
  check('24 no diagnosis language', /not a medical assessment/.test(t) && /does not identify a cause/.test(t));
  await p.getByLabel(/Every feed and meal/).check(); await w(1000);
  const [dl] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Download CSV' }).click()]);
  const path = await dl.path(); const fs = await import('node:fs'); const csv = fs.readFileSync(path, 'utf8');
  check('24 CSV has every section', /INTAKE SUMMARY/.test(csv) && /DAY BY DAY/.test(csv) && /REACTIONS/.test(csv) && /GROWTH/.test(csv) && /EVERY FEED AND MEAL/.test(csv), csv.slice(0, 200));
  const gap = csv.split('\r\n').find(l => /nothing logged/.test(l));
  check('24 a day with no logs has blank cells, not zeros', gap && /nothing logged,,,,,,,,,/.test(gap), gap);
  check('24 unknown item has a blank calorie cell', /Vegetable soup,4,tbsp,0\.5,,no/.test(csv), csv.split('\r\n').find(l => /Vegetable soup/.test(l)));
  await p.getByLabel('Reactions', { exact: false }).first().uncheck(); await w(300);
  check('24 sections can be left out', !/Reactions \(2\)/.test(await body()));
  await p.emulateMedia({ media: 'print' }); await w(300);
  check('24 print hides navigation and controls', await p.getByRole('navigation').isHidden() && await p.getByRole('button', { name: 'Download CSV' }).isHidden());
  await p.emulateMedia({ media: 'screen' });
});

await step('28 prepared batch: nothing counted until a portion is logged', async () => {
  await fresh(); await api('PUT', '/settings', { formulaSpoons: 'prepared' });
  await p.goto(B + '/'); await w(600);
  await p.getByRole('navigation').getByRole('button', { name: /Log/ }).click(); await w(400);
  check('28 the quick log sheet links to prepared batches', await p.getByRole('dialog').getByRole('button', { name: 'Prepared batches' }).count() === 1);
  await p.getByRole('dialog').getByRole('button', { name: 'Prepared batches' }).click(); await w(600);
  check('28 an empty batches screen explains itself', await has('No prepared batches yet') && await has('Nothing is counted until you log a portion'));
  await p.goto(B + '/log/meal?who=baby'); await w(500);
  await fillMeal('1 tbsp rice cereal\n4 tbsp prepared formula\n1 tbsp almond butter\n1 tbsp water\n1 tbsp banana puree'); await w(900);
  const whole = Number(/Whole bowl: (\d+) kcal/.exec(await body())?.[1]);
  await p.getByRole('button', { name: 'Save as a prepared batch' }).click(); await w(400);
  await p.getByRole('alertdialog').locator('input').fill('Cereal batch'); await p.getByRole('alertdialog').getByRole('button', { name: 'Save batch' }).click(); await w(900);
  let d = await dump();
  check('28 saving a batch logs no entry and no calories', d.entries.length === 0 && d.batches.length === 1 && d.batches[0].yield.qty === 8 && Math.abs(d.batches[0].wholeKcal - whole) <= 1, JSON.stringify({ e: d.entries.length, b: d.batches.map(b => [b.yield, b.wholeKcal]), whole }));
  check('28 lands on the batches screen with prepared, logged and remaining', new URL(p.url()).pathname === '/batches' && await has('Cereal batch') && /Prepared 8 tbsp/.test(await body()) && /Logged 0 tbsp/.test(await body()) && /Remaining\* 8 tbsp/.test(await body()), (await body()).slice(0, 400));
  check('28 remaining is called bookkeeping, not food safety', await has('It is not a food-safety indicator'));
  await p.getByRole('button', { name: 'Log a portion' }).click(); await w(400);
  await p.getByLabel(/Amount eaten/).fill('9'); await w(300);
  check('28 more than is left cannot be logged', await has('Only 8 tbsp is left in this batch.') && await p.getByRole('button', { name: 'Log this portion' }).isDisabled());
  await p.getByLabel(/Amount eaten/).fill('2'); await w(300);
  const preview = Number(/This portion counts ([\d.]+) kcal/.exec(await body())?.[1]);
  check('28 the calories of the portion are shown before saving', Math.abs(preview - d.batches[0].wholeKcal / 4) < 0.1, String(preview));
  await p.getByRole('button', { name: 'Log this portion' }).click(); await w(900);
  d = await dump();
  const e = d.entries[0];
  check('28 the portion is one ordinary entry with a quarter of the batch', d.entries.length === 1 && e.batchId === d.batches[0]._id && e.label === 'Cereal batch' && Math.abs(e.totalKcal - d.batches[0].wholeKcal / 4) < 0.01 && e.items.length === 5, JSON.stringify({ n: d.entries.length, k: e?.totalKcal, w: d.batches[0].wholeKcal }));
  check('28 the balance moves: 2 logged, 6 remaining', /Logged 2 tbsp/.test(await body()) && /Remaining\* 6 tbsp/.test(await body()) && await has('Portions logged'));
  const r = await fetch(B + '/api/batches/' + d.batches[0]._id + '/portions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ qty: 7, time: new Date().toISOString() }) });
  check('28 the server also refuses more than is left', r.status === 400 && (await dump()).entries.length === 1, String(r.status));
  const again = { qty: 1, time: new Date().toISOString(), clientId: 'batch-portion-test-1' };
  await api('POST', '/batches/' + d.batches[0]._id + '/portions', again); await api('POST', '/batches/' + d.batches[0]._id + '/portions', again);
  check('28 a repeated send is not counted twice', (await dump()).entries.length === 2);
  await p.reload(); await w(700);
  await p.getByRole('button', { name: 'Thrown away' }).click(); await w(400);
  await p.getByLabel(/Amount not eaten/).fill('1'); await p.getByRole('button', { name: 'Record as thrown away' }).click(); await w(800);
  d = await dump();
  check('28 thrown away food lowers the balance and counts no calories', /Remaining\* 4 tbsp/.test(await body()) && await has('1 tbsp recorded as thrown away') && d.entries.length === 2, (await body()).slice(0, 300));
  await p.goto(B + '/'); await w(900);
  const today = await body();
  const sum = d.entries.reduce((a, x) => a + x.totalKcal, 0);
  check('28 Today counts only the portions, each as its own row', (today.match(/Cereal batch/g) ?? []).length >= 2 && today.includes(`${Math.round(sum)}`), today.slice(0, 300) + ' sum ' + sum);
  // Editing a portion cannot take more than the batch has
  const put = await fetch(B + '/api/entries/' + e._id, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ who: 'baby', kind: 'meal', time: e.time, label: e.label, items: e.items.map(i => ({ raw: i.raw, foodId: i.foodId, foodName: i.foodName, qty: i.qty, unit: i.unit, allergens: i.allergens })), groups: [{ kind: 'bowl', fraction: 1 }], acknowledgeUnknown: true }) });
  check('28 an edited portion cannot exceed what the batch has', put.status === 400, String(put.status));
  await p.goto(B + '/batches'); await w(600);
  await p.getByRole('button', { name: 'Remove batch Cereal batch' }).click(); await w(300);
  check('28 removing a batch says the logged portions stay', await has('already logged from it stay in the timeline'));
  await p.getByRole('alertdialog').getByRole('button', { name: 'Remove batch' }).click(); await w(700);
  d = await dump();
  check('28 the batch is gone and its portions are kept', d.batches.length === 0 && d.entries.length === 2);
});

await step('29 insights daily feeding summary', async () => {
  await seed(); await p.goto(B + '/insights'); await w(1000);
  const card = p.getByRole('region', { name: 'Daily summary' });
  let t = (await card.innerText()).replace(/\s+/g, ' ');
  check('29 the summary lists milk, formula, bottles, solids, nursing and reactions', ['Expressed milk', 'Prepared formula', 'Bottles', 'Solid meals', 'Direct nursing', 'Reactions'].every(x => t.includes(x)), t.slice(0, 400));
  check('29 nursing is shown as time, never as intake', /12 min/.test(t) && /intake not measured/.test(t), t);
  await card.getByRole('button', { name: 'Previous day' }).click(); await w(400);
  const t2 = (await card.innerText()).replace(/\s+/g, ' ');
  check('29 the previous day can be opened', t2 !== t && /Bottles/.test(t2), t2.slice(0, 200));
  check('29 no reactions is worded as none logged, not as proof', /None logged/.test(t) || /None logged/.test(t2) || /Reactions \d/.test(t2), t2);
});

await step('settings target toggle', async () => {
  await fresh(); await p.goto(B + '/settings'); await w(700);
  await p.getByRole('switch', { name: 'Show progress against a target' }).uncheck(); await p.getByRole('button', { name: 'Save changes' }).click(); await w(800);
  check('target can be switched off', (await api('GET', '/settings')).showKcalTarget === false);
  await p.goto(B + '/'); await w(700);
  check('Today without target shows no target text', !/of 850 kcal/.test(await body()));
});

console.log(`\n${pass} passed, ${fails.length} failed`); fails.forEach(f => console.log(' - ' + f));
console.log('console errors:', errs.length ? [...new Set(errs)].slice(0, 6) : 'none');
await b.close();

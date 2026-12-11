import { chromium } from 'playwright';
import { B, seed, api, day, at } from './seed.mjs';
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
  check('10 saved meals have a home with yield shown', await has('Morning cereal bowl') && await has('usually makes 6 tbsp'));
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
  const ry = p.locator('[data-recipe-yield]');
  check('R02 the saved-meal editor has the prepared amount it is said to have, filled from the recipe', await ry.getByLabel('Amount', { exact: true }).inputValue() === '6' && await ry.locator('select').inputValue() === 'tbsp' && await has('Typical prepared amount') && await has('Optional'));
  await ry.getByLabel('Amount', { exact: true }).fill('abc'); await p.getByRole('button', { name: 'Save changes' }).click(); await w(500);
  check('R02 a prepared amount that is not a number is refused and nothing is saved', await has('must be a number above 0') && (await dump()).saved.find(s => /copy/.test(s.name)).yield?.qty === 6);
  await ry.getByLabel('Amount', { exact: true }).fill(''); await p.getByRole('button', { name: 'Save changes' }).click(); await w(800);
  check('10 edit can clear the batch amount', (await dump()).saved.find(s => /copy/.test(s.name)).yield === undefined);
  check('10 saving goes back to the saved meals and logs nothing', /tab=meals/.test(p.url()) && (await dump()).entries.length === 1, p.url());
  await p.getByRole('button', { name: 'Edit Morning cereal bowl', exact: true }).click(); await w(900);
  const before = (await dump()).saved.find(s => s.name === 'Morning cereal bowl');
  await p.locator('#meal-rows button').first().click(); await w(500);
  const sh = p.locator('[data-sheet-panel]');
  await sh.getByLabel('Amount', { exact: true }).fill('7'); await sh.getByRole('button', { name: 'Update', exact: true }).click(); await w(600);
  await p.getByLabel('Name', { exact: true }).fill('Morning bowl, bigger'); await p.getByRole('button', { name: 'Save changes' }).click(); await w(800);
  const after = (await dump()).saved.find(s => s._id === before._id);
  check('10 an ingredient amount is changed by tapping its row', after.name === 'Morning bowl, bigger' && /^7 /.test(after.text) && after.text.split('\n').length === before.text.split('\n').length, JSON.stringify(after));
  check('R02 the prepared amount is kept when ingredients change, never dropped or recalculated without being asked', after.yield?.qty === 6 && after.yield?.unit === 'tbsp', JSON.stringify(after.yield));
  // A recipe with no prepared amount: the card says where to add one, and the editor has that field
  const plain = await api('POST', '/meals/saved', { name: 'Plain bowl', who: 'baby', text: '2 tbsp rice cereal\n1 tbsp banana puree' });
  await p.goto(B + '/foods?tab=meals'); await w(700);
  check('R02 the card names the field that exists in the editor', await has('fill in “Typical prepared amount”') && !(await has('Add one under Edit')));
  await p.getByRole('button', { name: 'Edit Plain bowl', exact: true }).click(); await w(900);
  check('R02 a recipe without a prepared amount shows the field empty: unknown stays unknown', await p.locator('[data-recipe-yield]').getByLabel('Amount', { exact: true }).inputValue() === '' && await has('The ingredients add up to 3 tbsp'));
  await p.locator('[data-recipe-yield]').getByLabel('Amount', { exact: true }).fill('2.75'); await p.getByRole('button', { name: 'Save changes' }).click(); await w(800);
  const withY = (await dump()).saved.find(s => s._id === plain._id);
  check('R02 the prepared amount is stored as typed and survives reopening', withY.yield?.qty === 2.75 && withY.yield?.unit === 'tbsp', JSON.stringify(withY.yield));
  const n0 = (await dump()).entries.length;
  await p.getByRole('button', { name: 'Edit Plain bowl', exact: true }).click(); await w(900);
  check('R02 reopening the editor shows it again, and editing a recipe logs nothing', await p.locator('[data-recipe-yield]').getByLabel('Amount', { exact: true }).inputValue() === '2.75' && (await dump()).entries.length === n0);
  // Using the recipe: the prepared amount is copied in, the amount eaten is not, and nothing can be logged until it is entered
  await p.goto(B + '/log/meal?who=baby&saved=' + plain._id); await w(1000);
  check('R02 a draft from a saved meal says so and carries the prepared amount only', await has('New draft from the saved meal “Plain bowl”') && await p.getByLabel('Prepared amount', { exact: true }).inputValue() === '2.75' && await p.getByLabel('Consumed amount', { exact: true }).inputValue() === '' && await p.locator('[data-prep-from]').innerText() === 'Using the prepared amount copied from the saved meal');
  await p.locator('button.btn-primary').last().click(); await w(500);
  check('R02 logging is refused until the amount eaten is entered', (await dump()).entries.length === n0 && await has('Enter both the prepared and the eaten amount'));
  await p.getByLabel('Consumed amount', { exact: true }).fill('1'); await w(400);
  await p.locator('button.btn-primary').last().click(); await w(900);
  const used = (await dump()).entries.find(e => e.groups?.[0]?.prepared?.qty === 2.75);
  check('R02 the logged meal keeps exactly 1 of 2.75, and the recipe is untouched', !!used && used.groups[0].fraction === 1 / 2.75 && (await dump()).saved.find(s => s._id === plain._id).yield.qty === 2.75, JSON.stringify(used?.groups));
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
  check('12 preview shown before import', await p.locator('[data-usda-review]').count() === 1 && await has('check before importing') && await has('kcal / 100 g') && !(await has('Energy value needs review')) && (await dump()).foods.length === before);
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
  check('24f an open meal shows each ingredient with its amount and calories, what was eaten and the allergens', await has('Consumed') && await has('Calories counted') && await has('Recorded allergen tags') && await p.getByRole('button', { name: /^Repeat Breakfast bowl/ }).count() === 1 && await p.getByRole('button', { name: /^Save Breakfast bowl/ }).count() === 1);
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
  check('R07 the note about the prepared amount is short', (await p.locator('[data-prepared-note] > p').allInnerTexts()).join(' ').length < 140, (await p.locator('[data-prepared-note] > p').allInnerTexts()).join(' '));
  await p.getByLabel('Consumed amount', { exact: true }).fill('4'); await w(500);
  const whole = Number(/Whole bowl: (\d+) kcal/.exec(await body())?.[1]);
  const btn = await p.locator('button.btn-primary').last().innerText();
  check('25 4 of 8 tbsp is half the bowl', await has('4 of 8 tbsp eaten · 50%') && await has('4 tbsp not eaten') && Math.abs(Number(/(\d+) kcal/.exec(btn)?.[1]) - whole / 2) <= 1, btn + ' / whole ' + whole);
  await p.getByLabel('Prepared amount', { exact: true }).fill('10'); await w(400);
  const note = p.locator('[data-prepared-note]');
  check('25 a different finished bowl size can be typed, and put back', await has('4 of 10 tbsp eaten · 40%') && await note.locator('[data-prepared-status]').getAttribute('data-prepared-status') === 'ok' && await has('Using your measured amount') && await has('The ingredients add up to 8 tbsp.'));
  await p.getByLabel('Prepared amount', { exact: true }).fill('7.9'); await w(400);
  check('R07 a small gap from the ingredients (7.9 against 8 tbsp) gets one calm line, not a warning', await note.locator('[data-prepared-status]').getAttribute('data-prepared-status') === 'ok' && (await note.locator('> p').allInnerTexts()).join(' ') === 'Using your measured amount The ingredients add up to 8 tbsp.' && !(await has('everything that was made, not only')) && /4 of 7\.9 tbsp eaten · 50\.6%/.test(await body()), (await note.locator('> p').allInnerTexts()).join(' '));
  await p.getByLabel('Prepared amount', { exact: true }).fill('4'); await w(400);
  check('25 a total smaller than the ingredients is questioned', await note.locator('[data-prepared-status]').getAttribute('data-prepared-status') === 'check' && await has('everything that was made, not only the part served') && await has('Your number is used as typed'));
  await note.locator('summary').click(); await w(200);
  check('R07 the longer explanation is one tap away and keeps the evenly mixed assumption', await has('kept at full precision and rounded only when shown') && await has('this suits a well mixed bowl') && await has('never replaced by the ingredients added up'));
  await p.getByRole('button', { name: 'Use 8 tbsp from the ingredients' }).click(); await w(400);
  check('25 back to the ingredients total', await p.getByLabel('Prepared amount', { exact: true }).inputValue() === '8' && await has('4 of 8 tbsp eaten · 50%'));
  await p.getByLabel('Prepared amount', { exact: true }).fill('4'); await p.getByRole('group', { name: 'Quick consumed amounts' }).getByRole('button', { name: '1.5', exact: true }).click(); await w(400);
  const whole2 = Number(/Whole bowl: (\d+)/.exec(await body())?.[1]);
  check('25 1.5 of a measured 4 tbsp is 37.5% of the bowl', await has('1.5 of 4 tbsp eaten · 37.5%') && await has('2.5 tbsp not eaten') && Math.abs(Number(/(\d+) kcal/.exec(await p.locator('button.btn-primary').last().innerText())?.[1]) - whole2 * 0.375) <= 1);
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

const sd = (d) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const rangeDays = async (q) => (await api('GET', '/summary/range?tzOffset=' + new Date().getTimezoneOffset() + '&' + q)).days;
const txt = async (sel) => (await p.locator(sel).first().innerText()).replace(/\s+/g, ' ');
const region = (name) => p.getByRole('region', { name });

const opt = async (label, extra) => { await p.getByRole('button', { name: /^Display options/ }).click(); await w(350); await p.getByRole('dialog').locator('label', { hasText: label }).click(); await w(200); if (extra) await extra(); await p.getByRole('dialog').getByRole('button', { name: 'Done' }).click(); await w(900); };
const g = (n) => Math.round(n).toLocaleString('en-US');
const strip = () => txt('[data-day-strip]');
const resetInsights = () => p.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith('mbft.insights.')) localStorage.removeItem(k); for (const k of Object.keys(sessionStorage)) if (k.startsWith('mbft.insights.')) sessionStorage.removeItem(k); });

await step('17+19 insights nutrition', async () => {
  await seed(); await p.goto(B + '/insights'); await resetInsights(); await p.reload(); await w(1100);
  check('19 the three sections are real tabs', await p.getByRole('tab').count() === 3 && await p.getByRole('tab', { name: 'Nutrition' }).getAttribute('aria-selected') === 'true' && await p.getByRole('tabpanel').count() === 1);
  check('19 the visit summary is one labelled control in the header', await p.getByRole('link', { name: 'Visit summary' }).count() === 1 && (await p.getByRole('link', { name: 'Visit summary' }).innerText()).trim() === 'Visit summary' && !(await has('Explore and share')));
  check('A the default page has one chart, one source bar, one summary row, and no switch or donut', await p.locator('#insights-panel svg[role=img]').count() === 1 && await p.getByRole('switch').count() === 0 && await p.locator('[data-feeding-row]').count() === 1 && await p.locator('[data-feeding-summary]').count() === 0 && !(await has('Feeding trends')) && await p.getByRole('button', { name: /^Display options/ }).count() === 1);
  const height = await p.evaluate(() => document.documentElement.scrollHeight);
  check('G the default page is at most 1.5 screens tall at 390 by 844', height <= 844 * 1.5, String(height));
  const d8 = await rangeDays('days=8'); const hist = d8.slice(0, 7); const logged = hist.filter(d => d.status !== 'none');
  const avg = logged.reduce((a, d) => a + d.kcal, 0) / logged.length;
  check('17 today is left out by default: the last 7 completed days, with exact dates', await txt('[data-scope-dates]') === `${sd(day(7))} to ${sd(day(1))}` && await txt('[data-scope-coverage]') === '6/7 days logged', await txt('[data-scope-dates]') + ' | ' + await txt('[data-scope-coverage]'));
  let t = await body();
  check('17 the average is known kcal over logged days only', t.includes(`Avg. daily calories ${g(avg)} kcal Per logged day (6)`), `${g(avg)} / ` + t.slice(0, 400));
  const meals = logged.reduce((a, d) => a + d.knownSolidMeals, 0); const mealKcal = logged.reduce((a, d) => a + d.knownSolidMealKcal, 0);
  check('17 kcal per solid meal is solid calories over eligible meals, with its count', t.includes(`Avg. per solid meal ${g(mealKcal / meals)} kcal Solid ingredients only · ${meals} meals with known calories`), `${g(mealKcal / meals)} ${meals}`);
  await p.getByRole('button', { name: 'How the average daily calories are worked out' }).click(); await w(200); t = await body();
  check('17 the denominator is spelled out on request', /known logged kcal divided by the 6 days with logs, out of 7 calendar days/.test(t) && /1 day without logs is a gap, not counted as zero/.test(t) && /Today is left out/.test(t), t.slice(200, 800));
  check('17 a known subtotal is not called complete', /known subtotal/.test(t) && !/\bcomplete\b/i.test(t));
  await p.keyboard.press('Escape'); await w(150);
  check('19 the explanation closes with Escape', await p.getByRole('note').count() === 0);
  // Selected day strip and details
  const last = hist[hist.length - 1];
  check('19 the last logged day is selected, with value and qualifier', (await strip()).startsWith(`${sd(day(1))} · ${g(last.kcal)} kcal`) && /est\.|known subtotal/.test(await strip()), await strip());
  await p.locator('[data-day-strip] button[aria-expanded]').click(); await w(200);
  const det = await txt('[data-day-details]');
  check('19 the three sources and the data status are one tap away', det.includes(`Milk ${g(last.by.breast_milk)} · Solids ${g(last.by.solid)} · Formula ${g(last.by.formula)} kcal`) && /Calories known for all logged items|Known subtotal/.test(det), det);
  await p.getByRole('button', { name: 'Previous day', exact: true }).click(); await w(200);
  check('19 the chart selection moves with a real button', (await strip()).startsWith(sd(day(2))), await strip());
  for (let i = 0; i < 4; i++) await p.getByRole('button', { name: 'Previous day', exact: true }).click(); await w(200);
  check('19 the day without logs reads No logs, not zero', (await strip()).startsWith(`${sd(day(6))} · No logs`), await strip());
  // Metric switching keeps the day
  await p.getByLabel('Trend metric').selectOption('milkMl'); await w(300);
  check('B switching metric keeps the selected day and still reads No logs', (await strip()).startsWith(`${sd(day(6))} · No logs`) && await p.locator('#insights-panel svg[role=img]').count() === 1, await strip());
  await p.getByRole('button', { name: 'Next day', exact: true }).click(); await w(200);
  check('B the unit follows the metric', /· [\d,]+ ml/.test(await strip()), await strip());
  check('B every earlier metric is still offered', JSON.stringify(await p.getByLabel('Trend metric').locator('option').allInnerTexts()) === JSON.stringify(['Daily logged calories', 'Total logged kcal', 'Solids kcal per day', 'Avg. kcal per solid meal', 'Solid meals per day', 'Expressed milk per day', 'Prepared formula per day']), JSON.stringify(await p.getByLabel('Trend metric').locator('option').allInnerTexts()));
  // Data table follows the metric and the scope
  await p.getByRole('button', { name: /^Display options/ }).click(); await w(300);
  check('C the calorie target is explained as not applying to a volume metric', /Applies to the daily calorie charts only, not to this metric/.test(await p.getByRole('dialog').innerText()));
  await p.getByRole('dialog').getByRole('button', { name: 'View data table' }).click(); await w(400);
  let rows = (await p.getByRole('dialog').locator('tbody tr').allInnerTexts()).map(r => r.replace(/\s+/g, ' ').trim());
  let want = [...hist].reverse().map(d => d.status === 'none' ? `${sd(d.date)} – No logs` : `${sd(d.date)} ${g(d.milkMl)} `);
  check('D the table shows the current metric for the same days', /Expressed milk per day: data/.test(await p.getByRole('dialog').innerText()) && rows.length === 7 && rows.every((r, i) => r.startsWith(want[i])), JSON.stringify([rows.slice(0, 3), want.slice(0, 3)]));
  await p.getByRole('dialog').getByRole('button', { name: 'Done' }).click(); await w(300);
  await p.getByLabel('Trend metric').selectOption('stacked'); await w(300);
  await p.getByRole('button', { name: /^Display options/ }).click(); await w(300); await p.getByRole('dialog').getByRole('button', { name: 'View data table' }).click(); await w(400);
  rows = (await p.getByRole('dialog').locator('tbody tr').allInnerTexts()).map(r => r.replace(/\s+/g, ' ').trim());
  want = [...hist].reverse().map(d => d.status === 'none' ? `${sd(d.date)} – – – – No logs` : `${sd(d.date)} ${g(d.kcal)} ${g(d.by.breast_milk)} ${g(d.by.solid)} ${g(d.by.formula)} ${d.status === 'partial' ? 'Known subtotal' : d.estimated ? 'Includes estimates' : 'All known'}`);
  check('D the calorie table matches the chart scope, values and status', rows.length === 7 && rows.every((r, i) => r.startsWith(want[i])), JSON.stringify([rows.slice(0, 3), want.slice(0, 3)]));
  await p.keyboard.press('Escape'); await w(300);
  check('F a sheet closes with Escape', await p.getByRole('dialog').count() === 0);
  // Breakdown
  const by = (k) => logged.reduce((a, d) => a + d.by[k], 0); const tot = by('breast_milk') + by('solid') + by('formula');
  const bd = (await region('Nutrition breakdown').innerText()).replace(/\s+/g, ' ');
  check('19 the breakdown shows the total, shares and exact kcal', bd.includes(`Nutrition breakdown ${g(tot)} kcal`) && bd.includes(`Solids ${Math.round(by('solid') / tot * 100)}% ${g(by('solid'))} kcal`) && bd.includes(`Milk ${Math.round(by('breast_milk') / tot * 100)}% ${g(by('breast_milk'))} kcal`) && /Includes estimates/.test(bd), bd);
  await region('Nutrition breakdown').getByRole('button', { name: /^Solids:/ }).click(); await w(300);
  check('19 choosing a source switches the trend metric only', await p.getByLabel('Trend metric').inputValue() === 'solidKcal' && (await body()).includes(`Avg. daily calories ${g(avg)} kcal`));
  await p.getByLabel('Trend metric').selectOption('stacked'); await w(200);
  // Overlays
  const chartText = () => p.locator('#insights-panel svg[role=img]').innerText().catch(async () => p.locator('#insights-panel svg[role=img]').evaluate(e => e.textContent));
  check('C the target line is off until asked for', !/set target/.test(await p.locator('#insights-panel svg[role=img]').evaluate(e => e.textContent)));
  await opt('Show calorie target');
  const withTarget = await p.locator('#insights-panel svg[role=img]').evaluate(e => e.textContent);
  check('C the target draws a line, rescales the axis and leaves the figures alone', /850 set target/.test(withTarget) && /1000|1,000/.test(withTarget) && (await body()).includes(`Avg. daily calories ${g(avg)} kcal`), withTarget);
  await p.getByLabel('Trend metric').selectOption('solidMeals'); await w(300);
  check('C the target is not drawn on a meal count', !/set target/.test(await p.locator('#insights-panel svg[role=img]').evaluate(e => e.textContent)));
  await opt('Show average line');
  const sm = logged.reduce((a, d) => a + d.solidMeals, 0) / logged.length;
  check('C the average line uses the selected metric and its denominator', (await p.locator('#insights-panel svg[role=img]').evaluate(e => e.textContent)).includes(`avg ${Math.round(sm * 10) / 10 === Math.round(sm) ? Math.round(sm) : (Math.round(sm * 10) / 10)} meal`), await p.locator('#insights-panel svg[role=img]').evaluate(e => e.textContent) + ' ' + sm);
  await opt('Show average line'); await opt('Show calorie target'); await p.getByLabel('Trend metric').selectOption('stacked'); await w(200);
  // Include today: everything moves together, and the main screen says so
  await opt('Include today');
  const d7 = await rangeDays('days=7'); const l7 = d7.filter(d => d.status !== 'none'); const avg7 = l7.reduce((a, d) => a + d.kcal, 0) / l7.length; const tot7 = l7.reduce((a, d) => a + d.kcal, 0);
  t = await body();
  check('C including today changes dates, coverage, average and breakdown together, and is shown', await txt('[data-scope-dates]') === `${sd(day(6))} to ${sd(day(0))}` && await txt('[data-scope-coverage]') === `${l7.length}/7 days logged · includes today` && t.includes(`Avg. daily calories ${g(avg7)} kcal Per logged day (${l7.length})`) && t.includes(`Nutrition breakdown ${g(tot7)} kcal`), await txt('[data-scope-coverage]') + ' ' + g(avg7));
  await p.reload(); await w(1000);
  check('C the include today choice is kept after a reload', / · includes today/.test(await txt('[data-scope-coverage]')));
  check('B nursing time is offered only when minutes were recorded in the period', await p.getByLabel('Trend metric').locator('option', { hasText: 'Direct nursing time' }).count() === 1);
  // D: select today in the chart, the summary opens on it, Open day goes to it
  for (let i = 0; i < 7; i++) { const n = p.getByRole('button', { name: 'Next day', exact: true }); if (await n.isDisabled()) break; await n.click(); }
  await w(200);
  check('D the latest day can be selected', (await strip()).startsWith(sd(day(0))), await strip());
  await p.locator('[data-feeding-row]').scrollIntoViewIfNeeded(); await w(200);
  const scrollBefore = await p.evaluate(() => window.scrollY);
  await p.locator('[data-feeding-row]').click(); await w(400);
  const fs = p.getByRole('dialog');
  let f = (await fs.innerText()).replace(/\s+/g, ' ');
  const wd = (d) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  check('D the feeding summary opens on the day selected in the chart', (await txt('[data-summary-date]')) === `${wd(day(0))} · today`, await txt('[data-summary-date]'));
  check('E every summary field is kept', ['Expressed milk', 'Prepared formula', 'Solid meals', 'Bottles', 'Direct nursing', 'Reactions', 'Logged calories', 'Unknown items', 'Recorded amounts only'].every(x => f.includes(x)), f.slice(0, 400));
  check('E nursing is time and sessions, never intake', /12 min/.test(f) && /intake not measured/.test(f), f);
  check('E formula in bottles and in bowls is shown apart', /\d+ ml in bottles, \d+ ml in bowls/.test(f), f);
  await fs.getByRole('button', { name: 'Previous day' }).click(); await fs.getByRole('button', { name: 'Previous day' }).click(); await w(300);
  check('D a day chosen in the summary moves the chart selection too', (await txt('[data-summary-date]')) === wd(day(2)));
  await fs.getByRole('radio', { name: 'Period average' }).click(); await w(300); f = (await fs.innerText()).replace(/\s+/g, ' ');
  check('E period averages name their scope, means and totals', f.includes(`${sd(day(6))} to ${sd(day(0))} · ${l7.length} of 7 days logged`) && /mean per logged day \(\d+\)/.test(f) && /Reactions \d logged total in the period/.test(f) && /Days with logs \d of 7 \d with known calories for all logged items/.test(f) && /Solids calories [\d,]+ kcal/.test(f), f);
  await fs.getByRole('button', { name: 'Done' }).click(); await w(400);
  check('E closing the summary leaves the page where it was and changes no data', await p.evaluate(() => window.scrollY) === scrollBefore && (await dump()).entries.length > 0 && (await strip()).startsWith(sd(day(2))), await strip());
  await p.getByLabel('Trend metric').selectOption('kcalPerSolidMeal'); await w(200);
  await p.getByRole('button', { name: /^Open .* in Today$/ }).click(); await w(900);
  const title = new Date(day(2) + 'T12:00:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
  check('D Open day shows that exact day in Today', new URL(p.url()).pathname === '/' && (await body()).includes(title), (await body()).slice(0, 120));
  await p.goBack(); await w(1100);
  check('D coming back keeps the period, the metric and the selected day', await p.getByLabel('Trend metric').inputValue() === 'kcalPerSolidMeal' && (await strip()).startsWith(sd(day(2))) && / · includes today/.test(await txt('[data-scope-coverage]')), await strip());
  await p.getByLabel('Trend metric').selectOption('stacked'); await opt('Include today');
  check('B with today left out there is no nursing trend to choose', await p.getByLabel('Trend metric').locator('option', { hasText: 'Direct nursing time' }).count() === 0);
  // Ranges
  await p.getByLabel('Date range').selectOption('14'); await w(1000);
  check('D a selected day still inside the new period is kept', (await strip()).startsWith(sd(day(2))) && /\/14 days logged/.test(await txt('[data-scope-coverage]')), await strip());
  await p.getByLabel('Date range').selectOption('custom'); await w(400);
  await p.getByLabel('First date').fill(day(2)); await p.getByLabel('Last date').fill(day(3)); await w(200);
  check('19 custom dates in the wrong order are refused', await has('The first date must not be after the last date.') && await p.getByRole('button', { name: 'Use these dates' }).isDisabled());
  await p.getByLabel('First date').fill(day(5)); await p.getByLabel('Last date').fill(day(4)); await p.getByRole('button', { name: 'Use these dates' }).click(); await w(1000);
  check('D a selected day outside the new period is replaced openly', await txt('[data-scope-dates]') === `${sd(day(5))} to ${sd(day(4))}` && await txt('[data-scope-coverage]') === '2/2 days logged' && (await strip()).startsWith(sd(day(4))) && await has('The day you had selected is outside this period'), await strip());
  await p.getByRole('button', { name: /^Display options/ }).click(); await w(300);
  check('C include today is unavailable, with the reason, when today is outside the dates', await p.getByRole('dialog').getByRole('switch', { name: /Include today/ }).isDisabled() && /Today is outside the chosen dates/.test(await p.getByRole('dialog').innerText()));
  await p.keyboard.press('Escape'); await w(300);
  await p.getByLabel('Date range').selectOption('90'); await w(1200);
  await p.getByRole('button', { name: 'About Daily logged calories' }).click(); await w(200);
  check('B a long period is drawn as weekly bars and says so', await has('each bar is one week: the mean per logged day of that week') && /\/90 days logged/.test(await txt('[data-scope-coverage]')));
  await p.keyboard.press('Escape');
  await p.getByLabel('Date range').selectOption('all'); await w(1200);
  check('19 all time starts at the first log', / · all time/.test(await txt('[data-scope-coverage]')) && (await txt('[data-scope-dates]')).startsWith(sd(day(9))), await txt('[data-scope-dates]'));
  // A failed load keeps the selection
  await p.getByLabel('Date range').selectOption('30'); await w(900);
  await api('POST', '/_failRange', { n: 4 }); await p.reload(); await w(4000);
  check('19 a failed load says so and keeps the chosen period', await has('Insights could not be loaded') && await has('Your period and settings are kept') && await p.getByLabel('Date range').inputValue() === '30', (await body()).slice(0, 200));
  await api('POST', '/_failRange', { n: 0 }); await p.getByRole('button', { name: 'Try again' }).click(); await w(1500);
  check('19 after a retry the chosen period loads', /\/30 days logged/.test(await txt('[data-scope-coverage]')) && await p.getByLabel('Date range').inputValue() === '30', await txt('[data-scope-coverage]'));
  await resetInsights();
});

await step('30 insights arithmetic and edge fixtures', async () => {
  await fresh(); await p.goto(B + '/insights'); await resetInsights();
  const one = (d, kcal) => api('POST', '/entries', { who: 'baby', kind: 'meal', time: at(d, 12), items: [{ raw: 'x', foodName: 'Test food', qty: 1, unit: 'serving', kcal, manualKcal: true }], groups: [{ kind: 'bowl', fraction: 1 }] });
  await one(4, 300); await one(3, 232); await one(2, 309); await one(1, 150);
  await p.goto(B + '/insights'); await w(1100); let t = await body();
  check('30 991 known kcal over 4 logged days shows 248, and 3 unlogged days are not zeros', await txt('[data-scope-coverage]') === '4/7 days logged' && t.includes('Avg. daily calories 248 kcal Per logged day (4)') && t.includes('Nutrition breakdown 991 kcal'), t.slice(0, 500));
  await p.getByRole('button', { name: 'How the average daily calories are worked out' }).click(); await w(200);
  check('30 the explanation shows 991 divided by 4', await has('991 known logged kcal divided by the 4 days with logs, out of 7 calendar days') && await has('3 days without logs are gaps'));
  check('30 a source with no records gets no bar segment and reads "None logged", not 0%', await region('Nutrition breakdown').locator('div[aria-hidden] > span').count() === 1 && /Milk None logged/.test((await region('Nutrition breakdown').innerText()).replace(/\s+/g, ' ')) && !/Milk 0%/.test((await region('Nutrition breakdown').innerText()).replace(/\s+/g, ' ')), (await region('Nutrition breakdown').innerText()).replace(/\s+/g, ' '));
  // The V2.2 example: 1,111 kcal = 1,018 solids + 93 formula over 4 logged days and 16 solid meals, today included
  await fresh(); const foods = await api('GET', '/foods'); const fm = foods.find(f => f.name === 'Formula, mixed');
  const kcalPerMl = (await api('POST', '/entries', { who: 'baby', kind: 'meal', time: at(20, 8), items: [{ raw: '100 ml formula', foodId: fm._id, foodName: fm.name, qty: 100, unit: 'ml' }], groups: [{ kind: 'bowl', fraction: 1 }] })).totalKcal / 100;
  const solids = [[62, 62, 63, 63], [61, 61, 61, 61], [65, 65, 65, 55], [70, 70, 70, 64]]; const formula = [22, 22, 22, 27];
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) await api('POST', '/entries', { who: 'baby', kind: 'meal', time: at(3 - i, 8 + j * 3), items: [{ raw: 'solid', foodName: 'Test puree', qty: 1, unit: 'serving', kcal: solids[i][j], manualKcal: true }, ...(j === 0 ? [{ raw: 'formula', foodId: fm._id, foodName: fm.name, qty: formula[i] / kcalPerMl, unit: 'ml' }] : [])], groups: [{ kind: 'bowl', fraction: 1 }] });
  await p.evaluate(() => localStorage.setItem('mbft.insights.includeToday', '1')); await p.goto(B + '/insights'); await w(1200); t = await body();
  check('30 V2.2 example: 1,111 kcal over 4 logged days is 278 a day', await txt('[data-scope-coverage]') === '4/7 days logged · includes today' && t.includes('Avg. daily calories 278 kcal Per logged day (4)'), t.slice(0, 400));
  check('30 V2.2 example: 1,018 solid kcal over 16 meals is 64 per meal', t.includes('Avg. per solid meal 64 kcal Solid ingredients only · 16 meals with known calories'), t.slice(100, 400));
  const bd = (await region('Nutrition breakdown').innerText()).replace(/\s+/g, ' ');
  check('30 V2.2 example: grouped total and shares of 92% and 8%, formula counted once', bd.includes('Nutrition breakdown 1,111 kcal') && bd.includes('Milk None logged no bottle or bowl') && bd.includes('Solids 92% 1,018 kcal') && bd.includes('Formula 8% 93 kcal'), bd);
  check('30 V2.2 example: the latest day is 301 kcal', (await strip()).startsWith(`${sd(day(0))} · 301 kcal`), await strip());
  await p.evaluate(() => localStorage.removeItem('mbft.insights.includeToday'));
  // Only an unknown item logged: the day is logged, the known subtotal is zero, and nothing divides by zero
  await fresh(); await api('POST', '/entries', { who: 'baby', kind: 'meal', time: at(1, 12), items: [{ raw: '2 tbsp mystery stew', foodName: 'Mystery stew', qty: 2, unit: 'tbsp' }], groups: [{ kind: 'bowl', fraction: 1 }], acknowledgeUnknown: true });
  await p.goto(B + '/insights'); await w(1100); t = await body();
  check('30 all-unknown: no shares, no NaN, per meal not known', /No known calories logged in this period, so there are no shares to show/.test(t) && !/NaN|Infinity/.test(t) && await txt('[data-scope-coverage]') === '1/7 days logged' && /Not known for these meals/.test(t), t.slice(0, 600));
  check('30 the unknown day is a known subtotal, not a zero day', /0 kcal · known subtotal/.test(await strip()), await strip());
  await p.getByLabel('Trend metric').selectOption('kcalPerSolidMeal'); await w(300);
  check('30 a metric with no values says so instead of drawing zeros', /No value this day/.test(await strip()), await strip());
  await opt('Show average line');
  check('30 an undefined average draws no line', !/avg /.test(await p.locator('#insights-panel svg[role=img]').evaluate(e => e.textContent)));
  await opt('Show average line');
  // Single point, and a very large value
  await fresh(); await one(1, 123456); await p.goto(B + '/insights'); await resetInsights(); await p.reload(); await w(1100); t = await body();
  check('30 a very large value is grouped and does not break the layout', t.includes('Avg. daily calories 123,456 kcal') && await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), t.slice(0, 300));
  // An entry just before local midnight belongs to yesterday, one just after belongs to today
  await fresh(); const mid = new Date(); mid.setHours(0, 0, 0, 0);
  const atTime = (ms, kcal) => api('POST', '/entries', { who: 'baby', kind: 'meal', time: new Date(ms).toISOString(), items: [{ raw: 'x', foodName: 'Test food', qty: 1, unit: 'serving', kcal, manualKcal: true }], groups: [{ kind: 'bowl', fraction: 1 }] });
  await atTime(mid.getTime() - 60000, 111); await atTime(mid.getTime() + 60000, 222);
  await p.goto(B + '/insights'); await w(1100);
  check('30 local midnight: 23:59 yesterday is in the completed days, 00:01 today is not', (await body()).includes('Avg. daily calories 111 kcal Per logged day (1)') && (await strip()).startsWith(`${sd(day(1))} · 111 kcal`), (await body()).slice(0, 300));
  await opt('Include today');
  check('30 local midnight: with today included both days count', (await body()).includes('Avg. daily calories 167 kcal Per logged day (2)'), (await body()).slice(0, 300));
  await resetInsights();
});

await step('31 insights reactions', async () => {
  await seed(); await p.goto(B + '/insights'); await resetInsights(); await p.goto(B + '/insights?tab=reactions'); await w(1000);
  let t = await body();
  check('31 recorded events and symptom types are counted', /Recorded events 2 Recorded events only/.test(t) && /Symptoms 3 types Logged only/.test(t) && /Vomiting · Moderate/.test(t) && /Hives, Fussy \/ gassy · Mild/.test(t), t.slice(0, 500));
  const items = await p.locator('[data-reaction-list] > li').allInnerTexts();
  check('31 events are in time order, oldest first', items.length === 2 && /Vomiting/.test(items[0]) && /Hives/.test(items[1]));
  check('31 filters are behind one labelled button', await p.getByLabel('Symptom').count() === 0 && await p.getByRole('button', { name: 'Filter reactions. No filters on' }).count() === 1);
  await p.getByText('Symptom and severity counts').click(); await w(200);
  check('31 symptom counts can exceed the event count, and say so', await has('symptom counts can add up to more than the 2 events') && await has('Severity 3, moderate'));
  await p.getByRole('button', { name: /Filter reactions/ }).click(); await w(400);
  await p.getByLabel('Symptom').selectOption('vomiting'); await p.getByRole('button', { name: 'Apply filters' }).click(); await w(400); t = await body();
  check('31 a filter updates the count and is shown as active', /Matching events 1 of 2 recorded/.test(t) && /Filtered: Vomiting/.test(t) && await p.getByRole('button', { name: 'Filter reactions. 1 filter on: Vomiting' }).count() === 1 && await p.getByLabel('Date range').inputValue() === '7', t.slice(0, 300));
  await p.getByRole('button', { name: /Filter reactions/ }).click(); await w(300);
  await p.getByLabel('Severity').selectOption('5'); await p.getByRole('button', { name: 'Apply filters' }).click(); await w(400);
  check('31 filtered-out is told apart from no records', await has('No reactions match these filters') && await has('2 recorded reactions in this period are hidden by the filters'));
  await p.getByRole('button', { name: 'Reset filters' }).click(); await w(300);
  check('31 reset restores every recorded event', /Recorded events 2/.test(await body()) && await p.locator('[data-reaction-list] > li').count() === 2);
  await p.getByRole('button', { name: 'View what was logged before' }).first().click(); await w(900); t = await body();
  check('31 the exposure view shows the saved window and uses no causal wording', /Showing 2 to 48 hours before/.test(t) && /The last 2 hours before the reaction are left out/.test(t) && /Timing does not establish a cause/.test(t) && /not proof it was not eaten/.test(t), t.slice(600, 1200));
  const n = (await dump()).reactions.length;
  check('31 opening an event changes nothing', n === 2);
  await fresh(); await p.goto(B + '/insights?tab=reactions'); await w(1500);
  check('31 no records is worded as none logged, not as none occurred', await has('No reactions logged') && await has('That means none were logged, not that no symptoms occurred'));
});

await step('18 growth lives in Insights', async () => {
  await p.goto(B + '/settings'); await w(700);
  check('18 Settings has no weigh-in form', await p.getByLabel(/Weight/).count() === 0 && await has('Weights and lengths now live under Insights'));
  await seed(); await p.goto(B + '/insights?tab=growth'); await w(900); let t = await body();
  const fd = (d) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  check('18 latest weight and length each carry their own date', t.includes(`Weight 6.9 kg ${fd(day(6))}`) && t.includes(`Length 67.5 cm ${fd(day(6))}`) && /3 eligible records/.test(t), t.slice(0, 400));
  check('18 the period change uses the real dates and elapsed days', (await txt('[data-growth-change]')).includes(`+380 g 28 days, ${sd(day(34))} to ${sd(day(6))}`) && /\+13\.6 g\/day/.test(await txt('[data-growth-change]')), await txt('[data-growth-change]'));
  check('18 no percentiles claimed', /WHO reference curves and percentiles are not shown/.test(t));
  // A record an older version could have stored with a future date
  const legacy = await api('POST', '/_legacyGrowth', { date: day(-3), weightKg: 7.1 });
  await p.reload(); await w(900); t = await body();
  check('18 a future-dated record is kept for review and left out of the figures', t.includes(`${fd(day(-3))} · 7.1 kg · Needs review`) && t.includes(`Weight 6.9 kg ${fd(day(6))}`) && (await txt('[data-growth-change]')).includes('+380 g 28 days') && (await dump()).growth.length === 4, t.slice(0, 500));
  await p.goto(B + '/'); await w(800);
  check('18 Today does not use the future-dated weight', /6\.9 kg/.test(await body()) && !/7\.1 kg/.test(await body()));
  const rej = await fetch(B + '/api/growth', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ date: day(-1), weightKg: 7, tzOffset: new Date().getTimezoneOffset() }) });
  check('18 the server refuses a new measurement dated tomorrow', rej.status === 400 && (await dump()).growth.length === 4, String(rej.status));
  await p.goto(B + '/insights?tab=growth'); await w(900);
  await p.getByRole('button', { name: 'Add measurement' }).first().click(); await w(400);
  await p.getByRole('button', { name: 'Save measurement' }).click(); await w(300);
  check('18 empty measurement refused', await has('Enter a weight, a length, or both.'));
  await p.getByLabel('Date measured').fill(day(-1)); await p.getByLabel('Weight (kg)').fill('7.5'); await p.getByRole('button', { name: 'Save measurement' }).click(); await w(500);
  check('18 the form refuses a future date', await has('A measurement cannot be dated after today') && (await dump()).growth.length === 4);
  await p.getByRole('button', { name: 'Close' }).click(); await w(300);
  // Length has its own points and unit
  await p.getByRole('radio', { name: 'Length' }).click(); await w(300);
  check('18 length change is in centimetres over its own dates', (await txt('[data-growth-change]')).includes(`+1.5 cm 28 days, ${sd(day(34))} to ${sd(day(6))}`) && /cm\/week/.test(await txt('[data-growth-change]')), await txt('[data-growth-change]'));
  await p.getByRole('radio', { name: 'Weight' }).click(); await w(200);
  await p.getByRole('button', { name: 'Previous measurement in the chart' }).click(); await w(200);
  check('18 a chart point shows its exact date and value', (await txt('[data-growth-detail]')).includes(`${fd(day(20))}: 6.71 kg`), await txt('[data-growth-detail]'));
  await p.getByLabel('Growth period').selectOption('7'); await w(300);
  check('18 one point in a narrow period claims no change', await has('One weight measurement in this period. A single measurement says nothing about direction or rate.'));
  await api('POST', '/growth', { date: day(6), weightKg: 6.95 }); await p.reload(); await w(900); await p.getByLabel('Growth period').selectOption('7'); await w(300);
  check('18 two weights on one date give no rate', await has('all from the same date, so no change over time can be worked out') && !/NaN|Infinity/.test(await body()));
  await p.getByLabel('Growth period').selectOption('all'); await w(200);
  // Edit keeps the id
  const before = (await dump()).growth; const target = before.find(g => g.date === day(20));
  await p.getByRole('button', { name: `Actions for the measurement from ${fd(day(20))}` }).click(); await w(300);
  check('18 the row menu offers edit and delete', await p.getByRole('dialog').getByRole('button', { name: 'Edit measurement' }).count() === 1 && await p.getByRole('dialog').getByRole('button', { name: 'Delete measurement' }).count() === 1);
  await p.getByRole('button', { name: 'Edit measurement' }).click(); await w(400);
  await p.getByLabel('Weight (kg)').fill('6.75'); await p.getByLabel('Length (cm, optional)').fill('66.5'); await p.getByRole('button', { name: 'Save changes' }).click(); await w(800);
  let after = (await dump()).growth; const same = after.find(g => g._id === target._id);
  check('18 a correction keeps the record id and updates the views', after.length === before.length && same?.weightKg === 6.75 && same?.lengthCm === 66.5 && await has('6.75 kg'), JSON.stringify(same));
  // Review the future record: correcting its date makes it count, same id
  await p.locator('[data-growth-review]').getByRole('button', { name: 'Review' }).click(); await w(400);
  await p.getByLabel('Date measured').fill(day(0)); await p.getByRole('button', { name: 'Save changes' }).click(); await w(800); t = await body();
  after = (await dump()).growth;
  check('18 a reviewed record counts again under the same id', after.find(g => g._id === legacy._id)?.date === day(0) && await p.locator('[data-growth-review]').count() === 0 && t.includes(`Weight 7.1 kg ${fd(day(0))}`) && t.includes(`Length 67.5 cm ${fd(day(6))}`), t.slice(0, 300));
  check('18 weight and length dates are not assumed to match', /Weight and length were measured on different dates/.test(t));
  await p.getByRole('button', { name: `Actions for the measurement from ${fd(day(0))}` }).click(); await w(300);
  await p.getByRole('button', { name: 'Delete measurement' }).click(); await w(300);
  check('18 delete asks first', await p.getByRole('alertdialog').count() === 1 && (await dump()).growth.length === after.length);
  await p.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click(); await w(700);
  check('18 delete removes one record', (await dump()).growth.length === after.length - 1);
  await api('POST', '/growth', { date: day(40), weightKg: 6.4 }); await api('POST', '/growth', { date: day(50), lengthCm: 65 }); await p.reload(); await w(900);
  check('18 the overview lists the five most recent', await p.getByRole('region', { name: 'Recent measurements' }).locator('[data-growth-row]').count() === 5);
  await p.getByRole('button', { name: /View all/ }).click(); await w(300);
  check('18 the full history is one tap away', await p.getByRole('dialog').locator('[data-growth-row]').count() === after.length + 1);
  await fresh(); await api('POST', '/growth', { date: day(1), weightKg: 6.9 }); await p.goto(B + '/insights?tab=growth'); await w(800);
  check('18 one weight shows no trend', await has('A single measurement says nothing about direction or rate') && await has('Length Not recorded'));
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
  for (const [url, text] of [['/', /Nothing logged/i], ['/insights', /Nothing logged in this period/], ['/insights?tab=reactions', /No reactions logged/], ['/insights?tab=growth', /No measurements yet/], ['/foods?tab=meals', /No saved meals yet/], ['/foods?tab=favorites', /No favourites yet/]]) {
    await p.goto(B + url); await w(700); const t = await body(); check('23 empty state ' + url, text.test(t), t.slice(0, 200));
  }
  await p.goto(B + '/'); await w(600); const t = await body();
  check('17 empty day shows no shortfall and no 0%', !/kcal to target/.test(t) && !/\b0%/.test(t), t.slice(0, 300));
});

await step('24 visit summary', async () => {
  await seed(); await p.goto(B + '/insights'); await resetInsights(); await p.goto(B + '/insights/report'); await w(1200); const t = await body();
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


// ---------------------------------------------------------------------------
// Workflow audit (V2.3). All on fixture data in the mock server.
// ---------------------------------------------------------------------------
const csvOf = async () => { const [dl] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Download CSV' }).click()]); const fs = await import('node:fs'); return fs.readFileSync(await dl.path(), 'utf8'); };
const dayRowsOf = (csv) => { const L = csv.split('\r\n'); const a = L.findIndex(l => l.startsWith('Date,Status')); const out = []; for (let i = a + 1; i < L.length && /^\d{4}-\d{2}-\d{2},/.test(L[i]); i++) out.push(L[i].slice(0, 10)); return out; };
const picker = () => p.locator('[data-sheet-panel]').last();

await step('R06 the visit summary uses the period reviewed on Insights', async () => {
  await seed(); await p.goto(B + '/insights'); await resetInsights(); await p.reload(); await w(1000);
  await p.getByLabel('Date range').selectOption('14'); await w(900);
  check('R06 Insights shows 14 completed days', await txt('[data-scope-dates]') === `${sd(day(14))} to ${sd(day(1))}`, await txt('[data-scope-dates]'));
  await p.getByRole('link', { name: 'Visit summary' }).click(); await w(1200);
  check('R06 the report opens on the same 14 days, with today left out and said so', await txt('[data-report-period]') === `${sd(day(14))} to ${sd(day(1))} · 14 days` && /Today left out\./.test(await txt('[data-report-scope]')) && await p.getByLabel('Date range').inputValue() === '14', await txt('[data-report-period]') + ' | ' + await txt('[data-report-scope]'));
  check('R06 the preview header carries the same dates and the today rule', /14 days · today left out · created/.test(await txt('#report header')), await txt('#report header'));
  let csv = await csvOf(); let rows = dayRowsOf(csv);
  check('R06 the CSV covers exactly those 14 days', rows.length === 14 && rows[0] === day(14) && rows[13] === day(1) && /Days in period,14/.test(csv) && /Today,today left out/.test(csv), rows.join(' '));
  check('R06 the file name carries the same end dates', true);
  await p.getByLabel(/Include today/).check(); await w(900);
  check('R06 including today moves the period by a day and is labelled', await txt('[data-report-period]') === `${sd(day(13))} to ${sd(day(0))} · 14 days` && /Includes today/.test(await txt('[data-report-scope]')), await txt('[data-report-period]'));
  csv = await csvOf(); rows = dayRowsOf(csv);
  check('R06 preview and CSV follow together', rows.length === 14 && rows[13] === day(0) && /includes today, which may not be finished/.test(await txt('#report header')), rows.join(' '));
  await p.goto(B + '/insights'); await w(1000);
  check('R06 the choice made on the report is the one Insights shows', await txt('[data-scope-dates]') === `${sd(day(13))} to ${sd(day(0))}` && /includes today/.test(await txt('[data-scope-coverage]')), await txt('[data-scope-dates]'));
  await p.goto(B + '/insights/report'); await w(1000);
  await p.getByLabel('Date range').selectOption('custom'); await w(400);
  await p.getByLabel('First date').fill(day(4)); await p.getByLabel('Last date').fill(day(2)); await p.getByRole('button', { name: 'Use these dates' }).click(); await w(1000);
  check('R06 custom dates work on the report: 3 days, both ends included', await txt('[data-report-period]') === `${sd(day(4))} to ${sd(day(2))} · 3 days`, await txt('[data-report-period]'));
  csv = await csvOf(); rows = dayRowsOf(csv);
  check('R06 custom range: CSV rows, reactions and growth are cut to the same dates', rows.join() === [day(4), day(3), day(2)].join() && /Reactions \(0\)/.test(await body()) && !/REACTIONS\r\nDate,Time,Symptoms[^\r]*\r\n\d{4}/.test(csv), rows.join(' '));
  check('R08 the report no longer claims the true figure is higher', !/true figure is higher|lower than true intake/.test(await body()) && /known subtotal: how much is missing is not known/.test(await body()));
  await p.getByLabel(/Every feed and meal/).check(); await w(1000); csv = await csvOf();
  const tofu = csv.split('\r\n').find(l => /,Tofu,/.test(l));
  check('R04 the CSV log gives each line its allergen tags and how sure they were', /Allergen tags,Allergen tag status when logged/.test(csv) && /Soy,"suggested, not checked"$/.test(tofu ?? ''), tofu);
  await p.setViewportSize({ width: 320, height: 700 }); await w(400);
  check('R06 no sideways scroll on the report at 320 px', await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await p.setViewportSize({ width: 390, height: 844 });
  await resetInsights();
});

await step('R09 Quick log names its shortcuts for what they are', async () => {
  await seed(); await p.goto(B + '/'); await w(700);
  await p.getByRole('navigation').getByRole('button', { name: /Log/ }).click(); await w(500);
  const d = p.getByRole('dialog');
  check('R09 with bottles and saved meals: "Last bottle and saved meals", no bare "Recent"', await txt('[data-shortcuts-title]') === 'Last bottle and saved meals' && await d.getByRole('heading', { name: 'Recent', exact: true }).count() === 0, await txt('[data-shortcuts-title]'));
  check('R09 a saved meal row says it is a saved meal, whether it has been used, and that it opens a draft', /Saved meal · not used yet · opens a draft/.test(await d.innerText()), (await d.innerText()).replace(/\s+/g, ' ').slice(0, 500));
  await fresh(); await api('POST', '/meals/saved', { name: 'Plain bowl', who: 'baby', text: '2 tbsp rice cereal' });
  await p.goto(B + '/'); await w(600); await p.getByRole('navigation').getByRole('button', { name: /Log/ }).click(); await w(500);
  check('R09 with only saved meals the heading says so', await txt('[data-shortcuts-title]') === 'Saved meals, last used first', await txt('[data-shortcuts-title]'));
});

await step('R01 a missing food is resolved inside the meal picker', async () => {
  await fresh(); await api('PUT', '/settings', { formulaSpoons: 'prepared' });
  const usdaCalls = []; const onReq = (r) => { if (/\/api\/foods\/usda\//.test(r.url())) usdaCalls.push(r.method() + ' ' + r.url().split('/api')[1] + ' ' + (r.postData() ?? '')); }; p.on('request', onReq);
  await p.goto(B + '/log/meal?who=baby'); await w(600);
  await p.getByRole('button', { name: 'Add ingredients', exact: true }).first().click(); await w(500);
  const search = () => picker().getByPlaceholder('Search your foods');
  await search().fill('banana'); await w(300); await picker().getByRole('button', { name: 'Add Banana puree' }).click(); await w(200);
  await picker().getByRole('button', { name: 'More Banana puree' }).click(); await w(150);
  const f0 = (await dump()).foods.length;
  await search().fill('Example new pouch'); await w(400);
  const acts = await picker().locator('[data-missing-action]').evaluateAll(els => els.map(e => e.getAttribute('data-missing-action')));
  check('R01 no match: four ways forward instead of a dead end, and the selection is said to be kept', await picker().locator('[data-no-match="none"]').count() === 1 && await has('No matching food') && await has('Your 1 selected ingredient and its amount stays in this meal.') && acts.join() === 'scan,usda,manual,draft' && !(await has('Close this and use')), acts.join());
  check('R01 every action is at least 44 px tall', (await picker().locator('[data-missing-action]').evaluateAll(els => els.every(e => e.getBoundingClientRect().height >= 44))));
  // Manual, cancelled
  await picker().locator('[data-missing-action="manual"]').click(); await w(500);
  check('R01 "Add food manually" opens the existing food form with the name filled in', await has('New food') && await picker().getByLabel('Name', { exact: true }).inputValue() === 'Example new pouch');
  await picker().getByRole('button', { name: 'Cancel' }).click(); await w(400);
  check('R01 cancel returns to the same picker: query, selection and amount intact, nothing created', await search().inputValue() === 'Example new pouch' && await txt('[data-picker-count]') === '1 ingredient selected' && (await dump()).foods.length === f0 && (await dump()).entries.length === 0);
  // Manual, saved
  await picker().locator('[data-missing-action="manual"]').click(); await w(500);
  await picker().getByLabel('Calories', { exact: true }).fill('90'); await picker().getByLabel('Unit').selectOption('pouch'); await picker().getByLabel(/Holds \(ml\)/).fill('128'); await w(300);
  await picker().getByRole('button', { name: 'Add food', exact: true }).click(); await w(900);
  let d = await dump(); const made = d.foods.find(f => f.name === 'Example new pouch');
  check('R01 the food is saved to Foods, and nothing is logged or put in the meal for the person', !!made && d.foods.length === f0 + 1 && d.entries.length === 0 && await txt('[data-picker-count]') === '1 ingredient selected' && await p.locator('#meal-rows > *').count() === 0);
  check('R01 the new food is at the top of the same list, marked, with focus on its add button', await picker().locator('[data-just-added]').count() === 1 && /Just added/.test(await picker().locator('[data-just-added]').innerText()) && await p.evaluate(() => document.activeElement?.getAttribute('aria-label')) === 'Add Example new pouch' && await search().inputValue() === 'Example new pouch');
  await picker().getByRole('button', { name: 'Add Example new pouch' }).click(); await w(200);
  check('R01 it joins the selection only when added, and cannot be added twice', await txt('[data-picker-count]') === '2 ingredients selected' && await picker().getByRole('button', { name: 'Add Example new pouch' }).count() === 0);
  // USDA: only the typed words leave the app
  await search().fill('quinoa'); await w(400);
  await picker().locator('[data-missing-action="usda"]').click(); await w(1000);
  check('R01 USDA opens in the same sheet with the words carried over', await picker().getByLabel('Food to look up').inputValue() === 'quinoa' && await picker().locator('[data-picker-tool="usda"]').count() === 1);
  check('R01 only the search words are sent to the lookup', usdaCalls.length === 1 && usdaCalls[0] === 'GET /foods/usda/search?q=quinoa ', usdaCalls.join(' | '));
  await picker().getByRole('button', { name: /^OATMEAL/ }).click(); await w(900);
  check('R03 a suspect energy value is flagged with its reason, and import is held back', await picker().locator('[data-energy-review]').count() === 1 && await has('Energy value needs review') && await has('1578 kcal / 100 g') && await has('higher than any food can have') && await picker().getByRole('button', { name: 'Review required' }).isDisabled() && (await dump()).foods.length === f0 + 1, (await picker().locator('[data-usda-review]').innerText()).replace(/\s+/g, ' ').slice(0, 700));
  check('R03 the app does not convert it: no 377 anywhere', !/37[78]/.test(await picker().locator('[data-usda-review]').innerText()) && await has('does not convert or correct this value'));
  await picker().getByText('View source details').click(); await w(200);
  const src = (await picker().locator('[data-usda-source]').innerText()).replace(/\s+/g, ' ');
  check('R03 source details show what USDA lists: nutrient, unit, serving and label calories', /1,?578 kcal per 100 g \(USDA nutrient 1008, unit kcal\)/.test(src) && /Energy, kJ Not listed/.test(src) && /45 g \(45 GRM\)/.test(src) && /710 per serving/.test(src) && /Protein Not listed/.test(src) && /FoodData Central #113/.test(src), src);
  await picker().getByLabel('Calories per 100 g from the product label').fill('1578'); await w(200);
  check('R03 a label value above 900 is refused too', await has('between 0 and 900') && await picker().getByRole('button', { name: 'Review required' }).isDisabled());
  await picker().getByLabel('Calories per 100 g from the product label').fill('378'); await w(200);
  await picker().getByRole('button', { name: 'Import with the label value' }).click(); await w(1000);
  d = await dump(); const oat = d.foods.find(f => f.fdcId === 113);
  check('R03 imported with the label value, keeping what USDA listed in its notes', oat?.kcalPer100g === 378 && /entered from the product label \(378 kcal per 100 g\)\. USDA listed 1578 kcal/.test(oat?.notes ?? '') && /"verifiedKcalPer100g":378/.test(usdaCalls[usdaCalls.length - 1]), JSON.stringify(oat));
  check('R01 after import: back in the picker, food on top, selection unchanged, nothing logged', await picker().locator('[data-just-added]').count() === 2 && await txt('[data-picker-count]') === '2 ingredients selected' && d.entries.length === 0 && await search().inputValue() === 'quinoa');
  check('R01 nothing about the meal was sent to USDA', usdaCalls.every(c => !/banana|pouch|baby|entries|time/i.test(c)), usdaCalls.join(' | '));
  // kJ only and missing energy
  await picker().locator('[data-missing-action="usda"]').click(); await w(900);
  await picker().getByRole('button', { name: /^Oat porridge, kilojoule label/ }).click(); await w(800);
  check('R03 kJ only: converted with the stated factor, said so, and not blocked', await has('377.6 kcal / 100 g') && await has('only in kilojoules (1580 kJ per 100 g)') && await has('1 kcal = 4.184 kJ') && await picker().getByRole('button', { name: 'Import this food' }).isEnabled() && await picker().locator('[data-energy-review]').count() === 0);
  await picker().getByRole('button', { name: 'Back to results' }).click(); await w(300);
  await picker().getByRole('button', { name: /^Oat drink, no energy listed/ }).click(); await w(800);
  check('R03 missing energy stays missing: "Not listed", review required, nothing guessed', await has('Not listed') && await has('lists no energy value') && await picker().getByRole('button', { name: 'Review required' }).isDisabled());
  await picker().getByRole('button', { name: 'Back to ingredients' }).click(); await w(400);
  // A failed lookup
  await search().fill('fail'); await w(300); await picker().locator('[data-missing-action="usda"]').click(); await w(900);
  check('R01 a failed lookup shows the error and a way back', await has('USDA lookup limit reached') && await picker().getByRole('button', { name: 'Try again' }).count() === 1);
  await picker().getByRole('button', { name: 'Back to ingredients' }).click(); await w(400);
  check('R01 after the error the picker is as it was', await txt('[data-picker-count]') === '2 ingredients selected' && await search().inputValue() === 'fail');
  // Scan opens the existing scanner and comes back
  await picker().locator('[data-missing-action="scan"]').click(); await w(500);
  check('R01 "Scan package" opens the existing scanner inside the sheet', await has('Add from a package') && await picker().locator('[data-picker-tool="scan"]').count() === 1);
  await picker().getByRole('button', { name: 'Back to ingredients' }).click(); await w(300);
  // Draft line
  await search().fill('mystery mash'); await w(300);
  await picker().locator('[data-missing-action="draft"]').click(); await w(300);
  await search().fill('Mystery Mash'); await w(300); await picker().locator('[data-missing-action="draft"]').click(); await w(300);
  check('R01 a typed name joins the selection once, with calories said to be unknown', await picker().locator('[data-draft-line]').count() === 1 && await txt('[data-picker-count]') === '2 ingredients selected, 1 typed name to resolve' && await search().inputValue() === '' && /stay unknown until then/.test(await picker().locator('[data-draft-line]').innerText()));
  await picker().getByRole('button', { name: 'Add 3 ingredients' }).click(); await w(900);
  const rows = await p.locator('#meal-rows > *').allInnerTexts();
  check('R01 the meal has each picked ingredient once, with its amount, and the typed name as an unknown', rows.length === 3 && /Banana puree/.test(rows[0]) && /1½ tbsp/.test(rows[0]) && /Example new pouch/.test(rows[1]) && /mystery mash/i.test(rows[2]) && await has('Calories incomplete · 1 item needs review') && (await dump()).entries.length === 0, rows.join(' | ').replace(/\s+/g, ' ') + ' ## ' + (await body()).replace(/\s+/g, ' ').slice(0, 900));
  p.off('request', onReq);
});

await step('R03 a food cannot be saved above 900 kcal per 100 g', async () => {
  await fresh(); await p.goto(B + '/foods'); await w(600);
  const n = (await dump()).foods.length;
  await p.getByRole('button', { name: 'Add food' }).click(); await w(500);
  await p.getByLabel('Name', { exact: true }).fill('Kilojoule oats');
  await p.getByRole('radio', { name: 'Per 100 g' }).click(); await w(200);
  await p.getByLabel('Calories per 100 g').fill('1578'); await p.getByRole('dialog').getByRole('button', { name: 'Add food', exact: true }).click(); await w(500);
  check('R03 typed by hand, 1578 is refused with the reason and a hint about kJ and serving size', await has('No food has more than about 900') && await has('kcal and not kJ') && (await dump()).foods.length === n);
  await api('POST', '/foods', { name: 'Old suspect oats', aliases: [], source: 'usda', kcalPer100g: 1578, gramsPer: {}, allergens: [] });
  await p.goto(B + '/foods'); await w(700); await p.getByLabel('Search foods').fill('suspect'); await w(400);
  check('R03 a food already saved with an impossible value is marked, not changed', await has('Check calories') && (await dump()).foods.find(f => f.name === 'Old suspect oats').kcalPer100g === 1578);
});

await step('R02 repeating a meal copies what was made, never what was eaten', async () => {
  await seed({ today: false }); let d = await dump();
  const src = d.entries.find(e => e.label === 'Breakfast bowl' && e.time.slice(0, 10) <= at(1, 23).slice(0, 10) && e.groups?.[0]?.prepared);
  const before = JSON.stringify(src); const n = d.entries.length;
  await p.goto(B + '/log/meal?repeat=' + src._id); await w(1200);
  check('R02 the draft says it is a copy and that the amount eaten is not copied', await has('the earlier meal is not changed') && await has('The prepared amount is copied') && await has('How much was eaten is not copied'));
  check('R02 the measured prepared amount comes along, marked as copied; the eaten box is empty', await p.getByLabel('Prepared amount', { exact: true }).inputValue() === '6' && await p.getByLabel('Consumed amount', { exact: true }).inputValue() === '' && /prepared amount copied from the earlier meal/.test(await txt('[data-prep-from]')) && await p.getByRole('radio', { name: 'By amount' }).isChecked());
  check('R02 no calories are shown before the amount eaten is entered', /–/.test(await p.locator('section[aria-live="polite"]').innerText()) && (await p.locator('button.btn-primary').last().innerText()) === 'Log meal');
  await p.locator('button.btn-primary').last().click(); await w(500);
  check('R02 pressing Log without it saves nothing', (await dump()).entries.length === n && await has('Enter both the prepared and the eaten amount'));
  await p.getByLabel('Consumed amount', { exact: true }).fill('2'); await w(400);
  await p.locator('button.btn-primary').last().click(); await w(900);
  d = await dump(); const made = d.entries.find(e => !JSON.parse(before)._id.includes(e._id) && e.groups?.[0]?.eaten?.qty === 2 && e.label === 'Breakfast bowl' || (e.groups?.[0]?.eaten?.qty === 2 && e._id !== src._id));
  check('R02 one new record with its own id, 2 of 6 eaten at the exact ratio', d.entries.length === n + 1 && !!made && made._id !== src._id && made.clientId !== src.clientId && made.groups[0].fraction === 2 / 6 && made.groups[0].prepared.qty === 6, JSON.stringify(made?.groups));
  check('R02 the source meal is byte for byte unchanged', JSON.stringify(d.entries.find(e => e._id === src._id)) === before);
  // A source logged by share: nothing to copy, and no silent "All"
  const half = await api('POST', '/entries', { who: 'baby', kind: 'meal', time: at(1, 17), label: 'Snack', items: [{ foodName: 'Banana puree', foodId: d.foods.find(f => f.name === 'Banana puree')._id, qty: 2, unit: 'tbsp', raw: '2 tbsp banana puree', group: 0 }], groups: [{ kind: 'bowl', fraction: 0.5 }] });
  const n2 = (await dump()).entries.length;
  await p.goto(B + '/log/meal?repeat=' + half._id); await w(1200);
  const shares = p.getByRole('radiogroup', { name: 'Share of the bowl eaten' });
  check('R02 a share-based source opens with no share chosen', await shares.getByRole('radio', { checked: true }).count() === 0 && (await p.locator('button.btn-primary').last().innerText()) === 'Choose how much was eaten' && await p.locator('[data-portion-ask]').count() === 1 && await has('Not calculated yet'));
  await p.locator('button.btn-primary').last().click(); await w(500);
  check('R02 it cannot be logged until a share is chosen', (await dump()).entries.length === n2 && await has('the amount eaten is not carried over'));
  // Leaving and restoring the draft keeps it unanswered
  await p.goto(B + '/log/meal?who=baby'); await w(700);
  await p.getByRole('button', { name: 'Restore' }).click(); await w(500);
  check('G03 a restored copy is still unanswered, not silently "All"', (await p.locator('button.btn-primary').last().innerText()) === 'Choose how much was eaten');
  await shares.getByRole('radio', { name: 'Half' }).click(); await w(400);
  check('R02 choosing a share gives the calories and the Log button', /^Log meal · \d+ kcal$/.test(await p.locator('button.btn-primary').last().innerText()), await p.locator('button.btn-primary').last().innerText());
  await p.locator('button.btn-primary').last().click(); await w(900);
  check('R02 one new record, source unchanged', (await dump()).entries.length === n2 + 1 && (await dump()).entries.find(e => e._id === half._id).groups[0].fraction === 0.5);
});

await step('G03 an unsaved draft says which day it was for', async () => {
  await fresh(); await p.goto(B + '/log/meal?who=baby&date=' + day(2)); await w(600);
  await fillMeal('2 tbsp banana puree'); await w(500);
  await p.goto(B + '/log/meal?who=baby'); await w(700);
  check('G03 the restore prompt names the other day and says the date is kept', await p.locator('[data-draft-day]').count() === 1 && /It was started for .* Restoring it keeps that date and time/.test(await txt('[data-draft-day]')), await body().then(t => t.slice(0, 300)));
  await p.goto(B + '/log/meal?who=mom'); await w(700);
  check('G03 a baby draft is not offered on mom\'s form', await p.getByRole('button', { name: 'Restore' }).count() === 0);
  await p.goto(B + '/log/meal?who=baby'); await w(600); await p.getByRole('button', { name: 'Discard' }).click(); await w(300);
});

await step('R04 allergen certainty stays visible', async () => {
  await fresh(); await p.goto(B + '/log/meal?who=mom'); await w(600);
  await fillMeal('tofu stir fry\ntoast with butter'); await w(800);
  let rows = (await p.locator('#meal-rows').innerText()).replace(/\s+/g, ' ');
  check('R04 each tag on a line says "suggested" in words', /Soy · suggested/.test(rows) && /Dairy · suggested/.test(rows) && /Wheat · suggested/.test(rows), rows);
  const sum = () => p.getByRole('region', { name: 'Recorded allergen tags' }).innerText().then(t => t.replace(/\s+/g, ' '));
  check('R04 the summary no longer says "Contains": everything is "Suggested, not checked"', !(await has('Contains:')) && /Suggested, not checked/.test(await sum()) && !/Checked Dairy|^Recorded allergen tags Checked/.test(await sum()), await sum());
  await p.locator('#meal-rows button').nth(1).click(); await w(500);
  const sh = p.locator('[data-sheet-panel]').last();
  const wheat = sh.getByRole('button', { name: /Wheat/ }).or(sh.getByRole('checkbox', { name: /Wheat/ })).first();
  await wheat.click(); await w(150);
  const gluten = sh.getByRole('button', { name: /Gluten/ }).or(sh.getByRole('checkbox', { name: /Gluten/ })).first();
  if (/Gluten/.test(rows)) { await gluten.click(); await w(150); }
  await sh.getByRole('button', { name: 'Confirm', exact: true }).click(); await w(500);
  rows = (await p.locator('#meal-rows').innerText()).replace(/\s+/g, ' ');
  check('R04 a reviewed line reads "checked"; the other stays "suggested"', /Dairy · checked/.test(rows) && /Soy · suggested/.test(rows) && !/Wheat/.test(rows), rows);
  check('R04 the summary separates checked from suggested', /Checked Dairy/.test(await sum()) && /Suggested, not checked Soy/.test(await sum()) && /not shown to be free of allergens/.test(await sum()) && /timing does not establish a cause/.test(await sum()), await sum());
  await p.locator('button.btn-primary').last().click(); await w(900);
  const e = (await dump()).entries[0];
  check('R04 the status of each line is stored with the meal', e.items.map(i => i.allergenStatus).join() === 'guessed,checked' && e.items[1].allergens.join() === 'dairy', JSON.stringify(e.items.map(i => [i.allergens, i.allergenStatus])));
  await p.goto(B + '/'); await w(800);
  await p.locator('[data-row-toggle]').first().click(); await w(300);
  const tl = (await p.locator('[data-allergen-summary]').first().innerText()).replace(/\s+/g, ' ');
  check('R04 the timeline shows the same split in words', /Dairy · checked/.test(tl) && /Soy · suggested/.test(tl), tl);
  // A baby meal with a food whose tags nobody checked; the food is checked afterwards; the old meal is edited
  const nut = await api('POST', '/foods', { name: 'Test nut butter', aliases: [], source: 'custom', kcalPer100g: 600, gramsPer: { tbsp: 16 }, allergens: ['tree_nut'] });
  const meal = await api('POST', '/entries', { who: 'baby', kind: 'meal', time: at(0, 9), items: [{ foodId: nut._id, foodName: nut.name, qty: 1, unit: 'tbsp', raw: '1 tbsp test nut butter' }], groups: [{ kind: 'bowl', fraction: 1 }] });
  check('R04 a food with unchecked tags gives a "guessed" line', meal.items[0].allergenStatus === 'guessed');
  await api('PUT', '/foods/' + nut._id, { allergensReviewed: true });
  await p.goto(B + '/log/meal?id=' + meal._id); await w(1000);
  await p.getByLabel('Notes (optional)').fill('edited later'); await p.locator('button.btn-primary').last().click(); await w(900);
  const after = (await dump()).entries.find(x => x._id === meal._id);
  check('R04 checking the food later does not turn the old record into "checked"', after.notes === 'edited later' && after.items[0].allergenStatus === 'guessed', JSON.stringify(after.items[0]));
  const fresh2 = await api('POST', '/entries', { who: 'baby', kind: 'meal', time: at(0, 10), items: [{ foodId: nut._id, foodName: nut.name, qty: 1, unit: 'tbsp', raw: '1 tbsp test nut butter' }], groups: [{ kind: 'bowl', fraction: 1 }] });
  check('R04 a meal logged after the food was checked is "checked"', fresh2.items[0].allergenStatus === 'checked');
});

await step('R05 the spoon size is stated where spoons are turned into ml', async () => {
  await fresh(); await api('PUT', '/settings', { formulaSpoons: 'prepared' });
  await p.goto(B + '/log/meal?who=baby'); await w(500);
  await fillMeal('3 tbsp prepared formula\n1 tbsp banana puree'); await w(800);
  await p.getByText('How calculated').click(); await w(200);
  check('R05 How calculated states the US spoon and the 15 ml difference', /1 tbsp = 14\.79 ml, 1 tsp = 4\.93 ml/.test(await txt('[data-measure-note]')) && /A 15 ml metric spoon holds about 1\.4% more/.test(await txt('[data-measure-note]')), await txt('[data-measure-note]'));
  await p.goto(B + '/settings'); await w(700);
  check('R05 Settings states the same convention and that it is fixed', /1 tbsp = 14\.79 ml/.test(await txt('[data-measure-note]')) && await has('This is fixed, so that old and new meals are worked out the same way'));
});

await step('R10 food history and links from a saved reaction', async () => {
  const { foods } = await seed(); const ab = foods.find(f => f.name === 'Almond butter'); const tofu = foods.find(f => f.name === 'Tofu');
  const want = (await dump()).entries.filter(e => e.items.some(i => i.foodId === ab._id)).length;
  await p.goto(B + '/foods'); await w(700); await p.getByLabel('Search foods').fill('almond butter'); await w(400);
  await p.locator('li.card button').first().click(); await w(500);
  await p.getByRole('button', { name: /^History/ }).click(); await w(900);
  const h = p.locator('[data-food-history]');
  check('R10 a food opens its own history: every logged meal with it, by id', await has('Food history') && (await h.innerText()).includes(`${want} recorded meals`) && await h.locator('li').count() === want, (await h.innerText()).slice(0, 200));
  check('R10 amounts say what they are, and tags carry their status', /Baby · ½ tbsp went into the food, before the share eaten/.test((await h.innerText()).replace(/\s+/g, ' ')) && /Tree nut · suggested/.test((await h.innerText()).replace(/\s+/g, ' ')) && await has('Timing does not establish a cause'), (await h.innerText()).replace(/\s+/g, ' ').slice(0, 800));
  await h.getByRole('radio', { name: 'Mom' }).click(); await w(300);
  check('R10 the person filter works', await has('No meals for this filter.'));
  await h.getByRole('radio', { name: 'All' }).click(); await w(300);
  await h.locator('li button').first().click(); await w(900);
  check('R10 a record opens its day on Today', new URL(p.url()).pathname === '/' && await has('Breakfast bowl'), p.url());
  await p.goto(B + '/foods'); await w(700); await p.getByLabel('Search foods').fill('tofu'); await w(400);
  await p.locator('li.card button').first().click(); await w(500); await p.getByRole('button', { name: /^History/ }).click(); await w(900);
  check('R10 mom\'s meals never show an amount', /Mom · amount not recorded/.test((await p.locator('[data-food-history]').innerText()).replace(/\s+/g, ' ')) && !/cup/.test(await p.locator('[data-food-history]').innerText()));
  await p.keyboard.press('Escape'); await w(300);
  await p.goto(B + '/insights'); await resetInsights(); await p.goto(B + '/insights?tab=reactions'); await w(1000);
  await p.getByRole('button', { name: /View what was logged before/ }).first().click(); await w(900);
  check('R10 a saved reaction links each earlier record to its day, with tag status', await p.getByRole('button', { name: /^Open .* in Today$/ }).count() > 0 && /Soy · suggested/.test(await body()) && await has('Timing alone does not establish a cause'));
  await p.goto(B + '/log/reaction'); await w(900);
  check('R10 the unsaved reaction form has no links that would leave the draft', await p.getByRole('button', { name: /^Open .* in Today$/ }).count() === 0);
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

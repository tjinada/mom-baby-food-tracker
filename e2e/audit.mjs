// Touch-target, contrast, overflow and label audit over every screen and sheet. Simulated viewports only.
import { chromium } from 'playwright';
import { B, seed, api } from './seed.mjs';
await seed();
{ const b = await api('POST', '/batches', { name: 'Oatmeal with banana', preparedAt: new Date().toISOString(), items: [{ raw: '4 tbsp banana puree', foodName: 'Banana puree', qty: 4, unit: 'tbsp' }, { raw: '4 tbsp rice cereal', foodName: 'Rice cereal, infant, dry', qty: 4, unit: 'tbsp' }], yield: { qty: 8, unit: 'tbsp' } }); await api('POST', `/batches/${b._id}/portions`, { qty: 2, time: new Date().toISOString() }); }
const repeatId = (await api('GET', '/_dump')).entries.find(e => e.label === 'Breakfast bowl' && e.groups?.[0]?.prepared)?._id;
const rx = (await api('GET', '/reactions'))[0]; const meal = (await api('GET', '/meals/saved'))[0];
const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const totals = { small: 0, contrast: 0, overflow: 0, unlabeled: 0 }; const seen = new Set();
const inspect = () => {
  const lum = ([r, g, bl]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(bl); };
  const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return [0, 0, 0, 0]; const v = m[1].split(/[, /]+/).map(Number); return [v[0], v[1], v[2], v[3] === undefined ? 1 : v[3]]; };
  const over = (fg, bg) => { const a = fg[3]; return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a), 1]; };
  const bgOf = (el) => { const stack = []; for (let e = el; e; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c[3] > 0) { stack.push(c); if (c[3] === 1) break; } } let base = stack.length && stack[stack.length - 1][3] === 1 ? stack.pop() : parse(getComputedStyle(document.body).backgroundColor); if (base[3] < 1) base = [255, 255, 255, 1]; while (stack.length) base = over(stack.pop(), base); return base; };
  const visible = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && !e.closest('[inert]') && !e.closest('[aria-hidden=true]'); };
  const out = { small: [], contrast: [], overflow: [], unlabeled: [] };
  const vw = document.documentElement.clientWidth;
  if (document.documentElement.scrollWidth > vw) out.overflow.push('page ' + document.documentElement.scrollWidth);
  for (const e of document.querySelectorAll('button,a[href],input:not([type=hidden]),select,textarea,summary,[role=radio],[role=checkbox],[role=switch]')) {
    if (!visible(e) || e.closest('.sr-only') || e.classList.contains('hidden')) continue;
    let r = e.getBoundingClientRect();
    if ((e.type === 'checkbox' || e.type === 'radio') && e.closest('label')) r = e.closest('label').getBoundingClientRect();
    const name = (e.getAttribute('aria-label') || e.labels?.[0]?.innerText || e.innerText || e.placeholder || e.title || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    if (r.width < 43.5 || r.height < 43.5) { const inline = e.tagName === 'A' && getComputedStyle(e).display === 'inline'; if (!inline) out.small.push(`${e.tagName.toLowerCase()} "${name}" ${Math.round(r.width)}x${Math.round(r.height)}`); }
    if (!name && !e.getAttribute('aria-labelledby')) out.unlabeled.push(`${e.tagName.toLowerCase()}.${String(e.className).slice(0, 40)}`);
    if (r.right > vw + 1 && !e.closest('.overflow-x-auto')) out.overflow.push(`${e.tagName.toLowerCase()} "${name}" right ${Math.round(r.right)}`);
  }
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n.textContent.trim(); const e = n.parentElement; if (!t || !e || !visible(e) || e.closest('.sr-only') || e.closest('svg') || e.closest('[disabled]')) continue;
    const s = getComputedStyle(e); if (parseFloat(s.opacity) < 1) continue;
    const bg = bgOf(e); const fg = over(parse(s.color), bg); const l1 = lum(fg), l2 = lum(bg); const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    const size = parseFloat(s.fontSize); const bold = parseInt(s.fontWeight) >= 700; const need = size >= 24 || (size >= 18.66 && bold) ? 3 : 4.5;
    if (ratio < need) out.contrast.push(`"${t.slice(0, 30)}" ${ratio.toFixed(2)} (${Math.round(size)}px) ${s.color} on rgb(${bg.slice(0, 3).map(Math.round)})`);
  }
  // placeholder contrast is advisory; inputs' own text is covered above
  return out;
};
for (const scheme of ['dark', 'light']) for (const width of [320, 375, 390, 430]) {
  if (scheme === 'light' && width !== 320 && width !== 390) continue;
  const p = await (await b.newContext({ viewport: { width, height: 800 }, colorScheme: scheme, timezoneId: 'America/Toronto' })).newPage(); p.setDefaultTimeout(5000);
const fillMeal = async (t) => { const box = p.locator('#meal-text'); if (!(await box.isVisible())) await p.getByRole('button', { name: 'Paste or type a list' }).click(); await box.fill(t); };
  const w = (ms) => p.waitForTimeout(ms);
  const run = async (name) => { const r = await p.evaluate(inspect); for (const k of Object.keys(r)) for (const x of r[k]) { const key = `${k}|${x.replace(/\d+x\d+|right \d+|page \d+/, '')}|${scheme}`; totals[k]++; if (!seen.has(key)) { seen.add(key); console.log(`${k.toUpperCase()} [${scheme} ${width}] ${name}: ${x}`); } } };
  const go = async (u, name, after) => { try { await p.goto(B + u); await w(800); if (after) { await after(); await w(500); } await run(name); } catch (e) { console.log(`ERROR ${name} [${scheme} ${width}]: ${String(e).split('\n')[0]}`); } };
  await go('/', 'today');
  await go('/', 'quick-log', () => p.getByRole('navigation').getByRole('button', { name: /Log/ }).click());
  await go('/log/milk?type=breast_milk', 'milk');
  await go('/log/milk?type=formula', 'formula');
  await go('/log/milk?type=nursing', 'nursing');
  await go(`/log/meal?who=baby&saved=${meal._id}`, 'solid-meal');
  await go('/log/meal?who=baby', 'meal-typed', async () => { await fillMeal('3.5 tbsp formula\n2 tbsp mystery stew\n120 ml breast milk\n1 tbsp banana puree'); });
  await go('/log/meal?who=baby', 'line-sheet', async () => { await fillMeal('2 tbsp mystery stew'); await w(500); await p.getByRole('button', { name: /mystery stew/ }).click(); });
  await go('/log/meal?who=mom', 'mom-meal', async () => { await fillMeal('0.5 cup tofu\n1 tbsp peanut butter'); });
  await go('/log/reaction', 'reaction');
  await go(`/log/reaction?id=${rx._id}`, 'reaction-edit');
  await go('/insights', 'insights');
  await go('/insights?tab=reactions', 'insights-reactions');
  await go('/insights?tab=reactions', 'insights-reactions-filter', () => p.getByRole('button', { name: /Filter reactions/ }).click());
  await go('/insights', 'insights-info', () => p.getByRole('button', { name: 'How the average daily calories are worked out' }).click());
  await go('/insights', 'insights-options', () => p.getByRole('button', { name: /^Display options/ }).click());
  await go('/insights', 'insights-table', async () => { await p.getByRole('button', { name: /^Display options/ }).click(); await p.getByRole('button', { name: 'View data table' }).click(); });
  await go('/insights', 'insights-feeding', () => p.locator('[data-feeding-row]').click());
  await go('/insights', 'insights-day-details', () => p.locator('[data-day-strip] button[aria-expanded]').click());
  await go('/insights', 'insights-line', () => p.getByLabel('Trend metric').selectOption('kcalPerSolidMeal'));
  await go('/insights', 'insights-custom', () => p.getByLabel('Date range').selectOption('custom'));
  await go('/insights?tab=growth', 'growth-menu', () => p.getByRole('button', { name: /^Actions for the measurement/ }).first().click());
  await go('/insights?tab=growth', 'growth');
  await go('/insights?tab=growth&add=1', 'growth-add');
  await go('/insights/report', 'report');
  await go('/batches', 'batches');
  await go('/batches', 'batch-portion', () => p.getByRole('button', { name: 'Log a portion' }).click());
  await go('/foods', 'foods');
  await go('/foods', 'food-edit', () => p.getByRole('button', { name: /^Almond butter/ }).click());
  await go('/foods', 'food-add', () => p.getByRole('button', { name: 'Add food' }).click());
  await go('/foods', 'scan', () => p.getByRole('button', { name: 'Scan a package' }).click());
  await go('/foods', 'usda', async () => { await p.getByLabel('Search foods').fill('oat'); await p.getByRole('button', { name: /Search USDA/ }).click(); });
  await go('/foods?tab=meals', 'saved-meals');
  await go('/foods?tab=meals', 'saved-meal-edit', () => p.getByRole('button', { name: /^Edit / }).first().click());
  // Workflow audit (V2.3) states
  const pk = () => p.locator('[data-sheet-panel]').last();
  const openPicker = async (q) => { await p.getByRole('button', { name: 'Add ingredients', exact: true }).first().click(); await w(500); await pk().getByPlaceholder('Search your foods').fill(q); await w(400); };
  await go('/log/meal?who=baby', 'picker-no-match', () => openPicker('Example new pouch'));
  await go('/log/meal?who=baby', 'picker-manual', async () => { await openPicker('Example new pouch'); await pk().locator('[data-missing-action="manual"]').click(); });
  await go('/log/meal?who=baby', 'picker-usda-review', async () => { await openPicker('quinoa'); await pk().locator('[data-missing-action="usda"]').click(); await w(900); await pk().getByRole('button', { name: /^OATMEAL/ }).click(); await w(800); await pk().getByText('View source details').click(); });
  await go('/log/meal?who=baby', 'picker-draft-line', async () => { await openPicker('mystery mash'); await pk().locator('[data-missing-action="draft"]').click(); });
  await go(`/log/meal?repeat=${repeatId}`, 'repeat-draft');
  await go('/foods', 'food-history', async () => { await p.getByRole('button', { name: /^Almond butter/ }).click(); await w(500); await p.getByRole('button', { name: /^History/ }).click(); await w(700); });
  await go('/insights/report', 'report-custom', () => p.getByLabel('Date range').selectOption('custom'));
  await go('/insights?tab=reactions', 'reaction-exposures', () => p.getByRole('button', { name: /View what was logged before/ }).first().click());
  await go('/settings', 'settings');
  await p.close();
}
console.log('totals', totals); await b.close();

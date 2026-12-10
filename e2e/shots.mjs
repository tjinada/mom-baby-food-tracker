import { chromium } from 'playwright';
import { B, seed, api } from './seed.mjs';
const scheme = process.argv[2] || 'dark'; const width = Number(process.argv[3] || 390); const only = process.argv[4];
await seed();
const rx = (await api('GET', '/reactions'))[0];
const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const ctx = await b.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 2, colorScheme: scheme, timezoneId: 'America/Toronto' });
const p = await ctx.newPage(); p.setDefaultTimeout(8000);
const errs = []; p.on('pageerror', e => errs.push(String(e))); p.on('console', m => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errs.push(m.text()));
const w = ms => p.waitForTimeout(ms);
const fillMeal = async (t) => { const box = p.locator('#meal-text'); if (!(await box.isVisible())) await p.getByRole('button', { name: 'Paste or type a list' }).click(); await box.fill(t); };
const shot = async (name, full = true) => { const over = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); if (over > 0) console.log(`OVERFLOW ${name}: ${over}px`); await p.screenshot({ path: `./shots/${scheme}-${width}-${name}.png`, fullPage: full }); console.log('shot', name); };
const pages = {
  '01-today': async () => { await p.goto(B + '/'); await w(900); await shot('01-today'); },
  '02-quick-log': async () => { await p.goto(B + '/'); await w(600); await p.getByRole('button', { name: /^Log/ }).first().click(); await w(500); await shot('02-quick-log', false); },
  '03-milk': async () => { await p.goto(B + '/log/milk?type=breast_milk'); await w(800); await shot('03-milk'); },
  '04-formula': async () => { await p.goto(B + '/log/milk?type=formula'); await w(800); await shot('04-formula'); },
  '05-nursing': async () => { await p.goto(B + '/log/milk?type=nursing'); await w(800); await shot('05-nursing'); },
  '06-solid-meal': async () => { const m = (await api('GET', '/meals/saved'))[0]; await p.goto(B + `/log/meal?who=baby&saved=${m._id}`); await w(1200); await shot('06-solid-meal'); },
  '07-saved-meals': async () => { await p.goto(B + '/foods?tab=meals'); await w(800); await shot('07-saved-meals'); },
  '08-food-library': async () => { await p.goto(B + '/foods'); await w(800); await shot('08-food-library', false); },
  '09-add-food': async () => { await p.goto(B + '/foods'); await w(600); await p.getByRole('button', { name: 'Add food' }).click(); await w(500); await p.getByLabel('Name', { exact: true }).fill('Oat and banana pouch'); await p.getByLabel('Calories', { exact: true }).fill('70'); await p.getByLabel('Unit').selectOption('pouch'); await p.getByLabel(/That amount weighs/).fill('113'); await w(300); await shot('09-add-food', false); },
  '10-mom-meal': async () => { await p.goto(B + '/log/meal?who=mom'); await w(600); await fillMeal('0.5 cup tofu\n1 cup rice\n1 tbsp peanut butter'); await w(900); await shot('10-mom-meal'); },
  '11-reaction': async () => { await p.goto(B + '/log/reaction'); await w(900); await shot('11-reaction'); },
  '12-exposure': async () => { await p.goto(B + `/log/reaction?id=${rx._id}`); await w(1200); await shot('12-exposure'); },
  '13-insights': async () => { await p.goto(B + '/insights'); await w(1000); await shot('13-insights'); },
  '14-reactions': async () => { await p.goto(B + '/insights?tab=reactions'); await w(900); await shot('14-reactions'); },
  '15-growth': async () => { await p.goto(B + '/insights?tab=growth'); await w(900); await shot('15-growth'); },
  '16-settings': async () => { await p.goto(B + '/settings'); await w(900); await shot('16-settings'); },
  '17-report': async () => { await p.goto(B + '/insights/report'); await w(1200); await shot('17-report'); },
  '18-scan': async () => { await p.goto(B + '/foods'); await w(600); await p.getByRole('button', { name: 'Scan a package' }).click(); await w(600); await shot('18-scan', false); },
};
for (const [k, fn] of Object.entries(pages)) { if (only && !k.includes(only)) continue; try { await fn(); } catch (e) { console.log('FAIL', k, String(e).split('\n')[0]); await p.screenshot({ path: `./shots/FAIL-${k}.png` }); } }
console.log('errors:', errs.length ? errs.slice(0, 8) : 'none');
await b.close();

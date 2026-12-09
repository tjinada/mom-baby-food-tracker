// Fictional demo data for the local mock server only. Never run against the live site.
export const B = 'http://localhost:5099';
const api = async (m, u, body) => { const r = await fetch(B + '/api' + u, { method: m, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); if (r.status === 204) return; const j = await r.json(); if (!r.ok) throw new Error(`${m} ${u} ${r.status} ${JSON.stringify(j)}`); return j.data; };
export { api };
export const at = (daysAgo, h, min = 0) => { const d = new Date(); d.setDate(d.getDate() - daysAgo); d.setHours(h, min, 0, 0); return d.toISOString(); };
export const day = (daysAgo) => { const d = new Date(); d.setDate(d.getDate() - daysAgo); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export async function seed({ today = true } = {}) {
  await api('POST', '/_reset');
  await api('PUT', '/settings', { babyName: 'Kai', birthDate: '2026-01-27', dailyKcalTarget: 850, showKcalTarget: true, reactionWindowHours: { min: 2, max: 48 } });
  const foods = await api('GET', '/foods');
  const f = (n) => foods.find((x) => x.name === n);
  const bm = f('Breast milk'), fm = f('Formula, mixed'), rc = f('Rice cereal, infant, dry'), ab = f('Almond butter'), bp = f('Banana puree'), yo = f('Whole milk yogurt, plain'), sp = f('Sweet potato puree'), tofu = f('Tofu'), egg = f('Egg, scrambled');
  const it = (food, qty, unit, group) => ({ foodId: food._id, foodName: food.name, qty, unit, raw: `${qty} ${unit} ${food.name}`, ...(group !== undefined ? { group } : {}) });
  const bottle = (d, h, food, ml, type, offered) => api('POST', '/entries', { who: 'baby', kind: 'meal', time: at(d, h), items: [it(food, ml, 'ml', 0)], groups: [{ kind: 'separate', fraction: 1 }], feed: { type, unit: 'ml', ...(offered ? { offered } : {}) } });
  const bowl = (d, h, label, eaten, items) => api('POST', '/entries', { who: 'baby', kind: 'meal', time: at(d, h), label, items: items.map((x) => ({ ...x, group: 0 })), groups: [{ kind: 'bowl', fraction: eaten / 6, prepared: { qty: 6, unit: 'tbsp' }, eaten: { qty: eaten, unit: 'tbsp' } }] });
  const mom = (d, h, label, items) => api('POST', '/entries', { who: 'mom', kind: 'meal', time: at(d, h), label, items, fractionEaten: 1 });
  const first = today ? 0 : 1;
  for (let d = 9; d >= first; d--) {
    if (d === 6) continue; // a day with no logs at all
    await bottle(d, 6, bm, 120 + (d % 3) * 10, 'breast_milk');
    await bowl(d, 8, 'Breakfast bowl', d % 2 ? 4 : 5, [it(rc, 2, 'tbsp'), it(fm, 3.5, 'tbsp'), it(ab, 0.5, 'tbsp'), it(bp, 1, 'tbsp')]);
    await bottle(d, 11, bm, 110, 'breast_milk');
    if (d !== 3) await bowl(d, 13, 'Lunch', 3 + (d % 3), [it(sp, 3, 'tbsp'), it(yo, 2, 'tbsp'), it(egg, 1, 'tbsp')]);
    await bottle(d, 16, fm, 90, 'formula', 120);
    if (d % 4 !== 1) await bottle(d, 19, bm, 130, 'breast_milk');
    await mom(d, 12, 'Lunch', [it(tofu, 0.5, 'cup'), it(f('Rice, cooked'), 1, 'cup')]);
  }
  // an unknown-calorie item three days ago, saved knowingly
  await api('POST', '/entries', { who: 'baby', kind: 'meal', time: at(3, 13), label: 'Lunch out', items: [{ foodName: 'Vegetable soup', qty: 4, unit: 'tbsp', raw: '4 tbsp vegetable soup', group: 0 }], groups: [{ kind: 'bowl', fraction: 0.5 }], acknowledgeUnknown: true });
  await api('POST', '/entries', { who: 'baby', kind: 'nursing', time: at(first, 21), items: [], nursing: { side: 'left', minutes: 12 } });
  await api('POST', '/reactions', { time: at(first + 1, 15, 30), types: ['hives', 'fussiness'], severity: 2, notes: 'Small patches on the tummy, gone by bedtime.' });
  await api('POST', '/reactions', { time: at(5, 10), types: ['vomiting'], severity: 3 });
  for (const [d, kg, cm] of [[34, 6.52, 66], [20, 6.71, undefined], [6, 6.9, 67.5]]) await api('POST', '/growth', { date: day(d), weightKg: kg, ...(cm ? { lengthCm: cm } : {}) });
  await api('POST', '/meals/saved', { name: 'Morning cereal bowl', who: 'baby', text: '2 tbsp rice cereal\n3.5 tbsp prepared formula\n0.5 tbsp almond butter\n1 tbsp banana puree', yield: { qty: 6, unit: 'tbsp' } });
  await api('POST', '/meals/saved', { name: 'Sweet potato and yogurt', who: 'baby', text: '3 tbsp sweet potato puree\n2 tbsp yogurt' });
  await api('POST', '/meals/saved', { name: 'Tofu rice bowl', who: 'mom', text: '0.5 cup tofu\n1 cup rice' });
  await api('PUT', `/foods/${ab._id}`, { favorite: true });
  return { foods };
}

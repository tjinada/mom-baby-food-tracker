import { afterEach, describe, expect, it, vi } from 'vitest';

// No database and no network: the key comes from the environment and fetch is replaced.
process.env.XAI_API_KEY = 'test-key';
const { readLabel } = await import('../src/modules/foods/label.service.js');

const IMG = ['data:image/png;base64,AAAA'];
const reply = (over: Record<string, unknown> = {}) =>
  new Response(
    JSON.stringify({
      output_text: JSON.stringify({
        name: 'Veggie Beef Bolognese & Pasta', brand: 'Baby Gourmet', servingText: 'Per 1 pouch (128 mL)', servingGrams: 128,
        kcalPerServing: 120, kcalPer100g: null, ingredients: 'Water, organic tomato. Contains: Wheat.', allergens: ['wheat'], barcode: null, ...over,
      }),
    }),
    { status: 200 },
  );

afterEach(() => vi.unstubAllGlobals());

describe('label photo reading', () => {
  it('keeps a pouch in ml as a volume: no grams and no per-100 g figure are invented', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply()));
    const p = await readLabel(IMG);
    expect(p).toMatchObject({ kcalPerServing: 120, servingMl: 128, source: 'label' });
    expect(p.servingGrams).toBeUndefined();
    expect(p.kcalPer100g).toBeUndefined();
  });

  it('leaves the name empty when the photo does not show one', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply({ name: null, brand: null })));
    expect((await readLabel(IMG)).name).toBe('');
  });

  it('tries once more when the connection to Grok drops', async () => {
    const f = vi.fn().mockRejectedValueOnce(new TypeError('fetch failed')).mockResolvedValueOnce(reply());
    vi.stubGlobal('fetch', f);
    expect((await readLabel(IMG)).kcalPerServing).toBe(120);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('tries once more on a 5xx answer, then explains if it still fails', async () => {
    const f = vi.fn(async () => new Response('bad gateway', { status: 502 }));
    vi.stubGlobal('fetch', f);
    await expect(readLabel(IMG)).rejects.toMatchObject({ statusCode: 503 });
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('says so plainly when Grok cannot be reached at all', async () => {
    const f = vi.fn().mockRejectedValue(new TypeError('fetch failed'));
    vi.stubGlobal('fetch', f);
    await expect(readLabel(IMG)).rejects.toThrow(/Could not reach Grok/);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('does not retry a timeout', async () => {
    const f = vi.fn().mockRejectedValue(Object.assign(new Error('timed out'), { name: 'TimeoutError' }));
    vi.stubGlobal('fetch', f);
    await expect(readLabel(IMG)).rejects.toThrow(/took too long/);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('keeps the two columns of a formula tin apart: per 100 g is the powder, per 100 ml is the mixed formula', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply({ name: 'Rice Infant Formula', brand: 'Modilac', servingText: null, servingGrams: null, kcalPerServing: null, kcalPer100g: 504, kcalPer100ml: 68, isInfantFormula: true, form: 'powder', scoopGrams: null })));
    const p = await readLabel(IMG);
    expect(p).toMatchObject({ kcalPer100g: 504, kcalPer100ml: 68, category: 'formula', prep: 'powder' });
    expect(p.kcalPerServing).toBeUndefined();
    expect(p.servingGrams).toBeUndefined();
  });
});

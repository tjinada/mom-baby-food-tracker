import { afterEach, describe, expect, it, vi } from 'vitest';
import { searchUsda } from '../src/modules/foods/usda.service.js';

// No database and no network: fetch is replaced.
const hit = () => new Response(JSON.stringify({ foods: [{ fdcId: 1, description: 'Chicken, ground, cooked', dataType: 'SR Legacy', foodNutrients: [{ nutrientId: 1008, unitName: 'KCAL', value: 189 }] }] }), { status: 200 });
afterEach(() => vi.unstubAllGlobals());

describe('USDA lookups', () => {
  it('tries again when USDA answers 400 for a request that is fine', async () => {
    const f = vi.fn().mockResolvedValueOnce(new Response('', { status: 400 })).mockResolvedValueOnce(hit());
    vi.stubGlobal('fetch', f);
    expect(await searchUsda('Chicken')).toEqual([{ fdcId: 1, description: 'Chicken, ground, cooked', dataType: 'SR Legacy', brandOwner: undefined, kcalPer100g: 189 }]);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('tries again after a 5xx or a dropped connection', async () => {
    const f = vi.fn().mockRejectedValueOnce(new TypeError('fetch failed')).mockResolvedValueOnce(new Response('', { status: 503 })).mockResolvedValueOnce(hit());
    vi.stubGlobal('fetch', f);
    expect((await searchUsda('Chicken')).length).toBe(1);
    expect(f).toHaveBeenCalledTimes(3);
  });

  it('gives up after three tries and says it is on the USDA side', async () => {
    const f = vi.fn(async () => new Response('', { status: 400 }));
    vi.stubGlobal('fetch', f);
    await expect(searchUsda('Chicken')).rejects.toMatchObject({ statusCode: 503, message: expect.stringMatching(/after several tries \(400\)/) });
    expect(f).toHaveBeenCalledTimes(3);
  });

  it('does not retry the rate limit, and explains the demo key', async () => {
    const f = vi.fn(async () => new Response('{}', { status: 429 }));
    vi.stubGlobal('fetch', f);
    await expect(searchUsda('Chicken')).rejects.toMatchObject({ statusCode: 429, message: expect.stringMatching(/hourly limit/) });
    expect(f).toHaveBeenCalledTimes(1);
  });
});

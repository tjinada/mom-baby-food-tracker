import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createApp } from '../src/app.js';
import { seedBuiltinFoods } from '../src/modules/foods/food.model.js';

let mongo: MongoMemoryServer;
const app = createApp();

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
}, 120000);

afterAll(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});

beforeEach(async () => {
  await mongoose.connection.db!.dropDatabase();
  await seedBuiltinFoods();
});

const MORNING = '1 tbsp rice cereal\n3.5 tbsp prepared formula\n1 tbsp almond butter\n1 tbsp water\n1 tbsp banana puree';

describe('API', () => {
  it('defaults settings to an 850 kcal target', async () => {
    const res = await request(app).get('/api/settings').expect(200);
    expect(res.body.data.dailyKcalTarget).toBe(850);
    const put = await request(app).put('/api/settings').send({ babyName: 'Ari', dailyKcalTarget: 900 }).expect(200);
    expect(put.body.data).toMatchObject({ babyName: 'Ari', dailyKcalTarget: 900 });
  });

  it('parses a pasted meal into foods with calories', async () => {
    const res = await request(app).post('/api/meals/parse').send({ text: MORNING }).expect(200);
    const lines = res.body.data;
    expect(lines).toHaveLength(5);
    expect(lines.every((l: { kcal?: number }) => typeof l.kcal === 'number')).toBe(true);
    expect(lines[2].allergens).toContain('tree_nut');
  });

  it('flags an unknown food and guesses its allergens', async () => {
    const res = await request(app).post('/api/meals/parse').send({ text: '2 tbsp miso soup' }).expect(200);
    expect(res.body.data[0].problem).toBe('no_food');
    expect(res.body.data[0].allergens).toContain('soy');
  });

  it('logs a baby meal, scales by fraction eaten, and sums the day', async () => {
    const foods = (await request(app).get('/api/foods')).body.data as Array<{ _id: string; name: string }>;
    const id = (n: string) => foods.find((f) => f.name === n)!._id;
    const time = new Date().toISOString();
    const entry = await request(app)
      .post('/api/entries')
      .send({
        who: 'baby',
        kind: 'meal',
        time,
        fractionEaten: 0.5,
        items: [
          { raw: '1 tbsp almond butter', foodId: id('Almond butter'), foodName: 'Almond butter', qty: 1, unit: 'tbsp' },
          { raw: '1 tbsp water', foodId: id('Water'), foodName: 'Water', qty: 1, unit: 'tbsp' },
          { raw: '2 tbsp mystery mush', foodName: 'mystery mush', qty: 2, unit: 'tbsp', kcal: 20 },
        ],
      })
      .expect(201);
    expect(entry.body.data.items[0].kcal).toBeCloseTo(98.2, 0);
    expect(entry.body.data.items[2]).toMatchObject({ kcal: 20, manualKcal: true });
    expect(entry.body.data.totalKcal).toBeCloseTo((98.2 + 20) / 2, 0);
    expect(entry.body.data.kcalStatus).toBe('complete');
    expect(entry.body.data.allergens).toEqual(['tree_nut']);

    // Direct nursing is recorded without calories: minutes are never converted
    const nursing = await request(app)
      .post('/api/entries')
      .send({ who: 'baby', kind: 'nursing', time, nursing: { side: 'left', minutes: 10 } })
      .expect(201);
    expect(nursing.body.data).toMatchObject({ totalKcal: 0, kcalStatus: 'unknown' });
    await request(app)
      .post('/api/entries')
      .send({ who: 'mom', kind: 'meal', time, items: [{ raw: 'tofu stir fry', foodName: 'tofu stir fry', qty: 1, unit: 'serving' }] })
      .expect(201);

    const from = new Date(Date.now() - 864e5).toISOString();
    const to = new Date(Date.now() + 864e5).toISOString();
    const day = await request(app).get('/api/summary/day').query({ from, to }).expect(200);
    expect(day.body.data.babyKcal).toBe(Math.round((98.2 + 20) / 2));
    expect(day.body.data.totals).toMatchObject({ status: 'partial', nursingSessions: 1, unknownItems: 1 });
    const mom = day.body.data.entries.find((e: { who: string }) => e.who === 'mom');
    expect(mom.allergens).toContain('soy');
  });

  it('rejects an empty meal', async () => {
    await request(app).post('/api/entries').send({ who: 'baby', kind: 'meal', time: new Date().toISOString(), items: [] }).expect(400);
  });

  it('logs a reaction and shows what was eaten in the look-back window', async () => {
    const tenHoursAgo = new Date(Date.now() - 10 * 36e5).toISOString();
    await request(app)
      .post('/api/entries')
      .send({ who: 'mom', kind: 'meal', time: tenHoursAgo, items: [{ raw: 'tofu', foodName: 'tofu', qty: 1, unit: 'serving' }] })
      .expect(201);
    await request(app)
      .post('/api/reactions')
      .send({ time: new Date().toISOString(), types: ['rash'], severity: 3, notes: 'cheeks' })
      .expect(201);
    const lb = await request(app).get('/api/reactions/lookback').expect(200);
    expect(lb.body.data.entries).toHaveLength(1);
  });

  it('refuses a baby meal with unknown calories until it is acknowledged', async () => {
    const body = { who: 'baby', kind: 'meal', time: new Date().toISOString(), items: [{ raw: '1 tbsp zzz', foodName: 'zzz', qty: 1, unit: 'tbsp' }] };
    const refused = await request(app).post('/api/entries').send(body).expect(400);
    expect(refused.body.message).toMatch(/no calories yet/);
    const saved = await request(app).post('/api/entries').send({ ...body, acknowledgeUnknown: true }).expect(201);
    expect(saved.body.data).toMatchObject({ totalKcal: 0, kcalStatus: 'unknown', unknownCount: 1 });
  });

  it('stores a repeated save once', async () => {
    const body = { who: 'mom', kind: 'meal', time: new Date().toISOString(), clientId: 'client-id-0001', items: [{ raw: 'toast', foodName: 'toast', qty: 1, unit: 'serving' }] };
    const a = await request(app).post('/api/entries').send(body).expect(201);
    const b = await request(app).post('/api/entries').send(body).expect(200);
    expect(b.body.data._id).toBe(a.body.data._id);
    const all = await request(app).get('/api/entries').expect(200);
    expect(all.body.data).toHaveLength(1);
  });

  it('keeps logged calories when a food changes and the entry is edited without touching that line', async () => {
    const foods = (await request(app).get('/api/foods')).body.data as Array<{ _id: string; name: string }>;
    const ab = foods.find((f) => f.name === 'Almond butter')!;
    const body = { who: 'baby', kind: 'meal', time: new Date().toISOString(), items: [{ raw: '1 tbsp almond butter', foodId: ab._id, foodName: ab.name, qty: 1, unit: 'tbsp' }] };
    const first = await request(app).post('/api/entries').send(body).expect(201);
    await request(app).put(`/api/foods/${ab._id}`).send({ kcalPer100g: 700 }).expect(200);
    const edited = await request(app).put(`/api/entries/${first.body.data._id}`).send({ ...body, notes: 'ate well' }).expect(200);
    expect(edited.body.data.totalKcal).toBeCloseTo(98.24, 1);
    const refreshed = await request(app).put(`/api/entries/${first.body.data._id}`).send({ ...body, refreshBasis: true }).expect(200);
    expect(refreshed.body.data.totalKcal).toBeCloseTo(112, 1);
  });

  it('refuses a reaction with no severity, and "Other" with no description', async () => {
    const time = new Date().toISOString();
    await request(app).post('/api/reactions').send({ time, types: ['rash'] }).expect(400);
    await request(app).post('/api/reactions').send({ time, types: ['other'], severity: 2 }).expect(400);
    await request(app).post('/api/reactions').send({ time, types: ['other'], severity: 2, otherText: 'hiccups for an hour' }).expect(201);
  });

  it('saves and lists meals, and creates custom foods with guessed allergens', async () => {
    await request(app).post('/api/meals/saved').send({ name: 'Morning cereal bowl', text: MORNING }).expect(201);
    const saved = await request(app).get('/api/meals/saved').expect(200);
    expect(saved.body.data[0].name).toBe('Morning cereal bowl');
    const food = await request(app)
      .post('/api/foods')
      .send({ name: 'Cheddar cheese', kcalPer100g: 403, gramsPer: { slice: 21 } })
      .expect(201);
    expect(food.body.data.allergens).toEqual(['dairy']);
  });
});

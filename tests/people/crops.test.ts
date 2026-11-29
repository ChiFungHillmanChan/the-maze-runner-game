import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { finishFarmTask, growAtDawn } from '../../src/people/crops';
import { farmTaskFor } from '../../src/people/tasks';
import { livePeople, newPeople, peopleAtDawn, readPeople, snapshotPeople, type Bed } from '../../src/people/state';

// Crops grow by dawns, not frames: a sown bed gains a day of growth at each dawn it was watered on (Review Focus 2).

const GROW = CONFIG.CROPS.growDays;
const sown = (): Bed => ({ stage: 'sown', growth: 0, wateredOn: 0 });

/** Sows a bed on `day`, then lives days `day`..`last`: water on each day in `watered`, and the dawn that ends it. */
function live(bed: Bed, day: number, last: number, watered: readonly number[], twice: readonly number[] = []): void {
  for (let d = day; d <= last; d++) {
    if (watered.includes(d)) finishFarmTask(bed, 'farm.water', d);
    if (twice.includes(d)) finishFarmTask(bed, 'farm.water', d);
    growAtDawn([bed], d);
  }
}

describe('crops grow by dawns (spec §6.5)', () => {
  test('sown on day 3 and watered on 3, 4 and 5, the bed is ripe after the dawn of cycle 5; a reload gives the same field', () => {
    const b = sown();
    finishFarmTask(b, 'farm.plant', 3);
    expect(b).toEqual({ stage: 'sown', growth: 0, wateredOn: 3 }); // planting waters it
    live(b, 3, 4, [3, 4]);
    expect(b).toMatchObject({ stage: 'sown', growth: 2 });
    live(b, 5, 5, [5]);
    expect(GROW).toBe(3);
    expect(b).toMatchObject({ stage: 'ripe', growth: GROW });

    // A reload: the saved field reads back the same, and so does growth from there on.
    const s = livePeople(newPeople());
    s.beds[1] = { stage: 'sown', growth: 0, wateredOn: 0 };
    finishFarmTask(s.beds[1], 'farm.water', 3);
    peopleAtDawn(s, 3);
    const back = livePeople(readPeople(JSON.parse(JSON.stringify(snapshotPeople(s)))));
    expect(back.beds).toEqual(s.beds);
    for (const st of [s, back]) {
      finishFarmTask(st.beds[1], 'farm.water', 4);
      peopleAtDawn(st, 4);
    }
    expect(back.beds).toEqual(s.beds);
    expect(s.beds[1].growth).toBe(2);
  });

  test('skipping a day delays ripening a day; watering twice a day counts once; a dry dawn grows nothing', () => {
    const skipped = sown();
    live(skipped, 3, 5, [3, 5]);
    expect(skipped).toMatchObject({ stage: 'sown', growth: 2 });
    live(skipped, 6, 6, [6]);
    expect(skipped.stage).toBe('ripe');

    const twice = sown();
    live(twice, 3, 4, [3, 4], [3, 4]);
    expect(twice).toMatchObject({ stage: 'sown', growth: 2 });

    const dry = sown();
    live(dry, 3, 12, []);
    expect(dry).toEqual({ stage: 'sown', growth: 0, wateredOn: 0 });
  });

  test('a dawn grows a bed once: the same dawn again (twice in the dawn flow, say) grows nothing more', () => {
    const b = sown();
    finishFarmTask(b, 'farm.water', 4);
    growAtDawn([b], 4);
    growAtDawn([b], 4);
    expect(b).toMatchObject({ stage: 'sown', growth: 1 });
    // So for the people's dawn work, which grows the fields.
    const s = livePeople(newPeople());
    s.beds[1] = { stage: 'sown', growth: GROW - 1, wateredOn: 6 };
    s.beds[2] = { stage: 'sown', growth: 0, wateredOn: 6 };
    peopleAtDawn(s, 6);
    peopleAtDawn(s, 6);
    expect(s.beds[1]).toMatchObject({ stage: 'ripe', growth: GROW });
    expect(s.beds[2]).toMatchObject({ stage: 'sown', growth: 1 });
    // The next day's water, and its dawn, grow it on as ever.
    finishFarmTask(s.beds[2], 'farm.water', 7);
    peopleAtDawn(s, 7);
    expect(s.beds[2].growth).toBe(2);
  });

  test('planting waters the bed (its last step is the water): it counts that day, and asks no more water then', () => {
    const b: Bed = { stage: 'tilled', growth: 0, wateredOn: 0 };
    finishFarmTask(b, 'farm.plant', 5);
    expect(b).toEqual({ stage: 'sown', growth: 0, wateredOn: 5 });
    expect(farmTaskFor(b, 5)).toBeNull(); // watered today
    growAtDawn([b], 5);
    expect(b).toMatchObject({ stage: 'sown', growth: 1 });
    expect(farmTaskFor(b, 6)).toBe('farm.water');
  });

  test('only a sown bed grows: a bare, tilled or ripe one does not, and a dawn waters nothing', () => {
    for (const stage of ['bare', 'tilled', 'ripe'] as const) {
      const b: Bed = { stage, growth: stage === 'ripe' ? GROW : 0, wateredOn: 7 };
      const before = { ...b };
      growAtDawn([b], 7);
      expect(b).toEqual(before);
    }
    const b = sown();
    growAtDawn([b], 7);
    expect(b.wateredOn).toBe(0);
  });

  test('each task leaves its stage: till tills, plant sows afresh, water stamps the day, harvest clears', () => {
    const b: Bed = { stage: 'bare', growth: 0, wateredOn: 0 };
    finishFarmTask(b, 'farm.till', 2);
    expect(b.stage).toBe('tilled');
    finishFarmTask(b, 'farm.plant', 2);
    expect(b).toMatchObject({ stage: 'sown', growth: 0 });
    finishFarmTask(b, 'farm.water', 2);
    expect(b.wateredOn).toBe(2);
    b.stage = 'ripe';
    b.growth = GROW;
    finishFarmTask(b, 'farm.harvest', 5);
    expect(b).toMatchObject({ stage: 'bare', growth: 0 });
  });

  test('farmTaskFor picks by stage: bare tills, tilled plants, sown waters until watered today, ripe harvests', () => {
    const at = (stage: Bed['stage'], wateredOn = 0): Bed => ({ stage, growth: 0, wateredOn });
    expect(farmTaskFor(at('bare'), 4)).toBe('farm.till');
    expect(farmTaskFor(at('tilled'), 4)).toBe('farm.plant');
    expect(farmTaskFor(at('sown'), 4)).toBe('farm.water');
    expect(farmTaskFor(at('sown', 3), 4)).toBe('farm.water');
    expect(farmTaskFor(at('sown', 4), 4)).toBeNull();
    expect(farmTaskFor(at('ripe'), 4)).toBe('farm.harvest');
  });
});

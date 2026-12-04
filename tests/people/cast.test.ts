import { describe, expect, test } from 'vitest';
import { BODY_IDS } from '../../src/people/bodies';
import { CAST, castIndex, npcDef, paletteFor, type NpcId } from '../../src/people/cast';
import { PLACE_SLOTS } from '../../src/people/places';
import { ROSTER_START } from '../../src/people/roster';
import { wreckDay } from '../../src/people/wrecks';

// The cast (spec §6.2): who they are, what they look like and where they sleep; and what the cage brings (§6.6).

describe('the cast (spec §6.2)', () => {
  test('the cast: 16 people, 2 arrivals and Hollis, mixed', () => {
    const ids = CAST.map((d) => d.id);
    expect(ids).toEqual([
      'rook', 'mara', 'ivo', 'cass', 'oren', 'pell', 'juno', 'bram', 'tamsin',
      'ewan', 'fen', 'kit', 'sol', 'dace', 'lio', 'wren', 'tove', 'arlo', 'hollis',
    ]);
    expect(new Set(ids).size).toBe(19);
    expect(CAST).toHaveLength(19);
    expect(CAST[CAST.length - 1].id).toBe('hollis');
    // You and the nineteen: the count at the exit (Review Focus 3).
    expect(CAST.length + 1).toBe(20);
    for (const d of CAST) {
      expect(npcDef(d.id)).toBe(d);
      expect(BODY_IDS).toContain(d.body);
      expect(d.name.toLowerCase()).toBe(d.id);
      expect(d.trustStart).toBeGreaterThanOrEqual(0);
      expect(d.trustStart).toBeLessThanOrEqual(100);
    }
    expect(() => npcDef('bob' as NpcId)).toThrow();
    expect(CAST.filter((d) => d.body.endsWith('_Male'))).toHaveLength(10);
    expect(CAST.filter((d) => d.body.endsWith('_Female'))).toHaveLength(9);
    // Only the two who come up in the cage later have a day they arrive on.
    expect(CAST.filter((d) => d.arrivesOn !== undefined).map((d) => [d.id, d.arrivesOn])).toEqual([['tove', 2], ['arlo', 34]]);
    // Three runners, one to a gate (Mara is the healer now: beta spec §7.8); three whisperers.
    const runners = CAST.filter((d) => d.duty === 'runner');
    expect(runners.map((d) => d.id)).toEqual(['ivo', 'cass', 'oren']);
    expect(new Set(runners.map((d) => d.gate)).size).toBe(3);
    expect(CAST.filter((d) => d.gate !== undefined)).toEqual(runners);
    expect(CAST.filter((d) => d.whisperer).map((d) => d.id)).toEqual(['dace', 'lio', 'wren']);
  });

  test('Hollis, the builder and mender: the last row, at the workshop by day and by night', () => {
    expect(npcDef('hollis')).toEqual({
      id: 'hollis', name: 'Hollis', body: 'OldClassy_Male', duty: 'builder', dutyLabel: 'Builder and mender',
      work: 'workshop', workSlot: 2, hut: 'workshopCot', hutSlot: 0, trustStart: 10,
    });
    for (const key of ['arrivesOn', 'gate', 'whisperer']) expect(Object.hasOwn(npcDef('hollis'), key), key).toBe(false);
  });

  test('the wayfinders are labelled so', () => {
    for (const id of ['ivo', 'cass', 'oren'] as const) expect(npcDef(id).dutyLabel, id).toBe('Wayfinder');
    for (const d of CAST) expect(d.dutyLabel, d.id).not.toMatch(/runner/i);
  });

  test('the ten work the jobs the beta gives them (beta spec §3.1, §7.8), at places the base has', () => {
    const jobs = Object.fromEntries(ROSTER_START.map((id) => {
      const d = npcDef(id);
      return [id, [d.dutyLabel, d.work, d.workSlot]];
    }));
    expect(jobs).toEqual({
      rook: ['Leader', 'chartHouse', 1],
      mara: ['Healer', 'healer', 0],
      pell: ['Chartmaker', 'chartHouse', 0],
      kit: ['Lookout', 'bellTower', 0],
      hollis: ['Builder and mender', 'workshop', 2],
      lio: ['Driver', 'workshop', 1], // where the truck parks
      tamsin: ['Cook', 'cookhouse', castIndex('tamsin')],
      sol: ['Farmer', 'fields', 0],
      dace: ['Listener', 'forestEdge', 1], // his old place: no gate is near enough to the whisperers' meetings
      tove: ['Undecided', 'cookhouse', castIndex('tove')],
    });
    // None of the ten runs out through a gate: Mara's run days went with her old job.
    for (const id of ROSTER_START) expect(npcDef(id).gate, id).toBeUndefined();
    // Hollis sleeps on the cot in the workshop (part 6b); the rest keep their huts.
    expect(ROSTER_START.map((id) => npcDef(id).hut)).toEqual(['hut1', 'hut2', 'hut1', 'hut1', 'workshopCot', 'hut6', 'hut4', 'hut5', 'hut6', 'hut5']);
    // Where one of the ten took a cut person's work, the cut one gave it up: one healer's round, one farmer's side.
    expect(CAST.filter((d) => d.work === 'healer').map((d) => d.id)).toEqual(['mara']);
    expect(CAST.filter((d) => d.work === 'fields').map((d) => [d.id, d.workSlot])).toEqual([['sol', 0], ['wren', 1]]);
    expect(npcDef('juno')).toMatchObject({ dutyLabel: 'Healer', work: 'campfire' });
    expect(npcDef('bram')).toMatchObject({ dutyLabel: 'Woodcutter', work: 'forestEdge', workSlot: 0 });
  });

  test('huts hold three each, and only Hollis sleeps outside one', () => {
    const huts: readonly string[] = ['hut1', 'hut2', 'hut3', 'hut4', 'hut5', 'hut6'];
    const beds = new Set<string>();
    expect(CAST.filter((d) => !huts.includes(d.hut)).map((d) => [d.id, d.hut])).toEqual([['hollis', 'workshopCot']]);
    for (const d of CAST) {
      expect(Number.isInteger(d.hutSlot)).toBe(true);
      expect(d.hutSlot).toBeGreaterThanOrEqual(0);
      expect(d.hutSlot).toBeLessThan(PLACE_SLOTS[d.hut]);
      beds.add(`${d.hut}:${d.hutSlot}`);
    }
    expect(beds.size).toBe(CAST.length);
    for (const h of huts) expect(CAST.filter((d) => d.hut === h)).toHaveLength(3);
    // Every work slot is one the place has.
    for (const d of CAST) {
      expect(d.workSlot).toBeGreaterThanOrEqual(0);
      expect(d.workSlot).toBeLessThan(PLACE_SLOTS[d.work]);
    }
  });

  test('no two people on one body look alike', () => {
    for (const d of CAST) {
      const p = paletteFor(d.id);
      expect(paletteFor(d.id)).toEqual(p);
      for (const c of [p.skin, p.hair, p.shirt, p.trousers, p.accent]) {
        expect(Number.isInteger(c) && c >= 0 && c <= 0xffffff).toBe(true);
      }
    }
    let pairs = 0;
    for (let i = 0; i < CAST.length; i++) for (let j = i + 1; j < CAST.length; j++) {
      if (CAST[i].body !== CAST[j].body) continue;
      pairs++;
      const a = paletteFor(CAST[i].id), b = paletteFor(CAST[j].id);
      expect([a.hair, a.shirt], `${CAST[i].id} and ${CAST[j].id}`).not.toEqual([b.hair, b.shirt]);
    }
    expect(pairs).toBeGreaterThan(0);
    // Hollis wears Rook's body; his hair tells him from Rook.
    expect(npcDef('hollis').body).toBe(npcDef('rook').body);
    expect(paletteFor('hollis').hair).not.toBe(paletteFor('rook').hair);
  });

  test('wreckDay: stores every 7 days, and a newcomer\'s day is no wreck day', () => {
    for (const d of [7, 14, 21, 70]) expect(wreckDay(d)).toBe(true);
    for (const d of [1, 6, 8, 18, 34]) expect(wreckDay(d)).toBe(false);
  });
});

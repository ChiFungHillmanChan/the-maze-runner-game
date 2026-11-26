import { describe, expect, test } from 'vitest';
import { BODY_IDS } from '../../src/people/bodies';
import { cageEvent } from '../../src/people/cage';
import { CAST, npcDef, paletteFor, type NpcId } from '../../src/people/cast';
import { PLACE_SLOTS } from '../../src/people/places';

// The cast (spec §6.2): who they are, what they look like and where they sleep; and what the cage brings (§6.6).

describe('the cast (spec §6.2)', () => {
  test('the cast: 16 people and 2 arrivals, mixed', () => {
    const ids = CAST.map((d) => d.id);
    expect(ids).toEqual([
      'rook', 'mara', 'ivo', 'cass', 'oren', 'pell', 'juno', 'bram', 'tamsin',
      'ewan', 'fen', 'kit', 'sol', 'dace', 'lio', 'wren', 'tove', 'arlo',
    ]);
    expect(new Set(ids).size).toBe(18);
    for (const d of CAST) {
      expect(npcDef(d.id)).toBe(d);
      expect(BODY_IDS).toContain(d.body);
      expect(d.name.toLowerCase()).toBe(d.id);
      expect(d.trustStart).toBeGreaterThanOrEqual(0);
      expect(d.trustStart).toBeLessThanOrEqual(100);
    }
    expect(() => npcDef('bob' as NpcId)).toThrow();
    expect(CAST.filter((d) => d.body.endsWith('_Male'))).toHaveLength(9);
    expect(CAST.filter((d) => d.body.endsWith('_Female'))).toHaveLength(9);
    // Only the two who come up in the cage later have a day they arrive on.
    expect(CAST.filter((d) => d.arrivesOn !== undefined).map((d) => [d.id, d.arrivesOn])).toEqual([['tove', 18], ['arlo', 34]]);
    // Four runners, one to a gate; three whisperers.
    const runners = CAST.filter((d) => d.duty === 'runner');
    expect(runners.map((d) => d.id)).toEqual(['mara', 'ivo', 'cass', 'oren']);
    expect(new Set(runners.map((d) => d.gate)).size).toBe(4);
    expect(CAST.filter((d) => d.gate !== undefined)).toEqual(runners);
    expect(CAST.filter((d) => d.whisperer).map((d) => d.id)).toEqual(['dace', 'lio', 'wren']);
  });

  test('huts hold three each', () => {
    const huts = ['hut1', 'hut2', 'hut3', 'hut4', 'hut5', 'hut6'] as const;
    const beds = new Set<string>();
    for (const d of CAST) {
      expect(huts).toContain(d.hut);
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
  });

  test('cageEvent: supplies every 7 days, arrivals on 18 and 34', () => {
    for (const d of [7, 14, 21, 70]) expect(cageEvent(d)).toEqual({ kind: 'supplies' });
    expect(cageEvent(18)).toEqual({ kind: 'arrival', npc: 'tove' });
    expect(cageEvent(34)).toEqual({ kind: 'arrival', npc: 'arlo' });
    for (const d of [1, 6, 8]) expect(cageEvent(d)).toBeNull();
  });
});

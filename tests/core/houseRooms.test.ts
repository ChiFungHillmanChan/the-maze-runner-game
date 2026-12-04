import { describe, expect, test } from 'vitest';
import { WALKIN_HOUSES } from '../../src/core/baseLayout';
import { HOUSE_FORMS, roomBox } from '../../src/core/houseForm';
import { FURNITURE_MODEL, GONE_HUT, HEARTHS, HUT_SLEEPERS, isSolidFurniture, itemBox, roomItems, roomLights } from '../../src/core/houseRooms';
import { CAST } from '../../src/people/cast';
import { ROSTER_START } from '../../src/people/roster';
import { PROP_IDS } from '../../src/render/propsFile';

// The walk-in houses' rooms (base detail part 6.5): everything stands inside its room, the big furniture never overlaps,
// and the huts' beds follow the beta's ten.

const lapped = (a: ReturnType<typeof itemBox>, b: ReturnType<typeof itemBox>): boolean => a.x0 < b.x1 - 1e-6 && b.x0 < a.x1 - 1e-6 && a.z0 < b.z1 - 1e-6 && b.z0 < a.z1 - 1e-6;

describe('the rooms', () => {
  test.each(WALKIN_HOUSES.map((p) => [p.id, p] as const))('%s: every thing stands inside the room, and no two solid things overlap', (_, p) => {
    const r = roomBox(p.kind, p.w, p.d), items = roomItems(p.id, p.kind);
    for (const i of items) {
      const b = itemBox(i);
      expect(b.x0 >= r.x0 - 1e-6 && b.x1 <= r.x1 + 1e-6 && b.z0 >= r.z0 - 1e-6 && b.z1 <= r.z1 + 1e-6, `${i.kind} at ${i.x}, ${i.z}`).toBe(true);
      expect(i.y + i.size[2], `${i.kind} under the ceiling`).toBeLessThanOrEqual(HOUSE_FORMS[p.kind].ceiling + 0.05);
    }
    const solid = items.filter((i) => isSolidFurniture(i.kind) && i.y < 0.05);
    for (let a = 0; a < solid.length; a++) for (let c = a + 1; c < solid.length; c++) expect(lapped(itemBox(solid[a]), itemBox(solid[c])), `${solid[a].kind} and ${solid[c].kind}`).toBe(false);
    if (p.kind === 'cookhouse' || p.kind === 'chartHouse') {
      const h = HEARTHS[p.kind], hb = { x0: Math.min(h.x0, h.slab), x1: Math.max(h.x1, h.slab), z0: h.z0, z1: h.z1 };
      for (const i of solid) expect(lapped(itemBox(i), hb), `${i.kind} clear of the hearth`).toBe(false);
    }
    // One lamp at least, and every light inside the room.
    for (const l of roomLights(p.id, p.kind)) expect(l.x >= r.x0 && l.x <= r.x1 && l.z >= r.z0 && l.z <= r.z1).toBe(true);
  });

  test("each hut has three beds; a bed is made for each of the ten who sleeps there (their cast hut slot), the rest are stripped; the gone's hut is made", () => {
    const ten = new Set<string>(ROSTER_START);
    for (const hut of ['hut1', 'hut2', 'hut3', 'hut4', 'hut5', 'hut6']) {
      const beds = roomItems(hut, 'hut').filter((i) => i.kind === 'bed' || i.kind === 'bedBare');
      expect(beds.map((b) => b.spot)).toEqual(['bed.0', 'bed.1', 'bed.2']);
      const sleepers = HUT_SLEEPERS[hut];
      for (let slot = 0; slot < 3; slot++) {
        const def = CAST.find((d) => d.hut === hut && d.hutSlot === slot);
        if (hut === GONE_HUT) expect(beds[slot].kind).toBe('bed');
        else {
          expect(sleepers[slot], `${hut} slot ${slot}`).toBe(def && ten.has(def.id) ? def.id : null);
          expect(beds[slot].kind, `${hut} slot ${slot}`).toBe(sleepers[slot] ? 'bed' : 'bedBare');
        }
      }
    }
    // The gone's candle is not lit; every other hut's is.
    expect(roomItems(GONE_HUT, 'hut').find((i) => i.kind === 'candle')?.variant).toBe(0);
    expect(roomItems('hut1', 'hut').find((i) => i.kind === 'candle')?.variant).toBe(1);
    // Hollis sleeps in the workshop, on a cot in its back corner.
    const cot = roomItems('workshop', 'workshop').find((i) => i.spot === 'cot.hollis')!;
    const r = roomBox('workshop', 12, 9);
    expect(cot.z).toBeLessThan(r.z0 + 1);
    expect(Math.abs(cot.x)).toBeGreaterThan(r.x1 - 2);
  });

  test("the spots 6b puts people at are named; every model kind is a props-file object", () => {
    const spots = (id: string, kind: Parameters<typeof roomItems>[1]) => roomItems(id, kind).flatMap((i) => (i.spot ? [i.spot] : []));
    expect(spots('cookhouse', 'cookhouse')).toEqual(expect.arrayContaining(['hearth', 'choppingTable', 'diningTable', 'pantry', 'lamp']));
    expect(spots('healer', 'healer')).toEqual(expect.arrayContaining(['worktable', 'cot.0', 'cot.1', 'lamp']));
    expect(spots('workshop', 'workshop')).toEqual(expect.arrayContaining(['workbench', 'cot.hollis', 'lamp']));
    expect(spots('chartHouse', 'chartHouse')).toEqual(expect.arrayContaining(['mapTable', 'desk', 'lamp']));
    expect(spots('bellTower', 'bellTower')).toEqual(expect.arrayContaining(['rope', 'lamp']));
    for (const id of Object.values(FURNITURE_MODEL)) expect(PROP_IDS).toContain(id);
  });
});

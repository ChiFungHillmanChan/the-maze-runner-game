import { expect, test, vi } from 'vitest';
import { BASE_PROPS, doorStep } from '../../src/core/baseLayout';
import { PLACE_SLOTS, placeSpot, type PlaceId } from '../../src/people/places';

/** FNV-1a 32-bit over a text. */
function fnv(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

// Update this only when the base's layout is changed on purpose. A lazier build must give these same spots, bit for bit.
// Part 6b: a place beside each bed (six huts' three, Hollis's cot, the healer's two cots), and the bell tower's one moved
// inside by the rope.
const PINNED_SPOTS = 519744858;

test('the places are pinned: every spot of every place, bit for bit', () => {
  let text = '';
  for (const place of Object.keys(PLACE_SLOTS) as PlaceId[]) {
    for (let slot = 0; slot < PLACE_SLOTS[place]; slot++) {
      const s = placeSpot(place, slot);
      text += `${place}:${slot}:${s.x},${s.z},${s.yaw};`;
    }
  }
  expect(fnv(text)).toBe(PINNED_SPOTS);
});

test('the spots are built a place at a time on first use, each once, and not when the module loads', async () => {
  vi.resetModules();
  const places = await import('../../src/people/places');
  expect(places.placeBuilds()).toBe(0);
  expect(places.PLACE_SLOTS.campfire).toBeGreaterThan(0);
  expect(places.placeBuilds()).toBe(1); // that place only
  places.placeSpot('campfire', 1);
  places.warmPlace('campfire');
  expect(places.placeBuilds()).toBe(1);
  expect(places.placesBuilds()).toBe(0); // not every place yet
  for (const id of Object.keys(places.PLACE_SLOTS) as PlaceId[]) places.warmPlace(id);
  expect(places.placeBuilds()).toBe(Object.keys(places.PLACE_SLOTS).length);
  expect(places.placesBuilds()).toBe(1);
  void Object.keys(places.PLACE_SLOTS);
  expect(places.placesBuilds()).toBe(1);
  expect(() => places.warmPlace('nowhere' as PlaceId)).toThrow(RangeError);
});

test('loading the modules that read places builds none, and the duties\' tree lists build the two they stand on, once', async () => {
  vi.resetModules();
  const places = await import('../../src/people/places');
  const duties = await import('../../src/people/duties');
  await Promise.all([
    import('../../src/people/tasks'), import('../../src/people/routine'), import('../../src/people/runnerRoute'),
    import('../../src/people/cover'), import('../../src/people/state'),
  ]);
  await import('../../src/render/base');
  expect(places.placeBuilds()).toBe(0);
  expect(duties.FELL_ORDER.length).toBeGreaterThan(0);
  expect(duties.RESIN_TREES).toHaveLength(3);
  expect(places.placeBuilds()).toBe(2); // forestEdge and meetForest, and no other
});

test('PLACE_SLOTS reads as a plain table: every place once, whole numbers, copied by JSON', () => {
  const ids = Object.keys(PLACE_SLOTS) as PlaceId[];
  expect(ids).toHaveLength(35);
  expect(new Set(ids).size).toBe(35);
  for (const id of ids) {
    expect(Number.isInteger(PLACE_SLOTS[id])).toBe(true);
    expect(() => placeSpot(id, PLACE_SLOTS[id] - 1)).not.toThrow();
    expect(() => placeSpot(id, PLACE_SLOTS[id])).toThrow(RangeError);
  }
  expect(Object.entries(PLACE_SLOTS)).toHaveLength(35);
  expect(JSON.parse(JSON.stringify(PLACE_SLOTS))).toEqual(PLACE_SLOTS);
});

test('places for twenty: twenty seats at the fire, and a fourth row at the cookhouse behind the other three', () => {
  expect(PLACE_SLOTS.campfire).toBe(20);
  expect(PLACE_SLOTS.cookhouse).toBe(24);
  // Slot i stands in row floor(i / 6), that row's metres from the door step, so slots 0–17 stand where they stood.
  const step = doorStep(BASE_PROPS.find((p) => p.id === 'cookhouse')!);
  for (let i = 0; i < PLACE_SLOTS.cookhouse; i++) {
    const s = placeSpot('cookhouse', i);
    expect(Math.abs(Math.hypot(s.x - step.x, s.z - step.z) - [3, 4.5, 6, 7.5][Math.floor(i / 6)]), `slot ${i}`).toBeLessThanOrEqual(0.01);
  }
});

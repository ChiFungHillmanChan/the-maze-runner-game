import { expect, test, vi } from 'vitest';
import { PLACE_SLOTS, placeSpot, type PlaceId } from '../../src/people/places';

/** FNV-1a 32-bit over a text. */
function fnv(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

// Update this only when the base's layout is changed on purpose. A lazier build must give these same spots, bit for bit.
const PINNED_SPOTS = 40533999;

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

test('the spots are built on first use, once, and not when the module loads', async () => {
  vi.resetModules();
  const places = await import('../../src/people/places');
  expect(places.placesBuilds()).toBe(0);
  expect(places.PLACE_SLOTS.campfire).toBeGreaterThan(0);
  expect(places.placesBuilds()).toBe(1);
  places.placeSpot('cookhouse', 0);
  void Object.keys(places.PLACE_SLOTS);
  expect(places.placesBuilds()).toBe(1);
});

test('PLACE_SLOTS reads as a plain table: every place once, whole numbers, copied by JSON', () => {
  const ids = Object.keys(PLACE_SLOTS) as PlaceId[];
  expect(ids).toHaveLength(27);
  expect(new Set(ids).size).toBe(27);
  for (const id of ids) {
    expect(Number.isInteger(PLACE_SLOTS[id])).toBe(true);
    expect(() => placeSpot(id, PLACE_SLOTS[id] - 1)).not.toThrow();
    expect(() => placeSpot(id, PLACE_SLOTS[id])).toThrow(RangeError);
  }
  expect(Object.entries(PLACE_SLOTS)).toHaveLength(27);
  expect(JSON.parse(JSON.stringify(PLACE_SLOTS))).toEqual(PLACE_SLOTS);
});

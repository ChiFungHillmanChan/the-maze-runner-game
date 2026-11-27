import { expect, test } from 'vitest';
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

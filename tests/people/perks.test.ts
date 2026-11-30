import { expect, test } from 'vitest';
import { HEAL_SCALE, PERK_GIVES, perkGives, perkScale } from '../../src/people/perks';
import { MEMORY_PEOPLE, memoryId, mission } from '../../src/story/ids';

// The live perks (spec 6.2): each acts once its person remembers, and only on its own task.

const all = Object.fromEntries(MEMORY_PEOPLE.map((npc) => [mission(memoryId(npc)), 1]));

test('perkGives: a task gives its perk only once its person remembers', () => {
  expect(perkGives('cook.meal', {})).toEqual({});
  expect(perkGives('cook.meal', { 'm.memtamsin': 1 })).toEqual({ meals: 1 });
  expect(perkGives('wood.fell', { 'm.membram': 1 })).toEqual({ logs: 2 });
  expect(perkGives('herd.feed', { 'm.memarlo': 1 })).toEqual({ cloth: 1 });
  expect(perkGives('cook.meal', { 'm.membram': 1 })).toEqual({});
  expect(perkGives('farm.harvest', all)).toEqual({});
  // A copy: changing it leaves the table as it was.
  const got = perkGives('cook.meal', all);
  got.meals = 9;
  expect(PERK_GIVES['cook.meal']!.gives).toEqual({ meals: 1 });
});

test("perkScale: Juno's quarter off, on the healer's tasks only", () => {
  expect(perkScale('heal.bandage', {})).toBe(1);
  expect(perkScale('heal.bandage', { 'm.memjuno': 1 })).toBe(0.75);
  expect(perkScale('heal.herbs', { 'm.memjuno': 1 })).toBe(0.75);
  expect(perkScale('cook.meal', { 'm.memjuno': 1 })).toBe(1);
  expect(HEAL_SCALE).toBe(0.75);
});

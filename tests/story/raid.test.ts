import { expect, test } from 'vitest';
import { BASE_BREAKABLES, breakable } from '../../src/people/breakables';
import { RAID_KINDS, raidTargets } from '../../src/story/raid';

test("a raid goes for the pen's gate, then its west and east fences, at each one's break spot; never a house", () => {
  expect(raidTargets({}).map((t) => t.id)).toEqual(['pen.gate', 'pen.west', 'pen.east']);
  const gate = breakable('pen.gate');
  expect(raidTargets({})[0]).toEqual({ id: 'pen.gate', x: gate.spot.x, z: gate.spot.z });
  expect(BASE_BREAKABLES.filter((b) => RAID_KINDS.includes(b.kind)).map((b) => b.id)).toEqual(['pen.gate', 'pen.west', 'pen.east']);
});

test('what is broken or burnt already is not gone for again', () => {
  expect(raidTargets({ 'broke.pen.gate': 3 }).map((t) => t.id)).toEqual(['pen.west', 'pen.east']);
  expect(raidTargets({ 'broke.pen.west': 3, 'burnt.pen.west': 3, 'broke.pen.east': 4 }).map((t) => t.id)).toEqual(['pen.gate']);
});

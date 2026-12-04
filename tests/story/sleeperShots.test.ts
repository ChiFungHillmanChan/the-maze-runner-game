import { expect, test } from 'vitest';
import { rescuedFlag, deletedFlag } from '../../src/people/husks';
import { pathCentre } from '../../src/story/burrow';
import { BED_CELLS, bedsOf } from '../../src/story/cutBeds';
import { sleepersInSight } from '../../src/story/sleeperShots';

// Beta 15e: the delete tool's targets below (§10.6, §8.4): the sleepers in their beds, in sight through `_cut/`'s walls.

const DAY = { day: 3, phase: 'day' as const, t: 40 };
const at = pathCentre(BED_CELLS[0]); // standing in NPC_01's bed cell

test("below by day: the sleeper in this cell's bed is a target at its bed; none above, none by night", () => {
  const got = sleepersInSight(at.x, at.z, [], {}, DAY);
  const bed = bedsOf([])[0];
  expect(got).toContainEqual({ husk: 0, owner: 'ivo', x: bed.spot.x, z: bed.spot.z });
  expect(sleepersInSight(0, 0, [], {}, DAY)).toEqual([]); // in the base
  expect(sleepersInSight(at.x, at.z, [], {}, { day: 3, phase: 'night', t: 40 })).toEqual([]); // out in the maze
});

test('a bed round a corner is out of sight; a rescued or deleted sleeper is no target', () => {
  const far = bedsOf([]).find((b) => b.owner === 'you')!; // NPC_10's, by the heart room
  expect(sleepersInSight(at.x, at.z, [], {}, DAY).some((s) => s.husk === far.husk)).toBe(false);
  expect(sleepersInSight(at.x, at.z, [], { [rescuedFlag('ivo')]: 2 }, DAY).some((s) => s.owner === 'ivo')).toBe(false);
  expect(sleepersInSight(at.x, at.z, [], { [deletedFlag('ivo')]: 2 }, DAY).some((s) => s.owner === 'ivo')).toBe(false);
});

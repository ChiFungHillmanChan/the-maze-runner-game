import { expect, test } from 'vitest';
import { CAST, type NpcId } from '../../src/people/cast';
import type { NpcPose } from '../../src/people/routine';
import { presentIds } from '../../src/story/ending';

// Who is at the fire (stage 6): the council's crowd and the exit night's. The column and the roll call are the exit's
// own (tests/story/exitBeat and exitStand).

const pose = (id: NpcId, over: Partial<NpcPose> = {}): NpcPose =>
  ({ id, x: 0, z: 0, yaw: 0, gait: 'still', speed: 0, activity: 'idle', place: 'campfire', onStage: true, ...over });

test('everyone in the base is present, asleep or not; someone away past the gate is not', () => {
  const poses = CAST.map((d) => pose(d.id, d.id === 'mara' ? { activity: 'sleep' } : d.id === 'kit' ? { activity: 'away' } : {}));
  expect(presentIds({ poses })).toEqual(CAST.map((d) => d.id).filter((id) => id !== 'kit'));
});

test('nobody posed is nobody present', () => {
  expect(presentIds({ poses: [] })).toEqual([]);
});

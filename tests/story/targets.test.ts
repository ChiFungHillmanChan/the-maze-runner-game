import { expect, test } from 'vitest';
import { YARD_CENTRE, cellCenter, cellIdx, MID } from '../../src/core/grid';
import type { NpcId } from '../../src/people/cast';
import type { NpcPose } from '../../src/people/routine';
import type { StoryCtx } from '../../src/story/beat';
import { gateLines, insideGate, nearestGate } from '../../src/story/sites';
import { GATE_NAMES, aim, gateTarget, homeTarget, personTarget, targetSlot } from '../../src/story/targets';

// The story's places for the guide (story/targets): each written into the target a beat keeps (targetSlot), so a story
// step makes no new one (guide review M6), with the places and names as before.

const pose = (id: NpcId, at: { x: number; z: number }, onStage = true): NpcPose =>
  ({ id, x: at.x, z: at.z, yaw: 0, gait: 'still', activity: 'idle', place: 'yard', onStage }) as unknown as NpcPose;
const ctx = (poses: NpcPose[]): Pick<StoryCtx, 'poses'> => ({ poses });

test('a slot carries its mission, or none; aim writes the place and name into it and hands the same slot back', () => {
  expect(targetSlot('rescue')).toEqual({ x: 0, z: 0, label: '', mission: 'rescue' });
  expect(Object.keys(targetSlot())).toEqual(['x', 'z', 'label']);
  const t = targetSlot('test');
  expect(aim(t, 3, -4, 'start line')).toBe(t);
  expect(t).toEqual({ x: 3, z: -4, label: 'start line', mission: 'test' });
});

test('gateTarget and homeTarget: 2 m inside the gate, named for it; into the slot given, or a new target with no mission', () => {
  for (const g of gateLines()) {
    const at = insideGate(g, 2), slot = targetSlot('firstrun');
    expect(gateTarget(g, slot)).toBe(slot);
    expect(slot).toEqual({ x: at.x, z: at.z, label: GATE_NAMES[g.gate], mission: 'firstrun' });
    const fresh = gateTarget(g);
    expect(fresh).toEqual({ x: at.x, z: at.z, label: GATE_NAMES[g.gate] });
    expect(gateTarget(g)).not.toBe(fresh);
  }
  const out = cellIdx(MID, 50), slot = targetSlot('rescue');
  expect(homeTarget(out, slot)).toBe(slot);
  expect(slot).toEqual(gateTarget(nearestGate(out), targetSlot('rescue')));
  expect(homeTarget(out, slot)).toBe(slot); // the second ask, from the cell's kept gate: the same
  expect(slot.label).toBe('north gate');
  expect(homeTarget(out)).toEqual({ ...gateTarget(nearestGate(out)) });
});

test('personTarget: where they stand, on stage in the Yard, written into the slot; null off stage or out in the maze', () => {
  const yard = cellCenter(YARD_CENTRE), slot = targetSlot('arrival');
  expect(personTarget(ctx([pose('rook', yard)]), 'rook', slot)).toBe(slot);
  expect(slot).toEqual({ x: yard.x, z: yard.z, label: 'Rook', mission: 'arrival' });
  const moved = { x: yard.x + 3, z: yard.z - 1 };
  expect(personTarget(ctx([pose('mara', yard), pose('rook', moved)]), 'rook', slot)).toBe(slot); // the same slot, the new place
  expect(slot).toEqual({ x: moved.x, z: moved.z, label: 'Rook', mission: 'arrival' });
  expect(personTarget(ctx([pose('rook', yard, false)]), 'rook', slot)).toBeNull();
  expect(personTarget(ctx([pose('rook', cellCenter(cellIdx(MID, 50)))]), 'rook', slot)).toBeNull();
  expect(personTarget(ctx([]), 'rook', slot)).toBeNull();
  // The first of their poses on stage counts, as before.
  expect(personTarget(ctx([pose('rook', yard, false), pose('rook', moved)]), 'rook', slot)).toEqual({ x: moved.x, z: moved.z, label: 'Rook', mission: 'arrival' });
});

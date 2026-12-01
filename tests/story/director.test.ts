import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { SPAWN } from '../../src/core/baseLayout';
import { CAST, type NpcId } from '../../src/people/cast';
import { placeSpot } from '../../src/people/places';
import type { NpcPose } from '../../src/people/routine';
import type { Pt, StageCall, StoryCtx } from '../../src/story/beat';
import { burrowStart } from '../../src/story/burrow';
import { Director, type StagePose } from '../../src/story/director';
import type { SceneFrame } from '../../src/story/scene';

// The director (C28): who the story stands where. A scene's actors win, then the beats' roles, then the routine; whoever
// the story lets go of holds where they were until unseen for a moment, or long enough. Pure, so the context is only
// what it reads: the player and the people's poses.

const { ESCORT, SCENES } = CONFIG;
const STEP = 1 / 60;

const pose = (id: NpcId, at: Pt): NpcPose => ({ id, x: at.x, z: at.z, yaw: 0, gait: 'still', speed: 0, activity: 'work', place: 'cookhouse', onStage: true });

/** A player walking about the base, and the people where the sim has them. */
function rig(poses: NpcPose[] = []) {
  const player: StoryCtx['player'] = { x: SPAWN.x, z: SPAWN.z, yaw: 0, cell: 0, crouched: false, sprinting: false, hidden: false, inBase: true };
  const ctx = { player, poses } as unknown as StoryCtx;
  const d = new Director();
  let seen: (id: NpcId) => boolean = () => true;
  const step = (calls: StageCall[] = [], actors: SceneFrame['actors'] | null = null, dt = STEP): readonly StagePose[] => d.step(ctx, calls, actors, (id) => seen(id), dt);
  const of = (out: readonly StagePose[], id: NpcId) => out.find((p) => p.id === id);
  return { d, player, step, of, see: (f: (id: NpcId) => boolean) => void (seen = f) };
}

test('a hold role stands the NPC at its spot; hidden takes them off stage', () => {
  const fire = placeSpot('campfire', 0);
  const r = rig([pose('ivo', placeSpot('cookhouse', 0))]);
  const held = r.of(r.step([{ id: 'ivo', role: { kind: 'hold', spot: fire, motion: 'hurt' } }]), 'ivo');
  expect(held).toEqual({ id: 'ivo', x: fire.x, z: fire.z, yaw: fire.yaw, motion: 'hurt' });
  // A hold names no motion: they stand idle.
  expect(r.of(r.step([{ id: 'ivo', role: { kind: 'hold', spot: fire } }]), 'ivo')?.motion).toBe('idle');
  const hidden = r.of(r.step([{ id: 'ivo', role: { kind: 'hidden' } }]), 'ivo');
  expect(hidden).toMatchObject({ id: 'ivo', hidden: true });
  // Nobody the beats do not call is staged: the routine has them.
  expect(r.of(r.step([{ id: 'ivo', role: { kind: 'hidden' } }]), 'rook')).toBeUndefined();
});

test("a scene's actors win over a beat's role, and the role takes over from where the scene left them", () => {
  const r = rig();
  const fire = placeSpot('campfire', 0), healer = placeSpot('healer', 0);
  Object.assign(r.player, { x: healer.x, z: healer.z }); // beside him: a guide waits for a player left behind
  const actor = { who: 'rook' as const, x: healer.x, z: healer.z, yaw: 1, motion: 'talk' as const };
  const guide: StageCall = { id: 'rook', role: { kind: 'guide', route: [{ x: fire.x, z: fire.z }] } };
  expect(r.of(r.step([guide], [actor]), 'rook')).toEqual({ id: 'rook', x: healer.x, z: healer.z, yaw: 1, motion: 'talk' });
  const after = r.of(r.step([guide], null, 0.5), 'rook')!;
  // He walks on from the scene's spot toward the campfire, not from wherever the sim has him.
  expect(Math.hypot(after.x - healer.x, after.z - healer.z)).toBeCloseTo(CONFIG.PLAYER.walk * 0.5, 5);
  expect(Math.hypot(after.x - fire.x, after.z - fire.z)).toBeLessThan(Math.hypot(healer.x - fire.x, healer.z - fire.z));
  expect(after.motion).toBe('walk');
});

test('a released actor holds until unseen for 0.5 s or 20 s pass', () => {
  const r = rig();
  const fire = placeSpot('campfire', 0);
  const actor = { who: 'bram' as const, x: fire.x, z: fire.z, yaw: 2, motion: 'walk' as const };
  r.step([], [actor]);
  // The scene ends: he holds where it left him, standing.
  r.see(() => true);
  const held = r.of(r.step([], null, 0), 'bram');
  expect(held).toEqual({ id: 'bram', x: fire.x, z: fire.z, yaw: 2, motion: 'idle' });
  // In view, he holds on, until 20 s have passed.
  for (let t = 0; t < SCENES.releaseMax - 0.5; t += 0.5) expect(r.of(r.step([], null, 0.5), 'bram'), `${t}`).toBeDefined();
  expect(r.of(r.step([], null, 1), 'bram')).toBeUndefined();
  expect(r.of(r.step([], null, 1), 'bram')).toBeUndefined(); // and stays let go of

  // Out of view, half a second unseen lets him go; a glance back restarts the count.
  r.step([], [actor]);
  r.step([], null, 0);
  r.see(() => false);
  expect(r.of(r.step([], null, SCENES.releaseUnseen * 0.6), 'bram')).toBeDefined();
  r.see(() => true);
  expect(r.of(r.step([], null, STEP), 'bram')).toBeDefined();
  r.see(() => false);
  expect(r.of(r.step([], null, SCENES.releaseUnseen * 0.6), 'bram')).toBeDefined();
  expect(r.of(r.step([], null, SCENES.releaseUnseen * 0.6), 'bram')).toBeUndefined();
});

test('a released talker stops gesturing and stands; one sitting, lying or hurt stays so', () => {
  const fire = placeSpot('campfire', 0);
  const r = rig();
  r.step([], [{ who: 'rook', x: fire.x, z: fire.z, yaw: 1, motion: 'talk' }]);
  expect(r.of(r.step([], null, 0), 'rook')).toMatchObject({ x: fire.x, z: fire.z, yaw: 1, motion: 'idle' });
  for (const motion of ['sit', 'lie', 'hurt'] as const) {
    const held = rig();
    held.step([], [{ who: 'ivo', x: fire.x, z: fire.z, yaw: 0, motion }]);
    expect(held.of(held.step([], null, 0), 'ivo')?.motion, motion).toBe(motion);
  }
});

test("a role the beats stop calling is let go of the same way, but someone hidden is not held on stage", () => {
  const r = rig();
  const fire = placeSpot('campfire', 0);
  r.step([{ id: 'pell', role: { kind: 'hold', spot: fire } }, { id: 'ivo', role: { kind: 'hidden' } }]);
  r.see(() => false);
  const out = r.step([], null, STEP);
  expect(r.of(out, 'pell')).toMatchObject({ x: fire.x, z: fire.z });
  expect(r.of(out, 'ivo')).toBeUndefined();
});

test('a follower keeps their spacing on the trail behind the player, and waits while the trail is short', () => {
  const start = placeSpot('campfire', 0);
  const r = rig([pose('ivo', { x: start.x + 1, z: start.z })]);
  Object.assign(r.player, { x: start.x, z: start.z, yaw: 0 });
  const call: StageCall = { id: 'ivo', role: { kind: 'follow', spacing: ESCORT.spacing } };
  // Never stood by the story, and no trail yet: he starts just behind the player, not where the sim has him, and waits.
  const first = r.of(r.step([call]), 'ivo')!;
  expect(first).toMatchObject({ motion: 'idle' });
  expect(first.x).toBeCloseTo(start.x, 5);
  expect(first.z).toBeCloseTo(start.z + ESCORT.spacing, 5);
  let last = r.of(r.step([call]), 'ivo')!;
  // The player walks north (-z) at a walk for 3 s.
  for (let i = 0; i < 180; i++) {
    r.player.z -= CONFIG.PLAYER.walk * STEP;
    last = r.of(r.step([call]), 'ivo')!;
  }
  expect(last.x).toBeCloseTo(r.player.x, 2);
  expect(last.z - r.player.z).toBeCloseTo(ESCORT.spacing, 1);
  expect(last.motion).toBe('walk');
  expect(last.yaw).toBeCloseTo(0, 5); // facing the way he walks, north
});

test('the column walks the trail in order, each one columnSpacing further back', () => {
  const r = rig();
  const start = placeSpot('campfire', 0);
  Object.assign(r.player, { x: start.x, z: start.z });
  const column: StageCall[] = (['mara', 'kit', 'rook'] as const).map((id, index) => ({ id, role: { kind: 'column', index } }));
  let out: readonly StagePose[] = [];
  for (let i = 0; i < 240; i++) {
    r.player.x += CONFIG.PLAYER.walk * STEP;
    out = r.step(column);
  }
  column.forEach(({ id }, i) => {
    const p = r.of(out, id)!;
    expect(r.player.x - p.x, id).toBeCloseTo((i + 1) * ESCORT.columnSpacing, 1);
    expect(p.z).toBeCloseTo(r.player.z, 2);
  });
});

test('a jump of the player starts the trail afresh: a follower starts again just behind them, never walking the jump through walls', () => {
  const r = rig();
  const start = placeSpot('campfire', 0);
  Object.assign(r.player, { x: start.x, z: start.z });
  const call: StageCall = { id: 'ivo', role: { kind: 'follow', spacing: ESCORT.spacing } };
  for (let i = 0; i < 60; i++) {
    r.player.z -= CONFIG.PLAYER.walk * STEP;
    r.step([call]);
  }
  // A teleport, seen as a step too long to walk: he stands just behind where the player is now, and waits for a trail.
  r.player.x += 30;
  const after = r.of(r.step([call]), 'ivo')!;
  expect(after).toMatchObject({ motion: 'idle' });
  expect(after.x).toBeCloseTo(r.player.x, 9);
  expect(after.z).toBeCloseTo(r.player.z + ESCORT.spacing, 9);
  // The step after is no jump: he holds there, the trail still short.
  expect(r.of(r.step([call]), 'ivo')).toMatchObject({ x: after.x, z: after.z, motion: 'idle' });
  // A jump told outright (a wake where the player lay): the trail is gone even though they did not move.
  const r2 = rig();
  Object.assign(r2.player, { x: start.x, z: start.z });
  for (let i = 0; i < 60; i++) {
    r2.player.z -= CONFIG.PLAYER.walk * STEP;
    r2.step([call]);
  }
  r2.d.jump();
  r2.player.z -= CONFIG.PLAYER.walk * STEP;
  const woke = r2.of(r2.step([call]), 'ivo')!;
  expect(woke).toMatchObject({ motion: 'idle' });
  expect(woke.x).toBeCloseTo(r2.player.x, 9);
  expect(woke.z).toBeCloseTo(r2.player.z + ESCORT.spacing, 9);
});

test('Hollis comes down with you: the player placed below, the next step stands him just behind them', () => {
  const r = rig([pose('hollis', { x: 0, z: 0 })]);
  Object.assign(r.player, { x: 0, z: 1.6, yaw: 0 });
  const call: StageCall = { id: 'hollis', role: { kind: 'follow', spacing: 1.6 } };
  r.step([call]);
  for (let i = 0; i < 120; i++) {
    r.player.z -= CONFIG.PLAYER.walk * STEP;
    r.step([call]);
  }
  const below = burrowStart();
  Object.assign(r.player, { x: below.x, z: below.z, yaw: below.yaw });
  const down = r.of(r.step([call]), 'hollis')!;
  expect(Math.hypot(down.x - below.x, down.z - below.z)).toBeLessThan(2);
  // And up again, told as a jump (a place cue), with no time passing.
  r.player.x = 0;
  r.player.z = 0;
  r.d.jump();
  const up = r.of(r.step([call], null, 0), 'hollis')!;
  expect(Math.hypot(up.x, up.z)).toBeLessThan(2);
});

test('a jump moves the column too, but nobody held at a spot', () => {
  const fire = placeSpot('campfire', 0);
  const r = rig();
  Object.assign(r.player, { x: fire.x, z: fire.z, yaw: 0 });
  const calls: StageCall[] = [
    { id: 'ivo', role: { kind: 'hold', spot: fire, motion: 'sit' } },
    { id: 'mara', role: { kind: 'column', index: 0 } },
    { id: 'kit', role: { kind: 'column', index: 1 } },
  ];
  for (let i = 0; i < 60; i++) {
    r.player.z -= CONFIG.PLAYER.walk * STEP;
    r.step(calls);
  }
  const below = burrowStart();
  Object.assign(r.player, { x: below.x, z: below.z, yaw: below.yaw });
  const out = r.step(calls);
  expect(r.of(out, 'ivo')).toEqual({ id: 'ivo', x: fire.x, z: fire.z, yaw: fire.yaw, motion: 'sit' });
  // Each at their own place in the line behind where the player now stands (SE-4), never where they were.
  (['mara', 'kit'] as const).forEach((id, i) => {
    const p = r.of(out, id)!;
    expect(Math.hypot(p.x - below.x, p.z - below.z), id).toBeCloseTo((i + 1) * ESCORT.columnSpacing, 6);
  });
});

test('SE-4: after a jump the whole exit column stands in line behind the player, each at their own place, none on another', () => {
  const start = placeSpot('campfire', 0);
  const ids = CAST.map((d) => d.id);
  expect(ids).toHaveLength(19);
  const r = rig();
  Object.assign(r.player, { x: start.x, z: start.z, yaw: 0 });
  const column: StageCall[] = ids.map((id, index) => ({ id, role: { kind: 'column', index } }));
  for (let i = 0; i < 30; i++) {
    r.player.z -= CONFIG.PLAYER.walk * STEP;
    r.step(column);
  }
  // A Continue into the exit dusk, or a debug jump: the player stands somewhere else, turned another way.
  Object.assign(r.player, { x: start.x + 20, z: start.z - 10, yaw: Math.PI / 2 }); // facing +x: behind is -x
  const out = r.step(column);
  ids.forEach((id, i) => {
    const p = r.of(out, id)!;
    expect(r.player.x - p.x, id).toBeCloseTo((i + 1) * ESCORT.columnSpacing, 6);
    expect(p.z, id).toBeCloseTo(r.player.z, 6);
  });
  for (let i = 0; i < ids.length; i++) {
    for (let k = i + 1; k < ids.length; k++) {
      const a = r.of(out, ids[i])!, b = r.of(out, ids[k])!;
      expect(Math.hypot(a.x - b.x, a.z - b.z), `${ids[i]} and ${ids[k]}`).toBeGreaterThanOrEqual(ESCORT.columnSpacing - 1e-6);
    }
  }
});

test("after a reload the column starts in line behind the player, each at their own place, never at the sim's spots across the buildings", () => {
  // A death in the final run reloads its dusk: the story has stood nobody yet, and the sim has them at the dusk routine.
  const start = placeSpot('campfire', 0);
  const ids = ['mara', 'kit', 'rook'] as const;
  const r = rig(ids.map((id, i) => pose(id, { x: start.x + 30 + i, z: start.z - 25 })));
  Object.assign(r.player, { x: start.x, z: start.z, yaw: 0 });
  const column: StageCall[] = ids.map((id, index) => ({ id, role: { kind: 'column', index } }));
  const out = r.step(column);
  ids.forEach((id, i) => {
    const p = r.of(out, id)!;
    expect(Math.hypot(p.x - start.x, p.z - (start.z + (i + 1) * ESCORT.columnSpacing)), id).toBeLessThan(1e-6);
  });
  // As the player walks on they take their places on the trail, each columnSpacing further back.
  let last: readonly StagePose[] = out;
  for (let i = 0; i < 240; i++) {
    r.player.z -= CONFIG.PLAYER.walk * STEP;
    last = r.step(column);
  }
  ids.forEach((id, i) => {
    const p = r.of(last, id)!;
    expect(p.z - r.player.z, id).toBeCloseTo((i + 1) * ESCORT.columnSpacing, 1);
    expect(p.x, id).toBeCloseTo(r.player.x, 2);
  });
});

test("a scene that ends with a jump leaves its actors where it ended: the column walks on from there", () => {
  const r = rig();
  const fire = placeSpot('campfire', 0);
  Object.assign(r.player, { x: fire.x, z: fire.z, yaw: 0 });
  const column: StageCall[] = [{ id: 'mara', role: { kind: 'column', index: 0 } }];
  const actor = { who: 'mara' as const, x: fire.x + 3, z: fire.z + 2, yaw: 1, motion: 'idle' as const };
  // The scene hands the player back (a jump), and its last frame is staged with no time.
  r.d.jump();
  r.step(column, [actor], 0);
  const next = r.of(r.step(column), 'mara')!;
  expect(Math.hypot(next.x - actor.x, next.z - actor.z)).toBeLessThan(CONFIG.PLAYER.sprint * 1.25 * STEP + 1e-6);
});

test('a guide walks the route and waits for a player who has fallen behind', () => {
  const fire = placeSpot('campfire', 0);
  const far = { x: fire.x + 3 * ESCORT.guideWait, z: fire.z };
  const r = rig([pose('rook', fire)]);
  Object.assign(r.player, { x: fire.x, z: fire.z });
  const call: StageCall = { id: 'rook', role: { kind: 'guide', route: [far] } };
  const a = r.of(r.step([call], null, 0.25), 'rook')!;
  expect(a.x - fire.x).toBeCloseTo(CONFIG.PLAYER.walk * 0.25, 5);
  expect(a.motion).toBe('walk');
  // The player stays put: once Rook is guideWait away, he waits, turned to them.
  let p = a;
  for (let i = 0; i < 600; i++) p = r.of(r.step([call]), 'rook')!;
  expect(p.x - r.player.x).toBeGreaterThanOrEqual(ESCORT.guideWait);
  expect(p.x - r.player.x).toBeLessThan(ESCORT.guideWait + 0.2);
  expect(p.motion).toBe('idle');
  expect(p.yaw).toBeCloseTo(-Math.PI / 2, 5); // facing west, back at the player
  // The same route handed again as a new array is the same walk: he does not start over.
  const again = r.of(r.step([{ id: 'rook', role: { kind: 'guide', route: [{ ...far }] } }]), 'rook')!;
  expect(again).toMatchObject({ x: p.x, z: p.z });
  // The player catches up, and he walks on.
  r.player.x = p.x - 1;
  expect(r.of(r.step([call]), 'rook')!.x).toBeGreaterThan(p.x);
});

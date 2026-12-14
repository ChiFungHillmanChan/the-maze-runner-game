import { expect, test } from 'vitest';
import { MISSED_REACH, SIT_EYE, TopWalk, eyeOver, holdOnWall, liftOf, wallTarget, withoutClimb } from '../../src/game/climb';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { edgeIsVertical } from '../../src/core/grid';
import { shiftPoseAt } from '../../src/core/timeline';
import { shiftWallCenter } from '../../src/core/wallBoxes';
import { createWorld } from '../../src/core/world';
import { FREE_RULES } from '../../src/story/beat';
import type { Interaction, UseAnchor } from '../../src/game/interact';
import { newPlayer } from '../../src/game/player';
import type { StoryUseKind } from '../../src/story/beat';

// Ending 14's climb, the game's side (A1, spec 10.3): the hold on the perch, and what Use may be on the wall and at
// its foot.

const story = (use: StoryUseKind, priority = 2): UseAnchor => ({ x: 4, z: -68.8, reach: 1.6, priority, target: { kind: 'story', use, prompt: use, verb: use } });
const talk: UseAnchor = { x: 5.6, z: -67.8, reach: 2, priority: 0, target: { kind: 'talk', npc: 'kit' } };
const truck: UseAnchor = { x: 4, z: -68, reach: 2, priority: 5, target: { kind: 'truck', act: 'out', prompt: 'Get out', verb: 'Get out' } };

test('held on the wall: on the perch and upright, with the look left alone', () => {
  const p = newPlayer(0);
  Object.assign(p, { x: 1, z: 2, yaw: 0.7, pitch: 1.1, crouched: true });
  holdOnWall(p, { x: 4, z: -68.8, y: 12 });
  expect([p.x, p.z, p.crouched, p.yaw, p.pitch]).toEqual([4, -68.8, false, 0.7, 1.1]);
});

test("on the wall Use is the route's own offer and nothing else: not Kit at the foot, not the truck, not the route's start", () => {
  for (const use of ['wallReach', 'wallDown'] as const) {
    const offer = story(use, 9);
    expect(wallTarget([talk, truck, story('climbWall'), offer, story('openBox')])).toBe(offer.target);
  }
  // NG-1: a reach for a wrong mark is never an offer, whoever names one.
  expect(wallTarget([talk, story('wallStray', 9)])).toBeNull();
  // A Use with nothing offered is what the story hears as a missed reach: it has no words, for it is never shown.
  expect(MISSED_REACH).toEqual({ kind: 'story', use: 'wallStray', prompt: '', verb: '' });
  expect(wallTarget([talk, truck, story('climbWall'), story('openBox')])).toBeNull(); // the look on no mark: nothing to press
  expect(wallTarget([])).toBeNull();
});

test("no way onto the wall seated or armed: the route's start is taken out, and every other use is left", () => {
  const rest: UseAnchor[] = [talk, truck, story('openBox')];
  expect(withoutClimb([talk, story('climbWall'), truck, story('openBox')])).toEqual(rest);
  expect(withoutClimb(rest)).toEqual(rest);
  const kinds = (a: readonly UseAnchor[]): Interaction['kind'][] => a.map((x) => x.target.kind);
  expect(kinds(withoutClimb([story('climbWall')]))).toEqual([]);
});

test('beta stage 05: the lift is the perch\'s or the top\'s; a sitter\'s eye is low; on a top Use is the top\'s own', () => {
  expect(liftOf(FREE_RULES)).toBe(0);
  expect(liftOf({ ...FREE_RULES, perch: { x: 0, z: 0, y: 5 } })).toBe(5);
  const top = { y: 32, sit: true, raised: true, pads: [] };
  expect(liftOf({ ...FREE_RULES, top })).toBe(32);
  expect(eyeOver({ ...FREE_RULES, top }, CONFIG.PLAYER.eye)).toBe(SIT_EYE);
  expect(eyeOver({ ...FREE_RULES, top: { ...top, sit: false } }, CONFIG.PLAYER.eye)).toBe(CONFIG.PLAYER.eye);
  expect(wallTarget([talk, story('topSit')])).toMatchObject({ use: 'topSit' });
  expect(wallTarget([talk, story('topStand')])).toMatchObject({ use: 'topStand' });
});

test('beta stage 05: the walk on the tops keeps you on the strip, and a sliding shift wall carries you', () => {
  const world = createWorld(77), t0 = CONFIG.WAVE_TIMES[0];
  // A shift wall the first wave of night 1 moves: it slides over SHIFT_DURATION from t0.
  const k = 1, sw = world.shiftWalls.find((w) => world.states[k][w.id] !== world.states[k - 1][w.id])!;
  expect(sw).toBeDefined();
  const at = (t: number): TimePoint => ({ day: 1, phase: 'night', t });
  const top = { y: CONFIG.WALL_H, sit: false, raised: false, pads: [] };
  const from = shiftWallCenter(sw, shiftPoseAt(world, at(t0 + 1))[sw.id]);
  const p = { x: from.x, z: from.z }, walk = new TopWalk();
  expect(walk.step(p, top, world, at(t0 + 1))).toEqual({ x: 0, z: 0 });
  expect([p.x, p.z]).toEqual([from.x, from.z]);
  const ride = walk.step(p, top, world, at(t0 + 4));
  const to = shiftWallCenter(sw, shiftPoseAt(world, at(t0 + 4))[sw.id]);
  expect(ride.x).toBeCloseTo(to.x - from.x, 6);
  expect(ride.z).toBeCloseTo(to.z - from.z, 6);
  expect(Math.hypot(to.x - from.x, to.z - from.z)).toBeGreaterThan(0.1);
  expect(p.x).toBeCloseTo(to.x, 6);
  expect(p.z).toBeCloseTo(to.z, 6);
  // A step off the strip's side is put back on it.
  p.x += edgeIsVertical(sw.edges[0]) ? 1 : 0;
  p.z += edgeIsVertical(sw.edges[0]) ? 0 : 1;
  const still = walk.step(p, top, world, at(t0 + 4));
  expect(Math.hypot(still.x, still.z)).toBe(0);
  expect(Math.hypot(p.x - to.x, p.z - to.z)).toBeCloseTo(CONFIG.WALL_T / 2, 6);
  walk.reset();
  expect(walk.step(p, top, world, at(t0 + 1))).toEqual({ x: 0, z: 0 });
});

test("S20: on a set piece's pad its own Use is offered over the top's Sit (the floating wall's note, the desk)", () => {
  // The browser (2026-12-05): on the floating wall the prompt was Sit, and the note could never be read: the story
  // offered it above Sit, but the top's list did not hold it, and the list's first offer won whatever its priority.
  for (const use of ['pieceNote', 'pieceDesk'] as const) {
    const sit = story('topSit', 9), piece = story(use, 10);
    expect(wallTarget([sit, piece])).toBe(piece.target);
    expect(wallTarget([piece, sit])).toBe(piece.target);
  }
  const sit = story('topSit', 9);
  expect(wallTarget([sit, story('openBox', 10)])).toBe(sit.target); // the ground's uses are still never offered up there
});

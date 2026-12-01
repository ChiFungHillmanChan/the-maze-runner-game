import { expect, test } from 'vitest';
import { MISSED_REACH, holdOnWall, wallTarget, withoutClimb } from '../../src/game/climb';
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

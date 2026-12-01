import { readFileSync } from 'node:fs';
import { beforeEach, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { segmentEntry, type WallBox } from '../../src/core/wallBoxes';
import {
  ARM, ChaseRig, PIVOT_Y, armCut, blendCam, chaseDown, easeArm, handPoint, isThin, pivotHeight, sightClear, stepYaw, talkClear, thinStop, wideFov,
  type ChaseCam, type ChaseFrom, type SceneYou, type Spot3,
} from '../../src/game/chase';
import { newPlayer, stepPlayer, type PlayerState } from '../../src/game/player';
import { segmentHitsBox } from '../../src/ui/nameTags';

// The chase camera's maths (game/chase): the pose behind and above you, the wall cut, the arm's eases, the right-button
// orbit and its return, the body's turn, the lantern's hand, the talk's two-shot from the side, a scene key pushed
// back as the chase, a hand-made scene camera and the hand-back blend. Pure: no three, no DOM.

const DEG = Math.PI / 180;
const P0: ChaseFrom = { x: 0, z: 0, yaw: 0, pitch: 0 };
const dt = 1 / 60;
/** A wall across the arm behind P0: x −5…5, z…z + 0.4. */
const wallAt = (z: number): WallBox => ({ minX: -5, maxX: 5, minZ: z, maxZ: z + 0.4, line: 'x', moving: false });
const fresh = (): ChaseRig => new ChaseRig(70);
/** The camera's facing (its look's yaw, as a Player's) and its down-angle, from where it is and what it looks at. */
const yawOf = (c: ChaseCam): number => Math.atan2(c.lookX - c.x, -(c.lookZ - c.z));
const downOf = (c: ChaseCam): number => Math.atan2(c.y - c.lookY, Math.hypot(c.x - c.lookX, c.z - c.lookZ));
const armOf = (c: ChaseCam): number => Math.hypot(c.x - c.lookX, c.y - c.lookY, c.z - c.lookZ);
const FIELDS = ['x', 'y', 'z', 'lookX', 'lookY', 'lookZ', 'fov'] as const;
const out: Spot3 = { x: 0, y: 0, z: 0 };
const made: ChaseCam = { x: 1, y: 2.2, z: 5, lookX: 0.5, lookY: 1.4, lookZ: 1, fov: 45 };
const far: ChaseCam = { x: 10, y: 6, z: -8, lookX: 12, lookY: 1, lookZ: -20, fov: 50 };

let rig: ChaseRig;
beforeEach(() => {
  rig = fresh();
});

test('the full pose: 3.2 m back flat, 2.65 m up, looking at a pivot ≈ 1.91 m up', () => {
  expect(PIVOT_Y).toBeCloseTo(2.65 - 3.2 * Math.tan((13 * Math.PI) / 180), 6);
  expect(PIVOT_Y).toBeCloseTo(1.9112, 4);
  expect(ARM).toBeCloseTo(3.2 / Math.cos(13 * DEG), 9);
  expect(rig.follow(P0, 1.7, [], dt)).toBe(true);
  expect([rig.cam.x, rig.cam.y, rig.cam.z]).toEqual([expect.closeTo(0, 6), expect.closeTo(2.65, 6), expect.closeTo(3.2, 6)]);
  expect([rig.cam.lookX, rig.cam.lookZ]).toEqual([0, 0]);
  expect(rig.cam.lookY).toBeCloseTo(PIVOT_Y, 6);
  expect(rig.cam.fov).toBe(70);
  expect(rig.bodyShown).toBe(true);
});

test('the pose follows the player\'s spot and facing: behind is against the way they face', () => {
  expect(rig.follow({ x: 5, z: -3, yaw: Math.PI / 2, pitch: 0 }, 1.7, [], dt)).toBe(true);
  // facing +x, so the camera is 3.2 m toward −x
  expect([rig.cam.x, rig.cam.y, rig.cam.z]).toEqual([expect.closeTo(1.8, 9), expect.closeTo(2.65, 9), expect.closeTo(-3, 9)]);
  expect([rig.cam.lookX, rig.cam.lookZ]).toEqual([5, -3]);
});

test('pitch swings the camera round the pivot at ARM, its down-angle clamped to −10°…65°', () => {
  expect(chaseDown(0)).toBeCloseTo(13 * DEG, 9);
  expect(chaseDown(0.1)).toBeCloseTo(13 * DEG - 0.1, 9);
  expect(chaseDown(-1.4)).toBeCloseTo(65 * DEG, 9);
  expect(chaseDown(1.4)).toBeCloseTo(-10 * DEG, 9);
  for (const pitch of [-1.4, 0, 0.1, 1.4]) {
    const r = fresh();
    expect(r.follow({ ...P0, pitch }, 1.7, [], dt)).toBe(true);
    expect(armOf(r.cam)).toBeCloseTo(ARM, 9);
    expect(downOf(r.cam)).toBeCloseTo(chaseDown(pitch), 9);
    expect(yawOf(r.cam)).toBeCloseTo(0, 9);
    expect([r.cam.lookX, r.cam.lookY, r.cam.lookZ]).toEqual([0, expect.closeTo(PIVOT_Y, 9), 0]);
  }
});

test('a crouch lowers the pivot by the eye\'s drop', () => {
  expect(pivotHeight(1.0)).toBeCloseTo(PIVOT_Y - 0.7, 9);
  expect(pivotHeight(CONFIG.PLAYER.eye)).toBe(PIVOT_Y);
  rig.follow(P0, 1.0, [], dt);
  expect(rig.cam.lookY).toBeCloseTo(PIVOT_Y - 0.7, 9);
  expect(rig.cam.y).toBeCloseTo(2.65 - 0.7, 9);
});

test('segmentEntry gives the grown box\'s entry share, 0 from inside, Infinity on a miss; segmentHitsBox is unchanged', () => {
  const b = { minX: -1, maxX: 1, minZ: 2, maxZ: 2.4 };
  expect(segmentEntry(0, 0, 0, 4, b, 0.3)).toBeCloseTo(1.7 / 4, 9);
  expect(segmentEntry(0, 0, 0, 4, b, 0)).toBeCloseTo(2 / 4, 9);
  expect(segmentEntry(1.2, 0, 1.2, 4, b, 0.3)).toBeCloseTo(1.7 / 4, 9); // beside the raw box, inside the grown one
  expect(segmentEntry(1.2, 0, 1.2, 4, b, 0)).toBe(Infinity);
  expect(segmentEntry(0, 0, 0, 1, b, 0.3)).toBe(Infinity); // stops short
  expect(segmentEntry(0, 2.2, 0, 4, b, 0)).toBe(0);
  expect(segmentEntry(5, 0, 5, 4, b, 0)).toBe(Infinity);
  expect([segmentHitsBox(0, 0, 0, 4, b), segmentHitsBox(5, 0, 5, 4, b)]).toEqual([true, false]);
});

test('armCut is the share of the reach left before the first grown box', () => {
  expect(armCut(0, 0, 0, 1, 3.2, [])).toBe(1);
  expect(armCut(0, 0, 0, 1, 3.2, [wallAt(2), wallAt(1)])).toBeCloseTo(0.7 / 3.2, 9);
  expect(armCut(0, 0, 0, 1, 3.2, [wallAt(5)])).toBe(1);
  expect(armCut(0, 0, 0, -1, 3.2, [wallAt(1)])).toBe(1); // the wall is ahead, the arm behind
});

test('a wall behind cuts the arm 0.3 m clear of it, at once', () => {
  rig.follow(P0, 1.7, [wallAt(2)], dt);
  expect(rig.cam.z).toBeCloseTo(1.7, 6);
  expect(rig.arm).toBeCloseTo((ARM * 1.7) / 3.2, 9);
  expect(armOf(rig.cam)).toBeCloseTo(rig.arm, 9);
  expect(downOf(rig.cam)).toBeCloseTo(13 * DEG, 9);
});

test('easeArm comes in at once and goes out at outSpeed at most', () => {
  expect(easeArm(3, 1, dt)).toBe(1);
  expect(easeArm(1, 3, dt)).toBeCloseTo(1 + 4 * dt, 12);
  expect(easeArm(1, 1.01, dt)).toBe(1.01);
  expect(easeArm(1, 3, 1)).toBe(3);
});

test('the arm eases back out at no more than 4 m/s', () => {
  rig.follow(P0, 1.7, [wallAt(2)], dt);
  const cut = rig.arm;
  let last = cut, frames = 0;
  while (rig.arm < ARM && frames < 120) {
    expect(rig.follow(P0, 1.7, [], dt)).toBe(true);
    expect(rig.arm).toBeGreaterThan(last);
    expect(rig.arm - last).toBeLessThanOrEqual(4 * dt + 1e-12);
    expect(armOf(rig.cam)).toBeCloseTo(rig.arm, 9);
    last = rig.arm;
    frames++;
  }
  expect(rig.arm).toBe(ARM);
  expect(frames).toBeGreaterThanOrEqual((ARM - cut) / (4 * dt));
});

test('a moving wall sweeping across the arm brings it in every frame it crosses', () => {
  let unplaced = 0;
  for (let i = 0; i <= 35; i++) {
    const z = 4 - i * 0.1; // on to 0.5 m behind the pivot: the arm drops under minArm mid-sweep
    const placed = rig.follow(P0, 1.7, [{ ...wallAt(z), moving: true }], dt);
    expect(placed, `z ${z}`).toBe(rig.arm >= CONFIG.CHASE.minArm);
    if (placed) expect(rig.cam.z).toBeLessThanOrEqual(z - 0.3 + 1e-9);
    else unplaced++;
  }
  expect(unplaced).toBe(3); // z 0.7, 0.6 and 0.5: the frame it drops under, and each frame after while the wall is that near
});

test('under 0.5 m the frame is first person; from 0.5 to 0.7 m it is placed with the body hidden', () => {
  expect(fresh().follow(P0, 1.7, [wallAt(0.75)], dt)).toBe(false);
  const r = fresh(); expect(r.follow(P0, 1.7, [wallAt(0.95)], dt)).toBe(true); expect(r.bodyShown).toBe(false);
  const s = fresh(); s.follow(P0, 1.7, [wallAt(1.1)], dt); expect(s.bodyShown).toBe(true);
  const t = fresh(); t.follow(P0, 1.7, [], dt); expect(t.follow(P0, 1.7, [wallAt(0.75)], dt)).toBe(false);
  expect(t.bodyShown).toBe(false);
});

test('a pivot inside a grown box measures from the raw box, and one inside the raw box too ignores it', () => {
  expect(fresh().follow(P0, 1.7, [{ ...wallAt(0.2) }], dt)).toBe(false); // raw entry 0.2 m flat: under minArm
  const r = fresh(); r.follow(P0, 1.7, [{ ...wallAt(-0.1) }], dt); // the pivot inside the raw box: ignored
  expect(r.cam.z).toBeCloseTo(3.2, 6);
});

/** Whether the camera stands inside box `b` (raw): never, for a placed chase. */
const insideBox = (c: ChaseCam, b: WallBox): boolean => c.x > b.minX && c.x < b.maxX && c.z > b.minZ && c.z < b.maxZ;
const WALK = { forward: 1, strafe: 0, sprint: false, lookDX: 0, lookDY: 0, crouch: false };
/**
 * The real player step with forward held among `boxes`, the chase following each frame, the yaw turned by `turn(p)` a
 * frame after the step: the frames drawn first person and the frames the camera stood inside a box.
 */
const walkPast = (p: PlayerState, boxes: WallBox[], frames: number, turn: (p: PlayerState) => number) => {
  const r = fresh(), src = () => boxes;
  r.reset(p.yaw);
  let firstPerson = 0, inBox = 0;
  for (let i = 0; i < frames; i++) {
    stepPlayer(p, WALK, src, dt);
    p.yaw += turn(p);
    if (!r.follow(p, CONFIG.PLAYER.eye, boxes, dt)) firstPerson++;
    else if (boxes.some((b) => insideBox(r.cam, b))) inBox++;
  }
  return { firstPerson, inBox };
};
/** A player at (x, z) facing `yaw`. */
const standing = (x: number, z: number, yaw: number): PlayerState => Object.assign(newPlayer(0), { x, z, yaw, pitch: 0 });

test('a line through a box\'s margin only, out again, does not cut the arm; one meeting the box, or ending in the margin, does (I1)', () => {
  // A pillar too wide to be thin (1 m by 0.4 m), so only the corner rule decides.
  const pillar = { minX: -0.8, maxX: 0.2, minZ: 1, maxZ: 1.4, line: 'x' as const, moving: false };
  const wall = { ...pillar, minX: -2, maxX: 2 };
  expect(isThin(pillar)).toBe(false);
  expect(armCut(0.45, 0, 0, 1, 3.2, [pillar])).toBe(1); // 0.25 m beside the pillar: through its margin and out
  expect(armCut(0.45, 0, 0, 1, 3.2, [wall])).toBeCloseTo(0.7 / 3.2, 9); // the box itself: cut 0.3 m short of it
  expect(armCut(0.45, 0, 0, 1, 1.5, [pillar])).toBeCloseTo(0.7 / 1.5, 9); // ends inside the margin: cut at the margin
  expect(armCut(-1.05, 0, 0, 1, 3.2, [pillar])).toBe(1); // the other side, the same
  expect(armCut(0.5, -2, 0, 1, 4.5, [pillar])).toBe(1); // the line on the margin's very edge, passing it
});

test('touching a wall end on a quick turn round it never draws first person, nor puts the camera in the wall (I1)', () => {
  // The review's case: a 4 m wall end, 0.6 m thick; you walk east touching its south face, then turn 90° north round its
  // end in 0.25, 0.5 or 1 s. The back line then clips the end's margin while the body slides off the corner.
  const wall = { minX: -4, maxX: 0, minZ: -0.3, maxZ: 0.3, line: 'x' as const, moving: false };
  for (const gap of [0, 0.05, 0.1]) for (const seconds of [0.25, 0.5, 1]) {
    let turned = 0;
    const per = Math.PI / 2 / (seconds * 60);
    const seen = walkPast(standing(-3, 0.3 + CONFIG.PLAYER.radius + gap, Math.PI / 2), [wall], 240, (p) => {
      if (p.x <= -0.1 || turned >= Math.PI / 2) return 0;
      turned += per;
      return -per;
    });
    expect(seen, `gap ${gap}, ${seconds} s`).toEqual({ firstPerson: 0, inBox: 0 });
  }
});

test('brushing a trunk with forward held never draws first person, nor puts the camera in the trunk (I1)', () => {
  // A 0.6 m trunk; you walk at it from 4 m off at a spread of facings and offsets, slide round it and on.
  const trunk = { minX: -0.3, maxX: 0.3, minZ: -0.3, maxZ: 0.3, line: 'x' as const, moving: false };
  let walks = 0;
  for (let off = -0.9; off <= 0.9; off += 0.05) for (let deg = -20; deg <= 20; deg += 5) {
    const yaw = Math.PI / 2 + deg * DEG; // eastward, give or take
    const seen = walkPast(standing(-4, off, yaw), [trunk], 180, () => 0);
    expect(seen, `offset ${off.toFixed(2)}, ${deg}°`).toEqual({ firstPerson: 0, inBox: 0 });
    walks++;
  }
  expect(walks).toBeGreaterThan(300);
});

/** A square trunk `side` m across centred at (x, z). */
const trunkAt = (x: number, z: number, side = 0.6): WallBox => ({ minX: x - side / 2, maxX: x + side / 2, minZ: z - side / 2, maxZ: z + side / 2, line: 'x', moving: false });
/** Whether the camera stands inside box `b` grown by `clear`, by more than a hair. */
const inMargin = (c: ChaseCam, b: WallBox): boolean => {
  const g = CONFIG.CHASE.clear - 1e-6;
  return c.x > b.minX - g && c.x < b.maxX + g && c.z > b.minZ - g && c.z < b.maxZ + g;
};

test('a box is thin when both its flat sides are at most CHASE.thin (0.8 m): trunks and posts, not walls or big props (R28)', () => {
  expect(CONFIG.CHASE.thin).toBe(0.8);
  expect(isThin(trunkAt(0, 0, 0.5))).toBe(true);
  expect(isThin(trunkAt(0, 0, 0.8))).toBe(true); // the forest's widest trunk, r 0.4
  expect(isThin({ ...trunkAt(0, 0, 0.8), maxX: 0.41 })).toBe(false);
  expect(isThin({ ...trunkAt(0, 0, 0.2), maxZ: 0.5 })).toBe(true); // 0.2 by 0.6
  expect(isThin(wallAt(2))).toBe(false);
});

test('a trunk between you and the camera leaves the arm full: thin things do not pull the camera in (R28)', () => {
  for (const z of [0.5, 1, 1.5, 2, 2.4]) {
    const r = fresh();
    expect(r.follow(P0, 1.7, [trunkAt(0, z)], dt), `trunk at ${z}`).toBe(true);
    expect(r.arm, `trunk at ${z}`).toBe(ARM);
    expect(r.bodyShown).toBe(true);
    expect(armCut(0, 0, 0, 1, 3.2, [trunkAt(0, z)])).toBe(1);
  }
  // A wall at the same place still cuts as now.
  const w = fresh(); w.follow(P0, 1.7, [wallAt(1.5)], dt);
  expect(w.arm).toBeCloseTo((ARM * 1.2) / 3.2, 9);
});

test('a camera place inside a trunk\'s margin stops just short of it, at once; it never ends in one (R28)', () => {
  // The full arm ends 3.2 m back flat: a 0.6 m trunk at 3.3 holds that place in its margin (2.7…3.9 with clear).
  const r = fresh();
  expect(r.follow(P0, 1.7, [], dt)).toBe(true);
  expect(r.follow(P0, 1.7, [trunkAt(0, 3.3)], dt)).toBe(true);
  expect(r.cam.z).toBeCloseTo(2.7, 9);
  expect(r.arm).toBeCloseTo((ARM * 2.7) / 3.2, 9);
  expect(inMargin(r.cam, trunkAt(0, 3.3))).toBe(false);
  // As the trunk moves out past the end, the arm follows it out; never in its margin.
  for (let z = 3.3; z <= 4.2; z += 0.05) {
    expect(r.follow(P0, 1.7, [trunkAt(0, z)], dt)).toBe(true);
    expect(inMargin(r.cam, trunkAt(0, z)), `trunk at ${z}`).toBe(false);
  }
  expect(r.arm).toBe(ARM);
  // thinStop on its own: back to the trunk's margin when the cut allows nothing past it.
  expect(thinStop(0, 0, 0, 1, 3.2, 1, 1, [trunkAt(0, 3.3)])).toBeCloseTo(2.7 / 3.2, 9);
  expect(thinStop(0, 0, 0, 1, 3.2, 0.5, 1, [trunkAt(0, 3.3)])).toBe(0.5); // not in it: as it is
});

test('an arm easing out passes a trunk in one step, never stopping in its margin; short of it when a wall behind leaves no room (R28)', () => {
  const r = fresh();
  r.follow(P0, 1.7, [wallAt(1)], dt); // a wall pulls the arm in to 0.7 m flat
  expect(r.cam.z).toBeCloseTo(0.7, 9);
  const trunk = trunkAt(0, 1.6); // margin 1.0…2.2 m back
  let jumps = 0, last = r.cam.z;
  for (let i = 0; i < 90; i++) {
    expect(r.follow(P0, 1.7, [trunk], dt)).toBe(true);
    expect(inMargin(r.cam, trunk), `frame ${i}`).toBe(false);
    if (r.cam.z - last > 0.5) jumps++;
    last = r.cam.z;
  }
  expect(jumps).toBe(1);
  expect(r.arm).toBe(ARM);
  // A wall right behind the trunk (its margin starting inside the trunk's): the arm stays short of the trunk.
  const s = fresh();
  s.follow(P0, 1.7, [wallAt(1)], dt);
  for (let i = 0; i < 90; i++) s.follow(P0, 1.7, [trunk, wallAt(2.3)], dt);
  expect(s.cam.z).toBeCloseTo(1.0, 9);
  expect(inMargin(s.cam, trunk)).toBe(false);
});

test('a scene key pushed back keeps its full arm past a trunk, and stops short of one its camera would end in (R28)', () => {
  const key: ChaseCam = { x: 0, y: 1.7, z: 0, lookX: 0, lookY: 1.7, lookZ: -1, fov: 50 };
  const you: SceneYou = { x: 0, y: 0, z: 0, yaw: 0 };
  expect(rig.scene(you, key, [trunkAt(0, 1.5)])).toBe(true);
  expect(armOf(rig.cam)).toBeCloseTo(ARM, 9);
  expect(rig.scene(you, key, [trunkAt(0, 3.3)])).toBe(true);
  expect(rig.cam.z).toBeCloseTo(2.7, 9);
});

test('wideFov keeps a 16:9 frame\'s width on a narrower screen, its tangent at most 1.5 times; 16:9 and wider as they are (R26)', () => {
  const tan = (deg: number): number => Math.tan((deg * DEG) / 2);
  /** The horizontal half-angle's tangent a vertical fov gives at `aspect`: the frame's width. */
  const width = (fov: number, aspect: number): number => tan(fov) * aspect;
  expect(wideFov(70, 16 / 9)).toBe(70);
  expect(wideFov(70, 21 / 9)).toBe(70);
  expect(wideFov(50, 2)).toBe(50);
  for (const fov of [45, 50, 55, 70]) {
    for (const aspect of [16 / 10, 3 / 2, 4 / 3]) {
      expect(width(wideFov(fov, aspect), aspect), `${fov}° at ${aspect.toFixed(3)}`).toBeCloseTo(width(fov, 16 / 9), 9);
      expect(tan(wideFov(fov, aspect))).toBeLessThanOrEqual(1.5 * tan(fov) + 1e-12);
    }
    // At 1:1 and on a phone held upright, the cap: 1.5 times the tangent, the width then short of 16:9's.
    for (const aspect of [1, 9 / 16]) expect(tan(wideFov(fov, aspect)), `${fov}° at ${aspect}`).toBeCloseTo(1.5 * tan(fov), 9);
  }
  expect(wideFov(70, 16 / 10)).toBeCloseTo(75.77, 2);
  expect(wideFov(70, 4 / 3)).toBeCloseTo(86.07, 2);
  expect(wideFov(70, 1)).toBeCloseTo(92.81, 2);
  expect(wideFov(70, Number.NaN)).toBe(70);
});

test('one box query at the pivot covers the whole arm', () => { expect(ARM + CONFIG.CHASE.clear).toBeLessThan(CONFIG.CELL); });

test('right held orbits (yaw unlimited, pitch within the clamp); let go, it is back behind in 0.35 s the short way round', () => {
  rig.look(true, 4 * Math.PI + 0.5, 0, 0);
  rig.follow(P0, 1.7, [], dt);
  expect(yawOf(rig.cam)).toBeCloseTo(0.5, 9); // the facing offset is 0.5 (mod 2π)
  expect(armOf(rig.cam)).toBeCloseTo(ARM, 9);
  rig.look(true, 0, 10, 0);
  rig.follow(P0, 1.7, [], dt);
  expect(downOf(rig.cam)).toBeCloseTo(-10 * DEG, 9);
  rig.look(true, 0, -0.1, 0); // the offset was held at the clamp, so it answers at once
  rig.follow(P0, 1.7, [], dt);
  expect(downOf(rig.cam)).toBeCloseTo(-10 * DEG + 0.1, 9);
  rig.look(true, 0, 0.1, 0);
  rig.look(false, 0, 0, 0);
  rig.follow(P0, 1.7, [], 0.175);
  const half = yawOf(rig.cam);
  expect(half).toBeGreaterThan(0);
  expect(half).toBeLessThan(0.5); // never via 2π
  expect(half).toBeCloseTo(0.25, 9); // 1 − smoothstep(0.5) = 0.5 of the wrapped 0.5
  expect(downOf(rig.cam)).toBeCloseTo(13 * DEG - 11.5 * DEG, 9); // half of the 23° the clamp allowed
  rig.follow(P0, 1.7, [], 0.175);
  expect([rig.cam.x, rig.cam.y, rig.cam.z]).toEqual([expect.closeTo(0, 9), expect.closeTo(2.65, 9), expect.closeTo(3.2, 9)]);
  rig.follow(P0, 1.7, [], dt);
  expect([rig.cam.x, rig.cam.y, rig.cam.z]).toEqual([expect.closeTo(0, 9), expect.closeTo(2.65, 9), expect.closeTo(3.2, 9)]);
});

test('the orbit goes back the short way from past π, and a fresh hold stops the return where it is', () => {
  rig.look(true, Math.PI + 0.5, 0, 0); // just past half round: back the other way, through π
  rig.look(false, 0, 0, 0);
  rig.follow(P0, 1.7, [], 0.175);
  expect(yawOf(rig.cam)).toBeCloseTo((0.5 - Math.PI) / 2, 9);
  rig.look(true, 0, 0, 0);
  rig.follow(P0, 1.7, [], 0.175);
  expect(yawOf(rig.cam)).toBeCloseTo((0.5 - Math.PI) / 2, 9);
  rig.look(false, 0, 0, 0);
  rig.follow(P0, 1.7, [], 0.35);
  expect(yawOf(rig.cam)).toBeCloseTo(0, 9);
});

test('the orbit pitch clamp counts the player\'s own pitch', () => {
  rig.look(true, 0, -10, 0.2);
  rig.follow({ ...P0, pitch: 0.2 }, 1.7, [], dt);
  expect(downOf(rig.cam)).toBeCloseTo(65 * DEG, 9);
  rig.look(true, 0, 0.1, 0.2);
  rig.follow({ ...P0, pitch: 0.2 }, 1.7, [], dt);
  expect(downOf(rig.cam)).toBeCloseTo(65 * DEG - 0.1, 9);
});

test('the body turns to the way it walks at up to 12 rad/s, never past it; standing, it eases to the camera\'s facing', () => {
  rig.reset(0); rig.face(true, Math.PI / 2, 0, 0.05); expect(rig.bodyYaw).toBeCloseTo(0.6, 9);
  expect(stepYaw(3, -3, 1)).toBeCloseTo(3 + (2 * Math.PI - 6), 9); // the short way, through π
  expect(stepYaw(-3, 3, 1)).toBeCloseTo(-3 - (2 * Math.PI - 6), 9);
  expect(stepYaw(0, 2, 0.5)).toBe(0.5);
  expect(stepYaw(0, 0.2, 0.5)).toBeCloseTo(0.2, 12);
  rig.face(true, Math.PI / 2, 0, 1); expect(rig.bodyYaw).toBeCloseTo(Math.PI / 2, 9); // never past it
  rig.face(false, Math.PI / 2, -1, 0.05); expect(rig.bodyYaw).toBeCloseTo(Math.PI / 2 - 0.6, 9); // standing: the camera's way
  rig.face(false, Math.PI / 2, -1, 1); expect(rig.bodyYaw).toBeCloseTo(-1, 9);
});

test('the lantern hangs at the right hand: 0.25 right, 1.0 up, 0.15 ahead by the body\'s facing', () => {
  expect(handPoint(0, 0, 0, 0, out)).toEqual({ x: expect.closeTo(0.25, 9), y: 1, z: expect.closeTo(-0.15, 9) });
  expect(handPoint(0, 0.3, 0, Math.PI / 2, out)).toEqual({ x: expect.closeTo(0.15, 9), y: expect.closeTo(1.3, 9), z: expect.closeTo(0.25, 9) });
  expect(handPoint(0, 0, 0, 0, out)).toBe(out);
});

test('a placed chase hangs the hand by the body\'s facing at the player\'s feet', () => {
  rig.reset(Math.PI / 2);
  rig.follow({ x: 2, z: 1, yaw: 0, pitch: 0 }, 1.7, [], dt);
  expect(rig.hand).toEqual({ x: expect.closeTo(2.15, 9), y: 1, z: expect.closeTo(1.25, 9) });
});

/** The talk's camera from the midpoint: this far back along your line, and this far aside (R16). */
const TALK_BACK = CONFIG.CHASE.talk.dist * Math.cos(CONFIG.CHASE.talk.angle * DEG);
const TALK_ASIDE = CONFIG.CHASE.talk.dist * Math.sin(CONFIG.CHASE.talk.angle * DEG);

test('the talk is a two-shot from the side: talk.dist from the midpoint, talk.angle off your line on your right, at the eye, on the midpoint talk.lookUp up (R16)', () => {
  expect(CONFIG.CHASE.talk).toEqual({ dist: 2.0, angle: 55, lookUp: 1.2 });
  // P0 faces −z; the partner 2 m ahead: d = (0, −1), your right of it (1, 0), the midpoint (0, −1).
  expect(rig.talk(P0, 1.7, 0, -2, [])).toBe(true);
  expect(rig.cam).toEqual({ x: expect.closeTo(TALK_ASIDE, 9), y: 1.7, z: expect.closeTo(-1 + TALK_BACK, 9), lookX: 0, lookY: 1.2, lookZ: -1, fov: 70 });
  expect(Math.hypot(rig.cam.x - 0, rig.cam.z + 1)).toBeCloseTo(2.0, 9); // 2.0 m from the midpoint
  expect(Math.atan2(TALK_ASIDE, TALK_BACK) / DEG).toBeCloseTo(55, 9); // 55° off the line, behind you
  expect(rig.bodyYaw).toBeCloseTo(0, 9);
  expect(rig.bodyShown).toBe(true);
  expect(rig.hand).toEqual({ x: expect.closeTo(0.25, 9), y: 1, z: expect.closeTo(-0.15, 9) });
});

test('a talk turns the body to a partner off to one side; walls on your right put it on your left, walls on both give no framing: never a shortened one (R16)', () => {
  // The partner to the east: d = (1, 0), your right of it (0, 1), the midpoint (1.5, 0).
  expect(rig.talk(P0, 1.6, 3, 0, [])).toBe(true);
  expect(rig.bodyYaw).toBeCloseTo(Math.PI / 2, 9);
  expect([rig.cam.x, rig.cam.y, rig.cam.z]).toEqual([expect.closeTo(1.5 - TALK_BACK, 9), 1.6, expect.closeTo(TALK_ASIDE, 9)]);
  expect([rig.cam.lookX, rig.cam.lookZ]).toEqual([1.5, 0]);
  // A wall across the right-hand line, near its far end: it would only shorten it, and a talk is never shortened, so the left.
  const south = (z: number): WallBox => ({ minX: -5, maxX: 5, minZ: z, maxZ: z + 0.4, line: 'x', moving: false });
  const r = fresh();
  expect(r.talk(P0, 1.6, 3, 0, [south(TALK_ASIDE - 0.2)])).toBe(true);
  expect([r.cam.x, r.cam.y, r.cam.z]).toEqual([expect.closeTo(1.5 - TALK_BACK, 9), 1.6, expect.closeTo(-TALK_ASIDE, 9)]);
  expect(r.bodyShown).toBe(true);
  // The wall's clear margin counts: 0.25 m past the line's end still blocks it; 0.35 m does not.
  const margin = fresh();
  expect(margin.talk(P0, 1.6, 3, 0, [south(TALK_ASIDE + 0.25)])).toBe(true);
  expect(margin.cam.z).toBeCloseTo(-TALK_ASIDE, 9); // the left
  const past = fresh();
  expect(past.talk(P0, 1.6, 3, 0, [south(TALK_ASIDE + 0.35)])).toBe(true);
  expect(past.cam.z).toBeCloseTo(TALK_ASIDE, 9); // the right, as clear
  // Walls on both sides: no framing (Game draws the talk first person), and the body is not shown.
  const both = fresh();
  expect(both.talk(P0, 1.6, 3, 0, [south(TALK_ASIDE - 0.2), south(-TALK_ASIDE - 0.2)])).toBe(false);
  expect(both.bodyShown).toBe(false);
  expect(both.bodyYaw).toBeCloseTo(Math.PI / 2, 9); // still turned to the partner
  // A wall at the midpoint itself blocks both.
  expect(fresh().talk(P0, 1.6, 3, 0, [{ minX: 1.4, maxX: 1.6, minZ: -0.1, maxZ: 0.1, line: 'x', moving: false }])).toBe(false);
  // The partner on your very spot: the way you face stands in for the line.
  const same = fresh();
  expect(same.talk(P0, 1.7, 0, 0, [])).toBe(true);
  expect([same.cam.x, same.cam.z]).toEqual([expect.closeTo(TALK_ASIDE, 9), expect.closeTo(TALK_BACK, 9)]);
});

test('a side counts as walled when the camera\'s line to your head or the partner\'s meets a box, thin ones too (R16)', () => {
  // The review's post: the partner 2.0 m north, a 0.2 m post 0.8 m east and 0.15 m south of you. Your right (east)
  // camera stands at (TALK_ASIDE, TALK_BACK − 1): its line to you meets the post, so the talk goes to your left (west).
  const post: WallBox = { minX: 0.7, maxX: 0.9, minZ: 0.05, maxZ: 0.25, line: 'z', moving: false };
  const r = fresh();
  expect(r.talk(P0, 1.6, 0, -2, [post])).toBe(true);
  expect([r.cam.x, r.cam.z]).toEqual([expect.closeTo(-TALK_ASIDE, 9), expect.closeTo(TALK_BACK - 1, 9)]);
  expect(segmentHitsBox(TALK_ASIDE, TALK_BACK - 1, 0, 0, post)).toBe(true); // the right camera's line to you
  // A smaller post nearer you, 0.5 m east and 0.05 m south, 0.1 m across: clear of the midpoint line's margin, so only
  // the line to your head walls the right.
  const small: WallBox = { minX: 0.45, maxX: 0.55, minZ: 0, maxZ: 0.1, line: 'z', moving: false };
  expect(talkClear(0, -1, TALK_ASIDE, TALK_BACK - 1, [small])).toBe(true);
  expect(sightClear(TALK_ASIDE, TALK_BACK - 1, 0, 0, [small])).toBe(false);
  const q = fresh();
  expect(q.talk(P0, 1.6, 0, -2, [small])).toBe(true);
  expect(q.cam.x).toBeCloseTo(-TALK_ASIDE, 9);
  // A post on the line from the right camera to the partner only: the left again.
  const t = (TALK_ASIDE * 0.6) / TALK_ASIDE;
  const px = TALK_ASIDE * (1 - t), pz = (TALK_BACK - 1) * (1 - t) - 2 * t; // 60% of the way to the partner
  const near: WallBox = { minX: px - 0.05, maxX: px + 0.05, minZ: pz - 0.05, maxZ: pz + 0.05, line: 'z', moving: false };
  expect(segmentHitsBox(TALK_ASIDE, TALK_BACK - 1, 0, -2, near)).toBe(true);
  const s = fresh();
  expect(s.talk(P0, 1.6, 0, -2, [near])).toBe(true);
  expect(s.cam.x).toBeCloseTo(-TALK_ASIDE, 9);
  // The same post mirrored onto the left as well: walled both sides, so first person.
  const mirror = (b: WallBox): WallBox => ({ ...b, minX: -b.maxX, maxX: -b.minX });
  expect(fresh().talk(P0, 1.6, 0, -2, [post, mirror(post)])).toBe(false);
  // A post clear of all three lines leaves the right as it was.
  const clearPost: WallBox = { minX: 2.6, maxX: 2.8, minZ: 1.4, maxZ: 1.6, line: 'z', moving: false };
  const c = fresh();
  expect(c.talk(P0, 1.6, 0, -2, [clearPost])).toBe(true);
  expect(c.cam.x).toBeCloseTo(TALK_ASIDE, 9);
});

test('a talk ends a running hand-back blend: after it the chase is placed plainly, never from a stale camera (R14)', () => {
  const plain = fresh();
  plain.reset(0);
  plain.follow(P0, 1.7, [], dt);
  for (const walled of [false, true]) {
    const r = fresh();
    r.reset(0);
    r.blendFrom(far);
    expect(r.follow(P0, 1.7, [], dt)).toBe(true);
    expect(r.cam.x).not.toBeCloseTo(plain.cam.x, 3); // the blend is running
    // A talk, placed or not (a wall behind you blocks both sides of the two-shot), ends it.
    expect(r.talk(P0, 1.7, 0, -2, walled ? [wallAt(0.4)] : [])).toBe(!walled);
    expect(r.follow(P0, 1.7, [], dt)).toBe(true);
    expect(r.cam, `walled ${walled}`).toEqual(plain.cam);
  }
});

test('a talk leaves the pulled-in chase arm as it was (Review Focus 5)', () => {
  rig.follow(P0, 1.7, [wallAt(1.2)], dt); const pulled = rig.arm;
  rig.talk(P0, 1.7, 0, -2, []);
  expect(rig.arm).toBe(pulled);
  rig.follow(P0, 1.7, [], dt); expect(rig.arm).toBeLessThanOrEqual(pulled + 4 * dt + 1e-9);
});

test('a scene key is pushed back as the chase at the key\'s fov, cut by walls, and under 0.5 m it is not placed', () => {
  const you: SceneYou = { x: 0, y: 0, z: 0, yaw: 0 };
  const key: ChaseCam = { x: 0, y: 1.7, z: 0, lookX: 0, lookY: 1.7, lookZ: -5, fov: 50 };
  expect(rig.scene(you, key, [])).toBe(true);
  expect([rig.cam.x, rig.cam.y, rig.cam.z]).toEqual([expect.closeTo(0, 9), expect.closeTo(2.65, 9), expect.closeTo(3.2, 9)]);
  expect([rig.cam.lookX, rig.cam.lookY, rig.cam.lookZ]).toEqual([0, expect.closeTo(PIVOT_Y, 9), 0]);
  expect(rig.cam.fov).toBe(50);
  expect(rig.bodyShown).toBe(true);
  expect(rig.scene(you, key, [wallAt(2)])).toBe(true);
  expect(rig.cam.z).toBeCloseTo(1.7, 9);
  expect(rig.scene(you, key, [])).toBe(true); // no ease: the next key is at full arm at once
  expect(rig.cam.z).toBeCloseTo(3.2, 9);
  rig.follow(P0, 1.7, [wallAt(1.2)], dt); // the chase arm pulled in
  const pulled = rig.arm;
  expect(rig.scene(you, key, [])).toBe(true); // a scene neither eases from the chase arm nor moves it
  expect(rig.cam.z).toBeCloseTo(3.2, 9);
  expect(rig.arm).toBe(pulled);
  expect(fresh().scene(you, key, [wallAt(0.75)])).toBe(false);
});

test('a scene key\'s facing, pitch and height over the feet carry into the chase', () => {
  const you: SceneYou = { x: 2, y: 0.5, z: 1, yaw: Math.PI / 2 };
  const rise = Math.tan(-20 * DEG) * 4; // looking 20° down, 4 m along +x
  const key: ChaseCam = { x: 2, y: 0.5 + 1.0, z: 1, lookX: 6, lookY: 0.5 + 1.0 + rise, lookZ: 1, fov: 60 };
  expect(rig.scene(you, key, [])).toBe(true);
  expect(yawOf(rig.cam)).toBeCloseTo(Math.PI / 2, 9);
  expect(downOf(rig.cam)).toBeCloseTo(33 * DEG, 9);
  expect([rig.cam.lookX, rig.cam.lookY, rig.cam.lookZ]).toEqual([2, expect.closeTo(0.5 + pivotHeight(1.0), 9), 1]);
  expect(armOf(rig.cam)).toBeCloseTo(ARM, 9);
  expect(rig.hand).toEqual({ x: expect.closeTo(2.15, 9), y: expect.closeTo(1.5, 9), z: expect.closeTo(1.25, 9) });
});

test('a scene key looking straight down or up has no facing of its own: the chase goes behind you', () => {
  const you: SceneYou = { x: 1, y: 0, z: -2, yaw: 0.7 };
  for (const [lookY, down] of [[-3, 65], [5, -10]] as const) {
    const key: ChaseCam = { x: 1, y: 1.7, z: -2, lookX: 1, lookY, lookZ: -2, fov: 70 };
    expect(rig.scene(you, key, [])).toBe(true);
    expect(yawOf(rig.cam), `${lookY}`).toBeCloseTo(0.7, 9);
    expect(downOf(rig.cam), `${lookY}`).toBeCloseTo(down * DEG, 9);
  }
});

test('film takes a hand-made camera as it is and hangs the lantern at you', () => {
  rig.follow(P0, 1.7, [wallAt(0.95)], dt); // a short arm before: the film still shows the body
  rig.film({ x: 1, y: 0, z: 2, yaw: 0 }, made);
  expect(rig.cam).toEqual(made);
  expect(rig.cam).not.toBe(made);
  expect(rig.hand).toEqual({ x: expect.closeTo(1.25, 9), y: 1, z: expect.closeTo(1.85, 9) });
  expect(rig.bodyShown).toBe(true);
});

test('blendCam smoothsteps every field from one camera to the other', () => {
  const o: ChaseCam = { x: 0, y: 0, z: 0, lookX: 0, lookY: 0, lookZ: 0, fov: 0 };
  expect(blendCam(far, made, 0, o)).toBe(o);
  expect(o).toEqual(far);
  blendCam(far, made, 1, o); expect(o).toEqual(made);
  blendCam(far, made, 0.25, o);
  for (const k of FIELDS) expect(o[k]).toBeCloseTo(far[k] + (made[k] - far[k]) * 0.15625, 9);
  blendCam(far, made, 2, o); expect(o).toEqual(made);
});

test('the hand-back blends from the scene\'s last camera to the chase over 0.6 s', () => {
  const twin = fresh(); twin.follow(P0, 1.7, [], 0.3);
  const chase = { ...twin.cam };
  rig.blendFrom(far);
  expect(rig.follow(P0, 1.7, [], 0.3)).toBe(true);
  for (const k of FIELDS) expect(rig.cam[k]).toBeCloseTo((far[k] + chase[k]) / 2, 9); // smoothstep(0.5) = 0.5
  rig.follow(P0, 1.7, [], 0.3);
  expect(rig.cam).toEqual(chase);
  rig.follow(P0, 1.7, [], dt);
  expect(rig.cam).toEqual(chase);
});

test('a frame drawn first person ends the hand-back blend, so the chase comes back unblended', () => {
  const twin = fresh();
  rig.blendFrom(far);
  expect(rig.follow(P0, 1.7, [wallAt(0.75)], dt)).toBe(false);
  expect(twin.follow(P0, 1.7, [wallAt(0.75)], dt)).toBe(false);
  for (let i = 0; i < 4; i++) { rig.follow(P0, 1.7, [], dt); twin.follow(P0, 1.7, [], dt); }
  expect(rig.cam).toEqual(twin.cam);
});

test('reset puts the arm out full, the orbit and blend away, and the body at a facing', () => {
  rig.follow(P0, 1.7, [wallAt(1.2)], dt);
  rig.look(true, 1, 0.3, 0);
  rig.blendFrom(far);
  rig.reset(2);
  expect(rig.arm).toBe(ARM);
  expect(rig.bodyYaw).toBe(2);
  rig.follow(P0, 1.7, [], dt);
  expect([rig.cam.x, rig.cam.y, rig.cam.z]).toEqual([expect.closeTo(0, 9), expect.closeTo(2.65, 9), expect.closeTo(3.2, 9)]);
});

test('chase.ts imports no three and no DOM, and the rig allocates nothing per call', () => {
  const src = readFileSync('src/game/chase.ts', 'utf8');
  const bare = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const imports = [...bare.matchAll(/\bfrom\s+'([^']+)'/g)].map((m) => m[1]);
  expect(imports.length).toBeGreaterThan(0);
  for (const path of imports) expect(path).toMatch(/^\.\.\/(?:config|core\/\w+|story\/scene)$/);
  expect(bare).not.toMatch(/\b(?:THREE|three|document|window|HTMLElement|navigator|requestAnimationFrame)\b/);
  const from = src.indexOf('// ---- per call'), to = src.indexOf('// ---- end of per call');
  expect(from).toBeGreaterThan(0);
  expect(to).toBeGreaterThan(from);
  const code = src.slice(from, to).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  for (const name of [
    'function chaseDown(', 'function pivotHeight(', 'function armCut(', 'function easeArm(', 'function stepYaw(',
    'function handPoint(', 'function blendCam(', 'function thinStop(', 'function sightClear(', 'function wideFov(', 'look(', 'face(', 'follow(', 'talk(', 'scene(', 'film(', 'blendFrom(', 'reset(',
  ]) expect(code, name).toContain(name);
  expect(code).not.toMatch(/\bnew\s|=>|\bfunction\s*\(|\bArray\s*[.(]|\.(?:slice|map|filter|concat|from|assign|push|splice|reduce|forEach|bind)\(|\.\.\.|\bObject\.|`|Math\.hypot\(/);
  expect(code).not.toMatch(/\breturn\s*[[{]/);
  expect(code).not.toMatch(/[=(,:?]\s*\[/);
  expect(code).not.toMatch(/[=(,:?]\s*\{/);
  expect(code).not.toMatch(/\b(?:of|in)\s*[[{]/);
});

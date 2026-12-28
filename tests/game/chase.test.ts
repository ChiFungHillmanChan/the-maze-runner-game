import { readFileSync } from 'node:fs';
import { beforeEach, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { segmentEntry, type WallBox } from '../../src/core/wallBoxes';
import {
  INDOOR,
  ARM, ChaseRig, PIVOT_Y, armCut, bendYaw, blendCam, chaseDown, easeArm, handPoint, isThin, lookNear, lookNearChase, pivotHeight, sightClear, stepYaw, talkClear, marginStop, wideFov,
  type ChaseCam, type ChaseFrom, type Spot3,
} from '../../src/game/chase';
import { ROOM_WAKE, SHELTER, SHELTER_ROOF, shelterRoof, shelterWalls } from '../../src/core/baseLayout';
import { liveBoxSource } from '../../src/game/collision';
import { newPlayer, stepPlayer, type PlayerState } from '../../src/game/player';
import { N, cellCenter, cellIdx } from '../../src/core/grid';
import { isYard } from '../../src/core/sectors';
import { createWorld } from '../../src/core/world';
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

test('out in the maze a wall close behind sends the camera up it, looking down over your head: never first person', () => {
  const O = CONFIG.CHASE.over, eye = CONFIG.PLAYER.eye;
  const follow = (r: ChaseRig, boxes: WallBox[], p = P0): boolean => r.follow(p, eye, boxes, dt, 0, Infinity, null, true);
  for (const z of [0.36, 0.5, 0.65]) {
    const r = fresh();
    let last = { ...r.cam }, first = true;
    for (let i = 0; i < 60; i++) {
      expect(follow(r, [wallAt(z)]), `wall ${z}, frame ${i}`).toBe(true);
      if (!first) expect(Math.abs(r.cam.y - last.y), 'it climbs, never jumps').toBeLessThanOrEqual(O.speed * dt + 1e-9);
      first = false;
      last = { ...r.cam };
    }
    expect(r.cam.y).toBeCloseTo(PIVOT_Y + Math.sin(chaseDown(0)) * r.arm + O.lift, 6);
    expect(r.cam.z).toBeLessThanOrEqual(z - CONFIG.CHASE.clear + 1e-9); // this side of the wall
    const head = Math.atan2(r.cam.y - 1.75, r.cam.z) / DEG;
    expect(downOf(r.cam) / DEG, 'tilted as far as keeps your head in the frame, no further').toBeCloseTo(Math.min(O.down, head - O.head), 6);
    expect(yawOf(r.cam)).toBeCloseTo(0, 6);
    expect(r.bodyShown).toBe(true);
    expect(r.reach, 'far enough that the body is drawn whole').toBeGreaterThan(CONFIG.CHASE.bodyArm + 0.8);
    expect(r.cam.fov, 'the view opens with it').toBeCloseTo(70 + O.wide, 6);
    // The ground from a metre before you to 9 m ahead is in the frame.
    for (const ahead of [1, 9]) {
      const off = Math.atan2(r.cam.y, ahead + r.cam.z) - downOf(r.cam);
      expect(Math.abs(off) / DEG, `${ahead} m ahead`).toBeLessThan(r.cam.fov / 2 - 2);
    }
    // Room again: back to the plain chase, exactly.
    for (let i = 0; i < 120; i++) follow(r, []);
    const plain = fresh();
    plain.follow(P0, eye, [], dt);
    for (const f of FIELDS) expect(r.cam[f], f).toBeCloseTo(plain.cam[f], 9);
  }
  // Your head is in the frame unless your back is flat to the wall, and a wall brushed past does not throw the camera up
  // and back (blind play, round 7: four of four called it a jump).
  for (let z = 0.7; z < 1.5; z += 0.05) {
    const r = fresh();
    for (let i = 0; i < 90; i++) follow(r, [wallAt(z)]);
    expect((Math.atan2(r.cam.y - 1.75, r.cam.z) - downOf(r.cam)) / DEG, `wall ${z}`).toBeLessThan(r.cam.fov / 2);
  }
  const brush = fresh();
  let highest = 0;
  for (let i = 0; i < 9; i++) follow(brush, [wallAt(0.36)]); // 0.15 s of it
  for (let i = 0; i < 90; i++) {
    follow(brush, []);
    highest = Math.max(highest, brush.cam.y);
  }
  expect(highest - (PIVOT_Y + Math.sin(chaseDown(0)) * ARM), 'metres over the plain chase').toBeLessThan(1.1);
  // Across a corridor from its middle there is room enough: the plain chase.
  const mid = fresh(), old = fresh();
  follow(mid, [wallAt(1.7)]);
  old.follow(P0, eye, [wallAt(1.7)], dt);
  expect(mid.cam).toEqual(old.cam);
  // A new run starts with the plain view.
  const again = fresh();
  for (let i = 0; i < 60; i++) follow(again, [wallAt(0.4)]);
  again.reset(0);
  follow(again, []);
  expect(again.cam.fov).toBe(70);
  // Looking up lowers the tilt, looking down never passes straight down.
  const a = fresh(), b = fresh(), level = fresh();
  for (let i = 0; i < 60; i++) {
    follow(level, [wallAt(0.4)]);
    follow(a, [wallAt(0.4)], { ...P0, pitch: 20 * DEG });
    follow(b, [wallAt(0.4)], { ...P0, pitch: -1.2 });
  }
  expect(downOf(a.cam)).toBeLessThan(downOf(level.cam) - 15 * DEG);
  expect(downOf(b.cam) / DEG).toBeLessThanOrEqual(80 + 1e-6);
  expect(yawOf(b.cam)).toBeCloseTo(0, 6);
});

test('bendYaw: a body bending to the ground faces the way wanted unless its head would go into something solid, and then the nearest way either side that clears it', () => {
  const box = (minX: number, maxX: number, minZ: number, maxZ: number): WallBox => ({ minX, maxX, minZ, maxZ, line: 'x', moving: false });
  // As far ahead as a bent body's head goes: people/work's REACH.foot, measured on the bodies (Game passes it).
  const BEND_REACH = 1.15;
  // Nothing near: the way wanted, whatever it is.
  for (const want of [0, 1.2, -2.5, 7]) expect(bendYaw(3, 4, want, BEND_REACH, [])).toBe(want);
  // Facing north (yaw 0 is −z) at a wall whose face is 0.5 m ahead: the head would be in it. The way either side of
  // north that first clears it is a quarter turn: along the wall.
  const wall = box(-10, 10, -3, -0.5);
  const along = bendYaw(0, 0, 0, BEND_REACH, [wall]);
  expect(Math.abs(along)).toBeCloseTo(Math.PI / 2, 9);
  // The wall further off than the head goes (with its margin): no turn.
  expect(bendYaw(0, 0, 0, BEND_REACH, [box(-10, 10, -3, -(BEND_REACH + 0.2))])).toBe(0);
  // A post dead ahead: a twelfth or a sixth of a turn is enough to pass beside it.
  const post = bendYaw(0, 0, 0, BEND_REACH, [box(-0.15, 0.15, -1, -0.7)]);
  expect(Math.abs(post)).toBeGreaterThan(0);
  expect(Math.abs(post)).toBeLessThanOrEqual(Math.PI / 3 + 1e-9);
  // Wherever it turns, the ground it bends over is clear: no point from its feet to BEND_REACH ahead is in a box.
  for (const [boxes, want] of [[[wall], 0], [[wall], 0.4], [[box(-0.15, 0.15, -1, -0.7)], 0], [[wall, box(0.6, 3, -0.5, 3)], 0.2]] as const) {
    const yaw = bendYaw(0, 0, want, BEND_REACH, boxes);
    for (let d = 0.2; d <= BEND_REACH + 1e-9; d += 0.05) {
      const px = Math.sin(yaw) * d, pz = -Math.cos(yaw) * d;
      for (const b of boxes) expect(px > b.minX && px < b.maxX && pz > b.minZ && pz < b.maxZ, `want ${want}, ${d.toFixed(2)} m ahead`).toBe(false);
    }
  }
  // It turns the less of the two ways when one side is shut: a wall ahead and another on the right leaves the left.
  expect(bendYaw(0, 0, 0, BEND_REACH, [wall, box(0.5, 3, -3, 3)])).toBeCloseTo(-Math.PI / 2, 9);
  // Boxed in all round: nothing clears, so the way wanted stands.
  expect(bendYaw(0, 0, 0.3, BEND_REACH, [box(-5, 5, -5, 5)])).toBe(0.3);
  // The same answer every frame the body stands there: it does not flicker.
  expect(bendYaw(0, 0, 0, BEND_REACH, [wall])).toBe(along);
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

/** The flat distance from camera `c` to box `b` (0 inside it). */
const gapTo = (c: Readonly<ChaseCam>, b: Readonly<WallBox>): number =>
  Math.hypot(Math.max(b.minX - c.x, 0, c.x - b.maxX), Math.max(b.minZ - c.z, 0, c.z - b.maxZ));
/** The camera's least flat distance to any of `boxes`. */
const nearest = (c: Readonly<ChaseCam>, boxes: readonly WallBox[]): number => boxes.reduce((m, b) => Math.min(m, gapTo(c, b)), Infinity);
/** `clear`, less float slack: no camera placed may stand nearer a box than this. */
const CLEAR = CONFIG.CHASE.clear - 1e-9;

test('the camera swinging off a wall end, the turn made in 1 to 10 frames, never comes within clear of it; where the line only grazes the end\'s margin the arm still comes out full (A, I1)', () => {
  // The re-review's case: you 0.6, 1 or 1.5 m east of a 0.6 m wall's end, the back line due west into its end face (the
  // arm cut short), then swung north off it by up to 0.4 rad. The arm, easing out from that cut, used to ease through the
  // end's margin, the line having passed it by: the camera came to 2 mm from the wall.
  const wall: WallBox = { minX: -4, maxX: 0, minZ: -0.3, maxZ: 0.3, line: 'x', moving: false };
  let runs = 0, grazed = 0;
  for (const px of [0.6, 1, 1.5]) for (const frames of [1, 4, 10]) for (let k = 0; k <= 100; k++) {
    const a = k * 0.004, r = fresh(), p: ChaseFrom = { x: px, z: 0, yaw: Math.PI / 2, pitch: 0 };
    r.reset(p.yaw);
    for (let i = 0; i < 30; i++) r.follow(p, CONFIG.PLAYER.eye, [wall], dt);
    let near = Infinity;
    for (let i = 0; i < 90; i++) {
      p.yaw = Math.PI / 2 + a * Math.min(1, (i + 1) / frames);
      if (r.follow(p, CONFIG.PLAYER.eye, [wall], dt)) near = Math.min(near, gapTo(r.cam, wall));
    }
    expect(near, `${px} m off, turned in ${frames} frames by ${a.toFixed(3)} rad`).toBeGreaterThanOrEqual(CLEAR);
    // Settled, the arm is all the line allows: a margin it only passes through holds nothing in.
    const dirX = -Math.sin(p.yaw), dirZ = Math.cos(p.yaw), reach = ARM * Math.cos(chaseDown(0));
    if (armCut(p.x, p.z, dirX, dirZ, reach, [wall]) === 1 && segmentEntry(p.x, p.z, p.x + dirX * reach, p.z + dirZ * reach, wall, CONFIG.CHASE.clear) !== Infinity) {
      grazed++;
      expect(r.arm, `${px} m off, ${a.toFixed(3)} rad`).toBe(ARM);
    }
    runs++;
  }
  expect(runs).toBe(909);
  expect(grazed).toBeGreaterThan(50);
});

/** A deterministic stream of numbers in [0, 1). */
const stream = (seed: number) => (): number => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;

test('standing beside the real maze\'s and Yard\'s walls and turning, the camera (the chase\'s, or a talk\'s from the side) never comes within clear of a wall, door, prop or trunk, thin or not (A)', () => {
  // The re-review's look-round: a spot 0.35 to 0.85 m from a wall or big box, a turn at 0.5 to 3.5 rad/s for 3 s, a
  // pitch of up to ±0.3 rad. Before the fix: a camera within 0.1 m of a wall once per 191 s, the nearest 27 mm.
  const world = createWorld(5), src = liveBoxSource(world, { day: 1, phase: 'day', t: 100 }, 1), next = stream(31337);
  const R = CONFIG.PLAYER.radius;
  const talker = fresh();
  let stands = 0, placed = 0, talks = 0, near = Infinity, at = '';
  while (stands < 1500) {
    const c = cellIdx(Math.floor(next() * N), Math.floor(next() * N)), m = cellCenter(c);
    const x = m.x + (next() - 0.5) * 4, z = m.z + (next() - 0.5) * 4, here = src(x, z);
    const p0 = { x, z, minX: x, maxX: x, minZ: z, maxZ: z };
    if (here.some((b) => gapTo({ ...p0, y: 0, lookX: 0, lookY: 0, lookZ: 0, fov: 0 }, b) < R)) continue;
    if (!here.some((b) => !isThin(b) && gapTo({ ...p0, y: 0, lookX: 0, lookY: 0, lookZ: 0, fov: 0 }, b) < R + 0.5)) continue;
    stands++;
    const p: ChaseFrom = { x, z, yaw: next() * Math.PI * 2, pitch: (next() - 0.5) * 0.6 }, rate = (next() < 0.5 ? -1 : 1) * (0.5 + next() * 3);
    const r = fresh();
    r.reset(p.yaw);
    for (let i = 0; i < 180; i++) {
      p.yaw += rate * dt;
      const boxes = src(p.x, p.z);
      if (!r.follow(p, CONFIG.PLAYER.eye, boxes, dt)) continue;
      placed++;
      const d = Math.min(nearest(r.cam, boxes), nearest(r.cam, src(r.cam.x, r.cam.z)));
      if (d < near) [near, at] = [d, `${isYard(c) ? 'Yard' : 'maze'} (${x.toFixed(2)}, ${z.toFixed(2)}) frame ${i}`];
      // A talk here, with someone 1.5 m the way you face: its side camera is as clear.
      if (i % 30 !== 0 || !talker.talk(p, CONFIG.PLAYER.eye, p.x + Math.sin(p.yaw) * 1.5, p.z - Math.cos(p.yaw) * 1.5, boxes)) continue;
      talks++;
      const t = Math.min(nearest(talker.cam, boxes), nearest(talker.cam, src(talker.cam.x, talker.cam.z)));
      if (t < near) [near, at] = [t, `a talk at (${x.toFixed(2)}, ${z.toFixed(2)}) frame ${i}`];
    }
  }
  expect(near, at).toBeGreaterThanOrEqual(CLEAR);
  expect(placed).toBeGreaterThan(150_000); // most frames are third person: the check is not vacuous
  expect(talks).toBeGreaterThan(1000);
});

test('beside a shift wall sliding into place at nightfall, the camera never comes within clear of it or any other box (A)', () => {
  // Wave 1 slides the night's shift walls over SHIFT_DURATION s from nightfall. You stand clear beside one, turning, as
  // it moves; each frame's boxes are where the walls stand at that frame's time, as Game queries them.
  const world = createWorld(5), next = stream(4242), at = (t: number) => liveBoxSource(world, { day: 1, phase: 'night', t }, 0);
  const R = CONFIG.PLAYER.radius, start = 2;
  const pivotClear = (x: number, z: number, boxes: readonly WallBox[]) => boxes.every((b) => gapTo({ x, y: 0, z, lookX: 0, lookY: 0, lookZ: 0, fov: 0 }, b) >= CONFIG.CHASE.clear);
  let stands = 0, placed = 0, near = Infinity, where = '';
  for (let tries = 0; stands < 80 && tries < 200_000; tries++) {
    const c = cellIdx(10 + Math.floor(next() * (N - 20)), 10 + Math.floor(next() * (N - 20)));
    if (isYard(c)) continue;
    const m = cellCenter(c), x = m.x + (next() - 0.5) * 4, z = m.z + (next() - 0.5) * 4;
    const now = at(start)(x, z), later = at(start + 3)(x, z);
    const moving = now.filter((b) => b.moving && gapTo({ x, y: 0, z, lookX: 0, lookY: 0, lookZ: 0, fov: 0 }, b) < 2.5);
    if (moving.length === 0 || !pivotClear(x, z, now) || now.some((b) => gapTo({ x, y: 0, z, lookX: 0, lookY: 0, lookZ: 0, fov: 0 }, b) < R)) continue;
    if (!moving.some((b) => !later.some((l) => l.minX === b.minX && l.maxX === b.maxX && l.minZ === b.minZ && l.maxZ === b.maxZ))) continue; // it moves
    stands++;
    const p: ChaseFrom = { x, z, yaw: next() * Math.PI * 2, pitch: 0 }, rate = (next() < 0.5 ? -1 : 1) * (0.5 + next() * 2);
    const r = fresh();
    r.reset(p.yaw);
    for (let i = 0; i < 300; i++) {
      p.yaw += rate * dt;
      const src = at(start + i * dt), boxes = src(p.x, p.z);
      if (!pivotClear(p.x, p.z, boxes)) break; // the wall has reached you: in play it pushes you aside
      if (!r.follow(p, CONFIG.PLAYER.eye, boxes, dt)) continue;
      placed++;
      const d = Math.min(nearest(r.cam, boxes), nearest(r.cam, src(r.cam.x, r.cam.z)));
      if (d < near) [near, where] = [d, `(${x.toFixed(2)}, ${z.toFixed(2)}) frame ${i}`];
    }
  }
  expect(stands).toBe(80);
  expect(near, where).toBeGreaterThanOrEqual(CLEAR);
  expect(placed).toBeGreaterThan(5000);
});

test('the hand-back blend and the ease into a scene filmed as written end, the camera the chase\'s or the scene\'s own, on a frame that would stand in a box\'s margin (A)', () => {
  // A trunk 1.5 m behind you: the chase's line passes it (R28), so a blend from your eye out to the chase would cross it.
  const trunk = trunkAt(0, 1.5);
  const eye: ChaseCam = { x: 0, y: 1.7, z: 0, lookX: 0, lookY: 1.7, lookZ: -5, fov: 70 };
  const twin = fresh();
  twin.follow(P0, 1.7, [trunk], dt);
  const chase = { ...twin.cam };
  expect(gapTo(chase, trunk)).toBeGreaterThanOrEqual(CLEAR);
  // The hand-back: blended frames until the one that would stand in the trunk's margin, the chase itself from there.
  rig.reset(0);
  rig.blendFrom(eye);
  let blended = 0, ended = -1;
  for (let i = 0; i < 40; i++) {
    expect(rig.follow(P0, 1.7, [trunk], dt)).toBe(true);
    expect(gapTo(rig.cam, trunk), `frame ${i}`).toBeGreaterThanOrEqual(CLEAR);
    const plain = FIELDS.every((k) => Math.abs(rig.cam[k] - chase[k]) < 1e-9);
    if (!plain) {
      expect(ended, `frame ${i}`).toBe(-1); // never blended again once ended
      blended++;
    } else if (ended < 0) ended = i;
  }
  expect(blended).toBeGreaterThan(0); // it does start blended, from your eye
  expect(ended).toBeGreaterThan(0);
  expect(ended).toBeLessThan(Math.ceil(CONFIG.CHASE.sceneBlend * 60) - 1); // ended early, at the trunk
  // The ease in: placed while clear, then false from the first frame that would stand in the margin.
  rig.startEase(chase);
  let eased = 0;
  for (let i = 1; i <= 36; i++) {
    const u = i / 36;
    if (!rig.ease(P0, 1.7, eye, u, [trunk])) break;
    expect(gapTo(rig.cam, trunk), `u ${u}`).toBeGreaterThanOrEqual(CLEAR);
    eased++;
  }
  expect(eased).toBeGreaterThan(0);
  expect(eased).toBeLessThan(35);
  // With nothing in the way it eases all the way.
  rig.startEase(chase);
  for (let i = 1; i <= 36; i++) expect(rig.ease(P0, 1.7, eye, i / 36, [])).toBe(true);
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
  // marginStop on its own: back to the trunk's margin when the cut allows nothing past it.
  expect(marginStop(0, 0, 0, 1, 3.2, 1, 1, [trunkAt(0, 3.3)])).toBeCloseTo(2.7 / 3.2, 9);
  expect(marginStop(0, 0, 0, 1, 3.2, 0.5, 1, [trunkAt(0, 3.3)])).toBe(0.5); // not in it: as it is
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

test('the ease into a scene filmed as written blends from the camera third person drew last to the scene\'s, and shows the body only from bodyArm out (R29)', () => {
  const twin = fresh();
  twin.follow(P0, 1.7, [], dt);
  const chase = { ...twin.cam };
  const eye: ChaseCam = { x: 0, y: 1.7, z: 0, lookX: 0, lookY: 1.7, lookZ: -5, fov: 70 }; // the scene's key at your eye
  rig.bodyYaw = 0.4;
  rig.startEase(chase);
  const pivot = { x: 0, y: pivotHeight(1.7), z: 0 };
  const off = (c: ChaseCam): number => Math.hypot(c.x - pivot.x, c.y - pivot.y, c.z - pivot.z);
  let shown = 0;
  for (const u of [0, 0.25, 0.5, 0.75, 0.9, 1]) {
    expect(rig.ease(P0, 1.7, eye, u, [])).toBe(true);
    const want = blendCam(chase, eye, u, { ...eye });
    for (const k of FIELDS) expect(rig.cam[k], `u ${u}, ${k}`).toBeCloseTo(want[k], 9);
    expect(rig.bodyShown, `u ${u}`).toBe(off(rig.cam) >= CONFIG.CHASE.bodyArm);
    if (rig.bodyShown) shown++;
    expect(rig.hand, `u ${u}`).toEqual(handPoint(0, 0, 0, 0.4, { x: 0, y: 0, z: 0 }));
  }
  expect(shown).toBeGreaterThanOrEqual(3); // out at the chase's end
  rig.ease(P0, 1.7, eye, 0, []);
  expect(rig.bodyShown).toBe(true);
  rig.ease(P0, 1.7, eye, 1, []);
  expect(rig.bodyShown).toBe(false); // at your eye: inside your head
  // A crouch lowers the pivot the ease measures from, as the chase's does.
  rig.ease(P0, 1.0, { ...eye, y: 1.0 }, 1, []);
  expect(rig.bodyShown).toBe(false);
});

test('the hand-back blend from a scene\'s last camera at your eye shows the body only once the blended camera is bodyArm from the pivot (R29)', () => {
  const eye: ChaseCam = { x: 0, y: 1.7, z: 0, lookX: 0, lookY: 1.7, lookZ: -5, fov: 70 };
  const pivot = { x: 0, y: pivotHeight(1.7), z: 0 };
  rig.reset(0);
  rig.blendFrom(eye);
  const seen: boolean[] = [];
  for (let t = 0; t < CONFIG.CHASE.sceneBlend + 0.1; t += dt) {
    expect(rig.follow(P0, 1.7, [], dt)).toBe(true);
    const off = Math.hypot(rig.cam.x - pivot.x, rig.cam.y - pivot.y, rig.cam.z - pivot.z);
    expect(rig.bodyShown, `t ${t.toFixed(3)}`).toBe(off >= CONFIG.CHASE.bodyArm);
    seen.push(rig.bodyShown);
  }
  expect(seen[0]).toBe(false); // the first frame is still at your eye
  expect(seen.at(-1)).toBe(true);
  expect(seen.indexOf(true)).toBe(seen.lastIndexOf(false) + 1); // hidden, then shown for good: once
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

/** A camera at (x, y, z) looking `yaw` round and `up` radians above level, `len` m to its look point. */
function looking(x: number, y: number, z: number, yaw: number, up: number, len = 5): ChaseCam {
  const flat = Math.cos(up) * len;
  return { x, y, z, lookX: x + Math.sin(yaw) * flat, lookY: y + Math.sin(up) * len, lookZ: z - Math.cos(yaw) * flat, fov: 60 };
}

test('lookNear and lookNearChase: two looks within sceneTurn (45°), each from its place to its look point; the chase looks at its pivot the same way whatever its arm, so a level look from your eye is 13° off it standing level, and past 45° when you look down more than 32° (R33)', () => {
  expect(CONFIG.CHASE.sceneTurn).toBe(45);
  const deg = Math.PI / 180;
  expect(lookNear(looking(0, 1, 0, 0.3, 0), looking(4, 2, -3, 0.3 + 44 * deg, 0, 0.2))).toBe(true); // places and lengths aside
  expect(lookNear(looking(0, 1, 0, 0.3, 0), looking(4, 2, -3, 0.3 + 46 * deg, 0))).toBe(false);
  expect(lookNear(looking(0, 1, 0, 0, 0), looking(0, 1, 0, 0, 44 * deg))).toBe(true); // a tilt counts as a turn too
  expect(lookNear(looking(0, 1, 0, 0, 0), looking(0, 1, 0, 0, 46 * deg))).toBe(false);
  expect(lookNear(looking(0, 1, 0, 0, 0), { x: 0, y: 1, z: 0, lookX: 0, lookY: 1, lookZ: 0, fov: 60 })).toBe(false); // no look, never near
  // The chase as placed, at any facing and pitch, looks the way lookNearChase measures from (its arm only moves it along that look).
  for (const [yaw, pitch] of [[0, 0], [1.2, -0.4], [-2.5, 0.7]] as const) {
    const rig = new ChaseRig(70);
    rig.reset(yaw);
    expect(rig.follow({ x: 0, z: 0, yaw, pitch, crouched: false } as ChaseFrom, CONFIG.PLAYER.eye, [], 1)).toBe(true);
    const c = rig.cam, chaseYaw = Math.atan2(c.lookX - c.x, -(c.lookZ - c.z));
    expect(chaseYaw).toBeCloseTo(yaw, 9);
    expect(Math.atan2(c.lookY - c.y, Math.hypot(c.lookX - c.x, c.lookZ - c.z))).toBeCloseTo(-chaseDown(pitch), 9);
    expect(lookNearChase(c, yaw, pitch)).toBe(true);
    const e = -chaseDown(pitch), toward = e >= 0 ? -1 : 1; // tilted toward level by 44° and 46°: the angle itself
    expect(lookNearChase(looking(5, 0, 5, yaw, e + toward * 46 * deg), yaw, pitch)).toBe(false);
    expect(lookNearChase(looking(5, 0, 5, yaw, e + toward * 44 * deg), yaw, pitch)).toBe(true);
  }
  // A level look from your eye along your facing (a scene's first-person frame): 13° off the chase standing level...
  expect(lookNearChase(looking(0, 1.7, 0, 0.3, 0), 0.3, 0)).toBe(true);
  expect(lookNearChase(looking(0, 1.7, 0, 0.3, 0), 0.3, -31 * deg)).toBe(true); // 44° down
  expect(lookNearChase(looking(0, 1.7, 0, 0.3, 0), 0.3, -33 * deg)).toBe(false); // 46° down: a tilt past the bound
  expect(lookNearChase(looking(0, 1.7, 0, 0.3, 0), 0.3, 1.2)).toBe(true); // looking up: the chase's clamp, 10° up
  // ...and one behind you never.
  expect(lookNearChase(looking(0, 1.7, 0, 0.3 + Math.PI, 0), 0.3, 0)).toBe(false);
});

test('blendCam between two cameras looking within sceneTurn never turns past either end: each blended look lies within the angle between the ends of both, and never passes through the camera (R33)', () => {
  let seed = 7;
  const rnd = (): number => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const lookOf = (c: ChaseCam): [number, number, number] => [c.lookX - c.x, c.lookY - c.y, c.lookZ - c.z];
  const angle = (a: number[], b: number[]): number =>
    Math.acos(Math.max(-1, Math.min(1, (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (Math.hypot(a[0], a[1], a[2]) * Math.hypot(b[0], b[1], b[2])))));
  const out: ChaseCam = { x: 0, y: 0, z: 0, lookX: 0, lookY: 0, lookZ: 0, fov: 0 };
  let pairs = 0, widest = 0;
  for (let k = 0; k < 4000; k++) {
    const a = looking(rnd() * 40 - 20, rnd() * 4, rnd() * 40 - 20, rnd() * 7, rnd() * 2.6 - 1.3, 0.2 + rnd() * 20);
    const b = looking(rnd() * 40 - 20, rnd() * 4, rnd() * 40 - 20, rnd() * 7, rnd() * 2.6 - 1.3, 0.2 + rnd() * 20);
    if (!lookNear(a, b)) continue;
    pairs++;
    const ends = angle(lookOf(a), lookOf(b));
    widest = Math.max(widest, ends);
    for (let i = 0; i <= 40; i++) {
      const l = lookOf(blendCam(a, b, i / 40, out));
      expect(Math.hypot(l[0], l[1], l[2])).toBeGreaterThan(0.1 * Math.min(...[a, b].map((c) => Math.hypot(...lookOf(c))))); // never through the camera
      expect(angle(l, lookOf(a))).toBeLessThanOrEqual(ends + 1e-9);
      expect(angle(l, lookOf(b))).toBeLessThanOrEqual(ends + 1e-9);
    }
  }
  expect(pairs).toBeGreaterThan(200);
  expect(widest).toBeGreaterThan((44 * Math.PI) / 180); // up to the bound
  // Two looks nearly opposite (finalStart's way in from the chase) swing the look point through the camera's place.
  const from = looking(0, 2.6, 3.2, 0, -0.23, 3.3), to = looking(0, 1.7, 0, Math.PI, -0.05, 3.3);
  const mid = lookOf(blendCam(from, to, 0.5, out));
  expect(Math.hypot(mid[0], mid[1], mid[2])).toBeLessThan(1); // the look point all but on the camera: the frame tips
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
    'function handPoint(', 'function blendCam(', 'function turnWithin(', 'function lookNear(', 'function lookNearChase(', 'endBlend(', 'function fromPivot(', 'function marginStop(', 'function marginAt(', 'function blendClear(', 'function sightClear(', 'function wideFov(', 'look(', 'face(', 'follow(', 'talk(', 'ease(', 'film(', 'blendFrom(', 'startEase(', 'reset(',
  ]) expect(code, name).toContain(name);
  expect(code).not.toMatch(/\bnew\s|=>|\bfunction\s*\(|\bArray\s*[.(]|\.(?:slice|map|filter|concat|from|assign|push|splice|reduce|forEach|bind)\(|\.\.\.|\bObject\.|`|Math\.hypot\(/);
  expect(code).not.toMatch(/\breturn\s*[[{]/);
  expect(code).not.toMatch(/[=(,:?]\s*\[/);
  expect(code).not.toMatch(/[=(,:?]\s*\{/);
  expect(code).not.toMatch(/\b(?:of|in)\s*[[{]/);
});

// ---- Indoors (base detail part 6.7): house walls always cut, furniture never; the ceiling cap; the doorway's guard.

test("a walk-in house's wall always cuts the arm, however short a piece; its furniture never does, nor stops a look", () => {
  const piece: WallBox = { minX: -0.3, maxX: 0.3, minZ: 1.5, maxZ: 1.8, line: 'x', moving: false };
  expect(isThin(piece)).toBe(true);
  expect(isThin({ ...piece, wall: true })).toBe(false);
  const reach = ARM * Math.cos(chaseDown(0));
  expect(armCut(0, 0, 0, 1, reach, [piece])).toBe(1); // a post: passed
  expect(armCut(0, 0, 0, 1, reach, [{ ...piece, wall: true }])).toBeLessThan(1); // a wall: cut
  const bed: WallBox = { minX: -2, maxX: 2, minZ: 1, maxZ: 2, line: 'x', moving: false, furniture: true };
  expect(armCut(0, 0, 0, 1, reach, [bed])).toBe(1);
  expect(marginStop(0, 0, 0, 1, reach, 1, 1, [bed])).toBe(1);
  expect(sightClear(0, 0, 0, 3, [bed])).toBe(true);
  expect(talkClear(0, 0, 0, 3, [bed])).toBe(true);
  expect(sightClear(0, 0, 0, 3, [{ ...bed, furniture: undefined }])).toBe(false);
});

test("in your room, and out of its open front, the camera keeps under the roof; it rises clear of it without a jump", () => {
  const wake: ChaseFrom = { ...ROOM_WAKE, pitch: 0 }, ahead = { x: Math.sin(ROOM_WAKE.yaw), z: -Math.cos(ROOM_WAKE.yaw) };
  const r = fresh(), walls = shelterWalls(SHELTER).map((b): WallBox => ({ ...b, line: 'x', moving: false }));
  let last: number | null = null;
  for (let m = 0; m <= 8; m += 0.05) { // walking out, at 3 m/s
    const p = { ...wake, x: wake.x + ahead.x * m, z: wake.z + ahead.z * m };
    expect(r.follow(p, CONFIG.PLAYER.eye, walls, dt, 0, Infinity, shelterRoof)).toBe(true);
    expect(r.cam.y).toBeLessThanOrEqual(shelterRoof(r.cam.x, r.cam.z) - INDOOR.under + 1e-9);
    if (last !== null) expect(Math.abs(r.cam.y - last)).toBeLessThan(0.12);
    last = r.cam.y;
  }
  const plain = fresh();
  plain.follow(wake, CONFIG.PLAYER.eye, [], dt);
  expect(last).toBeCloseTo(plain.cam.y, 6); // the plain chase's again
  expect(shelterRoof(SHELTER.x, SHELTER.z)).toBeCloseTo((SHELTER_ROOF.back + SHELTER_ROOF.front) / 2, 9);
  expect(shelterRoof(SHELTER.x + SHELTER.w, SHELTER.z)).toBe(Infinity);
});

test('indoors the camera keeps 0.3 m under the ceiling; outdoors it is not held down', () => {
  const look: ChaseFrom = { ...P0, pitch: -50 * DEG }; // looking down: the camera rises high over the pivot
  const out = fresh();
  expect(out.follow(look, CONFIG.PLAYER.eye, [], dt)).toBe(true);
  expect(out.cam.y).toBeGreaterThan(3);
  const inn = fresh();
  expect(inn.follow(look, CONFIG.PLAYER.eye, [], dt, 0, 2.75)).toBe(true);
  expect(inn.cam.y).toBeCloseTo(2.45, 9);
  // Under the cap it is the plain chase's.
  const low = fresh(), plain = fresh();
  low.follow(P0, CONFIG.PLAYER.eye, [], dt, 0, 10);
  plain.follow(P0, CONFIG.PLAYER.eye, [], dt);
  expect(low.cam).toEqual(plain.cam);
});

test('the doorway guard: indoors, a frame turned first person stays so until the arm has had 0.9 m of room for 0.25 s; outdoors it does not wait', () => {
  const near = wallAt(0.75), roomy = wallAt(1.4); // 0.75 m behind: first person; 1.4 m: room for about 1 m of arm
  for (const ceiling of [2.75, Infinity]) {
    const r = fresh();
    expect(r.follow(P0, CONFIG.PLAYER.eye, [near], dt, 0, ceiling)).toBe(false);
    let t = 0, back = -1;
    for (let i = 0; i < 60; i++) {
      t += dt;
      if (r.follow(P0, CONFIG.PLAYER.eye, [roomy], dt, 0, ceiling)) { back = t; break; }
    }
    if (ceiling === Infinity) expect(back).toBeCloseTo(dt, 9);
    else {
      expect(back).toBeGreaterThanOrEqual(0.25 - 1e-9);
      expect(back).toBeLessThan(0.25 + 2 * dt);
    }
  }
  // Room under 0.9 m resets the wait: the guard holds while the arm has only a little room.
  const r = fresh();
  r.follow(P0, CONFIG.PLAYER.eye, [near], dt, 0, 2.75);
  for (let i = 0; i < 60; i++) expect(r.follow(P0, CONFIG.PLAYER.eye, [wallAt(1.05)], dt, 0, 2.75)).toBe(false);
  // Out of the house (the pivot outdoors), the hold lets go at once.
  expect(r.follow(P0, CONFIG.PLAYER.eye, [roomy], dt)).toBe(true);
});

test('a talk is never filmed from behind furniture as high as a face; over low furniture it is', () => {
  // Blind play, 2026-12-27: beside the cookhouse's hearth the camera stood inside it, and half the picture was black.
  const rig = fresh(), box = { minX: 0.5, maxX: 3, minZ: -3, maxZ: 1, line: 'x' as const, moving: false, furniture: true as const };
  expect(rig.talk(P0, 1.7, 0, -2, [box])).toBe(true);
  expect(rig.cam.x).toBeGreaterThan(0.5); // over a table, on your right
  expect(rig.talk(P0, 1.7, 0, -2, [{ ...box, tall: true }])).toBe(true);
  expect(rig.cam.x).toBeLessThan(0); // past a hearth, on your left
});

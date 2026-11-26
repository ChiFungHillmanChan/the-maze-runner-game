import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { anchorOf, cellCenter, neighbor, type Dir } from '../../src/core/grid';
import { newRun } from '../../src/core/rules';
import { createWorld, type World } from '../../src/core/world';
import { BASE_PROPS, BEDROLL_ANCHOR, footprint, toWorld } from '../../src/core/baseLayout';
import { coreDoorSide } from '../../src/core/sealed';
import { REACH, canSleep, findInteraction } from '../../src/game/interact';
import { newPlayer, type PlayerState } from '../../src/game/player';

const W = createWorld(7), day: TimePoint = { day: 1, phase: 'day', t: 10 };
const facing = (cell: number, side: Dir) => { const a = anchorOf(cell, side); const c = cellCenter(cell); const p = newPlayer(cell);
  p.yaw = Math.atan2(a.x - c.x, -(a.z - c.z)); return p; };

test('page in reach and in view', () => {
  const pp = W.pages[0]; expect(findInteraction(facing(pp.cell, pp.side), W, newRun(), day)).toEqual({ kind: 'page', page: 1 });
});
test('collected page is ignored; facing away finds nothing', () => {
  const pp = W.pages[0]; const run = newRun(); run.pages[0] = true;
  expect(findInteraction(facing(pp.cell, pp.side), W, run, day)?.kind).not.toBe('page');
  const p = facing(pp.cell, pp.side); p.yaw += Math.PI; expect(findInteraction(p, W, newRun(), day)?.kind).not.toBe('page');
});
test('bedroll only when sleep allowed', () => {
  expect(canSleep({ day: 1, phase: 'day', t: 10 })).toBe(false); expect(canSleep({ day: 1, phase: 'dusk', t: 50 })).toBe(false);
  expect(canSleep({ day: 1, phase: 'night', t: 20 })).toBe(true); expect(canSleep({ day: 1, phase: 'dawn', t: 1 })).toBe(false);
});

/** W with only the given targets, so nothing else in the cell can answer. */
const only = (t: Partial<Pick<World, 'pages' | 'hideSpots'>>): World => ({ ...W, pages: [], hideSpots: [], ...t });
const UNIT: Record<Dir, [number, number]> = { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] };
const at = (x: number, z: number, yaw: number): PlayerState => ({ ...newPlayer(0), x, z, yaw });
const yawTo = (from: { x: number; z: number }, to: { x: number; z: number }) => Math.atan2(to.x - from.x, -(to.z - from.z));

const SHELTER = BASE_PROPS.find((p) => p.kind === 'shelter')!;
/** In the middle of the shelter, facing the bedroll. */
const inShelter = (): PlayerState => {
  const c = toWorld(SHELTER, 0, 0);
  return at(c.x, c.z, yawTo(c, BEDROLL_ANCHOR));
};

test('the bedroll answers only from inside the shelter, never through its walls', () => {
  const night: TimePoint = { day: 2, phase: 'night', t: 20 };
  expect(findInteraction(inShelter(), W, newRun(), night)).toEqual({ kind: 'bedroll' });
  // Pressed against the back wall from outside, facing the bedroll: in reach, but behind the wall.
  const back = toWorld(SHELTER, 0, -SHELTER.d / 2 - CONFIG.PLAYER.radius - 0.01);
  const behind = at(back.x, back.z, yawTo(back, BEDROLL_ANCHOR));
  expect(Math.hypot(BEDROLL_ANCHOR.x - back.x, BEDROLL_ANCHOR.z - back.z)).toBeLessThan(REACH);
  const s = footprint(SHELTER);
  expect(back.x >= s.minX && back.x <= s.maxX && back.z >= s.minZ && back.z <= s.maxZ).toBe(false);
  expect(findInteraction(behind, W, newRun(), night)).toBeNull();
});

test('reach is 1.6 m and the view cone is ±60°', () => {
  const pp = W.pages[0];
  const world = only({ pages: [pp] });
  const c = cellCenter(pp.cell);
  const [nx, nz] = UNIT[pp.side];
  const back = (m: number) => at(c.x - nx * m, c.z - nz * m, yawTo(c, anchorOf(pp.cell, pp.side)));
  expect(findInteraction(back(0.05), world, newRun(), day)).toEqual({ kind: 'page', page: 1 }); // 1.55 m away
  expect(findInteraction(back(0.15), world, newRun(), day)).toBeNull(); // 1.65 m away

  const turned = (deg: number) => { const p = facing(pp.cell, pp.side); p.yaw += (deg * Math.PI) / 180; return p; };
  expect(findInteraction(turned(55), world, newRun(), day)).toEqual({ kind: 'page', page: 1 });
  expect(findInteraction(turned(-55), world, newRun(), day)).toEqual({ kind: 'page', page: 1 });
  expect(findInteraction(turned(65), world, newRun(), day)).toBeNull();
  expect(findInteraction(turned(-65), world, newRun(), day)).toBeNull();
});

test('hide spots answer from their own side of the wall only', () => {
  const h = W.hideSpots.find((s) => neighbor(s.cell, s.side) >= 0)!;
  const world = only({ hideSpots: [h] });
  expect(findInteraction(facing(h.cell, h.side), world, newRun(), day)).toEqual({ kind: 'hide', spot: h.id });

  // Pressed against the far face of the same wall: the anchor is only 1.15 m away, but behind stone.
  const behind = neighbor(h.cell, h.side);
  const c = cellCenter(behind);
  const [nx, nz] = UNIT[h.side];
  const gap = 0.3 + 0.35; // half the wall plus the player's radius
  const pos = { x: c.x - nx * (2 - gap), z: c.z - nz * (2 - gap) };
  const a = anchorOf(h.cell, h.side);
  expect(Math.hypot(a.x - pos.x, a.z - pos.z)).toBeLessThan(1.6);
  expect(findInteraction(at(pos.x, pos.z, yawTo(pos, a)), world, newRun(), day)).toBeNull();
});

test('the exit answers in its cell; the bedroll only when sleep is allowed', () => {
  expect(findInteraction(facing(W.exit.cell, W.exit.side), only({}), newRun(), day)).toEqual({ kind: 'exit' });

  const bed = inShelter();
  expect(findInteraction(bed, W, newRun(), { day: 2, phase: 'night', t: 20 })).toEqual({ kind: 'bedroll' });
  expect(findInteraction(bed, W, newRun(), day)).toBeNull();
  expect(findInteraction(bed, W, newRun(), { day: 2, phase: 'dawn', t: 3 })).toBeNull();
});

test('sleep only after the scream', () => {
  expect(CONFIG.NIGHTS.sleepAfter).toBe(14);
  expect(canSleep({ day: 1, phase: 'dusk', t: CONFIG.DUSK })).toBe(false); // the gates are shut, but the maze has not moved
  expect(canSleep({ day: 1, phase: 'night', t: 1 })).toBe(false); // the big shift is grinding
  expect(canSleep({ day: 1, phase: 'night', t: 13.9 })).toBe(false); // the Husks are still screaming
  expect(canSleep({ day: 1, phase: 'night', t: 14 })).toBe(true);
  expect(canSleep({ day: 60, phase: 'night', t: 14 })).toBe(true); // no week: every night, however late
  const bed = inShelter();
  expect(findInteraction(bed, W, newRun(), { day: 3, phase: 'night', t: 13.9 })).toBeNull();
  expect(findInteraction(bed, W, newRun(), { day: 60, phase: 'night', t: 20 })).toEqual({ kind: 'bedroll' });
});

test('the nearest target wins', () => {
  const pp = W.pages[0];
  const sides: Dir[] = pp.side === 'N' || pp.side === 'S' ? ['E', 'W'] : ['N', 'S'];
  const world = only({ pages: [pp], hideSpots: [{ id: 0, cell: pp.cell, side: sides[0] }] });
  const c = cellCenter(pp.cell);
  const page = anchorOf(pp.cell, pp.side), hide = anchorOf(pp.cell, sides[0]);
  // A step toward one anchor, facing halfway between the two: both are in reach and inside the view cone.
  const toward = (a: { x: number; z: number }) => {
    const p = { x: c.x + (a.x - c.x) * 0.2, z: c.z + (a.z - c.z) * 0.2 };
    const unit = (b: { x: number; z: number }) => { const d = Math.hypot(b.x - p.x, b.z - p.z); return { x: (b.x - p.x) / d, z: (b.z - p.z) / d }; };
    const u = unit(page), v = unit(hide);
    return at(p.x, p.z, yawTo(p, { x: p.x + u.x + v.x, z: p.z + u.z + v.z }));
  };
  expect(findInteraction(toward(page), world, newRun(), day)).toEqual({ kind: 'page', page: 1 });
  expect(findInteraction(toward(hide), world, newRun(), day)).toEqual({ kind: 'hide', spot: 0 });
});

test('the sealed door answers at its outer face once every page is held, and never again once it is open', () => {
  const s = W.base.sealed;
  const side = coreDoorSide(s);
  expect(neighbor(s.outside, side)).toBe(s.inside);
  const world = only({}); // nothing else in the cell can answer
  const atDoor = facing(s.outside, side);
  const run = newRun();
  expect(findInteraction(atDoor, world, run, day)).toBeNull(); // no pages yet
  run.pages.fill(true);
  run.pages[5] = false;
  expect(findInteraction(atDoor, world, run, day)).toBeNull(); // five of six
  run.pages[5] = true;
  expect(findInteraction(atDoor, world, run, day)).toEqual({ kind: 'coreDoor' });
  expect(findInteraction(atDoor, world, run, { day: 2, phase: 'night', t: 40 })).toEqual({ kind: 'coreDoor' });
  // Not through the door from the inside, and not once it is open.
  const back: Record<Dir, Dir> = { N: 'S', E: 'W', S: 'N', W: 'E' };
  expect(findInteraction(facing(s.inside, back[side]), world, run, day)).toBeNull();
  run.coreDoorOpen = true;
  expect(findInteraction(atDoor, world, run, day)).toBeNull();
});

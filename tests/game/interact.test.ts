import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { anchorOf, cellCenter, neighbor, type Dir } from '../../src/core/grid';
import { newRun } from '../../src/core/rules';
import { createWorld, type World } from '../../src/core/world';
import { BASE_PROPS, BEDROLL_ANCHOR, footprint, toWorld } from '../../src/core/baseLayout';
import { coreDoorSide } from '../../src/core/sealed';
import type { InputFrame } from '../../src/game/input';
import { promptText, useLabel, useText } from '../../src/game/gameUi';
import { AT_HAND, REACH, canSleep, faced, findInteraction, storyAnchors, talkAnchors, type UseAnchor } from '../../src/game/interact';
import { PeopleSystem } from '../../src/game/people';
import { newPlayer, type PlayerState } from '../../src/game/player';
import type { NpcId } from '../../src/people/cast';
import type { NpcPose } from '../../src/people/routine';
import { livePeople, newPeople } from '../../src/people/state';
import { TASKS, TaskRun } from '../../src/people/tasks';
import type { CharacterKit } from '../../src/render/characters';
import { FREE_RULES } from '../../src/story/beat';
import { exitPrompt } from '../../src/ui/exitPanel';

const W = createWorld(7), day: TimePoint = { day: 1, phase: 'day', t: 10 };
/** The first page that hangs on a wall: pages 1 and 2 are held by the whisperers. */
const OPEN_PAGE = W.pages.find((p) => !p.held)!;
const facing = (cell: number, side: Dir) => { const a = anchorOf(cell, side); const c = cellCenter(cell); const p = newPlayer(cell);
  p.yaw = Math.atan2(a.x - c.x, -(a.z - c.z)); return p; };

test('page in reach and in view', () => {
  const pp = OPEN_PAGE; expect(findInteraction(facing(pp.cell, pp.side), W, newRun(), day)).toEqual({ kind: 'page', page: OPEN_PAGE.page });
});
test('a held page has no use anchor', () => {
  expect(W.pages.slice(0, 2).every((p) => p.held)).toBe(true);
  // A held page is never given a wall, but the flag alone must keep it off one.
  const stand = { ...OPEN_PAGE, page: 1, held: true };
  const world = { ...W, pages: [stand], hideSpots: [] };
  expect(findInteraction(facing(stand.cell, stand.side), world, newRun(), day)).toBeNull();
  const free = { ...stand, held: false };
  expect(findInteraction(facing(free.cell, free.side), { ...world, pages: [free] }, newRun(), day)).toEqual({ kind: 'page', page: 1 });
});
test('collected page is ignored; facing away finds nothing', () => {
  const pp = OPEN_PAGE; const run = newRun(); run.pages[OPEN_PAGE.page - 1] = true;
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
  // Beside it with your back to it: still yours to lie on (blind play, 2026-12-27: the prompt was gone at the bed's side).
  expect(findInteraction({ ...inShelter(), yaw: inShelter().yaw + Math.PI }, W, newRun(), night)).toEqual({ kind: 'bedroll' });
  // Pressed against the back wall from outside, facing the bedroll: in reach, but behind the wall.
  const back = toWorld(SHELTER, 0, -SHELTER.d / 2 - CONFIG.PLAYER.radius - 0.01);
  const behind = at(back.x, back.z, yawTo(back, BEDROLL_ANCHOR));
  expect(Math.hypot(BEDROLL_ANCHOR.x - back.x, BEDROLL_ANCHOR.z - back.z)).toBeLessThan(REACH);
  const s = footprint(SHELTER);
  expect(back.x >= s.minX && back.x <= s.maxX && back.z >= s.minZ && back.z <= s.maxZ).toBe(false);
  expect(findInteraction(behind, W, newRun(), night)).toBeNull();
});

test('reach is 1.6 m and the view cone is ±60°', () => {
  const pp = OPEN_PAGE;
  const world = only({ pages: [pp] });
  const c = cellCenter(pp.cell);
  const [nx, nz] = UNIT[pp.side];
  const back = (m: number) => at(c.x - nx * m, c.z - nz * m, yawTo(c, anchorOf(pp.cell, pp.side)));
  expect(findInteraction(back(0.05), world, newRun(), day)).toEqual({ kind: 'page', page: OPEN_PAGE.page }); // 1.55 m away
  expect(findInteraction(back(0.15), world, newRun(), day)).toBeNull(); // 1.65 m away

  const turned = (deg: number) => { const p = facing(pp.cell, pp.side); p.yaw += (deg * Math.PI) / 180; return p; };
  expect(findInteraction(turned(55), world, newRun(), day)).toEqual({ kind: 'page', page: OPEN_PAGE.page });
  expect(findInteraction(turned(-55), world, newRun(), day)).toEqual({ kind: 'page', page: OPEN_PAGE.page });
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
  expect(findInteraction(facing(W.exit.cell, W.exit.side), only({}), newRun(), day)).toEqual({ kind: 'exit', cold: exitPrompt(day, false) });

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
  const pp = OPEN_PAGE;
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
  expect(findInteraction(toward(page), world, newRun(), day)).toEqual({ kind: 'page', page: OPEN_PAGE.page });
  expect(findInteraction(toward(hide), world, newRun(), day)).toEqual({ kind: 'hide', spot: 0 });
});

test('no core-door anchor without the core', () => {
  // Phase 1's six-pages door opener is gone (C20): the door opens to a Husk's core in its socket, the story's own use.
  const s = W.base.sealed;
  const world = only({}); // nothing else in the cell can answer
  const atDoor = facing(s.outside, coreDoorSide(s));
  const run = newRun();
  run.pages.fill(true);
  for (const tp of [day, { day: 2, phase: 'night', t: 40 } as const]) {
    expect(findInteraction(atDoor, world, run, tp)).toBeNull();
    expect(findInteraction(atDoor, world, { ...run, coreDoorOpen: true }, tp)).toBeNull();
  }
});

describe("the story's rules at the exit and the bedroll (C22, C24)", () => {
  const atExit = facing(W.exit.cell, W.exit.side);
  const dusk: TimePoint = { day: 41, phase: 'dusk', t: 5 }, night: TimePoint = { day: 41, phase: 'night', t: 60 };
  const live = { ...FREE_RULES, exitLive: true, sleep: false };

  test('by day the dial is cold; at night before the run, not without the others; in the run, the panel', () => {
    const run = newRun();
    run.pages.fill(true);
    expect(findInteraction(atExit, only({}), run, day)).toEqual({ kind: 'exit', cold: 'The dial is cold. It wakes only after dark.' });
    for (const tp of [dusk, night]) {
      expect(findInteraction(atExit, only({}), run, tp, [], FREE_RULES)).toEqual({ kind: 'exit', cold: 'Not without the others.' });
      expect(findInteraction(atExit, only({}), run, tp, [], live)).toEqual({ kind: 'exit' });
    }
    // E does nothing at a cold dial: its line stands in for the prompt, and the Use button is dimmed.
    const cold = findInteraction(atExit, only({}), run, night)!;
    expect(promptText(cold, run.pages, false)).toBe('Not without the others.');
    expect(promptText(cold, run.pages, true)).toBe('Not without the others.');
    expect(useLabel(cold, run.pages)).toBeNull();
    const open = findInteraction(atExit, only({}), run, night, [], live)!;
    expect(promptText(open, run.pages, false)).toBe('E  Use the panel');
    expect(useLabel(open, run.pages)).toBe('Panel');
  });

  test('no bedroll while the story forbids sleep (the final run)', () => {
    const late: TimePoint = { day: 41, phase: 'night', t: CONFIG.NIGHTS.sleepAfter + 5 };
    expect(canSleep(late)).toBe(true);
    expect(findInteraction(inShelter(), W, newRun(), late, [], FREE_RULES)).toEqual({ kind: 'bedroll' });
    expect(findInteraction(inShelter(), W, newRun(), late, [], live)).toBeNull();
  });
});

describe('extra use anchors (run systems)', () => {
  const pp = OPEN_PAGE;
  const world = only({ pages: [pp] });
  /** 1.55 m back from the page's anchor, facing it: the page is in reach and in view. */
  const atPage = (): PlayerState => {
    const c = cellCenter(pp.cell);
    const [nx, nz] = UNIT[pp.side];
    return at(c.x - nx * 0.05, c.z - nz * 0.05, yawTo(c, anchorOf(pp.cell, pp.side)));
  };
  /** The point `d` m from `p` at `deg` degrees off where they face (clockwise seen from above). */
  const off = (p: PlayerState, d: number, deg = 0) => {
    const yaw = p.yaw + (deg * Math.PI) / 180;
    return { x: p.x + Math.sin(yaw) * d, z: p.z - Math.cos(yaw) * d };
  };
  const anchor = (pos: { x: number; z: number }, o: Partial<UseAnchor> = {}): UseAnchor =>
    ({ ...pos, reach: REACH, target: { kind: 'hide', spot: 99 }, priority: 0, ...o });
  const PAGE = { kind: 'page', page: OPEN_PAGE.page } as const;

  test('an extra anchor in reach and view wins over a farther page', () => {
    const p = atPage();
    expect(findInteraction(p, world, newRun(), day)).toEqual(PAGE);
    expect(findInteraction(p, world, newRun(), day, [anchor(off(p, 1))])).toEqual({ kind: 'hide', spot: 99 });
    // Its own reach, not REACH: 1.8 m away with a 2 m reach still counts once nothing nearer answers.
    expect(findInteraction(p, only({}), newRun(), day, [anchor(off(p, 1.8), { reach: 2 })])).toEqual({ kind: 'hide', spot: 99 });
    // Nearer of two extras, at the same priority.
    const two = [anchor(off(p, 1.2), { target: { kind: 'bedroll' } }), anchor(off(p, 0.8, 20))];
    expect(findInteraction(p, world, newRun(), day, two)).toEqual({ kind: 'hide', spot: 99 });
  });

  test("a walled anchor in a walk-in house answers only from inside its room, the yard's only from outside (part 6b)", () => {
    const cook = BASE_PROPS.find((q) => q.id === 'cookhouse')!;
    // Either side of the front wall, a pace apart, facing across it: the anchor in reach and in view, the wall between.
    const inside = toWorld(cook, 1.5, cook.d / 2 - 0.6), outside = toWorld(cook, 1.5, cook.d / 2 + 0.6);
    const fromOut = at(outside.x, outside.z, yawTo(outside, inside)), fromIn = at(inside.x, inside.z, yawTo(inside, outside));
    const ROOM = { kind: 'hide', spot: 99 } as const;
    expect(findInteraction(fromOut, only({}), newRun(), day, [anchor(inside, { walled: true })])).toBeNull();
    expect(findInteraction(fromIn, only({}), newRun(), day, [anchor(outside, { walled: true })])).toBeNull();
    // Unwalled (the story's: the climb's logs at the workshop, reached round it), it answers through the wall.
    expect(findInteraction(fromOut, only({}), newRun(), day, [anchor(inside)])).toEqual(ROOM);
    // Everyone is walled: nobody is talked to through a wall.
    expect(talkAnchors([{ id: 'mara', x: 0, z: 0, onStage: true, activity: 'work' } as NpcPose]).every((a) => a.walled === true)).toBe(true);
    // The same anchors from their own side.
    const inRoom = toWorld(cook, 1.5, cook.d / 2 - 1.6), outYard = toWorld(cook, 1.5, cook.d / 2 + 1.6);
    expect(findInteraction(at(inRoom.x, inRoom.z, yawTo(inRoom, inside)), only({}), newRun(), day, [anchor(inside, { walled: true })])).toEqual(ROOM);
    expect(findInteraction(at(outYard.x, outYard.z, yawTo(outYard, outside)), only({}), newRun(), day, [anchor(outside, { walled: true })])).toEqual(ROOM);
  });

  test('someone seen through a doorway is offered, from either side, and before the door; past the jamb they are not', () => {
    const chart = BASE_PROPS.find((q) => q.kind === 'chartHouse')!, front = chart.d / 2;
    const door: UseAnchor = { ...toWorld(chart, 0, front), reach: 2, priority: -1, target: { kind: 'break', id: 'door.charthouse', act: 'strike', prompt: '', verb: '' } };
    const pell = (p: { x: number; z: number }) => talkAnchors([{ id: 'pell', x: p.x, z: p.z, onStage: true, activity: 'work' } as NpcPose]);
    const seen = (from: { x: number; z: number }, to: { x: number; z: number }) =>
      findInteraction(at(from.x, from.z, yawTo(from, to)), only({}), newRun(), day, [door, ...pell(to)]);
    const inside = toWorld(chart, 0, front - 1), outside = toWorld(chart, 0, front + 0.8);
    expect(seen(outside, inside)).toEqual({ kind: 'talk', npc: 'pell' });
    expect(seen(inside, outside)).toEqual({ kind: 'talk', npc: 'pell' });
    // The wall beside the doorway still stands between: the door is all there is.
    expect(seen(toWorld(chart, 1.3, front + 0.9), toWorld(chart, 1.3, front - 1))).toMatchObject({ kind: 'break' });
    // A duty's station never answers from the other side, doorway or not.
    expect(findInteraction(at(outside.x, outside.z, yawTo(outside, inside)), only({}), newRun(), day, [anchor(inside, { walled: true })])).toBeNull();
  });

  test('an extra anchor behind the player, or past its reach, is ignored', () => {
    const p = atPage();
    expect(findInteraction(p, world, newRun(), day, [anchor(off(p, 1, 180))])).toEqual(PAGE);
    expect(findInteraction(p, world, newRun(), day, [anchor(off(p, 1, 65))])).toEqual(PAGE); // outside the ±60° cone
    expect(findInteraction(p, world, newRun(), day, [anchor(off(p, 1.2), { reach: 1 })])).toEqual(PAGE);
    // A higher priority does not reach any farther, nor see behind.
    expect(findInteraction(p, world, newRun(), day, [anchor(off(p, 1.2), { reach: 1, priority: 2 })])).toEqual(PAGE);
    expect(findInteraction(p, world, newRun(), day, [anchor(off(p, 1, 180), { priority: 2 })])).toEqual(PAGE);
    expect(findInteraction(p, only({}), newRun(), day, [anchor(off(p, 1.2), { reach: 1 })])).toBeNull();
  });

  test("the running task's station answers all round it, giving way to what is in view but a thing to break", () => {
    const p = atPage(), WORK = { kind: 'task', prompt: 'Chop', verb: 'Chop' } as const;
    const work = (deg: number, d = 1.8) => anchor(off(p, d, deg), { target: WORK, priority: 2, reach: 2.2, around: true });
    const gate = anchor(off(p, 1), { target: { kind: 'break', id: 'gate', act: 'strike', prompt: '', verb: '' }, priority: -1 });
    for (const deg of [70, 120, 180, -90]) {
      expect(findInteraction(p, only({}), newRun(), day, [work(deg)]), `${deg}`).toEqual(WORK);
      for (const list of [[work(deg), gate], [gate, work(deg)]]) expect(findInteraction(p, only({}), newRun(), day, list), `${deg}`).toEqual(WORK);
      expect(findInteraction(p, world, newRun(), day, [work(deg)]), `${deg}`).toEqual(PAGE); // the page they look at comes first
    }
    expect(findInteraction(p, world, newRun(), day, [work(-10)])).toEqual(WORK); // in view it owns the press, as before
    expect(findInteraction(p, only({}), newRun(), day, [work(180, 2.4)])).toBeNull(); // never past its reach
  });

  test('a higher-priority anchor wins over a nearer one', () => {
    const p = atPage();
    const task = anchor(off(p, 1.5, -10), { target: { kind: 'bedroll' }, priority: 2, reach: 2 });
    const near = anchor(off(p, 0.6, 10));
    // Over a nearer extra anchor and over the page (built-in targets are priority 0), in either order.
    expect(findInteraction(p, world, newRun(), day, [near, task])).toEqual({ kind: 'bedroll' });
    expect(findInteraction(p, world, newRun(), day, [task, near])).toEqual({ kind: 'bedroll' });
    const one = anchor(off(p, 1.5, -10), { target: { kind: 'bedroll' }, priority: 1 });
    expect(findInteraction(p, world, newRun(), day, [one])).toEqual({ kind: 'bedroll' });
  });

  const pose = (id: NpcId, at: { x: number; z: number }, over: Partial<NpcPose> = {}): NpcPose =>
    ({ id, x: at.x, z: at.z, yaw: 0, gait: 'still', speed: 0, activity: 'work', place: 'fields', onStage: true, ...over });

  test('the NPC looked at, the nearer of two in a line, is the talk target; a nearer page still wins', () => {
    const p = atPage();
    expect(CONFIG.PEOPLE.talkReach).toBe(2);
    const anchors = talkAnchors([pose('bram', off(p, 1.2)), pose('fen', off(p, 0.9, 5))]);
    expect(anchors.map((a) => [a.reach, a.priority])).toEqual([[CONFIG.PEOPLE.talkReach, 0], [CONFIG.PEOPLE.talkReach, 0]]);
    expect(findInteraction(p, only({}), newRun(), day, anchors)).toEqual({ kind: 'talk', npc: 'fen' });
    // In a crowd, not whoever stands nearer at the side (blind play, round 7), in either order.
    const crowd = [pose('fen', off(p, 0.9, 45)), pose('bram', off(p, 1.5))];
    for (const c of [crowd, [...crowd].reverse()]) {
      expect(findInteraction(p, only({}), newRun(), day, talkAnchors(c))).toEqual({ kind: 'talk', npc: 'bram' });
      expect(faced({ ...p, crouched: false }, c)).toBe('bram'); // who stops for you is who answers
    }
    // Past REACH but within talkReach, someone still answers.
    expect(findInteraction(p, only({}), newRun(), day, talkAnchors([pose('bram', off(p, 1.9))]))).toEqual({ kind: 'talk', npc: 'bram' });
    // Past talkReach, behind the player, outside the view cone or off stage (asleep, out past the gate): nobody.
    const none = [pose('bram', off(p, 2.1)), pose('fen', off(p, 1, 180)), pose('kit', off(p, 1, 65)), pose('rook', off(p, 1), { onStage: false })];
    expect(talkAnchors(none)).toHaveLength(3);
    expect(findInteraction(p, only({}), newRun(), day, talkAnchors(none))).toBeNull();
    // The page 1.55 m away beats Bram at 1.8 m; Fen at 1.2 m beats the page.
    expect(findInteraction(p, world, newRun(), day, talkAnchors([pose('bram', off(p, 1.8))]))).toEqual(PAGE);
    expect(findInteraction(p, world, newRun(), day, talkAnchors([pose('bram', off(p, 1.8)), pose('fen', off(p, 1.2, 10))])))
      .toEqual({ kind: 'talk', npc: 'fen' });
  });

  test('nobody out on a run can be talked to', () => {
    const p = atPage();
    // A runner in the maze is on stage, but their activity is still 'away': no anchor, so nobody answers.
    const out = pose('ivo', off(p, 1), { activity: 'away', gait: 'jog', place: 'outE' });
    expect(talkAnchors([out])).toEqual([]);
    expect(findInteraction(p, only({}), newRun(), day, talkAnchors([out]))).toBeNull();
    expect(talkAnchors([out, pose('bram', off(p, 1))]).map((a) => a.target)).toEqual([{ kind: 'talk', npc: 'bram' }]);
  });

  test("a running task's anchor beats a nearer NPC; the press is one beat and opens nothing", () => {
    // Review Focus 5: mid-task, Bram stands nearer than the bed, and so does the page, a built-in target.
    const p = atPage();
    const task: UseAnchor = {
      ...off(p, 1.8, -10), reach: CONFIG.DUTIES.reach, priority: 2, target: { kind: 'task', prompt: 'Dig the rows to the beat', verb: 'Dig' },
    };
    const bram = talkAnchors([pose('bram', off(p, 1, 10))]);
    // Without the task, Bram at 1 m would take the press over the page at 1.55 m.
    expect(findInteraction(p, world, newRun(), day, bram)).toEqual({ kind: 'talk', npc: 'bram' });
    const target = findInteraction(p, world, newRun(), day, [...bram, task]);
    expect(target).toBe(task.target);
    // A nearer built-in target alone loses to it as well: the page at 1.55 m, with nobody about.
    expect(findInteraction(p, world, newRun(), day)).toEqual(PAGE);
    expect(findInteraction(p, world, newRun(), day, [task])).toBe(task.target);
    // With Bram at the edge of his reach the page is the nearest of all, and still the task wins.
    const farBram = talkAnchors([pose('bram', off(p, 1.9, 10))]);
    expect(findInteraction(p, world, newRun(), day, farBram)).toEqual(PAGE);
    expect(findInteraction(p, world, newRun(), day, [...farBram, task])).toBe(task.target);

    // That frame's E, as DutySystem feeds it (only on a frame whose target is the task), lands on a rhythm beat: one beat.
    const run = new TaskRun(TASKS['farm.till'], 1, 1, 0);
    const D = CONFIG.DUTIES, dt = 1 / 60, interact = true;
    const now = 3 * D.beat;
    expect(run.step({ now, dt, held: false, pressed: target?.kind === 'task' && interact, at: 'bed1' })).toBe('beat');
    expect(run.step({ now: now + dt, dt, held: false, pressed: false, at: 'bed1' })).toBe('none');
    expect(run.progress).toBe(1);
    // Nothing opened: the people, who open talks, answer no task target, so the press went to the task alone.
    let opened = 0;
    const people = new PeopleSystem({
      seed: 1, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), characters: new Promise<CharacterKit>(() => {}),
      compile: () => Promise.resolve(), timePoint: () => day, timeScale: () => 1, tier: () => 'high', player: p, people: livePeople(newPeople()),
      dialogue: { isOpen: false, open: () => void opened++, close: () => {}, onChoose: () => {}, onClose: () => {} },
      audio: { murmur: () => {}, hush: () => {} }, notify: () => {}, touch: () => false, freeLock: () => {}, requestLock: () => {},
      journalOpen: () => false,
    });
    const input: InputFrame = {
      forward: 0, strafe: 0, sprint: false, lookDX: 0, lookDY: 0, crouch: false, interact, useHeld: false, lantern: false, journal: false,
      pause: false, pen: false,
    };
    expect(people.use(target!, { dt, tp: day, jumped: false, input, player: p, target })).toBe(false);
    expect(opened).toBe(0);
    people.dispose();
  });

  test("the story's use outranks a talk at the same spot by priority", () => {
    const p = atPage();
    const at = off(p, 1, 10);
    const bram = talkAnchors([pose('bram', at)]);
    const use = { use: 'cache' as const, x: at.x, z: at.z, reach: 1.5, priority: 2, prompt: 'Settle Ivo in the cache', verb: 'Settle' };
    const [anchor] = storyAnchors([use]);
    expect(anchor).toEqual({ x: at.x, z: at.z, reach: 1.5, priority: 2, target: { kind: 'story', use: 'cache', prompt: 'Settle Ivo in the cache', verb: 'Settle' } });
    // Bram stands on the very spot: the talk alone answers, and with the use beside it the use wins, in either order.
    expect(findInteraction(p, only({}), newRun(), day, bram)).toEqual({ kind: 'talk', npc: 'bram' });
    expect(findInteraction(p, only({}), newRun(), day, [...bram, anchor])).toBe(anchor.target);
    expect(findInteraction(p, only({}), newRun(), day, [anchor, ...bram])).toBe(anchor.target);
    // At a talk's priority (0) the nearer of the two wins, as any two anchors do: the priority is what puts it first.
    const level = storyAnchors([{ ...use, x: off(p, 1.4, 10).x, z: off(p, 1.4, 10).z, priority: 0 }]);
    expect(findInteraction(p, only({}), newRun(), day, [...bram, ...level])).toEqual({ kind: 'talk', npc: 'bram' });
    // Its prompt and the Use button say the story's words.
    expect(useText(anchor.target)).toEqual({ prompt: 'Settle Ivo in the cache', verb: 'Settle' });
    expect(promptText(anchor.target, [false, false, false, false, false, false], false)).toBe('E  Settle Ivo in the cache');
    expect(useLabel(anchor.target, [false, false, false, false, false, false])).toBe('Settle');
  });
});

test('the one walked up to is the nearest on stage in view, never one behind, too far, away, or for a player crouched', () => {
  const p = { x: 0, z: 30, yaw: 0, crouched: false }; // in the open, looking north
  const who = (id: string, x: number, z: number, more: Partial<NpcPose> = {}): NpcPose => ({ id, x, z, onStage: true, activity: 'work', ...more }) as NpcPose;
  expect(faced(p, [who('bram', 0, 28.4), who('kit', 0.2, 28.8)])).toBe('kit');
  expect(faced(p, [who('kit', 0, 31)])).toBeNull();
  expect(faced(p, [who('kit', 0, 27)])).toBeNull();
  expect(faced(p, [who('kit', 0, 29, { activity: 'away' }), who('bram', 0, 29, { onStage: false })])).toBeNull();
  expect(faced({ ...p, crouched: true }, [who('kit', 0, 29)])).toBeNull();
});

describe('right at hand (AT_HAND), whichever way the player faces', () => {
  const thing = (x: number, z: number, npc: NpcId, priority = 0): UseAnchor => ({ x, z, reach: 2, priority, target: { kind: 'talk', npc } });
  const ask = (...extra: UseAnchor[]) => findInteraction(at(0, 0, 0), only({}), newRun(), day, extra);

  test("the card says `here`, so E answers with the thing beside or behind you; a step further off it is faced first", () => {
    expect(ask(thing(0, AT_HAND - 0.05, 'rook'))).toEqual({ kind: 'talk', npc: 'rook' });
    expect(ask(thing(AT_HAND - 0.05, 0, 'rook'))).toEqual({ kind: 'talk', npc: 'rook' });
    expect(ask(thing(0, AT_HAND + 0.05, 'rook'))).toBeNull();
  });

  test('what is in view comes before a nearer thing that is not, in either order; a higher priority before both', () => {
    const seen = thing(0, -1.5, 'kit'), behind = thing(0, 0.4, 'rook');
    expect(ask(seen, behind)).toEqual({ kind: 'talk', npc: 'kit' });
    expect(ask(behind, seen)).toEqual({ kind: 'talk', npc: 'kit' });
    expect(ask(seen, { ...behind, priority: 2 })).toEqual({ kind: 'talk', npc: 'rook' });
  });
});

import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { cellCenter, edgeCells, neighbor, DIRS, canPass, edgeBetween, worldToCell } from '../../src/core/grid';
import { isYard } from '../../src/core/sectors';
import { wallsAt } from '../../src/core/timeline';
import { createWorld, type World } from '../../src/core/world';
import { rescuedFlag } from '../../src/people/husks';
import { newPeople, setFlag } from '../../src/people/state';
import type { StoryCtx, StoryCue, StoryHud } from '../../src/story/beat';
import { GATES_UNTIL, MEET_AFTER, MEET_EVERY, chaseMeetBeat } from '../../src/story/beats/loop';
import { BACK_AFTER, CHALK_LOOK, lostNameBeat } from '../../src/story/beats/lostName';
import { newDev } from '../../src/story/devlog';
import { learnedFlag } from '../../src/story/huskNames';
import { newLift } from '../../src/story/lift';
import { LOST_DAYS, byChalk, callText, chalkOn, chalkRoute, firstLost, lostStage, stillOpen } from '../../src/story/lostName';
import { CHASE_NIGHT } from '../../src/story/todos';

// The first name (S23; story/lostName, story/beats/lostName).

const RUN = { coreDoorOpen: false, gatesHeld: false };
const SEEDS = [1, 5, 8, 10, 23, 32];
const WORLDS = new Map<number, World>();
/** A maze takes a while to make: each once. */
function worldOf(seed: number): World {
  if (!WORLDS.has(seed)) WORLDS.set(seed, createWorld(seed));
  return WORLDS.get(seed)!;
}
const day = (d: number, t = 100): TimePoint => ({ day: d, phase: 'day', t });
const night = (d: number, t: number): TimePoint => ({ day: d, phase: 'night', t });

describe('the first one lost', () => {
  test.each(SEEDS)('seed %i: a thing out in the maze, the way to it open on every day it is looked for', (seed) => {
    const w = worldOf(seed), f = firstLost(w);
    expect(isYard(f.cell)).toBe(false);
    expect(firstLost(w)).toBe(f);
    for (let d = LOST_DAYS.from; d <= LOST_DAYS.to; d++) {
      const walls = wallsAt(w, day(d), RUN), cells = chalkRoute(w, walls);
      expect(edgeCells(w.base.gateEdges[f.gate])).toContain(cells[0]);
      expect(cells.at(-1)).toBe(f.cell);
      expect(cells.some(isYard)).toBe(false);
      expect(stillOpen(cells, walls)).toBe(true);
    }
  });

  test('is one of four, and they are not all the same one', () => {
    const owners = new Set(SEEDS.map((s) => firstLost(worldOf(s)).owner));
    expect(owners.size).toBeGreaterThan(1);
    for (const o of owners) expect(['ivo', 'cass', 'oren', 'fen']).toContain(o);
  });

  test('him or her, as they always were spoken of', () => {
    const said = SEEDS.map((s) => callText(firstLost(worldOf(s))));
    for (const t of said) expect(t).toMatch(/^NPC_0\d is ((Ivo|Oren)\. Tonight, call him by his name\.|(Cass|Fen)\. Tonight, call her by her name\.)$/);
  });
});

describe("Kit's chalk", () => {
  const w = worldOf(5), f = firstLost(w), walls = wallsAt(w, day(3), RUN), cells = chalkRoute(w, walls), chalk = chalkOn(cells, walls, f);

  test('an arrow wherever the way turns or parts, each pointing at the next cell: whoever goes straight on without one is right', () => {
    const at = new Map(chalk.arrows.map((a) => [worldToCell(a.x, a.z), a]));
    expect(at.has(cells[0])).toBe(true);
    for (let i = 1; i + 1 < cells.length; i++) {
      const [a, b, c] = [cells[i - 1], cells[i], cells[i + 1]].map(cellCenter), arrow = at.get(cells[i]);
      const straight = Math.abs(b.x - a.x - (c.x - b.x)) < 1e-6 && Math.abs(b.z - a.z - (c.z - b.z)) < 1e-6;
      const ways = DIRS.filter((d) => canPass(walls, cells[i], d)).length;
      expect(arrow !== undefined, `cell ${i}`).toBe(!straight || ways > 2);
      if (!arrow) continue;
      expect(Math.sin(arrow.yaw) * CONFIG.CELL).toBeCloseTo(c.x - b.x);
      expect(-Math.cos(arrow.yaw) * CONFIG.CELL).toBeCloseTo(c.z - b.z);
    }
    expect(chalk.ring).toEqual({ x: f.x, z: f.z });
  });

  test('by it is on its way or a step off', () => {
    expect(byChalk(cells, cells[3])).toBe(true);
    const off = DIRS.map((d) => neighbor(cells[3], d)).find((c) => c >= 0 && !cells.includes(c))!;
    expect(byChalk(cells, off)).toBe(true);
    expect(byChalk(cells, 0)).toBe(false);
  });

  test('a wall across it is no longer open', () => {
    const shut = walls.slice();
    shut[edgeBetween(cells[2], cells[3])] = 1;
    expect(stillOpen(cells, shut)).toBe(false);
  });
});

describe('where it stands', () => {
  const w = worldOf(5), f = firstLost(w);
  test('nothing before the morning after the chase; then the name, then the call, then the way home, then done', () => {
    const p = newPeople();
    expect(lostStage(w, p, CHASE_NIGHT, false)).toBe(null);
    expect(lostStage(w, p, 3, false)).toBe('seek');
    setFlag(p, learnedFlag(f.owner), 3);
    expect(lostStage(w, p, 3, false)).toBe('call');
    expect(lostStage(w, p, 5, false)).toBe('call');
    expect(lostStage(w, p, 6, false)).toBe(null);
    expect(lostStage(w, p, 6, true)).toBe('home');
    setFlag(p, rescuedFlag(f.owner), 4);
    expect(lostStage(w, p, 4, false)).toBe(null);
  });
});

function rig(seed = 5) {
  const world = worldOf(seed), first = firstLost(world), beat = lostNameBeat(), people = newPeople();
  const c = {
    world, people, dev: newDev(), dt: 0.5, tp: day(3), walls: wallsAt(world, day(3), RUN), husks: [] as StoryCtx['husks'],
    story: { lift: newLift(), husks: { catches: {}, extra: [] } }, player: { x: 0, z: 0, inBase: true },
  };
  const go = (cell: number): void => void (c.player = { ...cellCenter(cell), inBase: isYard(cell) });
  const step = (tp: TimePoint = c.tp): StoryCue[] => {
    const out: StoryCue[] = [];
    c.tp = tp;
    beat.step(c as unknown as StoryCtx, [], out);
    return out;
  };
  const lost = (): StoryHud['lost'] => beat.hud!(c as unknown as StoryCtx).lost;
  const held = (): boolean => beat.rules!(c as unknown as StoryCtx).gatesHeld === true;
  return { world, first, c, people, go, step, lost, held };
}

describe('the beat', () => {
  test('day 3: the card has the line, the gate and the chalk; the same chalk all day', () => {
    const r = rig();
    r.step(day(2));
    expect(r.lost()).toBeUndefined();
    expect(r.step(day(3))).toEqual([]);
    const a = r.lost();
    if (a?.stage !== 'seek') throw new Error('not seek');
    expect(a.text).toMatch(/^NPC_0\d had a name\. Something of theirs is still in the maze\.$/);
    expect(a.follow).toMatch(/^Follow the chalk from the (north|east|south|west) gate\.$/);
    expect(a.onChalk).toBe(false);
    r.go(a.chalk!.cells[4]);
    r.step(day(3, 200));
    const b = r.lost();
    if (b?.stage !== 'seek') throw new Error('not seek');
    expect(b.chalk).toBe(a.chalk);
    expect(b.onChalk).toBe(true);
    expect(r.held()).toBe(false);
  });

  test('a wall come across it by day: drawn again round it, if there is a way', () => {
    const r = rig();
    r.step();
    const a = r.lost();
    if (a?.stage !== 'seek') throw new Error('not seek');
    const cells = a.chalk!.cells, cut = r.c.walls.slice();
    cut[edgeBetween(cells[1], cells[2])] = 1;
    r.c.walls = cut;
    for (let s = 0; s <= CHALK_LOOK; s += r.c.dt) r.step(); // seen within a second
    const b = r.lost();
    if (b?.stage !== 'seek') throw new Error('not seek');
    const round = chalkRoute(r.world, cut).length > 0;
    expect([b.chalk === a.chalk, stillOpen(b.chalk!.cells, cut)]).toEqual([!round, round]);
  });

  test('it does not ask for the walls at every step: the first to ask has the whole maze built', () => {
    const r = rig(), walls = r.c.walls;
    let asked = 0;
    Object.defineProperty(r.c, 'walls', { get: () => (asked++, walls) });
    r.step(); // drawn
    asked = 0;
    r.c.dt = 1 / 60;
    for (let i = 0; i < 600; i++) r.step();
    expect(asked).toBeGreaterThanOrEqual(9);
    expect(asked).toBeLessThanOrEqual(11);
    r.step(night(3, 20));
    asked = 0;
    for (let i = 0; i < 600; i++) r.step(night(3, 20 + i / 60));
    expect(asked).toBe(0);
  });

  test('the chalk stays to the evening of the day it led to the name, the way back; not the next day', () => {
    const r = rig(), chalk = (): unknown => { const l = r.lost(); return l && l.stage !== 'home' ? l.chalk : undefined; };
    r.step();
    const was = chalk();
    setFlag(r.people, learnedFlag(r.first.owner), 3);
    r.step(day(3, 300));
    expect([r.lost()?.stage, chalk()]).toEqual(['call', was]);
    r.step({ day: 3, phase: 'dusk', t: 10 });
    expect(chalk()).toBe(was);
    r.step(night(3, 10));
    expect(chalk()).toBe(null);
    r.step(day(4));
    expect([r.lost()?.stage, chalk()]).toEqual(['call', null]);
  });

  test('no chalk at night, when the walls move', () => {
    const r = rig();
    r.step(night(3, 20));
    const a = r.lost();
    expect(a?.stage === 'seek' && a.chalk).toBe(null);
    expect(r.held()).toBe(false);
  });

  test('the name known: the gates stay open until 01:00, and their Husk comes, again every so often', () => {
    const r = rig();
    setFlag(r.people, learnedFlag(r.first.owner), 3);
    r.step({ day: 3, phase: 'dusk', t: CONFIG.DUSK - CONFIG.GATE_CLOSE - 1 });
    expect(r.held()).toBe(false);
    r.step({ day: 3, phase: 'dusk', t: CONFIG.DUSK - CONFIG.GATE_CLOSE });
    expect(r.held()).toBe(true);
    const from = CONFIG.NIGHTS.riseAt + CONFIG.HUSK.emerge;
    expect(r.step(night(3, from + 1))).toEqual([]); // in the base
    r.go(chalkRoute(r.world, r.c.walls)[0]);
    const met: number[] = [];
    for (let t = from; t < GATES_UNTIL + 10; t += 0.5) for (const q of r.step(night(3, t))) if (q.kind === 'meet') met.push(q.id!);
    expect(met.length).toBe(1 + Math.floor((GATES_UNTIL - from - MEET_AFTER) / MEET_EVERY));
    expect(new Set(met)).toEqual(new Set([r.first.husk]));
    r.go(worldToCell(0, 0));
    r.step(night(3, GATES_UNTIL + 11));
    expect(r.held()).toBe(false);
  });

  test('with them behind you the gates stay open until you are in, whatever the hour; the card says what the lift needs', () => {
    const r = rig();
    setFlag(r.people, learnedFlag(r.first.owner), 3);
    r.go(chalkRoute(r.world, r.c.walls)[5]);
    r.c.husks = [{ id: r.first.husk, x: 0, z: 0, mode: 'called' }];
    expect(r.step(night(3, 30))).toEqual([]); // nobody else is sent for
    r.step(night(3, GATES_UNTIL + 20));
    expect(r.held()).toBe(true);
    const a = r.lost();
    if (a?.stage !== 'home') throw new Error('not home');
    expect(a.text).toMatch(/^Take \w+ to the lift\.$/);
    expect(a.door.map((s) => s.text)).toEqual(['Take the axe', 'Cut the chain']);
    r.c.story.lift.axes.push('bram');
    r.c.story.lift.chain = 'thick';
    r.step();
    const b = r.lost();
    expect(b?.stage === 'home' && b.door.map((s) => s.text)).toEqual(['Break the glass', 'Take the fire axe', 'Cut the chain']);
    r.c.story.lift.chain = 'none';
    r.go(worldToCell(0, 0));
    r.step();
    const d = r.lost();
    expect(d?.stage === 'home' && d.door).toEqual([]);
    expect(r.held()).toBe(false);
  });

  test('in the lift: nothing to do but wait; the next morning, once, that they are back', () => {
    const r = rig();
    setFlag(r.people, learnedFlag(r.first.owner), 3);
    r.c.husks = [{ id: r.first.husk, x: 0, z: 0, mode: 'called' }];
    r.step(night(3, 60));
    r.c.husks = [];
    expect(r.step(night(3, 61))).toEqual([{ kind: 'toast', text: expect.stringMatching(/^\w+ is in the lift\. Wait for the morning\.$/) as unknown as string }]);
    expect(r.lost()).toBeUndefined();
    setFlag(r.people, rescuedFlag(r.first.owner), 3);
    r.step(night(3, 70));
    expect(r.step(day(4, BACK_AFTER - 1))).toEqual([]);
    const said = r.step(day(4, BACK_AFTER));
    expect(said).toEqual([{ kind: 'toast', text: expect.stringMatching(/^\w+ is back\. The others are still out there\.$/) as unknown as string }]);
    expect(r.step(day(4, BACK_AFTER + 1))).toEqual([]);
  });

  test('gone from anywhere else, as they are at dawn: no word of a lift', () => {
    const r = rig();
    setFlag(r.people, learnedFlag(r.first.owner), 3);
    r.c.husks = [{ id: r.first.husk, x: 9, z: 9, mode: 'called' }];
    r.step(night(3, 60));
    r.c.husks = [];
    expect(r.step({ day: 3, phase: 'dawn', t: 0 })).toEqual([]);
  });

  test('loaded with them following: nothing until they rise beside you', () => {
    const r = rig();
    setFlag(r.people, learnedFlag(r.first.owner), 3);
    Object.assign(r.c.story.husks, { called: [r.first.owner] });
    r.step(day(4));
    expect(r.lost()).toBeUndefined();
  });
});

test("the chase's own Husk is the one whose name is looked for", () => {
  const w = worldOf(5), b = chaseMeetBeat(), out: StoryCue[] = [], at = cellCenter(chalkRoute(w, wallsAt(w, day(3), RUN))[0]);
  for (let t = 14; t < 20; t += 0.5) b.step({ world: w, tp: night(CHASE_NIGHT, t), dt: 0.5, player: at, husks: [] } as unknown as StoryCtx, [], out);
  expect(out[0]).toEqual({ kind: 'meet', id: firstLost(w).husk });
});

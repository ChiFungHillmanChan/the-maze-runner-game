import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { EDGE_COUNT, MID, cellCenter, cellIdx, worldToCell } from '../../src/core/grid';
import { WALKIN_HOUSES, footprint, houseWalls, roomAt } from '../../src/core/baseLayout';
import { isYard } from '../../src/core/sectors';
import { segmentEntry } from '../../src/core/wallBoxes';
import { stationSpot } from '../../src/people/duties';
import { segmentClear } from '../../src/people/walkGraph';
import { TASKS, type StepAt, type TaskId } from '../../src/people/tasks';
import {
  ARROWS, OR_PASS_TIME, PASS_TIME, guideFor, howText, placeOf, stepText, trailLeads, wayIn, whereText, type Guide, type DutyGuideView, type GuideInput, type GuideTask, HERE, whereAlong,
} from '../../src/game/guide';
import { guidePath, pathLength, pointAhead } from '../../src/game/guidePath';
import type { StoryHud } from '../../src/story/beat';
import { mission, outcomeFlag, type MissionId } from '../../src/story/ids';
import { MISSIONS, OBJECTIVES } from '../../src/story/missions';
import { BURROW_ORIGIN } from '../../src/story/burrow';
import { homeTarget } from '../../src/story/targets';

// The guide (spec 2026-11-29-guide-design §4): the Today card's first source that applies, the words of every task's
// steps, where a carry points, the call home, the maze's rule that only known places are pointed at, and the where line.

/** A late day, by when every mission whose needs are met is open. */
const LATE = 41;
const DAY: TimePoint = { day: LATE, phase: 'day', t: 100 };
/** In the Yard: the duty board's use point. */
const BOARD = stationSpot('board', DAY.day, 1, 0);
/** Out in the maze, north of the north gate: cell (MID, 50). */
const MAZE = cellCenter(cellIdx(MID, 50));

/** The flags with every mission up to and including `last` (in MISSIONS order) done on day 1. */
function doneThrough(last: MissionId | null): Record<string, number> {
  const flags: Record<string, number> = {};
  if (last === null) return flags;
  for (const m of MISSIONS) {
    flags[mission(m.id)] = 1;
    if (m.id === last) break;
  }
  return flags;
}

/** Where each station stands for these tests: its own spot, the bed's at bed 1. */
const spot = (at: StepAt) => stationSpot(at === 'bed' ? 'bed1' : at, DAY.day, 1, 0);

function task(id: TaskId, stepIndex: number, progress = 0, carrying = false): GuideTask {
  const def = TASKS[id];
  return { def, title: 'Woodcutting with Bram', stepIndex, progress, target: def.steps[stepIndex].count, carrying, spot, repair: 'the pen gate' };
}

function duties(over: Partial<DutyGuideView> = {}): DutyGuideView {
  return {
    duty: 'woodcutter', label: 'Woodcutting with Bram', known: false, done: false, runDay: false, task: null, start: null, board: BOARD,
    ...over,
  };
}

function input(over: Partial<GuideInput> = {}): GuideInput {
  return { tp: DAY, player: BOARD, story: null, held: false, duties: null, runLine: null, flags: {}, touch: false, pin: null, ...over };
}

const story = (objective: string | null, target: StoryHud['target'] = null): StoryHud => ({ objective, meter: null, items: null, target });

test('the first source that applies wins: story, home, task, duty, mission, free time', () => {
  const dusk: TimePoint = { day: LATE, phase: 'dusk', t: 10 };
  const all = input({
    tp: dusk, player: MAZE, story: story('Find Ivo.'), flags: doneThrough('firstrun'),
    duties: duties({ task: task('wood.fell', 0), known: true }),
  });
  const g = guideFor(all);
  expect([g.source, g.label, g.title, g.steps]).toEqual(['story', 'Now', 'Late from the maze', [{ text: 'Find Ivo.', state: 'now' }]]);
  expect(guideFor({ ...all, story: story(null) }).source).toBe('home');
  expect(guideFor({ ...all, story: null, player: BOARD }).source).toBe('task'); // in the Yard: no call home
  const noTask = { ...all, story: null, player: BOARD, duties: duties() };
  expect([guideFor(noTask).source, guideFor(noTask).steps[0].text]).toEqual(['duty', 'Read the duty board']);
  expect(guideFor({ ...noTask, duties: duties({ done: true }) }).source).toBe('mission');
  expect(guideFor({ ...noTask, duties: null, flags: doneThrough(null) }).source).toBe('free');
});

test("the beta's dusk begins no work: the evening's fire, and a chore already in hand goes on", () => {
  const dusk = { tp: { day: 1, phase: 'dusk', t: 10 } as TimePoint, player: BOARD, beta: { todo: null } };
  for (const known of [false, true]) expect(guideFor(input({ ...dusk, duties: duties({ known }) })).steps[0].text).toBe('Join the others at the campfire');
  expect(guideFor(input({ ...dusk, duties: duties({ task: task('wood.fell', 0), known: true }) })).source).toBe('task');
});

test('free time when nothing else applies, with no key and no place', () => {
  expect(guideFor(input())).toEqual({
    title: 'Free time', label: 'Today', steps: [{ text: 'Talk to people, eat, or rest', state: 'now' }], how: null, target: null, source: 'free', mission: null,
  });
  // Every mission done: free time again.
  expect(guideFor(input({ flags: doneThrough('end') })).source).toBe('free');
});

test("every task's every step names its place, and a carry both its ends", () => {
  for (const id of Object.keys(TASKS) as TaskId[]) {
    const def = TASKS[id];
    def.steps.forEach((s, k) => {
      const text = stepText(def, k, 'the pen gate');
      expect(text, `${id} ${k}`).not.toMatch(/[{}]/);
      expect(text, `${id} ${k}`).toContain(placeOf(s.at, 'the pen gate'));
      if (s.from !== undefined) expect(text, `${id} ${k}`).toContain(placeOf(s.from, 'the pen gate'));
      if (s.gesture === 'hold') {
        expect(text).toMatch(/^Hold E /);
        expect(stepText(def, k, 'the pen gate', true)).toMatch(/^Hold to /); // on touch, no key
      }
    });
  }
  const fell = TASKS['wood.fell'];
  expect(fell.steps.map((_, k) => stepText(fell, k, 'the repair'))).toEqual([
    'Hold E to chop the trunk of the tree', 'Carry the logs from the tree to the woodpile', 'Split the logs to the beat at the woodpile',
  ]);
  expect(stepText(TASKS['build.repair'], 2, 'the pen gate')).toBe('Carry the planks from the workbench to the pen gate');
  expect(stepText(TASKS['farm.plant'], 0, 'the repair')).toBe('Fetch the seed from the store to the field');
});

test("a task's card: its duty's title, the steps done, now and to come, the count, the key and the beat", () => {
  const g = guideFor(input({ duties: duties({ task: task('wood.fell', 1, 0) }) }));
  expect([g.title, g.label, g.source]).toEqual(['Woodcutting with Bram', 'Today', 'task']);
  expect(g.steps.map((s) => s.state)).toEqual(['done', 'now', 'todo']);
  expect(g.steps[1]).toEqual({ text: 'Carry the logs from the tree to the woodpile', state: 'now', count: '0 / 1' });
  expect(g.how).toBe('E');
  const split = guideFor(input({ duties: duties({ task: task('wood.fell', 2, 7) }) }));
  expect(split.steps[2]).toEqual({ text: 'Split the logs to the beat at the woodpile', state: 'now', count: '7 / 10', beat: true });
  expect(split.how).toBe('Hold E'); // held, it strikes every beat
  expect([split.target?.label, split.target?.x, split.target?.z]).toEqual(['woodpile', spot('woodpile').x, spot('woodpile').z]);
  expect(guideFor(input({ duties: duties({ task: task('wood.fell', 0) }) })).how).toBe('Hold E');
});

test('a carry points at where the load is picked up until it is in hand, then at where it goes', () => {
  const empty = guideFor(input({ duties: duties({ task: task('wood.fell', 1, 0, false) }) }));
  expect(empty.target).toEqual({ ...spot('fellTree'), label: 'tree', reach: CONFIG.DUTIES.reach });
  const full = guideFor(input({ duties: duties({ task: task('wood.fell', 1, 0, true) }) }));
  expect(full.target).toEqual({ ...spot('woodpile'), label: 'woodpile', reach: CONFIG.DUTIES.reach });
  // The day's repair is named as the duties name it; a bed is the field.
  const planks = guideFor(input({ duties: duties({ task: task('build.repair', 2, 0, true) }) }));
  expect(planks.target?.label).toBe('pen gate');
  const water = guideFor(input({ duties: duties({ task: task('farm.water', 0, 0, true) }) }));
  expect(water.target).toEqual({ ...spot('bed'), label: 'field', reach: CONFIG.DUTIES.reach });
});

test("how: the key on a desktop, the Use button's verb on touch, `Put down` for a load in hand", () => {
  const [chop, logs, split] = TASKS['wood.fell'].steps;
  expect([howText(chop, false, false), howText(logs, false, false), howText(logs, true, false), howText(split, false, false)])
    .toEqual(['Hold E', 'E', 'E', 'Hold E']);
  expect([howText(chop, false, true), howText(logs, false, true), howText(logs, true, true), howText(split, false, true)])
    .toEqual(['Chop', 'Take logs', 'Put down', 'Split']);
  expect(howText(TASKS['farm.plant'].steps[1], false, false)).toBe('Hold E'); // taps too: held, they count by themselves
});

test('the duty: the board until it is read, then the nearest work; done or with none to do, the missions', () => {
  const board = guideFor(input({ duties: duties() }));
  expect(board).toEqual({
    title: 'Your duty', label: 'Today', steps: [{ text: 'Read the duty board', state: 'now' }], how: 'E',
    target: { ...BOARD, label: 'duty board', reach: CONFIG.DUTIES.reach }, source: 'duty', mission: null,
  });
  expect(guideFor(input({ touch: true, duties: duties() })).how).toBe('Read');
  const tree = stationSpot('fellTree', DAY.day, 1, 0);
  const start = { x: tree.x, z: tree.z, station: 'fellTree' as const, prompt: 'Fell the tree' };
  const work = guideFor(input({ duties: duties({ known: true, start }) }));
  expect([work.title, work.steps[0].text, work.how, work.target]).toEqual(['Woodcutting with Bram', 'Start work: Fell the tree', 'E', { ...tree, label: 'tree', reach: CONFIG.DUTIES.reach }]);
  expect(guideFor(input({ touch: true, duties: duties({ known: true, start }) })).how).toBe('Work');
  const flags = doneThrough('arrival');
  expect(guideFor(input({ flags, duties: duties({ known: true }) })).title).toBe('Earn your place'); // nothing to start
  expect(guideFor(input({ flags, duties: duties({ known: true, start, done: true }) })).title).toBe('Earn your place');
  expect(guideFor(input({ flags, duties: duties({ duty: null }) })).title).toBe('Earn your place'); // no duty today
});

test("a run day: the run's own line, until the run is done", () => {
  const runDay = duties({ duty: null, label: null, runDay: true });
  const g = guideFor(input({ duties: runDay, runLine: 'Run: zone C · landmarks 1/3' }));
  expect([g.title, g.steps, g.target, g.source]).toEqual(['Your run', [{ text: 'Run: zone C · landmarks 1/3', state: 'now' }], null, 'run']);
  expect(guideFor(input({ duties: runDay, runLine: 'Run done' })).source).toBe('free');
  expect(guideFor(input({ duties: runDay, runLine: null })).source).toBe('free');
});

test("at dusk a run day's card is the evening's: the gates are closing, so the mission done at the fire leads, else the fire (the final browser pass, SM2-2)", () => {
  const runDay = duties({ duty: null, label: null, runDay: true });
  const dusk: TimePoint = { day: LATE, phase: 'dusk', t: 5 };
  const line = 'Run: zone A with Mara · landmarks 0/1';
  // By day the run is the day's work, the council open or not.
  expect(guideFor(input({ duties: runDay, runLine: line, flags: doneThrough('exit') })).source).toBe('run');
  // At dusk in the Yard the council's own hour has come: the card says so.
  const g = guideFor(input({ tp: dusk, duties: runDay, runLine: line, flags: doneThrough('box') }));
  expect([g.source, g.title, g.steps[0]?.text]).toEqual(['mission', 'The council', 'Tell Rook the way out is found, at the evening fire.']);
  // With no mission open, the fire.
  const free = guideFor(input({ tp: dusk, duties: runDay, runLine: line, flags: doneThrough('everyname') }));
  expect([free.source, free.steps[0]?.text]).toEqual(['free', 'Join the others at the campfire']);
  // Out in the maze at dusk the card is the way home, as before.
  expect(guideFor(input({ tp: dusk, player: MAZE, duties: runDay, runLine: line })).source).toBe('home');
});

test('the call home: out in the maze from the last minute of day through dusk, to the nearest gate; at night, the vines', () => {
  const at = (phase: TimePoint['phase'], t: number, over: Partial<GuideInput> = {}) => guideFor(input({ tp: { day: LATE, phase, t }, player: MAZE, ...over }));
  expect(at('day', CONFIG.DAY - 61).source).toBe('free');
  const home = at('day', CONFIG.DAY - 60);
  const gate = homeTarget(worldToCell(MAZE.x, MAZE.z));
  expect(home).toEqual({
    title: 'Get back inside', label: 'Now', steps: [{ text: 'Reach a gate before it closes', state: 'now' }], how: null,
    target: { x: gate.x, z: gate.z, label: 'north gate' }, source: 'home', mission: null,
  });
  expect(at('dusk', 0).target?.label).toBe('north gate');
  expect(at('dusk', CONFIG.DUSK - 1).source).toBe('home');
  expect(at('night', 3)).toMatchObject({ title: 'Get back inside', label: 'Now', steps: [{ text: 'Hide in the vines until dawn', state: 'now' }], target: null });
  expect(at('dawn', 3).source).toBe('free');
  // In the Yard there is nothing to get back to; while the story holds the gates (the final run) it is out there on purpose.
  expect(guideFor(input({ tp: { day: LATE, phase: 'dusk', t: 10 }, player: BOARD })).source).toBe('free');
  expect(at('dusk', 10, { held: true }).source).toBe('none'); // nor is that night free time (BS-9): no mission open here, so no card
  // The story's objective still comes first.
  expect(at('dusk', 10, { story: story('Carry Ivo home.') }).source).toBe('story');
});

test("in the maze the guide points only at places the player knows: a mission's own place, never one it has not shown", () => {
  expect(isYard(worldToCell(MAZE.x, MAZE.z))).toBe(false);
  // The six glyphs (pages not yet found) and the exit door (not yet seen): the mission, with no place.
  for (const last of ['ready', 'kill'] as const) {
    const g = guideFor(input({ player: MAZE, flags: doneThrough(last) }));
    expect(g.source).toBe('mission');
    expect(g.target).toBeNull();
  }
  // A story objective with no place told: the words, no place.
  expect(guideFor(input({ player: MAZE, story: story('Look for Ivo.') })).target).toBeNull();
  // A place the story names goes with its own mission only while that mission is open.
  const mara = { x: 10, z: -60, label: 'Mara', mission: 'firstrun' as const };
  const open = guideFor(input({ story: story(null, mara), flags: doneThrough('test'), tp: { day: 9, phase: 'day', t: 10 } }));
  expect([open.title, open.steps[0].text, open.target]).toEqual(['The first run', OBJECTIVES.firstrun, { x: 10, z: -60, label: 'Mara' }]);
  const shut = guideFor(input({ story: story(null, mara), flags: doneThrough('firstrun') }));
  expect([shut.title, shut.target]).toEqual(['Late from the maze', null]);
  // The open mission a place names comes before the first open one: the exit on the final run, past Ivo's map tube.
  const exit = { x: 300, z: 0, label: 'exit door', mission: 'final' as const };
  const flags = { ...doneThrough('council') };
  delete flags[mission('maptube')];
  flags[outcomeFlag('rescue', 'hurt')] = 1;
  const final = guideFor(input({ story: story(null, exit), flags }));
  expect([final.title, final.target?.label]).toEqual(['The exit', 'exit door']);
});

test('the card follows the pin while it is open (Decision 12), and says which mission it speaks for', () => {
  const flags = doneThrough('whisper'); // ready and code both open
  const pinned = guideFor(input({ flags, pin: 'code' }));
  expect([pinned.source, pinned.title, pinned.steps[0].text, pinned.mission]).toEqual(['mission', 'The six glyphs', OBJECTIVES.code, 'code']);
  const plain = guideFor(input({ flags, pin: null }));
  expect([plain.title, plain.mission]).toEqual(['Get ready', 'ready']);
  // A pin on a mission that is not open: the first open one.
  expect(guideFor(input({ flags, pin: 'council' })).title).toBe('Get ready');
  // The story's own objective names its mission; every other source names none.
  const rescue = { x: MAZE.x, z: MAZE.z, label: 'Ivo', mission: 'rescue' as const };
  expect(guideFor(input({ story: story('Find Ivo.', rescue) })).mission).toBe('rescue');
  expect(guideFor(input({ duties: duties() })).mission).toBeNull();
  expect(guideFor(input({ tp: { day: LATE, phase: 'dusk', t: 10 }, player: MAZE })).mission).toBeNull();
  expect(guideFor(input({ flags: doneThrough('end') })).mission).toBeNull();
});

test("trailLeads: in the Yard to every target; out in the maze only to the story's places and the way home, never a Yard target (guide review M5)", () => {
  const dusk: TimePoint = { day: LATE, phase: 'dusk', t: 10 };
  const ivo = { x: MAZE.x + 8, z: MAZE.z, label: 'Ivo', mission: 'rescue' as const };
  const exit = { x: 300, z: 0, label: 'exit door', mission: 'final' as const };
  const flags = { ...doneThrough('council') };
  delete flags[mission('maptube')];
  flags[outcomeFlag('rescue', 'hurt')] = 1;
  const cases = [
    ['story', input({ player: MAZE, story: story('Ivo is hurt.', ivo) }), true],
    ['home', input({ tp: dusk, player: MAZE }), true],
    ['mission', input({ player: MAZE, story: story(null, exit), flags }), true],
    ['task', input({ player: MAZE, duties: duties({ task: task('wood.fell', 1, 0, true), known: true }) }), false],
    ['duty', input({ player: MAZE, duties: duties() }), false],
    // A story place that stands in the Yard (Rook by the board): no route through the maze to it (review 2, M5).
    ['story', input({ player: MAZE, story: story('Talk to Rook.', { x: BOARD.x, z: BOARD.z, label: 'Rook', mission: 'rescue' as const }) }), false],
  ] as const;
  for (const [source, i, inMaze] of cases) {
    const g = guideFor(i);
    expect([g.source, g.target === null], source).toEqual([source, false]); // each has a place: the card's arrow points there
    expect(trailLeads(g, true), `${source} in the maze`).toBe(inMaze);
    expect(trailLeads(g, false), `${source} in the Yard`).toBe(true);
  }
});

test('wayIn: by day, out in the maze, the way to anything in the Yard is the nearest gate, with footprints to it', () => {
  // The arrow went to the herb bed through the stone, 130 m, and whoever followed it gave up (blind play, round 5).
  const maze = worldToCell(MAZE.x, MAZE.z), yard = worldToCell(BOARD.x, BOARD.z);
  const g = guideFor(input({ player: MAZE, duties: duties() }));
  const out = wayIn(g, maze, 'day');
  expect(out).toMatchObject({ steps: g.steps, title: g.title, source: g.source, how: null, target: homeTarget(maze) });
  expect(trailLeads(out, true)).toBe(true);
  // In the Yard, by night (the gates are shut) and to a place out there, nothing changes.
  expect(wayIn(g, yard, 'day')).toBe(g);
  expect(wayIn(g, maze, 'night')).toBe(g);
  const ivo = guideFor(input({ player: MAZE, story: story('Find Ivo.', { x: MAZE.x + 8, z: MAZE.z, label: 'Ivo', mission: 'rescue' as const }) }));
  expect(wayIn(ivo, maze, 'day')).toBe(ivo);
  const pin: Guide = { ...g, mapPin: true };
  expect(wayIn(pin, maze, 'day')).toBe(pin); // the player's own pin keeps its place and its trail
});

test('whereText: one of eight arrows from where the player faces, metres to the nearest 5, `here` under 4 m', () => {
  const me = { x: 0, z: 0 }, t = (x: number, z: number) => ({ x, z, label: 'woodpile' });
  // Facing north (yaw 0): north is ahead, east to the right, and on round.
  const around = [t(0, -50), t(50, -50), t(50, 0), t(50, 50), t(0, 50), t(-50, 50), t(-50, 0), t(-50, -50)];
  expect(around.map((p) => whereText(p, me, 0).split(' ')[0])).toEqual([...ARROWS]);
  // Facing east, north is to the left; facing south, behind. Any number of turns reads the same.
  expect(whereText(t(0, -50), me, Math.PI / 2)).toBe('← woodpile · 50 m');
  expect(whereText(t(0, -50), me, Math.PI)).toBe('↓ woodpile · 50 m');
  expect(whereText(t(0, -50), me, -4 * Math.PI)).toBe('↑ woodpile · 50 m');
  expect(whereText(t(-12, 50), { x: 20, z: 10 }, 0)).toBe('↙ woodpile · 50 m'); // the spec's own example, 48 m
  // Rounding: to the nearest 5 m; a path's length when given; under 4 m, here.
  expect(whereText(t(0, -47), me, 0)).toBe('↑ woodpile · 45 m');
  expect(whereText(t(0, -52.4), me, 0)).toBe('↑ woodpile · 50 m');
  expect(whereText(t(0, -4), me, 0)).toBe('↑ woodpile · 5 m');
  expect(whereText(t(0, -3.9), me, 0)).toBe('woodpile · here');
  expect(whereText(t(0, -20), me, 0, 118)).toBe('↑ woodpile · 120 m');
  expect(whereText(t(0, -20), me, 0, 2)).toBe('woodpile · here');
  // Here, but not in front of you: a use answers only to someone facing it, so the arrow says to turn.
  expect(whereText(t(0, 2), me, 0)).toBe('↓ woodpile · here');
  expect(whereText(t(2, 0), me, 0)).toBe('→ woodpile · here');
  expect(whereText(t(1, -2), me, 0)).toBe('woodpile · here');
  expect(whereText(t(2 * Math.sin(1.1), -2 * Math.cos(1.1)), me, 0)).toBe('↗ woodpile · here'); // 63° off: a use needs 60
  expect(whereText(t(0, 0.3), me, 0)).toBe('woodpile · here');
  // A place with a reach of its own is `here` only inside it, as the crow flies; whole metres from there out to 4 m.
  const wheel = (z: number) => ({ ...t(0, z), reach: 1.8 });
  expect(whereText(wheel(-1.8), me, 0, 3)).toBe('woodpile · here');
  expect(whereText(wheel(-1.9), me, 0)).toBe('↑ woodpile · 2 m');
  expect(whereText(wheel(-3.9), me, 0)).toBe('↑ woodpile · 4 m');
  expect(whereText(wheel(-20), me, 0)).toBe('↑ woodpile · 20 m');
});

test('the trail: the walk graph in the Yard; through the maze, the cells A* finds over the walls, joined to the Yard by the gate', () => {
  const pile = stationSpot('woodpile', DAY.day, 1, 0);
  const yard = guidePath(BOARD, pile, null)!;
  expect(yard[0]).toEqual(BOARD);
  expect(yard.at(-1)).toEqual(pile);
  expect(pathLength(yard)).toBeGreaterThanOrEqual(Math.hypot(pile.x - BOARD.x, pile.z - BOARD.z) - 1e-9);

  const open = new Uint8Array(EDGE_COUNT);
  const out = guidePath(MAZE, pile, open)!;
  expect(out[0]).toEqual(MAZE);
  expect(out.at(-1)).toEqual(pile);
  // Its maze points are the centres of cells along the way, every one a step from the last.
  const maze = out.slice(1).filter((p) => !isYard(worldToCell(p.x, p.z)));
  for (const p of maze) expect(cellCenter(worldToCell(p.x, p.z))).toEqual(p);
  expect(pathLength(out)).toBeGreaterThanOrEqual(Math.hypot(pile.x - MAZE.x, pile.z - MAZE.z) - 1e-9);
  expect(pathLength(out, 1)).toBeCloseTo(pathLength(out) - Math.hypot(out[1].x - MAZE.x, out[1].z - MAZE.z));

  // No walls known, or no way through them: no trail.
  expect(guidePath(MAZE, pile, null)).toBeNull();
  expect(guidePath(MAZE, pile, new Uint8Array(EDGE_COUNT).fill(1))).toBeNull();
  expect(guidePath({ x: 1e6, z: 0 }, pile, open)).toBeNull();
});

test('the trail to a station indoors goes in by its door, clear of every wall and thing (part 6b)', () => {
  for (const id of ['hearth', 'pantry', 'chopTable', 'healerDoor', 'workbench'] as const) {
    const at = stationSpot(id, DAY.day, 1, 0), way = guidePath(BOARD, at, null)!;
    expect(way.at(-1), id).toEqual(at);
    for (let i = 1; i < way.length; i++) expect(segmentClear(way[i - 1].x, way[i - 1].z, way[i].x, way[i].z), `${id} leg ${i}`).toBe(true);
  }
});

test("a mission's place can carry its own step: the card says it in place of the objective (Earn your place: who and what)", () => {
  const tamsin = { x: 4, z: 6, label: 'Tamsin', mission: 'place' as const, step: 'Work beside Tamsin: cook at the cookhouse (1 / 3 people)' };
  const g = guideFor(input({ story: story(null, tamsin), flags: doneThrough('arrival'), tp: { day: 1, phase: 'day', t: 400 } }));
  expect([g.source, g.title, g.steps, g.target]).toEqual([
    'mission', 'Earn your place', [{ text: tamsin.step, state: 'now' }], { x: 4, z: 6, label: 'Tamsin' },
  ]);
  // With no step of its own, the objective, as before.
  const plainTarget = guideFor(input({ story: story(null, { ...tamsin, step: undefined }), flags: doneThrough('arrival'), tp: { day: 1, phase: 'day', t: 400 } }));
  expect(plainTarget.steps[0].text).toBe(OBJECTIVES.place);
});

describe('free time says what there is to do now', () => {
  const done = doneThrough('end'); // no mission open
  const free = (over: Partial<NonNullable<DutyGuideView['free']>>, tp: TimePoint = DAY) =>
    guideFor(input({ tp, flags: done, duties: duties({ duty: null, free: { meal: null, hurt: null, untalked: 0, ...over } }) }));

  test('a meal on now comes first, with the serving table; someone hurt, the fire at dusk, talks left and supper soon follow', () => {
    const g = free({ meal: { in: 0, x: 1, z: 2 }, hurt: { name: 'Sol', x: 5, z: 6 }, untalked: 4 });
    expect([g.source, g.title]).toEqual(['free', 'Free time']);
    expect(g.steps).toEqual([
      { text: 'Eat at the cookhouse: E at the serving table', state: 'now' },
      { text: "Bandage Sol at the healer's", state: 'todo' },
      { text: "Talk to someone you haven't today (4 left)", state: 'todo' },
    ]);
    expect(g.target).toEqual({ x: 1, z: 2, label: 'serving table' });
    const later = free({ meal: { in: 90, x: 1, z: 2 }, hurt: { name: 'Sol', x: 5, z: 6 }, untalked: 1 });
    expect(later.steps.map((s) => s.text)).toEqual([
      "Bandage Sol at the healer's", "Talk to someone you haven't today (1 left)", 'Supper at the cookhouse in 2 min',
    ]);
    expect(later.target).toEqual({ x: 5, z: 6, label: "healer's worktable" });
    expect(free({ meal: { in: 400, x: 1, z: 2 } }).steps.map((s) => s.text)).toEqual(['Explore the base, or rest']); // too far off to wait for
    const dusk = free({ untalked: 2 }, { day: LATE, phase: 'dusk', t: 10 });
    expect(dusk.steps.map((s) => s.text)).toEqual(['Join the others at the campfire', "Talk to someone you haven't today (2 left)"]);
    expect(dusk.target).toEqual({ x: 12, z: 12, label: 'Campfire' }); // where it is, not only that there is one
    // Standing there you have joined them: the card asks for nothing you have done (blind round 5).
    const there = (untalked: number) => guideFor(input({ tp: { day: LATE, phase: 'dusk', t: 10 }, player: { x: 13, z: 14 }, flags: done, duties: duties({ duty: null, free: { meal: null, hurt: null, untalked } }) }));
    expect(there(2).steps).toEqual([{ text: 'Join the others at the campfire', state: 'done' }, { text: "Talk to someone you haven't today (2 left)", state: 'now' }]);
    expect(there(0).steps).toEqual([{ text: 'Join the others at the campfire', state: 'done' }, { text: 'Explore the base, or rest', state: 'now' }]);
    expect(there(2).target).toBeNull();
  });

  test('across the base the distance is the crow\'s, which never jumps; close to, or in the maze, the way\'s', () => {
    expect(whereAlong(48, 41, true)).toBe(41);
    expect(whereAlong(9, HERE - 1, true)).toBe(9); // round a wall from it: not `here`
    expect(whereAlong(48, 41, false)).toBe(48);
    expect(whereAlong(null, 41, false)).toBe(41);
  });

  test('by night, sleep; with no view, the plain line', () => {
    const night = free({ untalked: 3 }, { day: LATE, phase: 'night', t: 40 });
    expect([night.steps, night.target?.label]).toEqual([[{ text: 'Sleep on your bedroll in the shelter once the Husks have screamed', state: 'now' }], 'Your room']);
    expect(guideFor(input({ flags: done })).steps).toEqual([{ text: 'Talk to people, eat, or rest', state: 'now' }]);
  });
});

describe('BS-9: the card fits the hour, and stands down where the day no longer applies', () => {
  const none = doneThrough('end'); // no mission open
  const RUN = 'Run: zone E · landmarks 0/3';
  const runDay = duties({ duty: null, label: null, runDay: true });
  const dusk: TimePoint = { day: LATE, phase: 'dusk', t: 10 };
  const night: TimePoint = { day: LATE, phase: 'night', t: 40 };

  test("at dawn free time says the gates are opening, as the clock chip does: a chapter's first frame, when nobody can sleep", () => {
    const dawn = guideFor(input({ tp: { day: 8, phase: 'dawn', t: 0 }, flags: none }));
    expect([dawn.source, dawn.title, dawn.steps, dawn.target]).toEqual([
      'free', 'Free time', [{ text: 'The gates are opening: the day starts soon', state: 'now' }], null,
    ]);
    // With free time's own view too (the duties'), and to dawn's last second.
    const view = duties({ duty: null, free: { meal: null, hurt: null, untalked: 3 } });
    expect(guideFor(input({ tp: { day: 8, phase: 'dawn', t: CONFIG.DAWN - 0.1 }, flags: none, duties: view })).steps.map((s) => s.text)).toEqual([
      'The gates are opening: the day starts soon',
    ]);
    // The night keeps its own line.
    expect(guideFor(input({ tp: night, flags: none })).steps[0].text).toMatch(/^Sleep on your bedroll/);
  });

  test("the exit night, from its dusk: the walk is The exit's and the stand Twenty bullets', never the day's run, duty or task", () => {
    // The walk: the story holds the gates and the night, and points at the exit door for the mission (beats/exit).
    const door = { x: 0, z: -400, label: 'exit door', mission: 'final' as const };
    const walk = input({ tp: dusk, held: true, story: story(null, door), flags: doneThrough('council'), duties: runDay, runLine: RUN });
    expect(guideFor({ ...walk, tp: DAY, held: false }).source).toBe('run'); // by day, a run day's card is the run's
    const w = guideFor(walk);
    expect([w.source, w.mission, w.title, w.target?.label]).toEqual(['mission', 'final', 'The exit', 'exit door']);
    // The stand: the gun is up, the door is open and the mission done; no objective, no place.
    const stand = input({ tp: dusk, held: true, story: story(null), flags: doneThrough('final'), duties: runDay, runLine: RUN });
    const s = guideFor(stand);
    expect([s.source, s.mission, s.title, s.steps]).toEqual(['mission', 'end', 'Twenty bullets', [{ text: OBJECTIVES.end, state: 'now' }]]);
    expect(guideFor({ ...stand, tp: night }).mission).toBe('end'); // and once the held night has come
    // A duty day's dusk the same: not the board, not work to start, not a task left running.
    const start = { x: 1, z: 2, station: 'fellTree' as const, prompt: 'Fell the tree' };
    for (const d of [duties(), duties({ known: true, start }), duties({ known: true, task: task('wood.fell', 0) })]) {
      expect(guideFor({ ...stand, duties: d, runLine: null }).source).toBe('mission');
    }
  });

  test("the stolen gun's flight: its objective is the card; trapped, with none, the card offers no duty or run", () => {
    const door = { x: 0, z: -400, label: 'The exit door' };
    const flight = input({ held: true, story: story('Get to the exit door.', door), flags: doneThrough('box'), duties: runDay, runLine: RUN });
    expect([guideFor(flight).source, guideFor(flight).steps[0].text]).toEqual(['story', 'Get to the exit door.']);
    // Trapped: no objective. The mission in hand, or with none open no card at all.
    const trapped = { ...flight, story: story(null) };
    expect(guideFor(trapped).source).toBe('mission');
    for (const d of [runDay, duties(), duties({ known: true, task: task('wood.fell', 0) })]) {
      const g = guideFor({ ...trapped, flags: none, duties: d });
      expect([g.source, g.steps, g.target, g.mission]).toEqual(['none', [], null, null]);
    }
  });

  test('below the roots the night is held: no run, no duty, no sleep or fire; the mission in hand, or no card', () => {
    const below = { x: BURROW_ORIGIN.x, z: BURROW_ORIGIN.z };
    const oil: StoryHud = { objective: null, meter: { label: 'Oil', value: 0.8 }, items: null };
    const at = (tp: TimePoint, over: Partial<GuideInput> = {}) => guideFor(input({ tp, player: below, held: true, story: oil, flags: none, ...over }));
    expect(guideFor(input({ tp: night, player: below, story: oil, flags: none })).steps[0].text).toMatch(/^Sleep on your bedroll/); // were it not held
    for (const tp of [DAY, dusk, night, { day: LATE, phase: 'dawn', t: 3 } as TimePoint]) {
      expect(at(tp).source, tp.phase).toBe('none');
      expect(at(tp, { duties: runDay, runLine: RUN }).source, tp.phase).toBe('none');
      expect(at(tp, { duties: duties({ free: { meal: { in: 0, x: 1, z: 2 }, hurt: null, untalked: 2 } }) }).source, tp.phase).toBe('none');
    }
    expect(at(night)).toBe(at(dusk)); // one card for no card: nothing is made on a frame that shows none
    const open = at(night, { flags: doneThrough('arrival') });
    expect([open.source, open.title]).toEqual(['mission', 'Earn your place']);
  });
});


describe('a beta run (15b): the missions graph is gone, and the night is for staying up', () => {
  const night: TimePoint = { day: 3, phase: 'night', t: 40 };
  const day3: TimePoint = { day: 3, phase: 'day', t: 100 };
  const TODO = 'At night: leave the base, get seen by a Husk, run back.';
  const beta = (todo: string | null, over: Partial<GuideInput> = {}) => guideFor(input({ beta: { todo }, ...over }));

  test('the HUD names the room and keeps both tests visible as the bell nears', () => {
    const g = guideFor(input({ tp: { day: 1, phase: 'day', t: CONFIG.DAY - 15 }, beta: {
      todo: 'Meet everyone', checklist: { day: 1, lines: [
        { id: 'todo.1.a', text: 'Meet everyone', done: false, ticked: false, progress: '3 / 9' },
        { id: 'todo.1.b', text: 'Be home', done: false, ticked: false, progress: '0:15' },
      ] },
    } }));
    expect(g.steps.map((s) => s.count)).toEqual(['3 / 9', '0:15']);
    expect(g.steps[1].state).toBe('now');
    expect(g.target?.label).toBe('Your room');
  });

  test("day 1's hellos, once one is said, precede a board not yet read; before the first, and with them done, the board", () => {
    const card = (progress: string, done = false): GuideInput['beta'] => ({ todo: 'Say hello', checklist: { day: 1, lines: [
      { id: 'todo.1.a', text: 'Say hello', done, ticked: false, progress }, { id: 'todo.1.b', text: 'Be home', done: false, ticked: false, progress: '4:00' },
    ] } });
    const source = (b: GuideInput['beta']): string => guideFor(input({ tp: { day: 1, phase: 'day', t: 400 }, duties: duties(), beta: b })).source;
    expect([source(card('0 / 3')), source(card('1 / 3')), source(card('2 / 3')), source(card('3 / 3', true))]).toEqual(['duty', 'todo', 'todo', 'duty']);
  });

  test("day 2's gate, once shut and opened by hand, shows its count whether or not the board was read", () => {
    const card = (progress: string): GuideInput['beta'] => ({ todo: 'Gate', checklist: { day: 2, lines: [
      { id: 'todo.2.a', text: 'Gate', done: false, ticked: false, progress }, { id: 'todo.3.a', text: TODO, done: false, ticked: false },
    ] } });
    const g = (b: GuideInput['beta']) => guideFor(input({ tp: { day: 2, phase: 'day', t: 60 }, duties: duties(), beta: b }));
    expect(g(card('0 / 5')).source).toBe('duty');
    expect(g(card('1 / 5')).steps[0]).toEqual({ text: 'Gate', state: 'now', count: '1 / 5' });
  });

  test("with only an evening's test left, the day has something to do: the duty and where, else the bedroll; the test waits under it", () => {
    // Blind play, 2026-12-27: the card named a night's task at 08:40, and two of three players stood about until dark.
    const g = (over: Partial<GuideInput>, id = 'todo.3.a') => guideFor(input({ tp: { day: 2, phase: 'day', t: 200 }, beta: { todo: TODO, checklist: { day: 2, lines: [
      { id: 'todo.2.a', text: 'Gate', done: true, ticked: false }, { id, text: TODO, done: false, ticked: false },
    ] } } as GuideInput['beta'], ...over }));
    const duty = g({ duties: duties({ known: true, start: { ...BOARD, station: 'bed1', prompt: 'Dig' } }) });
    expect(duty).toMatchObject({ source: 'duty', lead: OR_PASS_TIME, target: { x: BOARD.x, z: BOARD.z } });
    expect(duty.steps).toEqual([{ text: 'Start work: Dig', state: 'now' }, { text: TODO, state: 'todo' }]);
    for (const id of ['todo.3.a', 'todo.2.b']) {
      const free = g({ duties: duties({ known: true, done: true }) }, id);
      expect(free.steps, id).toEqual([{ text: PASS_TIME, state: 'now' }, { text: TODO, state: 'todo' }]);
      expect(free.target?.label).toBe('Your room');
    }
    // From dusk on the test leads again, and a test the day itself can hold always does.
    expect(g({ duties: duties({ known: true, done: true }), tp: { day: 2, phase: 'dusk', t: 5 } }).source).toBe('todo');
    expect(g({ duties: duties({ known: true, done: true }) }, 'todo.4.a').source).toBe('todo');
  });

  test('after reading the board a test the day can hold precedes a duty that has not started', () => {
    const d = duties({ known: true, start: { ...BOARD, station: 'bed1', prompt: 'Dig' } });
    expect(beta(TODO, { tp: day3, duties: d }).source).toBe('todo');
    d.task = task('farm.till', 0);
    expect(beta(TODO, { tp: day3, duties: d }).source).toBe('task');
  });

  test("out on the chase's night the test must not advise waiting until dawn", () => {
    const g = beta(TODO, { tp: night, player: MAZE, beta: { todo: TODO, checklist: { day: 2, lines: [{ id: 'todo.3.a', text: TODO, done: false, ticked: false }] } } });
    expect(g.source).toBe('todo');
    expect(g.steps[0].text).not.toContain('until dawn');
    expect(beta(null, { tp: night, player: MAZE }).source).toBe('home');
  });

  test("the night's card is today's first TODO not done, under the board's head; never sleep", () => {
    const g = beta(TODO, { tp: night });
    expect([g.source, g.label, g.title, g.steps, g.target, g.mission]).toEqual(['todo', 'Today', 'TODO · day 3', [{ text: TODO, state: 'now' }], null, null]);
    // Every TODO done: no card at all, never the old bedroll line.
    const done = beta(null, { tp: night });
    expect([done.source, done.steps]).toEqual(['none', []]);
    for (const tp of [night, day3, { day: 3, phase: 'dusk', t: 10 } as TimePoint]) {
      expect(JSON.stringify(beta(TODO, { tp }))).not.toMatch(/bedroll|Sleep/);
      expect(JSON.stringify(beta(null, { tp }))).not.toMatch(/bedroll|Sleep/);
    }
  });

  test('by day the TODO leads free time; the board until it is read, and the duty, still come first', () => {
    expect([beta(TODO, { tp: day3 }).source, beta(TODO, { tp: day3 }).steps[0].text]).toEqual(['todo', TODO]);
    expect(beta(TODO, { tp: day3, duties: duties() }).steps[0].text).toBe('Read the duty board');
    expect(beta(null, { tp: day3 }).source).toBe('free'); // nothing left on the card: free time, as before
  });

  test('no old mission is the card, its title or its fallback: every mission open, none shows', () => {
    const open = doneThrough('arrival'); // "Earn your place" open in the old story
    expect(guideFor(input({ flags: open })).source).toBe('mission'); // the old story's run
    const g = beta(null, { flags: open });
    expect([g.source, g.mission]).toEqual(['free', null]);
    expect(beta(null, { flags: open, held: true }).source).toBe('none');
    // The story's objective keeps the card, with no old mission's title beside it.
    const s = beta(null, { flags: open, story: story('Find the lift.') });
    expect([s.source, s.title, s.mission, s.steps[0].text]).toEqual(['story', '', null, 'Find the lift.']);
  });
});

test('from any spot in a house, behind a table or in a corner, the footprints go out by the door, never through a wall', () => {
  // The third blind play-through: at the kitchen's back wall the prints led straight into it, to the store outside.
  const walls = WALKIN_HOUSES.flatMap((p) => houseWalls(p, false)), store = stationSpot('store', 2, 7, 0);
  let spots = 0;
  for (const h of WALKIN_HOUSES) {
    const f = footprint(h);
    for (let x = f.minX + 0.6; x < f.maxX - 0.5; x += 0.7) {
      for (let z = f.minZ + 0.6; z < f.maxZ - 0.5; z += 0.7) {
        if (roomAt(x, z) < 0 || walls.some((w) => x > w.minX && x < w.maxX && z > w.minZ && z < w.maxZ)) continue;
        spots++;
        const path = guidePath({ x, z }, store, null)!;
        for (let i = 1; i < path.length; i++) {
          const a = path[i - 1], b = path[i];
          expect(walls.filter((w) => segmentEntry(a.x, a.z, b.x, b.z, w, 0) !== Infinity), `${h.id} ${x},${z}`).toEqual([]);
        }
        expect(path.at(-1)).toEqual({ x: store.x, z: store.z });
      }
    }
  }
  expect(spots).toBeGreaterThan(500);
});

describe('a chore in hand hides nothing the day asks', () => {
  const line = (id: string, text: string, over: object = {}) => ({ id, text, done: false, expired: false, ...over });
  const cooking = duties({ task: task('cook.meal', 1), known: true });
  const card = (tp: TimePoint, ...lines: object[]) => guideFor(input({ tp, duties: cooking, beta: { todo: 'x', checklist: { lines } } as unknown as GuideInput['beta'] }));

  test("the night's test stays under the chore, with how to pass the time", () => {
    const g = card({ day: 2, phase: 'day', t: 100 }, line('todo.2.a', 'The gate', { done: true }), line('todo.3.a', 'Tonight'));
    expect([g.source, g.lead, g.steps.at(-1)]).toEqual(['task', OR_PASS_TIME, { text: 'Tonight', state: 'todo' }]);
  });

  test("day 1's last minute before the bell: the room comes before the chore, until the player is in it", () => {
    const soon: TimePoint = { day: 1, phase: 'day', t: CONFIG.DAY - 50 };
    const room = line('todo.1.b', 'Room', { hint: 'Be in your room', progress: '0:50' });
    expect(card({ ...soon, t: CONFIG.DAY - 200 }, room).source).toBe('task');
    expect(card(soon, room)).toMatchObject({ source: 'todo', label: 'Now', target: { label: 'Your room' } });
    expect(card(soon, { ...room, done: true }).source).toBe('task');
  });
});

test('a load just outside the wall is not `here` from inside the room, only from its own side', () => {
  const store = { ...stationSpot('store', 2, 7, 0), label: 'store', reach: CONFIG.DUTIES.reach };
  const inside = { x: store.x - 1.7, z: store.z }, outside = { x: store.x + 1.5, z: store.z };
  expect(roomAt(inside.x, inside.z)).toBeGreaterThanOrEqual(0);
  expect(whereText(store, inside, Math.PI / 2, 52)).toBe('↑ store · 50 m');
  expect(whereText(store, outside, -Math.PI / 2, 1.5)).toBe('store · here');
});

test('the arrow follows the footprints: the spot ahead goes round the bend, and never back to a corner already passed', () => {
  const path = [{ x: 0, z: 0 }, { x: 4, z: 0 }, { x: 4, z: 10 }], out = { x: 0, z: 0 };
  expect(pointAhead(path, { x: 0, z: 0 }, 3, out)).toEqual({ x: 3, z: 0 });
  expect(pointAhead(path, { x: 0, z: 0 }, 6, out)).toEqual({ x: 4, z: 2 });
  expect(pointAhead(path, { x: 5, z: 3 }, 6, out)).toEqual({ x: 4, z: 9 }); // past the corner, a little off the line
  expect(pointAhead(path, { x: 4, z: 8 }, 6, out)).toEqual({ x: 4, z: 10 });
  expect(out).toEqual({ x: 4, z: 10 });
  // North of the player the target, east of them the way: the arrow is the way's.
  const target = { x: 0, z: -20, label: 'gate' }, player = { x: 0, z: 0 };
  expect(whereText(target, player, 0, 30, { x: 6, z: 0 })).toBe(whereText({ ...target, x: 6, z: 0 }, player, 0, 30));
});

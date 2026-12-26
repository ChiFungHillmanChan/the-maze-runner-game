import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { BASE_SOLIDS, SPAWN } from '../../src/core/baseLayout';
import { worldToCell } from '../../src/core/grid';
import { buildLayout } from '../../src/core/layout';
import { isYard } from '../../src/core/sectors';
import { edgeBox } from '../../src/core/wallBoxes';
import { CAST, type NpcId } from '../../src/people/cast';
import { placeSpot } from '../../src/people/places';
import type { NpcPose } from '../../src/people/routine';
import { hasFlag, livePeople, newPeople, setFlag, type PeopleState } from '../../src/people/state';
import { becomeRunner, newRunner } from '../../src/people/runner';
import type { StoryCtx, StoryCue, StoryInput } from '../../src/story/beat';
import { runBeats } from '../../src/story/beats';
import { TOUR_AGAIN_LINE, TOUR_AGAIN_REACH, TOUR_DONE, WATCHERS, makeOpeningBeats } from '../../src/story/beats/opening';
import { F, mission } from '../../src/story/ids';
import { missionStatus } from '../../src/story/missions';
import { checkScene, sceneEnd, sceneFrame, type AnchorCtx, type SceneProbe } from '../../src/story/scene';
import { OPENING_SCENES } from '../../src/story/scenes/opening';
import { migrateStory, newStory } from '../../src/story/state';
import { TOUR_STOPS } from '../../src/story/tour';

const { ESCORT } = CONFIG;

// The opening's beats read the day, the people block, the player and Rook's pose, so that is all the context holds.
const pose = (id: NpcId, x: number, z: number): NpcPose => ({ id, x, z, yaw: 0, gait: 'still', speed: 0, activity: 'idle', place: 'cage', onStage: true });
interface Rig {
  day: number;
  phase: 'day' | 'dusk' | 'night' | 'dawn';
  people: PeopleState;
  player: { x: number; z: number };
  rook: { x: number; z: number } | null;
  runner?: ReturnType<typeof newRunner>;
}
const rig = (over: Partial<Rig> = {}): Rig => ({ day: 1, phase: 'day', people: livePeople(newPeople()), player: { ...SPAWN }, rook: null, ...over });
const ctxOf = (r: Rig, dt = 1): StoryCtx =>
  ({
    tp: { day: r.day, phase: r.phase, t: 0 }, dt, people: r.people, story: newStory(),
    player: { ...r.player, yaw: 0, cell: 0, crouched: false, sprinting: false, hidden: false, inBase: true },
    poses: r.rook ? [pose('rook', r.rook.x, r.rook.z)] : [], talking: null, runner: r.runner ?? newRunner(),
  }) as unknown as StoryCtx;
const step = (beats: ReturnType<typeof makeOpeningBeats>, r: Rig, inputs: StoryInput[] = [], dt = 1) => runBeats(beats, ctxOf(r, dt), inputs);
const kinds = (cues: readonly StoryCue[]) => cues.map((c) => (c.kind === 'scene' ? `scene:${c.id}` : c.kind === 'talk' ? `talk:${c.npc}` : c.kind));
const sceneDone = (skipped = false): StoryInput => ({ kind: 'sceneDone', id: 'found', skipped });

test("a New Game plays Found, then opens Rook's talk; the dusk count he tells of marks the arrival done", () => {
  const beats = makeOpeningBeats();
  const r = rig();
  const first = step(beats, r).cues;
  expect(first).toEqual([{ kind: 'scene', id: 'found', site: { crowd: WATCHERS } }]);
  expect(kinds(step(beats, r).cues)).toEqual([]); // asked once, not every frame
  expect(hasFlag(r.people, mission('trailer'))).toBe(false);
  expect(kinds(step(beats, r, [sceneDone()]).cues)).toEqual(['talk:rook']);
  expect(hasFlag(r.people, mission('trailer'))).toBe(true);
  // The arrival is done once Rook has told of the dusk count (the flag keeps its old name), and not before.
  expect(hasFlag(r.people, mission('arrival'))).toBe(false);
  setFlag(r.people, F.rules, 1);
  step(beats, r);
  expect(hasFlag(r.people, mission('arrival'))).toBe(true);
  expect(missionStatus('place', r.people.story.flags, 1)).toBe('open');
});

test("Found's crowd is the watchers: everyone in the base on day 1, not in its cast, and no newcomer", () => {
  expect(WATCHERS.length).toBeGreaterThanOrEqual(8);
  expect(new Set(WATCHERS).size).toBe(WATCHERS.length);
  for (const id of ['rook', 'kit', 'mara', 'cass', 'tove', 'arlo'] as const) expect(WATCHERS, id).not.toContain(id);
  for (const d of CAST) if (d.arrivesOn !== undefined) expect(WATCHERS, d.id).not.toContain(d.id);
  for (const c of found.cast) expect(WATCHERS, `${c.who} is in the cast and the crowd`).not.toContain(c.who);
  // Everyone else who is there on day 1 watches.
  const cast = found.cast.map((c) => c.who);
  expect([...WATCHERS].sort()).toEqual(CAST.filter((d) => d.arrivesOn === undefined && !cast.includes(d.id)).map((d) => d.id).sort());
});

test('skipping Found gives the same state as watching it', () => {
  const run = (skip: boolean) => {
    const beats = makeOpeningBeats();
    const r = rig();
    const cues = [step(beats, r).cues, step(beats, r, [sceneDone(skip)]).cues];
    return { flags: { ...r.people.story.flags }, cues: cues.map(kinds) };
  };
  const watched = run(false);
  expect(watched).toEqual({ flags: { [mission('trailer')]: 1 }, cues: [['scene:found'], ['talk:rook']] });
  expect(run(true)).toEqual(watched);
});

test('a save past cycle 0 plays no opening', () => {
  const people = newPeople();
  migrateStory(people, 3, false, newRunner());
  const r = rig({ day: 4, people: livePeople(people) });
  const beats = makeOpeningBeats();
  expect(step(beats, r).cues).toEqual([]);
  expect(step(beats, r, [{ kind: 'dawn', cycle: 3 }]).cues).toEqual([]);
  // Nor does a later day with no marks at all: only day 1 opens the story.
  expect(step(makeOpeningBeats(), rig({ day: 2 })).cues).toEqual([]);
  // A day-1 save taken after Found does not replay it either.
  const watched = rig();
  setFlag(watched.people, mission('trailer'), 1);
  setFlag(watched.people, mission('arrival'), 1);
  expect(step(makeOpeningBeats(), watched).cues).toEqual([]);
});

test('the opening says the run opens on Found (opensOnScene) exactly where its first step cues it, from the save alone: never on a later day or past Found, and only one beat says it (R15)', () => {
  const past = rig();
  setFlag(past.people, mission('trailer'), 1);
  const later = livePeople(newPeople());
  migrateStory(later, 3, false, newRunner());
  for (const [name, r, opens] of [['new game', rig(), true], ['day 2', rig({ day: 2 }), false], ['past it', past, false], ['cycle 3', rig({ day: 4, people: later }), false]] as const) {
    const beats = makeOpeningBeats(), says = beats.filter((b) => b.opensOnScene?.(r.people, r.day) === true).map((b) => b.id);
    expect(says, name).toEqual(opens ? ['opening'] : []);
    expect(kinds(step(beats, r).cues).includes('scene:found'), name).toBe(opens);
  }
});

// --- The scene -------------------------------------------------------------------------------------------------------

const found = OPENING_SCENES.found!;
const anchorsOf = (site: AnchorCtx['site'] = {}): AnchorCtx => ({
  player: { ...SPAWN }, npc: () => ({ ...SPAWN }), place: (p, slot) => placeSpot(p, slot), site,
});
const inside = (b: { minX: number; maxX: number; minZ: number; maxZ: number }, x: number, z: number) => x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ;
/** A seed's walls as boxes: its fixed ones, or with `all` every wall the maze starts with, the shifting ones up too. */
const wallBoxes = (seed: number, all = false) => {
  const layout = buildLayout(seed);
  return Array.from(all ? layout.base.walls : layout.fixed).flatMap((w, e) => (w ? [edgeBox(e)] : []));
};
const probeFor = (seed: number, site: AnchorCtx['site']): SceneProbe => {
  const walls = wallBoxes(seed);
  return { anchors: anchorsOf(site), blocked: (x, z) => BASE_SOLIDS.some((b) => inside(b, x, z)) || walls.some((b) => inside(b, x, z)) };
};
const A = anchorsOf({ crowd: [...WATCHERS] });
/** When Found cuts from the corridor to the yard: its one cut key. */
const CUT = found.camera.find((k) => k.cut)!.t;

test('Found has no third track: third person films it as written, from its own camera with no body, and opens on black (R29, R15)', () => {
  expect(found.third).toBeUndefined();
  for (const t of [0, 5, CUT, found.length]) expect([sceneFrame(found, t, A).you, sceneFrame(found, t, A).third], `t ${t}`).toEqual([null, null]);
  expect(sceneFrame(found, 0, A).fade).toBe(1);
});

test("Found's lines, in order: you wake, Cass and Mara find you, the watchers, and Rook", () => {
  expect(found.lines.map((l) => [l.who, l.text])).toEqual([
    ['you', 'Stone. Roots in the stone.'],
    ['you', 'Where is this? How did I get here?'],
    ['cass', 'Mara! Here, by the wall!'],
    ['mara', 'Another one. Can you stand? Slowly.'],
    ['mara', "Don't look back at it. The gate's just there."],
    ['you', 'So many of them. All watching.'],
    ['kit', 'Found in the maze, like the rest of us.'],
    ['rook', "Easy. You're all right. I'm Rook."],
  ]);
  expect(found.cast.map((c) => c.who)).toEqual(['cass', 'mara', 'rook', 'kit']);
});

test('Found is letterboxed, at most 26 s, and has no shaft, cage, chains, hatch or lift', () => {
  expect(found.letterbox).toBe(true);
  expect(found.length).toBeLessThanOrEqual(26);
  expect(found.cues.filter((c) => c.kind === 'prop' && (c.id === 'shaft' || c.id === 'cage'))).toEqual([]);
  expect(found.cues.filter((c) => c.kind === 'sound' && ['chains', 'hatch', 'cageLift'].includes(c.id))).toEqual([]);
});

test('Found passes checkScene for the anchors of seeds 1..5', () => {
  expect(checkScene(found, [1, 2, 3, 4, 5].map((seed) => probeFor(seed, { crowd: [...WATCHERS] })))).toEqual([]);
});

test('Found hands the player back at SPAWN, facing the watchers', () => {
  const end = sceneEnd(found, A);
  expect(Math.hypot(end.x - SPAWN.x, end.z - SPAWN.z)).toBeLessThan(0.5);
  // The watchers stand west of SPAWN: forward is (sin yaw, -cos yaw).
  expect(Math.sin(end.yaw)).toBeLessThan(-0.9);
  const crowd = sceneFrame(found, found.length, A).actors.filter((a) => WATCHERS.includes(a.who));
  expect(crowd.length).toBe(WATCHERS.length);
  for (const a of crowd) expect(a.x, a.who).toBeLessThan(end.x - 10);
});

test("the corridor: you wake in the maze cell outside the south gate, low, and the eye is never in a wall, whatever the seed's walls", () => {
  const gate = placeSpot('outS', 0), cell = worldToCell(gate.x, gate.z);
  expect(isYard(cell)).toBe(false);
  const start = sceneFrame(found, 0, A).cam;
  expect(worldToCell(start.x, start.z)).toBe(cell);
  expect(start.y).toBeLessThan(0.5);
  // Starts black, and the eyes open.
  expect(sceneFrame(found, 0, A).fade).toBe(1);
  expect(sceneFrame(found, 3, A).fade).toBe(0);
  for (let seed = 1; seed <= 20; seed++) {
    const walls = wallBoxes(seed, true);
    for (let t = 0; t < CUT; t += 0.1) {
      const cam = sceneFrame(found, t, A).cam;
      expect(walls.some((b) => inside(b, cam.x, cam.z)), `seed ${seed} at ${t.toFixed(1)} s`).toBe(false);
      expect(worldToCell(cam.x, cam.z) === cell || isYard(worldToCell(cam.x, cam.z)), `seed ${seed} at ${t.toFixed(1)} s`).toBe(true);
    }
  }
  // Cass and Mara stand by you in the corridor, then by your side in the yard, the move hidden under the black.
  for (const who of ['cass', 'mara'] as const) {
    const at = (t: number) => sceneFrame(found, t, A).actors.find((a) => a.who === who)!;
    expect(worldToCell(at(CUT - 2).x, at(CUT - 2).z), who).toBe(cell);
    expect(Math.hypot(at(CUT).x - SPAWN.x, at(CUT).z - SPAWN.z), who).toBeLessThan(2.5);
  }
  const moved = found.marks.filter((m) => m.speed !== undefined && m.speed > 10);
  expect(moved.map((m) => m.who).sort()).toEqual(['cass', 'mara']);
  for (const m of moved) expect(sceneFrame(found, m.t, A).fade, m.who).toBe(1);
});

test('Rook walks over from the watchers and is there, talking, when he speaks', () => {
  const rook = (t: number) => sceneFrame(found, t, A).actors.find((a) => a.who === 'rook')!;
  const from = rook(0), to = rook(found.length), end = sceneEnd(found, A);
  expect(Math.hypot(from.x - end.x, from.z - end.z)).toBeGreaterThan(10);
  expect(Math.hypot(to.x - end.x, to.z - end.z)).toBeLessThan(3);
  expect(Math.hypot(to.x - end.x, to.z - end.z)).toBeGreaterThan(1);
  const speaks = found.lines.find((l) => l.who === 'rook')!.t;
  expect(rook(speaks)).toMatchObject({ x: to.x, z: to.z, motion: 'talk' });
  expect(rook(found.lines.find((l) => l.who === 'kit')!.t).motion).toBe('walk');
});

test("the tour calls the healer's house by the healer who works in it", () => {
  const stop = TOUR_STOPS.find((s) => s.place === 'healer')!, there = CAST.filter((d) => d.work === 'healer').map((d) => d.name);
  expect(there).toHaveLength(1);
  expect(stop.line).toMatch(new RegExp(`^${there[0]}'s house\\.`));
});

test("the tour's Chart House line names the wayfinders", () => {
  expect(TOUR_STOPS[3].line).toBe('The Chart House. Pell keeps the maps there, and the wayfinders bring them back.');
});

// --- The tour --------------------------------------------------------------------------------------------------------

const stopSpot = (i: number) => placeSpot(TOUR_STOPS[i].place, TOUR_STOPS[i].slot);
const toursOn = (): Rig => {
  const r = rig();
  setFlag(r.people, F.rules, 1);
  setFlag(r.people, F.tour, 1);
  return r;
};

test('the tour has the five stops of C33, in order, each with one short line', () => {
  expect(TOUR_STOPS.map((s) => s.place)).toEqual(['cookhouse', 'fields', 'healer', 'chartHouse', 'campfire']);
  for (const s of TOUR_STOPS) {
    expect(Number.isInteger(s.slot)).toBe(true);
    expect(() => placeSpot(s.place, s.slot)).not.toThrow();
    expect(s.line.length).toBeGreaterThan(10);
    expect(s.line.length).toBeLessThan(120);
  }
  // Nothing in the tour names the whisperers before Kit's tip, or the maze's secrets.
  const all = TOUR_STOPS.map((s) => s.line).join(' ');
  for (const who of ['dace', 'lio', 'wren']) expect(all.toLowerCase()).not.toContain(who);
});

test('the tour visits its stops in order and ends when you walk off', () => {
  const beats = makeOpeningBeats();
  const r = toursOn();
  const guide = (out: ReturnType<typeof step>) => out.stage.find((s) => s.id === 'rook');

  // Before the tour flag nothing is staged.
  const early = rig();
  setFlag(early.people, F.rules, 1);
  expect(guide(step(makeOpeningBeats(), early))).toBeUndefined();

  for (let i = 0; i < TOUR_STOPS.length; i++) {
    // Rook is guiding toward stop i: his route ends at it, and no line plays while you are away from it.
    r.player = { x: stopSpot(i).x + ESCORT.tourReach + 3, z: stopSpot(i).z };
    r.rook = { x: stopSpot(i).x + ESCORT.tourReach + 1, z: stopSpot(i).z };
    const going = step(beats, r);
    const call = guide(going);
    expect(call?.role.kind, `stop ${i}`).toBe('guide');
    if (call?.role.kind === 'guide') {
      const last = call.role.route[call.role.route.length - 1];
      expect(Math.hypot(last.x - stopSpot(i).x, last.z - stopSpot(i).z)).toBeLessThan(0.01);
    }
    expect(going.cues.filter((c) => c.kind === 'say')).toEqual([]);
    // You arrive, and so does he: his line plays, once.
    r.player = { x: stopSpot(i).x + ESCORT.tourReach - 0.5, z: stopSpot(i).z };
    r.rook = { ...stopSpot(i) };
    const at = step(beats, r);
    expect(at.cues.filter((c) => c.kind === 'say')).toEqual([{ kind: 'say', who: 'rook', text: TOUR_STOPS[i].line }]);
    expect(step(beats, r).cues.filter((c) => c.kind === 'say' && c.text === TOUR_STOPS[i].line)).toEqual([]);
  }
  // At the last stop the tour is over: Rook is let go.
  expect(guide(step(beats, r))).toBeUndefined();

  // Walking off: tourLeave m from Rook for 5 s ends it, and a short return in between does not.
  const b2 = makeOpeningBeats();
  const w = toursOn();
  w.rook = { ...placeSpot('cage', 0) };
  w.player = { x: w.rook.x + ESCORT.tourLeave + 2, z: w.rook.z };
  for (let s = 0; s < 4; s++) expect(guide(step(b2, w)), `second ${s}`).toBeDefined();
  w.player = { x: w.rook.x + 3, z: w.rook.z };
  step(b2, w); // back within reach: the count starts again
  w.player = { x: w.rook.x + ESCORT.tourLeave + 2, z: w.rook.z };
  for (let s = 0; s < 4; s++) expect(guide(step(b2, w)), `again ${s}`).toBeDefined();
  const gone = step(b2, w);
  expect(guide(gone)).toBeUndefined();
  expect(gone.cues.filter((c) => c.kind === 'say')).toHaveLength(1);
  expect(guide(step(b2, w))).toBeUndefined();
});

test('the tour needs Rook with you at a stop, and one flagged on an earlier day never restarts', () => {
  const beats = makeOpeningBeats();
  const r = toursOn();
  // You run ahead to the first stop while Rook is still far behind: no line, and he is still guiding.
  r.player = { ...stopSpot(0) };
  r.rook = { x: stopSpot(0).x + ESCORT.tourReach * 4, z: stopSpot(0).z };
  const early = step(beats, r);
  expect(early.cues.filter((c) => c.kind === 'say')).toEqual([]);
  expect(early.stage.find((s) => s.id === 'rook')).toBeDefined();
  // A tour begun on day 1 (a dawn save reloaded on day 2) is not begun again.
  const later = rig({ day: 2, people: r.people, rook: r.rook, player: r.player });
  expect(step(makeOpeningBeats(), later).stage).toEqual([]);
});

test('the tour ends at dusk and lets Rook go; a dusk save with the tour unfinished does not restart it', () => {
  const guide = (out: ReturnType<typeof step>) => out.stage.find((x) => x.id === 'rook');
  const beats = makeOpeningBeats();
  const r = toursOn();
  r.rook = { ...stopSpot(0) };
  r.player = { x: r.rook.x + 2, z: r.rook.z };
  // Daytime, mid-tour, you with him: he guides.
  expect(guide(step(beats, r))).toBeDefined();
  // Dusk comes with you still at his side: the tour is over, he is released, and it says nothing.
  r.phase = 'dusk';
  const dusk = step(beats, r);
  expect(guide(dusk)).toBeUndefined();
  expect(dusk.stage).toEqual([]);
  // Through the night and the next dawn, however close you stand, he stays released.
  for (const phase of ['night', 'dawn'] as const) {
    r.phase = phase;
    expect(guide(step(beats, r)), phase).toBeUndefined();
  }
  // The stop's line does not play at night either, though you stand at it.
  r.rook = { ...stopSpot(1) };
  r.player = { ...stopSpot(1) };
  expect(step(beats, r).cues.filter((c) => c.kind === 'say')).toEqual([]);

  // A dusk save restored with the tour flag set and nothing finished (fresh beats): still no tour.
  for (const phase of ['dusk', 'night'] as const) {
    const restored = toursOn();
    restored.phase = phase;
    restored.rook = { ...stopSpot(0) };
    restored.player = { ...stopSpot(0) };
    const out = step(makeOpeningBeats(), restored);
    expect(guide(out), phase).toBeUndefined();
    expect(out.cues.filter((c) => c.kind === 'say'), phase).toEqual([]);
  }
});

test('an unfinished tour is not lost: on a later day, by day, Rook offers it again once as you come up to him, and it runs afresh', () => {
  const guide = (out: ReturnType<typeof step>) => out.stage.find((x) => x.id === 'rook');
  const says = (out: ReturnType<typeof step>) => out.cues.flatMap((c) => (c.kind === 'say' ? [c.text] : []));
  const r = toursOn(); // begun on day 1, cut off by the dusk before its last stop
  r.day = 2;
  r.rook = { ...placeSpot('cage', 0) };
  r.player = { x: r.rook.x + TOUR_AGAIN_REACH + 1, z: r.rook.z };
  const beats = makeOpeningBeats();
  expect([guide(step(beats, r)), says(step(beats, r))]).toEqual([undefined, []]); // too far off: nothing
  r.player = { x: r.rook.x + TOUR_AGAIN_REACH - 1, z: r.rook.z };
  const offered = step(beats, r);
  expect(says(offered)).toEqual([TOUR_AGAIN_LINE]);
  expect(r.people.story.flags[F.tour]).toBe(2);
  expect(guide(step(beats, r))?.role.kind).toBe('guide'); // he leads again, toward the first stop
  // Walk away: it ends for today, and is not offered again today.
  r.player = { x: r.rook.x + ESCORT.tourLeave + 2, z: r.rook.z };
  for (let s = 0; s < 6; s++) step(beats, r);
  r.player = { x: r.rook.x + 1, z: r.rook.z };
  expect([guide(step(beats, r)), says(step(beats, r))]).toEqual([undefined, []]);
  // The next day, once more; at dusk, never.
  r.day = 3;
  r.phase = 'dusk';
  expect(says(step(beats, r))).toEqual([]);
  r.phase = 'day';
  expect(says(step(beats, r))).toEqual([TOUR_AGAIN_LINE]);
  // A tour that reached its last stop is done for good, and a runner is past it.
  const finished = toursOn();
  setFlag(finished.people, TOUR_DONE, 1);
  Object.assign(finished, { day: 2, rook: { ...placeSpot('cage', 0) }, player: { ...placeSpot('cage', 0) } });
  expect(says(step(makeOpeningBeats(), finished))).toEqual([]);
  const runner = newRunner();
  becomeRunner(runner, 2, 25);
  const past = toursOn();
  Object.assign(past, { day: 3, rook: { ...placeSpot('cage', 0) }, player: { ...placeSpot('cage', 0) }, runner });
  expect(says(step(makeOpeningBeats(), past))).toEqual([]);
});

test('the tour marks itself done at its last stop', () => {
  const beats = makeOpeningBeats();
  const r = toursOn();
  for (let i = 0; i < TOUR_STOPS.length; i++) {
    expect(hasFlag(r.people, TOUR_DONE), `before stop ${i}`).toBe(false);
    r.rook = { ...stopSpot(i) };
    r.player = { ...stopSpot(i) };
    step(beats, r);
  }
  expect(hasFlag(r.people, TOUR_DONE)).toBe(true);
});

test("the guide's place while the arrival is open is Rook where he stands, in the beat's own target, rewritten each step (guide review M6)", () => {
  const beats = makeOpeningBeats();
  const r = rig({ rook: { x: SPAWN.x + 4, z: SPAWN.z } });
  setFlag(r.people, mission('trailer'), 1);
  expect(missionStatus('arrival', r.people.story.flags, 1)).toBe('open');
  const first = step(beats, r).hud.target!;
  expect(first).toEqual({ x: SPAWN.x + 4, z: SPAWN.z, label: 'Rook', mission: 'arrival' });
  r.rook = { x: SPAWN.x + 6, z: SPAWN.z + 1 };
  const next = step(beats, r).hud.target!;
  expect(next).toBe(first); // no new target a step
  expect(next).toEqual({ x: SPAWN.x + 6, z: SPAWN.z + 1, label: 'Rook', mission: 'arrival' });
});

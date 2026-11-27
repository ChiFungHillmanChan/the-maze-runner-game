import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { BASE_PROPS, BASE_SOLIDS, SPAWN } from '../../src/core/baseLayout';
import { buildLayout } from '../../src/core/layout';
import { edgeBox } from '../../src/core/wallBoxes';
import { CAST, type NpcId } from '../../src/people/cast';
import { placeSpot } from '../../src/people/places';
import type { NpcPose } from '../../src/people/routine';
import { hasFlag, livePeople, newPeople, setFlag, type PeopleState } from '../../src/people/state';
import { newRunner } from '../../src/people/runner';
import type { StoryCtx, StoryCue, StoryInput } from '../../src/story/beat';
import { runBeats } from '../../src/story/beats';
import { makeOpeningBeats } from '../../src/story/beats/opening';
import { F, mission } from '../../src/story/ids';
import { missionStatus } from '../../src/story/missions';
import { checkScene, sceneEnd, sceneFrame, type AnchorCtx, type SceneProbe } from '../../src/story/scene';
import { OPENING_SCENES } from '../../src/story/scenes/opening';
import { migrateStory, newStory } from '../../src/story/state';
import { TOUR_STOPS } from '../../src/story/tour';

const { ESCORT } = CONFIG;
const HATCH = BASE_PROPS.find((p) => p.id === 'cage')!;

// The opening's beats read the day, the people block, the player and Rook's pose, so that is all the context holds.
const pose = (id: NpcId, x: number, z: number): NpcPose => ({ id, x, z, yaw: 0, gait: 'still', activity: 'idle', place: 'cage', onStage: true });
interface Rig {
  day: number;
  people: PeopleState;
  player: { x: number; z: number };
  rook: { x: number; z: number } | null;
}
const rig = (over: Partial<Rig> = {}): Rig => ({ day: 1, people: livePeople(newPeople()), player: { ...SPAWN }, rook: null, ...over });
const ctxOf = (r: Rig, dt = 1): StoryCtx =>
  ({
    tp: { day: r.day, phase: 'day', t: 0 }, dt, people: r.people, story: newStory(),
    player: { ...r.player, yaw: 0, cell: 0, crouched: false, sprinting: false, hidden: false, inBase: true },
    poses: r.rook ? [pose('rook', r.rook.x, r.rook.z)] : [], talking: null,
  }) as unknown as StoryCtx;
const step = (beats: ReturnType<typeof makeOpeningBeats>, r: Rig, inputs: StoryInput[] = [], dt = 1) => runBeats(beats, ctxOf(r, dt), inputs);
const kinds = (cues: readonly StoryCue[]) => cues.map((c) => (c.kind === 'scene' ? `scene:${c.id}` : c.kind === 'talk' ? `talk:${c.npc}` : c.kind));
const sceneDone = (id: 'trailer' | 'arrival', skipped = false): StoryInput => ({ kind: 'sceneDone', id, skipped });

test('a New Game plays the trailer, then arrival, then opens Rook\'s talk', () => {
  const beats = makeOpeningBeats();
  const r = rig();
  expect(kinds(step(beats, r).cues)).toEqual(['scene:trailer']);
  expect(kinds(step(beats, r).cues)).toEqual([]); // asked once, not every frame
  expect(hasFlag(r.people, mission('trailer'))).toBe(false);
  expect(kinds(step(beats, r, [sceneDone('trailer')]).cues)).toEqual(['scene:arrival']);
  expect(hasFlag(r.people, mission('trailer'))).toBe(true);
  expect(kinds(step(beats, r, [sceneDone('arrival')]).cues)).toEqual(['talk:rook']);
  // The arrival is done once Rook has given the rules, and not before.
  expect(hasFlag(r.people, mission('arrival'))).toBe(false);
  setFlag(r.people, F.rules, 1);
  step(beats, r);
  expect(hasFlag(r.people, mission('arrival'))).toBe(true);
  expect(missionStatus('place', r.people.story.flags, 1)).toBe('open');
});

test('the arrival names the people who watch: everyone who is in the base on day 1, and not Rook or the arrivals to come', () => {
  const r = rig();
  const arrival = step(makeOpeningBeats(), r, [sceneDone('trailer')]).cues[0];
  if (arrival.kind !== 'scene' || !arrival.site?.crowd) throw new Error('the arrival cue names no crowd');
  const crowd = arrival.site.crowd;
  expect(crowd.length).toBeGreaterThanOrEqual(8);
  expect(new Set(crowd).size).toBe(crowd.length);
  expect(crowd).not.toContain('rook');
  for (const d of CAST) if (d.arrivesOn !== undefined) expect(crowd, d.id).not.toContain(d.id);
  const scene = OPENING_SCENES.arrival!;
  for (const c of scene.cast) expect(crowd, `${c.who} is in the cast and the crowd`).not.toContain(c.who);
});

test('skipping the trailer gives the same state as watching it', () => {
  const run = (skipped: boolean) => {
    const beats = makeOpeningBeats();
    const r = rig();
    const cues = [step(beats, r).cues, step(beats, r, [sceneDone('trailer', skipped)]).cues, step(beats, r, [sceneDone('arrival', skipped)]).cues];
    return { flags: { ...r.people.story.flags }, cues };
  };
  expect(run(true)).toEqual(run(false));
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
  // A day-1 save taken after the trailer (no trailer flag lost) does not replay it either.
  const watched = rig();
  setFlag(watched.people, mission('trailer'), 1);
  setFlag(watched.people, mission('arrival'), 1);
  expect(step(makeOpeningBeats(), watched).cues).toEqual([]);
});

// --- The scenes ------------------------------------------------------------------------------------------------------

const crowdOf = (): readonly NpcId[] => {
  const cue = step(makeOpeningBeats(), rig(), [sceneDone('trailer')]).cues[0];
  if (cue.kind !== 'scene' || !cue.site?.crowd) throw new Error('no crowd');
  return cue.site.crowd;
};
const anchorsOf = (site: AnchorCtx['site'] = {}): AnchorCtx => ({
  player: { ...SPAWN }, npc: () => ({ ...SPAWN }), place: (p, slot) => placeSpot(p, slot), site,
});
const inside = (b: { minX: number; maxX: number; minZ: number; maxZ: number }, x: number, z: number) => x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ;
const probeFor = (seed: number, site: AnchorCtx['site']): SceneProbe => {
  const walls = Array.from(buildLayout(seed).fixed).flatMap((w, e) => (w ? [edgeBox(e)] : []));
  return { anchors: anchorsOf(site), blocked: (x, z) => BASE_SOLIDS.some((b) => inside(b, x, z)) || walls.some((b) => inside(b, x, z)) };
};
const trailer = OPENING_SCENES.trailer!, arrival = OPENING_SCENES.arrival!;

test('both scenes pass checkScene for the anchors of seeds 1..5', () => {
  const site = { crowd: [...crowdOf()] };
  for (const s of [trailer, arrival]) {
    expect(s.id === 'trailer' || s.id === 'arrival').toBe(true);
    expect(checkScene(s, [1, 2, 3, 4, 5].map((seed) => probeFor(seed, s.id === 'arrival' ? site : {})))).toEqual([]);
  }
});

test('the trailer is at most 10 s and its cage hatch is open at its end', () => {
  expect(trailer.length).toBeLessThanOrEqual(CONFIG.SCENES.trailerMax);
  expect(trailer.letterbox).toBe(true);
  const A = anchorsOf();
  const hatch = (t: number) => sceneFrame(trailer, t, A).props.find((p) => p.id === 'cage')?.state;
  expect(hatch(0)).toBe('shut');
  expect(hatch(trailer.length)).toBe('open');
  // It starts black and ends in light, with the breathing and the chains heard on the way.
  expect(sceneFrame(trailer, 0, A).fade).toBe(1);
  expect(sceneFrame(trailer, trailer.length, A).fade).toBe(0);
  const sounds = trailer.cues.flatMap((c) => (c.kind === 'sound' ? [c.id] : []));
  expect(sounds).toEqual(expect.arrayContaining(['chains', 'breath', 'cageLift']));
  // It ends at the player's eye in the cage: inside the hatch's footprint, at the standing eye.
  const end = sceneEnd(trailer, A), cam = sceneFrame(trailer, trailer.length, A).cam;
  expect(Math.abs(end.x - HATCH.x)).toBeLessThan(HATCH.w / 2);
  expect(Math.abs(end.z - HATCH.z)).toBeLessThan(HATCH.d / 2);
  expect(cam.y).toBeCloseTo(CONFIG.PLAYER.eye);
  expect(Math.hypot(cam.x - end.x, cam.z - end.z)).toBeLessThan(0.05);
  // The camera looks up from the cage floor, 40 m down, and the light flickers as it rises.
  expect(sceneFrame(trailer, 1, A).cam.y).toBeLessThan(-30);
  const levels = Array.from({ length: 80 }, (_, i) => sceneFrame(trailer, 1.8 + i * 0.07, A).lights);
  expect(Math.max(...levels) - Math.min(...levels)).toBeGreaterThan(0.3);
});

test('the arrival is about 25 s, with no one at the rim: the hatch is open and the player is handed back south of it', () => {
  expect(arrival.length).toBeGreaterThanOrEqual(22);
  expect(arrival.length).toBeLessThanOrEqual(28);
  expect(arrival.letterbox).toBe(true);
  const A = anchorsOf({ crowd: [...crowdOf()] });
  expect(sceneFrame(arrival, 0, A).props.find((p) => p.id === 'cage')?.state).toBe('open');
  // The player is handed back at SPAWN, looking toward the crowd (west of the hatch), as the camera's last key says.
  const end = sceneEnd(arrival, A);
  expect(Math.hypot(end.x - SPAWN.x, end.z - SPAWN.z)).toBeLessThan(0.05);
  expect(Math.sin(end.yaw)).toBeLessThan(-0.9);
});

test('no faces at the hatch: while the hatch opens every actor is 20 m or more from the cage', () => {
  const A = anchorsOf({ crowd: [...crowdOf()] });
  for (const s of [trailer, arrival]) {
    // "While the hatch opens" is the whole trailer, and the arrival until the camera has climbed clear of the cage.
    let clear = s.length;
    for (let t = 0; t <= s.length; t += 0.25) {
      const cam = sceneFrame(s, t, A).cam;
      if (Math.hypot(cam.x - HATCH.x, cam.z - HATCH.z) > HATCH.w / 2 + 0.5) { clear = s === trailer ? s.length : t; break; }
    }
    for (let t = 0; t <= (s === trailer ? s.length : clear); t += 0.25) {
      for (const a of sceneFrame(s, t, A).actors) expect(Math.hypot(a.x - HATCH.x, a.z - HATCH.z), `${s.id} at ${t}: ${a.who}`).toBeGreaterThanOrEqual(20);
    }
  }
  // Rook is the one who comes: he starts among the watchers and ends beside the player, never at the rim.
  const rook = (t: number) => sceneFrame(arrival, t, A).actors.find((a) => a.who === 'rook')!;
  const from = rook(0), to = rook(arrival.length);
  expect(Math.hypot(from.x - HATCH.x, from.z - HATCH.z)).toBeGreaterThanOrEqual(20);
  const at = sceneEnd(arrival, A);
  expect(Math.hypot(to.x - at.x, to.z - at.z)).toBeLessThan(3);
  expect(Math.hypot(to.x - at.x, to.z - at.z)).toBeGreaterThan(1);
  // He has arrived, and is talking, by the time he speaks.
  const speaks = arrival.lines.find((l) => l.who === 'rook')!.t;
  expect(rook(speaks)).toMatchObject({ x: to.x, z: to.z, motion: 'talk' });
  // He puts his tool down before he walks, and the crowd stands still while he does.
  expect(rook(arrival.marks.find((m) => m.who === 'rook' && !m.to)!.t + 0.1).motion).toBe('pickUp');
  const mid = rook(arrival.length / 2 + 2);
  expect(mid.motion).toBe('walk');
  const crowdAt = (t: number) => sceneFrame(arrival, t, A).actors.filter((a) => crowdOf().includes(a.who));
  expect(crowdAt(4)).toEqual(crowdAt(20));
});

test('the arrival has no welcome speech: Rook is the only one who speaks to the player, in one short line', () => {
  const spoken = arrival.lines.filter((l) => l.who !== 'you' && l.who !== null);
  expect(spoken.filter((l) => l.who === 'rook')).toHaveLength(1);
  expect(arrival.lines.filter((l) => l.who === 'rook')[0].text.length).toBeLessThan(60);
  for (const l of [...arrival.lines, ...trailer.lines]) expect(l.text.length, l.text).toBeLessThan(70);
  expect(arrival.lines.map((l) => l.text).join(' ')).not.toMatch(/maze|husk|rule|welcome/i);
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

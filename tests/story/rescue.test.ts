import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { CELL_COUNT, DIRS, SIDE_UNIT, WALL_FACE, YARD_CENTRE, canPass, cellCenter, worldToCell } from '../../src/core/grid';
import { newRun, type RunState } from '../../src/core/rules';
import { isYard, sectorOfCell } from '../../src/core/sectors';
import { wallsAt } from '../../src/core/timeline';
import { createWorld } from '../../src/core/world';
import { dawnSave } from '../../src/game/runFlow';
import { loadSlot, saveSlot, type KV, type SaveData } from '../../src/core/save';
import { CAST, type NpcId } from '../../src/people/cast';
import { absentAt, homeAtDusk, isAlive, keptOut } from '../../src/people/lives';
import type { NpcPose } from '../../src/people/routine';
import { mapStage, newRunner, pellForecastDue, type RunnerSave } from '../../src/people/runner';
import { hasFlag, livePeople, newPeople, setFlag, SPECIALS, trustLevel, type PeopleState } from '../../src/people/state';
import type { HuskView, StoryCtx, StoryCue, StoryInput, StoryPlayer } from '../../src/story/beat';
import { makeBeats, runBeats, type BeatsOut } from '../../src/story/beats';
import { ABANDON, NOISE_LURE_EVERY, OWN_WAY, cacheSpot, makeRescueBeats, slabPose } from '../../src/story/beats/rescue';
import { F, mission } from '../../src/story/ids';
import { missionStatus } from '../../src/story/missions';
import { gateLines, gatesShutIn, homeMetres, insideGate, rescueSite, rescueWindow, type RescueSite } from '../../src/story/sites';
import { newStory, type RescueState, type StorySave } from '../../src/story/state';

// The rescue (beat 8, C13 to C15): it starts late on a runner's day, Ivo is found and kept out, help carries him to his
// cache, the night is guarded or lost, and the dawn and the base settle it: home, lost or left. Lost or left, he comes
// home hurt and never dies (spec 7.1), and his map tube lies where he spent the night (beats/maptube).

const SEED = 3;
const world = createWorld(SEED);
const SHUT: Pick<RunState, 'coreDoorOpen'> = { coreDoorOpen: false };
const DAY = 16; // a runner's day, the rescue open
const PASSED = 6; // the test day: a runner from day 8 on
const R = CONFIG.RESCUE;
const LATE = 430.5; // seconds into the day, past RESCUE.minT
const day = (d: number, t: number): TimePoint => ({ day: d, phase: 'day', t });
const nightAt = (d: number, t: number): TimePoint => ({ day: d, phase: 'night', t });
const wallsFor = (tp: TimePoint) => wallsAt(world, tp, SHUT);
const dist = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);

interface Start { cell: number; zone: number; site: RescueSite }
const starts = new Map<number, Start>();

/**
 * A cell where the rescue can start on `d` at LATE: in a zone, with the way home inside the window and a site for him.
 * Found by sampling the zone's cells (each home distance is a search of the grid).
 */
function startFor(d: number): Start {
  let found = starts.get(d);
  if (found) return found;
  const tp = day(d, LATE);
  const walls = wallsFor(tp);
  for (let cell = 0; cell < CELL_COUNT && !found; cell += 61) {
    const zone = sectorOfCell(cell);
    if (zone < 0) continue;
    // Inside the window now and half a minute on (the upper bound is the one that closes), so a test may take its time.
    const home = homeMetres(walls, cell);
    if (!rescueWindow(home, gatesShutIn(tp)) || !rescueWindow(home, gatesShutIn(day(d, LATE + 30)))) continue;
    const site = rescueSite(world, walls, cell, zone, SEED, d);
    if (site) found = { cell, zone, site };
  }
  if (!found) throw new Error(`no start cell on day ${d}`);
  starts.set(d, found);
  return found;
}

const everyone = (): PeopleState => {
  const p = livePeople(newPeople());
  for (const d of CAST) p.trust[d.id] = 40;
  return p;
};

interface Rig {
  people: PeopleState;
  runner: RunnerSave;
  story: StorySave;
  ctx(tp: TimePoint, at: { x: number; z: number }, over?: Partial<StoryCtx>): StoryCtx;
  step(c: StoryCtx, inputs?: StoryInput[]): BeatsOut;
}

function rig(over: { runner?: RunnerSave; rescue?: RescueState | null } = {}): Rig {
  const people = everyone();
  const runner = over.runner ?? { passedOn: PASSED, best: 24, forecast: 0 };
  setFlag(people, mission('firstrun'), 8);
  const story = { ...newStory(), rescue: over.rescue ?? null };
  const beats = makeRescueBeats();
  return {
    people, runner, story,
    ctx(tp, at, extra = {}) {
      const cell = worldToCell(at.x, at.z);
      const player: StoryPlayer = { x: at.x, z: at.z, yaw: 0, cell, crouched: false, sprinting: false, hidden: false, inBase: isYard(cell) };
      return {
        seed: SEED, world, tp, dt: 1, people, runner, zone: sectorOfCell(cell), story, run: {} as RunState, walls: wallsFor(tp), player,
        poses: [], husks: [], seenBy: () => false, talking: null, book: {}, ...extra,
      };
    },
    step: (c, inputs = []) => runBeats(beats, c, inputs),
  };
}

const pose = (id: NpcId, at: { x: number; z: number }, onStage = true): NpcPose =>
  ({ id, x: at.x, z: at.z, yaw: 0, gait: 'still', activity: 'idle', place: 'yard', onStage }) as unknown as NpcPose;
const husk = (at: { x: number; z: number }): HuskView => ({ id: 7, x: at.x, z: at.z, mode: 'patrol' });
const kinds = (cues: readonly StoryCue[], kind: StoryCue['kind']): StoryCue[] => cues.filter((c) => c.kind === kind);
const sounds = (cues: readonly StoryCue[]): string[] => cues.flatMap((c) => (c.kind === 'sound' ? [c.id] : []));
const scenes = (cues: readonly StoryCue[]): string[] => cues.flatMap((c) => (c.kind === 'scene' ? [c.id] : []));

/** A rescue on DAY, in `phase`, at the site a start cell gives. */
const rescueIn = (phase: RescueState['phase'], d = DAY): RescueState => {
  const { site } = startFor(d);
  return { day: d, ivo: site.ivo, cache: site.cache, slab: site.slab, phase };
};

describe("the guide's place (guide review M6)", () => {
  test("each phase writes its place into the beat's own target: the same one every step, the places as before", () => {
    const tp = day(DAY, LATE);
    const r = rig({ rescue: rescueIn('pinned') }), far = cellCenter(startFor(DAY).cell); // out in the maze: home would leave him
    const ivo = cellCenter(r.story.rescue!.ivo);
    const first = r.step(r.ctx(tp, far)).hud.target!;
    expect(first).toEqual({ x: ivo.x, z: ivo.z, label: 'Ivo', mission: 'rescue' });
    expect(r.step(r.ctx(tp, far)).hud.target).toBe(first);
    r.story.rescue!.phase = 'cached';
    const spot = cacheSpot(wallsFor(tp), r.story.rescue!.cache);
    expect(r.step(r.ctx(tp, far)).hud.target).toBe(first);
    expect(first).toEqual({ x: spot.x, z: spot.z, label: "Ivo's cache", mission: 'rescue' });
  });
});

describe('starting', () => {
  test("it starts only on a 'runs' day from the window, in the rota's zone, late, inside the window", () => {
    const { cell, zone, site } = startFor(DAY);
    const at = cellCenter(cell);
    const tp = day(DAY, LATE);
    const started = rig();
    const c = started.ctx(tp, at);
    const out = started.step(c);
    expect(c.story.rescue).toEqual({ day: DAY, ivo: site.ivo, cache: site.cache, slab: site.slab, phase: 'calling' });
    expect(out.cues.some((q) => q.kind === 'say')).toBe(true);
    expect(c.people.story.flags[F.found]).toBeUndefined();
    expect(keptOut(c.people, 'ivo', DAY)).toBe(false); // not found yet: he was never kept out
    expect(c.people.story.flags['rescue.tried']).toBe(DAY);

    /** The same moment with one thing changed: the rescue does not start. */
    const refused = (what: string, r: Rig, tpAt = tp, extra: Partial<StoryCtx> = {}, atPt = at): void => {
      const cc = r.ctx(tpAt, atPt, extra);
      r.step(cc);
      expect(cc.story.rescue, what).toBeNull();
    };
    // The mission opens the morning after the first run (the graph's pacing), not on its day.
    const sameDay = rig();
    setFlag(sameDay.people, mission('firstrun'), DAY);
    refused('the first run done only today', sameDay);
    refused('the day after the test is the first run', rig({ runner: { passedOn: DAY - 1, best: 24, forecast: 0 } }));
    refused('no pass, no runs', rig({ runner: newRunner() }));
    refused('not late', rig(), day(DAY, CONFIG.RESCUE.minT - 20));
    refused('not in your zone', rig(), tp, { zone: (zone + 1) % 6 });
    refused('no zone today', rig(), tp, { zone: null });
    refused('inside the base', rig(), tp, {}, cellCenter(YARD_CENTRE));
    refused('dusk is too late to begin', rig(), { day: DAY, phase: 'dusk', t: 1 });
    // The way home is longer than he can be helped along it, or short enough to share: outside the window.
    const walls = wallsFor(day(DAY, 590));
    expect(rescueWindow(homeMetres(walls, cell), gatesShutIn(day(DAY, 590)))).toBe(false);
    refused('too little time to share the way', rig(), day(DAY, 590.5));
    // Not twice in a frame's worth: between whole seconds nothing is asked.
    const slow = rig();
    const sc = slow.ctx(day(DAY, 430.5), at, { dt: 0.016 });
    slow.step(sc);
    expect(sc.story.rescue).toBeNull();
    // The firstrun not done: the mission is shut.
    const early = rig();
    delete early.people.story.flags[mission('firstrun')];
    refused('the first run still to do', early);
    // With Ivo already gone, nobody is out there.
    const gone = rig();
    setFlag(gone.people, 'dead.ivo', 12);
    refused('Ivo is dead', gone);
  });

  test('not reached by dusk: nothing happened, and it starts again next runner day', () => {
    const r = rig({ rescue: rescueIn('calling') });
    const { cell } = startFor(DAY);
    const dusk = r.ctx({ day: DAY, phase: 'dusk', t: 2 }, cellCenter(cell));
    const out = r.step(dusk);
    expect(dusk.story.rescue).toBeNull();
    expect(keptOut(r.people, 'ivo', DAY)).toBe(false);
    // Nothing found, nothing kept out (this rig set the rescue itself, so the start's own note is tested above).
    expect(Object.keys(r.people.story.flags).filter((f) => f.startsWith('rescue') || f.startsWith('out.'))).toEqual([]);
    expect(isAlive(r.people, 'ivo')).toBe(true);
    expect(missionStatus('rescue', r.people.story.flags, DAY + 1)).toBe('open');
    expect(out.cues.filter((q) => q.kind === 'scene')).toEqual([]);
    // He comes home as usual: not kept out at dusk, so Phase 3 has him home.
    expect(homeAtDusk(r.people, 'ivo', DAY)).toBe(true);
    // The next runner day it starts again.
    const next = startFor(DAY + 1);
    const again = r.ctx(day(DAY + 1, LATE), cellCenter(next.cell));
    r.step(again);
    expect(again.story.rescue?.phase).toBe('calling');
    expect(again.story.rescue?.day).toBe(DAY + 1);
  });

  test('going back into the base before you reach him is the same: nothing happened', () => {
    const r = rig({ rescue: rescueIn('calling') });
    const c = r.ctx(day(DAY, LATE + 10), cellCenter(YARD_CENTRE));
    r.step(c);
    expect(c.story.rescue).toBeNull();
    expect(keptOut(r.people, 'ivo', DAY)).toBe(false);
  });

  test('a rescue tried today does not start again today, and the next runner day can', () => {
    const r = rig();
    const { cell } = startFor(DAY);
    const at = cellCenter(cell);
    const first = r.ctx(day(DAY, LATE), at);
    r.step(first);
    expect(first.story.rescue?.phase).toBe('calling');
    // You go home before reaching him; nothing happened.
    r.step(r.ctx(day(DAY, LATE + 1), cellCenter(YARD_CENTRE)));
    expect(r.story.rescue).toBeNull();
    // Out again the same day, inside the window still: no second start, no second line.
    const again = r.ctx(day(DAY, LATE + 2), at);
    const out = r.step(again);
    expect(again.story.rescue).toBeNull();
    expect(kinds(out.cues, 'say')).toEqual([]);
    // The next runner day begins afresh.
    const next = startFor(DAY + 1);
    const tomorrow = r.ctx(day(DAY + 1, LATE), cellCenter(next.cell));
    r.step(tomorrow);
    expect(tomorrow.story.rescue?.day).toBe(DAY + 1);
  });

  test('a dawn with the call still unanswered forgets it', () => {
    const r = rig({ rescue: rescueIn('calling') });
    const { cell } = startFor(DAY);
    const c = r.ctx({ day: DAY, phase: 'dawn', t: 1 }, cellCenter(cell));
    r.step(c, [{ kind: 'dawn', cycle: DAY }]);
    expect(c.story.rescue).toBeNull();
  });
});

describe('calling and finding him', () => {
  test('he cries every cryEvery seconds, from where he lies, until found', () => {
    const r = rig({ rescue: rescueIn('calling') });
    const { cell } = startFor(DAY);
    const far = cellCenter(cell);
    const ivo = cellCenter(r.story.rescue!.ivo);
    expect(dist(far, ivo)).toBeGreaterThan(R.reach);
    const everyT = R.cryEvery * 70; // a whole multiple of the cry
    const on = r.step(r.ctx(day(DAY, everyT + 0.5), far, { dt: 1 }));
    expect(sounds(on.cues)).toEqual(['cry']);
    const cue = kinds(on.cues, 'sound')[0] as Extract<StoryCue, { kind: 'sound' }>;
    expect(cue.at).toMatchObject(ivo);
    const off = r.step(r.ctx(day(DAY, everyT + 2.5), far, { dt: 1 }));
    expect(sounds(off.cues)).toEqual([]);
    // Not while a talk is open.
    expect(sounds(r.step(r.ctx(day(DAY, everyT + R.cryEvery + 0.5), far, { dt: 1, talking: 'mara' })).cues)).toEqual([]);
  });

  test('within reach he is found: kept out, the scene plays with his anchors, then his talk opens', () => {
    const r = rig({ rescue: rescueIn('calling') });
    const ivo = cellCenter(r.story.rescue!.ivo);
    const nearly = r.ctx(day(DAY, LATE), { x: ivo.x + R.reach + 0.5, z: ivo.z });
    r.step(nearly);
    expect(nearly.story.rescue!.phase).toBe('calling');
    expect(keptOut(r.people, 'ivo', DAY)).toBe(false);

    const c = r.ctx(day(DAY, LATE + 1), { x: ivo.x + R.reach - 0.5, z: ivo.z });
    const out = r.step(c);
    expect(c.story.rescue!.phase).toBe('pinned');
    expect(hasFlag(r.people, F.found)).toBe(true);
    const scene = out.cues.find((q) => q.kind === 'scene');
    expect(scene).toMatchObject({ id: 'rescueFound' });
    const site = (scene as Extract<StoryCue, { kind: 'scene' }>).site!;
    expect(site.site).toMatchObject(ivo);
    expect(site.cache).toMatchObject({ x: cacheSpot(c.walls, r.story.rescue!.cache).x, z: cacheSpot(c.walls, r.story.rescue!.cache).z });
    expect(out.cues.some((q) => q.kind === 'talk')).toBe(false); // the talk waits for the scene
    const after = r.step(c, [{ kind: 'sceneDone', id: 'rescueFound', skipped: true }]);
    expect(kinds(after.cues, 'talk')).toEqual([{ kind: 'talk', npc: 'ivo' }]);
  });

  test('once found, Ivo is kept out: he neither comes home nor charts that dusk', () => {
    const r = rig({ rescue: rescueIn('calling') });
    const ivo = cellCenter(r.story.rescue!.ivo);
    r.step(r.ctx(day(DAY, LATE), ivo));
    expect(keptOut(r.people, 'ivo', DAY)).toBe(true);
    expect(homeAtDusk(r.people, 'ivo', DAY)).toBe(false);
    expect(absentAt(r.people, 'ivo', DAY, CONFIG.RUNNERS.back)).toBe(true);
    expect(isAlive(r.people, 'ivo')).toBe(true);
    // The pinned Ivo is staged where he lies, hurt, under the stone.
    const out = r.step(r.ctx(day(DAY, LATE + 1), ivo));
    expect(out.stage).toEqual([{ id: 'ivo', role: { kind: 'hold', spot: { ...ivo, yaw: 0 }, motion: 'hurt' } }]);
    expect(out.props.map((p) => p.id).sort()).toEqual(['slab', 'stone']);
  });
});

describe('help', () => {
  test('help: half pace and no sprint until he is cached', () => {
    const r = rig({ rescue: rescueIn('pinned') });
    const ivo = cellCenter(r.story.rescue!.ivo);
    // Undecided he asks nothing of your legs.
    const undecided = r.step(r.ctx(day(DAY, LATE), ivo));
    expect(undecided.rules.pace).toBe(1);
    expect(undecided.rules.sprint).toBe(true);
    setFlag(r.people, F.help, DAY);
    const carried = r.step(r.ctx(day(DAY, LATE + 1), ivo));
    expect(r.story.rescue!.phase).toBe('carried');
    const walking = r.step(r.ctx(day(DAY, LATE + 2), ivo));
    expect(walking.rules.pace).toBe(R.pace);
    expect(walking.rules.sprint).toBe(false);
    expect(walking.stage).toEqual([{ id: 'ivo', role: { kind: 'follow', spacing: CONFIG.ESCORT.spacing } }]);
    expect(carried.rules.pace).toBe(R.pace); // the step that decides it already slows you
    // The cache is offered at its mouth, and only while he is carried.
    expect(walking.uses).toHaveLength(1);
    const use = walking.uses[0];
    const slab = slabPose(wallsFor(day(DAY, LATE + 2)), r.story.rescue!.slab);
    expect(use).toMatchObject({ use: 'cache', x: slab.x, z: slab.z });
    // E there settles him: the scene plays, he is cached, and you are free again.
    const c = r.ctx(day(DAY, LATE + 3), cellCenter(r.story.rescue!.cache));
    const settled = r.step(c, [{ kind: 'use', use: 'cache' }]);
    expect(scenes(settled.cues)).toEqual(['cacheSettle']);
    expect(c.story.rescue!.phase).toBe('cached');
    const free = r.step(r.ctx(day(DAY, LATE + 4), cellCenter(r.story.rescue!.cache)));
    expect(free.rules.pace).toBe(1);
    expect(free.rules.sprint).toBe(true);
    expect(free.uses).toEqual([]);
    // The cache's use does nothing for a man still pinned.
    const pinned = rig({ rescue: rescueIn('pinned') });
    pinned.step(pinned.ctx(day(DAY, LATE), ivo), [{ kind: 'use', use: 'cache' }]);
    expect(pinned.story.rescue!.phase).toBe('pinned');
  });

  test('help chosen after an earlier leave still carries him', () => {
    const r = rig({ rescue: rescueIn('pinned') });
    setFlag(r.people, F.leave, DAY);
    setFlag(r.people, F.help, DAY);
    r.step(r.ctx(day(DAY, LATE), cellCenter(r.story.rescue!.ivo)));
    expect(r.story.rescue!.phase).toBe('carried');
  });

  test('the slab stands in the cache cell across its one way out, and he lies behind it', () => {
    const { site } = startFor(DAY);
    const walls = wallsFor(day(DAY, LATE));
    const open = DIRS.filter((d) => canPass(walls, site.cache, d));
    expect(open).toHaveLength(1);
    const [ux, uz] = SIDE_UNIT[open[0]];
    const centre = cellCenter(site.cache);
    const slab = slabPose(walls, site.cache);
    const spot = cacheSpot(walls, site.cache);
    expect(worldToCell(slab.x, slab.z)).toBe(site.cache);
    expect(worldToCell(spot.x, spot.z)).toBe(site.cache);
    // The slab is on the way-out side, inside the wall face; he is on the dead-end side.
    expect((slab.x - centre.x) * ux + (slab.z - centre.z) * uz).toBeGreaterThan(0);
    expect((slab.x - centre.x) * ux + (slab.z - centre.z) * uz).toBeLessThan(WALL_FACE);
    expect((spot.x - centre.x) * ux + (spot.z - centre.z) * uz).toBeLessThan(0);
    // A prop's +z is the way through: it points from the mouth into the dead end.
    expect(Math.sin(slab.yaw)).toBeCloseTo(-ux);
    expect(Math.cos(slab.yaw)).toBeCloseTo(-uz);
    // He faces the way out.
    expect(Math.sin(spot.yaw)).toBeCloseTo(ux);
    expect(-Math.cos(spot.yaw)).toBeCloseTo(uz);
  });
});

describe('the night', () => {
  const nightCtx = (r: Rig, t: number, player: { x: number; z: number }, extra: Partial<StoryCtx> = {}) =>
    r.ctx(nightAt(DAY, t), player, { dt: 0.5, ...extra });

  test('a Husk at the cache while you are 13 m off loses him; at 5 m it does not', () => {
    const cached = (r: Rig) => cacheSpot(wallsFor(nightAt(DAY, 40)), r.story.rescue!.cache);
    const far = rig({ rescue: rescueIn('cached') });
    const at = cached(far);
    const lostC = nightCtx(far, 40, { x: at.x + R.guard + 1, z: at.z }, { husks: [husk({ x: at.x + R.breach - 0.1, z: at.z })] });
    const out = far.step(lostC);
    expect(lostC.story.rescue!.phase).toBe('lost');
    expect(out.stage).toEqual([{ id: 'ivo', role: { kind: 'hidden' } }]); // gone from sight until the dawn tells it
    expect(kinds(out.cues, 'watch').at(-1)).toEqual({ kind: 'watch', at: null });
    const near = rig({ rescue: rescueIn('cached') });
    const nearC = nightCtx(near, 40, { x: at.x + R.guard / 2, z: at.z }, { husks: [husk({ x: at.x + R.breach - 0.1, z: at.z })] });
    near.step(nearC);
    expect(nearC.story.rescue!.phase).toBe('cached');
    // Husks are about only at night: a breach by day is no loss (the call would come a dawn late).
    const byDay = rig({ rescue: rescueIn('cached') });
    const dayC = byDay.ctx(day(DAY + 1, 100), { x: at.x + R.guard + 1, z: at.z }, { husks: [husk(at)] });
    byDay.step(dayC);
    expect(dayC.story.rescue!.phase).toBe('cached');
    // At the guard's edge you still guard him; a Husk further than the breach does nothing, however far you are.
    const edge = rig({ rescue: rescueIn('cached') });
    edge.step(nightCtx(edge, 40, { x: at.x + R.guard, z: at.z }, { husks: [husk(at)] }));
    expect(edge.story.rescue!.phase).toBe('cached');
    const wide = rig({ rescue: rescueIn('cached') });
    wide.step(nightCtx(wide, 40, { x: at.x + 40, z: at.z }, { husks: [husk({ x: at.x + R.breach + 0.5, z: at.z })] }));
    expect(wide.story.rescue!.phase).toBe('cached');
  });

  test('the night watches the cache, and draws the nearest Husk every drawEvery and when you are noisy near him', () => {
    const r = rig({ rescue: rescueIn('cached') });
    const at = cacheSpot(wallsFor(nightAt(DAY, 40)), r.story.rescue!.cache);
    const player = { x: at.x + 8, z: at.z };
    const radius = R.drawCells * CONFIG.CELL;
    const lure = { kind: 'lure', x: at.x, z: at.z, radius, nearest: true };
    // A whole drawEvery has just passed: drawn once, and watched.
    const drawn = r.step(nightCtx(r, R.drawEvery * 2 + 0.25, player));
    expect(kinds(drawn.cues, 'lure')).toEqual([lure]);
    expect(kinds(drawn.cues, 'watch')).toEqual([{ kind: 'watch', at: { x: at.x, z: at.z, yaw: expect.any(Number) } }]);
    // Between them, quiet: only the watch.
    const quiet = r.step(nightCtx(r, R.drawEvery * 2 + 5, player));
    expect(kinds(quiet.cues, 'lure')).toEqual([]);
    expect(kinds(quiet.cues, 'watch')).toHaveLength(1);
    // Noisy within noiseNear: at once; noisy further off: no.
    const loud2 = (t: number) => r.step(nightCtx(r, t, { x: at.x + R.noiseNear - 1, z: at.z }, { player: { ...r.ctx(nightAt(DAY, 1), at).player, x: at.x + R.noiseNear - 1, z: at.z, sprinting: true } }));
    const loudT = R.drawEvery * 2 + NOISE_LURE_EVERY + 0.25; // just past a noise-lure mark, not a draw mark
    const loud = (m: number) => r.step(nightCtx(r, loudT, { x: at.x + m, z: at.z }, { player: { ...r.ctx(nightAt(DAY, 1), at).player, x: at.x + m, z: at.z, sprinting: true } }));
    expect(kinds(loud(R.noiseNear - 1).cues, 'lure')).toEqual([lure]);
    expect(kinds(loud(R.noiseNear + 1).cues, 'lure')).toEqual([]);
    // A sprint held for 25 s draws at most three times, not one Husk a frame.
    let lures = 0;
    for (let t = 41; t <= 66; t += 0.5) lures += kinds(loud2(t).cues, 'lure').length;
    expect(lures).toBeGreaterThan(0);
    expect(lures).toBeLessThanOrEqual(3);
    // By day, nothing is drawn.
    const noon = r.step(r.ctx(day(DAY, 120), player, { dt: 0.5 }));
    expect(kinds(noon.cues, 'lure')).toEqual([]);
  });

  test('while he is pinned or in the cache the bed is not offered, by day or night; carried, free, lost or done, it is', () => {
    const late = nightAt(DAY, CONFIG.NIGHTS.sleepAfter + 1);
    const yard = cellCenter(YARD_CENTRE);
    // Pinned, the player is out with him (walking into the base leaves him); cached, they may have walked home.
    for (const [phase, where] of [['pinned', 'ivo'], ['cached', 'yard'], ['cached', 'cache']] as const) {
      const r = rig({ rescue: rescueIn(phase) });
      const at = where === 'yard' ? yard : cellCenter(r.story.rescue![where]);
      for (const tp of [day(DAY, LATE), late]) {
        expect(r.step(r.ctx(tp, at)).rules.sleep, `${phase} at ${where}, ${tp.phase}`).toBe(false);
        expect(r.story.rescue!.phase).toBe(phase);
      }
    }
    for (const phase of ['carried', 'free', 'lost'] as const) {
      const r = rig({ rescue: rescueIn(phase) });
      expect(r.step(r.ctx(late, yard)).rules.sleep, phase).toBe(true);
    }
    const none = rig();
    expect(none.step(none.ctx(late, yard)).rules.sleep).toBe(true);
  });

  test('sat out awake at home, the night still ends: drawn to the cache all night, he is free at dawn', () => {
    const r = rig({ rescue: rescueIn('cached') });
    const yard = cellCenter(YARD_CENTRE);
    let lures = 0;
    for (let t = 1; t < CONFIG.NIGHT; t++) {
      const out = r.step(r.ctx(nightAt(DAY, t), yard));
      expect(out.rules.sleep, `t ${t}`).toBe(false);
      expect(out.rules.holdNight, `t ${t}`).toBe(false); // the clock runs on to the dawn
      lures += kinds(out.cues, 'lure').length;
    }
    expect(r.story.rescue!.phase).toBe('cached');
    expect(lures).toBe(Math.floor((CONFIG.NIGHT - 1) / R.drawEvery));
    const c = r.ctx({ day: DAY, phase: 'dawn', t: 0 }, yard);
    const out = r.step(c, [{ kind: 'dawn', cycle: DAY }]);
    expect(c.story.rescue!.phase).toBe('free');
    expect(scenes(out.cues)).toEqual(['dawnSafe']);
    expect(out.rules.sleep).toBe(true);
  });

  test('sat out awake at home, a Husk drawn to the cache loses him; the bed is offered again, and the dawn tells it', () => {
    const r = rig({ rescue: rescueIn('cached') });
    const yard = cellCenter(YARD_CENTRE);
    const at = cacheSpot(wallsFor(nightAt(DAY, 1)), r.story.rescue!.cache);
    for (let t = 1; t <= R.drawEvery; t++) r.step(r.ctx(nightAt(DAY, t), yard));
    const breach = r.step(r.ctx(nightAt(DAY, R.drawEvery + 1), yard, { husks: [husk(at)] }));
    expect(r.story.rescue!.phase).toBe('lost');
    expect(breach.rules.sleep).toBe(true);
    const c = r.ctx({ day: DAY, phase: 'dawn', t: 0 }, yard);
    expect(scenes(r.step(c, [{ kind: 'dawn', cycle: DAY }]).cues)).toEqual(['dawnLost']);
    expect(isAlive(r.people, 'ivo')).toBe(true); // hurt, never dead
    expect(r.people.story.flags[F.hurt]).toBe(DAY);
  });

  test('undecided, he is held as the cache holds him: the same night rules, and he stays pinned at dawn', () => {
    const r = rig({ rescue: rescueIn('pinned') });
    const ivo = cellCenter(r.story.rescue!.ivo);
    const player = { x: ivo.x + 20, z: ivo.z };
    const drawn = r.step(nightCtx(r, R.drawEvery + 0.25, player));
    expect(kinds(drawn.cues, 'lure')).toHaveLength(1);
    const dawnCtx = r.ctx({ day: DAY, phase: 'dawn', t: 1 }, player);
    r.step(dawnCtx, [{ kind: 'dawn', cycle: DAY }]);
    expect(dawnCtx.story.rescue!.phase).toBe('pinned');
    expect(isAlive(r.people, 'ivo')).toBe(true);
    // A Husk at him with you far: lost, even undecided.
    const breach = nightCtx(r, 20, player, { husks: [husk(ivo)] });
    r.step(breach);
    expect(breach.story.rescue!.phase).toBe('lost');
  });
});

describe('the dawn', () => {
  const dawnAt = (r: Rig, at: { x: number; z: number }) => r.ctx({ day: DAY, phase: 'dawn', t: 1 }, at);

  test('cached through the night, he is free at dawn, with the scene at the cache', () => {
    const r = rig({ rescue: rescueIn('cached') });
    const c = dawnAt(r, cellCenter(r.story.rescue!.cache));
    const out = r.step(c, [{ kind: 'dawn', cycle: DAY }]);
    expect(c.story.rescue!.phase).toBe('free');
    expect(scenes(out.cues)).toEqual(['dawnSafe']);
    expect(kinds(out.cues, 'watch').at(-1)).toEqual({ kind: 'watch', at: null });
    expect(isAlive(r.people, 'ivo')).toBe(true);
    expect(out.stage.map((s) => s.role.kind)).toEqual(['follow']);
  });

  test('a dawn save taken with Ivo cached reloads him free at the cache', () => {
    const r = rig({ rescue: rescueIn('cached') });
    const cache = r.story.rescue!.cache;
    const c = dawnAt(r, cellCenter(cache));
    r.step(c, [{ kind: 'dawn', cycle: DAY }]); // StorySystem.onDawn runs this before the save
    const store = new Map<string, string>();
    const kv: KV = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k) };
    const save = dawnSave(SEED, DAY, newRun(), { x: 0, z: 0, yaw: 0 }, new Array<number>(CELL_COUNT).fill(-1), r.people, r.runner, r.story);
    expect(saveSlot(kv, 1, save, [])).toBe(true);
    const back = loadSlot(kv, 1)!;
    expect(back.story!.rescue).toEqual({ day: DAY, ivo: r.story.rescue!.ivo, cache, slab: cache, phase: 'free' });
    // Read back, the beats see him free at the cache: he follows, and the slab is drawn aside.
    const again = rig({ rescue: back.story!.rescue });
    const out = again.step(again.ctx({ day: DAY + 1, phase: 'day', t: 5 }, cellCenter(cache)));
    expect(out.stage.map((s) => [s.id, s.role.kind])).toEqual([['ivo', 'follow']]);
    expect(out.props.find((p) => p.id === 'slab')?.state).toBe('open');
  });

  test('cache him and sit the night out at home: dawn frees him wherever you are, he waits at the cache, and is not home until he follows you in', () => {
    const r = rig({ rescue: rescueIn('cached') });
    const cache = r.story.rescue!.cache;
    const yard = cellCenter(YARD_CENTRE);
    const c = dawnAt(r, yard);
    const out = r.step(c, [{ kind: 'dawn', cycle: DAY }]);
    expect(c.story.rescue!.phase).toBe('free');
    expect(scenes(out.cues)).toEqual(['dawnSafe']);
    expect(out.stage.map((s) => s.role.kind)).toEqual(['hold']); // out of the cache, waiting
    // You are home and he is at the cache: no home, and the rescue stays open.
    const home = r.step(r.ctx(day(DAY + 1, 20), yard));
    expect(r.story.rescue!.phase).toBe('free');
    expect(hasFlag(r.people, F.home)).toBe(false);
    expect(home.stage.map((s) => s.role.kind)).toEqual(['hold']);
    expect(missionStatus('rescue', r.people.story.flags, DAY + 1)).toBe('open');
    // Out to the cache: he comes to you and follows.
    const there = r.step(r.ctx(day(DAY + 1, 60), cellCenter(cache)));
    expect(there.stage.map((s) => s.role.kind)).toEqual(['follow']);
    // Walked in, he is home.
    const walked = r.ctx(day(DAY + 1, 90), yard, { poses: [pose('ivo', yard)] });
    const arrived = r.step(walked);
    expect(scenes(arrived.cues)).toEqual(['rescueHome']);
    expect(hasFlag(r.people, F.home)).toBe(true);
    expect(walked.story.rescue).toBeNull();
    expect(missionStatus('rescue', r.people.story.flags, DAY + 1)).toBe('done');
  });

  test('carried or free at dawn is unchanged: no scene, no new phase', () => {
    for (const phase of ['carried', 'free'] as const) {
      const r = rig({ rescue: rescueIn(phase) });
      const c = dawnAt(r, cellCenter(startFor(DAY).cell));
      const out = r.step(c, [{ kind: 'dawn', cycle: DAY }]);
      expect(c.story.rescue!.phase, phase).toBe(phase);
      expect(scenes(out.cues), phase).toEqual([]);
      expect(isAlive(r.people, 'ivo'), phase).toBe(true);
    }
  });

  test('a dusk save taken mid-rescue continues into the same phase; a call still unanswered is dropped', () => {
    const store = new Map<string, string>();
    const kv: KV = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k) };
    const away = cellCenter(startFor(DAY).cell);
    for (const phase of ['carried', 'cached', 'pinned', 'calling'] as const) {
      const r = rig({ rescue: rescueIn(phase) });
      // An old final run's dusk save (nothing writes one since stage 6, and one is still read).
      const seen = new Array<number>(CELL_COUNT).fill(-1);
      const save: SaveData = { ...dawnSave(SEED, DAY, newRun(), { x: away.x, z: away.z, yaw: 0 }, seen, r.people, r.runner, r.story), resume: 'dusk' };
      expect(saveSlot(kv, 1, save, [])).toBe(true);
      const back = loadSlot(kv, 1)!;
      expect(back.resume).toBe('dusk');
      expect(back.story!.rescue, phase).toEqual(r.story.rescue);
      const again = rig({ rescue: back.story!.rescue });
      const c = again.ctx({ day: DAY, phase: 'dusk', t: 1 }, away);
      const out = again.step(c);
      if (phase === 'calling') {
        expect(c.story.rescue).toBeNull(); // the dusk ends a call he was never reached on
      } else {
        expect(c.story.rescue!.phase, phase).toBe(phase);
        expect(out.rules.pace, phase).toBe(phase === 'carried' ? R.pace : 1);
      }
    }
  });

  test('while the rescue holds him he stays kept out day after day, and coming home ends today\'s keep-out', () => {
    const r = rig({ rescue: rescueIn('pinned') });
    const ivo = cellCenter(r.story.rescue!.ivo);
    r.step(r.ctx(day(DAY, LATE), ivo));
    r.step(r.ctx(day(DAY + 1, 50), ivo));
    r.step(r.ctx(day(DAY + 2, 50), ivo));
    for (const d of [DAY, DAY + 1, DAY + 2]) expect(keptOut(r.people, 'ivo', d), `day ${d}`).toBe(true);
    // Home that day: no longer out of the base for the rest of it.
    setFlag(r.people, F.help, DAY + 2);
    r.step(r.ctx(day(DAY + 2, 60), ivo));
    expect(r.story.rescue!.phase).toBe('carried');
    r.step(r.ctx(day(DAY + 2, 70), cellCenter(YARD_CENTRE), { poses: [pose('ivo', cellCenter(YARD_CENTRE))] }));
    expect(hasFlag(r.people, F.home)).toBe(true);
    expect(keptOut(r.people, 'ivo', DAY + 2)).toBe(false);
    expect(absentAt(r.people, 'ivo', DAY + 2, CONFIG.RUNNERS.back + 1)).toBe(false);
    expect(homeAtDusk(r.people, 'ivo', DAY + 2)).toBe(true);
    // Earlier days' keep-outs stay as they were.
    expect(keptOut(r.people, 'ivo', DAY + 1)).toBe(true);
  });

  test('sprint ahead into the base with Ivo trailing out of range: no home; let him catch up: home', () => {
    // The player is just inside a gate; Ivo trails out in the maze along the way they came, m metres from them.
    const gate = gateLines()[0];
    const spot = insideGate(gate, 0.5);
    const trailing = (m: number) => ({ x: spot.x + gate.out.x * m, z: spot.z + gate.out.z * m });
    expect(isYard(worldToCell(spot.x, spot.z))).toBe(true);
    expect(isYard(worldToCell(trailing(CONFIG.ESCORT.guideWait - 1).x, trailing(CONFIG.ESCORT.guideWait - 1).z))).toBe(false);
    for (const phase of ['carried', 'free'] as const) {
      const r = rig({ rescue: rescueIn(phase) });
      if (phase === 'free') r.step(r.ctx(day(DAY + 1, 50), cellCenter(r.story.rescue!.cache))); // fetched: he follows
      const at = (t: number, ivo: { x: number; z: number } | null) => r.ctx(day(DAY + 1, t), spot, { poses: ivo ? [pose('ivo', ivo)] : [] });
      // Trailing beyond the escort's range: not with you. No pose for him at all: not either.
      r.step(at(60, trailing(CONFIG.ESCORT.guideWait + 1)));
      r.step(at(61, null));
      expect(r.story.rescue!.phase, phase).toBe(phase);
      expect(hasFlag(r.people, F.home), phase).toBe(false);
      // Caught up within range, he is home.
      expect(scenes(r.step(at(62, trailing(CONFIG.ESCORT.guideWait - 1))).cues), phase).toEqual(['rescueHome']);
      expect(hasFlag(r.people, F.home), phase).toBe(true);
    }
  });

  test('a freed Ivo never visited makes his own way home at the second dawn: alive, alone, unhurt, the rescue closed, his map tube left in the cache', () => {
    const r = rig({ rescue: rescueIn('cached') });
    const cache = r.story.rescue!.cache;
    const yard = cellCenter(YARD_CENTRE);
    const before = { ...r.people.trust };
    const dawnOf = (d: number) => r.ctx({ day: d, phase: 'dawn', t: 1 }, yard);
    expect(scenes(r.step(dawnOf(DAY), [{ kind: 'dawn', cycle: DAY }]).cues)).toEqual(['dawnSafe']); // freed
    // The next dawn is too soon, a day at the cache and a night; he is still waiting.
    const soon = r.step(dawnOf(DAY + 1), [{ kind: 'dawn', cycle: DAY + 1 }]);
    expect(r.story.rescue!.phase).toBe('free');
    expect(kinds(soon.cues, 'toast')).toEqual([]);
    expect(missionStatus('maptube', r.people.story.flags, DAY + 2)).toBe('locked');
    // The second dawn after he was freed: he comes home by himself.
    const c = dawnOf(DAY + 2);
    const out = r.step(c, [{ kind: 'dawn', cycle: DAY + 2 }]);
    expect(c.story.rescue).toBeNull();
    expect(isAlive(r.people, 'ivo')).toBe(true);
    expect(OWN_WAY).toBe('Ivo made his own way back at first light, without his map tube.');
    expect(kinds(out.cues, 'toast')).toEqual([{ kind: 'toast', text: OWN_WAY }]);
    expect(c.story.tube).toEqual({ cell: cache, carried: false });
    expect(hasFlag(r.people, F.hurt)).toBe(false);
    expect(scenes(out.cues)).toEqual([]);
    expect(r.people.trust).toEqual(before); // no +15 for anyone, Ivo and his special included
    expect(hasFlag(r.people, 'special.ivo')).toBe(false);
    expect(r.runner.forecast).toBe(0); // the rescue's own forecast was not earned
    expect(hasFlag(r.people, F.home)).toBe(true);
    expect(missionStatus('rescue', r.people.story.flags, DAY + 2)).toBe('done');
    expect(missionStatus('maptube', r.people.story.flags, DAY + 3)).toBe('open'); // his own way ends hurt: his map tube is left behind
    expect(keptOut(r.people, 'ivo', DAY + 2)).toBe(false);
    // Pell's forecast waits on his map tube now; Act 3 comes the morning after.
    expect(pellForecastDue(r.runner, r.people, DAY + 3)).toBe(false);
    expect(missionStatus('whisper', r.people.story.flags, DAY + 2)).toBe('locked');
    expect(missionStatus('whisper', r.people.story.flags, DAY + 3)).toBe('open');
  });

  test('a visit before the second dawn takes the normal path', () => {
    const r = rig({ rescue: rescueIn('cached') });
    const yard = cellCenter(YARD_CENTRE);
    const dawnOf = (d: number) => r.ctx({ day: d, phase: 'dawn', t: 1 }, yard);
    r.step(dawnOf(DAY), [{ kind: 'dawn', cycle: DAY }]);
    r.step(r.ctx(day(DAY + 1, 60), cellCenter(r.story.rescue!.cache))); // you reach him: he follows
    r.step(dawnOf(DAY + 1), [{ kind: 'dawn', cycle: DAY + 1 }]);
    const late = r.step(dawnOf(DAY + 2), [{ kind: 'dawn', cycle: DAY + 2 }]);
    expect(r.story.rescue!.phase).toBe('free');
    expect(kinds(late.cues, 'toast')).toEqual([]);
    expect(hasFlag(r.people, F.home)).toBe(false);
    const walked = r.ctx(day(DAY + 3, 30), yard, { poses: [pose('ivo', yard)] });
    expect(scenes(r.step(walked).cues)).toEqual(['rescueHome']);
    expect(r.runner.forecast).toBe(3);
    expect(hasFlag(r.people, 'rescue.alone')).toBe(false);
  });

  test('lost: the open slab at dawn, Ivo hurt and alive, his map tube in the cache, Sol has his flag, the rescue done and no trust moved', () => {
    const r = rig({ rescue: rescueIn('lost') });
    // Lost from the cache: he can only have been settled there once you chose to help him.
    setFlag(r.people, F.help, DAY);
    const before = { ...r.people.trust };
    const c = dawnAt(r, cellCenter(YARD_CENTRE));
    const cache = cacheSpot(c.walls, r.story.rescue!.cache);
    const out = r.step(c, [{ kind: 'dawn', cycle: DAY }]);
    const scene = out.cues.find((q) => q.kind === 'scene') as Extract<StoryCue, { kind: 'scene' }>;
    expect(scene.id).toBe('dawnLost');
    // The scene is filmed where he spent the night, the cache, and given the cache, so its slab stands open (A-M4).
    expect(scene.site).toEqual({ site: cache, cache });
    expect(isAlive(r.people, 'ivo')).toBe(true);
    expect(hasFlag(r.people, 'dead.ivo')).toBe(false);
    expect(r.people.story.flags[F.hurt]).toBe(DAY); // the day of his night out
    expect(c.story.tube).toEqual({ cell: rescueIn('lost').cache, carried: false });
    expect(hasFlag(r.people, F.lost)).toBe(true);
    expect(hasFlag(r.people, F.helped)).toBe(true); // Sol still talks: you stayed out
    expect(hasFlag(r.people, F.home)).toBe(false);
    expect(hasFlag(r.people, F.left)).toBe(false);
    expect(missionStatus('rescue', r.people.story.flags, DAY)).toBe('done');
    expect(c.story.rescue).toBeNull();
    expect(r.people.trust).toEqual(before);
    expect(r.runner.forecast).toBe(0);
    expect(kinds(out.cues, 'watch').at(-1)).toEqual({ kind: 'watch', at: null });
  });

  test('lost where he lay, never helped: the dawn films his own cell, with no cache and so no slab, and the loss is the same (A-M4)', () => {
    const r = rig({ rescue: rescueIn('pinned') });
    const ivo = cellCenter(r.story.rescue!.ivo);
    const far = { x: ivo.x + R.guard + 8, z: ivo.z };
    // Undecided, you keep away, and a Husk reaches him in the night.
    r.step(r.ctx(nightAt(DAY, 20), far, { dt: 0.5, husks: [husk(ivo)] }));
    expect(r.story.rescue!.phase).toBe('lost');
    expect(hasFlag(r.people, F.help)).toBe(false);
    const c = dawnAt(r, far);
    const held = cacheSpot(c.walls, r.story.rescue!.ivo);
    const out = r.step(c, [{ kind: 'dawn', cycle: DAY }]);
    const scene = out.cues.find((q) => q.kind === 'scene') as Extract<StoryCue, { kind: 'scene' }>;
    expect(scene.id).toBe('dawnLost');
    expect(scene.site).toEqual({ site: held });
    expect(scene.site!.cache).toBeUndefined();
    // The spot is in his own cell, which is where he lay, not the cache's.
    expect(worldToCell(held.x, held.z)).toBe(worldToCell(ivo.x, ivo.z));
    expect(isAlive(r.people, 'ivo')).toBe(true);
    expect(r.people.story.flags[F.hurt]).toBe(DAY);
    // Never helped, he spent the night where he lay: his map tube is there, not in the cache.
    expect(c.story.tube).toEqual({ cell: worldToCell(ivo.x, ivo.z), carried: false });
    expect(hasFlag(r.people, F.lost)).toBe(true);
    expect(missionStatus('rescue', r.people.story.flags, DAY)).toBe('done');
  });
});

describe('home and leaving', () => {
  const crowd: NpcId[] = ['bram', 'ewan', 'rook'];

  test('home: +15 with everyone present, mapStage 2 with the rescue 3 nights, Sol\'s flag', () => {
    for (const phase of ['carried', 'free'] as const) {
      const r = rig({ rescue: rescueIn(phase) });
      const yard = cellCenter(YARD_CENTRE);
      const away = cellCenter(r.story.rescue!.ivo);
      const poses = [...crowd.map((id) => pose(id, yard)), pose('mara', away), pose('cass', yard, false), pose('ivo', yard)];
      if (phase === 'free') r.step(r.ctx(day(DAY + 1, 50), cellCenter(r.story.rescue!.cache))); // out to him: he follows
      const c = r.ctx(day(DAY + 1, 100), yard, { poses });
      const out = r.step(c);
      const scene = out.cues.find((q) => q.kind === 'scene') as Extract<StoryCue, { kind: 'scene' }>;
      expect(scene.id, phase).toBe('rescueHome');
      expect(scene.site!.crowd, phase).toEqual(crowd);
      // The crowd, and Ivo himself, +15; Mara far out in the maze and Cass in her hut, nothing.
      for (const id of [...crowd, 'ivo'] as NpcId[]) expect(r.people.trust[id], `${phase} ${id}`).toBe(40 + CONFIG.TRUST.rescue);
      for (const id of ['mara', 'cass', 'oren'] as NpcId[]) expect(r.people.trust[id], `${phase} ${id}`).toBe(40);
      expect(hasFlag(r.people, F.helped)).toBe(true);
      expect(hasFlag(r.people, F.home)).toBe(true);
      expect(hasFlag(r.people, F.left)).toBe(false);
      expect(r.runner.forecast).toBe(CONFIG.MAP.forecast.rescue);
      expect(r.runner.forecast).toBe(3);
      expect(mapStage(r.runner, false)).toBe(2);
      expect(c.story.rescue).toBeNull();
      expect(isAlive(r.people, 'ivo')).toBe(true);
      // The rescue is done, home: his map tube never opens.
      expect(missionStatus('rescue', r.people.story.flags, DAY + 1)).toBe('done');
      expect(missionStatus('maptube', r.people.story.flags, DAY + 2)).toBe('locked');
      // Everyone whose trust crossed a level with a live special is told, once each (Ewan's, and since Task 13 Bram's
      // resin and Ivo's cache, P4-PF13).
      expect(trustLevel(r.people.trust.ewan)).toBe(2);
      const told = [...crowd, 'ivo' as NpcId]
        .map((id) => SPECIALS[id])
        .filter((s): s is NonNullable<typeof s> => s !== null && s.live && s.level === 2)
        .map((s) => s.label);
      const toasts = out.cues.flatMap((q) => (q.kind === 'toast' ? [q.text] : []));
      expect([...toasts].sort()).toEqual([...told].sort());
      expect(toasts.some((t) => t.includes('Ewan'))).toBe(true);
    }
  });

  describe("Ivo's cache on a home rescue (P4-X22)", () => {
    const label = SPECIALS.ivo!.label;
    /** Brings a carried Ivo home with the player, his trust set first; the toasts the step told. */
    function bringHome(ivoTrust: number, held = false): { toasts: string[]; r: Rig } {
      const r = rig({ rescue: rescueIn('carried') });
      r.people.trust.ivo = ivoTrust;
      if (held) setFlag(r.people, 'special.ivo', 3);
      const yard = cellCenter(YARD_CENTRE);
      const out = r.step(r.ctx(day(DAY, 100), yard, { poses: [pose('ivo', yard)] }));
      expect(scenes(out.cues)).toEqual(['rescueHome']);
      return { toasts: out.cues.flatMap((q) => (q.kind === 'toast' ? [q.text] : [])), r };
    }

    test('a low-trust Ivo brought home unlocks his cache, with one toast', () => {
      const { toasts, r } = bringHome(0);
      expect(trustLevel(r.people.trust.ivo)).toBeLessThan(SPECIALS.ivo!.level);
      expect(hasFlag(r.people, 'special.ivo')).toBe(true);
      expect(toasts.filter((t) => t === label)).toHaveLength(1);
    });

    test('an Ivo whose rescue trust reaches level 2 still toasts his cache once', () => {
      const { toasts, r } = bringHome(CONFIG.TRUST.levels[1]);
      expect(trustLevel(r.people.trust.ivo)).toBeGreaterThanOrEqual(SPECIALS.ivo!.level);
      expect(hasFlag(r.people, 'special.ivo')).toBe(true);
      expect(toasts.filter((t) => t === label)).toHaveLength(1);
    });

    test('an Ivo who already had his cache gets no second toast', () => {
      for (const trust of [0, CONFIG.TRUST.levels[1]]) {
        const { toasts, r } = bringHome(trust, true);
        expect(hasFlag(r.people, 'special.ivo'), `trust ${trust}`).toBe(true);
        expect(toasts, `trust ${trust}`).not.toContain(label);
      }
    });

    test('his own way home unlocks nothing', () => {
      const r = rig({ rescue: rescueIn('cached') });
      const yard = cellCenter(YARD_CENTRE);
      r.step(r.ctx({ day: DAY, phase: 'dawn', t: 1 }, yard), [{ kind: 'dawn', cycle: DAY }]);
      const out = r.step(r.ctx({ day: DAY + 2, phase: 'dawn', t: 1 }, yard), [{ kind: 'dawn', cycle: DAY + 2 }]);
      expect(hasFlag(r.people, F.home)).toBe(true);
      expect(hasFlag(r.people, 'special.ivo')).toBe(false);
      expect(kinds(out.cues, 'toast').map((q) => (q as { text: string }).text)).not.toContain(label);
    });
  });

  test('carried, not yet in the base: nothing is settled', () => {
    const r = rig({ rescue: rescueIn('carried') });
    r.step(r.ctx(day(DAY, LATE), cellCenter(r.story.rescue!.ivo)));
    expect(r.story.rescue!.phase).toBe('carried');
    expect(hasFlag(r.people, F.home)).toBe(false);
  });

  test('leave: Ivo comes home hurt, never dead, his map tube where he lay, -10 with the six only, no forecast yet', () => {
    expect(ABANDON).toEqual(['mara', 'cass', 'oren', 'juno', 'kit', 'rook']);
    const r = rig({ rescue: rescueIn('pinned') });
    setFlag(r.people, F.leave, DAY);
    const c = r.ctx(nightAt(DAY, 1), cellCenter(YARD_CENTRE));
    const ivoCell = r.story.rescue!.ivo;
    const out = r.step(c);
    expect(isAlive(r.people, 'ivo')).toBe(true);
    expect(hasFlag(r.people, 'dead.ivo')).toBe(false);
    for (const flag of [F.hurt, F.left, 'm.rescue.hurt']) expect(r.people.story.flags[flag], flag).toBe(DAY);
    expect(c.story.tube).toEqual({ cell: ivoCell, carried: false });
    expect(hasFlag(r.people, F.left)).toBe(true);
    expect(hasFlag(r.people, F.helped)).toBe(false); // Sol stays silent
    for (const id of ABANDON) expect(r.people.trust[id], id).toBe(40 + CONFIG.TRUST.abandon);
    for (const d of CAST) if (!ABANDON.includes(d.id)) expect(r.people.trust[d.id], d.id).toBe(40);
    expect(r.runner.forecast).toBe(0);
    expect(mapStage(r.runner, false)).toBe(1);
    expect(missionStatus('rescue', r.people.story.flags, DAY)).toBe('done');
    expect(missionStatus('maptube', r.people.story.flags, DAY)).toBe('locked'); // hurt: the map tube opens the morning after
    expect(missionStatus('maptube', r.people.story.flags, DAY + 1)).toBe('open');
    expect(c.story.rescue).toBeNull();
    expect(scenes(out.cues)).toEqual([]);
  });

  test('leave skips the dead among the six', () => {
    const r = rig({ rescue: rescueIn('pinned') });
    setFlag(r.people, 'dead.juno', 10);
    r.step(r.ctx(day(DAY, LATE), cellCenter(YARD_CENTRE)));
    expect(r.people.trust.juno).toBe(40);
    expect(r.people.trust.kit).toBe(40 + CONFIG.TRUST.abandon);
  });
});

describe("Pell's gate", () => {
  test("a left or lost rescue no longer opens it on its own: Pell's forecast comes the morning after his map tube reaches her", () => {
    expect(F.left).toBe('rescue.left');
    expect(F.lost).toBe('rescue.lost');
    for (const flag of [F.left, F.lost, 'rescue.alone']) {
      const people = livePeople(newPeople());
      const runner: RunnerSave = { passedOn: PASSED, best: 24, forecast: 0 };
      setFlag(people, flag, 16);
      expect(pellForecastDue(runner, people, 17), `${flag} alone`).toBe(false);
      setFlag(people, mission('maptube'), 18);
      expect(pellForecastDue(runner, people, 18), `${flag} the same day`).toBe(false);
      expect(pellForecastDue(runner, people, 19), flag).toBe(true);
    }
    const home = livePeople(newPeople());
    home.trust.pell = CONFIG.TRUST.max;
    setFlag(home, F.home, 16);
    expect(pellForecastDue({ passedOn: PASSED, best: 24, forecast: 0 }, home, 30)).toBe(false);
  });

  test('the rescue beats are in the story, with their own ids', () => {
    const ids = makeBeats().map((b) => b.id);
    expect(ids).toContain('rescue');
    expect(ids).not.toContain('forecast');
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('what it says on the screen', () => {
  test('an objective for each phase he is held, and none once it ends', () => {
    const away = cellCenter(startFor(DAY).cell);
    const objectives = (['calling', 'pinned', 'carried', 'cached', 'free'] as const).map((phase) => {
      const r = rig({ rescue: rescueIn(phase) });
      return runBeats(makeRescueBeats(), r.ctx(day(DAY, LATE), away), []).hud.objective;
    });
    for (const text of objectives) expect(text).toEqual(expect.any(String));
    expect(new Set(objectives).size).toBe(objectives.length);
    // The bed is not offered while he is in the cache: the line says why, as the night's job is to stay up for him.
    expect(objectives[3]).toMatch(/\bsleep/i);
    const none = rig();
    expect(runBeats(makeRescueBeats(), none.ctx(day(DAY, 100), away), []).hud.objective).toBeNull();
  });
});

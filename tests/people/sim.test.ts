import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { Phase, TimePoint } from '../../src/core/clock';
import { worldToCell } from '../../src/core/grid';
import { isYard } from '../../src/core/sectors';
import { CAST, npcDef, type NpcDef, type NpcId } from '../../src/people/cast';
import { coverOf } from '../../src/people/cover';
import { ownPace, topPace, walkSeconds } from '../../src/people/gait';
import { scriptFor } from '../../src/people/lines';
import { MEETING_PLACES, placeSpot, type PlaceId } from '../../src/people/places';
import { CYCLE, cycleSeconds, hurtToday, meetingPlace, poseAt, stopsFor, type NpcPose } from '../../src/people/routine';
import { PeopleSim, type MazePose } from '../../src/people/sim';
import { livePeople, newPeople } from '../../src/people/state';
import { caughtLine } from '../../src/people/talk';
import { routeBetween, type Route } from '../../src/people/walkGraph';

// The people as the run sees them (ruling C2): the routine, plus what the player does to it. Nothing here names a
// cell or a metre of the layout: positions come from routes, placeSpot and the yard test.

const { yieldMax: YIELD_MAX, yieldDist: YIELD_DIST } = CONFIG.PEOPLE;
/** Seconds `def` takes over `length` m with time in hand: at their own pace, a stand at both ends. */
const walkTime = (def: NpcDef, length: number): number => walkSeconds(length, ownPace(def));
type Pt = { x: number; z: number };
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.z - b.z);
/** Nobody in the way: the player far outside the base. */
const AWAY: Pt = { x: 1e6, z: 1e6 };

/** The time point `cs` seconds into cycle `day`. */
const PHASES: [Phase, number][] = [['day', CONFIG.DAY], ['dusk', CONFIG.DUSK], ['night', CONFIG.NIGHT], ['dawn', CONFIG.DAWN]];
function at(day: number, cs: number): TimePoint {
  let t = cs;
  for (const [phase, len] of PHASES) {
    if (t < len || phase === 'dawn') return { day, phase, t };
    t -= len;
  }
  throw new Error('unreachable');
}

const posesAt = (tp: TimePoint, seed: number, cuts: Partial<Record<NpcId, number>> = {}, home = false): NpcPose[] =>
  CAST.map((d) => poseAt(d, tp, seed, cuts[d.id] ?? null, 0, home));
const poseOf = (sim: PeopleSim, id: NpcId): NpcPose => sim.poses.find((p) => p.id === id)!;

/** The point `d` m along a route, and how far along it a point on it lies. */
function pointAlong(r: Route, d: number): Pt {
  for (let j = 1; j < r.points.length; j++) {
    const a = r.points[j - 1], b = r.points[j], len = dist(a, b);
    if (d <= len) return { x: a.x + ((b.x - a.x) * d) / len, z: a.z + ((b.z - a.z) * d) / len };
    d -= len;
  }
  return r.points[r.points.length - 1];
}
function distanceAlong(r: Route, p: Pt): number {
  let best = Infinity, at = 0, run = 0;
  for (let j = 1; j < r.points.length; j++) {
    const a = r.points[j - 1], b = r.points[j], len = dist(a, b);
    const f = len === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / (len * len)));
    const q = { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f };
    if (dist(p, q) < best) { best = dist(p, q); at = run + f * len; }
    run += len;
  }
  return at;
}
const yawToward = (from: Pt, to: Pt) => Math.atan2(to.x - from.x, -(to.z - from.z));
const sameAngle = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) < 1e-6;

const SEED = 4;
const DAY = 2;
const BRAM = npcDef('bram');
const WHISPERERS = CAST.filter((d) => d.whisperer);

/** Steps `sim` every `dt` s from cycle second `from` to `to` of DAY, the player where `player` puts them; Bram's poses. */
function walkBram(sim: PeopleSim, from: number, to: number, dt: number, player: (cs: number, bram: NpcPose | null) => Pt) {
  const trace: { cs: number; pose: NpcPose; player: Pt }[] = [];
  let last: NpcPose | null = null;
  for (let cs = from; cs <= to + 1e-9; cs += dt) {
    const p = player(cs, last);
    sim.step(at(DAY, cs), cs === from ? 0 : dt, p);
    last = poseOf(sim, 'bram');
    trace.push({ cs, pose: last, player: p });
  }
  return trace;
}

describe('people on stage (ruling C2, Review Focus 2)', () => {
  test('with nobody in the way the sim is the routine', () => {
    const sim = new PeopleSim(SEED);
    const bad: string[] = [];
    for (let cs = 0; cs <= CYCLE; cs += 5) {
      const tp = at(DAY, cs);
      sim.step(tp, cs === 0 ? 0 : 5, AWAY);
      if (JSON.stringify(sim.poses) !== JSON.stringify(posesAt(tp, SEED))) bad.push(`cs ${cs}`);
    }
    expect(bad).toEqual([]);
    expect(sim.poses.map((p) => p.id)).toEqual(CAST.map((d) => d.id)); // nobody absent with no hook
  });

  test('a walking NPC waits for a player on its path, then walks on; the walk still ends before the next stop', () => {
    const stops = stopsFor(BRAM, DAY, SEED);
    const breakfast = stops[0], next = stops[1].from;
    expect(breakfast).toMatchObject({ from: 0, place: 'cookhouse', activity: 'eat' });
    const route = routeBetween({ place: BRAM.hut, slot: BRAM.hutSlot }, breakfast);
    const spot = placeSpot(breakfast.place, breakfast.slot);
    // The player stands on the middle of the route's longest leg.
    let leg = 1;
    for (let j = 1; j < route.points.length; j++) if (dist(route.points[j - 1], route.points[j]) > dist(route.points[leg - 1], route.points[leg])) leg = j;
    expect(dist(route.points[leg - 1], route.points[leg])).toBeGreaterThan(3);
    const before = route.points.slice(0, leg).reduce((s, p, j) => (j === 0 ? 0 : s + dist(route.points[j - 1], p)), 0);
    const standAt = before + dist(route.points[leg - 1], route.points[leg]) / 2;
    const player = pointAlong(route, standAt);
    const DT = 0.05;
    const free = walkTime(BRAM, route.length); // when he would arrive with nobody in the way

    // The player stands there for 60 s, then goes; the trace runs on past his next stop.
    const trace = walkBram(new PeopleSim(SEED), 0, next + 20, DT, (cs) => (cs <= 60 ? player : AWAY));
    const arrived = trace.find((s) => dist(s.pose, spot) < 1e-6 && s.pose.gait === 'still')!;
    expect(arrived).toBeDefined();
    const still = trace.filter((s) => s.cs < arrived.cs && s.pose.gait === 'still');
    // One wait, of yieldMax s, 0.9–1.2 m short of the player, facing them, idle.
    expect(still.length).toBeGreaterThan(0);
    expect(still.at(-1)!.cs - still[0].cs).toBeGreaterThan(YIELD_MAX - 2 * DT);
    expect(still.at(-1)!.cs - still[0].cs).toBeLessThan(YIELD_MAX + 2 * DT);
    expect(still.every((s, k) => k === 0 || s.cs - still[k - 1].cs < DT * 1.5)).toBe(true);
    for (const s of still) {
      expect(dist(s.pose, player)).toBeGreaterThanOrEqual(YIELD_DIST);
      expect(dist(s.pose, player)).toBeLessThanOrEqual(1.2);
      expect(sameAngle(s.pose.yaw, yawToward(s.pose, player))).toBe(true);
      expect(s.pose.activity).toBe('idle');
      expect(s.pose.place).toBe('cookhouse');
    }
    expect(dist(still[0].pose, still.at(-1)!.pose)).toBeLessThan(1e-9);
    // Then he walks through the player and on, and is at his slot about yieldMax late, long before his next stop.
    const after = trace.filter((s) => s.cs > still.at(-1)!.cs);
    expect(after.some((s) => distanceAlong(route, s.pose) > standAt + 0.5)).toBe(true);
    expect(arrived.cs).toBeGreaterThan(free + YIELD_MAX - 2 * DT);
    expect(arrived.cs).toBeLessThan(free + YIELD_MAX + 2 * DT);
    expect(arrived.cs).toBeLessThan(next);
    // There for 60 s, the player never holds him again, and the wait was for that walk only: from his arrival he is
    // the routine, and he sets off for work on time.
    const late = trace.filter((q) => q.cs >= arrived.cs && JSON.stringify(q.pose) !== JSON.stringify(poseAt(BRAM, at(DAY, q.cs), SEED)));
    expect(late.map((q) => q.cs)).toEqual([]);
    expect(trace.some((q) => q.cs > next && q.pose.gait === 'walk')).toBe(true);

    // A player who keeps stepping in front of him for 60 s holds him two waits at most: he still arrives in time.
    let ahead = AWAY;
    const chased = walkBram(new PeopleSim(SEED), 0, 60, DT, (_cs, bram) =>
      (ahead = bram && bram.gait !== 'still' ? pointAlong(route, distanceAlong(route, bram) + 1.1) : ahead));
    const there = chased.find((s) => dist(s.pose, spot) < 1e-6 && s.pose.gait === 'still')!;
    expect(there).toBeDefined();
    expect(there.cs).toBeGreaterThan(free + YIELD_MAX);
    expect(there.cs).toBeLessThan(free + 2 * YIELD_MAX + 2 * DT);
    expect(there.cs).toBeLessThan(next);
  });

  test('held up on the way to work, nobody is jumped on into their job: the time lost is made up as they stand', () => {
    // Their job (people/work) begins with a moment's stand on the slot, then a walk to its first step: on time they
    // would be off the slot already, so a wait dropped at once on arriving would jump them along that walk.
    const DT = 0.05;
    let cases = 0, madeUp = 0;
    for (const id of ['juno', 'ewan', 'pell', 'lio'] as const) for (const seed of [1, 2, 3]) for (const day of [1, 3, 4]) {
      const def = npcDef(id), stops = stopsFor(def, day, seed), k = stops.findIndex((q) => q.activity === 'work');
      if (k < 1) continue;
      const route = routeBetween(stops[k - 1], stops[k]);
      if (route.length < 5) continue;
      cases++;
      // The player stands on their way, 1.5 m short of the slot, until they have waited and walked on through.
      const player = pointAlong(route, route.length - 1.5), from = stops[k].from, free = walkTime(def, route.length);
      const sim = new PeopleSim(seed);
      let last: NpcPose | null = null, waited = false, lastAt = 0;
      const end = from + free + 45;
      for (let cs = from - 1; cs <= end + 1e-9; cs += DT) {
        lastAt = cs;
        sim.step(at(day, cs), last === null ? 0 : DT, cs < from + free + YIELD_MAX + 1 ? player : AWAY);
        const pose = poseOf(sim, id);
        if (pose.activity === 'idle' && pose.gait === 'still') waited = true;
        if (last) expect(dist(pose, last), `${id} seed ${seed} day ${day} at ${cs.toFixed(2)}`).toBeLessThanOrEqual(topPace(def) * DT + 1e-6);
        // Standing at their work, but not yet where the routine has them by now: still making the wait up.
        if (waited && pose.activity === 'work' && pose.gait === 'still' && JSON.stringify(pose) !== JSON.stringify(poseAt(def, at(day, cs), seed))) madeUp++;
        last = pose;
      }
      expect(waited, `${id} seed ${seed} day ${day} waited`).toBe(true);
      // Long before their next stop they are the routine again.
      expect(last).toEqual(poseAt(def, at(day, lastAt), seed));
    }
    expect(cases).toBeGreaterThan(20);
    expect(madeUp).toBeGreaterThan(0);
  });

  test('one the player has walked up to and faces waits from any side, two waits a walk at most, and is still on time', () => {
    const stops = stopsFor(BRAM, DAY, SEED), spot = placeSpot(stops[0].place, stops[0].slot);
    const sim = new PeopleSim(SEED), DT = 0.05, trace: { cs: number; pose: NpcPose }[] = [];
    let last: NpcPose | null = null;
    for (let cs = 0; cs < stops[1].from; cs += DT) {
      // Hard on his heels all the way, looking at him.
      const p = last ? { x: last.x - Math.sin(last.yaw), z: last.z + Math.cos(last.yaw) } : AWAY;
      sim.step(at(DAY, cs), cs === 0 ? 0 : DT, p, last ? 'bram' : null);
      last = sim.poses.find((q) => q.id === 'bram')!;
      trace.push({ cs, pose: last });
    }
    const arrived = trace.find((s) => dist(s.pose, spot) < 1e-6 && s.pose.gait === 'still')!;
    expect(arrived).toBeDefined();
    const held = trace.filter((s) => s.cs < arrived.cs && s.pose.gait === 'still' && s.pose.activity === 'idle').length * DT;
    expect(held).toBeGreaterThan(YIELD_MAX - 2 * DT);
    expect(held).toBeLessThan(2 * YIELD_MAX + 4 * DT);
  });

  test('nobody waits for a player beside or behind them', () => {
    const route = routeBetween({ place: BRAM.hut, slot: BRAM.hutSlot }, stopsFor(BRAM, DAY, SEED)[0]);
    // Along the route's longest leg, a metre clear of its corners (where a turn can bring a player beside into the way).
    let start = 0, from = 0, to = 0;
    for (let j = 1; j < route.points.length; j++) {
      const len = dist(route.points[j - 1], route.points[j]);
      if (len > to - from) [from, to] = [start, start + len];
      start += len;
    }
    const onLeg = (b: NpcPose) => b.gait === 'walk' && distanceAlong(route, b) > from + 1 && distanceAlong(route, b) < to - 1;
    const DT = 0.05;
    // Close on his heels, 0.5 m back; level with him a little back, 0.6 m to his side.
    const behind = (b: NpcPose) => ({ x: b.x - 0.5 * Math.sin(b.yaw), z: b.z + 0.5 * Math.cos(b.yaw) });
    const beside = (b: NpcPose) => ({ x: b.x + 0.6 * Math.cos(b.yaw) - 0.05 * Math.sin(b.yaw), z: b.z + 0.6 * Math.sin(b.yaw) + 0.05 * Math.cos(b.yaw) });
    for (const near of [behind, beside]) {
      let followed = 0;
      const trace = walkBram(new PeopleSim(SEED), 0, walkTime(BRAM, route.length) + 2, DT, (_cs, b) => (b && onLeg(b) ? (followed++, near(b)) : AWAY));
      expect(followed).toBeGreaterThan(100);
      const bad = trace.filter((q) => JSON.stringify(q.pose) !== JSON.stringify(poseAt(BRAM, at(DAY, q.cs), SEED)));
      expect(bad.map((q) => q.cs)).toEqual([]);
    }
  });

  /** On cycle DAY of SEED, a whisperer whose walk to the meeting takes 40 s or more, and that walk's first stop. */
  function longMeetingWalk(): { def: NpcDef; from: number; place: PlaceId; slot: number } {
    for (const def of WHISPERERS) {
      const stops = stopsFor(def, DAY, SEED), k = stops.findIndex((s) => s.activity === 'meet');
      if (walkTime(def, routeBetween(stops[k - 1], stops[k]).length) >= 40) return { def, ...stops[k] };
    }
    throw new Error('no long walk to the meeting');
  }

  test('after a clock jump every pose equals poseAt', () => {
    const long = longMeetingWalk(), other = WHISPERERS.find((d) => d.id !== long.def.id)!;
    const sim = new PeopleSim(SEED);
    // A wait: the player 1.1 m ahead of the long walker, two seconds into the walk.
    const t0 = long.from + 2;
    sim.step(at(DAY, t0), 0, AWAY);
    const lw = poseOf(sim, long.def.id);
    expect(lw.gait).toBe('walk');
    const player = { x: lw.x + 1.1 * Math.sin(lw.yaw), z: lw.z - 1.1 * Math.cos(lw.yaw) };
    const DT = 0.05;
    let cs = t0;
    for (let k = 0; k < 30; k++) sim.step(at(DAY, (cs += DT)), DT, player);
    expect(poseOf(sim, long.def.id).gait).toBe('still');
    expect(dist(poseOf(sim, long.def.id), poseAt(long.def, at(DAY, cs), SEED))).toBeGreaterThan(1);
    // A cut meeting: the other whisperer, on their way there, turns back.
    expect(poseOf(sim, other.id).activity).toBe('meet');
    sim.cut(other.id, DAY, cs);
    const cutAt = cs;
    sim.step(at(DAY, (cs += DT)), DT, player);
    expect(poseOf(sim, other.id).activity).toBe('work');

    // 30 s on, no wait survives, the cut does; the long walker is still on the same walk.
    cs += 30;
    sim.step(at(DAY, cs), DT, AWAY);
    expect(poseOf(sim, long.def.id)).toMatchObject({ gait: 'walk', activity: 'meet' });
    expect(sim.poses).toEqual(posesAt(at(DAY, cs), SEED, { [other.id]: cutAt }));
    // The next day, at the hour of its meeting, no cut: they all meet.
    const next = at(DAY + 1, long.from + 100);
    sim.step(next, DT, AWAY);
    expect(sim.poses).toEqual(posesAt(next, SEED));
    for (const d of WHISPERERS) expect(poseOf(sim, d.id)).toMatchObject({ activity: 'meet', gait: 'still' });
  });

  test('a cut on someone who is waiting lands at once', () => {
    const long = longMeetingWalk();
    const sim = new PeopleSim(SEED);
    const t0 = long.from + 2;
    sim.step(at(DAY, t0), 0, AWAY);
    const lw = poseOf(sim, long.def.id);
    const player = { x: lw.x + 1.1 * Math.sin(lw.yaw), z: lw.z - 1.1 * Math.cos(lw.yaw) };
    const DT = 0.05;
    let cs = t0;
    for (let k = 0; k < 40; k++) sim.step(at(DAY, (cs += DT)), DT, player);
    const held = poseOf(sim, long.def.id);
    expect(held.gait).toBe('still');
    const meeting = placeSpot(long.place, long.slot);
    sim.cut(long.def.id, DAY, cs);
    // From the cut on he heads back to work, never one step nearer the meeting.
    let last = dist(held, meeting);
    for (let k = 0; k < 100; k++) {
      sim.step(at(DAY, (cs += DT)), DT, player);
      const p = poseOf(sim, long.def.id);
      expect(p.activity).toBe('work');
      expect(dist(p, meeting)).toBeGreaterThanOrEqual(last - 1e-9);
      last = dist(p, meeting);
    }
    // Two seconds out when held, at a walk up from a stand: the couple of metres back to the work he left.
    expect(last).toBeGreaterThan(dist(held, meeting) + 1.5);
    // A second cut that day changes nothing.
    const now = poseOf(sim, long.def.id);
    sim.cut(long.def.id, DAY, cs);
    sim.step(at(DAY, cs), 0, player);
    expect(poseOf(sim, long.def.id)).toEqual(now);
  });

  test('a wait runs on game time: steps that bring no time leave the waiter where they stand', () => {
    const long = longMeetingWalk();
    const sim = new PeopleSim(SEED);
    const t0 = long.from + 2;
    sim.step(at(DAY, t0), 0, AWAY);
    const lw = poseOf(sim, long.def.id);
    const player = { x: lw.x + 1.1 * Math.sin(lw.yaw), z: lw.z - 1.1 * Math.cos(lw.yaw) };
    const DT = 0.05;
    let cs = t0;
    for (let k = 0; k < 20; k++) sim.step(at(DAY, (cs += DT)), DT, player);
    const held = poseOf(sim, long.def.id);
    expect(held.gait).toBe('still');
    // Real seconds pass but the clock does not (time held still): 5 s of steps on the same time point.
    for (let k = 0; k < 100; k++) sim.step(at(DAY, cs), DT, player);
    expect(poseOf(sim, long.def.id)).toEqual(held);
    // The clock goes on: the rest of the wait, then on through the player.
    const waitedBefore = (20 - 1) * DT;
    let left = 0;
    while (poseOf(sim, long.def.id).gait === 'still' && left < 2 * YIELD_MAX) sim.step(at(DAY, (cs += DT)), DT, player), (left += DT);
    expect(left).toBeGreaterThan(YIELD_MAX - waitedBefore - 3 * DT);
    expect(left).toBeLessThan(YIELD_MAX - waitedBefore + 3 * DT);
  });

  test('everyoneHome keeps the runners in the base at noon', () => {
    const sim = new PeopleSim(SEED);
    const noon = at(DAY, 300);
    const runners = CAST.filter((d) => d.gate !== undefined);
    expect(runners.map((d) => d.id)).toEqual(['ivo', 'cass', 'oren']);
    sim.step(noon, 0, AWAY);
    for (const d of runners) expect(poseOf(sim, d.id).onStage).toBe(false);
    sim.everyoneHome = true;
    sim.step(noon, 0, AWAY);
    expect(sim.poses).toEqual(posesAt(noon, SEED, {}, true));
    for (const d of runners) {
      const p = poseOf(sim, d.id);
      expect(p).toMatchObject({ onStage: true, place: `gate${d.gate!}` });
      expect(isYard(worldToCell(p.x, p.z))).toBe(true);
    }
    sim.everyoneHome = false;
    sim.step(noon, 0, AWAY);
    expect(sim.poses).toEqual(posesAt(noon, SEED));
    expect(cycleSeconds(sim.time!)).toBe(300);
  });
});

describe('the whisperers meet and scatter (ruling C4)', () => {
  const COVER = coverOf(newPeople().beds);
  const standingAtMeet = (p: NpcPose) => p.activity === 'meet' && p.gait === 'still';
  /** The first cycle second of `day` when all three stand at the meeting, with 5 s of it left at least. */
  function meetingTime(day: number): number {
    const all = (cs: number) => WHISPERERS.every((d) => standingAtMeet(poseAt(d, at(day, cs), SEED)));
    for (let cs = 300; cs < 450; cs++) if (all(cs) && all(cs + 5)) return cs;
    throw new Error(`no meeting on day ${day}`);
  }
  /** A day of SEED meeting at each meeting place. */
  const DAYS = MEETING_PLACES.map((place) => {
    for (let day = 1; day < 60; day++) if (meetingPlace(SEED, day) === place) return day;
    throw new Error(`no day meets at ${place}`);
  });
  /** The meeting's three slots and their middle; `toward(k)` is a point `k` m from slot 0 on the line through the middle. */
  function huddle(day: number) {
    const slots = [0, 1, 2].map((k) => placeSpot(meetingPlace(SEED, day), k));
    const mid = { x: (slots[0].x + slots[1].x + slots[2].x) / 3, z: (slots[0].z + slots[1].z + slots[2].z) / 3 };
    const ux = (mid.x - slots[0].x) / dist(mid, slots[0]), uz = (mid.z - slots[0].z) / dist(mid, slots[0]);
    return { slots, mid, toward: (k: number): Pt => ({ x: slots[0].x + ux * k, z: slots[0].z + uz * k }) };
  }
  const nearestName = (sim: PeopleSim, p: Pt) =>
    [...WHISPERERS].sort((a, b) => dist(poseOf(sim, a.id), p) - dist(poseOf(sim, b.id), p))[0];

  test('a meeting the player walks up to breaks without trust loss; creeping up and being seen costs each whisperer once', () => {
    for (const day of DAYS) {
      const cs = meetingTime(day), { toward } = huddle(day);
      const st = livePeople(newPeople());
      const trust = { ...st.trust };
      // Walking up in the open, 3 m from the huddle: one curt line from the nearest, and no trust lost.
      const sim = new PeopleSim(SEED);
      sim.step(at(day, cs), 0, AWAY);
      for (const d of WHISPERERS) expect(sim.atMeeting(d.id)).toBe(true);
      const walker = { ...toward(3 + dist(toward(0), huddle(day).mid)), crouched: false };
      const near = nearestName(sim, walker);
      const seen = sim.watch(walker, COVER, st, day);
      expect(seen).toEqual({ toasts: [`${near.name}: ${caughtLine(scriptFor(near.id), day)}`], changes: [] });
      expect(scriptFor(near.id).caught).toContain(caughtLine(scriptFor(near.id), day)); // their own written lines (Task 13b)
      expect(st.trust).toEqual(trust);
      expect(Object.keys(st.story.flags)).toEqual([]);
      for (const d of WHISPERERS) {
        expect(sim.atMeeting(d.id)).toBe(false);
        expect(poseOf(sim, d.id).activity).toBe('work');
      }
      sim.step(at(day, cs + 1), 1, AWAY);
      for (const d of WHISPERERS) expect(poseOf(sim, d.id)).toMatchObject({ activity: 'work', gait: 'walk' });
      expect(sim.watch(walker, COVER, st, day)).toEqual({ toasts: [], changes: [] }); // broken up for the day

      // Creeping up and seen (crouched, 1 m from slot 0: inside watcherClear): each whisperer's trust, once.
      const sim2 = new PeopleSim(SEED);
      sim2.step(at(day, cs), 0, AWAY);
      const creeper = { ...toward(1), crouched: true };
      const caught = sim2.watch(creeper, COVER, st, day);
      const who = nearestName(sim2, creeper);
      expect(caught.toasts).toEqual([`${who.name}: ${caughtLine(scriptFor(who.id), day)}`, 'They saw you creeping up.']);
      expect(caught.changes.map((c) => c.npc)).toEqual(WHISPERERS.map((d) => d.id));
      for (const c of caught.changes) {
        expect(c).toMatchObject({ from: trust[c.npc], to: Math.max(0, trust[c.npc] + CONFIG.TRUST.spied) });
        expect(st.story.flags[`spied.${c.npc}`]).toBe(day);
      }
      // A second sighting the same day costs nothing more: the meeting has broken up, and even one seen afresh (a new
      // sim, the same day) counts `spied` once a day.
      expect(sim2.watch(creeper, COVER, st, day)).toEqual({ toasts: [], changes: [] });
      const after = { ...st.trust };
      const sim3 = new PeopleSim(SEED);
      sim3.step(at(day, cs), 0, AWAY);
      const again = sim3.watch(creeper, COVER, st, day);
      expect(again.toasts).toHaveLength(2);
      expect(again.changes).toEqual([]);
      expect(st.trust).toEqual(after);
    }
    expect(new Set(DAYS.map((d) => meetingPlace(SEED, d))).size).toBe(3);
  });

  test('unseen, nothing happens; on the way to the meeting nobody looks', () => {
    const day = DAYS[0], cs = meetingTime(day);
    const st = livePeople(newPeople());
    const sim = new PeopleSim(SEED);
    sim.step(at(day, cs), 0, AWAY);
    expect(sim.watch({ ...AWAY, crouched: false }, COVER, st, day)).toEqual({ toasts: [], changes: [] });
    for (const d of WHISPERERS) expect(sim.atMeeting(d.id)).toBe(true);
    // Before anyone stands there, a player at the meeting place is seen by no one.
    const early = new PeopleSim(SEED);
    early.step(at(day, 300), 0, AWAY);
    expect(WHISPERERS.some((d) => standingAtMeet(poseOf(early, d.id)))).toBe(false);
    expect(early.watch({ ...huddle(day).mid, crouched: false }, COVER, st, day)).toEqual({ toasts: [], changes: [] });
  });

  test('a dead whisperer takes no spied trust', () => {
    const day = DAYS[0], cs = meetingTime(day), { toward } = huddle(day);
    const gone = WHISPERERS[0].id, left = WHISPERERS.slice(1).map((d) => d.id);
    const st = livePeople(newPeople());
    const trust = { ...st.trust };
    const sim = new PeopleSim(SEED);
    sim.absent = (id) => id === gone;
    sim.step(at(day, cs), 0, AWAY);
    expect(sim.poses.some((p) => p.id === gone)).toBe(false);
    for (const id of left) expect(sim.atMeeting(id)).toBe(true);
    const caught = sim.watch({ ...toward(1), crouched: true }, COVER, st, day);
    expect(caught.toasts).toHaveLength(2);
    expect(caught.toasts[0].startsWith(`${npcDef(gone).name}:`)).toBe(false);
    expect(caught.changes.map((c) => c.npc)).toEqual(left);
    expect(st.trust[gone]).toBe(trust[gone]);
    expect(Object.keys(st.story.flags).sort()).toEqual(left.map((id) => `spied.${id}`).sort());
    for (const id of left) expect(sim.atMeeting(id)).toBe(false);
  });

  test('a breakMeeting reply sends all three off', () => {
    for (const day of DAYS) {
      const cs = meetingTime(day);
      const sim = new PeopleSim(SEED);
      sim.step(at(day, cs), 0, AWAY);
      sim.breakMeeting();
      for (const d of WHISPERERS) expect(sim.atMeeting(d.id)).toBe(false);
      sim.step(at(day, cs + 3), 3, AWAY);
      WHISPERERS.forEach((d, k) => {
        const p = poseOf(sim, d.id);
        expect(p.gait).toBe('walk');
        expect(dist(p, placeSpot(meetingPlace(SEED, day), k))).toBeGreaterThan(1);
      });
    }
  });
});

describe('absence and the maze (lives.ts hooks)', () => {
  const RUNNER = CAST.find((d) => d.gate !== undefined)!;
  /** A second when the runner is out past their gate, standing off stage. */
  const OUT = (() => {
    const away = stopsFor(RUNNER, DAY, SEED).find((s) => s.activity === 'away')!;
    const home = stopsFor(RUNNER, DAY, SEED).find((s) => s.activity === 'idle' && s.from > away.from)!;
    return Math.floor((away.from + home.from) / 2);
  })();
  const IN_MAZE: MazePose = { x: 123.5, z: -7.25, yaw: 1.25, moving: true, speed: 3.6 };

  test('an absent person drops out of the poses', () => {
    const sim = new PeopleSim(SEED);
    const seen: [NpcId, number, number][] = [];
    sim.absent = (id, day, cs) => { seen.push([id, day, cs]); return id === 'bram' || id === 'mara'; };
    sim.step(at(DAY, 100), 0, AWAY);
    expect(sim.poses.map((p) => p.id)).toEqual(CAST.filter((d) => d.id !== 'bram' && d.id !== 'mara').map((d) => d.id));
    expect(seen).toContainEqual(['bram', DAY, 100]);
    // Nobody is absent by default.
    const plain = new PeopleSim(SEED);
    plain.step(at(DAY, 100), 0, AWAY);
    expect(plain.poses.map((p) => p.id)).toContain('bram');
  });

  test('a runner out past their gate stands where mazePose says, on stage, jogging while it moves', () => {
    const sim = new PeopleSim(SEED);
    const asked: [NpcId, number, number][] = [];
    let pose = IN_MAZE;
    sim.mazePose = (id, day, cs) => { asked.push([id, day, cs]); return id === RUNNER.id ? pose : null; };
    sim.step(at(DAY, OUT), 0, AWAY);
    expect(asked).toContainEqual([RUNNER.id, DAY, OUT]);
    const p = poseOf(sim, RUNNER.id);
    expect(p).toMatchObject({ x: IN_MAZE.x, z: IN_MAZE.z, yaw: IN_MAZE.yaw, gait: 'jog', activity: 'away', onStage: true });
    pose = { ...IN_MAZE, moving: false };
    sim.step(at(DAY, OUT + 1), 1, AWAY);
    expect(poseOf(sim, RUNNER.id)).toMatchObject({ x: IN_MAZE.x, z: IN_MAZE.z, gait: 'still', speed: 0, activity: 'away', onStage: true });
    // Stopped at a landmark they look about them; on the run they do not.
    expect(poseOf(sim, RUNNER.id).task).toBe('scan');
    expect(p.task).toBeUndefined();
    // Nobody else is touched.
    expect(poseOf(sim, 'bram')).toEqual(poseAt(npcDef('bram'), at(DAY, OUT + 1), SEED));
  });

  test('with no mazePose a runner out past the gate stays off stage as before', () => {
    const sim = new PeopleSim(SEED);
    sim.step(at(DAY, OUT), 0, AWAY);
    expect(poseOf(sim, RUNNER.id)).toEqual(poseAt(RUNNER, at(DAY, OUT), SEED));
    expect(poseOf(sim, RUNNER.id)).toMatchObject({ activity: 'away', gait: 'still', onStage: false });
    sim.mazePose = () => null;
    sim.step(at(DAY, OUT + 1), 1, AWAY);
    expect(poseOf(sim, RUNNER.id).onStage).toBe(false);
  });

  test('a runner in the maze never waits for the player', () => {
    const sim = new PeopleSim(SEED);
    sim.mazePose = (id) => (id === RUNNER.id ? IN_MAZE : null);
    sim.step(at(DAY, OUT), 0, IN_MAZE);
    const first = poseOf(sim, RUNNER.id);
    sim.step(at(DAY, OUT + 0.1), 0.1, IN_MAZE);
    expect(poseOf(sim, RUNNER.id)).toEqual(first);
    expect(first).toMatchObject({ x: IN_MAZE.x, z: IN_MAZE.z, gait: 'jog', activity: 'away' });
  });

  test('a runner on the run out to the maze stops for nobody', () => {
    // The maze takes them the second they are past their gate (RUNNERS.leave): a wait would land them there late.
    const out = stopsFor(RUNNER, DAY, SEED).find((s) => s.activity === 'away')!;
    const sim = new PeopleSim(SEED), DT = 0.05;
    let inFront = 0;
    for (let cs = out.from; cs <= CONFIG.RUNNERS.leave + 1; cs += DT) {
      const routine = poseAt(RUNNER, at(DAY, cs), SEED);
      // The player stands a metre ahead of them all the way.
      const player = routine.gait === 'still' ? AWAY : { x: routine.x + Math.sin(routine.yaw), z: routine.z - Math.cos(routine.yaw) };
      if (routine.gait !== 'still') inFront++;
      sim.step(at(DAY, cs), cs === out.from ? 0 : DT, player);
      expect(poseOf(sim, RUNNER.id)).toEqual(routine);
    }
    expect(inFront).toBeGreaterThan(100);
  });

  test("a hook does not move a runner on their way out or back, only one out past the gate", () => {
    const sim = new PeopleSim(SEED);
    sim.mazePose = () => IN_MAZE;
    const out = stopsFor(RUNNER, DAY, SEED).find((s) => s.activity === 'away')!;
    sim.step(at(DAY, out.from + 1), 0, AWAY);
    expect(poseOf(sim, RUNNER.id)).toEqual(poseAt(RUNNER, at(DAY, out.from + 1), SEED));
    expect(poseOf(sim, RUNNER.id).x).not.toBe(IN_MAZE.x);
  });

  test("today's hurt person, absent, is not lying at the healer's", () => {
    const hurt = hurtToday(SEED, DAY)!;
    expect(hurt).not.toBeNull();
    const lie = stopsFor(npcDef(hurt), DAY, SEED).find((s) => s.activity === 'hurt')!;
    const cs = lie.from + 60;
    const sim = new PeopleSim(SEED);
    sim.step(at(DAY, cs), 0, AWAY);
    expect(sim.poses.some((p) => p.activity === 'hurt' && p.id === hurt)).toBe(true);
    const gone = new PeopleSim(SEED);
    gone.absent = (id) => id === hurt;
    gone.step(at(DAY, cs), 0, AWAY);
    expect(gone.poses.some((p) => p.activity === 'hurt')).toBe(false);
    expect(gone.poses.some((p) => p.id === hurt)).toBe(false);
  });
});

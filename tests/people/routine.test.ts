import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { BASE_SOLIDS, SPAWN, type BaseBox } from '../../src/core/baseLayout';
import type { Phase, TimePoint } from '../../src/core/clock';
import { worldToCell } from '../../src/core/grid';
import { rngFor } from '../../src/core/rng';
import { isYard } from '../../src/core/sectors';
import { CAST, npcDef, type NpcDef } from '../../src/people/cast';
import { FLYING_END, RUN_FROM, ownPace, paceFor, topPace, walkSeconds } from '../../src/people/gait';
import { MEETING_PLACES, bedOf, lieSpot, placeSpot, type PlaceId } from '../../src/people/places';
import {
  CYCLE, cycleSeconds, hurtToday, meetingPlace, plannedStops, poseAt, stopsFor, type NpcPose, type Stop,
} from '../../src/people/routine';
import { WALK_GRAPH, nodeNear, routeBetween } from '../../src/people/walkGraph';
import { jobFor, type Job } from '../../src/people/work';
import { wreckDay } from '../../src/people/wrecks';

// Where each person is, as a pure function of seed and time (spec §6.3). Nothing here names a cell or a metre of the
// layout: positions come from placeSpot, SPAWN, BASE_SOLIDS and the walk graph; random time points from rngFor(7, 'times').

const { radius: R, pace: PACE, run: RUN, ease: EASE, yieldMax: YIELD_MAX } = CONFIG.PEOPLE;
const EPS = 1e-9;
const SEEDS = [1, 2, 3, 4, 5];
const DAYS = Array.from({ length: 40 }, (_, i) => i + 1);

type Pt = { x: number; z: number };
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.z - b.z);
const pointBox = (p: Pt, b: BaseBox) => Math.hypot(Math.max(b.minX - p.x, 0, p.x - b.maxX), Math.max(b.minZ - p.z, 0, p.z - b.maxZ));
const spotOf = (s: { place: PlaceId; slot: number }) => placeSpot(s.place, s.slot);
/** Where someone rests at a stop: asleep or hurt beside a bed, on it (part 6b: places lieSpot); else on its slot. */
const restOf = (s: { place: PlaceId; slot: number; activity: string }) =>
  ((s.activity === 'sleep' || s.activity === 'hurt') && lieSpot(s.place, s.slot)) || spotOf(s);
/** The fastest `def` ever goes. */
const speedOf = (def: NpcDef) => topPace(def);
/** Everyone is in bed by 100 s into the night, the player's hold-ups allowed for. */
const BED_BY = CONFIG.DAY + CONFIG.DUSK + 100;
/** Everyone is at a meal within this many seconds of setting off for it. */
const MEAL_BY = 60;
/**
 * By when the walk to `stop` must be over, its spare still to come off: `next`, when the stop after begins; bedtime if
 * sooner, for the walk to bed; and for the walk to a meal MEAL_BY s after it began, the spare added back.
 */
const byOf = (stop: Stop, next: number) =>
  stop.activity === 'sleep' ? Math.min(next, BED_BY) : stop.activity === 'eat' ? Math.min(next, stop.from + MEAL_BY + 2 * YIELD_MAX) : next;

/** The distance from `p` to the segment a–b. */
function segmentDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x, dz = b.z - a.z, len2 = dx * dx + dz * dz;
  const f = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / len2));
  return Math.hypot(p.x - (a.x + dx * f), p.z - (a.z + dz * f));
}
/** Whether `p` is somewhere `job` has its person (people/work): on the stop's slot, at a step of a round, or on a walk of one. */
const about = (job: Job, p: Pt): boolean => dist(p, job.slot) < 1e-6 || job.rounds.some((r) =>
  r.stations.some((s) => dist(p, s) < 1e-6)
  || [...r.legs, r.enter, r.leave].some((leg) => leg.points.some((b, k) => k > 0 && segmentDist(p, leg.points[k - 1], b) < 1e-6)));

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

/** Where a day's walking starts: the dawn idle at the hut. */
const startOf = (def: NpcDef): { place: PlaceId; slot: number } => ({ place: def.hut, slot: def.hutSlot });

const RUNNERS = CAST.filter((d) => d.gate !== undefined);
const WHISPERERS = CAST.filter((d) => d.whisperer);
const KIT = npcDef('kit');
const outCell = (def: NpcDef) => worldToCell(placeSpot(`out${def.gate!}`, 0).x, placeSpot(`out${def.gate!}`, 0).z);

/** The nodes reachable along the walk graph from a node. */
function flood(start: number): Set<number> {
  const seen = new Set([start]), queue = [start];
  while (queue.length > 0) for (const n of WALK_GRAPH.adj[queue.shift()!]) if (!seen.has(n)) { seen.add(n); queue.push(n); }
  return seen;
}

/** Everyone's pose at `tp`: the routine plans a newcomer's day before they come (absentAt leaves them out). */
const posesAt = (tp: TimePoint, seed: number): NpcPose[] => CAST.map((d) => poseAt(d, tp, seed));

/**
 * One assertion for a whole sweep: the sweeps below check thousands of samples, and an expect() each made some 300k
 * of them, slow enough to time out under load. Shows the first few failing samples and how many there were.
 */
const none = (bad: readonly string[]) => expect(bad.slice(0, 10), `${bad.length} failing samples`).toEqual([]);

describe('routines (spec §6.3)', () => {
  test('the cycle: day, dusk, night and dawn in one count of seconds', () => {
    expect(CYCLE).toBe(CONFIG.DAY + CONFIG.DUSK + CONFIG.NIGHT + CONFIG.DAWN);
    expect(cycleSeconds({ day: 4, phase: 'day', t: 37 })).toBe(37);
    expect(cycleSeconds({ day: 4, phase: 'dusk', t: 5 })).toBe(CONFIG.DAY + 5);
    expect(cycleSeconds({ day: 4, phase: 'night', t: 0 })).toBe(CONFIG.DAY + CONFIG.DUSK);
    expect(cycleSeconds({ day: 4, phase: 'dawn', t: CONFIG.DAWN })).toBe(CYCLE);
    for (const cs of [0, 1, 599, 600, 659, 660, 809, 810, 825]) expect(cycleSeconds(at(2, cs))).toBe(cs);
  });

  test('routines are deterministic for a seed and time', () => {
    const rng = rngFor(7, 'times');
    for (let k = 0; k < 60; k++) {
      const tp = at(1 + rng.int(40), rng.next() * CYCLE);
      for (const def of CAST) expect(poseAt(def, tp, 3)).toEqual(poseAt(def, { ...tp }, 3));
    }
    let differ = false;
    for (let cs = 0; cs <= CYCLE && !differ; cs += 5) {
      differ = CAST.some((d) => JSON.stringify(poseAt(d, at(3, cs), 1)) !== JSON.stringify(poseAt(d, at(3, cs), 2)));
    }
    expect(differ).toBe(true);
    // A delay holds someone back along their own day: they are where they would have been that much earlier.
    for (const def of CAST) {
      for (const cs of [40, 130, 333, 525, 700]) expect(poseAt(def, at(5, cs), 2, null, 3)).toEqual(poseAt(def, at(5, cs - 3), 2));
    }
  });

  test('every routine stop is reachable on the walk graph from SPAWN', () => {
    const reached = flood(nodeNear(SPAWN.x, SPAWN.z));
    const nodeAt = (p: Pt) => WALK_GRAPH.nodes.findIndex((n) => n.x === p.x && n.z === p.z);
    const seen = new Set<string>();
    for (const seed of SEEDS) for (const day of DAYS) for (const home of [false, true]) for (const def of CAST) {
      for (const s of stopsFor(def, day, seed, home)) seen.add(`${s.place}:${s.slot}`);
    }
    expect(seen.size).toBeGreaterThan(40);
    for (const key of seen) {
      const [place, slot] = key.split(':');
      const node = nodeAt(placeSpot(place as PlaceId, Number(slot)));
      expect(node, key).toBeGreaterThanOrEqual(0);
      expect(reached.has(node), key).toBe(true);
    }
  });

  test('every walk ends before the next stop begins, with time to spare', () => {
    let walks = 0;
    const bad: string[] = [];
    for (const seed of SEEDS) for (const day of DAYS) for (const home of [false, true]) for (const def of CAST) {
      const stops = stopsFor(def, day, seed, home);
      if (stops.length === 0) continue;
      const nextDay = stopsFor(def, day + 1, seed, home);
      stops.forEach((stop, i) => {
        const from = i === 0 ? startOf(def) : stops[i - 1];
        const next = byOf(stop, i + 1 < stops.length ? stops[i + 1].from : CYCLE + nextDay[0].from);
        const where = `${def.id} day ${day} seed ${seed}${home ? ' home' : ''} to ${stop.place} at ${stop.from}`;
        // There is time for it at their fastest...
        const walk = walkSeconds(routeBetween(from, stop).length, speedOf(def)), room = next - stop.from - 2 * YIELD_MAX;
        if (!(walk <= room)) bad.push(`${where}: ${walk} s walk, ${room} s room`);
        // ...and at the pace the routine picks they are there with the spare still in hand: standing on the slot, or,
        // where the stop has a job to it (people/work), about that job, and back on the slot as the stop ends.
        if (next - 2 * YIELD_MAX <= CYCLE) {
          const p = poseAt(def, at(day, next - 2 * YIELD_MAX), seed, null, 0, home);
          const job = jobFor(def, stop);
          if (job === null) {
            if (!(p.gait === 'still' && p.speed === 0 && dist(p, restOf(stop)) < EPS)) bad.push(`${where}: not there ${2 * YIELD_MAX} s before ${next}`);
          } else {
            if (!about(job, p)) bad.push(`${where}: not about their job ${2 * YIELD_MAX} s before ${next}`);
            const last = poseAt(def, at(day, next - 1e-3), seed, null, 0, home);
            if (!(dist(last, spotOf(stop)) < 0.01)) bad.push(`${where}: ${dist(last, spotOf(stop))} m off the slot as the stop ends`);
          }
        }
        walks++;
      });
    }
    none(bad);
    expect(walks).toBeGreaterThan(SEEDS.length * DAYS.length * 2 * 16 * 6);
  });

  test('with time in hand everyone walks at their own pace, up from a stand and down to one; only the late go faster', () => {
    const STEP = 0.1;
    const bad: string[] = [];
    let hurried = 0, legs = 0;
    for (const seed of [1, 2]) for (const day of [1, 2, 7]) for (const def of CAST.filter((d) => d.gate === undefined)) {
      const stops = stopsFor(def, day, seed);
      stops.forEach((stop, i) => {
        const from = i === 0 ? startOf(def) : stops[i - 1];
        const length = routeBetween(from, stop).length;
        if (length < 5 || i + 1 >= stops.length) return;
        legs++;
        const room = byOf(stop, stops[i + 1].from) - stop.from - 2 * YIELD_MAX;
        const late = walkSeconds(length, ownPace(def)) > room;
        if (late) hurried++;
        const where = `${def.id} day ${day} seed ${seed} to ${stop.place}`;
        const gaits = new Set<string>();
        let top = 0, last = 0;
        // The walk itself: once there they stand, or go about the stop's job (people/work), which tests/people/work covers.
        const walk = Math.min(room, walkSeconds(length, paceFor(length, room, ownPace(def), speedOf(def))));
        for (let t = 0; t <= walk; t += STEP) {
          const p = poseAt(def, at(day, stop.from + t), seed);
          // The speed climbs and falls no faster than the ease, from the stand it starts at to the stand it ends at.
          if (Math.abs(p.speed - last) > EASE * STEP + 1e-6) bad.push(`${where}: ${last} to ${p.speed} m/s in ${STEP} s`);
          if (t > 0 && (p.gait === 'still') !== (p.speed === 0)) bad.push(`${where}: ${p.gait} at ${p.speed} m/s`);
          if (p.gait !== 'still') gaits.add(p.gait);
          top = Math.max(top, p.speed);
          last = p.speed;
        }
        // One gait for the whole walk, by its pace: a run only over RUN_FROM.
        if (gaits.size !== 1 || gaits.has('jog') !== top > RUN_FROM) bad.push(`${where}: ${[...gaits].join(' and ')} at ${top} m/s`);
        if (!late && Math.abs(top - ownPace(def)) > 1e-9) bad.push(`${where}: went ${top} m/s with time in hand, own pace ${ownPace(def)}`);
        if (late && !(top > ownPace(def) && top <= speedOf(def) + 1e-9)) bad.push(`${where}: late, went ${top} m/s`);
      });
    }
    none(bad);
    expect(legs).toBeGreaterThan(300);
    // Most walks have time in hand: hurrying is the exception, and it does happen.
    expect(hurried).toBeGreaterThan(0);
    expect(hurried).toBeLessThan(legs / 5);
  });

  test('no NPC ever stands inside a BASE_SOLID', () => {
    // Lying on a bed (part 6b: lift) is lying in its box, which is solid to anyone walking.
    const clear = (p: NpcPose) => p.lift !== undefined || BASE_SOLIDS.every((b) => pointBox(p, b) >= R - EPS);
    const bad: string[] = [];
    // Cycles 1..3, a wreck day and a newcomer's old day, every 2 s; the whisperers' meeting cut on the way in and once there.
    for (const day of [1, 2, 3, 7, 18]) {
      for (let cs = 0; cs <= CYCLE; cs += 2) {
        const tp = at(day, cs);
        for (const def of CAST) {
          for (const cut of def.whisperer ? [null, 304, 330] : [null]) {
            const p = poseAt(def, tp, 7, cut);
            if (p.onStage && !clear(p)) bad.push(`${def.id} day ${day} at ${cs} cut ${cut}: in a solid`);
          }
        }
      }
    }
    // At random moments over days 1..60, everyone on stage is inside the walls, or a runner in the maze cell past its gate.
    const rng = rngFor(7, 'times');
    let onStage = 0;
    for (let k = 0; k < 300; k++) {
      const tp = at(1 + rng.int(60), rng.next() * CYCLE);
      for (const def of CAST) {
        const p = poseAt(def, tp, 7);
        if (!p.onStage) continue;
        onStage++;
        if (!clear(p)) bad.push(`${def.id} at ${JSON.stringify(tp)}: in a solid`);
        const cell = worldToCell(p.x, p.z);
        if (!(isYard(cell) || (def.gate !== undefined && cell === outCell(def)))) bad.push(`${def.id} at ${JSON.stringify(tp)}: outside the walls`);
      }
    }
    none(bad);
    expect(onStage).toBeGreaterThan(1000);
  });

  test('no two NPCs stand on one spot', () => {
    const bad: string[] = [];
    let pairs = 0;
    for (const day of [1, 2, 3, 7, 18]) {
      for (let cs = 0; cs <= CYCLE; cs += 2) {
        const still = posesAt(at(day, cs), 7).filter((p) => p.onStage && p.gait === 'still');
        for (let i = 0; i < still.length; i++) for (let j = i + 1; j < still.length; j++) {
          const d = dist(still[i], still[j]);
          if (!(d >= 0.6)) bad.push(`${still[i].id} and ${still[j].id} day ${day} at ${cs}: ${d} m apart`);
          pairs++;
        }
      }
    }
    none(bad);
    expect(pairs).toBeGreaterThan(10_000); // the sweep did look at people standing together
  });

  test('nobody jumps: from one moment to the next a person moves no faster than they walk', () => {
    const STEP = 0.5;
    const bad: string[] = [];
    for (const def of CAST) {
      for (const cut of def.whisperer ? [null, 304, 330, 380] : [null]) {
        let last: NpcPose | null = null;
        for (const day of [1, 2, 3]) {
          for (let cs = 0; cs <= CYCLE; cs += STEP) {
            const tp = at(day, cs);
            const p = poseAt(def, tp, 7, cut);
            // From the last moment of one day (dawn t 15) to the first of the next is no time at all.
            const dt = cs === 0 ? 0 : STEP;
            // Lying down on a bed from beside it, or getting up (part 6b: lift), puts them on it or off it.
            if (p && last && (p.lift === undefined) === (last.lift === undefined)) {
              const moved = dist(p, last);
              if (!(moved <= speedOf(def) * dt + 1e-6)) bad.push(`${def.id} day ${day} at ${cs} cut ${cut}: ${moved} m in ${dt} s`);
            }
            last = p;
          }
        }
      }
    }
    none(bad);
  });

  test('runners leave at dawn and are home before dusk', () => {
    expect(RUNNERS.map((d) => d.id)).toEqual(['ivo', 'cass', 'oren']); // Mara is the healer now (beta spec §7.8)
    const { leave, back: backAt } = CONFIG.RUNNERS;
    for (const seed of SEEDS) for (const day of DAYS) for (const def of RUNNERS) {
      expect(poseAt(def, at(day, 300), seed).onStage).toBe(false);
      // They stand at their hut as the day begins, then run out, all the way: past their gate, still at a run, at the
      // very second the maze takes them (RUNNERS.leave), with no stop on the way.
      const out = placeSpot(`out${def.gate!}`, def.workSlot);
      const way = routeBetween({ place: def.hut, slot: def.hutSlot }, { place: `out${def.gate!}`, slot: def.workSlot });
      const sets = leave - walkSeconds(way.length, RUN, FLYING_END);
      expect(sets).toBeGreaterThanOrEqual(0);
      expect(poseAt(def, at(day, sets - 0.5), seed)).toMatchObject({ gait: 'still', activity: 'idle', place: def.hut, onStage: true });
      const running = poseAt(def, at(day, (sets + leave) / 2), seed);
      expect(running).toMatchObject({ gait: 'jog', activity: 'away', onStage: true });
      expect(running.speed).toBeCloseTo(RUN, 9);
      const nearly = poseAt(def, at(day, leave - 0.05), seed);
      expect(nearly).toMatchObject({ gait: 'jog', activity: 'away', onStage: true });
      expect(nearly.speed).toBeCloseTo(RUN, 9);
      expect(dist(nearly, out)).toBeLessThan(RUN * 0.05 + 1e-6);
      expect(poseAt(def, at(day, leave), seed)).toMatchObject({ x: out.x, z: out.z, gait: 'still', activity: 'away', onStage: false });
      // Back in from the maze cell past their gate as the runners' day out there ends, at a run from the first step,
      // slowing to a stand at the gate.
      const back = poseAt(def, at(day, backAt + 0.3), seed);
      expect(back).toMatchObject({ gait: 'jog', onStage: true, place: `gate${def.gate!}` });
      expect(back.speed).toBeCloseTo(RUN, 9);
      expect(worldToCell(back.x, back.z)).toBe(outCell(def));
      expect(poseAt(def, at(day, backAt + 4), seed)).toMatchObject({ gait: 'still', speed: 0, activity: 'idle', place: `gate${def.gate!}` });
      for (const tp of [at(day, 560), { day, phase: 'dusk' as const, t: 0 }]) {
        const p = poseAt(def, tp, seed);
        expect(p.onStage).toBe(true);
        expect(isYard(worldToCell(p.x, p.z))).toBe(true);
      }
      // With everyone kept home, a runner stands at their own gate instead.
      const home = poseAt(def, at(day, 300), seed, null, 0, true);
      expect(home.onStage).toBe(true);
      expect(home).toMatchObject({ place: `gate${def.gate!}`, activity: 'work', gait: 'still' });
      expect(dist(home, placeSpot(`gate${def.gate!}`, def.workSlot))).toBeLessThan(EPS);
    }
  });

  test('Kit is at the bell tower when dusk begins', () => {
    for (const seed of SEEDS) for (const day of DAYS) {
      const p = poseAt(KIT, { day, phase: 'dusk', t: 0 }, seed);
      expect(dist(p, placeSpot('bellTower', 0))).toBeLessThanOrEqual(0.5);
      expect(p.activity).toBe('ring');
      expect(p.onStage).toBe(true);
    }
  });

  test('everyone is in bed by night t 100 and up at dawn', () => {
    for (const seed of SEEDS) for (const day of DAYS) {
      const night = posesAt({ day, phase: 'night', t: 100 }, seed);
      expect(night.length).toBeGreaterThanOrEqual(16);
      for (const p of night) {
        // In their own bed (part 6b), lying on it: off stage, but drawn there asleep.
        const def = npcDef(p.id), bed = bedOf(def.hut, def.hutSlot), lie = lieSpot(bed.place, bed.slot)!;
        expect(p, `${p.id} day ${day}`).toMatchObject({ onStage: false, asleep: true, activity: 'sleep', place: bed.place, lift: lie.y, gait: 'still' });
        expect(dist(p, lie)).toBeLessThan(EPS);
      }
      const dawn = posesAt({ day, phase: 'dawn', t: 5 }, seed);
      expect(dawn).toHaveLength(night.length);
      for (const p of dawn) {
        expect(p.onStage).toBe(true);
        expect(p.place).toBe(npcDef(p.id).hut);
      }
    }
  });

  test('the whisperers meet daily in a covered place', () => {
    expect(WHISPERERS.map((d) => d.id)).toEqual(['dace', 'lio', 'wren']);
    for (const seed of SEEDS) {
      for (const day of DAYS) {
        const place = meetingPlace(seed, day);
        expect(MEETING_PLACES).toContain(place);
        WHISPERERS.forEach((def, slot) => {
          const p = poseAt(def, at(day, 400), seed);
          expect(p).toMatchObject({ place, activity: 'meet', gait: 'still', onStage: true });
          expect(dist(p, placeSpot(place, slot))).toBeLessThan(EPS);
        });
      }
      expect(new Set(DAYS.slice(0, 30).map((day) => meetingPlace(seed, day)))).toEqual(new Set(MEETING_PLACES));
    }
  });

  test('a cut meeting sends them off early', () => {
    for (const seed of SEEDS) for (const day of DAYS) {
      const arrived = WHISPERERS.map((def) => {
        const stops = stopsFor(def, day, seed), k = stops.findIndex((s) => s.activity === 'meet');
        // By when the slowest walker would be there (the meeting leaves everyone time in hand).
        return stops[k].from + walkSeconds(routeBetween(stops[k - 1], stops[k]).length, PACE[0]);
      });
      const cutAt = Math.max(...arrived) + 1;
      const tp = at(day, cutAt + 3);
      WHISPERERS.forEach((def, slot) => {
        const spot = placeSpot(meetingPlace(seed, day), slot);
        const uncut = poseAt(def, tp, seed);
        expect(uncut.gait).toBe('still');
        expect(dist(uncut, spot)).toBeLessThan(EPS);
        const cut = poseAt(def, tp, seed, cutAt);
        expect(cut).toMatchObject({ gait: 'walk', activity: 'work', onStage: true });
        expect(dist(cut, spot)).toBeGreaterThan(1);
      });
    }
    // Cut on the way there, they turn back where they stand: no jump at the cut.
    const def = WHISPERERS[2], meet = stopsFor(def, 4, 1).find((s) => s.activity === 'meet')!;
    const cutAt = meet.from + 6;
    const before = poseAt(def, at(4, cutAt - 0.01), 1, cutAt), after = poseAt(def, at(4, cutAt + 0.01), 1, cutAt);
    expect(before.activity).toBe('meet');
    expect(after.activity).toBe('work');
    expect(dist(before, after)).toBeLessThan(0.05);
  });

  test('a newcomer\'s day is planned every day, and never in the cage: whether they are there is absentAt\'s', () => {
    for (const id of ['tove', 'arlo'] as const) {
      const def = npcDef(id);
      for (const seed of SEEDS) {
        expect(stopsFor(def, 5, seed).length, `${id} seed ${seed}`).toBeGreaterThan(0);
        for (const day of [1, 3, 18, 34]) {
          expect(stopsFor(def, day, seed).every((s) => s.place !== 'cage'), `${id} day ${day}`).toBe(true);
          for (let cs = 0; cs <= CYCLE; cs += 5) expect(poseAt(def, at(day, cs), seed).activity).not.toBe('cage');
        }
      }
    }
    expect(stopsFor(npcDef('tove'), 5, 1)).not.toEqual([]);
  });

  test('the work places: Rook goes round three, Sol farms and Bram cuts wood every day, Mara is at the clinic, the hatch on wreck days', () => {
    const rook = npcDef('rook'), ewan = npcDef('ewan'), bram = npcDef('bram'), sol = npcDef('sol'), mara = npcDef('mara');
    for (const seed of SEEDS) {
      // As planned: on a day someone is hurt, their work is a sickbed instead (the hurt tests below).
      const places = (def: NpcDef, day: number) => plannedStops(def, day, seed).filter((s) => s.activity === 'work').map((s) => `${s.place}:${s.slot}`);
      expect(places(rook, 1)).toEqual(['chartHouse:1', 'fields:2', 'workshop:2']);
      // The fields are Sol's every day (beta spec §7.8); Bram, cut before the test, has only the forest left.
      for (const day of [1, 2, 3, 4]) {
        expect(places(sol, day)).toEqual(['fields:0']);
        expect(places(bram, day)).toEqual(['forestEdge:0']);
        expect(places(mara, day)).toEqual(['healer:0']);
      }
      // Day 7: Rook and Ewan carry in a wreck's stores to the crates by the hatch, from 100 to 180, then go to their own work.
      expect(places(rook, 7)).toEqual(['cage:1', 'chartHouse:1', 'fields:2', 'workshop:2']);
      expect(places(ewan, 7)).toEqual(['cage:2', 'workshop:0']);
      for (const [def, slot] of [[rook, 1], [ewan, 2]] as const) {
        const p = poseAt(def, at(7, 170), seed);
        expect(p).toMatchObject({ place: 'cage', activity: 'work', gait: 'still' });
        expect(dist(p, placeSpot('cage', slot))).toBeLessThan(EPS);
        expect(poseAt(def, at(7, 200), seed).place).not.toBe('cage');
      }
    }
  });
});

describe('the hurt at the healer\'s (Task 11)', () => {
  /** When `def` stands still after a cut at `cutAt`: the first sample, every STEP s, at which they stand once more. */
  const STEP = 0.25;
  function afterCut(def: NpcDef, day: number, seed: number, cutAt: number): { arrived: number; jump: string | null } {
    let last = poseAt(def, at(day, cutAt), seed, cutAt);
    for (let t = cutAt + STEP; t < CYCLE; t += STEP) {
      const p = poseAt(def, at(day, t), seed, cutAt);
      const moved = dist(p, last);
      if (!(moved <= speedOf(def) * STEP + 1e-6)) return { arrived: t, jump: `${moved.toFixed(2)} m in ${STEP} s at ${t}` };
      if (p.gait === 'still' && t > cutAt + STEP) return { arrived: t, jump: null };
      last = p;
    }
    return { arrived: CYCLE, jump: null };
  }

  test("the hurt NPC lies at the healer's until bandaged", () => {
    const seed = 4, day = 2;
    const id = hurtToday(seed, day);
    expect(id).not.toBeNull();
    const def = npcDef(id!);
    const noon = poseAt(def, at(day, 300), seed);
    // On the cot at the room's end (part 6b), up on its mattress, feet at its foot.
    expect(noon).toMatchObject({ activity: 'hurt', place: 'healerCots', gait: 'still', onStage: true, lift: lieSpot('healerCots', 1)!.y });
    expect(noon.asleep).toBeUndefined();
    expect(dist(noon, lieSpot('healerCots', 1)!)).toBeLessThan(EPS);
    // The lie falls forward along the way they face (render/characters 'lie'): their whole length, LIE m of it, lies on
    // the cot (one solid box) and in no wall.
    const LIE = 1.6;
    const cot = BASE_SOLIDS.filter((b) => pointBox(noon, b) === 0);
    expect(cot).toHaveLength(1);
    for (let d = 0; d <= LIE; d += 0.1) {
      const p = { x: noon.x + Math.sin(noon.yaw) * d, z: noon.z - Math.cos(noon.yaw) * d };
      expect(pointBox(p, cot[0]), `${d.toFixed(1)} m along`).toBe(0);
    }
    // Their work stops became one hurt stop, from the first one's time to supper; the rest of the day is as planned.
    const plan = plannedStops(def, day, seed), stops = stopsFor(def, day, seed);
    const work = plan.filter((s) => s.activity === 'work');
    expect(work.length).toBeGreaterThan(0);
    expect(stops.filter((s) => s.activity === 'work')).toEqual([]);
    expect(stops.filter((s) => s.activity === 'hurt')).toEqual([{ from: work[0].from, place: 'healerCots', slot: 1, activity: 'hurt' }]);
    expect(stops.filter((s) => s.activity !== 'hurt')).toEqual(plan.filter((s) => s.activity !== 'work'));
    // Bandaged at noon, they are back at the work of that hour.
    const cutAt = 300;
    const resumed = [...work].reverse().find((s) => s.from <= cutAt)!;
    const back = poseAt(def, at(day, afterCut(def, day, seed, cutAt).arrived + 1), seed, cutAt);
    expect(back).toMatchObject({ activity: 'work', gait: 'still', place: resumed.place });
    expect(dist(back, placeSpot(resumed.place, resumed.slot))).toBeLessThan(EPS);
    // Unbandaged, supper ends it.
    const supper = stops.find((s) => s.activity === 'eat' && s.from > work[0].from)!;
    expect(poseAt(def, at(day, supper.from - 1), seed).activity).toBe('hurt');
    expect(poseAt(def, at(day, supper.from + 1), seed).activity).toBe('eat');
    // Nobody else's day changes.
    for (const other of CAST.filter((d) => d.id !== id)) expect(stopsFor(other, day, seed), other.id).toEqual(plannedStops(other, day, seed));
    // Nobody is hurt on days 1 and 3, nor any day but every third from day 2.
    for (const s of SEEDS) {
      expect(hurtToday(s, 1)).toBeNull();
      expect(hurtToday(s, 3)).toBeNull();
      for (const d of CAST) for (const k of [1, 3]) expect(stopsFor(d, k, s)).toEqual(plannedStops(d, k, s));
    }
    // Over days 1..60: a person at work in the base, never Juno, a runner, a whisperer or a newcomer; not Rook or Ewan on a wreck day.
    const picked = new Set<string>();
    for (const s of SEEDS) {
      for (let d = 1; d <= 60; d++) {
        const h = hurtToday(s, d);
        expect(h === null, `seed ${s} day ${d}`).toBe(d % 3 !== 2);
        if (h === null) continue;
        expect(hurtToday(s, d)).toBe(h);
        const hd = npcDef(h);
        expect(h).not.toBe('juno');
        expect(hd.gate, h).toBeUndefined();
        expect(hd.whisperer, h).toBeUndefined();
        expect(hd.arrivesOn, `${h} day ${d}`).toBeUndefined();
        expect(['tove', 'arlo']).not.toContain(h);
        if (wreckDay(d)) expect(['rook', 'ewan']).not.toContain(h);
        picked.add(h);
      }
    }
    expect(picked.size).toBeGreaterThan(4);
  });

  test('a walk from a cut ends before the next stop begins, with time to spare: the bandaged, and the whisperers cut mid-meeting', () => {
    const SPARE = 2 * YIELD_MAX;
    const bad: string[] = [];
    let cases = 0;
    /**
     * After a cut at `cutAt` they walk on unbroken, and once standing again are SPARE s or more from setting off for the
     * stop after: still standing there, or (back at work) about their job at that same stop.
     */
    const check = (def: NpcDef, day: number, seed: number, cutAt: number) => {
      const { arrived, jump } = afterCut(def, day, seed, cutAt);
      const where = `${def.id} day ${day} seed ${seed} cut at ${cutAt.toFixed(1)}`;
      if (jump) bad.push(`${where}: jumped ${jump}`);
      const there = poseAt(def, at(day, arrived), seed, cutAt), later = poseAt(def, at(day, arrived + SPARE - STEP), seed, cutAt);
      // (Someone hurt goes back to the work their day had planned: the day's own stops no longer hold it.)
      const stop = [...stopsFor(def, day, seed), ...plannedStops(def, day, seed)].find((q) => q.place === there.place && q.activity === there.activity);
      const job = stop ? jobFor(def, stop) : null;
      const stays = later.place === there.place && later.activity === there.activity
        && (job ? about(job, later) : later.gait === 'still' && dist(there, later) < EPS);
      if (!stays) bad.push(`${where}: stood ${there.place} from ${arrived}, off again before ${SPARE} s`);
      cases++;
    };
    for (const seed of SEEDS) {
      for (let day = 2; day <= 59; day += 3) {
        const id = hurtToday(seed, day);
        if (!id) continue;
        const def = npcDef(id), hurt = stopsFor(def, day, seed).find((s) => s.activity === 'hurt')!;
        const end = stopsFor(def, day, seed).find((s) => s.from > hurt.from)!.from;
        // Bandaged on the way there, the moment they lie down, and through the day to the last seconds before supper.
        for (let cutAt = hurt.from + 5; cutAt < end; cutAt += 23) check(def, day, seed, cutAt);
        check(def, day, seed, end - 1);
      }
      for (const day of [1, 4, 9, 16]) {
        for (const def of WHISPERERS) {
          const stops = stopsFor(def, day, seed), k = stops.findIndex((s) => s.activity === 'meet');
          for (let cutAt = stops[k].from + 2; cutAt < stops[k + 1].from; cutAt += 29) check(def, day, seed, cutAt);
        }
      }
    }
    none(bad);
    expect(cases).toBeGreaterThan(300);
  });
});

import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { BASE_PROPS, BASE_SOLIDS, TREES, WALKIN_HOUSES, footprint, roomAt, type BaseBox } from '../../src/core/baseLayout';
import type { Phase, TimePoint } from '../../src/core/clock';
import { CAST, type NpcDef } from '../../src/people/cast';
import { DUTY_WITH, FIXED_STATIONS, REPAIRS, RESIN_TREES, stationSpot, type StationId } from '../../src/people/duties';
import { ownPace } from '../../src/people/gait';
import { PLACE_IDS, placeSpot, type PlaceId } from '../../src/people/places';
import { CYCLE, plannedStops, poseAt, type NpcPose } from '../../src/people/routine';
import { segmentClear } from '../../src/people/walkGraph';
import { BELL_TOLLS, REACH, TASK_BEATS, TASK_SECONDS, beatIn, jobFor, layOut, momentAt, workMotion, type Job, type Leg, type Moment, type Round, type Task, type WorkStop } from '../../src/people/work';

// What people do at their work (people/work): a round of steps at things that stand in the base, fitted whole into the
// stop's time, from the stop's slot and back to it.

const { radius: R, ease: EASE } = CONFIG.PEOPLE;
const EPS = 1e-9;

type Pt = { x: number; z: number };
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.z - b.z);
const pointBox = (p: Pt, b: BaseBox) => Math.hypot(Math.max(b.minX - p.x, 0, p.x - b.maxX), Math.max(b.minZ - p.z, 0, p.z - b.maxZ));
const none = (bad: string[]) => expect(bad.slice(0, 12)).toEqual([]);

const PHASES: [Phase, number][] = [['day', CONFIG.DAY], ['dusk', CONFIG.DUSK], ['night', CONFIG.NIGHT], ['dawn', CONFIG.DAWN]];
function at(day: number, cs: number): TimePoint {
  let t = cs;
  for (const [phase, len] of PHASES) {
    if (t < len || phase === 'dawn') return { day, phase, t };
    t -= len;
  }
  throw new Error('unreachable');
}

/** Every job anyone has: each person's stops at work, at the watch and at the bell, over forty days of two worlds. */
interface Had {
  def: NpcDef;
  stop: WorkStop;
  job: Job;
}
const JOBS: Had[] = (() => {
  const out = new Map<string, Had>();
  for (const seed of [1, 2]) for (let day = 1; day <= 40; day++) for (const def of CAST) {
    for (const stop of plannedStops(def, day, seed)) {
      const job = jobFor(def, stop);
      if (job) out.set(`${def.id}|${stop.place}|${stop.slot}|${stop.activity}`, { def, stop: { place: stop.place, slot: stop.slot, activity: stop.activity }, job });
    }
  }
  return [...out.values()];
})();
const name = (h: Had) => `${h.def.id} at ${h.stop.place} (${h.stop.activity})`;
const legsOf = (r: Round): Leg[] => [...r.legs, r.enter, r.leave];
const jobOf = (id: string, place: PlaceId, activity = 'work'): Job => {
  const h = JOBS.find((j) => j.def.id === id && j.stop.place === place && j.stop.activity === activity);
  if (!h) throw new Error(`${id} has no job at ${place}`);
  return h.job;
};

/** Where the newcomer stands to do a duty's tasks: the fixed stations, each resin tree's and every repair. */
const NEWCOMER: Pt[] = [
  ...FIXED_STATIONS.map((id) => stationSpot(id, 1, 1, 0)),
  ...RESIN_TREES.map((_, day) => stationSpot('resin', day, 1, 0)),
  ...REPAIRS,
];

describe('the jobs', () => {
  test('Tamsin serves after stirring, keeping the existing job clock', () => {
    const stations = jobOf('tamsin', 'cookhouse').rounds[0].stations;
    expect(stations.map(s => s.task)).toEqual(['gather', 'pound', 'bench', 'bench']);
    expect(stations.map(s => s.action)).toEqual(['fetch', 'prep', 'stir', 'serve']);
  });

  test('Hollis braces, saws and uses the wheel without changing the stop lengths', () => {
    const stations = jobOf('hollis', 'workshop').rounds[0].stations;
    expect(stations.map(s => [s.task, s.goes])).toEqual([['bench', 3], ['pound', 3], ['bench', 2]]);
    expect(stations.map(s => s.action)).toEqual(['fit', 'saw', 'wheel']);
  });

  test('action tags are local to each station, including after a jump, interruption or short stop', () => {
    const job = jobOf('tamsin', 'cookhouse'), line = layOut(job, 90, 1.5);
    const m: Moment = { x: 0, z: 0, yaw: 0, speed: 0, task: null, since: 0 };
    const i = line.stretches.findIndex(s => s.task === 'pound');
    const prep = line.stretches[i - 1].end + 0.6;
    expect(momentAt(line, prep, 1.5, m).action).toBe('prep');
    expect(momentAt(line, line.stretches[i].end + 0.05, 1.5, m).action).toBeUndefined();
    expect(momentAt(line, line.stretches[i + 1].end + 0.05, 1.5, m).action).toBe('stir');
    expect(momentAt(layOut(job, 1, 1.5), 0.2, 1.5, m).action).toBeUndefined();
    expect(momentAt(layOut(job, 90, 1.5), prep, 1.5, m).action).toBe('prep');
    expect(momentAt(line, 100, 1.5, m).action).toBeUndefined();
  });

  test('the cook, the healer and the mender work inside, in through the door from their slots (part 6b)', () => {
    for (const [id, place, house] of [['tamsin', 'cookhouse', 'cookhouse'], ['mara', 'healer', 'healer'], ['hollis', 'workshop', 'workshop']] as const) {
      const job = jobOf(id, place), room = WALKIN_HOUSES.findIndex((h) => h.id === house);
      expect(roomAt(job.slot.x, job.slot.z), `${id}'s slot`).toBe(-1);
      for (const round of job.rounds) {
        for (const st of round.stations) expect(roomAt(st.x, st.z), `${id}'s step`).toBe(room);
        // Every walk clear of the walls and the furniture: in and out by the door.
        for (const leg of legsOf(round)) for (let i = 1; i < leg.points.length; i++) {
          const a = leg.points[i - 1], b = leg.points[i];
          expect(segmentClear(a.x, a.z, b.x, b.z), `${id}'s walk`).toBe(true);
        }
      }
    }
    // The cook's hands at her pot and her table hold the ladle; at her board, the knife (people/held).
    const tamsin = jobOf('tamsin', 'cookhouse').rounds[0].stations.map((st) => st.task);
    expect(tamsin).toEqual(['gather', 'pound', 'bench', 'bench']);
  });

  test('everyone with a duty in the base has a job at their work, and nobody else is given one', () => {
    const has = (id: string, place: PlaceId) => JOBS.some((j) => j.def.id === id && j.stop.place === place && j.stop.activity === 'work');
    for (const [id, place] of [
      ['sol', 'fields'], ['bram', 'forestEdge'], ['wren', 'fields'], ['dace', 'forestEdge'], ['ewan', 'workshop'], ['lio', 'workshop'],
      ['tamsin', 'cookhouse'], ['tove', 'cookhouse'], ['mara', 'healer'], ['fen', 'pen'], ['arlo', 'pen'], ['pell', 'chartHouse'],
      ['kit', 'bellTower'], ['rook', 'chartHouse'], ['rook', 'fields'], ['rook', 'workshop'], ['rook', 'cage'], ['ewan', 'cage'],
    ] as const) expect(has(id, place), `${id} at ${place}`).toBe(true);
    // The lookout's watch and her bell are jobs too; the runners and Juno, who gave the clinic up to Mara, have none.
    expect(JOBS.filter((j) => j.stop.activity !== 'work').map(name).sort()).toEqual(['kit at bellTower (ring)', 'kit at bellTower (watch)']);
    for (const def of CAST.filter((d) => d.gate !== undefined || d.duty === 'none' || d.work === 'campfire')) {
      expect(JOBS.some((j) => j.def === def), def.id).toBe(false);
    }
    expect(CAST.filter((d) => d.work === 'campfire').map((d) => d.id)).toEqual(['juno']);
    // Bram, whose fields are Sol's, works only the forest now; Sol never sits out the day at the fire.
    expect(has('bram', 'fields')).toBe(false);
    expect(has('sol', 'campfire')).toBe(false);
    // The same job each time it is asked for: nothing is built on a frame.
    for (const h of JOBS) expect(jobFor(h.def, h.stop)).toBe(h.job);
  });

  test('every step stands clear of everything solid, and every walk between steps is a clear one', () => {
    const bad: string[] = [];
    let steps = 0, walks = 0;
    for (const h of JOBS) for (const round of h.job.rounds) {
      for (const s of round.stations) {
        steps++;
        if (!BASE_SOLIDS.every((b) => pointBox(s, b) >= R - EPS)) bad.push(`${name(h)}: a step at ${s.x.toFixed(2)}, ${s.z.toFixed(2)} is in something solid`);
      }
      for (const leg of legsOf(round)) for (let i = 1; i < leg.points.length; i++) {
        walks++;
        const a = leg.points[i - 1], b = leg.points[i];
        if (!segmentClear(a.x, a.z, b.x, b.z, R - 1e-6)) bad.push(`${name(h)}: the walk ${a.x.toFixed(2)}, ${a.z.toFixed(2)} to ${b.x.toFixed(2)}, ${b.z.toFixed(2)} is not clear`);
      }
    }
    none(bad);
    expect(steps).toBeGreaterThan(40);
    expect(walks).toBeGreaterThan(60);
  });

  test('a round is a closed one: each walk begins where the step before stands and ends where the next does', () => {
    for (const h of JOBS) for (const round of h.job.rounds) {
      const { stations, legs, enter, leave } = round, n = stations.length;
      const ends = (leg: Leg, a: Pt, b: Pt) => {
        expect(dist(leg.points[0], a), name(h)).toBeLessThan(EPS);
        expect(dist(leg.points[leg.points.length - 1], b), name(h)).toBeLessThan(EPS);
      };
      expect(legs).toHaveLength(n);
      stations.forEach((s, k) => ends(legs[k], s, stations[(k + 1) % n]));
      ends(enter, h.job.slot, stations[0]);
      ends(leave, stations[n - 1], h.job.slot);
    }
  });

  test('nobody works on a spot where the newcomer does a duty', () => {
    const bad: string[] = [];
    for (const h of JOBS) for (const round of h.job.rounds) for (const s of round.stations) {
      for (const q of NEWCOMER) if (dist(s, q) < 1.4) bad.push(`${name(h)}: a step ${dist(s, q).toFixed(2)} m from a station of the newcomer's`);
    }
    none(bad);
  });

  test('the fields are worked from their edges: no step and no walk lies among the rows', () => {
    const f1 = footprint(BASE_PROPS.find((q) => q.id === 'field1')!);
    // Inside the plot by more than the working edge's 0.6 m is among the rows.
    const among = (p: Pt) => p.x > f1.minX + 0.61 && p.x < f1.maxX - 0.61 && p.z > f1.minZ + 0.61 && p.z < f1.maxZ - 0.61;
    for (const id of ['sol', 'wren']) {
      const job = jobOf(id, 'fields');
      for (const round of job.rounds) {
        for (const s of round.stations) expect(among(s), `${id}'s step`).toBe(false);
        for (const leg of legsOf(round)) for (let i = 1; i < leg.points.length; i++) {
          for (let f = 0; f <= 1; f += 0.05) {
            const a = leg.points[i - 1], b = leg.points[i];
            expect(among({ x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f }), `${id}'s walk`).toBe(false);
          }
        }
      }
    }
  });

  test('the woodcutters gather under trees that are there, and only the hand carries to the woodpile', () => {
    // A bend's reach off the bark (work REACH.foot): the head clears the trunk as they stoop.
    const underTree = (s: Pt) => TREES.some((t) => Math.abs(dist(s, t) - (t.r + REACH.foot)) < 1e-6);
    const bram = jobOf('bram', 'forestEdge'), dace = jobOf('dace', 'forestEdge');
    for (const job of [bram, dace]) {
      const [, ...trees] = job.rounds[job.rounds.length - 1].stations;
      expect(trees).toHaveLength(2);
      for (const s of trees) {
        expect(underTree(s)).toBe(true);
        expect(s.task).toBe('gather');
      }
    }
    expect(bram.rounds).toHaveLength(1);
    expect(dace.rounds).toHaveLength(2);
    const pile = stationSpot('woodpile', 1, 1, 0), far = dace.rounds[0].stations.filter((s) => s.far);
    expect(far).toHaveLength(1);
    expect(dist(far[0], pile)).toBeLessThan(4);
    // The two keep to their own sides of the edge.
    const xs = (job: Job) => job.rounds[job.rounds.length - 1].stations.slice(1).map((s) => s.x);
    expect(Math.min(...xs(bram))).toBeGreaterThan(Math.max(...xs(dace)));
  });
});

describe('a job laid out over its stop', () => {
  const moment = (): Moment => ({ x: 0, z: 0, yaw: 0, speed: 0, task: null, since: 0 });
  const LOOPS = JOBS.filter((h) => !h.job.once);

  test('starts on the slot, ends on it as the time ends, and never jumps on the way', () => {
    const STEP = 0.05;
    const bad: string[] = [];
    let moved = 0;
    for (const h of LOOPS) for (const seconds of [47, 120, 233.7, 380]) {
      const pace = ownPace(h.def), line = layOut(h.job, seconds, pace), { slot } = h.job;
      const first = momentAt(line, 0, pace, moment());
      if (dist(first, slot) > EPS) bad.push(`${name(h)} ${seconds} s: starts ${dist(first, slot)} m off the slot`);
      let last = first, lastSpeed = first.speed;
      for (let t = STEP; t <= seconds + 1e-9; t += STEP) {
        const m = momentAt(line, t, pace, moment());
        const d = dist(m, last);
        if (d > pace * STEP + 1e-6) bad.push(`${name(h)} ${seconds} s at ${t.toFixed(2)}: ${d.toFixed(3)} m in ${STEP} s`);
        if (Math.abs(m.speed - lastSpeed) > EASE * STEP + 1e-6) bad.push(`${name(h)} ${seconds} s at ${t.toFixed(2)}: ${lastSpeed} to ${m.speed} m/s`);
        if (m.task !== null && m.speed !== 0) bad.push(`${name(h)} ${seconds} s at ${t.toFixed(2)}: ${m.task} at ${m.speed} m/s`);
        if (m.speed > pace + 1e-9) bad.push(`${name(h)}: ${m.speed} m/s, over their pace`);
        moved += d;
        last = m;
        lastSpeed = m.speed;
      }
      const end = momentAt(line, seconds, pace, moment());
      if (dist(end, slot) > 1e-6) bad.push(`${name(h)} ${seconds} s: ends ${dist(end, slot)} m off the slot`);
      const after = momentAt(line, seconds + 30, pace, moment());
      if (dist(after, slot) > 1e-6 || after.speed !== 0) bad.push(`${name(h)} ${seconds} s: not standing on the slot afterwards`);
    }
    none(bad);
    expect(moved).toBeGreaterThan(500);
  });

  test('every step is whole goes of its task, and the time left over is a short stand at the slot first', () => {
    for (const h of LOOPS) for (const seconds of [120, 233.7, 380]) {
      const line = layOut(h.job, seconds, ownPace(h.def));
      const { stretches } = line;
      if (stretches.length === 1) continue; // too short for a round: the next test
      let from = 0;
      const shortest = Math.min(...h.job.rounds.flatMap((r) => r.stations.map((s) => TASK_SECONDS[s.task])));
      stretches.forEach((s, i) => {
        const lasts = s.end - from;
        if (s.leg === null && i === 0 && s.task === 'rest' && s.at!.x === h.job.slot.x && s.at!.z === h.job.slot.z) {
          // The stand before they begin: less than one go of anything they do.
          expect(lasts, name(h)).toBeLessThan(shortest + 1e-9);
        } else if (s.leg === null && Number.isFinite(s.end)) {
          const goes = lasts / TASK_SECONDS[s.task];
          expect(Math.abs(goes - Math.round(goes)), `${name(h)}: ${lasts} s of ${s.task}`).toBeLessThan(1e-6);
          expect(Math.round(goes), name(h)).toBeGreaterThanOrEqual(1);
        }
        from = s.end;
      });
      // The last walk ends as the stop does.
      expect(stretches[stretches.length - 2].end).toBeCloseTo(seconds, 6);
    }
  });

  test('with more time they go round more often, and with too little for a round they stand at the slot at their task', () => {
    const tasksAt = (h: Had, seconds: number): Task[] => {
      const pace = ownPace(h.def), line = layOut(h.job, seconds, pace), out: Task[] = [];
      for (let t = 0.01; t < seconds; t += 0.5) {
        const m = momentAt(line, t, pace, moment());
        if (m.task && out[out.length - 1] !== m.task) out.push(m.task);
      }
      return out;
    };
    const fen = JOBS.find((j) => j.def.id === 'fen')!;
    expect(layOut(fen.job, 400, ownPace(fen.def)).stretches.length).toBeGreaterThan(layOut(fen.job, 100, ownPace(fen.def)).stretches.length);
    for (const h of LOOPS) {
      for (const seconds of [0, -5, 4]) {
        const pace = ownPace(h.def), line = layOut(h.job, seconds, pace);
        expect(line.stretches).toHaveLength(1);
        const m = momentAt(line, 2, pace, moment());
        expect(dist(m, h.job.slot), name(h)).toBeLessThan(EPS);
        expect(m.task).toBe(h.job.idle);
        expect(m.speed).toBe(0);
      }
      // Given the whole working day, everything in the round is done.
      const all = new Set(h.job.rounds[0].stations.map((s) => s.task));
      const done = new Set(tasksAt(h, 380));
      for (const task of all) expect(done.has(task), `${name(h)}: ${task}`).toBe(true);
    }
  });

  test('the hand at the forest carries to the woodpile only when the stop is long enough for the walk', () => {
    const dace = JOBS.find((j) => j.def.id === 'dace' && j.stop.place === 'forestEdge')!;
    const pile = stationSpot('woodpile', 1, 1, 0), pace = ownPace(dace.def);
    const reaches = (seconds: number): boolean => {
      const line = layOut(dace.job, seconds, pace);
      for (let t = 0; t < seconds; t += 1) if (dist(momentAt(line, t, pace, moment()), pile) < 4) return true;
      return false;
    };
    expect(reaches(60)).toBe(false);
    expect(reaches(380)).toBe(true);
    // Short of the haul's time they still work the trees.
    const short = layOut(dace.job, 60, pace);
    expect(short.stretches.length).toBeGreaterThan(1);
  });

  test('the bell: a pull facing the tower to each toll, the rope down as the bell sounds, then she turns to watch', () => {
    const ring = JOBS.find((j) => j.stop.activity === 'ring')!;
    expect(ring.job.once).toBe(true);
    const pace = ownPace(ring.def), line = layOut(ring.job, 50, pace), slot = placeSpot('bellTower', 0);
    // The tolls are a pull apart, and the first leaves time to reach for the rope.
    expect(TASK_BEATS.ring).toHaveLength(1);
    for (let k = 1; k < BELL_TOLLS.length; k++) expect(BELL_TOLLS[k] - BELL_TOLLS[k - 1]).toBe(TASK_SECONDS.ring);
    const lead = BELL_TOLLS[0] - TASK_BEATS.ring[0];
    expect(lead).toBeGreaterThan(0);
    // A moment standing at the rope, then the pulls: at each toll she is that pull's beat into it.
    expect(momentAt(line, lead / 2, pace, moment())).toMatchObject({ x: slot.x, z: slot.z, yaw: slot.yaw, speed: 0, task: 'rest' });
    BELL_TOLLS.forEach((toll, k) => {
      const m = momentAt(line, toll, pace, moment());
      expect(m).toMatchObject({ x: slot.x, z: slot.z, yaw: slot.yaw, speed: 0, task: 'ring' });
      expect(m.since - k * TASK_SECONDS.ring).toBeCloseTo(TASK_BEATS.ring[0], 9);
    });
    const done = lead + BELL_TOLLS.length * TASK_SECONDS.ring;
    expect(momentAt(line, done - 0.05, pace, moment()).task).toBe('ring');
    for (const t of [done + 0.05, 20, 49, 400]) {
      const m = momentAt(line, t, pace, moment());
      expect(m).toMatchObject({ x: slot.x, z: slot.z, speed: 0, task: 'scan' });
      // Turned about: her back to the tower.
      expect(Math.abs(Math.abs(m.yaw - slot.yaw) - Math.PI)).toBeLessThan(1e-9);
    }
    // In the day itself: Kit at dusk's tolls.
    for (const toll of BELL_TOLLS) {
      const p = poseAt(ring.def, { day: 3, phase: 'dusk', t: toll }, 1);
      expect(p).toMatchObject({ task: 'ring', gait: 'still', place: 'bellTower' });
      expect(p.since! % TASK_SECONDS.ring).toBeCloseTo(TASK_BEATS.ring[0], 6);
    }
  });

  test('beats: each falls inside its go, and beatIn finds the ones a stretch of a step passes', () => {
    for (const task of Object.keys(TASK_BEATS) as Task[]) {
      for (const b of TASK_BEATS[task]) {
        expect(b, task).toBeGreaterThan(0);
        expect(b, task).toBeLessThan(TASK_SECONDS[task]);
      }
    }
    // pound: two blows a go.
    const [a, b] = TASK_BEATS.pound, loop = TASK_SECONDS.pound;
    expect(beatIn('pound', 0, a - 0.01)).toBe(false);
    expect(beatIn('pound', a - 0.01, a)).toBe(true); // at the beat itself
    expect(beatIn('pound', a, a + 0.01)).toBe(false); // and not again after it
    expect(beatIn('pound', a + 0.01, b - 0.01)).toBe(false);
    expect(beatIn('pound', b - 0.01, b + 0.01)).toBe(true);
    expect(beatIn('pound', b + 0.01, loop + a - 0.01)).toBe(false);
    // Go after go.
    expect(beatIn('pound', 5 * loop + a - 0.02, 5 * loop + a + 0.02)).toBe(true);
    expect(beatIn('pound', 5 * loop + b + 0.01, 6 * loop + a - 0.01)).toBe(false);
    // Counting every sixtieth of a second for ten goes: each blow once.
    let heard = 0;
    for (let t = 0; t < 10 * loop - 1e-9; t += 1 / 60) if (beatIn('pound', t, t + 1 / 60)) heard++;
    expect(heard).toBe(20);
    // Quiet work has none.
    for (const task of ['gather', 'scan', 'chart', 'rest'] as const) expect(beatIn(task, 0, 1000)).toBe(false);
  });

  test('workMotion: the hoe and the axe are swung standing, as pound is (R14); every other task is done with its own motion', () => {
    expect(workMotion('tend', 'fields')).toBe('pound');
    expect(workMotion('tend', 'forestEdge')).toBe('pound');
    for (const place of PLACE_IDS) {
      for (const task of Object.keys(TASK_SECONDS) as Task[]) {
        if (task === 'tend' && (place === 'fields' || place === 'forestEdge')) continue;
        expect(workMotion(task, place), `${task} at ${place}`).toBe(task);
      }
    }
  });
});

describe('the working day', () => {
  /** Everyone's pose every `step` s of the working day on `day` of world `seed`. */
  function* day(dayNo: number, seed: number, step: number): Generator<{ cs: number; poses: NpcPose[] }> {
    for (let cs = 0; cs <= CONFIG.DAY + CONFIG.DUSK; cs += step) {
      const tp = at(dayNo, cs);
      yield { cs, poses: CAST.map((d) => poseAt(d, tp, seed)) }; // everyone is in the base from day 1 (the redesign has no cage arrivals)
    }
  }

  test('people at work move about their place: over a day each stands at several steps and walks between them', () => {
    // Days nobody is hurt on (routine hurtToday: every third day from day 2).
    for (const [id, dayNo] of [['sol', 1], ['bram', 4], ['tamsin', 1], ['mara', 1], ['ewan', 1], ['fen', 1], ['pell', 1], ['kit', 1], ['dace', 1], ['wren', 1], ['lio', 1]] as const) {
      const spots = new Set<string>(), tasks = new Set<string>();
      let walked = 0;
      for (const { poses } of day(dayNo, 3, 1)) {
        const p = poses.find((q) => q.id === id)!;
        if (p.activity !== 'work') continue;
        if (p.task) {
          spots.add(`${p.x.toFixed(2)},${p.z.toFixed(2)}`);
          tasks.add(p.task);
          expect(p.gait).toBe('still');
          expect(p.speed).toBe(0);
        } else if (p.gait === 'walk') walked += p.speed;
      }
      expect(spots.size, `${id}'s steps on day ${dayNo}`).toBeGreaterThanOrEqual(2);
      expect(walked, `${id}'s walking on day ${dayNo}`).toBeGreaterThan(5);
      expect(tasks.has('rest') && tasks.size === 1, `${id} only rests`).toBe(false);
    }
  });

  test('nobody at work stands in anything solid, on another worker, or on a spot of the newcomer\'s', () => {
    const bad: string[] = [];
    let seen = 0;
    for (const dayNo of [1, 2, 3, 7, 18, 34, 36]) for (const { cs, poses } of day(dayNo, 5, 1)) {
      const working = poses.filter((p) => p.onStage && p.task !== undefined);
      for (const p of working) {
        seen++;
        if (!BASE_SOLIDS.every((b) => pointBox(p, b) >= R - EPS)) bad.push(`${p.id} day ${dayNo} at ${cs}: in something solid`);
        for (const q of NEWCOMER) if (dist(p, q) < 1.4) bad.push(`${p.id} day ${dayNo} at ${cs}: on a spot of the newcomer's`);
      }
      const still = poses.filter((p) => p.onStage && p.gait === 'still');
      for (let i = 0; i < still.length; i++) for (let j = i + 1; j < still.length; j++) {
        if (still[i].task === undefined && still[j].task === undefined) continue;
        const d = dist(still[i], still[j]);
        if (d < 0.8) bad.push(`${still[i].id} and ${still[j].id} day ${dayNo} at ${cs}: ${d.toFixed(2)} m apart`);
      }
    }
    none(bad);
    expect(seen).toBeGreaterThan(10_000);
  });

  test('a step of work counts its own seconds: from nothing as they take it up, a second for every second after', () => {
    const def = CAST.find((d) => d.id === 'ewan')!, seed = 3, dayNo = 1, DT = 0.25;
    let last: NpcPose | null = null, steps = 0, counted = 0;
    for (let cs = 0; cs < CONFIG.DAY; cs += DT) {
      const p = poseAt(def, at(dayNo, cs), seed);
      if (p.task === undefined) expect(p.since, `at ${cs}`).toBeUndefined();
      else {
        expect(p.since, `at ${cs}`).toBeGreaterThanOrEqual(0);
        const same = last !== null && last.task === p.task && last.x === p.x && last.z === p.z && last.since !== undefined && p.since! > last.since;
        if (same) {
          expect(p.since! - last!.since!, `at ${cs}`).toBeCloseTo(DT, 9);
          counted++;
        } else {
          // Newly at it: less than one sample's time in.
          expect(p.since!, `at ${cs}`).toBeLessThan(DT + 1e-9);
          steps++;
        }
      }
      last = p;
    }
    expect(steps).toBeGreaterThan(5);
    expect(counted).toBeGreaterThan(100);
  });

  test('whoever the newcomer works a duty beside stays within reach of that duty\'s stations all through their work', () => {
    // The trust for working beside someone is given when they were within DUTIES.near of the newcomer at any step of a
    // task (people/tasks). So at every moment of their job they are that near every station a task of their duty
    // stands at. Juno's are the healer's door alone: both her duty's tasks have a step there (the herbs are carried
    // to it), and the herb bed's own station was out of her reach from her slot before she had a round at all.
    const near = CONFIG.DUTIES.near;
    const stationsOf: Record<string, StationId[]> = {
      tamsin: ['hearth', 'store', 'serve'], juno: ['healerDoor'], ewan: ['workbench', 'woodpile'], fen: ['trough', 'penFeed', 'penFence'],
    };
    const bad: string[] = [];
    let seen = 0;
    for (const dayNo of [1, 2, 3, 4]) for (const { cs, poses } of day(dayNo, 5, 1)) {
      for (const p of poses) {
        // At a step of their job (a task): the walk in from the stop before is not their work yet.
        if (p.activity !== 'work' || p.task === undefined || !Object.values(DUTY_WITH).includes(p.id)) continue;
        const stations: Pt[] = p.id === 'bram'
          ? [p.place === 'fields' ? stationSpot('bed1', dayNo, 5, 0) : stationSpot('resin', dayNo, 5, 0)]
          : (stationsOf[p.id] ?? []).map((id) => stationSpot(id, dayNo, 5, 0));
        seen++;
        for (const q of stations) {
          if (dist(p, q) > near) bad.push(`${p.id} day ${dayNo} at ${cs} (${p.task}): ${dist(p, q).toFixed(1)} m from a station of their duty`);
        }
      }
    }
    none(bad);
    expect(seen).toBeGreaterThan(3000);
  });

  test('the day\'s end finds everyone done: by the fire nobody but the lookout is still about their work', () => {
    for (const dayNo of [1, 2]) {
      const tp = at(dayNo, CONFIG.DAY - 20);
      for (const def of CAST.filter((d) => d.gate === undefined && d.duty !== 'lookout')) {
        const p = poseAt(def, tp, 3);
        expect(p.task, `${def.id} day ${dayNo}`).toBeUndefined();
      }
    }
    expect(CYCLE).toBeGreaterThan(CONFIG.DAY);
  });
});

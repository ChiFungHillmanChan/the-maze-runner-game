import { CONFIG } from '../config';
import type { TimePoint } from '../core/clock';
import { planThrough, type Layout } from '../core/layout';
import { rngFor } from '../core/rng';
import { SECTORS } from '../core/sectors';
import { npcDef } from './cast';
import { GATE_ZONE, NPC_RUNNERS, type PlayerRun, type RunnerId } from './runnerTypes';

// The rota (planner's call C2): who runs which zone each day. And the chart the runners keep (C3), which is never saved
// but worked out again from the rotas and who came home, so a sleep, a Continue, a debug jump or a reload all give the
// map that living through the days would have.

/** Rotas worked out so far. Far more than a session's days and the chart's look back need; past it the oldest goes. */
const ROTA_MEMO_MAX = 1024;

const WAVES = CONFIG.WAVE_TIMES.length;
const ZONE_COUNT = SECTORS.length;
const ALL_ZONES: readonly number[] = SECTORS.map((_, z) => z);
/** The zone the player's first run takes: with Mara when she ran (she is the beta's healer now, so alone). */
const FIRST_RUN_ZONE = SECTORS.findIndex((s) => s.letter === 'A');

/** One runner's zone for the day. */
export interface RotaEntry {
  who: RunnerId | 'player';
  zone: number;
}

/** A day's rota: the player first when they run, then the NPC runners in NPC_RUNNERS order; `unrun` ascends. */
export interface Rota {
  day: number;
  entries: readonly RotaEntry[];
  unrun: readonly number[];
}

/** The ring distance between two zones: the steps round the six wedges, the short way. */
export function zoneGap(a: number, b: number): number {
  const d = Math.abs(a - b);
  return Math.min(d, ZONE_COUNT - d);
}

/** The zones that moved in the night before `day`: the ascending union of its three waves' zones; none on day 1. */
export function movedLastNight(world: Layout, day: number): number[] {
  if (day <= 1) return [];
  const night = day - 1;
  planThrough(world, night);
  const moved = new Set<number>();
  for (let k = (night - 1) * WAVES + 1; k <= night * WAVES; k++) for (const z of world.shiftedSectors[k]) moved.add(z);
  return [...moved].sort((a, b) => a - b);
}

/** Every ordering of 0..n-1, in lexicographic order. */
function orderings(n: number): number[][] {
  const out: number[][] = [];
  const extend = (prefix: number[]): void => {
    if (prefix.length === n) out.push(prefix);
    else for (let i = 0; i < n; i++) if (!prefix.includes(i)) extend([...prefix, i]);
  };
  extend([]);
  return out;
}

/** Orderings by crew size (at most four), worked out once. */
const ORDERINGS = Array.from({ length: NPC_RUNNERS.length + 1 }, (_, n) => orderings(n));

/**
 * Gives `zones` to `crew`, one each, by the ordering with the least total ring distance from each runner's gate zone;
 * a tie goes to the first ordering in lexicographic order. `zones.length` equals `crew.length`.
 */
function matchToGates(crew: readonly RunnerId[], zones: readonly number[]): Map<RunnerId, number> {
  const gates = crew.map((id) => GATE_ZONE[npcDef(id).gate!]);
  let best: number[] = [];
  let bestTotal = Infinity;
  for (const order of ORDERINGS[crew.length]) {
    let total = 0;
    for (let i = 0; i < crew.length; i++) total += zoneGap(gates[i], zones[order[i]]);
    if (total < bestTotal) {
      bestTotal = total;
      best = order;
    }
  }
  return new Map(crew.map((id, i) => [id, zones[best[i]]]));
}

const memo = new Map<string, Rota>();

/**
 * Day `day`'s rota. `moved` is the zones that moved the night before (movedLastNight); `alive` says which NPC runners
 * can run that day. On a 'first' day the player runs zone A, with Mara when she is a runner who can (in the beta she is
 * not: she is the healer); on a 'runs' day the player takes a seeded moved zone, or any zone when none moved. The NPC
 * runners take the zones nobody has, moved ones first, each matched to the runner whose gate is nearest; what is left
 * goes unrun. Memoised, so the rota handed out is frozen.
 */
export function rotaFor(seed: number, day: number, moved: readonly number[], player: PlayerRun, alive: (id: RunnerId) => boolean): Rota {
  const movedZones = [...new Set(moved)].sort((a, b) => a - b);
  const able = NPC_RUNNERS.filter((id) => alive(id));
  const key = `${seed}|${day}|${player}|${movedZones.join(',')}|${able.join(',')}`;
  const known = memo.get(key);
  if (known) return known;

  const rng = rngFor(seed, 'rota', day);
  const zoneOfRunner = new Map<RunnerId, number>();
  let playerZone: number | null = null;
  if (player === 'first') {
    playerZone = FIRST_RUN_ZONE;
    if (able.includes('mara')) zoneOfRunner.set('mara', FIRST_RUN_ZONE);
  } else if (player === 'runs') {
    playerZone = rng.pick(movedZones.length > 0 ? movedZones : ALL_ZONES);
  }
  const taken = (z: number) => z === playerZone;
  const open = [
    ...rng.shuffle(movedZones.filter((z) => !taken(z))),
    ...rng.shuffle(ALL_ZONES.filter((z) => !taken(z) && !movedZones.includes(z))),
  ];
  const crew = able.filter((id) => !zoneOfRunner.has(id));
  for (const [id, z] of matchToGates(crew, open.slice(0, crew.length))) zoneOfRunner.set(id, z);

  const entries: RotaEntry[] = [];
  if (playerZone !== null) entries.push(Object.freeze({ who: 'player', zone: playerZone }));
  for (const id of NPC_RUNNERS) {
    const zone = zoneOfRunner.get(id);
    if (zone !== undefined) entries.push(Object.freeze({ who: id, zone }));
  }
  const run = new Set(entries.map((e) => e.zone));
  const rota: Rota = Object.freeze({
    day,
    entries: Object.freeze(entries),
    unrun: Object.freeze(ALL_ZONES.filter((z) => !run.has(z))),
  });
  if (memo.size >= ROTA_MEMO_MAX) memo.delete(memo.keys().next().value!);
  memo.set(key, rota);
  return rota;
}

/** The zone `who` runs on the rota's day, or null when they are not on it. */
export function zoneOf(rota: Rota, who: RunnerId | 'player'): number | null {
  return rota.entries.find((e) => e.who === who)?.zone ?? null;
}

/** What the chart needs to know of the days behind it. */
export interface RunnerHistory {
  /** Whether the player ran that day. */
  player(day: number): PlayerRun;
  /** Whether the runner could run that day: the rota's `alive`. */
  aliveOn(id: RunnerId, day: number): boolean;
  /** Whether the runner came home at that day's dusk. */
  homeAtDusk(id: RunnerId, day: number): boolean;
}

/**
 * Day `day`'s rota as the history gives it: who can run is read from the history (`aliveOn`: alive, and not kept out the
 * dusk before), the player's status from `player`, and the zones that moved the night before from the world. The one place
 * a day's rota is built from the history; the chart, the runner system and Phase 4 all ask it.
 */
export function rotaOfDay(world: Layout, h: RunnerHistory, day: number): Rota {
  return rotaFor(world.seed, day, movedLastNight(world, day), h.player(day), (id) => h.aliveOn(id, day));
}

/** The last dusk the runners have come home at: yesterday's by day, today's from dusk on. 0 on day 1 by day. */
export function lastDusk(tp: TimePoint): number {
  return tp.phase === 'day' ? tp.day - 1 : tp.day;
}

/**
 * Per zone 0..5, the state index of its chart (C3): the day state ((d − 1) × 3) of the latest day d, up to the last
 * dusk and within RUNNERS.lookBack days of it (that dusk's day among them), on which an NPC runner ran the zone and came
 * home. Failing that it is 0, day 1's state: the runners always had a full map. The player's own run charts nothing here.
 */
export function chartIndexes(world: Layout, tp: TimePoint, h: RunnerHistory): Int32Array {
  const chart = new Int32Array(ZONE_COUNT).fill(-1);
  let unset = ZONE_COUNT;
  const last = lastDusk(tp);
  for (let d = last; d >= 1 && d > last - CONFIG.RUNNERS.lookBack && unset > 0; d--) {
    const rota = rotaOfDay(world, h, d);
    for (const e of rota.entries) {
      if (e.who === 'player' || chart[e.zone] >= 0 || !h.homeAtDusk(e.who, d)) continue;
      chart[e.zone] = (d - 1) * WAVES;
      unset--;
    }
  }
  for (let z = 0; z < ZONE_COUNT; z++) if (chart[z] < 0) chart[z] = 0;
  return chart;
}

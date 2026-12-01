import { CONFIG } from '../config';
import { SIDE_UNIT, cellCenter } from '../core/grid';
import type { ExitPlacement } from '../core/placements';
import { rngFor } from '../core/rng';
import { CAST, type NpcId } from '../people/cast';
import { OWN_HUSK, huskLook, huskOf } from '../people/husks';
import { trustLevel, type PeopleSave } from '../people/state';
import type { Ending, ExitEndingNo, Pt, SceneSite } from './beat';
import { hasEnding, type EndingsBook } from './book';
import { GUN_BULLETS, type ShotTarget } from './gun';

// The stand at the exit door (stage 6, spec 8.1): where you, the column and the twenty Husks stand, the tally of the
// shots, and the arithmetic that gives endings 1, 2, 3, 4 and 8 from it, or ending 10 when nobody at all is freed. Pure.

export const STAND = {
  /** m you stand inside the door's line, on its axis. */
  inside: 0.4,
  /** The Husks' two arcs: m from you. */
  front: 10,
  back: 14,
  /** Front at ±(0.5, 1.5, 2.5, 3.5, 4.5)·step, back at ±(1, 2, 3, 4, 5)·step off the axis. */
  step: (7.6 * Math.PI) / 180,
  /** The people's block: m inside the line for each row of five, and across between them. */
  rows: [1.5, 2.05, 2.6, 3.15] as const,
  abreast: 0.55,
  /** How far across a freed person walks before turning away, and how far out they walk. */
  side: 14,
  away: 40,
  /** The flat landing beyond the door (render/beyond). */
  landing: 16,
} as const;

/** How far past the exit's wall the ending's `beyond` anchor lies: the grass the column walks out onto. */
const BEYOND_METRES = 8;

const yawAlong = (x: number, z: number): number => Math.atan2(x, -z);

/**
 * Where the exit door is and the grass beyond it, from the world's exit: the ending's anchors. The one place they are
 * worked out: the ending's cue takes them from here, and so does the shots page's ending view (dev/shots).
 */
export function exitSites(exit: Pick<ExitPlacement, 'cell' | 'side'>): SceneSite {
  const { cell, side } = exit;
  const [ux, uz] = SIDE_UNIT[side];
  const centre = cellCenter(cell);
  const yaw = yawAlong(ux, uz);
  const half = CONFIG.CELL / 2;
  return {
    exit: { x: centre.x + ux * half, z: centre.z + uz * half, yaw },
    beyond: { x: centre.x + ux * (half + BEYOND_METRES), z: centre.z + uz * (half + BEYOND_METRES), yaw },
  };
}

export interface Placed { x: number; z: number; yaw: number }

export interface StandLayout {
  you: Placed;
  /** In `huskIds` order; each faces `you`. */
  husks: readonly (Placed & { id: number })[];
  /** In `people` order; each faces out. */
  people: readonly (Placed & { id: NpcId })[];
}

/** The door's frame: the point `f` m past the door's line and `a` m across, and the way out. */
function frame(exit: Pick<ExitPlacement, 'cell' | 'side'>) {
  const [ux, uz] = SIDE_UNIT[exit.side];
  const o = cellCenter(exit.cell);
  const [ax, az] = [-uz, ux];
  const half = CONFIG.CELL / 2;
  const at = (f: number, a: number): Pt => ({ x: o.x + ux * (half + f) + ax * a, z: o.z + uz * (half + f) + az * a });
  /** How far across `p` lies. */
  const across = (p: Pt): number => (p.x - o.x) * ax + (p.z - o.z) * az;
  return { ux, uz, ax, az, at, across, out: yawAlong(ux, uz) };
}

/** The Husks' twenty slots: (radius, angle off the axis, positive towards across), front arc then back. */
const SLOTS: readonly (readonly [number, number])[] = (() => {
  const out: [number, number][] = [];
  for (const k of [0.5, 1.5, 2.5, 3.5, 4.5]) out.push([STAND.front, k * STAND.step], [STAND.front, -k * STAND.step]);
  for (const k of [1, 2, 3, 4, 5]) out.push([STAND.back, k * STAND.step], [STAND.back, -k * STAND.step]);
  return out;
})();

/** Across for each place in a row of the people's block. */
const ABREAST = [0, -1, 1, -2, 2].map((n) => n * STAND.abreast);

/** Husk slots on the two arcs round `you` (STAND.front, STAND.back, STAND.step), shuffled by rngFor(seed, 'exitstand'). */
export function standLayout(
  exit: Pick<ExitPlacement, 'cell' | 'side'>, seed: number, huskIds: readonly number[], people: readonly NpcId[],
): StandLayout {
  if (huskIds.length > SLOTS.length) throw new RangeError(`the stand holds ${SLOTS.length} Husks, not ${huskIds.length}`);
  if (people.length > STAND.rows.length * ABREAST.length) throw new RangeError(`the stand holds ${STAND.rows.length * ABREAST.length} people`);
  const fr = frame(exit);
  const me = fr.at(-STAND.inside, 0);
  const you: Placed = { ...me, yaw: fr.out };
  const order = rngFor(seed, 'exitstand').shuffle(SLOTS.map((_, i) => i));
  const husks = huskIds.map((id, i) => {
    const [r, th] = SLOTS[order[i]];
    const x = me.x + r * (Math.cos(th) * fr.ux + Math.sin(th) * fr.ax);
    const z = me.z + r * (Math.cos(th) * fr.uz + Math.sin(th) * fr.az);
    return { id, x, z, yaw: yawAlong(me.x - x, me.z - z) };
  });
  const block = people.map((id, k) => ({ id, ...fr.at(-STAND.rows[(k / ABREAST.length) | 0], ABREAST[k % ABREAST.length]), yaw: fr.out }));
  return { you, husks, people: block };
}

/** A freed person's way out: through the door beside you, along the wall to STAND.side across, then STAND.away out. */
export function walkOutRoute(exit: Pick<ExitPlacement, 'cell' | 'side'>, from: Placed): Pt[] {
  const fr = frame(exit);
  const s = fr.across(from) >= 0 ? 1 : -1;
  return [
    { x: from.x, z: from.z },
    fr.at(-0.9, 0.9 * s),
    fr.at(1.0, 0.9 * s),
    fr.at(1.5, STAND.side * s),
    fr.at(STAND.away, STAND.side * s),
  ];
}

export interface ExitTally {
  bullets: number;
  /** Husks down by a hit, in order. */
  freed: number[];
  missed: number;
  /** People shot, in order; their Husks are `gone`. */
  killed: NpcId[];
  gone: number[];
  asked: 'no' | 'refused' | 'agreed';
  choice: 'walk' | 'stay' | null;
}

export function newTally(): ExitTally {
  return { bullets: GUN_BULLETS, freed: [], missed: 0, killed: [], gone: [], asked: 'no', choice: null };
}

const shot = (t: ExitTally): boolean => t.freed.length > 0 || t.missed > 0 || t.killed.length > 0;

/** A shot: a bullet spent; a Husk hit is freed, a person hit killed (and their Husk gone), null a miss. Ignored at 0 bullets. */
export function fireAt(t: ExitTally, hit: ShotTarget | null): void {
  if (t.bullets <= 0) return;
  t.bullets--;
  if (hit === null) t.missed++;
  else if (hit.kind === 'husk') {
    if (!t.freed.includes(hit.id)) t.freed.push(hit.id);
  } else if (!t.killed.includes(hit.id)) {
    t.killed.push(hit.id);
    const h = huskOf(hit.id);
    if (!t.gone.includes(h)) t.gone.push(h);
  }
}

/** What is still there to hit: the shown Husks not freed or gone, and the column not freed or killed (walkers are not). */
export function standTargets(t: ExitTally, layout: StandLayout): ShotTarget[] {
  const out: ShotTarget[] = [];
  for (const h of layout.husks) {
    if (t.freed.includes(h.id) || t.gone.includes(h.id)) continue;
    out.push({ kind: 'husk', id: h.id, x: h.x, z: h.z, size: huskLook(h.id).size });
  }
  for (const p of layout.people) {
    if (t.killed.includes(p.id) || t.freed.includes(huskOf(p.id))) continue;
    out.push({ kind: 'person', id: p.id, x: p.x, z: p.z });
  }
  return out;
}

export type StandUse = 'lowerGun' | 'walkOut' | 'stayBehind';

/**
 * Ending 4's stand (spec 8.1, "you are the one who stays"): your own Husk standing, every other one of `huskIds` freed,
 * and nobody shot.
 */
export function onlyYouLeft(t: ExitTally, huskIds: readonly number[]): boolean {
  if (t.freed.length === 0 || t.killed.length > 0 || t.freed.includes(OWN_HUSK)) return false;
  return huskIds.every((id) => id === OWN_HUSK || t.freed.includes(id));
}

/**
 * The choice Use offers now (Decision 20): none once one is made or the gun is lowered. Staying behind is offered only
 * when it is ending 4 (`onlyYouLeft`, with a bullet still in hand): never as a way to stop a stand part-way.
 */
export function standUse(t: ExitTally, huskIds: readonly number[]): StandUse | null {
  if (t.choice !== null || t.asked === 'agreed') return null;
  if (t.asked === 'no' && !shot(t)) return 'lowerGun';
  if (t.freed.includes(OWN_HUSK)) return 'walkOut';
  if (onlyYouLeft(t, huskIds)) return 'stayBehind';
  return null;
}

export function standOver(t: ExitTally, huskIds: readonly number[]): boolean {
  return huskIds.every((id) => t.freed.includes(id) || t.gone.includes(id)) || t.bullets === 0 || t.choice !== null || t.asked === 'agreed';
}

const WAYFINDERS: readonly NpcId[] = ['mara', 'ivo', 'cass', 'oren'];

/** The four wayfinders all at CONFIG.FINAL.trustLevel or more (spec 10.3; Decision 20). */
export function allTrust(people: PeopleSave): boolean {
  return WAYFINDERS.every((id) => trustLevel(people.trust[id] ?? 0) >= CONFIG.FINAL.trustLevel);
}

/** What a stand comes to: one of the exit endings, or ending 10 when nobody at all was freed. */
export type StandEnding = ExitEndingNo | 10;

/**
 * The arithmetic (spec 8.1, Decision 22): the first match wins. Ending 2 is about people leaving ("when you leave, the
 * maze swallows a stranger to replace you"), so it needs someone freed: you, or anyone you freed. A stand that frees
 * nobody (the gun emptied with every Husk still standing) is none of the table's exit endings: the Husks come, and it is
 * ending 10, which goes on from the dawn before as any death does.
 */
export function exitEnding(t: ExitTally, huskIds: readonly number[], book: EndingsBook): StandEnding {
  if (t.asked === 'agreed') return 3;
  if (t.freed.length === 0) return 10;
  const down = (id: number): boolean => t.freed.includes(id) || t.gone.includes(id);
  if (huskIds.every(down) && t.missed === 0 && t.killed.length === 0) return 1;
  if (onlyYouLeft(t, huskIds)) return 4;
  const others = huskIds.filter((id) => id !== OWN_HUSK && !t.gone.includes(id));
  if (t.freed.includes(OWN_HUSK) && t.bullets > 0 && others.some((id) => !t.freed.includes(id)) && hasEnding(book, 7) && hasEnding(book, 12)) return 8;
  return 2;
}

const CAST_ORDER = new Map(CAST.map((d, i) => [d.id, i]));
const inCastOrder = (ids: readonly NpcId[]): NpcId[] => [...ids].sort((a, b) => CAST_ORDER.get(a)! - CAST_ORDER.get(b)!);

/** The roll call (Decision 23): out, the column whose Husk is freed; lost, the shot; stayed, the rest. Cast order. */
export function exitRoll(t: ExitTally, column: readonly NpcId[]): Ending {
  const lost = inCastOrder(t.killed);
  if (t.asked === 'agreed') return { out: [], stayed: inCastOrder(column.filter((id) => !lost.includes(id))), lost };
  const out = inCastOrder(column.filter((id) => !lost.includes(id) && t.freed.includes(huskOf(id))));
  const stayed = inCastOrder(column.filter((id) => !lost.includes(id) && !out.includes(id)));
  return { out, stayed, lost };
}

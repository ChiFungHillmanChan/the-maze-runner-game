import { CONFIG } from '../config';
import type { TimePoint } from './clock';
import { cellXY, edgeCells } from './grid';
import { planThrough, type Layout } from './layout';
import { vaultOpensOn } from './rules';
import { SECTORS, nearestLandmark, type Landmark } from './sectors';
import { lockChanges, locksOfNight } from './timeline';

// What the nights ahead hold, for the Chart House board and the journal. Every night is planned from the seed alone
// (planThrough), so the schedule is known as far ahead as anyone is let to read it, and is the same every time.

const WAVES = CONFIG.WAVE_TIMES.length;

/** What one night does: the zones that move, the passages it locks, the ones it lets go, the vaults it opens. */
export interface NightView {
  night: number;
  /** The zones (SECTORS indexes) any of its three waves shifts, ascending. */
  zones: number[];
  /** Its locked passages, as edges, ascending. */
  locks: number[];
  /** The last night's locks that this night does not lock again, ascending. */
  unlocks: number[];
  /** The indexes of the vaults that open that night. */
  vaults: number[];
}

/** Night `night` (1 or more) as the schedule has it. */
export function nightView(world: Layout, night: number): NightView {
  planThrough(world, night);
  const zones = new Set<number>();
  for (let k = (night - 1) * WAVES + 1; k <= night * WAVES; k++) for (const z of world.shiftedSectors[k]) zones.add(z);
  return {
    night,
    zones: [...zones].sort((a, b) => a - b),
    locks: [...locksOfNight(world, night)],
    unlocks: lockChanges(world, night).sinking,
    vaults: world.vaults.flatMap((v, i) => (vaultOpensOn(v, night) ? [i] : [])),
  };
}

/** The night the board looks to: tonight's by day and at dusk, and the next one from nightfall on. */
export function nextNight(tp: TimePoint): number {
  return tp.phase === 'day' || tp.phase === 'dusk' ? tp.day : tp.day + 1;
}

/** Squared distance between two cells' coordinates. */
function cellGap(a: number, b: number): number {
  const [ax, ay] = cellXY(a), [bx, by] = cellXY(b);
  return (ax - bx) ** 2 + (ay - by) ** 2;
}

/** The ordinal words a name counts with, from the passage nearest its landmark; past them, `11th` and so on. */
const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
const ordinal = (i: number): string => ORDINALS[i] ?? `${i + 1}th`;

/** One passage's name in the making: its zones' letters, its landmark, and where it lies from that landmark. */
interface Naming {
  edge: number;
  letters: string;
  landmark: Landmark;
  /** The passage's middle less the landmark's cell, in cells; north is -y. */
  dx: number;
  dy: number;
}

/** The passage's side of its landmark: the axis it is further along, north or south on a tie. */
const sideOf = ({ dx, dy }: Naming): string =>
  Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'east' : 'west') : dy < 0 ? 'north' : 'south';

/** Groups `items` by `key`, in first-seen order. */
function groupBy<T>(items: readonly T[], key: (t: T) => string): T[][] {
  const groups = new Map<string, T[]>();
  for (const t of items) {
    const k = key(t);
    const g = groups.get(k);
    if (g) g.push(t);
    else groups.set(k, [t]);
  }
  return [...groups.values()];
}

/** Every passage's name, worked out once per layout: the passages never change. */
const lockNames = new WeakMap<Layout, ReadonlyMap<number, string>>();

/**
 * Names every border passage of `world`, each name its own. A passage is named by its landmark: the nearer of its two
 * sides' own-zone landmarks (the first side's on a tie). Passages that share their zones and landmark are told apart
 * by their side of the landmark, and any still alike by an ordinal, counted out from the landmark (nearest first,
 * then by edge).
 */
function nameLocks(world: Layout): ReadonlyMap<number, string> {
  const namings: Naming[] = world.passages.map(({ edge, zones }) => {
    const [a, b] = edgeCells(edge);
    const beside = nearestLandmark(world, a), across = nearestLandmark(world, b);
    const landmark = cellGap(b, across.cell) < cellGap(a, beside.cell) ? across : beside;
    const [ax, ay] = cellXY(a), [bx, by] = cellXY(b), [lx, ly] = cellXY(landmark.cell);
    const letters = `${SECTORS[zones[0]].letter}–${SECTORS[zones[1]].letter}`;
    return { edge, letters, landmark, dx: (ax + bx) / 2 - lx, dy: (ay + by) / 2 - ly };
  });
  const names = new Map<number, string>();
  for (const same of groupBy(namings, (n) => `${n.letters}|${n.landmark.name}`)) {
    if (same.length === 1) {
      const [n] = same;
      names.set(n.edge, `the ${n.letters} passage by the ${n.landmark.name}`);
      continue;
    }
    for (const side of groupBy(same, sideOf)) {
      const where = (n: Naming): string => `${n.letters} passage ${sideOf(n)} of the ${n.landmark.name}`;
      if (side.length === 1) {
        names.set(side[0].edge, `the ${where(side[0])}`);
        continue;
      }
      const outward = [...side].sort((p, q) => p.dx ** 2 + p.dy ** 2 - (q.dx ** 2 + q.dy ** 2) || p.edge - q.edge);
      outward.forEach((n, i) => names.set(n.edge, `the ${ordinal(i)} ${where(n)}`));
    }
  }
  return names;
}

/**
 * A lock's name for the board, its own within the layout: `the B–C passage by the dead tree`, the zones' letters
 * ascending and then the landmark nearest the passage. Where that would name two passages alike, it says which side
 * of the landmark, `the B–C passage north of the dead tree`, and failing that counts them out from the landmark,
 * `the second B–C passage north of the dead tree` (nameLocks).
 */
export function lockLabel(world: Layout, edge: number): string {
  let names = lockNames.get(world);
  if (!names) lockNames.set(world, (names = nameLocks(world)));
  const name = names.get(edge);
  if (name === undefined) throw new Error(`edge ${edge} is not a border passage`);
  return name;
}

/** Each vault's next `count` open nights from night `from` on, with the zone it stands in. */
export function vaultNights(world: Layout, from: number, count: number): { vault: number; zone: number; nights: number[] }[] {
  return world.vaults.map((v, vault) => {
    const nights: number[] = [];
    for (let n = Math.max(1, from); nights.length < count; n++) if (vaultOpensOn(v, n)) nights.push(n);
    return { vault, zone: v.sector, nights };
  });
}

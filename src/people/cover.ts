import { CONFIG } from '../config';
import { BASE_PROPS, SHELTER, WALKIN_HOUSES, footprint, houseWalls, shelterWalls, type BaseBox } from '../core/baseLayout';
import { TREE_BLOCK } from './places';
import type { Bed } from './state';

// What hides the player from the whisperers (ruling C5): buildings' walls hide anyone (a walk-in house's walls, not its
// open door or its windows: base detail part 6.7); a crouched player is also hidden by low cover (the pen's fence, field3's bean poles, any field with a crop up, the forest), when enough of it is between.

/** A box that blocks a whisperer's view: `low` cover only hides a crouched player, and only `depth` m of it or more. */
export interface Cover {
  box: BaseBox;
  depth: number;
  low: boolean;
}

/** Metres of the forest a crouched player must have between them and a whisperer; the pen and the crops need 1. */
const FOREST_DEPTH = 3;
const LOW_DEPTH = 1;
/** The field that always hides a crouched player: its bean poles stand whatever its bed. */
const POLES = 'field3';

const tall = (box: BaseBox): Cover => Object.freeze({ box, depth: 0, low: false });
const low = (box: BaseBox, depth = LOW_DEPTH): Cover => Object.freeze({ box, depth, low: true });

/** Everything but the fields with a crop, which come and go with the beds: in BASE_PROPS order, then the forest. */
const FIXED: readonly Cover[] = [
  ...BASE_PROPS.flatMap((p): Cover[] => {
    const house = WALKIN_HOUSES.find((h) => h === p);
    if (house) return houseWalls(house, true).map(tall);
    if (p === SHELTER) return shelterWalls(p).map(tall);
    if (p.kind === 'pen' || p.id === POLES) return [low(footprint(p))];
    return [];
  }),
  low(TREE_BLOCK, FOREST_DEPTH),
];
/** The fields field1..field4, in order: beds[i] is FIELDS[i]'s. */
const FIELDS = BASE_PROPS.filter((p) => p.kind === 'field');

const MEMO = new Map<string, readonly Cover[]>();

/**
 * The cover in the base with these `beds` (field1..field4): the walls of the cookhouse, the healer's house, the
 * workshop, the Chart House, the bell tower and the huts (less their doors and windows: HOUSE_SIGHT_WALLS), and the
 * shelter's walls, all tall; the pen, field3 always and
 * any other field whose bed is sown or ripe, low and 1 m deep; the forest's tree block, low and 3 m deep. The list is
 * shared, one for each set of crops, so it is frozen.
 */
export function coverOf(beds: readonly Bed[]): readonly Cover[] {
  const up = FIELDS.map((f, i) => f.id !== POLES && (beds[i]?.stage === 'sown' || beds[i]?.stage === 'ripe'));
  const key = up.map(Number).join('');
  const known = MEMO.get(key);
  if (known) return known;
  const list = Object.freeze([...FIXED, ...FIELDS.filter((_, i) => up[i]).map((f) => low(footprint(f)))]);
  MEMO.set(key, list);
  return list;
}

/** Metres of the segment from `p` along (dx, dz) × 0..t1 that lie inside `b` (slab clipping). */
function lengthInside(b: BaseBox, p: { x: number; z: number }, dx: number, dz: number, t1: number): number {
  let lo = 0, hi = t1;
  for (const [o, d, min, max] of [[p.x, dx, b.minX, b.maxX], [p.z, dz, b.minZ, b.maxZ]] as const) {
    if (Math.abs(d) < 1e-12) {
      if (o < min || o > max) return 0;
      continue;
    }
    let a = (min - o) / d, c = (max - o) / d;
    if (a > c) [a, c] = [c, a];
    lo = Math.max(lo, a);
    hi = Math.min(hi, c);
    if (lo >= hi) return 0;
  }
  return (hi - lo) * Math.hypot(dx, dz);
}

/**
 * Whether a whisperer at `w` sees the player at `p`: within WHISPER.notice m, unless the line from p to w crosses a
 * tall box, or p is crouched and that line, less its last WHISPER.watcherClear m, runs through low cover for at least
 * that cover's depth.
 */
export function seenBy(w: { x: number; z: number }, p: { x: number; z: number; crouched: boolean }, cover: readonly Cover[]): boolean {
  const { notice, watcherClear } = CONFIG.WHISPER;
  const dx = w.x - p.x, dz = w.z - p.z, d = Math.hypot(dx, dz);
  if (d > notice) return false;
  if (d === 0) return true;
  /** How much of the line low cover counts on: all but the watcher's last watcherClear m. */
  const lowEnd = Math.max(0, d - watcherClear) / d;
  for (const c of cover) {
    if (!c.low) {
      if (lengthInside(c.box, p, dx, dz, 1) > 0) return false;
    } else if (p.crouched && lowEnd > 0 && lengthInside(c.box, p, dx, dz, lowEnd) >= c.depth) {
      return false;
    }
  }
  return true;
}

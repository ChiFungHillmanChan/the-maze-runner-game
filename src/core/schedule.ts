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
    unlocks: [...lockChanges(world, night).sinking],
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

/** One passage's name in the making: its short name, the parts of it, and where it lies from its landmark. */
interface Naming {
  edge: number;
  /** lockLabel's name for it. */
  base: string;
  letters: string;
  landmark: Landmark;
  /** The passage's middle, in cells; north is -y. */
  x: number;
  y: number;
  /** The middle less the landmark's cell. */
  dx: number;
  dy: number;
}

/**
 * Border passage `edge`'s naming: its zones' letters ascending, then the landmark nearest the passage, the nearer of
 * the two sides' own-zone landmarks (the first side's on a tie).
 */
function naming(world: Layout, edge: number): Naming {
  const passage = world.passages.find((p) => p.edge === edge);
  if (!passage) throw new Error(`edge ${edge} is not a border passage`);
  const [a, b] = edgeCells(edge);
  const beside = nearestLandmark(world, a), across = nearestLandmark(world, b);
  const landmark = cellGap(b, across.cell) < cellGap(a, beside.cell) ? across : beside;
  const letters = `${SECTORS[passage.zones[0]].letter}–${SECTORS[passage.zones[1]].letter}`;
  const [ax, ay] = cellXY(a), [bx, by] = cellXY(b), [lx, ly] = cellXY(landmark.cell);
  const x = (ax + bx) / 2, y = (ay + by) / 2;
  return { edge, base: `the ${letters} passage by the ${landmark.name}`, letters, landmark, x, y, dx: x - lx, dy: y - ly };
}

/** A lock's short name for the board: `the B–C passage by the dead tree` (naming). Two passages may share it. */
export function lockLabel(world: Layout, edge: number): string {
  return naming(world, edge).base;
}

/** The passage's side of its landmark: the axis it is further along, north or south on a tie. */
const sideOf = ({ dx, dy }: Naming): string =>
  Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'east' : 'west') : dy < 0 ? 'north' : 'south';

/** The words a count along a border uses; past them, `11th` and so on. */
const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
const ordinal = (i: number): string => ORDINALS[i] ?? `${i + 1}th`;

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

/** How far apart `group`'s middles lie along one axis. */
const spread = (group: readonly Naming[], axis: 'x' | 'y'): number =>
  Math.max(...group.map((n) => n[axis])) - Math.min(...group.map((n) => n[axis]));

/**
 * The names for a set of passages named together, such as one board's (P3-X26): each passage's own within the set,
 * the same however the set is given. A passage keeps its short name (lockLabel) unless another in the set shares it;
 * those that do say their side of the landmark instead, `the B–C passage north of the dead tree`, and any still alike
 * are counted along the border from its west end where they lie further apart east to west, else from its north end:
 * `the B–C passage north of the dead tree, second from the west`.
 */
export function lockLabels(world: Layout, edges: Iterable<number>): Map<number, string> {
  const namings = [...new Set(edges)].sort((a, b) => a - b).map((e) => naming(world, e));
  const names = new Map<number, string>();
  for (const same of groupBy(namings, (n) => n.base)) {
    if (same.length === 1) {
      names.set(same[0].edge, same[0].base);
      continue;
    }
    for (const side of groupBy(same, sideOf)) {
      const where = `the ${side[0].letters} passage ${sideOf(side[0])} of the ${side[0].landmark.name}`;
      if (side.length === 1) {
        names.set(side[0].edge, where);
        continue;
      }
      const fromWest = spread(side, 'x') >= spread(side, 'y');
      const along = [...side].sort((p, q) => (fromWest ? p.x - q.x || p.y - q.y : p.y - q.y || p.x - q.x) || p.edge - q.edge);
      const end = fromWest ? 'west' : 'north';
      // One sentence, not `where` with a count glued on: a translation then sees it whole, and "the fallen statue,
      // second from the north" is never taken for a landmark's name.
      const { letters, landmark } = side[0];
      along.forEach((n, i) => names.set(n.edge, `the ${letters} passage ${sideOf(n)} of the ${landmark.name}, ${ordinal(i)} from the ${end}`));
    }
  }
  return names;
}

/** Each vault's next `count` open nights from night `from` on, with the zone it stands in. */
export function vaultNights(world: Layout, from: number, count: number): { vault: number; zone: number; nights: number[] }[] {
  return world.vaults.map((v, vault) => {
    const nights: number[] = [];
    for (let n = Math.max(1, from); nights.length < count; n++) if (vaultOpensOn(v, n)) nights.push(n);
    return { vault, zone: v.sector, nights };
  });
}

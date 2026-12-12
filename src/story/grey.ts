import { CONFIG } from '../config';
import type { TimePoint } from '../core/clock';
import { cellCenter, type Dir } from '../core/grid';
import { nextBuild } from '../core/hours';
import type { WallBox } from '../core/wallBoxes';
import type { Spot } from '../people/places';
import type { Pt, SceneSite } from './beat';
import { CYCLE, PHASE_START } from './devlog';
import type { GreySave } from './greySave';

// The grey zone (beta spec §10.1, §12.3; stage 09): outside the outer wall, an endless grey grid floor, no sky, no walls
// but the one you came through, and far out six small glowing worlds, the dev's abandoned games. Like the burrow it is a
// box off the grid (isGray, as story/burrow's isBelow): you are put there through the hole (stage 08 calls the game's
// enterGrey), and its own walls, light and floor stand in for the maze's while you are in it. The maze's clock runs on.
// - Off the Map: the opening you came through shuts (a 03:00 hole at the 05:00 hotfix, a door-tool door at the next
//   build) while you stand within 30 m of the wall, or you come back to the wall after it shut.
// - Keep Them Company: Use beside a world's protagonist (Sit).
// - The First Game: the five seen and never sat with, MAZE!! is there, furthest out; three steps through its 3 × 3 maze.
// What this module holds is the zone's shape and its rules, as data and pure functions. Pure.

/** The hole in the outer wall, as the grey side sees it: the zone's origin. Far off the grid, the burrow and the garden. */
export const GREY_ORIGIN: Readonly<Pt> = Object.freeze({ x: 0, z: 4000 });
/** How far the grey goes north of the wall and either side of the hole (m): an invisible edge stops you there. */
export const GREY_SPAN = 1200;
/** The wall's half thickness: the maze's outer wall, CONFIG.WALL_T. */
export const GREY_WALL_HALF = CONFIG.WALL_T / 2;
/**
 * Where you stand when you come out: 4.5 m from the wall, facing away from it, out into the grey (north, yaw 0); far
 * enough that the third person's camera (CONFIG.CHASE.back behind you) stands clear of the wall and its opening.
 */
export const GREY_ENTRY: Readonly<Spot> = Object.freeze({ x: GREY_ORIGIN.x, z: GREY_ORIGIN.z - 4.5, yaw: 0 });

/** How you got out: a 03:00 hole (a stretch you climbed, or the pink stretch), or a door-tool door. */
export type GreyWay = 'hole' | 'door';

/** The opening in the wall, by the way you came: a stretch's whole height, or a door. Width and height (m). */
export const GREY_OPENING: Readonly<Record<GreyWay, { w: number; h: number }>> = Object.freeze({
  hole: Object.freeze({ w: CONFIG.CELL, h: CONFIG.WALL_H }),
  door: Object.freeze({ w: 1.4, h: 2.4 }),
});

/** Off the Map: the opening shuts while you are within this many metres of the wall (spec §10.1)... */
export const OUT_NEAR = 30;
/** ...or, once it is shut, you come back this near it: at the wall. */
export const OUT_TOUCH = 2;
/** A world counts as visited this near its centre: inside its footprint. */
const VISIT_IN = 0.55;
/** Use beside a protagonist reaches this far: Sit. */
export const SIT_REACH = 2.4;
/** The near test of the zone's boxes (m from a box): a step's move never goes further. */
const NEAR = 6;

/** The six worlds' ids: the five abandoned games, then the first game. */
export type GreyWorldId = 'jump' | 'rally' | 'pal' | 'signal' | 'untitled' | 'maze';
export type GreyGameId = Exclude<GreyWorldId, 'maze'>;
/** The five that wait, in the order they stand, west to east. */
export const FIVE: readonly GreyGameId[] = Object.freeze(['jump', 'rally', 'pal', 'signal', 'untitled']);

/** A box on the ground, local to a world's centre: [minX, maxX, minZ, maxZ] in metres. */
export type LocalBox = readonly [number, number, number, number];

export interface GreyWorld {
  id: GreyWorldId;
  /** Its S5.2 row (script/s5grey): the game's name and when it was last modified. */
  text: `grey.${GreyWorldId}`;
  year: number;
  /** The centre of its floor, world metres. */
  x: number;
  z: number;
  /** Its footprint's side, the glowing cube's (m). */
  size: number;
  /** Its protagonist, standing still, waiting, facing the way you come (south): local to the centre. None in MAZE!!. */
  hero: Readonly<Spot> | null;
  /** The things in it you cannot walk through, local to the centre. */
  solids: readonly LocalBox[];
}

/** A protagonist's footprint, local to where it stands. */
const HERO_BOX = 0.4;
const heroAt = (x: number, z: number): Readonly<Spot> => Object.freeze({ x, z, yaw: Math.PI });
const around = (h: Readonly<Spot>): LocalBox => [h.x - HERO_BOX, h.x + HERO_BOX, h.z - HERO_BOX, h.z + HERO_BOX];

const world = (id: GreyWorldId, year: number, dx: number, dz: number, size: number, hero: Readonly<Spot> | null, props: readonly LocalBox[]): GreyWorld =>
  Object.freeze({
    id, text: `grey.${id}` as const, year, x: GREY_ORIGIN.x + dx, z: GREY_ORIGIN.z + dz, size, hero,
    solids: Object.freeze([...(hero ? [around(hero)] : []), ...props]),
  });

/**
 * The six (spec §10.1): five on an arc about 600 m out (about three minutes' walk), each a frozen diorama 12 m across
 * with its protagonist; the sixth, MAZE!!, the smallest and oldest, furthest out, behind the middle of the arc. The
 * solids are the bigger props each world's art (render/grey/greyWorlds) stands there.
 */
export const GREY_WORLDS: readonly GreyWorld[] = Object.freeze([
  // A platformer: a steamed bun on a grass ledge, platforms in the air.
  world('jump', 2014, -96, -560, 12, heroAt(-1, 2.6), [[2.2, 4.6, -1.2, 1.2]]),
  // A night racer: the car on its strip of road, its driver beside it.
  world('rally', 2016, -50, -592, 12, heroAt(2.4, 2.4), [[-2.6, 1.4, 0.6, 2.6]]),
  // A pet game: the pet by its empty bowl, its house behind.
  world('pal', 2018, 0, -604, 12, heroAt(0.6, 2.2), [[-3.6, -0.6, -3.4, -0.6]]),
  // A shooter: a radio operator in a ring of sandbags, crates.
  world('signal', 2020, 50, -592, 12, heroAt(-1.2, 2.4), [[1.6, 3.2, -0.6, 1.0]]),
  // An unfinished one: grey boxes on a missing texture, a capsule for a hero.
  world('untitled', 2022, 96, -560, 12, heroAt(0, 2.2), [[-3.4, -1.8, -1.8, -0.2]]),
  // The first: a 3 × 3 maze in big pixels, its walls its own solids (MAZE_WALLS).
  world('maze', 2009, 0, -700, 6, null, []),
]);

export function greyWorld(id: GreyWorldId): GreyWorld {
  return GREY_WORLDS.find((w) => w.id === id)!;
}

// ---- MAZE!! (spec §10.1: "a pixel-art 3 × 3 maze ... three steps and you're at its exit")

/** Its cells' side (m), and its walls' thickness. */
export const MAZE_CELL = 1.6;
export const MAZE_WALL_T = 0.2;
/** Its cells: three by three, column 0 west, row 0 north. In from the south into the middle column; its exit cell. */
export const MAZE_START: readonly [number, number] = Object.freeze([1, 2]);
export const MAZE_EXIT: readonly [number, number] = Object.freeze([2, 0]);
/** The passages between cells: a perfect maze whose way from start to exit is three steps, with two dead ends. */
export const MAZE_OPEN: readonly (readonly [number, number, number, number])[] = Object.freeze([
  [1, 2, 1, 1], [1, 1, 2, 1], [2, 1, 2, 0], // the way: north, east, north
  [1, 1, 0, 1], [0, 1, 0, 0], [0, 0, 1, 0], [0, 1, 0, 2], [2, 1, 2, 2],
]);

const HALF = (3 * MAZE_CELL) / 2;
const mazeWorld = (): GreyWorld => greyWorld('maze');

/** The cell (column, row) a point is in, local to MAZE!!'s centre, or null outside its 3 × 3. */
export function mazeCellAt(lx: number, lz: number): [number, number] | null {
  const c = Math.floor((lx + HALF) / MAZE_CELL), r = Math.floor((lz + HALF) / MAZE_CELL);
  return c >= 0 && c < 3 && r >= 0 && r < 3 ? [c, r] : null;
}

const isOpen = (a: readonly [number, number], b: readonly [number, number]): boolean =>
  MAZE_OPEN.some(([c0, r0, c1, r1]) => (c0 === a[0] && r0 === a[1] && c1 === b[0] && r1 === b[1]) || (c0 === b[0] && r0 === b[1] && c1 === a[0] && r1 === a[1]));

/**
 * MAZE!!'s walls, local to its centre, as boxes on the ground: the outer square with a gap at the start's south side,
 * and every inner side between two cells with no passage. Its art draws them as they are.
 */
export const MAZE_WALLS: readonly LocalBox[] = (() => {
  const t = MAZE_WALL_T / 2, out: LocalBox[] = [];
  const line = (x: number) => -HALF + x * MAZE_CELL;
  // The outer square: north, west, east whole; south in two pieces round the start's gap.
  out.push([-HALF - t, HALF + t, -HALF - t, -HALF + t], [-HALF - t, -HALF + t, -HALF - t, HALF + t], [HALF - t, HALF + t, -HALF - t, HALF + t]);
  out.push([-HALF - t, line(MAZE_START[0]) + t, HALF - t, HALF + t], [line(MAZE_START[0] + 1) - t, HALF + t, HALF - t, HALF + t]);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 2; c++) {
    if (!isOpen([c, r], [c + 1, r])) out.push([line(c + 1) - t, line(c + 1) + t, line(r) - t, line(r + 1) + t]);
  }
  for (let c = 0; c < 3; c++) for (let r = 0; r < 2; r++) {
    if (!isOpen([c, r], [c, r + 1])) out.push([line(c) - t, line(c + 1) + t, line(r + 1) - t, line(r + 1) + t]);
  }
  return Object.freeze(out);
})();

/** The fewest steps from MAZE!!'s start to its exit, cell to cell (a check on MAZE_OPEN: three). */
export function mazeSteps(): number {
  const key = (c: readonly [number, number]): string => `${c[0]},${c[1]}`;
  const seen = new Set([key(MAZE_START)]);
  let front: (readonly [number, number])[] = [MAZE_START];
  for (let steps = 0; front.length > 0; steps++) {
    if (front.some((c) => key(c) === key(MAZE_EXIT))) return steps;
    const next: [number, number][] = [];
    for (const c of front) {
      for (const [dc, dr] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
        const n: [number, number] = [c[0] + dc, c[1] + dr];
        if (n[0] < 0 || n[0] > 2 || n[1] < 0 || n[1] > 2 || seen.has(key(n)) || !isOpen(c, n)) continue;
        seen.add(key(n));
        next.push(n);
      }
    }
    front = next;
  }
  return -1;
}

// ---- where you are

/** In the zone (with a margin, as isBelow): the player, or the camera, is out in the grey. */
export function isGray(x: number, z: number): boolean {
  return Math.abs(x - GREY_ORIGIN.x) < GREY_SPAN + 20 && z < GREY_ORIGIN.z + 20 && z > GREY_ORIGIN.z - GREY_SPAN - 20;
}

/** How far `p` stands from the wall's face on the grey side (m; negative behind the wall's line). */
export function wallDistance(p: Pt): number {
  return GREY_ORIGIN.z - GREY_WALL_HALF - p.z;
}

// ---- the trip: out through an opening, and either home through it or Off the Map

/** The way out as stage 08 hands it over: the maze-side spot just inside the opening, facing out, and the opening's kind. */
export interface GreyFrom extends Spot {
  way: GreyWay;
}

/** The yaw that faces `dir` (0 faces north, -z; west is -x). */
const FACING: Readonly<Record<Dir, number>> = Object.freeze({ N: 0, E: Math.PI / 2, S: Math.PI, W: -Math.PI / 2 });

/**
 * Where a trip out through side `dir` of edge cell `cell` begins (stage 08's way out, WorldSystem.enterGrey, handed to
 * GreySystem.enterGrey): the maze side of the opening, 1 m in from the wall, facing out. Stage 08's `pink` stretch is a
 * hole here: like a 03:00 hole it shuts at the 05:00 hotfix.
 */
export function fromOpening(cell: number, dir: Dir, way: 'hole' | 'pink' | 'door'): GreyFrom {
  const c = cellCenter(cell), yaw = FACING[dir], inset = CONFIG.CELL / 2 - 1;
  return { x: c.x + Math.sin(yaw) * inset, z: c.z - Math.cos(yaw) * inset, yaw, way: way === 'door' ? 'door' : 'hole' };
}

/** One trip out: where you came from, when the opening shuts, and whether it has. */
export interface GreyTrip {
  from: GreyFrom;
  shutsAt: TimePoint;
  shut: boolean;
}

/** Seconds into the run at `tp`, for ordering time points: the dawn belongs to the cycle whose night it ends. */
export function runSeconds(tp: TimePoint): number {
  return (tp.day - 1) * CYCLE + PHASE_START[tp.phase] + tp.t;
}

/**
 * When an opening made by `way` shuts, for a trip begun at `tp`: a 03:00 hole at the 05:00 hotfix that ends its night
 * (spec §7.1), a door-tool door at the next build (§10.2: "stays until the next build").
 */
export function shutsAt(way: GreyWay, tp: TimePoint): TimePoint {
  if (way === 'hole') return { day: tp.day, phase: 'dawn', t: 0 };
  const b = nextBuild(tp);
  return { day: b.day, phase: 'night', t: CONFIG.WAVE_TIMES[b.wave - 1]! };
}

export function newTrip(from: GreyFrom, tp: TimePoint, shut?: TimePoint): GreyTrip {
  return { from: { ...from }, shutsAt: shut ?? shutsAt(from.way, tp), shut: false };
}

/** What a step of a trip comes to: nothing, home through the open opening, or Off the Map. */
export type TripEvent = 'none' | 'home' | 'out';

/**
 * One step of a trip at `now`, with you at `p` (it marks the trip shut as the opening shuts). Behind the wall's line
 * while it is open, you have gone home through it. The step it shuts, within OUT_NEAR m of the wall is Off the Map, and
 * so is coming back to the wall (OUT_TOUCH) any time after.
 */
export function tripStep(trip: GreyTrip, p: Pt, now: TimePoint): TripEvent {
  const shutting = !trip.shut && runSeconds(now) >= runSeconds(trip.shutsAt);
  if (shutting) trip.shut = true;
  const d = wallDistance(p);
  if (!trip.shut) return d < 0 ? 'home' : 'none';
  return d <= (shutting ? OUT_NEAR : OUT_TOUCH) ? 'out' : 'none';
}

/** Where the way home puts you: back at the spot you left from, facing into the maze. */
export function homeSpot(from: GreyFrom): Spot {
  return { x: from.x, z: from.z, yaw: from.yaw + Math.PI };
}

// ---- the worlds

/** Whether you stand inside world `w`'s footprint. */
export function inWorld(w: GreyWorld, p: Pt): boolean {
  return Math.abs(p.x - w.x) <= w.size * VISIT_IN && Math.abs(p.z - w.z) <= w.size * VISIT_IN;
}

/** MAZE!! is there: all five seen, and never sat with one (spec §10.1: "visit all five without sitting"). */
export function sixthShown(g: Readonly<GreySave>): boolean {
  return !g.sat && FIVE.every((id) => g.seen.includes(id));
}

/** The worlds standing out there now: the five, and the sixth once shown. */
export function worldsShown(g: Readonly<GreySave>): readonly GreyWorld[] {
  return sixthShown(g) ? GREY_WORLDS : GREY_WORLDS.filter((w) => w.id !== 'maze');
}

/** Marks the world you stand in as seen (one of the five): its id the first time, else null. */
export function visitStep(g: GreySave, p: Pt): GreyWorldId | null {
  for (const id of FIVE) {
    if (g.seen.includes(id) || !inWorld(greyWorld(id), p)) continue;
    g.seen.push(id);
    return id;
  }
  return null;
}

/** At MAZE!!'s exit: the sixth is shown and you stand in its exit cell (The First Game). */
export function firstReached(g: Readonly<GreySave>, p: Pt): boolean {
  if (!sixthShown(g)) return false;
  const m = mazeWorld(), cell = mazeCellAt(p.x - m.x, p.z - m.z);
  return cell !== null && cell[0] === MAZE_EXIT[0] && cell[1] === MAZE_EXIT[1];
}

/** A protagonist's spot in the world, world metres. */
export function heroSpot(w: GreyWorld): Spot | null {
  return w.hero && { x: w.x + w.hero.x, z: w.z + w.hero.z, yaw: w.hero.yaw };
}

/** The protagonist within SIT_REACH of `p` (Use: Sit beside them), or null. */
export function sitBeside(p: Pt): GreyWorld | null {
  for (const id of FIVE) {
    const h = heroSpot(greyWorld(id))!;
    if (Math.hypot(p.x - h.x, p.z - h.z) <= SIT_REACH) return greyWorld(id);
  }
  return null;
}

/**
 * Where an ending out here is filmed (stage 11's scenes, through reachEnding's site): Off the Map at the opening, looking
 * at the wall (the maze behind it); Keep Them Company at the protagonist sat with; The First Game at MAZE!!'s exit.
 */
export function greySite(id: 'out' | 'stay' | 'first', w: GreyWorld | null = null): SceneSite {
  if (id === 'out') return { site: { x: GREY_ORIGIN.x, z: GREY_ORIGIN.z - OUT_NEAR / 2, yaw: Math.PI } };
  if (id === 'stay') return { site: heroSpot(w ?? greyWorld('pal'))! };
  const m = mazeWorld(), c = MAZE_EXIT;
  return { site: { x: m.x - HALF + (c[0] + 0.5) * MAZE_CELL, z: m.z - HALF + (c[1] + 0.5) * MAZE_CELL, yaw: 0 } };
}

// ---- collision

/** What the zone's walls depend on: the trip's opening (and whether it is shut), and whether MAZE!! is there. */
export interface GreyShape {
  way: GreyWay;
  shut: boolean;
  sixth: boolean;
}

const box = (minX: number, maxX: number, minZ: number, maxZ: number): WallBox => ({ minX, maxX, minZ, maxZ, line: maxX - minX >= maxZ - minZ ? 'x' : 'z', moving: false });
const inWorldBox = (w: GreyWorld, b: LocalBox): WallBox => box(w.x + b[0], w.x + b[1], w.z + b[2], w.z + b[3]);

/** Every box of the zone with `shape`: the wall either side of the opening (and over a door, and its plug once shut), the edges, the worlds. */
export function greyBoxList(shape: GreyShape): WallBox[] {
  const { x: ox, z: oz } = GREY_ORIGIN, s = GREY_SPAN, t = GREY_WALL_HALF, o = GREY_OPENING[shape.way];
  const out: WallBox[] = [
    box(ox - s, ox - o.w / 2, oz - t, oz + t), // the wall, west of the opening
    box(ox + o.w / 2, ox + s, oz - t, oz + t), // and east of it
    box(ox - s - 1, ox + s + 1, oz - s - 1, oz - s), // the far edge
    box(ox - s - 1, ox - s, oz - s - 1, oz + 3), // the west edge
    box(ox + s, ox + s + 1, oz - s - 1, oz + 3), // the east edge
    box(ox - s - 1, ox + s + 1, oz + 2, oz + 3), // behind the wall: nothing lets you get there but the open opening
  ];
  if (shape.shut) out.push(box(ox - o.w / 2, ox + o.w / 2, oz - t, oz + t));
  for (const w of GREY_WORLDS) {
    if (w.id === 'maze' && !shape.sixth) continue;
    for (const b of w.id === 'maze' ? MAZE_WALLS : w.solids) out.push(inWorldBox(w, b));
  }
  return out;
}

/** The boxes of `list` near (x, z) (within NEAR m of the point): the zone's collision, the shape of a BoxSource. */
export function greyBoxesNear(list: readonly WallBox[], x: number, z: number): WallBox[] {
  const out: WallBox[] = [];
  for (const b of list) {
    const dx = x - Math.min(Math.max(x, b.minX), b.maxX), dz = z - Math.min(Math.max(z, b.minZ), b.maxZ);
    if (dx * dx + dz * dz <= NEAR * NEAR) out.push(b);
  }
  return out;
}

import { CONFIG } from '../config';
import { CELL_COUNT, N, cellXY } from './grid';
import type { Layout } from './layout';
import { rngFor } from './rng';
import { inSealed, type Sealed } from './sealed';

const CENTER = (CONFIG.GRID - 1) / 2;

/** A zone of the maze (the code calls them sectors): a 60° wedge round the Yard with its own tint and three landmarks. */
export interface SectorDef {
  id: number;
  letter: 'A' | 'B' | 'C' | 'D' | 'E' | 'F';
  name: string;
  /** Where the zone lies, for the hints: nothing else in the game ties a zone's name to a place. */
  place: string;
  wallColor: number;
  mossColor: number;
  /** Slot i stands in the ring band CONFIG.LANDMARK_RINGS[i]. */
  landmarks: readonly { kind: string; name: string }[];
}

const LANDMARK_NAME: Readonly<Record<string, string>> = {
  statue: 'fallen statue', fountain: 'dry fountain', sun: 'carved sun', arch: 'collapsed arch',
  stones: 'standing stones', tree: 'dead tree', bell: 'broken bell', eye: 'stone eye',
};
const named = (...kinds: string[]) => kinds.map((kind) => ({ kind, name: LANDMARK_NAME[kind] }));

export const SECTORS: readonly SectorDef[] = [
  { id: 0, letter: 'A', name: 'Ashen Reach', place: 'the north of the maze', wallColor: 0x6a6866, mossColor: 0x55604a, landmarks: named('statue', 'bell', 'stones') },
  { id: 1, letter: 'B', name: 'Mossdeep', place: 'the north-east of the maze', wallColor: 0x557f45, mossColor: 0x24461f, landmarks: named('fountain', 'tree', 'eye') },
  { id: 2, letter: 'C', name: 'Sunscar', place: 'the south-east of the maze', wallColor: 0xc9a25a, mossColor: 0x8a7a2f, landmarks: named('sun', 'arch', 'statue') },
  { id: 3, letter: 'D', name: 'Chalkfield', place: 'the south of the maze', wallColor: 0xd8d4c4, mossColor: 0x8a9a7a, landmarks: named('stones', 'fountain', 'sun') },
  { id: 4, letter: 'E', name: 'Thornwall', place: 'the south-west of the maze', wallColor: 0x5a3f4a, mossColor: 0x3a4a2a, landmarks: named('tree', 'arch', 'bell') },
  { id: 5, letter: 'F', name: 'Duskmere', place: 'the north-west of the maze', wallColor: 0x4a5a8a, mossColor: 0x2a4a5a, landmarks: named('eye', 'statue', 'fountain') },
];

/** One placed landmark: slot `slot` of zone `zone`, standing in `cell`. */
export interface Landmark {
  zone: number;
  slot: number;
  kind: string;
  name: string;
  cell: number;
}

export const isYard = (c: number): boolean => {
  const [x, y] = cellXY(c);
  return x >= CONFIG.YARD_MIN && x <= CONFIG.YARD_MAX && y >= CONFIG.YARD_MIN && y <= CONFIG.YARD_MAX;
};

export function ringDist(c: number): number {
  const [x, y] = cellXY(c);
  return Math.max(Math.abs(x - CENTER), Math.abs(y - CENTER));
}

const ZONE_ARC = 360 / 6;

/** The wedge rule at grid position (x, y): -1 in the Yard, else 0..5 clockwise from north, zone A spanning compass bearings −30°..30°. */
function zoneAt(x: number, y: number): number {
  if (x >= CONFIG.YARD_MIN && x <= CONFIG.YARD_MAX && y >= CONFIG.YARD_MIN && y <= CONFIG.YARD_MAX) return -1;
  const bearing = (Math.atan2(x - CENTER, CENTER - y) * 180) / Math.PI;
  return Math.floor(((bearing + ZONE_ARC / 2 + 360) % 360) / ZONE_ARC);
}

/** The wedge rule for cell `c`. */
function zoneOf(c: number): number {
  return zoneAt(c % N, Math.floor(c / N));
}

/** Every cell's zone, a plain loop: no per-cell array and no mapped Int8Array.from, which is a slow path. */
function buildSectorTable(): Int8Array {
  const table = new Int8Array(CELL_COUNT);
  let c = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) table[c++] = zoneAt(x, y);
  return table;
}

/**
 * Every cell's zone (sectorOfCell), worked out once (M2), for the hot loops to read straight: the stale masks look up
 * each cell of every wave, and an atan2 per lookup made the first map after a long Continue take most of a second.
 */
export const SECTOR_OF_CELL: Readonly<Int8Array> = buildSectorTable();

/** -1 in the Yard, else 0..5 clockwise from north: zone A spans compass bearings −30°..30°, then 60° wedges. */
export function sectorOfCell(c: number): number {
  return c >= 0 && c < CELL_COUNT ? SECTOR_OF_CELL[c] : zoneOf(c);
}

let zoneBuilds = 0;
/** How many zones' landmark candidates have been built: 6 once everything has placed landmarks, 0 before. */
export const landmarkZoneBuilds = (): number => zoneBuilds;
/** How many times every zone's landmark candidates have been built: 1 once anything has placed landmarks, 0 before. */
export const landmarkBuilds = (): number => Math.floor(zoneBuilds / SECTORS.length);

/**
 * Where each band of a zone's scan ends, as a share of the grid's rows. A zone's scan reads every cell of the grid, and
 * the code is cold at first (it runs in the interpreter, many times slower than once it has warmed), so the bands grow:
 * a few rows first, then more as the code warms. people/warm.ts takes a step at each.
 */
const ZONE_BAND_ENDS: readonly number[] = [0.05, 0.15, 0.35, 0.65, 1].map((share) => Math.ceil(share * N));
/** How many bands a zone's scan is cut into. */
export const ZONE_BANDS = ZONE_BAND_ENDS.length;

/** A zone's candidates being built: [slot], its cells so far, and the next row to scan. */
interface ZoneScan {
  out: number[][];
  row: number;
  /** How many bands are scanned. */
  bands: number;
}

/** Scans `scan`'s next band of rows: each cell in the zone that stands in a slot's ring band is added to the slot, in cell order. */
function scanNextBand(zone: number, scan: ZoneScan): void {
  const bands = CONFIG.LANDMARK_RINGS;
  const end = ZONE_BAND_ENDS[scan.bands++];
  for (let y = scan.row; y < end; y++) {
    for (let x = 0; x < N; x++) {
      const c = y * N + x;
      if (SECTOR_OF_CELL[c] !== zone) continue;
      const r = Math.max(Math.abs(x - CENTER), Math.abs(y - CENTER)); // ringDist, without its array
      for (let slot = 0; slot < bands.length; slot++) if (r >= bands[slot][0] && r <= bands[slot][1]) scan.out[slot].push(c);
    }
  }
  scan.row = end;
}

/**
 * Cells eligible for each zone's landmark slots, [slot] (depends on geometry only), built a zone at a time on first use
 * and then kept: nothing at module load pays for it. Warmed while the title idles, a band of a zone per turn (people/warm.ts).
 */
const zoneCandidates: (number[][] | undefined)[] = SECTORS.map(() => undefined);
const zoneScans: (ZoneScan | undefined)[] = SECTORS.map(() => undefined);

const checkZone = (zone: number): void => {
  if (!Number.isInteger(zone) || zone < 0 || zone >= SECTORS.length) throw new RangeError(`there is no zone ${zone}`);
};

/** Scans zone `zone`'s next band of rows (ZONE_BANDS bands scan it all) if its candidates are not built yet; true once they are. Throws for a zone there is not. */
export function advanceLandmarkZone(zone: number): boolean {
  checkZone(zone);
  if (zoneCandidates[zone]) return true;
  const scan = (zoneScans[zone] ??= { out: CONFIG.LANDMARK_RINGS.map((): number[] => []), row: 0, bands: 0 });
  scanNextBand(zone, scan);
  if (scan.bands < ZONE_BANDS) return false;
  zoneCandidates[zone] = scan.out;
  zoneScans[zone] = undefined;
  zoneBuilds++;
  return true;
}

/** Zone `zone`'s candidates per landmark slot, built if they are not yet (a scan part-way is finished from where it stopped). Throws for a zone there is not. */
export function landmarkCandidates(zone: number): readonly (readonly number[])[] {
  while (!advanceLandmarkZone(zone));
  return zoneCandidates[zone]!;
}

/** Builds zone `zone`'s landmark candidates now if they are not built yet. */
export function warmLandmarkZone(zone: number): void {
  landmarkCandidates(zone);
}

/** Builds every zone's landmark candidates now if they are not built yet. */
export function warmLandmarks(): void {
  for (let z = 0; z < SECTORS.length; z++) warmLandmarkZone(z);
}

/**
 * Three landmarks per zone, zone-major then slot, each in its slot's ring band and never inside the sealed block; they
 * depend only on the seed (`sealed` is the seed's own, placeSealed).
 */
export function placeLandmarks(seed: number, sealed: Sealed): Landmark[] {
  return SECTORS.flatMap((s) => s.landmarks.map((l, slot) => {
    const cells = landmarkCandidates(s.id)[slot].filter((c) => !inSealed(sealed, c));
    return { zone: s.id, slot, kind: l.kind, name: l.name, cell: rngFor(seed, 'landmark', s.id, slot).pick(cells) };
  }));
}

/**
 * The landmark of `cell`'s own zone nearest to it, cell centre to cell centre; the first in list order on a tie. A Yard
 * cell has no zone, so it throws.
 */
export function nearestLandmark(layout: Pick<Layout, 'landmarks'>, cell: number): Landmark {
  const zone = sectorOfCell(cell);
  if (zone < 0) throw new Error(`cell ${cell} is in the Yard, which has no landmarks`);
  const [x, y] = cellXY(cell);
  let best: Landmark | null = null;
  let bestD = Infinity;
  for (const l of layout.landmarks) {
    if (l.zone !== zone) continue;
    const [lx, ly] = cellXY(l.cell);
    const d = (lx - x) ** 2 + (ly - y) ** 2;
    if (d < bestD) { best = l; bestD = d; }
  }
  if (!best) throw new Error(`zone ${SECTORS[zone].letter} has no landmark`);
  return best;
}

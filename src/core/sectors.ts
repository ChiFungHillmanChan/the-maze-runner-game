import { CONFIG } from '../config';
import { CELL_COUNT, cellXY } from './grid';
import { rngFor } from './rng';

const CENTER = (CONFIG.GRID - 1) / 2;

export interface SectorDef {
  id: number;
  dir: string;
  name: string;
  wallColor: number;
  mossColor: number;
  landmark: { kind: string; name: string };
}

export const SECTORS: readonly SectorDef[] = [
  { id: 0, dir: 'N', name: 'Ashen Reach', wallColor: 0x8a8a8c, mossColor: 0x5d6b52, landmark: { kind: 'statue', name: 'fallen statue' } },
  { id: 1, dir: 'NE', name: 'Mossdeep', wallColor: 0x5f7a5a, mossColor: 0x2f5a2a, landmark: { kind: 'fountain', name: 'dry fountain' } },
  { id: 2, dir: 'E', name: 'Sunscar', wallColor: 0xc9a25a, mossColor: 0x8a7a2f, landmark: { kind: 'sun', name: 'carved sun' } },
  { id: 3, dir: 'SE', name: 'Rustvein', wallColor: 0x9a5a3c, mossColor: 0x5a4a2a, landmark: { kind: 'arch', name: 'collapsed arch' } },
  { id: 4, dir: 'S', name: 'Chalkfield', wallColor: 0xd8d4c4, mossColor: 0x8a9a7a, landmark: { kind: 'stones', name: 'standing stones' } },
  { id: 5, dir: 'SW', name: 'Thornwall', wallColor: 0x5a3f4a, mossColor: 0x3a4a2a, landmark: { kind: 'tree', name: 'dead tree' } },
  { id: 6, dir: 'W', name: 'Duskmere', wallColor: 0x4a5a8a, mossColor: 0x2a4a5a, landmark: { kind: 'bell', name: 'broken bell' } },
  { id: 7, dir: 'NW', name: 'Coldstone', wallColor: 0x6a8a9a, mossColor: 0x3a6a6a, landmark: { kind: 'eye', name: 'stone eye' } },
];

export const isYard = (c: number): boolean => {
  const [x, y] = cellXY(c);
  return x >= CONFIG.YARD_MIN && x <= CONFIG.YARD_MAX && y >= CONFIG.YARD_MIN && y <= CONFIG.YARD_MAX;
};

export function ringDist(c: number): number {
  const [x, y] = cellXY(c);
  return Math.max(Math.abs(x - CENTER), Math.abs(y - CENTER));
}

/** -1 in the Yard, else 0..7 clockwise from north (N, NE, E, SE, S, SW, W, NW). */
export function sectorOfCell(c: number): number {
  if (isYard(c)) return -1;
  const [x, y] = cellXY(c);
  const dx = x - CENTER, dy = y - CENTER;
  const TAU = Math.PI * 2;
  const a = (Math.atan2(dx, -dy) + TAU + Math.PI / 8) % TAU;
  return Math.floor(a / (Math.PI / 4));
}

const [LANDMARK_MIN_RING, LANDMARK_MAX_RING] = CONFIG.LANDMARK_RING;

/** Cells eligible for each sector's landmark, built once (depends on geometry only). */
const landmarkCandidates: number[][] = (() => {
  const out: number[][] = SECTORS.map(() => []);
  for (let c = 0; c < CELL_COUNT; c++) {
    const s = sectorOfCell(c);
    const r = ringDist(c);
    if (s >= 0 && r >= LANDMARK_MIN_RING && r <= LANDMARK_MAX_RING) out[s].push(c);
  }
  return out;
})();

/** One landmark cell per sector, depending only on the seed. */
export function placeLandmarks(seed: number): number[] {
  return SECTORS.map((s) => rngFor(seed, 'landmark', s.id).pick(landmarkCandidates[s.id]));
}

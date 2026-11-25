import { CELL_COUNT, cellXY, type Dir } from './grid';
import type { Layout } from './layout';
import { permanentSides, type ExitPlacement, type HideSpot } from './placements';
import { rngFor } from './rng';
import { isYard, ringDist, sectorOfCell, SECTORS } from './sectors';

export interface PagePlacement {
  page: number;
  cell: number;
  side: Dir;
  /** Index into layout.vaults, or -1 when the page is not in a vault. */
  vault: number;
  hint: string;
}

const PAGE1_RING: [number, number] = [4, 7];
const FAR_PAGE_MIN_RING = 10;

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'] as const;

/**
 * Where each sector lies, by its SECTORS `dir`. Nothing else in the game ties a sector's name to a place, so a hint
 * says it: the player reads it off the HUD compass.
 */
const SECTOR_PLACE: Record<string, string> = {
  N: 'the north side of the maze', NE: 'the north-east corner of the maze', E: 'the east side of the maze',
  SE: 'the south-east corner of the maze', S: 'the south side of the maze', SW: 'the south-west corner of the maze',
  W: 'the west side of the maze', NW: 'the north-west corner of the maze',
};

/** Where `to` lies as seen from `from`: one of 8 directions (north is y decreasing), or "right by" within 1 cell. */
export function compassWord(from: number, to: number): string {
  const [fx, fy] = cellXY(from);
  const [tx, ty] = cellXY(to);
  const dx = tx - fx, dy = ty - fy;
  if (Math.max(Math.abs(dx), Math.abs(dy)) <= 1) return 'right by';
  const octant = Math.round(Math.atan2(dx, -dy) / (Math.PI / 4));
  return COMPASS[(octant + 8) % 8];
}

/** "north-east of" / "right by", ready to sit before a landmark name. */
const relation = (from: number, to: number): string => {
  const w = compassWord(from, to);
  return w === 'right by' ? w : `${w} of`;
};

/** [1, 2, 3] nights -> "nights 1, 2 and 3". */
function formatNights(nights: readonly number[]): string {
  if (nights.length === 1) return `night ${nights[0]}`;
  return `nights ${nights.slice(0, -1).join(', ')} and ${nights[nights.length - 1]}`;
}

/** Text of the notes, filled from the real positions so every hint is true. */
function hintFor(page: number, layout: Layout, cells: number[], exit: ExitPlacement): string {
  const spot = (c: number) => {
    const s = SECTORS[sectorOfCell(c)];
    return `${s.name}, ${SECTOR_PLACE[s.dir]}, ${relation(layout.landmarks[s.id], c)} the ${s.landmark.name}`;
  };
  switch (page) {
    case 1:
      return `Read this before dark. At night the walls move. Look down: a wall that stands on a groove in the floor slides along it, and by morning the way you came is gone. Walls with no groove stay put. Another page of mine lies in ${spot(cells[1])}. Go by day. I could not.`;
    case 2:
      return `I kept to the walls I could touch. The next page I tore out is in ${spot(cells[2])}. The stone there is cold and I swear it listens. Do not stay.`;
    case 3:
      return `Almost the whole way round and still no door. One more page is in ${spot(cells[3])}. Mind your breath. I heard something walking the corridors behind me.`;
    case 4: {
      const v = layout.vaults[0];
      return `There is a sealed dead end in ${spot(v.cell)}. The door only opens on ${formatNights(v.nights)}, between the second and third waves of the dark, and it closes again before dawn. After the seventh night, when the gates fail, it opens every night. A page is waiting inside. I never dared.`;
    }
    case 5: {
      const v = layout.vaults[1];
      return `A second sealed dead end lies in ${spot(v.cell)}. Its door opens on ${formatNights(v.nights)}, then every night once the gates have failed. The last page is in there. Run when the wall starts to grind.`;
    }
    default: {
      const s = SECTORS[exit.sector];
      return `The way out is set into the outer wall of ${s.name}, ${SECTOR_PLACE[s.dir]}, ${relation(layout.landmarks[s.id], exit.cell)} the ${s.landmark.name}. A great carved door with a dial of six glyphs. All six pages, in order. Please get out.`;
    }
  }
}

/** Page 1 near the Yard, pages 2-4 in three distinct outer sectors, pages 5-6 in the two vaults. */
export function placePages(layout: Layout, exit: ExitPlacement, hideSpots: HideSpot[]): PagePlacement[] {
  const rng = rngFor(layout.seed, 'pages');
  const vaultCells = new Set(layout.vaults.map((v) => v.cell));
  const used = new Set(hideSpots.map((h) => `${h.cell}:${h.side}`));
  const freeSides = (c: number): Dir[] => permanentSides(layout, c).filter((d) => !used.has(`${c}:${d}`));
  const usable = (c: number): boolean => !isYard(c) && c !== exit.cell && !vaultCells.has(c) && freeSides(c).length > 0;

  const near: number[] = [];
  const farBySector: number[][] = SECTORS.map(() => []);
  for (let c = 0; c < CELL_COUNT; c++) {
    if (!usable(c)) continue;
    const r = ringDist(c);
    if (r >= PAGE1_RING[0] && r <= PAGE1_RING[1]) near.push(c);
    if (r >= FAR_PAGE_MIN_RING) farBySector[sectorOfCell(c)].push(c);
  }
  if (near.length === 0) throw new Error(`seed ${layout.seed}: no cell at ring ${PAGE1_RING[0]}..${PAGE1_RING[1]} for page 1`);
  const farSectors = rng.shuffle(farBySector.map((cells, s) => (cells.length > 0 ? s : -1)).filter((s) => s >= 0)).slice(0, 3);
  if (farSectors.length < 3) throw new Error(`seed ${layout.seed}: fewer than 3 sectors with a page 2-4 cell at ring >= ${FAR_PAGE_MIN_RING}`);

  const cells = [rng.pick(near), ...farSectors.map((s) => rng.pick(farBySector[s])), ...layout.vaults.map((v) => v.cell)];
  return cells.map((cell, i) => {
    const sides = freeSides(cell);
    if (sides.length === 0) throw new Error(`seed ${layout.seed}: page ${i + 1} cell ${cell} has no permanent wall free of hide spots`);
    return { page: i + 1, cell, side: rng.pick(sides), vault: i >= 4 ? i - 4 : -1, hint: hintFor(i + 1, layout, cells, exit) };
  });
}

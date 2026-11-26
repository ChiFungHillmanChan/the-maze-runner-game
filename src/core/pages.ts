import { CELL_COUNT, cellXY, type Dir } from './grid';
import type { Layout } from './layout';
import { permanentSides, type ExitPlacement, type HideSpot } from './placements';
import { rngFor } from './rng';
import { inSealed } from './sealed';
import { isYard, nearestLandmark, ringDist, sectorOfCell, SECTORS } from './sectors';

export interface PagePlacement {
  page: number;
  cell: number;
  side: Dir;
  /** Index into layout.vaults, or -1 when the page is not in a vault. */
  vault: number;
  hint: string;
}

const PAGE1_RING: [number, number] = [20, 28];
const FAR_PAGE_MIN_RING = 45;

const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'] as const;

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

const ORDINALS = ['', '', 'second', 'third', 'fourth', 'fifth', 'sixth'] as const;

/** A vault's rota in words: period 2 -> "every second night", 1 -> "every night". */
function everyNth(period: number): string {
  if (period === 1) return 'every night';
  const nth = ORDINALS[period];
  if (!nth) throw new RangeError(`no words for a vault period of ${period}`);
  return `every ${nth} night`;
}

/** Text of the notes, filled from the real positions so every hint is true. */
function hintFor(page: number, layout: Layout, cells: number[]): string {
  // The zone, where it lies (read off the HUD compass), and the nearest of its landmarks.
  const spot = (c: number) => {
    const s = SECTORS[sectorOfCell(c)];
    const near = nearestLandmark(layout, c);
    return `zone ${s.letter} (${s.name}), ${s.place}, ${relation(near.cell, c)} the ${near.name}`;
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
      return `There is a sealed dead end in ${spot(v.cell)}. Its door opens ${everyNth(v.period)}, between the second and third waves of the dark, and closes again before dawn. A page is waiting inside. I never dared.`;
    }
    case 5: {
      const v = layout.vaults[1];
      return `A second sealed dead end lies in ${spot(v.cell)}. Its door opens ${everyNth(v.period)}. The last page is in there. Run when the wall starts to grind.`;
    }
    default:
      // Named from the maze cell outside the core door: the exit itself lies beyond it, in the sealed block.
      return `The runners never got past a sealed door in ${spot(layout.base.sealed.outside)}. Behind it the walls stop moving, and somewhere in there is the way out: a great carved door with a dial of six glyphs. With every page in hand, the sealed door will answer you. All six glyphs, in order. Please get out.`;
  }
}

/** Page 1 near the Yard, pages 2-4 in three distinct outer zones, pages 5-6 in the two vaults; none in the sealed block. */
export function placePages(layout: Layout, exit: ExitPlacement, hideSpots: HideSpot[]): PagePlacement[] {
  const rng = rngFor(layout.seed, 'pages');
  const vaultCells = new Set(layout.vaults.map((v) => v.cell));
  const used = new Set(hideSpots.map((h) => `${h.cell}:${h.side}`));
  const freeSides = (c: number): Dir[] => permanentSides(layout, c).filter((d) => !used.has(`${c}:${d}`));
  const usable = (c: number): boolean =>
    !isYard(c) && !inSealed(layout.base.sealed, c) && c !== exit.cell && !vaultCells.has(c) && freeSides(c).length > 0;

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
  if (farSectors.length < 3) throw new Error(`seed ${layout.seed}: fewer than 3 zones with a page 2-4 cell at ring >= ${FAR_PAGE_MIN_RING}`);

  const cells = [rng.pick(near), ...farSectors.map((s) => rng.pick(farBySector[s])), ...layout.vaults.map((v) => v.cell)];
  return cells.map((cell, i) => {
    const sides = freeSides(cell);
    if (sides.length === 0) throw new Error(`seed ${layout.seed}: page ${i + 1} cell ${cell} has no permanent wall free of hide spots`);
    return { page: i + 1, cell, side: rng.pick(sides), vault: i >= 4 ? i - 4 : -1, hint: hintFor(i + 1, layout, cells) };
  });
}

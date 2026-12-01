import { CELL_COUNT, cellXY, type Dir } from './grid';
import type { Layout } from './layout';
import { permanentSides, type ExitPlacement, type HideSpot } from './placements';
import { rngFor } from './rng';
import { inSealed } from './sealed';
import { nearestLandmark, sectorOfCell, SECTORS } from './sectors';

export interface PagePlacement {
  page: number;
  cell: number;
  side: Dir;
  /** Index into layout.vaults, or -1 when the page is not in a vault. */
  vault: number;
  /** A whisperer holds this page: it hangs on no wall (cell is -1, and side is only a placeholder) and has no use anchor. */
  held: boolean;
  hint: string;
}

/**
 * Pages 1 and 2 are held; pages 3 and 4 lie on two walls of vault 0 (the beta's vault 1, spec §3 and S14: vault 2 holds the
 * door tool instead); pages 5 and 6 lie in the sealed zone.
 */
const HELD_PAGES = 2;
const VAULT_PAGES = 2;
const SEALED_PAGES = 2;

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

/**
 * Text of the notes, filled from the real positions so every hint is true. They are the player's own, written on the
 * road in (spec 5.4). The chain: each hint but the last points to the next page. The two held pages hint at the
 * whisperers' meetings and name no one; the sealed pages are found by compassWord from the sealed door (its inner cell).
 */
function hintFor(page: number, layout: Layout, cells: number[]): string {
  // The zone, where it lies (read off the HUD compass), and the nearest of its landmarks.
  const spot = (c: number) => {
    const s = SECTORS[sectorOfCell(c)];
    const near = nearestLandmark(layout, c);
    return `zone ${s.letter} (${s.name}), ${s.place}, ${relation(near.cell, c)} the ${near.name}`;
  };
  const fromDoor = (c: number) => `${relation(layout.base.sealed.inside, c)} the sealed door`;
  switch (page) {
    case 1:
      // The whisperers meet in the middle of the day (people/routine), as Kit's tip says: the page sends the player then.
      return 'This is my own hand. If you are reading it, you are me, and the maze has eaten the rest. I tore these notes in two on the road in. Whoever holds the other half talks in the middle of the day, quietly, where they think nobody listens. Listen first, then ask.';
    case 2: {
      const v = layout.vaults[0];
      return `They found me in a corridor and kept what was in my coat. The road I came in by passes a sealed dead end in ${spot(v.cell)}. Its door opens ${everyNth(v.period)}, between the second and third waves of the dark, and closes again before dawn. I left a page inside as I went by.`;
    }
    case 3:
      // Page 4 lies on another wall of this same vault (beta spec §3, S14).
      return 'You found this in the dark, so listen. At night the walls move. Look down: a wall that stands on a groove in the floor slides along it, and by morning the way you came is gone. Walls with no groove stay put. I left another page in here, on another wall of this dead end. Take both before its door shuts. Run when the wall starts to grind.';
    case 4:
      // Named from the maze cell outside the core door: the sealed zone lies beyond it.
      return `I came in past the sealed door in ${spot(layout.base.sealed.outside)}. Grey roots grew over it behind me, and grey roots burn. Past it the walls stop moving. A page is in there, ${fromDoor(cells[4])}.`;
    case 5:
      return `Keep going. This is the road I came in by. Another page is ${fromDoor(cells[5])}. Mind your breath. Nothing here is as quiet as it looks.`;
    default:
      return `This is where I came in: a great carved door with a dial of six glyphs, set in the outermost wall, ${fromDoor(cells[6])}. The road in is the road out. All six glyphs, in order. Please get out.`;
  }
}

/** Pages 1-2 held (no cell), pages 3-4 on two walls of the first vault, pages 5-6 in the sealed zone; none in the Yard. */
export function placePages(layout: Layout, exit: ExitPlacement, hideSpots: HideSpot[]): PagePlacement[] {
  const rng = rngFor(layout.seed, 'pages');
  const used = new Set(hideSpots.map((h) => `${h.cell}:${h.side}`));
  const freeSides = (c: number): Dir[] => permanentSides(layout, c).filter((d) => !used.has(`${c}:${d}`));

  const sealedCells: number[] = [];
  for (let c = 0; c < CELL_COUNT; c++) if (inSealed(layout.base.sealed, c) && c !== exit.cell && freeSides(c).length > 0) sealedCells.push(c);
  if (sealedCells.length < SEALED_PAGES) throw new Error(`seed ${layout.seed}: fewer than ${SEALED_PAGES} cells in the sealed zone with a permanent wall free of hide spots`);

  const cells = [
    ...Array<number>(HELD_PAGES).fill(-1),
    ...Array<number>(VAULT_PAGES).fill(layout.vaults[0].cell),
    ...rng.shuffle(sealedCells).slice(0, SEALED_PAGES),
  ];
  // hintFor reads the cells by page - 1, and the exit's, which the last page describes, after them.
  const hintCells = [...cells, exit.cell];
  return cells.map((cell, i) => {
    const page = i + 1, hint = hintFor(page, layout, hintCells);
    if (cell < 0) return { page, cell, side: 'N', vault: -1, held: true, hint };
    const sides = freeSides(cell);
    if (sides.length === 0) throw new Error(`seed ${layout.seed}: page ${page} cell ${cell} has no permanent wall free of hide spots or pages`);
    const inVault = page > HELD_PAGES && page <= HELD_PAGES + VAULT_PAGES;
    const side = rng.pick(sides);
    used.add(`${cell}:${side}`); // two pages share the vault: each on its own wall
    return { page, cell, side, vault: inVault ? 0 : -1, held: false, hint };
  });
}

import { BASE_PROPS, footprint, type BaseBox } from '../../../core/baseLayout';
import { worldToCell } from '../../../core/grid';
import { isYard } from '../../../core/sectors';
import { grassShare } from '../../gfx/paint/baseMask';
import { EDGE_BAND, PLOTS, RIBBONS } from '../paths';

// The ground under a foot, for the step's sound and the dust's colour: which of five surfaces a world point stands on,
// read from what the yard draws (its paths, plots and fields, its grass) and from the maze's stone beyond it.

/** What a foot can stand on: the grass, the worn earth of a path or plot, a field's tilled soil, the cage's planks, the maze's stone. */
export type Surface = 'grass' | 'dirt' | 'soil' | 'plank' | 'stone';

/** Where the yard's mask grows less than this share of grass, the ground is bare: dirt. */
const BARE_BELOW = 0.3;
/**
 * A path or plot's dirt is drawn whole inside its edge band (EDGE_BAND wide) and fades to nothing at its outer edge, so a
 * foot counts as on it from the band's middle, half-way: this far in from the outer edge.
 */
const FADE_HALF = EDGE_BAND / 2;

const cageBox: BaseBox = footprint(BASE_PROPS.find((p) => p.kind === 'cage')!);
const soilBoxes: readonly BaseBox[] = BASE_PROPS.filter((p) => p.kind === 'field' || p.kind === 'herbBed').map(footprint);

const inBox = (b: BaseBox, x: number, z: number): boolean => x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ;

/** Whether (x, z) is on a ribbon's dirt: its box, less FADE_HALF at the two sides the soft edge runs along (not its ends). */
function onRibbon(i: number, x: number, z: number): boolean {
  const r = RIBBONS[i], b = r.box, sx = r.along === 'x' ? 0 : FADE_HALF, sz = r.along === 'x' ? FADE_HALF : 0;
  return x >= b.minX + sx && x <= b.maxX - sx && z >= b.minZ + sz && z <= b.maxZ - sz;
}

/** Whether (x, z) is on a plot's dirt: within its `out`, less FADE_HALF, of its core box (or point). */
function onPlot(i: number, x: number, z: number): boolean {
  const p = PLOTS[i], c = p.core, reach = p.out - FADE_HALF;
  const dx = Math.max(c.minX - x, 0, x - c.maxX), dz = Math.max(c.minZ - z, 0, z - c.maxZ);
  return dx * dx + dz * dz <= reach * reach;
}

/**
 * The surface under a foot at world (x, z), the first of: off the grid, grass; outside the yard's cells, stone; on the
 * cage, plank; on a field or the herb bed, soil; on a path or a plot (the pen, the fields' margins, the fire's ring), dirt; where the grass stands less
 * than BARE_BELOW (a house's or the shelter's floor, a wall's foot, a trunk's clear), dirt; elsewhere grass. Pure, and
 * it makes nothing.
 */
export function surfaceAt(x: number, z: number): Surface {
  const cell = worldToCell(x, z);
  if (cell < 0) return 'grass';
  if (!isYard(cell)) return 'stone';
  if (inBox(cageBox, x, z)) return 'plank';
  for (let i = 0; i < soilBoxes.length; i++) if (inBox(soilBoxes[i], x, z)) return 'soil';
  for (let i = 0; i < RIBBONS.length; i++) if (onRibbon(i, x, z)) return 'dirt';
  for (let i = 0; i < PLOTS.length; i++) if (onPlot(i, x, z)) return 'dirt';
  if (grassShare(x, z) < BARE_BELOW) return 'dirt';
  return 'grass';
}

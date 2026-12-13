import * as THREE from 'three';
import { HOUSE_FORMS, SIDES, sideFrame, WALKIN_KINDS, type Side } from '../../core/houseForm';
import { HEARTHS, isSolidFurniture, itemBox, roomItems, type FurnitureKind, type RoomItem } from '../../core/houseRooms';
import { insideWall, POST } from './pure/insideWall';
import { PROBE_GRIDS } from './pure/probeGrid';

// A single R8 atlas shared by all three shell slots and both versions of the furniture.
// Two bands per house for floors and worktops, then a row of four walls per house type.
// All six huts share the same wall layout. Their belongings only differ on the horizontal maps.
const W = 128, H = 96, COLS = 4, ROWS = Math.ceil(PROBE_GRIDS.length / COLS);
const WIDTH = COLS * W, WALL_H = 48, WALL_START = ROWS * 2 * H, HEIGHT = WALL_START + WALKIN_KINDS.length * WALL_H;
export const WALL_BAND = WALL_START / HEIGHT;
let atlas: THREE.DataTexture | null = null;

const walls = PROBE_GRIDS.map(({ p, ix, iz, top }) => SIDES.map((side, i) => {
  const end = side === 'left' || side === 'right';
  return {
    ...sideFrame(side, ix, iz), half: end ? iz : ix,
    height: top + (end ? HOUSE_FORMS[p.kind].rise : 0),
    x: W * i, y: WALL_START + WALL_H * WALKIN_KINDS.indexOf(p.kind),
  };
}));

/** The plaster's inward normal selects one wall. Keep the filter footprint inside its own tile. */
export function wallUV(h: number, p: THREE.Vector3, n: THREE.Vector3, target: Uint16Array, i: number): void {
  const side: Side = n.z < -.5 ? 'front' : n.z > .5 ? 'back' : n.x > 0 ? 'left' : 'right';
  const w = walls[h][SIDES.indexOf(side)];
  const u = .5 + (w.ux * p.x + w.uz * p.z) / (2 * w.half);
  target[2 * i] = Math.round((w.x + Math.min(W - .51, Math.max(.51, u * W))) * 65535 / WIDTH);
  target[2 * i + 1] = Math.round((w.y + Math.min(WALL_H - .51, Math.max(.51, p.y / w.height * WALL_H))) * 65535 / HEIGHT);
}

/** Project the shallow frame and the backs of the furniture onto the plaster once at load.
 * Further from the plaster, a shadow gets wider and weaker. The work stays local to each footprint. */
function wallShade(data: Uint8Array, h: number, items: readonly RoomItem[]): void {
  const { p, top } = PROBE_GRIDS[h];
  for (const [index, wall] of walls[h].entries()) {
    const { half, height, ux, uz, nx, nz } = wall;
    const du = 2 * half / W, dy = height / WALL_H;
    const cast = (u0: number, u1: number, y0: number, y1: number, width: number, opacity: number) => {
      const lo = Math.max(0, Math.floor((half + u0 - 2 * width) / du)), hi = Math.min(W, Math.ceil((half + u1 + 2 * width) / du));
      const start = Math.max(0, Math.floor((y0 - 2 * width) / dy)), end = Math.min(WALL_H, Math.ceil((y1 + 2 * width) / dy));
      for (let j = start; j < end; j++) {
        const y = (j + .5) * dy, b = Math.max(y0 - y, y - y1, 0);
        let at = (wall.y + j) * WIDTH + wall.x + lo;
        for (let i = lo; i < hi; i++, at++) {
          const u = (i + .5) * du - half, a = Math.max(u0 - u, u - u1, 0);
          data[at] = Math.round(data[at] * (1 - opacity * Math.exp(-(a * a + b * b) / (width * width))));
        }
      }
    };
    const { beams } = insideWall(p.kind, SIDES[index], half, top);
    for (const b of beams) cast(b.u0, b.u1, b.y0, b.y1, .063 + b.depth, .48);
    for (const s of [-1, 1]) cast(s * half - POST, s * half + POST, 0, top, .24, .55);
    if (p.kind === 'cookhouse' || p.kind === 'chartHouse') {
      const hearth = HEARTHS[p.kind];
      if (nx === -hearth.open) cast(hearth.z0, hearth.z1, 0, height, .3, .71);
    }
    for (const item of items) {
      if (!isSolidFurniture(item.kind) && item.kind !== 'pegsClothes' && item.kind !== 'toolWall') continue;
      const b = itemBox(item), dist = nx ? nx * (wall.ox - (nx > 0 ? b.x1 : b.x0)) : nz * (wall.oz - (nz > 0 ? b.z1 : b.z0));
      if (dist > .42) continue;
      const u = ux * item.x + uz * item.z, radius = (ux ? b.x1 - b.x0 : b.z1 - b.z0) / 2;
      const gap = Math.max(0, dist);
      cast(u - radius, u + radius, item.y, item.y + item.size[2], .16 + gap, .45 * Math.exp(-gap * 6));
    }
  }
}

export function contactUV(h: number, x: number, z: number, elevated: boolean, target: Uint16Array, i: number): void {
  const { ix, iz } = PROBE_GRIDS[h];
  const u = Math.min(W - .5, Math.max(.5, (.5 + x / (2 * ix)) * W));
  const v = Math.min(H - .5, Math.max(.5, (.5 + z / (2 * iz)) * H));
  target[2 * i] = Math.round((h % COLS * W + u) * 65535 / WIDTH);
  target[2 * i + 1] = Math.round(((Math.floor(h / COLS) + (elevated ? ROWS : 0)) * H + v) * 65535 / HEIGHT);
}

export const TOPS: ReadonlySet<FurnitureKind> = new Set([
  'tableLong', 'tableSmall', 'writingDesk', 'workbench', 'bench', 'chest', 'sawhorse',
]);

const OMIT = new Set<FurnitureKind>([
  'bellRope', 'potChain', 'curtain', 'toolWall', 'pegsClothes', 'hangingHerbs', 'onions', 'towels',
  'chart', 'rug', 'shavings', 'ladder', 'plank',
]);

function stamp(data: Uint8Array, h: number, item: RoomItem): void {
  if (item.y > 1 || OMIT.has(item.kind)) return;
  const { ix, iz } = PROBE_GRIDS[h], dx = 2 * ix / W, dz = 2 * iz / H;
  const base = h % COLS * W + (Math.floor(h / COLS) + (item.y > .1 ? ROWS : 0)) * H * WIDTH;
  const c = Math.cos(item.rot), s = Math.sin(item.rot), a = item.size[0] / 2, b = item.size[1] / 2;
  const elevated = item.y > .1, legged = TOPS.has(item.kind) && item.kind !== 'chest';
  const softness = elevated ? .063 : legged ? .23 : .15;
  const rx = Math.abs(c) * a + Math.abs(s) * b + softness * 2, rz = Math.abs(s) * a + Math.abs(c) * b + softness * 2;
  const x0 = Math.max(0, Math.floor((ix + item.x - rx) / dx)), x1 = Math.min(W, Math.ceil((ix + item.x + rx) / dx));
  const z0 = Math.max(0, Math.floor((iz + item.z - rz) / dz)), z1 = Math.min(H, Math.ceil((iz + item.z + rz) / dz));
  for (let j = z0; j < z1; j++) for (let i = x0; i < x1; i++) {
    const x = (i + .5) * dx - ix - item.x, z = (j + .5) * dz - iz - item.z;
    const u = Math.abs(c * x - s * z), v = Math.abs(s * x + c * z);
    const d2 = Math.max(0, u - a * .8) ** 2 + Math.max(0, v - b * .8) ** 2;
    let transmission = 1 - (legged ? .36 : .63) * Math.exp(-d2 / (softness * softness));
    if (legged) {
      const foot = item.kind === 'bench'
        ? (u - a + .2) ** 2 + Math.max(0, v - b * .66) ** 2
        : (u - a + .08) ** 2 + (v - b + .08) ** 2;
      transmission *= 1 - .7 * Math.exp(-foot / .015);
    }
    const at = base + j * WIDTH + i;
    data[at] = Math.round(data[at] * transmission);
  }
}

export function roomContacts(): THREE.DataTexture {
  if (atlas) return atlas;
  const data = new Uint8Array(WIDTH * HEIGHT).fill(255);
  const ready = new Set<string>();
  PROBE_GRIDS.forEach(({ p }, h) => {
    const items = roomItems(p.id, p.kind);
    for (const item of items) stamp(data, h, item);
    if (!ready.has(p.kind)) wallShade(data, h, items);
    ready.add(p.kind);
  });
  data[0] = 255; // (0, 0) is reserved for surfaces that receive no contact shadows
  atlas = new THREE.DataTexture(data, WIDTH, HEIGHT, THREE.RedFormat, THREE.UnsignedByteType);
  atlas.name = 'roomContacts';
  atlas.minFilter = atlas.magFilter = THREE.LinearFilter;
  atlas.needsUpdate = true;
  return atlas;
}

import * as THREE from 'three';
import { roomItems, type FurnitureKind, type RoomItem } from '../../core/houseRooms';
import { PROBE_GRIDS } from './pure/probeGrid';

// A single R8 atlas shared by all three shell slots and both versions of the furniture.
// Upper half for floor shadows, lower half for objects on counters, benches and chest lids.
const W = 128, H = 96, COLS = 4, ROWS = Math.ceil(PROBE_GRIDS.length / COLS);
const WIDTH = COLS * W, HEIGHT = ROWS * 2 * H;
let atlas: THREE.DataTexture | null = null;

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
  PROBE_GRIDS.forEach(({ p }, h) => {
    for (const item of roomItems(p.id, p.kind)) stamp(data, h, item);
  });
  data[0] = 255; // (0, 0) is reserved for surfaces that receive no contact shadows
  atlas = new THREE.DataTexture(data, WIDTH, HEIGHT, THREE.RedFormat, THREE.UnsignedByteType);
  atlas.name = 'roomContacts';
  atlas.minFilter = atlas.magFilter = THREE.LinearFilter;
  atlas.needsUpdate = true;
  return atlas;
}

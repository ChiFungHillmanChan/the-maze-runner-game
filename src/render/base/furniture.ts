import type { FurnitureKind, RoomItem } from '../../core/houseRooms';
import type { Solid } from './solid';

// The rooms' things as code-built placeholders (base detail part 6.5), each in its own frame: x along its width, z along
// its depth, y up from its foot, its middle at (0, 0). Every one is a PLACEHOLDER (code-built) until the Tripo model is
// baked: render/base/rooms draws the props file's model instead once the file holds it (core/houseRooms FURNITURE_MODEL).
// The 'wood' slot wears the timber texture; 'plaster' is cloth, straw, paper and food, and 'stone' is iron, pottery and
// glass, both in their vertex colour alone (render/base/rooms' aTex); 'glass' is what glows when its lamp is lit (a
// lantern's panes, a candle's flame).

/** Oak, darker oak, pale deal, straw, iron, pottery, linen, parchment. */
const OAK = 0xd9c4ae;
const DARK = 0x9a8270;
const DEAL = 0xf0e2cc;
const STRAW = 0xd8c08a;
const IRON = 0x3a3c3e;
const POT = 0xb07a58;
const LINEN = 0xe8e0cc;
const PAPER = 0xe8dcb8;

type Build = (s: Solid, i: RoomItem) => void;

/** A table: a top `t` thick on four legs set in from its corners. PLACEHOLDER (code-built) until the Tripo model is baked. */
function table(s: Solid, w: number, d: number, h: number, t = 0.06, col = OAK): void {
  s.box('wood', 0, h - t, 0, w, t, d, { color: col });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) s.box('wood', sx * (w / 2 - 0.08), 0, sz * (d / 2 - 0.08), 0.07, h - t, 0.07, { color: DARK });
}

/** A bed or cot: a frame, a straw mattress, a pillow and a blanket (thrown back, or tucked), or bare: folded. PLACEHOLDER (code-built) until the Tripo model is baked. */
function bed(s: Solid, i: RoomItem, bare: boolean): void {
  const [w, d] = i.size, tint = i.tint ?? 0x8a6a4a;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) s.box('wood', sx * (w / 2 - 0.04), 0, sz * (d / 2 - 0.04), 0.08, sx < 0 ? 0.62 : 0.4, 0.08, { color: DARK });
  for (const sz of [-1, 1]) s.box('wood', 0, 0.2, sz * (d / 2 - 0.03), w, 0.12, 0.05, { color: OAK });
  for (const sx of [-1, 1]) s.box('wood', sx * (w / 2 - 0.03), 0.2, 0, 0.05, 0.12, d, { color: OAK });
  s.box('plaster', 0, 0.3, 0, w - 0.1, bare ? 0.1 : 0.14, d - 0.1, { color: STRAW });
  if (bare) {
    s.box('plaster', w / 2 - 0.45, 0.4, 0, 0.5, 0.08, 0.4, { color: tint });
    return;
  }
  // The head at −x: the pillow, then the blanket from the foot, its top fold turned back.
  s.box('plaster', -w / 2 + 0.25, 0.44, 0, 0.36, 0.1, d - 0.25, { color: LINEN });
  const back = i.variant === 1;
  const b0 = -w / 2 + (back ? 0.95 : 0.5);
  s.box('plaster', (b0 + w / 2 - 0.05) / 2, 0.44, back ? 0.08 : 0, w / 2 - 0.05 - b0, 0.05, d - (back ? 0.05 : 0.02), { color: tint });
  s.box('plaster', b0 - 0.12, 0.445, back ? 0.1 : 0, 0.24, 0.07, d - 0.1, { color: tint, rot: [0, 0, back ? 0.25 : 0] });
}

/** A bench: a plank on two trestles. PLACEHOLDER (code-built) until the Tripo model is baked. */
function bench(s: Solid, w: number, d: number, h: number): void {
  s.box('wood', 0, h - 0.05, 0, w, 0.05, d, { color: OAK });
  for (const sx of [-1, 1]) s.box('wood', sx * (w / 2 - 0.2), 0, 0, 0.06, h - 0.05, d - 0.04, { color: DARK });
}

/** Shelves on two uprights, each holding a row of jars. PLACEHOLDER (code-built) until the Tripo model is baked. */
function shelves(s: Solid, w: number, d: number, h: number, jars: boolean): void {
  for (const sx of [-1, 1]) s.box('wood', sx * (w / 2 - 0.03), 0, 0, 0.05, h, d, { color: DARK });
  const rows = 4;
  for (let r = 0; r < rows; r++) {
    const y = 0.15 + (r * (h - 0.25)) / (rows - 1);
    s.box('wood', 0, y, 0, w - 0.1, 0.03, d, { color: OAK });
    if (!jars || r === rows - 1) continue;
    for (let k = 0; k < 5; k++) {
      const x = -w / 2 + 0.2 + (k * (w - 0.4)) / 4, tall = 0.14 + ((k + r) % 3) * 0.05;
      s.cyl('stone', x, y + 0.03, 0, 0.055 + ((k * 7 + r) % 3) * 0.01, tall, 7, { color: [POT, 0x6a7a5a, 0xc8b898][(k + r) % 3] });
    }
  }
}

/** A scroll rack: a frame of pigeonholes with rolled maps. PLACEHOLDER (code-built) until the Tripo model is baked. */
function scrollRack(s: Solid, w: number, d: number, h: number): void {
  shelves(s, w, d, h, false);
  for (let r = 0; r < 3; r++) for (let k = 0; k < 6; k++) {
    const y = 0.2 + (r * (h - 0.25)) / 3, x = -w / 2 + 0.16 + (k * (w - 0.32)) / 5;
    s.cyl('plaster', x, y, 0, 0.045, d - 0.04, 6, { color: PAPER, rot: [Math.PI / 2, 0, 0] });
  }
}

const BUILD: Readonly<Record<FurnitureKind, Build>> = {
  bed: (s, i) => bed(s, i, false),
  bedBare: (s, i) => bed(s, i, true),
  tableLong: (s, i) => table(s, i.size[0], i.size[1], i.size[2], 0.08),
  tableSmall: (s, i) => table(s, i.size[0], i.size[1], i.size[2]),
  writingDesk: (s, i) => {
    table(s, i.size[0], i.size[1], i.size[2]);
    s.box('wood', 0, i.size[2], -i.size[1] / 2 + 0.08, i.size[0], 0.18, 0.12, { color: DARK });
    s.cyl('stone', 0.35, i.size[2], -0.1, 0.035, 0.06, 6, { color: 0x202428 });
  },
  bench: (s, i) => bench(s, i.size[0], i.size[1], i.size[2]),
  stool: (s, i) => {
    s.cyl('wood', 0, i.size[2] - 0.05, 0, i.size[0] / 2, 0.05, 8, { color: OAK });
    for (let k = 0; k < 3; k++) {
      const a = (k * 2 * Math.PI) / 3;
      s.cyl('wood', Math.cos(a) * 0.1, 0, Math.sin(a) * 0.1, 0.022, i.size[2] - 0.05, 5, { color: DARK });
    }
  },
  chair: (s, i) => {
    table(s, i.size[0], i.size[1], 0.46, 0.05);
    for (const sx of [-1, 1]) s.box('wood', sx * (i.size[0] / 2 - 0.04), 0.46, -i.size[1] / 2 + 0.04, 0.05, 0.49, 0.05, { color: DARK });
    s.box('wood', 0, 0.72, -i.size[1] / 2 + 0.04, i.size[0] - 0.08, 0.2, 0.03, { color: OAK });
  },
  unfinishedChair: (s, i) => {
    s.box('wood', 0, 0.41, 0, i.size[0], 0.05, i.size[1], { color: DEAL });
    for (const [x, z] of [[-1, -1], [1, 1]] as const) s.box('wood', x * (i.size[0] / 2 - 0.05), 0, z * (i.size[1] / 2 - 0.05), 0.05, 0.41, 0.05, { color: DEAL });
    s.box('wood', 0.3, 0, 0.1, 0.05, 0.05, 0.42, { color: DEAL, rot: [0, 0.4, 0] });
  },
  chest: (s, i) => {
    const [w, d, h] = i.size;
    s.box('wood', 0, 0, 0, w, h - 0.04, d, { color: OAK });
    s.box('wood', 0, h - 0.06, 0, w + 0.03, 0.06, d + 0.03, { color: DARK });
    for (const sx of [-1, 1]) s.box('stone', sx * (w / 2 - 0.12), 0.04, d / 2, 0.04, h - 0.06, 0.012, { color: IRON });
  },
  shelfJars: (s, i) => shelves(s, i.size[0], i.size[1], i.size[2], true),
  scrollRack: (s, i) => scrollRack(s, i.size[0], i.size[1], i.size[2]),
  barrel: (s, i) => {
    const r = i.size[0] / 2, h = i.size[2];
    s.cyl('wood', 0, 0, 0, r * 0.88, h / 2, 10, { color: OAK, top: r });
    s.cyl('wood', 0, h / 2, 0, r, h / 2, 10, { color: OAK, top: r * 0.88 });
    for (const y of [0.12, h - 0.16]) s.cyl('stone', 0, y, 0, r * 0.93, 0.04, 10, { color: IRON });
  },
  hangingHerbs: (s, i) => {
    s.box('wood', 0, i.size[2], 0, i.size[0], 0.03, 0.03, { color: DARK });
    for (let k = 0; k < 5; k++) s.cyl('plaster', -i.size[0] / 2 + 0.1 + k * ((i.size[0] - 0.2) / 4), 0.12 + (k % 2) * 0.06, 0, 0.05, i.size[2] - 0.15 - (k % 2) * 0.06, 6, { color: [0x6a7a4a, 0x8a8a4a, 0x5a6a3a][k % 3], top: 0.015 });
  },
  onions: (s, i) => {
    s.cyl('plaster', 0, 0, 0, 0.012, i.size[2], 4, { color: STRAW });
    for (let k = 0; k < 6; k++) s.cyl('plaster', ((k % 2) - 0.5) * 0.08, 0.05 + k * 0.08, 0, 0.045, 0.07, 6, { color: 0xc89a5a });
  },
  herbRack: (s, i) => {
    const [w, d, h] = i.size;
    for (const sx of [-1, 1]) s.box('wood', sx * (w / 2 - 0.03), 0, 0, 0.05, h, d, { color: DARK });
    for (let r = 0; r < 3; r++) {
      const y = 0.55 + r * 0.42;
      s.box('wood', 0, y, 0, w, 0.03, 0.03, { color: OAK });
      for (let k = 0; k < 6; k++) s.cyl('plaster', -w / 2 + 0.15 + k * ((w - 0.3) / 5), y - 0.28, 0, 0.045, 0.28, 5, { color: [0x6a7a4a, 0x8a7a4a, 0x7a8a5a][(k + r) % 3], top: 0.015 });
    }
  },
  basinStand: (s, i) => {
    table(s, i.size[0], i.size[1], i.size[2] - 0.08, 0.04);
    s.cyl('stone', 0, i.size[2] - 0.12, 0, 0.2, 0.1, 10, { color: 0xc8c0b0, top: 0.24 });
  },
  lantern: (s, i) => {
    const h = i.size[2];
    s.box('stone', 0, 0, 0, i.size[0], 0.03, i.size[1], { color: IRON });
    s.box('stone', 0, h - 0.06, 0, i.size[0], 0.04, i.size[1], { color: IRON });
    s.cyl('stone', 0, h - 0.02, 0, 0.05, 0.04, 6, { color: IRON, top: 0.01 });
    s.box('glass', 0, 0.03, 0, i.size[0] - 0.04, h - 0.09, i.size[1] - 0.04, { color: 0xffe0a0 });
  },
  candle: (s, i) => {
    s.cyl('stone', 0, 0, 0, 0.05, 0.015, 8, { color: POT });
    s.cyl('plaster', 0, 0.015, 0, 0.02, i.size[2] - 0.05, 6, { color: 0xf4ecd8 });
    if (i.variant === 1) s.cyl('glass', 0, i.size[2] - 0.035, 0, 0.01, 0.035, 4, { color: 0xffd080, top: 0 });
  },
  workbench: (s, i) => {
    table(s, i.size[0], i.size[1], i.size[2], 0.1, DEAL);
    s.box('wood', 0, 0.15, 0, i.size[0] - 0.2, 0.04, i.size[1] - 0.2, { color: OAK });
    s.box('stone', i.size[0] / 2 - 0.15, i.size[2] - 0.12, i.size[1] / 2, 0.18, 0.16, 0.12, { color: IRON });
  },
  toolWall: (s, i) => {
    const [w, , h] = i.size;
    s.box('wood', 0, 0, 0, w, h, 0.03, { color: DEAL });
    for (let k = 0; k < 6; k++) {
      const x = -w / 2 + 0.2 + k * ((w - 0.4) / 5);
      s.box('wood', x, h * 0.25, 0.03, 0.03, h * 0.6 - (k % 2) * 0.15, 0.03, { color: DARK });
      s.box('stone', x, h * 0.25 + h * 0.6 - (k % 2) * 0.15, 0.03, 0.1, 0.06, 0.02, { color: IRON });
    }
  },
  sawhorse: (s, i) => {
    const [w, d, h] = i.size;
    s.box('wood', 0, h - 0.08, 0, w, 0.08, 0.1, { color: DEAL });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) s.box('wood', sx * (w / 2 - 0.1), 0, sz * (d / 2 - 0.12), 0.05, h - 0.06, 0.05, { color: DEAL, rot: [sz * 0.3, 0, 0] });
  },
  plank: (s, i) => s.box('wood', 0, 0, 0, i.size[0], i.size[2], i.size[1], { color: DEAL }),
  shavings: (s, i) => {
    for (let k = 0; k < 7; k++) s.box('plaster', ((k * 37) % 9) / 9 * i.size[0] - i.size[0] / 2, 0.005, ((k * 53) % 7) / 7 * i.size[1] - i.size[1] / 2, 0.14, 0.012, 0.06, { color: 0xf0dcb0, turnY: k });
  },
  grindstone: (s, i) => {
    const [w, d] = i.size;
    for (const sz of [-1, 1]) s.box('wood', 0, 0, sz * (d / 2 - 0.04), w, 0.55, 0.06, { color: DARK });
    s.cyl('stone', 0, 0.62 - 0.07, -d / 2 + 0.07, 0.35, d - 0.14, 14, { color: 0x8a847a, rot: [Math.PI / 2, 0, 0] });
    s.box('stone', 0.05, 0.6, d / 2, 0.03, 0.03, 0.18, { color: IRON });
  },
  ropeCoil: (s, i) => {
    s.cyl('plaster', 0, 0, 0, i.size[0] / 2, i.size[2], 12, { color: 0x9a7a50 });
    s.cyl('plaster', 0, i.size[2], 0, i.size[0] / 4, 0.005, 8, { color: 0x5a4630 });
  },
  pegsClothes: (s, i) => {
    const [w, , h] = i.size;
    s.box('wood', 0, h - 0.1, 0, w, 0.1, 0.03, { color: OAK });
    for (let k = 0; k < 3; k++) {
      const x = -w / 2 + 0.2 + k * ((w - 0.4) / 2);
      s.box('wood', x, h - 0.07, 0.03, 0.025, 0.025, 0.08, { color: DARK });
      s.box('plaster', x, h - 0.75 + (k % 2) * 0.1, 0.06, 0.32, 0.65 - (k % 2) * 0.1, 0.05, { color: [0x6a5a4a, 0x4a5a6a, 0x8a6a3a][k] });
    }
  },
  waterJug: (s, i) => s.cyl('stone', 0, 0, 0, i.size[0] / 2, i.size[2], 9, { color: POT, top: i.size[0] / 3 }),
  mug: (s, i) => s.cyl('stone', 0, 0, 0, i.size[0] / 2, i.size[2], 8, { color: 0x8a6a4a }),
  bowl: (s, i) => s.cyl('stone', 0, 0, 0, i.size[0] / 3, i.size[2], 9, { color: 0xa08060, top: i.size[0] / 2 }),
  book: (s, i) => {
    s.box('plaster', 0, 0, 0, i.size[0], i.size[2], i.size[1], { color: 0x6a3a2a });
    s.box('plaster', 0.005, 0.005, 0, i.size[0] - 0.01, i.size[2] - 0.01, i.size[1] + 0.004, { color: PAPER });
  },
  cookPot: (s, i) => {
    s.cyl('stone', 0, 0.06, 0, i.size[0] / 2.4, i.size[2] - 0.06, 10, { color: 0x2a2826, top: i.size[0] / 2 });
    for (let k = 0; k < 3; k++) s.cyl('stone', Math.cos(k * 2.1) * 0.12, 0, Math.sin(k * 2.1) * 0.12, 0.015, 0.08, 4, { color: IRON });
  },
  potChain: (s, i) => s.cyl('stone', 0, 0, 0, 0.012, i.size[2] + 1.2, 4, { color: IRON }),
  pan: (s, i) => {
    s.cyl('stone', 0.1, 0, 0, 0.14, i.size[2], 10, { color: 0x2a2826, top: 0.15 });
    s.box('stone', -0.12, i.size[2] - 0.02, 0, 0.22, 0.02, 0.03, { color: IRON });
  },
  bread: (s, i) => s.box('plaster', 0, 0, 0, i.size[0], i.size[2], i.size[1], { color: 0xc8904a }),
  vegPile: (s, i) => {
    for (let k = 0; k < 6; k++) s.cyl('plaster', ((k % 3) - 1) * 0.13, 0, (Math.floor(k / 3) - 0.5) * 0.14, 0.06, 0.09, 7, { color: [0xd88a3a, 0x7a9a4a, 0xb04a3a][k % 3], top: 0.03 });
  },
  choppingBoard: (s, i) => s.box('wood', 0, 0, 0, i.size[0], i.size[2], i.size[1], { color: DEAL }),
  knife: (s, i) => {
    s.box('stone', 0.06, 0, 0, i.size[0] * 0.6, 0.01, 0.03, { color: 0xb0b4b8 });
    s.box('wood', -0.1, 0, 0, i.size[0] * 0.35, 0.02, 0.025, { color: DARK });
  },
  ladle: (s, i) => {
    s.box('wood', 0, 0, 0, i.size[0] * 0.75, 0.02, 0.025, { color: OAK });
    s.cyl('wood', i.size[0] * 0.4, 0, 0, 0.045, 0.04, 7, { color: OAK });
  },
  hammer: (s, i) => {
    s.box('wood', 0, 0, 0, i.size[0], 0.03, 0.03, { color: OAK });
    s.box('stone', i.size[0] / 2 - 0.03, 0, 0, 0.05, 0.04, 0.11, { color: IRON });
  },
  grainSack: (s, i) => s.cyl('plaster', 0, 0, 0, i.size[0] / 2, i.size[2], 8, { color: 0xc8b088, top: i.size[0] / 3.5 }),
  seedBag: (s, i) => s.cyl('plaster', 0, 0, 0, i.size[0] / 2, i.size[2], 7, { color: 0xb8a078, top: i.size[0] / 4 }),
  basketVeg: (s, i) => {
    s.cyl('wood', 0, 0, 0, i.size[0] / 2.3, i.size[2], 10, { color: 0xc8a068, top: i.size[0] / 2 });
    for (let k = 0; k < 4; k++) s.cyl('plaster', ((k % 2) - 0.5) * 0.14, i.size[2] - 0.04, (Math.floor(k / 2) - 0.5) * 0.12, 0.06, 0.08, 6, { color: [0xd88a3a, 0x7a9a4a][k % 2], top: 0.03 });
  },
  mortar: (s, i) => {
    s.cyl('stone', 0, 0, 0, i.size[0] / 2.3, i.size[2], 9, { color: 0x9a9a92, top: i.size[0] / 2 });
    s.cyl('stone', 0.02, i.size[2] - 0.03, 0, 0.018, 0.14, 5, { color: 0x8a8a82, rot: [0, 0, 0.5] });
  },
  rug: (s, i) => {
    s.box('plaster', 0, 0, 0, i.size[0], i.size[2], i.size[1], { color: i.tint ?? 0x8a5a40 });
    s.box('plaster', 0, 0.001, 0, i.size[0] - 0.2, i.size[2], i.size[1] - 0.2, { color: 0xc8a878 });
    s.box('plaster', 0, 0.002, 0, i.size[0] - 0.3, i.size[2], i.size[1] - 0.3, { color: i.tint ?? 0x8a5a40 });
  },
  chart: (s, i) => s.box('plaster', 0, 0, 0, i.size[0], i.size[2], i.size[1], { color: PAPER }),
  ladder: (s, i) => {
    const [w, d, h] = i.size;
    for (const sx of [-1, 1]) s.box('wood', sx * (w / 2 - 0.03), 0, 0, 0.05, h, d * 0.6, { color: OAK });
    // Solid rotates about the cylinder's midpoint. Both ends should touch the rails.
    const length = w - 0.06;
    for (let y = 0.28; y < h - 0.1; y += 0.3) s.cyl('wood', 0, y - length / 2, 0, 0.018, length, 7, { color: DARK, rot: [0, 0, -Math.PI / 2] });
  },
  bellRope: (s, i) => {
    s.cyl('plaster', 0, 0, 0, 0.018, i.size[2], 5, { color: 0x9a7a50 });
    s.cyl('plaster', 0, -0.05, 0, 0.03, 0.18, 6, { color: 0x8a6a40 });
  },
  towels: (s, i) => {
    // Folded, in a stack of three.
    for (let k = 0; k < 3; k++) s.box('plaster', 0.01 * k, k * 0.035, 0, i.size[0] * 0.6, 0.033, i.size[2] * 0.6, { color: k === 1 ? 0xd8ccb0 : LINEN, turnY: 0.08 * k });
  },
  curtain: (s, i) => {
    // Its pleats: drawn across the window, as built (render/base/rooms gathers it to its side by day).
    const [w, , h] = i.size, n = 4;
    for (let k = 0; k < n; k++) s.box('plaster', -w / 2 + (k + 0.5) * (w / n), 0, (k % 2) * 0.02, w / n + 0.01, h, 0.02, { color: i.tint ?? LINEN });
    s.box('wood', 0, h, 0, w + 0.05, 0.03, 0.03, { color: DARK });
  },
};

/** Item `i` on `s` in the frame `s` is at (the item's own, render/base/rooms sets it). */
export function buildItem(s: Solid, i: RoomItem): void {
  BUILD[i.kind](s, i);
}

import * as THREE from 'three';
import { MAZE_CELL, MAZE_EXIT, MAZE_START, MAZE_WALLS, type GreyWorld, type GreyWorldId } from '../../story/grey';
import { Shape } from './shape';

// The six small worlds' art (beta spec §10.1, stage 09): the dev's own abandoned games, each a frozen diorama in its
// glowing cube, its protagonist standing still where story/grey says, facing the way you come (south, +z). Original
// art only: made of plain boxes, balls and cones in the dev's own odd palettes, nothing like any real game. Each world is
// one merged, unlit, vertex-coloured mesh (shape.ts), built in metres local to its centre, its floor at y 0.
// - Jump Bun (2014): a steamed bun on a grass tile, brick ledges in the air, coins, clouds, a flag.
// - Night Rally (2016): a strip of night road, kerbs, a chequered start, a teal car, the driver in a white helmet,
//   streetlamps, a dark skyline with lit windows.
// - Pocket Pal (2018): a round lilac pet by its empty bowl, its yellow house, a fence, hearts above (two of three empty).
// - Last Signal (2020): a radio operator by sandbags and crates, a lattice mast with a red light, a bunker wall.
// - untitled_project_5 (2022): grey boxes on a pink and black missing texture, a capsule for a hero, an editor's arrows.
// - MAZE!! (2009): a 3 × 3 maze in big green pixels on black, a red arrow at the start, a yellow star at the exit.

/** Each world's glow: the colour of its cube's edges and fill. */
export const GLOW: Readonly<Record<GreyWorldId, number>> = Object.freeze({
  jump: 0xfff0a0, rally: 0x9db8ff, pal: 0xffb3d9, signal: 0xc8f0a0, untitled: 0xff5cb4, maze: 0x7dff9a,
});

/** The tile each world stands on: thin, so you walk onto it, not up it. */
const TILE = 0.04;

type Hero = Readonly<{ x: number; z: number }>;

function jumpBun(s: Shape, size: number, h: Hero): void {
  const half = size / 2;
  s.box(0, 0, 0, size, TILE, size, 0x86d46e);
  // A grass-topped rise at the back left, and the pillar the model's solid is (x 2.2..4.6, z -1.2..1.2).
  s.box(-3.5, 0, -4, 4, 1.0, 2.6, 0xa0683a).box(-3.5, 1.0, -4, 4, 0.22, 2.6, 0x7fd05e);
  s.box(3.4, 0, 0, 2.4, 1.1, 2.4, 0xa0683a).box(3.4, 1.1, 0, 2.4, 0.22, 2.4, 0x7fd05e);
  // Brick ledges in the air, lighter on top.
  for (const [x, y, z, w] of [[0.6, 2.6, -2, 2.4], [-1.6, 4.0, -3.4, 2.0], [3.2, 5.2, -4.4, 1.6]] as const) {
    s.box(x, y, z, w, 0.45, 1.1, 0xc8743c).box(x, y + 0.45, z, w, 0.08, 1.1, 0xe8a066);
  }
  // A row of coins over the first ledge.
  for (let i = 0; i < 4; i++) s.cyl(-0.3 + i * 0.6, 3.5, -2, 0.22, 0.22, 0.06, 0xffd23c, 'z', 12);
  // The goal: a pole with a ball on top and a red pennant.
  s.cyl(5, 0, -5, 0.06, 0.06, 4.4, 0xe8e8e8).ball(5, 4.5, -5, 0.14, 0xffd23c, 1, 8);
  s.box(5.4, 3.7, -5, 0.8, 0.5, 0.04, 0xe2483c);
  // Clouds, puffs of three.
  for (const [x, y, z] of [[-3, 8.4, -3], [2.6, 9.2, 0.6], [-0.4, 7.6, -5]] as const) {
    s.ball(x, y, z, 0.7, 0xffffff, 0.75).ball(x + 0.7, y - 0.1, z, 0.55, 0xffffff, 0.75).ball(x - 0.7, y - 0.1, z, 0.5, 0xffffff, 0.75);
  }
  // Bun: a steamed bun, pleated on top, two dot eyes and pink cheeks, little feet.
  s.ball(h.x, 0.42, h.z, 0.46, 0xfbf6ea, 0.82, 14);
  s.cone(h.x, 0.72, h.z, 0.16, 0.16, 0xf0e6d0, 8);
  for (const sx of [-1, 1]) {
    s.box(h.x + sx * 0.14, 0.44, h.z + 0.41, 0.07, 0.11, 0.04, 0x1a1a1a);
    s.box(h.x + sx * 0.27, 0.36, h.z + 0.36, 0.1, 0.05, 0.04, 0xff9bb0);
    s.ball(h.x + sx * 0.18, 0.08, h.z + 0.12, 0.11, 0xc8743c, 0.6, 8);
  }
  void half;
}

function nightRally(s: Shape, size: number, h: Hero): void {
  s.box(0, 0, 0, size, TILE, size, 0x24262d);
  // The road along x, its kerbs red and white, dashes down its middle.
  s.box(0, TILE, 1.6, size, 0.02, 3.4, 0x3a3d46);
  for (let i = 0; i < 12; i++) {
    const x = -5.5 + i, kerb = i % 2 === 0 ? 0xd8443c : 0xf0f0f0;
    s.box(x, 0, -0.15, 1, 0.12, 0.3, kerb).box(x, 0, 3.35, 1, 0.12, 0.3, kerb);
    if (i % 2 === 0) s.box(x + 0.5, TILE + 0.02, 1.6, 0.6, 0.01, 0.1, 0xf4f4f4);
  }
  // The start: two posts and a chequered bar over the road.
  s.box(-4.6, 0, -0.5, 0.18, 3.4, 0.18, 0x8a8f9c).box(-4.6, 0, 3.7, 0.18, 3.4, 0.18, 0x8a8f9c);
  for (let i = 0; i < 8; i++) s.box(-4.6, 3.1, -0.3 + i * 0.5, 0.2, 0.4, 0.5, i % 2 === 0 ? 0x111111 : 0xf4f4f4);
  // Streetlamps, their heads lit.
  for (const x of [-2.4, 2.8]) {
    s.cyl(x, 0, -0.9, 0.07, 0.07, 3.6, 0x555a66).box(x, 3.5, -0.5, 0.12, 0.1, 0.9, 0x555a66).box(x, 3.36, -0.1, 0.5, 0.14, 0.4, 0xfff0b0);
  }
  // Cones by the road.
  for (const [x, z] of [[1.8, 4.1], [3.2, 4.2], [4.6, 4.0]] as const) {
    s.cone(x, 0, z, 0.22, 0.6, 0xff7a2a, 10).cyl(x, 0.28, z, 0.13, 0.15, 0.1, 0xf4f4f4);
  }
  // A dark skyline at the back, a few windows lit.
  for (const [x, w, ht] of [[-4.2, 2.6, 4.2], [-1.4, 2.2, 6.2], [1.2, 2.4, 3.4], [4, 2.8, 5.2]] as const) {
    s.box(x, 0, -4.6, w, ht, 1.8, 0x1b1f30);
    for (let r = 1; r < ht - 0.6; r += 1.1) for (const dx of [-0.5, 0.4]) if ((r * 7 + dx * 13 + x) % 3 > 1) s.box(x + dx, r, -3.68, 0.34, 0.4, 0.04, 0xffd77a);
  }
  // The car (the model's solid: x -2.6..1.4, z 0.6..2.6), nose to the start: teal, a dark cabin, a white number disc.
  const cx = -0.6, cz = 1.6;
  s.box(cx, 0.22, cz, 3.8, 0.6, 1.8, 0x2bb3a5).box(cx + 0.3, 0.82, cz, 2.0, 0.5, 1.5, 0x1d6f69);
  s.box(cx - 0.75, 0.85, cz, 0.1, 0.42, 1.36, 0x223355);
  s.box(cx + 1.75, 0.82, cz, 0.3, 0.12, 1.9, 0x1d6f69).box(cx + 1.75, 0.6, cz, 0.12, 0.24, 0.2, 0x1d6f69);
  s.box(cx, 0.82, cz, 3.8, 0.02, 0.24, 0xf4f4f4);
  s.cyl(cx + 0.2, 0.52, cz + 0.91, 0.28, 0.28, 0.02, 0xf4f4f4, 'z', 14).box(cx + 0.2, 0.46, cz + 0.925, 0.06, 0.24, 0.01, 0x111111);
  for (const sz of [-1, 1]) {
    s.box(cx - 1.91, 0.48, cz + sz * 0.6, 0.04, 0.16, 0.36, 0xfff3b0);
    for (const sx of [-1.2, 1.2]) s.cyl(cx + sx, 0.32, cz + sz * 0.95, 0.32, 0.32, 0.3, 0x16171b, 'z', 12);
  }
  // The driver: red suit, white helmet, its visor dark.
  for (const sx of [-1, 1]) s.box(h.x + sx * 0.12, 0, h.z, 0.18, 0.8, 0.22, 0x8e1f1f);
  s.box(h.x, 0.8, h.z, 0.56, 0.62, 0.3, 0xd23a32);
  for (const sx of [-1, 1]) s.box(h.x + sx * 0.36, 0.86, h.z, 0.14, 0.56, 0.16, 0xd23a32);
  s.ball(h.x, 1.68, h.z, 0.24, 0xf2f2f2, 1, 12).box(h.x, 1.6, h.z + 0.2, 0.32, 0.12, 0.08, 0x1a2238);
}

function pocketPal(s: Shape, size: number, h: Hero): void {
  s.box(0, 0, 0, size, TILE, size, 0xa9e6bb);
  // A white picket fence round the back and sides.
  for (let i = 0; i < 11; i++) s.box(-5 + i, 0, -5.5, 0.12, 0.8, 0.08, 0xfafafa);
  for (let i = 0; i < 9; i++) {
    s.box(-5.5, 0, -4.5 + i, 0.08, 0.8, 0.12, 0xfafafa).box(5.5, 0, -4.5 + i, 0.08, 0.8, 0.12, 0xfafafa);
  }
  s.box(0, 0.55, -5.5, 10.4, 0.1, 0.06, 0xfafafa).box(-5.5, 0.55, -0.5, 0.06, 0.1, 9, 0xfafafa).box(5.5, 0.55, -0.5, 0.06, 0.1, 9, 0xfafafa);
  // Its house (the model's solid: x -3.6..-0.6, z -3.4..-0.6): yellow, a pink pyramid roof, a round door.
  s.box(-2.1, 0, -2, 2.8, 1.8, 2.6, 0xffe08a).cone(-2.1, 1.8, -2, 2.2, 1.3, 0xff8fb1, 4, { ry: Math.PI / 4 });
  s.cyl(-2.1, 0.7, -0.69, 0.48, 0.48, 0.04, 0x6b4a3a, 'z', 14).box(-2.1, 0, -0.69, 0.96, 0.7, 0.04, 0x6b4a3a);
  // The empty bowl, a ball, two flowers.
  s.cyl(h.x - 1.1, 0, h.z + 0.3, 0.36, 0.28, 0.18, 0x6aa7ff, 'y', 14).cyl(h.x - 1.1, 0.12, h.z + 0.3, 0.3, 0.3, 0.07, 0x2a3a66, 'y', 14);
  s.ball(2.8, 0.26, 0.4, 0.26, 0xff5a5a, 1, 10).box(2.8, 0.25, 0.4, 0.54, 0.05, 0.05, 0xffffff);
  for (const [x, z, c] of [[3.6, -3, 0xff7ab8], [1.2, -4.4, 0xffd23c]] as const) s.cyl(x, 0, z, 0.03, 0.03, 0.5, 0x3c9a4a, 'y', 5).ball(x, 0.56, z, 0.14, c, 1, 8);
  // Three hearts over the house, one full and two empty: it has not been fed in years.
  const HEART = ['01010', '11111', '11111', '01110', '00100'];
  for (let k = 0; k < 3; k++) {
    HEART.forEach((row, r) => [...row].forEach((on, c) => {
      if (on === '1') s.box(-3.0 + k * 0.9 + c * 0.13, 4.1 - r * 0.13, -2, 0.12, 0.12, 0.12, k === 0 ? 0xff4f8f : 0xb8b8c0);
    }));
  }
  // Pal: round and lilac, a pale belly, two ears, big eyes with a shine, little feet; sat, waiting to be fed.
  s.ball(h.x, 0.48, h.z, 0.52, 0xb9a6ff, 0.9, 14).ball(h.x, 0.42, h.z + 0.24, 0.32, 0xe7e0ff, 0.9, 10);
  for (const sx of [-1, 1]) {
    s.cone(h.x + sx * 0.26, 0.82, h.z - 0.04, 0.13, 0.42, 0xa08cf0, 8, { rz: -sx * 0.4 });
    s.ball(h.x + sx * 0.18, 0.6, h.z + 0.44, 0.09, 0x1a1a2a, 1.3, 8).ball(h.x + sx * 0.16, 0.66, h.z + 0.5, 0.03, 0xffffff, 1, 6);
    s.ball(h.x + sx * 0.24, 0.07, h.z + 0.24, 0.12, 0xa08cf0, 0.55, 8);
  }
}

function lastSignal(s: Shape, size: number, h: Hero): void {
  s.box(0, 0, 0, size, TILE, size, 0x8b8466);
  // Sandbags in an arc behind the operator, two rows.
  for (let i = 0; i < 7; i++) {
    const a = Math.PI * (0.15 + (0.7 * i) / 6), x = h.x - Math.cos(a) * 2.2, z = h.z - Math.sin(a) * 2.2;
    for (let row = 0; row < 2; row++) s.box(x, row * 0.34, z, 0.72, 0.34, 0.42, row ? 0xc4b386 : 0xb8a77a, { ry: Math.PI / 2 - a });
  }
  // The crates (the model's solid: x 1.6..3.2, z -0.6..1.0), a barrel, the radio on the near one.
  s.box(2.4, 0, 0.2, 1.5, 1.0, 1.5, 0x9a6a3a).box(2.4, 1.0, 0.2, 0.9, 0.7, 0.9, 0x8a5c30);
  s.box(2.4, 0.45, 0.96, 1.5, 0.1, 0.02, 0x6b4624).box(2.4, 0.45, -0.56, 1.5, 0.1, 0.02, 0x6b4624);
  s.cyl(4.2, 0, -1.6, 0.4, 0.4, 1.1, 0x4f5a3a, 'y', 12).cyl(4.2, 0.35, -1.6, 0.41, 0.41, 0.06, 0x3a4229, 'y', 12);
  s.box(2.4, 1.7, 0.2, 0.6, 0.36, 0.4, 0x3d4a2c).cyl(2.25, 1.88, 0.41, 0.06, 0.06, 0.02, 0xd8d0a0, 'z', 8);
  // A bunker wall at the back, its slit dark.
  s.box(1.2, 0, -4.6, 6.4, 2.0, 1.2, 0x8f8f86).box(1.2, 1.2, -3.99, 4.4, 0.18, 0.02, 0x1e1e1a);
  // The mast: four legs, a rung each metre, a red light on top.
  const mx = -3.8, mz = -3.6, mh = 7;
  for (const [dx, dz] of [[-0.25, -0.25], [0.25, -0.25], [-0.25, 0.25], [0.25, 0.25]] as const) s.box(mx + dx, 0, mz + dz, 0.06, mh, 0.06, 0x6c6c66);
  for (let y = 1; y < mh; y += 1) s.box(mx, y, mz - 0.25, 0.5, 0.05, 0.05, 0x6c6c66).box(mx, y, mz + 0.25, 0.5, 0.05, 0.05, 0x6c6c66).box(mx - 0.25, y, mz, 0.05, 0.05, 0.5, 0x6c6c66).box(mx + 0.25, y, mz, 0.05, 0.05, 0.5, 0x6c6c66);
  s.ball(mx, mh + 0.15, mz, 0.18, 0xff3030, 1, 8);
  // The operator: olive, a helmet, a radio pack and its aerial, a rifle slung on the back.
  for (const sx of [-1, 1]) s.box(h.x + sx * 0.12, 0, h.z, 0.18, 0.82, 0.22, 0x4a5531);
  s.box(h.x, 0.82, h.z, 0.56, 0.62, 0.32, 0x5d6b3e).box(h.x, 0.92, h.z + 0.02, 0.6, 0.4, 0.34, 0x46502d);
  for (const sx of [-1, 1]) s.box(h.x + sx * 0.36, 0.88, h.z, 0.14, 0.54, 0.16, 0x5d6b3e);
  s.ball(h.x, 1.62, h.z, 0.17, 0xd8b48c, 1.1, 10).ball(h.x, 1.72, h.z, 0.22, 0x4a5531, 0.6, 10);
  s.box(h.x, 0.86, h.z - 0.28, 0.42, 0.5, 0.24, 0x2f3a22).cyl(h.x + 0.14, 1.36, h.z - 0.3, 0.012, 0.012, 1.3, 0x222222, 'y', 4);
  s.box(h.x - 0.1, 1.0, h.z - 0.2, 0.06, 0.08, 0.9, 0x232323, { rx: 0.2, rz: 0.9 });
}

function untitled(s: Shape, size: number, h: Hero): void {
  // The floor is the missing texture: eight by eight, pink and black.
  const n = 8, cell = size / n;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    s.box(-size / 2 + (i + 0.5) * cell, 0, -size / 2 + (j + 0.5) * cell, cell, TILE, cell, (i + j) % 2 === 0 ? 0xff5cb4 : 0x161616);
  }
  // Default shapes, grey: the cubes (the model's solid: x -3.4..-1.8, z -1.8..-0.2), a ball, a pillar, a tilted slab.
  s.box(-2.6, 0, -1.0, 1.6, 1.6, 1.6, 0xbdbdbd).box(-2.6, 1.6, -1.0, 0.9, 0.9, 0.9, 0xcfcfcf);
  s.ball(2.6, 0.9, -3.2, 0.9, 0xc8c8c8, 1, 12).cyl(3.6, 0, 1.4, 0.45, 0.45, 2.4, 0xb4b4b4, 'y', 10);
  s.box(0.4, 0.5, -4.2, 2.4, 0.16, 1.4, 0xa8a8a8, { rx: 0.3 });
  // A placeholder sign: a post, a white board, a cross on it.
  s.box(-4.4, 0, 2.6, 0.1, 1.8, 0.1, 0x8a8a8a).box(-4.4, 1.8, 2.6, 1.2, 0.8, 0.06, 0xf4f4f4);
  s.box(-4.4, 2.15, 2.64, 1.0, 0.07, 0.02, 0x333333, { rz: 0.55 }).box(-4.4, 2.15, 2.64, 1.0, 0.07, 0.02, 0x333333, { rz: -0.55 });
  // The editor's arrows, red, green and blue, where someone left them.
  s.box(4.0, 0.1, 4.0, 1.4, 0.08, 0.08, 0xe03a3a).cone(4.8, 0.06, 4.0, 0.12, 0.3, 0xe03a3a, 8, { rz: -Math.PI / 2 });
  s.box(3.3, 0.1, 4.0, 0.08, 1.4, 0.08, 0x3ad04a).cone(3.3, 1.5, 4.0, 0.12, 0.3, 0x3ad04a, 8);
  s.box(3.3, 0.1, 4.7, 0.08, 0.08, 1.4, 0x3a6ae0).cone(3.3, 0.06, 5.45, 0.12, 0.3, 0x3a6ae0, 8, { rx: Math.PI / 2 });
  // The spawn ring under the hero, and the hero: a plain capsule with a dark visor.
  s.cyl(h.x, TILE, h.z, 0.7, 0.7, 0.02, 0x4cd964, 'y', 16);
  s.cyl(h.x, 0.35, h.z, 0.35, 0.35, 1.1, 0xd0d0d0, 'y', 14).ball(h.x, 0.35, h.z, 0.35, 0xd0d0d0, 1, 14).ball(h.x, 1.45, h.z, 0.35, 0xd0d0d0, 1, 14);
  s.box(h.x, 1.38, h.z + 0.3, 0.46, 0.16, 0.12, 0x2a2a30);
}

function maze(s: Shape, size: number): void {
  s.box(0, 0, 0, size, TILE, size, 0x0e0e16);
  const half = (3 * MAZE_CELL) / 2;
  // The cells' floor, a pixel's gap round each.
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) {
    s.box(-half + (c + 0.5) * MAZE_CELL, TILE, -half + (r + 0.5) * MAZE_CELL, MAZE_CELL - 0.12, 0.02, MAZE_CELL - 0.12, 0x1e2a78);
  }
  // Its walls as the model has them, green, a lighter top.
  for (const [x0, x1, z0, z1] of MAZE_WALLS) {
    s.box((x0 + x1) / 2, 0, (z0 + z1) / 2, x1 - x0, 0.8, z1 - z0, 0x2ee05a).box((x0 + x1) / 2, 0.8, (z0 + z1) / 2, x1 - x0, 0.1, z1 - z0, 0x8dffaa);
  }
  // A red arrow on the start, pointing in; a yellow star over the exit.
  const sx = -half + (MAZE_START[0] + 0.5) * MAZE_CELL, sz = -half + (MAZE_START[1] + 0.5) * MAZE_CELL;
  for (const [dx, dz] of [[0, -0.36], [-0.12, -0.24], [0.12, -0.24], [0, -0.12], [0, 0], [0, 0.12], [0, 0.24]] as const) s.box(sx + dx, TILE + 0.02, sz + dz, 0.12, 0.03, 0.12, 0xff3a3a);
  const ex = -half + (MAZE_EXIT[0] + 0.5) * MAZE_CELL, ez = -half + (MAZE_EXIT[1] + 0.5) * MAZE_CELL;
  for (const [dx, dy] of [[0, 0], [-0.16, 0], [0.16, 0], [0, 0.16], [0, -0.16], [-0.3, 0.06], [0.3, 0.06], [-0.16, -0.3], [0.16, -0.3]] as const) {
    s.box(ex + dx, 1.1 + dy, ez, 0.15, 0.15, 0.15, 0xffe23a);
  }
}

const ART: Readonly<Record<GreyWorldId, (s: Shape, size: number, hero: Hero) => void>> = {
  jump: jumpBun, rally: nightRally, pal: pocketPal, signal: lastSignal, untitled, maze: (s, size) => maze(s, size),
};

/** World `w`'s diorama: one geometry, local to its centre (the mesh is put at the centre). */
export function worldGeometry(w: GreyWorld): THREE.BufferGeometry {
  const s = new Shape();
  ART[w.id](s, w.size, w.hero ?? { x: 0, z: 0 });
  return s.build();
}

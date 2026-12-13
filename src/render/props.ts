import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CONFIG } from '../config';
import { SIDE_UNIT, WALL_FACE, cellCenter, type Dir } from '../core/grid';
import type { PagePlacement } from '../core/pages';
import type { ExitPlacement, HideSpot } from '../core/placements';
import { mulberry32 } from '../core/rng';
import { chunkedInstances } from './chunks';
import { hideRecessGeometry, hideRecessMaterial } from './gfx/hideRecess';
import { flatGain, projectUv } from './gfx/projectUv';
import { sessionSurfaces } from './gfx/surfaces';
import type { Textures } from './textures';

/**
 * Stands `o` on the floor against the face of the wall on `side` of `cell`. In `o`'s own frame the wall face is
 * the plane z = 0, +z points into the cell and +x runs along the face.
 */
export function placeOnWall<T extends THREE.Object3D>(o: T, cell: number, side: Dir): T {
  const c = cellCenter(cell);
  const [nx, nz] = SIDE_UNIT[side];
  o.position.set(c.x + nx * WALL_FACE, 0, c.z + nz * WALL_FACE);
  o.rotation.set(0, Math.atan2(-nx, -nz), 0);
  return o;
}

/** A primitive already moved into place, with the flat colour it is painted. */
export interface Part {
  geo: THREE.BufferGeometry;
  color: number;
}

type V3 = readonly [number, number, number];
const euler = new THREE.Euler();
const quat = new THREE.Quaternion();
const matrix = new THREE.Matrix4();

/** `geo` scaled, turned and moved to `at`, painted `color`. The XYZ Euler `rot` turns about z first, then y, then x. */
export function part(geo: THREE.BufferGeometry, color: number, at: V3, rot: V3 = [0, 0, 0], scale: V3 = [1, 1, 1]): Part {
  quat.setFromEuler(euler.set(rot[0], rot[1], rot[2]));
  matrix.compose(new THREE.Vector3(...at), quat, new THREE.Vector3(...scale));
  return { geo: geo.applyMatrix4(matrix), color };
}

/**
 * One vertex-coloured, non-indexed geometry from many parts, so a whole prop is a single draw. `withUv` keeps each
 * part's texture coordinates (every part must have them), for a textured material.
 */
export function mergeParts(parts: Part[], withUv = false): THREE.BufferGeometry {
  const color = new THREE.Color();
  const geos = parts.map((p) => {
    const g = p.geo.index ? p.geo.toNonIndexed() : p.geo;
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal' && !(withUv && name === 'uv')) g.deleteAttribute(name);
    }
    color.setHex(p.color);
    const n = g.getAttribute('position').count;
    const rgb = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i += 3) {
      rgb[i] = color.r;
      rgb[i + 1] = color.g;
      rgb[i + 2] = color.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    return g;
  });
  const merged = mergeGeometries(geos);
  if (!merged) throw new Error('mergeParts: parts do not share attributes');
  return merged;
}

/**
 * Smooth-shaded, vertex-coloured stone, wood and metal for merged props: it takes the normals its geometry carries (a
 * box's faces stay faces, a cone, a lathe or a torus roll), as the base's own materials do, so the runners' and the
 * story's props sit in the same light as the yard.
 */
export function partsMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, side: THREE.DoubleSide });
}

/** Give a merged carving a grain in local metres while retaining its painted tints.
 * The exit and stone landmarks share the projection program. Limbs carry their own grain direction. */
export function carvedMaterial(surface: 'mazerock' | 'bark', normalScale = 1): THREE.MeshStandardMaterial {
  const set = sessionSurfaces().set(surface);
  const mat = surface === 'bark' ? partsMaterial() : projectUv(partsMaterial());
  mat.map = set.map;
  mat.normalMap = set.normalMap;
  mat.normalScale.setScalar(normalScale);
  mat.roughnessMap = set.roughnessMap;
  mat.color.copy(flatGain(surface));
  return mat;
}

export function partsMesh(name: string, parts: Part[], material: THREE.Material, withUv = false): THREE.Mesh {
  const mesh = new THREE.Mesh(mergeParts(parts, withUv), material);
  mesh.name = name;
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

let glow: THREE.DataTexture | null = null;

/** A soft round additive glow, built in plain JS so it works in Node too. */
function glowTexture(): THREE.DataTexture {
  if (glow) return glow;
  const n = 64;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const d = Math.hypot(x + 0.5 - n / 2, y + 0.5 - n / 2) / (n / 2);
      const i = (y * n + x) * 4;
      data.fill(255, i, i + 3);
      data[i + 3] = Math.round(255 * Math.max(0, 1 - d) ** 2);
    }
  }
  glow = new THREE.DataTexture(data, n, n);
  glow.magFilter = glow.minFilter = THREE.LinearFilter;
  glow.needsUpdate = true;
  return glow;
}

export function glowMaterial(color: number, opacity: number): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    map: glowTexture(), color, opacity, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Pages

const PAGE_W = 0.34;
const PAGE_H = 0.44;
/** Height of a page's centre on the wall. */
const PAGE_Y = 1.5;
const PAGE_GLOW = 0xffd9a0;

/**
 * A torn page pinned to its wall face at chest height, glowing faintly so it can be found at night. A page held by
 * someone (its cell is -1) hangs in no wall: it is an empty, hidden group, so the page's index in the world's list
 * still names its prop.
 */
export function buildPage(pp: PagePlacement, tex: Textures): THREE.Object3D {
  const g = new THREE.Group();
  g.name = `page${pp.page}`;
  if (pp.cell < 0) {
    g.visible = false;
    return g;
  }
  const paper = new THREE.Mesh(
    new THREE.PlaneGeometry(PAGE_W, PAGE_H),
    new THREE.MeshStandardMaterial({ map: tex.paper, emissive: PAGE_GLOW, emissiveMap: tex.paper, emissiveIntensity: 0.4, roughness: 0.95 }),
  );
  paper.name = 'paper';
  paper.position.set(0, PAGE_Y, 0.03);
  paper.rotation.z = (((pp.page * 37) % 11) - 5) * 0.025; // each page hangs a little askew
  paper.receiveShadow = true;
  const pin = new THREE.Mesh(new THREE.SphereGeometry(0.02, 6, 4), new THREE.MeshStandardMaterial({ color: 0x7a2a20, roughness: 0.5 }));
  pin.position.set(0, PAGE_Y + PAGE_H / 2 - 0.05, 0.045);
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), glowMaterial(PAGE_GLOW, 0.32));
  halo.name = 'pageGlow';
  halo.position.set(0, PAGE_Y, 0.015);
  g.add(halo, paper, pin);
  return placeOnWall(g, pp.cell, pp.side);
}

// ---------------------------------------------------------------------------------------------------------------
// Hide spots

const RECESS_W = 1.3;
const RECESS_H = 2.3;
const CURTAIN_H = 2.7;
const HIDE_VINE_COLOR = 0xa7cb79;

/** A round-topped crevice outline, its foot on the floor. */
function recessGeometry(): THREE.BufferGeometry {
  const r = RECESS_W / 2;
  const s = new THREE.Shape();
  s.moveTo(-r, 0);
  s.lineTo(-r, RECESS_H - r);
  s.absarc(0, RECESS_H - r, r, Math.PI, 0, true);
  s.lineTo(r, 0);
  s.closePath();
  return new THREE.ShapeGeometry(s, 10).translate(0, 0, 0.012);
}

/** Stagger the crowns and splay the hanging ends. The three layers sit
 * clear of one another and of the recess, even near the sides. */
function curtainGeometry(): THREE.BufferGeometry {
  const strands = [
    { x: -0.4, z: 0.04, w: 0.84, top: -0.07, slope: 0.46, lean: -0.08, foot: 0.15, flip: false },
    { x: 0.38, z: 0.08, w: 0.8, top: -0.03, slope: -0.29, lean: 0.12, foot: 0.03, flip: true },
    { x: 0.06, z: 0.12, w: 0.92, top: 0.17, slope: -0.17, lean: -0.15, foot: 0.18, flip: false },
  ].map(({ x, z, w, top, slope, lean, foot, flip }) => {
    const g = new THREE.PlaneGeometry(w, CURTAIN_H), uv = g.getAttribute('uv'), p = g.getAttribute('position');
    for (let i = 0; i < uv.count; i++) {
      const u = uv.getX(i), v = uv.getY(i), offset = u - 0.5;
      p.setXYZ(i, x + offset * w * (1 - 0.21 * v) + lean * (1 - v), v ? CURTAIN_H + top + offset * slope : foot, z + 0.025 * (1 - v));
      if (flip) uv.setX(i, 1 - u);
    }
    g.computeVertexNormals();
    return g;
  });
  return mergeGeometries(strands)!;
}

/** Break up the straight cut at the crown with the leaf colour already
 * sampled here. Leave the player's separate veil and its gaps untouched. */
function curtainMaterial(map: THREE.Texture): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map, color: HIDE_VINE_COLOR, alphaTest: 0.5, roughness: 0.85, side: THREE.DoubleSide });
  m.customProgramCacheKey = () => 'hideVines:crown';
  m.onBeforeCompile = (s) => {
    const hook = '#include <map_fragment>';
    if (!s.fragmentShader.includes(hook)) throw new Error('hideVines: missing map fragment');
    s.fragmentShader = s.fragmentShader.replace(hook, `${hook}
      #ifdef USE_MAP
        float leaf = sampledDiffuseColor.g;
        float flank = abs( vMapUv.x * 2.0 - 1.0 );
        float crown = smoothstep( 0.82, 1.0, vMapUv.y + 0.12 * flank * flank );
        diffuseColor.a *= 1.0 - smoothstep( 0.0, 0.17, crown - 0.9 * leaf );
        diffuseColor.rgb *= mix( vec3( 0.58, 0.65, 0.83 ), vec3( 1.46, 1.06, 0.88 ), leaf );
      #endif`);
  };
  return m;
}

/**
 * Every hide spot as a dark recess on the wall face and a curtain of vines in front of it, each kind instanced per
 * chunk (render/chunks): two draws per chunk that holds any. Shared geometry and materials, no per-spot lights. The
 * recess is the walls' own stone in deep shade (gfx/hideRecess 'shade'), lit and shadowed as the wall round it, so it
 * reads as a hollow in every light and never as a flat black cut-out.
 */
export function buildHideSpots(spots: readonly HideSpot[], tex: Textures): THREE.Group {
  const onWall = (i: number, o: THREE.Object3D): void => {
    placeOnWall(o, spots[i].cell, spots[i].side);
  };
  const recess = chunkedInstances(hideRecessGeometry(recessGeometry()), hideRecessMaterial('shade'), spots.length, onWall, { name: 'hideRecess', receiveShadow: true });
  const vines = chunkedInstances(
    curtainGeometry(),
    curtainMaterial(tex.vine),
    spots.length, onWall, { name: 'hideVines', receiveShadow: true },
  );
  const g = new THREE.Group();
  g.name = 'hideSpots';
  g.add(...recess.meshes, ...vines.meshes);
  return g;
}

/** A burrow mark's side, in metres: well inside the walls of its cell. */
const BURROW_SIZE = 2.6;
/** Just above the floor and the grooves, so the mark never z-fights them. */
const BURROW_Y = 0.006;

/**
 * Where the Husks rise (M10): a cracked, root-split patch of earth at the centre of each burrow cell, instanced per
 * chunk (render/chunks) with one shared geometry and material and no light. Lit like the floor, so it reads by day
 * and is faint by moonlight.
 */
export function buildBurrows(burrows: readonly number[], tex: Textures): THREE.Group {
  const geo = new THREE.PlaneGeometry(BURROW_SIZE, BURROW_SIZE).rotateX(-Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({
    map: tex.burrow, alphaTest: 0.4, roughness: 1, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
  });
  const marks = chunkedInstances(geo, mat, burrows.length, (i, o) => {
    const c = cellCenter(burrows[i]);
    o.position.set(c.x, BURROW_Y, c.z);
    o.rotation.y = (burrows[i] * 2.39996) % (Math.PI * 2); // each one turned its own way; cosmetic
  }, { name: 'burrows', receiveShadow: true });
  const g = new THREE.Group();
  g.name = 'burrows';
  g.add(...marks.meshes);
  return g;
}

/** How far in front of the camera the hiding veil hangs: just past the near plane. */
const VEIL_DISTANCE = 0.16;

/**
 * Strands of vine hung just in front of the camera while the player hides, leaving a gap in the middle to look out
 * through. Add it to the camera; it is hidden until a hide. Unlit and fog-free, so it reads as the dark inside of the
 * curtain whatever the light.
 */
export function buildHideVeil(tex: Textures): THREE.Mesh {
  // (x, width, tilt) per strand, in metres at VEIL_DISTANCE; the view there is about ±0.2 wide and ±0.11 high.
  const strands: readonly (readonly [number, number, number])[] = [
    [-0.215, 0.17, 0.04], [-0.13, 0.08, -0.1], [-0.085, 0.05, 0.16], [0.205, 0.17, -0.05], [0.125, 0.08, 0.12], [0.08, 0.05, -0.18],
  ];
  const geo = mergeGeometries(strands.map(([x, w, tilt], i) => {
    const g = new THREE.PlaneGeometry(w, 0.32).rotateZ(tilt).translate(x, 0.02 * (i % 2), -VEIL_DISTANCE - i * 0.002);
    if (i % 2) {
      const uv = g.getAttribute('uv');
      for (let k = 0; k < uv.count; k++) uv.setX(k, 1 - uv.getX(k));
    }
    return g;
  }))!;
  const veil = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex.vine, color: 0x3a5230, alphaTest: 0.5, side: THREE.DoubleSide, fog: false }));
  veil.name = 'hideVeil';
  veil.frustumCulled = false;
  veil.renderOrder = 10;
  veil.visible = false;
  return veil;
}

// ---------------------------------------------------------------------------------------------------------------
// Exit

const DOOR_W = 2.4;
const DOOR_H = 7;
/** The exit door's opening, which the outer wall behind it opens on while the ending shows the world beyond (render/maze openExitWall). */
export const EXIT_DOOR = Object.freeze({ w: DOOR_W, h: DOOR_H });
/** The wash of light spilling in at the open door, at its fullest. */
const FLOOD = 0.9;
/** The wash's share while the world beyond is shown: the light still spills in, and the slope and the sky read through it. */
const BEYOND_WASH = 0.16;
const SLATE = 0x435458, BASALT = 0x243135, SEAM = 0x11191d;
const BRONZE = 0x98613b, BRASS = 0xe4ae63, PATINA = 0x44877b;
const DIAL_DARK = 0x34302c;
const DIAL_LIT = 0x8ae8ff;
const DIAL_LIT_INTENSITY = 1.2;
const DIALS_Y = 1.5;

/** A sun lock on the sinking slab. Its broken concentric tracks repeat on the keystone above the way out. */
function exitCarving(): { frame: Part[]; slab: Part[]; lamps: Part[] } {
  const frame: Part[] = [], slab: Part[] = [], lamps: Part[] = [];
  const block = (to: Part[], color: number, x: number, y: number, z: number, w: number, h: number, d: number, turn = 0) =>
    to.push(part(new THREE.BoxGeometry(w, h, d), color, [x, y, z], [0, 0, turn]));
  const disk = (to: Part[], color: number, x: number, y: number, z: number, radius: number, depth: number, sides = 12) =>
    to.push(part(new THREE.CylinderGeometry(radius, radius, depth, sides), color, [x, y, z], [Math.PI / 2, 0, 0]));
  const sun = (to: Part[], y: number, z: number, face: number, r: number) => {
    disk(to, BRONZE, 0, y, z, r, 0.08, 32);
    disk(to, SEAM, 0, y, z + face * 0.045, r * 0.92, 0.04, 32);
    for (let i = 0; i < 3; i++) {
      const radius = r * (0.8 - 0.19 * i);
      for (let k = 0; k < 3; k++) {
        const angle = (i + 2 * k) * Math.PI / 3;
        const arc = new THREE.TorusGeometry(radius, r * 0.042, 4, 9, Math.PI * 0.55);
        to.push(part(arc, i === 1 ? PATINA : BRASS, [0, y, z + face * 0.07], [0, 0, angle]));
      }
    }
    disk(to, BRASS, 0, y, z + face * 0.09, 0.24 * r, 0.075, 8);
    disk(to, PATINA, 0, y, z + face * 0.13, 0.17 * r, 0.05, 8);
  };
  block(slab, BASALT, 0, DOOR_H / 2, 0.13, DOOR_W, DOOR_H, 0.22);
  for (const s of [-1, 1]) {
    block(slab, SLATE, s * 0.6, 3.5, 0.25, 1.13, 6.85, 0.04);
    for (const x of [0.08, 1.1]) block(slab, BRONZE, s * x, 3.5, 0.28, 0.045, 6.8, 0.045);
    for (const y of [0.42, 2.2, 5.6, 6.5]) {
      block(slab, SEAM, s * 0.6, y, 0.28, 1.1, 0.12, 0.05);
      block(slab, BRASS, s * 0.6, y, 0.31, 0.95, 0.03, 0.02);
    }
  }
  sun(slab, 3.93, 0.32, 1, 0.9);
  for (let i = 0; i < 24; i++) {
    const a = i * Math.PI / 12;
    block(slab, i % 3 ? BRONZE : BRASS, Math.sin(a), 3.93 + Math.cos(a), 0.31, 0.04, i % 3 ? 0.09 : 0.21, 0.05, -a);
  }
  block(slab, BRONZE, 0, DIALS_Y, 0.32, 2.12, 0.59, 0.12);
  block(slab, SEAM, 0, DIALS_Y, 0.38, 2.03, 0.5, 0.06);
  for (let i = 0; i < CONFIG.PAGES; i++) disk(slab, BRASS, dialX(i), DIALS_Y, 0.42, 0.148, 0.07);

  // PlaceOnWall sets the inner face at z = 0. The outer carving stays shallow, clear of the last row of walkers.
  for (const face of [1, -1]) {
    const out = face < 0;
    const z = (depth: number) => out ? -CONFIG.WALL_T - depth * 0.48 : depth;
    block(frame, BASALT, 0, 7.61, z(0.19), 3.36, 1.2, out ? 0.21 : 0.42);
    for (const y of [7.1, 8.1]) block(frame, BRONZE, 0, y, z(0.41), 3.38, 0.14, 0.11);
    sun(frame, 7.6, z(0.44), face, 0.49);
    for (const s of [-1, 1]) {
      const x = s * 1.445;
      block(frame, SEAM, x, 3.52, z(0.16), 0.47, 7.04, out ? 0.2 : 0.34);
      for (let i = 0; i < 7; i++) {
        const y = i + 0.5;
        block(frame, i % 2 ? BASALT : SLATE, x, y, z(0.34), 0.44, 0.96, out ? 0.15 : 0.32);
        block(frame, BRONZE, x, y, z(0.5), 0.15, 0.94, 0.055);
        block(lamps, BRASS, x, y, z(0.56), 0.048, 0.78, 0.035);
        disk(frame, BRASS, x, i + 0.99, z(0.54), 0.113, 0.06, 8);
        disk(frame, SEAM, x, i + 0.99, z(0.54) + face * 0.035, 0.071, 0.025, 8);
      }
      for (const y of [0.24, 6.79]) {
        block(frame, BASALT, x, y, z(0.4), 0.475, 0.48, out ? 0.25 : 0.52);
        block(frame, BRONZE, x, y, z(0.4), 0.49, 0.086, out ? 0.28 : 0.55);
      }
      for (const dy of [-1, 1]) block(frame, BRASS, s * 1.04, 7.6 + dy * 0.16, z(0.425), 0.88, 0.048, 0.04, dy * s * 0.24);
    }
  }
  return { frame, slab, lamps };
}

const dialX = (i: number): number => (i - (CONFIG.PAGES - 1) / 2) * 0.32;

/** The outside of the lock, revealed only by the ending. Its stone wings stop at the nearer maze corner. */
function exitFacade(exit: ExitPlacement): Part[] {
  const pieces: Part[] = [];
  const rnd = mulberry32(729);
  const c = cellCenter(exit.cell), [nx, nz] = SIDE_UNIT[exit.side];
  const along = c.z * nx - c.x * nz;
  const face = -CONFIG.WALL_T;
  const stone = [0x4b504e, 0x555451, 0x414745, 0x545148, 0x474749];
  const block = (color: number, x: number, y: number, w: number, h: number, d: number, turn = 0) =>
    pieces.push(part(new THREE.BoxGeometry(w, h, d), color, [x, y, face - d / 2], [0, 0, turn]));
  for (const s of [-1, 1]) {
    const reach = Math.min(22, CONFIG.GRID * CONFIG.CELL / 2 - s * along);
    const start = 1.68;
    block(SEAM, s * (start + reach) / 2, 6, reach - start, 12, 0.082);
    for (let row = 0; row < 10; row++) {
      const y = 0.6 + row * 1.2;
      let x = start;
      for (let i = 0; x < reach; i++) {
        const w = Math.min(reach - x, i === 0 && row % 2 ? 1.3 : 2.6);
        block(stone[(row * 3 + i) % stone.length], s * (x + w / 2), y, w - 0.024, 1.17, 0.115 + 0.008 * ((row + i) % 3));
        x += w;
      }
    }
    // Stepped counterweights and the two exposed arcs of a much larger dial.
    for (let x = 2.05; x + 0.3 < reach; x += 4.4) {
      block(BASALT, s * x, 6.1, 0.52, 12.2, 0.23);
      block(BRONZE, s * x, 6.1, 0.08, 12.2, 0.26);
      for (const y of [0.54, 3.9, 7.25, 10.6]) block(SLATE, s * x, y, 0.58, 0.68, 0.31);
      // Ivy hangs from the cross-pieces, each strand two colours of folded leaves in the same draw as the stone.
      for (let strand = 0; strand < 8; strand++) {
        const root = x + (rnd() - 0.35) * 0.8;
        if (root > reach - 0.32) continue;
        const top = strand < 3 ? 3.98 : 7.38, length = 0.6 + rnd() * 3.2;
        const leaves: number[][] = [[], []];
        for (let h = 0; h < length; h += 0.09) {
          const w = (0.18 + rnd() * 0.08) * (1 - h / length * 0.7);
          const dx = rnd() < 0.5 ? w : -w, y = top - h;
          const u = s * (root + 0.1 * Math.sin(h * 3 + strand)), z = face - 0.33 - 0.03 * rnd();
          const mid = [u + dx * 0.34, y - w * 0.75, z - w * 0.5];
          const tip = [u + dx * 0.75, y - w * 1.35, z - w * 0.2];
          leaves[0].push(u, y, z, u - dx * 0.18, y - w * 0.8, z, ...mid, ...mid, u - dx * 0.18, y - w * 0.8, z, ...tip);
          leaves[1].push(u, y, z, ...mid, u + dx * 0.8, y - w * 0.4, z, ...mid, ...tip, u + dx * 0.8, y - w * 0.4, z);
        }
        leaves.forEach((points, i) => {
          const geo = new THREE.BufferGeometry();
          geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
          geo.computeVertexNormals();
          pieces.push({ geo, color: i ? 0x72903e : 0x35582c });
        });
      }
    }
    if (reach < 5.5) continue;
    for (const r of [4.24, 4.84]) {
      const arc = new THREE.TorusGeometry(r, 0.065, 5, 30, 1.9);
      pieces.push(part(arc, BRONZE, [0, 4.1, face - 0.18], [0, 0, (s > 0 ? 0 : Math.PI) - 0.95]));
    }
    for (let i = -10; i <= 10; i++) {
      const a = i * 0.092;
      block(i % 5 === 0 ? BRASS : PATINA, s * 4.54 * Math.cos(a), 4.1 + 4.54 * Math.sin(a), i % 5 === 0 ? 0.46 : 0.22, 0.065, 0.21, s * a);
    }
  }
  block(BASALT, 0, 10.1, 3.36, 3.8, 0.13);
  for (let i = -4; i <= 4; i++) {
    const h = 3.9 - Math.abs(i) * 0.68;
    block(SLATE, i * 0.36, 8.2 + h / 2, 0.33, h, 0.19);
    block(BRONZE, i * 0.36, 8.2 + h / 2, 0.055, h, 0.21);
  }
  return pieces;
}

/** The huge carved door in the outer wall: its frame stays, the door sinks into the floor when the code is right. */
export class ExitProp extends THREE.Group {
  /** The door slab and its dial panel, which sink together. */
  readonly door: THREE.Group;
  readonly dials: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private readonly daylight: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly flood: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly facade: THREE.Mesh;
  private readonly lamps = new THREE.MeshStandardMaterial({ color: BRASS, emissive: 0xffb34c, emissiveIntensity: 0.1 });
  /** How far the door is down (setOpen, 0..1), and whether the world beyond it is shown (showBeyond). */
  private sunk = 0;
  private beyond = false;

  constructor(exit: ExitPlacement) {
    super();
    this.name = 'exit';
    const mat = carvedMaterial('mazerock');
    const carving = exitCarving();
    const frame = partsMesh('exitFrame', carving.frame, mat);
    const slab = partsMesh('exitDoor', carving.slab, mat);
    const lamps = partsMesh('exitLamps', carving.lamps, this.lamps);
    lamps.castShadow = false;
    this.facade = partsMesh('exitFacade', exitFacade(exit), mat);
    this.facade.visible = this.facade.castShadow = false;

    this.dials = new THREE.Mesh(
      mergeGeometries(Array.from({ length: CONFIG.PAGES }, (_, i) =>
        new THREE.CylinderGeometry(0.115, 0.115, 0.05, 20).rotateX(Math.PI / 2).translate(dialX(i), DIALS_Y, 0.46)))!,
      new THREE.MeshStandardMaterial({ color: DIAL_DARK, emissive: DIAL_LIT, emissiveIntensity: 0, roughness: 0.4, metalness: 0.3 }),
    );
    this.dials.name = 'exitDials';

    this.door = new THREE.Group();
    this.door.add(slab, this.dials);

    // What shows through as the door goes down: open sky, and a wash of light spilling into the corridor.
    this.daylight = new THREE.Mesh(new THREE.PlaneGeometry(DOOR_W, DOOR_H), new THREE.MeshBasicMaterial({ color: 0xfff3d6, fog: false }));
    this.daylight.position.set(0, DOOR_H / 2, 0.075); // in front of the plinth while the wall is still whole
    this.daylight.name = 'exitDaylight';
    this.flood = new THREE.Mesh(new THREE.PlaneGeometry(2 * WALL_FACE, 8.5), glowMaterial(0xfff0c8, 0));
    this.flood.name = 'exitFlood';
    this.flood.position.set(0, DOOR_H / 2, 0.7);
    this.daylight.visible = this.flood.visible = false;

    this.add(frame, lamps, this.facade, this.daylight, this.door, this.flood);
    placeOnWall(this, exit.cell, exit.side);
  }

  /** Dark until the player holds every page, then the dials glow. */
  setLit(lit: boolean): void {
    this.dials.material.emissiveIntensity = lit ? DIAL_LIT_INTENSITY : 0;
  }

  /** 0 = shut, 1 = sunk fully into the floor. */
  setOpen(u: number): void {
    const k = Math.min(1, Math.max(0, u));
    this.sunk = k;
    this.lamps.emissiveIntensity = 0.1 + 1.7 * k;
    this.door.position.y = -k * DOOR_H;
    this.door.visible = k < 1;
    this.showLight();
  }

  /**
   * The ending's world beyond the door (render/beyond, the story's `beyond` prop) is shown, or not. While it is, the sky-white
   * plane in the doorway makes way, so the slope and the sky are seen through the opening (Task 18); the wash of light
   * into the corridor stays, thinner (BEYOND_WASH), as at full it would white the view out.
   */
  showBeyond(on: boolean): void {
    if (on === this.beyond) return;
    this.beyond = on;
    this.facade.visible = on;
    this.showLight();
  }

  private showLight(): void {
    this.flood.visible = this.sunk > 0;
    this.flood.material.opacity = FLOOD * this.sunk * (this.beyond ? BEYOND_WASH : 1);
    this.daylight.visible = this.sunk > 0 && !this.beyond;
  }
}

export function buildExit(exit: ExitPlacement): ExitProp {
  return new ExitProp(exit);
}

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CONFIG } from '../config';
import { SIDE_UNIT, cellCenter, type Dir } from '../core/grid';
import type { PagePlacement } from '../core/pages';
import type { ExitPlacement, HideSpot } from '../core/placements';
import { CAMPFIRE, YARD_CRATES } from '../game/collision';
import { BEDROLL_ANCHOR } from '../game/interact';
import type { Textures } from './textures';

/** Distance from a cell centre to the face of the wall on one of its sides. */
export const WALL_FACE = (CONFIG.CELL - CONFIG.WALL_T) / 2;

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

/** One vertex-coloured, non-indexed geometry from many parts, so a whole prop is a single draw. */
export function mergeParts(parts: Part[]): THREE.BufferGeometry {
  const color = new THREE.Color();
  const geos = parts.map((p) => {
    const g = p.geo.index ? p.geo.toNonIndexed() : p.geo;
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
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

/** Flat-shaded, vertex-coloured stone, wood and metal for merged props. */
export function partsMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.88, side: THREE.DoubleSide });
}

function partsMesh(name: string, parts: Part[], material: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(mergeParts(parts), material);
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

function glowMaterial(color: number, opacity: number): THREE.MeshBasicMaterial {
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

/** A torn page pinned to its wall face at chest height, glowing faintly so it can be found at night. */
export function buildPage(pp: PagePlacement, tex: Textures): THREE.Object3D {
  const g = new THREE.Group();
  g.name = `page${pp.page}`;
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
const HIDE_VINE_COLOR = 0xa6d46a;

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

/** Three overlapping strands of vine hanging from above the crevice to the floor. */
function curtainGeometry(): THREE.BufferGeometry {
  const strands = [
    { x: -0.4, z: 0.06, w: 0.8, flip: false },
    { x: 0.38, z: 0.08, w: 0.8, flip: true },
    { x: 0, z: 0.12, w: 0.9, flip: false },
  ].map(({ x, z, w, flip }) => {
    const g = new THREE.PlaneGeometry(w, CURTAIN_H).translate(x, CURTAIN_H / 2, z);
    if (flip) {
      const uv = g.getAttribute('uv');
      for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
    }
    return g;
  });
  return mergeGeometries(strands)!;
}

/**
 * Every hide spot as two instanced draws: a dark recess on the wall face and a curtain of vines in front of it.
 * Shared geometry and materials, no per-spot lights. Instance i is `spots[i]`.
 */
export function buildHideSpots(spots: readonly HideSpot[], tex: Textures): THREE.Group {
  const recess = new THREE.InstancedMesh(recessGeometry(), new THREE.MeshBasicMaterial({ color: 0x070605 }), spots.length);
  recess.name = 'hideRecess';
  const vines = new THREE.InstancedMesh(
    curtainGeometry(),
    new THREE.MeshStandardMaterial({ map: tex.vine, color: HIDE_VINE_COLOR, alphaTest: 0.5, roughness: 0.85, side: THREE.DoubleSide }),
    spots.length,
  );
  vines.name = 'hideVines';
  vines.receiveShadow = true;
  const at = new THREE.Object3D();
  spots.forEach((h, i) => {
    placeOnWall(at, h.cell, h.side).updateMatrix();
    recess.setMatrixAt(i, at.matrix);
    vines.setMatrixAt(i, at.matrix);
  });
  recess.computeBoundingSphere();
  vines.computeBoundingSphere();
  const g = new THREE.Group();
  g.name = 'hideSpots';
  g.add(recess, vines);
  return g;
}

/** A burrow mark's side, in metres: well inside the walls of its cell. */
const BURROW_SIZE = 2.6;
/** Just above the floor and the grooves, so the mark never z-fights them. */
const BURROW_Y = 0.006;

/**
 * Where the Husks rise (M10): a cracked, root-split patch of earth at the centre of each burrow cell, one instanced
 * draw with one material and no light. Lit like the floor, so it reads by day and is faint by moonlight.
 */
export function buildBurrows(burrows: readonly number[], tex: Textures): THREE.InstancedMesh {
  const geo = new THREE.PlaneGeometry(BURROW_SIZE, BURROW_SIZE).rotateX(-Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({
    map: tex.burrow, alphaTest: 0.4, roughness: 1, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
  });
  const marks = new THREE.InstancedMesh(geo, mat, burrows.length);
  marks.name = 'burrows';
  marks.receiveShadow = true;
  const at = new THREE.Object3D();
  burrows.forEach((cell, i) => {
    const c = cellCenter(cell);
    at.position.set(c.x, BURROW_Y, c.z);
    at.rotation.set(0, (cell * 2.39996) % (Math.PI * 2), 0); // each one turned its own way; cosmetic
    at.updateMatrix();
    marks.setMatrixAt(i, at.matrix);
  });
  marks.computeBoundingSphere();
  return marks;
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
const DOOR_STONE = 0x7a6a56;
const DOOR_CARVING = 0x9a8a70;
const FRAME_STONE = 0x5e5850;
const SEAM = 0x2a2622;
const DIAL_DARK = 0x34302c;
const DIAL_LIT = 0x8ae8ff;
const DIAL_LIT_INTENSITY = 1.2;
const DIALS_Y = 1.5;

/** The huge carved door in the outer wall: its frame stays, the door sinks into the floor when the code is right. */
export class ExitProp extends THREE.Group {
  /** The door slab and its dial panel, which sink together. */
  readonly door: THREE.Group;
  readonly dials: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private readonly daylight: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly flood: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;

  constructor(exit: ExitPlacement) {
    super();
    this.name = 'exit';
    const mat = partsMaterial();
    const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

    const frame = partsMesh('exitFrame', [
      ...[-1, 1].flatMap((s) => [
        part(box(0.42, 7.4, 0.6), FRAME_STONE, [s * 1.42, 3.7, 0.3]),
        part(box(0.54, 0.3, 0.7), FRAME_STONE, [s * 1.42, 7.55, 0.35]),
        part(box(0.06, 6.4, 0.04), DOOR_CARVING, [s * 1.42, 3.6, 0.62]),
      ]),
      part(box(3.3, 0.8, 0.66), FRAME_STONE, [0, 7.8, 0.33]),
      part(box(2.6, 0.18, 0.05), DOOR_CARVING, [0, 7.8, 0.68]),
    ], mat);

    const slab = partsMesh('exitDoor', [
      part(box(DOOR_W, DOOR_H, 0.22), DOOR_STONE, [0, DOOR_H / 2, 0.13]),
      part(box(0.04, DOOR_H, 0.02), SEAM, [0, DOOR_H / 2, 0.25]),
      part(new THREE.TorusGeometry(0.75, 0.08, 6, 28), DOOR_CARVING, [0, 4.6, 0.25]),
      part(new THREE.CylinderGeometry(0.32, 0.32, 0.06, 18), DOOR_CARVING, [0, 4.6, 0.26], [Math.PI / 2, 0, 0]),
      part(box(DOOR_W, 0.12, 0.05), DOOR_CARVING, [0, 6.2, 0.26]),
      part(box(DOOR_W, 0.12, 0.05), DOOR_CARVING, [0, 2.6, 0.26]),
      part(box(2.0, 0.5, 0.06), SEAM, [0, DIALS_Y, 0.27]),
    ], mat);

    this.dials = new THREE.Mesh(
      mergeGeometries(Array.from({ length: CONFIG.PAGES }, (_, i) =>
        new THREE.CylinderGeometry(0.12, 0.12, 0.05, 20).rotateX(Math.PI / 2).translate(-0.8 + i * 0.32, DIALS_Y, 0.32)))!,
      new THREE.MeshStandardMaterial({ color: DIAL_DARK, emissive: DIAL_LIT, emissiveIntensity: 0, roughness: 0.4, metalness: 0.3 }),
    );
    this.dials.name = 'exitDials';

    this.door = new THREE.Group();
    this.door.add(slab, this.dials);

    // What shows through as the door goes down: open sky, and a wash of light spilling into the corridor.
    this.daylight = new THREE.Mesh(new THREE.PlaneGeometry(DOOR_W, DOOR_H), new THREE.MeshBasicMaterial({ color: 0xfff3d6, fog: false }));
    this.daylight.position.set(0, DOOR_H / 2, 0.012);
    this.flood = new THREE.Mesh(new THREE.PlaneGeometry(2 * WALL_FACE, 8.5), glowMaterial(0xfff0c8, 0));
    this.flood.position.set(0, DOOR_H / 2, 0.7);
    this.daylight.visible = this.flood.visible = false;

    this.add(frame, this.daylight, this.door, this.flood);
    placeOnWall(this, exit.cell, exit.side);
  }

  /** Dark until the player holds every page, then the dials glow. */
  setLit(lit: boolean): void {
    this.dials.material.emissiveIntensity = lit ? DIAL_LIT_INTENSITY : 0;
  }

  /** 0 = shut, 1 = sunk fully into the floor. */
  setOpen(u: number): void {
    const k = Math.min(1, Math.max(0, u));
    this.door.position.y = -k * DOOR_H;
    this.door.visible = k < 1;
    this.daylight.visible = this.flood.visible = k > 0;
    this.flood.material.opacity = 0.9 * k;
  }
}

export function buildExit(exit: ExitPlacement): ExitProp {
  return new ExitProp(exit);
}

// ---------------------------------------------------------------------------------------------------------------
// Yard

const FIRE_INTENSITY = 9;
const FIRE_RANGE = 11;

/** The bedroll, campfire and crates in the Yard. update() makes the fire flicker. */
export class YardProps extends THREE.Group {
  readonly fire: THREE.PointLight;
  private readonly flames: THREE.Mesh;

  constructor() {
    super();
    this.name = 'yardProps';
    const mat = partsMaterial();
    const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
    // The bedroll lies east-west with its long edge on the anchor's line.
    const bz = BEDROLL_ANCHOR.z + 0.45;
    const bedroll = partsMesh('bedroll', [
      part(box(1.9, 0.06, 0.8), 0x5d5242, [0, 0.03, bz]),
      part(box(1.25, 0.1, 0.82), 0x7a3b2e, [0.2, 0.09, bz]),
      part(box(0.42, 0.14, 0.58), 0xcfc3a5, [-0.68, 0.13, bz]),
      part(new THREE.CylinderGeometry(0.13, 0.13, 0.78, 10), 0x6a3226, [0.86, 0.15, bz], [Math.PI / 2, 0, 0]),
    ], mat);

    const ring = Array.from({ length: 9 }, (_, i) => {
      const a = (i / 9) * Math.PI * 2;
      return part(new THREE.DodecahedronGeometry(0.14), 0x6b655c, [CAMPFIRE.x + Math.cos(a) * 0.5, 0.09, CAMPFIRE.z + Math.sin(a) * 0.5], [a, a * 2, 0]);
    });
    // Three logs, each tipped over and then turned about the vertical, crossing over the embers.
    const logs = [0, 2.1, 4.2].map((a) => part(new THREE.CylinderGeometry(0.06, 0.08, 0.85, 6).rotateX(Math.PI / 2 - 0.25).rotateY(a),
      0x4a3423, [CAMPFIRE.x, 0.14, CAMPFIRE.z]));
    const campfire = partsMesh('campfire', [
      ...ring, ...logs, part(new THREE.CylinderGeometry(0.36, 0.42, 0.03, 12), 0x1a1410, [CAMPFIRE.x, 0.015, CAMPFIRE.z]),
    ], mat);

    this.flames = new THREE.Mesh(
      mergeGeometries([
        new THREE.ConeGeometry(0.22, 0.7, 7).translate(0, 0.35, 0),
        new THREE.ConeGeometry(0.15, 0.5, 7).translate(0.12, 0.25, 0.08),
        new THREE.ConeGeometry(0.13, 0.45, 7).translate(-0.1, 0.22, -0.07),
      ])!,
      new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.flames.name = 'flames';
    this.flames.position.set(CAMPFIRE.x, 0.08, CAMPFIRE.z);

    this.fire = new THREE.PointLight(0xff9a4a, FIRE_INTENSITY, FIRE_RANGE, 2);
    this.fire.name = 'campfireLight';
    this.fire.castShadow = false;
    this.fire.position.set(CAMPFIRE.x, 0.8, CAMPFIRE.z);

    const crates = partsMesh('crates', [
      ...YARD_CRATES.map((k, i) => part(box(k.size, k.size, k.size), i === 0 ? 0x8a6a44 : 0x7a5c3a, [k.x, k.size / 2, k.z], [0, k.turn, 0])),
      part(box(0.6, 0.6, 0.6), 0x8a6a44, [-2.95, 1.1, 2.45], [0, 0.65, 0]), // stacked on the first two
    ], mat);

    this.add(bedroll, campfire, this.flames, this.fire, crates);
  }

  /** Flicker for the fire at `seconds` of real time. Cosmetic, so Math.random is allowed. */
  update(seconds: number): void {
    const f = 0.5 + 0.22 * Math.sin(seconds * 11.3) + 0.14 * Math.sin(seconds * 23.7 + 1.1) + 0.14 * Math.random();
    this.fire.intensity = FIRE_INTENSITY * (0.75 + 0.4 * f);
    this.flames.scale.set(1, 0.75 + 0.5 * f, 1);
  }
}

export function buildYardProps(): YardProps {
  return new YardProps();
}

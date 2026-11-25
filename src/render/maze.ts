import * as THREE from 'three';
import { CONFIG } from '../config';
import { CELL_COUNT, DIRS, cellCenter, cellIdx, edgeCells, edgeCenter, edgeIsVertical, edgeOfSide, type Dir } from '../core/grid';
import { rngFor } from '../core/rng';
import { SECTORS, isYard, sectorOfCell } from '../core/sectors';
import type { World } from '../core/world';
import { boundaryBox, edgeBox, type WallBox } from '../game/collision';
import { TEXTURE_METRES, type Textures } from './textures';

export interface MazeMeshes {
  group: THREE.Group;
  /** One instance per fixed wall, in edge order. */
  fixed: THREE.InstancedMesh;
  boundary: THREE.InstancedMesh;
  /** Indexed like `world.shiftWalls`; each is positioned on its own so it can slide. */
  shift: THREE.Mesh[];
  grooves: THREE.Mesh[];
  /** Two half-leaves per gate, in DIRS order, the -1 side first. */
  gateLeaves: THREE.Mesh[];
  /** Indexed like `world.vaults`; the geometry's base is at y = 0. */
  vaultDoors: THREE.Mesh[];
  /** Hanging ivy on fixed and boundary walls, tinted with the sector's moss colour. */
  ivy: THREE.InstancedMesh;
}

const H = CONFIG.WALL_H;
const T = CONFIG.WALL_T;
const CELL = CONFIG.CELL;
/** A cell plus a thickness, like the collision boxes, so neighbouring walls overlap at the corners. */
const LEN = CELL + T;

// Overlapping boxes would share faces at every junction and z-fight, so the visual sizes are nudged apart by a
// few millimetres: collinear neighbours alternate between two thicknesses, every end face stops just inside the
// perpendicular wall, and moving pieces are thinner than any static wall. 5 mm stays resolvable out to the fog.
const NUDGE = 0.005;
const STATIC_T = [T, T - 2 * NUDGE] as const;
const SHIFT_T = T - 4 * NUDGE;
const VISUAL_LEN = LEN - 6 * NUDGE;
/** Gate leaves and vault doors: thin enough to hide inside a wall. */
const DOOR_T = T - 0.1;
/** Open gate leaves tuck under the wall top. */
const LEAF_H = H - 0.05;

const GROOVE_LEN = 2 * CELL + T;
const GROOVE_W = T + 0.1;

const YARD_WALL = 0x9c968c;
const YARD_MOSS = 0x4f6340;
const GATE_COLOR = 0x5a5550;
const VAULT_DOOR_COLOR = 0x7a6248;

/** Share of wall faces that get a hanging ivy patch. */
const IVY_SHARE = 0.3;
const IVY_W = 2.6;
const IVY_H = 5.2;
/** Ivy stays clear of the corner squares, where other walls meet this one. */
const IVY_REACH = (CELL - T) / 2;

/** Centre of gate half-leaf `side` (-1 or 1) on gate edge `edge`: pose 0 is open, inside the next wall along, 1 is closed. */
export function gateLeafCenter(edge: number, side: -1 | 1, pose: number): { x: number; z: number } {
  const c = edgeCenter(edge);
  const offset = side * (LEN / 4 + (1 - pose) * (LEN / 2));
  return edgeIsVertical(edge) ? { x: c.x, z: c.z + offset } : { x: c.x + offset, z: c.z };
}

export function buildMazeMeshes(world: World, tex: Textures): MazeMeshes {
  const group = new THREE.Group();
  group.name = 'maze';

  group.add(buildFloor(tex), buildYardGrass(tex));

  const staticGeo = wallGeometry(VISUAL_LEN, T, H);
  const wallMat = stoneMaterial(tex, 0xffffff);

  const fixedEdges: number[] = [];
  for (let e = 0; e < world.fixed.length; e++) if (world.fixed[e] === 1) fixedEdges.push(e);
  const fixedBoxes = fixedEdges.map(edgeBox);
  const fixed = wallInstances(staticGeo, wallMat, fixedBoxes, fixedEdges.map((e) => sectorOfEdge(e)));
  fixed.name = 'fixedWalls';

  const boundarySides: { cell: number; side: Dir }[] = [];
  for (let c = 0; c < CELL_COUNT; c++) for (const d of DIRS) if (edgeOfSide(c, d) < 0) boundarySides.push({ cell: c, side: d });
  const boundaryBoxes = boundarySides.map((s) => boundaryBox(s.cell, s.side));
  const boundary = wallInstances(staticGeo, wallMat, boundaryBoxes, boundarySides.map((s) => sectorOfCell(s.cell)));
  boundary.name = 'boundaryWalls';

  const shiftGeo = wallGeometry(VISUAL_LEN, SHIFT_T, H);
  const shiftMats = SECTORS.map((s) => stoneMaterial(tex, s.wallColor));
  const shift = world.shiftWalls.map((sw) => {
    const mesh = wallMesh(shiftGeo, shiftMats[sw.sector], sw.edges[0], edgeCenter(sw.edges[0]));
    mesh.name = `shift${sw.id}`;
    return mesh;
  });

  const grooveGeo = new THREE.PlaneGeometry(GROOVE_LEN, GROOVE_W).rotateX(-Math.PI / 2);
  scaleUVs(grooveGeo, GROOVE_LEN / TEXTURE_METRES.groove, 1);
  const grooveMat = new THREE.MeshStandardMaterial({
    map: tex.groove, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const grooves = world.shiftWalls.map((sw) => {
    const a = edgeCenter(sw.edges[0]), b = edgeCenter(sw.edges[1]);
    const mesh = new THREE.Mesh(grooveGeo, grooveMat);
    mesh.position.set((a.x + b.x) / 2, 0.004, (a.z + b.z) / 2);
    mesh.rotation.y = edgeIsVertical(sw.edges[0]) ? Math.PI / 2 : 0;
    mesh.receiveShadow = true;
    mesh.name = `groove${sw.id}`;
    return mesh;
  });

  const leafGeo = wallGeometry(LEN / 2, DOOR_T, LEAF_H);
  const gateMat = stoneMaterial(tex, GATE_COLOR, 0.3, 0.6);
  const gateLeaves = DIRS.flatMap((d) => {
    const e = world.base.gateEdges[d];
    return ([-1, 1] as const).map((side) => {
      const mesh = wallMesh(leafGeo, gateMat, e, gateLeafCenter(e, side, 0));
      mesh.name = `gate${d}${side < 0 ? 'A' : 'B'}`;
      return mesh;
    });
  });

  const doorGeo = wallGeometry(VISUAL_LEN, DOOR_T, H);
  const doorMat = stoneMaterial(tex, VAULT_DOOR_COLOR, 0.35, 0.55);
  const vaultDoors = world.vaults.map((v, i) => {
    const mesh = wallMesh(doorGeo, doorMat, v.door, edgeCenter(v.door));
    mesh.name = `vaultDoor${i}`;
    return mesh;
  });

  const ivy = buildIvy(world, tex, fixedEdges, fixedBoxes, boundarySides, boundaryBoxes);

  group.add(fixed, boundary, ivy, ...shift, ...grooves, ...gateLeaves, ...vaultDoors);
  return { group, fixed, boundary, shift, grooves, gateLeaves, vaultDoors, ivy };
}

/** -1 for a wall touching the Yard, else the sector of its first cell (the rule shift walls use too). */
function sectorOfEdge(e: number): number {
  const [a, b] = edgeCells(e);
  return isYard(a) || isYard(b) ? -1 : sectorOfCell(a);
}

const wallColor = (sector: number): number => (sector < 0 ? YARD_WALL : SECTORS[sector].wallColor);
const mossColor = (sector: number): number => (sector < 0 ? YARD_MOSS : SECTORS[sector].mossColor);

function stoneMaterial(tex: Textures, color: number, metalness = 0, roughness = 0.92): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ map: tex.stone, color, vertexColors: true, metalness, roughness });
}

/** A `len` × `height` × `thick` box along x, its base on y = 0, with stone UVs in metres and grime at the foot. */
function wallGeometry(len: number, thick: number, height: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(len, height, thick, 1, 4, 1).translate(0, height / 2, 0);
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  const uv = g.getAttribute('uv');
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    // Planar mapping in metres, so block courses line up from wall to wall.
    const [u, v] = Math.abs(nor.getX(i)) > 0.5 ? [z, y] : Math.abs(nor.getY(i)) > 0.5 ? [x, z] : [x, y];
    uv.setXY(i, u / TEXTURE_METRES.stone, v / TEXTURE_METRES.stone);
    // Darker at the foot, lightest two-thirds up, a touch darker at the weathered top.
    const shade = y < 6 ? 0.55 + 0.45 * Math.sqrt(y / 6) : 1 - 0.08 * ((y - 6) / 4);
    colors.fill(shade, i * 3, i * 3 + 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

function scaleUVs(g: THREE.BufferGeometry, su: number, sv: number): void {
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
}

const dummy = new THREE.Object3D();

/** Static walls on `boxes`, coloured by sector. Thickness alternates along each line so overlaps never share a face. */
function wallInstances(geo: THREE.BufferGeometry, mat: THREE.Material, boxes: WallBox[], sectors: number[]): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, mat, boxes.length);
  const color = new THREE.Color();
  boxes.forEach((b, i) => {
    const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
    const parity = Math.abs(Math.round((b.line === 'x' ? cx : cz) / CELL)) % 2;
    dummy.position.set(cx, 0, cz);
    dummy.rotation.set(0, b.line === 'z' ? Math.PI / 2 : 0, 0);
    dummy.scale.set(1, 1, STATIC_T[parity] / T);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, color.setHex(wallColor(sectors[i])));
  });
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  return mesh;
}

/** A wall-like mesh on `edge`'s line, centred at `at`. Later tasks move it by setting its position. */
function wallMesh(geo: THREE.BufferGeometry, mat: THREE.Material, edge: number, at: { x: number; z: number }): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(at.x, 0, at.z);
  mesh.rotation.y = edgeIsVertical(edge) ? Math.PI / 2 : 0;
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

function buildFloor(tex: Textures): THREE.Mesh {
  const size = CONFIG.GRID * CELL;
  const geo = new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2);
  scaleUVs(geo, size / TEXTURE_METRES.floor, size / TEXTURE_METRES.floor);
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex.floor, roughness: 0.95 }));
  mesh.receiveShadow = true;
  mesh.name = 'floor';
  return mesh;
}

function buildYardGrass(tex: Textures): THREE.Mesh {
  const lo = cellCenter(cellIdx(CONFIG.YARD_MIN, CONFIG.YARD_MIN));
  const hi = cellCenter(cellIdx(CONFIG.YARD_MAX, CONFIG.YARD_MAX));
  const size = hi.x - lo.x + CELL;
  const geo = new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2);
  scaleUVs(geo, size / TEXTURE_METRES.grass, size / TEXTURE_METRES.grass);
  const mat = new THREE.MeshStandardMaterial({
    map: tex.grass, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set((lo.x + hi.x) / 2, 0.002, (lo.z + hi.z) / 2);
  mesh.receiveShadow = true;
  mesh.name = 'yardGrass';
  return mesh;
}

const OPPOSITE: Record<Dir, Dir> = { N: 'S', E: 'W', S: 'N', W: 'E' };

/**
 * Seeded ivy patches, one per chosen wall face, hanging from the top or climbing from the foot. Faces that
 * hold a page, a hide spot or the exit stay bare so nothing covers them.
 */
function buildIvy(
  world: World, tex: Textures, fixedEdges: number[], fixedBoxes: WallBox[],
  boundarySides: { cell: number; side: Dir }[], boundaryBoxes: WallBox[],
): THREE.InstancedMesh {
  const reserved = new Set([...world.pages, ...world.hideSpots, world.exit].map((f) => `${f.cell}${f.side}`));
  // A face is the side of a wall seen from one cell; `out` is its outward normal.
  const faces: { box: WallBox; cell: number; side: Dir; out: number; sector: number }[] = [];
  fixedEdges.forEach((e, i) => {
    const [a, b] = edgeCells(e);
    const v = edgeIsVertical(e);
    const sector = sectorOfEdge(e);
    faces.push({ box: fixedBoxes[i], cell: a, side: v ? 'E' : 'S', out: -1, sector });
    faces.push({ box: fixedBoxes[i], cell: b, side: OPPOSITE[v ? 'E' : 'S'], out: 1, sector });
  });
  boundarySides.forEach((s, i) => {
    faces.push({ box: boundaryBoxes[i], cell: s.cell, side: s.side, out: s.side === 'N' || s.side === 'W' ? 1 : -1, sector: sectorOfCell(s.cell) });
  });

  const rng = rngFor(world.seed, 'ivy');
  const chosen = faces.filter((f) => !reserved.has(`${f.cell}${f.side}`) && rng.next() < IVY_SHARE);

  const geo = new THREE.PlaneGeometry(IVY_W, IVY_H);
  const mat = new THREE.MeshStandardMaterial({ map: tex.vine, alphaTest: 0.5, roughness: 0.85 });
  const mesh = new THREE.InstancedMesh(geo, mat, chosen.length);
  const color = new THREE.Color();
  chosen.forEach((f, i) => {
    const s = 0.7 + rng.next() * 0.6;
    const hanging = rng.next() < 0.7;
    const slide = (rng.next() * 2 - 1) * Math.max(0, IVY_REACH - (IVY_W * s) / 2);
    const cx = (f.box.minX + f.box.maxX) / 2, cz = (f.box.minZ + f.box.maxZ) / 2;
    const off = f.out * (T / 2 + 0.02);
    const y = hanging ? H - (IVY_H * s) / 2 : (IVY_H * s) / 2;
    if (f.box.line === 'x') {
      dummy.position.set(cx + slide, y, cz + off);
      dummy.rotation.set(0, f.out > 0 ? 0 : Math.PI, hanging ? 0 : Math.PI);
    } else {
      dummy.position.set(cx + off, y, cz + slide);
      dummy.rotation.set(0, f.out > 0 ? Math.PI / 2 : -Math.PI / 2, hanging ? 0 : Math.PI);
    }
    dummy.scale.setScalar(s);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, color.setHex(mossColor(f.sector)));
  });
  mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  mesh.name = 'ivy';
  return mesh;
}

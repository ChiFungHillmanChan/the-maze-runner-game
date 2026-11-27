import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CONFIG } from '../config';
import type { TimePoint } from '../core/clock';
import { CELL_COUNT, DIRS, cellCenter, cellIdx, edgeCells, edgeCenter, edgeIsVertical, edgeOfSide, type Dir } from '../core/grid';
import type { Layout } from '../core/layout';
import { rngFor } from '../core/rng';
import { SECTORS, isYard, sectorOfCell } from '../core/sectors';
import { gatePoseAt, locksAt, shiftPoseAt, vaultDoorPoseAt, vaultWarningAt } from '../core/timeline';
import type { World } from '../core/world';
import { boundaryBox, edgeBox, gateLeafCenter, shiftWallCenter, type WallBox } from '../core/wallBoxes';
import { chunkedInstances, type Chunked } from './chunks';
import { LockSlabs, SLAB_LEN, SLAB_T, lockGeometry } from './locks';
import { EXIT_DOOR } from './props';
import { mixHex } from './sky';
import { TEXTURE_METRES, type Textures } from './textures';

/**
 * A wall piece that moves (a shift wall, gate half-leaf, vault door, the core door or a lock), where it stands now: its
 * centre at the floor, or for a door or a lock its top's height less WALL_H. applyPoses updates it in place.
 */
export interface Piece {
  /** Unique among the pieces of one maze; a grind voice follows it. */
  readonly id: number;
  x: number;
  y: number;
  z: number;
  /** Half its length along its wall line, and half its thickness. */
  readonly halfLen: number;
  readonly halfT: number;
  /** Its wall line runs along x (a horizontal edge); otherwise along z. */
  readonly alongX: boolean;
}

/**
 * The maze's meshes. The static kinds and the shift walls are instanced per 16-cell chunk (render/chunks), one mesh per
 * chunk that holds any, so three.js culls the chunks off screen; gates and doors are few and stay meshes of their own,
 * and the locks standing are the instances of one mesh (render/locks).
 */
export interface MazeMeshes {
  group: THREE.Group;
  /** One instance per fixed wall, across the chunks. */
  fixed: THREE.InstancedMesh[];
  boundary: THREE.InstancedMesh[];
  /**
   * The outer wall behind the exit door as it stands while the ending shows the world beyond (openExitWall): the same
   * wall with a door-sized hole in it, hidden until then; and where the whole wall's instance is, to stand it down.
   */
  exitDoorway: THREE.Mesh;
  exitWall: { mesh: THREE.InstancedMesh; index: number; matrix: THREE.Matrix4 };
  /**
   * One instance per shift wall, in the chunk of its edges[0]; `at` is indexed like `world.shiftWalls`. applyPoses
   * writes each wall's pose into its instance matrix, and each mesh's bounding sphere holds its walls at both rests.
   */
  shift: Chunked;
  /** One groove per shift wall, across the chunks. */
  grooves: THREE.InstancedMesh[];
  /** Two half-leaves per gate, in DIRS order, the -1 side first. */
  gateLeaves: THREE.Mesh[];
  /** Indexed like `world.vaults`; the geometry's base is at y = 0. */
  vaultDoors: THREE.Mesh[];
  /** The core door into the sealed block, built like a vault door; it sinks once the run opens it. */
  coreDoor: THREE.Mesh;
  /** A slab on each lock standing (locksAt), in a neutral stone of no zone's; applyPoses places them. */
  locks: LockSlabs;
  /** Hanging ivy on fixed and boundary walls, tinted with the sector's moss colour, across the chunks. */
  ivy: THREE.InstancedMesh[];
  /**
   * Where every moving piece stands, indexed like the meshes (shift walls like `world.shiftWalls`); `locks` holds one
   * per border passage, keyed by its edge, as a lock may rise on any of them.
   */
  pieces: { shift: Piece[]; gateLeaves: Piece[]; vaultDoors: Piece[]; coreDoor: Piece; locks: ReadonlyMap<number, Piece> };
  /** The pieces that moved in the last applyPoses: positions (x, z), the shift walls', gate leaves', doors' and locks'. */
  moving: Piece[];
  /** Indexed like `world.vaults`: the warning glyph over each door (ruling R17). */
  vaultGlyphs: VaultGlyph[];
  /** The plaque over the core door, a plain ring on it, glowing steady. */
  coreGlyph: VaultGlyph;
}

/**
 * A stone plaque across a vault doorway at lintel height with a warning mark on it, on the outer face and mirrored on the
 * inner face for the player inside (R18). The world gives a vault no glyph of its own (its page's glyph is part of
 * the code), so every vault shows the same fixed mark: a ring around a downward triangle.
 */
export interface VaultGlyph {
  /** The outer face, at the centre of the mark; local +z points out of the vault, local +x along the wall. */
  group: THREE.Group;
  /** The inner face, likewise, with local +z pointing into the vault. */
  inner: THREE.Group;
  /** The outer and inner marks, both drawn with `material`. */
  marks: THREE.Mesh[];
  /** This vault's own; its emissiveIntensity is the glow. */
  material: THREE.MeshStandardMaterial;
  /** Set by applyVaultGlyphs: true while the vault is warning (vaultWarningAt). */
  pulsing: boolean;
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
/**
 * The core door is a heavier slab than a vault door, still inside the wall line so the plaque over it stands clear,
 * and a few millimetres off every static and shift wall thickness, so it never z-fights the walls it meets.
 */
const CORE_DOOR_T = T - 6 * NUDGE;
/** Open gate leaves tuck under the wall top. */
const LEAF_H = H - 0.05;

const GROOVE_LEN = 2 * CELL + T;
const GROOVE_W = T + 0.1;

/** The vault glyph's plaque and mark. The plaque spans the doorway corner post to corner post, just short of their ends. */
const PLAQUE_LEN = LEN - 0.02;
const PLAQUE_H = 1.4;
const PLAQUE_D = 0.12;
/** Mark centre height (a lintel, CONFIG.PLAQUES), and how far it stands off the plaque face. */
const GLYPH_Y = CONFIG.PLAQUES.markY;
const GLYPH_GAP = 0.006;
const GLYPH_COLOR = 0xff7a3d;
/** Emissive intensity: steady when calm; while warning, MID ± AMP at PULSE_HZ. */
const GLYPH_CALM = 0.8;
const GLYPH_PULSE_MID = 2.2;
const GLYPH_PULSE_AMP = 1.6;
const GLYPH_PULSE_HZ = 2;

const YARD_WALL = 0x9c968c;
const YARD_MOSS = 0x4f6340;
const GATE_COLOR = 0x5a5550;
const VAULT_DOOR_COLOR = 0x7a6248;
/** A lock's stone: a plain grey of no zone's, so a lock reads the same on every border. */
const LOCK_COLOR = 0x8e8c88;

/** Share of wall faces that get a hanging ivy patch. */
const IVY_SHARE = 0.3;
const IVY_W = 2.6;
const IVY_H = 5.2;
/** Ivy stays clear of the corner squares, where other walls meet this one. */
const IVY_REACH = (CELL - T) / 2;

export function buildMazeMeshes(world: World, tex: Textures): MazeMeshes {
  const group = new THREE.Group();
  group.name = 'maze';

  group.add(buildFloor(tex), buildYardGrass(tex));

  const staticGeo = wallGeometry(VISUAL_LEN, T, H);
  const wallMat = stoneMaterial(tex, 0xffffff);

  const fixedEdges: number[] = [];
  for (let e = 0; e < world.fixed.length; e++) if (world.fixed[e] === 1) fixedEdges.push(e);
  const fixedBoxes = fixedEdges.map(edgeBox);
  const fixed = wallInstances(staticGeo, wallMat, fixedBoxes, fixedEdges.map((e) => sectorOfEdge(e)), 'fixedWalls').meshes;

  const boundarySides: { cell: number; side: Dir }[] = [];
  for (let c = 0; c < CELL_COUNT; c++) for (const d of DIRS) if (edgeOfSide(c, d) < 0) boundarySides.push({ cell: c, side: d });
  const boundaryBoxes = boundarySides.map((s) => boundaryBox(s.cell, s.side));
  const bounds = wallInstances(staticGeo, wallMat, boundaryBoxes, boundarySides.map((s) => sectorOfCell(s.cell)), 'boundaryWalls');
  const boundary = bounds.meshes;
  const exitAt = bounds.at[boundarySides.findIndex((s) => s.cell === world.exit.cell && s.side === world.exit.side)];
  const exitWall = { mesh: boundary[exitAt.chunk], index: exitAt.index, matrix: new THREE.Matrix4() };
  exitWall.mesh.getMatrixAt(exitWall.index, exitWall.matrix);
  const exitDoorway = buildExitDoorway(tex, world, exitWall.matrix);

  // Shift walls share one stone, tinted per instance with their zone's wall colour, and start on edges[0].
  const shift = chunkedInstances(wallGeometry(VISUAL_LEN, SHIFT_T, H), stoneMaterial(tex, 0xffffff), world.shiftWalls.length, (i, o) => {
    const sw = world.shiftWalls[i];
    const at = edgeCenter(sw.edges[0]);
    o.position.set(at.x, 0, at.z);
    o.rotation.y = edgeIsVertical(sw.edges[0]) ? Math.PI / 2 : 0;
    return SECTORS[sw.sector].wallColor;
  }, { name: 'shiftWalls', castShadow: true, receiveShadow: true });
  // A wall may slide out of its chunk: each mesh's sphere is widened to hold its walls on edges[1] too, so it is never
  // culled mid-slide (a sphere holding both rests holds every pose between).
  const atRest = shift.meshes.map((mesh) => mesh.boundingSphere!.clone());
  for (const sw of world.shiftWalls) setShiftAt(shift, sw.id, edgeCenter(sw.edges[1]));
  shift.meshes.forEach((mesh, k) => {
    mesh.computeBoundingSphere();
    mesh.boundingSphere!.union(atRest[k]);
  });
  for (const sw of world.shiftWalls) setShiftAt(shift, sw.id, edgeCenter(sw.edges[0]));

  const grooveGeo = new THREE.PlaneGeometry(GROOVE_LEN, GROOVE_W).rotateX(-Math.PI / 2);
  scaleUVs(grooveGeo, GROOVE_LEN / TEXTURE_METRES.groove, 1);
  const grooveMat = new THREE.MeshStandardMaterial({
    map: tex.groove, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const grooves = chunkedInstances(grooveGeo, grooveMat, world.shiftWalls.length, (i, o) => {
    const sw = world.shiftWalls[i];
    const a = edgeCenter(sw.edges[0]), b = edgeCenter(sw.edges[1]);
    o.position.set((a.x + b.x) / 2, 0.004, (a.z + b.z) / 2);
    o.rotation.y = edgeIsVertical(sw.edges[0]) ? Math.PI / 2 : 0;
  }, { name: 'grooves', receiveShadow: true }).meshes;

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

  // The core door: a full-height slab built like a vault door, in the same stone.
  const sealed = world.base.sealed;
  const coreDoor = wallMesh(wallGeometry(VISUAL_LEN, CORE_DOOR_T, H), doorMat, sealed.door, edgeCenter(sealed.door));
  coreDoor.name = 'coreDoor';

  const locks = new LockSlabs(stoneFinish(lockGeometry(), H), stoneMaterial(tex, LOCK_COLOR));

  const plaqueGeo = wallGeometry(PLAQUE_LEN, PLAQUE_D, PLAQUE_H);
  const ringGeo = new THREE.RingGeometry(0.34, 0.46, 40);
  const markGeo = mergeGeometries([ringGeo, new THREE.CircleGeometry(0.24, 3, -Math.PI / 2)]);
  const vaultGlyphs = world.vaults.map((v, i) => buildVaultGlyph(v.cell, v.door, plaqueGeo, doorMat, markGeo, `vaultGlyph${i}`));
  // The same plaque over the core door, with an empty ring: no warning mark, as the door never shuts on anyone.
  const coreGlyph = buildVaultGlyph(sealed.inside, sealed.door, plaqueGeo, doorMat, ringGeo, 'coreGlyph');

  const ivy = buildIvy(world, tex, fixedEdges, fixedBoxes, boundarySides, boundaryBoxes);

  // The moving pieces, each with an id of its own: the shift walls by their id, then the gate leaves, the doors and the
  // passages' locks, each of those down in the floor until it first rises.
  let nextId = world.shiftWalls.length;
  const pieces = {
    shift: world.shiftWalls.map((sw) => piece(sw.id, sw.edges[0], VISUAL_LEN, SHIFT_T)),
    gateLeaves: gateLeaves.map((mesh, k) => piece(nextId++, world.base.gateEdges[DIRS[k >> 1]], LEN / 2, DOOR_T, mesh.position)),
    vaultDoors: world.vaults.map((v) => piece(nextId++, v.door, VISUAL_LEN, DOOR_T)),
    coreDoor: piece(nextId++, sealed.door, VISUAL_LEN, CORE_DOOR_T),
    locks: new Map(world.passages.map((p) => [p.edge, { ...piece(nextId++, p.edge, SLAB_LEN, SLAB_T), y: -H }])),
  };

  group.add(
    ...fixed, ...boundary, exitDoorway, ...ivy, ...shift.meshes, ...grooves, ...gateLeaves, ...vaultDoors, coreDoor, locks.mesh,
    ...[...vaultGlyphs, coreGlyph].flatMap((g) => [g.group, g.inner]),
  );
  return {
    group, fixed, boundary, exitDoorway, exitWall, shift, grooves, gateLeaves, vaultDoors, coreDoor, locks, ivy, pieces, moving: [],
    vaultGlyphs, coreGlyph,
  };
}

/** Stands an instance down to nothing: its matrix scaled to zero, so it draws no pixel and no shadow. */
const GONE = new THREE.Matrix4().makeScale(0, 0, 0);

/**
 * The outer wall behind the exit door opens on the door's opening (true), so the world beyond (render/beyond) is seen
 * through it while the ending shows it, or stands whole again (Task 18). Nothing else draws through the outer wall.
 */
export function openExitWall(m: MazeMeshes, open: boolean): void {
  if (m.exitDoorway.visible === open) return;
  const { mesh, index, matrix } = m.exitWall;
  mesh.setMatrixAt(index, open ? GONE : matrix);
  mesh.instanceMatrix.needsUpdate = true;
  m.exitDoorway.visible = open;
}

/**
 * The exit's stretch of outer wall (standing at `at`, its boundary instance's matrix) with EXIT_DOOR's opening cut in it,
 * at the foot of the wall's middle: the jamb either side and the wall over the door, in the wall's own stone and tint.
 */
function buildExitDoorway(tex: Textures, world: World, at: THREE.Matrix4): THREE.Mesh {
  const { w, h } = EXIT_DOOR;
  const jamb = (VISUAL_LEN - w) / 2;
  const pieces = [
    ...[-1, 1].map((s) => wallGeometry(jamb, T, H).translate(s * (w + jamb) / 2, 0, 0)),
    stoneFinish(new THREE.BoxGeometry(w, H - h, T, 1, 4, 1).translate(0, h + (H - h) / 2, 0), H),
  ];
  const mesh = new THREE.Mesh(mergeGeometries(pieces)!, stoneMaterial(tex, wallColor(sectorOfCell(world.exit.cell))));
  for (const g of pieces) g.dispose();
  at.decompose(mesh.position, mesh.quaternion, mesh.scale);
  mesh.name = 'exitDoorway';
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.visible = false;
  return mesh;
}

/** A piece `len` long and `thick` thick on `edge`'s line, standing at `at` (the edge's centre unless given). */
function piece(id: number, edge: number, len: number, thick: number, at: { x: number; z: number } = edgeCenter(edge)): Piece {
  return { id, x: at.x, y: 0, z: at.z, halfLen: len / 2, halfT: thick / 2, alongX: !edgeIsVertical(edge) };
}

/** Moves shift wall `id`'s instance to (at.x, 0, at.z); its turn never changes, so only the translation is written. */
function setShiftAt(shift: Chunked, id: number, at: { x: number; z: number }): void {
  const { chunk, index } = shift.at[id];
  const matrix = shift.meshes[chunk].instanceMatrix;
  matrix.array[index * 16 + 12] = at.x;
  matrix.array[index * 16 + 14] = at.z;
  matrix.needsUpdate = true;
}

/** A plaque and mark over a doorway into `cell` through `door`, on both faces; `name` names the outer face's group. */
function buildVaultGlyph(
  cell: number, door: number, plaqueGeo: THREE.BufferGeometry, plaqueMat: THREE.Material, markGeo: THREE.BufferGeometry, name: string,
): VaultGlyph {
  const at = edgeCenter(door), inside = cellCenter(cell);
  const ox = Math.sign(at.x - inside.x), oz = Math.sign(at.z - inside.z); // out of the vault, a unit grid step
  const material = new THREE.MeshStandardMaterial({
    color: 0x2a1a10, emissive: GLYPH_COLOR, emissiveIntensity: GLYPH_CALM, roughness: 0.6,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  /** A plaque and mark on one face of the doorway: `s` = 1 outside the vault, -1 inside. */
  const face = (s: number, name: string): { group: THREE.Group; mark: THREE.Mesh } => {
    const group = new THREE.Group();
    group.name = name;
    const off = s * (T / 2 + PLAQUE_D + GLYPH_GAP);
    group.position.set(at.x + ox * off, GLYPH_Y, at.z + oz * off);
    group.rotation.y = Math.atan2(s * ox, s * oz);
    const plaque = new THREE.Mesh(plaqueGeo, plaqueMat);
    plaque.position.set(0, -PLAQUE_H / 2, -(PLAQUE_D / 2 + GLYPH_GAP));
    plaque.castShadow = plaque.receiveShadow = true;
    const mark = new THREE.Mesh(markGeo, material);
    group.add(plaque, mark);
    return { group, mark };
  };
  const outer = face(1, name), inner = face(-1, `${name}Inner`);
  return { group: outer.group, inner: inner.group, marks: [outer.mark, inner.mark], material, pulsing: false };
}

/** The glyph's emissive intensity: steady when calm, pulsing at GLYPH_PULSE_HZ (real seconds) while warning. */
export function vaultGlyphGlow(pulsing: boolean, seconds: number): number {
  return pulsing ? GLYPH_PULSE_MID + GLYPH_PULSE_AMP * Math.sin(2 * Math.PI * GLYPH_PULSE_HZ * seconds) : GLYPH_CALM;
}

/** Once a drawn frame: each vault's glyph pulses while vaultWarningAt, and glows steady otherwise. */
export function applyVaultGlyphs(m: MazeMeshes, world: Layout, tp: TimePoint, seconds: number): void {
  world.vaults.forEach((v, i) => {
    const g = m.vaultGlyphs[i];
    g.pulsing = vaultWarningAt(v, tp);
    g.material.emissiveIntensity = vaultGlyphGlow(g.pulsing, seconds);
  });
}

/**
 * Moves every shift wall, gate half-leaf, vault door, the core door and the locks to its pose at `tp` and lists in
 * `m.moving` the pieces that moved since the last call while between their two rests. Doors and locks rise out of the
 * floor: the part above it is pose * WALL_H tall. `corePose` is the core door's (coreDoorPoseAt): 1 while the run has
 * it shut. It is required, never a default (I3). `held` is RunWalls.gatesHeld: the gate leaves stand open all night (a ruled
 * exception to I3).
 */
export function applyPoses(m: MazeMeshes, world: Layout, tp: TimePoint, corePose: number, held = false): void {
  m.moving.length = 0;
  const shift = shiftPoseAt(world, tp);
  for (const sw of world.shiftWalls) {
    const c = shiftWallCenter(sw, shift[sw.id]);
    if (place(m, m.pieces.shift[sw.id], c.x, 0, c.z, shift[sw.id])) setShiftAt(m.shift, sw.id, c);
  }
  const gate = gatePoseAt(tp, held);
  DIRS.forEach((d, i) => {
    const e = world.base.gateEdges[d];
    const a = gateLeafCenter(e, -1, gate), b = gateLeafCenter(e, 1, gate);
    placeMesh(m, m.gateLeaves[2 * i], m.pieces.gateLeaves[2 * i], a.x, 0, a.z, gate);
    placeMesh(m, m.gateLeaves[2 * i + 1], m.pieces.gateLeaves[2 * i + 1], b.x, 0, b.z, gate);
  });
  world.vaults.forEach((v, i) => placeDoor(m, m.vaultDoors[i], m.pieces.vaultDoors[i], vaultDoorPoseAt(v, tp)));
  placeDoor(m, m.coreDoor, m.pieces.coreDoor, corePose);
  const locks = locksAt(world, tp);
  m.locks.place(locks, m.pieces.locks); // each piece holds its passage's centre
  for (const { edge, pose } of locks) {
    const p = m.pieces.locks.get(edge)!; // every lock is on a border passage
    place(m, p, p.x, (pose - 1) * H, p.z, pose);
  }
}

/** A door at `pose`: its top pose * WALL_H above the floor, hidden once it is all the way down. */
function placeDoor(m: MazeMeshes, door: THREE.Mesh, p: Piece, pose: number): void {
  placeMesh(m, door, p, p.x, (pose - 1) * H, p.z, pose);
  door.visible = pose > 0;
}

/** place, and the piece's own mesh follows it. */
function placeMesh(m: MazeMeshes, mesh: THREE.Mesh, p: Piece, x: number, y: number, z: number, pose: number): void {
  if (place(m, p, x, y, z, pose)) mesh.position.set(x, y, z);
}

/**
 * Sets a piece's position; true when it changed. It is moving when the position changed and its pose is strictly
 * between 0 and 1.
 */
function place(m: MazeMeshes, p: Piece, x: number, y: number, z: number, pose: number): boolean {
  if (p.x === x && p.y === y && p.z === z) return false;
  if (pose > 0 && pose < 1) m.moving.push(p);
  p.x = x;
  p.y = y;
  p.z = z;
  return true;
}

const DUST_POOL = 512;
/** Puffs per second at each moving piece, while the pool can hold them all. */
const DUST_RATE = 24;
const DUST_LIFE_MIN = 1.2;
const DUST_LIFE_SPAN = 1.0;
/**
 * The most puffs per second in all: a slot comes round again only after DUST_POOL more spawns, so at this rate the
 * puff in it has always died first. Past about 10 moving pieces each one puffs less instead.
 */
const DUST_MAX_RATE = DUST_POOL / (DUST_LIFE_MIN + DUST_LIFE_SPAN);
const DUST_COLOR = 0xb4a68e;
/** Share of the fog colour mixed into the (unlit) dust, so it darkens and cools with the light. */
const DUST_HAZE = 0.45;
const DUST_ALPHA = 0.5;

/**
 * Grit kicked up at the base of moving walls: one Points object over a fixed pool, recycled in spawn order.
 * Nothing is allocated per frame.
 */
export class WallDust {
  readonly points: THREE.Points;
  private readonly material: THREE.PointsMaterial;
  private readonly pos = new Float32Array(DUST_POOL * 3);
  /** RGBA; alpha 0 is a free slot. */
  private readonly rgba = new Float32Array(DUST_POOL * 4).fill(1);
  private readonly vel = new Float32Array(DUST_POOL * 3);
  /** Seconds left, 0 when free. */
  private readonly life = new Float32Array(DUST_POOL);
  private readonly lifeTotal = new Float32Array(DUST_POOL).fill(1);
  private readonly posAttr: THREE.BufferAttribute;
  private readonly rgbaAttr: THREE.BufferAttribute;
  private next = 0;
  private owed = 0;

  constructor() {
    for (let i = 0; i < DUST_POOL; i++) this.rgba[i * 4 + 3] = 0;
    const geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.rgbaAttr = new THREE.BufferAttribute(this.rgba, 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.posAttr);
    geo.setAttribute('color', this.rgbaAttr);
    this.material = new THREE.PointsMaterial({
      size: 0.6, map: puffTexture(), color: DUST_COLOR, vertexColors: true, transparent: true, depthWrite: false,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false; // the puffs move every frame; their bounds are never computed
    this.points.name = 'wallDust';
  }

  /** Spawns puffs along the base of each moving piece and ages the rest. Real seconds, not clock time. */
  update(dt: number, moving: readonly Piece[], fogColor: number): void {
    this.material.color.setHex(mixHex(DUST_COLOR, fogColor, DUST_HAZE));
    if (moving.length === 0) this.owed = 0;
    else this.owed += Math.min(moving.length * DUST_RATE, DUST_MAX_RATE) * dt;
    // Cosmetic randomness, so Math.random is allowed here.
    for (; this.owed >= 1; this.owed--) this.spawn(moving[Math.floor(Math.random() * moving.length)]);

    const drag = Math.exp(-1.6 * dt);
    for (let i = 0; i < DUST_POOL; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] = Math.max(0, this.life[i] - dt);
      const k = i * 3;
      this.vel[k] *= drag;
      this.vel[k + 1] = this.vel[k + 1] * drag - 0.05 * dt;
      this.vel[k + 2] *= drag;
      this.pos[k] += this.vel[k] * dt;
      this.pos[k + 1] = Math.max(0.05, this.pos[k + 1] + this.vel[k + 1] * dt);
      this.pos[k + 2] += this.vel[k + 2] * dt;
      // Swell in over the first fifth of the life, thin out over the rest.
      const age = 1 - this.life[i] / this.lifeTotal[i];
      this.rgba[i * 4 + 3] = this.life[i] > 0 ? DUST_ALPHA * Math.min(age / 0.2, (1 - age) / 0.8) : 0;
    }
    this.posAttr.needsUpdate = true;
    this.rgbaAttr.needsUpdate = true;
  }

  private spawn(p: Piece): void {
    const along = (Math.random() * 2 - 1) * p.halfLen;
    const side = Math.random() < 0.5 ? -1 : 1;
    const out = side * (p.halfT + 0.05);
    const outSpeed = side * (0.3 + Math.random() * 0.6);
    const drift = (Math.random() * 2 - 1) * 0.2;
    const alongX = p.alongX;
    const i = this.next;
    this.next = (this.next + 1) % DUST_POOL;
    const k = i * 3;
    this.pos[k] = p.x + (alongX ? along : out);
    this.pos[k + 1] = 0.15 + Math.random() * 0.3;
    this.pos[k + 2] = p.z + (alongX ? out : along);
    this.vel[k] = alongX ? drift : outSpeed;
    this.vel[k + 1] = 0.15 + Math.random() * 0.45;
    this.vel[k + 2] = alongX ? outSpeed : drift;
    this.lifeTotal[i] = this.life[i] = DUST_LIFE_MIN + Math.random() * DUST_LIFE_SPAN;
    this.rgba[i * 4 + 3] = 0;
  }
}

/** A soft round sprite for the dust, built in plain JS so it works in Node too. */
function puffTexture(): THREE.DataTexture {
  const n = 32;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const d = Math.hypot(x + 0.5 - n / 2, y + 0.5 - n / 2) / (n / 2);
      const i = (y * n + x) * 4;
      data.fill(255, i, i + 3);
      data[i + 3] = Math.round(255 * Math.max(0, 1 - d) ** 2);
    }
  }
  const tex = new THREE.DataTexture(data, n, n);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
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

/** Metres of damp, darker stone at a wall's foot. */
const FOOT_GRIME = 6;

/**
 * A wall's vertex shade `y` m up a wall `height` m tall: darker over the foot's FOOT_GRIME m, lightest above it, and
 * fading to a touch darker (0.92) at the weathered top, whatever the height. A foot a hair under the floor (float32
 * error, as in a lock slab's) shades as the floor line does, never NaN (black).
 */
export function wallShade(y: number, height: number): number {
  if (y < FOOT_GRIME) return 0.55 + 0.45 * Math.sqrt(Math.max(0, y) / FOOT_GRIME);
  return 1 - 0.08 * Math.min(1, (y - FOOT_GRIME) / Math.max(4, height - FOOT_GRIME));
}

/** A `len` × `height` × `thick` box along x, its base on y = 0, with stone UVs in metres and grime at the foot. */
function wallGeometry(len: number, thick: number, height: number): THREE.BufferGeometry {
  return stoneFinish(new THREE.BoxGeometry(len, height, thick, 1, 4, 1).translate(0, height / 2, 0), height);
}

/**
 * Finishes `g`, a wall-like geometry based on y = 0 and `height` tall, in stone: UVs in metres (each face mapped flat
 * on its plane) and the vertex shade of wallShade. Returns `g`.
 */
function stoneFinish(g: THREE.BufferGeometry, height: number): THREE.BufferGeometry {
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  const uv = g.getAttribute('uv');
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    // Planar mapping in metres, so block courses line up from wall to wall.
    const [u, v] = Math.abs(nor.getX(i)) > 0.5 ? [z, y] : Math.abs(nor.getY(i)) > 0.5 ? [x, z] : [x, y];
    uv.setXY(i, u / TEXTURE_METRES.stone, v / TEXTURE_METRES.stone);
    colors.fill(wallShade(y, height), i * 3, i * 3 + 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

function scaleUVs(g: THREE.BufferGeometry, su: number, sv: number): void {
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
}

/**
 * Static walls on `boxes`, coloured by sector, across the chunks. Thickness alternates along each line so overlaps
 * never share a face.
 */
function wallInstances(geo: THREE.BufferGeometry, mat: THREE.Material, boxes: WallBox[], sectors: number[], name: string): Chunked {
  return chunkedInstances(geo, mat, boxes.length, (i, o) => {
    const b = boxes[i];
    const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
    const parity = Math.abs(Math.round((b.line === 'x' ? cx : cz) / CELL)) % 2;
    o.position.set(cx, 0, cz);
    o.rotation.y = b.line === 'z' ? Math.PI / 2 : 0;
    o.scale.z = STATIC_T[parity] / T;
    return wallColor(sectors[i]);
  }, { name, castShadow: true, receiveShadow: true });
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
): THREE.InstancedMesh[] {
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
  // The seeded draws stay in face order: chunkedInstances places each instance once, in order.
  return chunkedInstances(geo, mat, chosen.length, (i, o) => {
    const f = chosen[i];
    const s = 0.7 + rng.next() * 0.6;
    const hanging = rng.next() < 0.7;
    const slide = (rng.next() * 2 - 1) * Math.max(0, IVY_REACH - (IVY_W * s) / 2);
    const cx = (f.box.minX + f.box.maxX) / 2, cz = (f.box.minZ + f.box.maxZ) / 2;
    const off = f.out * (T / 2 + 0.02);
    const y = hanging ? H - (IVY_H * s) / 2 : (IVY_H * s) / 2;
    if (f.box.line === 'x') {
      o.position.set(cx + slide, y, cz + off);
      o.rotation.set(0, f.out > 0 ? 0 : Math.PI, hanging ? 0 : Math.PI);
    } else {
      o.position.set(cx + off, y, cz + slide);
      o.rotation.set(0, f.out > 0 ? Math.PI / 2 : -Math.PI / 2, hanging ? 0 : Math.PI);
    }
    o.scale.setScalar(s);
    return mossColor(f.sector);
  }, { name: 'ivy', receiveShadow: true }).meshes;
}

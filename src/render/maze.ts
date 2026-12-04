import * as THREE from 'three';
import { RAISE } from '../story/climbRoute';
import { isWhite } from '../story/tops';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CONFIG } from '../config';
import type { TimePoint } from '../core/clock';
import { CELL_COUNT, DIRS, cellCenter, cellIdx, cellXY, edgeCells, edgeCenter, edgeIsVertical, edgeOfSide, type Dir } from '../core/grid';
import type { Layout } from '../core/layout';
import { rngFor } from '../core/rng';
import { SECTORS, isYard, sectorOfCell } from '../core/sectors';
import { gatePoseOf, locksAt, shiftPoseAt, vaultDoorPoseAt, vaultWarningAt } from '../core/timeline';
import { sideKey } from '../core/wallEdits';
import type { World } from '../core/world';
import { boundaryBox, edgeBox, gateLeafCenter, shiftWallCenter, type WallBox } from '../core/wallBoxes';
import { yardGround } from './base/ground';
import { chunkOfCell, chunkedInstances, type Chunked } from './chunks';
import { makeAware } from './gfx/aware';
import { sessionSurfaces } from './gfx/surfaces';
import { LockSlabs, SLAB_LEN, SLAB_T, lockGeometry } from './locks';
import { mazeLook, type MazeLook } from './maze/compose';
import { IVY_W, placeCurtain } from './maze/farIvy';
import type { NearDetail } from './maze/nearDetail';
import { FACE_SALT, bareOn, faceDraw, mazeLayout, type IvyFace } from './maze/pure/layout';
import { CAP_H, CAP_W, pieceGeo, wallGeo } from './maze/shapes';
import { EXIT_DOOR } from './props';
import { ringLookOf, ringMaterials, type RingLook } from './ringLooks';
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
 * and the locks standing are the instances of one mesh (render/locks). Drawn in look C (stage 3): the stone of the run's
 * look (render/maze/compose's mazeLook), each wall with its cap and plinth in its own draw, and the near detail round the eye.
 */
export interface MazeMeshes {
  group: THREE.Group;
  /** One instance per fixed wall, across the chunks. */
  fixed: THREE.InstancedMesh[];
  /**
   * Beta stage 05: where each fixed wall's instance is, which are finished (short of the white ring, story/tops), and
   * whether those stand raised by the climb ladder's first fix (raiseFinished).
   */
  finished: { at: readonly { chunk: number; index: number }[]; is: readonly boolean[]; raised: boolean };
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
  /** The ivy's curtains on fixed and boundary walls (render/maze/farIvy), one a clothed face, across the chunks. */
  ivy: THREE.InstancedMesh[];
  /**
   * Where every moving piece stands, indexed like the meshes (shift walls like `world.shiftWalls`); `locks` holds one
   * per border passage, keyed by its edge, as a lock may rise on any of them.
   */
  pieces: { shift: Piece[]; gateLeaves: Piece[]; vaultDoors: Piece[]; coreDoor: Piece; locks: ReadonlyMap<number, Piece> };
  /** The pieces that moved in the last applyPoses: positions (x, z), the shift walls', gate leaves', doors' and locks'. */
  moving: Piece[];
  /**
   * Beta stage 08: every static wall's instance by where it stands (a fixed wall by its edge, an outer one by its
   * core/wallEdits sideKey), with its ring look; and what render/worldLooks needs to lay a wall of its own (the static
   * wall's shape, the stone of the run's look and its shadow).
   */
  walls: { edge: ReadonlyMap<number, WallRef>; side: ReadonlyMap<number, WallRef>; geo: THREE.BufferGeometry; look: MazeLook };
  /** Indexed like `world.vaults`: the warning glyph over each door (ruling R17). */
  vaultGlyphs: VaultGlyph[];
  /** The plaque over the core door, a plain ring on it, glowing steady. */
  coreGlyph: VaultGlyph;
  /**
   * The near detail (render/maze/nearDetail): rubble, plinth stones, weeds, ferns, ivy leaves and mist sheets in the cells
   * round the eye, in the group. It hears the eye, the graphics values and (through its canyon) the sky as the scene tells
   * them; its dispose frees the run's layout map with it.
   */
  near: NearDetail;
}

/** A static wall's instance: its mesh, its slot, its ring look (render/ringLooks), and its matrix as built. */
export interface WallRef {
  mesh: THREE.InstancedMesh;
  index: number;
  look: RingLook;
  matrix: THREE.Matrix4;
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
const GATE_COLOR = 0x5a5550;
const VAULT_DOOR_COLOR = 0x7a6248;
/** A lock's stone: a plain grey of no zone's, so a lock reads the same on every border. */
const LOCK_COLOR = 0x8e8c88;

/** Share of wall faces that get a hanging ivy patch. */
const IVY_SHARE = 0.3;
/** Ivy stays clear of the corner squares, where other walls meet this one. */
const IVY_REACH = (CELL - T) / 2;
/**
 * The faces that look into the base (a Yard cell's own walls): a share of them wear ivy, and each curtain is fuller (scale) and
 * longer (layout's YARD_IVY_DROP and YARD_IVY_CLIMB). The extra faces are chosen by a hash of the seed and the face.
 */
export const YARD_IVY = { share: 0.55, scale: [1.1, 1.3] } as const;

export function buildMazeMeshes(world: World, tex: Textures): MazeMeshes {
  const group = new THREE.Group();
  group.name = 'maze';

  const fixedEdges: number[] = [];
  for (let e = 0; e < world.fixed.length; e++) if (world.fixed[e] === 1) fixedEdges.push(e);
  const fixedBoxes = fixedEdges.map(edgeBox);
  const boundarySides: { cell: number; side: Dir }[] = [];
  for (let c = 0; c < CELL_COUNT; c++) for (const d of DIRS) if (edgeOfSide(c, d) < 0) boundarySides.push({ cell: c, side: d });
  const boundaryBoxes = boundarySides.map((s) => boundaryBox(s.cell, s.side));

  // The ivy's faces first (today's seeded draws, in today's order: M10), then the run's look on its layout map, which they are
  // part of; every wall after wears the look's stone.
  const ivyFaces = ivyFacesOf(world, fixedEdges, boundarySides);
  const look = mazeLook(mazeLayout(world, ivyFaces));
  const { materials } = look;

  group.add(buildFloor(look), buildYardGrass(tex));

  const staticGeo = wallGeo(VISUAL_LEN, T, H, true);
  // Beta stage 08 (spec §3): the fixed walls by ring look, the stone ones first, so m.fixed[0] is the stone's.
  const fixedLooks = fixedEdges.map((e) => ringLookOf(...edgeCells(e), world.seed, e));
  const fixedC = lookInstances(staticGeo, look, fixedBoxes, fixedEdges.map((e) => sectorOfEdge(e)), fixedLooks, 'fixedWalls'), fixed = fixedC.meshes;
  const finished = { at: fixedC.at, is: fixedEdges.map((e) => !isWhite(...edgeCells(e))), raised: false };

  // The outer wall is the white model all round.
  const bounds = lookInstances(staticGeo, look, boundaryBoxes, boundarySides.map((s) => sectorOfCell(s.cell)), boundarySides.map(() => 'white'), 'boundaryWalls');
  const boundary = bounds.meshes;
  const refOf = (c: Chunked, i: number, lk: RingLook): WallRef => {
    const { chunk, index } = c.at[i], mesh = c.meshes[chunk], matrix = new THREE.Matrix4();
    mesh.getMatrixAt(index, matrix);
    return { mesh, index, look: lk, matrix };
  };
  const walls = {
    edge: new Map(fixedEdges.map((e, i) => [e, refOf(fixedC, i, fixedLooks[i])])),
    side: new Map(boundarySides.map((b, i) => [sideKey(b.cell, b.side), refOf(bounds, i, 'white')])),
    geo: staticGeo, look,
  };
  const exitAt = bounds.at[boundarySides.findIndex((s) => s.cell === world.exit.cell && s.side === world.exit.side)];
  const exitWall = { mesh: boundary[exitAt.chunk], index: exitAt.index, matrix: new THREE.Matrix4() };
  exitWall.mesh.getMatrixAt(exitWall.index, exitWall.matrix);
  const exitDoorway = buildExitDoorway(look, world, exitWall.matrix);

  // Shift walls share one riding stone, tinted per instance with their zone's wall colour, and start on edges[0]. Their cap
  // and plinth are a NUDGE narrower and lower than a static wall's, so they never share a face with one (F-22).
  const shift = chunkedInstances(wallGeo(VISUAL_LEN, SHIFT_T, H, true, NUDGE), materials.riding, world.shiftWalls.length, (i, o) => {
    const sw = world.shiftWalls[i];
    const at = edgeCenter(sw.edges[0]);
    o.position.set(at.x, 0, at.z);
    o.rotation.y = edgeIsVertical(sw.edges[0]) ? Math.PI / 2 : 0;
  }, { name: 'shiftWalls', castShadow: true, receiveShadow: true });
  tintAll(shift, look, world.shiftWalls.map((sw) => SECTORS[sw.sector].wallColor));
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

  // Gates, doors, locks and plaques: their own shapes in the stone (pieceGeo: no cap, no plinth, flush wherever they slide,
  // SR-6), in today's colours at today's mean (F-7: stone.ts's piece gain). What moves rides; the plaques are static stone.
  const leafGeo = pieceBox(LEN / 2, DOOR_T, LEAF_H);
  const gateMat = materials.piece(GATE_COLOR, 0.3, 0.6);
  const gateLeaves = DIRS.flatMap((d) => {
    const e = world.base.gateEdges[d];
    return ([-1, 1] as const).map((side) => {
      const mesh = wallMesh(leafGeo, gateMat, e, gateLeafCenter(e, side, 0));
      mesh.name = `gate${d}${side < 0 ? 'A' : 'B'}`;
      return mesh;
    });
  });

  const doorGeo = pieceBox(VISUAL_LEN, DOOR_T, H);
  const doorMat = materials.piece(VAULT_DOOR_COLOR, 0.35, 0.55);
  const vaultDoors = world.vaults.map((v, i) => {
    const mesh = wallMesh(doorGeo, doorMat, v.door, edgeCenter(v.door));
    mesh.name = `vaultDoor${i}`;
    return mesh;
  });

  // The core door: a full-height slab built like a vault door, in the same stone.
  const sealed = world.base.sealed;
  const coreDoor = wallMesh(pieceBox(VISUAL_LEN, CORE_DOOR_T, H), doorMat, sealed.door, edgeCenter(sealed.door));
  coreDoor.name = 'coreDoor';

  const locks = new LockSlabs(pieceGeo(lockGeometry()), materials.piece(LOCK_COLOR));

  const plaqueGeo = pieceBox(PLAQUE_LEN, PLAQUE_D, PLAQUE_H);
  const plaqueMat = materials.piece(VAULT_DOOR_COLOR, 0.35, 0.55, false);
  const ringGeo = new THREE.RingGeometry(0.34, 0.46, 40);
  const markGeo = mergeGeometries([ringGeo, new THREE.CircleGeometry(0.24, 3, -Math.PI / 2)]);
  const vaultGlyphs = world.vaults.map((v, i) => buildVaultGlyph(v.cell, v.door, plaqueGeo, plaqueMat, markGeo, `vaultGlyph${i}`));
  // The same plaque over the core door, with an empty ring: no warning mark, as the door never shuts on anyone.
  const coreGlyph = buildVaultGlyph(sealed.inside, sealed.door, plaqueGeo, plaqueMat, ringGeo, 'coreGlyph');

  const ivy = buildIvy(look, ivyFaces, world.seed);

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
    ...[...vaultGlyphs, coreGlyph].flatMap((g) => [g.group, g.inner]), look.near,
  );
  return {
    group, fixed, finished, boundary, exitDoorway, exitWall, shift, grooves, gateLeaves, vaultDoors, coreDoor, locks, ivy, pieces, moving: [], walls,
    vaultGlyphs, coreGlyph, near: look.near,
  };
}

/**
 * Beta stage 05 (spec §9.3: "Raised 2 m."): every finished fixed wall stands RAISE higher (true) or back at WALL_H, its
 * instance stretched up from the floor; the white model is never patched. Nothing when already so.
 */
export function raiseFinished(m: MazeMeshes, raised: boolean): void {
  const f = m.finished;
  if (f.raised === raised) return;
  f.raised = raised;
  const k = raised ? (H + RAISE) / H : H / (H + RAISE), stretch = new THREE.Matrix4().makeScale(1, k, 1), mat = new THREE.Matrix4();
  const touched = new Set<THREE.InstancedMesh>();
  f.at.forEach(({ chunk, index }, i) => {
    if (!f.is[i]) return;
    const mesh = m.fixed[chunk];
    mesh.getMatrixAt(index, mat);
    mesh.setMatrixAt(index, mat.multiply(stretch));
    touched.add(mesh);
  });
  for (const mesh of touched) {
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }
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
 * at the foot of the wall's middle: the jamb either side and the wall over the door, in the wall's own stone and tint,
 * dressed as the wall it stands in for (F-32): the jambs on their plinths, and the cap whole along the top, over the door too.
 */
function buildExitDoorway(look: MazeLook, world: World, at: THREE.Matrix4): THREE.Mesh {
  const { w, h } = EXIT_DOOR;
  const jamb = (VISUAL_LEN - w) / 2;
  const cap = pieceGeo(new THREE.BoxGeometry(w, CAP_H, CAP_W).translate(0, H - CAP_H / 2, 0));
  (cap.getAttribute('aPart').array as Float32Array).fill(1); // the cap over the door: one course of the wall set, as the jambs' caps
  const pieces = [
    ...[-1, 1].map((s) => wallGeo(jamb, T, H, true).translate(s * (w + jamb) / 2, 0, 0)),
    pieceGeo(new THREE.BoxGeometry(w, H - CAP_H - h, T).translate(0, h + (H - CAP_H - h) / 2, 0)),
    cap,
  ];
  // World-mapped static stone, in the tint of the wall it stands in for (a wall's, M11), not a piece's colour (F-7).
  const mesh = new THREE.Mesh(mergeGeometries(pieces)!, look.materials.staticWall(wallColor(sectorOfCell(world.exit.cell))));
  for (const g of pieces) g.dispose();
  at.decompose(mesh.position, mesh.quaternion, mesh.scale);
  mesh.name = 'exitDoorway';
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.customDepthMaterial = look.wallDepth; // a static wall's shadow: its plinth stands back behind the exit's bare face (F-8)
  mesh.visible = false;
  return mesh;
}

/** A `len` × `height` × `thick` box along x, its base on y = 0, made to wear the maze's stone (pieceGeo). */
function pieceBox(len: number, thick: number, height: number): THREE.BufferGeometry {
  return pieceGeo(new THREE.BoxGeometry(len, height, thick).translate(0, height / 2, 0));
}

/** A piece `len` long and `thick` thick on `edge`'s line, standing at `at` (the edge's centre unless given). */
function piece(id: number, edge: number, len: number, thick: number, at: { x: number; z: number } = edgeCenter(edge)): Piece {
  return { id, x: at.x, y: 0, z: at.z, halfLen: len / 2, halfT: thick / 2, alongX: !edgeIsVertical(edge) };
}

/** Moves shift wall `id`'s instance to (at.x, 0, at.z); its turn never changes, so only the translation is written. */
function setShiftAt(shift: Chunked, id: number, at: { x: number; z: number }, y = 0): void {
  const { chunk, index } = shift.at[id];
  const matrix = shift.meshes[chunk].instanceMatrix;
  matrix.array[index * 16 + 12] = at.x;
  matrix.array[index * 16 + 13] = y;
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
export function applyPoses(m: MazeMeshes, world: Layout, tp: TimePoint, corePose: number, held = false, broken = false): void {
  m.moving.length = 0;
  const shift = shiftPoseAt(world, tp);
  for (const sw of world.shiftWalls) {
    // A build stuck mid-way (beta stage 10, Disconnected): each shift wall halfway along its slide, floating or sunk.
    const pose = broken ? 0.5 : shift[sw.id], y = broken ? brokenLift(sw.id) : 0;
    const c = shiftWallCenter(sw, pose);
    if (place(m, m.pieces.shift[sw.id], c.x, y, c.z, broken ? 1 : pose)) setShiftAt(m.shift, sw.id, c, y);
  }
  DIRS.forEach((d, i) => {
    const e = world.base.gateEdges[d], gate = gatePoseOf(world, d, tp, held); // the north one by hand too (beta 15d)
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

/** Metres a shift wall stands off the floor in a broken build (Disconnected): some float, some are half sunk. */
export function brokenLift(id: number): number {
  return [1.2, -1.4, 0.6, -0.8, 1.6][id % 5];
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
/** The share of the puffs drawn at Fog, smoke & fireflies `low` (§6.1). */
const DUST_LOW_SHARE = 0.35;

/**
 * Grit kicked up at the base of moving walls: one Points object over a fixed pool, recycled in spawn order, each puff the
 * session's `mazepuff` sprite. The points hear the graphics values (gfx/aware): at Fog, smoke & fireflies `low` they puff
 * DUST_LOW_SHARE as often. Nothing is allocated per frame.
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
  /** The share of DUST_RATE puffed: 1, or DUST_LOW_SHARE at fx low. */
  private share = 1;

  constructor() {
    for (let i = 0; i < DUST_POOL; i++) this.rgba[i * 4 + 3] = 0;
    const geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.rgbaAttr = new THREE.BufferAttribute(this.rgba, 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.posAttr);
    geo.setAttribute('color', this.rgbaAttr);
    this.material = new THREE.PointsMaterial({
      size: 0.6, map: sessionSurfaces().set('mazepuff').map, color: DUST_COLOR, vertexColors: true, transparent: true, depthWrite: false,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false; // the puffs move every frame; their bounds are never computed
    this.points.name = 'wallDust';
    makeAware(this.points, { graphics: (v) => void (this.share = v.fx === 'low' ? DUST_LOW_SHARE : 1) });
  }

  /** Spawns puffs along the base of each moving piece and ages the rest. Real seconds, not clock time. */
  update(dt: number, moving: readonly Piece[], fogColor: number): void {
    this.material.color.setHex(mixHex(DUST_COLOR, fogColor, DUST_HAZE));
    if (moving.length === 0) this.owed = 0;
    else this.owed += Math.min(moving.length * DUST_RATE, DUST_MAX_RATE) * this.share * dt;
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

/** -1 for a wall touching the Yard, else the sector of its first cell (the rule shift walls use too). */
function sectorOfEdge(e: number): number {
  const [a, b] = edgeCells(e);
  return isYard(a) || isYard(b) ? -1 : sectorOfCell(a);
}

const wallColor = (sector: number): number => (sector < 0 ? YARD_WALL : SECTORS[sector].wallColor);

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

function scaleUVs(g: THREE.BufferGeometry, su: number, sv: number): void {
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
}

/**
 * Static walls on `boxes`, in the look's world-mapped stone, tinted by sector, across the chunks; each casts with the look's
 * wall depth, so its plinth stands back in the shadow where it does in the frame (F-8). Thickness alternates along each
 * line so overlaps never share a face.
 */
function wallInstances(geo: THREE.BufferGeometry, look: MazeLook, boxes: WallBox[], sectors: number[], name: string): Chunked {
  const walls = chunkedInstances(geo, look.materials.wall, boxes.length, (i, o) => placeStatic(boxes[i], o), { name, castShadow: true, receiveShadow: true });
  tintAll(walls, look, sectors.map(wallColor));
  for (const mesh of walls.meshes) mesh.customDepthMaterial = look.wallDepth;
  return walls;
}

/**
 * Static walls on `boxes` in their ring looks (render/ringLooks, beta stage 08): the stone as wallInstances lays it, then
 * the missing ring's flat colour (the look's tint of the zone, no relief), the checker and the white model (white), each
 * across the chunks; one Chunked with every mesh, its `at` in the boxes' order. Every wall casts with the look's depth.
 */
function lookInstances(
  geo: THREE.BufferGeometry, look: MazeLook, boxes: WallBox[], sectors: number[], looks: readonly RingLook[], name: string,
): Chunked {
  const order: RingLook[] = ['stone', 'missing', 'checker', 'white'];
  const mats = ringMaterials();
  const out: Chunked = { meshes: [], at: new Array(boxes.length) };
  for (const lk of order) {
    const idx = looks.flatMap((l, i) => (l === lk ? [i] : []));
    if (idx.length === 0) continue;
    const sub = lk === 'stone'
      ? wallInstances(geo, look, idx.map((i) => boxes[i]), idx.map((i) => sectors[i]), name)
      : plainInstances(geo, lk === 'missing' ? mats.missing : lk === 'checker' ? mats.checker : mats.white, look, idx.map((i) => boxes[i]),
        lk === 'missing' ? idx.map((i) => look.materials.tint(wallColor(sectors[i]), new THREE.Color())) : null, `${name}.${lk}`);
    const offset = out.meshes.length;
    out.meshes.push(...sub.meshes);
    idx.forEach((i, j) => (out.at[i] = { chunk: sub.at[j].chunk + offset, index: sub.at[j].index }));
  }
  return out;
}

/** Static walls on `boxes` in `mat`, placed as wallInstances places them, tinted `tints` (white with none). */
function plainInstances(
  geo: THREE.BufferGeometry, mat: THREE.Material, look: MazeLook, boxes: WallBox[], tints: readonly THREE.Color[] | null, name: string,
): Chunked {
  const walls = chunkedInstances(geo, mat, boxes.length, (i, o) => placeStatic(boxes[i], o), { name, castShadow: true, receiveShadow: true });
  const white = new THREE.Color(1, 1, 1);
  walls.at.forEach(({ chunk, index }, i) => walls.meshes[chunk].setColorAt(index, tints?.[i] ?? white));
  for (const mesh of walls.meshes) mesh.customDepthMaterial = look.wallDepth;
  return walls;
}

/** A static wall on `b`: centred on its box, turned along its line, its thickness alternating along the line. */
function placeStatic(b: WallBox, o: THREE.Object3D): void {
  const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
  const parity = Math.abs(Math.round((b.line === 'x' ? cx : cz) / CELL)) % 2;
  o.position.set(cx, 0, cz);
  o.rotation.y = b.line === 'z' ? Math.PI / 2 : 0;
  o.scale.z = STATIC_T[parity] / T;
}

/**
 * Tints instance i of `c` with the look's tint of `colors[i]` (M11 as amended: linear, and a channel may pass 1, so it is set
 * as a colour, not a hex). Every instance gets one at build (P5).
 */
function tintAll(c: Chunked, look: MazeLook, colors: readonly number[]): void {
  const tints = new Map<number, THREE.Color>();
  c.at.forEach(({ chunk, index }, i) => {
    let t = tints.get(colors[i]);
    if (!t) tints.set(colors[i], (t = look.materials.tint(colors[i], new THREE.Color())));
    c.meshes[chunk].setColorAt(index, t);
  });
}

/** A wall-like mesh on `edge`'s line, centred at `at`. Later tasks move it by setting its position. */
function wallMesh(geo: THREE.BufferGeometry, mat: THREE.Material, edge: number, at: { x: number; z: number }): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(at.x, 0, at.z);
  mesh.rotation.y = edgeIsVertical(edge) ? Math.PI / 2 : 0;
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/** One plane over the grid in the look's flags, mapped in world metres. */
function buildFloor(look: MazeLook): THREE.Mesh {
  const size = CONFIG.GRID * CELL;
  const geo = new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, look.materials.floor);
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
  const mesh = new THREE.Mesh(geo);
  mesh.position.set((lo.x + hi.x) / 2, 0.002, (lo.z + hi.z) / 2);
  mesh.receiveShadow = true;
  mesh.name = 'yardGrass';
  // Its material is the base's (render/base/ground): the grass texture, and the earth through it where the yard is worn.
  return yardGround(mesh, tex.grass);
}

const OPPOSITE: Record<Dir, Dir> = { N: 'S', E: 'W', S: 'N', W: 'E' };

/**
 * The faces that wear ivy, and how (M10): one per chosen wall face, hanging from the top or climbing from the foot, its
 * scale and its slide along the face, by the same seeded draws in the same order as before look C. Faces that hold a page, a
 * hide spot or the exit stay bare so nothing covers them.
 *
 * The faces of the Yard's own cells look into the base, and wear more. Those the stream chose are as before, but fuller and
 * longer (`yard`, scale in YARD_IVY.scale, its slide kept inside the face). Then more Yard faces are added by a hash of the
 * seed and the face (not the stream, so every other face keeps its draws), up to YARD_IVY.share of them, but only in chunks
 * that already hold a curtain, so the ivy's chunk meshes stay as many as before. An added face keeps clear of what the layout
 * keeps bare (a page, hide spot, the exit, a landmark's, lock's or door's face). A near leaf agrees with a curtain's reach
 * wherever it is drawn; the near kit fills no Yard cell, so a Yard curtain has none.
 */
export function ivyFacesOf(world: World, fixedEdges: readonly number[], boundarySides: readonly { cell: number; side: Dir }[]): IvyFace[] {
  const reserved = new Set([...world.pages, ...world.hideSpots, world.exit].map((f) => `${f.cell}${f.side}`));
  // A face is the side of a wall seen from one cell.
  const faces: { cell: number; side: Dir }[] = [];
  for (const e of fixedEdges) {
    const [a, b] = edgeCells(e);
    const v = edgeIsVertical(e);
    faces.push({ cell: a, side: v ? 'E' : 'S' }, { cell: b, side: OPPOSITE[v ? 'E' : 'S'] });
  }
  for (const s of boundarySides) faces.push({ cell: s.cell, side: s.side });

  const rng = rngFor(world.seed, 'ivy');
  const chosen = faces.filter((f) => !reserved.has(`${f.cell}${f.side}`) && rng.next() < IVY_SHARE);
  // The seeded draws stay in face order: three a face, in this order, as each instance was once placed.
  const stream = chosen.map((f) => {
    const s = 0.7 + rng.next() * 0.6;
    const hanging = rng.next() < 0.7;
    const slide = (rng.next() * 2 - 1) * Math.max(0, IVY_REACH - (IVY_W * s) / 2);
    return { cell: f.cell, side: f.side, hanging, slide, scale: s };
  });

  const seed = world.seed;
  /** A Yard face's curtain: its scale from the face's own draw, and a slide of 0..1 across the room left at that scale. */
  const yardFace = (f: { cell: number; side: Dir }, hanging: boolean, slideOf: (room: number) => number): IvyFace => {
    const scale = YARD_IVY.scale[0] + faceDraw(seed, f.cell, f.side, FACE_SALT.yardScale) * (YARD_IVY.scale[1] - YARD_IVY.scale[0]);
    return { cell: f.cell, side: f.side, hanging, slide: slideOf(Math.max(0, IVY_REACH - (IVY_W * scale) / 2)), scale, yard: true };
  };
  const out: IvyFace[] = stream.map((f) => (isYard(f.cell) ? yardFace(f, f.hanging, (room) => Math.min(room, Math.max(-room, f.slide))) : f));

  const held = new Set(stream.map((f) => chunkOfCell(f.cell))), taken = new Set(stream.map((f) => `${f.cell}${f.side}`));
  const bare = mazeLayout(world, []);
  const pick = (YARD_IVY.share - IVY_SHARE) / (1 - IVY_SHARE);
  for (const f of faces) {
    if (!isYard(f.cell) || taken.has(`${f.cell}${f.side}`) || reserved.has(`${f.cell}${f.side}`)) continue;
    const [x, z] = cellXY(f.cell);
    if (bareOn(bare, x, z, f.side) || !held.has(chunkOfCell(f.cell)) || faceDraw(seed, f.cell, f.side, FACE_SALT.yardPick) >= pick) continue;
    out.push(yardFace(f, faceDraw(seed, f.cell, f.side, FACE_SALT.yardHang) < 0.7, (room) => (2 * faceDraw(seed, f.cell, f.side, FACE_SALT.yardSlide) - 1) * room));
  }
  // Beta 15c (spec §3): ivy grows on the finished stone only. The missing ring's flat colours and the white model are
  // untextured, foliage and all. Dropped after the draws (the stream's and the Yard's), so every stone face keeps the ivy
  // it had.
  return out.filter((f) => faceLook(world, f.cell, f.side) === 'stone');
}

/** The look of the wall on `cell`'s side `side` (render/ringLooks): the outer wall's is the white model's. */
export function faceLook(world: World, cell: number, side: Dir): RingLook {
  const e = edgeOfSide(cell, side);
  return e < 0 ? 'white' : ringLookOf(...edgeCells(e), world.seed, e);
}

/** The ivy's curtains (render/maze/farIvy), one on each of `faces`, in the look's curtain card, across the chunks. */
function buildIvy(look: MazeLook, faces: readonly IvyFace[], seed: number): THREE.InstancedMesh[] {
  return chunkedInstances(look.ivy.geo, look.ivy.material, faces.length, (i, o) => placeCurtain(faces[i], seed, o), {
    name: 'ivy', receiveShadow: true,
  }).meshes;
}

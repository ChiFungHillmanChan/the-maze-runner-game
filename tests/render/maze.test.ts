import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, test, vi } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import {
  CELL_COUNT, DIRS, cellIdx, cellXY, edgeBetween, edgeCells, edgeCenter, edgeIsVertical, edgeOfSide, gridIndex, type Dir,
} from '../../src/core/grid';
import { planThrough } from '../../src/core/layout';
import { rngFor } from '../../src/core/rng';
import { SECTORS, isYard, ringDist, sectorOfCell } from '../../src/core/sectors';
import { createWorld, type World } from '../../src/core/world';
import { edgeBox, gateLeafCenter, shiftWallCenter, type WallBox } from '../../src/core/wallBoxes';
import { chunkOfCell, chunkOfPoint } from '../../src/render/chunks';
import { MAZE_SETS } from '../../src/render/gfx/paint/mazeSets';
import type { TexelSet } from '../../src/render/gfx/paint/pbr';
import { DRAWN_SETS, MAZE_DRAWN_SETS } from '../../src/render/gfx/paint/sets';
import { PAINT_FLAT } from '../../src/render/gfx/painters';
import { sessionSurfaces } from '../../src/render/gfx/surfaces';
import { WallDust, applyPoses, applyVaultGlyphs, buildMazeMeshes, faceLook, ivyFacesOf, openExitWall, vaultGlyphGlow, wallShade, YARD_IVY } from '../../src/render/maze';
import { MISSING_RING, ringMaterials } from '../../src/render/ringLooks';
import { MAZE_ADDED_CALLS_HIGH } from '../../src/render/maze/compose';
import { IVY_W as FAR_IVY_W, ivyReach } from '../../src/render/maze/farIvy';
import { NEAR_MESH } from '../../src/render/maze/nearDetail';
import { KIT_KINDS, LEAF_BOX, OPEN_CLEAR, PLANT_REACH, PLANT_TOP, ROCK_REACH, TUFT_REACH, type KitKind } from '../../src/render/maze/pure/kit';
import { IVY_REACH, bareOn, mazeLayout, type IvyFace } from '../../src/render/maze/pure/layout';
import { stoneTint, type Rgb } from '../../src/render/maze/pure/shade';
import { CAP_H, PLINTH_H, PLINTH_OUT } from '../../src/render/maze/shapes';
import { EXIT_DOOR } from '../../src/render/props';
import { lockChanges, locksAt, shiftPoseAt, vaultWarningAt } from '../../src/core/timeline';
import { cellCenter } from '../../src/core/grid';
import { makeTextures } from '../../src/render/textures';
import { VIEW_FOV } from '../../src/render/scene';
import { MAX_PITCH } from '../../src/game/player';
import { fnv } from './texturePins';
import { HIGH, drawCost, tell } from './drawCost';
import { lockGeometry } from '../../src/render/locks';

/** The core door's pose while the run has it shut (coreDoorPoseAt). */
const SHUT_POSE = 1;

const w = createWorld(7);
const tex0 = makeTextures();
const m = buildMazeMeshes(w, tex0);
m.group.updateMatrixWorld(true);

/** Today's colours of the maze's stone (maze.ts keeps them; it does not export them). */
const YARD_WALL = 0x9c968c, GATE_COLOR = 0x5a5550, VAULT_DOOR_COLOR = 0x7a6248, LOCK_COLOR = 0x8e8c88;
/** Today's ivy patch at scale 1 (farIvy's IVY_W, which maze.ts imports): a curtain is that times the face's scale wide (M10). */
const IVY_W = 2.6;
/** Half of a gate's or a vault door's thickness (maze.ts's DOOR_T, WALL_T - 0.1), and of the core door's (WALL_T - 6 NUDGE). */
const DOOR_T_HALF = (CONFIG.WALL_T - 0.1) / 2, CORE_DOOR_T_HALF = (CONFIG.WALL_T - 0.03) / 2;
const HALF = CONFIG.CELL / 2, FACE = (CONFIG.CELL - CONFIG.WALL_T) / 2;
/** The look's tint of a colour (stoneTint, M11 as amended), as the instance colour or material colour holds it. */
const tintOf = (hex: number): Rgb => stoneTint(hex, [0, 0, 0]);
const expectTint = (c: THREE.Color, hex: number, what: string) => {
  const t = tintOf(hex);
  expect([c.r, c.g, c.b].map((v, i) => Math.abs(v - t[i])).every((d) => d < 1e-5), `${what}: ${c.r},${c.g},${c.b} against ${t}`).toBe(true);
};
/** sRGB 0..255 to a linear colour. */
const srgb = (rgb: readonly number[]) => new THREE.Color().setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, THREE.SRGBColorSpace);
const lum = (c: THREE.Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
/** The stone's mean under a piece: today's (the legacy stone paint) and look C's (the wall set's). */
const TODAY_STONE = srgb(PAINT_FLAT.stone), WALL_STONE = srgb((MAZE_SETS.mazewall as TexelSet).flat);
/** A piece's colour `c` on look C's stone is today's mean for `hex` (its colour on today's stone) within 10 % (F-7). */
const expectToday = (c: THREE.Color, hex: number, what: string) => {
  const today = lum(new THREE.Color(hex).multiply(TODAY_STONE)), now = lum(c.clone().multiply(WALL_STONE));
  expect(Math.abs(now / today - 1), `${what}: ${now} against today's ${today}`).toBeLessThanOrEqual(0.1);
};
/** A material's uniforms as its patch sets them (onBeforeCompile on three's standard shader). */
const uniformsOf = (mat: THREE.Material): Record<string, THREE.IUniform> => {
  const s = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  mat.onBeforeCompile(s as never, null as never);
  return s.uniforms;
};
/** The run's layout map as the stone reads it: the texture on the floor's material. */
const layoutMap = (mm: ReturnType<typeof buildMazeMeshes>): THREE.DataTexture =>
  uniformsOf((mm.group.getObjectByName('floor') as THREE.Mesh).material as THREE.Material).tLayout.value as THREE.DataTexture;
/** A geometry's vertices of part `p` (aPart: 0 the wall, 1 the cap, 2 the plinth): their box. */
const partBox = (g: THREE.BufferGeometry, p: number): THREE.Box3 => {
  const pos = g.getAttribute('position'), part = g.getAttribute('aPart'), b = new THREE.Box3(), v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) if (part.getX(i) === p) b.expandByPoint(v.fromBufferAttribute(pos, i));
  return b;
};

const fixedEdges = [...w.fixed.keys()].filter((e) => w.fixed[e] === 1);
const boxOf = (o: THREE.Object3D) => new THREE.Box3().setFromObject(o);
/** The box round every mesh of a chunked kind. */
const boxOfAll = (meshes: THREE.Object3D[]) => meshes.reduce((b, o) => b.union(boxOf(o)), new THREE.Box3());
const insideXZ = (b: THREE.Box3, wall: WallBox, eps = 1e-6) =>
  b.min.x >= wall.minX - eps && b.max.x <= wall.maxX + eps && b.min.z >= wall.minZ - eps && b.max.z <= wall.maxZ + eps;
const instancePos = (mesh: THREE.InstancedMesh, i: number) => {
  const mat = new THREE.Matrix4();
  mesh.getMatrixAt(i, mat);
  return new THREE.Vector3().setFromMatrixPosition(mat);
};
const total = (meshes: THREE.InstancedMesh[]) => meshes.reduce((n, mesh) => n + mesh.count, 0);
/** A world point to the centimetre, to find the instance standing on it. */
const spot = (x: number, z: number) => `${x.toFixed(2)},${z.toFixed(2)}`;
interface Found { mesh: THREE.InstancedMesh; index: number; pos: THREE.Vector3 }
/** Every instance of a chunked kind by where it stands; no two of a kind share a spot. */
function bySpot(meshes: THREE.InstancedMesh[]): Map<string, Found> {
  const out = new Map<string, Found>();
  for (const mesh of meshes) {
    for (let index = 0; index < mesh.count; index++) {
      const pos = instancePos(mesh, index);
      const key = spot(pos.x, pos.z);
      expect(out.has(key), key).toBe(false);
      out.set(key, { mesh, index, pos });
    }
  }
  return out;
}
const fixedAt = bySpot(m.fixed);
/** The fixed wall instance on edge `e`. */
const fixedOn = (e: number): Found => fixedAt.get(spot(edgeCenter(e).x, edgeCenter(e).z))!;
/** The matrix of shift wall `id`'s instance. */
const shiftMatrix = (id: number) => {
  const { chunk, index } = m.shift.at[id];
  const mat = new THREE.Matrix4();
  m.shift.meshes[chunk].getMatrixAt(index, mat);
  return mat;
};

test('mesh counts match the world', () => {
  expect(total(m.fixed)).toBe([...w.fixed].filter((v) => v === 1).length);
  expect(total(m.boundary)).toBe(4 * CONFIG.GRID); // one wall per cell side on the grid's outer edge
  expect(m.shift.at).toHaveLength(w.shiftWalls.length);
  expect(total(m.shift.meshes)).toBe(w.shiftWalls.length);
  expect(total(m.grooves)).toBe(w.shiftWalls.length);
  expect(m.gateLeaves).toHaveLength(8);
  expect(m.vaultDoors).toHaveLength(2);
});

describe('chunked walls', () => {
  test('one instance per fixed wall across the chunks', () => {
    expect(total(m.fixed)).toBe(fixedEdges.length);
    expect(fixedAt.size).toBe(fixedEdges.length);
    for (const e of fixedEdges) expect(fixedOn(e)).toBeDefined();
  });

  test('every chunked mesh holds one chunk, inside its bounding sphere', () => {
    const kinds = { fixed: m.fixed, boundary: m.boundary, ivy: m.ivy, grooves: m.grooves, shift: m.shift.meshes };
    for (const [kind, meshes] of Object.entries(kinds)) {
      expect(meshes.length, kind).toBeGreaterThan(1);
      const chunks = new Set<string>();
      for (const mesh of meshes) {
        expect(mesh.isInstancedMesh).toBe(true);
        expect(mesh.count).toBeGreaterThan(0);
        expect(mesh.boundingSphere, `${kind} ${mesh.name}`).not.toBeNull();
        const own = new Set<number>();
        for (let i = 0; i < mesh.count; i++) {
          const p = instancePos(mesh, i);
          own.add(chunkOfPoint(p.x, p.z));
          expect(mesh.boundingSphere!.containsPoint(p)).toBe(true);
        }
        expect(own.size, `${kind} ${mesh.name}`).toBe(1);
        // One mesh a chunk for each material (beta stage 08: the static walls are laid in their ring looks, a set each).
        const [k] = own, slot = `${k}:${(mesh.material as THREE.Material).uuid}`;
        expect(chunks.has(slot), `${kind}: two meshes in chunk ${k}`).toBe(false);
        chunks.add(slot);
      }
    }
  });

  test('a shift wall\'s sphere holds it at both rests, so it is never culled mid-slide', () => {
    const box = new THREE.Box3();
    w.shiftWalls.forEach((sw) => {
      const mesh = m.shift.meshes[m.shift.at[sw.id].chunk];
      for (const e of sw.edges) {
        const b = edgeBox(e);
        box.set(new THREE.Vector3(b.minX, 0, b.minZ), new THREE.Vector3(b.maxX, CONFIG.WALL_H, b.maxZ));
        // The sphere holds the box when it holds all eight corners.
        for (const x of [box.min.x, box.max.x]) for (const y of [0, CONFIG.WALL_H]) for (const z of [box.min.z, box.max.z]) {
          expect(mesh.boundingSphere!.distanceToPoint(new THREE.Vector3(x, y, z))).toBeLessThan(1e-3);
        }
      }
    });
  });
});

describe('maze meshes', () => {
  test('fixed walls stand on their edges, tinted by zone as the look tints today\'s colours, the Yard neutral', () => {
    const c = new THREE.Color();
    fixedEdges.forEach((e) => {
      const { mesh, index, pos: p } = fixedOn(e);
      expect(p.x).toBeCloseTo(edgeCenter(e).x);
      expect(p.z).toBeCloseTo(edgeCenter(e).z);
      mesh.getColorAt(index, c);
      const [a, b] = edgeCells(e);
      // The stone and the missing ring: the same colour as before, through the look's tint (M11 as amended): a cast of
      // the zone on grey stone. The checker and the white model (beta stage 08) are white under their own colours.
      const look = m.walls.edge.get(e)!.look;
      if (look === 'checker' || look === 'white') expect([c.r, c.g, c.b], `edge ${e}`).toEqual([1, 1, 1]);
      else expectTint(c, isYard(a) || isYard(b) ? YARD_WALL : SECTORS[sectorOfCell(a)].wallColor, `edge ${e}`);
    });
    // The Yard's grey has no zone's cast: its tint is none of theirs.
    const yard = tintOf(YARD_WALL);
    for (const s of SECTORS) expect(tintOf(s.wallColor)).not.toEqual(yard);
  });

  test('walls tower WALL_H from a metre under the floor, capped and on a plinth', () => {
    for (const meshes of [m.fixed, m.boundary]) {
      const g = meshes[0].geometry;
      g.computeBoundingBox();
      expect(g.boundingBox!.max.y).toBeCloseTo(CONFIG.WALL_H, 5);
      expect(g.boundingBox!.min.y).toBe(-1);
      expect(new Set(g.getAttribute('aPart').array)).toEqual(new Set([0, 1, 2]));
    }
    const b = boxOfAll(m.fixed);
    expect(b.min.y).toBeCloseTo(-1);
    expect(b.max.y).toBeCloseTo(CONFIG.WALL_H);
  });

  test('wallShade: darker at the foot and only a touch darker at the top, however tall the wall (kept for its callers)', () => {
    for (const h of [10, CONFIG.WALL_H]) {
      expect(wallShade(0, h)).toBeCloseTo(0.55);
      expect(wallShade(6, h)).toBeCloseTo(1);
      expect(wallShade(h, h)).toBeCloseTo(0.92);
      for (let y = 6; y < h; y += 0.5) expect(wallShade(y + 0.5, h)).toBeLessThanOrEqual(wallShade(y, h));
    }
    // A foot a hair under the floor (float32, as in a lock slab's) shades as the floor line does, never NaN.
    expect(wallShade(-1e-7, CONFIG.WALL_H)).toBeCloseTo(wallShade(0, CONFIG.WALL_H));
  });

  test('the maze is drawn in look C\'s stone: walls, shift walls, gates, doors, locks, plaques, the doorway and the floor', () => {
    const plaques = [...m.vaultGlyphs, m.coreGlyph].flatMap((g) => [g.group, g.inner]).map((g) => g.children[0] as THREE.Mesh);
    // The outer wall is the white model (beta stage 08, render/ringLooks), its shape the static walls'.
    for (const mesh of m.boundary) expect(mesh.material, mesh.name).toBe(ringMaterials().white);
    expect(m.boundary[0].geometry.getAttribute('aPart')).toBeDefined();
    for (const mesh of [m.fixed[0], m.shift.meshes[0], m.gateLeaves[0], m.vaultDoors[0], m.coreDoor, m.locks.mesh, m.exitDoorway, ...plaques]) {
      expect((mesh.material as THREE.Material).customProgramCacheKey(), mesh.name).toMatch(/^mz:/);
      expect(mesh.geometry.getAttribute('aPart'), mesh.name).toBeDefined();
    }
    expect(((m.group.getObjectByName('floor') as THREE.Mesh).material as THREE.Material).customProgramCacheKey()).toMatch(/^mz:/);
    expect(m.near.parent).toBe(m.group);
    // The grooves and the Yard's grass keep their legacy textures.
    const mapOf = (mesh: THREE.Mesh) => (mesh.material as THREE.MeshStandardMaterial).map;
    expect(mapOf(m.grooves[0])).toBe(tex0.groove);
    expect(mapOf(m.group.getObjectByName('yardGrass') as THREE.Mesh)).toBe(tex0.grass);
    for (const mesh of [m.grooves[0], m.group.getObjectByName('yardGrass') as THREE.Mesh]) {
      expect((mesh.material as THREE.Material).customProgramCacheKey(), mesh.name).not.toMatch(/^mz:/);
    }
  });

  test('static walls map their stone in the world; what moves rides; the plaques and the doorway are static stone', () => {
    const key = (mesh: THREE.Mesh) => (mesh.material as THREE.Material).customProgramCacheKey();
    const wall = key(m.fixed[0]), riding = key(m.shift.meshes[0]);
    expect(wall).not.toBe(riding);
    for (const mesh of [m.exitDoorway, m.vaultGlyphs[0].group.children[0] as THREE.Mesh]) expect(key(mesh), mesh.name).toBe(wall);
    for (const mesh of [...m.gateLeaves, ...m.vaultDoors, m.coreDoor, m.locks.mesh]) expect(key(mesh), mesh.name).toBe(riding);
    // A fixed wall's shadow stands its plinth back where its face is bare (F-8): the look's depth material, on every static wall.
    const depth = m.fixed[0].customDepthMaterial!;
    expect(depth.customProgramCacheKey()).toBe('mz:depth');
    for (const mesh of [...m.fixed, ...m.boundary, m.exitDoorway]) expect(mesh.customDepthMaterial, mesh.name).toBe(depth);
    for (const mesh of [...m.shift.meshes, ...m.gateLeaves, ...m.vaultDoors, m.coreDoor, m.locks.mesh]) expect(mesh.customDepthMaterial, mesh.name).toBeUndefined();
  });

  test('gates, doors, plaques and locks keep today\'s colours at today\'s mean, darker than the walls round them (F-7)', () => {
    const colour = (mesh: THREE.Mesh) => (mesh.material as THREE.MeshStandardMaterial).color;
    for (const leaf of m.gateLeaves) expectToday(colour(leaf), GATE_COLOR, leaf.name);
    for (const door of [...m.vaultDoors, m.coreDoor]) expectToday(colour(door), VAULT_DOOR_COLOR, door.name);
    for (const g of [...m.vaultGlyphs, m.coreGlyph]) expectToday(colour(g.group.children[0] as THREE.Mesh), VAULT_DOOR_COLOR, g.group.name);
    expectToday(colour(m.locks.mesh), LOCK_COLOR, 'locks');
    // A player reads a gate by its darker stone: every piece is darker than the Yard's walls and every zone's.
    const walls = Math.min(...[YARD_WALL, ...SECTORS.map((z) => z.wallColor)].map((hex) => lum(new THREE.Color(...tintOf(hex)).multiply(WALL_STONE))));
    for (const mesh of [...m.gateLeaves, ...m.vaultDoors, m.coreDoor, m.locks.mesh]) expect(lum(colour(mesh).clone().multiply(WALL_STONE)), mesh.name).toBeLessThan(walls);
    // Today's metal and roughness stay: a gate's a little metal, a door's a little more.
    expect((m.gateLeaves[0].material as THREE.MeshStandardMaterial).metalness).toBe(0.3);
    expect((m.gateLeaves[0].material as THREE.MeshStandardMaterial).roughness).toBe(0.6);
    expect((m.vaultDoors[0].material as THREE.MeshStandardMaterial).metalness).toBe(0.35);
    expect((m.vaultDoors[0].material as THREE.MeshStandardMaterial).roughness).toBe(0.55);
  });

  test('a shift wall\'s cap and plinth stand inside a static wall\'s, the thinner parity\'s too, so no face is shared (F-22)', () => {
    const s = m.shift.meshes[0].geometry, f = m.fixed[0].geometry, thinner = (CONFIG.WALL_T - 0.01) / CONFIG.WALL_T;
    for (const p of [1, 2]) {
      const a = partBox(s, p), b = partBox(f, p);
      expect(a.max.z, `part ${p}`).toBeLessThan(b.max.z * thinner - 1e-4);
      expect(a.min.z, `part ${p}`).toBeGreaterThan(b.min.z * thinner + 1e-4);
      expect(a.max.y, `part ${p}`).toBeLessThan(b.max.y - 1e-4);
    }
    // A shift wall rides: its plinth never stands back. No shift wall rests on a page's, a hide spot's, the exit's or a lock's
    // face, which a pull keeps bare; a few rest on a landmark's cell, every side of which is bare, and keep their plinth there.
    const reads = new Set([...w.pages, ...w.hideSpots, w.exit].map((f) => `${f.cell}${f.side}`)), locks = new Set(w.passages.map((p) => p.edge));
    const marks = new Set(w.landmarks.map((l) => l.cell));
    let onLandmark = 0;
    for (const sw of w.shiftWalls) for (const e of sw.edges) {
      const [a, b] = edgeCells(e), v = edgeIsVertical(e);
      expect(reads.has(`${a}${v ? 'E' : 'S'}`) || reads.has(`${b}${v ? 'W' : 'N'}`) || locks.has(e), `shift wall ${sw.id} on edge ${e}`).toBe(false);
      if (marks.has(a) || marks.has(b)) onLandmark++;
    }
    expect(onLandmark).toBeLessThan(20); // 8 of seed 7's 4318 rests
  });

  test('boundary walls ring the grid', () => {
    const half = (CONFIG.GRID * CONFIG.CELL) / 2;
    for (const { pos: p } of bySpot(m.boundary).values()) expect(Math.max(Math.abs(p.x), Math.abs(p.z))).toBeCloseTo(half);
  });

  test('shift walls stand on edges[0], their grooves span both edges', () => {
    const grooves = bySpot(m.grooves);
    const grooveGeo = m.grooves[0].geometry;
    // The wall itself (aPart 0) stands in its collision box; its cap and plinth stand proud of it by a few centimetres.
    const body = partBox(m.shift.meshes[0].geometry, 0);
    grooveGeo.computeBoundingBox();
    w.shiftWalls.forEach((sw) => {
      const at = edgeCenter(sw.edges[0]);
      const mat = shiftMatrix(sw.id);
      const p = new THREE.Vector3().setFromMatrixPosition(mat);
      expect(p.x).toBeCloseTo(at.x);
      expect(p.z).toBeCloseTo(at.z);
      expect(insideXZ(body.clone().applyMatrix4(mat), edgeBox(sw.edges[0]))).toBe(true);
      // Tinted with its zone's wall colour through the look's tint, like the fixed walls there.
      const { chunk, index } = m.shift.at[sw.id];
      expectTint(m.shift.meshes[chunk].getColorAt(index, new THREE.Color()), SECTORS[sw.sector].wallColor, `shift wall ${sw.id}`);

      const other = edgeCenter(sw.edges[1]);
      const groove = grooves.get(spot((at.x + other.x) / 2, (at.z + other.z) / 2))!;
      expect(groove).toBeDefined();
      const gm = new THREE.Matrix4();
      groove.mesh.getMatrixAt(groove.index, gm);
      const g = grooveGeo.boundingBox!.clone().applyMatrix4(gm);
      expect((g.min.x + g.max.x) / 2).toBeCloseTo((at.x + other.x) / 2);
      expect((g.min.z + g.max.z) / 2).toBeCloseTo((at.z + other.z) / 2);
      const along = edgeIsVertical(sw.edges[0]) ? g.max.z - g.min.z : g.max.x - g.min.x;
      expect(along).toBeCloseTo(2 * CONFIG.CELL + CONFIG.WALL_T);
    });
  });

  test('open gate leaves hide inside the Yard-boundary walls beside the gate', () => {
    const boxes = fixedEdges.map(edgeBox);
    for (const leaf of m.gateLeaves) {
      const b = boxOf(leaf);
      expect(boxes.some((wall) => insideXZ(b, wall))).toBe(true);
      expect(b.max.y).toBeLessThanOrEqual(CONFIG.WALL_H);
    }
  });

  test('closed gate leaves fill the gate gap', () => {
    for (const d of DIRS) {
      const g = w.base.gateEdges[d];
      const gap = edgeBox(g);
      const lo = gateLeafCenter(g, -1, 1), hi = gateLeafCenter(g, 1, 1);
      const c = edgeCenter(g);
      // The two half-leaves sit symmetrically about the gate centre, a quarter of the gap out each way.
      expect((lo.x + hi.x) / 2).toBeCloseTo(c.x);
      expect((lo.z + hi.z) / 2).toBeCloseTo(c.z);
      const span = Math.hypot(hi.x - lo.x, hi.z - lo.z);
      const gapLen = Math.max(gap.maxX - gap.minX, gap.maxZ - gap.minZ);
      expect(span).toBeCloseTo(gapLen / 2);
    }
  });

  test('with gates held, the gate leaves stand open at night', () => {
    const night: TimePoint = { day: 1, phase: 'night', t: 10 };
    const open = buildMazeMeshes(w, makeTextures());
    applyPoses(open, w, night, SHUT_POSE, true);
    DIRS.forEach((d, i) => {
      ([-1, 1] as const).forEach((side, j) => {
        const want = gateLeafCenter(w.base.gateEdges[d], side, 0);
        expect(open.gateLeaves[i * 2 + j].position.x).toBeCloseTo(want.x);
        expect(open.gateLeaves[i * 2 + j].position.z).toBeCloseTo(want.z);
      });
    });
    // Shut, the same night puts them in the gap.
    applyPoses(open, w, night, SHUT_POSE);
    const shut = gateLeafCenter(w.base.gateEdges.N, -1, 1);
    expect(open.gateLeaves[0].position.x).toBeCloseTo(shut.x);
    expect(open.gateLeaves[0].position.z).toBeCloseTo(shut.z);
  });

  test('vault doors are closed and full height', () => {
    w.vaults.forEach((v, i) => {
      const b = boxOf(m.vaultDoors[i]);
      expect(insideXZ(b, edgeBox(v.door))).toBe(true);
      expect(b.min.y).toBeCloseTo(0);
      expect(b.max.y).toBeCloseTo(CONFIG.WALL_H);
    });
  });

  test('the core door is closed and full height on its edge, under a ring glyph on its outer face', () => {
    const s = w.base.sealed;
    const b = boxOf(m.coreDoor);
    expect(insideXZ(b, edgeBox(s.door))).toBe(true);
    expect(b.min.y).toBeCloseTo(0);
    expect(b.max.y).toBeCloseTo(CONFIG.WALL_H);
    expect((m.coreDoor.material as THREE.MeshStandardMaterial).color.getHex()).toBe(
      (m.vaultDoors[0].material as THREE.MeshStandardMaterial).color.getHex(),
    );
    const at = m.coreGlyph.group.getWorldPosition(new THREE.Vector3());
    const door = edgeCenter(s.door), outside = cellCenter(s.outside);
    const out = { x: outside.x - door.x, z: outside.z - door.z };
    const beyond = ((at.x - door.x) * out.x + (at.z - door.z) * out.z) / Math.hypot(out.x, out.z);
    expect(beyond).toBeGreaterThan(CONFIG.WALL_T / 2); // on the maze side of the wall line
    expect(beyond).toBeLessThan(CONFIG.WALL_T);
    expect(at.y).toBe(CONFIG.PLAQUES.markY);
    expect(m.coreGlyph.marks.length).toBeGreaterThan(0);
  });

  test('one floor plane over the grid, grass over the Yard', () => {
    const floor = boxOf(m.group.getObjectByName('floor')!);
    expect(floor.max.x - floor.min.x).toBeCloseTo(CONFIG.GRID * CONFIG.CELL);
    const yard = (CONFIG.YARD_MAX - CONFIG.YARD_MIN + 1) * CONFIG.CELL;
    const grass = boxOf(m.group.getObjectByName('yardGrass')!);
    expect(grass.max.x - grass.min.x).toBeCloseTo(yard);
    expect(grass.max.z - grass.min.z).toBeCloseTo(yard);
  });

  test('collinear neighbours differ in thickness, so their overlapping faces never z-fight', () => {
    const thickness = new Map<number, number>();
    const geo = m.fixed[0].geometry;
    geo.computeBoundingBox();
    fixedEdges.forEach((e) => {
      const mat = new THREE.Matrix4();
      const { mesh, index } = fixedOn(e);
      mesh.getMatrixAt(index, mat);
      const b = geo.boundingBox!.clone().applyMatrix4(mat);
      thickness.set(e, Math.min(b.max.x - b.min.x, b.max.z - b.min.z));
    });
    let pairs = 0;
    for (const e of fixedEdges) {
      const [x, y] = cellXY(edgeCells(e)[0]);
      // The next edge on the same line: one row south for a vertical edge, one column east for a horizontal one.
      const next = edgeIsVertical(e)
        ? y + 1 < CONFIG.GRID ? edgeBetween(cellIdx(x, y + 1), cellIdx(x + 1, y + 1)) : -1
        : x + 1 < CONFIG.GRID ? edgeBetween(cellIdx(x + 1, y), cellIdx(x + 1, y + 1)) : -1;
      if (!thickness.has(next)) continue;
      expect(Math.abs(thickness.get(e)! - thickness.get(next)!)).toBeGreaterThan(0.004);
      pairs++;
    }
    expect(pairs).toBeGreaterThan(100);
  });
});

test('a shift wall\'s pose moves its instance', () => {
  const pw = createWorld(7);
  planThrough(pw, 1);
  const pm = buildMazeMeshes(pw, makeTextures());
  const k = pw.shiftedSectors.findIndex((s) => s.length > 0); // the first wave that moved a wall
  const sw = pw.shiftWalls.find((s) => pw.states[k][s.id] !== pw.states[k - 1][s.id])!;
  const night = Math.floor((k - 1) / 3) + 1, t0 = CONFIG.WAVE_TIMES[(k - 1) % 3];
  const tp: TimePoint = { day: night, phase: 'night', t: t0 + CONFIG.SHIFT_DURATION / 2 };
  applyPoses(pm, pw, { ...tp, t: tp.t - 0.1 }, SHUT_POSE);
  applyPoses(pm, pw, tp, SHUT_POSE);
  const pose = shiftPoseAt(pw, tp)[sw.id];
  expect(pose).toBeGreaterThan(0);
  expect(pose).toBeLessThan(1);
  const want = shiftWallCenter(sw, pose);
  const { chunk, index } = pm.shift.at[sw.id];
  const mat = new THREE.Matrix4();
  pm.shift.meshes[chunk].getMatrixAt(index, mat);
  const p = new THREE.Vector3().setFromMatrixPosition(mat);
  expect(p.x).toBeCloseTo(want.x, 4);
  expect(p.z).toBeCloseTo(want.z, 4);
  expect(p.y).toBe(0);
  expect(pm.moving.some((q) => Math.abs(q.x - want.x) < 1e-9 && Math.abs(q.z - want.z) < 1e-9)).toBe(true);
  // Every moving entry is a position the instance of a sliding wall stands at, or a lock on its way up or down.
  const sliding = pw.shiftWalls.filter((s) => {
    const u = shiftPoseAt(pw, tp)[s.id];
    return u > 0 && u < 1;
  });
  const locksMoving = locksAt(pw, tp).filter((lk) => lk.pose < 1);
  expect(pm.moving).toHaveLength(sliding.length + locksMoving.length);
});

describe('lock slabs', () => {
  /**
   * Seed 7 planned through a night n that locks two or more passages, the first of them new that night, with night
   * n + 1 set by hand to lock again only the second: on night n the first rises, on night n + 1 it sinks and the
   * second holds.
   */
  const lw = createWorld(7);
  const { n, sinks, holds } = (() => {
    for (let n = 2; n <= 20; n++) {
      planThrough(lw, n + 1);
      const [sinks, holds] = lw.locks[n];
      if (holds === undefined || lw.locks[n - 1].includes(sinks)) continue;
      lw.locks[n + 1] = [holds];
      return { n, sinks, holds };
    }
    throw new Error('no night from 2 to 20 locks two passages with the first new');
  })();
  const lm = buildMazeMeshes(lw, makeTextures());
  const D = CONFIG.SHIFT_DURATION;
  const pieceOf = (edge: number) => lm.pieces.locks.get(edge)!;
  const lockPieces = () => lm.moving.filter((p) => [...lm.pieces.locks.values()].includes(p));
  /** The poses at `tp`, after a frame a tenth of a second before it, as the game steps them. */
  const frame = (tp: TimePoint) => {
    applyPoses(lm, lw, { ...tp, t: tp.t - 0.1 }, SHUT_POSE);
    applyPoses(lm, lw, tp, SHUT_POSE);
  };

  test('built with the maze, one piece per border passage, each with an id of its own, in neutral stone', () => {
    expect(lm.locks.mesh.parent).toBe(lm.group);
    expect(lm.pieces.locks.size).toBe(lw.passages.length);
    for (const p of lw.passages) expect(pieceOf(p.edge)).toMatchObject({ x: edgeCenter(p.edge).x, z: edgeCenter(p.edge).z });
    const { shift, gateLeaves, vaultDoors, coreDoor, locks } = lm.pieces;
    const all = [...shift, ...gateLeaves, ...vaultDoors, coreDoor, ...locks.values()];
    expect(new Set(all.map((p) => p.id)).size).toBe(all.length);
    // The tint of no zone: one stone colour (today's grey at today's mean, F-7), not set per instance.
    const color = (lm.locks.mesh.material as THREE.MeshStandardMaterial).color;
    for (const s of SECTORS) expect(tintOf(s.wallColor)).not.toEqual([color.r, color.g, color.b]);
    expectToday(color, LOCK_COLOR, 'locks');
    expect(lm.locks.mesh.instanceColor).toBeNull();
  });

  test('a slab is the lock\'s own shape made to wear the stone: no vertex moved, no cap and no plinth (SR-6)', () => {
    const geo = lm.locks.mesh.geometry, own = lockGeometry();
    expect([...geo.getAttribute('position').array]).toEqual([...own.getAttribute('position').array]);
    expect(new Set(geo.getAttribute('aPart').array)).toEqual(new Set([0]));
    expect(geo.getAttribute('aPart').count).toBe(own.getAttribute('position').count);
  });

  test('applyPoses stands a slab on each lock, its top pose × WALL_H up', () => {
    const geo = lm.locks.mesh.geometry;
    geo.computeBoundingBox();
    for (const tp of [{ day: n, phase: 'night', t: D / 2 }, { day: n + 1, phase: 'night', t: D / 3 }, { day: n + 1, phase: 'day', t: 300 }] as TimePoint[]) {
      frame(tp);
      const locks = locksAt(lw, tp);
      expect(locks.length).toBeGreaterThan(0);
      const tops = new Map<string, number>();
      for (let i = 0; i < lm.locks.mesh.count; i++) {
        const mat = new THREE.Matrix4();
        lm.locks.mesh.getMatrixAt(i, mat);
        if (new THREE.Vector3().setFromMatrixScale(mat).length() === 0) continue;
        const b = geo.boundingBox!.clone().applyMatrix4(mat);
        tops.set(spot((b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2), b.max.y);
      }
      expect(tops.size).toBe(locks.length);
      for (const { edge, pose } of locks) {
        const c = edgeCenter(edge);
        expect(tops.get(spot(c.x, c.z))).toBeCloseTo(pose * CONFIG.WALL_H, 6);
        expect(pieceOf(edge).y).toBeCloseTo((pose - 1) * CONFIG.WALL_H, 9);
      }
    }
  });

  test('a rising or sinking lock is in m.moving; a lock at rest is not', () => {
    // Night n: the first rises, with the rest of tonight's new locks, while last night's that it lets go sink.
    const { rising, sinking } = lockChanges(lw, n);
    expect(rising).toContain(sinks);
    frame({ day: n, phase: 'night', t: D / 2 });
    expect(new Set(lockPieces())).toEqual(new Set([...rising, ...sinking].map(pieceOf)));
    // Night n + 1: the first sinks, the second holds.
    frame({ day: n + 1, phase: 'night', t: D / 2 });
    expect(lm.moving).toContain(pieceOf(sinks));
    expect(lm.moving).not.toContain(pieceOf(holds));
    expect(new Set(lockPieces())).toEqual(new Set(lockChanges(lw, n + 1).sinking.map(pieceOf)));
    // At rest: risen or sunk, by night and by day; and with time standing still mid-rise.
    for (const tp of [{ day: n + 1, phase: 'night', t: D + 1 }, { day: n + 2, phase: 'day', t: 300 }] as TimePoint[]) {
      frame(tp);
      expect(lockPieces()).toEqual([]);
    }
    applyPoses(lm, lw, { day: n, phase: 'night', t: D / 2 }, SHUT_POSE);
    applyPoses(lm, lw, { day: n, phase: 'night', t: D / 2 }, SHUT_POSE);
    expect(lockPieces()).toEqual([]);
  });

  test('a still frame uploads no slab matrix and draws exactly the locks standing', () => {
    const tp: TimePoint = { day: n, phase: 'night', t: D / 2 };
    frame(tp);
    expect(lm.locks.mesh.count).toBe(locksAt(lw, tp).length);
    const version = lm.locks.mesh.instanceMatrix.version;
    applyPoses(lm, lw, tp, SHUT_POSE);
    applyPoses(lm, lw, tp, SHUT_POSE);
    expect(lm.locks.mesh.instanceMatrix.version).toBe(version);
    // Time moving on does mark it, and the count follows the locks.
    const later: TimePoint = { day: n + 1, phase: 'day', t: 300 };
    applyPoses(lm, lw, later, SHUT_POSE);
    expect(lm.locks.mesh.count).toBe(locksAt(lw, later).length);
  });
});

describe('I1: the plaques hang at a lintel, where the player can see them', () => {
  const eye = CONFIG.PLAYER.eye;
  const halfFov = THREE.MathUtils.degToRad(VIEW_FOV / 2);
  /** Radians above level from the eye at `from` (a floor point) to `to`. */
  const elevation = (from: { x: number; z: number }, to: THREE.Vector3) => Math.atan2(to.y - eye, Math.hypot(to.x - from.x, to.z - from.z));
  /** The floor point `cells` cells out from the door's centre, along the line from `inside` through the door. */
  const outFrom = (door: { x: number; z: number }, inside: { x: number; z: number }, cells: number) => {
    const ux = Math.sign(door.x - inside.x), uz = Math.sign(door.z - inside.z);
    return { x: door.x + ux * cells * CONFIG.CELL, z: door.z + uz * cells * CONFIG.CELL };
  };
  const doorways = () => [
    ...w.vaults.map((v, i) => ({ name: `vault ${i}`, glyph: m.vaultGlyphs[i], door: v.door, inside: v.cell })),
    { name: 'core door', glyph: m.coreGlyph, door: w.base.sealed.door, inside: w.base.sealed.inside },
  ];

  test('every plaque is clear above head height and well below the wall top', () => {
    for (const d of doorways()) {
      for (const face of [d.glyph.group, d.glyph.inner]) {
        const b = boxOf(face);
        expect(b.min.y, d.name).toBeGreaterThan(eye + 1);
        expect(b.max.y, d.name).toBeLessThan(CONFIG.WALL_H / 2);
      }
    }
  });

  test('the outer mark is in view looking level from a cell out, and long before the night fog hides it', () => {
    for (const d of doorways()) {
      const door = edgeCenter(d.door), inside = cellCenter(d.inside);
      const mark = d.glyph.group.getWorldPosition(new THREE.Vector3());
      // The middle of the next cell out beyond the doorway's own: a cell and a half from the door line.
      expect(elevation(outFrom(door, inside, 1.5), mark), d.name).toBeLessThan(halfFov);
      // Looking level it comes into view this far out, well inside the night fog.
      expect((mark.y - eye) / Math.tan(halfFov), d.name).toBeLessThan(CONFIG.FOG_NIGHT / 2);
      // In the doorway's own cell, a look up (inside the pitch limit) finds it.
      expect(elevation(outFrom(door, inside, 0.5), mark), d.name).toBeLessThan(MAX_PITCH);
    }
  });

  test('the inner mark can be looked at from the middle of the vault (or the block\'s door cell)', () => {
    for (const d of doorways()) {
      const mark = d.glyph.inner.getWorldPosition(new THREE.Vector3());
      expect(elevation(cellCenter(d.inside), mark), d.name).toBeLessThan(MAX_PITCH - THREE.MathUtils.degToRad(10));
    }
  });
});

describe('R17: vault glyphs', () => {
  test('the relief fits the old lintel on both faces and keeps its single shadow caster', () => {
    const stone = (m.coreGlyph.group.children[0] as THREE.Mesh).geometry;
    stone.computeBoundingBox();
    const b = stone.boundingBox!;
    expect(b.min.y).toBeCloseTo(0, 6);
    expect(b.max.y).toBeCloseTo(1.4, 6);
    expect(b.max.x - b.min.x).toBeCloseTo(CONFIG.CELL + CONFIG.WALL_T - 0.02, 6);
    expect(b.min.z).toBeCloseTo(-0.06, 6);
    expect(b.max.z).toBeCloseTo(0.06, 6);
    const plate = new THREE.Mesh(stone, (m.coreGlyph.group.children[0] as THREE.Mesh).material);
    const depth = (x: number, y: number) => new THREE.Raycaster(new THREE.Vector3(x, y, 1), new THREE.Vector3(0, 0, -1))
      .intersectObject(plate)[0].distance;
    const recess = depth(0, 0.7);
    expect(depth(0.54, 0.7)).toBeLessThan(recess - 0.025); // circular seat
    expect(depth(b.max.x - 0.24, 0.24)).toBeLessThan(recess - 0.025); // fastener
    for (const g of [m.coreGlyph, ...m.vaultGlyphs]) {
      for (const face of [g.group, g.inner]) {
        expect((face.children[0] as THREE.Mesh).geometry).toBe(stone);
        const cost = drawCost(face);
        expect(cost).toMatchObject({ draws: 2, casting: 1 });
        expect(cost.triangles).toBeLessThanOrEqual(750);
        // From the centre of the adjacent cell even the low edge of the ring clears its raised seat.
        const eye = face.localToWorld(new THREE.Vector3(0, CONFIG.PLAYER.eye - CONFIG.PLAQUES.markY, FACE - 0.126));
        const direction = face.localToWorld(new THREE.Vector3(0, -0.43, 0)).sub(eye).normalize();
        expect(new THREE.Raycaster(eye, direction).intersectObject(face)[0].object).toBe(face.children[1]);
      }
    }
  });

  test('the amber glass keeps an open ring on the core and a downward triangle only on the vaults', () => {
    const ramp = m.coreGlyph.material.emissiveMap;
    expect(ramp).toBeInstanceOf(THREE.DataTexture);
    for (const g of [m.coreGlyph, ...m.vaultGlyphs]) {
      expect(g.material.map).toBe(ramp);
      expect(g.material.emissiveMap).toBe(ramp);
      const geo = g.marks[0].geometry;
      expect(g.marks[1].geometry).toBe(geo);
      const p = geo.getAttribute('position'), uv = geo.getAttribute('uv'), n = geo.getAttribute('normal');
      const rim: number[] = [], triangle: number[] = [], light: number[] = [];
      let facing = true;
      for (let i = 0; i < p.count; i++) {
        const radius = Math.hypot(p.getX(i), p.getY(i));
        if (radius < 0.3) triangle.push(p.getY(i));
        else rim.push(radius);
        facing = facing && n.getZ(i) > 0 && p.getZ(i) <= 0;
        light.push(uv.getX(i));
      }
      expect(facing).toBe(true);
      expect(Math.min(...rim)).toBeCloseTo(0.34, 6);
      expect(Math.max(...rim)).toBeCloseTo(0.46, 6);
      expect(Math.min(...light)).toBeCloseTo(0.25); // the dark return
      expect(Math.max(...light)).toBeCloseTo(0.75); // full glow on the front
      if (g === m.coreGlyph) expect(triangle).toHaveLength(0);
      else {
        expect(Math.min(...triangle)).toBeCloseTo(-0.24, 6);
        expect(Math.max(...triangle)).toBeCloseTo(0.12, 6);
      }
    }
  });

  test('one glyph per vault, over the door on its outer face, with its own shared material', () => {
    expect(m.vaultGlyphs).toHaveLength(w.vaults.length);
    w.vaults.forEach((v, i) => {
      const g = m.vaultGlyphs[i];
      const at = g.group.getWorldPosition(new THREE.Vector3());
      const door = edgeCenter(v.door), inside = cellCenter(v.cell);
      expect(at.y).toBe(CONFIG.PLAQUES.markY);
      // Outside the wall line, on the far side from the vault, centred on the doorway.
      const out = { x: door.x - inside.x, z: door.z - inside.z };
      const beyond = ((at.x - door.x) * out.x + (at.z - door.z) * out.z) / Math.hypot(out.x, out.z);
      expect(beyond).toBeGreaterThan(CONFIG.WALL_T / 2);
      expect(beyond).toBeLessThan(CONFIG.WALL_T);
      expect(Math.hypot(at.x - door.x, at.z - door.z) - beyond).toBeCloseTo(0, 6);
      // R18: mirrored on the inner face, facing into the vault, for the player inside.
      const inner = g.inner.getWorldPosition(new THREE.Vector3());
      const within = ((inner.x - door.x) * out.x + (inner.z - door.z) * out.z) / Math.hypot(out.x, out.z);
      expect(within).toBeLessThan(-CONFIG.WALL_T / 2);
      expect(within).toBeGreaterThan(-CONFIG.WALL_T);
      expect(inner.y).toBeCloseTo(at.y);
      const facing = new THREE.Vector3(0, 0, 1).applyQuaternion(g.inner.getWorldQuaternion(new THREE.Quaternion()));
      expect(facing.x * (inside.x - door.x) + facing.z * (inside.z - door.z)).toBeGreaterThan(0);
      expect(g.marks).toHaveLength(2);
      g.marks.forEach((mesh) => expect(mesh.material).toBe(g.material));
      expect(g.material.emissive.getHex()).not.toBe(0);
    });
    expect(m.vaultGlyphs[0].material).not.toBe(m.vaultGlyphs[1].material);
  });

  test('the glyph pulses at about 2 Hz while vaultWarningAt, and holds a steady glow otherwise', () => {
    const v = w.vaults[0];
    const night = v.period; // its first night open
    const glowAt = (t: number, s: number) => {
      applyVaultGlyphs(m, w, { day: night, phase: 'night', t }, s);
      return m.vaultGlyphs[0].material.emissiveIntensity;
    };
    for (const t of [100, 119.9, 120, 128, 137.9, 138, 145]) {
      const tp = { day: night, phase: 'night', t } as const;
      const glows = [0, 0.125, 0.25, 0.375].map((s) => glowAt(t, s));
      expect(m.vaultGlyphs[0].pulsing).toBe(vaultWarningAt(v, tp));
      if (vaultWarningAt(v, tp)) expect(Math.max(...glows) - Math.min(...glows)).toBeGreaterThan(1);
      else expect(new Set(glows).size).toBe(1);
    }
    // Period 0.5 s: the same phase half a second on.
    expect(vaultGlyphGlow(true, 0.1)).toBeCloseTo(vaultGlyphGlow(true, 0.6));
    expect(vaultGlyphGlow(true, 0.1)).not.toBeCloseTo(vaultGlyphGlow(true, 0.35));
    expect(glowAt(10, 0)).toBe(vaultGlyphGlow(false, 0)); // by day too
  });
});

describe("the exit's doorway through the outer wall (Task 18)", () => {
  const { cell, side } = w.exit;
  const c = cellCenter(cell);
  const [ux, uz] = side === 'N' ? [0, -1] : side === 'S' ? [0, 1] : side === 'E' ? [1, 0] : [-1, 0];
  /** What a look out of the exit cell at the door, `across` m to its right and `up` m high, meets within a cell's length. */
  const hits = (mm: ReturnType<typeof buildMazeMeshes>, across: number, up: number) => {
    mm.group.updateMatrixWorld(true);
    const from = new THREE.Vector3(c.x - uz * across, up, c.z + ux * across);
    const ray = new THREE.Raycaster(from, new THREE.Vector3(ux, 0, uz), 0, CONFIG.CELL);
    const shown = [...mm.boundary, ...(mm.exitDoorway.visible ? [mm.exitDoorway] : [])];
    return ray.intersectObjects(shown, true).length > 0;
  };

  test('the wall behind the exit door opens on a door-sized hole for the world beyond it, and shuts again', () => {
    const mm = buildMazeMeshes(w, makeTextures());
    const mid = EXIT_DOOR.h / 2, beside = EXIT_DOOR.w / 2 + 0.3, above = EXIT_DOOR.h + 1;
    // Shut, as every run has it: the outer wall stands whole behind the door.
    expect(mm.exitDoorway.visible).toBe(false);
    expect([hits(mm, 0, mid), hits(mm, beside, mid), hits(mm, -beside, mid), hits(mm, 0, above)]).toEqual([true, true, true, true]);
    // Open: through the doorway nothing stands; beside it and above it the wall still does.
    openExitWall(mm, true);
    expect(mm.exitDoorway.visible).toBe(true);
    expect(hits(mm, 0, mid)).toBe(false);
    expect(hits(mm, EXIT_DOOR.w / 2 - 0.1, 1)).toBe(false);
    expect([hits(mm, beside, mid), hits(mm, -beside, mid), hits(mm, 0, above)]).toEqual([true, true, true]);
    // Shut again: whole.
    openExitWall(mm, false);
    expect(mm.exitDoorway.visible).toBe(false);
    expect(hits(mm, 0, mid)).toBe(true);
  });

  test('the doorway is dressed as the wall it stands in for: its cap whole over the door, its plinth on the jambs only (F-32)', () => {
    const g = m.exitDoorway.geometry, cap = partBox(g, 1), plinth = partBox(g, 2), whole = partBox(m.boundary[0].geometry, 1);
    expect(cap.max.y).toBeCloseTo(CONFIG.WALL_H, 5);
    expect(cap.min.y).toBeCloseTo(CONFIG.WALL_H - CAP_H, 5);
    expect(cap.max.x - cap.min.x).toBeCloseTo(whole.max.x - whole.min.x, 5);
    expect(cap.max.z).toBeCloseTo(whole.max.z, 5);
    expect(plinth.max.y).toBeCloseTo(PLINTH_H, 5);
    expect(plinth.max.z).toBeCloseTo(CONFIG.WALL_T / 2 + PLINTH_OUT, 5);
    const pos = g.getAttribute('position'), part = g.getAttribute('aPart');
    let feet = 0;
    for (let i = 0; i < pos.count; i++) {
      if (part.getX(i) !== 2) continue;
      feet++;
      expect(Math.abs(pos.getX(i)), `plinth vertex ${i}`).toBeGreaterThanOrEqual(EXIT_DOOR.w / 2 - 1e-6);
    }
    expect(feet).toBeGreaterThan(0);
    // Its jambs sink a metre under the floor, as the wall's own stone does; nothing stands in the opening below the lintel.
    expect(partBox(g, 0).min.y).toBe(-1);
    for (let i = 0; i < pos.count; i++) if (Math.abs(pos.getX(i)) < EXIT_DOOR.w / 2 - 1e-6) expect(pos.getY(i), `vertex ${i}`).toBeGreaterThanOrEqual(EXIT_DOOR.h - 1e-6);
    // In the tint of the wall it stands in for: its cell's zone.
    expectTint((m.exitDoorway.material as THREE.MeshStandardMaterial).color, SECTORS[sectorOfCell(w.exit.cell)].wallColor, 'exitDoorway');
  });

  test('the doorway wears the static walls\' stone in every value but its colour, which is its wall\'s tint to the last bit', () => {
    // Pinned across the tidy that gives it a static wall's material in place of a piece's (Task 14 review M-5): not a pixel moves.
    const door = m.exitDoorway.material as THREE.MeshStandardMaterial, wall = m.fixed[0].material as THREE.MeshStandardMaterial;
    expect(door).not.toBe(wall); expect(door.type).toBe('MeshStandardMaterial');
    const skip = new Set(['uuid', 'id', 'version', 'color', '_listeners', 'onBeforeCompile', 'customProgramCacheKey']);
    for (const k of new Set([...Object.keys(door), ...Object.keys(wall)])) {
      if (skip.has(k)) continue;
      const a = (door as unknown as Record<string, unknown>)[k], b = (wall as unknown as Record<string, unknown>)[k];
      if (a instanceof THREE.Texture || b instanceof THREE.Texture) expect(a, k).toBe(b);
      else expect(a, k).toEqual(b);
    }
    expect(door.customProgramCacheKey()).toBe(wall.customProgramCacheKey());
    expect([door.metalness, door.roughness, door.map]).toEqual([0, 1, wall.map]);
    // The patch writes the same shader and hands it the same uniforms.
    const shader = () => ({ uniforms: {} as Record<string, unknown>, defines: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader });
    const a = shader(), b = shader();
    door.onBeforeCompile(a as never, null as never); wall.onBeforeCompile(b as never, null as never);
    expect(a.vertexShader).toBe(b.vertexShader); expect(a.fragmentShader).toBe(b.fragmentShader);
    expect(Object.keys(a.uniforms)).toEqual(Object.keys(b.uniforms));
    for (const k of Object.keys(a.uniforms)) expect((a.uniforms[k] as THREE.IUniform).value, k).toBe((b.uniforms[k] as THREE.IUniform).value); // a holder may be the patch's own (tDetail); what it holds is the same
    // Its colour: the tint of its cell's zone's wall, exactly.
    expect([door.color.r, door.color.g, door.color.b]).toEqual(stoneTint(SECTORS[sectorOfCell(w.exit.cell)].wallColor, [0, 0, 0]));
  });

  test('the doorway is built on a static wall\'s own material, not a piece\'s with its gain written over (Task 14 review M-5)', () => {
    const src = readFileSync('src/render/maze.ts', 'utf8'), at = src.indexOf('function buildExitDoorway(');
    const body = src.slice(at, src.indexOf('\n}\n', at));
    expect(at).toBeGreaterThan(0);
    expect(body).not.toMatch(/\.piece\(|\.tint\(/);
    expect(body).toMatch(/look\.materials\.staticWall\(wallColor\(sectorOfCell\(world\.exit\.cell\)\)\)/);
  });
});

describe('maze.ts keeps no copy of a constant another module owns (Task 14 review M-2, M-3)', () => {
  const src = readFileSync('src/render/maze.ts', 'utf8');
  test('a curtain slides by the width farIvy draws it: farIvy\'s IVY_W, imported, none of its own', () => {
    expect(src).not.toMatch(/\bconst IVY_W\b/);
    expect(src).toMatch(/import \{[^}]*\bIVY_W\b[^}]*\} from '\.\/maze\/farIvy';/);
    expect(FAR_IVY_W).toBe(IVY_W); // today's 2.6 m at scale 1
  });
  test('the Yard\'s moss is stone.ts\'s alone: maze.ts declares none', () => {
    expect(src).not.toMatch(/\bYARD_MOSS\b/);
  });
});

/** Today's ivy faces for a world, as 9c503cd's buildIvy drew them: the same seeded draws in the same order. */
function todaysIvy(world: World): (IvyFace & { readonly s: number })[] {
  const reserved = new Set([...world.pages, ...world.hideSpots, world.exit].map((f) => `${f.cell}${f.side}`));
  const faces: { cell: number; side: Dir }[] = [];
  for (let e = 0; e < world.fixed.length; e++) {
    if (world.fixed[e] !== 1) continue;
    const [a, b] = edgeCells(e), v = edgeIsVertical(e);
    faces.push({ cell: a, side: v ? 'E' : 'S' }, { cell: b, side: v ? 'W' : 'N' });
  }
  for (let c = 0; c < CELL_COUNT; c++) for (const d of DIRS) if (edgeOfSide(c, d) < 0) faces.push({ cell: c, side: d });
  const rng = rngFor(world.seed, 'ivy'), reach = (CONFIG.CELL - CONFIG.WALL_T) / 2;
  const chosen = faces.filter((f) => !reserved.has(`${f.cell}${f.side}`) && rng.next() < 0.3);
  return chosen.map((f) => {
    const s = 0.7 + rng.next() * 0.6, hanging = rng.next() < 0.7, slide = (rng.next() * 2 - 1) * Math.max(0, reach - (IVY_W * s) / 2);
    return { ...f, s, scale: s, hanging, slide };
  });
}

/** The faces `ivyFacesOf` is given, as buildMazeMeshes builds them. */
const fixedEdgesOf = (world: World): number[] => {
  const out: number[] = [];
  for (let e = 0; e < world.fixed.length; e++) if (world.fixed[e] === 1) out.push(e);
  return out;
};
const boundarySidesOf = (): { cell: number; side: Dir }[] => {
  const out: { cell: number; side: Dir }[] = [];
  for (let c = 0; c < CELL_COUNT; c++) for (const d of DIRS) if (edgeOfSide(c, d) < 0) out.push({ cell: c, side: d });
  return out;
};
/** Every face a curtain could stand on: each side of a wall that never moves, and the boundary's. */
function candidateFaces(world: World): { cell: number; side: Dir }[] {
  const faces: { cell: number; side: Dir }[] = [];
  for (const e of fixedEdgesOf(world)) {
    const [a, b] = edgeCells(e), v = edgeIsVertical(e);
    faces.push({ cell: a, side: v ? 'E' : 'S' }, { cell: b, side: v ? 'W' : 'N' });
  }
  return faces.concat(boundarySidesOf());
}

describe('the far ivy (M10)', () => {
  // Beta 15c (spec §3): drawn on the finished stone only; the draws are today's, so every stone face keeps its ivy.
  const today = todaysIvy(w), stone = today.filter((f) => faceLook(w, f.cell, f.side) === 'stone');
  // Main's base detail part 7: the faces looking into the base wear more, then the beta's stone filter (ivyFacesOf).
  const faces = ivyFacesOf(w, fixedEdgesOf(w), boundarySidesOf());
  const key = (f: { cell: number; side: Dir }): string => `${f.cell}${f.side}`;
  const bare = mazeLayout(w, []);
  const bareFace = (f: { cell: number; side: Dir }): boolean => { const [x, y] = cellXY(f.cell); return bareOn(bare, x, y, f.side); };
  const yardFaces = candidateFaces(w).filter((f) => isYard(f.cell));
  const reserved = new Set([...w.pages, ...w.hideSpots, w.exit].map(key));

  test('today\'s draws, as recorded from 9c503cd\'s buildIvy for this world', () => {
    // Recorded against that build's instances (each face's slide, width and hang matched to 1e-4) before the swap.
    const text = today.map((f) => `${f.cell}${f.side}${f.hanging ? 1 : 0}${f.s.toFixed(9)}${f.slide.toFixed(9)};`).join('');
    expect(today).toHaveLength(11143);
    // Re-recorded when page 4 moved into the first vault (beta spec §3): a wall holding a page stays bare, so the faces the
    // ivy may take moved with it; the count stays.
    expect(fnv(new TextEncoder().encode(text))).toBe(862463125);
  });

  test('ivy hangs where it hung: the same faces, slides and widths, as far as its face drops or climbs, as curtains', () => {
    const want = new Map(faces.map((f) => [`${f.cell}${f.side}`, f]));
    const mat = new THREE.Matrix4(), e = mat.elements, seen = new Set<string>();
    for (const mesh of m.ivy) {
      expect((mesh.material as THREE.Material).customProgramCacheKey(), mesh.name).toContain('curtain');
      expect(mesh.instanceColor, mesh.name).toBeNull(); // the curtain's own green and the zone's moss in the stone: no tint of today's
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, mat);
        const x = e[12], y = e[13], z = e[14], cell = cellIdx(gridIndex(x), gridIndex(z)), c = cellCenter(cell);
        const alongX = Math.abs(e[0]) > Math.abs(e[2]), across = alongX ? z - c.z : x - c.x;
        const side: Dir = alongX ? (across < 0 ? 'N' : 'S') : (across < 0 ? 'W' : 'E');
        const f = want.get(`${cell}${side}`)!, key = `${cell}${side}`;
        expect(f, key).toBeDefined();
        seen.add(key);
        expect(Math.hypot(e[0], e[1], e[2]), key).toBeCloseTo(IVY_W * f.scale, 4);          // the width (F-21): IVY_W · s
        expect(alongX ? x - c.x : z - c.z, key).toBeCloseTo(f.slide, 4);                 // the slide along the face
        expect(e[5] > 0, key).toBe(f.hanging);                                           // a climbing curtain is turned over
        expect(Math.hypot(e[4], e[5], e[6]), key).toBeCloseTo(ivyReach(cell * 4 + DIRS.indexOf(side), f.hanging, w.seed, f.yard === true), 4);
        expect(y, key).toBeCloseTo(f.hanging ? CONFIG.WALL_H - CAP_H : 0, 5);            // from under the coping, or from the foot
        expect(Math.abs(across), key).toBeLessThan(FACE);                               // in front of the face it clothes
        expect(Math.abs(across), key).toBeGreaterThan(FACE - 0.15);
      }
    }
    expect(seen.size).toBe(faces.length);
  });

  test("beta 15c: no ivy on the missing ring's flat colours or the white model (spec §3: untextured), and every stone face keeps what it drew", () => {
    expect(stone.length).toBe(1923);
    expect(stone.length).toBeLessThan(today.length);
    for (const f of today) {
      const e = edgeOfSide(f.cell, f.side), look = faceLook(w, f.cell, f.side);
      const outer = e < 0 || Math.max(...edgeCells(e).map(ringDist)) >= MISSING_RING;
      expect(look === 'stone', `${f.cell}${f.side}`).toBe(!outer); // stone is the inner rings', and only theirs
    }
    // Every curtain drawn is on stone, the Yard's added ones too (main's part 7).
    for (const f of faces) expect(faceLook(w, f.cell, f.side), key(f)).toBe('stone');
    expect(m.ivy.reduce((n, mesh) => n + mesh.count, 0)).toBe(faces.length);
  });

  test("every stone face outside the Yard wears today's ivy, draw for draw (M10, beta 15c)", () => {
    const got = new Map(faces.map((f) => [key(f), f]));
    const noted = new Set(w.notes.map((n) => `${n.cell}${n.side}`)); // S22: a note's wall is bare, and no other face's draw moved for it
    const outside = stone.filter((f) => !isYard(f.cell) && !noted.has(key(f))); // the beta's stone faces (15c)
    expect(faces.filter((f) => noted.has(key(f)))).toEqual([]);
    for (const t of outside) {
      const f = got.get(key(t))!;
      expect(f, key(t)).toBeDefined();
      expect(f.hanging).toBe(t.hanging); expect(f.slide).toBe(t.slide); expect(f.scale).toBe(t.s);
      expect(f.yard, key(t)).toBeUndefined();
    }
    expect(faces.filter((f) => !isYard(f.cell))).toHaveLength(outside.length);
  });

  test("the faces looking into the base wear more ivy, fuller and longer, by the seed's hash and not the stream", () => {
    expect(yardFaces).toHaveLength(136);
    const clothed = faces.filter((f) => isYard(f.cell));
    expect(clothed.length / yardFaces.length).toBeGreaterThan(0.45);
    expect(clothed.length / yardFaces.length).toBeLessThan(0.7);
    expect(YARD_IVY).toEqual({ share: 0.55, scale: [1.1, 1.3] });
    for (const f of clothed) {
      expect(f.yard, key(f)).toBe(true);
      expect(f.scale).toBeGreaterThanOrEqual(1.1); expect(f.scale).toBeLessThanOrEqual(1.3);
      expect(Math.abs(f.slide) + (IVY_W * f.scale) / 2, key(f)).toBeLessThanOrEqual(IVY_REACH + 1e-9);
      expect(reserved.has(key(f)), key(f)).toBe(false); // no page, hide spot or exit face is clothed
    }
    // Today's Yard faces are all still clothed, hanging as they did.
    const got = new Map(faces.map((f) => [key(f), f]));
    for (const t of today.filter((f) => isYard(f.cell))) expect(got.get(key(t))!.hanging, key(t)).toBe(t.hanging);
    // A face the layout keeps bare (a landmark's, a lock's, a door's) gets no ADDED ivy: only today's stream picks may sit on one.
    const todays = new Set(today.map(key));
    for (const f of clothed) if (!todays.has(key(f))) expect(bareFace(f), `added ${key(f)}`).toBe(false);
    expect(clothed.length).toBeGreaterThan(today.filter((f) => isYard(f.cell)).length); // more, not the same
    expect(ivyFacesOf(w, fixedEdgesOf(w), boundarySidesOf())).toEqual(faces);
  });

  test('no new draw: every Yard curtain is in a chunk that held one already', () => {
    const chunks = new Set(faces.map((f) => chunkOfCell(f.cell))), before = new Set(stone.map((f) => chunkOfCell(f.cell)));
    expect(chunks).toEqual(before);
    expect(m.ivy.length).toBe(before.size);
  });

  test('the layout map holds the same ivy, a byte a side, so the near leaves hang on the curtains', () => {
    const n = CONFIG.GRID, map = layoutMap(m), want = mazeLayout(w, faces).ivy, got = (map.image.data as Uint8Array).subarray(n * n * 4);
    expect(got.length).toBe(want.length);
    let differ = 0;
    for (let i = 0; i < want.length; i++) if (got[i] !== want[i]) differ++;
    expect(differ).toBe(0);
    expect(want.some((v) => v !== 0)).toBe(true);
  });
});

/** A plan footprint: the points of an instance's reach on the ground, as the kit's test reads them. */
type Standing = { kind: KitKind; x: number; z: number; pts: [number, number][] };

/** The near detail's instances in `cell`, with the eye there, but the mist's, each with its plan footprint. */
function standingIn(cell: number): Standing[] {
  const c = cellCenter(cell), out: Standing[] = [];
  m.near.eye(c.x, c.z);
  for (const kind of KIT_KINDS) {
    if (kind === 'mist') continue; // a sheet hangs in the cell's middle and veils what is behind it: no obstacle (M5)
    const mesh = m.near.getObjectByName(NEAR_MESH[kind]) as THREE.InstancedMesh, a = mesh.instanceMatrix.array as Float32Array;
    for (let i = 0; i < mesh.count; i++) {
      const o = i * 16, px = a[o + 12], pz = a[o + 14];
      if (Math.abs(px - c.x) > HALF || Math.abs(pz - c.z) > HALF) continue; // another cell's
      let any = false;
      for (let k = 0; k < 16; k++) if (a[o + k] !== 0) any = true;
      if (!any) continue;
      const pts: [number, number][] = [];
      const len = (k: number) => Math.hypot(a[o + k], a[o + k + 1], a[o + k + 2]);
      const local = (lx: number, ly: number, lz: number): [number, number] => [
        a[o] * lx + a[o + 4] * ly + a[o + 8] * lz + px, a[o + 2] * lx + a[o + 6] * ly + a[o + 10] * lz + pz,
      ];
      const ring = (r: number, y: number, upright: boolean) => {
        for (let q = 0; q < 32; q++) {
          const cx = r * Math.cos((q / 32) * 2 * Math.PI), cz = r * Math.sin((q / 32) * 2 * Math.PI);
          pts.push(upright ? [px + cx, pz + cz] : local(cx, y, cz));
        }
      };
      if (kind === 'rocks') ring(ROCK_REACH * Math.max(len(0), len(8)), 0, true);
      else if (kind === 'tufts' || kind === 'plants') for (const y of [0, kind === 'tufts' ? 1 : PLANT_TOP]) ring(kind === 'tufts' ? TUFT_REACH : PLANT_REACH, y, false);
      else if (kind === 'stones') for (let k = 0; k <= 10; k++) for (const [u, v] of [[k / 10 - 0.5, -0.5], [k / 10 - 0.5, 0.5], [-0.5, k / 10 - 0.5], [0.5, k / 10 - 0.5]]) pts.push(local(u, 0, v));
      else for (const [u, v] of [[-LEAF_BOX.w / 2, 0], [LEAF_BOX.w / 2, 0], [-LEAF_BOX.w / 2, LEAF_BOX.h], [LEAF_BOX.w / 2, LEAF_BOX.h]]) pts.push(local(u, v, 0));
      out.push({ kind, x: px, z: pz, pts });
    }
  }
  return out;
}

/** How near any point of `p`'s footprint comes to `cell`'s `side` edge, in metres (negative past it). */
function nearest(p: Standing, cell: number, side: Dir): number {
  const c = cellCenter(cell);
  let least = Infinity;
  for (const [x, z] of p.pts) {
    const u = x - c.x, v = z - c.z;
    least = Math.min(least, side === 'N' ? v + HALF : side === 'S' ? HALF - v : side === 'W' ? u + HALF : HALF - u);
  }
  return least;
}

/** What of the near detail in `cell` comes within OPEN_CLEAR of its `side`'s edge, but the kinds `skip`. */
function within(cell: number, side: Dir, skip: readonly KitKind[] = []): string[] {
  const hits: string[] = [];
  for (const p of standingIn(cell)) {
    if (skip.includes(p.kind)) continue;
    const d = nearest(p, cell, side);
    if (d < OPEN_CLEAR - 1e-4) hits.push(`${p.kind} at ${p.x.toFixed(2)},${p.z.toFixed(2)}: ${d.toFixed(3)} m from cell ${cell}'s ${side}`);
  }
  return hits;
}

/** The two faces of an edge: each of its cells, and the side it is on. */
const facesOf = (e: number): [number, Dir][] => {
  const [a, b] = edgeCells(e), v = edgeIsVertical(e);
  return [[a, v ? 'E' : 'S'], [b, v ? 'W' : 'N']];
};

/** The first `n` of a list, enough to see the wiring while the test stays quick (the kit's own tests sweep every cell). */
const first = <T,>(list: readonly T[], n = 30): T[] => list.slice(0, n);

describe('the near detail in the run', () => {
  const l = mazeLayout(w, []);
  const bit = (cell: number, side: Dir, shift: number) => (l.cells[cell * 4] & ({ N: 1, E: 2, S: 4, W: 8 }[side] << shift)) !== 0;

  test('the maze adds 8 calls where the player stands', () => {
    tell(m.group, HIGH);
    m.near.eye(0, 300);
    const c = drawCost(m.near);
    expect(c.draws).toBeGreaterThan(0);
    expect(c.draws + c.casting).toBeLessThanOrEqual(MAZE_ADDED_CALLS_HIGH);
  });

  test('nothing stands on the exit wall, a page, a hide spot or a landmark (Review Focus 3, M12)', () => {
    tell(m.group, HIGH);
    const faces: [string, number, Dir][] = [
      ...first(w.pages.filter((p) => p.cell >= 0)).map((p, i): [string, number, Dir] => [`page ${i}`, p.cell, p.side]),
      ...first(w.hideSpots).map((h, i): [string, number, Dir] => [`hide spot ${i}`, h.cell, h.side]),
      ['exit', w.exit.cell, w.exit.side],
      ...first(w.landmarks, 12).flatMap((lm, i) => DIRS.map((d): [string, number, Dir] => [`landmark ${i}`, lm.cell, d])),
    ];
    expect(faces.length).toBeGreaterThan(40);
    for (const [what, cell, side] of faces) expect(bit(cell, side, 4), `${what} is kept bare`).toBe(true);
    const bad = faces.flatMap(([what, cell, side]) => within(cell, side).map((h) => `${what}: ${h}`));
    expect(bad, bad.slice(0, 5).join('\n')).toEqual([]);
  });

  test('nothing stands in a lock\'s, a gate\'s, a shift wall\'s or a door\'s way (Review Focus 3, M12)', () => {
    tell(m.group, HIGH);
    const edges: [string, number][] = [
      ...first(w.passages).map((p, i): [string, number] => [`lock ${i}`, p.edge]),
      ...DIRS.map((d): [string, number] => [`gate ${d}`, w.base.gateEdges[d]]),
      ...first(w.shiftWalls).flatMap((sw) => sw.edges.map((e, k): [string, number] => [`shift wall ${sw.id} rest ${k}`, e])),
      ...first(w.vaults).map((v, i): [string, number] => [`vault door ${i}`, v.door]),
      ['core door', w.base.sealed.door],
    ];
    // Each is an open side in the map (no wall that never moves), so the kit keeps OPEN_CLEAR off it; a lock's and a door's
    // are bare too, so a plinth stone's end keeps off them as well.
    const kept = (what: string) => /^(lock|vault door|core door)/.test(what);
    for (const [what, e] of edges) for (const [cell, side] of facesOf(e)) {
      expect(bit(cell, side, 0), `${what}: cell ${cell}'s ${side} has no wall`).toBe(false);
      expect(bit(cell, side, 4), `${what}: cell ${cell}'s ${side} is bare`).toBe(kept(what));
    }
    // The plinth stones are the kit's ruling: they run to the corner, or to the cell's edge at an open side; at a bare one, not.
    const bad = edges.flatMap(([what, e]) => facesOf(e).flatMap(([cell, side]) =>
      within(cell, side, kept(what) ? [] : ['stones']).map((h) => `${what}: ${h}`)));
    expect(bad, `${bad.length} in the way:\n${bad.slice(0, 8).join('\n')}`).toEqual([]);
  });

  /** The plinth stones in either cell of edge `e` nearer its line than `clear` metres: what a piece standing there would cut. */
  const stonesIn = (e: number, clear: number): string[] => facesOf(e).flatMap(([cell, side]) => standingIn(cell)
    .filter((p) => p.kind === 'stones' && nearest(p, cell, side) < clear)
    .map((p) => `stone at ${p.x.toFixed(2)},${p.z.toFixed(2)}: ${nearest(p, cell, side).toFixed(3)} m from cell ${cell}'s ${side}`));

  test('the stones that run toward a gate, a shift wall or a door stop short of the piece and its plinth (M12\'s stone ruling)', () => {
    tell(m.group, HIGH);
    const plinth = partBox(m.shift.meshes[0].geometry, 2).max.z;             // a shift wall's plinth, out from its line
    const edges: [string, number, number][] = [
      ...DIRS.map((d): [string, number, number] => [`gate ${d}`, w.base.gateEdges[d], DOOR_T_HALF]),
      ...first(w.shiftWalls).flatMap((sw) => sw.edges.map((e, k): [string, number, number] => [`shift wall ${sw.id} rest ${k}`, e, plinth])),
      ...first(w.vaults).map((v, i): [string, number, number] => [`vault door ${i}`, v.door, DOOR_T_HALF]),
      ['core door', w.base.sealed.door, CORE_DOOR_T_HALF],
    ];
    expect(plinth).toBeGreaterThan(CONFIG.WALL_T / 2);
    const bad = edges.flatMap(([what, e, half]) => stonesIn(e, half + 1e-3).map((h) => `${what}: ${h}`));
    expect(bad, bad.slice(0, 5).join('\n')).toEqual([]);
  });

  // Found at Task 14's Step 6 stop (carry 131/136): a vault door's edge read, to the kit, as an open side with walls either way,
  // so its plinth stones ran on to the cell's edge and the shut door stood over their last quarter metre. A door's faces are
  // bare now (pure/layout.ts), so its stones keep OPEN_CLEAR off it.
  test('a shut vault door stands over no plinth stone: its stones keep OPEN_CLEAR off its line', () => {
    tell(m.group, HIGH);
    const bad = first(w.vaults).flatMap((v, i) => stonesIn(v.door, OPEN_CLEAR - 1e-4).map((h) => `vault door ${i}: ${h}`));
    expect(bad, bad.join('\n')).toEqual([]);
  });
});

describe('a run\'s own look (Review Focus 5)', () => {
  test('two runs, one after the other: each its own layout map; disposing the first frees it and leaves the second', () => {
    const w2 = createWorld(8), a = buildMazeMeshes(w, makeTextures()), b = buildMazeMeshes(w2, makeTextures());
    const ma = layoutMap(a), mb = layoutMap(b), n = CONFIG.GRID;
    expect(ma).not.toBe(mb);
    for (const [map, world] of [[ma, w], [mb, w2]] as const) {
      const cells = mazeLayout(world, []).cells, got = (map.image.data as Uint8Array).subarray(0, n * n * 4);
      let differ = 0;
      for (let i = 0; i < cells.length; i++) if (got[i] !== cells[i]) differ++;
      expect(differ, `seed ${world.seed}`).toBe(0);
    }
    // Every stone of a run reads its own map: walls, shift walls, a gate, a lock, the doorway, the curtains.
    for (const mesh of [a.fixed[0], a.shift.meshes[0], a.gateLeaves[0], a.locks.mesh, a.exitDoorway, a.ivy[0]]) {
      expect(uniformsOf(mesh.material as THREE.Material).tLayout.value, mesh.name).toBe(ma);
    }
    let freedA = 0, freedB = 0, depthFreed = 0;
    ma.addEventListener('dispose', () => freedA++);
    mb.addEventListener('dispose', () => freedB++);
    a.fixed[0].customDepthMaterial!.addEventListener('dispose', () => depthFreed++);
    a.near.dispose();
    a.near.dispose();
    expect([freedA, freedB, depthFreed]).toEqual([1, 0, 1]);
    b.near.dispose();
    expect(freedB).toBe(1);
  });

  test('the sets the maze wears are the maze\'s in DRAWN_SETS, which page start paints (R12-1): none missing, none extra', () => {
    const s = sessionSurfaces(), asked = new Set<string>(), set = s.set.bind(s);
    const spy = vi.spyOn(s, 'set').mockImplementation((name: string) => {
      asked.add(name);
      return set(name);
    });
    buildMazeMeshes(w, makeTextures()).near.dispose();
    new WallDust();
    spy.mockRestore();
    expect([...asked].sort()).toEqual([...MAZE_DRAWN_SETS].sort());
    for (const name of MAZE_DRAWN_SETS) expect(DRAWN_SETS, name).toContain(name);
  });
});

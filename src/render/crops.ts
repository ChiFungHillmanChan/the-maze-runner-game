import * as THREE from 'three';
import { CONFIG } from '../config';
import { BASE_WALL_FACE, footprint, type BaseProp } from '../core/baseLayout';
import type { Bed, BedStage } from '../people/state';
import { TIMBER_LIGHT, frameMatrix, jitter } from './base';
import { smoothed } from './base/smooth';
import {
  CROPS, FIELDS, POLES, POLE_TOP, RIDGE_END, RIDGE_TOP, RIDGE_WIDTH, densityCount, plantsOf, polesOf, rowPlants, rowsOf, wheatStalks,
  type Plant, type PlantStage,
} from './cropLayout';
import {
  beanSeedling, beanStubble, beanTuft, cabbage, cabbageRosette, cabbageStump, squashPlant, squashSeedleaves, squashVinesDead, weed,
} from './cropPlants';
import { swayDepth, swayMaterial, swayOnMap } from './cropSway';
import { makeAware } from './gfx/aware';
import { legacyTier } from './gfx/settings';
import { sessionSurfaces } from './gfx/surfaces';
import { part, partsMesh, type Part } from './props';
import type { PropId, Props } from './propsFile';
import type { PropsAtlas } from './propsLoad';
import type { Tier } from './quality';
import { WHEAT_LOOKS, wheatMaterials, wheatMesh } from './wheat';

// What grows in the four fields (spec §6.5, base detail part 5), drawn by bed. Each field has a mesh for each thing a
// bed can show, built once; a bed's stage only toggles which show, so the crops grow by dawns (people/crops) without a
// rebuild:
//   soil    bare: the soil left rough, clods, stones (the `soil` set, UVs in metres);
//   weeds   bare: weeds coming up in it, instanced;
//   ridges  tilled, and under a crop or its stubble: rounded ridges a metre apart (the `soil` set);
//   sown    the seedlings of the field's own crop on the ridges: wheat's green shoots, cabbage rosettes, bean seedlings
//           at the poles' feet, squash seed-leaves;
//   ripe    the crop: the wheat a shader of golden stalks and drooping ears (render/wheat), the cabbages, the bean vines
//           up the poles and the squash instanced shapes (render/cropPlants);
//   cut     a harvested bed (Bed.cut) until it is tilled: wheat's stubble, cabbage stumps, the beans' cut vines, the
//           squash's dead ones.
// field3's bean poles stand always (`field3.poles`), as they hide a crouched player whatever its bed (people/cover).
//
// Everything that grows sways with the session's wind (gfx/wind, as the grass), each plant by the wind at its foot.
// Each plant has its own scale, turn, lean and tone, and a few are missing; the rows follow the ridges (render/cropLayout).
// A preset draws a share of each field's plants (cropLayout DENSITY: Low half, Medium three quarters), set through the
// graphics values (makeAware: the old tier, legacyTier, as the people's shadows and the tools in hand go by).
//
// DRAWS. A field shows at most three things at once: its ridges, a crop and the crop's shadow (ripe); a bare field its
// soil and its weeds, a cut one its ridges and its stubble, neither casting. Today's (before part 5) were one mesh a
// stage, so one draw for bare or tilled, and a draw and a shadow call for sown or ripe. The ripe stage, the bare and the
// cut each add one: at most four more over the four fields, the part's budget (spec 5.1). The seedlings, the weeds and
// the stubble stand under 0.25 m and cast no shadow; the ripe crops and the poles do.
//
// THE PROPS FILE. The cabbages, the bean vines and the squash are code-built placeholders (cropPlants) until their Tripo
// models are baked: useProps swaps each ripe mesh to its model's geometry, on a swaying material that draws with the
// props atlas's map, once the file has come (render/propsLoad onProps; Game hands it on). A bean model is a whole pole
// with its plant, so it stands one to a pole, and field3's own poles are hidden while its ripe models show. On Low the
// lite placeholders stay (RIPE_LITE): a field of models is several times their triangles.

/** The four stages a bed goes through, in order. */
export const BED_STAGES: readonly BedStage[] = ['bare', 'tilled', 'sown', 'ripe'];

/** What a bed looks like: its stage, or `cut` for a bare bed that was harvested (Bed.cut), its stubble standing. */
export type BedLook = BedStage | 'cut';
export const BED_LOOKS: readonly BedLook[] = ['bare', 'tilled', 'sown', 'ripe', 'cut'];
export const bedLook = (b: Bed | undefined): BedLook => (b === undefined ? 'bare' : b.stage === 'bare' && b.cut === true ? 'cut' : b.stage);

/** The meshes of each field, by the part of its name after the field's id. */
export const FIELD_PARTS = ['soil', 'weeds', 'ridges', 'sown', 'ripe', 'cut'] as const;
export type FieldPart = (typeof FIELD_PARTS)[number];
/** Which of a field's meshes show for each look. */
export const SHOWS: Readonly<Record<BedLook, readonly FieldPart[]>> = {
  bare: ['soil', 'weeds'], tilled: ['ridges'], sown: ['ridges', 'sown'], ripe: ['ridges', 'ripe'], cut: ['ridges', 'cut'],
};
/** The parts that cast a shadow: the ripe crop (and field3's poles). */
export const CASTS: ReadonlySet<FieldPart> = new Set(['ripe']);

/** The ripe crops drawn from the props file when it holds them, by field. */
export const RIPE_PROPS: Readonly<Partial<Record<number, PropId>>> = { 1: 'cabbage', 2: 'beanVine', 3: 'squash' };

/** Over the soil set, whose own colour is dark: a clod a shade under the furrows, a stone grey. */
const CLOD = 0xd8cabc;
const CLOD_DARK = 0xb8a898;
const STONE = 0xe8e4dc;
/** The ridges' tint over the soil set: a touch lighter than the furrows, freshly turned. */
const RIDGE_SOIL = 0xfff4e8;

/** Each code-built shape a field's instanced parts are drawn with, by crop (index) and stage. */
const SHAPES: Readonly<Record<Exclude<PlantStage, 'weeds'>, readonly ((() => THREE.BufferGeometry) | null)[]>> = {
  sown: [null, cabbageRosette, beanSeedling, squashSeedleaves],
  ripe: [null, cabbage, beanTuft, squashPlant],
  cut: [null, cabbageStump, beanStubble, squashVinesDead],
};
/** The ripe leafy crops' Low builds (about half the triangles), drawn on Low, with or without a model (the models are kept for Medium and High). */
const RIPE_LITE: readonly ((() => THREE.BufferGeometry) | null)[] = [null, () => cabbage(true), () => beanTuft(true), () => squashPlant(true)];
/**
 * Low's share of the ripe wheat's stalks, under DENSITY's half: the ripe fields drew 230k triangles on Low, and twice
 * that with their shadows, seen from as far as the corridors (2026-12-04 GPU timing: +17% there). Still a full field.
 */
export const WHEAT_LOW = 0.35;
/**
 * Metres from the camera to a field's edge within which it draws its preset's full share, by tier. Past it the share
 * eases down to FAR_SHARE at FAR_OUT times the distance: the fog has the far rows, and a field seen from the corridors,
 * behind walls, cost Low 0.4 ms of GPU time at its full share (2026-12-04).
 */
export const NEAR: Readonly<Record<Tier, number>> = { low: 20, medium: 30, high: 45 };
export const FAR_OUT = 2.5;
export const FAR_SHARE = 0.2;

/** The share of its preset's plants a field draws `d` metres from the camera (to its edge) on `tier`: 1 near, FAR_SHARE far. Pure. */
export function farShare(d: number, tier: Tier): number {
  const near = NEAR[tier], t = Math.min(1, Math.max(0, (d - near) / (near * (FAR_OUT - 1))));
  return 1 - (1 - FAR_SHARE) * t * t * (3 - 2 * t);
}

/** A field's footprint on the ground, for fieldInSight. */
export interface FieldBox { minX: number; maxX: number; minZ: number; maxZ: number }

/**
 * Whether field `b` can be seen from a camera at (x, z): always from inside the base's walls; from out in the maze only
 * through a gate (the gates stand on the cross paths, x = 0 and z = 0, a cell wide). The walls stand far taller than
 * anything in a field, so from outside a field shows only if a straight line from the camera to it can pass the wall
 * the camera is beyond within its gate: the field's corners, seen from the camera, span the wall's line over an
 * interval that must reach into the gate's. Pure; makes nothing.
 */
export function fieldInSight(b: FieldBox, x: number, z: number): boolean {
  const out = BASE_WALL_FACE + CONFIG.WALL_T, gate = CONFIG.CELL / 2;
  const beyondX = Math.abs(x) > out, beyondZ = Math.abs(z) > out;
  if (!beyondX && !beyondZ) return true;
  return (beyondZ && throughGate(z, x, Math.sign(z) * out, b.minZ, b.maxZ, b.minX, b.maxX, gate))
    || (beyondX && throughGate(x, z, Math.sign(x) * out, b.minX, b.maxX, b.minZ, b.maxZ, gate));
}

/** The four gates' openings, a cell wide and as tall as anything a field could show through them. */
const GATES: readonly THREE.Box3[] = (() => {
  const out = BASE_WALL_FACE + CONFIG.WALL_T, inner = BASE_WALL_FACE, g = CONFIG.CELL / 2, h = 12;
  return [
    new THREE.Box3(new THREE.Vector3(-g, 0, -out), new THREE.Vector3(g, h, -inner)),
    new THREE.Box3(new THREE.Vector3(-g, 0, inner), new THREE.Vector3(g, h, out)),
    new THREE.Box3(new THREE.Vector3(-out, 0, -g), new THREE.Vector3(-inner, h, g)),
    new THREE.Box3(new THREE.Vector3(inner, 0, -g), new THREE.Vector3(out, h, g)),
  ];
})();

/** Scratch for fieldSeen: one frustum, one matrix, never handed out. */
const SEEN_FRUSTUM = new THREE.Frustum();
const SEEN_M = new THREE.Matrix4();

/**
 * Whether field `b` shows to `camera`: fieldInSight from where it stands, and, from outside the base's walls, a gate's
 * opening in its view (nothing inside the walls shows from out there through anything else). Makes nothing.
 */
export function fieldSeen(b: FieldBox, camera: THREE.Camera): boolean {
  const e = camera.matrixWorld.elements, x = e[12], z = e[14], out = BASE_WALL_FACE + CONFIG.WALL_T;
  if (Math.abs(x) <= out && Math.abs(z) <= out) return true;
  if (!fieldInSight(b, x, z)) return false;
  SEEN_FRUSTUM.setFromProjectionMatrix(SEEN_M.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  for (const gate of GATES) if (SEEN_FRUSTUM.intersectsBox(gate)) return true;
  return false;
}

/**
 * From a camera at depth `c` and across-position `a`, beyond a wall whose line is at depth `wall`: whether the lines to
 * the corners of a box (depths d0..d1, across a0..a1) cross the wall's line over an interval that meets the gate's,
 * -gate..gate across. A box not wholly past the wall from the camera is taken as seen.
 */
function throughGate(c: number, a: number, wall: number, d0: number, d1: number, a0: number, a1: number, gate: number): boolean {
  const t0 = (wall - c) / (d0 - c), t1 = (wall - c) / (d1 - c);
  if (!(t0 > 0 && t0 < 1 && t1 > 0 && t1 < 1)) return true;
  // Each line crosses where it is a share t of the way: the nearer depth's crossing spreads the box widest.
  const lo = Math.min(a + t0 * (a0 - a), a + t1 * (a0 - a)), hi = Math.max(a + t0 * (a1 - a), a + t1 * (a1 - a));
  return lo <= gate && hi >= -gate;
}

/** Whether a ripe crop casts on `tier`: not on Low, as the people cast only from Medium up (render/people tierCasts). */
export const ripeCasts = (tier: Tier): boolean => tier !== 'low';

/** A clod's and a stone's shape, a unit across, smoothed once (smoothing is the slow part) and copied for each. */
let clod: THREE.BufferGeometry | null = null, stone: THREE.BufferGeometry | null = null;
const CLOD_SHAPE = (): THREE.BufferGeometry => (clod ??= smoothed(new THREE.IcosahedronGeometry(1, 0)));
const STONE_SHAPE = (): THREE.BufferGeometry => (stone ??= smoothed(new THREE.IcosahedronGeometry(1, 1)));

/** Bare: the soil left rough, clods turned up across it, darker and lighter, and a few stones. In the field's frame. */
function bare(p: BaseProp): Part[] {
  const out: Part[] = [];
  const across = Math.floor((p.w - 1.2) / 0.6);
  rowsOf(p).forEach((z, r) => {
    for (const lane of [-0.25, 0.25]) {
      for (let i = 0; i <= across; i++) {
        const x = -(across * 0.6) / 2 + i * 0.6 + (jitter(r + 3, i + lane * 8) - 0.5) * 0.5;
        const zz = z + lane + (jitter(i + 5, r + lane * 4) - 0.5) * 0.4;
        const k = jitter(i + lane * 3, r + 1), size = 0.06 + 0.08 * k;
        const g = CLOD_SHAPE().clone().scale(size, size * (0.4 + 0.2 * jitter(i, r + 9)), size * (0.8 + 0.4 * jitter(r, i + 4)));
        out.push(part(g, k > 0.6 ? CLOD_DARK : CLOD, [x, size * 0.25, zz], [0, jitter(r, i + 2) * 3, 0]));
        if ((i * 7 + r * 3 + (lane > 0 ? 1 : 0)) % 11 === 4) {
          const s = 0.035 + 0.03 * jitter(r, i + 11);
          out.push(part(STONE_SHAPE().clone().scale(s * 1.2, s * 0.7, s), STONE, [x + 0.22, s * 0.4, zz - 0.12], [0, jitter(i, r) * 3, 0]));
        }
      }
    }
  });
  return out;
}

/**
 * The ridges: a rounded mound along each row, RIDGE_WIDTH across and RIDGE_TOP high at its crest, its ends sloping
 * down, its top a little uneven. One strip a row, in the field's frame.
 */
function ridges(p: BaseProp): Part[] {
  const out: Part[] = [];
  const half = (p.w - 2 * RIDGE_END) / 2, along = Math.ceil((half * 2) / 0.35), across = [-1, -0.66, -0.33, 0, 0.33, 0.66, 1];
  rowsOf(p).forEach((z, r) => {
    const pos: number[] = [], idx: number[] = [];
    for (let i = 0; i <= along; i++) {
      const x = -half + (i / along) * half * 2;
      const end = Math.min(1, (half - Math.abs(x)) / 0.4 + 0.25);
      for (const a of across) {
        const lump = (jitter(r * 13 + i, a * 7 + 3) - 0.5) * 0.025;
        const y = Math.max(0.005, (RIDGE_TOP - 0.01) * Math.cos((a * Math.PI) / 2) ** 1.4 * end + (Math.abs(a) < 1 ? lump : 0));
        pos.push(x, y, z + (a * RIDGE_WIDTH) / 2 + (Math.abs(a) < 1 ? lump * 0.6 : 0));
      }
    }
    const w = across.length;
    for (let i = 0; i < along; i++) {
      for (let j = 0; j + 1 < w; j++) {
        const a = i * w + j, b = a + w;
        idx.push(a, a + 1, b + 1, a, b + 1, b);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    out.push({ geo: g, color: RIDGE_SOIL });
  });
  return out;
}

/** field3's bean poles, where Phase 1's beans stood: from the ground to POLE_TOP. */
function poles(p: BaseProp): Part[] {
  const out: Part[] = [];
  rowsOf(p).forEach((z, r) => {
    for (const s of rowPlants(p, r, z, 0.6)) {
      out.push(part(new THREE.CylinderGeometry(0.018, 0.024, POLE_TOP, 5), TIMBER_LIGHT, [s.x, POLE_TOP / 2, s.z], [jitter(r, s.i) * 0.06 - 0.03, 0, jitter(s.i, r) * 0.06 - 0.03]));
    }
  });
  return out;
}

/**
 * Gives `q` UVs in metres in its field's frame, for the soil set: the furrows run along the field's x, so u runs across
 * them (along z) and v along them (along x). Each triangle is laid flat by the axis it faces most: from above (z, x), from
 * the sides (z, y) and from the ends (x, y). The geometry comes out non-indexed.
 */
function unwrap(q: Part): void {
  const g = q.geo.index ? q.geo.toNonIndexed() : q.geo;
  const pos = g.getAttribute('position'), uv = new Float32Array(pos.count * 2);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i + 2 < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1).sub(a);
    c.fromBufferAttribute(pos, i + 2).sub(a);
    const n = b.cross(c);
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    for (let k = i; k < i + 3; k++) {
      const x = pos.getX(k), y = pos.getY(k), z = pos.getZ(k);
      const [u, v] = ay >= ax && ay >= az ? [z, x] : ax >= az ? [z, y] : [x, y];
      uv[k * 2] = u;
      uv[k * 2 + 1] = v;
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  q.geo = g;
}

/** Parts built in field `p`'s frame, turned into place in the world. */
function placed(p: BaseProp, parts: Part[]): Part[] {
  const m = frameMatrix(p);
  for (const q of parts) q.geo.applyMatrix4(m);
  return parts;
}

/** The soil set's material: its albedo, normal and roughness (the set's, if it has no map), tinted by vertex colour. */
function soilMaterial(): THREE.MeshStandardMaterial {
  const set = sessionSurfaces().set('soil');
  return new THREE.MeshStandardMaterial({
    map: set.map, normalMap: set.normalMap, roughnessMap: set.roughnessMap, roughness: set.roughnessMap ? 1 : set.rough, metalness: 0, vertexColors: true,
  });
}

/** The bean poles: a smooth, matte standard material over their vertex colour. */
function poleMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0 });
}

const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const E = new THREE.Euler();
const P = new THREE.Vector3();
const S = new THREE.Vector3();
const C = new THREE.Color();
const PALE = new THREE.Color(1.1, 1.02, 0.62);

/** Plant `pl`'s matrix: at its foot, its lean (about x) then its turn (about y), its scale. A rotation times one scale (cropSway's rule). */
export function plantMatrix(pl: Plant, out: THREE.Matrix4): THREE.Matrix4 {
  return out.compose(P.set(pl.x, pl.y, pl.z), Q.setFromEuler(E.set(pl.lean, pl.yaw, 0, 'YXZ')), S.setScalar(pl.scale));
}

/** An instanced mesh of `plants` on `geo`, each placed (plantMatrix) and coloured (its tone, paled toward yellow). */
function plantMesh(name: string, geo: THREE.BufferGeometry, material: THREE.Material, plants: readonly Plant[]): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, material, Math.max(plants.length, 1));
  mesh.name = name;
  fill(mesh, plants);
  return mesh;
}

/**
 * At each draw of a field's plain mesh (its soil, its ridges, the bean poles): all of it, or nothing when the base's
 * walls hide the fields from the camera (fieldSeen; an empty draw range issues no draw call). Makes nothing.
 */
function drawnIf(m: THREE.Mesh, box: FieldBox, camera: THREE.Camera): void {
  m.geometry.drawRange.count = fieldSeen(box, camera) ? Infinity : 0;
}

/** Sets how many of instanced `m`'s plants (or wheat's stalks) draw. */
function setCount(m: THREE.Mesh, n: number): void {
  if (m instanceof THREE.InstancedMesh) m.count = n;
  else (m.geometry as THREE.InstancedBufferGeometry).instanceCount = n;
}

/** `mesh`'s instances set to `plants` (as many as it has room for), its count all of them, its bounds made again. */
function fill(mesh: THREE.InstancedMesh, plants: readonly Plant[]): void {
  const n = Math.min(plants.length, mesh.instanceMatrix.count);
  for (let i = 0; i < n; i++) {
    const pl = plants[i];
    mesh.setMatrixAt(i, plantMatrix(pl, M));
    mesh.setColorAt(i, C.setScalar(1).lerp(PALE, pl.pale).multiplyScalar(pl.tone));
  }
  mesh.count = n;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.boundingSphere = null;
  mesh.boundingBox = null;
  mesh.computeBoundingSphere();
  mesh.computeBoundingBox();
}

/** The field's sphere in the world, for the wheat's frustum: its footprint and a metre up. */
function fieldSphere(p: BaseProp): THREE.Sphere {
  return new THREE.Sphere(new THREE.Vector3(p.x, 0.5, p.z), Math.hypot(p.w, p.d) / 2 + 0.5);
}

/** A props model as a crop stands: its foot (its bounds' bottom, middle) at the origin, its top no higher than `top`. Copied. */
function standing(g: THREE.BufferGeometry, top: number): THREE.BufferGeometry {
  const out = g.clone();
  out.computeBoundingBox();
  const b = out.boundingBox!, height = b.max.y - b.min.y;
  out.translate(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2);
  if (height > top) out.scale(top / height, top / height, top / height);
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}

/** The tallest a crop's model stands (from its foot on the ridge): under 1 m at the largest scale a plant takes (1.15) and a lean. */
const MODEL_TOP = (0.95 - RIDGE_TOP) / 1.15;

/** What one field's meshes are, and what each instanced one draws at full density. */
interface FieldMeshes {
  readonly parts: Record<FieldPart, THREE.Mesh>;
  /** The instanced parts' full counts (their layouts' lengths): a preset draws a share (densityCount). */
  readonly full: Map<THREE.Mesh, number>;
}

/**
 * The four fields' beds as drawn: each field's meshes (FIELD_PARTS), named `<field>.<part>`, of which update() shows
 * those its bed's look shows (SHOWS), and field3's poles (`field3.poles`), always up but under its ripe models. Aware:
 * the graphics values set each instanced part's count (DENSITY by legacyTier).
 */
export class BedsView extends THREE.Group {
  /** The bare soil's and the ridges' material: the `soil` set over a vertex colour. */
  private readonly soil = soilMaterial();
  /** Every code-built plant's: vertex colours, swaying. */
  private readonly plants = swayMaterial();
  /** The swaying plants' shadows. */
  private readonly plantDepth = swayDepth();
  /** The poles'. */
  private readonly poleMat = poleMaterial();
  /** The wheat's three stages' materials, and the ripe one's depth. */
  private readonly wheat = { sown: wheatMaterials(WHEAT_LOOKS.sown, RIDGE_TOP - 0.01), ripe: wheatMaterials(WHEAT_LOOKS.ripe, RIDGE_TOP - 0.01), cut: wheatMaterials(WHEAT_LOOKS.cut, RIDGE_TOP - 0.01) };
  /** The props models' material, once the file has come (useProps): the atlas's map, swaying. */
  private propsMat: THREE.MeshStandardMaterial | null = null;
  /** fields[i] is field i's meshes. */
  private readonly fields: FieldMeshes[] = [];
  private readonly poles: THREE.Mesh;
  /** Each leafy field's ripe placeholder, full and Low's (RIPE_LITE): the mesh draws one, by the tier, until a model takes over (on Low, still the lite). */
  private readonly ripeBuilds = new Map<number, { full: THREE.BufferGeometry; lite: THREE.BufferGeometry }>();
  /** Each modelled field's model (stood) and its plants: one to a pole for the beans, else the placeholder's. */
  private readonly models = new Map<number, { geometry: THREE.BufferGeometry; plants: readonly Plant[] }>();
  /** Each instanced part's count on its tier (applyDensity), which byDistance thins at each draw. */
  private readonly tierCount = new Map<THREE.Mesh, number>();
  /** The fields whose ripe crop is drawn from the props file. */
  private readonly modelled = new Set<number>();
  /** The preset's tier, as the graphics values last told: High's until told. */
  private tier: Tier = 'high';
  /** What each field shows now, so update changes visibility only when a bed's look changes. */
  private readonly shown: (BedLook | null)[] = FIELDS.map(() => null);

  constructor() {
    super();
    this.name = 'beds';
    FIELDS.forEach((p, f) => {
      const crop = CROPS[f], full = new Map<THREE.Mesh, number>();
      const soilParts = bare(p);
      soilParts.forEach(unwrap);
      const ridgeParts = ridges(p);
      ridgeParts.forEach(unwrap);
      const soil = partsMesh(`${p.id}.soil`, placed(p, soilParts), this.soil, true);
      const ridged = partsMesh(`${p.id}.ridges`, placed(p, ridgeParts), this.soil, true);
      const weeds = plantMesh(`${p.id}.weeds`, weed(), this.plants, plantsOf(f, 'weeds'));
      full.set(weeds, weeds.count);
      const grow = {} as Record<'sown' | 'ripe' | 'cut', THREE.Mesh>;
      for (const stage of ['sown', 'ripe', 'cut'] as const) {
        if (crop === 'wheat') {
          const stalks = wheatStalks(stage), mesh = wheatMesh(`${p.id}.${stage}`, stalks, this.wheat[stage].material, fieldSphere(p), WHEAT_LOOKS[stage]);
          if (stage === 'ripe') mesh.customDepthMaterial = this.wheat.ripe.depth;
          full.set(mesh, stalks.length);
          grow[stage] = mesh;
        } else {
          const geo = SHAPES[stage][f]!(), mesh = plantMesh(`${p.id}.${stage}`, geo, this.plants, plantsOf(f, stage));
          if (stage === 'ripe') {
            mesh.customDepthMaterial = this.plantDepth;
            this.ripeBuilds.set(f, { full: geo, lite: RIPE_LITE[f]!() });
          }
          full.set(mesh, (mesh as THREE.InstancedMesh).count);
          grow[stage] = mesh;
        }
      }
      const parts: Record<FieldPart, THREE.Mesh> = { soil, weeds, ridges: ridged, ...grow };
      for (const name of FIELD_PARTS) {
        const m = parts[name];
        m.castShadow = CASTS.has(name);
        m.receiveShadow = true;
        m.visible = SHOWS.bare.includes(name);
        this.add(m);
      }
      this.fields.push({ parts, full });
      const sphere = fieldSphere(p), box = footprint(p);
      for (const m of full.keys()) m.onBeforeRender = (_r, _s, camera) => this.byDistance(m, sphere, box, camera);
      for (const m of [soil, ridged]) m.onBeforeRender = (_r, _s, camera) => drawnIf(m, box, camera);
    });
    const beans = FIELDS.find((p) => p.id === POLES)!;
    this.poles = partsMesh(`${POLES}.poles`, placed(beans, poles(beans)), this.poleMat);
    this.add(this.poles);
    const poleMesh = this.poles;
    const poleBox = footprint(beans);
    poleMesh.onBeforeRender = (_r, _s, camera) => drawnIf(poleMesh, poleBox, camera);
    this.applyDensity();
    makeAware(this, {
      graphics: (v) => {
        const tier = legacyTier(v);
        if (tier === this.tier) return;
        this.tier = tier;
        this.applyDensity();
      },
    });
  }

  /** Field `f`'s mesh `name` (for the dev views and tests). */
  mesh(f: number, name: FieldPart): THREE.Mesh {
    return this.fields[f].parts[name];
  }

  /** How many of field `f`'s part `name` are drawn now, and at full density: instances or stalks (null for the soil's two). */
  drawn(f: number, name: FieldPart): { now: number; full: number } | null {
    const m = this.fields[f].parts[name], full = this.fields[f].full.get(m);
    if (full === undefined) return null;
    return { now: m instanceof THREE.InstancedMesh ? m.count : (m.geometry as THREE.InstancedBufferGeometry).instanceCount, full };
  }

  /** Whether field `f`'s ripe crop has its model from the props file (drawn on every tier but Low: drawsModel). */
  modelledAt(f: number): boolean {
    return this.modelled.has(f);
  }

  /** Whether field `f`'s ripe crop is drawn as its model now: it has one and the tier is not Low (Low keeps the lite placeholders). */
  drawsModel(f: number): boolean {
    return this.modelled.has(f) && this.tier !== 'low';
  }

  /** Shows each field's bed look (beds[i] is field i + 1's); a field with no bed shows bare. Cheap every frame: it changes only what changed. */
  update(beds: readonly Bed[]): void {
    for (let f = 0; f < this.fields.length; f++) {
      const look = bedLook(beds[f]);
      if (look === this.shown[f]) continue;
      this.shown[f] = look;
      const shows = SHOWS[look], parts = this.fields[f].parts;
      for (const name of FIELD_PARTS) parts[name].visible = shows.includes(name);
      if (FIELDS[f].id === POLES) this.poles.visible = !(look === 'ripe' && this.drawsModel(f));
    }
  }

  /**
   * The props file is in: each ripe crop it holds a model of (RIPE_PROPS) is drawn with that model from now on, on the
   * atlas's map, swaying, in place of its placeholder, on every tier but Low: there the lite placeholder stays (the
   * models are several times its triangles, a field of them too dear for Low's budget). A bean model is a pole and its
   * plant: one to a pole, and field3's own poles hide while it shows. A model is stood on its foot and kept under 1 m.
   * What the file lacks stays a placeholder. Call it before the compile the arrival asks for, so that builds the new
   * programs.
   */
  useProps(props: Props, atlas: PropsAtlas): void {
    for (const [key, id] of Object.entries(RIPE_PROPS)) {
      const f = Number(key), g = props.geometry.get(id!);
      if (!g || this.modelled.has(f)) continue;
      const beans = CROPS[f] === 'beans';
      const plants = beans
        ? polesOf(FIELDS[f]).map((at, i): Plant => ({ x: at.x, y: 0, z: at.z, yaw: jitter(i, 41) * Math.PI * 2, scale: 1, lean: 0, tone: 0.94 + 0.12 * jitter(i, 43), pale: 0 }))
        : plantsOf(f, 'ripe');
      this.models.set(f, { geometry: standing(g, beans ? POLE_TOP : MODEL_TOP), plants });
      this.propsMat ??= swayOnMap(atlas.material);
      this.modelled.add(f);
    }
    this.asModel = null;
    this.applyDensity();
  }

  /** Which way each modelled field's ripe mesh was last set (true: its model), so a tier change re-fills only what changed. */
  private asModel: Map<number, boolean> | null = null;

  /** Each modelled field's ripe mesh as the tier has it: its model (its plants, the atlas's material) or, on Low, its lite placeholder (the placeholder's plants and material). */
  private ripeAsTier(): void {
    const was = (this.asModel ??= new Map());
    for (const [f, model] of this.models) {
      const on = this.drawsModel(f);
      if (was.get(f) === on) continue;
      was.set(f, on);
      const mesh = this.fields[f].parts.ripe as THREE.InstancedMesh, builds = this.ripeBuilds.get(f);
      mesh.geometry = on || !builds ? model.geometry : builds.lite;
      mesh.material = on ? this.propsMat! : this.plants;
      fill(mesh, on ? model.plants : plantsOf(f, 'ripe'));
      this.fields[f].full.set(mesh, mesh.count);
      this.shown[f] = null; // its look again on the next update (the poles)
    }
  }

  /**
   * Each instanced part's count, the tier's share of its full count (the ripe wheat's WHEAT_LOW on Low); the ripe leafy
   * placeholders' build by the tier (RIPE_LITE on Low); and whether the ripe crops cast (ripeCasts).
   */
  private applyDensity(): void {
    const low = this.tier === 'low';
    this.ripeAsTier();
    this.fields.forEach(({ full, parts }, f) => {
      for (const [m, n] of full) {
        const k = low && m === parts.ripe && CROPS[f] === 'wheat' ? Math.max(1, Math.ceil(n * WHEAT_LOW)) : densityCount(n, this.tier);
        this.tierCount.set(m, k);
        setCount(m, k);
      }
      const builds = this.ripeBuilds.get(f);
      if (builds && !this.modelled.has(f)) parts.ripe.geometry = low ? builds.lite : builds.full;
      parts.ripe.castShadow = ripeCasts(this.tier);
    });
  }

  /**
   * At each draw of `m` (its onBeforeRender, after culling, before its draw call reads the count): its tier's count,
   * thinned by farShare for how far the camera is from its field's edge. Makes nothing.
   */
  private byDistance(m: THREE.Mesh, field: THREE.Sphere, box: FieldBox, camera: THREE.Camera): void {
    const k = this.tierCount.get(m) ?? 0, e = camera.matrixWorld.elements;
    const d = Math.hypot(e[12] - field.center.x, e[14] - field.center.z) - field.radius;
    // Hidden by the base's walls: none drawn (a count of 0 issues no draw call).
    setCount(m, k === 0 || !fieldSeen(box, camera) ? 0 : Math.max(1, Math.ceil(k * farShare(d, this.tier))));
  }

  /** Frees every mesh's geometry (the props' models are copies, freed too) and the materials (the soil set's and the atlas's textures stay). */
  dispose(): void {
    this.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
      if (o instanceof THREE.InstancedMesh) o.dispose();
    });
    for (const { full, lite } of this.ripeBuilds.values()) {
      full.dispose();
      lite.dispose();
    }
    for (const { geometry } of this.models.values()) geometry.dispose();
    this.soil.dispose();
    this.plants.dispose();
    this.plantDepth.dispose();
    this.poleMat.dispose();
    for (const w of Object.values(this.wheat)) {
      w.material.dispose();
      w.depth.dispose();
    }
    this.propsMat?.dispose();
  }
}

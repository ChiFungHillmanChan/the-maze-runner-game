import * as THREE from 'three';
import { makeAware, type GroundAhead } from '../gfx/aware';
import { FOG_TAIL } from '../gfx/fogFirst';
import type { Surfaces } from '../gfx/surfaces';
import { canyonAware } from '../maze/stone';
import type { Sky } from '../sky';
import { HUSK_ATTRS, huskHears, huskMaterials } from './materials';
import { HUSK_H } from './pure/frame';
import { SPLAY, idleLayer, idlePhase, type Idle } from './pure/rig';
import { huskShape } from './shape';

// The herd (stage 5, H1): every Husk of a run in four instanced meshes, the stone, the root, the core and the halo, so
// the Husks cost 4 draws and 2 shadow draws however many are out. A figure is a slot: its matrix (a turn of its yaw at
// its feet) and its rig (aLimb, aLean, aCore, Task 5's attributes). The slots are written from the figures at render
// time (H15): three's render() calls scene.updateMatrixWorld() before projectObject uploads the instance data
// (objects.update), so the root's updateMatrixWorld, overridden once at build, syncs there, and a figure hidden or moved
// anywhere in the frame's update is drawn as it is on that frame's own render, the shadow pass included.
//
// Ownership: the four geometries are this herd's own, holding the session's shape's index and attribute objects
// (huskShape, never disposed), so the vertices go up once a session; the instance attributes are this herd's; the
// materials and their sets are the session's (huskMaterials). The owner takes `root` out of the scene, then calls
// dispose(), which lets go of the shape's objects before freeing its own (the face layer's pattern, people.ts), so
// neither another live herd nor the next run's loses them. A herd freed instead with its scene (disposeObjects) frees the
// shape's buffers and the session's materials on the GPU, and so would anything else drawing the session's shape; the next
// draw puts them back, at the cost of uploading them again.
//
// Uploads: the four written attributes carry no update range, only needsUpdate. three then sends each one's whole array
// in one bufferSubData (updateRanges.length === 0), with no sort; its own range list allocates (clearUpdateRanges drops
// the array's backing store, addUpdateRange makes an object), so the update path touches none.
//
// The cull (Task 9 round 2): a slot is packed only for a figure that could be seen, or whose shadow could. One wholly
// under the floor is not (bodyY + HUSK_H ≤ 0: the rise's first few hundredths, the bench's paused ones). Nor is one past
// cullReach of the eye: the root hears the eye before each draw (Aware.eye, scene.ts's draw()), and the sync reads the
// fog of the scene the root stands in, at render time. Before any eye is heard, or with no fog, distance culls nothing.
// A herd that keeps nothing has count 0, which draws nothing, colour or shadow. H12 and H15 hold: the meshes stay
// unculled and visible, and the cull is in the render-time sync, so a figure come within reach is drawn on that render.
//
// The view cull (Part B), on every preset: when the eye comes with the drawing camera's ground forward, half-width and
// height (GroundAhead), a figure is packed only within the margin of the eye, inside that cone, or within the margin of
// one of its edge rays (inViewCone): one out of view whose shadow could fall into it is kept. The margin is the shadow's
// reach under the sky's light (shadowReach, heard with each sky, never under SHADOW_REACH), the figure's room, and the
// camera's spill (a pitched view meets the ground wider than its cone). The numbers are copied from the caller's holder,
// never the holder kept. An eye heard without them, or with no ground forward, culls by reach alone.
// The pool's lights are not the herd's: they still choose among every shown figure, culled or not (husk.ts).

/** What the herd reads of a figure each frame (Task 9 makes HuskMesh one). */
export interface HerdFigure {
  /** Drawn this frame: today, its group and its body visible. */
  readonly shown: boolean;
  /** Where it stands. */
  readonly x: number;
  readonly z: number;
  /** Its rotation.y. */
  readonly yaw: number;
  /** Its body's y: (rise − 1) · BURY (not `sink`: HuskMesh has a sink()). */
  readonly bodyY: number;
  /** Its arms' swing: today's arms[0] and arms[1] rotation.x. */
  readonly armL: number;
  readonly armR: number;
  /** pulse × rise, 0..1: lightLevel / CORE_LIGHT. Written clamped to 0..1 (the core and the halo multiply it raw). */
  readonly core: number;
  /** Its own seconds: its pulse's clock. */
  readonly clock: number;
  /** The motion's packed pose (pure/motion.ts' POSE_LEN numbers, in P's order), the same array every frame; absent: the rest pose. */
  readonly pose?: Float32Array;
}

export const HERD_NAME = 'husks';

/** The widest vertical field of view any camera in the game takes, in degrees: a story beat's 90 (the player's is 70). */
export const CULL_FOV = 90;
/** The widest screen the cull holds for at CULL_FOV, width over height: 16:9 (the player's 70° holds past 2.4:1). */
export const CULL_ASPECT = 16 / 9;
/**
 * The least a thing's view depth is of its distance on the ground, anywhere on screen: three's fog, fog first's tail
 * included, reads the view depth (the distance along the eye's axis), so toward a corner, with the eye pitched to put
 * the horizon on the top or bottom edge, a thing is fogged as if nearer. At CULL_FOV and CULL_ASPECT:
 * cos(fov/2) / sqrt(1 + (aspect · sin(fov/2))²), the least over every pitch (the tests walk them). About 0.44.
 */
export const VIEW_EDGE = Math.cos(THREE.MathUtils.degToRad(CULL_FOV / 2))
  / Math.hypot(1, CULL_ASPECT * Math.sin(THREE.MathUtils.degToRad(CULL_FOV / 2)));
/** The farthest a Husk's shadow falls from its feet: HUSK_H under the lowest light that casts (scene.ts's 10°). About 14.7 m. */
export const SHADOW_REACH = HUSK_H / Math.tan(THREE.MathUtils.degToRad(10));
/** Room round a figure's feet for its own width, the arms' swing and the sway. */
export const FIGURE_R = 2;
/** The tangent of half the widest vertical field of view any camera in the game takes (CULL_FOV): 1. */
const CULL_HALF_TAN = Math.tan(THREE.MathUtils.degToRad(CULL_FOV / 2));
/**
 * The view cull's least shadow margin: a figure this near the eye, or this near the cone's edge, could cast into view.
 * About 16.75 m. It covers the core light too (CORE_RANGE is under SHADOW_REACH). A lower light (shadowReach) and the
 * camera's spill only widen it.
 */
export const VIEW_MARGIN = SHADOW_REACH + FIGURE_R;

/**
 * The cull's radius round the eye, on the ground, under `fog`. Past the fog's reach in view depth everything is the
 * fog's colour: FogExp2's tail ends at FOG_TAIL.to / density, a Fog at far. So nothing is seen past reach / VIEW_EDGE,
 * and a figure past that by its shadow's reach and its own room is unseen, shadow and all. Infinity with no fog, or
 * a FogExp2 of density 0. About 96 m on the night (reach 34.85 m). Pure arithmetic: it runs in the sync.
 */
export function cullReach(fog: THREE.Fog | THREE.FogExp2 | null): number {
  if (fog === null) return Infinity;
  const reach = (fog as THREE.FogExp2).isFogExp2 ? FOG_TAIL.to / (fog as THREE.FogExp2).density : (fog as THREE.Fog).far;
  return reach / VIEW_EDGE + SHADOW_REACH + FIGURE_R;
}

/** The attributes a herd's geometry holds of its own: the rig's. Every other one is the shape's. */
const RIG: ReadonlySet<string> = new Set(Object.values(HUSK_ATTRS));

/** The halo draws after the world's other things: additive, over the stone and the mist. */
const HALO_ORDER = 6;

const dynamic = <T extends THREE.BufferAttribute>(a: T): T => a.setUsage(THREE.DynamicDrawUsage) as T;

/** A geometry of the herd's own: the shape's index and attribute objects (shared, not copied), plus the herd's instance attributes. */
function own(g: THREE.BufferGeometry, instanced: readonly (readonly [string, THREE.BufferAttribute])[]): THREE.BufferGeometry {
  const o = new THREE.BufferGeometry();
  o.setIndex(g.index);
  for (const name of Object.keys(g.attributes)) o.setAttribute(name, g.getAttribute(name));
  for (const [name, a] of instanced) o.setAttribute(name, a);
  return o;
}

export class HuskHerd {
  /** Named HERD_NAME: the stone, root, core and halo meshes ('husks:stone' …), its Aware (huskHears) and the canyon's. */
  readonly root: THREE.Group;
  readonly capacity: number;
  /**
   * Run after each render-time sync, in the same updateMatrixWorld: the pool's lights (Task 9). Set once by the owner.
   * A light moved here reaches this render only if it is walked after the herd's root, or updates its own matrixWorld here.
   */
  onSync: (() => void) | null = null;

  private readonly figures: () => readonly HerdFigure[];
  /** The stone, the root, the core and the halo. */
  private readonly meshes: readonly THREE.InstancedMesh[];
  /** The four meshes' one instanceMatrix, and the rig's attributes: what the slots are. */
  private readonly matrix: Float32Array;
  private readonly limb: Float32Array;
  private readonly lean: Float32Array;
  private readonly core: Float32Array;
  /** The attributes the herd writes: the matrix and the rig's three. */
  private readonly uploads: readonly THREE.BufferAttribute[];
  /** The idle layer's scratch, made once. */
  private readonly idle: Idle = { armL: 0, armR: 0, splay: 0, swayX: 0, swayZ: 0, headX: 0, headZ: 0 };
  private n = 0;
  private disposed = false;
  /** Where the eye was last heard (Aware.eye, before each draw), on the ground, and whether it has been. */
  private eyeX = 0;
  private eyeZ = 0;
  private eyeHeard = false;
  /** The drawing camera's ground forward and half-width heard with that eye (GroundAhead's numbers); (0, 0) culls nothing. */
  private aheadX = 0;
  private aheadZ = 0;
  private halfTan = 1;
  /** That camera's spill (spill of its height and half-width), which widens the margin. */
  private spillM = 0;
  /** The shadow's reach under the sky last heard (shadowReach): SHADOW_REACH until one is. */
  private shadowM = SHADOW_REACH;

  /**
   * figures: the source read at render time (H15), made once by the caller, never per frame. At build the root's
   * updateMatrixWorld is overridden once, by an own function: sync(figures()), then onSync, then Group.prototype.updateMatrixWorld.
   */
  constructor(capacity: number, figures: () => readonly HerdFigure[], s?: Surfaces) {
    this.capacity = capacity;
    this.figures = figures;
    const m = huskMaterials(s), shape = huskShape();
    const instanceMatrix = dynamic(new THREE.InstancedBufferAttribute(new Float32Array(capacity * 16), 16));
    const limb = dynamic(new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4));
    const lean = dynamic(new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4));
    const core = dynamic(new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1));
    const instanced = [[HUSK_ATTRS.limb, limb], [HUSK_ATTRS.lean, lean], [HUSK_ATTRS.core, core]] as const;
    const mesh = (part: keyof typeof shape, material: THREE.Material, casts: boolean): THREE.InstancedMesh => {
      const x = new THREE.InstancedMesh(own(shape[part], instanced), material, capacity);
      x.instanceMatrix = instanceMatrix;
      x.count = 0;
      x.name = `${HERD_NAME}:${part}`;
      x.frustumCulled = false; // H12: never culled, so a Husk in view is drawn on the first render whatever its bounds
      x.castShadow = x.receiveShadow = casts;
      if (casts) x.customDepthMaterial = m.depth; // the rig in the depth too, so the moon's shadow swings with the arms
      return x;
    };
    const halo = mesh('halo', m.halo, false);
    halo.renderOrder = HALO_ORDER;
    this.meshes = [mesh('stone', m.stone, true), mesh('root', m.root, true), mesh('core', m.core, false), halo];
    this.matrix = instanceMatrix.array as Float32Array;
    this.limb = limb.array as Float32Array;
    this.lean = lean.array as Float32Array;
    this.core = core.array as Float32Array;
    this.uploads = [instanceMatrix, limb, lean, core];
    const root = new THREE.Group();
    root.name = HERD_NAME;
    root.add(...this.meshes);
    root.updateMatrixWorld = (force?: boolean): void => this.frame(force);
    // The materials' Aware, and the eye and the sky for the cull: made once, here.
    const hears = huskHears(m);
    const eye = (x: number, z: number, ahead?: Readonly<GroundAhead>): void => this.hearEye(x, z, ahead);
    const sky = (s: Sky): void => {
      hears.sky?.(s);
      this.hearSky(s);
    };
    this.root = canyonAware(makeAware(root, { ...hears, eye, sky }));
  }

  /** How many figures the last sync drew: every mesh's count. */
  get count(): number {
    return this.n;
  }

  /**
   * Frees what is the herd's own: its four geometries, with the rig's attributes, and the instance matrix (three's
   * InstancedMesh dispose). Each geometry lets go of the shape's index and attributes first: the renderer frees all a
   * geometry still holds when it is disposed (WebGLGeometries). Never the materials or their sets. The owner takes `root`
   * out of the scene first. A second call does nothing.
   */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const mesh of this.meshes) {
      const g = mesh.geometry;
      for (const name of Object.keys(g.attributes)) if (!RIG.has(name)) g.deleteAttribute(name);
      g.setIndex(null);
      g.dispose();
      mesh.dispose();
    }
  }

  // ---- the update path

  /** The root's updateMatrixWorld: the figures as they are now into the slots, the owner's lights, then three's own walk. */
  private frame(force?: boolean): void {
    this.sync(this.figures());
    if (this.onSync !== null) this.onSync();
    THREE.Group.prototype.updateMatrixWorld.call(this.root, force);
  }

  /**
   * The root's Aware.eye: where the eye is, and the drawing camera's ground forward, half-width and spill when told. The
   * numbers are copied, the holder never kept; told none, the forward is (0, 0), so the next sync culls by reach alone.
   */
  private hearEye(x: number, z: number, ahead?: Readonly<GroundAhead>): void {
    this.eyeX = x;
    this.eyeZ = z;
    this.eyeHeard = true;
    if (ahead === undefined) {
      this.aheadX = this.aheadZ = this.spillM = 0;
      return;
    }
    this.aheadX = ahead.x;
    this.aheadZ = ahead.z;
    this.halfTan = ahead.halfTan;
    this.spillM = spill(ahead.eyeY, ahead.halfTan);
  }

  /** The root's Aware.sky: the shadow's reach under this sky's light, within the scene's shadow camera (shadowReach). */
  private hearSky(s: Sky): void {
    this.shadowM = shadowReach(s.sunDir, this.boxDepth());
  }

  /**
   * The shown figures that could be seen (the cull: above the floor, within cullReach of the eye last heard, then in the
   * view cone or its margin: the shadow's reach, FIGURE_R and the spill), in order, packed into slots 0..n−1 (figure i's
   * idle phase idlePhase(i)); count n on all four. It reads only the figures, the eye and sky last heard and the scene's
   * fog (no clock of its own), so it is idempotent. Allocates nothing (nor does three's upload of it: no range).
   */
  sync(figures: readonly HerdFigure[]): void {
    const r = this.eyeHeard ? cullReach(this.fogOf()) : Infinity, r2 = r * r;
    const ax = this.aheadX, az = this.aheadZ, t = this.halfTan, m = this.shadowM + FIGURE_R + this.spillM;
    let n = 0;
    for (let i = 0; i < figures.length && n < this.capacity; i++) {
      const f = figures[i];
      if (!f.shown || f.bodyY + HUSK_H <= 0) continue;
      const dx = f.x - this.eyeX, dz = f.z - this.eyeZ;
      if (dx * dx + dz * dz > r2) continue;
      if (!inViewCone(dx, dz, ax, az, t, m)) continue;
      this.write(n, f, i);
      n++;
    }
    this.n = n;
    for (let k = 0; k < this.meshes.length; k++) this.meshes[k].count = n;
    if (n === 0) return; // nothing drawn: nothing to upload
    for (let k = 0; k < this.uploads.length; k++) this.mark(this.uploads[k]);
  }

  /** The scene the root stands in: null out of any. */
  private sceneOf(): THREE.Scene | null {
    let o = this.root.parent;
    while (o !== null && !(o as THREE.Scene).isScene) o = o.parent;
    return o as THREE.Scene | null;
  }

  /** The fog of the scene the root stands in: null with none, or out of any scene. */
  private fogOf(): THREE.Fog | THREE.FogExp2 | null {
    const scene = this.sceneOf();
    return scene === null ? null : scene.fog;
  }

  /**
   * The depth (far − near) of the shadow camera of the scene's directional light, as the scene sets it: scene.ts's sun,
   * a child of the scene, whose camera createScene fits (SHADOW_NEAR to SHADOW_FAR). Infinity with none, or out of any scene.
   */
  private boxDepth(): number {
    const scene = this.sceneOf();
    if (scene === null) return Infinity;
    const c = scene.children;
    for (let i = 0; i < c.length; i++) {
      const light = c[i] as THREE.DirectionalLight;
      if (light.isDirectionalLight === true) return light.shadow.camera.far - light.shadow.camera.near;
    }
    return Infinity;
  }

  /** Slot `n` from figure `i`: a turn of its yaw about y at its feet, today's arms plus the idle layer, its clock and core. */
  private write(n: number, f: HerdFigure, i: number): void {
    const c = Math.cos(f.yaw), s = Math.sin(f.yaw), m = this.matrix, o = n * 16;
    // makeRotationY(yaw)'s sixteen floats, column by column, then the translation.
    m[o] = c; m[o + 1] = 0; m[o + 2] = -s; m[o + 3] = 0;
    m[o + 4] = 0; m[o + 5] = 1; m[o + 6] = 0; m[o + 7] = 0;
    m[o + 8] = s; m[o + 9] = 0; m[o + 10] = c; m[o + 11] = 0;
    m[o + 12] = f.x; m[o + 13] = f.bodyY; m[o + 14] = f.z; m[o + 15] = 1;
    const d = idleLayer(f.clock, idlePhase(i), this.idle), l = this.limb, e = this.lean, q = n * 4;
    l[q] = f.armL + d.armL; l[q + 1] = f.armR + d.armR; l[q + 2] = SPLAY + d.splay; l[q + 3] = d.headX;
    e[q] = d.swayX; e[q + 1] = d.swayZ; e[q + 2] = d.headZ; e[q + 3] = f.clock;
    this.core[n] = Math.min(1, Math.max(0, f.core));
  }

  /** The whole array goes up on the next render, whatever the count; the version up. Twice in a frame, still one upload. */
  private mark(a: THREE.BufferAttribute): void {
    a.needsUpdate = true;
  }
}

/**
 * Whether a figure at (dx, dz) from the eye could be seen, or cast into view, by a camera whose ground forward is the
 * unit (ax, az) and whose horizontal half-width is atan(halfTan): within `margin` of the eye, inside the cone of that
 * half-width about the forward, or within `margin` of the nearer of the cone's two edge rays. Always true with no ground
 * forward, (0, 0). Pure arithmetic: it runs in the sync.
 */
export function inViewCone(dx: number, dz: number, ax: number, az: number, halfTan: number, margin: number): boolean {
  if (ax === 0 && az === 0) return true;
  const m2 = margin * margin;
  if (dx * dx + dz * dz <= m2) return true;
  // Along the forward, and across it (folded to one side: the nearer edge ray is the one on the figure's side).
  const along = dx * ax + dz * az, across = Math.abs(dx * az - dz * ax);
  if (across <= halfTan * along) return true;
  // Its reach along that edge ray, and its distance off it, each times sqrt(1 + halfTan²). Behind the ray's start, the
  // nearest of the ray is the eye, which is past the margin.
  if (along + across * halfTan <= 0) return false;
  const off = across - along * halfTan;
  return off * off <= m2 * (1 + halfTan * halfTan);
}

/**
 * How far outside its cone (inViewCone's) a camera `eyeY` m over the floor, of horizontal half-width atan(halfTan), sees
 * anything from the floor up to HUSK_H, where a shadow lands or a Husk stands. Pitched, the view's bottom corners (its
 * top ones, looking up) meet those heights wider than the cone, and the more so the steeper it looks; the farthest is
 * looking straight down (or up), at the widest vertical fov a camera takes (CULL_FOV). There the view's floor is a
 * rectangle round the point under the eye, and its corner behind the eye lies CULL_HALF_TAN drops back and halfTan drops
 * across, the drop being the eye's height over the floor (or, looking up, under HUSK_H). The spill is that corner's
 * distance from the cone: off the edge ray, or from the eye when it lies behind the ray's start. Pure arithmetic: it
 * runs in the eye handler.
 *
 * `eyeY` is the camera's height over y = 0, not over the ground under it. Ground rising ahead overestimates the spill,
 * which is safe; only ground falling away under y = 0 could underestimate it, and today the only such ground is the
 * ending's slope, which has no Husks. If Husks ever share a scene with that slope, revisit this.
 */
export function spill(eyeY: number, halfTan: number): number {
  const drop = Math.max(eyeY, HUSK_H - eyeY), t2 = halfTan * halfTan, T = CULL_HALF_TAN;
  return drop * (t2 >= T ? (halfTan * (1 + T)) / Math.sqrt(1 + t2) : Math.sqrt(t2 + T * T));
}

/**
 * How far a Husk's shadow can fall from its feet under a light toward `dir` (the sky's sunDir: the shadow-casting light
 * stands on its bearing, followShadow): HUSK_H over the tangent of the light's height. Never under SHADOW_REACH, so the
 * margin only widens; never past `depth`, the shadow camera's depth (far − near), since a shadow is drawn only where the
 * caster's top and the ground it darkens are both inside that camera's depth, and they lie on one light ray. A light at
 * or under the horizon: `depth`. Pure arithmetic: it runs in the sky handler.
 */
export function shadowReach(dir: Readonly<Sky['sunDir']>, depth: number): number {
  const fall = dir.y > 0 ? (HUSK_H * Math.sqrt(dir.x * dir.x + dir.z * dir.z)) / dir.y : Infinity;
  return Math.max(SHADOW_REACH, Math.min(fall, depth));
}

// ---- end of the update path

import * as THREE from 'three';
import { makeAware, type GroundAhead } from '../gfx/aware';
import { FOG_TAIL } from '../gfx/fogFirst';
import type { Surfaces } from '../gfx/surfaces';
import { canyonAware } from '../maze/stone';
import type { Sky } from '../sky';
import { HUSK_ATTRS, huskHears, huskMaterials } from './materials';
import { HUSK_H } from './pure/frame';
import { crackGain } from './pure/glow';
import { JOINT_LEN, POSED_FLOATS, composeJoints, restJoints } from './pure/joints';
import { P } from './pure/motion';
import { huskShape, huskSpheres } from './shape';

// The herd (stage 5, H1): every Husk of a run in five instanced meshes, the stone, the root, the core, the halo and the
// rag (stage 4 of the forgotten names: each Husk's rag in its person's colour, the slot's instance colour, casting nothing),
// so the Husks cost 5 draws and 2 shadow draws however many are out. Each slot's matrix carries its figure's size. A figure is a slot: its matrix (a turn of its yaw at
// its feet), its pulse (aCore) and its pose (lane huskrig): row n of the herd's joint texture, the 13 parts' transforms
// (pure/joints.ts composeJoints of the figure's packed pose; the rest pose, identity, with none), which every program
// fetches by the vertex's part and gl_InstanceID before the instance matrix (materials.ts HUSK_JOINTS). The slots are
// written from the figures at render time (H15): three's render() calls scene.updateMatrixWorld() before projectObject
// uploads the instance data (objects.update), so the root's updateMatrixWorld, overridden once at build, syncs there, and
// a figure hidden or moved anywhere in the frame's update is drawn as it is on that frame's own render, the shadow pass
// included.
//
// The joint texture is the herd's own, but its uniform is the session's: the five materials, shared by every herd (the
// game's, the probe's, the exhibits'), read one uJoints object (HuskMaterials.joints), and each sync points it at this
// herd's texture. That holds because exactly one herd is drawn a render() and three uploads a material's uniforms at its
// first draw in each render() (WebGLRenderer.setProgram: the material id it last drew is reset as each render() ends).
// Two herds in one scene would both sync before any draw, the last one's texture for both: in dev that throws
// (oneHerdIn). A posed figure's height is its pose's alone (its sink and bob): its matrix stands it on the floor and
// bodyY is not read; with no pose the matrix carries bodyY, as before.
//
// Ownership: the five geometries are this herd's own, holding the session's shape's index and attribute objects
// (huskShape, never disposed), so the vertices go up once a session; the instance attributes are this herd's; the
// materials and their sets are the session's (huskMaterials). The owner takes `root` out of the scene, then calls
// dispose(), which lets go of the shape's objects before freeing its own (the face layer's pattern, people.ts), so
// neither another live herd nor the next run's loses them. A herd freed instead with its scene (disposeObjects) frees the
// shape's buffers and the session's materials on the GPU, and so would anything else drawing the session's shape; the next
// draw puts them back, at the cost of uploading them again.
//
// Uploads: the two written attributes carry no update range, only needsUpdate. three then sends each one's whole array
// in one bufferSubData (updateRanges.length === 0), with no sort; its own range list allocates (clearUpdateRanges drops
// the array's backing store, addUpdateRange makes an object), so the update path touches none. The joint texture is the
// same: three 0.187's texture ranges allocate too (addUpdateRange makes an object, and the upload sorts them with a new
// closure), so it goes up whole, one texSubImage2D of capacity × JOINT_LEN · 3 RGBA32F texels (57,408 bytes at the
// pool's 92), only on a sync that packs a figure. (three's own upload makes a short array and string each time, its
// texture cache key: that is three's, not the update path's.)
//
// The cull (Task 9 round 2): a slot is packed only for a figure that could be seen, or whose shadow could. One wholly
// under the floor is not: with no pose, bodyY + HUSK_H ≤ 0 (the rise's first few hundredths, the bench's paused ones);
// with one, every part's sphere (huskSpheres) under the floor where the pose puts it (its sink and its bob). Nor is one past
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

/**
 * What the herd reads of a figure each frame (Task 9 makes HuskMesh one). With a pose it reads shown, x, z, yaw, core and
 * pose: armL, armR and clock are no longer read (lane huskrig), and bodyY only with no pose.
 */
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
  /** Its height as a share of the figure's, its person's build (people/husks.ts' look): the slot's scale about its feet. 1 when absent. */
  readonly size?: number;
  /** Its rag's colour, 0xRRGGBB (its person's): the rag's instance colour. NO_RAG when absent. */
  readonly rag?: number;
}

/** The rag of a Husk with no person: plain grey cloth (people/husks.ts' NO_LOOK.rag). */
export const NO_RAG = 0x5e5a52;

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
/**
 * The highest a posed figure stands over its feet: 3.35 m, the motion's arms up in the burn (herd.test measures it over
 * every state, gait, speed and crossfade, by the shape's part spheres), with room. HUSK_H (2.6) is the rest figure's.
 * It sets the shadow's reach and the spill.
 */
export const FIGURE_H = 3.5;
/** The farthest a Husk's shadow falls from its feet: FIGURE_H under the lowest light that casts (scene.ts's 10°). About 19.85 m. */
export const SHADOW_REACH = FIGURE_H / Math.tan(THREE.MathUtils.degToRad(10));
/**
 * Room round a figure's feet: the posed figure's farthest reach under POSE_LIMITS, down its joint chain from the pelvis,
 * which the pose's fwd moves up to 1 m off its root (herd.test's bound). The rest figure's widest is under 1 m.
 */
export const FIGURE_R = 3.7;
/** The tangent of half the widest vertical field of view any camera in the game takes (CULL_FOV): 1. */
const CULL_HALF_TAN = Math.tan(THREE.MathUtils.degToRad(CULL_FOV / 2));
/**
 * The view cull's least shadow margin: a figure this near the eye, or this near the cone's edge, could cast into view.
 * About 23.55 m (16.75 m before lane huskrig's pose). It covers the core light too (CORE_RANGE is under SHADOW_REACH). A lower light (shadowReach) and the
 * camera's spill only widen it.
 */
export const VIEW_MARGIN = SHADOW_REACH + FIGURE_R;

/**
 * The cull's radius round the eye, on the ground, under `fog`. Past the fog's reach in view depth everything is the
 * fog's colour: FogExp2's tail ends at FOG_TAIL.to / density, a Fog at far. So nothing is seen past reach / VIEW_EDGE,
 * and a figure past that by its shadow's reach and its own room is unseen, shadow and all. Infinity with no fog, or
 * a FogExp2 of density 0. About 106 m on the night (reach 34.85 m). Pure arithmetic: it runs in the sync.
 */
export function cullReach(fog: THREE.Fog | THREE.FogExp2 | null): number {
  if (fog === null) return Infinity;
  const reach = (fog as THREE.FogExp2).isFogExp2 ? FOG_TAIL.to / (fog as THREE.FogExp2).density : (fog as THREE.Fog).far;
  return reach / VIEW_EDGE + SHADOW_REACH + FIGURE_R;
}

/** The attributes a herd's geometry holds of its own: the instance's. Every other one is the shape's. */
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
  /** Named HERD_NAME: the stone, root, core, halo and rag meshes ('husks:stone' …), its Aware (huskHears) and the canyon's. */
  readonly root: THREE.Group;
  readonly capacity: number;
  /**
   * Run after each render-time sync, in the same updateMatrixWorld: the pool's lights (Task 9). Set once by the owner.
   * A light moved here reaches this render only if it is walked after the herd's root, or updates its own matrixWorld here.
   */
  onSync: (() => void) | null = null;

  /**
   * The slots' poses: row n is slot n's 13 parts' transforms, JOINT_LEN · 3 RGBA float texels (pure/joints.ts' rows of
   * [R | t]), capacity rows. Made once, at build, every row the rest; sent whole on a sync that packs a figure.
   */
  readonly joints: THREE.DataTexture;

  private readonly figures: () => readonly HerdFigure[];
  /** The stone, the root, the core, the halo and the rag. */
  private readonly meshes: readonly THREE.InstancedMesh[];
  /** The five meshes' one instanceMatrix, aCore and the joint texture's floats: what the slots are. */
  private readonly matrix: Float32Array;
  private readonly core: Float32Array;
  private readonly rows: Float32Array;
  /** The rag's instance colours, three floats a slot (linear, as three's setColorAt writes them). */
  private readonly tints: Float32Array;
  /** The one colour the sync converts each rag's hex through: made once. */
  private readonly tint = new THREE.Color();
  /** The attributes the herd writes: the matrix, aCore and the rag's instance colour. */
  private readonly uploads: readonly THREE.BufferAttribute[];
  /** The materials' one uJoints (HuskMaterials.joints), which each sync points at this herd's texture. */
  private readonly uJoints: { value: THREE.Texture | null };
  /** The shape's part spheres (huskSpheres), for the posed floor cull. */
  private readonly spheres: Float32Array;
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
    const core = dynamic(new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1));
    const instanced = [[HUSK_ATTRS.core, core]] as const;
    // The joint texture: a row a slot (one at least, so a herd of none still makes a texture GL takes), every row the rest.
    const height = Math.max(1, capacity), rows = new Float32Array(height * POSED_FLOATS);
    for (let i = 0; i < height; i++) restJoints(rows, i * POSED_FLOATS);
    const joints = new THREE.DataTexture(rows, JOINT_LEN * 3, height, THREE.RGBAFormat, THREE.FloatType);
    joints.magFilter = joints.minFilter = THREE.NearestFilter;
    joints.generateMipmaps = false;
    joints.flipY = false;
    joints.name = `${HERD_NAME}:joints`;
    joints.needsUpdate = true; // its first draw (the warm's) allocates it and sends the rest rows
    const mesh = (part: keyof typeof shape, material: THREE.Material, casts: boolean): THREE.InstancedMesh => {
      const x = new THREE.InstancedMesh(own(shape[part], instanced), material, capacity);
      x.instanceMatrix = instanceMatrix;
      x.count = 0;
      x.name = `${HERD_NAME}:${part}`;
      x.frustumCulled = false; // H12: never culled, so a Husk in view is drawn on the first render whatever its bounds
      x.castShadow = x.receiveShadow = casts;
      if (casts) x.customDepthMaterial = m.depth; // the rig in the depth too, so the moon's shadow walks with the figure
      return x;
    };
    const halo = mesh('halo', m.halo, false);
    halo.renderOrder = HALO_ORDER;
    // The rag: tinted by three's instance colour (made here, so its program is the one built at the run's first compile).
    const rag = mesh('rag', m.rag, false);
    const tints = dynamic(new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3));
    rag.instanceColor = tints;
    this.meshes = [mesh('stone', m.stone, true), mesh('root', m.root, true), mesh('core', m.core, false), halo, rag];
    this.matrix = instanceMatrix.array as Float32Array;
    this.core = core.array as Float32Array;
    this.tints = tints.array as Float32Array;
    this.uploads = [instanceMatrix, core, tints];
    this.joints = joints;
    this.rows = rows;
    this.uJoints = m.joints;
    this.spheres = huskSpheres();
    // The joint texture goes with the stone mesh: the herd's own dispose(), or disposeObjects on a scene the herd still
    // stands in (stage 2's S6 path), which frees every mesh it walks and never reads a uniform. The materials' uJoints
    // lets go of it if it still points at it.
    const uJoints = m.joints;
    this.meshes[0].addEventListener('dispose', () => {
      joints.dispose();
      if (uJoints.value === joints) uJoints.value = null;
    });
    const root = new THREE.Group();
    root.name = HERD_NAME;
    root.userData.joints = joints; // for what holds only the root (the pool's tests, a tool): the herd's joint texture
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
   * Frees what is the herd's own: its five geometries, with aCore, the instance matrix and the rag's colours (three's InstancedMesh dispose)
   * and the joint texture (with the stone mesh), which the materials' uJoints lets go of if it still points at it. Each geometry lets go of the
   * shape's index and attributes first: the renderer frees all a geometry still holds when it is disposed
   * (WebGLGeometries). Never the materials or their sets. The owner takes `root` out of the scene first. A second call
   * does nothing.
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
   * The shown figures that could be seen (the cull: within cullReach of the eye last heard, then in the view cone or its
   * margin: the shadow's reach, FIGURE_R and the spill, then above the floor), in order, packed into slots 0..n−1; count
   * n on all five. A posed figure's row is composeJoints of its pose (read where it lies, the motion's own array), an
   * unposed one's the rest. The materials' uJoints points at this herd's texture, a count of 0 too, so a warm draw binds
   * it. It reads only the figures, the eye and sky last heard and the scene's fog (no clock of its own), so it is
   * idempotent. Allocates nothing (nor does three's upload of the attributes: no range).
   */
  sync(figures: readonly HerdFigure[]): void {
    const scene = this.sceneOf();
    if (import.meta.env.DEV && scene !== null) oneHerdIn(scene, this.root);
    this.uJoints.value = this.joints;
    const r = this.eyeHeard ? cullReach(this.fogOf(scene)) : Infinity, r2 = r * r;
    const ax = this.aheadX, az = this.aheadZ, t = this.halfTan, m = this.shadowM + FIGURE_R + this.spillM;
    let n = 0;
    for (let i = 0; i < figures.length && n < this.capacity; i++) {
      const f = figures[i], pose = f.pose;
      if (!f.shown || (pose === undefined && f.bodyY + HUSK_H * (f.size ?? 1) <= 0)) continue;
      const dx = f.x - this.eyeX, dz = f.z - this.eyeZ;
      if (dx * dx + dz * dz > r2) continue;
      if (!inViewCone(dx, dz, ax, az, t, m)) continue;
      const at = n * POSED_FLOATS;
      if (pose === undefined) restJoints(this.rows, at);
      else {
        composeJoints(pose, 0, this.rows, at);
        if (posedTop(this.rows, at, this.spheres) <= 0) continue; // wholly under the floor: its row is the next one's
      }
      this.write(n, f);
      n++;
    }
    this.n = n;
    for (let k = 0; k < this.meshes.length; k++) this.meshes[k].count = n;
    if (n === 0) return; // nothing drawn: nothing to upload
    for (let k = 0; k < this.uploads.length; k++) this.mark(this.uploads[k]);
    this.joints.needsUpdate = true; // the whole texture, on the next draw that binds it
  }

  /** The scene the root stands in: null out of any. */
  private sceneOf(): THREE.Scene | null {
    let o = this.root.parent;
    while (o !== null && !(o as THREE.Scene).isScene) o = o.parent;
    return o as THREE.Scene | null;
  }

  /** The fog of `scene`, the one the root stands in: null with none, or out of any scene. */
  private fogOf(scene: THREE.Scene | null): THREE.Fog | THREE.FogExp2 | null {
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

  /**
   * Slot `n` from figure `f`: a turn of its yaw about y at its feet (at bodyY with no pose; on the floor with one, whose
   * sink and bob lower it), scaled by its size about them; its core, clamped to 0..1, times its pose's crackGain; and its
   * rag's colour. Its row is written already.
   */
  private write(n: number, f: HerdFigure): void {
    const k = f.size ?? 1, c = Math.cos(f.yaw) * k, s = Math.sin(f.yaw) * k, m = this.matrix, o = n * 16;
    // makeRotationY(yaw) times the size's sixteen floats, column by column, then the translation.
    m[o] = c; m[o + 1] = 0; m[o + 2] = -s; m[o + 3] = 0;
    m[o + 4] = 0; m[o + 5] = k; m[o + 6] = 0; m[o + 7] = 0;
    m[o + 8] = s; m[o + 9] = 0; m[o + 10] = c; m[o + 11] = 0;
    const pose = f.pose;
    m[o + 12] = f.x; m[o + 13] = pose === undefined ? f.bodyY : 0; m[o + 14] = f.z; m[o + 15] = 1;
    this.core[n] = Math.min(1, Math.max(0, f.core)) * (pose === undefined ? 1 : crackGain(pose[P.crack]));
    this.tint.setHex(f.rag ?? NO_RAG).toArray(this.tints, n * 3);
  }

  /** The whole array goes up on the next render, whatever the count; the version up. Twice in a frame, still one upload. */
  private mark(a: THREE.BufferAttribute): void {
    a.needsUpdate = true;
  }
}

/**
 * The highest any part of a posed figure stands over its feet: each part's sphere (huskSpheres' four floats a part) where
 * its transform in `rows` at `at` (composeJoints' twelve floats a part) puts the centre, plus its radius.
 */
function posedTop(rows: Float32Array, at: number, sp: Float32Array): number {
  let top = -Infinity;
  for (let k = 0; k < JOINT_LEN; k++) {
    const o = at + k * 12, c = k * 4;
    const y = rows[o + 4] * sp[c] + rows[o + 5] * sp[c + 1] + rows[o + 6] * sp[c + 2] + rows[o + 7] + sp[c + 3];
    if (y > top) top = y;
  }
  return top;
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
 * anything from the floor up to FIGURE_H, where a shadow lands or a Husk stands. Pitched, the view's bottom corners (its
 * top ones, looking up) meet those heights wider than the cone, and the more so the steeper it looks; the farthest is
 * looking straight down (or up), at the widest vertical fov a camera takes (CULL_FOV). There the view's floor is a
 * rectangle round the point under the eye, and its corner behind the eye lies CULL_HALF_TAN drops back and halfTan drops
 * across, the drop being the eye's height over the floor (or, looking up, under FIGURE_H). The spill is that corner's
 * distance from the cone: off the edge ray, or from the eye when it lies behind the ray's start. Pure arithmetic: it
 * runs in the eye handler.
 *
 * `eyeY` is the camera's height over y = 0, not over the ground under it. Ground rising ahead overestimates the spill,
 * which is safe; only ground falling away under y = 0 could underestimate it, and today the only such ground is the
 * ending's slope, which has no Husks. If Husks ever share a scene with that slope, revisit this.
 */
export function spill(eyeY: number, halfTan: number): number {
  const drop = Math.max(eyeY, FIGURE_H - eyeY), t2 = halfTan * halfTan, T = CULL_HALF_TAN;
  return drop * (t2 >= T ? (halfTan * (1 + T)) / Math.sqrt(1 + t2) : Math.sqrt(t2 + T * T));
}

/**
 * How far a Husk's shadow can fall from its feet under a light toward `dir` (the sky's sunDir: the shadow-casting light
 * stands on its bearing, followShadow): FIGURE_H over the tangent of the light's height. Never under SHADOW_REACH, so the
 * margin only widens; never past `depth`, the shadow camera's depth (far − near), since a shadow is drawn only where the
 * caster's top and the ground it darkens are both inside that camera's depth, and they lie on one light ray. A light at
 * or under the horizon: `depth`. Pure arithmetic: it runs in the sky handler.
 */
export function shadowReach(dir: Readonly<Sky['sunDir']>, depth: number): number {
  const fall = dir.y > 0 ? (FIGURE_H * Math.sqrt(dir.x * dir.x + dir.z * dir.z)) / dir.y : Infinity;
  return Math.max(SHADOW_REACH, Math.min(fall, depth));
}

// ---- end of the update path

/** Where the scene keeps the root of the herd that last synced in it (oneHerdIn). */
const HELD = 'huskHerd';

/**
 * Dev only (the sync calls it under import.meta.env.DEV): throws if `root`'s scene holds another herd's root, live. The
 * five materials read one uJoints, which each herd's sync points at its own texture, and every herd in a scene syncs in
 * one render's scene.updateMatrixWorld before any draw, so the last would draw for all. The scene keeps the root of the
 * herd that last synced in it (userData); that one counts only while it still stands in the scene.
 */
function oneHerdIn(scene: THREE.Scene, root: THREE.Object3D): void {
  const held = scene.userData[HELD] as THREE.Object3D | undefined;
  if (held !== undefined && held !== root) {
    let o: THREE.Object3D | null = held.parent;
    while (o !== null && o !== scene) o = o.parent;
    if (o === scene) throw new Error(`two Husk herds in one scene ('${scene.name}'): one render draws one herd (HuskMaterials.joints)`);
  }
  scene.userData[HELD] = root;
}

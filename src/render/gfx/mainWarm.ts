import * as THREE from 'three';
import { targetKind, twinOf } from './finishPasses';
import { WARM_LAYER, lightsState } from './shadowWarm';

// The main pass's warm draw (jank-yard). compileAsync links a program, but on Chrome's Metal backend (ANGLE) a
// program's Metal library is compiled, and its render pipeline built, only at its first draw: on a cold driver the
// yard's first frame waited 600-900 ms on them (task-jankyard-report). So a run's build ends with one real draw of the
// scene (gfx/finish, at the end of the build's task) that the main pass alone sees: one mesh of each kind not yet drawn
// (mainKind), shown and unculled, into a 1 x 1 twin of the scene target (its formats, samples and attachments: what a
// pipeline is built for, finishPasses' targetKind), or into one pixel of the canvas on the direct route. The lights are the
// frame's own, as the shadow warm has them, so every program's key is the frame's; the shadow pass does not run in it
// (that is the shadow warm's, gfx/shadowWarm). A round trip after it (getError) waits for the GPU process to have built
// it all, so none of it lands in the first frame. Everything it changes is put back exactly as it was. The draw is a
// renderer.render, so it counts a frame (info.render.frame), as the shadow warm does: never set back, as three updates
// a geometry, an instance buffer and a skeleton once a frame number. What it has warmed is kept per kind of target drawn
// into (targetKind, or the canvas): a pipeline is built for a target's samples and formats, so a draw warmed into
// Medium's 1-sample scene target is new for High's 4-sample one (switchfix). A session has at most three: the canvas
// and the scene target at either sample count. A pipeline once built stays built, so going back warms nothing twice.
// Every draw but a raw shader's is kept per lights state too (lightsState: the counts three keys every program by but
// a RawShaderMaterial's). After a change in them (a run with fewer Husk lights, the shadows on or off) every program
// three looks up is new, linked at that draw: a lit one's (a standard material, say) at its next draw, for the change
// alone; an unlit one's (basic, points, a sprite, a shader material without lights) at its next lookup for any other
// reason, a move between the canvas and the scene target (Low's direct route and the passes) or a draw for another
// kind of object than its last. So a run after it warms every kind again (lightkey), and the warm draw does what the
// frame's would: it links what three looks up, and nothing else. A lit draw's record is so backed by its program for
// those lights, which three looked up at the warm draw. An unlit one's is not: three drew it with the program it held,
// linked under the counts before, and looks it up under the new ones only once that program moves (to the other
// target's, say), so a switch back would link in the frame (review 2, I2). So an unlit draw's record keeps, for each of
// its materials, the programs three held for it at the warm draw (heldBy): the one before it, and the one it drew with
// at each of its draws; the draw is new again once three holds another, and the warm draw, not the frame, takes the
// lookup the move brings back. The one before stands, as the warm left three a variant of it for the target
// (getProgramVariant's cache), so a draw into the target from it looks nothing up. The lights state and the programs
// held are read only when the warm asks (kinds, warm), never in a frame's draw.

/** What three draws with a program of its own: a mesh (skinned and instanced too), points, a line, a sprite. */
type Drawable = THREE.Mesh | THREE.Points | THREE.Line | THREE.Sprite;

const drawable = (o: THREE.Object3D): o is Drawable =>
  (o as THREE.Mesh).isMesh === true || (o as THREE.Points).isPoints === true || (o as THREE.Line).isLine === true || (o as THREE.Sprite).isSprite === true;

/**
 * An instanced mesh with no room for an instance (capacity 0: render/base/trees sizes a shape's meshes by its trees,
 * which can be none). It can never draw anything, so it is no draw of its kind, and is never marked warmed: given room
 * (a new instance buffer), it is new.
 */
const roomless = (o: THREE.Object3D): boolean => (o as THREE.InstancedMesh).isInstancedMesh === true && (o as THREE.InstancedMesh).instanceMatrix.count === 0;

/** A geometry's vertex layout: each attribute's name, size, format, normalisation, interleaving and step, and its morphs. */
function layout(g: THREE.BufferGeometry): string {
  const out: string[] = [];
  for (const [name, a] of Object.entries(g.attributes)) {
    const x = a as THREE.BufferAttribute & Partial<THREE.InterleavedBufferAttribute> & { isInstancedBufferAttribute?: boolean };
    const array = x.isInterleavedBufferAttribute ? x.data!.array : x.array;
    const step = x.isInstancedBufferAttribute === true || (x.data as Partial<THREE.InstancedInterleavedBuffer> | undefined)?.meshPerAttribute !== undefined;
    out.push([name, x.itemSize, array.constructor.name, x.normalized, x.isInterleavedBufferAttribute ? x.data!.stride : '', step].join(':'));
  }
  out.sort();
  return `${out.join(',')}|${Object.keys(g.morphAttributes).sort().join('+')}`;
}

/**
 * What a draw's main-pass program and pipeline depend on, as a key, beyond the lights (lightsState, for every draw but a
 * raw shader's) and the target drawn into:
 * what it is (a mesh, points, a line, line segments, a sprite), instancing (and instance colours), skinning, its
 * materials (each its own program's key, side, blending and writes) and its geometry's vertex layout. Draws of one kind
 * share their program and pipeline; a warm draw builds one of each.
 */
export function mainKind(o: Drawable): string {
  const i = o as Partial<THREE.InstancedMesh>;
  const materials = Array.isArray(o.material) ? o.material : [o.material];
  const what = (o as THREE.Sprite).isSprite ? 'sprite' : (o as THREE.Points).isPoints ? 'points'
    : (o as THREE.LineSegments).isLineSegments ? 'segments' : (o as THREE.Line).isLine ? 'line' : 'mesh';
  return [
    what, i.isInstancedMesh === true, !!i.instanceColor, (o as Partial<THREE.SkinnedMesh>).isSkinnedMesh === true,
    materials.map((m) => m.uuid).join('+'), layout(o.geometry),
  ].join(' ');
}

/** Whether `o` and every ancestor of it are shown. */
function shown(o: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p !== null; p = p.parent) if (!p.visible) return false;
  return true;
}

/**
 * Whether `o`'s program key holds the lights state (lightsState), so a draw under a new one may link: one of its
 * materials is not a raw shader material. three 0.187's WebGLPrograms.getProgramCacheKey keys the counts and the shadow
 * map's switch into every other program, lit or not (`if ( parameters.isRawShaderMaterial === false ) {
 * getProgramCacheKeyParameters( array, parameters ); getProgramCacheKeyBooleans( array, parameters ); ...`). A lit one
 * (materialNeedsLights) is looked up again for a new state alone (setProgram's `if ( materialProperties.needsLights && (
 * materialProperties.lightsStateVersion !== lights.state.version ) )`); any other at its next lookup for another reason,
 * under the lights then: a move between the canvas and a render target (getProgramVariant, by `currentProgram.id + ',' +
 * colorSpace + ',' + toneMapping`), a draw for another kind of object than its last.
 */
function keyedByLights(o: Drawable): boolean {
  return Array.isArray(o.material) ? o.material.some(notRaw) : notRaw(o.material);
}

const notRaw = (m: THREE.Material): boolean => (m as Partial<THREE.RawShaderMaterial>).isRawShaderMaterial !== true;

/** The material flags three's materialNeedsLights reads. */
type MaterialFlags = Partial<THREE.MeshLambertMaterial & THREE.MeshToonMaterial & THREE.MeshPhongMaterial & THREE.MeshStandardMaterial & THREE.ShadowMaterial & THREE.ShaderMaterial>;

/**
 * Whether three looks `m` up again for a new lights state alone, as WebGLRenderer's materialNeedsLights has it (`return
 * material.isMeshLambertMaterial || material.isMeshToonMaterial || material.isMeshPhongMaterial ||
 * material.isMeshStandardMaterial || material.isShadowMaterial || ( material.isShaderMaterial && material.lights === true
 * );`): a lit material, whose warm draw under a new state links its program for it. Any other (not raw) is unlit.
 */
function needsLights(m: THREE.Material): boolean {
  const x = m as MaterialFlags;
  return x.isMeshLambertMaterial === true || x.isMeshToonMaterial === true || x.isMeshPhongMaterial === true || x.isMeshStandardMaterial === true
    || x.isShadowMaterial === true || (x.isShaderMaterial === true && x.lights === true);
}

/** Whether `m`'s record keeps the programs three held for it (Warmed.held): it is unlit, and not a raw shader. */
const unlit = (m: THREE.Material): boolean => notRaw(m) && !needsLights(m);

/**
 * The program three holds for `m` now (its properties' currentProgram), or undefined when it has drawn `m` never (or the
 * renderer is a stand-in with no properties). Asked of nothing three has not seen, so it makes no entry for it.
 */
function heldBy(renderer: THREE.WebGLRenderer, m: THREE.Material): object | undefined {
  const properties = renderer.properties as THREE.WebGLRenderer['properties'] | undefined;
  if (properties === undefined || !properties.has(m)) return undefined;
  return (properties.get(m) as { currentProgram?: object }).currentProgram;
}

/** What has been warmed into one kind of target (under one lights state): each draw, and for each unlit material its programs. */
interface Warmed {
  /** Each draw warmed, with the material it had. */
  draws: WeakMap<THREE.Object3D, THREE.Material | THREE.Material[]>;
  /** Each unlit material drawn (unlit), with the programs three held for it before and after a warm draw (heldBy). */
  held: WeakMap<THREE.Material, Set<object>>;
}

const materialsOf = (o: Drawable): THREE.Material[] => (Array.isArray(o.material) ? o.material : [o.material]);

/**
 * Whether `o` is new to `record`: not warmed into it with the material it has, or an unlit material of it holds a
 * program now that it held before or after none of the record's warm draws (heldBy): moved since, so a draw here would
 * look it up under the lights now.
 */
function isNew(renderer: THREE.WebGLRenderer, o: Drawable, record: Warmed): boolean {
  if (record.draws.get(o) !== o.material) return true;
  for (const m of materialsOf(o)) {
    if (!unlit(m)) continue;
    const now = heldBy(renderer, m);
    if (now !== undefined && record.held.get(m)?.has(now) !== true) return true;
  }
  return false;
}

/**
 * three's lookup of `o`'s programs under the lights `camera` sees in `scene` now, for the render target set: its
 * renderer.compile, in the form that compiles an object for a scene it is in (the scene's lights, fog and environment),
 * for `o` alone. Its children are set aside for it, so no other draw's material is pointed at another program; each
 * is put back, whether the compile throws or not. A program three holds none of for those lights is linked here.
 */
function lookUpAlone(renderer: THREE.WebGLRenderer, o: Drawable, camera: THREE.Camera, scene: THREE.Scene): void {
  const children = o.children;
  o.children = [];
  try {
    renderer.compile(o, camera, scene);
  } finally {
    o.children = children;
  }
}

/** The program three holds for each unlit material of `draws` now (heldBy). */
function programsHeld(renderer: THREE.WebGLRenderer, draws: Iterable<Drawable>): Map<THREE.Material, object | undefined> {
  const out = new Map<THREE.Material, object | undefined>();
  for (const o of draws) for (const m of materialsOf(o)) if (unlit(m) && !out.has(m)) out.set(m, heldBy(renderer, m));
  return out;
}

/** What the warm draw changes on one object, as it was. */
interface Kept {
  visible: boolean;
  frustumCulled: boolean;
  mask: number;
}

/** Draws the main pass once with one draw of each new kind, and puts everything back. One per Finish, for the session. */
export class MainWarm {
  /**
   * Each draw a warm draw has warmed (drawn, or of a kind drawn), with the material it had, by the kind of target it was
   * warmed into, and but for a raw shader's the lights state it was warmed under (recordOf): its program and pipeline for
   * those stand.
   */
  private warmed = new Map<string, Warmed>();
  /** The 1 x 1 twin of the scene target, made on the first warm draw on the passes route, and the kind it twins. */
  private twin: THREE.WebGLRenderTarget | null = null;
  private twinKind = '';
  private queued = false;

  /** One round trip covers all warm draws issued on this context since the previous wait. */
  waitForDraws(renderer: THREE.WebGLRenderer): void {
    if (!this.queued) return;
    renderer.getContext().getError();
    this.queued = false;
  }

  /**
   * The kinds (mainKind) of the draws new for `into` (a scene target, or null for the canvas: as warm's) since the last
   * warm draw into a target of its kind (and but for a raw shader's, under the lights `camera` sees now: lightsState), in
   * the scene's order; and a draw whose unlit material three holds another program for since (isNew).
   */
  kinds(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, into: THREE.WebGLRenderTarget | null): string[] {
    const out: string[] = [];
    const warmed = this.records(renderer, scene, camera, into);
    scene.traverse((o) => {
      if (!drawable(o) || roomless(o) || !isNew(renderer, o, warmed(o))) return;
      const kind = mainKind(o);
      if (!out.includes(kind)) out.push(kind);
    });
    return out;
  }

  /**
   * The warm draw of `scene` seen by `camera`, when some draw is new since the last: true when it drew. `into`: the
   * scene target the frames draw into (its 1 x 1 twin is drawn into), or null on the direct route (the canvas, scissored
   * to one pixel); what is new is what is new for its kind of target and the lights (kinds). Each new kind's first draw (in the scene's order; never one with no room for an instance: roomless)
   * is shown, unculled, on WARM_LAYER, with at least one instance and a draw range; the camera sees WARM_LAYER alone, the frame's lights are put on it too
   * (those on a layer the camera sees: lightsState), a light hidden stays hidden, and the shadow map is not drawn. Each
   * unlit material's program is noted at each of its draws (an onAfterRender of the first's), with the one three held
   * before. All of it is put back, the render target, the scissor, the hooks and the shadow map's
   * switches too, whether the draw throws or not; one that throws warms nothing. With `kind` (mainKind), that kind alone
   * is drawn and marked, if it is new: a step of the warm in play, a kind a step (gfx/finish, jtidy). With `lookUp`,
   * each first draw with an unlit material is looked up under the draw's lights first (lookUpAlone), so three draws it
   * with the program those lights key, not the one it held: a step while the frames draw other lights than the warm's
   * (gfx/finish's shadow switch held, shadowswitch). Its record keeps both, the one held before and the one drawn, so a
   * later lookup to either (a compile, or the switch back) draws a program drawn already. A build and a standalone
   * draw wait for the GPU process. With `wait` false, the draw shares the last step's round trip on this same context.
   */
  warm(
    renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, into: THREE.WebGLRenderTarget | null,
    kind?: string, lookUp = false, wait = true,
  ): boolean {
    const firsts = new Map<string, Drawable>();
    const all: Drawable[] = [];
    const lights: THREE.Light[] = [];
    const hiddenLights: THREE.Light[] = [];
    const warmed = this.records(renderer, scene, camera, into); // the frame's lights, before anything is changed
    scene.traverse((o) => {
      if (drawable(o)) {
        if (roomless(o) || !isNew(renderer, o, warmed(o))) return;
        const its = mainKind(o);
        if (kind !== undefined && its !== kind) return;
        all.push(o);
        if (!firsts.has(its)) firsts.set(its, o);
      } else if ((o as THREE.Light).isLight) {
        lights.push(o as THREE.Light);
        if (!shown(o)) hiddenLights.push(o as THREE.Light); // asked before any ancestor is shown
      }
    });
    if (firsts.size === 0) return false; // every kind's program and pipeline stand
    const kept = new Map<THREE.Object3D, Kept>();
    const keep = (o: THREE.Object3D): void => {
      if (!kept.has(o)) kept.set(o, { visible: o.visible, frustumCulled: o.frustumCulled, mask: o.layers.mask });
    };
    const counts = new Map<THREE.InstancedMesh, number>();
    const ranges = new Map<THREE.BufferGeometry, number>();
    const hooks = new Map<THREE.Object3D, THREE.Object3D['onBeforeRender']>();
    const afters = new Map<THREE.Object3D, THREE.Object3D['onAfterRender']>();
    const drawnWith: [THREE.Material, object][] = []; // each unlit material the draw drew, with the program three drew it with
    const instances = new Map<THREE.InstancedBufferGeometry, number>();
    const cameraMask = camera.layers.mask;
    const before = renderer.getRenderTarget();
    const shadowMap = renderer.shadowMap, autoUpdate = shadowMap.autoUpdate, needsUpdate = shadowMap.needsUpdate;
    const scissorTest = renderer.getScissorTest();
    const scissor = renderer.getScissor(new THREE.Vector4());
    try {
      for (const o of firsts.values()) {
        keep(o);
        o.frustumCulled = false;
        o.layers.enable(WARM_LAYER);
        for (let p: THREE.Object3D | null = o; p !== null; p = p.parent) {
          if (p.visible) continue;
          keep(p);
          p.visible = true;
        }
        // three draws nothing, so builds nothing, for an instanced mesh of none, an empty range or no instances. The
        // instance is given at the draw, after the draw's own hook, as what it draws may be counted within the render:
        // the Husk herd counts its figures in its own updateMatrixWorld (none on day 1's afternoon), the grass its
        // reach in its hook.
        const im = o as THREE.InstancedMesh;
        if (im.isInstancedMesh && !counts.has(im)) counts.set(im, im.count);
        const g = o.geometry;
        if (g.drawRange.count === 0 && !ranges.has(g)) {
          ranges.set(g, 0);
          g.drawRange.count = Infinity;
        }
        const ig = g as THREE.InstancedBufferGeometry;
        if (ig.isInstancedBufferGeometry && !instances.has(ig)) instances.set(ig, ig.instanceCount);
        if ((im.isInstancedMesh || ig.isInstancedBufferGeometry) && !hooks.has(o)) {
          const own = o.onBeforeRender;
          hooks.set(o, own);
          o.onBeforeRender = function (...args) {
            own.apply(this, args);
            if (im.isInstancedMesh && im.count === 0) im.count = 1;
            if (ig.isInstancedBufferGeometry && ig.instanceCount === 0) ig.instanceCount = 1;
          };
        }
        // An unlit material shared by kinds three draws it differently for (an instanced mesh and a plain one) holds the
        // program of whichever was drawn last, the frame's last or the warm's: each is kept, at its draw.
        if (materialsOf(o).some(unlit) && !afters.has(o)) {
          const own = o.onAfterRender;
          afters.set(o, own);
          o.onAfterRender = function (r, s, c, g, material, group) {
            own.call(this, r, s, c, g, material, group);
            const program = unlit(material) ? heldBy(renderer, material) : undefined;
            if (program !== undefined) drawnWith.push([material, program]);
          };
        }
      }
      for (const l of lights) {
        keep(l);
        if (l.layers.test(camera.layers)) l.layers.enable(WARM_LAYER); // the frame's lights, and no other (lightsState)
        else l.layers.disable(WARM_LAYER);
      }
      for (const l of hiddenLights) l.visible = false; // a light shown only now would change every program's key
      camera.layers.set(WARM_LAYER);
      shadowMap.autoUpdate = false;
      shadowMap.needsUpdate = false;
      if (into !== null) renderer.setRenderTarget(this.twinFor(into));
      else {
        renderer.setRenderTarget(null);
        renderer.setScissor(0, 0, 1, 1);
        renderer.setScissorTest(true);
      }
      const heldThen = programsHeld(renderer, firsts.values()); // before the draw: the warm leaves three a variant of each for here
      if (lookUp) for (const o of firsts.values()) if (materialsOf(o).some(unlit)) lookUpAlone(renderer, o, camera, scene);
      renderer.render(scene, camera);
      this.queued = true;
      if (wait) this.waitForDraws(renderer);
      for (const o of all) warmed(o).draws.set(o, o.material);
      const programsOf = new Map<THREE.Material, Set<object>>();
      for (const o of firsts.values()) {
        const record = warmed(o).held;
        for (const m of materialsOf(o)) {
          if (!unlit(m) || programsOf.has(m)) continue;
          let programs = record.get(m);
          if (programs === undefined) record.set(m, programs = new Set());
          programsOf.set(m, programs);
          const then = heldThen.get(m);
          if (then !== undefined) programs.add(then);
        }
      }
      for (const [m, program] of drawnWith) programsOf.get(m)?.add(program);
      return true;
    } finally {
      camera.layers.mask = cameraMask;
      for (const [o, k] of kept) {
        o.visible = k.visible;
        o.frustumCulled = k.frustumCulled;
        o.layers.mask = k.mask;
      }
      for (const [m, c] of counts) m.count = c;
      for (const [g, c] of ranges) g.drawRange.count = c;
      for (const [o, own] of hooks) o.onBeforeRender = own;
      for (const [o, own] of afters) o.onAfterRender = own;
      for (const [g, c] of instances) g.instanceCount = c;
      shadowMap.autoUpdate = autoUpdate;
      shadowMap.needsUpdate = needsUpdate;
      renderer.setScissor(scissor);
      renderer.setScissorTest(scissorTest);
      renderer.setRenderTarget(before);
    }
  }

  /**
   * After a restored context: the twin's GL objects went with the lost one, so it is dropped, not disposed; and so did
   * every program and pipeline, so the next warm draw draws every kind again, into any kind of target, under any lights.
   */
  drop(): void {
    this.queued = false;
    this.twin = null;
    this.twinKind = '';
    this.warmed = new Map();
  }

  /** Frees the twin (a run's end); the next warm draw makes it again. */
  free(): void {
    this.twin?.dispose();
    this.twin = null;
    this.twinKind = '';
  }

  /**
   * Each draw's record for `into` (as recordOf's), for the lights `camera` sees in `scene` now: the lights state's, but
   * for a draw whose materials are all raw shaders (keyedByLights), the target's alone. The lights state is worked out
   * once, here.
   */
  private records(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, into: THREE.WebGLRenderTarget | null): (o: Drawable) => Warmed {
    const plain = this.recordOf(into, null), lights = this.recordOf(into, lightsState(renderer, scene, camera));
    return (o) => (keyedByLights(o) ? lights : plain);
  }

  /**
   * What has been warmed into targets of `into`'s kind (targetKind), or into the canvas (null): of the draws keyed by
   * the lights under the lights state `lights` (lightsState), or of the raw shaders' (null).
   */
  private recordOf(into: THREE.WebGLRenderTarget | null, lights: string | null): Warmed {
    const kind = `${into === null ? 'canvas' : targetKind(into)}${lights === null ? '' : ` lights ${lights}`}`;
    let record = this.warmed.get(kind);
    if (record === undefined) {
      record = { draws: new WeakMap(), held: new WeakMap() };
      this.warmed.set(kind, record);
    }
    return record;
  }

  /** The 1 x 1 twin of `of` (finishPasses' twinOf): its kind (targetKind), its formats, samples and attachments. */
  private twinFor(of: THREE.WebGLRenderTarget): THREE.WebGLRenderTarget {
    const kind = targetKind(of);
    if (this.twin !== null && this.twinKind === kind) return this.twin;
    this.twin?.dispose();
    this.twin = twinOf(of);
    this.twinKind = kind;
    return this.twin;
  }
}

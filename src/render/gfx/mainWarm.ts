import * as THREE from 'three';
import { targetKind, twinOf } from './finishPasses';
import { WARM_LAYER } from './shadowWarm';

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
// A draw whose program takes the lights (lit: a standard material, say) is kept per lights state too (lightsState: the
// counts three keys its program by): a change in them (a run with fewer Husk lights, the shadows on or off) makes every
// lit program new, linked at its next draw, so a run after it warms every lit kind again (lightkey). An unlit draw's
// program keeps no lights, so its record is the target's alone. A program once linked stays on its material, so a
// lights state warmed before warms nothing twice. The lights state is worked out only when the warm asks (kinds, warm),
// never in a frame's draw.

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
 * What a draw's main-pass program and pipeline depend on, as a key, beyond the lights (lightsState, for a lit draw) and
 * the target drawn into:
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

/** The light flags three's WebGLLights.setup tells the types apart by (a sun light is three's own, in none of its typings). */
type LightFlags = Partial<THREE.AmbientLight & THREE.LightProbe & THREE.DirectionalLight & THREE.SpotLight & THREE.RectAreaLight & THREE.PointLight & THREE.HemisphereLight> & { isSunLight?: boolean };

/**
 * The lights' part of a lit draw's program key, from the lights the frame draws, as three 0.187 has it:
 * - The frame's lights (WebGLRenderer): projectObject goes below no object hidden (`if ( object.visible === false )
 *   return;`) and takes a light on a layer the camera sees (`const visible = object.layers.test( camera.layers );`, then
 *   `} else if ( object.isLight ) { currentRenderState.pushLight( object ); if ( object.castShadow ) {
 *   currentRenderState.pushShadow( object ); }`), as compile's `targetScene.traverseVisible` does.
 * - WebGLLights.setup counts them by type, in its order (`if ( light.isAmbientLight ) ... else if ( light.isLightProbe )
 *   ... isSunLight ... isDirectionalLight ... isSpotLight ... isRectAreaLight ... isPointLight ... isHemisphereLight`: an
 *   ambient light is a colour, summed), with each type's casters (`if ( light.castShadow )`) and a spot's map
 *   (`if ( light.map )`); a change in any count is a new lights state (its `hash`, then `state.version = nextVersion ++`).
 * - WebGLPrograms.getParameters takes `numSunLights: lights.sun.length` to `numLightProbes: lights.numLightProbes` from
 *   them, and `shadowMapEnabled: renderer.shadowMap.enabled && shadows.length > 0`; getProgramCacheKeyParameters pushes
 *   the counts into the key in this order, getProgramCacheKeyBooleans the shadow map's switch.
 * A light's colour, intensity, distance, decay or place is a uniform, in no key. three's light probe grids
 * (numLightProbeGrids, which every program follows, lit or not) are left out: the game has none.
 */
export function lightsState(renderer: THREE.WebGLRenderer, scene: THREE.Object3D, camera: THREE.Camera): string {
  let suns = 0, dirs = 0, points = 0, spots = 0, spotMaps = 0, hemis = 0, rects = 0, probes = 0;
  let sunCasts = 0, dirCasts = 0, pointCasts = 0, spotCasts = 0, spotMapCasts = 0, casters = 0;
  scene.traverseVisible((o) => {
    if ((o as THREE.Light).isLight !== true || !o.layers.test(camera.layers)) return;
    const l = o as LightFlags, cast = o.castShadow;
    if (cast) casters++;
    if (l.isAmbientLight) return;
    if (l.isLightProbe) probes++;
    else if (l.isSunLight) {
      suns++;
      if (cast) sunCasts++;
    } else if (l.isDirectionalLight) {
      dirs++;
      if (cast) dirCasts++;
    } else if (l.isSpotLight) {
      spots++;
      if (l.map) {
        spotMaps++;
        if (cast) spotMapCasts++;
      }
      if (cast) spotCasts++;
    } else if (l.isRectAreaLight) rects++;
    else if (l.isPointLight) {
      points++;
      if (cast) pointCasts++;
    } else if (l.isHemisphereLight) hemis++;
  });
  const counts = [suns, dirs, points, spots, spotMaps, hemis, rects, sunCasts, dirCasts, pointCasts, spotCasts, spotMapCasts, probes];
  return `${counts.join()} ${renderer.shadowMap.enabled && casters > 0 ? 'shadows' : 'none'}`;
}

/** The material flags three's materialNeedsLights reads. */
type MaterialFlags = Partial<THREE.MeshLambertMaterial & THREE.MeshToonMaterial & THREE.MeshPhongMaterial & THREE.MeshStandardMaterial & THREE.ShadowMaterial & THREE.ShaderMaterial>;

/**
 * Whether `o`'s program takes the lights, so a new lights state makes it new: one of its materials does, by three's
 * WebGLRenderer.materialNeedsLights (`material.isMeshLambertMaterial || material.isMeshToonMaterial ||
 * material.isMeshPhongMaterial || material.isMeshStandardMaterial || material.isShadowMaterial || ( material.isShaderMaterial
 * && material.lights === true )`), and setProgram looks such a program up again for a new state alone
 * (`if ( materialProperties.needsLights && ( materialProperties.lightsStateVersion !== lights.state.version ) )`). Any
 * other keeps the program it was first linked with, whatever the lights since.
 */
function lit(o: Drawable): boolean {
  return Array.isArray(o.material) ? o.material.some(takesLights) : takesLights(o.material);
}

/** materialNeedsLights, as three has it (lit). */
function takesLights(m: THREE.Material): boolean {
  const x = m as MaterialFlags;
  return x.isMeshLambertMaterial === true || x.isMeshToonMaterial === true || x.isMeshPhongMaterial === true || x.isMeshStandardMaterial === true
    || x.isShadowMaterial === true || (x.isShaderMaterial === true && x.lights === true);
}

/** What has been warmed into one kind of target: each draw, with the material it had. */
type Warmed = WeakMap<THREE.Object3D, THREE.Material | THREE.Material[]>;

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
   * warmed into, and for a lit draw the lights state it was warmed under (recordOf): its program and pipeline for those
   * stand.
   */
  private warmed = new Map<string, Warmed>();
  /** The 1 x 1 twin of the scene target, made on the first warm draw on the passes route, and the kind it twins. */
  private twin: THREE.WebGLRenderTarget | null = null;
  private twinKind = '';

  /**
   * The kinds (mainKind) of the draws new for `into` (a scene target, or null for the canvas: as warm's) since the last
   * warm draw into a target of its kind (and for a lit draw, under the lights `camera` sees now: lightsState), in the
   * scene's order.
   */
  kinds(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, into: THREE.WebGLRenderTarget | null): string[] {
    const out: string[] = [];
    const warmed = this.records(renderer, scene, camera, into);
    scene.traverse((o) => {
      if (!drawable(o) || roomless(o) || warmed(o).get(o) === o.material) return;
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
   * (those on a layer the camera sees: lightsState), a light hidden stays hidden, and the shadow map is not drawn. All of it is put back, the render target, the scissor and the shadow map's
   * switches too, whether the draw throws or not; one that throws warms nothing. With `kind` (mainKind), that kind alone
   * is drawn and marked, if it is new: a step of the warm in play, a kind a step (gfx/finish, jtidy).
   */
  warm(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, into: THREE.WebGLRenderTarget | null, kind?: string): boolean {
    const firsts = new Map<string, Drawable>();
    const all: Drawable[] = [];
    const lights: THREE.Light[] = [];
    const hiddenLights: THREE.Light[] = [];
    const warmed = this.records(renderer, scene, camera, into); // the frame's lights, before anything is changed
    scene.traverse((o) => {
      if (drawable(o)) {
        if (roomless(o) || warmed(o).get(o) === o.material) return;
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
      renderer.render(scene, camera);
      renderer.getContext().getError(); // a round trip: the GPU process has built what the draw needed
      for (const o of all) warmed(o).set(o, o.material);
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
   * Each draw's record for `into` (as recordOf's), for the lights `camera` sees in `scene` now: a lit draw's is the lights
   * state's, an unlit one's the target's alone. The lights state is worked out once, here.
   */
  private records(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, into: THREE.WebGLRenderTarget | null): (o: Drawable) => Warmed {
    const plain = this.recordOf(into, null), lights = this.recordOf(into, lightsState(renderer, scene, camera));
    return (o) => (lit(o) ? lights : plain);
  }

  /**
   * What has been warmed into targets of `into`'s kind (targetKind), or into the canvas (null): of the lit draws under
   * the lights state `lights` (lightsState), or of the unlit ones (null).
   */
  private recordOf(into: THREE.WebGLRenderTarget | null, lights: string | null): Warmed {
    const kind = `${into === null ? 'canvas' : targetKind(into)}${lights === null ? '' : ` lit ${lights}`}`;
    let record = this.warmed.get(kind);
    if (record === undefined) {
      record = new WeakMap();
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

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
 * What a draw's main-pass program and pipeline depend on, as a key, beyond the scene's lights and the target drawn into:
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
   * warmed into (recordOf): its program and pipeline for that kind stand.
   */
  private warmed = new Map<string, WeakMap<THREE.Object3D, THREE.Material | THREE.Material[]>>();
  /** The 1 x 1 twin of the scene target, made on the first warm draw on the passes route, and the kind it twins. */
  private twin: THREE.WebGLRenderTarget | null = null;
  private twinKind = '';

  /**
   * The kinds (mainKind) of the draws new for `into` (a scene target, or null for the canvas: as warm's) since the last
   * warm draw into a target of its kind, in the scene's order.
   */
  kinds(scene: THREE.Scene, into: THREE.WebGLRenderTarget | null): string[] {
    const out: string[] = [];
    const warmed = this.recordOf(into);
    scene.traverse((o) => {
      if (!drawable(o) || roomless(o) || warmed.get(o) === o.material) return;
      const kind = mainKind(o);
      if (!out.includes(kind)) out.push(kind);
    });
    return out;
  }

  /**
   * The warm draw of `scene` seen by `camera`, when some draw is new since the last: true when it drew. `into`: the
   * scene target the frames draw into (its 1 x 1 twin is drawn into), or null on the direct route (the canvas, scissored
   * to one pixel); what is new is what is new for its kind of target (kinds). Each new kind's first draw (in the scene's order; never one with no room for an instance: roomless)
   * is shown, unculled, on WARM_LAYER, with at least one instance and a draw range; the camera sees WARM_LAYER alone, the lights are put on it too, a light hidden stays
   * hidden, and the shadow map is not drawn. All of it is put back, the render target, the scissor and the shadow map's
   * switches too, whether the draw throws or not; one that throws warms nothing. With `kind` (mainKind), that kind alone
   * is drawn and marked, if it is new: a stage of the warm in play, a kind a slice (gfx/finish, jtidy).
   */
  warm(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, into: THREE.WebGLRenderTarget | null, kind?: string): boolean {
    const firsts = new Map<string, Drawable>();
    const all: Drawable[] = [];
    const lights: THREE.Light[] = [];
    const hiddenLights: THREE.Light[] = [];
    const warmed = this.recordOf(into);
    scene.traverse((o) => {
      if (drawable(o)) {
        if (roomless(o) || warmed.get(o) === o.material) return;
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
        l.layers.enable(WARM_LAYER);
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
      for (const o of all) warmed.set(o, o.material);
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
   * every program and pipeline, so the next warm draw draws every kind again, into any kind of target.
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

  /** What has been warmed into targets of `into`'s kind (targetKind), or into the canvas (null). */
  private recordOf(into: THREE.WebGLRenderTarget | null): WeakMap<THREE.Object3D, THREE.Material | THREE.Material[]> {
    const kind = into === null ? 'canvas' : targetKind(into);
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

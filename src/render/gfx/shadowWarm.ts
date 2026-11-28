import * as THREE from 'three';

// The shadow pass's warm draw (ruling R3-15). three builds a shadow-casting object's depth program (MeshDepthMaterial,
// one per kind: plain, skinned, instanced) the first time the object casts, and compileAsync builds main-pass programs
// only. The people's figures and the crops are hidden, or cast nothing, until play shows them, so their depth
// programs were built mid-play: a one-off hitch, the base-noon stall. So every compile brings one real draw of the
// scene (within a run's first compile, after compileAsync resolves at a later one: gfx/finish), offscreen, that the
// shadow pass alone sees: every mesh not yet warmed shown and casting, unculled, with the shadow map due. The main pass
// draws nothing in it (its camera sees only the lights' layer), so no main-pass program is built for a target it never
// draws to, and the lights are the frame's own, so the lights' state, and with it every program's key, stays as it is.
// Everything it changes is put back exactly as it was. The draw is a renderer.render, so it counts a frame
// (info.render.frame), as compile's own warm-up does (2b's known minor).
//
// A mesh once drawn by a warm draw has its depth program, so a later compile (the people's figures arriving mid-run,
// R3-20) draws only what is new since: meshes not yet warmed, or warmed with another material. With nothing new, no
// draw at all.

/** The layer the warm draw's camera sees: the lights are put on it as well, and no mesh is, so the main pass draws nothing. */
export const WARM_LAYER = 30;

/** What the warm draw changes on one object, as it was. */
interface Kept {
  visible: boolean;
  castShadow: boolean;
  frustumCulled: boolean;
  mask: number;
}

/** Whether `o` and every ancestor of it are shown. */
function shown(o: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p !== null; p = p.parent) if (!p.visible) return false;
  return true;
}

/** Draws the shadow pass once with every new mesh casting, and puts everything back. One per Finish, for the session. */
export class ShadowWarm {
  /** 1 x 1, made on the first warm draw: the main pass's clear goes here, never to the canvas. */
  private target: THREE.WebGLRenderTarget | null = null;
  /** Each mesh a warm draw has drawn, with the material it drew with: its depth program stands while the context does. */
  private warmed = new WeakMap<THREE.Object3D, THREE.Material | THREE.Material[]>();

  /**
   * The warm draw of `scene` seen by `camera`, when the renderer's shadow map is on and some mesh is new since the
   * last: true when it drew. The render target in use is put back, and so is every object's `visible`, `castShadow`
   * and `frustumCulled`, every light's and shadow camera's layers and the camera's, whether the draw throws or not.
   */
  warm(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): boolean {
    if (!renderer.shadowMap.enabled) return false;
    const kept = new Map<THREE.Object3D, Kept>();
    const keep = (o: THREE.Object3D): void => {
      if (!kept.has(o)) kept.set(o, { visible: o.visible, castShadow: o.castShadow, frustumCulled: o.frustumCulled, mask: o.layers.mask });
    };
    const meshes: THREE.Mesh[] = [];
    const lights: THREE.Light[] = [];
    const hiddenLights: THREE.Light[] = [];
    scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) { // SkinnedMesh and InstancedMesh are meshes too
        if (this.warmed.get(o) !== (o as THREE.Mesh).material) meshes.push(o as THREE.Mesh);
      } else if ((o as THREE.Light).isLight) {
        lights.push(o as THREE.Light);
        if (!shown(o)) hiddenLights.push(o as THREE.Light); // asked before any ancestor is shown
      }
    });
    if (meshes.length === 0) return false; // every mesh's depth program stands
    const shadowCameras: THREE.Camera[] = [];
    for (const l of lights) {
      const shadowCamera = (l as THREE.Light & { shadow?: THREE.LightShadow }).shadow?.camera;
      if (shadowCamera) shadowCameras.push(shadowCamera);
    }
    const cameraMask = camera.layers.mask;
    const before = renderer.getRenderTarget();
    try {
      for (const m of meshes) {
        keep(m);
        m.castShadow = true;
        m.frustumCulled = false;
        for (let p: THREE.Object3D | null = m; p !== null; p = p.parent) {
          if (p.visible) continue;
          keep(p);
          p.visible = true;
        }
      }
      for (const l of lights) {
        keep(l);
        l.layers.enable(WARM_LAYER);
      }
      for (const l of hiddenLights) l.visible = false; // a light shown only now would change every program's key
      // The shadow pass tests a caster against its shadow camera's layers when they are more than layer 0, and against
      // the frame camera's otherwise: give it the frame camera's own, which the casters are drawn with each frame.
      for (const c of shadowCameras) {
        keep(c);
        c.layers.mask = cameraMask | (1 << WARM_LAYER);
      }
      camera.layers.set(WARM_LAYER);
      renderer.shadowMap.needsUpdate = true;
      this.target ??= new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
      renderer.setRenderTarget(this.target);
      renderer.render(scene, camera);
      for (const m of meshes) this.warmed.set(m, m.material);
    } finally {
      camera.layers.mask = cameraMask;
      for (const [o, k] of kept) {
        o.visible = k.visible;
        o.castShadow = k.castShadow;
        o.frustumCulled = k.frustumCulled;
        o.layers.mask = k.mask;
      }
      renderer.setRenderTarget(before);
    }
    return true;
  }

  /** Frees the 1 x 1 target (unbind, a lost context); the next warm draw makes it again. */
  free(): void {
    this.target?.dispose();
    this.target = null;
  }

  /**
   * After a restored context: the target's GL objects went with the lost one, so it is dropped, not disposed; and so
   * did every program, so the next warm draw draws every mesh again.
   */
  drop(): void {
    this.target = null;
    this.warmed = new WeakMap();
  }
}

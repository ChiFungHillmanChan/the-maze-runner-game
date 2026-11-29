import * as THREE from 'three';
import { DepthKinds, gameDepth } from './depthKinds';

// The shadow pass's warm draw (ruling R3-15). three builds a shadow-casting object's depth program (MeshDepthMaterial,
// one per kind: plain, skinned, instanced) the first time the object casts, and compileAsync builds main-pass programs
// only. The people's figures and the crops are hidden, or cast nothing, until play shows them, so their depth
// programs were built mid-play: a one-off hitch, the base-noon stall. So every compile brings one real draw of the
// scene (within a run's first compile, after compileAsync resolves at a later one: gfx/finish), offscreen, that the
// shadow pass alone sees: every mesh not yet warmed that may cast now shown and casting, unculled (an instanced one of
// none with one instance, so its pipeline is built too: jtidy), with the shadow map due. One that may not (it casts
// nothing, or its owner says it may not cast on this tier: castsInTurn), or a scene no shown light casts in, has no
// depth program worth building: it is passed over and stays new, for the warm draw after the change that lets it cast
// (jtidy item 9: the people's body depth, the run's costliest, is drawn on High alone). The main pass draws nothing in
// it (its camera sees only the lights' layer), so no main-pass program is built for a target it never draws to, and the
// lights are the frame's own, so the lights' state, and with it every program's key, stays as it is. Everything it
// changes is put back exactly as it was. The draw is a renderer.render, so it counts a frame (info.render.frame), as
// compile's own warm-up does (2b's known minor).
//
// A mesh once drawn by a warm draw has its depth program, so a later compile (the people's figures arriving mid-run,
// R3-20) draws only what is new since: meshes not yet warmed, or warmed with another material or of another kind
// (depthKind: instance colours added in place, say, so it is given its new kind's depth material: review 1, I1). With
// nothing new, no draw at all.
//
// Each mesh a warm draw draws is first given its kind's depth material (gfx/depthKinds, task alloc), so no depth
// material is shared by casters whose programs differ and a frame in play looks no program up; the warm draw builds
// those programs, so none is built in play.
//
// A depth program's key holds the light counts too (lightsState), but three never looks a depth material up for a new
// count alone (its needsLights is false): a program linked under 9 point lights is drawn with under 8. Only a lookup for
// another reason (DepthKinds' gaps: a version bump, an object's new kind) keys it under the counts then, and after a
// count change links, in that frame's shadow pass. So the record is per lights state too (lightkey): after a change
// every caster is new, and the warm draw bumps the version of each depth material it draws that was not drawn under
// these lights yet, so three looks it up there and links it for the new counts; a lookup in play after finds it. The
// shadow pass keys by the lights three set up last (it runs before the frame's setupLights): at a run's start, the
// build's compile's, so the record is the run's lights. A warm right after a change of the lights with no render or
// compile of the scene between keys under the lights before, as its frames' shadow pass would; its record says the new
// ones. The lights state is worked out only when the warm asks (kinds, warm), never in a frame's draw.

/** The layer the warm draw's camera sees: the lights are put on it as well, and no mesh is, so the main pass draws nothing. */
export const WARM_LAYER = 30;

/** The light flags three's WebGLLights.setup tells the types apart by (a sun light is three's own, in none of its typings). */
type LightFlags = Partial<THREE.AmbientLight & THREE.LightProbe & THREE.DirectionalLight & THREE.SpotLight & THREE.RectAreaLight & THREE.PointLight & THREE.HemisphereLight> & { isSunLight?: boolean };

/**
 * The lights' part of every program's key but a raw shader's (main pass and shadow pass alike), from the lights the
 * frame draws as `camera` sees them, as three 0.187 has it:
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
 * A light's colour, intensity, distance, decay or place is a uniform, in no key. Left out: three's light probe grids
 * (numLightProbeGrids, in every key too), as the game has none; and the shadow map's type (shadowMapType, pushed with
 * the counts), as it never changes in play (scene.ts sets it once; the probe puts it back as it was). The shadow map's
 * switch is in, but three's lights hash is not (WebGLLights.setup's `hash` and `state.version` follow the counts
 * alone): a flip of it alone would make this state new and no lit program three looks up. It never comes alone in
 * play, as the shadow map's switch moves only with a caster: scene.ts flips it with the sun's castShadow, a count.
 */
export function lightsState(renderer: THREE.WebGLRenderer, scene: THREE.Object3D, camera: { readonly layers: THREE.Layers }): string {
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

/** A mesh a warm draw drew: the material it drew with, its kind then (depthKind), and the lights then (lightsState). */
interface Warmed {
  material: THREE.Material | THREE.Material[];
  kind: string;
  lights: string;
}

/** The layers a camera sees by default: whose lights kinds goes by when it is given no camera. */
const DEFAULT_VIEW: { readonly layers: THREE.Layers } = { layers: new THREE.Layers() };

/** What the warm draw changes on one object, as it was. */
interface Kept {
  visible: boolean;
  castShadow: boolean;
  frustumCulled: boolean;
  mask: number;
}

/**
 * The side a material casts with when it names no shadowSide, as three's shadow pass has it (but for VSM shadows, which
 * cast with the material's own side: there two kinds may share a key, and so a draw, as before kinds were drawn apart).
 */
const CAST_SIDE: Record<THREE.Side, THREE.Side> = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide };

/**
 * What a mesh's depth program depends on, as a key (three's WebGLShadowMap.getDepthMaterial and the program's key): its
 * own depth material (the game's, gameDepth: the same before and after a warm draw gives it its kind's), instancing
 * (and instance colours), skinning and morphs, and of each material the side it casts with and what makes three give it
 * a depth material of its own (a cut-out, alpha-to-coverage, a displacement, clipping planes). A warm draw of one kind
 * (ShadowWarm.warm) draws the new meshes of that kind, and builds their depth programs only.
 */
export function depthKind(m: THREE.Mesh): string {
  const i = m as Partial<THREE.InstancedMesh>;
  const materials = Array.isArray(m.material) ? m.material : [m.material];
  const of = (x: THREE.Material): string => {
    const t = x as THREE.Material & Partial<THREE.MeshStandardMaterial>;
    return [
      x.shadowSide ?? CAST_SIDE[x.side], !!t.map && x.alphaTest > 0, !!t.alphaMap && x.alphaTest > 0, x.alphaToCoverage,
      !!t.displacementMap && t.displacementScale !== 0, x.clipShadows && (x.clippingPlanes?.length ?? 0), !!t.wireframe,
    ].join();
  };
  return [
    gameDepth(m)?.uuid ?? '', i.isInstancedMesh === true, !!i.instanceColor, (m as Partial<THREE.SkinnedMesh>).isSkinnedMesh === true,
    Object.keys(m.geometry.morphAttributes).join('+'), materials.map(of).join('|'),
  ].join(' ');
}

/** A mesh cast in turn (castsInTurn), as its owner reads it each frame: a field, so the read allocates nothing. */
export interface InTurn {
  /**
   * True from the first warm draw that draws the mesh, so its depth program is built; true for good after, as a
   * program once built stays (a switch down and back up warms nothing again). Its owner lets it cast only then (jtidy
   * item 9b), so no frame's draw builds that program.
   */
  readonly warmed: boolean;
}

interface Turn extends InTurn {
  /** The owner's word on whether the mesh may cast now. */
  readonly may: () => boolean;
  warmed: boolean;
}

/** The meshes whose castShadow their owner sets frame by frame, each with its owner's word on whether it may cast. */
const inTurn = new WeakMap<THREE.Object3D, Turn>();

/**
 * `mesh` casts in turn: its owner sets its castShadow frame by frame (the people: on High the nearest few cast), and
 * `may()` says, by the owner's own rule, whether it may cast at all now. The warm draw goes by it in place of castShadow.
 * Returns what tells the owner once a warm draw has built the mesh's depth (InTurn.warmed).
 */
export function castsInTurn(mesh: THREE.Object3D, may: () => boolean): InTurn {
  const turn: Turn = { may, warmed: false };
  inTurn.set(mesh, turn);
  return turn;
}

/** Whether `o` and every ancestor of it are shown. */
function shown(o: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p !== null; p = p.parent) if (!p.visible) return false;
  return true;
}

/**
 * Whether the shadow pass may draw `o` now: it casts, or its owner says it may (castsInTurn). One that may not has no
 * depth program worth building now (jtidy item 9: the people, who cast only on High); it stays new, so the warm draw
 * after the change that lets it cast builds it. Most changes compile nothing (Medium to High keeps the shadows on and
 * the route), so that draw is the warm in play each graphics change starts once the owners have heard it
 * (Finish.warmAfterChange, jtidy fix round 2), or a compile's when the change compiles too.
 */
function mayCast(o: THREE.Object3D): boolean {
  return o.castShadow || (inTurn.get(o)?.may() ?? false);
}

/** Whether `o` is a light that draws a shadow map: it casts, and it is shown (the warm draw keeps one not shown out). */
function casting(o: THREE.Object3D): boolean {
  return (o as THREE.Light).isLight === true && o.castShadow && 'shadow' in o && shown(o);
}

/**
 * Draws the shadow pass once with every new mesh that may cast casting, and puts everything back. One per Finish, for
 * the session.
 */
export class ShadowWarm {
  /** 1 x 1, made on the first warm draw: the main pass's clear goes here, never to the canvas. */
  private target: THREE.WebGLRenderTarget | null = null;
  /** Each mesh a warm draw has drawn, with its material, kind and lights then: its depth program stands while the context does. */
  private warmed = new WeakMap<THREE.Object3D, Warmed>();
  /** Each depth material a warm draw drew with, and the lights state then: three has looked its program up for them. */
  private drawnUnder = new WeakMap<THREE.Material, string>();
  /** The depth materials the warm draw gives the meshes it draws, a kind each, for the session (they outlive a lost context). */
  private readonly depths = new DepthKinds();

  /**
   * The kinds (depthKind) of the meshes new since the last warm draw that may cast now (mayCast), in the scene's order:
   * none while the shadows are off, or no light shown casts. New: not drawn by a warm draw, or drawn with another
   * material, of another kind or under other lights then (lightsState, the lights `camera` sees: the frame's; without
   * one, those on layer 0, a camera's own by default).
   */
  kinds(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera?: THREE.Camera): string[] {
    const out: string[] = [];
    if (!renderer.shadowMap.enabled) return out;
    const lights = lightsState(renderer, scene, camera ?? DEFAULT_VIEW);
    let lit = false;
    scene.traverse((o) => {
      if (casting(o)) lit = true;
      if (!(o as THREE.Mesh).isMesh || !mayCast(o)) return;
      const kind = this.newKind(o as THREE.Mesh, lights);
      if (kind !== null && !out.includes(kind)) out.push(kind);
    });
    return lit ? out : [];
  }

  /** `m`'s kind (depthKind) when it is new since the last warm draw under `lights` (as kinds has it), and null when it is not. */
  private newKind(m: THREE.Mesh, lights: string): string | null {
    const kind = depthKind(m), w = this.warmed.get(m);
    return w !== undefined && w.material === m.material && w.kind === kind && w.lights === lights ? null : kind;
  }

  /**
   * The warm draw of `scene` seen by `camera`, when the renderer's shadow map is on, a light shown casts and some mesh
   * that may cast now (mayCast) is new since the last: true when it drew. A mesh that may not is left as it is, and new.
   * An instanced mesh of none (with room for one) casts one instance, given at its draw. The
   * render target in use is put back, and so is every object's `visible`, `castShadow` and `frustumCulled`, every
   * instanced mesh's count and hook, every light's and shadow camera's layers and the camera's, whether the draw throws
   * or not.
   * `kind` (a depthKind): the draw of the new meshes of that kind alone, each new one of another kind casting nothing
   * in it and left new, for a draw of its own.
   * Each mesh drawn is given its kind's depth material first (DepthKinds.give), and keeps it: the draw builds its program.
   * One not drawn under the frame's lights yet has its version bumped, once, so three looks it up in the draw.
   */
  warm(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, kind?: string): boolean {
    if (!renderer.shadowMap.enabled) return false;
    const state = lightsState(renderer, scene, camera); // the frame's lights, before anything is changed
    const kept = new Map<THREE.Object3D, Kept>();
    const keep = (o: THREE.Object3D): void => {
      if (!kept.has(o)) kept.set(o, { visible: o.visible, castShadow: o.castShadow, frustumCulled: o.frustumCulled, mask: o.layers.mask });
    };
    const meshes: THREE.Mesh[] = [];
    const kindOf = new Map<THREE.Mesh, string>(); // each new mesh drawn, its kind
    const others: THREE.Mesh[] = []; // new, of another kind than `kind`
    const lights: THREE.Light[] = [];
    const hiddenLights: THREE.Light[] = [];
    scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) { // SkinnedMesh and InstancedMesh are meshes too
        if (!mayCast(o)) return;
        const its = this.newKind(o as THREE.Mesh, state);
        if (its === null) return;
        if (kind === undefined || its === kind) {
          meshes.push(o as THREE.Mesh);
          kindOf.set(o as THREE.Mesh, its);
        } else others.push(o as THREE.Mesh);
      } else if ((o as THREE.Light).isLight) {
        lights.push(o as THREE.Light);
        if (!shown(o)) hiddenLights.push(o as THREE.Light); // asked before any ancestor is shown
      }
    });
    if (meshes.length === 0) return false; // every mesh's depth program stands, or none may cast now
    if (!lights.some(casting)) return false; // no shadow map is drawn: the shadow pass builds no depth program
    const shadowCameras: THREE.Camera[] = [];
    for (const l of lights) {
      const shadowCamera = (l as THREE.Light & { shadow?: THREE.LightShadow }).shadow?.camera;
      if (shadowCamera) shadowCameras.push(shadowCamera);
    }
    const cameraMask = camera.layers.mask;
    const before = renderer.getRenderTarget();
    const counts = new Map<THREE.InstancedMesh, number>();
    const hooks = new Map<THREE.Object3D, THREE.Object3D['onBeforeShadow']>();
    const depths = new Set<THREE.Material>(); // each depth material the draw draws a new mesh with
    try {
      for (const m of meshes) {
        this.depths.give(m, renderer);
        // Linked under other lights, or never drawn here: three would not look it up for the counts alone.
        const depth = m.customDepthMaterial;
        if (depth !== undefined && !depths.has(depth)) {
          depths.add(depth);
          if (this.drawnUnder.get(depth) !== state) depth.needsUpdate = true;
        }
        keep(m);
        m.castShadow = true;
        m.frustumCulled = false;
        for (let p: THREE.Object3D | null = m; p !== null; p = p.parent) {
          if (p.visible) continue;
          keep(p);
          p.visible = true;
        }
        // three links the depth program of an instanced mesh of none, but draws nothing, so its pipeline waits for its
        // first instance in play (the first Husk, a lock's rise, the near detail's fill). One instance is given at the
        // draw, after the mesh's own hook, as the Husk herd counts its figures within the render; never to one with
        // no room for an instance.
        const im = m as THREE.InstancedMesh;
        if (im.isInstancedMesh && im.instanceMatrix.count > 0) {
          counts.set(im, im.count);
          const own = im.onBeforeShadow;
          hooks.set(im, own);
          im.onBeforeShadow = function (...args) {
            own.apply(this, args);
            if (im.count === 0) im.count = 1;
          };
        }
      }
      for (const m of others) {
        keep(m);
        m.castShadow = false;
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
      for (const d of depths) this.drawnUnder.set(d, state);
      for (const m of meshes) {
        this.warmed.set(m, { material: m.material, kind: kindOf.get(m)!, lights: state }); // its kind is the same once given (gameDepth)
        const turn = inTurn.get(m);
        if (turn) turn.warmed = true; // its owner may let it cast from now on (castsInTurn)
      }
    } finally {
      camera.layers.mask = cameraMask;
      for (const [o, k] of kept) {
        o.visible = k.visible;
        o.castShadow = k.castShadow;
        o.frustumCulled = k.frustumCulled;
        o.layers.mask = k.mask;
      }
      for (const [m, c] of counts) m.count = c;
      for (const [o, own] of hooks) o.onBeforeShadow = own;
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
   * did every program, so the next warm draw draws every mesh again, under any lights. A mesh cast in turn stays warmed (InTurn): its
   * owner goes on letting it cast, and its depth program is built again at its first draw, as every program is after
   * a restore.
   */
  drop(): void {
    this.target = null;
    this.warmed = new WeakMap();
    this.drawnUnder = new WeakMap();
  }
}

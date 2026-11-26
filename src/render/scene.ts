import * as THREE from 'three';
import { CONFIG } from '../config';
import { pixelRatioFor, type Tier } from './quality';
import { FOG_NEAR_SHARE, mixHex, type Sky } from './sky';

export interface SceneLights {
  hemi: THREE.HemisphereLight;
  sun: THREE.DirectionalLight;
}

export interface SceneKit {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  lights: SceneLights;
  /** Unit vector toward the sun (or moon). followShadow keeps the light on this bearing. */
  sunDir: THREE.Vector3;
  /** The graphics tier and render scale the scene draws at; setQuality changes them. */
  readonly quality: { readonly tier: Tier; readonly scale: number };
  /** Draws at `tier` and render `scale` from now on (applyQuality); true when the shadows turned on or off. */
  setQuality(tier: Tier, scale: number): boolean;
  resize(): void;
  /** Centres the sun's shadow box on (x, z), snapped to whole shadow texels so shadow edges don't crawl. */
  followShadow(x: number, z: number): void;
  /** Lights or darkens the hand lantern on the camera. */
  setLantern(on: boolean): void;
  /** Draws only as far as fog ending `fogFar` m out lets anything be seen: the camera's far plane goes to viewFar(fogFar). */
  fitFarToFog(fogFar: number): void;
  /** The camera's far plane to `far` m: a run sets skyView(sky).far, which comes in only once the background is fog. */
  setFar(far: number): void;
  /**
   * Puts the camera at the player's eye, `eye` m up (game/player eyeHeight: lower while crouched), shaken by up to
   * `shake` metres at real time `seconds`.
   */
  placeEye(p: { x: number; z: number; yaw: number; pitch: number }, shake: number, seconds: number, eye: number): void;
  /** Stops following the window size and frees every geometry, material, texture and shadow map in the scene. */
  dispose(): void;
}

const SKY = 0xb4cbdc;
/** The camera's vertical field of view, in degrees. */
export const VIEW_FOV = 70;
/** The camera's far plane by day: a little past the day fog's far end, where everything is fog already. */
const VIEW_FAR = CONFIG.FOG_DAY + CONFIG.FAR_PLANE.dayMargin;

/**
 * The camera's far plane under fog that hides everything `fogFar` m out (CONFIG.FAR_PLANE): the day's proportion past
 * it, or the least margin if that is more. VIEW_FAR by day; fog + 10 m at night.
 */
export function viewFar(fogFar: number): number {
  return Math.max(fogFar * (VIEW_FAR / CONFIG.FOG_DAY), fogFar + CONFIG.FAR_PLANE.minMargin);
}
/**
 * What the camera sees past the fog under `sky`: its far plane and the background behind everything (R17, the dusk
 * seam). As the fog closes in from the day's, the background blends to the fog colour over FAR_PLANE.blend m, and the
 * far plane stays the day's until it is there; only then does it come in to viewFar(fogFar). So whatever the far plane
 * cuts, it cuts against the fog's own colour, and no hard edge sweeps in at dusk or out at dawn. By day nothing
 * changes; at night the plane is fog + 10 m.
 */
export function skyView(sky: Sky): { far: number; background: number } {
  const u = Math.min(1, Math.max(0, (CONFIG.FOG_DAY - sky.fogFar) / CONFIG.FAR_PLANE.blend));
  return { far: viewFar(u < 1 ? CONFIG.FOG_DAY : sky.fogFar), background: mixHex(sky.background, sky.fogColor, u) };
}

/** Half-size of the square the sun's shadow camera covers around the player. */
const SHADOW_EXTENT = 60;
/** The lowest light the shadow camera's depth is fitted to; below it, the farthest walls' shadows may fall short. */
const SHADOW_MIN_ELEVATION = THREE.MathUtils.degToRad(10);
const SHADOW_NEAR = 1;
/**
 * How far back along the light the shadow camera stands (from the ground under the player): far enough that the top of
 * a WALL_H wall whose shadow falls within SHADOW_EXTENT of the player, the light SHADOW_MIN_ELEVATION up or higher, is
 * past the near plane, with a 2 m margin. The far plane is past the farthest ground in reach by as much again.
 */
const SUN_DISTANCE = SHADOW_NEAR + SHADOW_EXTENT + CONFIG.WALL_H / Math.sin(SHADOW_MIN_ELEVATION) + 2;
const SHADOW_FAR = SUN_DISTANCE + SHADOW_EXTENT + 2;
/** The depth bias in metres; three.js takes it as a share of the shadow camera's depth range. */
const SHADOW_BIAS_M = 0.064;
/** Midday: high in the south-east, so every corridor gets a lit side and a shaded side. */
const SUN_ELEVATION = THREE.MathUtils.degToRad(68);
const SUN_AZIMUTH = THREE.MathUtils.degToRad(150); // clockwise from north
/** The hand lantern: warm, reaching CONFIG.LANTERN_RANGE, held low and to the right of the eye. */
const LANTERN_COLOR = 0xffc27a;
const LANTERN_INTENSITY = 7;
const LANTERN_DECAY = 1.3;
const LANTERN_AT = [0.25, -0.35, -0.15] as const;
/** Moving walls shake the camera within this many metres. */
const SHAKE_RADIUS = 12;
/** Peak camera offset in metres, right beside a moving wall; it fades to nothing at SHAKE_RADIUS. */
const SHAKE_AMP = 0.035;

/** SHAKE_AMP beside a wall piece that is moving right now (its position), fading to 0 at SHAKE_RADIUS. */
export function shakeAmplitude(moving: readonly { x: number; z: number }[], x: number, z: number): number {
  let nearest = SHAKE_RADIUS;
  for (const m of moving) nearest = Math.min(nearest, Math.hypot(m.x - x, m.z - z));
  return SHAKE_AMP * (1 - nearest / SHAKE_RADIUS);
}

/**
 * The one renderer for the whole session: every run draws with it, as a page only gets so many WebGL contexts.
 * Its canvas goes into `container`, which createScene sizes it to. Smoothing (MSAA) is the load-time tier's and is
 * fixed for the session: it belongs to the WebGL context.
 */
export function createRenderer(container: HTMLElement, tier: Tier): THREE.WebGLRenderer {
  const { msaa, shadow } = CONFIG.QUALITY.tiers[tier];
  const renderer = new THREE.WebGLRenderer({ antialias: msaa, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = shadow > 0;
  // r187 removed PCFSoftShadowMap (it warns and falls back); its PCFShadowMap is the soft, filtered one.
  renderer.shadowMap.type = THREE.PCFShadowMap;
  container.appendChild(renderer.domElement);
  return renderer;
}

/**
 * Sets what a graphics tier and render scale ask of the renderer: the pixel ratio (the screen's, up to the tier's cap,
 * times the scale) and the sun's shadows, on with the tier's map size or off. A map of another size, or one no longer
 * used, is freed; three.js makes the new one on the next render, and recompiles the lit materials when the shadows turn
 * on or off. True when they did, so the caller can compile anything not on screen now.
 */
export function applyQuality(renderer: THREE.WebGLRenderer, sun: THREE.DirectionalLight, tier: Tier, scale: number): boolean {
  const ratio = pixelRatioFor(window.devicePixelRatio, tier, scale);
  if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio); // even an equal one clears the canvas
  const size = CONFIG.QUALITY.tiers[tier].shadow;
  const on = size > 0;
  const toggled = sun.castShadow !== on;
  renderer.shadowMap.enabled = on;
  sun.castShadow = on;
  const map = sun.shadow.map;
  if (map && (!on || map.width !== size)) {
    map.dispose();
    sun.shadow.map = null;
  }
  if (on) sun.shadow.mapSize.set(size, size);
  return toggled;
}

/** One run's scene, camera and lights on the shared renderer at graphics `tier`, sized to the renderer's container. */
export function createScene(renderer: THREE.WebGLRenderer, tier: Tier): SceneKit {
  const container = renderer.domElement.parentElement;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SKY);
  scene.fog = new THREE.Fog(SKY, CONFIG.FOG_DAY * FOG_NEAR_SHARE, CONFIG.FOG_DAY);

  const camera = new THREE.PerspectiveCamera(VIEW_FOV, 1, 0.1, VIEW_FAR);
  camera.rotation.order = 'YXZ';

  const hemi = new THREE.HemisphereLight(0xdfeaf5, 0x6e6250, 1.3);
  const sun = new THREE.DirectionalLight(0xfff0dc, 2.6); // its shadows and their map size are the tier's: setQuality
  const cam = sun.shadow.camera;
  cam.left = cam.bottom = -SHADOW_EXTENT;
  cam.right = cam.top = SHADOW_EXTENT;
  cam.near = SHADOW_NEAR;
  cam.far = SHADOW_FAR;
  cam.updateProjectionMatrix();
  sun.shadow.bias = -SHADOW_BIAS_M / (SHADOW_FAR - SHADOW_NEAR);
  sun.shadow.normalBias = 0.04;
  sun.shadow.radius = 2;
  scene.add(hemi, sun, sun.target);

  // The lantern is always in the scene, dark until lit: three.js recompiles every material when the number of lights
  // changes (ruling R12). The camera joins the scene so its child light is rendered.
  const lantern = new THREE.PointLight(LANTERN_COLOR, 0, CONFIG.LANTERN_RANGE, LANTERN_DECAY);
  lantern.name = 'lantern';
  lantern.castShadow = false;
  lantern.position.set(...LANTERN_AT);
  camera.add(lantern);
  scene.add(camera);
  const setLantern = (on: boolean): void => {
    lantern.intensity = on ? LANTERN_INTENSITY : 0;
  };

  const setFar = (far: number): void => {
    if (camera.far === far) return;
    camera.far = far;
    camera.updateProjectionMatrix();
  };
  const fitFarToFog = (fogFar: number): void => setFar(viewFar(fogFar));

  const sunDir = new THREE.Vector3(
    Math.cos(SUN_ELEVATION) * Math.sin(SUN_AZIMUTH),
    Math.sin(SUN_ELEVATION),
    -Math.cos(SUN_ELEVATION) * Math.cos(SUN_AZIMUTH),
  );

  const placeEye = (p: { x: number; z: number; yaw: number; pitch: number }, shake: number, seconds: number, eye: number): void => {
    camera.position.set(
      p.x + shake * Math.sin(seconds * 71),
      eye + shake * Math.sin(seconds * 89 + 1.3),
      p.z + shake * Math.sin(seconds * 79 + 2.6),
    );
    // Player yaw grows clockwise from above; three.js turns counter-clockwise about +y.
    camera.rotation.set(p.pitch, -p.yaw, 0);
  };

  const fwd = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3(), target = new THREE.Vector3();
  const followShadow = (x: number, z: number): void => {
    const texel = (2 * SHADOW_EXTENT) / sun.shadow.mapSize.x;
    // The shadow camera looks down -sunDir with world up; snap the target in that camera's own x/y.
    fwd.copy(sunDir).negate();
    right.crossVectors(fwd, THREE.Object3D.DEFAULT_UP);
    if (right.lengthSq() < 1e-8) right.set(1, 0, 0);
    right.normalize();
    up.crossVectors(right, fwd);
    target.set(x, 0, z);
    const r = Math.round(target.dot(right) / texel) * texel;
    const u = Math.round(target.dot(up) / texel) * texel;
    const f = target.dot(fwd);
    target.copy(right).multiplyScalar(r).addScaledVector(up, u).addScaledVector(fwd, f);
    sun.target.position.copy(target);
    sun.position.copy(target).addScaledVector(sunDir, SUN_DISTANCE);
  };

  let quality = { tier, scale: 1 };
  const setQuality = (tier: Tier, scale: number): boolean => {
    quality = { tier, scale };
    return applyQuality(renderer, sun, tier, scale);
  };
  setQuality(tier, 1);

  const resize = (): void => {
    const w = container?.clientWidth || window.innerWidth;
    const h = container?.clientHeight || window.innerHeight;
    renderer.setPixelRatio(pixelRatioFor(window.devicePixelRatio, quality.tier, quality.scale)); // the screen may have changed
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  resize();
  window.addEventListener('resize', resize);
  const dispose = (): void => {
    window.removeEventListener('resize', resize);
    disposeObjects(scene);
  };

  return {
    renderer, scene, camera, lights: { hemi, sun }, sunDir, get quality() { return quality; }, setQuality, resize, followShadow, setLantern,
    fitFarToFog, setFar, placeEye, dispose,
  };
}

/**
 * Frees the GPU side of everything under the roots: each geometry, material and texture once, plus whatever the
 * objects own themselves (a light's shadow map, an InstancedMesh's instance buffers). A disposed resource that is
 * used again is simply uploaded again, so module-level shared materials and textures are safe to pass through.
 */
export function disposeObjects(...roots: THREE.Object3D[]): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const owners = new Set<{ dispose(): void }>();
  for (const root of roots) {
    root.traverse((o) => {
      const mesh = o as Partial<THREE.Mesh>;
      if (mesh.geometry) geometries.add(mesh.geometry);
      for (const m of [mesh.material ?? []].flat()) materials.add(m);
      const own = o as unknown as Partial<{ dispose(): void }>;
      if (typeof own.dispose === 'function') owners.add(own as { dispose(): void });
    });
  }
  const textures = new Set<THREE.Texture>();
  for (const m of materials) {
    for (const v of Object.values(m)) if (v instanceof THREE.Texture) textures.add(v);
  }
  for (const r of [...geometries, ...materials, ...textures, ...owners]) r.dispose();
}

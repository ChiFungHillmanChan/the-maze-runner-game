import * as THREE from 'three';
import { CONFIG } from '../config';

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
  resize(): void;
  /** Centres the sun's shadow box on (x, z), snapped to whole shadow texels so shadow edges don't crawl. */
  followShadow(x: number, z: number): void;
  /** Lights or darkens the hand lantern on the camera. */
  setLantern(on: boolean): void;
  /** Puts the camera at the player's eye, shaken by up to `shake` metres at real time `seconds`. */
  placeEye(p: { x: number; z: number; yaw: number; pitch: number }, shake: number, seconds: number): void;
  /** Stops following the window size and frees every geometry, material, texture and shadow map in the scene. */
  dispose(): void;
}

const SKY = 0xb4cbdc;
const FOG_NEAR = 12;
const SHADOW_MAP = 2048;
/** Half-size of the square the sun's shadow camera covers around the player. */
const SHADOW_EXTENT = 40;
const SUN_DISTANCE = 80;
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

/** SHAKE_AMP beside a wall piece that is moving right now, fading to 0 at SHAKE_RADIUS. */
export function shakeAmplitude(moving: readonly { position: { x: number; z: number } }[], x: number, z: number): number {
  let nearest = SHAKE_RADIUS;
  for (const m of moving) nearest = Math.min(nearest, Math.hypot(m.position.x - x, m.position.z - z));
  return SHAKE_AMP * (1 - nearest / SHAKE_RADIUS);
}

/**
 * The one renderer for the whole session: every run draws with it, as a page only gets so many WebGL contexts.
 * Its canvas goes into `container`, which createScene sizes it to.
 */
export function createRenderer(container: HTMLElement): THREE.WebGLRenderer {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  // r187 removed PCFSoftShadowMap (it warns and falls back); its PCFShadowMap is the soft, filtered one.
  renderer.shadowMap.type = THREE.PCFShadowMap;
  container.appendChild(renderer.domElement);
  return renderer;
}

/** One run's scene, camera and lights on the shared renderer, sized to the renderer's container. */
export function createScene(renderer: THREE.WebGLRenderer): SceneKit {
  const container = renderer.domElement.parentElement;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SKY);
  scene.fog = new THREE.Fog(SKY, FOG_NEAR, CONFIG.FOG_DAY);

  const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 150);
  camera.rotation.order = 'YXZ';

  const hemi = new THREE.HemisphereLight(0xdfeaf5, 0x6e6250, 1.3);
  const sun = new THREE.DirectionalLight(0xfff0dc, 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
  const cam = sun.shadow.camera;
  cam.left = cam.bottom = -SHADOW_EXTENT;
  cam.right = cam.top = SHADOW_EXTENT;
  cam.near = 1;
  cam.far = SUN_DISTANCE * 2;
  cam.updateProjectionMatrix();
  sun.shadow.bias = -0.0004;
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

  const sunDir = new THREE.Vector3(
    Math.cos(SUN_ELEVATION) * Math.sin(SUN_AZIMUTH),
    Math.sin(SUN_ELEVATION),
    -Math.cos(SUN_ELEVATION) * Math.cos(SUN_AZIMUTH),
  );

  const placeEye = (p: { x: number; z: number; yaw: number; pitch: number }, shake: number, seconds: number): void => {
    camera.position.set(
      p.x + shake * Math.sin(seconds * 71),
      CONFIG.PLAYER.eye + shake * Math.sin(seconds * 89 + 1.3),
      p.z + shake * Math.sin(seconds * 79 + 2.6),
    );
    // Player yaw grows clockwise from above; three.js turns counter-clockwise about +y.
    camera.rotation.set(p.pitch, -p.yaw, 0);
  };

  const texel = (2 * SHADOW_EXTENT) / SHADOW_MAP;
  const fwd = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3(), target = new THREE.Vector3();
  const followShadow = (x: number, z: number): void => {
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

  const resize = (): void => {
    const w = container?.clientWidth || window.innerWidth;
    const h = container?.clientHeight || window.innerHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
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

  return { renderer, scene, camera, lights: { hemi, sun }, sunDir, resize, followShadow, setLantern, placeEye, dispose };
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

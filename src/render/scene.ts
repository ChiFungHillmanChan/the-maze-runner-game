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

export function createScene(container: HTMLElement): SceneKit {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  // r187 removed PCFSoftShadowMap (it warns and falls back); its PCFShadowMap is the soft, filtered one.
  renderer.shadowMap.type = THREE.PCFShadowMap;
  container.appendChild(renderer.domElement);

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
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  resize();
  window.addEventListener('resize', resize);

  return { renderer, scene, camera, lights: { hemi, sun }, sunDir, resize, followShadow, setLantern };
}

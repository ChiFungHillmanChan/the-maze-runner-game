import * as THREE from 'three';
import './gfx/lightSkip'; // before any shader is built: the point lights skip their lighting out of reach
import { CONFIG } from '../config';
import { awareIn, type Aware, type GroundAhead } from './gfx/aware';
import { pixelRatioForBudget } from './gfx/budget';
import { EnvLight, envFixed, pmremBaker } from './gfx/envLight';
import { HELD_DAY, HELD_NIGHT } from './gfx/envPolicy';
import { ContextLost, Finish, floatTargets } from './gfx/finish';
import type { LightShare } from './gfx/finishPasses';
import { finishPlan } from './gfx/finishPlan';
import { installFogFirst } from './gfx/fogFirst';
import { PageGlows } from './gfx/pageGlow';
import { placedFog } from './gfx/placedFog';
import { watchPixelRatio } from './gfx/pixelRatio';
import { legacyTier, presetValues, type GraphicsValues, type ShadowLevel } from './gfx/settings';
import { SkyDome } from './gfx/skyDome';
import { skyHooks } from './gfx/skyHook';
import { fogDensity } from './gfx/skyLook';
import { sessionSurfaces } from './gfx/surfaces';
import { holdDisplaySets } from './gfx/unlit';
import { setCanyonDim } from './maze/stone';
import type { Tier } from './quality';
import { mixHex, skyAt, type Sky } from './sky';

export interface SceneLights {
  hemi: THREE.HemisphereLight;
  sun: THREE.DirectionalLight;
}

/**
 * One shot of a story scene's camera: where the eye is, what it looks at, and the vertical field of view in degrees.
 * Structurally SceneFrame['cam'] (story/scenes), so a frame's cam passes straight in.
 */
export interface StoryCam {
  x: number; y: number; z: number;
  lookX: number; lookY: number; lookZ: number;
  fov: number;
}

export interface SceneKit {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  lights: SceneLights;
  /** Unit vector toward the sun (or moon). followShadow keeps the light on this bearing. */
  sunDir: THREE.Vector3;
  /** The graphics tier (legacyTier of the values) and render scale the scene draws at; applyGraphics changes them. */
  readonly quality: { readonly tier: Tier; readonly scale: number };
  /**
   * Draws at the graphics `v` and render `scale` from now on, sized to the container as it is now (applyGraphics), with
   * Smoothing among them at once. `chosen` (the values before this session's keep-smooth steps) picks the draw route:
   * straight to the screen, or through the scene target and its passes (gfx/finishPlan). True when the shadows turned
   * on or off or the route changed, so the shaders must be recompiled.
   */
  applyGraphics(v: Readonly<GraphicsValues>, scale: number, chosen?: Readonly<GraphicsValues>): boolean;
  /**
   * The old Graphics row's way in, kept only until Game.ts moves to the GraphicsController. A `tier` other than the one
   * last asked for (the start's, or the last setQuality's) applies that tier's desktop preset at `scale`. The same tier
   * at a new `scale` reapplies the last values (a custom set stays) at it; the same tier and scale do nothing and
   * return false. Otherwise as applyGraphics.
   */
  setQuality(tier: Tier, scale: number): boolean;
  resize(): void;
  /**
   * Draws the frame: `scene` with `camera` (where placeEye or placeCamera put it), through the renderer's Finish
   * (gfx/finish), straight to the screen or into the scene target, sized to the drawing buffer, and its passes. However
   * many draws that takes, it counts as one frame: one more in renderer.info.render.frame. First it writes the fog's
   * colour by where the camera stands (placedFogColor), and the sky dome's low haze with it (stage 3 Task 15).
   */
  draw(): void;
  /**
   * The fog's colour this frame's draw writes, into `out`, which it returns: placedFog from the Sky last applied and the
   * camera as it stands now (where placeEye or placeCamera put it), or the Sky's own while keepSkyFog holds, times a
   * scene's dark (dimLights). Changes nothing and makes nothing; before the first applySky, the scene's fog colour as it
   * is. For what draws its own haze from the fog (the wall dust) after the camera is placed, so it never lags the draw by
   * a frame (SR-5).
   */
  placedFogColor(out: THREE.Color): THREE.Color;
  /**
   * The ending's switch (stage 3 Task 15, desktop-3a's ruling (b)): on, the fog, the sky dome's low haze and
   * placedFogColor are the Sky's own colour wherever the camera stands, times a scene's dark as ever; off, they are placed
   * by where it stands (placedFog). It holds until it is changed. Game sets it each frame as it picks the ending's light
   * (beyondShown), so the slope beyond the exit keeps its Sky's fog, not the exit door's corridor colour.
   */
  keepSkyFog(on: boolean): void;
  /**
   * Shows or hides the sky dome (beta stage 09): hidden in the grey zone, which has no sky, only its flat grey background
   * (render/grey/greySky). It holds until it is changed; shown from the start.
   */
  showSky(on: boolean): void;
  /**
   * Compiles every material in the scene, a hidden mesh's too, for the target it is drawn into, and the Finish's
   * passes, without waiting on each shader where the browser can (renderer.compileAsync, through the Finish). In three
   * 0.187 the compile visits every mesh, shown or hidden (WebGLRenderer.compile's scene.traverse); only the lights it
   * compiles against are the visible ones (traverseVisible). The compile itself runs within the call, so the lights
   * shown only meanwhile (NightFlow.warmUp) are compiled against too, and a throw from it escapes; the promise resolves
   * once the shaders are ready. Should it ever reject, the scene is compiled again plainly (renderer.compile), through
   * the Finish as well. The compile fallback runs only after compileAsync rejects, outside warmUp's window, so it
   * compiles against only the lights shown then, though still every mesh. In three 0.187 compileAsync never rejects
   * (recheck on a three upgrade), but the Finish's promise does on a lost context (ContextLost, compilehole): then it
   * resolves, compiling nothing again, as nothing is built on a lost context and the restore builds every program at
   * its first draw; what waits on it (the people's hold) goes on, and Game's callers stay void. The first compile builds
   * the light from the sky first (gfx/envLight), so its map is on the scene before the lit materials compile: behind
   * the loading, as Game compiles before the first frame.
   */
  compile(): Promise<unknown>;
  /** Centres the sun's shadow box on (x, z), snapped to whole shadow texels so shadow edges don't crawl. */
  followShadow(x: number, z: number): void;
  /** Lights or darkens the hand lantern on the camera. */
  setLantern(on: boolean): void;
  /**
   * Where the hand lantern hangs: in third person at `hand`, a point in the world (the scene its parent), each frame;
   * null puts it back on the camera at LANTERN_AT, low and to the right of the eye. It is re-parented only when the mount
   * changes, so it is always in the scene and the light count never changes; a frame on the same mount makes nothing.
   */
  mountLantern(hand: Readonly<{ x: number; y: number; z: number }> | null): void;
  /**
   * The lantern's strength as a share of its own (1): less only while a wall close ahead could not be stepped back from
   * (game/lanternClear holdBack). Kept until changed; setLantern lights it at this share.
   */
  scaleLantern(scale: number): void;
  /** Where the lantern held on the camera (first person, LANTERN_AT) is in the world this frame, written to `out`. */
  lanternEye(out: { x: number; y: number; z: number }): { x: number; y: number; z: number };
  /** Draws only as far as fog ending `fogFar` m out lets anything be seen: the camera's far plane goes to viewFar(fogFar). */
  fitFarToFog(fogFar: number): void;
  /** The camera's far plane to `far` m: a run sets skyView(sky).far, which comes in only once the background is fog. */
  setFar(far: number): void;
  /**
   * Puts the camera at the player's eye (at VIEW_FOV, whatever a story scene left it at), `eye` m up (game/player eyeHeight: lower while crouched), shaken by up to
   * `shake` metres at real time `seconds`.
   */
  placeEye(p: { x: number; z: number; yaw: number; pitch: number }, shake: number, seconds: number, eye: number, fov?: number): void;
  /**
   * Puts the camera where a story scene films from: at (x, y, z), looking at (lookX, lookY, lookZ). The projection is
   * rebuilt only when `fov` is not the camera's already.
   */
  placeCamera(c: StoryCam): void;
  /**
   * Scales the sun and the hemisphere light by `level` for a scene's dark: 1 leaves them as they are, 0 leaves
   * STORY_DARK_FLOOR of them. The fog's colour, the sky dome, the light from the sky and every aware thing's `dim` go by
   * the same share, written from the frame's Sky. Call it after applySky, which sets them all afresh each frame. The dark
   * holds until the next applySky (the draw's placed fog takes the same share), so a frame that draws without applying the
   * sky keeps it.
   */
  dimLights(level: number): void;
  /**
   * Stops following the window size, and frees every geometry, material, texture and shadow map in the scene, and the
   * Finish's render targets.
   */
  dispose(): void;
}

/** The share of the sun and the sky's light left at dimLights(0): the story's dark is dark, not black. */
const STORY_DARK_FLOOR = 0.05;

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
const LANTERN_COLOR = 0xffd3a2;
const LANTERN_INTENSITY = 44.7;
const LANTERN_DECAY = 2;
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

/** Whether this session has warned that fog first was refused (createRenderer, in dev): once is enough. */
let fogFirstWarned = false;

/**
 * The one renderer for the whole session: every run draws with it, as a page only gets so many WebGL contexts.
 * Its canvas goes into `container`, which createScene sizes it to. The context is never multisampled: Smoothing (MSAA)
 * is the scene target's (gfx/finish), so it applies at once (ruling R6). Shadows start off; createScene turns them on
 * through applyGraphics. Fog first (gfx/fogFirst) is installed first, before any program can compile, and the tone
 * mapping is ACES, set here once and nowhere else (a change would recompile every program); its exposure is the sky's.
 */
export function createRenderer(container: HTMLElement): THREE.WebGLRenderer {
  const fogFirst = installFogFirst();
  if (fogFirst === 'left' && import.meta.env.DEV && !fogFirstWarned) {
    fogFirstWarned = true; // a three whose chunks fog first does not know: Low and Medium and up would fog apart
    console.warn('[shiftwall] fog first is not installed: three\'s tone mapping or fog chunk is not the one it patches, so Low and Medium+ fog apart (gfx/fogFirst)');
  }
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.debug.checkShaderErrors = import.meta.env.DEV;
  renderer.shadowMap.enabled = false;
  // r187 removed PCFSoftShadowMap (it warns and falls back); its PCFShadowMap is the soft, filtered one.
  renderer.shadowMap.type = THREE.PCFShadowMap;
  container.appendChild(renderer.domElement);
  return renderer;
}

/** The sun's shadow map side in texels (0: no shadows) and filter radius at each shadow level. */
export const SHADOW_LEVELS: Record<ShadowLevel, { size: number; radius: number }> = {
  off: { size: 0, radius: 1 },
  low: { size: 1024, radius: 1 },
  medium: { size: 2048, radius: 1 },
  high: { size: 2048, radius: 2 },
  ultra: { size: 4096, radius: 2 },
};

/**
 * Sets what graphics values and a render scale ask of the renderer: the pixel ratio (the screen's, held to the values'
 * pixel budget for a `cssW` x `cssH` canvas, times the scale) and the sun's shadows, on with the level's map size and
 * radius or off. A map of another size, or one no longer used, is freed; three.js makes the new one on the next render,
 * and recompiles the lit materials when the shadows turn on or off. True when they did, so the caller can compile
 * anything not on screen now.
 */
export function applyGraphics(
  renderer: THREE.WebGLRenderer, sun: THREE.DirectionalLight, v: Readonly<GraphicsValues>, scale: number, cssW: number, cssH: number,
): boolean {
  const ratio = pixelRatioForBudget(cssW, cssH, window.devicePixelRatio, v.pixelBudget, scale);
  if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio); // even an equal one clears the canvas
  const { size, radius } = SHADOW_LEVELS[v.shadows];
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
  sun.shadow.radius = radius;
  return toggled;
}

/** What a Tier means to the scene for now: its same-named preset on a desktop. */
const DESKTOP = { touch: false, shortSide: 1080 } as const;

/** Where createScene reads the chosen values from, once registered (R3-7); null: the values it is given are chosen. */
let chosenSource: (() => Readonly<GraphicsValues>) | null = null;

/**
 * Registers where the values chosen (before this session's keep-smooth steps: GraphicsController.chosen) are read: a
 * run's scene then starts on their draw route, though it is built with the values drawn, so attaching the controller
 * later recompiles nothing (R3-7). Returns the call that unregisters it.
 */
export function setChosenSource(source: () => Readonly<GraphicsValues>): () => void {
  chosenSource = source;
  return () => {
    if (chosenSource === source) chosenSource = null;
  };
}

/**
 * One run's scene, camera and lights on the shared renderer, sized to the renderer's container. It starts at the graphics
 * values `start`, or for a Tier the same-named preset on a desktop device, on the draw route of the values chosen when a
 * source of them is registered (setChosenSource), and of `start` when none is. draw and compile go through the renderer's
 * Finish (gfx/finish); the renderer itself is left as it is.
 */
export function createScene(renderer: THREE.WebGLRenderer, start: Tier | Readonly<GraphicsValues>): SceneKit {
  const container = renderer.domElement.parentElement;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SKY); // covered by the sky dome: applySky still sets it
  const fog = new THREE.FogExp2(SKY, fogDensity(CONFIG.FOG_DAY));
  scene.fog = fog;
  // The physical sky (gfx/skyDome), and the scene's sky hook: applySky ends by handing the sky to it, which sets the
  // tone mapping's exposure, the fog's colour and density, and the dome, from the Sky value alone (no allocation). The draw
  // then writes the fog's colour, and the dome's low haze, by where the camera stands (placeFog, Task 15).
  const sky = new SkyDome();
  scene.add(sky.group);
  // The light from the sky (gfx/envLight): baked at the first compile, live or held; off without half-float targets
  // (R5-10); the dev server's ?env= forces it.
  const env = new EnvLight(scene, sky, pmremBaker(renderer), envFixed(renderer));
  if (import.meta.env.DEV && typeof location !== 'undefined') env.report = (line) => console.log(`ENV ${JSON.stringify(line)}`);
  let fogHex = SKY; // the Sky's fog colour this frame, which dimLights writes the fog from (R4-A3)
  let skyNow: Sky | null = null; // the Sky last applied, by reference: the draw places the fog from it (Task 15)
  let fogK = 1; // a scene's dark on the fog this frame (dimLights' k), written, never multiplied in; 1 with none
  const placed = new THREE.Color(); // the placed fog's colour: made once, written each draw
  let skyFog = false; // the ending's (keepSkyFog): the fog the Sky's own wherever the camera stands, not placed
  const pageGlows = new PageGlows(); // the pages' glows' gain on the scene target (R4-A14)
  const lightShare: LightShare = { night: 0, dim: 1, sun: 1 }; // the grade's vignette's light, this frame's (R3-17)
  /** The aware things (gfx/aware) in the scene, as they joined it: the scene hooks tell them the sky and the values. */
  const aware: Aware[] = [];
  skyHooks.set(scene, (s: Sky): void => {
    lightShare.night = s.night;
    lightShare.sun = s.sunDir.y;
    lightShare.dim = 1; // until a scene's dimLights, after applySky
    setCanyonDim(1); // the canyon's mist, bounce and sheets the same: dimLights, after this, writes their k
    skyNow = s;
    fogK = 1; // and the placed fog's
    renderer.toneMappingExposure = s.exposure;
    fogHex = s.fogColor;
    fog.color.setHex(fogHex);
    fog.density = fogDensity(s.fogFar);
    sky.set(s);
    pageGlows.set(s);
    env.update(s, performance.now()); // after the dome: a live bake is of this frame's sky
    hemi.intensity += env.hemi; // off, the hemisphere carries the sky's light: on applySky's ambient, before dimLights
    for (let i = 0; i < aware.length; i++) aware[i].sky?.(s); // by index: the game applies the sky every frame
  });
  // The story's unlit pieces keep their display colours under ACES (gfx/unlit, DisplayHold), and the pages' glows take
  // their gain (gfx/pageGlow): each as its group joins the scene, and again at each compile for any that joined deeper.
  // The scene hooks: every aware thing in a group that joins the scene is told the values in force at once, then each
  // change (applyGraphics) and each sky (the hook above); one in a group that leaves hears no more. Only joining and
  // leaving allocate. The contract (gfx/aware): a thing is under its root before the root joins the scene, the root leaving
  // stops it, and the handlers never add or remove the scene's children.
  let told: Readonly<GraphicsValues> | null = null; // the values in force, once the first applyGraphics has run
  const onChildAdded = (e: { child: THREE.Object3D }): void => {
    holdDisplaySets(e.child);
    pageGlows.attach(e.child);
    for (const a of awareIn(e.child)) {
      aware.push(a);
      if (told) a.graphics?.(told);
    }
  };
  const onChildRemoved = (e: { child: THREE.Object3D }): void => {
    for (const a of awareIn(e.child)) {
      const i = aware.lastIndexOf(a);
      if (i >= 0) aware.splice(i, 1);
    }
  };
  scene.addEventListener('childadded', onChildAdded);
  scene.addEventListener('childremoved', onChildRemoved);

  const camera = new THREE.PerspectiveCamera(VIEW_FOV, 1, 0.1, VIEW_FAR);
  camera.rotation.order = 'YXZ';

  const hemi = new THREE.HemisphereLight(0xdfeaf5, 0x6e6250, 1.3);
  const sun = new THREE.DirectionalLight(0xfff0dc, 2.6); // its shadows and their map size are the values': applyGraphics
  const cam = sun.shadow.camera;
  cam.left = cam.bottom = -SHADOW_EXTENT;
  cam.right = cam.top = SHADOW_EXTENT;
  cam.near = SHADOW_NEAR;
  cam.far = SHADOW_FAR;
  cam.updateProjectionMatrix();
  sun.shadow.bias = -SHADOW_BIAS_M / (SHADOW_FAR - SHADOW_NEAR);
  sun.shadow.normalBias = 0.04;
  scene.add(hemi, sun, sun.target);

  // The lantern is always in the scene, dark until lit: three.js recompiles every material when the number of lights
  // changes (ruling R12). The camera joins the scene so its child light is rendered.
  const lantern = new THREE.PointLight(LANTERN_COLOR, 0, CONFIG.LANTERN_RANGE, LANTERN_DECAY);
  lantern.name = 'lantern';
  lantern.castShadow = false;
  lantern.position.set(...LANTERN_AT);
  camera.add(lantern);
  scene.add(camera);
  // Night's strength on screen at any exposure (Task 8 F1-1): the sky's exposure scales the lantern's light with
  // everything else, so it is divided out again, to the settled night's. One multiply on a uniform; no program changes.
  const nightExposure = skyAt(HELD_NIGHT).exposure;
  let lanternOn = false, lanternScale = 1;
  const setLantern = (on: boolean): void => {
    lanternOn = on;
    lantern.intensity = on ? (LANTERN_INTENSITY * lanternScale * nightExposure) / renderer.toneMappingExposure : 0;
  };
  const scaleLantern = (scale: number): void => {
    if (scale === lanternScale) return;
    lanternScale = scale;
    setLantern(lanternOn);
  };
  const mountLantern = (hand: Readonly<{ x: number; y: number; z: number }> | null): void => {
    if (hand === null) {
      if (lantern.parent !== camera) camera.add(lantern);
      lantern.position.set(LANTERN_AT[0], LANTERN_AT[1], LANTERN_AT[2]);
      return;
    }
    if (lantern.parent !== scene) scene.add(lantern);
    lantern.position.set(hand.x, hand.y, hand.z);
  };
  const eyeAt = new THREE.Vector3();
  const lanternEye = (out: { x: number; y: number; z: number }): { x: number; y: number; z: number } => {
    camera.updateMatrixWorld();
    eyeAt.set(LANTERN_AT[0], LANTERN_AT[1], LANTERN_AT[2]).applyMatrix4(camera.matrixWorld);
    out.x = eyeAt.x;
    out.y = eyeAt.y;
    out.z = eyeAt.z;
    return out;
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

  const placeEye = (p: { x: number; z: number; yaw: number; pitch: number }, shake: number, seconds: number, eye: number, fov = VIEW_FOV): void => {
    camera.position.set(
      p.x + shake * Math.sin(seconds * 71),
      eye + shake * Math.sin(seconds * 89 + 1.3),
      p.z + shake * Math.sin(seconds * 79 + 2.6),
    );
    // Player yaw grows clockwise from above; three.js turns counter-clockwise about +y.
    camera.rotation.set(p.pitch, -p.yaw, 0);
    // A story scene's lens never outlives it. Only the sprint response can widen the default eye.
    if (camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  };

  const placeCamera = (c: StoryCam): void => {
    camera.position.set(c.x, c.y, c.z);
    camera.lookAt(c.lookX, c.lookY, c.lookZ);
    if (camera.fov !== c.fov) {
      camera.fov = c.fov;
      camera.updateProjectionMatrix();
    }
  };

  const dimLights = (level: number): void => {
    lightShare.dim = Math.min(1, Math.max(0, level)); // written, not multiplied in: two calls never compound
    const k = STORY_DARK_FLOOR + (1 - STORY_DARK_FLOOR) * lightShare.dim;
    hemi.intensity *= k;
    sun.intensity *= k;
    // The fog's colour and the sky dome by the same k (ruling R4-A3), written from this frame's Sky, never multiplied
    // in, so they cannot compound; the story's held pieces (gfx/unlit) are not dimmed, the shaft's lamps go by setLamp.
    fog.color.setHex(fogHex).multiplyScalar(k);
    fogK = k; // the draw's placed fog, by the same k
    sky.dim(k);
    setCanyonDim(k); // the canyon's mist, bounce and sheets by the same k, written, never multiplied in
    // The light from the sky by the same k. Multiplied in, as the lights are, and as safely: the sky hook's env.update
    // sets it from the Sky every frame, and Game calls applySky, then dimLights, so it cannot compound (R5-2).
    scene.environmentIntensity *= k;
    // The aware things' own glows (the base's motes) by the same k, each written from what this frame's sky set (gfx/aware).
    for (let i = 0; i < aware.length; i++) aware[i].dim?.(k);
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

  // The frame's finish: the scene is drawn straight to the canvas or into the scene target, as the values say.
  const finish = Finish.for(renderer);
  finish.bind(scene, camera, lightShare, sun); // the grade's vignette follows the Sky's night and sun, and the scene's dimming (R3-17)
  /** The drawing camera on the ground: forward, half-width, height (gfx/aware's GroundAhead). Made once, tellEye writes it. */
  const ahead: GroundAhead = { x: 0, z: 0, halfTan: 1, eyeY: 0 };
  // Made once: a frame allocates nothing.
  const drawScene = (): void => renderer.render(scene, camera);
  // Made once, as drawScene is: the eye walk, and the placed fog after it, each from the camera as it stands at the draw.
  const tellEye = (): void => {
    // ---- the eye walk: by index over the aware list; nothing is made
    const x = camera.position.x, z = camera.position.z, y = camera.position.y;
    // The camera's forward (its −z) on the ground, from its quaternion, its world rotation (its parent, the scene, never
    // turns). placeEye and placeCamera both place this one camera, so it is the one that draws, a story shot's fov and all.
    // Under the floor (the trailer's shaft) it tells none, so the herd culls by reach alone.
    const q = camera.quaternion, fx = -2 * (q.x * q.z + q.w * q.y), fz = -(1 - 2 * (q.x * q.x + q.y * q.y));
    const l = Math.sqrt(fx * fx + fz * fz), none = l < 1e-3 || y < 0;
    ahead.x = none ? 0 : fx / l;
    ahead.z = none ? 0 : fz / l;
    ahead.halfTan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect;
    ahead.eyeY = y;
    for (let i = 0; i < aware.length; i++) aware[i].eye?.(x, z, ahead);
    // ---- end of the eye walk
  };
  /**
   * The fog's colour where the eye is (stage 3 Task 15, F-1): placedFog from the Sky last applied and the camera as it
   * stands, times the scene's dark, written over what the sky hook and dimLights wrote (the Sky's), never multiplied in,
   * so a second draw is the same as one. The dome's low haze takes the placed colour too, under the dome's own dark
   * (skyDim, the same k), so the fog meets the dome without a seam (SR-1(d)). Nothing is made.
   */
  const placeFog = (): void => {
    if (skyNow === null) return;
    fogHere(skyNow, placed);
    sky.setLow(placed);
    fog.color.copy(placed).multiplyScalar(fogK);
  };
  /** The fog's colour where the camera stands, undimmed, into `out`: placedFog, or the Sky's own while keepSkyFog holds. */
  const fogHere = (s: Sky, out: THREE.Color): THREE.Color => (skyFog ? out.setHex(s.fogColor) : placedFog(s, camera.position.x, camera.position.z, out));
  const placedFogColor = (out: THREE.Color): THREE.Color => (skyNow === null ? out.copy(fog.color) : fogHere(skyNow, out).multiplyScalar(fogK));
  const keepSkyFog = (on: boolean): void => void (skyFog = on);
  const showSky = (on: boolean): void => void (sky.group.visible = on);
  const draw = (): void => {
    tellEye(); // after placeEye or placeCamera, before the frame: each aware thing hears where the eye is now
    placeFog(); // and the fog is the new place's on a cut's first frame (story rule 1)
    finish.draw(drawScene);
  };
  const compileWaiting = (): Promise<unknown> => renderer.compileAsync(scene, camera);
  const compilePlain = (): Set<THREE.Material> => renderer.compile(scene, camera);
  /** The fallback for a compileAsync that rejects; none for a lost context (ContextLost): nothing would be built. */
  const compileAgain = (e: unknown): Set<THREE.Material> | undefined => (e instanceof ContextLost ? undefined : finish.compile(compilePlain));
  const compile = (): Promise<unknown> => {
    holdDisplaySets(scene); // DisplayHold and the page glows' gain first, so their programs compile here, before play
    pageGlows.attach(scene);
    // Then the light from the sky, once (R5-4): its map is on the scene before the lit materials compile for it.
    if (!env.built) env.build(skyAt(HELD_DAY), skyAt(HELD_NIGHT));
    return finish.compile(compileWaiting).catch(compileAgain);
  };
  const buffer = new THREE.Vector2();
  /** Sizes the Finish's targets to the drawing buffer, which the container's size and the pixel ratio make. */
  const fitFinish = (): void => {
    renderer.getDrawingBufferSize(buffer);
    finish.setSize(buffer.x, buffer.y);
  };
  const onRestored = (): void => {
    finish.contextRestored();
    env.contextRestored();
  };
  renderer.domElement.addEventListener('webglcontextrestored', onRestored);

  let lastValues: Readonly<GraphicsValues> = typeof start === 'string' ? presetValues(start, DESKTOP) : start;
  let lastChosen = chosenSource?.() ?? lastValues;
  let lastScale = 1;
  /** The tier the old Graphics row last asked for, as setQuality compares against it. */
  let asked: Tier = typeof start === 'string' ? start : legacyTier(lastValues);
  let quality = { tier: legacyTier(lastValues), scale: lastScale };
  /** The container's CSS size now (the window's without one). */
  const cssSize = (): { w: number; h: number } => ({
    w: container?.clientWidth || window.innerWidth,
    h: container?.clientHeight || window.innerHeight,
  });
  const applyGraphicsNow = (v: Readonly<GraphicsValues>, scale: number, chosen: Readonly<GraphicsValues> = v): boolean => {
    // The very values and chosen values applied last, handed back (keep-smooth's scale step, setQuality's scale): a change
    // of the render scale alone. It moves no tier, no shadows and no route, so nothing new may cast or be drawn, and the
    // warm in play is not asked for it below. The GraphicsController hands the same objects back only while no value has
    // changed (its values are never written in place).
    const scaleAlone = v === lastValues && chosen === lastChosen;
    lastValues = v;
    lastChosen = chosen;
    lastScale = scale;
    quality = { tier: legacyTier(v), scale };
    const { w, h } = cssSize();
    const toggled = applyGraphics(renderer, sun, v, scale, w, h);
    fitFinish();
    const rerouted = finish.apply(finishPlan(v, chosen, floatTargets(renderer)));
    env.setRoute(finish.plan.route); // the direct route never bakes in play (R5-3)
    sky.graphics(v); // the day dome's clouds follow the effects (gfx/skyDome, B7)
    // Texture quality reaches the session's sets (keep-smooth never steps it, so v's is the one chosen); setQuality
    // returns at once when it is the quality in force, so every apply may call it. Then the aware things hear v as drawn:
    // its glow is the plan's, so a device with no half-float targets (drawn direct, no bloom, whatever v says) is heard
    // as one without Glow & colour. A copy only when the two differ, and an apply is never per frame. lastValues stays
    // the controller's own object, which scaleAlone compares.
    sessionSurfaces().setQuality(v.textures);
    const heard = finish.plan.glow === v.glow ? v : { ...v, glow: finish.plan.glow };
    told = heard;
    for (let i = 0; i < aware.length; i++) aware[i].graphics?.(heard);
    // Once they have (the people's tier, which says who may cast): in play, the warm in play, if v makes a kind new.
    // Most changes compile nothing (Medium to High keeps the shadows and the route), so nothing else would warm the
    // people's body depth before a frame draws it (Finish.warmAfterChange, jtidy fix round 2).
    if (!scaleAlone) finish.warmAfterChange();
    return toggled || rerouted;
  };
  const setQuality = (tier: Tier, scale: number): boolean => {
    // Warning: a new tier steps Texture quality too, as presetValues(tier).textures reaches Surfaces; nothing calls this in play.
    if (tier !== asked) {
      asked = tier;
      return applyGraphicsNow(presetValues(tier, DESKTOP), scale);
    }
    if (scale === lastScale) return false;
    return applyGraphicsNow(lastValues, scale, lastChosen);
  };
  applyGraphicsNow(lastValues, 1, lastChosen);

  const resize = (): void => {
    const { w, h } = cssSize();
    // The screen or the window may have changed: the ratio is worked out afresh from the size, the screen's ratio and the values.
    const ratio = pixelRatioForBudget(w, h, window.devicePixelRatio, lastValues.pixelBudget, lastScale);
    if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio);
    renderer.setSize(w, h);
    fitFinish();
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  resize();
  window.addEventListener('resize', resize);
  const stopRatio = watchPixelRatio(window, resize);
  const dispose = (): void => {
    window.removeEventListener('resize', resize);
    stopRatio();
    renderer.domElement.removeEventListener('webglcontextrestored', onRestored);
    finish.unbind();
    skyHooks.delete(scene);
    scene.removeEventListener('childadded', onChildAdded);
    scene.removeEventListener('childremoved', onChildRemoved);
    aware.length = 0;
    setCanyonDim(1); // CANYON is the session's: a scene disposed in its dark leaves no stone dimmed (ledger 173)
    env.dispose();
    sky.dispose();
    disposeObjects(scene);
  };

  return {
    renderer, scene, camera, lights: { hemi, sun }, sunDir, get quality() { return quality; }, applyGraphics: applyGraphicsNow, setQuality, resize, followShadow, setLantern, scaleLantern, mountLantern, lanternEye,
    draw, placedFogColor, keepSkyFog, showSky, compile,
    fitFarToFog, setFar, placeEye, placeCamera, dimLights, dispose,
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

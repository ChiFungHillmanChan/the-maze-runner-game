import * as THREE from 'three';
import { CONFIG } from '../../config';
import { probeCardRequested, type ProbeCard } from '../../dev/probeCard';
import { buildGrass, type GrassUniforms } from '../base/grass';
import { buildTree, type TreeShape } from '../base/trees';
import { unwornMask } from '../base/trodden';
import { HuskHerd, type HerdFigure } from '../husk/herd';
import { HuskMotion } from '../husk/pure/motionDriver';
import { idlePhase } from '../husk/pure/rig';
import { applyGraphics } from '../scene';
import { applySky, skyAt } from '../sky';
import { FRAME_FIT_MS, GPU_FIT_MS, autoCap, classifyRenderer, frameMs, medianMs, type Measured } from './auto';
import { awareIn } from './aware';
import { EnvLight, pmremBaker, warmEnv, type EnvBaker } from './envLight';
import { HELD_DAY, HELD_NIGHT } from './envPolicy';
import { Finish, floatTargets, type FinishHold } from './finish';
import { FULL_LIGHT } from './finishPasses';
import { finishPlan, type FinishPlan } from './finishPlan';
import { buildProbeCards, buildProbeSheet } from './probeParts';
import { presetValues, type Device, type GraphicsValues, type Preset } from './settings';
import { SkyDome } from './skyDome';
import { WARM_STEP_MIN_IDLE_MS } from './startup';
import { fogDensity } from './skyLook';
import { sessionSurfaces } from './surfaces';

// Auto's measuring half: draws a fixed test scene into the real canvas (behind the opaque title screen) at each preset and
// times it. Browser only. The verdict is pure code in auto.ts. It draws what the game draws: the scene is lit as a run
// is (R6-5), the sky dome at dusk (spec §6.4), exponential fog and a held light from the sky, and each preset goes
// through the session's Finish on its own plan, so its finishing passes and its smoothing are in its time. Stage 2's
// main cost is in it too (P9): the yard's grass round the eye and one tree, each told the preset's values as a run tells
// them. The tree's bark wears the session's set as it is when the test measures; the grass's mask and the tree's needle card
// are the probe's own stand-ins (R12b-1), since at a first start the session's stand in as no grass and clear cards. And
// what the yard draws beyond those (R6-9, gfx/probeParts): a layer of the tree's cut-out cards and one blended sheet.

/**
 * The look of the scene the test draws, saved in Auto's record (settings AutoRecord.look). When the stamp saved there is
 * not this one, Auto measures again at the next load (needsTest), so a pick made on a lighter scene does not stand on a
 * computer the heavier one would burn. Bump this whenever what the test draws changes its cost materially (a new
 * kind of thing in the scene, a change of how much of it); leave it for a change that does not move the time.
 */
// 2: R6-9, the card layer and the blended sheet (gfx/probeParts); 3: B9, the herd of PROBE_HUSKS Husks; 4: lane huskrig,
// the herd posed from its joint texture (the fetch the game pays, a walk mid-stride); 5: lane busyprobe, the busy frame
// (busyDraws): the chip is timed at work, not idling at a lower clock, so a pick made on the idle reading is made again.
export const PROBE_LOOK = 5;

/** The graphics chip's name: the unmasked renderer when the browser shows it, else the plain one, else ''. Never throws. */
export function rendererString(r: THREE.WebGLRenderer): string {
  try {
    const gl = r.getContext();
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const unmasked: unknown = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : null;
    const v: unknown = unmasked || gl.getParameter(gl.RENDERER);
    return typeof v === 'string' ? v : '';
  } catch (e) {
    console.warn('[shiftwall] graphics test: the renderer name could not be read', e);
    return '';
  }
}

const WALK: readonly Preset[] = ['high', 'medium', 'low'];
const WARMUP = 20;
const MEASURE = 60;
/**
 * Fewest measured times before a preset whose times run over twice the limit is ended early, before its k is chosen
 * (busyDraws), and before the preset in progress counts when the test is stopped (R22s). With a timer they are chip times,
 * one a query, at whatever k: the unit the early stop counts in.
 */
const MIN_EARLY = 10;

/**
 * The chip time a busy frame fills (busyDraws): two frames of a preset that just fits, bounded by BUSY_MAX, behind the
 * title, for a preset's measured frames once per install (R1 ruling). A 60 Hz value: a faster display's frame scales
 * it down (busyScale). It passes the 16.7 ms frame: a chip already at full clock at 8.35 to 12 ms a draw gets k 2, and
 * the timer over-reads past the frame, so it reads dearer: a false Low at worst, never a pass (the safe side).
 */
export const BUSY_TARGET_MS = 2 * GPU_FIT_MS;
/** The most draws a busy frame holds: each is a whole frame's work on the main thread too, so a chip too fast to fill the target costs a frame at most 4 frames' submits. */
export const BUSY_MAX = 4;
/**
 * R15k, the guard's band: a one-draw time from GPU_FIT_MS up to this, at a preset not the walk's last, is timed at 2
 * draws a frame. A 60 Hz value, scaled as BUSY_TARGET_MS is (busyScale). The calibration (CALIB-2) found this M5's chip
 * in one of two clock states, about 12 to 14 or 6.6 to 9 ms a draw; when a preset's first ten frames fall in the slow
 * one, its idle Medium (12.1 to 12.7) kept one draw and read Low. Two draws a frame clock it up. At 60 Hz they rescue
 * an idle draw up to about 13.7 ms: past it, two draws' work passes the 16.7 ms frame and the chip timer over-reads
 * (High at 2 draws read 16.6 to 17.5 a draw against 14.2 at one). A chip truly that slow reads no better at 2 draws, and
 * worse once it over-reads, so it still fails: the band can only rescue a false Low, never pass a slow chip.
 */
export const BUSY_BAND_MAX = 13.7;
/** A 60 Hz display's frame (ms): what BUSY_TARGET_MS and BUSY_BAND_MAX are for. */
const FRAME_60HZ_MS = 1000 / 60;
/**
 * The part in 10^9 by which busyDraws' quotient (budget / draw) may fall short of a whole number and still count as it:
 * float noise only. A frames' median from summed stamps can read 8.333333333328 for 1000 / 120, and 12 / 4 is still 3.
 * k x draw never passes the scaled budget by more than this part; a real frame short of the rate (8.3 ms) is not lifted.
 */
const QUOTIENT_SLACK = 1e-9;

/**
 * What BUSY_TARGET_MS and BUSY_BAND_MAX are multiplied by for a display whose frame is `frameMs` (R15k):
 * min(1, frameMs / (1000 / 60)). 1 at 60 Hz or slower; at 120 Hz (ProMotion) one half, as the frame two draws would
 * pass is half as long. 0 for a frame not read (none, or not over 0): one draw.
 */
export function busyScale(frameMs: number): number {
  return frameMs > 0 ? Math.min(1, frameMs / FRAME_60HZ_MS) : 0;
}

/**
 * How many times a measured frame draws the scene in its one timer query (lane busyprobe), from `perDraw`, the mean of a
 * preset's chip times at one draw a frame, on a display whose frame is `frameMs` (the median of the preset's first ten,
 * 60 Hz if not given). A chip that idles part of a frame runs at a lower clock and its timer reads the same work as more
 * time (this M5's Medium reads about 9.5 ms idle for 4 to 5 ms of work), while the prices (HIGH_PRICE, MEDIUM_PRICE)
 * are a chip's rate at work. With `scale` = busyScale(frameMs):
 * - a draw under GPU_FIT_MS gets as many draws as fill BUSY_TARGET_MS x scale, at most BUSY_MAX and at least 1 (2 or
 *   more at 60 Hz; at 120 Hz a 9 ms draw gets 1, as two would pass its frame and over-read);
 * - R15k: a draw from GPU_FIT_MS up to BUSY_BAND_MAX x scale gets 2 (an empty band from about 68 Hz up);
 * - a draw past that, or an unread one, gets 1: a chip at work that misses the line a draw cannot fit at any k.
 * The walk's last preset (Low) never asks: it is never busy (runProbe).
 */
export function busyDraws(perDraw: number, frameMs: number = FRAME_60HZ_MS): number {
  const scale = busyScale(frameMs);
  if (perDraw >= GPU_FIT_MS && perDraw < BUSY_BAND_MAX * scale) return 2;
  if (!(perDraw >= 0 && perDraw < GPU_FIT_MS)) return 1;
  const k = Math.floor(((BUSY_TARGET_MS * scale) / perDraw) * (1 + QUOTIENT_SLACK));
  return k >= 1 ? Math.min(BUSY_MAX, k) : 1;
}
/** The chip times a preset measured at k draws a frame ends at: MEASURE draws' worth (fix round 1, I2), so a busy preset's verdict reads as many draws as one at k 1, in a k-th of the busy frames. */
export function measureTimes(k: number): number {
  return Math.ceil(MEASURE / k);
}
/**
 * How long the test may spend on frames that measure, summed over its presets (R15j): warm-up and measured frames count.
 * Building the scene, each preset's compile (prepare, its warm draws too), each preset's first frame, which builds
 * whatever those missed, and the frames that bring the staged meshes in after it (stageFirstFrames), each one's first
 * draw, do not.
 */
const DEADLINE_MS = 8000;
/**
 * Shows the staged meshes (`staged`: stage 2's and R6-9's) as a preset's frame `drawn` (0: its first) draws them (P9):
 * none in its first, which draws the scene as it was before them, then one more a frame, all from the sixth on. A mesh's
 * first draw is where the driver readies its programs for the frame's target, tens of ms each on a fast chip, so no
 * frame (each a task of its own) holds more than one's. Those frames are warm-up frames (WARMUP is more), so every
 * measured frame draws them all.
 */
function stageFirstFrames(staged: readonly THREE.Object3D[], drawn: number): void {
  for (let i = 0; i < staged.length; i++) staged[i].visible = i < drawn;
}
/** How long the test may take in all, from the call, however slow its compiles. */
const WALL_CAP_MS = 20_000;
/** The longest a step waits for an idle slice: a page never idle still gets its test. */
const IDLE_WAIT_MS = 200;
const SLOTS = 6;

/** A 512 px noise texture from an integer hash, so the same every time. */
function noiseTexture(): THREE.DataTexture {
  const n = 512;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0;
      h = Math.imul(h ^ (h >>> 13), 1274126177);
      const v = 90 + ((h ^ (h >>> 16)) & 0x7f);
      const i = (y * n + x) * 4;
      data[i] = v;
      data[i + 1] = v - 10;
      data[i + 2] = v - 20;
      data[i + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
}

/**
 * The time a preset is judged by.
 * - Frame times (`gpu` false): their median (R22b), so one long task on the main thread is not the pace. A preset stops
 *   early on them only when the median itself passed twice the limit.
 * - The graphics chip's own times: their trimmed mean (frameMs). A preset that stopped early did so because the plain
 *   mean passed twice its limit, so it never gets a time the trim could pull under the limit: the larger of the two.
 * `scratch` is medianMs's sorting space.
 */
export function presetVerdict(samples: readonly number[], stoppedEarly: boolean, gpu: boolean, scratch?: Float64Array): number {
  if (!gpu) return medianMs(samples, scratch);
  const ms = frameMs(samples);
  if (!stoppedEarly || samples.length === 0) return ms;
  return Math.max(ms, samples.reduce((sum, x) => sum + x, 0) / samples.length);
}

// Both prices are ratios of the game's rate to the test's, on the scene and the timing the test had when they were
// measured: a PROBE_LOOK bump (what the test draws, or how it times it) re-calibrates them.
/** High's price on the chip: uncapped, the test clears High at 0.88x the game's rate (R6-9's work-rate calibration). */
export const HIGH_PRICE = 1.22;
/** Medium's price on the chip: uncapped, the test clears Medium at 0.90x the game's rate (the same calibration). */
export const MEDIUM_PRICE = 1.19;

/**
 * What a preset's graphics-chip time is multiplied by before it is judged: the game's cost of that preset, not the test
 * scene's, so Auto's pick, the early stop and the cut all see the game's time. Low is unpriced. Frame times are
 * unpriced too: held to the display, they say a frame was ready in time, not what it cost.
 */
export function chipPrice(preset: Preset, gpu: boolean): number {
  if (!gpu) return 1;
  return preset === 'high' ? HIGH_PRICE : preset === 'medium' ? MEDIUM_PRICE : 1;
}

export interface ProbeScene {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  sun: THREE.DirectionalLight;
  /** The sky dome, at dusk. */
  sky: SkyDome;
  /**
   * What the Finish does for a run at `values` on a device that can (`float`) or cannot draw into half-float targets
   * (floatTargets): the plan the test draws that preset on. A run's plan, with no keep-smooth steps (R6-3).
   */
  finishFor(values: Readonly<GraphicsValues>, float: boolean): FinishPlan;
  /**
   * Builds the light from the sky on `r`, once (prepare, R6-2): held, as a run on a machine that cannot bake in play,
   * so its day and night maps are baked and no bake is timed; off where `r` cannot draw into half-float targets, as a
   * run there is (R5-10), baking nothing.
   */
  light(r: THREE.WebGLRenderer): void;
  /**
   * Tells the grass and the tree the graphics values `values` (P9), as a run tells its aware things: each one's
   * graphics(v), which sets counts, draw ranges and uniforms only, so no program changes. Until told, both draw as High.
   */
  graphics(values: Readonly<GraphicsValues>): void;
  /**
   * Stage 2's meshes, R6-9's and B9's, in the order a preset's first frames bring them in (P9): the grass, the tree's bark,
   * its cards, the card layer, the sheet, then the herd's stone, root, core, halo and rag. Each one's first draw, where the
   * driver readies its programs for the frame's target, is the cost of a warm step, so runProbe gives each a frame of its
   * own (stageFirstFrames). Shown as built.
   */
  readonly staged: readonly THREE.Mesh[];
  /**
   * Those of `staged` that never cast in the test, as built: the grass, the bark (R12b-2), the sheet, and the herd's core,
   * halo and rag. The shadow pass's warm draws never see them, so none builds a depth program that no draw of the test would use.
   */
  readonly neverCast: readonly THREE.Mesh[];
  /**
   * Frees what the scene made, the grass's, the tree's and the sheet's geometries and materials, the card layer's
   * instances, the herd's own (HuskHerd.dispose, its root out of the scene first), and the probe's own mask and card among
   * it; never the session's texture sets, the herd's materials or the Husk shape.
   */
  dispose(): void;
}

/** The sky the test is drawn under: dusk (spec §6.4), as the shots tool's dusk views. */
const DUSK_AT = { day: 1, phase: 'dusk', t: CONFIG.DUSK / 3 } as const;

/**
 * The renderer's baker without its release: the dome warmEnv kept is the first run's to let go, once that run has
 * baked with its own, so the sky program it compiled is still there for it (R5-14).
 */
function keepingBaker(r: THREE.WebGLRenderer): EnvBaker {
  const baker = pmremBaker(r);
  return { bake: (s) => baker.bake(s), timeBake: (s) => baker.timeBake(s) };
}

/** The probe's own mask's and card's side, in texels (R12b-1): small, so each is made and sent up in a moment. */
const OWN_TEXELS = 64;
/**
 * The probe's mask's grass (fix round 2): its texels (2.5 m a side over MASK_SPAN) chequered, grass at full height where
 * i + j is odd (the eye's own texel among them) and bare between. Of the blades the eye sees (in the view, their feet not
 * behind a slab), the grass it grows stands about as tall on the screen as the painted yard mask's does from there, its
 * paths, props and patches: their heights over their distances 1.07 times the painted's at High, 1.03 at Medium; more of
 * them grow (1.16, 1.12) and they cover more of the screen (1.16). Never less, so the test never reads cheaper than the
 * painted yard (its test pins 0.97 to 1.10 on height over distance).
 */
const OWN_GRASS = { share: 255 } as const;
/**
 * The probe's card's cover: an ellipse round the card's middle, OWN_CARD.across of its width and OWN_CARD.along of its
 * length from the middle, opaque inside and clear out: about the painted needle card's share, 0.32 (its test pins it).
 * Solid, as the painted card's needles are at a distance: its share holds at every mip level a card is drawn at, where a
 * fine dither would blur under the alphaTest. Its colour, a needle's dark green, is not its cost.
 */
const OWN_CARD = { across: 0.25, along: 0.41, rgb: [49, 70, 40] } as const;

/** A texture of the probe's own, OWN_TEXELS a side, sampled as `like` (the session set's it stands in for) is, marked for upload. */
function ownTexture(data: Uint8Array<ArrayBuffer>, like: THREE.Texture): THREE.DataTexture {
  const t = new THREE.DataTexture(data, OWN_TEXELS, OWN_TEXELS, THREE.RGBAFormat);
  t.wrapS = like.wrapS;
  t.wrapT = like.wrapT;
  t.magFilter = like.magFilter;
  t.minFilter = like.minFilter;
  t.generateMipmaps = like.generateMipmaps;
  t.anisotropy = like.anisotropy;
  t.colorSpace = like.colorSpace;
  t.channel = like.channel;
  t.flipY = like.flipY;
  t.repeat.copy(like.repeat);
  t.offset.copy(like.offset);
  t.needsUpdate = true;
  return t;
}

/** The probe's mask's texels (OWN_GRASS), RGBA with the share in every colour channel, as the painted mask's. */
function ownMaskTexels(): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(OWN_TEXELS * OWN_TEXELS * 4);
  for (let j = 0; j < OWN_TEXELS; j++) {
    for (let i = 0; i < OWN_TEXELS; i++) {
      const v = (i + j) % 2 === 1 ? OWN_GRASS.share : 0, k = (j * OWN_TEXELS + i) * 4;
      out[k] = out[k + 1] = out[k + 2] = v;
      out[k + 3] = 255;
    }
  }
  return out;
}

/** The probe's card's texels (OWN_CARD), RGBA. */
function ownCardTexels(): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(OWN_TEXELS * OWN_TEXELS * 4), [r, g, b] = OWN_CARD.rgb;
  for (let j = 0; j < OWN_TEXELS; j++) {
    for (let i = 0; i < OWN_TEXELS; i++) {
      const x = ((i + 0.5) / OWN_TEXELS - 0.5) / OWN_CARD.across, y = ((j + 0.5) / OWN_TEXELS - 0.5) / OWN_CARD.along, k = (j * OWN_TEXELS + i) * 4;
      out[k] = r;
      out[k + 1] = g;
      out[k + 2] = b;
      out[k + 3] = x * x + y * y <= 1 ? 255 : 0;
    }
  }
  return out;
}

/** The slabs' grid: COLS across by ROWS deep, PITCH m apart, the first column at x = -160 and the first row at z = 40. */
const COLS = 40;
const ROWS = 50;
const PITCH = 8;
const SLAB_Y = 15;
const slabX = (col: number): number => (col - COLS / 2) * PITCH;
const slabZ = (row: number): number => 40 - row * PITCH;

/** How many Husks the test draws: the bench's count, a night's handful (B9: Auto prices the herd the game draws). */
export const PROBE_HUSKS = 6;
/** The camera's place, and the distances (m, down the corridor) and sides the six Husks stand at: 4 to 24 m, in the corridor's four metres. */
const EYE_AT = { x: 4, y: 1.7, z: 30 } as const;
const HUSK_AT: readonly (readonly [distance: number, side: number])[] = [[4, 0.8], [8.8, 1], [13.6, -1], [18.4, -0.6], [21.2, 0.6], [24, 0]];
/**
 * Figure i's pose (lane huskrig): a walk mid-stride, as the game's motion makes it (pure/motionDriver.ts' HuskMotion, seeded
 * as a pool's figure i is, idlePhase(i)): the patrol played hard, then 30 + 7i frames of 1/60 s at the patrol's 2 m/s, so
 * the six stand at different points of the stride. Copied into an array of its own; deterministic (no clock, no random).
 */
function walkPose(i: number): Float32Array {
  const m = new HuskMotion(idlePhase(i));
  m.play('patrol', true);
  for (let k = 0; k < 30 + 7 * i; k++) m.update(1 / 60, 2 / 60, 0);
  return Float32Array.from(m.packed);
}

/**
 * The six figures of the test's herd (B9): on the corridor's floor, each facing the camera (a Husk faces local -z, so its
 * yaw is atan2(-dx, -dz) of the way to the eye), shown, bodies up (bodyY 0), cores full, arms down (unread with a pose), a
 * clock apiece 1.1 s on from the last so the pulses differ, and each walking mid-stride (walkPose), so Auto pays the
 * joint fetch the game pays. Made once: the herd reads them each frame, and the probe allocates nothing. The herd is told
 * no eye (the probe never calls its Aware.eye), so it culls nothing and packs all of them.
 */
export const PROBE_FIGURES: readonly HerdFigure[] = HUSK_AT.map(([distance, side], i): HerdFigure => {
  const x = EYE_AT.x + side, z = EYE_AT.z - distance;
  return {
    shown: true, x, z, yaw: Math.atan2(-(EYE_AT.x - x), -(EYE_AT.z - z)), bodyY: 0, armL: 0, armR: 0, core: 1, clock: Math.round(i * 11) / 10,
    pose: walkPose(i),
  };
});

/** The tree's shape: the forest's commonest, the one buildForest stands the most of (trees.ts's mix). */
const TREE_SHAPE: TreeShape = 'pine';
/**
 * Where the tree stands: 15 m ahead of the camera and 2 m to its right, its foot on the ground. The pine is 12 m tall, and
 * the camera's 70° view, its eye 1.7 m up, holds that height whole only from 14.7 m out; 2 m off the corridor's middle, its
 * crown still shows mostly down the corridor rather than behind the slabs either side.
 */
const TREE_AT = new THREE.Vector3(6, 0, 15);

/**
 * 2,000 wall slabs (4 x 30 x 0.5 m) in a corridor grid on a 200 m ground, a shadowed sun and a sky light, under the
 * sky dome at dusk in its exponential fog, as a run's scene has them (createScene's sky hook, set once: the sky is
 * still). The light from the sky comes later (light). Then stage 2's main cost (P9):
 * - the yard's grass (buildGrass), at the world's origin as grass.ts draws it: its blades stand in a tile round the eye,
 *   so the camera at (4, 30), inside the yard, stands in it as a player does there, blades out to the preset's grass
 *   radius. They grow from the probe's own mask (OWN_GRASS), as tall on the screen as the painted yard mask grows, and
 *   the slabs are not cleared from it, since a blade inside a slab is hidden in it: its vertices run either way, and its
 *   few fragments fail the depth test behind the slab drawn before it.
 * - one tree of the commonest shape (buildTree) at TREE_AT, whole in the view, its cards casting and taking shadows.
 * - R6-9's two parts (gfx/probeParts), the yard's cost the grass and the tree did not foretell: the card layer, a stand of
 *   the tree's own cards down the corridor (its geometry and material), and the sheet, one blended quad across the view
 *   over the slabs' noise.
 * - B9's herd: PROBE_HUSKS Husks (PROBE_FIGURES) standing in the corridor, the game's own five instanced meshes (HuskHerd),
 *   so Auto prices the herd a night draws. The herd is told no eye (nothing here calls its Aware.eye), so it culls nothing.
 *   Its materials are the session's (huskMaterials): stand-ins until the sets paint, as every material of the test is, and
 *   told neither the sky nor a preset's values: they are a run's too.
 * The bark wears the session's set (sessionSurfaces: a stand-in until painted, never freed here). The mask and the needle
 * card are the probe's own (R12b-1, ownTexture): at a first start the session's are still stand-ins of no grass and
 * clear cards, which would time bare ground and cards that draw nothing. They are made here, sent up as any texture of
 * the probe's is (the session's upload pacer, which holds the session's sets while the test runs, never holds them), put
 * into no session set, and freed with the scene. Both draw as High until told (graphics). Their materials are made after the slabs', so they draw after the slabs: three orders a frame's opaque
 * draws by material first. `cardOf` 'painted' (the dev server's card split, ledger 249: never a player's) leaves the
 * session's needle card on the cards in place of the probe's own, and makes none. Exported for its test.
 */
export function buildProbeScene(aspect: number, cardOf: ProbeCard = 'own'): ProbeScene {
  const dusk = skyAt(DUSK_AT);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(); // covered by the dome, as a run's: applySky sets it
  scene.fog = new THREE.FogExp2(dusk.fogColor, fogDensity(dusk.fogFar));
  const sky = new SkyDome();
  sky.set(dusk);
  scene.add(sky.group);
  const tex = noiseTexture();
  const slabGeo = new THREE.BoxGeometry(4, 30, 0.5);
  const slabMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 });
  const slabs = new THREE.InstancedMesh(slabGeo, slabMat, COLS * ROWS);
  slabs.castShadow = slabs.receiveShadow = true;
  // One draw, always in view: no culling test against the camera or the sun. The camera pass still sorts opaque objects
  // by their bounding sphere's centre, and three computes a missing sphere over every instance on the first render (a
  // third of a second on a slow machine, in the test's own frame), so each mesh is given one from the grid's extent:
  // the sphere round the slabs' centres, grown by one slab's own sphere (a slab turned or not).
  slabs.frustumCulled = false;
  slabGeo.computeBoundingSphere();
  const grid = new THREE.Box3(new THREE.Vector3(slabX(0), SLAB_Y, slabZ(ROWS - 1)), new THREE.Vector3(slabX(COLS - 1), SLAB_Y, slabZ(0)));
  slabs.boundingSphere = grid.getBoundingSphere(new THREE.Sphere());
  slabs.boundingSphere.radius += slabGeo.boundingSphere!.radius;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
  const p = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  for (let i = 0; i < COLS * ROWS; i++) {
    const col = i % COLS;
    const row = Math.floor(i / COLS);
    p.set(slabX(col), SLAB_Y, slabZ(row));
    slabs.setMatrixAt(i, m.compose(p, (col + row) % 3 === 0 ? q.copy(turn) : q.identity(), one));
  }
  scene.add(slabs);
  // The ground is a one-instance InstancedMesh of the slabs' material, so the scene needs one program (and one shadow
  // depth program) rather than two: every compile blocks the page for a while on a slow machine.
  const groundGeo = new THREE.PlaneGeometry(200, 200);
  const ground = new THREE.InstancedMesh(groundGeo, slabMat, 1);
  ground.setMatrixAt(0, m.compose(p.set(4, 0, -60), q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2), one));
  ground.receiveShadow = true;
  ground.frustumCulled = false;
  groundGeo.computeBoundingSphere();
  ground.boundingSphere = groundGeo.boundingSphere!.clone().applyMatrix4(m); // the plane's sphere where it lies
  scene.add(ground);
  const surfaces = sessionSurfaces();
  const grass = buildGrass(surfaces); // never culled, as built
  const tree = buildTree(TREE_SHAPE, surfaces);
  tree.position.copy(TREE_AT);
  /** The tree's two meshes, its bark and its cards: one instance each, unculled as every mesh of the test is (R15j). */
  const treeMeshes = tree.children.filter((o): o is THREE.InstancedMesh => (o as THREE.InstancedMesh).isInstancedMesh);
  for (const t of treeMeshes) t.frustumCulled = false;
  const growth = (grass.material as THREE.Material).userData.grass as GrassUniforms;
  const mask = ownTexture(ownMaskTexels(), growth.uMask.value);
  growth.uMask.value = mask;
  // No wear either: the yard's own (render/base/trodden) is laid when a base is built, and the test times the same grass
  // before one and after.
  growth.uTrod.value = unwornMask();
  const needles = (tree.getObjectByName(`trees:${TREE_SHAPE}:leaves`) as THREE.Mesh).material as THREE.MeshStandardMaterial;
  // The dev server's card split (ledger 249) keeps the session's painted card, which is the session's to free.
  const card = cardOf === 'own' ? ownTexture(ownCardTexels(), needles.map!) : null;
  if (card !== null) needles.map = card; // the tree's own material (buildTree's): no other card changes
  const leaves = tree.getObjectByName(`trees:${TREE_SHAPE}:leaves`) as THREE.InstancedMesh;
  const cards = buildProbeCards(leaves); // the tree's cards and material: its card, its program, its Detail distance
  const sheet = buildProbeSheet(tex);
  // The herd (B9): PROBE_HUSKS standing Husks down the corridor, the game's own five meshes (the session's materials and
  // shape: stand-ins until they paint). Told no eye, so it culls nothing; synced once here, so its meshes count all of
  // them from the first compile, and again at every render, from the one array it reads.
  const herd = new HuskHerd(PROBE_HUSKS, () => PROBE_FIGURES);
  herd.sync(PROBE_FIGURES);
  // The stone, the root, the core, the halo, the rag (its root holds the canyon's hearing node too, which is no mesh).
  const herdMeshes = herd.root.children.filter((o): o is THREE.InstancedMesh => (o as THREE.InstancedMesh).isInstancedMesh);
  scene.add(grass, tree, cards, sheet);
  /**
   * Every thing in the scene that hears the sky and the graphics values: the grass and the tree (look page's awareIn). Taken
   * before the herd joins: its materials are the session's, shared with a run's own herd, and its canyon node writes the
   * module's CANYON, so telling them the dusk and each preset would leave the last one in a live run (Test again) that
   * never tells them again. Their programs are the same whatever they are told (uniforms only), so the price is too.
   */
  const aware = awareIn(scene);
  for (const a of aware) a.sky?.(dusk);
  scene.add(herd.root);
  const sun = new THREE.DirectionalLight(0xfff0d8, 2.2);
  sun.position.set(40, 70, 10);
  sun.target.position.set(4, 0, -30);
  sun.shadow.camera.left = sun.shadow.camera.bottom = -60;
  sun.shadow.camera.right = sun.shadow.camera.top = 60;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 250;
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.0005;
  const hemi = new THREE.HemisphereLight(0xb4cbdc, 0x554433, 0.8);
  scene.add(sun, sun.target, hemi);
  applySky(dusk, { hemi, sun }, scene); // the lights' colours and strengths, and the background: the fog is ours
  const camera = new THREE.PerspectiveCamera(70, aspect, 0.1, 250);
  camera.position.set(EYE_AT.x, EYE_AT.y, EYE_AT.z);
  camera.lookAt(EYE_AT.x, EYE_AT.y, -200);
  let env: EnvLight | null = null;
  return {
    scene, camera, sun, sky,
    finishFor: (values, float) => finishPlan(values, values, float),
    light(r) {
      if (env !== null) return;
      env = new EnvLight(scene, sky, keepingBaker(r), floatTargets(r) ? 'held' : 'off');
      env.build(skyAt(HELD_DAY), skyAt(HELD_NIGHT)); // as a run's first compile: before the lit materials compile for it
      sky.set(dusk); // the build leaves the dome at the night it baked last
      env.update(dusk, performance.now()); // the map dusk holds, at dusk's light
      hemi.intensity = dusk.ambient + env.hemi; // off, the hemisphere carries the sky's share, as the sky hook adds it
    },
    graphics(values) {
      for (const a of aware) a.graphics?.(values);
    },
    staged: [grass, ...treeMeshes, cards, sheet, ...herdMeshes],
    // The grass, the bark, the sheet, the core and the halo; the cards, the card layer, the stone and the root cast.
    neverCast: [grass, ...treeMeshes, cards, sheet, ...herdMeshes].filter((m) => !m.castShadow),
    dispose() {
      env?.dispose(); // its maps, the PMREM targets
      sky.dispose();
      slabs.dispose();
      slabGeo.dispose();
      slabMat.dispose();
      ground.dispose();
      groundGeo.dispose();
      tex.dispose();
      sun.shadow.dispose(); // its map and map pass
      // The grass's and the tree's own: geometries, materials, the tree's instance matrices and colours, and the probe's
      // mask and card. The bark's maps are the session's set (Surfaces owns it, and the next run wears it): never freed here.
      mask.dispose();
      card?.dispose();
      grass.geometry.dispose();
      (grass.material as THREE.Material).dispose();
      for (const t of treeMeshes) {
        t.dispose();
        t.geometry.dispose();
        (t.material as THREE.Material).dispose();
      }
      // R6-9's parts: the card layer's own instances (its geometry and material are the tree's, freed above); the
      // sheet's quad and material (its map is the slabs', freed above).
      cards.dispose();
      sheet.geometry.dispose();
      (sheet.material as THREE.Material).dispose();
      // B9's herd: out of the scene first, then its own geometries and instance data (never the session's materials, sets
      // or shape).
      herd.root.removeFromParent();
      herd.dispose();
    },
  };
}

/** The needle card the test's cards wear: its own, but on the dev server the page may ask for the painted one (?probecard=painted, ledger 249). */
function probeCard(): ProbeCard {
  return import.meta.env.DEV && typeof location !== 'undefined' ? probeCardRequested(location.search) : 'own';
}

/** EXT_disjoint_timer_query_webgl2's two constants, which the DOM types lack. */
interface TimerExt {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
}

interface GpuTimer {
  /** Starts timing a render, tagged `tag`; false when every query is still waiting for its result (this render goes untimed). */
  begin(tag: number): boolean;
  end(): void;
  /** Reads the results that are ready, calling `onSample(tag, ms)` for each that was not disjoint. */
  poll(): void;
  dispose(): void;
}

/** A GPU timer over a ring of queries, or null when this context cannot time (not WebGL2, or no extension). */
function makeGpuTimer(r: THREE.WebGLRenderer, onSample: (tag: number, ms: number) => void): GpuTimer | null {
  const gl = r.getContext();
  if (typeof WebGL2RenderingContext === 'undefined' || !(gl instanceof WebGL2RenderingContext)) return null;
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as unknown as TimerExt | null;
  if (!ext) return null;
  const queries = Array.from({ length: SLOTS }, () => gl.createQuery());
  const busy: boolean[] = new Array<boolean>(SLOTS).fill(false);
  const tags: number[] = new Array<number>(SLOTS).fill(-1);
  let next = 0;
  let open = -1;
  return {
    begin(tag) {
      if (busy[next]) return false;
      open = next;
      tags[open] = tag;
      gl.beginQuery(ext.TIME_ELAPSED_EXT, queries[open]);
      return true;
    },
    end() {
      gl.endQuery(ext.TIME_ELAPSED_EXT);
      busy[open] = true;
      next = (open + 1) % SLOTS;
      open = -1;
    },
    poll() {
      let disjoint: boolean | null = null;
      for (let i = 0; i < SLOTS; i++) {
        if (!busy[i] || !gl.getQueryParameter(queries[i], gl.QUERY_RESULT_AVAILABLE)) continue;
        if (disjoint === null) {
          disjoint = !!gl.getParameter(ext.GPU_DISJOINT_EXT);
          // A disjoint event spoils every query still outstanding: their results will be read and thrown away.
          if (disjoint) tags.fill(-1);
        }
        busy[i] = false;
        if (!disjoint && tags[i] >= 0) onSample(tags[i], (gl.getQueryParameter(queries[i], gl.QUERY_RESULT) as number) / 1e6);
      }
    },
    dispose() {
      for (const q of queries) gl.deleteQuery(q);
    },
  };
}

/**
 * Draws the test scene at High (or the cap for the chip and the device, R22a), Medium, then Low, stopping at the first
 * preset that fits, and resolves what it measured. Each preset is drawn and compiled through the renderer's Finish on
 * its own plan (finishFor), lent to the test meanwhile, so a run's compile then (its people's kit, during Test again)
 * is still the run's (R6-7). Always restores the renderer, and the Finish as it found it (R6-1): a run's binding, plan,
 * size and compile state during Test again, or nothing bound, its targets freed. What it resolves:
 * - The presets measured, ending at the first that fits or at Low.
 * - Cut short, by DEADLINE_MS of frames that measure or WALL_CAP_MS from the call: the presets measured, then the one in
 *   progress as not fitting (`cut`), with a finite time over its limit (R15h). Never [], so a computer too slow to
 *   finish gets an answer (Low) and is not tested again on every load.
 * - A preset is judged by the graphics chip's own times where the context can read them (they come in a few frames
 *   late), else by the frame times (R22b). It stops early only on times of the kind it is judged by. The chip's times
 *   for High and Medium are priced (chipPrice) before anything judges them, and resolved priced.
 * - Timed on the chip, a preset measures busy (lane busyprobe): from its first MIN_EARLY chip times on, each frame draws
 *   it k times (busyDraws, chosen once from their mean and the median of its first MIN_EARLY frames, R15k) in its one
 *   query, and every time is a draw's (the query's over k). The times at one draw, and those still in flight, are
 *   dropped when k rises, so a preset is judged at one k, and its result says which (`k`); it ends at measureTimes(k)
 *   times, the same MEASURE draws. The walk's last preset, always Low, is never busy: the answer is Low whatever it
 *   reads. Without a timer every frame draws it once.
 * - Stopped by an abort (Play) or a hidden page (R22s): the presets measured, and the one in progress when it has
 *   MIN_EARLY times of the kind it is judged by (the chip's own where the context can read them, else the frames'), at
 *   what it measured so far (as cutShort reads it, priced, but without cutShort's floor of twice the limit), marked
 *   `cut` so its answer is confirmed later (R22d). [] when that is nothing: it tests again later. Whether a stop's
 *   measurements are kept is the caller's (graphicsFlow: the load's own test's only). Stopped busy, the chip times are
 *   a draw's at its k, counted one a query as the early stop counts them; stopped after k rose but before MIN_EARLY busy
 *   times are in, the times at one draw that chose k stand for it (k 1), as they would have without the busy frame.
 * - [] for a software chip, without drawing (Auto's answer there is Low, unmeasured).
 * - [] when the test scene could not be set up or a frame failed: no measurement is better than a wrong one.
 */
export function runProbe(r: THREE.WebGLRenderer, d: Device, signal: AbortSignal): Promise<Measured[]> {
  const chip = classifyRenderer(rendererString(r));
  if (chip === 'software' || signal.aborted || document.hidden) return Promise.resolve([]);
  const presets = WALK.slice(WALK.indexOf(autoCap(chip, d)));
  return new Promise<Measured[]>((resolve) => {
    const size = r.getSize(new THREE.Vector2());
    const saved = {
      ratio: r.getPixelRatio(), w: size.x, h: size.y, shadowOn: r.shadowMap.enabled, shadowType: r.shadowMap.type,
      target: r.getRenderTarget(), color: r.getClearColor(new THREE.Color()), alpha: r.getClearAlpha(),
    };
    const results: Measured[] = [];
    const frameSamples: number[] = [];
    const gpuSamples: number[] = [];
    /** medianMs's sorting space, one array for the whole test: room for the most frame times a preset measures. */
    const sorted = new Float64Array(MEASURE + 30);
    /** A preset's first MIN_EARLY frame times, whose median is the display's frame when its k is chosen (busyDraws). */
    const firstFrames = new Float64Array(MIN_EARLY);
    let gpuSum = 0;
    let idx = 0;
    /** Frames of the preset drawn so far; the first compiles what compileAsync missed. */
    let drawn = 0;
    let warm = 0;
    let measuring = false;
    let last = 0;
    /** The time spent on frames that measure (DEADLINE_MS), over all presets. */
    let spent = 0;
    let raf = 0;
    /** The task break after a preset's first frame. */
    let pause: ReturnType<typeof setTimeout> | undefined;
    let done = false;
    let kit: ProbeScene | undefined;
    /** The session's one Finish, which the frames are drawn through, and what it held when lent to the test (R6-1). */
    const fin = Finish.for(r);
    /** Set once the Finish is lent to the test's scene: the test has it to give back. */
    let held: FinishHold | null = null;
    const float = floatTargets(r);
    const buffer = new THREE.Vector2();
    /** Made once: a frame allocates nothing. */
    const drawScene = (): void => r.render(kit!.scene, kit!.camera);
    const compileScene = (): Promise<unknown> => r.compileAsync(kit!.scene, kit!.camera);
    /** Whether the light from the sky is built: in the first preset's prepare (R6-2). */
    let lit = false;
    /** Whether the staged casters, the cards (R12b-2) and the card layer (R6-9), have had their shadow warm draws, a slice each (P9): the first preset's prepare gives them. */
    let shadowsStaged = false;
    /** How many times a measured frame draws the scene (busyDraws): 1 until the preset's chip times choose, and only ever more while it measures on the chip. */
    let k = 1;
    /** Whether the preset's k is chosen: once, at its first MIN_EARLY chip times, so it never rises later. */
    let chosen = false;
    /**
     * The run of chip times a query is of: one more at each preset's start and at its k's rise. A time is kept only when
     * its query began in this run, so a preset's times are all at one k, each a draw's.
     */
    let run = 0;
    /**
     * The preset's chip times at one draw when its k rose (their sum and count; 0 before a rise): what it measured until
     * MIN_EARLY busy times are in, should the test be stopped meanwhile (R22s, onStop).
     */
    let oneSum = 0;
    let oneN = 0;
    const timer = makeGpuTimer(r, (tag, ms) => {
      if (tag === run && measuring) {
        const one = ms / k;
        gpuSamples.push(one);
        gpuSum += one;
      }
    });
    const limit = (gpu: boolean): number => (gpu ? GPU_FIT_MS : FRAME_FIT_MS);
    /**
     * What the preset in progress measured so far, in times of the kind `gpu` names: the chip's mean, or the frames'
     * median (R22b); 0 with none. Unpriced.
     */
    const soFar = (gpu: boolean): number => {
      const n = gpu ? gpuSamples.length : frameSamples.length;
      return n === 0 ? 0 : gpu ? gpuSum / n : medianMs(frameSamples, sorted);
    };
    /**
     * The preset in progress on the chip so far, unpriced, for a stop (onStop) and a cut (cutShort): a draw's times at
     * its k once MIN_EARLY are in, counted a query each as the early stop counts them; else, k having risen with fewer
     * busy times in, the times at one draw that chose it (k 1), as without the busy frame, so neither stands on less
     * than it had measured; null with neither, or no timer.
     */
    const chipSoFar = (): { ms: number; k: number } | null => {
      if (timer === null) return null;
      if (gpuSamples.length >= MIN_EARLY) return { ms: soFar(true), k };
      return oneN >= MIN_EARLY ? { ms: oneSum / oneN, k: 1 } : null;
    };

    const finish = (out: Measured[]): void => {
      if (done) return;
      done = true;
      cancelAnimationFrame(raf);
      clearTimeout(pause);
      clearTimeout(wallCap);
      signal.removeEventListener('abort', onStop);
      document.removeEventListener('visibilitychange', onStop);
      try {
        r.setRenderTarget(saved.target);
        r.shadowMap.enabled = saved.shadowOn;
        r.shadowMap.type = saved.shadowType;
        r.setPixelRatio(saved.ratio);
        r.setSize(saved.w, saved.h, false);
        r.setClearColor(saved.color, saved.alpha);
      } catch (e) {
        console.warn('[shiftwall] graphics test: the renderer could not be put back as it was', e);
      }
      try {
        // Still lent: given back as it was. Else a run has bound or unbound it since (a run starting stops the test
        // first, so none should have): one bound keeps it; let go, the targets the test's frames made since are freed.
        if (held !== null && fin.isLent(held)) fin.restore(held);
        else if (held !== null && fin.hold().bound === null) fin.unbind();
      } catch (e) {
        console.warn('[shiftwall] graphics test: the frame\'s finish could not be put back as it was', e);
      }
      try {
        timer?.dispose();
        kit?.dispose();
        r.renderLists.dispose();
      } catch (e) {
        console.warn('[shiftwall] graphics test: the test scene could not be freed', e);
      } finally {
        resolve(out);
      }
    };
    /**
     * Stopped by an abort (Play) or the page hidden (R22s): what it measured, and the preset in progress when it has
     * MIN_EARLY times of the kind the walk judges it by (the chip's own with a timer, else the frames'), at what it
     * measured so far, priced, marked cut. A new array, so nothing a frame still under way adds can reach it. On the
     * chip the result says its k: a draw's times at the preset's k, or, stopped after k rose but before MIN_EARLY busy
     * times are in, the times at one draw that chose it (k 1).
     */
    const onStop = (): void => {
      if (!signal.aborted && !document.hidden) return;
      const out = results.slice();
      const at = presets[idx];
      const onChip = chipSoFar();
      if (onChip !== null) out.push({ preset: at, ms: onChip.ms * chipPrice(at, true), gpu: true, k: onChip.k, cut: true });
      else if (timer === null && frameSamples.length >= MIN_EARLY) out.push({ preset: at, ms: soFar(false), gpu: false, cut: true });
      finish(out);
    };
    /**
     * Time is up (R15h): the preset in progress, measuring or still being prepared, does not fit. Its time is what it
     * measured so far, but at least twice its limit, and finite, so the record it goes into is kept: its chip times as a
     * stop reads them (chipSoFar, the times at one draw in the window after k rose too), else its frame times.
     */
    const cutShort = (): void => {
      if (done) return;
      const at = presets[idx];
      const onChip = chipSoFar();
      results.push(onChip !== null
        ? { preset: at, ms: Math.max(onChip.ms * chipPrice(at, true), 2 * GPU_FIT_MS), gpu: true, k: onChip.k, cut: true }
        : { preset: at, ms: Math.max(soFar(false), 2 * FRAME_FIT_MS), gpu: false, cut: true });
      finish(results);
    };
    const wallCap = setTimeout(cutShort, WALL_CAP_MS);
    signal.addEventListener('abort', onStop);
    document.addEventListener('visibilitychange', onStop);

    /** Whether the test was stopped meanwhile (finish has run, or it was aborted or hidden, which then finishes it). */
    const stopped = (): boolean => {
      if (done) return true;
      if (!signal.aborted && !document.hidden) return false;
      onStop();
      return true;
    };
    let preparing = false;
    /**
     * A task of its own for the next step, as the warm steps have (warmWhenIdle): the page's next idle slice with
     * WARM_STEP_MIN_IDLE_MS left (one nearly spent waits for the next), at the latest IDLE_WAIT_MS from the asking, or
     * the next task where the browser has no idle callbacks. The title paints between.
     */
    const slice = (): Promise<void> => new Promise<void>((go) => {
      if (typeof requestIdleCallback !== 'function') {
        setTimeout(go, 0);
        return;
      }
      const asked = performance.now();
      const wait = (): void => {
        const timeout = Math.max(1, IDLE_WAIT_MS - (performance.now() - asked));
        requestIdleCallback((d) => (d.didTimeout || d.timeRemaining() >= WARM_STEP_MIN_IDLE_MS ? go() : wait()), { timeout });
      };
      wait();
    });
    /**
     * Starts a preset: applies it, and builds every program its frames draw with before the first of them, a step per
     * idle slice, so no step holds the title (R6-7) and the frames timed never include a compile; then the frame loop
     * goes on. The first preset's builds the light from the sky first, each a step (R6-2): the warm step's parts
     * (warmEnv) if it has not run (warmWhenIdle holds it while a test runs, so the test would otherwise pay the PMREM
     * shaders' first costs in its own bakes, and the first run again for its sky's), then the held maps. Then the Finish's
     * compile, in its steps (compileSteps): the scene's programs off the page (compileAsync), the passes' too, the
     * passes' warm draws and the shadow pass's; at the first preset, the shadow pass's of the scene as before stage 2,
     * then one for each staged mesh that casts (P9: the tree's cards, then R6-9's card layer). Its first frames then bring
     * the staged meshes in one a frame (stageFirstFrames).
     */
    const prepare = async (): Promise<void> => {
      preparing = true;
      try {
        begin();
        await slice();
        if (stopped()) return;
        if (!lit) {
          // Nothing if it has run, or a run has baked: the shaders are built once. Its parts, a slice each (WarmStep).
          for (let part = warmEnv(r); part !== undefined; part = part() ?? undefined) {
            await slice();
            if (stopped()) return;
          }
          await slice();
          if (stopped()) return;
          kit!.light(r);
          lit = true;
        }
        try {
          const steps = fin.compileSteps(compileScene);
          // The shadow pass's warm draw (the last step) builds every new mesh's depth programs within its one draw, on the
          // page. So the first preset's draws the scene as it was before the staged meshes, and the cards then have a draw
          // of their own, a slice, and the card layer one after (P9, R6-9). The grass, the bark and the sheet never cast in
          // the test (neverCast): they are out of every preset's warm draws, and back once they are done (R12b-2). Every
          // compile still builds their own programs: they are out of the last step alone.
          const place = (m: THREE.Mesh) => ({ m, parent: m.parent!, next: m.parent!.children.slice(m.parent!.children.indexOf(m) + 1) });
          const staged = shadowsStaged ? [] : kit!.staged.filter((m) => !kit!.neverCast.includes(m)).map(place);
          const kept = kit!.neverCast.map(place);
          /**
           * `m` back in `parent` at its place: before the first of the children that followed it there that is back, else
           * last. So any of them may go back first, and all end in the order they had.
           */
          const putBack = ({ m, parent, next }: ReturnType<typeof place>): void => {
            parent.add(m);
            parent.children.splice(parent.children.indexOf(m), 1);
            const after = next.find((o) => o.parent === parent);
            parent.children.splice(after === undefined ? parent.children.length : parent.children.indexOf(after), 0, m);
          };
          shadowsStaged = true;
          try {
            for (let i = 0; i < steps.length; i++) {
              await slice();
              if (stopped()) return;
              if (i === steps.length - 1) for (const { m } of [...staged, ...kept]) m.removeFromParent();
              await steps[i]();
              if (stopped()) return;
            }
            for (const one of staged) {
              await slice();
              if (stopped()) return;
              putBack(one);
              // Its shadow warm draw alone: only `one.m` is new to it. Awaited, as the steps above are: with more than one
              // kind new it draws a kind a slice, and none of those may land in the frames the test times.
              await fin.compileSteps(compileScene).at(-1)!();
              if (stopped()) return;
            }
          } finally {
            for (const one of [...staged, ...kept]) if (one.m.parent === null) putBack(one); // back whatever happened, in order
          }
        } catch (e) {
          console.warn('[shiftwall] graphics test: the shaders could not be compiled ahead; they compile as drawn', e);
        }
        if (stopped()) return;
        raf = requestAnimationFrame(tick);
      } catch (e) {
        console.warn('[shiftwall] graphics test: the test scene could not be set up', e);
        finish([]);
      } finally {
        preparing = false;
      }
    };
    /** Applies the preset: the renderer's pixel ratio and shadows, its size, and the Finish's size and plan, as a run's kit. */
    const begin = (): void => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const values = presetValues(presets[idx], d);
      applyGraphics(r, kit!.sun, values, 1, w, h);
      // The grass's count and range, the cards' Detail distance (P9); the wind's time is left where it is, so the grass
      // holds still: its sway's cost is in its vertex shader moving or not. Stage 2 Task 12's scene hooks will do this.
      kit!.graphics(values);
      for (const m of kit!.staged) m.visible = true; // shown while the preset's programs are built: its first frames bring them in
      r.setSize(w, h, false); // nothing has sized the renderer at first start (300 x 150): draw at the window's real size
      r.getDrawingBufferSize(buffer);
      fin.setSize(buffer.x, buffer.y);
      fin.apply(kit!.finishFor(values, float));
      kit!.camera.aspect = w / h;
      kit!.camera.updateProjectionMatrix();
      frameSamples.length = gpuSamples.length = 0;
      gpuSum = 0;
      drawn = 0;
      warm = 0;
      measuring = false;
      k = 1;
      chosen = false;
      run++;
      oneSum = 0;
      oneN = 0;
    };
    /** Ends the preset's measuring: records it, and goes on to the next unless it fitted or none is left. */
    const endPreset = (stoppedEarly: boolean): void => {
      const gpu = timer !== null && gpuSamples.length >= MIN_EARLY;
      const ms = presetVerdict(gpu ? gpuSamples : frameSamples, stoppedEarly, gpu, sorted) * chipPrice(presets[idx], gpu);
      const m: Measured = gpu ? { preset: presets[idx], ms, gpu, k } : { preset: presets[idx], ms, gpu };
      results.push(m);
      if (m.ms <= limit(gpu) || ++idx >= presets.length) finish(results);
      else void prepare();
    };
    /**
     * The preset's k (busyDraws), chosen once from its first MIN_EARLY chip times, at one draw a frame, and the median
     * of its first MIN_EARLY frames (the display's frame: the busy budget and R15k's band are 60 Hz values). A rise
     * starts a new run: the times so far, and those of the frames still in flight, are dropped, and the next frame draws
     * busy. The times so far are kept aside (oneSum, oneN) for a stop before MIN_EARLY busy times are in (onStop);
     * nothing judges the preset by them.
     */
    const chooseK = (): void => {
      chosen = true;
      // The display's frame: the median of the preset's first ten measured frames (a chip time lags its frame, so the
      // frames are in before the chip times). A hitch among them moves nothing. It is the test's own pace: a 120 Hz screen
      // whose chip cannot hold it at one draw reads about 16.7 and takes the 60 Hz rule, which may over-read: a false Low
      // at worst, never a pass (the safe side).
      for (let i = 0; i < MIN_EARLY; i++) firstFrames[i] = frameSamples[i];
      const next = busyDraws(gpuSum / gpuSamples.length, medianMs(firstFrames, sorted));
      if (next === k) return;
      k = next;
      run++;
      oneSum = gpuSum;
      oneN = gpuSamples.length;
      gpuSamples.length = 0;
      gpuSum = 0;
    };
    /** After a preset's first frame: the next is asked for in a task of its own, so input and the title get a turn. */
    const resume = (): void => {
      if (!stopped()) raf = requestAnimationFrame(tick);
    };
    const tick = (now: number): void => {
      if (done) return;
      if (signal.aborted || document.hidden) return onStop();
      // A frame's time is the time since the frame before it. So the first frame's time (prepare's), the second's (the
      // first frame's compile, and the task break after it) and those of the frames that bring the staged meshes in, one
      // more each (stageFirstFrames: each one's first draw) are not spent measuring; every frame's after those is.
      if (drawn >= 2 + kit!.staged.length) {
        spent += now - last;
        if (spent > DEADLINE_MS) return cutShort();
      }
      try {
        timer?.poll();
        const timed = measuring && timer !== null && timer.begin(run);
        stageFirstFrames(kit!.staged, drawn);
        try {
          // The scene, the preset's passes and the output pass: the whole frame is timed, k times over in the one query
          // once the preset's chip times have chosen (busyDraws); the warm-up and the staged first frames draw it once.
          for (let i = 0; i < k; i++) fin.draw(drawScene);
        } finally {
          if (timed) timer!.end();
        }
        drawn++;
        if (!measuring) {
          if (drawn > 1 && ++warm >= WARMUP) measuring = true; // the first frame (the compile) is not a warm-up frame
        } else {
          const dt = now - last;
          frameSamples.push(dt);
          // With a timer, only the chip's own times (each a draw's, whatever k) can stop the preset early: the frame times
          // before they come in are not the kind it is judged by. Without one, the frame times' median does (R22b).
          const slow = timer !== null
            ? gpuSamples.length >= MIN_EARLY && (gpuSum / gpuSamples.length) * chipPrice(presets[idx], true) > 2 * GPU_FIT_MS
            : frameSamples.length >= MIN_EARLY && medianMs(frameSamples, sorted) > 2 * FRAME_FIT_MS;
          // Measured in full: MEASURE frame times without a timer; with one, the chip times that hold MEASURE draws
          // (measureTimes: MEASURE at k 1, the chip's times lagging its frames), or MEASURE + 30 frames if they never come.
          const full = timer === null
            ? frameSamples.length >= MEASURE
            : gpuSamples.length >= measureTimes(k) || frameSamples.length >= MEASURE + 30;
          if (slow || full) endPreset(slow);
          // After the early stop has looked; never at the walk's last preset, Low, whose answer is Low whatever it reads.
          else if (!chosen && timer !== null && idx < presets.length - 1 && gpuSamples.length >= MIN_EARLY) chooseK();
        }
        last = now;
        if (done || preparing) return;
        if (drawn === 1) pause = setTimeout(resume, 0);
        else raf = requestAnimationFrame(tick);
      } catch (e) {
        console.warn('[shiftwall] graphics test: a frame failed; no measurement is used', e);
        finish([]); // no measurement is better than a wrong one
      }
    };
    try {
      kit = buildProbeScene(window.innerWidth / window.innerHeight, probeCard());
      // With all the light: a frame takes every pass its preset has, the soft corner shadows too, though at dusk a run's
      // share asks none (aoFor). The test is of the preset's whole cost, "at dusk with all finishing passes" (§6.4).
      held = fin.lend(kit.scene, kit.camera, FULL_LIGHT);
      r.setRenderTarget(null);
      void prepare();
    } catch (e) {
      console.warn('[shiftwall] graphics test: the test scene could not be set up', e);
      finish([]);
    }
  });
}

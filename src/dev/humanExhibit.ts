import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import recipes from '../../tools/people/people.json';
import { BODY_IDS, type Palette } from '../people/bodies';
import { paletteFor } from '../people/cast';
import { blinkAmount, blinkSeed, eyeColourFor } from '../people/faces';
import { KIT_URL } from '../render/baked/kitUrl';
import { applyProportions, figureYaw, makePerson, proportionBones } from '../render/characters';
import { dressPerson, setFaceHidden } from '../render/figure/bodyMaterial';
import { FaceLayer, faceAnchor, faceLook } from '../render/figure/faceLayer';
import { makeAware } from '../render/gfx/aware';
import { presetValues, type GraphicsValues } from '../render/gfx/settings';
import { sessionSurfaces } from '../render/gfx/surfaces';
import { applyLife } from '../render/human/life';
import { HUMAN_GLINT, HUMAN_GLINT_BY_TIME, dressHuman, setHumanLow, type HumanLook, type HumanUniforms } from '../render/human/lookB';
import { MOTION_LIBRARY, humanMotions, type GroundMode, type MotionKind } from '../render/human/motions';
import { makeHuman, prepareHuman, setHumanLod, type HumanTemplate } from '../render/human/prepare';
import { lifeStep, type LifeOut, type LifeState } from '../render/human/pure/life';
import { applyHip, groundBody, restorePose, savePose, type HumanRig } from '../render/human/rig';
import { loadKit } from '../render/kitLoad';
import type { Sky } from '../render/sky';
import { LOOK_DEVICE } from './look';

// The new people's exhibits' helpers (exhibits/human-bram*.ts), for the base look page. Not in that folder, so the page
// does not take it for an exhibit. It is the one source file that fetches a GLB (ruling R10/R25): the new Bram
// (public/humans/bram.glb), the Universal Animation Library's motions, and the old pack's clips and body, whose bind is
// every body's rest (motions.ts humanMotions). Only the look page's exhibits import it, and the build keeps only
// index.html, so the game still never fetches a GLB (tests/render/kitLoad's scan pins both).
//
// A new person is drawn as the game will draw it: LOD0 (these exhibits stand within every preset's face distance), look B
// (dressHuman, whose depth material moves the shadow with the face), Low's look on the Low preset (setHumanLow), and a
// frame in the order of rulings R24 and R26: restorePose, the mixer, savePose, applyHip, applyLife, then groundBody by
// the motion's ground mode. The look page has no per-frame hook for an exhibit, so a live person steps from its LOD0's
// onBeforeRender, on its own clock: the pose is drawn a frame late, which a dev page can bear. With ?shots=1 every person
// is frozen instead, so the shots are the same each run: its clip set to a time, then savePose, applyHip, life at a
// fixed time with the camera as the eye (its look settled, its eyes open), and groundBody.
//
// A merged LOD has no bounding sphere of its own and a SkinnedMesh's is measured once, in whatever pose it first stands,
// so a person here is never frustum culled: every one of them is in view.

/** The new people's files, as the dev server serves public/: Bram, the library's motions, the pack's clips and body. */
const URLS = ['/humans/bram.glb', '/humans/motions/ual.glb', '/characters/anims.glb', '/characters/Casual_Male.glb'] as const;

/** The new Bram's template and every motion of the library, retargeted. */
export interface HumanKit {
  readonly template: HumanTemplate;
  readonly motions: ReadonlyMap<string, THREE.AnimationClip>;
}

let humans: Promise<HumanKit> | null = null;

/**
 * The page's one load of the new people: fetched, Bram prepared and the motions retargeted once, then kept for every
 * build after (the stages free only the GPU's side, which three uploads again). A failed load is tried again at the next
 * build. Logs Bram's triangles a LOD, once.
 */
export function loadHumans(): Promise<HumanKit> {
  if (humans) return humans;
  const loader = new GLTFLoader();
  const loading = Promise.all(URLS.map((url) => loader.loadAsync(url))).then(([bram, ual, anims, pack]) => {
    const template = prepareHuman(bram.scene);
    const motions = humanMotions(anims.animations, pack.scene, { root: ual.scene, clips: ual.animations }, template.rig);
    const tris = template.lods.map((m) => (m.geometry.index?.count ?? m.geometry.getAttribute('position').count) / 3);
    console.log(`HUMANS bram: LOD0 ${tris[0]} triangles, LOD1 ${tris[1]}; ${motions.size} motions`);
    return { template, motions };
  });
  humans = loading;
  loading.catch(() => { if (humans === loading) humans = null; });
  return loading;
}

// ---- Bram, from his recipe (tools/people/people.json) ------------------------------------------------------------------

const BRAM = recipes.find((r) => r.id === 'bram')!;
const hex = (s: string): number => parseInt(s.slice(1), 16);

/** His palette, the recipe's: the same colours as today's Bram's (paletteFor('bram')). */
export const BRAM_PALETTE: Palette = {
  skin: hex(BRAM.palette.skin), hair: hex(BRAM.palette.hair), shirt: hex(BRAM.palette.shirt),
  trousers: hex(BRAM.palette.trousers), accent: hex(BRAM.palette.accent),
};
/**
 * His look: the recipe's age and look fields. The recipe has no undertone yet (a Stage 2 field), so he has the mockup's
 * Bram's own, the ruddy end (1).
 */
export const BRAM_LOOK: HumanLook = {
  age: BRAM.macros.age, stubble: BRAM.look.stubble, ageLines: BRAM.look.ageLines, dirt: BRAM.look.dirt, undertone: 1,
};
/** His blink seed, as today's Bram's: each person of an exhibit takes it plus their place, so no two blink together. */
export const BRAM_SEED = blinkSeed('bram');

// ---- The page ---------------------------------------------------------------------------------------------------------

/** Whether the page is taking shots (?shots=1): its people are frozen. Read at a build, never at import. */
export function shooting(): boolean {
  return typeof location !== 'undefined' && new URLSearchParams(location.search).get('shots') === '1';
}

const LOW = presetValues('low', LOOK_DEVICE);
/** Whether the page draws at the Low preset: the look page's values are presetValues(preset, LOOK_DEVICE), and Low's are its own. */
export function isLowPreset(v: Readonly<GraphicsValues>): boolean {
  return (Object.keys(LOW) as (keyof GraphicsValues)[]).every((k) => v[k] === LOW[k]);
}

/** A sun lower than this (its direction's y, about 30 degrees up) is dusk's to the eyes' glints. */
const DUSK_SUN = 0.5;
/** The eyes' glints for a sky: night's under the moon, dusk's under a low sun, the day's otherwise (HUMAN_GLINT_BY_TIME). */
export function glintFor(s: Sky): number {
  return s.isMoon ? HUMAN_GLINT_BY_TIME.night : s.sunDir.y < DUSK_SUN ? HUMAN_GLINT_BY_TIME.dusk : HUMAN_GLINT_BY_TIME.day;
}
/** Makes `root` set every person's glint (one holder, HUMAN_GLINT) from each sky the page applies; returns it. */
export function glintBySky<T extends THREE.Object3D>(root: T): T {
  return makeAware(root, { sky: (s) => { HUMAN_GLINT.value = glintFor(s); } });
}

// ---- A new person ----------------------------------------------------------------------------------------------------

/** A new person on an exhibit: its body, its clock and its life. */
export interface LiveHuman {
  readonly person: THREE.Object3D;
  readonly rig: HumanRig;
  readonly lods: readonly [THREE.SkinnedMesh, THREE.SkinnedMesh];
  readonly mixer: THREE.AnimationMixer;
  readonly face: HumanUniforms;
  readonly seed: number;
  /** Its motion's ground mode, and whether it stands in place, so its weight shifts (lifeStep's `standing`). */
  ground: GroundMode;
  standing: boolean;
  readonly state: LifeState;
  readonly out: LifeOut;
}

/** The motions whose body stands still on its feet: the stand kind's, but the sitting ones. Work and moves keep their own weight. */
export function standsStill(name: string, kind: MotionKind): boolean {
  return kind === 'stand' && name !== 'sitDown' && name !== 'sit' && name !== 'standUp';
}

/**
 * A new Bram at (x, 0, z), turned `yaw` about y (0 faces +z), in look B (Low's on the Low preset), LOD0, casting and
 * taking shadows, never culled, under `root`. No motion yet: play one with playMotion.
 */
export function newBram(kit: HumanKit, values: Readonly<GraphicsValues>, root: THREE.Object3D, seed: number, x: number, z: number, yaw = 0): LiveHuman {
  const { person, rig, lods } = makeHuman(kit.template);
  const face = dressHuman(person, BRAM_PALETTE, BRAM_LOOK);
  if (isLowPreset(values)) setHumanLow(lods[0].material as THREE.MeshPhysicalMaterial, true);
  for (const mesh of lods) {
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
  }
  setHumanLod(lods, 0);
  person.position.set(x, 0, z);
  person.rotation.y = yaw;
  root.add(person);
  return {
    person, rig, lods, mixer: new THREE.AnimationMixer(person), face, seed, ground: 'plant', standing: true,
    state: { yaw: 0, pitch: 0, eyeYaw: 0, eyePitch: 0 },
    out: { breath: 0, sway: 0, neckYaw: 0, neckPitch: 0, headYaw: 0, headPitch: 0, eyeYaw: 0, eyePitch: 0, blink: 0 },
  };
}

/**
 * Starts motion `name` on `h`: before its first frame, so in its clean pose (applyHip's contract). `once` plays it once
 * and holds its last key; otherwise it repeats, a one-shot motion too, so it can be watched. Returns its clip.
 */
export function playMotion(h: LiveHuman, kit: HumanKit, name: string, once: boolean): THREE.AnimationClip {
  const entry = MOTION_LIBRARY.find((e) => e.name === name);
  const clip = kit.motions.get(name);
  if (!entry || !clip) throw new Error(`no motion ${name}`);
  h.ground = entry.ground;
  h.standing = standsStill(name, entry.kind);
  const action = h.mixer.clipAction(clip);
  if (once) {
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
  }
  action.play();
  return clip;
}

const _head = new THREE.Vector3(), _eyeAt = new THREE.Vector3();

/** Life's numbers for a frame (lifeStep), from `eye` to the head as last drawn, into h.out. */
function lifeFor(h: LiveHuman, t: number, dt: number, eye: THREE.Vector3): void {
  _head.setFromMatrixPosition(h.rig.bones.get('Head')!.matrixWorld);
  lifeStep(h.state, t, dt, h.seed, eye.x - _head.x, eye.y - _head.y, eye.z - _head.z, h.person.rotation.y, h.standing, h.out);
}

/** Grounds `h` by its motion's ground mode: 'off' not at all. */
function ground(h: LiveHuman): void {
  if (h.ground !== 'off') groundBody(h.rig, h.ground === 'plant');
}

/** One frame of `h`, `dt` seconds on, at its clock's `t`: rulings R24 and R26's order. */
export function stepHuman(h: LiveHuman, t: number, dt: number, eye: THREE.Vector3): void {
  restorePose(h.rig);
  h.mixer.update(dt);
  savePose(h.rig);
  applyHip(h.rig);
  lifeFor(h, t, dt, eye);
  applyLife(h.rig, h.out, h.face);
  ground(h);
}

/** The longest step a live person takes: a frame after a stall (a tab in the background) jumps no further. */
const MAX_DT = 0.1;

/** Steps `h` each frame from its LOD0's onBeforeRender, on its own clock, with the drawing camera as the eye. */
export function driveLive(h: LiveHuman): void {
  const eye = new THREE.Vector3();
  let last = -1, t = 0;
  h.lods[0].onBeforeRender = (_renderer, _scene, camera) => {
    const now = performance.now() / 1000;
    const dt = last < 0 ? 0 : Math.min(now - last, MAX_DT);
    last = now;
    t += dt;
    stepHuman(h, t, dt, eye.setFromMatrixPosition(camera.matrixWorld));
  };
}

/** Where in its clip a frozen person stands: 40 % through (the motions grid's, and human-bram's Idles). */
export const FROZEN_SHARE = 0.4;

/** The life's time a frozen person stands at, and the step its look takes to settle there (over 14 of its eases). */
const FROZEN_T = 0.5;
const SETTLE_S = 5;

/**
 * Freezes `h` at `time` of the clip playMotion started (a time at or past a once-played clip's end is its last key):
 * the mixer set there, savePose (a pose set outside the frame's update is kept for restorePose, ruling R26), applyHip,
 * life at FROZEN_T with `eye` the camera's (the look settled, the eyes open: a shot shows them), then groundBody.
 */
export function freezeHuman(h: LiveHuman, time: number, eye: readonly [number, number, number]): void {
  h.mixer.setTime(time);
  savePose(h.rig);
  applyHip(h.rig);
  h.person.updateMatrixWorld(true);
  lifeFor(h, FROZEN_T, SETTLE_S, _eyeAt.set(eye[0], eye[1], eye[2]));
  h.out.blink = 0;
  applyLife(h.rig, h.out, h.face);
  ground(h);
}

// ---- Today's Bram ----------------------------------------------------------------------------------------------------

/**
 * Today's Bram (Worker_Male in paletteFor('bram')) at (x, 0, 0), facing +z, in Idle, as the game draws him at talking
 * distance: the people's body material on the session's attire set, the proportions put on after every mixer step, and
 * his face on the face layer (his model's own folded away), blinking. Live, he steps from his mesh's onBeforeRender;
 * with ?shots=1 he is frozen at FROZEN_SHARE of Idle, eyes open. Resolves once he stands.
 */
export function standTodaysBram(root: THREE.Object3D, x: number): Promise<void> {
  const layer = new FaceLayer(1);
  root.add(layer.mesh);
  return loadKit(KIT_URL, BODY_IDS).then((kit) => {
    const t = kit.bodies.get('Worker_Male')!;
    const idle = kit.clips.get('idle')!;
    const palette = paletteFor('bram');
    const person = makePerson(t, palette);
    const [mesh] = person.getObjectsByProperty('isSkinnedMesh', true) as THREE.SkinnedMesh[];
    setFaceHidden(dressPerson(person, t, sessionSurfaces().layers('attire')), true);
    mesh.castShadow = mesh.receiveShadow = true;
    person.position.set(x, 0, 0);
    person.rotation.y = figureYaw(Math.PI); // the model faces +z
    root.add(person);
    const mixer = new THREE.AnimationMixer(person);
    mixer.clipAction(idle).play();
    const bones = proportionBones(person)!, anchor = faceAnchor(mesh, t)!, look = faceLook(palette, eyeColourFor('bram'));
    /** The proportions after the mixer (ruling F6), and the face on this frame's head. */
    const pose = (blink: number): void => {
      applyProportions(bones);
      bones.head.updateWorldMatrix(true, false);
      layer.begin();
      layer.put(bones.head.matrixWorld, anchor, look, blink, 1);
      layer.end();
    };
    if (shooting()) {
      mixer.setTime(FROZEN_SHARE * idle.duration);
      pose(0);
      return;
    }
    let last = -1, seconds = 0;
    mesh.onBeforeRender = () => {
      const now = performance.now() / 1000;
      const dt = last < 0 ? 0 : Math.min(now - last, MAX_DT);
      last = now;
      seconds += dt;
      mixer.update(dt);
      pose(blinkAmount(BRAM_SEED, seconds));
    };
  });
}

/** Logs a failed load, and passes it on: settled() rejects, so the page's SHOT line says the view did not settle. */
export function said<T>(p: Promise<T>, what: string): Promise<T> {
  p.catch((e: unknown) => console.error(`[shiftwall] look: ${what} could not be loaded`, e));
  return p;
}

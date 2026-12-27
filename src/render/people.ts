import * as THREE from 'three';
import { CONFIG } from '../config';
import { CAST, paletteFor, type NpcId } from '../people/cast';
import { blinkAmount, blinkSeed, eyeColourFor, faceFade, glanceAt } from '../people/faces';
import type { NpcPose } from '../people/routine';
import { WORK_LOOK } from '../people/held';
import { workMotion, type Task } from '../people/work';
import {
  FIGURE_BOUNDS, HOLD_LAST, applyProportions, disposePerson, figureYaw, rightFist, type CharacterKit, type Motion, type ProportionBones,
} from './characters';
import { disposeBodyMaterial, setFaceHidden, setFigureLight } from './figure/bodyMaterial';
import { ContactShadows } from './figure/contactShadows';
import type { FigureLight } from './figure/probe';
import { StationPose, type SoilDust } from './figure/stationPose';
import { FaceLayer, type FaceTarget } from './figure/faceLayer';
import { buildFigure, fadeInto, putFace, type FaceOf } from './figure/person';
import { feetOf, paceOf, phaseOf, putFeet, type Feet, type FootMotion, type FootRing } from './footfall';
import { makeAware } from './gfx/aware';
import { legacyTier } from './gfx/settings';
import type { InTurn } from './gfx/shadowWarm';
import { sessionSurfaces } from './gfx/surfaces';
// The stride for a ground speed is the player's own figure's (R18), so everyone's legs keep one rule. That module
// imports this one too (its fade and its shadow rules): each uses the other's only inside its functions, never as the
// module loads, which is what lets the two import each other.
import { GAIT_HOLD, STILL_SPEED, playerGait, type Gait, type PlayerFigure, type PlayerMotion } from './playerFigure';
import type { Tier } from './quality';

// The people on stage: one figure per person, one skinned draw each (render/characters), posed where the people sim
// says and moving as they are doing: on the way its stride is the one for its speed over the ground, played at the
// rate that keeps its planted foot still (stride), and it turns to the way it faces as a person does, not in one frame
// (turn). Only those near and in view animate every frame (P2-R4); further out a figure
// steps now and then, and one out of view or far off is not drawn or stepped at all. Each wears its own body material
// on the attire set's texture arrays (render/figure/bodyMaterial), its head and fists are scaled after every step of its
// mixer (PROPORTIONS), and within the face distance (People detail) its face is drawn by the face layer, one instanced
// draw for all of them (render/figure/faceLayer), blinking on the view's own seconds and fading in by distance alone.

const { draw: DRAW } = CONFIG.PEOPLE;

/**
 * Whether the people may cast shadows on `tier` (the one the graphics values tell; null until told): on High alone. The
 * shadow warm goes by it (castsInTurn), so no tier builds the body depth it never draws (jtidy item 9).
 */
export function tierCasts(tier: Tier | null): boolean {
  return tier === 'high';
}

/**
 * Seconds of play (update's) a figure waits on High for the shadow warm to build its body depth before it casts
 * anyway, from the switch up or from the kit's coming (setKit), the depth then built at its first draw, as the kit's
 * compile has its deadline (game/people's COMPILE_DEADLINE_MS): a warm that never comes must not keep the shadows off
 * for good.
 */
export const DEPTH_WAIT_S = 2;

/**
 * Whether a figure may cast now (the `casters` nearest within draw.shadow do, frame by frame: update): `tier` lets the
 * people cast, and the shadow warm has built its body depth (`depth`, castsInTurn's), or `waited`, the seconds of play
 * since the tier went up or the kit came, has reached DEPTH_WAIT_S. So after a switch up no frame's draw builds the
 * body depth: the people's shadows come a few frames late, never with a stall (jtidy item 9b). Off the tier, off at
 * once.
 */
export function castsOn(tier: Tier | null, depth: InTurn, waited: number): boolean {
  return tierCasts(tier) && (depth.warmed || waited >= DEPTH_WAIT_S);
}

/** Seconds a figure blends from one motion into the next. */
export const FADE = 0.25;

/** Radians a second a figure in sight turns to the way its pose faces: a quarter turn in about a third of a second. */
export const TURN = 5;

/**
 * A figure posed further than this from where it stood the frame before (m) was put there, not walked there (a jump of
 * the clock, a sleep): it faces its way at once. No walk covers it in a frame: a sprint at 20 frames a second is 0.2 m.
 */
export const PUT = 1.5;

/**
 * The face distance in metres (People detail, §6.1) on each of the old tiers, Low's, Medium's and High's presets'
 * (tests/render/peopleLook): what the view goes by until the graphics values tell it theirs (makeAware).
 */
export const FACES_BY_TIER: Readonly<Record<Tier, number>> = Object.freeze({ low: 8, medium: 15, high: 25 });

/**
 * At most this many people cast a shadow, on High and within draw.shadow: the nearest to the eye, ties by id, decided
 * afresh each frame. Today it is the whole cast, one figure each, so it never binds: at 12 (stage 4 Task 10) the
 * twelfth and thirteenth trading places in a crowd (the people-cast line-up, a crowd cutscene) popped a foot shadow on
 * and off, and breakfast, which it was for, never reached it (229 calls on High).
 *
 * The ranking stays as the graphics session's lever on the shadow pass's calls (PeopleView's `casters`). Take back if
 * base-breakfast or people-cast passes 245 calls on High after stage 2 Task 13's new base. The form then is
 * hysteresis, a caster leaving only 2 places past the cap or once 1.5 m further than the last in, and a fade of its foot
 * patch over about 0.3 s, never a hard swap.
 */
export const SHADOW_CASTERS = CAST.length;

export type AnimTier = 'full' | 'slow' | 'hidden';

/**
 * How far over a person's head top (HEAD_TOP, by their pose) the chase camera may be and still pass through them (R19):
 * within CHASE.hidePeople of their axis, flat, and no higher than this, it hides them.
 */
export const HIDE_OVER_HEAD = 0.3;

/**
 * A person's head top in metres above their feet, by the motion they play: sitting (SitDown, held), lying (Death, held),
 * else standing (CHASE.headTop). Each is the tallest of the sixteen bodies' posed tops, proportions on, to a centimetre
 * (tests/render/proportions): 1.755 m standing, 1.539 m sitting, 0.405 m lying.
 */
export const HEAD_TOP = { stand: CONFIG.CHASE.headTop, sit: 1.54, lie: 0.41 } as const;

/**
 * How a figure `dist` m from the eye is drawn on graphics `tier`: hidden out of view or past draw.far; within
 * draw.animate[tier] its mixer steps every frame (full); otherwise every draw.slowEvery-th frame (slow).
 */
export function animTier(dist: number, inView: boolean, tier: Tier): AnimTier {
  if (!inView || dist > DRAW.far) return 'hidden';
  return dist <= DRAW.animate[tier] ? 'full' : 'slow';
}

/**
 * The motion of each task of work (people/work), by the task it is done with there (workMotion: the hoe and the axe are
 * swung as pound is): its own, of the same name, each made at something that stands in the base (render/clips); hands
 * hold the tool of the job while working, and are empty otherwise (render/held, people/held); standing easy is the idle.
 * One go of a task is one loop of its motion (work TASK_SECONDS; tests/render/people pins the two), so a step of whole
 * goes ends as the figure straightens.
 */
const TASK_MOTION: Readonly<Record<Task, Motion>> = {
  tend: 'tend', gather: 'gather', bench: 'bench', pound: 'pound', scan: 'scan', ring: 'ring', chart: 'chart', rest: 'idle',
};

/**
 * What a person's figure plays: their gait on the way, otherwise what they do where they are: at a step of their work
 * the motion their hands' task is done with there (people/work workMotion; the lookout's bell and a runner's look round a
 * landmark are tasks too), a meeting talks, and standing anywhere else is the idle. Only the fire sits, on its log seats
 * (render/base); the cookhouse's eaters stand, as its eating arc has no seats (ruling P2-R15). The view itself goes by
 * the speed on the way (PeopleView's stride): this is the pose's own word for it, for whoever has no figure.
 */
export function motionFor(pose: NpcPose): Motion {
  if (pose.gait === 'walk') return 'walk';
  if (pose.gait === 'jog') return 'jog';
  if (pose.action) return TASK_MOTION[WORK_LOOK[pose.action].stance];
  if (pose.task !== undefined) return TASK_MOTION[workMotion(pose.task, pose.place)];
  switch (pose.activity) {
    case 'fire':
      return 'sit';
    case 'meet':
      return 'talk';
    case 'hurt':
    case 'sleep':
      return 'lie';
    default:
      return 'idle';
  }
}

/**
 * A pose to draw: the sim's, or one the story staged (`staged`), which may name the motion to play (else motionFor's).
 * A staged person is where the scene put them this frame, facing as it says at once: a scene cuts and turns its people
 * itself.
 */
export type ShownPose = NpcPose & { readonly motion?: Motion; readonly staged?: boolean };

/** Who the player is talking to, and where the player stands: that figure turns to (x, z) and talks. */
export interface TalkPartner extends FaceTarget {
  id: NpcId;
}

/**
 * A person's right hand as the last update left it (PeopleView.hands), for the tools in hand (render/held): written in
 * place every frame, the same object for the person always.
 */
export interface PersonHand {
  /** Their right Fist bone (the same bone every frame), while their figure is drawn and fully animated this frame; else null. */
  fist: THREE.Object3D | null;
  /** The pose that drew it, while its motion is its own work's (not a talk, not a scene's motion); else null. */
  pose: Pick<NpcPose, 'task' | 'action' | 'place' | 'activity' | 'gait'> | null;
}

/** One person's figure: its root (placed and turned), its one skinned draw and the mixer that moves it. */
export interface Figure {
  readonly id: NpcId;
  readonly root: THREE.Object3D;
  readonly mesh: THREE.SkinnedMesh;
  readonly mixer: THREE.AnimationMixer;
}

interface LiveFigure extends Figure {
  /** Its place in CAST, which spreads the slow figures' steps over the frames. */
  readonly index: number;
  /** Whether the shadow warm has built its body depth (castsInTurn): it casts only then, or once the wait runs out. */
  readonly depth: InTurn;
  /** Its own body material (dressPerson), whose model's face setFaceHidden folds away. */
  readonly material: THREE.MeshPhysicalMaterial;
  /** The bones the proportions scale; null for a body with no Head bone. */
  readonly bones: ProportionBones | null;
  readonly station: StationPose | null;
  bedFadeEnd: number;
  /** Of those, the right Fist bone, which holds a tool (PersonHand); null for none. */
  readonly fist: THREE.Bone | null;
  /** Its Foot bones, where its steps fall (render/footfall feetOf). */
  readonly feet: Feet;
  /** The stride this update's full step played (null: none), and its clip's phase before and after that step (feet). */
  pace: FootMotion | null;
  paceFrom: number;
  paceTo: number;
  /** Its face; null for a body with no Head bone or no Face part, which keeps the model's own features. */
  readonly face: FaceOf | null;
  /** Its blink seed (blinkSeed). */
  readonly seed: number;
  /** A sleeper has shut eyes. A person lying hurt can still look around. */
  asleep: boolean;
  /** Metres from the eye at the last update that showed it. */
  dist: number;
  /** The update it was last ranked in (by distance, for the shadows and the faces). */
  rankedAt: number;
  clip: THREE.AnimationClip | null;
  action: THREE.AnimationAction | null;
  /** Seconds not yet given to the mixer. */
  pending: number;
  /** Drawn at the last update. */
  shown: boolean;
  contact: boolean;
  /** The update it was last given a pose in. */
  posedAt: number;
  /** The update it was last posed on stage in: one posed on stage the frame before turns to its way, any other faces it at once. */
  stagedAt: number;
  /** Where it stood at that update. */
  x: number;
  z: number;
  /** The way it faces as drawn, in the pose's yaw: the pose's own, come to at TURN rad/s. NaN before its first pose. */
  yaw: number;
  /** The stride it plays on the way, walk or jog; idle while it plays none (standing, at work, in a talk, staged). */
  stride: PlayerMotion;
  /** The rate that stride plays at. */
  rate: number;
  /** playerGait's pick for it this frame, written in place. */
  readonly pick: Gait;
  /** The stride picked that is not the one playing, and for how many frames running it has been (GAIT_HOLD). */
  wanted: PlayerMotion;
  wantedFor: number;
}

/** A comes before b: nearer the eye, or as near and first by id. */
const nearer = (a: LiveFigure, b: LiveFigure): boolean => a.dist < b.dist || (a.dist === b.dist && a.id < b.id);

/**
 * Everyone's figures, under one group in the run's scene, and the face layer, there from the start with no faces and
 * hidden while it has none (held, or nobody near): three's draw passes a hidden mesh by and its compile does not, so the
 * face program is built by the kit's compile, under the hold (holdUntil), before any face is drawn, and not at a frame
 * drawn before the kit. Without a kit (still loading, or it failed) it has no figures. The view stands at the world's
 * origin: the face layer is put by the heads' world matrices. A disposed view is done: nothing is called on it after.
 */
export class PeopleView extends THREE.Group {
  lighting?: FigureLight;
  private contacts?: ContactShadows;
  /** The actual vehicle and dust pool, when the game has attached them. */
  truck: { readonly x: number; readonly z: number } | null = null;
  soilDust?: SoilDust;
  day = 1;
  /** Mixers stepped by the last update. */
  mixersStepped = 0;
  /** Every face, one instance each, CAST.length of them at most: kept from kit to kit, freed by dispose. */
  readonly faces: FaceLayer;
  /**
   * Each person's right hand, in CAST order, as the last update left it (PersonHand): the fist of a figure drawn and fully
   * animated (within draw.animate: animTier's 'full'), with the pose it worked by; none for anyone else. Made once.
   */
  readonly hands: readonly PersonHand[] = CAST.map((): PersonHand => ({ fist: null, pose: null }));
  private kit: CharacterKit | null = null;
  private readonly figures = new Map<NpcId, LiveFigure>();
  /** The figures in CAST order, for the frame's loops (no iterator). */
  private readonly list: LiveFigure[] = [];
  /** The figures a setKit replaced: freed once the new kit's compile settles (holdUntil), so the body program stays built. */
  private readonly retired: LiveFigure[] = [];
  /** The update count when the last setKit retired its figures: outside a hold they are freed at the second update on. */
  private retiredAt = 0;
  /** This update's shown figures, nearest first (by `nearer`), in the first `ranked` places. */
  private readonly ranked: (LiveFigure | null)[] = new Array<LiveFigure | null>(CAST.length).fill(null);
  private frame = 0;
  /** The view's own seconds: the sum of every update's dt, so eyes blink in a talk, when the run's time stands still. */
  private seconds = 0;
  /** The face distance the graphics values told (People detail); null until told, when the tier's (FACES_BY_TIER) holds. */
  private toldFaces: number | null = null;
  /** Who is drawn faceless (beta stage 04: the unnamed character): no face layer, the model's own features folded away. */
  readonly faceless = new Set<NpcId>();
  /**
   * The old tier of the graphics values told (legacyTier, as the game's tier is): the shadows' tier, for the frame's
   * casters and the shadow warm alike (castsOn, tierCasts); null until told.
   */
  private toldTier: Tier | null = null;
  /**
   * Seconds of play (update's dt) since the tier told last let the people cast, or since the kit came if later; 0 while
   * it does not (castsOn).
   */
  private castingFor = 0;
  /** Whether a figure has cast before the warm built its depth (DEPTH_WAIT_S ran out): said once a view, a run. */
  private castUnwarmed = false;
  /** True while the latest holdUntil has not settled: nobody is shown. */
  private held = false;
  private holds = 0;
  private readonly frustum = new THREE.Frustum();
  private readonly viewProjection = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere(new THREE.Vector3(), FIGURE_BOUNDS.radius);
  /** Where a foot set down stands, read into once a step (feet). */
  private readonly footAt = new THREE.Vector3();

  /** `casters`: at most this many cast a shadow on High, the nearest first, ties by id (SHADOW_CASTERS, the lever). */
  constructor(private readonly casters = SHADOW_CASTERS) {
    super();
    this.name = 'people';
    this.faces = new FaceLayer(CAST.length);
    this.add(this.faces.mesh);
    makeAware(this, {
      graphics: (v) => {
        this.toldFaces = v.faces;
        this.toldTier = legacyTier(v);
      },
    });
  }

  /**
   * A hidden rig has no body, shadow, face or contact to draw. Skip its whole
   * bone hierarchy during the scene walk. Explicit bone lookups still walk up
   * through updateWorldMatrix. Re-entering figures and warm-up draws make
   * the root visible first, so refresh the entire branch on that same draw.
   */
  override updateMatrixWorld(force?: boolean): void {
    super.updateWorldMatrix(false, false, force);
    for (let i = 0; i < this.children.length; i++) {
      const root = this.children[i];
      if (root.visible) root.updateMatrixWorld(true);
    }
  }

  /** Attach before compiling the figures. Standalone preview scenes supply their own floor. */
  enableContacts(): void {
    if (this.contacts) return;
    this.contacts = new ContactShadows(CAST.length + 1);
    this.add(this.contacts.mesh);
  }

  /** Gather after both mixers have posed the feet. Suppress the whole layer on directed shots. */
  updateContacts(you: PlayerFigure, active: boolean): void {
    const batch = this.contacts;
    if (!batch) return;
    batch.begin();
    if (active && this.visible && !this.held) {
      for (let i = 0; i < this.list.length; i++) {
        const f = this.list[i];
        if (!f.shown || !f.contact || !f.root.visible || !f.mesh.visible || f.dist >= 16) continue;
        batch.addFigure(f.root, f.feet, Math.min(1, (16 - f.dist) / 4));
      }
      you.putContact(batch);
    }
    batch.end();
  }

  /**
   * One figure per person in CAST, tinted with their palette, each with its own mixer, dressed in its own body material
   * on the session's attire set, with its proportion bones, face anchor, face colours and blink seed made once here;
   * hidden until posed. The figures of a kit before are taken off at once and freed once the new kit's compile settles
   * (holdUntil), or outside a hold at the second update on, once the first has drawn the new ones: freeing all of them
   * before any new one has drawn would let the body program go, and three would build it again. The face layer and its
   * material stay as they are.
   */
  setKit(kit: CharacterKit): void {
    this.contacts?.begin();
    this.retire();
    this.kit = kit;
    // The new figures' wait for their warm (DEPTH_WAIT_S) starts now: a kit landing late on High waits as after a
    // switch up, not from the run's start (jtidy fix round 2, Minor 2).
    this.castingFor = 0;
    const attire = sessionSurfaces().layers('attire');
    CAST.forEach((def, index) => {
      const template = kit.bodies.get(def.body);
      if (!template) return;
      // Its castShadow is update's, frame by frame: the shadow warm builds the body's depth while the tier told lets
      // anyone cast, and not otherwise (jtidy item 9), and says when it has (`depth`: item 9b).
      const { root, mesh, material, depth, bones, face } = buildFigure(
        def.id, template, paletteFor(def.id), eyeColourFor(def.id), attire, () => tierCasts(this.toldTier),
      );
      this.add(root);
      const f: LiveFigure = {
        id: def.id, root, mesh, station: StationPose.for(root), bedFadeEnd: 0, mixer: new THREE.AnimationMixer(root), index, clip: null, action: null, pending: 0, shown: false, contact: false,
        posedAt: -1, stagedAt: -2, x: NaN, z: NaN, yaw: NaN, material, bones, fist: rightFist(bones), face, seed: blinkSeed(def.id), asleep: false, dist: Infinity, rankedAt: -1, depth,
        stride: 'idle', rate: 1, pick: { motion: 'idle', rate: 1 }, wanted: 'idle', wantedFor: 0, feet: feetOf(root), pace: null, paceFrom: 0, paceTo: 0,
      };
      this.figures.set(def.id, f);
      this.list.push(f);
    });
  }

  /**
   * Hides every figure and face until `compiled` settles: the kit's compile, so nobody is drawn while a program of theirs
   * is still being built (ruling (a)). A later hold takes over from this one. Once the latest settles, either way, the
   * figures are shown again from the next update, and those a setKit replaced are freed.
   */
  holdUntil(compiled: PromiseLike<unknown>): void {
    const hold = ++this.holds;
    this.held = true;
    const release = (): void => {
      if (hold !== this.holds) return;
      this.held = false;
      this.freeRetired();
    };
    compiled.then(release, release);
  }

  figure(id: NpcId): Figure | undefined {
    return this.figures.get(id);
  }

  /** Where the head of a figure drawn sitting or lying is, as last rendered, into `out`; false for anyone on their feet. */
  headAt(id: NpcId, out: THREE.Vector3): boolean {
    const f = this.figures.get(id), clips = this.kit?.clips;
    if (!f?.bones || !clips || f.clip === null || (f.clip !== clips.get('sit') && f.clip !== clips.get('lie'))) return false;
    out.setFromMatrixPosition(f.bones.head.matrixWorld);
    return true;
  }

  /** The clip a figure is playing, or fading into; null before its first motion. */
  clipOf(id: NpcId): THREE.AnimationClip | null {
    return this.figures.get(id)?.clip ?? null;
  }

  /**
   * Plays `motion` on a figure, crossfading FADE s from what it played; a motion the kit has no clip for yet plays
   * idle. Sit and lie play once and hold their last frame (HOLD_LAST). Lying down `settled` (in a bed: part 6b) starts
   * at the clip's last frame, so a sleeper is laid down in the fade, never falling onto the mattress.
   */
  setMotion(id: NpcId, motion: Motion, settled = false): void {
    const f = this.figures.get(id), kit = this.kit;
    if (!f || !kit) return;
    const own = kit.clips.get(motion);
    const clip = own ?? kit.clips.get('idle');
    if (!clip || clip === f.clip) return;
    const next = f.mixer.clipAction(clip);
    if ((settled && motion === 'lie') || f.clip === kit.clips.get('lie')) f.bedFadeEnd = f.mixer.time + FADE;
    fadeInto(f.action, next, FADE, own !== undefined && HOLD_LAST.has(motion));
    if (settled && own !== undefined && motion === 'lie') next.time = clip.duration;
    f.action = next;
    f.clip = clip;
  }

  /**
   * Poses every figure for this frame: each person in `poses` on stage stands where their pose says, turning to face
   * its way (turn) and playing its `motion`, if it names one; else, on the way, the stride for its speed at the rate
   * that speed asks (stride), and standing, motionFor(pose); asleep in bed, lying on it (lift). Everyone else is hidden. `dt` is the frame's seconds. A walker who has not moved since
   * the last frame (time stood still) holds its step; standing figures keep breathing. The `talk` partner stands where
   * their pose says but turns to the player and talks, on the frame's time even though time stands still for the run.
   * Each mixer step is followed by the proportions. Then, nearest first: on High (the tier the graphics values told)
   * the `casters` nearest within draw.shadow cast, each once the shadow warm has built its body depth (castsOn); a face
   * goes on each one within the face distance (the told People detail, else FACES_BY_TIER's for `tier`), at its head as
   * posed this frame, its blink on the view's own seconds, its fade by distance alone, and the model's own features
   * fold away while it is fully in. While held (holdUntil) nobody and no face is shown. `chaseAt` is the camera's place
   * when the frame is drawn from the chase camera (third person: play, a talk's two-shot, a scene's third camera), else
   * null (the eye: first person draws everyone as ever, even one you stand inside): from it, anyone whose axis it stands
   * within CHASE.hidePeople of, flat, and no higher than HIDE_OVER_HEAD over their head top (HEAD_TOP, by the motion
   * they play: a sitter's or a lier's is lower), is not drawn this frame, nor their face, as one out of view (R19). It
   * makes nothing: it runs every frame.
   */
  update(
    poses: readonly ShownPose[], camera: THREE.Camera, dt: number, tier: Tier, talk: TalkPartner | null = null,
    chaseAt: Readonly<THREE.Vector3> | null = null,
  ): void {
    this.frame++;
    this.mixersStepped = 0;
    this.seconds += dt;
    // Under the pause menu the view holds still and dt is 0, so the wait stands; a talk's or a scene's real seconds count.
    this.castingFor = tierCasts(this.toldTier) ? this.castingFor + dt : 0;
    if (!this.held && this.retired.length > 0 && this.frame - this.retiredAt >= 2) this.freeRetired();
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const eye = camera.matrixWorld.elements;
    // R19: a chase camera no higher than HIDE_OVER_HEAD over a head passes through whoever it stands within hidePeople of.
    const reach2 = CONFIG.CHASE.hidePeople * CONFIG.CHASE.hidePeople;
    const cx = chaseAt === null ? 0 : chaseAt.x, cy = chaseAt === null ? Infinity : chaseAt.y, cz = chaseAt === null ? 0 : chaseAt.z;
    this.emptyHands();
    let ranked = 0;
    for (let i = 0; i < poses.length; i++) {
      const pose = poses[i];
      const f = this.figures.get(pose.id);
      if (!f) continue;
      f.posedAt = this.frame;
      f.pace = null;
      // Asleep in bed (part 6b) they are off stage but drawn, lying there.
      if (!pose.onStage && pose.asleep !== true) {
        this.hide(f);
        continue;
      }
      const moved = pose.x !== f.x || pose.z !== f.z;
      const talking = talk !== null && talk.id === pose.id;
      // Only the idle, meals and fires vary by person and day. Neither steps nor sounds use this clock.
      const offset = ((f.index + 1) * 3.713 + this.day * 1.947) % 8.6;
      const directed = talking || pose.motion !== undefined || pose.staged === true;
      const unnamed = this.faceless.has(pose.id) && pose.action !== undefined;
      // Come on stage, put somewhere else, or placed by a scene: it faces its way at once. NaN (never posed) is put too.
      const dx = pose.x - f.x, dz = pose.z - f.z;
      const put = pose.staged === true || f.stagedAt !== this.frame - 1 || !(dx * dx + dz * dz <= PUT * PUT);
      f.stagedAt = this.frame;
      f.x = pose.x;
      f.z = pose.z;
      f.root.position.set(pose.x, pose.lift ?? 0, pose.z);
      this.turn(f, talking ? Math.atan2(talk.x - pose.x, -(talk.z - pose.z)) : pose.yaw, put ? Infinity : TURN * dt);
      let motion: Motion, rate = 1, count = -1;
      if (talking || pose.motion !== undefined || pose.gait === 'still') {
        motion = talking ? 'talk' : (pose.motion ?? (unnamed ? 'idle' : motionFor(pose)));
        f.stride = 'idle';
        if (!directed && motion === 'idle' && (pose.activity === 'idle' || pose.activity === 'eat')) count = this.seconds + offset;
        // At a step of their work the motion keeps the routine's own count of the step (NpcPose.since).
        if (!talking && pose.motion === undefined && pose.task !== undefined && pose.task !== 'rest' && pose.since !== undefined) count = pose.since;
      } else {
        rate = this.stride(f, pose.speed);
        motion = f.stride;
      }
      this.setMotion(pose.id, motion, pose.lift !== undefined);
      if (f.action !== null) f.action.timeScale = rate;
      if (moved || pose.gait === 'still' || talking) f.pending += dt;

      const dist = Math.hypot(pose.x - eye[12], pose.z - eye[14]);
      this.sphere.center.set(pose.x, FIGURE_BOUNDS.y, pose.z);
      const how = animTier(dist, this.frustum.intersectsSphere(this.sphere), tier);
      const ax = pose.x - cx, az = pose.z - cz;
      const top = motion === 'sit' ? HEAD_TOP.sit : motion === 'lie' ? HEAD_TOP.lie : HEAD_TOP.stand;
      if (how === 'hidden' || this.held || (cy <= top + HIDE_OVER_HEAD && ax * ax + az * az <= reach2)) {
        this.hide(f);
        continue;
      }
      f.root.visible = true;
      f.dist = dist;
      // A figure coming into sight steps at once, so it never shows a frame in its bind pose.
      if (how === 'full' || !f.shown || (this.frame + f.index) % DRAW.slowEvery === 0) {
        // One go of a task is one loop of its motion: the loop is put where the count says, so it starts as they take
        // the step up and ends as they leave it, and what is heard of it (game/baseLife) is heard as the hands land,
        // whenever the figure came into sight and however seldom it is stepped.
        if (count >= 0 && f.action !== null && f.clip !== null && f.clip === this.kit?.clips.get(motion)) {
          const loop = f.clip.duration;
          f.action.time = (((count - f.pending) % loop) + loop) % loop;
        }
        // Its feet (feet): fully animated, drawn the frame before too, at a stride its own clip plays, that clip's phase
        // before and after the step.
        const pace = how === 'full' && f.shown && f.action !== null && f.clip === this.kit?.clips.get(motion) ? paceOf(motion) : null;
        if (pace !== null) f.paceFrom = phaseOf(f.action!);
        f.station?.restore();
        f.mixer.update(f.pending);
        // Serving uses the same bench clip as a tool, but the palms cup the
        // outside of the bowl just as they do when eating. Keep the wrists on IK.
        const serving = pose.action === 'serve';
        f.bones?.hands?.(serving ? 'idle' : motion, f.shown && !serving ? f.pending : Infinity);
        if (pace !== null) {
          f.pace = pace;
          f.paceTo = phaseOf(f.action!);
        }
        this.mixersStepped++;
        // A step may write the bones' scale: the proportions go on after every one (ruling F6).
        if (f.bones) applyProportions(f.bones);
        // During a conversation the speaker keeps time but a walking bystander
        // does not. Advance the boot's turn with its mixer, even on a held frame.
        const near = how === 'full' && f.shown && !put;
        const standing = near && !moved && (talking || (!directed && motion === 'idle' && !pose.action && pose.activity === 'idle'));
        f.station?.stride(!directed && !put && pace && f.action!.getEffectiveWeight() >= .99 ? pace : null,
          f.paceTo, f.pending, standing, near && !directed && pace !== null);
        f.pending = 0;
        if (!directed && !unnamed) f.station?.apply(pose, poses, this.seconds, this.truck, how === 'full' ? this.soilDust : undefined, offset, this.faceless);
        if (f.mixer.time < f.bedFadeEnd) f.station?.clearBed();
      }
      f.shown = true;
      f.asleep = pose.asleep === true;
      f.contact = !pose.staged && !pose.asleep && motion !== 'lie';
      // A tool shows only in a hand animated this frame, at the figure's own work (render/held).
      if (how === 'full') {
        const hand = this.hands[f.index];
        hand.fist = f.fist;
        hand.pose = directed || unnamed ? null : pose;
      }
      if (f.rankedAt !== this.frame) {
        f.rankedAt = this.frame;
        this.ranked[ranked++] = f;
      }
    }
    for (let i = 0; i < this.list.length; i++) if (this.list[i].posedAt !== this.frame) this.hide(this.list[i]);
    this.rank(ranked);
    this.shadowsAndFaces(ranked, tier, talk);
  }

  /**
   * Pushes this frame's touch-downs into `ring`, each as the person's place in CAST (render/footfall putFeet): of those
   * the last update stepped fully animated (animTier's 'full'; one stepped now and then makes none), drawn the frame
   * before too, at a stride their own clip plays, within `near` m of the eye (flat), each foot whose FOOT_DOWN that step
   * passed, where it is in the world. Once a frame, after update: they are put once, so a second call before the next
   * update puts none (R25). It makes nothing.
   */
  feet(ring: FootRing, near = 20): void {
    for (let i = 0; i < this.list.length; i++) {
      const f = this.list[i];
      if (f.pace !== null && f.dist <= near) putFeet(ring, f.pace, f.paceFrom, f.paceTo, f.feet, f.root, f.index, this.footAt);
      f.pace = null;
    }
  }

  /**
   * Frees every figure, those a setKit replaced too, and the face layer, and forgets the kit: disposePerson frees a
   * figure's own buffers and bones (the kit's shared buffers and material stay), disposeBodyMaterial its own body
   * material (the attire textures stay: they are the session's). The view is done after: nothing is called on it again.
   */
  dispose(): void {
    this.contacts?.dispose();
    this.contacts = undefined;
    this.clearFigures(this.list);
    this.list.length = 0;
    this.figures.clear();
    this.ranked.fill(null);
    this.emptyHands();
    this.freeRetired();
    this.faces.mesh.removeFromParent();
    this.faces.dispose();
    this.kit = null;
  }

  /**
   * Turns `f` to face `to` (a pose's yaw), by `most` rad at the most, the short way round, and all the way when it is
   * that near (Infinity: at once). It makes nothing: it runs for every figure, every frame.
   */
  private turn(f: LiveFigure, to: number, most: number): void {
    let by = (to - f.yaw) % (2 * Math.PI);
    if (by > Math.PI) by -= 2 * Math.PI;
    else if (by < -Math.PI) by += 2 * Math.PI;
    // NaN (never posed) fails the test and takes the pose's way whole.
    f.yaw = Math.abs(by) > most ? f.yaw + Math.sign(by) * most : to;
    f.root.rotation.y = figureYaw(f.yaw);
  }

  /**
   * The stride `f` plays on the way at `speed` m/s over the ground, set in `f.stride`, and (returned) the rate to play
   * it at, the one that keeps its planted foot still: playerGait's pick, as the player's own figure takes (R18), for a
   * speed never under STILL_SPEED, since someone on the way is walking however slow their first step. From a stand or
   * from their work they go straight into it; between the walk and the run the new one plays only once picked
   * GAIT_HOLD frames running, the one playing keeping its rate until then, so no clip is faded in for a frame and out
   * again. It makes nothing: it runs for every walker, every frame.
   */
  private stride(f: LiveFigure, speed: number): number {
    const pick = playerGait(Math.max(speed, STILL_SPEED), false, f.stride, f.pick);
    if (f.stride === 'idle') f.stride = pick.motion;
    else if (pick.motion !== f.stride) {
      f.wantedFor = pick.motion === f.wanted ? f.wantedFor + 1 : 1;
      f.wanted = pick.motion;
      if (f.wantedFor >= GAIT_HOLD) f.stride = pick.motion;
    }
    if (pick.motion === f.stride) {
      f.wantedFor = 0;
      f.rate = pick.rate;
    }
    return f.rate;
  }

  /** The first `n` of the ranked figures in order, nearest first (`nearer`): an insertion sort, in place, making nothing. */
  private rank(n: number): void {
    const a = this.ranked;
    for (let i = 1; i < n; i++) {
      const f = a[i]!;
      let j = i - 1;
      while (j >= 0 && nearer(f, a[j]!)) {
        a[j + 1] = a[j];
        j--;
      }
      a[j + 1] = f;
    }
  }

  /** The shadows and the faces of the `n` shown figures, nearest first (see update). */
  private shadowsAndFaces(n: number, tier: Tier, talk: TalkPartner | null): void {
    const metres = this.toldFaces ?? FACES_BY_TIER[tier];
    this.faces.begin();
    for (let i = 0; i < n; i++) {
      const f = this.ranked[i]!;
      const casts = f.dist <= DRAW.shadow && i < this.casters && castsOn(this.toldTier, f.depth, this.castingFor);
      if (casts && !f.depth.warmed && !this.castUnwarmed) this.sayCastUnwarmed();
      f.mesh.castShadow = casts;
      const blank = this.faceless.has(f.id);
      const fade = f.face && !blank ? faceFade(f.dist, metres) : 0;
      const sample = this.lighting?.sample(f.root.position);
      setFigureLight(f.material, sample);
      if (fade > 0) {
        const target = !f.asleep && talk?.id === f.id ? talk : undefined;
        const blink = f.asleep ? 1 : blinkAmount(f.seed, this.seconds);
        const glance = f.asleep ? 0 : glanceAt(f.seed, this.seconds);
        putFace(this.faces, f.face!, blink, fade, sample, target, glance);
      }
      setFaceHidden(f.material, blank || fade === 1);
    }
    this.faces.end();
  }

  /** Says, once a view (so once a run), that figures cast before the warm built their depth (castsOn's wait). */
  private sayCastUnwarmed(): void {
    this.castUnwarmed = true;
    console.warn(`people: a figure's shadow depth was not warmed in ${DEPTH_WAIT_S} s of play on High; they cast without it`);
  }

  /** Takes the figures off for a new kit, and out of the ranking; they are freed by freeRetired. */
  private retire(): void {
    for (let i = 0; i < this.list.length; i++) {
      const f = this.list[i];
      f.mixer.stopAllAction();
      f.root.removeFromParent();
      this.retired.push(f);
    }
    this.list.length = 0;
    this.figures.clear();
    this.ranked.fill(null);
    this.emptyHands(); // their fists go with them
    this.retiredAt = this.frame;
    this.kit = null;
  }

  private freeRetired(): void {
    this.clearFigures(this.retired);
    this.retired.length = 0;
  }

  /** Frees each of `fs`: its mixer's hold on its clips, its own buffers and bones, and its body material. */
  private clearFigures(fs: readonly LiveFigure[]): void {
    for (const f of fs) {
      f.mixer.stopAllAction();
      f.mixer.uncacheRoot(f.root);
      f.root.removeFromParent();
      disposePerson(f.root);
      disposeBodyMaterial(f.root);
    }
  }

  private hide(f: LiveFigure): void {
    f.root.visible = false;
    f.shown = false;
    f.pace = null;
  }

  /** Every hand empty (PersonHand), until update fills those of this frame's fully animated figures. It makes nothing. */
  private emptyHands(): void {
    for (let i = 0; i < this.hands.length; i++) {
      const hand = this.hands[i];
      hand.fist = null;
      hand.pose = null;
    }
  }
}

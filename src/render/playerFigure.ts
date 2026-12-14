import * as THREE from 'three';
import { CONFIG } from '../config';
import type { PlayerBody } from '../core/save';
import { hashKey } from '../core/rng';
import type { BodyId, Palette } from '../people/bodies';
import { blinkAmount } from '../people/faces';
import type { AxeId, LiftAction } from '../story/lift';
import { TASK_STROKES, type StrokeTask } from '../people/work';
import { applyProportions, disposePerson, figureYaw, rightFist, type CharacterKit } from './characters';
import { roundClip } from './clips';
import { disposeBodyMaterial, setFaceHidden, setFigureLight } from './figure/bodyMaterial';
import type { ContactShadows } from './figure/contactShadows';
import type { FigureLight } from './figure/probe';
import { LiftPose } from './figure/liftPose';
import { FaceLayer } from './figure/faceLayer';
import { buildFigure, fadeInto, putFace, type DressedFigure } from './figure/person';
import { feetOf, phaseOf, putFeet, type Feet, type FootMotion, type FootRing } from './footfall';
import { makeAware } from './gfx/aware';
import { legacyTier } from './gfx/settings';
import { sessionSurfaces } from './gfx/surfaces';
import { FADE, castsOn, tierCasts } from './people';
import { PlayerPose, runRate } from './playerPose';
import type { Tier } from './quality';

// The player's own figure, for the third-person view: one more person, built, dressed, faded and faced by the same code
// as each of the cast (render/figure/person, as PeopleView uses it), on the session's attire set, with its face on a
// face layer of its own, but in the player's palette, which nobody in the cast wears. It has the people's proportions:
// its head and fists are scaled after every step of its mixer (applyProportions), as a near person's are. Its legs keep
// pace with the ground (R18): playerGait picks the base clip, then PlayerPose plants the feet to match the actual speed,
// including past the original jog's ceiling. The jump's own clock drives the airborne pose and recovery. A clip changes
// only once it has held for GAIT_HOLD frames, so a jump plays no step (R23), and a speed past any real gait (JUMP_SPEED)
// reads as none and counts for nothing, so two jumps running play none either (M2). Shown again after it was hidden, it
// plays the gait its speed says from that first frame, cut to it with no fade out of what it played before (M3). At a
// duty's work (PlayerWork) it plays that work's motion while it stands where it is, at the moment the game gives it, from
// the first frame the work is named; the frame it moves over the ground its gait takes over. Shown false
// (first person, or the camera inside the head), the body is not visible and its face layer holds no face, so three
// passes both by in the colour pass and the shadow map alike: it costs nothing.

/** The player's colours, the preview's: nobody in the cast wears them (tests/render/playerFigure). */
export const PLAYER_PALETTE: Readonly<Palette> = Object.freeze({
  skin: 0xc89a72, hair: 0x2a1a10, shirt: 0x4e6070, trousers: 0x3e3a34, accent: 0x3a2a1e,
});

/** The player's iris colour (sRGB hex). */
export const PLAYER_IRIS = 0x3a2414;

/** The body each pick at the start wears. */
export const PLAYER_BODY: Readonly<Record<PlayerBody, BodyId>> = Object.freeze({ man: 'Casual_Male', woman: 'Casual_Female' });

/**
 * What the player's figure can be doing. With a thing in hand it is the same (R40): you walk, jog and sprint as with none,
 * and render/held hangs the thing in your fist through them.
 */
export type PlayerMotion = 'idle' | 'walk' | 'jog' | 'crouchWalk';
/**
 * A duty's work the figure can show (people/work's tasks of those names): bent to the ground, taking something up or
 * setting it down, hands at a sill, a headed tool struck down in both hands. Hands hold the tool of the job while working, and
 * are empty otherwise (render/held puts the step's tool, people/held heldByPlayer, in the right fist).
 */
export type DutyWork = StrokeTask | 'gather';
/** And sat on a wall top (beta stage 05), held. */
export type PlayerWork = DutyWork | 'sit';
/** Works played once to their end and held there (beta stage 05's sit, on a wall top): the rest go round. */
const HELD_WORK: ReadonlySet<PlayerWork> = new Set(['sit']);
/** The figure's locomotion clips: those with a ground speed of their own. */
export type Stride = Exclude<PlayerMotion, 'idle'>;

/**
 * Each locomotion clip's natural ground speed (m/s): how fast the ground must pass under the figure for its planted
 * foot to stand still, measured on the kit with the people's proportions on (tests/render/gaitSpeed: the planted foot's
 * backward travel over its contact, the mean of both soles). The two bodies' speeds differ by under 5%, so these are their
 * mean. crouchWalk is Walk with the pelvis lowered (render/clips), so its feet go nearly as Walk's.
 * tests/render/playerFigure measures the kit and pins these.
 */
export const CLIP_SPEED: Readonly<Record<Stride, number>> = Object.freeze({ walk: 1.03, jog: 2.53, crouchWalk: 1.02 });
/** Under this flat ground speed (m/s) the body stands: idle, or a crouch held where it is. */
export const STILL_SPEED = 0.3;
/** The clips' playback rates are kept within these. */
export const RATE_MIN = 0.5;
export const RATE_MAX = 2.2;
/**
 * Walk and jog part at the geometric mean of their natural speeds (≈ 1.61 m/s), where each plays the same factor off its
 * own rate; a speed must pass it by GAIT_HYSTERESIS of it, up or down, to change which plays (a band 10% wide).
 */
export const GAIT_SWITCH = Math.sqrt(CLIP_SPEED.walk * CLIP_SPEED.jog);
export const GAIT_HYSTERESIS = 0.05;
/**
 * A new gait plays only once playerGait has picked it this many frames running (R23): a one-frame jump in where the body
 * is put (a scene's cut, its start off your spot, the hand-back, a reload) or one long frame reads as a burst of speed,
 * and it changes nothing. Until then the gait playing goes on at its own rate. A real start or stop plays a frame later.
 * Holding a crouch still, or stepping, counts as a gait of its own (crouchWalk held is not crouchWalk stepping).
 */
export const GAIT_HOLD = 2;
/**
 * A ground speed past any real gait (m/s): twice the sprint. A frame that reads more was a jump in where the body is put,
 * not a step (M2): it reads as 0 and counts for nothing toward GAIT_HOLD, so a cut and back on the next frame (two jumps
 * running, as the opening's trailer to its arrival) plays no step either.
 */
export const JUMP_SPEED = 2 * CONFIG.PLAYER.sprint;

/** A motion and the rate its clip plays at (its action's timeScale). */
export interface Gait {
  motion: PlayerMotion;
  rate: number;
}

/** The player's blink seed, as blinkSeed makes one for a person: made once, here. */
const BLINK_SEED = hashKey('blink', 'you');

/**
 * The grey zone's outline (beta stage 09, spec §10.1: out there the game does not know how to draw you): its colour and
 * how much of it shows, and how far (m, in view space) the hull stands out from the body, which is its width on screen.
 */
const OUTLINE_COLOR = 0xf4f5f7;
const OUTLINE_OPACITY = 0.7;
const OUTLINE_WIDTH = 0.022;

/** The body's material while outlined: depth alone, so the hull behind it is hidden but for its edge. */
function depthOnly(): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ colorWrite: false });
}

/**
 * The hull: the body's own geometry on its own skeleton (shared, not copied), its back faces pushed out along their
 * normals by OUTLINE_WIDTH in view space, in the outline's colour, unlit, untone-mapped and fogged as the grey is.
 */
function makeHull(body: THREE.SkinnedMesh): THREE.SkinnedMesh {
  const mat = new THREE.MeshBasicMaterial({
    color: OUTLINE_COLOR, side: THREE.BackSide, transparent: true, opacity: OUTLINE_OPACITY, toneMapped: false,
  });
  mat.onBeforeCompile = (shader): void => {
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', [
      '#include <project_vertex>',
      `mvPosition.xyz += normalize( normalMatrix * objectNormal ) * ${OUTLINE_WIDTH.toFixed(4)};`,
      'gl_Position = projectionMatrix * mvPosition;',
    ].join('\n'));
  };
  mat.customProgramCacheKey = (): string => 'greyOutline';
  const hull = new THREE.SkinnedMesh(body.geometry, mat);
  hull.name = 'youOutline';
  hull.bindMode = body.bindMode;
  hull.bind(body.skeleton, body.bindMatrix);
  hull.frustumCulled = false;
  hull.castShadow = false;
  hull.receiveShadow = false;
  hull.renderOrder = 1;
  return hull;
}

/** The figure setKit built (buildFigure's), with the mixer and actions that move it. */
interface Built extends DressedFigure {
  readonly pose: PlayerPose | null;
  readonly lift: LiftPose | null;
  readonly mixer: THREE.AnimationMixer;
  /** One action per motion, made once here, so a frame's change of motion makes none. */
  readonly actions: Readonly<Record<PlayerMotion, THREE.AnimationAction>>;
  /**
   * One action per work, made once here too: a round of the strokes of tend, bench and pound (people/work
   * TASK_STROKES, closed by roundClip so it goes round with no jump), and gather whole. Null where the kit has no such
   * motion, or one too short for its round: that work plays nothing.
   */
  readonly works: Readonly<Record<PlayerWork, THREE.AnimationAction | null>>;
  /** The action playing, or fading in; null before the first update shows it. */
  action: THREE.AnimationAction | null;
  /** Every action above, each once, for a cut to stop all but one (cutTo). */
  readonly all: readonly THREE.AnimationAction[];
  /** The right Fist bone, which holds a tool (render/held); null for a body without one. */
  readonly fist: THREE.Bone | null;
  /** The Foot bones, where its steps fall (render/footfall feetOf). */
  readonly feet: Feet;
}

/**
 * The player's figure, named 'you', and its face layer, there from the start with no face and hidden while it has none,
 * as the people's is: the kit's compile builds the face program before any face is drawn. Without a kit (still loading,
 * or it failed), or with one that lacks the body or one of its clips, it has no figure and is not ready. It stands at the
 * world's origin: the face layer is put by the head's world matrix. A disposed figure is done: a setKit after builds
 * nothing.
 */
export class PlayerFigure extends THREE.Group {
  lighting?: FigureLight;
  /** The player's face, one instance at most: freed by dispose. */
  readonly faces: FaceLayer;
  private built: Built | null = null;
  private disposed = false;
  /** The figure's own seconds, the sum of every update's dt, which the blink goes by. */
  private seconds = 0;
  /** The old tier of the graphics values told (legacyTier), the shadows' tier (castsOn, tierCasts); null until told. */
  private toldTier: Tier | null = null;
  /** Seconds of play (update's dt) since the tier told last let it cast, or since the kit came if later (castsOn). */
  private castingFor = 0;
  /** Where update last stood the body (NaN before the first), and its flat ground speed since then (m/s). */
  private lastX = NaN;
  private lastZ = NaN;
  private speed = 0;
  private relativeSpeed: number | undefined;
  private airPhase: number | null = null;
  private landingAge = Infinity;
  private cameraDistance = Infinity;
  /** The gait it plays now: its motion is playerGait's `last`. */
  private readonly gait: Gait = { motion: 'idle', rate: 1 };
  /** What playerGait picked this frame (written in place), and the gait not yet playing it has picked, and for how many frames running (GAIT_HOLD). */
  private readonly picked: Gait = { motion: 'idle', rate: 1 };
  private pendingKind = -1;
  private pendingFrames = 0;
  /** The body was hidden at the last update, or never shown since it was built: the next shown frame cuts to its gait (M3). */
  private hidden = true;
  /** What the last update showed, for the tool in hand (render/held): the body, and the work it played (null: none). */
  private shownNow = false;
  private workingNow: PlayerWork | null = null;
  private gripRight = false;
  private liftHeld: AxeId | null = null;
  private liftAction: LiftAction | null = null;
  private liftSeconds = 0;
  /** The stride the last update stepped, shown and moving (null: none), and its clip's phase before and after its step (feet). */
  private pace: FootMotion | null = null;
  private paceFrom = 0;
  private paceTo = 0;
  /** Where a foot set down stands, read into once a step (feet). */
  private readonly footAt = new THREE.Vector3();
  /** Drawn as an outline only (outline): out in the grey zone. */
  private outlined = false;
  /** The outline's hull and the body's depth-only material, made the first time the figure is outlined, freed with it. */
  private hull: THREE.SkinnedMesh | null = null;
  private depth: THREE.MeshBasicMaterial | null = null;

  constructor(private readonly body: PlayerBody) {
    super();
    this.name = 'you';
    this.faces = new FaceLayer(1);
    this.add(this.faces.mesh);
    makeAware(this, {
      graphics: (v) => {
        this.toldTier = legacyTier(v);
      },
    });
  }

  /** Whether the figure is built: the kit came with the body and every motion's clip, and it is not disposed. */
  get ready(): boolean {
    return this.built !== null;
  }

  /**
   * The figure, from `kit`: one person of the body picked, in the player's palette, dressed in its own body material on
   * the session's attire set, with its own mixer, an action per motion, its proportion bones, its face anchor and
   * colours, and its model's own face folded away for good where it has one on the face layer; hidden until an update
   * shows it. A figure from a kit before is freed first. A kit without the body or one of the motions' clips leaves it
   * not ready, and after dispose nothing is built. The works' motions are not asked of a kit: one without them builds
   * the same body, which plays its gaits alone.
   */
  setKit(kit: CharacterKit): void {
    this.freeFigure();
    if (this.disposed) return;
    const template = kit.bodies.get(PLAYER_BODY[this.body]);
    const idle = kit.clips.get('idle'), walk = kit.clips.get('walk'), jog = kit.clips.get('jog');
    const crouchWalk = kit.clips.get('crouchWalk');
    if (!template || !idle || !walk || !jog || !crouchWalk) return;
    // The figure's wait for its warm (DEPTH_WAIT_S) starts now, as the people's does when their kit comes.
    this.castingFor = 0;
    // Its castShadow is update's, frame by frame, by the people's rule: the shadow warm builds the body's depth while the
    // tier told lets the people cast, and not otherwise.
    const dressed = buildFigure(
      'you', template, PLAYER_PALETTE, PLAYER_IRIS, sessionSurfaces().layers('attire'), () => tierCasts(this.toldTier),
    );
    this.add(dressed.root);
    // Body and face fade together, so the model's own features stay folded away.
    setFaceHidden(dressed.material, dressed.face !== null);
    const mixer = new THREE.AnimationMixer(dressed.root);
    const actions = {
      idle: mixer.clipAction(idle), walk: mixer.clipAction(walk), jog: mixer.clipAction(jog), crouchWalk: mixer.clipAction(crouchWalk),
    };
    const round = (task: StrokeTask): THREE.AnimationAction | null => {
      const clip = kit.clips.get(task), s = TASK_STROKES[task];
      return clip && clip.duration >= s.to ? mixer.clipAction(roundClip(clip, s.from, s.to)) : null;
    };
    const gather = kit.clips.get('gather');
    const sit = kit.clips.get('sit');
    const works = {
      tend: round('tend'), gather: gather ? mixer.clipAction(gather) : null, bench: round('bench'), pound: round('pound'),
      sit: sit ? mixer.clipAction(sit) : null,
    };
    const all = [...new Set([...Object.values(actions), ...Object.values(works)])].filter((a): a is THREE.AnimationAction => a !== null);
    this.built = {
      ...dressed, mixer, actions, works, action: null, all, fist: rightFist(dressed.bones),
      feet: feetOf(dressed.root), pose: PlayerPose.build(dressed.root, idle), lift: LiftPose.build(dressed.root),
    };
    this.hidden = true; // a new figure: its first shown frame cuts to its gait
    if (this.outlined) this.applyOutline(this.built);
  }

  /**
   * Draws the body as a faint outline only, or as itself again (beta stage 09, spec §10.1): out in the grey zone the
   * game does not know how to draw you. On, the body writes depth alone and a hull of it a hair larger draws its back
   * faces, so only its edge shows; no face, no shadow. The hull is made the first time, and kept; a call that changes
   * nothing does nothing. Asked before the kit comes, it holds for the figure setKit builds.
   */
  outline(on: boolean): void {
    if (on === this.outlined) return;
    this.outlined = on;
    if (this.built) this.applyOutline(this.built);
  }

  /** Whether the body is drawn as an outline only. */
  get outlinedNow(): boolean {
    return this.outlined;
  }

  private applyOutline(b: Built): void {
    if (this.outlined) {
      if (!this.hull) {
        this.hull = makeHull(b.mesh);
        b.mesh.add(this.hull);
      }
      this.depth ??= depthOnly();
      b.mesh.material = this.depth;
      b.mesh.castShadow = false;
      this.hull.visible = true;
    } else {
      b.mesh.material = b.material;
      if (this.hull) this.hull.visible = false;
    }
  }

  // ---- per call

  /** Move planted feet with the wall, including ticks between rendered frames. */
  ride(x: number, z: number): void {
    this.built?.pose?.ride(x, z);
    this.lastX += x;
    this.lastZ += z;
  }

  /** Chase state for update. The jump's own clock gives 0..1 in flight and null on
   * the ground, then seconds since landing. On a moving floor, use speed relative to it. */
  setMotionState(airPhase: number | null, landingAge: number, cameraDistance = Infinity, groundSpeed?: number): void {
    this.airPhase = airPhase;
    this.landingAge = airPhase === null ? landingAge : Infinity;
    this.cameraDistance = cameraDistance;
    this.relativeSpeed = groundSpeed;
  }

  /** The caller owns the action clock and visibility. A prop in the other system
   * only closes the fingers, without changing the wrist, action or gait. */
  setLiftPose(held: AxeId | null, action: LiftAction | null, seconds: number, gripRight = false): void {
    this.gripRight = gripRight || held !== null || action !== null;
    this.liftHeld = held;
    this.liftAction = action;
    this.liftSeconds = seconds;
  }

  /** The prop's world transform at the palm in the last drawn pose, in metres. */
  liftMatrix(out: THREE.Matrix4): boolean {
    return this.shownNow && (this.built?.lift?.matrix(out) ?? false);
  }

  /**
   * Poses the figure for this frame. Without a speed relative to the floor, read flat travel since the last update over `dt`
   * (shown or not, so a frame after first person reads true; a `dt` of 0, a held view, keeps the last). Shown, it stands
   * at (x, y, z) facing `yaw` (the player's convention, figureYaw), playing the gait that speed and `crouched` give
   * (playerGait: the motion, crossfading FADE s from what it played, at the rate that keeps its planted foot still), a
   * new one once picked GAIT_HOLD frames running (choose), and nothing new on a held view's frame (dt 0); its
   * mixer steps by `dt`, and the proportions go on after; its face goes on the face layer at its head as posed and scaled
   * this frame, blinking on the figure's own seconds; and it casts on High once the shadow warm has built its depth
   * (castsOn).
   * `work` is a duty's work being done this frame (null: none, and all of the above as it is). While the body stands
   * where it is (its ground speed under STILL_SPEED) it plays that work's motion in place of its gait, at `workTime` s
   * into it (a round of strokes, or gather's whole go; past its end it goes round): from the first frame it is named,
   * since it is an act and not a reading of speed, fading in over FADE, or cut to when the body is shown again on that
   * frame (M3). Its gait is still chosen every frame, so the frame the work is not named, or the body moves, the gait
   * playing takes over by its own rules: a whole-body work never slides over the ground, and a gap of a frame flashes
   * no step. A crouch waits for the work to end. A work the kit has no motion for plays the gait.
   * A thing in your hand changes nothing here (R40): render/held hangs it in the fist through whatever the body plays.
   * Shown at a stride and moving at STILL_SPEED or more, the stride's phase over the step is kept for feet.
   * Not shown, the body and its face are hidden and nothing is stepped. Not ready, it does nothing. It makes nothing:
   * it runs every frame.
   */
  update(
    x: number, y: number, z: number, yaw: number, crouched: boolean, shown: boolean, dt: number,
    work: PlayerWork | null = null, workTime = 0,
  ): void {
    this.seconds += dt;
    this.castingFor = tierCasts(this.toldTier) ? this.castingFor + dt : 0;
    let jumped = false;
    if (dt > 0) {
      const dx = x - this.lastX, dz = z - this.lastZ;
      const speed = Number.isNaN(dx) ? 0 : Math.sqrt(dx * dx + dz * dz) / dt;
      // A relocation during play cuts straight to the new support's own gait. Keep
      // the scene rule below for authored tracks, which have no ground-speed signal.
      if (this.relativeSpeed !== undefined && this.airPhase === null && speed > JUMP_SPEED && dx * dx + dz * dz > 1) {
        this.hidden = true;
        this.built?.pose?.reset();
      }
      jumped = this.relativeSpeed === undefined && this.airPhase === null && speed > JUMP_SPEED;
      this.speed = jumped ? 0 : this.relativeSpeed ?? speed;
    }
    this.lastX = x;
    this.lastZ = z;
    this.shownNow = false;
    this.workingNow = null;
    this.pace = null;
    const b = this.built;
    if (b === null) return;
    b.lift?.restore();
    if (!shown) {
      b.pose?.reset();
      b.root.visible = false;
      this.faces.begin();
      this.faces.end();
      this.pendingFrames = 0; // a pick half-held when it went is not held on its first frame back
      this.hidden = true;
      return;
    }
    b.root.visible = true;
    b.pose?.restore();
    b.root.position.set(x, y, z);
    b.root.rotation.y = figureYaw(yaw);
    const onGround = this.airPhase === null;
    const doing = onGround && work !== null && this.speed < STILL_SPEED ? b.works[work] : null;
    this.shownNow = true;
    this.workingNow = doing !== null ? work : null;
    const entering = this.hidden;
    if (this.hidden) {
      // Shown again (or for the first time): the gait its speed says now, at once, with nothing of a stale clip faded out.
      this.hidden = false;
      playerGait(this.speed, crouched, this.gait.motion, this.gait);
      this.pendingFrames = 0;
      if (doing !== null) this.cutTo(b, doing);
      else this.cutTo(b, b.actions[this.gait.motion]).timeScale = this.gait.rate;
    } else {
      if (dt > 0 && !jumped && onGround) this.choose(crouched);
      if (doing !== null) this.fadeTo(b, doing);
      else this.setMotion(b, this.gait.motion).timeScale = this.gait.rate;
    }
    // The work's moment is the game's: put a step before it, the mixer's step lands on it.
    if (doing !== null) this.putWork(doing, workTime - dt, HELD_WORK.has(work!));
    if (b.pose && b.action === b.actions.jog && this.speed > CONFIG.PLAYER.walk) {
      this.gait.rate = runRate(this.speed, CONFIG.PLAYER.walk / CLIP_SPEED.jog);
      b.action.timeScale = this.gait.rate;
    }
    // Its feet (feet): the phase of the stride it plays now, the one fading in, before and after the step. A new one's is
    // read from its own start, so a change of clip passes no foot of the last.
    const pace = onGround && this.landingAge >= 0.08 && doing === null && this.gait.motion !== 'idle'
      && this.speed >= STILL_SPEED ? this.gait.motion : null;
    if (onGround && this.landingAge < 0.08) b.pose?.land(b.actions.jog, dt);
    if (pace !== null) this.paceFrom = phaseOf(b.action!);
    // Keep the take-off stride under the jump pose. In flight the feet never cycle or signal steps.
    b.mixer.update(onGround ? dt : 0);
    if (pace !== null) {
      this.pace = pace;
      this.paceTo = phaseOf(b.action!);
    }
    // A step may write the bones' scale: the proportions go on after every one, as the people's do (ruling F6).
    if (b.bones !== null) applyProportions(b.bones);
    b.bones?.hands?.(this.workingNow ?? this.gait.motion, entering || jumped ? Infinity : dt, this.gripRight);
    if (!jumped && doing === null) {
      b.pose?.apply(b.actions.jog, this.speed, yaw, dt, this.airPhase, this.landingAge,
        b.action!, pace, this.gait.motion === 'crouchWalk');
    } else b.pose?.reset();
    if (work === null) b.lift?.apply(this.liftHeld, this.liftAction, this.liftSeconds);
    const distance = THREE.MathUtils.clamp((this.cameraDistance - CONFIG.CHASE.bodyArm) / 0.8, 0, 1);
    const fade = distance * distance * (3 - 2 * distance);
    b.material.opacity = fade;
    this.faces.begin();
    const sample = this.lighting?.sample(b.root.position);
    setFigureLight(b.material, sample);
    if (b.face !== null && !this.outlined) putFace(this.faces, b.face, blinkAmount(BLINK_SEED, this.seconds), fade, sample);
    this.faces.end();
    b.mesh.castShadow = !this.outlined && castsOn(this.toldTier, b.depth, this.castingFor);
  }

  /**
   * This frame's gait, from playerGait's pick at the ground speed (R23): the same gait as playing, it takes the pick's
   * rate; another, it plays only once that one has been picked GAIT_HOLD frames running, and until then the gait playing
   * goes on as it was, at its own rate.
   */
  private choose(crouched: boolean): void {
    const pick = playerGait(this.speed, crouched, this.gait.motion, this.picked), kind = gaitKind(pick);
    if (kind === gaitKind(this.gait)) {
      this.gait.rate = pick.rate;
      this.pendingFrames = 0;
      return;
    }
    this.pendingFrames = kind === this.pendingKind ? this.pendingFrames + 1 : 1;
    this.pendingKind = kind;
    if (this.pendingFrames < GAIT_HOLD) return;
    this.gait.motion = pick.motion;
    this.gait.rate = pick.rate;
    this.pendingFrames = 0;
  }

  /**
   * Plays `motion`, looped, crossfading FADE s from what it played (fadeInto, as the people's setMotion), and returns its
   * action: one of those made at setKit.
   */
  private setMotion(b: Built, motion: PlayerMotion): THREE.AnimationAction {
    return this.fadeTo(b, b.actions[motion]);
  }

  /** Plays `next` (one of the actions made at setKit), looped, crossfading FADE s from what it played, and returns it. */
  private fadeTo(b: Built, next: THREE.AnimationAction): THREE.AnimationAction {
    if (next === b.action) return next;
    fadeInto(b.action, next, FADE, next === b.works.sit); // the sit once, held at its end
    b.action = next;
    return next;
  }

  /**
   * Puts a work's action at `time` s into its motion, round as often as it takes, at the motion's own pace; a held one
   * (sit) stops at its last frame and stays there.
   */
  private putWork(a: THREE.AnimationAction, time: number, held = false): void {
    const loop = a.getClip().duration;
    a.timeScale = 1;
    a.time = held ? Math.min(Math.max(0, time), loop) : time - Math.floor(time / loop) * loop;
  }

  /**
   * Plays `next` (a motion's action or a work's) at full weight at once, every other action stopped and any fade on it
   * ended (M3): no crossfade out of a clip the body played before it was hidden. The one playing already goes on where
   * it is; another starts from its start. It returns it.
   */
  private cutTo(b: Built, next: THREE.AnimationAction): THREE.AnimationAction {
    const all = b.all;
    for (let i = 0; i < all.length; i++) if (all[i] !== next) all[i].stop();
    if (next !== b.action || !next.isRunning()) fadeInto(null, next, 0, next === b.works.sit);
    next.stopFading();
    next.enabled = true;
    b.action = next;
    return next;
  }

  /** The same camera fade as the body, with no floor shadow in first person or in flight. */
  putContact(batch: ContactShadows): void {
    const b = this.built;
    if (!b || !this.visible || !this.shownNow || !b.root.visible || !b.mesh.visible ||
      this.outlined || this.airPhase !== null || this.workingNow === 'sit') return;
    batch.addFigure(b.root, b.feet, b.material.opacity);
  }

  /**
   * Pushes this frame's touch-downs into `ring`, as the player's (who −1; render/footfall putFeet): each foot whose
   * FOOT_DOWN the last update's mixer step passed, by the clip its stride played, while the body was shown and moving at
   * STILL_SPEED or more (not standing, nor at work, nor in a crouch held), where that foot is in the world, at a run
   * when `run` (your sprint, as first person's steps have it, R33: your walk is fast enough to play the jog clip, so the
   * clip does not say). Once a frame, after update: they are put once, so a second call before the next update puts
   * none (R25).
   */
  feet(ring: FootRing, run: boolean): void {
    const b = this.built;
    if (b !== null && this.pace !== null) putFeet(ring, this.pace, this.paceFrom, this.paceTo, b.feet, b.root, -1, this.footAt, run);
    this.pace = null;
  }

  // ---- end of per call

  /** The last update's flat ground speed (m/s), relative to the support when known. */
  get groundSpeed(): number {
    return this.speed;
  }

  /**
   * The right Fist bone while the last update showed the body (the same bone every frame), for the tool in hand
   * (render/held); null in first person, hidden, or with no figure: then no tool shows.
   */
  get fist(): THREE.Object3D | null {
    return this.shownNow && this.built !== null ? this.built.fist : null;
  }

  /** The duty's work the last update played (standing at it: a walk between strokes plays the gait), or null. */
  get working(): PlayerWork | null {
    return this.workingNow;
  }

  /**
   * The figure's own root while the last update showed the body (placed and turned by it), for a carried thing, which
   * is carried upright and turned with you (render/held); null in first person, hidden, or with no figure.
   */
  get figure(): THREE.Object3D | null {
    return this.shownNow && this.built !== null ? this.built.root : null;
  }

  /**
   * Frees the figure and the face layer: its mixer's hold on its clips, its own buffers and bones (disposePerson: the
   * kit's shared buffers stay) and its body material (disposeBodyMaterial: the attire textures are the session's). It is
   * done after: a setKit builds nothing.
   */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.freeFigure();
    this.faces.mesh.removeFromParent();
    this.faces.dispose();
  }

  /** Frees the figure, if one is built, and empties the face layer. */
  private freeFigure(): void {
    const b = this.built;
    if (b === null) return;
    this.built = null;
    this.pace = null;
    // The outline's hull goes first (it shares the body's geometry and skeleton, which the body frees), and the body has
    // its own material back, which disposeBodyMaterial frees.
    if (this.hull) {
      this.hull.removeFromParent();
      (this.hull.material as THREE.Material).dispose();
      this.hull = null;
    }
    this.depth?.dispose();
    this.depth = null;
    b.mesh.material = b.material;
    b.mixer.stopAllAction();
    b.mixer.uncacheRoot(b.root);
    b.root.removeFromParent();
    disposePerson(b.root);
    disposeBodyMaterial(b.root);
    this.faces.begin();
  }
}

// ---- per call (the gait)

/**
 * The gait for a body moving over the ground at `speed` m/s (flat), crouched or not, that played `last` (R18). Crouched:
 * crouchWalk, held (rate 0) under STILL_SPEED. Standing under STILL_SPEED: idle at its own rate. Else walk or jog,
 * whichever plays nearer its own rate: jog over GAIT_SWITCH, but from a walk only over GAIT_SWITCH·(1 + GAIT_HYSTERESIS),
 * and a jog keeps on down to GAIT_SWITCH·(1 − GAIT_HYSTERESIS), so a speed at the line does not flicker. A stride plays
 * at speed ÷ its natural speed (CLIP_SPEED), kept within RATE_MIN…RATE_MAX. It writes `out` and returns it: it makes
 * nothing.
 */
export function playerGait(speed: number, crouched: boolean, last: PlayerMotion, out: Gait): Gait {
  if (crouched) {
    out.motion = 'crouchWalk';
    out.rate = speed < STILL_SPEED ? 0 : strideRate(speed, CLIP_SPEED.crouchWalk);
    return out;
  }
  if (speed < STILL_SPEED) {
    out.motion = 'idle';
    out.rate = 1;
    return out;
  }
  const jog = last === 'jog' ? speed >= GAIT_SWITCH * (1 - GAIT_HYSTERESIS)
    : last === 'walk' ? speed > GAIT_SWITCH * (1 + GAIT_HYSTERESIS) : speed > GAIT_SWITCH;
  out.motion = jog ? 'jog' : 'walk';
  out.rate = strideRate(speed, CLIP_SPEED[out.motion]);
  return out;
}

/** Which gait `g` is, for GAIT_HOLD: its motion, and for crouchWalk whether it is held (rate 0) or stepping. */
function gaitKind(g: Gait): number {
  if (g.motion === 'crouchWalk') return g.rate === 0 ? 4 : 3;
  return g.motion === 'jog' ? 2 : g.motion === 'walk' ? 1 : 0;
}

/** A stride's rate at `speed`: speed ÷ its natural speed, kept within RATE_MIN…RATE_MAX. */
function strideRate(speed: number, natural: number): number {
  return Math.min(RATE_MAX, Math.max(RATE_MIN, speed / natural));
}

// ---- end of per call (the gait)

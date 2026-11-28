import * as THREE from 'three';
import { CONFIG } from '../config';
import { CAST, paletteFor, type NpcId } from '../people/cast';
import type { PlaceId } from '../people/places';
import type { NpcPose } from '../people/routine';
import { FIGURE_BOUNDS, HOLD_LAST, disposePerson, figureYaw, makePerson, type CharacterKit, type Motion } from './characters';
import { disposeBodyMaterial } from './figure/bodyMaterial';
import type { Tier } from './quality';

// The people on stage: one figure per person, one skinned draw each (render/characters), posed where the people sim
// says and moving as they are doing. Only those near and in view animate every frame (P2-R4); further out a figure
// steps now and then, and one out of view or far off is not drawn or stepped at all.

const { draw: DRAW } = CONFIG.PEOPLE;
/** Seconds a figure blends from one motion into the next. */
const FADE = 0.25;

export type AnimTier = 'full' | 'slow' | 'hidden';

/**
 * How a figure `dist` m from the eye is drawn on graphics `tier`: hidden out of view or past draw.far; within
 * draw.animate[tier] its mixer steps every frame (full); otherwise every draw.slowEvery-th frame (slow).
 */
export function animTier(dist: number, inView: boolean, tier: Tier): AnimTier {
  if (!inView || dist > DRAW.far) return 'hidden';
  return dist <= DRAW.animate[tier] ? 'full' : 'slow';
}

/** Work by place: the fields are dug, wood and food are chopped, the healer and the herder pick things up. */
const WORK_MOTION: Partial<Record<PlaceId, Motion>> = {
  fields: 'dig', forestEdge: 'chop', workshop: 'chop', cookhouse: 'chop', healer: 'pickUp', pen: 'pickUp',
};

/**
 * What a person's figure plays: their gait on the way, otherwise what they do where they are (a meeting talks). Only the fire sits, on
 * its log seats (render/base); the cookhouse's eaters stand, as its eating arc has no seats (ruling P2-R15).
 */
export function motionFor(pose: NpcPose): Motion {
  if (pose.gait === 'walk') return 'walk';
  if (pose.gait === 'jog') return 'jog';
  switch (pose.activity) {
    case 'fire':
      return 'sit';
    case 'work':
      return WORK_MOTION[pose.place] ?? 'idle';
    case 'ring':
      return 'chop';
    case 'meet':
      return 'talk';
    case 'hurt':
      return 'lie';
    default:
      return 'idle';
  }
}

/** A pose to draw: the sim's, or one the story staged, which names the motion to play (else motionFor's). */
export type ShownPose = NpcPose & { readonly motion?: Motion };

/** Who the player is talking to, and where the player stands: that figure turns to (x, z) and talks. */
export interface TalkPartner {
  id: NpcId;
  x: number;
  z: number;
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
  clip: THREE.AnimationClip | null;
  action: THREE.AnimationAction | null;
  /** Seconds not yet given to the mixer. */
  pending: number;
  /** Drawn at the last update. */
  shown: boolean;
  /** The update it was last given a pose in. */
  posedAt: number;
  /** Where it stood at that update. */
  x: number;
  z: number;
}

/** Everyone's figures, under one group in the run's scene. Without a kit (still loading, or it failed) it is empty. */
export class PeopleView extends THREE.Group {
  /** Mixers stepped by the last update. */
  mixersStepped = 0;
  private kit: CharacterKit | null = null;
  private readonly figures = new Map<NpcId, LiveFigure>();
  private frame = 0;
  private readonly frustum = new THREE.Frustum();
  private readonly viewProjection = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere(new THREE.Vector3(), FIGURE_BOUNDS.radius);

  constructor() {
    super();
    this.name = 'people';
  }

  /** One figure per person in CAST, tinted with their palette, each with its own mixer; hidden until posed. */
  setKit(kit: CharacterKit): void {
    this.dispose();
    this.kit = kit;
    CAST.forEach((def, index) => {
      const template = kit.bodies.get(def.body);
      if (!template) return;
      const root = makePerson(template, paletteFor(def.id));
      root.name = def.id;
      root.visible = false;
      let mesh!: THREE.SkinnedMesh;
      root.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) mesh = o as THREE.SkinnedMesh; });
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      this.add(root);
      this.figures.set(def.id, {
        id: def.id, root, mesh, mixer: new THREE.AnimationMixer(root), index, clip: null, action: null, pending: 0, shown: false,
        posedAt: -1, x: NaN, z: NaN,
      });
    });
  }

  figure(id: NpcId): Figure | undefined {
    return this.figures.get(id);
  }

  /** The clip a figure is playing, or fading into; null before its first motion. */
  clipOf(id: NpcId): THREE.AnimationClip | null {
    return this.figures.get(id)?.clip ?? null;
  }

  /**
   * Plays `motion` on a figure, crossfading FADE s from what it played; a motion the kit has no clip for yet plays
   * idle. Sit and lie play once and hold their last frame (HOLD_LAST).
   */
  setMotion(id: NpcId, motion: Motion): void {
    const f = this.figures.get(id), kit = this.kit;
    if (!f || !kit) return;
    const own = kit.clips.get(motion);
    const clip = own ?? kit.clips.get('idle');
    if (!clip || clip === f.clip) return;
    const next = f.mixer.clipAction(clip);
    const once = own !== undefined && HOLD_LAST.has(motion);
    next.reset();
    next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
    next.clampWhenFinished = once;
    next.play();
    if (f.action) f.action.crossFadeTo(next, FADE, false);
    f.action = next;
    f.clip = clip;
  }

  /**
   * Poses every figure for this frame: each person in `poses` on stage stands where their pose says, facing its way
   * and playing its `motion`, if it names one, else motionFor(pose); everyone else is hidden. `dt` is the frame's seconds. A walker who has not moved since
   * the last frame (time stood still) holds its step; standing figures keep breathing. The `talk` partner stands where
   * their pose says but turns to the player and talks, on the frame's time even though time stands still for the run.
   */
  update(poses: readonly ShownPose[], camera: THREE.Camera, dt: number, tier: Tier, talk: TalkPartner | null = null): void {
    this.frame++;
    this.mixersStepped = 0;
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const eye = camera.matrixWorld.elements;
    for (const pose of poses) {
      const f = this.figures.get(pose.id);
      if (!f) continue;
      f.posedAt = this.frame;
      if (!pose.onStage) {
        this.hide(f);
        continue;
      }
      const moved = pose.x !== f.x || pose.z !== f.z;
      const talking = talk !== null && talk.id === pose.id;
      f.x = pose.x;
      f.z = pose.z;
      f.root.position.set(pose.x, 0, pose.z);
      f.root.rotation.y = figureYaw(talking ? Math.atan2(talk.x - pose.x, -(talk.z - pose.z)) : pose.yaw);
      this.setMotion(pose.id, talking ? 'talk' : (pose.motion ?? motionFor(pose)));
      if (moved || pose.gait === 'still' || talking) f.pending += dt;

      const dist = Math.hypot(pose.x - eye[12], pose.z - eye[14]);
      this.sphere.center.set(pose.x, FIGURE_BOUNDS.y, pose.z);
      const how = animTier(dist, this.frustum.intersectsSphere(this.sphere), tier);
      if (how === 'hidden') {
        this.hide(f);
        continue;
      }
      f.root.visible = true;
      f.mesh.castShadow = tier === 'high' && dist <= DRAW.shadow;
      // A figure coming into sight steps at once, so it never shows a frame in its bind pose.
      if (how === 'full' || !f.shown || (this.frame + f.index) % DRAW.slowEvery === 0) {
        f.mixer.update(f.pending);
        f.pending = 0;
        this.mixersStepped++;
      }
      f.shown = true;
    }
    for (const f of this.figures.values()) if (f.posedAt !== this.frame) this.hide(f);
  }

  /**
   * Frees every figure and forgets the kit: disposePerson frees its own buffers and bones (the kit's shared buffers and
   * material stay), disposeBodyMaterial its own body material if it was dressed (the attire textures stay: they are the
   * session's).
   */
  dispose(): void {
    for (const f of this.figures.values()) {
      f.mixer.stopAllAction();
      f.mixer.uncacheRoot(f.root);
      f.root.removeFromParent();
      disposePerson(f.root);
      disposeBodyMaterial(f.root);
    }
    this.figures.clear();
    this.kit = null;
  }

  private hide(f: LiveFigure): void {
    f.root.visible = false;
    f.shown = false;
  }
}

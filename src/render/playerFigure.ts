import * as THREE from 'three';
import type { PlayerBody } from '../core/save';
import { hashKey } from '../core/rng';
import type { BodyId, Palette } from '../people/bodies';
import { blinkAmount } from '../people/faces';
import {
  applyProportions, disposePerson, figureYaw, makePerson, proportionBones, type CharacterKit, type ProportionBones,
} from './characters';
import { disposeBodyMaterial, dressPerson, setFaceHidden } from './figure/bodyMaterial';
import { FaceLayer, faceAnchor, faceLook, type FaceLook } from './figure/faceLayer';
import { makeAware } from './gfx/aware';
import { legacyTier } from './gfx/settings';
import { castsInTurn, type InTurn } from './gfx/shadowWarm';
import { sessionSurfaces } from './gfx/surfaces';
import { FADE, castsOn, tierCasts } from './people';
import type { Tier } from './quality';

// The player's own figure, for the third-person view: one more person, built as PeopleView.setKit builds one of the
// cast (render/people) and dressed the same way, on the session's attire set, with its face on a face layer of its own,
// but in the player's palette, which nobody in the cast wears. It has the people's proportions: its head and fists are
// scaled after every step of its mixer (applyProportions), as a near person's are. Its clips play at their own speed. Shown false (first person, or the camera inside the head), the body is not visible and its face
// layer holds no face, so three passes both by in the colour pass and the shadow map alike: it costs nothing.

/** The player's colours, the preview's: nobody in the cast wears them (tests/render/playerFigure). */
export const PLAYER_PALETTE: Readonly<Palette> = Object.freeze({
  skin: 0xc89a72, hair: 0x2a1a10, shirt: 0x4e6070, trousers: 0x3e3a34, accent: 0x3a2a1e,
});

/** The player's iris colour (sRGB hex). */
export const PLAYER_IRIS = 0x3a2414;

/** The body each pick at the start wears. */
export const PLAYER_BODY: Readonly<Record<PlayerBody, BodyId>> = Object.freeze({ man: 'Casual_Male', woman: 'Casual_Female' });

/** What the player's figure can be doing. */
export type PlayerMotion = 'idle' | 'walk' | 'jog' | 'crouchWalk';

/** What the player's figure plays: crouchWalk while crouched (held still by update's `still` when not moving), else idle standing, jog sprinting, walk. */
export function playerMotion(moving: boolean, sprinting: boolean, crouched: boolean): PlayerMotion {
  if (crouched) return 'crouchWalk';
  if (!moving) return 'idle';
  return sprinting ? 'jog' : 'walk';
}

/** The player's blink seed, as blinkSeed makes one for a person: made once, here. */
const BLINK_SEED = hashKey('blink', 'you');

/** The face as the face layer puts it: on the Head bone through the anchor (faceAnchor), in the player's colours. */
interface FaceOf {
  readonly head: THREE.Bone;
  readonly anchor: THREE.Matrix4;
  readonly look: FaceLook;
}

/** The figure setKit built: its root (placed and turned), its one skinned draw, and the mixer and actions that move it. */
interface Built {
  readonly root: THREE.Object3D;
  readonly mesh: THREE.SkinnedMesh;
  readonly mixer: THREE.AnimationMixer;
  /** One action per motion, made once here, so a frame's change of motion makes none. */
  readonly actions: Readonly<Record<PlayerMotion, THREE.AnimationAction>>;
  /** Whether the shadow warm has built its body depth (castsInTurn): it casts only then, or once the wait runs out. */
  readonly depth: InTurn;
  /** The bones the proportions scale; null for a body with no Head bone. */
  readonly bones: ProportionBones | null;
  /** Its face; null for a body with no Head bone or no Face part, which keeps the model's own features. */
  readonly face: FaceOf | null;
  /** The action playing, or fading in; null before the first update shows it. */
  action: THREE.AnimationAction | null;
}

/**
 * The player's figure, named 'you', and its face layer, there from the start with no face and hidden while it has none,
 * as the people's is: the kit's compile builds the face program before any face is drawn. Without a kit (still loading,
 * or it failed), or with one that lacks the body or one of its clips, it has no figure and is not ready. It stands at the
 * world's origin: the face layer is put by the head's world matrix. A disposed figure is done: a setKit after builds
 * nothing.
 */
export class PlayerFigure extends THREE.Group {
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
   * not ready, and after dispose nothing is built.
   */
  setKit(kit: CharacterKit): void {
    this.freeFigure();
    if (this.disposed) return;
    const template = kit.bodies.get(PLAYER_BODY[this.body]);
    const idle = kit.clips.get('idle'), walk = kit.clips.get('walk'), jog = kit.clips.get('jog'), crouchWalk = kit.clips.get('crouchWalk');
    if (!template || !idle || !walk || !jog || !crouchWalk) return;
    // The figure's wait for its warm (DEPTH_WAIT_S) starts now, as the people's does when their kit comes.
    this.castingFor = 0;
    const root = makePerson(template, PLAYER_PALETTE);
    root.name = 'you';
    root.visible = false;
    const material = dressPerson(root, template, sessionSurfaces().layers('attire'));
    let mesh!: THREE.SkinnedMesh;
    root.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) mesh = o as THREE.SkinnedMesh; });
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    // Its castShadow is update's, frame by frame, by the people's rule: the shadow warm builds the body's depth while the
    // tier told lets the people cast, and not otherwise.
    const depth = castsInTurn(mesh, () => tierCasts(this.toldTier));
    this.add(root);
    const bones = proportionBones(root), anchor = faceAnchor(mesh, template);
    const face = bones && anchor ? { head: bones.head, anchor, look: faceLook(PLAYER_PALETTE, PLAYER_IRIS) } : null;
    // Its face is always fully in when shown (fade 1), so the model's own features stay folded away.
    setFaceHidden(material, face !== null);
    const mixer = new THREE.AnimationMixer(root);
    const actions = {
      idle: mixer.clipAction(idle), walk: mixer.clipAction(walk), jog: mixer.clipAction(jog), crouchWalk: mixer.clipAction(crouchWalk),
    };
    this.built = { root, mesh, mixer, actions, depth, bones, face, action: null };
  }

  // ---- per call

  /**
   * Poses the figure for this frame. Shown, it stands at (x, y, z) facing `yaw` (the player's convention, figureYaw),
   * playing `motion` at its own speed, crossfading FADE s from what it played, its clip held where it is while `still`
   * (a crouch with no move); its mixer steps by `dt`, and the proportions go on after; its face goes on the face layer
   * at its head as posed and scaled this frame, blinking on the figure's own seconds; and it casts on High once the
   * shadow warm has built its depth (castsOn).
   * Not shown, the body and its face are hidden and nothing is stepped. Not ready, it does nothing. It makes nothing:
   * it runs every frame.
   */
  update(x: number, y: number, z: number, yaw: number, motion: PlayerMotion, still: boolean, shown: boolean, dt: number): void {
    this.seconds += dt;
    this.castingFor = tierCasts(this.toldTier) ? this.castingFor + dt : 0;
    const b = this.built;
    if (b === null) return;
    if (!shown) {
      b.root.visible = false;
      this.faces.begin();
      this.faces.end();
      return;
    }
    b.root.visible = true;
    b.root.position.set(x, y, z);
    b.root.rotation.y = figureYaw(yaw);
    this.setMotion(b, motion).timeScale = still ? 0 : 1;
    b.mixer.update(dt);
    // A step may write the bones' scale: the proportions go on after every one, as the people's do (ruling F6).
    if (b.bones !== null) applyProportions(b.bones);
    this.faces.begin();
    if (b.face !== null) {
      // This frame's head, posed and scaled: three brings the world matrices up to date only when it draws.
      b.face.head.updateWorldMatrix(true, false);
      this.faces.put(b.face.head.matrixWorld, b.face.anchor, b.face.look, blinkAmount(BLINK_SEED, this.seconds), 1);
    }
    this.faces.end();
    b.mesh.castShadow = castsOn(this.toldTier, b.depth, this.castingFor);
  }

  /**
   * Plays `motion`, crossfading FADE s from what it played, and returns its action: the people's setMotion, on the
   * actions made at setKit.
   */
  private setMotion(b: Built, motion: PlayerMotion): THREE.AnimationAction {
    const next = b.actions[motion];
    if (next === b.action) return next;
    next.reset();
    next.play();
    if (b.action !== null) b.action.crossFadeTo(next, FADE, false);
    b.action = next;
    return next;
  }

  // ---- end of per call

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
    b.mixer.stopAllAction();
    b.mixer.uncacheRoot(b.root);
    b.root.removeFromParent();
    disposePerson(b.root);
    disposeBodyMaterial(b.root);
    this.faces.begin();
  }
}

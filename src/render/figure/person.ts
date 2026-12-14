import * as THREE from 'three';
import type { Palette } from '../../people/bodies';
import { makePerson, proportionBones, type BodyTemplate, type ProportionBones } from '../characters';
import { castsInTurn, type InTurn } from '../gfx/shadowWarm';
import { dressPerson, type LayeredMaps } from './bodyMaterial';
import { faceAnchor, faceLook, type FaceLayer, type FaceLook, type FaceTarget } from './faceLayer';

// One person's figure as the game draws one near, for the people's view (render/people) and the player's own figure
// (render/playerFigure) alike: built and dressed (buildFigure), moved from one motion into the next (fadeInto) and its
// face put on the face layer (putFace). Both go through here, so a change to how a person is built, dressed, faded or
// faced reaches every figure.

/** A person's face as the face layer puts it: on their Head bone through the anchor (faceAnchor), in their colours. */
export interface FaceOf {
  readonly head: THREE.Bone;
  readonly anchor: THREE.Matrix4;
  readonly look: FaceLook;
}

/** What buildFigure makes: one person's root, its one skinned draw and what its owner reads of it each frame. */
export interface DressedFigure {
  /** Named, hidden until its owner shows it, and not yet added to anything: its owner adds it, places it and turns it. */
  readonly root: THREE.Object3D;
  readonly mesh: THREE.SkinnedMesh;
  /** Its own body material (dressPerson), whose model's face setFaceHidden folds away. */
  readonly material: THREE.MeshPhysicalMaterial;
  /** Whether the shadow warm has built its body depth (castsInTurn): its owner lets it cast only then, or after a wait. */
  readonly depth: InTurn;
  /** The bones the proportions scale; null for a body with no Head bone. */
  readonly bones: ProportionBones | null;
  /** Its face; null for a body with no Head bone or no Face part, which keeps the model's own features. */
  readonly face: FaceOf | null;
}

/**
 * One person: a copy of `template` tinted with `palette` (makePerson), named `name` and hidden, dressed in its own body
 * material on `attire` (dressPerson), taking shadows and casting none until its owner says, frame by frame: the shadow
 * warm builds its body depth while `mayCast()` says it may cast at all (castsInTurn). With its proportion bones, and its
 * face anchor (faceAnchor) and face colours, its palette's skin and hair and `iris`, found once here. Set-up only: it
 * makes a person.
 */
export function buildFigure(
  name: string, template: BodyTemplate, palette: Palette, iris: number, attire: LayeredMaps, mayCast: () => boolean,
): DressedFigure {
  const root = makePerson(template, palette);
  root.name = name;
  root.visible = false;
  const material = dressPerson(root, template, attire);
  let mesh!: THREE.SkinnedMesh;
  root.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) mesh = o as THREE.SkinnedMesh; });
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  const depth = castsInTurn(mesh, mayCast);
  const bones = proportionBones(root), anchor = faceAnchor(mesh, template);
  const face = bones && anchor ? { head: bones.head, anchor, look: faceLook(palette, iris, name) } : null;
  return { root, mesh, material, depth, bones, face };
}

// ---- per call

/**
 * Plays `next` from its start, crossfading `fade` s from `from` (none when null): once and held on its last frame when
 * `once` (HOLD_LAST's motions), else looped. It makes nothing: it runs whenever a figure's motion changes.
 */
export function fadeInto(from: THREE.AnimationAction | null, next: THREE.AnimationAction, fade: number, once: boolean): void {
  next.reset();
  next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity);
  next.clampWhenFinished = once;
  next.play();
  if (from) from.crossFadeTo(next, fade, false);
}

/**
 * Puts `face` on `faces` at its head as posed this frame, its eyes `blink` shut and `fade` in (FaceLayer.put). Call it
 * after the figure's mixer has stepped and the proportions have gone on. It makes nothing: it runs every frame.
 */
export function putFace(faces: FaceLayer, face: FaceOf, blink: number, fade: number, sample?: THREE.Vector4,
  target?: FaceTarget, glance = 0): void {
  // This frame's head, posed and scaled: three brings the world matrices up to date only when it draws.
  face.head.updateWorldMatrix(true, false);
  faces.put(face.head.matrixWorld, face.anchor, face.look, blink, fade, sample, target, glance);
}

// ---- end of per call

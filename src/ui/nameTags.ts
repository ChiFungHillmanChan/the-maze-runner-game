import * as THREE from 'three';
import { HOUSE_SIGHT_WALLS, SHELTER, shelterWalls, type BaseBox } from '../core/baseLayout';
import { segmentEntry } from '../core/wallBoxes';
import { npcDef, type NpcId } from '../people/cast';
import { hasFlag, type PeopleSave } from '../people/state';
import { scrub } from './scrub';
import { layerSize } from './layerSize';

// The name tags: the name of each person you have talked to floats over their head, so the player can tell who is who
// (a stranger has none until you talk to them: knownByName). A DOM layer over the
// canvas, so it adds no draw call: Game feeds it the people as drawn and the camera after each frame's render. A tag
// shows within TAG_RANGE m, fading over the last TAG_FADE m, only for a figure that is drawn this frame, never through a
// building, and none at all while a scene films, a talk or a menu holds the game, or the journal is open.

/**
 * Whether the player knows `id` by name: they have talked at least once (their first talk sets `met.<id>`; Rook's at your
 * door only `named.rook`, story/beats/door). Only those get a name tag; a stranger's head stays bare until you go and talk to them.
 */
export const knownByName = (people: PeopleSave, id: NpcId): boolean => hasFlag(people, `met.${id}`) || hasFlag(people, `named.${id}`);

/** Metres from the camera within which a name shows. */
export const TAG_RANGE = 18;
/** The last metres of TAG_RANGE over which a name fades out. */
export const TAG_FADE = 4;
/** How high over the ground a name stands, in metres: just over a head. */
export const TAG_HEIGHT = 1.95;
/** How high over the head bone of a figure that sits or lies: as TAG_HEIGHT is over a standing one's. */
export const TAG_OVER_HEAD = 0.5;
/** A point nearer the camera's plane than this (m, or behind it) gets no tag. */
const NEAR_PLANE = 0.2;

/**
 * The walls a name never shows through: the walk-in houses' (base detail part 6.7), less their doors and windows, so a
 * name shows through a doorway or a window and never through a wall; and your own room's three walls.
 */
export const TAG_OCCLUDERS: readonly BaseBox[] = [...HOUSE_SIGHT_WALLS, ...shelterWalls(SHELTER)];

/** Whether the ground segment from (ax, az) to (bx, bz) crosses box `b` (a slab test). */
export function segmentHitsBox(ax: number, az: number, bx: number, bz: number, b: BaseBox): boolean {
  return segmentEntry(ax, az, bx, bz, b, 0) !== Infinity;
}

/** Whether a building stands between (ax, az) and (bx, bz) on the ground. */
export function blocked(ax: number, az: number, bx: number, bz: number, boxes: readonly BaseBox[] = TAG_OCCLUDERS): boolean {
  for (let i = 0; i < boxes.length; i++) if (segmentHitsBox(ax, az, bx, bz, boxes[i])) return true;
  return false;
}

export interface TagPose {
  readonly id: NpcId;
  readonly x: number;
  readonly z: number;
  readonly onStage: boolean;
}

/** Where a tag is drawn: CSS pixels from the layer's top left, and its opacity. */
export interface TagSpot {
  x: number;
  y: number;
  alpha: number;
}

/** A tag's row on screen, and about half its width for a name's each letter and its ends (CSS px, .name-tag). */
const TAG_ROW = 20, HALF_LETTER = 4, HALF_ENDS = 8;

/**
 * The height for a tag at (x, y) of a `name` clear of those already in `placed` this frame: lifted a row at a time over
 * any it would lie on ("Kit" over "Ell" read as Kitell). Adds it to `placed`.
 */
export function clearTag(x: number, y: number, name: string, placed: { x: number; y: number; half: number }[]): number {
  const half = name.length * HALF_LETTER + HALF_ENDS;
  for (let i = 0; i < placed.length; i++) {
    const q = placed[i];
    if (Math.abs(q.x - x) >= q.half + half || Math.abs(q.y - y) >= TAG_ROW) continue;
    y = q.y - TAG_ROW;
    i = -1; // over that one: is another there?
  }
  placed.push({ x, y, half });
  return y;
}

const point = new THREE.Vector3(), head = new THREE.Vector3();
/** A seated figure's tag, in place of its pose (written in place). */
const seated = { x: 0, y: 0, z: 0, onStage: true };

/**
 * Where `p`'s name goes on a `w` × `h` view from `camera` (its matrices as last rendered), written into `out`: false,
 * and `out` untouched, when it gets none (off stage, out of range, behind the camera, off the view, or behind a building).
 * `p.y` is its height when it is not a standing figure's.
 */
export function tagSpot(p: Pick<TagPose, 'x' | 'z' | 'onStage'> & { readonly y?: number }, camera: THREE.Camera, w: number, h: number, out: TagSpot): boolean {
  if (!p.onStage) return false;
  const m = camera.matrixWorld.elements, cx = m[12], cz = m[14];
  const dist = Math.hypot(p.x - cx, p.z - cz);
  if (dist > TAG_RANGE) return false;
  point.set(p.x, p.y ?? TAG_HEIGHT, p.z).applyMatrix4(camera.matrixWorldInverse);
  if (point.z > -NEAR_PLANE) return false;
  point.applyMatrix4(camera.projectionMatrix);
  if (point.x < -1 || point.x > 1 || point.y < -1 || point.y > 1) return false;
  if (blocked(cx, cz, p.x, p.z)) return false;
  out.x = ((point.x + 1) / 2) * w;
  out.y = ((1 - point.y) / 2) * h;
  out.alpha = Math.min(1, (TAG_RANGE - dist) / TAG_FADE);
  return true;
}

/** The layer of name tags, one span a person, made the first time they show. */
export class NameTags {
  readonly root: HTMLElement;
  private readonly tags = new Map<NpcId, { el: HTMLElement; shown: boolean }>();
  private readonly spot: TagSpot = { x: 0, y: 0, alpha: 0 };
  /** This frame's tags so far (clearTag). */
  private readonly placed: { x: number; y: number; half: number }[] = [];
  /** The name a person goes by (beta stage 04: the unnamed character's "Unnamed"). */
  nameOf: (id: NpcId) => string = (id) => npcDef(id).name;
  /**
   * Where the head of a figure that sits or lies is drawn, written into `out`; false for one on their feet. A sitter's
   * is 0.4 m behind their feet: a name over the feet stood over the next head round the fire (blind round 5).
   */
  headOf: (id: NpcId, out: THREE.Vector3) => boolean = () => false;

  constructor(parent: HTMLElement) {
    const doc = parent.ownerDocument;
    this.root = parent.appendChild(Object.assign(doc.createElement('div'), { className: 'name-tags' }));
    this.root.setAttribute('aria-hidden', 'true');
  }

  /**
   * Places each drawn person's name for this frame: `drawn` says whether their figure is drawn now. With `hidden` (a
   * scene, a talk, a menu, the journal) every tag is put away.
   */
  update(poses: readonly TagPose[], camera: THREE.Camera, hidden: boolean, drawn: (id: NpcId) => boolean): void {
    for (const tag of this.tags.values()) tag.shown = false;
    this.placed.length = 0;
    if (!hidden) {
      // Project into a unit square first. A frame with no label in sight needn't force layout after HUD updates.
      let w = 0, h = 0;
      for (const p of poses) {
        if (!drawn(p.id) || !tagSpot(this.place(p), camera, 1, 1, this.spot)) continue;
        if (!w) {
          ({ w, h } = layerSize(this.root)); // kept between frames: no layout read after the HUD's writes
          if (!(w > 0 && h > 0)) break;
        }
        const tag = this.tagFor(p.id), name = scrub(this.nameOf(p.id)); // beta stage 10: a deleted name is blank squares
        if (tag.el.textContent !== name) tag.el.textContent = name; // a cut slot's new face goes by "Unnamed"
        tag.shown = true;
        const x = this.spot.x * w, y = clearTag(x, this.spot.y * h, name, this.placed);
        tag.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
        tag.el.style.opacity = this.spot.alpha.toFixed(2);
      }
    }
    for (const tag of this.tags.values()) if (tag.el.hidden === tag.shown) tag.el.hidden = !tag.shown;
  }

  /** `p`, or over the head of whoever sits or lies. */
  private place(p: TagPose): Pick<TagPose, 'x' | 'z' | 'onStage'> & { readonly y?: number } {
    if (!p.onStage || !this.headOf(p.id, head)) return p;
    seated.x = head.x;
    seated.y = head.y + TAG_OVER_HEAD;
    seated.z = head.z;
    return seated;
  }

  private tagFor(id: NpcId): { el: HTMLElement; shown: boolean } {
    let tag = this.tags.get(id);
    if (!tag) {
      const el = this.root.appendChild(Object.assign(this.root.ownerDocument.createElement('div'), { className: 'name-tag' }));
      el.textContent = scrub(this.nameOf(id));
      el.hidden = true;
      this.tags.set(id, (tag = { el, shown: false }));
    }
    return tag;
  }
}

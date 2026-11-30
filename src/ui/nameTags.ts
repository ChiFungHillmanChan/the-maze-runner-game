import * as THREE from 'three';
import { BASE_PROPS, footprint, type BaseBox, type BaseKind } from '../core/baseLayout';
import { npcDef, type NpcId } from '../people/cast';
import { hasFlag, type PeopleSave } from '../people/state';

// The name tags: the name of each person you have talked to floats over their head, so the player can tell who is who
// (a stranger has none until you talk to them: knownByName). A DOM layer over the
// canvas, so it adds no draw call: Game feeds it the people as drawn and the camera after each frame's render. A tag
// shows within TAG_RANGE m, fading over the last TAG_FADE m, only for a figure that is drawn this frame, never through a
// building, and none at all while a scene films, a talk or a menu holds the game, or the journal is open.

/**
 * Whether the player knows `id` by name: they have talked at least once (their first talk sets `met.<id>`). Only
 * those get a name tag; a stranger's head stays bare until you go and talk to them.
 */
export const knownByName = (people: PeopleSave, id: NpcId): boolean => hasFlag(people, `met.${id}`);

/** Metres from the camera within which a name shows. */
export const TAG_RANGE = 18;
/** The last metres of TAG_RANGE over which a name fades out. */
export const TAG_FADE = 4;
/** How high over the ground a name stands, in metres: just over a head. */
export const TAG_HEIGHT = 1.95;
/** A point nearer the camera's plane than this (m, or behind it) gets no tag. */
const NEAR_PLANE = 0.2;

/** The buildings a name never shows through. The shelter is left out: it is open walls, and you sleep inside it. */
const OCCLUDING: ReadonlySet<BaseKind> = new Set(['cookhouse', 'healer', 'workshop', 'chartHouse', 'bellTower', 'hut']);
export const TAG_OCCLUDERS: readonly BaseBox[] = BASE_PROPS.filter((p) => OCCLUDING.has(p.kind)).map(footprint);

/** Whether the ground segment from (ax, az) to (bx, bz) crosses box `b` (a slab test). */
export function segmentHitsBox(ax: number, az: number, bx: number, bz: number, b: BaseBox): boolean {
  let from = 0, to = 1;
  const dx = bx - ax, dz = bz - az;
  if (Math.abs(dx) < 1e-9) {
    if (ax < b.minX || ax > b.maxX) return false;
  } else {
    const ta = (b.minX - ax) / dx, tb = (b.maxX - ax) / dx;
    from = Math.max(from, Math.min(ta, tb));
    to = Math.min(to, Math.max(ta, tb));
  }
  if (Math.abs(dz) < 1e-9) {
    if (az < b.minZ || az > b.maxZ) return false;
  } else {
    const ta = (b.minZ - az) / dz, tb = (b.maxZ - az) / dz;
    from = Math.max(from, Math.min(ta, tb));
    to = Math.min(to, Math.max(ta, tb));
  }
  return from <= to;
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

const point = new THREE.Vector3();

/**
 * Where `p`'s name goes on a `w` × `h` view from `camera` (its matrices as last rendered), written into `out`: false,
 * and `out` untouched, when it gets none (off stage, out of range, behind the camera, off the view, or behind a building).
 */
export function tagSpot(p: TagPose, camera: THREE.Camera, w: number, h: number, out: TagSpot): boolean {
  if (!p.onStage) return false;
  const m = camera.matrixWorld.elements, cx = m[12], cz = m[14];
  const dist = Math.hypot(p.x - cx, p.z - cz);
  if (dist > TAG_RANGE) return false;
  point.set(p.x, TAG_HEIGHT, p.z).applyMatrix4(camera.matrixWorldInverse);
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
    const w = this.root.clientWidth, h = this.root.clientHeight;
    for (const tag of this.tags.values()) tag.shown = false;
    if (!hidden && w > 0 && h > 0) {
      for (const p of poses) {
        if (!drawn(p.id) || !tagSpot(p, camera, w, h, this.spot)) continue;
        const tag = this.tagFor(p.id);
        tag.shown = true;
        tag.el.style.transform = `translate(${this.spot.x.toFixed(1)}px, ${this.spot.y.toFixed(1)}px) translate(-50%, -100%)`;
        tag.el.style.opacity = this.spot.alpha.toFixed(2);
      }
    }
    for (const tag of this.tags.values()) if (tag.el.hidden === tag.shown) tag.el.hidden = !tag.shown;
  }

  private tagFor(id: NpcId): { el: HTMLElement; shown: boolean } {
    let tag = this.tags.get(id);
    if (!tag) {
      const el = this.root.appendChild(Object.assign(this.root.ownerDocument.createElement('div'), { className: 'name-tag' }));
      el.textContent = npcDef(id).name;
      el.hidden = true;
      this.tags.set(id, (tag = { el, shown: false }));
    }
    return tag;
  }
}

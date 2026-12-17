import * as THREE from 'three';
import type { Walls } from '../core/grid';
import { segmentClear } from '../core/los';
import { layerSize } from './layerSize';

// The Husks' plates (beta spec §7.6, §17.8): a grey mono plate, `NPC_04`, over each Husk in sight, its old line under
// it while it says it (story/huskLines), the name typed in once it is called right, a pink flash on a wrong one. A DOM
// layer over the canvas, as the name tags are (ui/nameTags), so it adds no draw call: the Husk system feeds it the Husks
// as drawn and the camera after each frame's render. None while a scene films, a talk or a menu holds the game, or the
// journal is open (Game's `hidden`).

/** Metres from the camera within which a plate shows. */
export const PLATE_RANGE = 24;
/** The last metres of PLATE_RANGE over which it fades out. */
export const PLATE_FADE = 4;
/** How high over the ground a plate stands (m): over a Husk's head (render/husk FIGURE_H 3.5). */
export const PLATE_HEIGHT = 3.75;
const NEAR_PLANE = 0.2;

/** A Husk as its plate sees it: `drawn` is its figure on show this frame (not frozen out of range, nor hidden). */
export interface PlatePose {
  id: number;
  x: number;
  z: number;
  size: number;
  drawn: boolean;
}

/** What one plate says now. */
export interface PlateText {
  /** `NPC_04`, or the name once it was called right. */
  plate: string;
  /** Called right: the name types in. */
  named: boolean;
  /** Its old line, while it says it, or null. */
  line: string | null;
  /** The line slowed (a person cut this run). */
  slow: boolean;
  /** A wrong name: the plate flashes pink. */
  flash: boolean;
}

export interface PlateSpot {
  x: number;
  y: number;
  alpha: number;
}

const point = new THREE.Vector3();

/**
 * Where `p`'s plate goes on a `w` × `h` view from `camera`, written into `out`: false when it gets none (not drawn,
 * out of range, behind the camera, off the view, or a maze wall between: `walls`).
 */
export function plateSpot(p: PlatePose, camera: THREE.Camera, w: number, h: number, walls: Walls | null, out: PlateSpot): boolean {
  if (!p.drawn) return false;
  const m = camera.matrixWorld.elements, cx = m[12], cz = m[14];
  const dist = Math.hypot(p.x - cx, p.z - cz);
  if (dist > PLATE_RANGE) return false;
  point.set(p.x, PLATE_HEIGHT * p.size, p.z).applyMatrix4(camera.matrixWorldInverse);
  if (point.z > -NEAR_PLANE) return false;
  point.applyMatrix4(camera.projectionMatrix);
  if (point.x < -1 || point.x > 1 || point.y < -1 || point.y > 1) return false;
  if (walls && !segmentClear(walls, cx, cz, p.x, p.z)) return false;
  out.x = ((point.x + 1) / 2) * w;
  out.y = ((1 - point.y) / 2) * h;
  out.alpha = Math.min(1, (PLATE_RANGE - dist) / PLATE_FADE);
  return true;
}

interface Plate {
  el: HTMLElement;
  name: HTMLElement;
  line: HTMLElement;
  shown: boolean;
  plate: string;
  said: string | null;
  cls: string;
}

/** The layer of plates, one a Husk id, made the first time it shows. */
export class HuskPlates {
  readonly root: HTMLElement;
  private readonly plates = new Map<number, Plate>();
  private readonly spot: PlateSpot = { x: 0, y: 0, alpha: 0 };

  constructor(parent: HTMLElement) {
    const doc = parent.ownerDocument;
    this.root = Object.assign(doc.createElement('div'), { className: 'husk-plates' });
    parent.prepend(this.root); // under every panel and overlay, as the name tags
    this.root.setAttribute('aria-hidden', 'true');
  }

  /** Places each drawn Husk's plate for this frame; with `hidden` every plate is put away. */
  update(poses: readonly PlatePose[], camera: THREE.Camera, walls: Walls | null, hidden: boolean, textOf: (id: number) => PlateText): void {
    for (const p of this.plates.values()) p.shown = false;
    if (!hidden) {
      // As for names, measure once before the first write, only if a plate projects.
      let w = 0, h = 0;
      for (const pose of poses) {
        if (!plateSpot(pose, camera, 1, 1, walls, this.spot)) continue;
        if (!w) {
          ({ w, h } = layerSize(this.root)); // kept between frames: no layout read after the HUD's writes
          if (!(w > 0 && h > 0)) break;
        }
        this.spot.x *= w;
        this.spot.y *= h;
        this.place(pose.id, this.spot, textOf(pose.id));
      }
    }
    for (const p of this.plates.values()) if (p.el.hidden === p.shown) p.el.hidden = !p.shown;
  }

  /** Plate `id` on show at `at` (px on the layer, its foot's middle there) saying `t`: update's own, and the UI gallery's. */
  place(id: number, at: PlateSpot, t: PlateText): void {
    const p = this.plateFor(id);
    p.shown = true;
    if (p.el.hidden) p.el.hidden = false;
    this.write(p, t);
    p.el.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px) translate(-50%, -100%)`;
    p.el.style.opacity = at.alpha.toFixed(2);
  }

  /** The plate's text and look, touched only where they changed. */
  private write(p: Plate, t: PlateText): void {
    if (p.plate !== t.plate) {
      p.plate = t.plate;
      p.name.textContent = t.plate;
      p.name.style.setProperty('--chars', String(t.plate.length));
    }
    if (p.said !== t.line) {
      p.said = t.line;
      p.line.textContent = t.line ?? '';
      p.line.hidden = t.line === null;
    }
    const cls = `husk-plate${t.named ? ' named' : ''}${t.flash ? ' flash' : ''}${t.slow ? ' slow' : ''}`;
    if (p.cls !== cls) p.el.className = p.cls = cls;
  }

  private plateFor(id: number): Plate {
    let p = this.plates.get(id);
    if (!p) {
      const doc = this.root.ownerDocument;
      const el = this.root.appendChild(Object.assign(doc.createElement('div'), { className: 'husk-plate' }));
      const name = el.appendChild(Object.assign(doc.createElement('span'), { className: 'husk-plate-name' }));
      const line = el.appendChild(Object.assign(doc.createElement('div'), { className: 'husk-plate-line' }));
      line.hidden = true;
      el.hidden = true;
      this.plates.set(id, (p = { el, name, line, shown: false, plate: '', said: null, cls: 'husk-plate' }));
    }
    return p;
  }
}

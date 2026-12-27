import type * as THREE from 'three';
import type { TimePoint } from '../core/clock';
import type { Spot } from '../people/places';
import type { RosterSave } from '../people/roster';
import type { CharacterKit } from '../render/characters';
import { PlayerFigure } from '../render/playerFigure';
import { huskName } from '../story/huskNames';
import { remySpot } from '../story/remy';
import { tagSpot, type TagSpot } from '../ui/nameTags';
import type { RunSystem, StepFrame } from './system';
import { layerSize } from '../ui/layerSize';

// Remy (NPC_10, the v0.2 protagonist) restored (beta 15e). Brought back from `_cut/` he holds a roster place like anyone
// (the lift's `arrive` cue, people/roster); here he is seen: by day he stands in the base (story/remy remySpot: by the
// campfire on the roster, by the lift waiting or in reserve), in the v0.2 protagonist's body (the man's: with the man
// picked he wears yours), his plate "Remy" over his head as the people's names are drawn (ui/nameTags tagSpot).

export interface RemyHost {
  roster(): RosterSave;
  timePoint(): TimePoint;
}

/** The v0.2 protagonist's body. */
const REMY_BODY = 'man';

export class RemySystem implements RunSystem {
  /** His figure, in the scene from the start, shown only while he stands somewhere. */
  readonly figure = new PlayerFigure(REMY_BODY);
  private spot: Readonly<Spot> | null = null;
  private tag: HTMLElement | null = null;
  private readonly at: TagSpot = { x: 0, y: 0, alpha: 0 };

  /** `scene` takes his figure; `tags` is the people's name layer, where his plate goes. */
  constructor(private readonly host: RemyHost, scene: THREE.Object3D, characters: Promise<CharacterKit>, private readonly tags: HTMLElement | null) {
    this.figure.name = 'remy';
    scene.add(this.figure);
    characters.then((kit) => this.figure.setKit(kit), () => {}); // no kit: no figure (Game reports the kit's failure)
  }

  /** Where he stands now, or null (not back, or night). */
  get standing(): Readonly<Spot> | null {
    return this.spot;
  }

  /** Where he stands, from the roster and the hour: each step, and at once by a dawn's wake (a reload lands there). */
  step(f: StepFrame): void {
    this.spot = remySpot(this.host.roster(), f.tp);
  }

  onDawn(): void {
    this.spot = remySpot(this.host.roster(), this.host.timePoint());
  }

  draw(_dt: number, realDt: number): void {
    const s = this.spot;
    if (s) this.figure.update(s.x, 0, s.z, s.yaw, false, true, realDt);
    else this.figure.update(0, 0, 0, 0, false, false, realDt);
  }

  /** His plate for this frame, from `camera` as placed: none while `hidden` (a scene, a pause, the journal), as the people's. */
  drawTag(camera: THREE.Camera, hidden: boolean): void {
    const root = this.tags, s = this.spot;
    if (!root) return;
    const projected = !hidden && s !== null && this.figure.ready && tagSpot({ x: s.x, z: s.z, onStage: true }, camera, 1, 1, this.at);
    const size = projected ? layerSize(root) : null, w = size?.w ?? 0, h = size?.h ?? 0;
    const shown = w > 0 && h > 0;
    if (shown && !this.tag) {
      this.tag = root.appendChild(Object.assign(root.ownerDocument.createElement('div'), { className: 'name-tag' }));
      this.tag.textContent = huskName('you');
    }
    const tag = this.tag;
    if (!tag) return;
    if (shown) {
      tag.style.transform = `translate(${(this.at.x * w).toFixed(1)}px, ${(this.at.y * h).toFixed(1)}px) translate(-50%, -100%)`;
      tag.style.opacity = this.at.alpha.toFixed(2);
    }
    if (tag.hidden === shown) tag.hidden = !shown;
  }

  dispose(): void {
    // Out of the scene first, as your own figure: the scene's disposal would free the kit's shared buffers.
    this.figure.removeFromParent();
    this.figure.dispose();
    this.tag?.remove();
    this.tag = null;
  }
}

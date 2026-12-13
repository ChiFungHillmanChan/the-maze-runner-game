import { DataTexture, LinearFilter, RedFormat, Vector3 } from 'three';
import { CONFIG } from '../../config';
import { MID } from '../../core/grid';
import { KIT_KINDS, slotOf, type KitLevel } from './pure/kit';

const ROCKS = KIT_KINDS.indexOf('rocks'), PLANTS = KIT_KINDS.indexOf('plants');
const SPAN = 3 * CONFIG.CELL, SIDE = 192, DENSITY = SIDE / SPAN;

/**
 * Soft contacts on the flags under actual rubble and fern instances. Only the
 * nine cells shared by every detail level contribute. At most 36 KiB change
 * on a cell crossing, nothing while the eye turns or moves inside that cell.
 * The map stays aligned to a world texel grid and fades inside the shortest
 * reach, even at the instant the eye crosses to the next cell.
 */
export class PavingContacts {
  private readonly field = new Uint8Array(SIDE * SIDE);
  private readonly centre = new Vector3();
  private active = false;
  private source?: { visible: boolean };
  readonly texture = new DataTexture(this.field, SIDE, SIDE, RedFormat);

  constructor() {
    this.texture.magFilter = this.texture.minFilter = LinearFilter;
    this.texture.needsUpdate = true;
  }

  /** Read as a uniform at draw time. No Walls hides the group after the last eye update. */
  get value(): Vector3 {
    this.centre.z = this.active && this.source?.visible ? 1 / SPAN : 0;
    return this.centre;
  }

  clear(): void {
    this.active = false;
  }

  paint(source: { visible: boolean }, cx: number, cz: number, level: KitLevel, matrices: readonly Float32Array[]): void {
    this.source = source;
    this.centre.set((cx - MID) * CONFIG.CELL, (cz - MID) * CONFIG.CELL, 0);
    this.field.fill(0);
    this.active = false;
    for (let z = cz - 1; z <= cz + 1; z++) for (let x = cx - 1; x <= cx + 1; x++) {
      const slot = slotOf(x, z, level.reach);
      this.stamp(matrices[ROCKS], slot, level.per.rocks, false);
      this.stamp(matrices[PLANTS], slot, level.per.plants, true);
    }
    if (this.active) this.texture.needsUpdate = true;
  }

  private stamp(m: Float32Array, slot: number, per: number, plant: boolean): void {
    const end = (slot + 1) * per * 16;
    for (let i = slot * per * 16; i < end; i += 16) {
      if (m[i + 15] === 0) continue;
      // Horizontal footprint from the two transformed base axes. Thin shards
      // darken less than boulders. Each plant has a much smaller contact root.
      const width = Math.sqrt((m[i] ** 2 + m[i + 2] ** 2 + m[i + 8] ** 2 + m[i + 10] ** 2) * .5);
      if (width < .035) continue;
      const radius = DENSITY * (.06 + width * (plant ? .46 : 1.78));
      const strength = plant ? 158 : 232 * Math.min(1, m[i + 5] / .105);
      const u = (m[i + 12] - this.centre.x) * DENSITY + SIDE * .5 - .5;
      const v = (m[i + 14] - this.centre.y) * DENSITY + SIDE * .5 - .5;
      const hi = Math.min(SIDE - 1, Math.floor(u + radius)), bottom = Math.min(SIDE - 1, Math.floor(v + radius));
      const lo = Math.max(0, Math.ceil(u - radius)), inv = 1 / (radius * radius);
      this.active = true;
      for (let y = Math.max(0, Math.ceil(v - radius)); y <= bottom; y++) {
        const row = y * SIDE, dy2 = (y - v) ** 2;
        for (let x = lo; x <= hi; x++) {
          const k = 1 - ((x - u) ** 2 + dy2) * inv;
          if (k > 0) this.field[row + x] = Math.max(this.field[row + x], strength * k * k);
        }
      }
    }
  }
}

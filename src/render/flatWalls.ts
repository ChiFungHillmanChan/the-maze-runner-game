import type * as THREE from 'three';
import { CONFIG } from '../config';
import type { MazeMeshes } from './maze';

// No Walls' walls (beta stage 11; spec §12.1): on the flat day every inner wall is down in the floor, the shift walls,
// their grooves, the ivy, the gates, the doors, the locks and the glyphs with them, and only the outer wall stands; the
// dev's restore at dusk raises them out of the floor again. Whole meshes move (an instanced mesh's walls all at once),
// so the flat day draws fewer walls, never more: nothing is built. What another system hides stays hidden: each piece's
// own `visible` is kept from the frame the walls first went down and given back when they stand.

/** How far down a wall stands at level 0: its full height and the raise, and a metre more. */
const SINK = CONFIG.WALL_H + 3;

export class FlatWalls {
  /** Each moved piece's own visibility, kept while the walls are down; null while they stand. */
  private kept: Map<THREE.Object3D, boolean> | null = null;
  private level = 1;
  private readonly wallFoot: { value: number };
  /** The instanced walls that sink and rise: the inner walls, the shift walls, their grooves and the ivy. */
  private readonly sinks: readonly THREE.Object3D[];
  /** The pieces shown only once the walls stand again (applyPoses places them each frame): gates, doors, locks, glyphs. */
  private readonly hides: readonly THREE.Object3D[];

  constructor(m: MazeMeshes) {
    this.wallFoot = m.walls.look.light.wallFoot;
    this.sinks = [...m.fixed, ...m.shift.meshes, ...m.grooves, ...m.ivy];
    this.hides = [...m.gateLeaves, ...m.vaultDoors, m.coreDoor, m.locks.mesh, ...[...m.vaultGlyphs, m.coreGlyph].flatMap((g) => [g.group, g.inner]), m.near];
  }

  /** The walls' level: 1 standing, 0 down in the floor, between them rising. After applyPoses, each frame. */
  set(level: number): void {
    const l = Math.min(1, Math.max(0, level));
    if (l >= 1) {
      if (this.kept) this.stand();
      this.level = 1;
      return;
    }
    if (!this.kept) {
      this.kept = new Map();
      for (const o of [...this.sinks, ...this.hides]) this.kept.set(o, o.visible);
    }
    if (l !== this.level) this.moveTo(-(1 - l) * SINK);
    for (const o of this.sinks) o.visible = l > 0 && this.kept.get(o) === true;
    for (const o of this.hides) o.visible = false; // applyPoses may show them each frame: hidden again after it
    this.level = l;
  }

  /** The walls' level now. */
  get now(): number {
    return this.level;
  }

  private moveTo(y: number): void {
    this.wallFoot.value = Math.min(1, Math.max(0, CONFIG.WALL_H + y));
    for (const o of this.sinks) {
      o.position.y = y;
      o.updateMatrix(); // MazeVisibility caches the otherwise fixed local transforms.
    }
  }

  /** Everything back as it stood. */
  private stand(): void {
    this.moveTo(0);
    for (const [o, v] of this.kept!) o.visible = v;
    this.kept = null;
  }
}

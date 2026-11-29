import * as THREE from 'three';

// The guide's footprint trail (docs/superpowers/specs/2026-11-29-guide-design.md §5): glowing prints on the ground from
// the player to the guide's target. This is the interface both guide lanes build against; the render lane fills it in.
// One InstancedMesh (one draw), instance data rewritten only when the path changes, one time uniform per frame, no
// per-frame allocation, and its material compiled in the run's warm-up.

/** A point on the ground, in world metres. */
export interface GuidePoint {
  x: number;
  z: number;
}

export class GuideTrail {
  /** Added to the run's scene by its owner; stays in the scene for the run (count 0 draws nothing). */
  readonly root = new THREE.Group();

  constructor() {
    this.root.name = 'guideTrail';
  }

  /** The path to show, from the player to the target, along the ground; null hides the trail. The points are copied. */
  setPath(points: readonly GuidePoint[] | null): void {
    void points;
  }

  /** Each frame: advances the glow by dt seconds; prints behind `player` fade out. */
  update(dt: number, player: GuidePoint): void {
    void dt;
    void player;
  }

  /** The settings toggle: off hides the trail whatever the path. */
  setEnabled(on: boolean): void {
    this.root.visible = on;
  }

  dispose(): void {}
}

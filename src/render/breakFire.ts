import * as THREE from 'three';
import { buildFireFx, setFireLit, type FireFx } from './base/fire';

// The fire on a burning piece (stage 8, Decision 8): one trimmed copy of the base's fire (render/base/fire), its flames,
// embers and sparks only, a little taller than the campfire's over a bed spread across a door or a gate. It adds no light:
// the flames are the base fire's own sprites, whose programs the base already built, so nothing compiles and the light
// count never changes (never burn weak machines). Built once at its own origin and moved to the piece: its shaders place
// each sprite through the group's matrix, as the story's trap fire is. In the scene from construction, hidden and dark,
// so the scene tells it the graphics values as it joins and the run's compile reaches its materials. Where there is no
// bloom (Low) its stacked flame cards are lowered to 0.35 of the glow, as the trap's are, so they read as flames.

/** The burning piece's fire: trimmed, its flames 1.2 of the campfire's over a 1.2 m bed, lowered on Low as the trap's. */
const BREAK_FIRE = { trimmed: true, flameScale: 1.2, bed: 1.2, lowFlameGain: 0.35 } as const;

export class BreakFire {
  readonly root: FireFx;

  constructor() {
    this.root = buildFireFx({ fire: { x: 0, y: 0.1, z: 0 }, chimneys: [] }, undefined, BREAK_FIRE);
    this.root.name = 'breakFire';
    this.root.visible = false;
    setFireLit(this.root, 0);
  }

  /** Moves the fire to (x, z) on the ground, shows it and lights it. */
  show(x: number, z: number): void {
    this.root.position.set(x, 0, z);
    this.root.visible = true;
    setFireLit(this.root, 1);
  }

  /** Hides the fire and darkens it. */
  hide(): void {
    this.root.visible = false;
    setFireLit(this.root, 0);
  }

  get shown(): boolean {
    return this.root.visible;
  }

  /** Frees its own geometry and materials; the session's textures (the flame and the dot) stay. */
  dispose(): void {
    for (const o of this.root.children) {
      const m = o as THREE.Mesh;
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
  }
}

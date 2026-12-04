import * as THREE from 'three';
import { CONFIG } from '../config';
import { topsNear, type TopWorld } from '../story/tops';

// The climb ladder's fixes on the finished walls' tops (beta spec §9.3), drawn round you while you are up: iron spikes
// along both edges of every finished top near you from the second fix, and from the third a faint slab of glass over
// them (the air wall). Two instanced meshes, a draw each, on the unlit material, made with the view and filled only
// while you are up; on the ground they are hidden and nothing is written.

const SPIKE = { r: 0.07, h: 0.22, every: 0.5, edge: CONFIG.WALL_T / 2 - 0.08 } as const;
/** The air wall's height over a top. */
export const AIR_H = 2.5;
export const MAX_SPIKES = 640, MAX_AIR = 48;

export class TopFixesView {
  readonly spikes: THREE.InstancedMesh;
  readonly air: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();

  constructor(scene: THREE.Object3D) {
    const cone = new THREE.ConeGeometry(SPIKE.r, SPIKE.h, 4);
    cone.translate(0, SPIKE.h / 2, 0);
    this.spikes = new THREE.InstancedMesh(cone, new THREE.MeshBasicMaterial({ color: 0x3a3836 }), MAX_SPIKES);
    this.spikes.name = 'topSpikes';
    const slab = new THREE.BoxGeometry(1, 1, 1);
    slab.translate(0, 0.5, 0);
    this.air = new THREE.InstancedMesh(slab, new THREE.MeshBasicMaterial({ color: 0xbfe6ff, transparent: true, opacity: 0.1, depthWrite: false }), MAX_AIR);
    this.air.name = 'airWall';
    for (const mesh of [this.spikes, this.air]) {
      mesh.count = 0;
      mesh.visible = false;
      mesh.frustumCulled = false; // refilled round you each frame: its bounds would be stale
      scene.add(mesh);
    }
  }

  /** While `up`, the spikes (step 2 on) and the air wall (step 3 on) on the finished tops round (x, z); else nothing. */
  update(up: boolean, step: number, world: TopWorld, x: number, z: number): void {
    const spikes = up && step >= 2, air = up && step >= 3;
    this.spikes.visible = spikes;
    this.air.visible = air;
    if (!spikes) return;
    let n = 0, a = 0;
    for (const t of topsNear(world, x, z)) {
      if (!t.finished) continue;
      const alongX = t.hx >= t.hz, len = 2 * (alongX ? t.hx : t.hz);
      for (let k = -len / 2 + SPIKE.every / 2; k < len / 2 && n < MAX_SPIKES - 1; k += SPIKE.every) {
        for (const side of [-1, 1]) {
          this.v.set(t.x + (alongX ? k : side * SPIKE.edge), t.y, t.z + (alongX ? side * SPIKE.edge : k));
          this.m.makeTranslation(this.v.x, this.v.y, this.v.z);
          this.spikes.setMatrixAt(n++, this.m);
        }
      }
      if (air && a < MAX_AIR) {
        this.s.set(alongX ? len : 2 * t.hx, AIR_H, alongX ? 2 * t.hz : len);
        this.m.compose(this.v.set(t.x, t.y, t.z), this.q, this.s);
        this.air.setMatrixAt(a++, this.m);
      }
    }
    this.spikes.count = n;
    this.air.count = a;
    this.spikes.instanceMatrix.needsUpdate = true;
    if (air) this.air.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    for (const mesh of [this.spikes, this.air]) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.dispose();
    }
  }
}

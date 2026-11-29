import * as THREE from 'three';
import { treadPath } from './base/trodden';
import { makeAware, type Aware } from './gfx/aware';
import { FADE_BEHIND, GLOW_PERIOD, PRINT_LIFT, printGeometry, trailMaterial, type TrailUniforms } from './guideTrail/material';
import { PRINT_END_GAP, PRINT_MAX, PRINT_SPACING, arcNearest, placePrints, printBuffer } from './guideTrail/place';

// The guide's footprint trail (docs/superpowers/specs/2026-11-29-guide-design.md §5): glowing prints on the ground from
// the player to the guide's target. This is the interface both guide lanes build against; the render lane fills it in.
// One InstancedMesh (one draw), instance data rewritten only when the path changes, uniforms alone per frame, no
// per-frame allocation, and its material compiled in the run's warm-up.
//
// - Where the prints go is guideTrail/place (pure); how they look is guideTrail/material (a shader, no texture).
// - setPath writes the instances (their matrices and `aPrint`), and only for a path that differs from the last one. update
//   writes two uniforms' values (the glow's clock, and how far short of the path's end the player is) and nothing else.
// - Every print is placed, footed, faded and glows by its distance short of the path's end (guideTrail/place), never by
//   its distance from the start: GameUi lays the path afresh from wherever the player stands, and a print keeps its place,
//   its foot and its glow through that while the way ahead is the same.
// - The warm-up: the mesh is made here, with room for PRINT_MAX prints, and never leaves the root; its material, geometry
//   and attributes never change (its program still follows the route and the lights' state, as every unlit material's
//   does: guideTrail/material). No path (count 0) only hides the mesh, and setEnabled(false) only hides the root. The
//   run's compile (SceneKit.compile: renderer.compileAsync, which walks hidden meshes too) and the build's warm draw
//   (gfx/mainWarm: it shows a hidden mesh and draws an instanced one of count 0 with one instance, but never one with no
//   room, per target kind and lights state) so build its programs and pipelines, as long as the root is in the run's
//   scene before that compile.
// - The trodden path (render/base/trodden): the prints shown tread the yard's grass, so they show along a worn path. Each
//   re-lay (write) hands the prints to treadPath; hiding the trail, a path of none and dispose clear it, once each, and
//   showing it again treads it again. Never per frame.

/** A point on the ground, in world metres. */
export interface GuidePoint {
  x: number;
  z: number;
}

/** How many prints a trail cut by the cap fades out over. */
const TAIL = 4;
/** Past the last print, how much of the path the player is looked for on: the fade behind, and a print. */
const FADE_REACH = FADE_BEHIND + PRINT_SPACING;

/** The Aware the trail's mesh hears: a scene's dark dims the prints like the rest of the scene; each sky sets them back. */
class TrailDim implements Aware {
  constructor(private readonly u: { value: number }) {}

  // ---- the update path (the scene hooks call these every frame: they make nothing)
  sky(): void {
    this.u.value = 1;
  }

  dim(k: number): void {
    this.u.value = k;
  }
  // ---- end of the update path
}

export class GuideTrail {
  /** Added to the run's scene by its owner; stays in the scene for the run (count 0 draws nothing). */
  readonly root = new THREE.Group();
  private readonly mesh: THREE.InstancedMesh;
  /** Each print's distance short of the path's end, foot and tail share (material.ts's aPrint). */
  private readonly data: THREE.InstancedBufferAttribute;
  private readonly u: TrailUniforms = { uTime: { value: 0 }, uPlayer: { value: 0 }, uDim: { value: 1 } };
  private readonly prints = printBuffer(PRINT_MAX);
  /** The last path's points, as x, z pairs (its first 2 n numbers): grown in setPath only. */
  private xz = new Float64Array(64);
  private n = 0;
  /** The last path's length, in metres: the player's distance short of its end is this less their place along it. */
  private total = 0;
  /** How far along the path the player is looked for (arcNearest): past the last print by the fade and a print. */
  private reach = 0;
  /** The glow's clock, wrapped to its period. */
  private time = 0;
  /** The player as the last update had them, for a path set after it. */
  private playerX = 0;
  private playerZ = 0;
  private heard = false;
  private disposed = false;

  constructor() {
    this.root.name = 'guideTrail';
    const geometry = printGeometry();
    this.data = new THREE.InstancedBufferAttribute(new Float32Array(PRINT_MAX * 3), 3);
    this.data.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aPrint', this.data);
    this.mesh = new THREE.InstancedMesh(geometry, trailMaterial(this.u), PRINT_MAX);
    this.mesh.name = 'guideTrailPrints';
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.visible = false; // no path: nothing to draw, and three skips it whole
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.matrixAutoUpdate = false; // never moves: the instances place the prints
    makeAware(this.mesh, new TrailDim(this.u.uDim));
    this.root.add(this.mesh);
  }

  /** The path to show, from the player to the target, along the ground; null hides the trail. The points are copied. */
  setPath(points: readonly GuidePoint[] | null): void {
    if (this.disposed) return;
    const n = points === null ? 0 : points.length;
    if (this.same(points, n)) return;
    if (this.xz.length < 2 * n) this.xz = new Float64Array(Math.max(2 * n, 2 * this.xz.length));
    let total = 0;
    for (let i = 0; i < n; i++) {
      const x = points![i].x, z = points![i].z;
      if (i > 0) {
        const dx = x - this.xz[2 * i - 2], dz = z - this.xz[2 * i - 1];
        total += Math.sqrt(dx * dx + dz * dz);
      }
      this.xz[2 * i] = x;
      this.xz[2 * i + 1] = z;
    }
    this.n = n;
    this.total = total;
    const count = n < 2 ? 0 : placePrints(points!, PRINT_SPACING, PRINT_MAX, PRINT_END_GAP, this.prints);
    this.write(count);
  }

  // ---- the update path
  /** Each frame: advances the glow by dt seconds; prints behind `player` fade out. */
  update(dt: number, player: GuidePoint): void {
    if (dt > 0) this.time = (this.time + dt) % GLOW_PERIOD;
    this.u.uTime.value = this.time;
    this.playerX = player.x;
    this.playerZ = player.z;
    this.heard = true;
    if (this.mesh.count > 0) this.u.uPlayer.value = this.total - arcNearest(this.xz, this.n, this.reach, player.x, player.z);
  }
  // ---- end of the update path

  /** The settings toggle: off hides the trail whatever the path, and its prints tread the grass no more until it is on. */
  setEnabled(on: boolean): void {
    if (on === this.root.visible) return;
    this.root.visible = on;
    if (!this.disposed) treadPath(this.prints, on ? this.mesh.count : 0);
  }

  /**
   * Frees the prints' geometry and material (there is no texture: the sole is drawn by the shader), and clears the
   * trodden mask, which is the session's. Once.
   */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.mesh.count = 0;
    this.mesh.visible = false;
    treadPath(this.prints, 0); // the next run's yard starts untrodden
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }

  /** Whether `points` (n of them; none for null) are the last path's, point for point. */
  private same(points: readonly GuidePoint[] | null, n: number): boolean {
    if (n !== this.n) return false;
    for (let i = 0; i < n; i++) if (points![i].x !== this.xz[2 * i] || points![i].z !== this.xz[2 * i + 1]) return false;
    return true;
  }

  /** Writes the first `count` prints into the instances and shows them; the player's place on the new path too (at its start, unheard). */
  private write(count: number): void {
    const m = this.mesh.instanceMatrix.array as Float32Array, d = this.data.array as Float32Array;
    // A trail cut by the cap fades out over its last few prints rather than stopping dead.
    const capped = count === PRINT_MAX;
    for (let i = 0; i < count; i++) {
      const p = this.prints[i], c = Math.cos(p.yaw), s = Math.sin(p.yaw), o = 16 * i;
      // A turn of yaw about y (local +z to (sin, 0, cos)), then the print's place: column-major, as three keeps it.
      m[o] = c; m[o + 1] = 0; m[o + 2] = -s; m[o + 3] = 0;
      m[o + 4] = 0; m[o + 5] = 1; m[o + 6] = 0; m[o + 7] = 0;
      m[o + 8] = s; m[o + 9] = 0; m[o + 10] = c; m[o + 11] = 0;
      m[o + 12] = p.x; m[o + 13] = PRINT_LIFT; m[o + 14] = p.z; m[o + 15] = 1;
      d[3 * i] = p.end;
      d[3 * i + 1] = p.side;
      d[3 * i + 2] = capped ? Math.min(1, (count - i) / TAIL) : 1;
    }
    this.mesh.count = count;
    this.mesh.visible = count > 0;
    if (count > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.data.needsUpdate = true;
    }
    this.mesh.computeBoundingSphere(); // the frustum cull's and the transparent sort's: over the prints shown
    if (this.root.visible) treadPath(this.prints, count); // hidden, the grass stays untrodden until shown (setEnabled)
    this.reach = count > 0 ? this.prints[count - 1].s + FADE_REACH : 0;
    this.u.uPlayer.value = count > 0 && this.heard ? this.total - arcNearest(this.xz, this.n, this.reach, this.playerX, this.playerZ) : this.total;
  }
}

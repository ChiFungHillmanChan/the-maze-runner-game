import * as THREE from 'three';
import { LOOK_DEVICE } from '../../src/dev/look';
import { awareIn } from '../../src/render/gfx/aware';
import { presetValues, type GraphicsValues } from '../../src/render/gfx/settings';
import type { Sky } from '../../src/render/sky';

// A test helper for the base's builders: what a frame would draw of a thing, and the two presets that bound it.

export const HIGH: Readonly<GraphicsValues> = presetValues('high', LOOK_DEVICE);
export const LOW: Readonly<GraphicsValues> = presetValues('low', LOOK_DEVICE);

/** Tells every aware thing under `root` the graphics values `v`. */
export function tell(root: THREE.Object3D, v: Readonly<GraphicsValues>): void {
  for (const a of awareIn(root)) a.graphics?.(v);
}

/** Tells every aware thing under `root` the sky `s`. */
export function tellSky(root: THREE.Object3D, s: Sky): void {
  for (const a of awareIn(root)) a.sky?.(s);
}

/** Triangles of `geo` from `start` for `count` vertices of its index (or position), cut by its draw range. */
function trianglesIn(geo: THREE.BufferGeometry, start: number, count: number): number {
  const total = geo.index ? geo.index.count : (geo.getAttribute('position')?.count ?? 0);
  const from = Math.max(start, geo.drawRange.start);
  const to = Math.min(start + count, total, geo.drawRange.start + geo.drawRange.count);
  return Math.max(0, Math.floor((to - from) / 3));
}

/**
 * How many instances three draws of `mesh`: an InstancedMesh's count; for a plain mesh on an InstancedBufferGeometry, its
 * instanceCount, but no more than its instanced attributes hold (as three's renderBufferDirect caps it); else 1.
 */
function instancesOf(mesh: THREE.Mesh): number {
  if ((mesh as THREE.InstancedMesh).isInstancedMesh) return (mesh as THREE.InstancedMesh).count;
  const geo = mesh.geometry as THREE.InstancedBufferGeometry;
  if (!geo.isInstancedBufferGeometry) return 1;
  let most = Infinity;
  for (const a of Object.values(geo.attributes)) {
    const per = (a as THREE.InstancedBufferAttribute).isInstancedBufferAttribute ? (a as THREE.InstancedBufferAttribute).meshPerAttribute : 0;
    if (per > 0) most = Math.min(most, per * a.count);
  }
  return Math.min(geo.instanceCount, most);
}

/**
 * What drawing the shown meshes under `root` costs: `draws` (a mesh is one, a material array one per group, a transparent
 * DoubleSide material two, an InstancedMesh of count 0 none, a mesh on instanced geometry of instanceCount 0 none),
 * `casting` of them that cast a shadow, and `triangles` (times the instances drawn, instancesOf, within the draw range).
 */
export function drawCost(root: THREE.Object3D): { draws: number; casting: number; triangles: number } {
  let draws = 0, casting = 0, triangles = 0;
  root.traverseVisible((o) => {
    if (!(o as THREE.Mesh).isMesh) return;
    const mesh = o as THREE.Mesh;
    const instances = instancesOf(mesh);
    if (instances <= 0) return;
    const geo = mesh.geometry;
    const parts: number[] = []; // each draw's triangles
    let materials = 0; // the shadow pass draws a material once, however many passes the colour pass takes
    // three draws a transparent DoubleSide material twice, BackSide then FrontSide, unless it is forced to one pass.
    const add = (m: THREE.Material, tris: number): void => {
      materials++;
      const passes = m.transparent && m.side === THREE.DoubleSide && !m.forceSinglePass ? 2 : 1;
      for (let i = 0; i < passes; i++) parts.push(tris);
    };
    if (Array.isArray(mesh.material)) {
      for (const g of geo.groups) {
        const m = mesh.material[g.materialIndex ?? 0];
        if (m) add(m, trianglesIn(geo, g.start, g.count));
      }
    } else {
      add(mesh.material, trianglesIn(geo, 0, Infinity));
    }
    draws += parts.length;
    if (mesh.castShadow) casting += materials;
    for (const t of parts) triangles += t * instances;
  });
  return { draws, casting, triangles };
}

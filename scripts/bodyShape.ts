import { PROPORTIONS, type BodyTemplate } from '../src/render/characters';
import { drape } from './garments';
import { groom } from './groom';
import { roundSkull } from './skull';

function ramp(a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * Shape the kit in its common T-pose, before encoding. The same continuous warp across adjacent parts keeps
 * cuffs, collars and belts sewn to the body. Feet, seat, hand grips and the face anchor stay where they were.
 * All dimensions here are in the source meshes' units. Nothing is recalculated when a character is spawned.
 */
export function fitBody(t: BodyTemplate): void {
  const mesh = t.mesh, g = mesh.geometry, p = g.getAttribute('position');
  const joints = g.getAttribute('skinIndex'), weights = g.getAttribute('skinWeight');
  const head = mesh.skeleton.bones.findIndex(b => b.name === 'Head');
  const rigid: number[] = [];
  const skin = t.parts.indexOf('Skin'), part = g.getAttribute('part');
  if (head < 0 || skin < 0) throw new Error('fitBody needs the kit head and skin');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), side = Math.abs(x);
    let skull = false;
    for (let j = 0; j < 4; j++) {
      if (joints.getComponent(i, j) === head && weights.getComponent(i, j) > 0.5) skull = true;
    }
    if (skull) {
      rigid.push(i);
      if (part.getX(i) === skin) {
        // Taper towards the chin and slope the underside up to the throat.
        // Leave the depth under the lips and the crown inside the hair intact.
        const jaw = (1 - ramp(2.11, 2.49, y)) * ramp(0.16, 0.39, side);
        const chin = (1 - ramp(2.12, 2.31, y)) * ramp(0.22, 0.42, z);
        const throat = (1 - ramp(2.09, 2.285, y)) * (1 - ramp(0.08, 0.42, z));
        p.setXYZ(i, x * (1 - 0.21 * jaw - 0.075 * chin), y + 0.046 * throat + 0.019 * chin, z);
      }
      continue;
    }
    if (y < 0.77 || side > 1.30) continue;
    const neck = ramp(1.86, 2.12, y) * (1 - ramp(0.16, 0.36, side));
    const waist = ramp(0.77, 1.10, y) * (1 - ramp(1.21, 1.78, y)) * (1 - ramp(0.38, 0.54, side));
    const sleeve = ramp(0.35, 0.69, side) * (1 - ramp(1.02, 1.30, side));
    // Raise the waist on the longer torso. Ease the collar into a narrower neck and taper the arms from the elbow.
    p.setXYZ(i, x * (1 - 0.35 * neck - 0.085 * waist),
      y + 0.135 * waist - 0.13 * sleeve * (y - 1.88),
      z * (1 - 0.21 * neck - 0.09 * waist - 0.12 * sleeve));
  }
  drape(t);
  groom(t);
  g.computeVertexNormals();
  roundSkull(t, rigid);
  // Three's skinned normals take the bone scale, while the instanced face uses its inverse transpose.
  // Precompensate the rigid head vertices so the cheek, brow and jaw catch the same light at the seam.
  const n = g.getAttribute('normal');
  for (const i of rigid) {
    const x = n.getX(i) / PROPORTIONS.head ** 2, y = n.getY(i) / PROPORTIONS.crown ** 2;
    const z = n.getZ(i) / PROPORTIONS.depth ** 2, len = Math.hypot(x, y, z);
    if (len > 0) n.setXYZ(i, x / len, y / len, z / len);
  }
}

import * as THREE from 'three';

type V3 = readonly [number, number, number];

/**
 * A tapered tube through `pts`, `sides` round, from radius `r0` at its first point to `r1` at its last: two triangles a
 * side a segment, no caps (its ends go into the ground or another part). Its normals point out from its line, so three
 * sides read as a round root, and every triangle is wound to face the way they point.
 */
export function tube(pts: readonly V3[], r0: number, r1: number, sides = 3): THREE.BufferGeometry {
  const n = pts.length;
  const p = pts.map((q) => new THREE.Vector3(q[0], q[1], q[2]));
  const pos: number[] = [], nrm: number[] = [], idx: number[] = [];
  const t = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3(), d = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    t.subVectors(p[Math.min(n - 1, i + 1)], p[Math.max(0, i - 1)]).normalize();
    // The ring's own axes: the first from the world axis the tube runs least along, each next carried on from the last.
    if (i === 0) {
      const ax = Math.abs(t.x), ay = Math.abs(t.y), az = Math.abs(t.z);
      u.set(ax <= ay && ax <= az ? 1 : 0, ay < ax && ay <= az ? 1 : 0, az < ax && az < ay ? 1 : 0);
    }
    u.addScaledVector(t, -u.dot(t)).normalize();
    v.crossVectors(t, u);
    const r = r0 + ((r1 - r0) * i) / (n - 1);
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      d.copy(u).multiplyScalar(Math.cos(a)).addScaledVector(v, Math.sin(a));
      pos.push(p[i].x + d.x * r, p[i].y + d.y * r, p[i].z + d.z * r);
      nrm.push(d.x, d.y, d.z);
    }
  }
  for (let i = 0; i + 1 < n; i++) {
    for (let k = 0; k < sides; k++) {
      const a = i * sides + k, b = i * sides + ((k + 1) % sides);
      idx.push(a, b, a + sides, b, b + sides, a + sides);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setIndex(idx);
  return g;
}

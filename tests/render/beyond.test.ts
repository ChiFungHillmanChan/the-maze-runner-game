import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { SIDE_UNIT, WALL_FACE, cellCenter } from '../../src/core/grid';
import { createWorld } from '../../src/core/world';
import { createBeyond } from '../../src/render/beyond';

const W = createWorld(7);

/** How far `p` lies from the exit cell's centre, out through the exit's side. */
const outward = (p: THREE.Vector3): number => {
  const c = cellCenter(W.exit.cell);
  const [nx, nz] = SIDE_UNIT[W.exit.side];
  return (p.x - c.x) * nx + (p.z - c.z) * nz;
};

function vertices(o: THREE.Object3D): THREE.Vector3[] {
  o.updateMatrixWorld(true);
  const out: THREE.Vector3[] = [];
  o.traverse((m) => {
    if (!(m instanceof THREE.Mesh)) return;
    const pos = m.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) out.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld));
  });
  return out;
}

describe('the world beyond the exit', () => {
  test('it is hidden until the ending', () => {
    const b = createBeyond(W.exit);
    expect(b.group.visible).toBe(false);
  });

  test('the slope lies outside the maze, beyond the exit side', () => {
    const { group } = createBeyond(W.exit);
    const verts = vertices(group);
    expect(verts.length).toBeGreaterThan(0);
    // Nothing of it stands inside the outer wall: the outer face is the grid's edge plus the wall's thickness.
    for (const v of verts) expect(outward(v)).toBeGreaterThanOrEqual(CONFIG.CELL / 2 - 1e-6);
    const reach = Math.max(...verts.map(outward));
    expect(reach).toBeGreaterThan(WALL_FACE + 40); // it runs a good way out
  });

  test('it holds grass and open sky, in few draws, and the slope falls away from the door', () => {
    const { group } = createBeyond(W.exit);
    group.visible = true;
    const meshes: THREE.Mesh[] = [];
    group.traverse((m) => { if (m instanceof THREE.Mesh) meshes.push(m); });
    expect(meshes.length).toBeGreaterThanOrEqual(2);
    expect(meshes.length).toBeLessThanOrEqual(4);
    const slope = group.getObjectByName('slope') as THREE.Mesh;
    const sky = group.getObjectByName('dawnSky') as THREE.Mesh;
    expect(slope).toBeDefined();
    expect(sky).toBeDefined();
    group.updateMatrixWorld(true); // the slope's own world matrix is only as good as its parent's
    const s = vertices(slope);
    const near = s.filter((v) => outward(v) < CONFIG.CELL / 2 + 1);
    const far = s.filter((v) => outward(v) > CONFIG.CELL / 2 + 60);
    expect(Math.max(...near.map((v) => Math.abs(v.y)))).toBeLessThan(0.3); // flush with the floor at the door
    expect(Math.max(...far.map((v) => v.y))).toBeLessThan(-2);
    // The sky is not fogged and does not write depth: it is only a backdrop.
    const mat = sky.material as THREE.MeshBasicMaterial;
    expect(mat.fog).toBe(false);
    expect(mat.depthWrite).toBe(false);
  });

  test('the slope faces up, so it is drawn to an eye above it, as every eye in the ending is (Task 18)', () => {
    const slope = createBeyond(W.exit).group.getObjectByName('slope') as THREE.Mesh;
    expect((slope.material as THREE.Material).side).toBe(THREE.FrontSide);
    const pos = slope.geometry.getAttribute('position'), index = slope.geometry.getIndex()!;
    const v = (k: number) => new THREE.Vector3().fromBufferAttribute(pos, index.getX(k));
    for (let t = 0; t < index.count; t += 3) {
      // A front face winds counter-clockwise seen from its front: its normal by the right hand points up.
      const a = v(t), n = new THREE.Vector3().crossVectors(v(t + 1).sub(a), v(t + 2).sub(a));
      expect(n.y, `face ${t / 3}`).toBeGreaterThan(0);
    }
    const normals = slope.geometry.getAttribute('normal');
    for (let i = 0; i < normals.count; i++) expect(normals.getY(i)).toBeGreaterThan(0);
  });

  test('dispose frees what it built', () => {
    const b = createBeyond(W.exit);
    let disposed = 0;
    b.group.traverse((m) => {
      if (m instanceof THREE.Mesh) m.geometry.addEventListener('dispose', () => disposed++);
    });
    b.dispose();
    expect(disposed).toBeGreaterThanOrEqual(2);
  });
});

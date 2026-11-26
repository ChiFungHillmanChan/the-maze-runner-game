import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { BASE_PROPS, footprint } from '../../src/core/baseLayout';
import type { Bed, BedStage } from '../../src/people/state';
import { BED_STAGES, BedsView } from '../../src/render/crops';

const FIELDS = BASE_PROPS.filter((p) => p.kind === 'field');
const bed = (stage: BedStage): Bed => ({ stage, growth: 0, wateredOn: 0 });

/** The world-space vertices of `o`'s geometry. */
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

const meshes = (v: BedsView): THREE.Mesh[] => {
  const out: THREE.Mesh[] = [];
  v.traverse((o) => { if (o instanceof THREE.Mesh) out.push(o); });
  return out;
};

describe('the beds, drawn by stage (render/crops)', () => {
  test("one stage shows per field; field3's poles always stand; nothing passes 1 m", () => {
    const v = new BedsView();
    expect(BED_STAGES).toEqual(['bare', 'tilled', 'sown', 'ripe']);
    // One mesh a stage for each field, and the bean poles: the beds' look is a visibility toggle, never a rebuild.
    expect(meshes(v)).toHaveLength(FIELDS.length * BED_STAGES.length + 1);
    const poles = v.getObjectByName('field3.poles')!;
    expect(poles).toBeInstanceOf(THREE.Mesh);
    const mixes: BedStage[][] = [['bare', 'bare', 'bare', 'bare'], ['ripe', 'sown', 'tilled', 'bare'], ['sown', 'ripe', 'bare', 'tilled'], ['ripe', 'ripe', 'ripe', 'ripe']];
    for (const mix of mixes) {
      v.update(mix.map(bed));
      FIELDS.forEach((f, i) => {
        const shown = BED_STAGES.filter((s) => v.getObjectByName(`${f.id}.${s}`)!.visible);
        expect(shown, `${f.id} at ${mix.join(',')}`).toEqual([mix[i]]);
      });
      expect(poles.visible).toBe(true);
    }
    // The poles are field3's, and they stand on it.
    const b = footprint(FIELDS.find((f) => f.id === 'field3')!);
    for (const p of vertices(poles)) expect(p.x >= b.minX && p.x <= b.maxX && p.z >= b.minZ && p.z <= b.maxZ).toBe(true);
    for (const m of meshes(v)) {
      m.geometry.computeBoundingBox();
      expect(m.geometry.boundingBox!.max.y, m.name).toBeLessThanOrEqual(1);
    }
    // The sprouts come up to 0.6 m; the ripe crop stands taller than that, somewhere.
    for (const f of FIELDS) {
      const top = (s: BedStage) => Math.max(...vertices(v.getObjectByName(`${f.id}.${s}`)!).map((p) => p.y));
      expect(top('sown'), f.id).toBeCloseTo(0.6, 2);
      expect(top('tilled'), f.id).toBeLessThan(0.25);
      expect(top('bare'), f.id).toBeLessThan(0.25);
    }
    v.dispose();
  });

  test('the fields are walkable: every stage stays below 1 m inside the plot, and the ripe stage is rows of crops', () => {
    const v = new BedsView();
    for (const f of FIELDS) {
      const b = footprint(f);
      for (const s of BED_STAGES) {
        const vs = vertices(v.getObjectByName(`${f.id}.${s}`)!);
        expect(vs.length, `${f.id}.${s}`).toBeGreaterThan(0);
        if (s === 'ripe') expect(vs.length, f.id).toBeGreaterThan(1000); // rows of crops, not a bare plot
        for (const p of vs) {
          expect(p.y).toBeLessThanOrEqual(1);
          expect(p.x >= b.minX - 0.01 && p.x <= b.maxX + 0.01 && p.z >= b.minZ - 0.01 && p.z <= b.maxZ + 0.01, `${f.id}.${s}`).toBe(true);
        }
      }
    }
    v.dispose();
  });
});

import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { BASE_PROPS, footprint } from '../../src/core/baseLayout';
import type { Bed, BedStage } from '../../src/people/state';
import { BED_STAGES, BedsView } from '../../src/render/crops';
import { sessionSurfaces } from '../../src/render/gfx/surfaces';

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

  // Task 14: the beds in look C's materials. Counted before the edit: 17 meshes, the sown and ripe stages and the poles
  // casting a shadow, the bare and tilled ones not, every one taking shadows; one material was shared by all of them.
  test('the same 17 meshes are drawn, and the same of them cast shadows', () => {
    const v = new BedsView();
    const all = meshes(v);
    expect(all).toHaveLength(17);
    for (const m of all) {
      const stage = m.name.split('.')[1];
      expect(m.castShadow, m.name).toBe(stage === 'sown' || stage === 'ripe' || stage === 'poles');
      expect(m.receiveShadow, m.name).toBe(true);
    }
    v.dispose();
  });

  test("the soil's meshes wear the soil set, with UVs in metres; the crops and poles are smooth standard materials", () => {
    const soil = sessionSurfaces().set('soil');
    const v = new BedsView();
    for (const f of FIELDS) {
      for (const s of ['bare', 'tilled'] as const) {
        const m = v.getObjectByName(`${f.id}.${s}`) as THREE.Mesh;
        const mat = m.material as THREE.MeshStandardMaterial;
        expect(mat, m.name).toBeInstanceOf(THREE.MeshStandardMaterial);
        expect(mat.map, m.name).toBe(soil.map);
        expect(mat.normalMap, m.name).toBe(soil.normalMap);
        expect(mat.flatShading, m.name).toBe(false);
        expect(m.geometry.getAttribute('uv'), m.name).toBeDefined();
      }
      // UVs in metres: along any top face of a ridge, the distance in uv is the distance on the ground.
      const m = v.getObjectByName(`${f.id}.tilled`) as THREE.Mesh;
      m.updateMatrixWorld(true);
      const pos = m.geometry.getAttribute('position'), uv = m.geometry.getAttribute('uv'), nrm = m.geometry.getAttribute('normal');
      let tops = 0;
      for (let i = 0; i + 2 < pos.count; i += 3) {
        if (nrm.getY(i) < 0.99) continue;
        tops++;
        for (const [a, b] of [[i, i + 1], [i + 1, i + 2], [i, i + 2]]) {
          const ground = Math.hypot(pos.getX(a) - pos.getX(b), pos.getZ(a) - pos.getZ(b));
          const inUv = Math.hypot(uv.getX(a) - uv.getX(b), uv.getY(a) - uv.getY(b));
          expect(inUv, `${f.id} tilled, triangle ${i / 3}`).toBeCloseTo(ground, 3);
        }
      }
      expect(tops, f.id).toBeGreaterThan(0);
    }
    for (const name of ['sown', 'ripe', 'poles']) {
      for (const f of FIELDS) {
        const o = v.getObjectByName(`${f.id}.${name}`);
        if (!o) continue;
        const mat = (o as THREE.Mesh).material as THREE.MeshStandardMaterial;
        expect(mat, o.name).toBeInstanceOf(THREE.MeshStandardMaterial);
        expect(mat.flatShading, o.name).toBe(false);
        expect(mat.vertexColors, o.name).toBe(true);
        expect(mat.map, o.name).toBeNull();
      }
    }
    v.dispose();
  });

  test('the rounded shapes (clods, cabbages, squash) take smooth normals: one normal where their corners meet', () => {
    const v = new BedsView();
    const check = (m: THREE.Mesh, from: number, count: number, label: string) => {
      const pos = m.geometry.getAttribute('position'), nrm = m.geometry.getAttribute('normal');
      const seen = new Map<string, THREE.Vector3>();
      for (let i = from; i < from + count; i++) {
        const key = [pos.getX(i), pos.getY(i), pos.getZ(i)].map((x) => x.toFixed(4)).join(',');
        const n = new THREE.Vector3().fromBufferAttribute(nrm, i);
        const was = seen.get(key);
        if (was) expect(was.distanceTo(n), `${label} vertex ${i}`).toBeLessThan(1e-3);
        else seen.set(key, n);
      }
      return seen.size;
    };
    // An icosahedron has 12 corners and 20 faces: 60 vertices as drawn. Smooth, the 60 share 12 normals. The bare field's
    // first part is a clod; the cabbages' ripe field starts with its ridges (a box of 36 vertices a row), then its cabbages.
    expect(check(v.getObjectByName('field1.bare') as THREE.Mesh, 0, 60, 'the first clod')).toBe(12);
    const cabbages = FIELDS[1], rows = Math.floor(cabbages.d - 0.5);
    expect(check(v.getObjectByName('field2.ripe') as THREE.Mesh, rows * 36, 60, 'the first cabbage')).toBe(12);
    v.dispose();
  });
});

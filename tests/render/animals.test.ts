import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { BASE_PROPS, footprint } from '../../src/core/baseLayout';
import { GOAT_COUNT, Goats, goatSpot } from '../../src/render/animals';

// The goats in the pen (Task 11): a pure path each, drawn as one instanced mesh.

const PEN = footprint(BASE_PROPS.find((p) => p.kind === 'pen')!);

describe('goats', () => {
  test('goats stay in the pen', () => {
    expect(GOAT_COUNT).toBe(5);
    const inner = { minX: PEN.minX + 0.5, maxX: PEN.maxX - 0.5, minZ: PEN.minZ + 0.5, maxZ: PEN.maxZ - 0.5 };
    const bad: string[] = [];
    for (let k = 0; k < 500; k++) {
      const seconds = k * 7.31;
      for (let i = 0; i < GOAT_COUNT; i++) {
        const g = goatSpot(i, seconds, PEN);
        expect(Number.isFinite(g.x) && Number.isFinite(g.z) && Number.isFinite(g.yaw)).toBe(true);
        if (!(g.x >= inner.minX && g.x <= inner.maxX && g.z >= inner.minZ && g.z <= inner.maxZ)) bad.push(`goat ${i} at ${seconds}: ${g.x}, ${g.z}`);
      }
    }
    expect(bad.slice(0, 10), `${bad.length} outside`).toEqual([]);
  });

  test('they amble: each moves on, no faster than a walk, facing the way it goes, and no two stand together', () => {
    const DT = 0.1;
    for (let i = 0; i < GOAT_COUNT; i++) {
      let moved = 0;
      for (let t = 0; t < 120; t += DT) {
        const a = goatSpot(i, t, PEN), b = goatSpot(i, t + DT, PEN);
        const d = Math.hypot(b.x - a.x, b.z - a.z);
        expect(d / DT, `goat ${i} at ${t}`).toBeLessThan(1.2);
        moved += d;
        if (d > 1e-3) {
          // Facing along the way: the player's yaw, forward (sin yaw, -cos yaw).
          const along = ((b.x - a.x) * Math.sin(a.yaw) - (b.z - a.z) * Math.cos(a.yaw)) / d;
          expect(along, `goat ${i} at ${t}`).toBeGreaterThan(0.9);
        }
      }
      expect(moved, `goat ${i}`).toBeGreaterThan(10);
    }
    for (let t = 0; t < 600; t += 1.7) {
      for (let i = 0; i < GOAT_COUNT; i++) for (let j = i + 1; j < GOAT_COUNT; j++) {
        const a = goatSpot(i, t, PEN), b = goatSpot(j, t, PEN);
        expect(Math.hypot(a.x - b.x, a.z - b.z), `goats ${i} and ${j} at ${t}`).toBeGreaterThan(0.6);
      }
    }
  });

  test('one instanced draw of five, each placed where goatSpot says', () => {
    const goats = new Goats(PEN);
    expect(goats).toBeInstanceOf(THREE.InstancedMesh);
    expect(goats.count).toBe(GOAT_COUNT);
    goats.update(42);
    const m = new THREE.Matrix4(), at = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
    for (let i = 0; i < GOAT_COUNT; i++) {
      goats.getMatrixAt(i, m);
      m.decompose(at, q, sc);
      const g = goatSpot(i, 42, PEN);
      expect(at.x).toBeCloseTo(g.x, 5);
      expect(at.z).toBeCloseTo(g.z, 5);
      expect(at.y).toBeGreaterThanOrEqual(0);
    }
    goats.dispose();
  });
});

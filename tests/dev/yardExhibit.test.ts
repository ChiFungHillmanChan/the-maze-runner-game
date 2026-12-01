import * as THREE from 'three';
import { expect, test } from 'vitest';
import yardthings from '../../src/dev/exhibits/yardthings';
import { BASE_PROPS, footprint } from '../../src/core/baseLayout';
import { sessionSurfaces } from '../../src/render/gfx/surfaces';
import { YARD_KINDS } from '../../src/render/base/yard';
import { LOOK_DEVICE } from '../../src/dev/look';
import { presetValues } from '../../src/render/gfx/settings';

// The look page's yard exhibits, built in Node (no bank: the sets are their stand-ins), worn as the game will wear them.

const modules = import.meta.glob<{ default: typeof yardthings }>('../../src/dev/exhibits/yardthings*.ts', { eager: true });

test('the main exhibit looks at the campfire from [8, 1.7, 8], and builds four meshes, wood, stone, plaster and the lamp\'s glass, on the session\'s sets', () => {
  expect(yardthings.eye).toEqual([8, 1.7, 8]);
  const fire = BASE_PROPS.find((p) => p.kind === 'campfire')!;
  expect(Math.hypot(yardthings.target[0] - fire.x, yardthings.target[2] - fire.z)).toBeLessThan(1);
  const root = yardthings.build({ values: presetValues('high', LOOK_DEVICE) });
  const meshes = root.children as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[];
  expect(meshes.map((m) => m.name).sort()).toEqual(['base:glass', 'base:plaster', 'base:stone', 'base:wood']);
  const s = sessionSurfaces(), by = Object.fromEntries(meshes.map((m) => [m.name, m]));
  expect(by['base:wood'].material.map).toBe(s.set('timber').map);
  expect(by['base:stone'].material.map).toBe(s.set('masonry').map);
  expect(by['base:plaster'].material.map).toBe(s.set('plaster').map);
});

test('every yard prop is drawn where the base puts it: the built boxes cover each footprint\'s middle', () => {
  const root = yardthings.build({ values: presetValues('high', LOOK_DEVICE) });
  const verts = root.children.flatMap((m) => {
    const p = (m as THREE.Mesh).geometry.getAttribute('position');
    return Array.from({ length: p.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(p, i));
  });
  for (const p of BASE_PROPS.filter((q) => (YARD_KINDS as readonly string[]).includes(q.kind))) {
    const b = footprint(p), inside = verts.filter((v) => v.x >= b.minX && v.x <= b.maxX && v.z >= b.minZ && v.z <= b.maxZ);
    expect(inside.length, p.id).toBeGreaterThan(0);
  }
});

test('each yardthings file is an exhibit named for it, its eye within 12 m of its target, and the eye above the ground', () => {
  expect(Object.keys(modules).length).toBeGreaterThanOrEqual(7);
  for (const [f, m] of Object.entries(modules)) {
    const e = m.default;
    expect(e.name, f).toBe(/([^/]+)\.ts$/.exec(f)![1]);
    expect(Math.hypot(e.eye[0] - e.target[0], e.eye[2] - e.target[2]), f).toBeLessThan(12);
    expect(e.eye[1], f).toBeGreaterThan(1);
  }
});

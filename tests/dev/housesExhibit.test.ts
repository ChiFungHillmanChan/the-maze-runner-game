import * as THREE from 'three';
import { expect, test } from 'vitest';
import houses, { buildHouses, propOf } from '../../src/dev/exhibits/houses';
import chart from '../../src/dev/exhibits/houses-chart';
import cottage from '../../src/dev/exhibits/houses-cottage';
import healer from '../../src/dev/exhibits/houses-healer';
import huts from '../../src/dev/exhibits/houses-huts';
import tower from '../../src/dev/exhibits/houses-tower';
import workshop from '../../src/dev/exhibits/houses-workshop';
import { LOOK_DEVICE } from '../../src/dev/look';
import { SLOTS } from '../../src/render/base/solid';
import { awareIn } from '../../src/render/gfx/aware';
import { presetValues } from '../../src/render/gfx/settings';
import { sessionSurfaces } from '../../src/render/gfx/surfaces';
import { VIEW_FOV } from '../../src/render/scene';
import { skyAt } from '../../src/render/sky';

// The look page's houses exhibits, built in Node (no bank: the sets are their stand-ins), worn as the game will wear them.

const ctx = { values: presetValues('high', LOOK_DEVICE) };
const VIEWS = [houses, cottage, healer, workshop, huts, chart, tower];

test('one mesh a slot, on the session\'s sets, every vertex-coloured one with its colours', () => {
  const root = houses.build(ctx), meshes: THREE.Mesh[] = [];
  root.traverse((o) => { if (o instanceof THREE.Mesh) meshes.push(o); });
  expect(meshes.map((m) => m.name).sort()).toEqual(SLOTS.map((s) => `base:${s}`).sort());
  const wood = meshes.find((m) => m.name === 'base:wood')!.material as THREE.MeshStandardMaterial;
  expect(wood.map).toBe(sessionSurfaces().set('timber').map);
  for (const m of meshes) if ((m.material as THREE.MeshStandardMaterial).vertexColors) expect(m.geometry.getAttribute('color'), m.name).toBeTruthy();
});

test('the glass hears the sky: dark in the afternoon, lit at night', () => {
  const root = buildHouses(), [aware] = awareIn(root), glass = root.getObjectByName('base:glass') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  aware.sky!(skyAt({ day: 1, phase: 'day', t: 420 }));
  expect(glass.material.emissiveIntensity).toBe(0);
  aware.sky!(skyAt({ day: 1, phase: 'night', t: 75 }));
  expect(glass.material.emissiveIntensity).toBeGreaterThan(11);
});

test('the views: named for their files, the first from the campfire side at the cookhouse, each looking at what it names', () => {
  expect(VIEWS.map((v) => v.name)).toEqual(['houses', 'houses-cottage', 'houses-healer', 'houses-workshop', 'houses-huts', 'houses-chart', 'houses-tower']);
  const cook = propOf('cookhouse');
  expect(houses.eye).toEqual([8, 1.7, 8]);
  expect([houses.target[0], houses.target[2]]).toEqual([cook.x, cook.z]);
  // What each view is of stands within its view's height, with a margin, looking from its eye along its target.
  const of = {
    houses: 'cookhouse', 'houses-cottage': 'cookhouse', 'houses-healer': 'healer', 'houses-workshop': 'workshop', 'houses-huts': 'shelter', 'houses-chart': 'chartHouse', 'houses-tower': 'bellTower',
  } as const;
  for (const v of VIEWS) {
    const p = propOf(of[v.name as keyof typeof of]), eye = new THREE.Vector3(...v.eye), look = new THREE.Vector3(...v.target).sub(eye).normalize();
    const at = new THREE.Vector3(p.x, 1.5, p.z).sub(eye);
    expect(THREE.MathUtils.radToDeg(look.angleTo(at.normalize())), v.name).toBeLessThan(VIEW_FOV / 2 - 5);
    expect(v.eye[1], v.name).toBeGreaterThan(1.5);
  }
});

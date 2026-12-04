import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { BASE_PROPS, footprint } from '../../src/core/baseLayout';
import { BASKETS, BASKET_SPOTS, BOWLS, BOWL_SPOTS, FoodView, TABLE } from '../../src/render/food';
import type { Props } from '../../src/render/propsFile';
import type { PropsAtlas } from '../../src/render/propsLoad';

// Food you can see (base detail part 5): a basket at the store a crop in the stores, a bowl on the serving table a meal,
// each one instanced draw whose count changes only when the stores' do; placeholders until the props file's models.

const COOK = footprint(BASE_PROPS.find((p) => p.id === 'cookhouse')!);

function fakeProps(ids: readonly string[]): { props: Props; atlas: PropsAtlas } {
  const geometry = new Map<string, THREE.BufferGeometry>(ids.map((id) => [id, new THREE.BoxGeometry(0.3, 0.2, 0.3).translate(5, 1, 5)]));
  return {
    props: { entries: [], geometry, images: [] } as unknown as Props,
    atlas: { material: new THREE.MeshStandardMaterial({ map: new THREE.Texture() }) } as unknown as PropsAtlas,
  };
}

test('a basket a crop up to 8, a bowl a meal up to 6: one instanced draw each, none when empty', () => {
  const v = new FoodView();
  const meshes: THREE.Mesh[] = [];
  v.traverse((o) => { if (o instanceof THREE.Mesh) meshes.push(o); });
  expect(meshes.map((m) => m.name)).toEqual(['storeBaskets', 'serveBowls', 'serveTable']);
  for (const m of meshes) expect(m).toBeInstanceOf(THREE.InstancedMesh);
  expect(BASKETS).toBe(8);
  expect(BOWLS).toBe(6);
  expect(v.baskets.visible || v.bowls.visible).toBe(false);
  for (const [crops, meals] of [[0, 0], [3, 1], [8, 6], [20, 40], [-1, 2]] as const) {
    v.update({ crops, meals });
    const b = Math.min(8, Math.max(0, crops)), m = Math.min(6, Math.max(0, meals));
    expect(v.baskets.count, `${crops} crops`).toBe(b);
    expect(v.baskets.visible).toBe(b > 0);
    expect(v.bowls.count, `${meals} meals`).toBe(m);
    expect(v.bowls.visible).toBe(m > 0);
  }
  // The table is always there, and it alone casts.
  expect(v.table.count).toBe(1);
  expect(v.table.visible && v.table.castShadow).toBe(true);
  expect(v.baskets.castShadow || v.bowls.castShadow).toBe(false);
  v.dispose();
});

test('updated only when the counts change: the same stores touch nothing', () => {
  const v = new FoodView();
  v.update({ crops: 4, meals: 2 });
  const version = v.baskets.instanceMatrix.version;
  let sets = 0;
  const count = Object.getOwnPropertyDescriptor(v.baskets, 'count')!;
  Object.defineProperty(v.baskets, 'count', {
    get: () => count.value as number,
    set: (n: number) => { sets++; count.value = n; },
    configurable: true,
  });
  for (let k = 0; k < 10; k++) v.update({ crops: 4, meals: 2 });
  expect(sets).toBe(0);
  v.update({ crops: 5, meals: 2 });
  expect(sets).toBe(1);
  expect(v.baskets.instanceMatrix.version).toBe(version); // the spots are set once, at the build
  v.dispose();
});

test('the baskets stand at the store, against the cookhouse, and the bowls on the table at its front', () => {
  expect(BASKET_SPOTS).toHaveLength(BASKETS);
  expect(BOWL_SPOTS).toHaveLength(BOWLS);
  for (const s of BASKET_SPOTS) {
    expect(s.x > COOK.maxX || s.x < COOK.minX).toBe(true); // outside its walls, at an end
    expect(Math.min(Math.abs(s.x - COOK.maxX), Math.abs(s.x - COOK.minX))).toBeLessThan(0.6);
    expect(s.z).toBeGreaterThan(COOK.minZ);
    expect(s.z).toBeLessThan(COOK.maxZ);
  }
  const v = new FoodView(), m = new THREE.Matrix4(), at = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
  v.bowls.count = BOWLS;
  for (let i = 0; i < BOWLS; i++) {
    v.bowls.getMatrixAt(i, m);
    m.decompose(at, q, sc);
    expect(at.y).toBeCloseTo(TABLE.top, 6);
    expect(at.z < COOK.minZ || at.z > COOK.maxZ).toBe(true); // out in front, not in the house
  }
  v.dispose();
});

test('the placeholders are marked, and swap to the props file models on the atlas material when present', () => {
  const src = readFileSync(new URL('../../src/render/food.ts', import.meta.url), 'utf8');
  for (const name of ['basketVeg', 'bowl', 'servingTable']) {
    const at = src.indexOf(`export function ${name}(`);
    expect(src.slice(Math.max(0, at - 400), at), name).toContain('PLACEHOLDER (code-built) until the Tripo model is baked');
  }
  const v = new FoodView();
  v.update({ crops: 3, meals: 2 });
  const placeholder = v.bowls.geometry;
  const some = fakeProps(['basketVeg']);
  v.useProps(some.props, some.atlas);
  expect(v.modelledAs('basketVeg')).toBe(true);
  expect(v.modelledAs('bowl')).toBe(false);
  expect(v.baskets.material).toBe(some.atlas.material);
  expect(v.bowls.geometry).toBe(placeholder);
  expect(v.baskets.count).toBe(3); // the counts stay
  v.baskets.geometry.computeBoundingBox();
  expect(v.baskets.geometry.boundingBox!.min.y).toBeCloseTo(0, 6); // stood on its foot
  const all = fakeProps(['basketVeg', 'bowl', 'tableSmall']);
  v.useProps(all.props, all.atlas);
  expect(v.modelledAs('bowl') && v.modelledAs('tableSmall')).toBe(true);
  expect(v.bowls.material).toBe(all.atlas.material);
  expect(v.baskets.material).toBe(some.atlas.material); // swapped once
  expect(v.bowls.count).toBe(2);
  v.dispose();
});

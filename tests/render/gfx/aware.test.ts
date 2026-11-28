import * as THREE from 'three';
import { expect, test } from 'vitest';
import { awareIn, makeAware } from '../../../src/render/gfx/aware';
import { WIND, setWindTime } from '../../../src/render/gfx/wind';

test('awareIn finds every aware thing under a root, the root included, each once', () => {
  const root = makeAware(new THREE.Group(), { sky: () => {} }), kid = makeAware(new THREE.Mesh(), { graphics: () => {} });
  root.add(new THREE.Group().add(kid));
  expect(awareIn(root)).toHaveLength(2);
  expect(awareIn(new THREE.Group())).toEqual([]);
});

test('an aware thing may hear where the eye is', () => {
  const seen: number[] = [], o = makeAware(new THREE.Group(), { eye: (x, z) => void seen.push(x, z) });
  awareIn(o)[0].eye!(3, -4);
  expect(seen).toEqual([3, -4]);
});

test('the wind keeps one uniform object for the session', () => {
  const u = WIND.uTime;
  setWindTime(3.5);
  expect(WIND.uTime).toBe(u);
  expect(u.value).toBe(3.5);
});

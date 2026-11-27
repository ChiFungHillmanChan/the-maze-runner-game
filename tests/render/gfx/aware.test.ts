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

test('the wind keeps one uniform object for the session', () => {
  const u = WIND.uTime;
  setWindTime(3.5);
  expect(WIND.uTime).toBe(u);
  expect(u.value).toBe(3.5);
});

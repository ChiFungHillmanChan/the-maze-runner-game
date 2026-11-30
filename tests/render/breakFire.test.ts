import * as THREE from 'three';
import { expect, test } from 'vitest';
import { BreakFire } from '../../src/render/breakFire';
import { awareIn } from '../../src/render/gfx/aware';

/** Each child mesh's uLit. */
const lit = (f: BreakFire): number[] =>
  f.root.children.map((o) => ((o as THREE.Mesh).material as THREE.ShaderMaterial).uniforms.uLit.value as number);

test('a new BreakFire is hidden, dark, and has no light (Review Focus 1)', () => {
  const f = new BreakFire();
  expect(f.root.name).toBe('breakFire');
  expect(f.root.visible).toBe(false);
  expect(f.shown).toBe(false);
  expect(f.root.children.length).toBeGreaterThan(0);
  expect(lit(f).every((v) => v === 0)).toBe(true);
  let lights = 0;
  f.root.traverse((o) => { if ((o as THREE.Light).isLight) lights++; });
  expect(lights).toBe(0);
  f.dispose();
});

test('show moves, shows and lights it; hide undoes that', () => {
  const f = new BreakFire();
  f.show(3, 4);
  expect(f.root.position.toArray()).toEqual([3, 0, 4]);
  expect(f.root.visible).toBe(true);
  expect(f.shown).toBe(true);
  expect(lit(f).every((v) => v === 1)).toBe(true);
  f.hide();
  expect(f.root.visible).toBe(false);
  expect(f.shown).toBe(false);
  expect(lit(f).every((v) => v === 0)).toBe(true);
  f.dispose();
});

test('it hears the graphics values', () => {
  const f = new BreakFire();
  expect(awareIn(f.root).length).toBeGreaterThan(0);
  f.dispose();
});

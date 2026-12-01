import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { AXLE, DRUM_AT, DRUM_Y, PULLEY_Y, RUN, SHEAVE_AT, wheelTurns } from '../../../src/render/base/lift';
import { LiftWheels } from '../../../src/render/base/liftWheels';

const make = (): LiftWheels => new LiftWheels(new THREE.MeshStandardMaterial());
const axle = new THREE.Vector3(AXLE[0], AXLE[1], AXLE[2]);
const at = (a: readonly [number, number, number]): THREE.Vector3 => new THREE.Vector3(a[0], a[1], a[2]);
const copy = (w: LiftWheels, name: 'position' | 'normal'): Float32Array => (w.geometry.getAttribute(name).array as Float32Array).slice();

describe('LiftWheels (part 3)', () => {
  test('one mesh: the sheave and the drum, every vertex in one of them', () => {
    const w = make();
    expect(w.name).toBe('cageWheels');
    expect(w.castShadow && w.receiveShadow).toBe(true);
    expect(w.geometry.index).toBeNull();
    const n = w.geometry.getAttribute('position').count;
    expect(w.sheave.start).toBe(0);
    expect(w.sheave.count).toBeGreaterThan(0);
    expect(w.drum.start).toBe(w.sheave.start + w.sheave.count);
    expect(w.drum.count).toBeGreaterThan(0);
    expect(w.drum.start + w.drum.count).toBe(n);
    expect(n / 3).toBeLessThanOrEqual(3000);
    w.dispose();
  });

  test('turn(travel) turns each part by wheelTurns about the axle through its own middle', () => {
    const w = make();
    w.turn(0);
    const p0 = copy(w, 'position'), n0 = copy(w, 'normal');
    w.turn(0.2);
    const p1 = copy(w, 'position'), n1 = copy(w, 'normal');
    const t = wheelTurns(0.2), m = new THREE.Matrix4(), a = new THREE.Vector3(), b = new THREE.Vector3();
    for (const [range, angle, pivot] of [[w.sheave, t.sheave, at(SHEAVE_AT)], [w.drum, t.drum, at(DRUM_AT)]] as const) {
      expect(angle).toBeLessThan(0);
      m.makeRotationAxis(axle, angle);
      for (let i = range.start; i < range.start + range.count; i++) {
        a.fromArray(p0, i * 3).sub(pivot).applyMatrix4(m).add(pivot);
        expect(a.distanceTo(b.fromArray(p1, i * 3))).toBeLessThan(1e-5);
        a.fromArray(n0, i * 3).transformDirection(m);
        expect(a.distanceTo(b.fromArray(n1, i * 3))).toBeLessThan(1e-5);
      }
    }
    w.dispose();
  });

  test('turn(travel) over several travels equals wheelTurns about each pivot, from the rest vertices', () => {
    const w = make();
    w.turn(0);
    const rest = copy(w, 'position'), restN = copy(w, 'normal');
    const m = new THREE.Matrix4(), a = new THREE.Vector3(), b = new THREE.Vector3();
    for (const travel of [0.05, 0.9, 3.3, 7.5, 0.9]) {
      w.turn(travel);
      const p = copy(w, 'position'), n = copy(w, 'normal'), t = wheelTurns(travel);
      for (const [range, angle, pivot] of [[w.sheave, t.sheave, at(SHEAVE_AT)], [w.drum, t.drum, at(DRUM_AT)]] as const) {
        m.makeRotationAxis(axle, angle);
        for (let i = range.start; i < range.start + range.count; i++) {
          a.fromArray(rest, i * 3).sub(pivot).applyMatrix4(m).add(pivot);
          expect(a.distanceTo(b.fromArray(p, i * 3)), `travel ${travel}`).toBeLessThan(1e-5);
          a.fromArray(restN, i * 3).transformDirection(m);
          expect(a.distanceTo(b.fromArray(n, i * 3)), `travel ${travel}`).toBeLessThan(1e-5);
        }
      }
    }
    w.dispose();
  });

  test('its rewritten attributes are dynamic', () => {
    const w = make();
    for (const name of ['position', 'normal'] as const) expect((w.geometry.getAttribute(name) as THREE.BufferAttribute).usage).toBe(THREE.DynamicDrawUsage);
    w.dispose();
  });

  test('the same travel always gives the same vertices', () => {
    const a = make(), b = make();
    a.turn(5);
    a.turn(0.2);
    b.turn(0.2);
    const pa = copy(a, 'position'), pb = copy(b, 'position');
    for (let i = 0; i < pa.length; i++) expect(Math.abs(pa[i] - pb[i])).toBeLessThan(1e-6);
    a.dispose();
    b.dispose();
  });

  test('paying out turns them the way the rope runs', () => {
    const w = make();
    w.turn(1);
    const p0 = copy(w, 'position');
    w.turn(1.01);
    const p1 = copy(w, 'position');
    const hang = new THREE.Vector3(0, PULLEY_Y, 0), run = at(RUN), a = new THREE.Vector3(), b = new THREE.Vector3();
    let nearest = -1, best = Infinity;
    for (let i = w.sheave.start; i < w.sheave.start + w.sheave.count; i++) {
      const d = a.fromArray(p0, i * 3).distanceTo(hang);
      if (d < best) { best = d; nearest = i; }
    }
    expect(p1[nearest * 3 + 1]).toBeLessThan(p0[nearest * 3 + 1]);
    let checked = 0;
    for (let i = w.drum.start; i < w.drum.start + w.drum.count; i++) {
      a.fromArray(p0, i * 3);
      if (a.y <= DRUM_Y + 0.05) continue;
      b.fromArray(p1, i * 3);
      expect(b.dot(run)).toBeLessThan(a.dot(run));
      checked++;
    }
    expect(checked).toBeGreaterThan(20);
    w.dispose();
  });

  test('its bounding sphere holds every pose', () => {
    const w = make();
    const sphere = w.geometry.boundingSphere!;
    expect(sphere).not.toBeNull();
    const v = new THREE.Vector3();
    for (const t of [0, 0.37, 3.35, 40]) {
      w.turn(t);
      const p = w.geometry.getAttribute('position').array as Float32Array;
      for (let i = 0; i < p.length; i += 3) expect(sphere.center.distanceTo(v.fromArray(p, i))).toBeLessThanOrEqual(sphere.radius + 1e-6);
    }
    w.dispose();
  });
});

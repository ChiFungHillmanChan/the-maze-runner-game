import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../../src/config';
import { BASE_PROPS, HATCH_WINCH, footprint, winchBox, type BaseBox } from '../../../src/core/baseLayout';
import { PLACE_SLOTS, placeSpot } from '../../../src/people/places';
import { WALK_GRAPH } from '../../../src/people/walkGraph';
import {
  AXLE, COIL_R, DRUM_AT, PULLEY_Y, RUN, SHEAVE_AT, SHEAVE_R, ropeRun, turnedFrame, wheelTurns,
} from '../../../src/render/base/lift';

const v = (a: readonly [number, number, number]): THREE.Vector3 => new THREE.Vector3(a[0], a[1], a[2]);

describe("the lift's numbers (part 3)", () => {
  test('the run and the axle are square, level unit vectors', () => {
    for (const a of [RUN, AXLE]) {
      expect(v(a).length()).toBeCloseTo(1, 12);
      expect(a[1]).toBe(0);
    }
    expect(v(RUN).dot(v(AXLE))).toBeCloseTo(0, 12);
    const cross = new THREE.Vector3(0, 1, 0).cross(v(RUN));
    expect(cross.distanceTo(v(AXLE))).toBeLessThan(1e-12);
  });

  test("the sheave hangs the rope on the shaft's axis", () => {
    const hang = v(SHEAVE_AT).sub(v(RUN).multiplyScalar(SHEAVE_R));
    expect(hang.distanceTo(new THREE.Vector3(0, PULLEY_Y, 0))).toBeLessThan(1e-9);
    [0.169, 4.05, 0.363].forEach((e, i) => expect(SHEAVE_AT[i]).toBeCloseTo(e, 3));
    [0.968, 0.75, 2.075].forEach((e, i) => expect(DRUM_AT[i]).toBeCloseTo(e, 3));
    expect(PULLEY_Y).toBe(4.05);
  });

  test("the rope's run: drum to sheave, tangent to both, over the top to the axis", () => {
    const p = ropeRun();
    const sheave = v(SHEAVE_AT), drum = v(DRUM_AT), axle = v(AXLE);
    [1.043, 0.84, 2.237].forEach((e, i) => expect(p[0].toArray()[i]).toBeCloseTo(e, 2));
    [0.32, 4.23, 0.686].forEach((e, i) => expect(p[1].toArray()[i]).toBeCloseTo(e, 2));
    expect(p.at(-1)!.distanceTo(new THREE.Vector3(0, PULLEY_Y, 0))).toBeLessThan(1e-9);
    // In the run plane.
    for (const q of p) expect(Math.abs(q.dot(axle))).toBeLessThan(1e-9);
    // On the coil, and on the sheave from the tangent point on.
    expect(p[0].distanceTo(drum)).toBeCloseTo(COIL_R, 9);
    for (const q of p.slice(1)) expect(Math.abs(q.distanceTo(sheave) - SHEAVE_R)).toBeLessThan(1e-6);
    // Tangent to both circles.
    const line = p[1].clone().sub(p[0]);
    expect(Math.abs(line.dot(p[1].clone().sub(sheave)))).toBeLessThan(1e-6);
    expect(Math.abs(line.dot(p[0].clone().sub(drum)))).toBeLessThan(1e-6);
    // Round the sheave in steps of 0.1 m at most, over its top.
    for (let i = 2; i < p.length; i++) expect(p[i].distanceTo(p[i - 1])).toBeLessThanOrEqual(0.1);
    expect(Math.abs(Math.max(...p.map((q) => q.y)) - (PULLEY_Y + SHEAVE_R))).toBeLessThan(0.01);
    // Clear of the arrival camera's plane (x = 0) below 3.9 m.
    for (const q of p) if (q.y < 3.9) expect(Math.abs(q.x)).toBeGreaterThanOrEqual(0.3);
  });

  test('wheelTurns: rope speed over radius, paying out turns both backward', () => {
    const t = wheelTurns(0.4);
    expect(t.sheave).toBeCloseTo(-1, 9);
    expect(t.drum).toBeCloseTo(-2, 9);
    const z = wheelTurns(0);
    expect(z.sheave).toBeCloseTo(0, 9);
    expect(z.drum).toBeCloseTo(0, 9);
  });

  test('turnedFrame: local x is the axle, local z the run', () => {
    const at = [1, 2, 3] as const;
    const m = turnedFrame(at);
    expect(new THREE.Vector3(1, 0, 0).transformDirection(m).distanceTo(v(AXLE))).toBeLessThan(1e-9);
    expect(new THREE.Vector3(0, 0, 1).transformDirection(m).distanceTo(v(RUN))).toBeLessThan(1e-9);
    expect(new THREE.Vector3(0, 0, 0).applyMatrix4(m).distanceTo(v(at))).toBeLessThan(1e-9);
  });

  test("the winch's box, and what it keeps clear of", () => {
    const b = winchBox();
    expect(b.minX).toBeCloseTo(-1.604, 3);
    expect(b.maxX).toBeCloseTo(-0.332, 3);
    expect(b.minZ).toBeCloseTo(-2.602, 3);
    expect(b.maxZ).toBeCloseTo(-1.548, 3);
    const hatch = footprint(BASE_PROPS.find((p) => p.kind === 'cage')!);
    const gap = Math.hypot(Math.max(0, b.minX - hatch.maxX, hatch.minX - b.maxX), Math.max(0, b.minZ - hatch.maxZ, hatch.minZ - b.maxZ));
    expect(gap).toBeGreaterThan(0.04);
    expect(b.maxX).toBeLessThanOrEqual(-0.3);
    expect(HATCH_WINCH.reach).toBe(2.29);

    const R = CONFIG.PEOPLE.radius;
    const pointGap = (box: BaseBox, x: number, z: number) => Math.hypot(Math.max(box.minX - x, 0, x - box.maxX), Math.max(box.minZ - z, 0, z - box.maxZ));
    /** The nearest a segment comes to the box: the gap is convex along it, so a ternary search finds its least. */
    const segmentGap = (a: { x: number; z: number }, c: { x: number; z: number }) => {
      const at = (t: number) => pointGap(b, a.x + (c.x - a.x) * t, a.z + (c.z - a.z) * t);
      let lo = 0, hi = 1;
      for (let i = 0; i < 80; i++) {
        const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3;
        if (at(m1) <= at(m2)) hi = m2; else lo = m1;
      }
      return Math.min(at(lo), at(0), at(1));
    };
    WALK_GRAPH.adj.forEach((to, i) => {
      for (const j of to) if (j > i) expect(segmentGap(WALK_GRAPH.nodes[i], WALK_GRAPH.nodes[j]), `edge ${i}-${j}`).toBeGreaterThanOrEqual(R);
    });
    for (const place of Object.keys(PLACE_SLOTS) as (keyof typeof PLACE_SLOTS)[]) {
      for (let i = 0; i < PLACE_SLOTS[place]; i++) {
        const s = placeSpot(place, i);
        expect(pointGap(b, s.x, s.z), `${place} ${i}`).toBeGreaterThanOrEqual(R);
      }
    }
  });
});

import * as THREE from 'three';
import { expect, test } from 'vitest';
import { WallDust, type Piece } from '../../../src/render/maze';
import { HIGH, LOW, tell } from '../drawCost';

const dt = 1 / 60, fog = 0x445566;
const wall = (id: number, x: number, z: number): Piece => ({ id, x, y: 0, z, halfLen: 2.28, halfT: 0.29, alongX: true });
function puffs(d: WallDust): number[][] {
  const c = d.points.geometry.getAttribute('color'), p = d.points.geometry.getAttribute('position');
  const list = [];
  for (let i = 0; i < c.count; i++) if (c.getW(i) > 0) list.push([p.getX(i), p.getY(i), p.getZ(i), c.getW(i)]);
  return list;
}

test('a whole wave beyond the fog cannot starve or alter a near scrape', () => {
  const only = new WallDust(), wave = new WallDust();
  const p = wall(17, 0, 0);
  const all = [...Array.from({ length: 545 }, (_, i) => wall(18 + i, 40 + i, 0)), p];
  for (let frame = 0; frame < 60; frame++) {
    p.x += dt * 0.6;
    only.update(dt, [p], fog, 0, -1);
    wave.update(dt, all, fog, 0, -1);
  }
  expect(puffs(wave)).toEqual(puffs(only));
  expect(puffs(only).length).toBeGreaterThan(20);
  // Each side gets grit, clear of the plinth.
  expect(puffs(only).some(([, , z]) => z < -0.36)).toBe(true);
  expect(puffs(only).some(([, , z]) => z > 0.36)).toBe(true);
});

test('a reported mover held at the same pose for several seconds stops shedding dust', () => {
  const d = new WallDust(), p = wall(11, 0, 0);
  d.update(dt, [p], fog, 0, 1);
  expect(puffs(d).length).toBeGreaterThan(0);
  for (let i = 0; i < 150; i++) d.update(dt, [p], fog, 0, 1);
  expect(puffs(d)).toHaveLength(0);
});

test('nearby movement kicks grit in its direction, and faster pieces throw more', () => {
  const sweep = (speed: number, alongX: boolean) => {
    const d = new WallDust(), p = { ...wall(77, 0, 0), alongX };
    for (let frame = 0; frame < 60; frame++) {
      p[alongX ? 'x' : 'z'] += dt * speed;
      d.update(dt, [p], fog, 1, 1);
    }
    return puffs(d);
  };
  const east = sweep(0.6, true), north = sweep(-0.6, false), slow = sweep(0.05, true);
  expect(east.length).toBeGreaterThan(slow.length);
  expect(east.filter(([x]) => x > 1.5).length).toBeGreaterThan(east.length / 3);
  expect(north.filter(([, , z]) => z < -1.5).length).toBeGreaterThan(north.length / 3);
});

test('warning dirt falls before the slide, then release and impact throw distinct bursts with no pause replay', () => {
  const d = new WallDust(), p = wall(5, 0, 0);
  for (let i = 0; i < 30; i++) d.update(dt, [], fog, 0, -1, [p]);
  const warning = puffs(d).length;
  expect(warning).toBeGreaterThan(0);
  d.update(dt, [p], fog, 0, -1);
  expect(puffs(d).length).toBeGreaterThan(warning + 2);
  const beforePause = puffs(d);
  d.update(0, [], fog, 0, -1);
  expect(puffs(d)).toEqual(beforePause);
  p.x += 0.01;
  d.update(dt, [p], fog, 0, -1);
  expect(puffs(d).length).toBeLessThanOrEqual(beforePause.length + 1);
  const beforeStop = puffs(d).length;
  d.update(dt, [], fog, 0, -1);
  const afterStop = puffs(d).length;
  expect(afterStop).toBeGreaterThan(beforeStop + 3);
  d.update(dt, [], fog, 0, -1);
  expect(puffs(d)).toHaveLength(afterStop);
  d.update(3, [], fog, 0, -1);
  expect(puffs(d)).toHaveLength(0);
  expect(d.points.visible).toBe(false);
});

test('stone fragments ride one prewarmed batch, fall to the floor, come to rest and disappear', () => {
  const d = new WallDust(), p = wall(13, 0, 0);
  const chips = d.points.getObjectByName('wallChips') as THREE.InstancedMesh;
  expect(chips).toBeInstanceOf(THREE.InstancedMesh);
  expect(chips.instanceColor).not.toBeNull();
  expect(chips.visible).toBe(false);
  d.update(dt, [p], fog, 0, 1);
  expect(chips.count).toBeGreaterThan(0);
  d.update(dt, [], fog, 0, 1);
  const rest = new THREE.Matrix4();
  for (let frame = 0; frame < 60; frame++) d.update(dt, [], fog, 0, 1);
  expect(chips.count).toBeGreaterThan(0);
  for (let i = 0; i < chips.count; i++) {
    chips.getMatrixAt(i, rest);
    expect(rest.elements[13]).toBeGreaterThan(0);
    expect(rest.elements[13]).toBeLessThan(0.06);
  }
  chips.getMatrixAt(0, rest);
  d.update(dt, [], fog, 0, 1);
  const later = new THREE.Matrix4();
  chips.getMatrixAt(0, later);
  expect(later.equals(rest)).toBe(true);
  d.update(3, [], fog, 0, 1);
  expect(chips.count).toBe(0);
  expect(chips.visible).toBe(false);
  tell(d.points, LOW);
  d.update(dt, [p], fog, 0, 1);
  expect(chips.visible).toBe(false);
  expect(puffs(d).length).toBeGreaterThan(0);
  tell(d.points, HIGH);
  d.update(dt, [], fog, 0, 1);
  expect(chips.visible).toBe(true);
  expect(d.points.getObjectByName('wallChips')).toBe(chips);
});

test('a long wall touching the listener wins priority over eight nearer centres across the hall', () => {
  const d = new WallDust(), end = wall(12, 2.5, 0);
  const across = Array.from({ length: 8 }, (_, i) => wall(i, 0, 2));
  d.update(dt, [...across, end], fog, 0, 0);
  expect(puffs(d).some(([, , z]) => Math.abs(z) < 0.7)).toBe(true);
});

test('the local stone tints both the grit and the plume', () => {
  function debris(tone: number) {
    const p = { ...wall(0, 0, 0), tone };
    const d = new WallDust();
    d.update(dt, [p], fog, 0, 1);
    const chips = d.points.getObjectByName('wallChips') as THREE.InstancedMesh;
    const chip = new THREE.Color(), dust = new THREE.Color();
    chips.getColorAt(0, chip);
    const c = d.points.geometry.getAttribute('color');
    dust.setRGB(c.getX(0), c.getY(0), c.getZ(0));
    return [chip, dust];
  }
  const warm = debris(0xc9a25a), cool = debris(0x4a5a8a);
  for (let i = 0; i < warm.length; i++) {
    expect(warm[i].r).toBeGreaterThan(cool[i].r);
    expect(cool[i].b).toBeGreaterThan(warm[i].b);
  }
});

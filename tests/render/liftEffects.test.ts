import * as THREE from 'three';
import { expect, test } from 'vitest';
import { CHAIN_AT, LIFT_SPOT } from '../../src/story/lift';
import { CASE_SPOT } from '../../src/story/beats/lift';
import { LIFT_LOOKS, LIFT_TRIS } from '../../src/render/liftProps';
import { mergeParts } from '../../src/render/props';
import { drawCost } from './drawCost';
import { StoryPropsView } from '../../src/render/storyProps';

const chain = { id: 'chain', state: 'thin', ...CHAIN_AT, yaw: 0 } as const;
const glass = { id: 'fireCase', state: 'whole.axe', ...CASE_SPOT, yaw: Math.PI } as const;
const broken = { ...glass, state: 'broken.axe' };

function rig() {
  const scene = new THREE.Scene();
  const view = new StoryPropsView(scene);
  view.apply([chain, glass]);
  const mesh = (name: string) => scene.getObjectByName(name) as THREE.Mesh;
  const geo = (name: string) => mesh(name).geometry.getAttribute('position') as THREE.BufferAttribute;
  const bounds = (name: string) => new THREE.Box3().setFromObject(mesh(name), true);
  return { scene, view, mesh, geo, bounds };
}

test('both chain gauges span the landing without a single daylight gap under the 600 triangle cap', () => {
  expect(CHAIN_AT.z - LIFT_SPOT.z).toBeCloseTo(1.85);
  for (const gauge of ['thin', 'thick']) {
    const parts = LIFT_LOOKS.chain[gauge].parts();
    const links = parts.filter((p) => p.geo instanceof THREE.TorusGeometry && p.geo.parameters.arc === 2 * Math.PI);
    const boxes = links.map((l) => { l.geo.computeBoundingBox(); return l.geo.boundingBox!; });
    expect(boxes.length).toBeGreaterThanOrEqual(9);
    expect(boxes[0].min.x).toBeLessThan(-1.3);
    expect(boxes.at(-1)!.max.x).toBeGreaterThan(1.3);
    for (let i = 1; i < boxes.length; i++) expect(boxes[i].intersectsBox(boxes[i - 1])).toBe(true);
    expect(mergeParts(parts).getAttribute('position').count / 3).toBeLessThanOrEqual(LIFT_TRIS.chain);
  }
});

test('a blocked strike moves the chain only. A normal one adds sparks. Neither moves the posts or the static asset', () => {
  const { view, mesh, geo, bounds } = rig();
  const rest = geo('story-chain').array.slice();
  view.liftImpact('blocked', false, false);
  view.updateLift(0.04);
  expect(mesh('liftDebris').visible).toBe(false);
  expect(mesh('liftLinks').visible).toBe(true);
  expect(geo('liftLinks').array).not.toEqual(rest);
  expect(bounds('liftLinks').min.y).toBeCloseTo(0);
  view.liftImpact('chain', false, false);
  expect(mesh('liftDebris').visible).toBe(true);
  view.updateLift(1);
  expect(mesh('liftLinks').visible).toBe(false);
  expect(mesh('storyProp-chain').visible).toBe(true);
  expect(geo('story-chain').array).toEqual(rest);
  view.dispose();
});

test('the opening stays closed through wind-up. After contact the lock drops and both ends clear the passage', () => {
  const { view, scene, mesh, geo } = rig();
  view.holdLift('release', false);
  view.apply([glass]);
  view.updateLift(0.21);
  expect(mesh('storyProp-chain').visible).toBe(true);
  view.liftImpact('release', false, false);
  expect(mesh('storyProp-chain').visible).toBe(false);
  for (let i = 0; i < 100; i++) { view.apply([glass]); view.updateLift(1 / 60); }
  expect(mesh('liftLinks').visible).toBe(true);
  const p = geo('liftLinks');
  let centreTop = 0;
  for (let i = 0; i < p.count; i++) {
    if (Math.abs(p.getX(i)) < 0.75) centreTop = Math.max(centreTop, p.getY(i));
    expect(p.getY(i)).toBeGreaterThanOrEqual(-0.003);
  }
  expect(centreTop).toBeLessThan(0.13);
  expect(centreTop).toBeGreaterThan(0.01);
  expect(mesh('liftDebris').visible).toBe(false);
  view.apply([glass, { ...chain, state: 'thick' }]);
  expect(mesh('liftLinks').visible).toBe(false);
  expect(mesh('storyProp-chain').visible).toBe(true);
  view.dispose();
  expect(scene.children).toHaveLength(0);
});

test('the cabinet keeps its glazing until impact and spills glass north, clear of the wall', () => {
  const { view, mesh, bounds } = rig();
  const whole = mesh('story-fireCase').geometry;
  view.holdLift('glass', false);
  view.apply([chain, broken]);
  expect(mesh('story-fireCase').geometry).toBe(whole);
  view.liftImpact('glass', false, false);
  expect(mesh('story-fireCase').geometry).not.toBe(whole);
  const start = bounds('liftDebris');
  expect(start.max.x - start.min.x).toBeCloseTo(0.62, 1);
  expect(start.max.y - start.min.y).toBeCloseTo(0.60, 1);
  expect(start.max.z).toBeCloseTo(CASE_SPOT.z - 0.065);
  const pane = mesh('liftDebris').geometry, pos = pane.getAttribute('position'), tint = pane.getAttribute('color');
  const tips = new Set<string>();
  for (let i = 0; i < pos.count; i += 6) {
    tips.add(`${pos.getX(i)},${pos.getY(i)}`);
    for (let k = 0; k < 3; k++) expect(tint.getW(i + k)).toBeLessThan(0.30);
  }
  expect(tips.size).toBeGreaterThan(25); // no fan centred on a single point
  view.updateLift(0.22);
  expect(bounds('liftDebris').max.z).toBeLessThan(CASE_SPOT.z);
  view.updateLift(1);
  expect(mesh('liftDebris').visible).toBe(false);
  view.liftImpact('glass', false, true);
  expect(mesh('liftDebris').visible).toBe(false);
  view.dispose();
});

test('the transient buffer costs one unlit draw at most, is reused and is released with the view', () => {
  const { view, scene, mesh } = rig(), base = drawCost(scene);
  view.liftImpact('chain', false, false);
  const hot = drawCost(scene), bits = mesh('liftDebris');
  expect(hot.draws - base.draws).toBe(1);
  expect(hot.triangles - base.triangles).toBeLessThanOrEqual(60);
  expect(hot.casting).toBe(base.casting);
  let disposed = 0;
  for (const resource of [mesh('liftLinks').geometry, bits.geometry, bits.material as THREE.Material]) {
    resource.addEventListener('dispose', () => disposed++);
  }
  view.liftImpact('chain', false, false);
  view.updateLift(0.8);
  expect(drawCost(scene)).toEqual(base);
  view.liftImpact('glass', false, false);
  expect(mesh('liftDebris')).toBe(bits);
  expect(disposed).toBe(0);
  view.dispose();
  expect(disposed).toBe(3);
});

test('a released thick chain follows the same trajectory at low and high frame rates. Reduced motion skips the fall', () => {
  const fall = (n: number, dt: number, reduced = false) => {
    const { view, mesh, geo } = rig();
    view.apply([{ ...chain, state: 'thick' }, glass]);
    view.holdLift('release', true);
    view.apply([glass]);
    view.liftImpact('release', true, reduced);
    if (reduced) expect(mesh('liftDebris').visible).toBe(false);
    for (let i = 0; i < n; i++) view.updateLift(dt);
    const frame = geo('liftLinks').array.slice();
    view.dispose();
    return frame;
  };
  expect(fall(15, 1 / 60)).toEqual(fall(3, 1 / 12));
  expect(fall(1, 2)).toEqual(fall(0, 0, true));
});

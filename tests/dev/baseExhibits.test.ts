import * as THREE from 'three';
import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { BASE_PROPS, SPAWN, TREES, footprint } from '../../src/core/baseLayout';
import { CAMPFIRE, FIRESIDE } from '../../src/dev/bench';
import type { Exhibit } from '../../src/dev/exhibit';
import { buildFireStage } from '../../src/dev/exhibits/fire';
import fireside, { PITCH } from '../../src/dev/exhibits/fireside';
import treesCards from '../../src/dev/exhibits/trees-cards';
import whole from '../../src/dev/exhibits/whole';
import { LOOK_DEVICE } from '../../src/dev/look';
import { FIRE_INTENSITY } from '../../src/render/base';
import type { BaseLook } from '../../src/render/base/compose';
import { buildForest } from '../../src/render/base/trees';
import { presetValues } from '../../src/render/gfx/settings';
import { Surfaces } from '../../src/render/gfx/surfaces';

// The look page's whole-base exhibits (Task 11), built in Node (no bank: the sets are their stand-ins), and where every
// tree exhibit's eye stands against the crowns.

const values = presetValues('high', LOOK_DEVICE);

/** Each standing tree's crown in plan: its trunk's middle and how far its leaves reach out from it. */
function crowns(): { x: number; z: number; reach: number }[] {
  const forest = buildForest(new Surfaces('high', null)), out: { x: number; z: number; reach: number }[] = [];
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  for (const c of forest.children) {
    if (!c.name.endsWith(':leaves')) continue;
    const mesh = c as THREE.InstancedMesh, pos = mesh.geometry.getAttribute('position');
    let reach = 0;
    for (let i = 0; i < pos.count; i++) reach = Math.max(reach, Math.hypot(pos.getX(i), pos.getZ(i)));
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      m.decompose(p, q, s);
      out.push({ x: p.x, z: p.z, reach: reach * s.x });
    }
  }
  expect(out).toHaveLength(TREES.length);
  return out;
}

test('whole: composeBase and nothing else, from the spawn, turned west to the cookhouse and the forest', () => {
  expect(whole.name).toBe('whole');
  expect(whole.eye).toEqual([SPAWN.x, CONFIG.PLAYER.eye, SPAWN.z]);
  const root = whole.build({ values }) as BaseLook;
  expect(root.name).toBe('baseLook');
  expect(root.forest.felled).toBe(0);
  // The cookhouse's front and the forest are both within the view's sides (70° high on a 16:10 page: some 48° either side).
  const [ex, , ez] = whole.eye, [tx, , tz] = whole.target, look = Math.atan2(tz - ez, tx - ex);
  const off = (x: number, z: number): number => {
    const a = Math.atan2(z - ez, x - ex) - look;
    return Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) * (180 / Math.PI);
  };
  const cook = footprint(BASE_PROPS.find((p) => p.kind === 'cookhouse')!);
  expect(off(cook.maxX, cook.minZ)).toBeLessThan(45);
  expect(off(cook.minX, cook.minZ)).toBeLessThan(45);
  expect(TREES.filter((t) => off(t.x, t.z) < 45).length).toBeGreaterThan(TREES.length / 2);
});

test('fireside: the same, from the game shots\' fireside spot looking at the campfire, pitched as they are', () => {
  expect(fireside.name).toBe('fireside');
  expect(fireside.eye).toEqual([FIRESIDE.x, CONFIG.PLAYER.eye, FIRESIDE.z]);
  expect([fireside.target[0], fireside.target[2]]).toEqual([CAMPFIRE.x, CAMPFIRE.z]);
  expect(PITCH).toBe(-0.12);
  const [ex, ey, ez] = fireside.eye, [tx, ty, tz] = fireside.target;
  expect(Math.atan2(ty - ey, Math.hypot(tx - ex, tz - ez))).toBeCloseTo(PITCH, 12);
  expect((fireside.build({ values }) as BaseLook).name).toBe('baseLook');
});

test('no eye of the base\'s wide views, nor the cards\' close-up, stands under a crown', () => {
  const all = crowns();
  const clear = (e: Exhibit): number => Math.min(...all.map((c) => Math.hypot(c.x - e.eye[0], c.z - e.eye[2]) - c.reach));
  for (const e of [whole, fireside, treesCards]) expect(clear(e), e.name).toBeGreaterThan(0.5);
  // The crowns reach 5 to 8 m out: the close-up stands past its own tree's.
  expect(Math.max(...all.map((c) => c.reach))).toBeGreaterThan(5);
});

test('fire: the stage\'s one light is the game\'s campfire light, at its strength (render/base\'s FIRE_INTENSITY, 12 since B7)', () => {
  const lights: THREE.PointLight[] = [];
  buildFireStage().traverse((o) => {
    if ((o as THREE.PointLight).isPointLight) lights.push(o as THREE.PointLight);
  });
  expect(lights).toHaveLength(1);
  expect(lights[0].intensity).toBe(FIRE_INTENSITY);
});

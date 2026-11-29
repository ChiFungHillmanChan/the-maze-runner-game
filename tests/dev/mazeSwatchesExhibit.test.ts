import * as THREE from 'three';
import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { SECTORS } from '../../src/core/sectors';
import { LOOK_DEVICE } from '../../src/dev/look';
import swatches from '../../src/dev/mazeExhibits/swatches';
import { awareIn } from '../../src/render/gfx/aware';
import { presetValues } from '../../src/render/gfx/settings';
import { sessionSurfaces } from '../../src/render/gfx/surfaces';
import { fixtureLayout } from '../../src/render/maze/pure/layout';
import { PLINTH_OUT } from '../../src/render/maze/shapes';
import { CANYON, layoutTexture, mazeMaterials } from '../../src/render/maze/stone';
import { disposeObjects } from '../../src/render/scene';
import { LOW, tell } from '../render/drawCost';

// The maze look page's swatches exhibit (stage 3 Task 7), built in Node: the stone on a wall, a riding wall, the flags and
// the rubble, on the session's sets, in the fixture's corridor.

const built = swatches.build({ values: presetValues('high', LOOK_DEVICE) });
const meshes: THREE.Mesh[] = [];
built.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
const named = (n: string) => meshes.find((m) => m.name === `swatches:${n}`)!;
const key = (m: THREE.Mesh) => (m.material as THREE.Material).customProgramCacheKey();

test('a wall and a riding wall 8 m long, the flags, five rocks and a chunky stone, each its own draw', () => {
  expect(swatches.name).toBe('swatches');
  expect(swatches.eye).toEqual([0.75, 1.15, 2]);
  expect(meshes.map((m) => m.name).sort()).toEqual([
    'swatches:floor', 'swatches:riding', 'swatches:rock0', 'swatches:rock1', 'swatches:rock2', 'swatches:rock3', 'swatches:rock4', 'swatches:stone', 'swatches:wall',
  ]);
  for (const w of [named('wall'), named('riding')]) {
    const b = new THREE.Box3().setFromObject(w);
    expect(b.max.z - b.min.z, w.name).toBeCloseTo(8, 5);
    expect(b.max.y, w.name).toBeCloseTo(CONFIG.WALL_H, 1); // the game's height: the canyon's light is by height
  }
  const f = new THREE.Box3().setFromObject(named('floor'));
  // 6 m across the corridor; along it, from under the riding wall's far end to behind the eye (the view's foot is floor).
  expect(f.max.x - f.min.x).toBe(6);
  expect(f.min.z).toBeLessThanOrEqual(-13); expect(f.max.z).toBeGreaterThan(swatches.eye[2]);
});

test('each wears its kind of stone: the wall world-mapped, the riding wall its own, the floor, the rubble and the stones', () => {
  expect(key(named('wall'))).toMatch(/^mz:.*"weather":"wall"/); expect(key(named('wall'))).not.toContain('ride');
  expect(key(named('riding'))).toContain('"ride":true');
  expect(key(named('floor'))).toContain('"weather":"floor"');
  for (let i = 0; i < 5; i++) expect(key(named(`rock${i}`))).toContain('"weather":"rubble"');
  expect(key(named('stone'))).toContain('"tile":1.5');
  const wall = (named('wall').material as THREE.MeshStandardMaterial), set = sessionSurfaces().set('mazewall');
  expect(wall.map).toBe(set.map); expect(wall.normalMap).toBe(set.normalMap);
});

test('both walls are tinted as the fixture\'s zone (Mossdeep, stored 2) tints its walls, per instance, as the game\'s are', () => {
  const { layout } = fixtureLayout(), zone = layout.cells[1] - 1; // the G byte of cell 0: zone + 1
  expect(zone).toBe(1);
  const want = mazeMaterials(sessionSurfaces(), layoutTexture(layout)).tint(SECTORS[zone].wallColor, new THREE.Color()), got = new THREE.Color();
  for (const w of [named('wall'), named('riding')] as THREE.InstancedMesh[]) {
    expect(w.isInstancedMesh, w.name).toBe(true);
    w.getColorAt(0, got);
    for (const c of ['r', 'g', 'b'] as const) expect(got[c], w.name).toBeCloseTo(want[c], 6);
    expect((w.material as THREE.MeshStandardMaterial).color.getHex(), w.name).toBe(0xffffff);
  }
});

test('the rubble stands on the floor, clear of the plinth, in front of the wall', () => {
  const face = -2 + CONFIG.WALL_T / 2 + PLINTH_OUT;
  for (const m of [0, 1, 2, 3, 4].map((i) => named(`rock${i}`)).concat(named('stone'))) {
    const b = new THREE.Box3().setFromObject(m, true); // precise: a turned rock's own vertices
    expect(b.min.y, m.name).toBeGreaterThan(-0.01); expect(b.min.y, m.name).toBeLessThan(0.02); // on the floor: none floats or sinks
    expect(b.min.x, m.name).toBeGreaterThan(face); // clear of the plinth's face
    expect(b.min.z, m.name).toBeGreaterThan(-6); expect(b.max.z, m.name).toBeLessThan(swatches.eye[2] - 0.5);
  }
});

test('the group hears the canyon, and is freed whole: its layout map once', () => {
  expect(built.children.filter((c) => c.name === 'canyon')).toHaveLength(1);
  expect(awareIn(built).length).toBeGreaterThanOrEqual(1);
  tell(built, LOW); expect(CANYON.uRelief.value).toBe(0); tell(built, presetValues('high', LOOK_DEVICE)); expect(CANYON.uRelief.value).toBe(1);
  const own = swatches.build({ values: presetValues('high', LOOK_DEVICE) });
  const layout = own.getObjectByName('swatches:layout') as unknown as { layout: { tLayout: { value: THREE.Texture } } };
  let freed = 0;
  layout.layout.tLayout.value.addEventListener('dispose', () => freed++);
  disposeObjects(own); expect(freed).toBe(1);
});

test('the eye looks at the wall\'s foot', () => {
  const [x, y, z] = swatches.eye, [tx, ty, tz] = swatches.target;
  expect(tx).toBeCloseTo(-2 + CONFIG.WALL_T / 2, 5); expect(ty).toBeLessThan(0.3);
  const yaw = Math.atan2(x - tx, z - tz), pitch = Math.atan2(ty - y, Math.hypot(tx - x, tz - z));
  expect(yaw).toBeGreaterThan(0.3); expect(yaw).toBeLessThan(1.0); expect(pitch).toBeLessThan(0);
});

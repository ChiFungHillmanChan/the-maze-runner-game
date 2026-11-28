import * as THREE from 'three';
import { expect, test } from 'vitest';
import swatches, { PANEL_X, closeUp } from '../../src/dev/exhibits/swatches';
import { LOOK_DEVICE } from '../../src/dev/look';
import { SLOTS } from '../../src/render/base/solid';
import { presetValues } from '../../src/render/gfx/settings';
import { VIEW_FOV } from '../../src/render/scene';

const ctx = { values: presetValues('high', LOOK_DEVICE) };
const built = swatches.build(ctx);
const meshes: THREE.Mesh[] = [];
built.traverse((o) => { if (o instanceof THREE.Mesh) meshes.push(o); });
/** Half the view's width at `d` metres from the eye, at the shots' 1512 x 945. */
const halfWidth = (d: number): number => d * Math.tan(THREE.MathUtils.degToRad(VIEW_FOV / 2)) * (1512 / 945);

test('a panel and a sphere for every slot, left to right in slot order, the walls and beams merged by slot', () => {
  expect(swatches.name).toBe('swatches');
  expect(swatches.eye).toEqual([0, 1.7, 7.5]);
  expect(swatches.target).toEqual([0, 1.3, 0]);
  const names = meshes.map((m) => m.name).sort();
  expect(names).toEqual([...SLOTS.map((s) => `base:${s}`), ...SLOTS.map((s) => `swatch:${s}`)].sort());
  const xs = SLOTS.map((s) => PANEL_X[s]);
  expect(xs).toEqual([...xs].sort((a, b) => a - b));
  expect(xs[0]).toBeCloseTo(-xs[xs.length - 1]); // centred on the view
});

test('every mesh on a vertex-coloured material has its colours (or it would draw black)', () => {
  for (const m of meshes) {
    const mat = m.material as THREE.MeshStandardMaterial;
    if (mat.vertexColors) expect(m.geometry.getAttribute('color'), m.name).toBeTruthy();
  }
});

test("the row fits the view from the eye, with a margin, at the shots' 1512 x 945", () => {
  const box = new THREE.Box3().setFromObject(built);
  expect(box.max.x).toBeLessThan(halfWidth(7.5) - 0.3);
  expect(box.min.x).toBeGreaterThan(-halfWidth(7.5) + 0.3);
});

test("a sphere's girth is a whole number of its texture's copies, so its seam meets itself", () => {
  for (const m of meshes.filter((q) => q.name.startsWith('swatch:') && q.name !== 'swatch:glass')) {
    const mat = m.material as THREE.MeshStandardMaterial, uv = m.geometry.getAttribute('uv'), pos = m.geometry.getAttribute('position');
    let max = 0; // the seam's u, off the poles (three shifts a pole's u by half a segment)
    for (let i = 0; i < uv.count; i++) if (Math.abs(pos.getY(i)) < 0.2) max = Math.max(max, uv.getX(i));
    const copies = max * mat.map!.repeat.x;
    // UVs are float32: where a copy is not a power-of-two metres (roof tile's 1.2 m) the seam lands within 1e-7 of a copy.
    expect(copies, m.name).toBeCloseTo(Math.round(copies), 6);
    expect(copies, m.name).toBeGreaterThanOrEqual(1);
  }
});

test('a close-up per textured slot looks at its panel from 3 m, the panel and its sphere in view', () => {
  for (const slot of ['plaster', 'wood', 'tile', 'thatch', 'stone'] as const) {
    const near = closeUp(slot), x = PANEL_X[slot];
    expect(near.name).toBe(`swatch-${slot}`);
    expect(near.target[0]).toBe(x);
    expect(near.eye[2] - near.target[2]).toBe(3);
    expect(Math.abs(near.eye[0] - x)).toBeLessThan(halfWidth(3) - 1.2); // the panel's centre well inside the view
    expect(near.build(ctx).getObjectByName(`swatch:${slot}`)).toBeTruthy();
  }
});

test('tile and thatch lie as roofs: pitched back to face the eye, v running up the slope', () => {
  for (const slot of ['tile', 'thatch'] as const) {
    const m = meshes.find((q) => q.name === `base:${slot}`)!, g = m.geometry;
    const pos = g.getAttribute('position'), nor = g.getAttribute('normal'), uv = g.getAttribute('uv');
    // The slab's face toward the eye: normals up and out toward +z.
    const top = [...Array(pos.count).keys()].filter((i) => nor.getY(i) > 0.5 && nor.getZ(i) > 0.5);
    expect(top.length, slot).toBe(4);
    const low = top.reduce((a, b) => (pos.getY(a) < pos.getY(b) ? a : b)), high = top.reduce((a, b) => (pos.getY(a) > pos.getY(b) ? a : b));
    expect(uv.getY(high), slot).toBeGreaterThan(uv.getY(low) + 2); // v up the slope, in metres
    expect(Math.atan2(nor.getZ(top[0]), nor.getY(top[0])), slot).toBeCloseTo(THREE.MathUtils.degToRad(40), 5);
    expect(new THREE.Box3().setFromBufferAttribute(pos as THREE.BufferAttribute).min.y, slot).toBeGreaterThanOrEqual(0);
  }
});

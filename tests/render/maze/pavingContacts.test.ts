import type { InstancedMesh } from 'three';
import { expect, test, vi } from 'vitest';
import { MID } from '../../../src/core/grid';
import { createWorld } from '../../../src/core/world';
import { Surfaces } from '../../../src/render/gfx/surfaces';
import { mazeLook } from '../../../src/render/maze/compose';
import { NEAR_MESH } from '../../../src/render/maze/nearDetail';
import { fixtureLayout, mazeLayout } from '../../../src/render/maze/pure/layout';
import { HIGH, LOW, tell } from '../drawCost';

function corridor() {
  const { near, light } = mazeLook(fixtureLayout().layout, new Surfaces('high', null));
  tell(near, HIGH);
  near.eye(0, 0);
  const patch = light.contacts;
  return { near, patch, data: patch.texture.image.data as Uint8Array };
}

test('contact shade sits under actual rocks and fern roots and stays on the same world texels across cells', () => {
  const { near, patch, data } = corridor();
  expect(patch.value.toArray()).toEqual([0, 0, 1 / 12]);
  expect(data.byteLength).toBe(36 * 1024);
  for (const kind of ['rocks', 'plants'] as const) {
    const mesh = near.getObjectByName(NEAR_MESH[kind]) as InstancedMesh;
    const m = mesh.instanceMatrix.array;
    let checked = 0;
    for (let i = 0; i < mesh.count * 16; i += 16) {
      const x = m[i + 12], z = m[i + 14];
      if (!m[i + 15] || Math.abs(x) > 3 || Math.abs(z) > 3) continue;
      expect(data[Math.floor(z * 16 + 96) * 192 + Math.floor(x * 16 + 96)]).toBeGreaterThan(0);
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
  }
  const initial = data.slice(), version = patch.texture.version;
  near.eye(.1, 1.99);
  expect(patch.texture.version).toBe(version);
  near.eye(.1, 2.01);
  expect(patch.texture.version).toBe(version + 1);
  expect(patch.value.toArray()).toEqual([0, 4, 1 / 12]);
  // Compare the shared centre, clear of any stamps from the outer rows.
  for (let y = 86; y < 166; y++) {
    const a = y * 192 + 48, b = a - 64 * 192;
    expect(data.subarray(b, b + 96)).toEqual(initial.subarray(a, a + 96));
  }
  near.dispose();
});

test('hiding, jumping, re-entering and switching detail never leave shadows from the previous set', () => {
  const { near, patch, data } = corridor();
  const high = data.slice(), version = patch.texture.version;
  near.visible = false;
  expect(patch.value.z).toBe(0);
  near.visible = true;
  expect(patch.value.z).toBe(1 / 12);
  expect(patch.texture.version).toBe(version);
  tell(near, LOW);
  near.eye(0, 0);
  expect(data.some((v, i) => v !== high[i])).toBe(true);
  expect(patch.value.z).toBe(1 / 12);
  near.eye(NaN, NaN);
  expect(patch.value.z).toBe(0);
  tell(near, HIGH);
  near.eye(0, 0);
  expect(data.every((v, i) => v === high[i])).toBe(true);
  expect(patch.value.z).toBe(1 / 12);
  const disposed = vi.fn();
  patch.texture.addEventListener('dispose', disposed);
  near.dispose();
  near.dispose();
  expect(disposed).toHaveBeenCalledTimes(1);
});

test('entering the empty yard disables the patch without uploading an empty map', () => {
  const { near, light } = mazeLook(mazeLayout(createWorld(7), []), new Surfaces('low', null));
  tell(near, LOW);
  near.eye((96 - MID) * 4, 0);
  expect(light.contacts.value.z).toBe(1 / 12);
  const version = light.contacts.texture.version;
  near.eye(0, 0);
  expect(light.contacts.value.z).toBe(0);
  expect(light.contacts.texture.version).toBe(version);
  near.dispose();
});

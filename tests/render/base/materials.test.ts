import * as THREE from 'three';
import { expect, test } from 'vitest';
import { OAK, PLANK_BAND, SLOT_SETS, baseMaterials } from '../../../src/render/base/materials';
import { SLOTS } from '../../../src/render/base/solid';
import { BUILDING_SETS } from '../../../src/render/gfx/paint/buildingSets';
import { Surfaces, sessionSurfaces } from '../../../src/render/gfx/surfaces';

const TEXTURED = ['plaster', 'wood', 'tile', 'thatch', 'stone'] as const;

test("a material per slot, textured from the session's sets", () => {
  const s = new Surfaces('high', null), m = baseMaterials(s);
  expect(Object.keys(m).sort()).toEqual([...SLOTS].sort());
  for (const slot of TEXTURED) {
    expect(m[slot].map, slot).toBeTruthy();
    expect(m[slot].normalMap, slot).toBeTruthy();
    expect(m[slot].vertexColors, slot).toBe(true);
  }
  expect(m.tile.roughnessMap).toBe(s.set('rooftile').roughnessMap);
  expect(m.plaster.roughnessMap).toBeNull();
  expect(m.stone.map!.repeat.x).toBeCloseTo(1 / 2);
  expect(m.glass.emissive.getHex()).toBe(0xffa040);
  expect(m.glass.emissiveIntensity).toBe(0);
  expect(baseMaterials(s).wood).not.toBe(m.wood);
  expect(baseMaterials(s).wood.map).toBe(m.wood.map);
});

test('each textured slot wears its set: stone masonry, wood timber, tile roof tile; roughness from the map, else the set', () => {
  const s = new Surfaces('high', null), m = baseMaterials(s);
  expect(SLOT_SETS).toEqual({ plaster: 'plaster', wood: 'timber', tile: 'rooftile', thatch: 'thatch', stone: 'masonry' });
  for (const slot of TEXTURED) {
    const set = s.set(SLOT_SETS[slot]), mat = m[slot];
    expect(Object.hasOwn(BUILDING_SETS, SLOT_SETS[slot]), slot).toBe(true);
    expect(mat.map, slot).toBe(set.map);
    expect(mat.normalMap, slot).toBe(set.normalMap);
    expect(mat.roughnessMap, slot).toBe(set.roughnessMap);
    expect(mat.roughness, slot).toBe(set.roughnessMap ? 1 : set.rough); // three multiplies the map by it
    expect(mat.metalness, slot).toBe(0);
    expect(mat.color.getHex(), slot).toBe(0xffffff); // the colour is the vertex colour's
  }
  for (const slot of ['stone', 'wood', 'tile'] as const) expect(m[slot].roughnessMap, slot).toBeTruthy();
  expect(m.thatch.roughnessMap).toBeNull();
  expect(m.plaster.roughness).toBe(0.9);
  expect(m.thatch.roughness).toBe(0.95);
});

test('glass is dark and unlit until told to glow, and wears no vertex colour', () => {
  const g = baseMaterials(new Surfaces('high', null)).glass;
  expect(g).toBeInstanceOf(THREE.MeshStandardMaterial);
  expect(g.color.getHex()).toBe(0x10161c);
  expect(g.roughness).toBe(0.25);
  expect(g.metalness).toBe(0);
  expect(g.map).toBeNull();
  expect(g.vertexColors).toBe(false);
});

test('none is patched, so each shares three\'s standard program for its maps (P5)', () => {
  const plain = new THREE.MeshStandardMaterial().customProgramCacheKey();
  for (const [slot, mat] of Object.entries(baseMaterials(new Surfaces('high', null)))) expect(mat.customProgramCacheKey(), slot).toBe(plain);
});

test("by default the session's Surfaces", () => {
  const m = baseMaterials(), s = sessionSurfaces();
  expect(m.wood.map).toBe(s.set('timber').map);
  expect(m.stone.normalMap).toBe(s.set('masonry').normalMap);
});

test("the oak and a beam's band: the mockup's darker oak, inside the timber's first plank and clear of its gaps", () => {
  expect(OAK).toBe(0xd9c4ae);
  const planks = 5; // the timber set's planks across v
  expect(PLANK_BAND[0]).toBeGreaterThan(0.07 / planks); // past the gap and its bevel (woodP: gap < 0.02, smooth to 0.07)
  expect(PLANK_BAND[1]).toBeLessThan((1 - 0.07) / planks);
});

import * as THREE from 'three';
import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { LOOK_DEVICE } from '../../src/dev/look';
import near, { wallColour } from '../../src/dev/mazeExhibits/near';
import nearivy from '../../src/dev/mazeExhibits/nearivy';
import { MID } from '../../src/core/grid';
import { SECTORS } from '../../src/core/sectors';
import { MAZE_SETS } from '../../src/render/gfx/paint/mazeSets';
import type { TexelSet } from '../../src/render/gfx/paint/pbr';
import { PAINT_FLAT } from '../../src/render/gfx/painters';
import { presetValues } from '../../src/render/gfx/settings';
import { sessionSurfaces } from '../../src/render/gfx/surfaces';
import { NEAR_MESH, NearDetail } from '../../src/render/maze/nearDetail';
import { KIT_KINDS, ZONE_TINT } from '../../src/render/maze/pure/kit';
import { fixtureLayout, zoneOf } from '../../src/render/maze/pure/layout';
import { disposeObjects } from '../../src/render/scene';
import { HIGH, LOW, drawCost, tell } from '../render/drawCost';

// The look page's near exhibits (stage 3 Task 8), built in Node: the mockup's corridor in dressed walls in their zone's tint,
// and the near detail in it, its leaves on Task 6's ivy leaf card, the rest in stand-ins until Task 7's sets. nearivy is the
// same corridor, looked at the climbing ivy across it.

const build = () => near.build({ values: presetValues('high', LOOK_DEVICE) });

test('it stands at the mockup\'s close view of the wall\'s foot, in the corridor at z = -16', () => {
  expect(near.name).toBe('near');
  expect(near.eye).toEqual([0.75, 1.15, -14.6]);
  const [x, y, z] = near.target, [ex, ey, ez] = near.eye;
  // The mockup's yaw 0.74 and pitch -0.3: toward the west wall, down to its foot.
  const d = new THREE.Vector3(x - ex, y - ey, z - ez).normalize();
  expect(Math.atan2(-d.x, -d.z)).toBeCloseTo(0.74, 2);
  expect(Math.asin(d.y)).toBeCloseTo(-0.3, 2);
  expect(y).toBeLessThan(0.5);
  expect(Math.abs(ex)).toBeLessThan(CONFIG.CELL / 2 - CONFIG.WALL_T / 2);
});

test('it builds the fixture\'s 32 dressed walls, a floor and the near detail on the fixture', () => {
  const root = build(), walls = root.children.filter((c) => c.name.startsWith('near:wall'));
  expect(walls).toHaveLength(fixtureLayout().walls.length);
  expect(walls).toHaveLength(32);
  for (const w of walls) expect(((w as THREE.Mesh).geometry.index?.count ?? (w as THREE.Mesh).geometry.getAttribute('position').count) / 3).toBe(36);
  expect(root.getObjectByName('near:floor')).toBeDefined();
  const detail = root.getObjectByName('nearDetail');
  expect(detail).toBeInstanceOf(NearDetail);
  // Told the preset and the eye, as the page tells it: every kind draws at High; three at Low.
  tell(root, HIGH); (detail as NearDetail).eye(near.eye[0], near.eye[2]);
  expect(drawCost(detail!)).toEqual({ draws: 6, casting: 2, triangles: 316_540 });
  tell(root, LOW); (detail as NearDetail).eye(near.eye[0], near.eye[2]);
  expect(drawCost(detail!)).toEqual({ draws: 3, casting: 1, triangles: 12_528 });
  disposeObjects(root);
});

test('the stand-in walls wear their zone\'s tint, as the rubble does: both come to the zone\'s colour on the legacy stone (M11)', () => {
  const root = build(), wall = (root.getObjectByName('near:wall0') as THREE.Mesh).material as THREE.MeshStandardMaterial;
  const rocks = ((root.getObjectByName('nearDetail')!.getObjectByName('nearRocks') as THREE.Mesh).material as THREE.MeshStandardMaterial);
  const zone = zoneOf(fixtureLayout().layout, MID, MID) - 1, lin = (b: number) => new THREE.Color().setRGB(b / 255, 0, 0, THREE.SRGBColorSpace).r;
  const want = [16, 8, 0].map((sh, c) => lin((SECTORS[zone].wallColor >> sh) & 255) * lin(PAINT_FLAT.stone[c]));
  expect([wall.color.r, wall.color.g, wall.color.b].map((v, c) => v / want[c])).toEqual([1, 1, 1].map((v) => expect.closeTo(v, 4)));
  expect(wallColour(zone).getHex()).toBe(wall.color.getHex());
  const rockMean = (MAZE_SETS.mazerock as TexelSet).flat, k = ZONE_TINT[zone + 1];
  expect([rocks.color.r * k[0], rocks.color.g * k[1], rocks.color.b * k[2]].map((v, c) => v / want[c])).toEqual([1, 1, 1].map((v) => expect.closeTo(v, 4)));
  expect(rocks.color.r).toBeCloseTo(lin(rockMean[0]), 6);
  disposeObjects(root);
});

test('the leaves wear the ivy leaf card, cut out; the sheets are clear; the rest stand in', () => {
  const root = build(), detail = root.getObjectByName('nearDetail')!;
  const mat = (k: (typeof KIT_KINDS)[number]) => (detail.getObjectByName(NEAR_MESH[k]) as THREE.Mesh).material as THREE.MeshStandardMaterial;
  expect(mat('leaves').map).toBe(sessionSurfaces().set('mazeivyleaf').map);
  expect(mat('leaves').alphaTest).toBeGreaterThan(0);
  expect(mat('leaves').side).toBe(THREE.DoubleSide);
  const mist = mat('mist') as unknown as THREE.MeshBasicMaterial;
  expect(mist).toBeInstanceOf(THREE.MeshBasicMaterial);
  expect(mist.transparent).toBe(true); expect(mist.opacity).toBe(0); expect(mist.depthWrite).toBe(false);
  expect(mat('tufts').vertexColors).toBe(true);
  const frond = (mat('plants').alphaMap ?? mat('plants').map) as THREE.DataTexture;
  expect(frond).toBeInstanceOf(THREE.DataTexture);
  // A card's v is its texture's row (flipY false), the tip at row 0: the frond is widest nearer its base, the last rows.
  const { data, width, height } = frond.image as { data: Uint8Array; width: number; height: number };
  const rowWidth = (y: number) => { let n = 0; for (let x = 0; x < width; x++) n += data[(y * width + x) * 4 + 3] > 127 ? 1 : 0; return n; };
  expect(frond.flipY).toBe(false);
  expect(rowWidth(Math.floor(height * 0.6))).toBeGreaterThan(rowWidth(Math.floor(height * 0.08)));
  for (const k of KIT_KINDS) expect(mat(k), k).toBeDefined();
  disposeObjects(root);
});

test('nearivy is the same build, its eye across the corridor from the climbing ivy at z = -16, the curtain in front of it', () => {
  expect(nearivy.name).toBe('nearivy');
  expect(nearivy.build).toBe(near.build);
  const face = fixtureLayout().ivy.find((f) => !f.hanging && f.side === 'E')!;
  expect(face.slide).toBe(0.45);
  const [x, , z] = nearivy.target, [ex, , ez] = nearivy.eye;
  expect(x).toBeCloseTo(CONFIG.CELL / 2 - CONFIG.WALL_T / 2, 1); // on the east face
  expect(z).toBeGreaterThan(-16.5); expect(z).toBeLessThan(-14.6); // inside the curtain, about its slide
  expect(ex).toBeLessThan(0); expect(Math.hypot(x - ex, z - ez)).toBeLessThan(6);
});

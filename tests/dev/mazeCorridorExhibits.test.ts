import * as THREE from 'three';
import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { MID, cellCenter, cellXY } from '../../src/core/grid';
import { SECTORS } from '../../src/core/sectors';
import { LOOK_DEVICE } from '../../src/dev/look';
import corridor, { LOOK_ZONE, along } from '../../src/dev/mazeExhibits/corridor';
import figures, { HIDE, HUSK_AT, PAGE, PEOPLE_AT, PERSON_H } from '../../src/dev/mazeExhibits/figures';
import mossdeep from '../../src/dev/mazeExhibits/mossdeep';
import wallbase from '../../src/dev/mazeExhibits/wallbase';
import walltops from '../../src/dev/mazeExhibits/walltops';
import wave, { WAVE_AT } from '../../src/dev/mazeExhibits/wave';
import type { Exhibit } from '../../src/dev/exhibit';
import { presetValues } from '../../src/render/gfx/settings';
import { HERD_NAME } from '../../src/render/husk/herd';
import { MazeCorridor } from '../../src/render/maze/compose';
import { bareOn, wallOn, zoneOf } from '../../src/render/maze/pure/layout';
import { stoneTint } from '../../src/render/maze/pure/shade';
import { CAP_W } from '../../src/render/maze/shapes';
import { disposeObjects } from '../../src/render/scene';
import { drawCost } from '../render/drawCost';

// The maze look page's composed-corridor exhibits (stage 3 Task 11), built in Node (no bank: the sets are stand-ins): the
// corridor from the mockup's three views (its VIEWS), mid-wave, and with figures in it, all in LOOK_ZONE; and the corridor
// view again in the fixture's own zone.

const values = presetValues('high', LOOK_DEVICE);
const build = (e: Exhibit) => e.build({ values }) as MazeCorridor;
/** The exhibit's view as the mockup's camera has it: yaw left of -z, pitch up. */
const view = (e: Exhibit) => {
  const d = new THREE.Vector3(e.target[0] - e.eye[0], e.target[1] - e.eye[1], e.target[2] - e.eye[2]).normalize();
  return { yaw: Math.atan2(-d.x, -d.z), pitch: Math.asin(d.y) };
};

test('the mockup\'s three views: corridor, the wall\'s foot and the wall tops', () => {
  for (const [e, name, eye, yaw, pitch] of [
    [corridor, 'corridor', [0.35, 1.7, 3.2], 0.035, 0.22],
    [wallbase, 'wallbase', [0.75, 1.15, -14.6], 0.74, -0.3],
    [walltops, 'walltops', [1.2, 1.7, 8.8], 0.12, 0.5],
    [wave, 'wave', [0.9, 1.7, -4.5], 0.3, 0.12],
    [figures, 'figures', [0.35, 1.7, 3.2], 0.035, 0.22],
    [mossdeep, 'mossdeep', [0.35, 1.7, 3.2], 0.035, 0.22],
  ] as const) {
    expect(e.name).toBe(name); expect(e.eye).toEqual(eye); // the look page takes an exhibit's name from its file's
    expect(view(e).yaw, name).toBeCloseTo(yaw, 6); expect(view(e).pitch, name).toBeCloseTo(pitch, 6);
    expect(Math.abs(e.eye[0])).toBeLessThan(CONFIG.CELL / 2 - CONFIG.WALL_T / 2); // inside the corridor
  }
  expect(wallbase.target[1]).toBeLessThan(0.5); // down at the wall's foot
  expect(along([0, 0, 0], 0, 0, 2)).toEqual([0, 0, -2]);
});

/** Every wall of `root` wears the tint of SECTORS[`sector`]. */
const tintedAs = (root: MazeCorridor, sector: number): boolean => {
  const want = stoneTint(SECTORS[sector].wallColor, [0, 0, 0]), c = new THREE.Color();
  return root.children.filter((m) => /^walls\d+$/.test(m.name)).every((m) => {
    const mesh = m as THREE.InstancedMesh;
    for (let i = 0; i < mesh.count; i++) {
      mesh.getColorAt(i, c);
      if (![c.r - want[0], c.g - want[1], c.b - want[2]].every((v) => Math.abs(v) < 1e-6)) return false;
    }
    return true;
  });
};

test('corridor, wallbase and walltops are the composed corridor and nothing else, in the mockup\'s grey; mossdeep in its zone', () => {
  expect(LOOK_ZONE).toBe(0); // Ashen Reach: the mockup's warm grey stone, like with like
  for (const [e, sector] of [[corridor, LOOK_ZONE], [wallbase, LOOK_ZONE], [walltops, LOOK_ZONE], [mossdeep, 1]] as const) {
    const root = build(e);
    expect(root).toBeInstanceOf(MazeCorridor); expect(root.name).toBe('mazeCorridor');
    expect(root.children.every((c) => /^(walls|ivy)\d+$/.test(c.name) || c.name === 'floor' || c === root.look.near)).toBe(true);
    expect(zoneOf(root.look.layout, MID, MID - 2), e.name).toBe(sector + 1); expect(tintedAs(root, sector), e.name).toBe(true);
    disposeObjects(root);
  }
});

test('wave: a shift wall in the riding stone, half-way across the west opening, tinted as its zone', () => {
  const root = build(wave), walls = root.children.filter((c) => /^shiftWalls\d+$/.test(c.name)) as THREE.InstancedMesh[];
  expect(walls).toHaveLength(1);
  const w = walls[0], m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(), c = new THREE.Color();
  expect(w.count).toBe(1); expect(w.material).toBe(root.look.materials.riding); expect(w.castShadow).toBe(true);
  w.getMatrixAt(0, m); m.decompose(p, q, s);
  expect([p.x, p.z]).toEqual([WAVE_AT.x, WAVE_AT.z]);
  expect(Math.abs(new THREE.Vector3(1, 0, 0).applyQuaternion(q).z)).toBeCloseTo(1, 6); // along the corridor's west side
  // The opening runs between the faces of the walls either side of z = -12: the wall closes its near half.
  w.geometry.computeBoundingBox();
  const half = w.geometry.boundingBox!.max.x, [near, far] = [WAVE_AT.z + half, WAVE_AT.z - half];
  expect(wallOn(root.look.layout, MID, MID - 3, 'W')).toBe(false);
  expect(far).toBeLessThan(-12); expect(far).toBeGreaterThan(-12 - CONFIG.CELL / 2 + CONFIG.WALL_T / 2);
  expect(near).toBeGreaterThan(-8 - CONFIG.CELL / 2); // its other end inside the static wall at z = -8
  // Its widest part, the cap, inside the thinner static wall's cap: no face shared with the wall it slides into.
  expect(w.geometry.boundingBox!.max.z * 2).toBeLessThan(CAP_W * (CONFIG.WALL_T - 0.01) / CONFIG.WALL_T);
  w.getColorAt(0, c);
  expect(zoneOf(root.look.layout, MID - 1, MID - 3)).toBe(LOOK_ZONE + 1); expect(tintedAs(root, LOOK_ZONE)).toBe(true);
  const want = stoneTint(SECTORS[zoneOf(root.look.layout, MID - 1, MID - 3) - 1].wallColor, [0, 0, 0]);
  expect([c.r - want[0], c.g - want[1], c.b - want[2]].every((v) => Math.abs(v) < 1e-6)).toBe(true);
  disposeObjects(root);
});

test('figures: two people 8 and 18 m down, a Husk at 12 m, a hide spot and a page on bare faces of the fixture\'s walls', () => {
  const root = build(figures), eyeZ = figures.eye[2];
  for (const p of PEOPLE_AT) {
    const person = root.getObjectByName(`person${p.down}`) as THREE.Mesh;
    expect(person.position.z).toBeCloseTo(eyeZ - p.down, 6);
    person.geometry.computeBoundingBox();
    const b = person.geometry.boundingBox!;
    expect(b.max.y - b.min.y).toBeCloseTo(PERSON_H, 6); expect(person.position.y + b.min.y).toBeCloseTo(0, 6); // on the floor
    expect(person.material).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect((person.material as THREE.Material).customProgramCacheKey()).not.toMatch(/^mz:/); // not the maze's: no mist (M5)
  }
  expect(tintedAs(root, LOOK_ZONE)).toBe(true);
  root.updateMatrixWorld(); // the Husk is a herd of one (stage 5 Task 9): it syncs as a render would
  const husk = root.getObjectByName(`${HERD_NAME}:stone`) as THREE.InstancedMesh, at = new THREE.Matrix4();
  expect(husk.count).toBe(1);
  const p = new THREE.Vector3().setFromMatrixPosition(husk.getMatrixAt(0, at) ?? at);
  expect(p.z).toBeCloseTo(eyeZ - HUSK_AT.down, 5); expect(p.x).toBeCloseTo(HUSK_AT.x, 5);
  expect(root.getObjectByName('hideSpots')).toBeDefined(); expect(root.getObjectByName(`page${PAGE.page}`)).toBeDefined();
  for (const f of [HIDE, PAGE]) {
    const [x, z] = cellXY(f.cell);
    expect(wallOn(root.look.layout, x, z, f.side)).toBe(true); expect(bareOn(root.look.layout, x, z, f.side)).toBe(true);
    expect(Math.abs(cellCenter(f.cell).z - eyeZ)).toBeLessThan(15);
  }
  let lights = 0;
  root.traverse((o) => { if ((o as THREE.Light).isLight) lights++; });
  expect(lights).toBe(1); // no new lights: the one is the Husk's, standing in for HuskPool's (standHusks)
  expect(drawCost(root).draws).toBeGreaterThan(0);
  disposeObjects(root);
});

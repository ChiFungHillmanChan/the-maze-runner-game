import * as THREE from 'three';
import { beforeAll, describe, expect, test } from 'vitest';
import humanBram, { NEW_X, TODAY_X } from '../../src/dev/exhibits/human-bram';
import motionsExhibit, { GRID, KINDS, gridPlace } from '../../src/dev/exhibits/human-bram-motions';
import posesExhibit, { POSES } from '../../src/dev/exhibits/human-bram-poses';
import today from '../../src/dev/exhibits/human-bram-today';
import {
  BRAM_LOOK, BRAM_PALETTE, freezeHuman, glintFor, isLowPreset, newBram, playMotion, standsStill, type HumanKit,
} from '../../src/dev/humanExhibit';
import { LOOK_DEVICE, LOOK_TIMES } from '../../src/dev/look';
import { paletteFor } from '../../src/people/cast';
import { presetValues } from '../../src/render/gfx/settings';
import { HUMAN_GLINT_BY_TIME } from '../../src/render/human/lookB';
import { MOTION_LIBRARY, humanMotions } from '../../src/render/human/motions';
import { prepareHuman } from '../../src/render/human/prepare';
import { restorePose } from '../../src/render/human/rig';
import { skyAt } from '../../src/render/sky';
import { BRAM, parseGlb } from '../render/human/helpers';

// The base look page's new people (Task 8): the exhibits' cameras and grid, Bram's recipe, the Low switch and the glints
// by the page's skies, and a freeze that keeps the frame's pose guard (ruling R26).

describe('the exhibits', () => {
  test("human-bram stands the new Bram and today's 1.2 m apart at talking distance; human-bram-today has its camera", () => {
    expect(humanBram.name).toBe('human-bram');
    expect(humanBram.eye).toEqual([0, 1.6, 2.2]);
    expect(humanBram.target).toEqual([0, 1.45, 0]);
    expect(TODAY_X - NEW_X).toBeCloseTo(1.2, 12);
    expect(NEW_X).toBeLessThan(0); // the new one on the left
    expect(today.name).toBe('human-bram-today');
    expect([today.eye, today.target, today.fov]).toEqual([humanBram.eye, humanBram.target, humanBram.fov]);
  });

  test('the motions grid holds every motion once, a row a kind, each row in the library\'s order, no two people closer than 0.9 m', () => {
    expect(motionsExhibit.name).toBe('human-bram-motions');
    expect(GRID.flat()).toHaveLength(MOTION_LIBRARY.length);
    GRID.forEach((row, r) => expect(row).toEqual(MOTION_LIBRARY.filter((e) => e.kind === KINDS[r]).map((e) => e.name)));
    const at = GRID.flatMap((row, r) => row.map((_, c) => gridPlace(r, c)));
    for (let i = 0; i < at.length; i++) {
      for (let j = i + 1; j < at.length; j++) expect(Math.hypot(at[i].x - at[j].x, at[i].z - at[j].z)).toBeGreaterThanOrEqual(0.9);
    }
  });

  test('the poses: Walk, chop, SitDown held at its end, Death (dieForward) held at its end', () => {
    expect(posesExhibit.name).toBe('human-bram-poses');
    expect(POSES.map((p) => [p.name, p.once])).toEqual([['walk', false], ['chop', false], ['sitDown', true], ['dieForward', true]]);
  });
});

describe('Bram and the page', () => {
  test("his palette is his recipe's, today's Bram's too; his look the recipe's, ruddy", () => {
    expect(BRAM_PALETTE).toEqual(paletteFor('bram'));
    expect(BRAM_LOOK).toEqual({ age: 0.654, stubble: 0.7, ageLines: 0.45, dirt: 0.5, undertone: 1 });
  });

  test('Low is the Low preset alone', () => {
    expect(isLowPreset(presetValues('low', LOOK_DEVICE))).toBe(true);
    for (const p of ['medium', 'high', 'ultra'] as const) expect(isLowPreset(presetValues(p, LOOK_DEVICE)), p).toBe(false);
  });

  test("the glints follow the page's three times: the day's, dusk's and night's", () => {
    expect(glintFor(skyAt(LOOK_TIMES.afternoon))).toBe(HUMAN_GLINT_BY_TIME.day);
    expect(glintFor(skyAt(LOOK_TIMES.dusk))).toBe(HUMAN_GLINT_BY_TIME.dusk);
    expect(glintFor(skyAt(LOOK_TIMES.night))).toBe(HUMAN_GLINT_BY_TIME.night);
  });

  test('only a stand in place shifts its weight', () => {
    const still = MOTION_LIBRARY.filter((e) => standsStill(e.name, e.kind)).map((e) => e.name);
    expect(still).toEqual(['idle', 'lookAround', 'talk', 'wave', 'point', 'cheer', 'defeat', 'punch', 'swordSlash', 'shoot']);
  });
});

describe('a frozen Bram', () => {
  let kit: HumanKit;
  beforeAll(async () => {
    const [pack, anims, ual, bram] = await Promise.all([
      parseGlb('public/characters/Casual_Male.glb'), parseGlb('public/characters/anims.glb'), parseGlb('public/humans/motions/ual.glb'), parseGlb(BRAM),
    ]);
    const template = prepareHuman(bram.scene);
    kit = { template, motions: humanMotions(anims.animations, pack.scene, { root: ual.scene, clips: ual.animations }, template.rig) };
  }, 60_000);

  test("keeps the mixer's pose for the next frame's restorePose (ruling R26), with its eyes open", () => {
    const root = new THREE.Group();
    const h = newBram(kit, presetValues('high', LOOK_DEVICE), root, 1, 0, 0);
    const clip = playMotion(h, kit, 'idle', false);
    const time = 0.4 * clip.duration;
    freezeHuman(h, time, [0, 1.6, 2.2]);
    // A fresh Bram set to the same time by the mixer alone: its Body in hip heights, no life on it.
    const fresh = newBram(kit, presetValues('high', LOOK_DEVICE), root, 1, 0, 0);
    playMotion(fresh, kit, 'idle', false);
    fresh.mixer.setTime(time);
    const body = h.rig.bones.get('Body')!, torso = h.rig.bones.get('Torso')!;
    // Frozen: applyHip's metres (and groundBody's plant, 6 cm at most), and life's breath on the chest.
    expect(Math.abs(body.position.y - fresh.rig.bones.get('Body')!.position.y * h.rig.hipHeight)).toBeLessThanOrEqual(0.061);
    expect(torso.scale.x).not.toBe(1);
    expect(h.face.blink.value).toBe(0);
    restorePose(h.rig);
    for (const joint of ['Body', 'Hips', 'Torso', 'Neck', 'Head', 'UpperLegL', 'FootR']) {
      const a = h.rig.bones.get(joint)!, b = fresh.rig.bones.get(joint)!;
      expect(a.position.distanceTo(b.position), joint).toBeLessThan(1e-9);
      expect(a.quaternion.angleTo(b.quaternion), joint).toBeLessThan(1e-6);
      expect(a.scale.distanceTo(b.scale), joint).toBeLessThan(1e-12);
    }
  });
});

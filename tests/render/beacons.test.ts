import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { expect, test } from 'vitest';
import { BEACON_REACH, BEACON_UP, BEACON_WAYS, Beacons, beaconSpots } from '../../src/render/beacons';
import { GLOW } from '../../src/render/grey/greyWorlds';
import { FIVE, GREY_ENTRY, greyWorld } from '../../src/story/grey';

// Beta 15c (beta spec §9.4): "From up there you see the whole maze: the outer ring turning white, grey beyond the outer
// wall, and small glowing cubes far away (the hint for Off the Map)". No cube was drawn from the tops.

const EYE = { x: 120, y: 31.6, z: -40 };

test('the five worlds, each in its glow, at its bearing from the grey entry, as small as its cube seen from there', () => {
  expect(BEACON_WAYS.map((b) => b.id)).toEqual([...FIVE]);
  for (const b of BEACON_WAYS) {
    const w = greyWorld(b.id), d = Math.hypot(w.x - GREY_ENTRY.x, w.z - GREY_ENTRY.z);
    expect(b.color).toBe(GLOW[b.id]);
    expect(Math.hypot(b.dx, b.dz)).toBeCloseTo(1, 9);
    expect(b.dz).toBeLessThan(-0.95); // far off ahead: north, as they lie ahead of the grey's way in
    expect(b.span).toBeCloseTo(Math.atan(w.size / d), 9);
    expect(b.span * 180 / Math.PI).toBeLessThan(1.5); // small
  }
});

test("each frame's spot: a little over the horizon from the eye, inside the far plane by day and by night", () => {
  for (const far of [130, 35]) {
    const spots = beaconSpots(EYE, far);
    expect(spots).toHaveLength(5);
    for (const [i, s] of spots.entries()) {
      const dx = s.x - EYE.x, dy = s.y - EYE.y, dz = s.z - EYE.z, d = Math.hypot(dx, dy, dz);
      expect(d).toBeLessThan(far);
      expect(Math.hypot(dx, dz)).toBeCloseTo(far * BEACON_REACH, 6);
      expect(Math.atan2(dy, Math.hypot(dx, dz)) * 180 / Math.PI).toBeCloseTo(BEACON_UP, 6);
      expect(2 * Math.atan(s.size / 2 / Math.hypot(dx, dz))).toBeCloseTo(BEACON_WAYS[i]!.span, 6); // the same size at any far plane
    }
  }
});

test('Beacons: hidden until shown, placed as beaconSpots says, unfogged; hidden again', () => {
  const b = new Beacons(), cubes = b.group.children as THREE.Mesh[];
  expect(b.group.visible).toBe(false);
  expect(cubes).toHaveLength(5);
  for (const c of cubes) expect((c.material as THREE.MeshBasicMaterial).fog).toBe(false);
  b.place(EYE, 130, true);
  expect(b.group.visible).toBe(true);
  const spots = beaconSpots(EYE, 130);
  for (const [i, c] of cubes.entries()) {
    expect(c.position.x).toBeCloseTo(spots[i]!.x, 6);
    expect(c.position.y).toBeCloseTo(spots[i]!.y, 6);
    expect(c.position.z).toBeCloseTo(spots[i]!.z, 6);
    expect(c.scale.x).toBeCloseTo(spots[i]!.size, 6);
  }
  b.place(EYE, 130, false);
  expect(b.group.visible).toBe(false);
});

test('Game shows them only on a top (a wall\'s, a stack\'s), never while a scene films or in the grey, after the camera is placed', () => {
  const game = readFileSync('src/game/Game.ts', 'utf8');
  const place = game.indexOf('this.beacons.place(this.view.camera.position, look.far, !shot && !inGrey && this.storySystem.rules().top != null)');
  expect(place).toBeGreaterThan(0);
  expect(game.lastIndexOf('this.view.placeEye(', place)).toBeGreaterThan(0); // after the camera's placing
  expect(game).toContain('this.view.scene.add(this.trail.root, this.beacons.group)'); // in the scene from the first compile
});

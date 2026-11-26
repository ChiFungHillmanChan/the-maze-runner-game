import * as THREE from 'three';
import { expect, test, vi } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { PeopleSystem, type PeopleHost } from '../../src/game/people';
import type { StepFrame } from '../../src/game/system';
import { BODY_IDS } from '../../src/people/bodies';
import { CAST } from '../../src/people/cast';
import { poseAt, presentAt } from '../../src/people/routine';
import { prepareBody, type CharacterKit } from '../../src/render/characters';
import { synthBody } from '../render/synthBody';

// The people as a run system: the routine's poses drawn as figures once the characters are in (ruling C8).

const kit = (): CharacterKit => ({
  bodies: new Map(BODY_IDS.map((id) => [id, prepareBody(synthBody(['Skin', 'Shirt', 'Pants']))])),
  clips: new Map([['idle', new THREE.AnimationClip('Idle', 1, [])]]),
});

/** A run as the people system sees it: `h` is what a test moves, `ph` the host the system is given. */
function host(characters: Promise<CharacterKit>) {
  const h = {
    tp: { day: 2, phase: 'day', t: 30 } as TimePoint, timeScale: 1, compile: vi.fn(),
    scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(70, 1.6, 0.1, 130),
  };
  const ph: PeopleHost = {
    seed: 4, scene: h.scene, camera: h.camera, characters, compile: h.compile, timePoint: () => h.tp, timeScale: () => h.timeScale,
    tier: () => 'high', player: { x: 1e6, z: 1e6 },
  };
  return { h, ph };
}

const frame = (tp: TimePoint, dt: number): StepFrame =>
  ({ dt, tp, input: {} as StepFrame['input'], player: { x: 1e6, z: 1e6 } as StepFrame['player'], target: null });

test('the figures join once the characters are in, and the scene is compiled once for them', async () => {
  const { h, ph } = host(Promise.resolve(kit()));
  const people = new PeopleSystem(ph);
  expect(h.scene.children).toContain(people.view);
  expect(people.view.children).toHaveLength(0);
  await Promise.resolve();
  await Promise.resolve();
  expect(people.view.children).toHaveLength(CAST.length);
  expect(h.compile).toHaveBeenCalledTimes(1);
  people.dispose();
  expect(h.scene.children).not.toContain(people.view);
});

test('a failed load leaves the run playing on without figures', async () => {
  const { h, ph } = host(Promise.reject(new Error('offline')));
  const people = new PeopleSystem(ph);
  await new Promise((r) => setTimeout(r, 0));
  expect(people.view.children).toHaveLength(0);
  expect(h.compile).not.toHaveBeenCalled();
  people.step(frame(h.tp, 0));
  expect(() => people.draw(0, 1 / 60)).not.toThrow();
});

test('characters that come in after the run ended add nothing', async () => {
  let resolve!: (k: CharacterKit) => void;
  const { h, ph } = host(new Promise((r) => (resolve = r)));
  const people = new PeopleSystem(ph);
  people.dispose();
  resolve(kit());
  await new Promise((r) => setTimeout(r, 0));
  expect(people.view.children).toHaveLength(0);
  expect(h.compile).not.toHaveBeenCalled();
});

test('the figures follow the clock even with no step since it moved (a wake under the black, a paused start)', async () => {
  const { h, ph } = host(Promise.resolve(kit()));
  const people = new PeopleSystem(ph);
  await new Promise((r) => setTimeout(r, 0));
  people.draw(0, 1 / 60);
  const want = (tp: TimePoint) => CAST.filter((d) => presentAt(d, tp)).map((d) => poseAt(d, tp, 4));
  expect(people.sim.poses).toEqual(want(h.tp));
  h.tp = { day: 3, phase: 'dawn', t: 0 };
  people.draw(0, 1 / 60);
  expect(people.sim.poses).toEqual(want(h.tp));
});

test('a step hears game seconds: the frame\'s real dt times the time scale', () => {
  const { h, ph } = host(Promise.resolve(kit()));
  const people = new PeopleSystem(ph);
  const spy = vi.spyOn(people.sim, 'step');
  h.timeScale = 10;
  people.step(frame(h.tp, 0.05));
  expect(spy).toHaveBeenCalledWith(h.tp, 0.5, expect.objectContaining({ x: 1e6 }));
  expect(CONFIG.PEOPLE.yieldDist).toBe(0.9);
});

import * as THREE from 'three';
import { expect, test, vi } from 'vitest';
import { ChalkTrail } from '../../src/game/chalkTrail';
import type { StepFrame } from '../../src/game/system';
import type { LostHud, StoryHud } from '../../src/story/beat';
import type { Chalk } from '../../src/story/lostName';

// Kit's chalk on the ground (S23): the dev hears of it from its first arrow.

const chalk: Chalk = { cells: [1, 2], arrows: [{ x: 0, z: 0, yaw: 0 }], ring: { x: 4, z: 0 } };
const seek = (onChalk: boolean): LostHud => ({ stage: 'seek', title: '', text: '', follow: '', gate: { x: 0, z: 0, label: '' }, onChalk, chalk });

test('while you walk along it the dev is asked, at once and then every few seconds; never off it, nor on the way back', () => {
  const onto = vi.fn();
  let lost: LostHud | undefined = seek(false);
  const t = new ChalkTrail(new THREE.Group(), () => ({ lost }) as StoryHud, onto);
  const run = (seconds: number): void => {
    for (let i = 0; i < seconds * 20; i++) t.step({ dt: 0.05, tp: { day: 3, phase: 'day', t: 100 } } as StepFrame);
  };
  run(5);
  expect(onto).not.toHaveBeenCalled();
  lost = seek(true);
  run(0.05);
  expect(onto).toHaveBeenCalledTimes(1);
  run(10);
  expect(onto.mock.calls.length).toBeGreaterThanOrEqual(3);
  expect(onto.mock.calls.length).toBeLessThanOrEqual(5);
  onto.mockClear();
  lost = { stage: 'call', title: '', text: '', gate: { x: 0, z: 0, label: '' }, chalk };
  run(5);
  lost = undefined;
  run(5);
  expect(onto).not.toHaveBeenCalled();
  t.dispose();
});

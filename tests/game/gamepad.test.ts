import { expect, test } from 'vitest';
import { Pad, stick, type MenuAction } from '../../src/game/gamepad';
import type { InputFrame } from '../../src/game/input';

const frame = (): InputFrame => ({ strafe: 0, forward: 0, lookDX: 0, lookDY: 0, sprint: false, crouch: false,
  interact: false, useHeld: false, journal: false, lantern: false, pause: false, pen: false });
const sample = (buttons: number[], axes = [0,0,0,0]) => ({
  buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: buttons.includes(i) })), axes,
});
const play = () => false;

test('a neutral pad never takes over the pointer. Diagonals and dead zones are radial', () => {
  const pad = new Pad();
  pad.read(sample([], [0.09,-.08,.07,-.05]), 100, play);
  expect(pad.claim()).toBe(false);
  expect(stick(.11, -.1)).toEqual([0,0]);
  expect(Math.hypot(...stick(-1, 1))).toBeCloseTo(1);
  expect(stick(Number.NaN, 0)).toEqual([0,0]);
  expect(stick(.59, 0)[0]).toBeCloseTo(.5);
});

test('latch short edges exactly once between ticks, with holds distinct from presses', () => {
  const pad = new Pad();
  pad.read(sample([0,2,3]), 100, play);
  pad.read(sample([2]), 116, play);
  expect(pad.claim()).toBe(true);
  expect(pad.mix(frame(), false)).toMatchObject({ jump: true, interact: true, useHeld: true, lantern: true });
  pad.read(sample([2]), 132, play);
  expect(pad.mix(frame(), false)).toMatchObject({ jump: false, interact: false, useHeld: true, lantern: false });
  pad.read(sample([0,1,6]), 148, play);
  const film = pad.mix(frame(), true);
  expect(film.skipHeld).toBe(true);
  expect(film.jump).toBeFalsy();
  expect(film.sprint).toBe(false);
  expect(film.useHeld).toBe(false);
});

test('look speed follows elapsed time and is bounded after a long stall', () => {
  function look(hz: number) {
    const p = new Pad();
    for (let i = 0; i <= hz; i++) p.read(sample([], [0,-1,1,0]), 100 + i * 1000 / hz, play);
    const result = p.mix(frame(), false);
    expect(result.forward).toBe(1);
    p.read(sample([], [0,0,1,0]), 20000, play);
    expect(p.mix(frame(), false).lookDX).toBeCloseTo(57.5);
    return result.lookDX;
  }
  expect(look(30)).toBeCloseTo(look(120));
});

test('menu buttons remain consumed across resume until released. Unplugging releases control', () => {
  const pad = new Pad();
  const actions: (MenuAction | undefined)[] = [];
  function menu(action?: MenuAction) { actions.push(action); return true; }
  pad.read(sample([], [0,1,0,0]), 100, menu);
  pad.read(sample([0]), 116, menu);
  expect(actions).toEqual(['down','ok']);
  pad.claim();
  pad.read(sample([0]), 132, play);
  expect(pad.mix(frame(), false)).toMatchObject({ jump: false, skipHeld: false });
  pad.read(sample([]), 148, play);
  pad.read(sample([0,9]), 164, play);
  expect(pad.mix(frame(), false)).toMatchObject({ jump: true, pause: true });
  pad.read(sample([2,6], [1,0,0,0]), 180, play);
  pad.disconnect();
  expect(pad.engaged).toBe(false);
  expect(pad.mix(frame(), false)).toEqual(frame());
});

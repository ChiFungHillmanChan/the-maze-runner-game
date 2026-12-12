import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { YARD_CENTRE } from '../../src/core/grid';
import { createWorld } from '../../src/core/world';
import { liveBoxSource, resolveCircle, type BoxSource } from '../../src/game/collision';
import { Locomotion } from '../../src/game/locomotion';
import { newPlayer, type MoveInput } from '../../src/game/player';
import { COURSE } from '../../src/people/runnerPlaces';
import { TestRun } from '../../src/people/runnerTest';
import { flyStep, startJump } from '../../src/game/jump';

const open: BoxSource = () => [];
const run: MoveInput = { forward: 1, strafe: 0, sprint: true, crouch: false, lookDX: 0, lookDY: 0 };
const rest = { ...run, forward: 0, sprint: false };
const wall: BoxSource = () => [{ line: 'x', minX: -50, maxX: 50, minZ: -5, maxZ: -4, moving: false }];
const rig = (hz = 60, boxes = open, top = false) => {
  const p = newPlayer(YARD_CENTRE), m = new Locomotion();
  const step = (input: MoveInput = run, dt = 1 / hz) => m.step(p, input, boxes, dt, 0.002, top, true);
  const play = (seconds: number, input: MoveInput = run) => {
    for (let i = 0; i < Math.round(seconds * hz); i++) step(input);
  };
  return { p, m, step, play };
};

test.each([30, 60, 120, 144])('same acceleration, stop distance, stamina and exact landing at %i Hz', hz => {
  const a = rig(hz);
  a.play(1);
  expect(-a.p.z).toBeCloseTo(5.78, 2);
  expect(a.m.speed).toBeCloseTo(7, 6);
  a.play(1, rest);
  expect(-a.p.z).toBeCloseTo(6.34, 2);
  const b = rig(hz);
  let landed = 0;
  for (let i = 0; i < 6 * hz; i++) {
    b.step({ ...run, jump: i % hz === 0 && i > 0 });
    if (b.m.landed) landed++;
  }
  expect(landed).toBe(5);
  expect(-b.p.z).toBeCloseTo(40.78, 2);
  expect(b.p.stamina).toBe(0);
  expect(b.p.winded).toBe(true);
  const f = startJump(b.p, run, true, true);
  for (let i = 0; i < hz; i++) flyStep(b.p, f, null, 1 / hz);
  expect(f.h).toBe(0);
  expect(f.t).toBe(1);
});

test('a sprint jump uses momentum and still costs effort after releasing Shift, without mid-air forward boost', () => {
  const { p, m, step, play } = rig();
  play(1);
  step({ ...run, jump: true });
  expect(m.flight?.peak).toBeCloseTo(0.635, 3);
  play(0.5, { ...rest, strafe: 1 });
  expect(p.stamina).toBeLessThan(0.75);
  expect(m.flight!.vx).toBeGreaterThan(0.8);
  expect(m.flight!.vx).toBeLessThanOrEqual(1.4);
  expect(Math.hypot(m.flight!.vx, m.flight!.vz)).toBeLessThanOrEqual(7.00001);
  expect(m.speed).toBe(0);
  const b = rig();
  b.step({ ...rest, jump: true });
  b.play(0.5);
  expect(b.p.z).toBe(0);
});

test('only a new press in the landing window buffers, cancelled on pause or placement', () => {
  for (const mode of ['late', 'early', 'pause', 'warp']) {
    const { p, m, step, play } = rig();
    step({ ...rest, jump: true });
    play(mode === 'early' ? 0.2 : 0.64, rest);
    step({ ...rest, jump: true });
    if (mode === 'pause') m.hold();
    if (mode === 'warp') p.z += 40;
    play(0.55, rest);
    expect(m.flight !== null).toBe(mode === 'late');
  }
});

test('top jumps charge one second up front, downgrading before takeoff when the bar is too low', () => {
  for (const [bar, cells] of [[1, 3], [1 / 6, 3], [0.16, 2], [0.1, 2]]) {
    const { p, m, step, play } = rig(60, open, true);
    p.stamina = bar;
    step({ ...run, jump: true });
    const left = bar - (cells === 3 ? 1 / 6 : 0);
    expect(p.stamina).toBeCloseTo(left, 6);
    play(59 / 60, rest);
    expect(m.landed).toBe(true);
    expect(-p.z).toBeCloseTo(cells * CONFIG.CELL, 5);
    expect(p.stamina).toBeCloseTo(left, 4);
  }
});

test('sprint contact slams once, sustained pressure is quiet and sliding keeps its tangent', () => {
  for (const [strafe, sprint] of [[0, true], [1, true], [0, false]] as const) {
    const { p, m, step } = rig(60, wall);
    let hits = 0, left = 0;
    for (let i = 0; i < 180; i++) {
      step({ ...run, strafe, sprint });
      if (m.impact) hits++;
      if (i === 90) left = p.stamina;
    }
    expect(hits).toBe(sprint && !strafe ? 1 : 0);
    expect(p.z).toBeCloseTo(-4 + CONFIG.PLAYER.radius, 6);
    if (strafe) expect(p.x).toBeGreaterThan(10);
    else {
      expect(p.stamina).toBe(left);
      expect(p.noisy).toBe(false);
    }
  }
});

test('a static corner pushes along the radial normal, leaving a true radius of clearance', () => {
  const box = { line: 'x' as const, minX: 0, maxX: 1, minZ: 0, maxZ: 1, moving: false };
  const r = resolveCircle(-0.15, -0.15, 0.35, [box]);
  expect(r.x).toBeCloseTo(r.z, 6);
  expect(Math.hypot(r.x, r.z)).toBeCloseTo(0.35, 6);
});

test('Mara still passes on two unfed bursts through three flags with an actual collision', () => {
  const { p, m, step } = rig(60, liveBoxSource(createWorld(1), { day: CONFIG.RUNNER_TEST.day, phase: 'day', t: 200 }, 1));
  Object.assign(p, { x: COURSE.startX - 1, z: COURSE.line, yaw: Math.PI / 2 });
  const testRun = new TestRun();
  let last = '', hits = 0;
  for (let i = 0; i < 27 * 60; i++) {
    step({ ...run, sprint: i < 350 || COURSE.wallX - p.x < 37 });
    if (m.impact) hits++;
    const event = testRun.step(p.x, p.z, m.impact, 1 / 60);
    if (event) last = event.kind;
    if (testRun.over) break;
  }
  expect(last).toBe('pass');
  expect(hits).toBe(1);
});

test('deceleration, change of stance and instant placement are never a slam', () => {
  const { p, m, step, play } = rig();
  play(1);
  step({ ...run, forward: -1 });
  expect(m.vz).toBeLessThan(0);
  expect(m.impact).toBe(false);
  p.z = 55;
  step(rest);
  expect(p.z).toBe(55);
  expect(m.speed).toBe(0);
  expect(m.impact).toBe(false);
  step({ ...rest, jump: true, crouch: true });
  expect(m.flight).not.toBeNull();
  expect(p.crouched).toBe(false);
});

test('a short room keeps the runner crouched when a full hop would hit the ceiling', () => {
  const { p, m } = rig();
  p.crouched = true;
  m.step(p, { ...rest, jump: true }, open, 1 / 60, 0, false, true, 2.2);
  expect(p.crouched).toBe(true);
  expect(m.flight).toBeNull();
  m.step(p, { ...rest, jump: true }, open, 1 / 60, 0, false, true, 3.1);
  expect(p.crouched).toBe(false);
  expect(m.flight).not.toBeNull();
});

test('turning a right angle carries momentum, a full turn brakes before reversing', () => {
  const { m, step, play } = rig();
  play(1);
  let bottom = m.speed;
  for (let i = 0; i < 30; i++) {
    step({ ...run, strafe: 1, forward: 0 });
    bottom = Math.min(m.speed, bottom);
  }
  expect(bottom / CONFIG.PLAYER.sprint).toBeGreaterThan(0.7);
  expect(bottom / CONFIG.PLAYER.sprint).toBeLessThan(0.85);
  step({ ...run, strafe: -1, forward: 0 });
  expect(m.vx).toBeGreaterThan(0);
});

test('a temporary loss of focus clears buttons without extending a jump or retaining ground motion', () => {
  const { p, m, play, step } = rig(144);
  play(1);
  m.hold();
  const z = p.z;
  step(rest, 0);
  expect(p.z).toBe(z);
  expect(m.speed).toBe(0);
  const stamina = p.stamina;
  for (let i = 0; i < 144 * 2; i++) { m.hold(); step(rest); }
  expect(p.stamina - stamina).toBeCloseTo(1 / 8, 5);
});

test('launching while pinned does not restart a stationary sprint or its noise', () => {
  const { p, m, step, play } = rig(60, wall);
  play(2);
  const left = p.stamina;
  step({ ...run, jump: true });
  play(0.5);
  expect(m.flight).not.toBeNull();
  expect(p.noisy).toBe(false);
  expect(p.stamina).toBeCloseTo(left, 6);
});

test('a stop against a wall mid-flight drops the blocked component without pushing on it for the rest of the hop', () => {
  const { p, m, step, play } = rig(60, wall);
  play(0.5);
  step({ ...run, jump: true });
  play(0.35);
  expect(m.flight?.vz).toBeCloseTo(0, 6);
  const left = p.stamina;
  play(0.2);
  expect(p.noisy).toBe(false);
  expect(p.stamina).toBeCloseTo(left, 6);
});

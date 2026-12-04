import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { EDGE_COUNT, MID, cellCenter, cellIdx, edgeBetween } from '../../src/core/grid';
import { staticBoxSource, type BoxSource } from '../../src/game/collision';
import { eyeHeight, followRules, lookOnly, newPlayer, stepPlayer, type MoveInput } from '../../src/game/player';
import { FREE_RULES, type StoryCtx } from '../../src/story/beat';
import { makeRescueBeats } from '../../src/story/beats/rescue';
import { newStory, type RescueState } from '../../src/story/state';

const r = CONFIG.PLAYER.radius;
/** The cell `dx` east and `dy` south of the grid's middle cell, whose centre is the world origin. */
const at = (dx: number, dy: number) => cellIdx(MID + dx, MID + dy);
const open: BoxSource = () => [];
const input = (o: Partial<MoveInput> = {}): MoveInput => ({
  forward: 0, strafe: 0, sprint: false, lookDX: 0, lookDY: 0, crouch: false, ...o,
});

describe('player', () => {
  test('newPlayer stands at the cell centre', () => {
    const c = at(-12, 5);
    const p = newPlayer(c);
    expect(p).toMatchObject({ yaw: 0, stamina: 1, noisy: false, winded: false, crouched: false });
    expect(p.x).toBeCloseTo(cellCenter(c).x);
    expect(p.z).toBeCloseTo(cellCenter(c).z);
  });

  test('walk and sprint speeds, stamina', () => {
    const p = newPlayer(at(0, 0));
    stepPlayer(p, input({ forward: 1 }), open, 1);
    expect(p.z).toBeCloseTo(-4);
    for (let i = 0; i < 65; i++) stepPlayer(p, input({ forward: 1, sprint: true }), open, 0.1);
    expect(p.stamina).toBeCloseTo(0, 1);
    expect(p.noisy).toBe(false); // out of stamina -> walking, quiet
    for (let i = 0; i < 90; i++) stepPlayer(p, input(), open, 0.1);
    expect(p.stamina).toBeCloseTo(1, 1);
  });

  test('sprinting moves at 7 m/s and is noisy; standing still with sprint held is not', () => {
    const p = newPlayer(at(0, 0));
    stepPlayer(p, input({ forward: 1, sprint: true }), open, 0.5);
    expect(p.z).toBeCloseTo(-3.5);
    expect(p.noisy).toBe(true);
    expect(p.stamina).toBeCloseTo(1 - 0.5 / 6);
    stepPlayer(p, input({ sprint: true }), open, 0.5);
    expect(p.noisy).toBe(false);
    expect(p.stamina).toBeCloseTo(1 - 0.5 / 6); // no drain, no regen yet
  });

  test('Shift held from a full bar: one 6 s sprint, then quiet walking while the bar refills (I1)', () => {
    const p = newPlayer(at(0, 0));
    const dt = 1 / 60;
    const noisyAt: number[] = [];
    for (let i = 0; i < 20 * 60; i++) {
      stepPlayer(p, input({ forward: 1, sprint: true }), open, dt);
      if (p.noisy) noisyAt.push((i + 1) * dt);
    }
    expect(noisyAt.length).toBeGreaterThan(0);
    expect(Math.max(...noisyAt)).toBeLessThanOrEqual(CONFIG.PLAYER.sprintSeconds + 2 * dt);
    expect(p.stamina).toBeCloseTo(1, 5); // 13 s of regen after the 1 s delay refills it
    expect(p.winded).toBe(true); // Shift never let go
  });

  test('a fed day sprints half as long again', () => {
    // A meal the day before (people/state sprintScaleOn) sets sprintScale; the bar drains over sprintSeconds × it.
    const dt = 1 / 60;
    const sprintFor = (scale?: number): number => {
      const p = newPlayer(at(0, 0));
      expect(p.sprintScale).toBe(1);
      if (scale !== undefined) p.sprintScale = scale;
      let last = 0;
      for (let i = 0; i < 20 * 60; i++) {
        stepPlayer(p, input({ forward: 1, sprint: true }), open, dt);
        if (p.noisy) last = (i + 1) * dt;
      }
      return last;
    };
    const plain = CONFIG.PLAYER.sprintSeconds, fed = plain * CONFIG.MEALS.sprintBonus;
    expect(fed).toBeCloseTo(9);
    expect(Math.abs(sprintFor() - plain)).toBeLessThanOrEqual(2 * dt);
    expect(Math.abs(sprintFor(CONFIG.MEALS.sprintBonus) - fed)).toBeLessThanOrEqual(2 * dt);
  });

  test('winded: letting go of Shift ends it, and a new sprint needs sprintResume stamina (I1)', () => {
    const P = CONFIG.PLAYER;
    expect(P.sprintResume).toBe(0.15);
    const p = newPlayer(at(0, 0));
    p.stamina = 0;
    stepPlayer(p, input({ forward: 1, sprint: true }), open, 0.1);
    expect(p.winded).toBe(true);
    expect(p.noisy).toBe(false);
    for (let i = 0; i < 40; i++) stepPlayer(p, input({ forward: 1, sprint: true }), open, 0.1); // 4 s: stamina 3/8
    expect(p.stamina).toBeGreaterThan(P.sprintResume);
    expect(p.noisy).toBe(false); // still winded: Shift was never let go
    stepPlayer(p, input({ forward: 1 }), open, 0.1);
    expect(p.winded).toBe(false);
    stepPlayer(p, input({ forward: 1, sprint: true }), open, 0.1);
    expect(p.noisy).toBe(true);
    expect(p.sinceSprint).toBe(0);

    // A tap of Shift on a near-empty bar makes no sprint, no noise and no regen reset.
    const q = newPlayer(at(0, 0));
    q.stamina = P.sprintResume - 0.01;
    q.sinceSprint = 5;
    stepPlayer(q, input({ forward: 1, sprint: true }), open, 0.1);
    expect(q.noisy).toBe(false);
    expect(q.sinceSprint).toBeCloseTo(5.1);
    expect(q.stamina).toBeGreaterThan(P.sprintResume - 0.01);
    // A sprint already going runs on below sprintResume, down to empty.
    const r2 = newPlayer(at(0, 0));
    r2.stamina = 0.2;
    stepPlayer(r2, input({ forward: 1, sprint: true }), open, 0.1);
    expect(r2.noisy).toBe(true);
    for (let i = 0; i < 12; i++) stepPlayer(r2, input({ forward: 1, sprint: true }), open, 0.1);
    expect(r2.stamina).toBe(0);
  });

  test('crouched walks slow and never sprints; Shift stands you up', () => {
    expect(CONFIG.CROUCH).toEqual({ walk: 1.8, eye: 1.0, ease: 0.2, huskProximity: 1.2, stepVolume: 0.35, stepInterval: 1.4 });
    const p = newPlayer(at(0, 0));
    stepPlayer(p, input({ crouch: true }), open, 1 / 60); // C, once: down
    expect(p.crouched).toBe(true);
    let z = p.z;
    stepPlayer(p, input({ forward: 1 }), open, 1);
    expect(z - p.z).toBeCloseTo(CONFIG.CROUCH.walk);
    expect(p).toMatchObject({ crouched: true, noisy: false });
    // Shift stands them up and sprints in the same step.
    z = p.z;
    stepPlayer(p, input({ forward: 1, sprint: true }), open, 0.5);
    expect(p.crouched).toBe(false);
    expect(z - p.z).toBeCloseTo(CONFIG.PLAYER.sprint * 0.5);
    expect(p.noisy).toBe(true);
    // A press with Shift held stands at once: crouched, you never sprint.
    stepPlayer(p, input({ forward: 1, sprint: true, crouch: true }), open, 0.1);
    expect(p).toMatchObject({ crouched: false, noisy: true });
    // Each press toggles; holding still crouched is quiet and keeps the crouch.
    stepPlayer(p, input({ crouch: true }), open, 1 / 60);
    expect(p.crouched).toBe(true);
    for (let i = 0; i < 30; i++) stepPlayer(p, input({ forward: 1 }), open, 1 / 60);
    expect(p).toMatchObject({ crouched: true, noisy: false });
    stepPlayer(p, input({ crouch: true }), open, 1 / 60);
    expect(p.crouched).toBe(false);
    z = p.z;
    stepPlayer(p, input({ forward: 1 }), open, 1);
    expect(z - p.z).toBeCloseTo(CONFIG.PLAYER.walk);
  });

  test('the eye eases down and back', () => {
    const stand = CONFIG.PLAYER.eye, { eye: low, ease } = CONFIG.CROUCH;
    let e = eyeHeight(stand, true, ease / 2);
    expect(e).toBeCloseTo((stand + low) / 2);
    e = eyeHeight(e, true, ease / 2);
    expect(e).toBeCloseTo(low);
    e = eyeHeight(e, true, 1);
    expect(e).toBe(low); // held there, never past it
    e = eyeHeight(e, false, ease / 4);
    expect(e).toBeCloseTo(low + (stand - low) / 4);
    e = eyeHeight(e, false, ease);
    expect(e).toBe(stand);
    expect(eyeHeight(stand, false, 0.5)).toBe(stand);
    expect(eyeHeight(1.3, true, 0)).toBe(1.3); // a paused frame holds it
  });

  test('regen waits for the 1 s delay after sprinting', () => {
    const p = newPlayer(at(0, 0));
    stepPlayer(p, input({ forward: 1, sprint: true }), open, 1);
    const s = p.stamina;
    stepPlayer(p, input(), open, 0.5);
    expect(p.stamina).toBeCloseTo(s);
    stepPlayer(p, input(), open, 0.5); // sinceSprint reaches 1
    stepPlayer(p, input(), open, 1);
    expect(p.stamina).toBeGreaterThan(s + 0.1);
  });

  test('diagonal input is not faster than walking', () => {
    const p = newPlayer(at(0, 0));
    stepPlayer(p, input({ forward: 1, strafe: 1 }), open, 1);
    expect(Math.hypot(p.x, p.z)).toBeCloseTo(4);
    expect(p.x).toBeGreaterThan(0);
    expect(p.z).toBeLessThan(0);
  });

  test('yaw turns movement; strafe goes right', () => {
    const p = newPlayer(at(0, 0));
    p.yaw = Math.PI / 2; // facing east
    stepPlayer(p, input({ forward: 1 }), open, 1);
    expect(p.x).toBeCloseTo(4);
    expect(p.z).toBeCloseTo(0);
    const q = newPlayer(at(0, 0));
    stepPlayer(q, input({ strafe: 1 }), open, 1);
    expect(q.x).toBeCloseTo(4);
    expect(q.z).toBeCloseTo(0);
  });

  test('look updates yaw and clamps pitch', () => {
    const p = newPlayer(at(0, 0));
    stepPlayer(p, input({ lookDX: 100, lookDY: -100 }), open, 0.016);
    expect(p.yaw).toBeCloseTo(0.22);
    expect(p.pitch).toBeCloseTo(0.22);
    stepPlayer(p, input({ lookDY: -10000 }), open, 0.016);
    expect(p.pitch).toBe(1.4);
    stepPlayer(p, input({ lookDY: 100000 }), open, 0.016);
    expect(p.pitch).toBe(-1.4);
    stepPlayer(p, input({ lookDX: 100 }), open, 0.016, 0.01);
    expect(p.yaw).toBeCloseTo(0.22 + 1);
  });

  test('lookOnly turns the view as a step does, and nothing else moves (the gun up at the exit)', () => {
    const p = newPlayer(at(0, 0)), q = newPlayer(at(0, 0));
    const frame = input({ forward: 1, crouch: true, sprint: true, lookDX: 10, lookDY: -20 });
    lookOnly(p, frame);
    stepPlayer(q, frame, open, 0.016);
    expect([p.x, p.z]).toEqual([newPlayer(at(0, 0)).x, newPlayer(at(0, 0)).z]);
    expect([p.yaw, p.pitch]).toEqual([q.yaw, q.pitch]);
    expect(p.yaw).toBeCloseTo(0.022);
    expect([p.crouched, p.stamina, p.noisy]).toEqual([false, 1, false]);
    lookOnly(p, input({ lookDY: 100000 }));
    expect(p.pitch).toBe(-1.4);
    lookOnly(p, input({ lookDX: 100 }), 0.01);
    expect(p.yaw).toBeCloseTo(0.022 + 1);
  });

  test('half pace and no sprint while helping Ivo', () => {
    // The rescue's own rules while Ivo is carried (C14), as the story hands them to Game, which hands them on here.
    const rescue = makeRescueBeats().find((b) => b.id === 'rescue')!;
    const rulesWith = (phase: RescueState['phase']) => ({
      ...FREE_RULES,
      ...rescue.rules!({ story: { ...newStory(), rescue: { day: 15, ivo: 0, cache: 0, slab: 0, phase } } } as unknown as StoryCtx),
    });
    expect(CONFIG.RESCUE.pace).toBe(0.5);
    const p = newPlayer(at(0, 0));
    expect(p).toMatchObject({ paceScale: 1, sprintAllowed: true });
    followRules(p, rulesWith('carried'));
    expect(p).toMatchObject({ paceScale: 0.5, sprintAllowed: false });
    stepPlayer(p, input({ forward: 1 }), open, 1);
    expect(p.z).toBeCloseTo(-CONFIG.PLAYER.walk * 0.5);
    // Shift held: still half a walk, quiet, and the bar keeps its stamina.
    const z = p.z;
    stepPlayer(p, input({ forward: 1, sprint: true }), open, 0.5);
    expect(p.z).toBeCloseTo(z - CONFIG.PLAYER.walk * 0.5 * 0.5);
    expect(p.noisy).toBe(false);
    expect(p.stamina).toBe(1);
    // Crouched, the crouch's walk at half pace.
    const crouched = newPlayer(at(0, 0));
    followRules(crouched, rulesWith('carried'));
    stepPlayer(crouched, input({ forward: 1, crouch: true }), open, 1);
    expect(crouched.z).toBeCloseTo(-CONFIG.CROUCH.walk * 0.5);
    // Settled in the cache, the rules let go: a full walk and a sprint again.
    followRules(p, rulesWith('cached'));
    expect(p).toMatchObject({ paceScale: 1, sprintAllowed: true });
    const before = p.z;
    stepPlayer(p, input({ forward: 1, sprint: true }), open, 0.5);
    expect(p.z).toBeCloseTo(before - CONFIG.PLAYER.sprint * 0.5);
    expect(p.noisy).toBe(true);
  });

  test('no tunnelling at max dt (Review Focus 1)', () => {
    const walls = new Uint8Array(EDGE_COUNT);
    walls[edgeBetween(at(0, 0), at(0, -1))] = 1;
    const p = newPlayer(at(0, 0));
    p.z = -1.2;
    for (let i = 0; i < 10; i++) stepPlayer(p, input({ forward: 1, sprint: true }), staticBoxSource(walls), 0.1);
    expect(p.z).toBeGreaterThan(-2 + 0.3 + r - 1e-6);
  });

  test('walls stop a long frame; sliding along a wall keeps moving', () => {
    const walls = new Uint8Array(EDGE_COUNT);
    walls[edgeBetween(at(0, 0), at(0, -1))] = 1;
    const p = newPlayer(at(0, 0));
    p.yaw = Math.PI / 4; // north-east into the wall
    p.z = -1.3;
    stepPlayer(p, input({ forward: 1 }), staticBoxSource(walls), 0.5);
    expect(p.z).toBeGreaterThan(-1.7 - 1e-6 + r - 1e-6);
    expect(p.x).toBeGreaterThan(1);
  });
});

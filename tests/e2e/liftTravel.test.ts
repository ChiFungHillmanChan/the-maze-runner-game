import { afterEach, expect, test, vi } from 'vitest';
import { rig, type Rig } from './gameRig';
import { below, goDown } from './flows';
import { tpAt } from '../../src/core/hours';
import { BOTTOM } from '../../src/story/cutBeds';
import { LIFT_OUT } from '../../src/story/lift';

let r: Rig;
afterEach(() => {
  vi.restoreAllMocks();
  r?.dispose();
});

test.each(['day', 'night'] as const)('%s: ride, walk to the first plate, stop to read, walk back and ride up', (phase) => {
  r = rig();
  const g = r.game;
  if (phase === 'night') {
    r.to(tpAt(1, '23:00'));
    // Press after the cut starts and release between rides. One continuous hold never skips the next scene.
    r.input.held = { get skipHeld() { return g.cutscene.filming(); } };
  }
  const step = g.night.step.bind(g.night);
  let steppedBelow = false;
  const hunt = vi.spyOn(g.night, 'step').mockImplementation((...args) => {
    if (below(r)) steppedBelow = true;
    return step(...args);
  });
  goDown(r);
  expect(r.scenes).toContain('liftDown');
  expect(g.cutscene.lastSkipped).toBe(phase === 'night');
  expect(g.lift.run.motion.at).toBe('bottom');
  expect(g.player).toMatchObject(BOTTOM);
  expect(steppedBelow).toBe(false);
  r.walk(0, 32);
  r.run(25);
  expect(g.lift.run.plate?.name).toBe('NPC_01');
  expect(g.night.caughtTonight).toBe(false);
  expect(r.ui.blackout.active).toBe(false);
  if (phase === 'day') {
    // A brief look in the light, then a still crouch beside the bed long enough to settle it again.
    r.input.next = { lantern: true };
    r.run(6);
    expect(g.night.lanternOn).toBe(true);
    r.input.next = { crouch: true };
    r.run(20);
    expect(g.player.crouched).toBe(true);
    expect(g.night.caughtTonight).toBe(false);
    r.input.next = { lantern: true, crouch: true };
    r.tick();
    expect(g.night.lanternOn).toBe(false);
  }
  r.walk(Math.PI, 32);
  r.run(3);
  expect(r.use()).toMatchObject({ use: 'liftUp' });
  r.passBlack();
  expect(r.until(() => g.cutscene.playingId === null && g.lift.run.motion.at === 'top', phase === 'day' ? 120 : 25)).toBe(true);
  expect(r.scenes).toContain('liftUp');
  expect(g.cutscene.lastSkipped).toBe(phase === 'night');
  expect(g.player).toMatchObject({ x: LIFT_OUT.x, z: LIFT_OUT.z });
  expect(steppedBelow).toBe(false);
  hunt.mockClear();
  r.tick();
  expect(hunt).toHaveBeenCalledOnce(); // the surface hunt resumes as soon as the player can move
  expect(g.clock.timePoint().phase).toBe(phase);
  expect(g.night.caughtTonight).toBe(false);
  expect(r.deaths).toEqual([]);
});

test('a wrong bedside call explains the name mistake separately from footstep noise', () => {
  r = rig();
  goDown(r);
  r.walk(0, 32);
  r.input.next = { crouch: true };
  r.run(3);
  const lift = r.game.lift.run;
  expect(lift.bedside).not.toBeNull();
  lift.calls.push({ ...lift.bedside!, right: false });
  r.tick();
  expect(r.ui.blackout.caption).toContain('That name woke the sleeper');
  r.black();
  expect(r.deaths).toHaveLength(1);
});

test('sprinting straight past the first sleeper in daylight still causes one catch and a rollback', () => {
  r = rig();
  goDown(r);
  r.input.held = { forward: 1, sprint: true };
  expect(r.until(() => r.ui.blackout.active, 40)).toBe(true);
  expect(r.game.night.caughtTonight).toBe(true);
  expect(r.ui.blackout.caption).toContain('A sleeper woke up');
  r.black();
  expect(r.deaths).toHaveLength(1);
  expect(r.deaths[0].ending).toBeNull();
});

import { expect, test } from 'vitest';
import { BASE_PROPS } from '../../src/core/baseLayout';
import { REMY, newRoster } from '../../src/people/roster';
import { LIFT_OUT } from '../../src/story/lift';
import { REMY_BY_FIRE, REMY_BY_LIFT, remySpot } from '../../src/story/remy';

// Beta 15e: Remy (NPC_10) restored stands in the base by day: by the campfire on the roster, by the lift waiting.

const DAY = { day: 3, phase: 'day' as const, t: 60 };

test('on the roster he stands by the campfire, facing it, outside its ring of seats; waiting or a reserve, by the lift', () => {
  const r = newRoster();
  expect(remySpot(r, DAY)).toBeNull();
  r.slots[3] = { who: REMY, since: 3 };
  expect(remySpot(r, DAY)).toBe(REMY_BY_FIRE);
  const fire = BASE_PROPS.find((p) => p.id === 'campfire')!;
  const d = Math.hypot(REMY_BY_FIRE.x - fire.x, REMY_BY_FIRE.z - fire.z);
  expect(d).toBeGreaterThan(3.2 + 0.5); // the people's fire ring is at 2.6 and 3.2 m
  const fx = Math.sin(REMY_BY_FIRE.yaw), fz = -Math.cos(REMY_BY_FIRE.yaw);
  expect(((fire.x - REMY_BY_FIRE.x) * fx + (fire.z - REMY_BY_FIRE.z) * fz) / d).toBeCloseTo(1, 6);
  const w = newRoster();
  w.waiting = REMY;
  expect(remySpot(w, DAY)).toBe(REMY_BY_LIFT);
  w.waiting = null;
  w.reserves.push(REMY);
  expect(remySpot(w, DAY)).toBe(REMY_BY_LIFT);
  expect(Math.hypot(REMY_BY_LIFT.x - LIFT_OUT.x, REMY_BY_LIFT.z - LIFT_OUT.z)).toBeLessThan(2.5);
  expect(REMY_BY_LIFT.x).toBeGreaterThan(LIFT_OUT.x); // east of the door: the newcomer and their finder wait to its west
});

test('not out at night: he is shown from dawn to dusk only', () => {
  const r = newRoster();
  r.slots[3] = { who: REMY, since: 3 };
  for (const phase of ['dawn', 'day', 'dusk'] as const) expect(remySpot(r, { ...DAY, phase })).not.toBeNull();
  expect(remySpot(r, { ...DAY, phase: 'night' })).toBeNull();
});

test('both spots stand clear of every solid thing in the base', () => {
  for (const s of [REMY_BY_FIRE, REMY_BY_LIFT]) {
    for (const p of BASE_PROPS) {
      if (!p.solid) continue;
      const hw = (p.turn ? p.d : p.w) / 2 + 0.4, hd = (p.turn ? p.w : p.d) / 2 + 0.4;
      expect(Math.abs(s.x - p.x) < hw && Math.abs(s.z - p.z) < hd, `${p.id}`).toBe(false);
    }
  }
});

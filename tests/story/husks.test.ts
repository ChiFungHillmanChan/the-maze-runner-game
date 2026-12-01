import { describe, expect, test } from 'vitest';
import { BASE_PROPS, BASE_SOLIDS } from '../../src/core/baseLayout';
import { HUSK_LOOKS, MAX_HUSKS, OWN_HUSK } from '../../src/people/husks';
import { cameFlag } from '../../src/people/lives';
import { livePeople, newPeople, setFlag, type PeopleState } from '../../src/people/state';
import type { StoryCtx, StoryCue, StoryInput } from '../../src/story/beat';
import { makeBeats } from '../../src/story/beats/index';
import { catchEnding, LOOK_PROMPT, TWENTY_FIRST, TWENTY_FIRST_LOOK, TWENTY_FIRST_REACH, twentyFirstSpot } from '../../src/story/husks';

// Stage 4 Task 7: your own Husk's touch (Stand-In since beta stage 01) and the twenty-first.

const FIRE = BASE_PROPS.find((p) => p.id === 'campfire')!;
/** Dusk begins 600 s into the cycle: 630 is dusk t 30. */
const DUSK_30 = 630;

const bothCame = (): PeopleState => {
  const p = livePeople(newPeople());
  setFlag(p, cameFlag('tove'), 18);
  setFlag(p, cameFlag('arlo'), 34);
  return p;
};

describe('catchEnding (Review Focus 4)', () => {
  test('your own Husk while you are not sprinting is Stand-In; everything else is no ending (a rollback)', () => {
    expect(catchEnding(OWN_HUSK, false)).toBe('double');
    expect(catchEnding(OWN_HUSK, true)).toBeNull();
    expect(catchEnding(13, false)).toBeNull();
    expect(catchEnding(null, false)).toBeNull();
  });
});

describe('the twenty-first and its spot', () => {
  test("it is Sol's Husk, 5.5 m from the fire, facing it, clear of the base, the same every time", () => {
    expect(TWENTY_FIRST).toBe(MAX_HUSKS + 1); // no Husk of a run's, nor debug H's first
    expect(TWENTY_FIRST_LOOK).toBe(HUSK_LOOKS.sol);
    const s = twentyFirstSpot();
    expect(Math.abs(Math.hypot(s.x - FIRE.x, s.z - FIRE.z) - 5.5)).toBeLessThanOrEqual(0.01);
    const fx = Math.sin(s.yaw), fz = -Math.cos(s.yaw);
    const d = Math.hypot(FIRE.x - s.x, FIRE.z - s.z);
    expect(Math.abs(fx - (FIRE.x - s.x) / d)).toBeLessThan(1e-6);
    expect(Math.abs(fz - (FIRE.z - s.z) / d)).toBeLessThan(1e-6);
    for (const b of BASE_SOLIDS) {
      const clear = s.x <= b.minX - 0.5 || s.x >= b.maxX + 0.5 || s.z <= b.minZ - 0.5 || s.z >= b.maxZ + 0.5;
      expect(clear, JSON.stringify(b)).toBe(true);
    }
    expect(twentyFirstSpot()).toEqual(s);
  });
});

test('registration: the twenty-first and the dusk count are retired with the old line (beta stage 01)', () => {
  const ids = makeBeats().map((b) => b.id);
  for (const gone of ['count', 'twentyfirst']) expect(ids).not.toContain(gone);
});

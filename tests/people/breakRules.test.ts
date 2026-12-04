import { describe, expect, test } from 'vitest';
import { breakable, lookOf, setBroken } from '../../src/people/breakables';
import {
  axeFor, breakToast, chargeBreak, mendAtDawn, mendDue, mendToast, newStrikes, ramHits, strike, witnesses,
} from '../../src/people/breakRules';
import { npcDef, type NpcId } from '../../src/people/cast';
import { coverOf } from '../../src/people/cover';
import { killNpc } from '../../src/people/lives';
import type { NpcPose } from '../../src/people/routine';
import { livePeople, newPeople, setFlag } from '../../src/people/state';

// The rules of breaking (stage 8, Task 4): strikes, who sees, the trust cost and its toast, the axes, the ram and Ewan's mend.

const pose = (id: NpcId, x: number, z: number, o: Partial<NpcPose> = {}): NpcPose =>
  ({ id, x, z, yaw: 0, gait: 'still', speed: 0, activity: 'work', place: 'pen', onStage: true, ...o });
const start = (id: NpcId): number => npcDef(id).trustStart;
const less = (id: NpcId, n: number): number => Math.max(0, Math.min(100, start(id) - n));

describe('strike', () => {
  const run = (hits: [string, number][]): boolean[] => {
    const c = newStrikes();
    return hits.map(([id, t]) => strike(c, id, t, 3));
  };

  test('three counted strikes break it', () => {
    expect(run([['a', 0], ['a', 0.5], ['a', 1.0]])).toEqual([false, false, true]);
  });

  test('one too soon is not counted', () => {
    expect(run([['a', 0], ['a', 0.1], ['a', 0.5], ['a', 1.0]])).toEqual([false, false, false, true]);
  });

  test('another piece starts the count again', () => {
    const c = newStrikes();
    strike(c, 'a', 0, 3);
    strike(c, 'a', 0.5, 3);
    strike(c, 'b', 0.9, 3);
    strike(c, 'a', 1.3, 3);
    expect(c).toMatchObject({ id: 'a', hits: 1 });
  });

  test('the count forgets after 8 s', () => {
    const c = newStrikes();
    strike(c, 'a', 0, 3);
    strike(c, 'a', 0.5, 3);
    strike(c, 'a', 9.0, 3);
    expect(c.hits).toBe(1);
  });
});

describe('witnesses', () => {
  const player = { x: 38, z: -11, crouched: false };
  const cover = coverOf(newPeople().beds);

  test('Cass at work 4 m off sees you', () => {
    expect(witnesses([pose('cass', 38, -7)], player, cover)).toEqual(['cass']);
  });

  test('asleep, or off stage, she sees nothing', () => {
    expect(witnesses([pose('cass', 38, -7, { activity: 'sleep' })], player, cover)).toEqual([]);
    expect(witnesses([pose('cass', 38, -7, { onStage: false })], player, cover)).toEqual([]);
  });

  test('11 m off she does not see you', () => {
    expect(witnesses([pose('cass', 38, 0)], player, cover)).toEqual([]);
  });
});

describe('chargeBreak', () => {
  test('owners lose smash, others who saw lose rule once a day', () => {
    const st = livePeople(newPeople());
    const news = chargeBreak(st, breakable('door.hut3'), 5, ['cass', 'ivo'], null);
    expect(news).toEqual({ owners: ['ivo', 'oren', 'ewan'], seen: ['cass'] });
    for (const id of ['ivo', 'oren', 'ewan'] as const) expect(st.trust[id], id).toBe(less(id, 8));
    expect(st.trust.oren).toBe(0);
    expect(st.trust.cass).toBe(less('cass', 4));

    const news2 = chargeBreak(st, breakable('door.cookhouse'), 5, ['cass'], null);
    expect(news2.owners).toEqual(['tamsin']);
    expect(st.trust.cass).toBe(less('cass', 4));
    expect(st.trust.tamsin).toBe(less('tamsin', 8));
  });

  test('a newcomer who has come is an owner too', () => {
    const st = livePeople(newPeople());
    setFlag(st, 'came.tove', 3);
    expect(chargeBreak(st, breakable('door.cookhouse'), 5, [], null).owners).toEqual(['tamsin', 'tove']);
  });

  test('the axe-holder never pays for their own swing', () => {
    const st = livePeople(newPeople());
    chargeBreak(st, breakable('pen.gate'), 5, ['bram'], 'bram');
    expect(st.trust.bram).toBe(start('bram'));
  });
});

describe('breakToast', () => {
  test('by each breaker', () => {
    expect(breakToast(breakable('door.hut3'), 'you', { owners: ['ivo', 'oren', 'ewan'], seen: ['cass'] }))
      .toBe("You broke the door of hut 3. Ivo, Oren and Ewan won't thank you for it. Cass saw you.");
    expect(breakToast(breakable('pen.gate'), 'fire', { owners: ['fen'], seen: [] }))
      .toBe("You set the pen gate alight. Fen won't thank you for it.");
    expect(breakToast(breakable('pen.gate'), 'axe', { owners: ['fen', 'arlo'], seen: [] }, 'bram'))
      .toBe("Bram broke the pen gate for you. Fen and Arlo won't thank you for it.");
    expect(breakToast(breakable('pen.west'), 'truck', { owners: [], seen: [] })).toBe("The truck went through the pen's west fence.");
  });
});

describe('axeFor', () => {
  const gate = breakable('pen.gate');
  const bram = (o: Partial<NpcPose> = {}): NpcPose => pose('bram', 38, -5.57, o);
  const onlyBram = (id: NpcId): boolean => id === 'bram';

  test('Bram, once he remembers, in reach and awake', () => {
    const s = newPeople();
    expect(axeFor([bram()], s, gate, 10, onlyBram)).toBe('bram');
    expect(axeFor([bram()], s, gate, 10, () => false)).toBeNull();
    expect(axeFor([bram({ activity: 'sleep' })], s, gate, 10, onlyBram)).toBeNull();
    expect(axeFor([pose('bram', 38, 4.5)], s, gate, 10, onlyBram)).toBeNull();
  });

  test('both remembered and in reach: Bram first', () => {
    expect(axeFor([pose('cass', 38, -7), bram()], newPeople(), gate, 10, () => true)).toBe('bram');
  });

  test('no axe breaks into a home, and the dead swing nothing', () => {
    expect(axeFor([bram()], newPeople(), breakable('door.healer'), 10, () => true)).toBeNull();
    const s = newPeople();
    killNpc(s, 'bram', 9);
    expect(axeFor([bram()], s, gate, 10, onlyBram)).toBeNull();
  });
});

describe('ramHits', () => {
  test('what a truck touches, once', () => {
    expect(ramHits(38, -12.5, 1, {}).map((b) => b.id)).toEqual(['pen.gate']);
    expect(ramHits(-42, 12.5, 1, {}).map((b) => b.id)).toEqual(['door.healer']);
    expect(ramHits(0, 0, 3, {})).toEqual([]);
    expect(ramHits(38, -12.5, 1, { 'broke.pen.gate': 4 })).toEqual([]);
  });
});

describe("Ewan's mend", () => {
  test('the day after it broke, for a log', () => {
    const s = newPeople();
    setBroken(s, 'pen.gate', 5, 'broken');
    expect(mendDue(s, 5)).toBeNull();
    expect(mendDue(s, 6)?.id).toBe('pen.gate');
    expect(mendAtDawn(s, 5)).toBeNull();
    expect(s.stores.logs).toBe(4);
    expect(mendAtDawn(s, 6)?.id).toBe('pen.gate');
    expect(lookOf(s.story.flags, 'pen.gate')).toBe('intact');
    expect(s.stores.logs).toBe(3);
    expect(s.story.flags['ewan.mended']).toBe(6);
  });

  test('one a dawn, ties in BASE_BREAKABLES order', () => {
    const s = newPeople();
    setBroken(s, 'door.healer', 3, 'burnt');
    setBroken(s, 'pen.gate', 3, 'broken');
    expect(mendAtDawn(s, 4)?.id).toBe('pen.gate');
    expect(mendAtDawn(s, 5)?.id).toBe('door.healer');
    expect(mendAtDawn(s, 6)).toBeNull();
  });

  test('no logs, or no Ewan, and nothing is mended', () => {
    const s = newPeople();
    setBroken(s, 'pen.gate', 3, 'broken');
    s.stores.logs = 0;
    expect(mendAtDawn(s, 6)).toBeNull();
    expect(lookOf(s.story.flags, 'pen.gate')).toBe('broken');

    const t = newPeople();
    setBroken(t, 'pen.gate', 3, 'broken');
    killNpc(t, 'ewan', 2);
    const before = structuredClone(t);
    expect(mendAtDawn(t, 6)).toBeNull();
    expect(t).toEqual(before);
  });

  test('the toast', () => {
    expect(mendToast(breakable('pen.gate'))).toBe('Ewan mended the pen gate overnight.');
  });
});

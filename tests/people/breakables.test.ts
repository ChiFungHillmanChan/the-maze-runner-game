import { describe, expect, test } from 'vitest';
import {
  BASE_BREAKABLES, BREAK_RULES, breakable, brokeFlag, burntFlag, canBreak, clearBroken, lookOf, setBroken,
} from '../../src/people/breakables';
import { isFlagName, newPeople } from '../../src/people/state';

// The base's breakable pieces (stage 8, Task 1): their ids, kinds, owners and places, and their broken state as flags.

const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-9;
const expectNear = (got: Record<string, number>, want: Record<string, number>): void => {
  for (const [k, v] of Object.entries(want)) expect(near(got[k], v), `${k}: ${got[k]} vs ${v}`).toBe(true);
};

describe('the pieces', () => {
  test('fourteen, in BASE_PROPS order', () => {
    expect(BASE_BREAKABLES.map((b) => b.id)).toEqual([
      'door.charthouse', 'pen.gate', 'pen.west', 'pen.east', 'door.belltower', 'door.hut1', 'door.hut2', 'door.hut3', 'door.hut4',
      'door.hut5', 'door.hut6', 'door.cookhouse', 'door.healer', 'door.workshop',
    ]);
  });

  test('every id makes good flag names, and so does the wreck', () => {
    for (const id of [...BASE_BREAKABLES.map((b) => b.id), 'wreck']) {
      expect(isFlagName(brokeFlag(id)), id).toBe(true);
      expect(isFlagName(burntFlag(id)), id).toBe(true);
    }
  });

  test('kinds', () => {
    expect(breakable('pen.gate').kind).toBe('gate');
    expect(breakable('pen.west').kind).toBe('fence');
    expect(breakable('pen.east').kind).toBe('fence');
    for (const b of BASE_BREAKABLES.filter((q) => q.id.startsWith('door.'))) expect(b.kind, b.id).toBe('house');
  });

  test('owners: whoever works or sleeps there, in cast order', () => {
    for (const id of ['pen.gate', 'pen.west', 'pen.east']) expect(breakable(id).owners).toEqual(['fen', 'arlo']);
    expect(breakable('door.hut1').owners).toEqual(['rook', 'pell', 'kit']);
    expect(breakable('door.hut3').owners).toEqual(['ivo', 'oren', 'ewan']);
    expect(breakable('door.workshop').owners).toEqual(['ewan', 'lio', 'hollis']);
    expect(breakable('door.charthouse').owners).toEqual(['rook', 'pell']);
    expect(breakable('door.belltower').owners).toEqual(['kit']);
    expect(breakable('door.healer').owners).toEqual(['mara']); // the clinic is Mara's in the beta (§7.8)
    expect(breakable('door.cookhouse').owners).toEqual(['tamsin', 'tove']);
  });

  test('names', () => {
    expect(breakable('pen.gate').name).toBe('the pen gate');
    expect(breakable('pen.west').name).toBe("the pen's west fence");
    expect(breakable('pen.east').name).toBe("the pen's east fence");
    expect(breakable('door.charthouse').name).toBe('the Chart House door');
    expect(breakable('door.belltower').name).toBe('the bell tower door');
    expect(breakable('door.hut4').name).toBe('the door of hut 4');
    expect(breakable('door.cookhouse').name).toBe('the cookhouse door');
    expect(breakable('door.healer').name).toBe("the healer's door");
    expect(breakable('door.workshop').name).toBe('the workshop door');
  });

  test('places', () => {
    const gate = breakable('pen.gate');
    expectNear(gate.at, { x: 38, z: -12.57 });
    expectNear({ ...gate.spot }, { x: 38, z: -11.57, yaw: 0 });
    const { minX, maxX, minZ, maxZ } = gate.box;
    expectNear({ minX, maxX, minZ, maxZ }, { minX: 36.8, maxX: 39.2, minZ: -12.87, maxZ: -12.07 });
    expect(gate.reach).toBe(2.2);
    expectNear({ x: breakable('pen.west').at.x }, { x: 33.435 });
    expectNear({ x: breakable('pen.east').at.x }, { x: 42.565 });
    const healer = breakable('door.healer');
    expectNear(healer.at, { x: -42, z: 12.5 });
    expectNear({ ...healer.spot }, { x: -42, z: 11.3, yaw: Math.PI });
    expect(healer.reach).toBe(2.0);
    const hut3 = breakable('door.hut3');
    expectNear(hut3.at, { x: 17.75, z: 48 });
    expectNear({ ...hut3.spot }, { x: 16.55, z: 48, yaw: Math.PI / 2 });
  });

  test('an id there is not throws a RangeError', () => {
    expect(() => breakable('nope')).toThrow(RangeError);
  });
});

describe('the rules', () => {
  test('canBreak', () => {
    expect(canBreak('house', 'axe')).toBe(false);
    expect(canBreak('wreck', 'truck')).toBe(false);
    expect(canBreak('house', 'you')).toBe(true);
    expect(canBreak('fence', 'fire')).toBe(true);
    expect(canBreak('gate', 'truck')).toBe(true);
  });

  test("stage 6's root wall only burns, and no base piece is one", () => {
    expect(canBreak('root', 'fire')).toBe(true);
    expect(canBreak('root', 'axe')).toBe(false);
    expect(canBreak('root', 'truck')).toBe(false);
    expect(BREAK_RULES.root).toEqual({ strikes: 0, axe: false, fire: true, truck: false, mend: false });
    expect(BASE_BREAKABLES.some((b) => b.kind === 'root')).toBe(false);
  });

  test('the strikes by hand, and who mends', () => {
    expect([BREAK_RULES.fence.strikes, BREAK_RULES.gate.strikes, BREAK_RULES.house.strikes, BREAK_RULES.wreck.strikes]).toEqual([3, 5, 8, 6]);
    expect(BREAK_RULES.wreck.mend).toBe(false);
    expect(BREAK_RULES.house.mend).toBe(true);
  });
});

describe('the flags', () => {
  test('broken, burnt, and mended', () => {
    const s = newPeople();
    expect(lookOf(s.story.flags, 'pen.gate')).toBe('intact');
    setBroken(s, 'pen.gate', 5, 'broken');
    expect(lookOf(s.story.flags, 'pen.gate')).toBe('broken');
    expect(s.story.flags['broke.pen.gate']).toBe(5);
    setBroken(s, 'pen.gate', 5, 'burnt');
    expect(s.story.flags['burnt.pen.gate']).toBe(5);
    expect(lookOf(s.story.flags, 'pen.gate')).toBe('burnt');
    clearBroken(s, 'pen.gate');
    expect(s.story.flags['broke.pen.gate']).toBeUndefined();
    expect(s.story.flags['burnt.pen.gate']).toBeUndefined();
    expect(lookOf(s.story.flags, 'pen.gate')).toBe('intact');
  });
});

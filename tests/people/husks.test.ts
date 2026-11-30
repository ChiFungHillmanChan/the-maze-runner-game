import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { createWorld, type World } from '../../src/core/world';
import { CAST } from '../../src/people/cast';
import {
  ALL_HUSKS, HUSK_COUNT, HUSK_HOLDS, HUSK_LOOKS, HUSK_OWNERS, NO_LOOK, OWN_HUSK, huskHomes, huskIdsOut, huskLook, huskOf, ownerOf, readOwners,
  type HuskOwner,
} from '../../src/people/husks';
import { cameFlag } from '../../src/people/lives';
import { newPeople, setFlag } from '../../src/people/state';

const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i);

describe('owners and ids', () => {
  test('twenty: you, then the cast in order, no one twice', () => {
    expect(HUSK_COUNT).toBe(20);
    expect(HUSK_OWNERS).toHaveLength(HUSK_COUNT);
    expect(HUSK_COUNT).toBe(CAST.length + 1);
    expect(HUSK_OWNERS[0]).toBe('you');
    expect(HUSK_OWNERS[19]).toBe('hollis');
    expect(new Set(HUSK_OWNERS).size).toBe(HUSK_COUNT);
    expect(HUSK_OWNERS.slice(1)).toEqual(CAST.map((d) => d.id));
    expect(ALL_HUSKS).toEqual(range(20));
    expect(OWN_HUSK).toBe(0);
  });

  test('huskOf and ownerOf', () => {
    expect([huskOf('you'), huskOf('sol'), huskOf('tove'), huskOf('arlo'), huskOf('hollis')]).toEqual([0, 13, 17, 18, 19]);
    expect(() => huskOf('nobody' as HuskOwner)).toThrow(RangeError);
    expect(ownerOf(13)).toBe('sol');
    expect(ownerOf(0)).toBe('you');
    for (const id of [20, -1, 1.5]) expect(ownerOf(id), String(id)).toBeNull();
    for (const id of ALL_HUSKS) expect(huskOf(ownerOf(id)!)).toBe(id);
  });
});

describe('looks', () => {
  const RAGS: Record<HuskOwner, number> = {
    you: 0xd8d2c4, rook: 0x2f3b63, mara: 0xe05a1a, ivo: 0x2c5fa8, cass: 0xb3221c, oren: 0x1b1b1e, pell: 0xc23b6e, juno: 0x7fb7d9,
    wren: 0x6f8f3a, arlo: 0x4f9a7a, bram: 0x4d6b2e, tamsin: 0xf2efe6, ewan: 0xf08c00, fen: 0x8a6a4a, kit: 0x9b3fb5, sol: 0xbfe6a8,
    dace: 0x1f8a80, lio: 0x5a2d82, tove: 0xe8c547, hollis: 0x7a4a2a,
  };

  test("every owner has the table's rag, and a size from their body", () => {
    expect(Object.keys(HUSK_LOOKS).sort()).toEqual([...HUSK_OWNERS].sort());
    for (const o of HUSK_OWNERS) {
      const look = HUSK_LOOKS[o];
      expect(look.rag, o).toBe(RAGS[o]);
      const body = o === 'you' ? null : CAST.find((d) => d.id === o)!.body;
      const size = body === null ? 0.98 : body.endsWith('_Male') ? 1.02 : body.endsWith('_Female') ? 0.95 : NaN;
      expect(look.size, o).toBe(size);
      expect(look.size, o).toBeGreaterThanOrEqual(0.92);
      expect(look.size, o).toBeLessThanOrEqual(1.04);
    }
  });

  test('the twenty rags are distinct, every pair at least 40 apart in RGB', () => {
    const rgb = (v: number) => [(v >> 16) & 255, (v >> 8) & 255, v & 255];
    const rags = HUSK_OWNERS.map((o) => HUSK_LOOKS[o].rag);
    expect(new Set(rags).size).toBe(20);
    for (let i = 0; i < rags.length; i++) {
      for (let j = i + 1; j < rags.length; j++) {
        const [a, b] = [rgb(rags[i]), rgb(rags[j])];
        expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), `${HUSK_OWNERS[i]} and ${HUSK_OWNERS[j]}`).toBeGreaterThanOrEqual(40);
      }
    }
  });

  test('huskLook by id, and NO_LOOK for no owner', () => {
    expect(huskLook(13)).toBe(HUSK_LOOKS.sol);
    expect(huskLook(0)).toBe(HUSK_LOOKS.you);
    expect(huskLook(20)).toBe(NO_LOOK);
    expect(NO_LOOK).toEqual({ rag: 0x5e5a52, size: 1 });
  });
});

describe('homes', () => {
  const worlds = new Map<number, World>();
  const worldOf = (seed: number): World => {
    let w = worlds.get(seed);
    if (!w) worlds.set(seed, (w = createWorld(seed)));
    return w;
  };
  const per = CONFIG.HUSKS.perZone;

  test.each([1, 2, 3])('seed %i: twenty distinct burrows, Husk i in zone i % 6, the same every time', (seed) => {
    const world = worldOf(seed);
    const homes = huskHomes(world);
    expect(homes).toHaveLength(20);
    expect(new Set(homes).size).toBe(20);
    homes.forEach((cell, i) => {
      expect(world.burrows, `home ${i}`).toContain(cell);
      expect(world.burrows.slice((i % 6) * per, (i % 6 + 1) * per), `home ${i}`).toContain(cell);
    });
    expect(huskHomes(world)).toEqual(homes);
    expect(huskHomes({ seed: world.seed, burrows: [...world.burrows] })).toEqual(homes);
  });
});

describe('who walks (Review Focus 3)', () => {
  test('eighteen on the first nights: yours, and everyone but the two newcomers', () => {
    const out = huskIdsOut(newPeople(), 1);
    expect(out).toEqual([...range(17), 19]);
    expect(out).toHaveLength(18);
  });

  test("Tove's Husk walks from the day she came, not before", () => {
    const p = newPeople();
    setFlag(p, cameFlag('tove'), 12);
    expect(huskIdsOut(p, 12)).toContain(17);
    expect(huskIdsOut(p, 12)).toHaveLength(19);
    expect(huskIdsOut(p, 11)).not.toContain(17);
  });

  test('all twenty once Tove and Arlo have both come', () => {
    const p = newPeople();
    setFlag(p, cameFlag('tove'), 20);
    setFlag(p, cameFlag('arlo'), 36);
    expect(huskIdsOut(p, 36)).toEqual(range(20));
    expect(huskIdsOut(p, 40)).toEqual(range(20));
    expect(huskIdsOut(p, 35)).toEqual(range(19).filter((i) => i !== 18).concat(19));
  });
});

// Spec 6.2: "Their most important memory stays inside their Husk. They get it back only when their Husk is shot at the
// exit." And 2: every one of the twenty has a story, and what their Husk holds is a part of it (review SP-3).
describe('what each Husk holds', () => {
  test('one line for each of the twenty, and for nobody else', () => {
    expect(Object.keys(HUSK_HOLDS).sort()).toEqual([...HUSK_OWNERS].sort());
    expect(new Set(Object.values(HUSK_HOLDS)).size).toBe(HUSK_COUNT);
  });

  test.each(HUSK_OWNERS.map((o) => [o, HUSK_HOLDS[o]] as const))("%s's is one sentence in their own words, short enough to read", (_owner, line) => {
    expect(line).toMatch(/^[A-Z]/);
    expect(line).toMatch(/\b(I|my|me)\b/i);
    // One sentence: its only full stop, question mark or exclamation mark is its last character.
    expect(line.match(/[.?!]/g)).toEqual(['.']);
    expect(line.endsWith('.')).toBe(true);
    expect(line).not.toMatch(/[;:\u2014\u2013]/);
    expect(line.length).toBeGreaterThanOrEqual(40);
    expect(line.length).toBeLessThanOrEqual(110);
  });

  test('none says a word the player never reads, and none is spelt the American way', () => {
    for (const line of Object.values(HUSK_HOLDS)) {
      expect(line).not.toMatch(/runner|cage|glade|maker|husk/i);
      expect(line).not.toMatch(/\b(color|favorite|neighbor|gray|honor|center|theater|traveled|mom)\b/i);
    }
  });

  // Spec 8: the clues to Mara's real name "appear" only "after ending 9 is in the book", and "None of these appear on a
  // first play, so nobody can guess the password from the start (owner)". A Husk shot at the exit is a first play's to
  // see, so no line says the name: hers tells the rescue (6.3: "the last rescue, when she left a teammate behind").
  test("no Husk's line says Mara's real name", () => {
    for (const [owner, line] of Object.entries(HUSK_HOLDS)) expect(line, owner).not.toMatch(/lena/i);
    expect(HUSK_HOLDS.mara).not.toMatch(/\bname\b/i);
  });

  test('the four secrets told nowhere else are in their lines (spec 6.3, 6.4)', () => {
    // Mara was a mountain rescuer who left a teammate behind to save herself, and does not want to be that person again.
    expect(HUSK_HOLDS.mara).toMatch(/last mountain rescue/);
    expect(HUSK_HOLDS.mara).toMatch(/left a teammate behind to save myself/);
    expect(HUSK_HOLDS.mara).toMatch(/never want to be that person again/);
    // Rook's school was torn down, and he fears nothing he knew is left outside.
    expect(HUSK_HOLDS.rook).toMatch(/school/);
    expect(HUSK_HOLDS.rook).toMatch(/tear|torn/);
    expect(HUSK_HOLDS.rook).toMatch(/afraid/);
    expect(HUSK_HOLDS.rook).toMatch(/nothing I knew is left/);
    // Wren tended a garden maze: the one where a child was lost.
    expect(HUSK_HOLDS.wren).toMatch(/garden maze/);
    expect(HUSK_HOLDS.wren).toMatch(/child was lost/);
    // Cass could not reach a fire in time; she fears fire and goes in anyway.
    expect(HUSK_HOLDS.cass).toMatch(/fire/);
    expect(HUSK_HOLDS.cass).toMatch(/in time/);
    expect(HUSK_HOLDS.cass).toMatch(/frighten|afraid/);
    expect(HUSK_HOLDS.cass).toMatch(/still go in/);
  });

  test('each of the others says what the table says its Husk holds', () => {
    const KEY: Record<Exclude<HuskOwner, 'you' | 'mara' | 'rook' | 'wren' | 'cass'>, RegExp> = {
      ivo: /letter.*never delivered/, oren: /empty tower block/, pell: /last land I ever surveyed/, juno: /last patient/,
      bram: /father taught me the axe/, tamsin: /café's last day/, ewan: /first house I ever built/, fen: /lost my dog/,
      kit: /summit/, sol: /chose to forget/, dace: /recorded.*never.*play/, lio: /last night bus/, tove: /last delivery/,
      arlo: /last exam/, hollis: /brought the gun/,
    };
    for (const [owner, re] of Object.entries(KEY)) expect(HUSK_HOLDS[owner as HuskOwner], owner).toMatch(re);
  });

  test("your own line keeps ending 11's secret: nothing of who you were, your work or your name", () => {
    expect(HUSK_HOLDS.you).not.toMatch(/shop|bicycle|bike|river|rain|road|name|work|job/i);
  });

  test('readOwners keeps the owners there are, each once, in Husk order, from anything stored', () => {
    expect(readOwners(['cass', 'you', 'cass', 'nobody', 3, null, 'rook'])).toEqual(['you', 'rook', 'cass']);
    expect(readOwners(undefined)).toEqual([]);
    expect(readOwners('cass')).toEqual([]);
    expect(readOwners({ 0: 'cass' })).toEqual([]);
  });
});

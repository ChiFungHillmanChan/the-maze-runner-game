import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { createWorld, type World } from '../../src/core/world';
import { CAST } from '../../src/people/cast';
import {
  ALL_HUSKS, ALL_OWNERS, HUSK_COUNT, HUSK_HOLDS, HUSK_LOOKS, HUSK_OWNERS, MAX_HUSKS, NO_LOOK, OWN_HUSK, deletedFlag, huskHomes, huskIdsOut,
  huskLook, huskOf, nameIdOf, ownerOf, plateOf, readOwners, rescuedFlag, type HuskOwner,
} from '../../src/people/husks';
import { newPeople, setFlag } from '../../src/people/state';

const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i);

describe('owners and ids (beta §7.6, §8.5)', () => {
  test('ten, NPC_01 to NPC_10: the nine cut before the test, then your previous version', () => {
    expect(HUSK_COUNT).toBe(10);
    expect(HUSK_OWNERS).toEqual(['ivo', 'cass', 'oren', 'juno', 'bram', 'ewan', 'fen', 'wren', 'arlo', 'you']);
    expect(ALL_HUSKS).toEqual(range(10));
    expect(OWN_HUSK).toBe(9);
    expect(MAX_HUSKS).toBe(20);
    expect(ALL_OWNERS).toEqual(['you', ...CAST.map((d) => d.id)]);
  });

  test('plates: NPC_ and the id plus one, two digits', () => {
    expect([plateOf(0), plateOf(3), plateOf(9), plateOf(10), plateOf(19)]).toEqual(['NPC_01', 'NPC_04', 'NPC_10', 'NPC_11', 'NPC_20']);
  });

  test('huskOf and ownerOf, with the people cut this run past the ten', () => {
    expect([huskOf('ivo'), huskOf('juno'), huskOf('arlo'), huskOf('you')]).toEqual([0, 3, 8, 9]);
    expect(() => huskOf('nobody' as HuskOwner)).toThrow(RangeError);
    expect(() => huskOf('pell')).toThrow(RangeError);
    expect(huskOf('pell', ['kit', 'pell'])).toBe(11);
    expect(ownerOf(4)).toBe('bram');
    expect(ownerOf(9)).toBe('you');
    expect(ownerOf(10)).toBeNull();
    expect(ownerOf(10, ['kit'])).toBe('kit');
    for (const id of [20, -1, 1.5]) expect(ownerOf(id, ['kit']), String(id)).toBeNull();
    for (const id of ALL_HUSKS) expect(huskOf(ownerOf(id)!)).toBe(id);
  });

  test('the names-book id: Remy for NPC_10, else the owner; the flags stages 07 and 10 set', () => {
    expect(nameIdOf('you')).toBe('remy');
    expect(nameIdOf('juno')).toBe('juno');
    expect(rescuedFlag('you')).toBe('rescued.remy');
    expect(deletedFlag('wren')).toBe('deleted.wren');
  });
});

describe('looks', () => {
  const RAGS: Record<HuskOwner, number> = {
    you: 0xd8d2c4, rook: 0x2f3b63, mara: 0xe05a1a, ivo: 0x2c5fa8, cass: 0xb3221c, oren: 0x1b1b1e, pell: 0xc23b6e, juno: 0x7fb7d9,
    wren: 0x6f8f3a, arlo: 0x4f9a7a, bram: 0x4d6b2e, tamsin: 0xf2efe6, ewan: 0xf08c00, fen: 0x8a6a4a, kit: 0x9b3fb5, sol: 0xbfe6a8,
    dace: 0x1f8a80, lio: 0x5a2d82, tove: 0xe8c547, hollis: 0x7a4a2a,
  };

  test("every owner has the table's rag, and a size from their body", () => {
    expect(Object.keys(HUSK_LOOKS).sort()).toEqual([...ALL_OWNERS].sort());
    for (const o of ALL_OWNERS) {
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
    const rags = ALL_OWNERS.map((o) => HUSK_LOOKS[o].rag);
    expect(new Set(rags).size).toBe(20);
    for (let i = 0; i < rags.length; i++) {
      for (let j = i + 1; j < rags.length; j++) {
        const [a, b] = [rgb(rags[i]), rgb(rags[j])];
        expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), `${ALL_OWNERS[i]} and ${ALL_OWNERS[j]}`).toBeGreaterThanOrEqual(40);
      }
    }
  });

  test('huskLook by id, and NO_LOOK for no owner', () => {
    expect(huskLook(1)).toBe(HUSK_LOOKS.cass);
    expect(huskLook(9)).toBe(HUSK_LOOKS.you);
    expect(huskLook(10)).toBe(NO_LOOK);
    expect(huskLook(10, ['sol'])).toBe(HUSK_LOOKS.sol);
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

  test.each([1, 2, 3])('seed %i: a distinct burrow for every id a run can have, Husk i in zone i % 6, the same every time', (seed) => {
    const world = worldOf(seed);
    const homes = huskHomes(world);
    expect(homes).toHaveLength(MAX_HUSKS);
    expect(new Set(homes).size).toBe(MAX_HUSKS);
    homes.forEach((cell, i) => {
      expect(world.burrows, `home ${i}`).toContain(cell);
      expect(world.burrows.slice((i % 6) * per, (i % 6 + 1) * per), `home ${i}`).toContain(cell);
    });
    expect(huskHomes(world)).toEqual(homes);
    expect(huskHomes({ seed: world.seed, burrows: [...world.burrows] })).toEqual(homes);
  });
});

describe('who walks (beta §7.5, §7.6)', () => {
  test('the ten on every night of a new run, but the seventh', () => {
    expect(huskIdsOut(newPeople(), 1)).toEqual(range(10));
    expect(huskIdsOut(newPeople(), 6, ['pell'])).toEqual(range(10));
  });

  test('none walks on night 7: they stay in their beds in _cut/ (§7.4, §12.2; beta 15a)', () => {
    const p = newPeople();
    setFlag(p, 'dropped.pell', 3);
    expect(huskIdsOut(p, 6, ['pell'])).toEqual([...range(10), 10]);
    expect(huskIdsOut(p, 7, ['pell'])).toEqual([]);
    expect(huskIdsOut(p, 8, ['pell'])).toEqual([]);
  });

  test('a person cut this run walks as NPC_11 from the night they were cut, not before', () => {
    const p = newPeople();
    setFlag(p, 'dropped.pell', 3);
    expect(huskIdsOut(p, 3, ['pell'])).toEqual([...range(10), 10]);
    expect(huskIdsOut(p, 2, ['pell'])).toEqual(range(10));
    expect(huskIdsOut(p, 3, [])).toEqual(range(10)); // not in the run's map yet: no Husk
  });

  test('a rescued or deleted Husk walks no more', () => {
    const p = newPeople();
    setFlag(p, rescuedFlag('juno'), 4);
    setFlag(p, deletedFlag('you'), 5);
    expect(huskIdsOut(p, 5)).toEqual(range(10).filter((i) => i !== 3 && i !== 9));
  });
});

// Spec 6.2: "Their most important memory stays inside their Husk. They get it back only when their Husk is shot at the
// exit." And 2: every one of the twenty has a story, and what their Husk holds is a part of it (review SP-3).
describe('what each Husk holds', () => {
  test('one line for each of the twenty, and for nobody else', () => {
    expect(Object.keys(HUSK_HOLDS).sort()).toEqual([...ALL_OWNERS].sort());
    expect(new Set(Object.values(HUSK_HOLDS)).size).toBe(ALL_OWNERS.length);
  });

  test.each(ALL_OWNERS.map((o) => [o, HUSK_HOLDS[o]] as const))("%s's is one sentence in their own words, short enough to read", (_owner, line) => {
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

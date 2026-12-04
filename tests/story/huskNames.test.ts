import { describe, expect, test } from 'vitest';
import { createWorld } from '../../src/core/world';
import { HUSK_OWNERS } from '../../src/people/husks';
import { livePeople, newPeople, setFlag } from '../../src/people/state';
import type { StoryCtx, StoryCue, StoryInput } from '../../src/story/beat';
import { huskNamesBeat } from '../../src/story/beats/huskNames';
import { makeBeats } from '../../src/story/beats/index';
import {
  NAME_REACH, NAME_SOURCES, RING_MAX, huskName, isNameSource, learnedFlag, nameSpots, ownerOfName, ringNames, sourceOwner, spokenHusk,
} from '../../src/story/huskNames';
import { NAME_LOOK } from '../../src/story/script/s10';

const W = createWorld(5);

describe('the twenty places (§8.5)', () => {
  test('two for each of the ten, each its own; seven are this stage\'s (six places and the Stand-In ending)', () => {
    for (const o of HUSK_OWNERS) expect(NAME_SOURCES.filter((d) => d.owner === o), o).toHaveLength(2);
    expect(new Set(NAME_SOURCES.map((d) => d.source)).size).toBe(20);
    expect(NAME_SOURCES.filter((d) => d.stage === '06').map((d) => d.source))
      .toEqual(['ivo.tube', 'cass.statue', 'oren.fountain', 'bram.sheet', 'ewan.fence', 'fen.chalk', 'remy.standin']);
    expect(isNameSource('wren.tape')).toBe(true);
    expect(isNameSource('wren')).toBe(false);
    expect(sourceOwner('remy.page2')).toBe('you');
  });

  test('names and flags: Remy for NPC_10; the book ids back to owners', () => {
    expect(huskName('you')).toBe('Remy');
    expect(huskName('juno')).toBe('Juno');
    expect(learnedFlag('you')).toBe('learned.remy');
    expect(learnedFlag('bram')).toBe('learned.bram');
    expect([ownerOfName('remy'), ownerOfName('you'), ownerOfName('pell'), ownerOfName('nobody')]).toEqual(['you', null, 'pell', null]);
  });

  test("the six world spots: fixed for the world, apart from each other, by their landmarks and the base's fence", () => {
    const spots = nameSpots(W);
    expect(spots.map((s) => s.source)).toEqual(['ivo.tube', 'cass.statue', 'oren.fountain', 'fen.chalk', 'bram.sheet', 'ewan.fence']);
    expect(nameSpots(W)).toBe(spots);
    expect(nameSpots(createWorld(5)).map((s) => [s.x, s.z])).toEqual(spots.map((s) => [s.x, s.z]));
    for (let i = 0; i < spots.length; i++) for (let j = i + 1; j < spots.length; j++) {
      expect(Math.hypot(spots[i].x - spots[j].x, spots[i].z - spots[j].z), `${spots[i].source} and ${spots[j].source}`).toBeGreaterThan(2 * NAME_REACH);
    }
    expect(spots.find((s) => s.source === 'ewan.fence')!.prop).toBeNull(); // a carving: nothing drawn
  });
});

describe('the ring (§17.8)', () => {
  test('the book in the order learned, then the met people cut this run; deleted absent; twelve at most', () => {
    const p = newPeople();
    expect(ringNames([], p, [])).toEqual([]);
    setFlag(p, 'met.pell', 1);
    expect(ringNames(['cass', 'remy', 'nobody', 'cass'], p, ['kit', 'pell'])).toEqual(['cass', 'you', 'pell']);
    setFlag(p, 'deleted.remy', 3);
    expect(ringNames(['cass', 'remy'], p, [])).toEqual(['cass']);
    const many = ['ivo', 'cass', 'oren', 'juno', 'bram', 'ewan', 'fen', 'wren', 'arlo', 'rook', 'mara', 'kit', 'tove'];
    expect(ringNames(many, newPeople(), [])).toEqual(many.slice(0, RING_MAX));
  });
});

describe('the names beat', () => {
  const ctx = (at: { x: number; z: number }, people = livePeople(newPeople())): StoryCtx =>
    ({ world: W, people, player: { x: at.x, z: at.z }, tp: { day: 2, phase: 'day', t: 10 } }) as unknown as StoryCtx;
  const run = (c: StoryCtx, inputs: StoryInput[]): StoryCue[] => {
    const out: StoryCue[] = [];
    huskNamesBeat().step(c, inputs, out);
    return out;
  };

  test('is in the run\'s beats', () => {
    expect(makeBeats().some((b) => b.id === 'huskNames')).toBe(true);
  });

  // Beta 15d rewrote these two: the three mementos by landmarks (Cass's, Oren's, Fen's) are beats/mementos' now, taken
  // rather than looked at (tests/story/mementos.test.ts), so this beat keeps the tube, the sheet and the carving.
  test('each unread place offers Look closer; a look cues learn for the nearest in reach; a learned one offers none', () => {
    const tube = nameSpots(W).find((s) => s.source === 'ivo.tube')!;
    const c = ctx({ x: tube.x + 0.5, z: tube.z });
    const uses = huskNamesBeat().uses!(c);
    expect(uses).toHaveLength(3);
    expect(uses.every((u) => u.use === 'nameRead' && u.prompt === NAME_LOOK && u.reach === NAME_REACH)).toBe(true);
    expect(run(c, [{ kind: 'use', use: 'nameRead' }])).toEqual([{ kind: 'learn', source: 'ivo.tube' }]);
    expect(run(ctx({ x: tube.x + 5, z: tube.z }), [{ kind: 'use', use: 'nameRead' }])).toEqual([]); // out of reach
    setFlag(c.people, learnedFlag('ivo'), 2);
    expect(huskNamesBeat().uses!(c)).toHaveLength(2);
    expect(run(c, [{ kind: 'use', use: 'nameRead' }])).toEqual([]);
    const cass = nameSpots(W).find((s) => s.source === 'cass.statue')!;
    expect(run(ctx({ x: cass.x, z: cass.z }), [{ kind: 'use', use: 'nameRead' }])).toEqual([]); // the mementos' beat's
  });

  test('its props: the tube and the sheet, all run, read or not (the mementos draw their own)', () => {
    const c = ctx({ x: 0, z: 0 });
    const props = huskNamesBeat().props!(c);
    expect(props.map((v) => [v.id, v.key, v.state])).toEqual([['tube', 'name.ivo.tube', 'lying'], ['keepsake', 'name.bram.sheet', 'flat']]);
    for (const o of ['ivo', 'cass', 'oren', 'fen', 'bram'] as const) setFlag(c.people, learnedFlag(o), 1);
    expect(huskNamesBeat().props!(c)).toHaveLength(2);
  });
});

describe("spokenHusk: what the dev's lines call a Husk ({husk}, DevVoice.nameOf)", () => {
  test('one of the ten by its plate until its name is in the book, then by name; a person cut this run by name; no Husk: null', () => {
    expect(spokenHusk('juno', [], [])).toBe('NPC_04');
    expect(spokenHusk('juno', ['juno'], [])).toBe(huskName('juno'));
    expect(spokenHusk('you', [], [])).toBe('NPC_10');
    expect(spokenHusk('you', ['remy'], [])).toBe('Remy'); // NPC_10 goes by Remy in the book
    expect(spokenHusk('rook', [], ['rook'])).toBe(huskName('rook')); // cut this run: the player knew them
    expect(spokenHusk('rook', [], [])).toBeNull(); // a person in the base
    expect(spokenHusk('other', [], [])).toBeNull();
  });
});

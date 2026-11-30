import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { TREES } from '../../src/core/baseLayout';
import { FELL_ORDER } from '../../src/people/duties';
import { rngFor } from '../../src/core/rng';
import { CAST, npcDef, type NpcId } from '../../src/people/cast';
import {
  LAST_DAY, MAX_FLAGS, SPECIALS, TRUST_WORDS, applyTrust, hasFlag, livePeople, newPeople, readPeople, setFlag, snapshotPeople, trustLevel,
  type PeopleState, type TrustEvent,
} from '../../src/people/state';

// The people state (spec §6.5, §10): trust, story flags, the stores and the fields. Pure; the save carries it.

const { max: MAX } = CONFIG.TRUST;
const fresh = (): PeopleState => livePeople(newPeople());
const IDS = CAST.map((d) => d.id);

describe('trust (spec §6.5)', () => {
  test('trust stays within 0..max', () => {
    const rng = rngFor(3, 'trust');
    // Losses weighted so the walk wanders both ways and meets both ends.
    const EVENTS: TrustEvent[] = ['intro', 'talk', 'duty', 'meal', 'storyStep', 'spied', 'spied', 'spied'];
    const s = fresh();
    let atMax = 0, atZero = 0;
    const bad: string[] = [];
    for (let k = 0; k < 2000; k++) {
      const npc = rng.pick(IDS), e = rng.pick(EVENTS), day = 1 + rng.int(300);
      const prev = { ...s.trust }, before = prev[npc];
      const c = applyTrust(s, npc, e, day);
      const after = s.trust[npc];
      if (!Number.isInteger(after) || after < 0 || after > MAX) bad.push(`${npc} ${e} day ${day}: ${after}`);
      if (c && (c.npc !== npc || c.from !== before || c.to !== after)) bad.push(`${npc} ${e} day ${day}: change ${JSON.stringify(c)}`);
      if (before + CONFIG.TRUST[e] > MAX && after === MAX) atMax++;
      if (before + CONFIG.TRUST[e] < 0 && after === 0) atZero++;
      for (const id of IDS) if (id !== npc && s.trust[id] !== prev[id]) bad.push(`${id} moved on ${npc}'s ${e}`);
    }
    expect(bad.slice(0, 10), `${bad.length} faults`).toEqual([]);
    expect(atMax).toBeGreaterThan(0); // both clamps were met
    expect(atZero).toBeGreaterThan(0);
  });

  test('levels at 25, 50 and 75', () => {
    expect(CONFIG.TRUST.levels).toEqual([25, 50, 75]);
    expect([0, 24, 25, 49, 50, 74, 75, 100].map(trustLevel)).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
    expect(TRUST_WORDS).toEqual(['Wary', 'Knows you', 'Trusts you', 'Close']);
  });

  test('duty and meal count once per NPC per day', () => {
    for (const e of ['duty', 'meal'] as const) {
      const s = fresh();
      const bram = npcDef('bram').trustStart, juno = npcDef('juno').trustStart;
      const gain = CONFIG.TRUST[e];
      expect(applyTrust(s, 'bram', e, 4)).toMatchObject({ npc: 'bram', from: bram, to: bram + gain });
      expect(applyTrust(s, 'bram', e, 4)).toBeNull();
      expect(s.trust.bram).toBe(bram + gain);
      expect(s.trust.juno).toBe(juno); // Juno is unaffected, and her own counts that day
      expect(applyTrust(s, 'juno', e, 4)).toMatchObject({ from: juno, to: juno + gain });
      expect(applyTrust(s, 'bram', e, 5)).toMatchObject({ from: bram + gain, to: bram + 2 * gain });
      expect(s.today.day).toBe(5); // a new day reset the once-a-day log
    }
    // talk, spied and rule are once a day too; storyStep, rescue, abandon and confront are not.
    const s = fresh();
    expect(applyTrust(s, 'dace', 'talk', 2)).not.toBeNull();
    expect(applyTrust(s, 'dace', 'talk', 2)).toBeNull();
    expect(applyTrust(s, 'dace', 'spied', 2)).not.toBeNull();
    expect(applyTrust(s, 'dace', 'spied', 2)).toBeNull();
    expect(applyTrust(s, 'dace', 'storyStep', 2)).not.toBeNull();
    expect(applyTrust(s, 'dace', 'storyStep', 2)).not.toBeNull();
  });

  test('rule trust drops once a day with each NPC', () => {
    const s = fresh();
    const bram = npcDef('bram').trustStart, juno = npcDef('juno').trustStart;
    expect(applyTrust(s, 'bram', 'rule', 4)).toMatchObject({ npc: 'bram', from: bram, to: bram + CONFIG.TRUST.rule });
    expect(CONFIG.TRUST.rule).toBeLessThan(0);
    expect(applyTrust(s, 'bram', 'rule', 4)).toBeNull();
    expect(s.trust.bram).toBe(bram + CONFIG.TRUST.rule);
    expect(applyTrust(s, 'juno', 'rule', 4)).toMatchObject({ from: juno, to: juno + CONFIG.TRUST.rule }); // each NPC has their own
    expect(applyTrust(s, 'bram', 'rule', 5)).toMatchObject({ from: bram + CONFIG.TRUST.rule, to: bram + 2 * CONFIG.TRUST.rule });
  });

  test('rescue, abandon and confront move trust by their CONFIG value, every time', () => {
    for (const e of ['rescue', 'abandon', 'confront'] as const) {
      const s = fresh();
      const start = npcDef('rook').trustStart;
      const gain = CONFIG.TRUST[e];
      expect(applyTrust(s, 'rook', e, 3)).toMatchObject({ from: start, to: Math.max(0, Math.min(MAX, start + gain)) });
      const once = s.trust.rook;
      applyTrust(s, 'rook', e, 3);
      expect(s.trust.rook).toBe(Math.max(0, Math.min(MAX, once + gain)));
    }
  });

  test('smash costs 8 every time, not once a day (a break at their place)', () => {
    expect(CONFIG.TRUST.smash).toBe(-8);
    const s = fresh();
    const ivo = s.trust.ivo;
    expect(applyTrust(s, 'ivo', 'smash', 5)).toMatchObject({ npc: 'ivo', from: ivo, to: ivo - 8 });
    expect(applyTrust(s, 'ivo', 'smash', 5)).toMatchObject({ from: ivo - 8, to: ivo - 16 });
    expect(s.trust.ivo).toBe(ivo - 16);
  });

  test('intro counts once ever, across a save and a reload', () => {
    const s = fresh();
    const start = s.trust.mara;
    expect(applyTrust(s, 'mara', 'intro', 1)).toMatchObject({ from: start, to: start + CONFIG.TRUST.intro });
    expect(applyTrust(s, 'mara', 'intro', 2)).toBeNull();
    const back = livePeople(readPeople(JSON.parse(JSON.stringify(snapshotPeople(s)))));
    expect(applyTrust(back, 'mara', 'intro', 3)).toBeNull();
    expect(back.trust.mara).toBe(start + CONFIG.TRUST.intro);
  });

  test('a gain that hits max, or a loss at 0, changes nothing and gives null', () => {
    const s = fresh();
    s.trust.fen = 0;
    expect(applyTrust(s, 'fen', 'spied', 3)).toBeNull();
    s.trust.ivo = MAX - 2;
    expect(applyTrust(s, 'ivo', 'storyStep', 3)).toMatchObject({ from: MAX - 2, to: MAX, levelUp: null });
    expect(applyTrust(s, 'ivo', 'storyStep', 3)).toBeNull();
    expect(s.trust.ivo).toBe(MAX);
    s.trust.cass = 70;
    expect(applyTrust(s, 'cass', 'duty', 3)).toMatchObject({ from: 70, to: 78, levelUp: 3 });
  });

  test('a special unlocks once and stays', () => {
    const s = fresh();
    s.trust.ewan = 45;
    const up = applyTrust(s, 'ewan', 'duty', 6);
    expect(up).toMatchObject({ npc: 'ewan', from: 45, to: 53, levelUp: 2, special: 'sharpTools' });
    expect(hasFlag(s, 'special.ewan')).toBe(true);
    expect(s.story.flags['special.ewan']).toBe(6);
    expect(applyTrust(s, 'ewan', 'spied', 6)).toMatchObject({ from: 53, to: 43, special: null });
    expect(hasFlag(s, 'special.ewan')).toBe(true); // falling below keeps it
    expect(applyTrust(s, 'ewan', 'duty', 7)).toMatchObject({ from: 43, to: 51, levelUp: 2, special: null });
    expect(s.story.flags['special.ewan']).toBe(6); // the day it was first reached
    // No special, no flag.
    const sol = fresh();
    sol.trust.sol = 70;
    expect(applyTrust(sol, 'sol', 'duty', 1)).toMatchObject({ levelUp: 3, special: null });
    expect(hasFlag(sol, 'special.sol')).toBe(false);
  });

  test('the specials: six act, the rest are labelled hooks', () => {
    const live = IDS.filter((id) => SPECIALS[id]?.live);
    expect(live.sort()).toEqual(['bram', 'ewan', 'ivo', 'mara', 'pell', 'tamsin']);
    expect(SPECIALS.ewan).toEqual({ level: 2, id: 'sharpTools', label: 'Ewan sharpens your tools: fewer strokes for every job.', live: true });
    expect(SPECIALS.tamsin).toEqual({ level: 1, id: 'gossip', label: 'Tamsin tells you the kitchen talk.', live: true, on: 'duty' });
    // Two of the four Phase 4 brings live name a deed done, not a promise.
    const deeds: [NpcId, number, string][] = [['ivo', 2, 'cache'], ['mara', 2, 'route']];
    for (const [id, level, sp] of deeds) {
      expect(SPECIALS[id], id).toMatchObject({ level, id: sp, live: true });
      expect(SPECIALS[id]!.label, id).not.toMatch(/\bonce\b|\bsays? (he|she)('ll| will)\b|\bsays\b/);
    }
    // Pell's acts too, but her forecast comes later than her trust does, so her label is a promise (P4-X62).
    expect(SPECIALS.pell).toMatchObject({ level: 2, id: 'schedule', live: true });
    expect(SPECIALS.pell!.label).toMatch(/forecast/i);
    // Bram's deed is talk alone (his line on the day's resin tree), said after the toast: his label is a promise too (C-M2).
    expect(SPECIALS.bram).toMatchObject({ level: 2, id: 'resin', live: true });
    expect(SPECIALS.bram!.label).toMatch(/\bsays he('ll| will)\b.*resin/);
    const hooks: [NpcId, number, string][] = [
      ['juno', 1, 'remedy'], ['kit', 1, 'lateList'], ['fen', 2, 'wool'], ['rook', 2, 'ear'], ['cass', 2, 'rhythm'], ['oren', 3, 'rival'],
    ];
    for (const [id, level, sp] of hooks) {
      expect(SPECIALS[id]).toMatchObject({ level, id: sp, live: false });
      expect(SPECIALS[id]!.label.length).toBeGreaterThan(10);
    }
    // Duty-only juno keeps its `on`.
    expect(SPECIALS.juno!.on).toBe('duty');
    for (const id of ['sol', 'dace', 'lio', 'wren', 'tove', 'arlo', 'hollis'] as const) expect(SPECIALS[id]).toBeNull();
    // Every special is above where its NPC starts: each is earned.
    for (const def of CAST) {
      const sp = SPECIALS[def.id];
      if (sp) expect(trustLevel(def.trustStart), def.id).toBeLessThan(sp.level);
    }
  });

  test('meeting Tamsin does not unlock gossip; one cook duty beside her does', () => {
    // Rulings P2-R10 and P2-R13 (spec §6.2: she trades gossip for help in the kitchen, not for a bowl or a chat).
    const s = fresh();
    expect(applyTrust(s, 'tamsin', 'intro', 1)).toMatchObject({ special: null, levelUp: null });
    expect(applyTrust(s, 'tamsin', 'talk', 1)).toMatchObject({ special: null, levelUp: null }); // and a word that day
    expect(applyTrust(s, 'tamsin', 'meal', 1)).toMatchObject({ special: null, levelUp: null }); // and a bowl handed over
    expect(trustLevel(s.trust.tamsin)).toBeLessThan(SPECIALS.tamsin!.level);
    expect(hasFlag(s, 'special.tamsin')).toBe(false);
    expect(applyTrust(s, 'tamsin', 'duty', 1)).toMatchObject({ npc: 'tamsin', special: 'gossip' });
    expect(hasFlag(s, 'special.tamsin')).toBe(true);
    // The same the next day: meeting her, then a duty beside her.
    const t = fresh();
    expect(applyTrust(t, 'tamsin', 'intro', 1)?.special).toBeNull();
    expect(applyTrust(t, 'tamsin', 'duty', 2)).toMatchObject({ special: 'gossip' });
  });
});

describe('the state and its save (spec §10)', () => {
  test('a new run: trust as the cast starts it, act 1, no flags, the starting stores and fields', () => {
    const p = newPeople();
    expect(Object.keys(p.trust)).toEqual(IDS);
    for (const def of CAST) expect(p.trust[def.id]).toBe(def.trustStart);
    expect(p.story).toEqual({ act: 1, flags: {} });
    expect(p.stores).toEqual({ seeds: 6, crops: 4, meals: 2, logs: 4, resin: 0, herbs: 1, cloth: 2 });
    expect(p.beds.map((b) => b.stage)).toEqual(['ripe', 'sown', 'tilled', 'bare']);
    expect(p.beds[1].growth).toBe(1);
    expect(p).toMatchObject({ felled: 0, fedFor: 0, hands: null });
    expect(newPeople()).not.toBe(p);
    expect(newPeople().beds[0]).not.toBe(p.beds[0]);
  });

  test('live and snapshot copy: a save never moves with the live state', () => {
    const save = newPeople();
    const s = livePeople(save);
    expect(s.today).toEqual({ day: 0, got: [] });
    s.trust.rook = 90; s.stores.seeds = 1; s.beds[0].stage = 'bare'; setFlag(s, 'met.rook', 2);
    expect(save).toEqual(newPeople());
    const snap = snapshotPeople(s);
    expect('today' in snap).toBe(false);
    s.trust.rook = 10; s.stores.seeds = 9; s.beds[0].stage = 'ripe'; setFlag(s, 'met.kit', 3);
    expect(snap.trust.rook).toBe(90);
    expect(snap.stores.seeds).toBe(1);
    expect(snap.beds[0].stage).toBe('bare');
    expect(snap.story.flags).toEqual({ 'met.rook': 2 });
    expect(readPeople(JSON.parse(JSON.stringify(snap)))).toEqual(snap);
  });

  test('readPeople keeps felled within the trees there are to fell (FELL_ORDER) and fedFor within the days a save can know', () => {
    const at = (patch: Record<string, unknown>) => readPeople({ ...newPeople(), ...patch });
    expect(FELL_ORDER.length).toBeLessThan(TREES.length); // the resin trees and the meeting's cover are never felled
    expect(at({ felled: FELL_ORDER.length, fedFor: LAST_DAY })).toMatchObject({ felled: FELL_ORDER.length, fedFor: LAST_DAY });
    for (const felled of [FELL_ORDER.length + 1, TREES.length, -1, 1.5, '2', null]) expect(at({ felled }).felled).toBe(0);
    for (const fedFor of [LAST_DAY + 1, -1, 4.5, '5', null]) expect(at({ fedFor }).fedFor).toBe(0);
    expect(at({ hands: 'meal' }).hands).toBe('meal');
    for (const hands of ['axe', 'Meal', 1, {}]) expect(at({ hands }).hands).toBeNull();
  });

  test('flags: the day set, by name only; a bad name is a mistake in the code', () => {
    const s = fresh();
    expect(hasFlag(s, 'met.bram')).toBe(false);
    setFlag(s, 'met.bram', 3);
    expect(hasFlag(s, 'met.bram')).toBe(true);
    expect(s.story.flags['met.bram']).toBe(3);
    setFlag(s, 'duty.bram', 4);
    setFlag(s, 'duty.bram', 6); // set again: the latest day
    expect(s.story.flags['duty.bram']).toBe(6);
    for (const name of ['constructor', 'tostring', 'hasownproperty']) expect(hasFlag(s, name)).toBe(false);
    for (const bad of ['', 'Met.bram', 'met bram', '__proto__', 'a'.repeat(41)]) expect(() => setFlag(s, bad, 1)).toThrow(RangeError);
    setFlag(s, 'late.day', LAST_DAY + 50); // past the last day a save can hold: kept, at that day
    expect(s.story.flags['late.day']).toBe(LAST_DAY);
  });

  test('a flag is set on a whole day; anything else is a mistake in the code', () => {
    const s = fresh();
    for (const day of [1.5, NaN, Infinity, -Infinity, 0.999]) expect(() => setFlag(s, 'met.bram', day), String(day)).toThrow(RangeError);
    expect(s.story.flags).toEqual({});
    setFlag(s, 'met.bram', 0); // a whole day before the first: kept, at day 1
    expect(s.story.flags['met.bram']).toBe(1);
  });

  test('readPeople reads an array flags block as no flags', () => {
    // An array's entries are named '0', '1', …, which pass for flag names.
    for (const flags of [[3, 4], ['met.bram'], [[1, 2]]]) {
      expect(readPeople({ ...newPeople(), story: { act: 2, flags } }).story).toEqual({ act: 2, flags: {} });
    }
  });

  test('readPeople keeps at most MAX_FLAGS flags, the first it finds', () => {
    const many = Object.fromEntries(Array.from({ length: MAX_FLAGS + 500 }, (_, i) => [`seen.${i}`, 3]));
    const flags = readPeople({ ...newPeople(), story: { act: 1, flags: many } }).story.flags;
    expect(Object.keys(flags)).toHaveLength(MAX_FLAGS);
    expect(Object.keys(flags)).toEqual(Object.keys(many).slice(0, MAX_FLAGS));
    expect(MAX_FLAGS).toBe(2000);
    // A bad flag takes no place in the count.
    const mixed = { 'Bad name': 1, ...Object.fromEntries(Object.entries(many).slice(0, MAX_FLAGS)) };
    expect(Object.keys(readPeople({ ...newPeople(), story: { act: 1, flags: mixed } }).story.flags)).toHaveLength(MAX_FLAGS);
  });

  test('the cap never drops a death (dead.<id>) or the cage, wherever they come: they keep their places first', () => {
    const many = Object.fromEntries(Array.from({ length: MAX_FLAGS + 500 }, (_, i) => [`seen.${i}`, 3]));
    const late = { ...many, 'dead.ivo': 9, cage: 7, 'dead.bram': 12 };
    const flags = readPeople({ ...newPeople(), story: { act: 1, flags: late } }).story.flags;
    expect(Object.keys(flags)).toHaveLength(MAX_FLAGS);
    expect(flags).toMatchObject({ 'dead.ivo': 9, cage: 7, 'dead.bram': 12 });
    // The rest are the first the save gives, as before.
    expect(Object.keys(flags).filter((n) => n.startsWith('seen.'))).toEqual(Object.keys(many).slice(0, MAX_FLAGS - 3));
    // Under the cap nothing is dropped.
    const few = { 'met.kit': 2, 'dead.ivo': 9 };
    expect(readPeople({ ...newPeople(), story: { act: 1, flags: few } }).story.flags).toEqual(few);
  });

  test('the cap keeps a newcomer\'s coming (came.<id>) first, wherever it comes', () => {
    const junk = Object.fromEntries(Array.from({ length: MAX_FLAGS + 5 }, (_, i) => [`seen.${i}`, 3]));
    const flags = readPeople({ ...newPeople(), story: { act: 1, flags: { ...junk, 'came.tove': 12 } } }).story.flags;
    expect(Object.keys(flags)).toHaveLength(MAX_FLAGS);
    expect(flags['came.tove']).toBe(12);
  });

  test('the cap keeps every keep-out (out.<id>.<day>) next, which the runners\' chart reads back, and the deaths before them', () => {
    const many = Object.fromEntries(Array.from({ length: MAX_FLAGS + 500 }, (_, i) => [`seen.${i}`, 3]));
    const late = { ...many, 'out.ivo.30': 30, 'dead.cass': 12, 'out.cass.11': 11 };
    const flags = readPeople({ ...newPeople(), story: { act: 1, flags: late } }).story.flags;
    expect(Object.keys(flags)).toHaveLength(MAX_FLAGS);
    expect(flags).toMatchObject({ 'out.ivo.30': 30, 'dead.cass': 12, 'out.cass.11': 11 });
    expect(Object.keys(flags).filter((n) => n.startsWith('seen.'))).toEqual(Object.keys(many).slice(0, MAX_FLAGS - 3));
    // A save full of keep-outs (only a damaged one) still keeps every death and the cage, ahead of them.
    const outs = Object.fromEntries(Array.from({ length: MAX_FLAGS + 10 }, (_, i) => [`out.ivo.${i + 1}`, 1]));
    const full = readPeople({ ...newPeople(), story: { act: 1, flags: { ...outs, 'dead.oren': 4, cage: 6 } } }).story.flags;
    expect(Object.keys(full)).toHaveLength(MAX_FLAGS);
    expect(full).toMatchObject({ 'dead.oren': 4, cage: 6 });
    expect(Object.keys(full).filter((n) => n.startsWith('out.'))).toEqual(Object.keys(outs).slice(0, MAX_FLAGS - 2));
  });
});

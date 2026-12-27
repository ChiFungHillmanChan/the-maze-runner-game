import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { DAY1_CARRY, REINSTALL_START, catchesOn, day1Save, eveningSave, reinstallSave, rollbackSave } from '../../src/game/carry';
import { DUSK_AGAIN, POCKET_PAGES, continueTime, dawnSave, startSave } from '../../src/game/runFlow';
import { ROOM_WAKE } from '../../src/core/baseLayout';
import { newRun } from '../../src/core/rules';
import { livePeople, newPeople, setFlag } from '../../src/people/state';
import { newRunner } from '../../src/people/runner';
import { newStory } from '../../src/story/state';
import { slotSummary, type SaveData } from '../../src/core/save';
import { newDev, type DevSave } from '../../src/story/devlog';
import { TOO_SOON_BASE } from '../../src/story/humanity';

// What an ending hands on (beta stage 01, game/carry): a rollback's, Back to day 1's and a Reinstall's saves.

/** The run as it stands on day 4, test 7, No Response twice, at a spot, with a story mark of its own. */
const live = (): SaveData => {
  const run = { ...newRun(), caught: 2, pages: [true, true, true, false, false, false] };
  const story = { ...newStory(), test: 7, idles: 2, gateBlocks: 3 };
  return dawnSave(99, 4, run, { x: 1, z: 2, yaw: 0.5 }, new Array(10).fill(3), livePeople(newPeople()), newRunner(), story, 'woman');
};

test('DAY1_CARRY: the one list of what the dev remembers of a run, keys of its story block', () => {
  expect([...DAY1_CARRY]).toEqual(['test', 'idles', 'climbKept', 'husks', 'tool', 'grey']); // stage 05: the stack cap, No Walls' pass, the bench; stage 06: the run's Husks; stage 10: the delete tool; stage 09: the grey zone's worlds seen
  for (const k of DAY1_CARRY) expect(k in newStory()).toBe(true);
  // One place: no other file spells the list out.
  const carry = readFileSync(new URL('../../src/game/carry.ts', import.meta.url), 'utf8');
  expect(carry.match(/\['test', 'idles', 'climbKept', 'husks', 'tool', 'grey'\]/g)).toHaveLength(1);
});

test("the chase's evening: the run as its dusk began, in your room, read back by a slot as an evening", () => {
  const now = { ...live(), cycle: 2 }, evening = eveningSave(now);
  expect(evening).toEqual({ ...now, pos: { ...ROOM_WAKE }, resume: 'dusk' });
  expect(continueTime(evening.cycle, evening.resume)).toEqual({ day: 2, phase: 'dusk', t: 0 });
  expect(slotSummary(3, evening)).toMatchObject({ day: 2, evening: true });
  // What a catch hands on keeps it an evening, with the dev's memory from the run as it stood.
  expect(rollbackSave(evening, { ...now, story: { ...now.story!, idles: 5 } }, null)).toMatchObject({ cycle: 2, resume: 'dusk', story: { idles: 5 } });
});

test("the chase's evening, caught again: the third try begins just before nightfall, not with the whole dusk (blind round 6)", () => {
  const caught = (day: number, p = 0): DevSave['log'][number] => ({ p, day, tp: 700, kind: 'caught', n: 1 });
  const evening = (log: DevSave['log']): SaveData => ({ ...eveningSave({ ...live(), cycle: 2 }), dev: { ...newDev(), log } });
  const starts = (log: DevSave['log']): number => { const s = evening(log); return continueTime(s.cycle, s.resume, catchesOn(s)).t; };
  expect([starts([]), starts([caught(2)])]).toEqual([0, 0]);
  expect(starts([caught(2), caught(2)])).toBe(CONFIG.DUSK - DUSK_AGAIN);
  expect(starts([caught(2), caught(2), caught(2)])).toBe(CONFIG.DUSK - DUSK_AGAIN);
  expect(starts([caught(1), caught(2)])).toBe(0); // another night's, or another pass's, does not count
  expect(starts([caught(2, 3), caught(2)])).toBe(0);
  expect(DUSK_AGAIN).toBeGreaterThan(CONFIG.GATE_CLOSE); // time to walk to the gate
});

test("a rollback: the run's own last dawn save, the dev's memory carried from the run as it stands, the opener set", () => {
  const last: SaveData = { ...startSave(99, 'woman', 7), cycle: 3, caught: 1, story: { ...newStory(), test: 7, idles: 0, gateBlocks: 1 } };
  const next = rollbackSave(last, live(), 'nowall');
  expect(next).toEqual({ ...last, story: { ...last.story!, test: 7, idles: 2, opener: 'nowall' } });
  expect(next.story!.gateBlocks).toBe(1); // the run's own story is the dawn's, not the live one's
  expect(last.story!.opener).toBeNull(); // the last save itself is never touched
  // A catch has no opener; a save from before the story block is carried into a new one.
  expect(rollbackSave(last, live(), null).story!.opener).toBeNull();
  const { story: _none, ...old } = last;
  expect(rollbackSave(old, live(), 'out').story).toEqual({ ...newStory(), test: 7, idles: 2, opener: 'out' });
});

test('Back to day 1: the same seed and body on day 1 at 12:00, a new run but for what the dev remembers; No Response counts itself', () => {
  const from = live();
  const crash = day1Save(from, 'crash');
  expect(crash).toEqual({ ...startSave(99, 'woman'), story: { ...newStory(), test: 7, idles: 2, opener: 'crash' } });
  expect([crash.cycle, crash.caught, crash.pos, crash.pages.slice(POCKET_PAGES).some(Boolean)]).toEqual([0, 0, undefined, false]);
  expect(crash.pages.slice(0, POCKET_PAGES)).toEqual([true, true]); // the pocket's two, as a New Game's (beta 15a)
  expect(day1Save(from, 'idle').story).toMatchObject({ test: 7, idles: 3, opener: 'idle' });
  expect(from.story!.idles).toBe(2);
});

test('Reinstall: a new seed and test, nothing of the run but the body and the opener; REINSTALL_START changes it by ending', () => {
  const next = reinstallSave(1234, 'woman', 8, 'ship');
  expect(next).toEqual({ ...startSave(1234, 'woman', 8), story: { ...newStory(), test: 8, opener: 'ship' } });
  expect(reinstallSave(1234, undefined, 8, 'clear').body).toBeUndefined();
  expect(Object.keys(REINSTALL_START)).toEqual(['scare']); // Too Soon's Humanity 5 (stage 02's hook)
  const marked = reinstallSave(1, undefined, 2, 'scare', { scare: (s) => void (s.story!.gateBlocks = 5) });
  expect([marked.story!.gateBlocks, marked.story!.opener]).toEqual([5, 'scare']);
  expect(reinstallSave(1, undefined, 2, 'ship', { scare: (s) => void (s.story!.gateBlocks = 5) }).story!.gateBlocks).toBe(0);
});

test("the run's Husks (beta stage 06): a rollback and Back to day 1 carry each Husk's catches and the people cut; a Reinstall none", () => {
  const husks = { extra: ['pell' as const], catches: { ivo: 2, you: 1 } };
  const now: SaveData = { ...live(), story: { ...live().story!, husks } };
  const last: SaveData = { ...startSave(99, 'woman', 7), cycle: 3, story: newStory() };
  setFlag(last.people, 'dropped.pell', 3); // the dawn it goes back to had Pell cut already
  const back = rollbackSave(last, now, null).story!.husks;
  expect(back).toEqual(husks);
  expect(back).not.toBe(husks); // a copy: the next run never writes into this one's
  back.catches.ivo = 3;
  expect(husks.catches.ivo).toBe(2);
  expect(day1Save(now, 'crash').story!.husks).toEqual({ ...husks, extra: [] }); // day 1: Pell is back on the roster
  expect(reinstallSave(1, undefined, 2, 'clear').story!.husks).toEqual(newStory().husks);
});

test('a rollback to before a cut undoes its Husk: the people cut are carried only while the save gone back to has them cut (beta 15d)', () => {
  const husks = { extra: ['pell' as const, 'kit' as const], catches: { ivo: 2 } };
  const now: SaveData = { ...live(), story: { ...live().story!, husks } };
  const last: SaveData = { ...startSave(99, 'woman', 7), cycle: 3, story: newStory() };
  setFlag(last.people, 'dropped.kit', 2); // Kit's cut was before this dawn; Pell's after it
  expect(rollbackSave(last, now, null).story!.husks).toEqual({ extra: ['kit'], catches: { ivo: 2 } });
});

test('the delete tool (beta stage 10): a rollback and Back to day 1 keep it and its deletions; a Reinstall starts without', () => {
  const tool = { v: 1 as const, taken: true, shots: 15, deleted: [{ who: 'kit' as const, day: 3 }], locked: null };
  const now: SaveData = { ...live(), story: { ...live().story!, tool } };
  const last: SaveData = { ...startSave(99, 'woman', 7), cycle: 3, story: newStory() };
  const back = rollbackSave(last, now, null).story!.tool;
  expect(back).toEqual(tool);
  expect(back.deleted).not.toBe(tool.deleted); // a copy
  expect(day1Save(now, 'crash').story!.tool).toEqual(tool);
  expect(reinstallSave(1, undefined, 2, 'clear').story!.tool).toEqual(newStory().tool);
});

test("the dev's log (SaveData.dev): a rollback keeps the run's, Back to day 1 starts a new pass of it, a Reinstall starts none (Too Soon: Humanity 5)", () => {
  const dev: DevSave = { ...newDev(), pass: 1, log: [{ p: 1, day: 4, tp: 100, kind: 'talk', subject: 'rook', n: 1 }], notes: [{ day: 3, build: 1, lines: [] }], tonight: { day: 4, ids: ['wall:3'] } };
  const now: SaveData = { ...live(), dev };
  const last: SaveData = { ...startSave(99, 'woman', 7), cycle: 3, dev: newDev() };
  // A rollback: this morning's maze, the run's log as it stands (§7.2).
  expect(rollbackSave(last, now, null).dev).toEqual(dev);
  expect(rollbackSave(last, { ...live() }, null).dev).toEqual(newDev()); // a run with no log keeps the dawn's
  // Back to day 1: the same log and Humanity, one more pass, tonight's notes and set dropped (story/devlog day1Dev).
  const d1 = day1Save(now, 'nowall').dev!;
  expect([d1.pass, d1.log, d1.notes, d1.tonight]).toEqual([2, dev.log, [], null]);
  expect(d1.log).not.toBe(dev.log); // a copy: the new run never writes into the old one's
  expect(day1Save(live(), 'nowall').dev).toBeUndefined(); // nothing to carry: the new day 1 starts an empty one
  // A Reinstall: nothing of the old log; after Too Soon the new test starts at Humanity 5.
  expect(reinstallSave(5, undefined, 9, 'clear').dev).toBeUndefined();
  expect(reinstallSave(5, undefined, 9, 'scare').dev).toEqual(newDev(TOO_SOON_BASE));
});

test('main.ts: a rollback stores the carried dawn save; a restart builds its save, stores it and starts the run under the card', () => {
  const main = readFileSync(new URL('../../src/main.ts', import.meta.url), 'utf8');
  expect(main).toContain('deathSave(kv, runSlot, rollbackSave(last, live, ending?.id ?? null), marks, countsCatch(ending))');
  expect(main).toMatch(/onRestart: \(after, live, marks, ending\) => \{/);
  expect(main).toContain("if (after === 'day1') next = day1Save(live, id);");
  expect(main).toMatch(/const test = beginTest\(loadTest\(kv\)\);\s+saveTest\(kv, test\);\s+next = reinstallSave\(randomSeed\(\), live\.body, test\.n, id\);/);
  // Beta stage 13: after a Reinstall ending, the special credits (from the run as it ended) roll before the card.
  expect(main).toMatch(/const stored = saveSlot\(kv, runSlot, next, marks\);\s+heard\.again\(\);[^\n]*\s+startRun\(runSlot, next\.seed, next, deathReload\(stored, marks, game\?\.saveWarned \?\? false, ending, roll\)\);/);
  expect(main).toContain('const test = save?.story?.test || loadTest(kv).n;');
  expect(main).toContain('reload, body, test, kv');
});

test('beta 15e: a Husk following you is kept by a rollback (the dawn had it) and dropped by Back to day 1', () => {
  const from = live();
  from.story!.husks.called = ['ivo'];
  const last: SaveData = { ...startSave(99, 'woman', 7), cycle: 3, story: { ...newStory(), test: 7 } };
  last.story!.husks.called = ['ivo'];
  expect(rollbackSave(last, from, null).story!.husks.called).toEqual(['ivo']);
  expect(day1Save(from, 'crash').story!.husks.called).toBeUndefined();
});

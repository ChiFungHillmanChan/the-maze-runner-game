import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { RUN_DAYS } from '../../src/core/hours';
import { hasFlag, livePeople, newPeople, type PeopleState } from '../../src/people/state';
import type { StoryCtx, StoryCue } from '../../src/story/beat';
import { makeBeats, runBeats } from '../../src/story/beats';
import { deadlineBeat, deadlineNight } from '../../src/story/beats/deadline';
import { WOKE, openBeat, wakeLine } from '../../src/story/beats/open';
import { S2, spoken } from '../../src/story/script/s2';
import { NEXT_LINE } from '../../src/story/script/s6';
import { newStory, type StorySave } from '../../src/story/state';
import type { Phase } from '../../src/core/clock';

// The beta's opening and the night-7 deadline (beta stage 01, task 8): S2's lines, the waking's line, Release at the hold.

const ctx = (day: number, story: StorySave, people: PeopleState = livePeople(newPeople()), phase: Phase = 'day', t = 0): StoryCtx =>
  ({ tp: { day, phase, t }, dt: 1 / 60, people, story }) as unknown as StoryCtx;
const said = (cues: readonly StoryCue[]): (string | null)[] => cues.flatMap((c) => (c.kind === 'say' ? [c.text] : []));

test("S2's lines are the script's, word for word", () => {
  const md = readFileSync(new URL('../../docs/superpowers/specs/2026-12-01-beta-build-script.md', import.meta.url), 'utf8');
  for (const [id, text] of Object.entries(S2)) {
    const row = md.split('\n').find((l) => l.startsWith(`| ${id} |`));
    expect(row, id).toBeDefined();
    expect(row!.includes(`"${text}"`) || row!.includes(`\`${text}\``), id).toBe(true);
  }
});

test('spoken: the test number in three digits, a pause as a space', () => {
  expect(spoken(S2['open.black'], 4)).toBe('Test #004 started.');
  expect(spoken(S2['open.wake'], 4)).toBe('…OK. Bot, get up.');
  expect(spoken(NEXT_LINE.swap!, 1234)).toBe('I had a dream last night… Never mind. Test #1234.');
});

test("the waking's line: the opener's (S6.1) when there is one, No Response's by count, else open.wake on the first waking", () => {
  const s = (over: Partial<StorySave>): StorySave => ({ ...newStory(), test: 4, ...over });
  expect(wakeLine(s({}), true)).toBe('…OK. Bot, get up.');
  expect(wakeLine(s({}), false)).toBeNull(); // a dawn with nothing to answer
  expect(wakeLine(s({ opener: 'idle', idles: 1 }), true)).toBe('…OK. Bot, get up.');
  expect(wakeLine(s({ opener: 'idle', idles: 2 }), true)).toBe('Again?');
  expect(wakeLine(s({ opener: 'idle', idles: 5 }), true)).toBe("Fine. I'm writing it down.");
  expect(wakeLine(s({ opener: 'write' }), true)).toBe('Test #004. Someone left a name in my files. I kept it.');
  expect(wakeLine(s({ opener: 'nowall' }), false)).toBe("Walls are back. Don't.");
  expect(wakeLine(s({ opener: 'late' }), false)).toBe('Oh. You came back.');
});

test("the opening beat: a run's first step says its waking line once, marks day 1's waking and spends the opener", () => {
  const people = livePeople(newPeople()), story = { ...newStory(), test: 2 };
  const b = openBeat();
  const out: StoryCue[] = [];
  b.step(ctx(1, story, people), [], out);
  expect(out).toEqual([{ kind: 'say', who: null, text: '…OK. Bot, get up.' }]);
  expect(hasFlag(people, WOKE)).toBe(true);
  b.step(ctx(1, story, people), [], out);
  expect(out).toHaveLength(1);
  // The same save woken again (a rollback before the first dawn) says nothing more of its own.
  const again: StoryCue[] = [];
  openBeat().step(ctx(1, story, people), [], again);
  expect(again).toEqual([]);
  // A rollback at a later dawn answers the ending it came after, and the opener is spent.
  const back = { ...newStory(), test: 2, opener: 'strike' as const };
  const out2: StoryCue[] = [];
  openBeat().step(ctx(3, back, people, 'dawn'), [], out2);
  expect([said(out2), back.opener]).toEqual([["Rolled back. Nobody's going to strike today. Right?"], null]);
});

test('the deadline: night 7 is held, and at the hold Release is reached, once', () => {
  expect(RUN_DAYS).toBe(7);
  const b = deadlineBeat(), story = newStory();
  expect(b.rules!(ctx(6, story, undefined, 'night', 100))).toEqual({});
  expect(b.rules!(ctx(7, story, undefined, 'dusk', 10))).toEqual({});
  expect(b.rules!(ctx(7, story, undefined, 'night', 0))).toEqual({ holdNight: true });
  expect(deadlineNight(ctx(8, story, undefined, 'night', 0))).toBe(true);
  const out: StoryCue[] = [];
  b.step(ctx(7, story, undefined, 'night', CONFIG.FINAL.holdAt - 1), [], out);
  b.step(ctx(6, story, undefined, 'night', CONFIG.FINAL.holdAt), [], out);
  expect(out).toEqual([]);
  b.step(ctx(7, story, undefined, 'night', CONFIG.FINAL.holdAt), [], out);
  b.step(ctx(7, story, undefined, 'night', CONFIG.FINAL.holdAt), [], out);
  expect(out).toEqual([{ kind: 'ending', id: 'ship' }]);
});

test('both are registered: the opening steps first, the deadline once; the old opening (Found) is not', () => {
  const ids = makeBeats().map((b) => b.id);
  expect(ids[0]).toBe('open');
  expect(ids.filter((id) => id === 'deadline')).toHaveLength(1);
  for (const gone of ['opening', 'tour']) expect(ids).not.toContain(gone);
  // Every beat's rules together hold night 7.
  const story = newStory(), people = livePeople(newPeople());
  const c = { ...ctx(7, story, people, 'night', 10), player: { x: 0, z: 0, yaw: 0, cell: 0, crouched: false, sprinting: false, hidden: false, inBase: true } };
  expect(runBeats([deadlineBeat()], c as StoryCtx, []).rules.holdNight).toBe(true);
});

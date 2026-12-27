import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { cellCenter, worldToCell } from '../../src/core/grid';
import { RUN_DAYS } from '../../src/core/hours';
import { createWorld } from '../../src/core/world';
import { hasFlag, livePeople, newPeople, type PeopleState } from '../../src/people/state';
import type { StoryCtx, StoryCue } from '../../src/story/beat';
import { makeBeats, runBeats } from '../../src/story/beats';
import { DOOR_WAIT, OUT_WAIT, deadlineBeat, deadlineNight } from '../../src/story/beats/deadline';
import { WOKE, openBeat, wakeLine } from '../../src/story/beats/open';
import { S2, spoken } from '../../src/story/script/s2';
import { NEXT_LINE } from '../../src/story/script/s6';
import { newStory, type StorySave } from '../../src/story/state';
import { finalText } from '../../src/story/typer';
import type { Phase } from '../../src/core/clock';

// The beta's opening and the night-7 deadline (beta stage 01, task 8): S2's lines, the waking's line, Release at the hold.

const WORLD = createWorld(3);
const HOME = { x: 0, z: 4, cell: worldToCell(0, 4) };
const ctx = (day: number, story: StorySave, people: PeopleState = livePeople(newPeople()), phase: Phase = 'day', t = 0): StoryCtx =>
  ({ tp: { day, phase, t }, dt: 1 / 60, people, story, world: WORLD, player: HOME }) as unknown as StoryCtx;
const said = (cues: readonly StoryCue[]): string[] => cues.flatMap((c) => (c.kind === 'say' ? [c.who === 'dev' ? finalText(c.text, c.fills) : c.text] : []));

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

test("the waking's line: the opener's (S6.1) when there is one, its repeat once seen again (S6.2), No Response's by count, else open.wake on the first waking", () => {
  const s = (over: Partial<StorySave>): StorySave => ({ ...newStory(), test: 4, ...over });
  const read = (l: ReturnType<typeof wakeLine>): [string, string] | null => (l === null ? null : [l.id, finalText(l.text, l.fills)]);
  expect(read(wakeLine(s({}), true))).toEqual(['open.wake', '…OK. Bot, get up.']);
  expect(wakeLine(s({}), true)!.text).toBe(S2['open.wake']); // the markup is kept: the dev's caption types its pause
  expect(wakeLine(s({}), false)).toBeNull(); // a dawn with nothing to answer
  expect(read(wakeLine(s({ opener: 'idle', idles: 1 }), true))).toEqual(['open.wake', '…OK. Bot, get up.']);
  expect(read(wakeLine(s({ opener: 'idle', idles: 2 }), true))).toEqual(['open.idle2', 'Again?']);
  expect(read(wakeLine(s({ opener: 'idle', idles: 5 }), true))).toEqual(['open.idle3', "Fine. I'm writing it down."]);
  expect(read(wakeLine(s({ opener: 'write' }), true))).toEqual(['next.write', 'Test #004. Someone left a name in my files. I kept it.']);
  expect(read(wakeLine(s({ opener: 'nowall' }), false))).toEqual(['next.nowall', "Walls are back. Don't."]);
  expect(read(wakeLine(s({ opener: 'late' }), false, 5))).toEqual(['next.late', 'Oh. You came back.']); // the egg has no repeat
  expect(read(wakeLine(s({ opener: 'nowall' }), false, 2))).toEqual(['again.nowall.2', "No walls. Again. You're very consistent."]);
  expect(read(wakeLine(s({ opener: 'nowall' }), false, 7))).toEqual(['again.nowall.3', 'I should just make a mode with no walls.']);
});

test("the opening beat: a run's first step says its waking line as the dev once, marks day 1's waking and spends the opener", () => {
  const people = livePeople(newPeople()), story = { ...newStory(), test: 2 };
  const b = openBeat();
  const out: StoryCue[] = [];
  b.step(ctx(1, story, people), [], out);
  expect(out).toEqual([{ kind: 'say', who: 'dev', id: 'open.wake', text: S2['open.wake'], fills: { n: '002' } }]);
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
  // The book holds it a third time: its 3rd+ line (S6.2).
  const third = { ...newStory(), test: 9, opener: 'strike' as const };
  const out3: StoryCue[] = [];
  openBeat().step({ ...ctx(3, third, people, 'dawn'), book: { strike: { firstDay: 2, times: 3 } } }, [], out3);
  expect(out3).toMatchObject([{ who: 'dev', id: 'again.strike.3', text: 'Fine! Fine. No build.' }]);
});

test('the deadline: night 7 is held, and at the hold Release is reached, once', () => {
  expect(RUN_DAYS).toBe(7);
  const b = deadlineBeat(), story = newStory();
  expect(b.rules!(ctx(6, story, undefined, 'night', 100))).toEqual({});
  expect(b.rules!(ctx(7, story, undefined, 'dusk', 10))).toEqual({});
  expect(b.rules!(ctx(7, story, undefined, 'night', 0))).toEqual({ holdNight: true, sleep: false });
  expect(deadlineNight(ctx(8, story, undefined, 'night', 0))).toBe(true);
  expect(b.rules!(ctx(15, story, undefined, 'night', 32))).toEqual({ holdNight: true });
  const out: StoryCue[] = [];
  b.step(ctx(7, story, undefined, 'night', CONFIG.FINAL.holdAt - 1), [], out);
  b.step(ctx(6, story, undefined, 'night', CONFIG.FINAL.holdAt), [], out);
  expect(out).toEqual([]);
  b.step(ctx(7, story, undefined, 'night', CONFIG.FINAL.holdAt), [], out);
  b.step(ctx(7, story, undefined, 'night', CONFIG.FINAL.holdAt), [], out);
  expect(out).toEqual([{ kind: 'ending', id: 'ship' }]);
});

test("Release waits for whoever is out on the way to the sealed door: ten seconds after they reach it, seven minutes at most", () => {
  const door = cellCenter(WORLD.base.sealed.outside), away = cellCenter(WORLD.vaults[0].cell);
  const spot = (p: { x: number; z: number }) => ({ ...p, cell: worldToCell(p.x, p.z) });
  /** Seconds after 21:00 at which Release came. The clock stands at its hold, as Game holds it; `where` is the player by the second. */
  const comes = (where: (s: number) => { x: number; z: number }): number | null => {
    const b = deadlineBeat(), out: StoryCue[] = [];
    const people = livePeople(newPeople()), story = newStory();
    for (let s = 0; s <= 600; s++) {
      b.step({ ...ctx(RUN_DAYS, story, people, 'night', Math.min(s, CONFIG.FINAL.holdAt)), dt: 1, player: spot(where(s)) } as StoryCtx, [], out);
      if (out.length > 0) return s;
    }
    return null;
  };
  expect(comes(() => HOME)).toBe(CONFIG.FINAL.holdAt);
  expect(comes(() => door)).toBe(DOOR_WAIT); // waiting there as the wall goes up
  expect(comes((s) => (s < 300 ? away : door))).toBe(300 + DOOR_WAIT);
  expect(comes(() => away)).toBe(OUT_WAIT);
  expect(comes((s) => (s < 60 ? away : HOME))).toBe(CONFIG.FINAL.holdAt); // gave up and went home: as for anyone there
  expect(comes((s) => (s < 300 ? away : HOME))).toBe(300); // nobody stands at home before a stopped clock
  expect(comes((s) => (s < 60 ? HOME : away))).toBe(CONFIG.FINAL.holdAt); // in the base at nine: as always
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

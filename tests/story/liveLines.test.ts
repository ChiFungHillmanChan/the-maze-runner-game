import { describe, expect, test } from 'vitest';
import { tpAt } from '../../src/core/hours';
import { lineTemplate, type VoiceCtx } from '../../src/story/devLines';
import { appendEntry, entryAt, newDev, type DevSave } from '../../src/story/devlog';
import type { HumanityStage } from '../../src/story/humanity';
import { liveTemplate } from '../../src/story/liveIds';
import { GAP, LINGER, LivePicker, REACT_GAP } from '../../src/story/liveLines';
import { fixLines, nightWant } from '../../src/story/nightLife';
import { promptStep, remindAt, windowOf } from '../../src/story/promptWatch';
import { DOUBT, FIX_LINES, LIVE, LIVE_TRIGGERS, NIGHT_LIFE, PROMPTS, REPLIES } from '../../src/story/script/s19live';
import { dayTodos, type TodoId } from '../../src/story/todos';
import { CAPTION_ROWS, captionPages, wrapCaption } from '../../src/story/typer';
import { voicePieces } from '../../src/story/voicePlan';
import { Heard } from '../../src/story/heard';
import { heardOf } from './heardOf';

// S19, the live lines (the spoken dev's test branch): the table, the picker's pacing and tiers, the TODO prompts and
// their ladder, and the dev's night and fixes.

function strings(x: unknown): string[] {
  if (typeof x === 'string') return [x];
  if (x === null || typeof x !== 'object') return [];
  return Object.values(x).flatMap(strings);
}
const ALL = [...strings(LIVE), ...strings(PROMPTS), ...strings(NIGHT_LIFE), ...strings(FIX_LINES), ...strings(DOUBT), ...strings(REPLIES)];

describe('the S19 table', () => {
  test('every caption page fits two rows, filled with a long name; three pages at most', () => {
    for (const t of ALL) {
      const pages = captionPages(t, { person: 'Wilhelmina' });
      expect(pages.length, t).toBeGreaterThan(0);
      expect(pages.length, t).toBeLessThanOrEqual(3);
      for (const page of pages) expect(wrapCaption(page.trim()).length, page).toBeLessThanOrEqual(CAPTION_ROWS);
    }
  });
  test('a fix line is one page; a tier-3 reaction one page, a tier-2 two at most', () => {
    for (const t of strings(FIX_LINES)) expect(t, t).not.toContain('{next}');
    for (const tr of LIVE_TRIGGERS) {
      for (const t of strings(LIVE[tr][3])) expect(t, `${tr}.3`).not.toContain('{next}');
      for (const t of strings(LIVE[tr][2])) expect(t.split('{next}').length, `${tr}.2`).toBeLessThanOrEqual(2);
    }
  });
  test('only pages, pauses and {person} as marks, and every line can be voiced', () => {
    for (const t of ALL) {
      expect(t.replace(/\{p2?\}|\{person\}|\{next\}/g, ''), t).not.toMatch(/[{}]/);
      expect(voicePieces(t), t).not.toBeNull();
    }
  });
  test('every trigger has three tiers; every day has a prompted TODO; every patch rule a fix line', () => {
    for (const t of LIVE_TRIGGERS) for (const tier of [1, 2, 3] as const) expect(LIVE[t][tier].b.length, `${t}.${tier}`).toBeGreaterThan(0);
    for (let d = 1; d <= 7; d++) expect(dayTodos(d).some((id) => PROMPTS[id] !== undefined), `day ${d}`).toBe(true);
    for (let r = 1; r <= 21; r++) expect(FIX_LINES[`P${r}`], `P${r}`).toBeDefined();
  });
  test('lineTemplate reads every live id back', () => {
    for (const [id, text] of Object.entries(REPLIES)) {
      expect(id.length).toBeLessThanOrEqual(40);
      expect(lineTemplate(id, 'b'), id).toBe(text);
    }
    expect(lineTemplate('live.climbStart.2.0', 'b')).toBe(LIVE.climbStart[2].b[0]);
    expect(lineTemplate('prompt.ask.1b.1', 'o')).toBe(PROMPTS['todo.1.b']!.ask.b[1]);
    expect(lineTemplate('prompt.request.getup', 'k')).toBe(PROMPTS['todo.getup']!.request);
    expect(lineTemplate('nightlife.rest.0', 'k')).toBe(NIGHT_LIFE.rest.k[0]);
    expect(lineTemplate('fix.P21', 's')).toBe(FIX_LINES.P21!.s);
    expect(liveTemplate('doubt.2', 'o')).toBe(DOUBT.o![2]);
    expect(liveTemplate('live.nope.1.0', 'b')).toBeNull();
  });
});

function ctx(dev: DevSave, stage: HumanityStage = 'b'): VoiceCtx {
  return { dev, seed: 5, stage, nameOf: (s) => s, heard: heardOf(dev) };
}
/** Writes a `said` entry of `id` on day 1, as DevVoice does for a line it begins. */
const said = (dev: DevSave, id: string, day = 1): void => void appendEntry(dev, entryAt(dev, tpAt(day, '12:00'), 'said', id, 'b'));

describe('LivePicker', () => {
  test('one line per GAP seconds', () => {
    const dev = newDev(), p = new LivePicker(1);
    p.offer({ kind: 'react', trigger: 'climbStart' }, 0);
    const a = p.next(0, ctx(dev), 1, false);
    expect(a?.id).toMatch(/^live\.climbStart\.1\.\d$/);
    said(dev, a!.id);
    p.offer({ kind: 'react', trigger: 'maze' }, 5);
    expect(p.next(5, ctx(dev), 1, false)).toBeNull(); // within the gap
    p.offer({ kind: 'prompt', todo: 'todo.1.a', rung: 'ask' }, GAP);
    expect(p.next(GAP, ctx(dev), 1, false)?.id).toMatch(/^prompt\.ask\.1a\.\d$/);
  });

  test('a reaction needs only REACT_GAP after a line; a prompt the full GAP', () => {
    const dev = newDev(), p = new LivePicker(1);
    p.offer({ kind: 'prompt', todo: 'todo.1.a', rung: 'ask' }, 0);
    said(dev, p.next(0, ctx(dev), 1, false)!.id);
    p.offer({ kind: 'react', trigger: 'climbStart' }, REACT_GAP);
    expect(p.next(REACT_GAP, ctx(dev), 1, false)?.id).toMatch(/^live\.climbStart\./);
    p.offer({ kind: 'prompt', todo: 'todo.1.a', rung: 'again' }, REACT_GAP * 2);
    expect(p.next(REACT_GAP * 2, ctx(dev), 1, false)).toBeNull();
  });

  test('the highest priority wins a burst, and nothing while busy', () => {
    const p = new LivePicker(1), dev = newDev();
    p.offer({ kind: 'prompt', todo: 'todo.1.a', rung: 'ask' }, 0);
    p.offer({ kind: 'react', trigger: 'maze' }, 0);
    expect(p.next(0, ctx(dev), 1, true)).toBeNull();
    expect(p.next(1, ctx(dev), 1, false)?.id).toMatch(/^prompt\.ask/);
  });

  test('tiers climb with repeats this pass, and start again in a new pass', () => {
    const dev = newDev(), p = new LivePicker(2);
    for (let i = 0; i < 2; i++) said(dev, `live.climbStart.${i + 1}.0`);
    let got: string | null = null;
    for (let t = 0; t < 40 && got === null; t++) {
      p.offer({ kind: 'react', trigger: 'climbStart' }, t * GAP);
      got = p.next(t * GAP, ctx(dev), 1, false)?.id ?? null;
    }
    expect(got).toMatch(/^live\.climbStart\.3\./);
    dev.pass = 1;
    const fresh = new LivePicker(3);
    let id: string | null = null;
    for (let t = 0; t < 40 && id === null; t++) {
      fresh.offer({ kind: 'react', trigger: 'climbStart' }, t * GAP);
      id = fresh.next(t * GAP, ctx(dev), 1, false)?.id ?? null;
    }
    expect(id).toMatch(/^live\.(climbStart|lastTime)\.1\./);
  });

  test("in a later test of the same game, a tier whose lines were all heard gives way to the next", () => {
    const dev = newDev(), p = new LivePicker(3), heard = new Set(LIVE.climbTop[1].b);
    p.offer({ kind: 'react', trigger: 'climbTop' }, 0);
    expect(p.next(0, { ...ctx(dev), heard }, 1, false)?.id).toMatch(/^live\.climbTop\.2\./);
    expect(p.dry).toBe(false);
    for (const t of [2, 3] as const) for (const l of LIVE.climbTop[t].b) heard.add(l);
    p.offer({ kind: 'react', trigger: 'climbTop' }, 100);
    expect(p.next(100, { ...ctx(dev), heard }, 1, false)).toBeNull();
    expect(p.dry).toBe(true);
  });

  test("the glass box is the fire axe's: Bram's, out of the stump, never brings that line", () => {
    const box = LIVE.axe[1].b[0]!;
    expect(box).toContain('glass box');
    const said = (subject: string) => new Set(Array.from({ length: 40 }, (_, seed) => {
      const p = new LivePicker(seed);
      p.offer({ kind: 'react', trigger: 'axe', subject }, 0);
      return p.next(0, { ...ctx(newDev()), seed }, 1, false)?.text;
    }));
    expect(said('bram')).not.toContain(box);
    expect(said('bram')).toContain(LIVE.axe[1].b[1]);
    expect(said('cass')).toContain(box);
  });

  test('the chase won has its own line, at once or late, even with every other task praised already; once', () => {
    for (const rung of ['done', 'late'] as const) {
      const dev = newDev(), p = new LivePicker(1), win = PROMPTS['todo.3.a']!.done!.b[0]!;
      for (const [i] of PROMPTS['todo.1.a']![rung]!.b.entries()) said(dev, `prompt.${rung}.1a.${i}`);
      p.offer({ kind: 'prompt', todo: 'todo.3.a', rung }, 0);
      const l = p.next(0, ctx(dev), 2, false);
      expect(l).toMatchObject({ id: `prompt.${rung}.3a.0`, text: win });
      said(dev, l!.id, 2);
      p.offer({ kind: 'prompt', todo: 'todo.3.a', rung }, 200);
      expect(p.next(200, ctx(dev), 3, false)).toBeNull();
    }
  });

  test('a stale reaction is let go; a doubt only once a day', () => {
    const dev = newDev(), p = new LivePicker(1);
    p.offer({ kind: 'react', trigger: 'axe' }, 0);
    expect(p.next(7, ctx(dev), 1, false)).toBeNull();
    // Up on the wall, or in the maze: it is still so when the dev has finished what they were telling.
    p.offer({ kind: 'react', trigger: 'climbTop' }, 10);
    expect(p.next(20, ctx(dev), 1, true)).toBeNull();
    expect(p.next(30, ctx(dev), 1, false)?.id).toMatch(/^live\.climbTop\.1\./);
    p.offer({ kind: 'react', trigger: 'maze' }, 50);
    expect(p.next(50 + LINGER + 1, ctx(dev), 1, false)).toBeNull();
    p.offer({ kind: 'doubt' }, 100);
    const d = p.next(100, ctx(dev), 1, false);
    expect(d?.id).toMatch(/^doubt\.\d$/);
    said(dev, d!.id);
    p.offer({ kind: 'doubt' }, 200);
    expect(p.next(200, ctx(dev), 1, false)).toBeNull();
  });
});

describe('promptStep', () => {
  test('refusing a cut is an answer, even if the dev has just realised the player is human', () => {
    const dev = newDev();
    said(dev, 'prompt.ask.6a.0', 6);
    appendEntry(dev, entryAt(dev, tpAt(6, '09:00'), 'refuse_cut'));
    const step = (stage: HumanityStage) => promptStep(tpAt(6, '20:05'), dev, stage, ['todo.6.a'], 0);
    for (const stage of ['b', 'k'] as const) {
      expect(step(stage)).toEqual({ wants: [{ kind: 'prompt', todo: 'todo.6.a', rung: 'refuse' }], ignored: [] });
    }
    said(dev, 'prompt.refuse.6a.0', 6);
    expect(step('b')).toEqual({ wants: [], ignored: [] });
    appendEntry(dev, entryAt(dev, tpAt(6, '20:05'), 'todo', 'todo.6.a'));
    expect(step('b').wants).toEqual([{ kind: 'prompt', todo: 'todo.6.a', rung: 'done' }]);
  });
  const todos: TodoId[] = ['todo.1.a', 'todo.1.b'];
  test('the build cannot call the centre test ignored while the eight-second hold is still in progress', () => {
    const dev = newDev();
    said(dev, 'prompt.ask.2b.0', 2);
    const at = (t: number) => promptStep({ day: 2, phase: 'night', t }, dev, 'b', ['todo.2.b'], 0);
    expect(at(0).ignored).toEqual([]);
    expect(at(7.99).ignored).toEqual([]);
    expect(at(8.1).ignored).toEqual(['todo.2.b']);
  });

  test('a chase on night three can still return until the gates reopen', () => {
    const dev = newDev();
    said(dev, 'prompt.ask.3a.0', 3);
    const at = (hhmm: string) => promptStep(tpAt(3, hhmm), dev, 'b', ['todo.3.a'], 0).ignored;
    expect(at('04:59')).toEqual([]);
    expect(at('05:00')).toEqual(['todo.3.a']);
  });

  test("a save from before the two nights changed places: night 2's chase was never asked for, and the centre test is done", () => {
    const dev = newDev(), rungs = (day: number, hhmm: string, id: TodoId) => promptStep(tpAt(day, hhmm), dev, 'b', [id], 0);
    for (const id of ['todo.2.a', 'todo.2.b']) appendEntry(dev, entryAt(dev, tpAt(2, '19:00'), 'todo', id));
    expect(rungs(2, '05:10', 'todo.3.a')).toEqual({ wants: [], ignored: [] });
    expect(rungs(3, '20:40', 'todo.2.b')).toEqual({ wants: [], ignored: [] });
  });

  test("after a Continue the day's ask, heard already, counts as asked: its reminder still comes", () => {
    const at = (heard: Set<string>, pass = 0) => promptStep(tpAt(7, '18:10'), { ...newDev(), pass }, 'b', ['todo.7.a'], 0, heard).wants;
    const asks = new Set(PROMPTS['todo.7.a']!.ask.b);
    expect(at(new Set())).toEqual([{ kind: 'prompt', todo: 'todo.7.a', rung: 'ask' }]);
    expect(at(asks)).toEqual([{ kind: 'prompt', todo: 'todo.7.a', rung: 'rephrase' }]);
    expect(at(asks, 1)).toEqual([{ kind: 'prompt', todo: 'todo.7.a', rung: 'ask' }]); // heard in an earlier test, not today
  });

  test('prompted when doable, not before', () => {
    const dev = newDev();
    const at = (hhmm: string) => promptStep(tpAt(1, hhmm), dev, 'b', todos, 0).wants;
    expect(at('12:10')).toEqual([{ kind: 'prompt', todo: 'todo.1.a', rung: 'ask' }]);
    said(dev, 'prompt.ask.1a.0');
    expect(at('16:30')).toEqual([{ kind: 'prompt', todo: 'todo.1.a', rung: 'rephrase' }]); // 1.b's window not yet open
    expect(at('17:05').map((w) => w.kind === 'prompt' && w.todo)).toContain('todo.1.b');
  });

  test('one reminder, past the middle of the window (none in a short one), then nothing more till its end', () => {
    const { from, until } = windowOf('todo.2.a', 2);
    const at = remindAt(from, until)!;
    expect((at - from) / (until - from)).toBeCloseTo(0.55);
    expect(remindAt(...Object.values(windowOf('todo.1.b', 1)) as [number, number])).toBeNull();
    const dev = newDev();
    said(dev, 'prompt.ask.2a.0', 2);
    const wants = (hhmm: string) => promptStep(tpAt(2, hhmm), dev, 'b', ['todo.2.a'], 0).wants;
    expect(wants('12:00')).toEqual([]);
    expect(wants('14:30')).toEqual([{ kind: 'prompt', todo: 'todo.2.a', rung: 'rephrase' }]);
    said(dev, 'prompt.rephrase.2a.0', 2);
    expect(wants('18:00')).toEqual([]);
    const end = promptStep(tpAt(2, '20:00'), dev, 'b', ['todo.2.a'], 0);
    expect(end.wants).toEqual([{ kind: 'prompt', todo: 'todo.2.a', rung: 'giveUp' }]);
    expect(end.ignored).toEqual(['todo.2.a']);
    appendEntry(dev, entryAt(dev, tpAt(2, '20:00'), 'ignored', 'todo.2.a'));
    expect(promptStep(tpAt(2, '20:00'), dev, 'b', ['todo.2.a'], 0).ignored).toEqual([]);
  });

  test('no rule hangs on a caption: a TODO whose prompt was never spoken is ignored all the same, without a word', () => {
    const end = promptStep(tpAt(2, '20:00'), newDev(), 'b', ['todo.2.a'], 0);
    expect(end).toEqual({ wants: [], ignored: ['todo.2.a'] });
    // The fault check first shows in the middle of a day: that day it cannot be late.
    const dev = newDev();
    for (const s of ['a', 'b', 'c', 'd', 'e', 'f']) appendEntry(dev, entryAt(dev, tpAt(2, '19:50'), 'callright', s));
    expect(promptStep(tpAt(2, '20:10'), dev, 'b', ['todo.check'], 0).ignored).toEqual([]);
    expect(promptStep(tpAt(3, '20:10'), dev, 'b', ['todo.check'], 0).ignored).toEqual(['todo.check']);
  });

  test('done after a rung says late; done before any says done', () => {
    const dev = newDev();
    said(dev, 'prompt.ask.1a.0');
    appendEntry(dev, entryAt(dev, tpAt(1, '13:00'), 'todo', 'todo.1.a'));
    expect(promptStep(tpAt(1, '13:00'), dev, 'b', ['todo.1.a'], 0).wants).toEqual([{ kind: 'prompt', todo: 'todo.1.a', rung: 'done' }]);
    const dev2 = newDev();
    said(dev2, 'prompt.ask.1a.0');
    said(dev2, 'prompt.rephrase.1a.0');
    appendEntry(dev2, entryAt(dev2, tpAt(1, '17:00'), 'todo', 'todo.1.a'));
    expect(promptStep(tpAt(1, '17:00'), dev2, 'b', ['todo.1.a'], 0).wants).toEqual([{ kind: 'prompt', todo: 'todo.1.a', rung: 'late' }]);
  });

  test('stage k asks, never nags', () => {
    const dev = newDev();
    expect(promptStep(tpAt(2, '10:00'), dev, 'k', ['todo.2.a'], 0).wants).toEqual([{ kind: 'prompt', todo: 'todo.2.a', rung: 'request' }]);
    said(dev, 'prompt.request.2a', 2);
    const late = promptStep(tpAt(2, '20:00'), dev, 'k', ['todo.2.a'], 0);
    expect(late).toEqual({ wants: [], ignored: [] });
  });
});

describe('the night', () => {
  test('when the queue finally clears after one, skip the stale nine o’clock dinner', () => {
    expect(nightWant(tpAt(1, '01:05'), newDev())).toEqual({ kind: 'night', id: 'stillUp' });
    expect(nightWant(tpAt(1, '05:00'), newDev())).toBeNull(); // "One in the morning" is not said at five, where a rollback wakes
  });
  test('rest after 21:00, then not asleep at 22:30, still up at 01:00, up at dawn', () => {
    const dev = newDev();
    expect(nightWant(tpAt(1, '20:00'), dev)).toBeNull();
    expect(nightWant(tpAt(1, '21:01'), dev)).toEqual({ kind: 'night', id: 'rest' });
    said(dev, 'nightlife.rest.0');
    expect(nightWant(tpAt(1, '22:00'), dev)).toBeNull();
    expect(nightWant(tpAt(1, '22:31'), dev)).toEqual({ kind: 'night', id: 'notAsleep' });
    said(dev, 'nightlife.notAsleep.0');
    expect(nightWant(tpAt(1, '01:10'), dev)).toEqual({ kind: 'night', id: 'stillUp' });
    said(dev, 'nightlife.stillUp.1');
    expect(nightWant(tpAt(1, '05:40'), dev)).toEqual({ kind: 'night', id: 'dawnUp' });
  });

  test("a build's fix lines: one per rule, the bot's own first, three at most", () => {
    const heard = new Heard();
    const line = (rule: string, mine: boolean) => ({ id: 'x', text: 'x', mine, rule });
    const ls = fixLines({ day: 1, build: 1, lines: [line('P6', false), line('P3', true), line('P3', true), line('P10', false), line('P11', true)] } as never, 'b', heard);
    expect(ls.map((l) => l.id)).toEqual(['fix.P3', 'fix.P11', 'fix.P6']);
    heard.add(FIX_LINES.P3!.b);
    expect(fixLines({ day: 2, build: 1, lines: [line('P3', true)] } as never, 'b', heard)).toEqual([]);
  });
});

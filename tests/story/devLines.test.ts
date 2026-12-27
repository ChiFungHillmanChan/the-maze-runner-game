import { describe, expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { tpAt } from '../../src/core/hours';
import {
  MAX_REACTIONS, buildCall, caughtLine, devHistory, duskLines, lineTemplate, lunchLines, nightLine, openerLine, pickPool, saidEntry, saidThisPass, stageLine,
  type DevLine, type VoiceCtx,
} from '../../src/story/devLines';
import { appendEntry, entryAt, newDev, type DevSave, type LogKind } from '../../src/story/devlog';
import type { HumanityStage } from '../../src/story/humanity';
import { defaultNameOf } from '../../src/story/patches';
import { LUNCH_OPENERS } from '../../src/story/script/s3';
import { DUSK_REACTIONS, EDIT_REMARKS } from '../../src/story/script/s4';
import { META_LINES } from '../../src/story/script/s16';
import { finalText } from '../../src/story/typer';
import { Heard } from '../../src/story/heard';
import { heardOf } from './heardOf';

// The dev's composer (§15, §17.1; S2–S4, S6, S16): what is said when, by the log and the stage.

const ctx = (dev: DevSave, stage: HumanityStage = 'b', seed = 7): VoiceCtx => ({ dev, seed, stage, nameOf: defaultNameOf, heard: heardOf(dev) });
const log = (d: DevSave, tp: TimePoint, kind: LogKind, subject?: string, place?: string, n = 1): void => {
  appendEntry(d, entryAt(d, tp, kind, subject, place, n));
};
/** Says `l` as the voice does: a `said` entry at `tp`. */
const say = (d: DevSave, tp: TimePoint, l: DevLine): void => {
  const e = saidEntry(l);
  log(d, tp, 'said', e.subject, e.place);
};
const ids = (ls: readonly DevLine[]): string[] => ls.map((l) => l.id.replace(/\.\d+$/, '.#'));

test('stageLine: the stage, else the nearest lower stage; none below', () => {
  expect(stageLine(META_LINES['meta.pause'], 'o')).toBe(META_LINES['meta.pause'].b);
  expect(stageLine(META_LINES['meta.pause'], 's')).toBe(META_LINES['meta.pause'].b);
  expect(stageLine(META_LINES['meta.pause'], 'k')).toBe(META_LINES['meta.pause'].k);
  expect(stageLine(DUSK_REACTIONS['dusk.sunset3'], 'b')).toBeNull();
});

describe('pools', () => {
  test('every line of a pool is picked once, then none', () => {
    for (const [slot, pool] of [['dusk.edit', EDIT_REMARKS], ['lunch.open', LUNCH_OPENERS.b]] as const) {
      const h = new Heard(), picks: number[] = [];
      for (let i = pickPool(slot, pool, 3, h); i !== null; i = pickPool(slot, pool, 3, h)) {
        picks.push(i);
        h.add(pool[i]!);
      }
      expect([...picks].sort((a, b) => a - b), slot).toEqual(pool.map((_, i) => i));
    }
  });

  test('an allowed list keeps the rest out; the same words in another slot count as heard', () => {
    const h = new Heard();
    expect(pickPool('x', ['a', 'b', 'c'], 1, h, [2])).toBe(2);
    h.add('c');
    expect(pickPool('x', ['a', 'b', 'c'], 1, h, [2])).toBeNull();
    expect(pickPool('y', ['c.', 'c{p}'], 1, h)).toBe(0);
  });

  test('picks are seeded: one run says the same as it replays', () => {
    expect(pickPool('dusk.edit', EDIT_REMARKS, 42, new Heard())).toBe(pickPool('dusk.edit', EDIT_REMARKS, 42, new Heard()));
  });
});

describe('lunch (S3)', () => {
  test('"Back to work." alone on day 1; days 2–7: an opener, the morning\'s reactions by priority (two at most), a closer, all with the fork', () => {
    const d = newDev();
    expect(lunchLines(ctx(d), 1).map((l) => l.id)).toEqual(['open.backtowork']);
    expect(lunchLines(ctx(d), 1, true)).toEqual([]); // the thread's beat in its place
    log(d, tpAt(2, '07:00'), 'maze');
    for (let i = 0; i < 4; i++) log(d, tpAt(2, '08:00'), 'talk', 'kit');
    log(d, tpAt(2, '09:00'), 'climb', 'north');
    const ls = lunchLines(ctx(d, 'o'), 2);
    expect(ids(ls)).toEqual(['lunch.open.#', 'lunch.wall', 'lunch.talk', 'lunch.close.#']);
    expect(ls.length).toBe(2 + MAX_REACTIONS);
    expect(ls.every((l) => l.glyph === 'lunch' && l.stage === 'o')).toBe(true);
    expect(finalText(ls[2]!.text, ls[2]!.fills)).toBe("Kit, 4 times. Bots don't have favourites.");
  });

  // "It's at the wall again", said to a player who had climbed at nine and stood at the duty board (blind round 5).
  test('the bare "It\'s at the wall again" waits for a climb within the last hour; the later stages say it of the morning', () => {
    const at = (time: string, stage: 'b' | 'o' | 's' | 'k'): string[] => {
      const d = newDev();
      log(d, tpAt(2, time), 'climb', 'north');
      return ids(lunchLines(ctx(d, stage), 2));
    };
    expect(at('09:00', 'b')).toEqual(['lunch.open.#', 'lunch.base', 'lunch.close.#']);
    expect(at('11:45', 'b')).toEqual(['lunch.open.#', 'lunch.wall', 'lunch.base', 'lunch.close.#']);
    for (const s of ['o', 's', 'k'] as const) expect(at('09:00', s), s).toContain('lunch.wall');
  });

  test('an empty morning says lunch.none; an S16 line due takes a free reaction slot, once a run', () => {
    const d = newDev();
    expect(ids(lunchLines(ctx(d), 2))).toEqual(['lunch.open.#', 'lunch.none', 'lunch.close.#']);
    for (let i = 0; i < 5; i++) log(d, tpAt(2, '07:00'), 'pause');
    const ls = lunchLines(ctx(d, 'k'), 2);
    expect(ids(ls)).toEqual(['lunch.open.#', 'lunch.base', 'meta.pause', 'lunch.close.#']);
    expect(ls[2]!.text).toBe(META_LINES['meta.pause'].k);
    say(d, tpAt(2, '12:31'), ls[2]!);
    expect(ids(lunchLines(ctx(d, 'k'), 2))).toEqual(['lunch.open.#', 'lunch.base', 'lunch.close.#']);
  });
});

describe('dusk (S4)', () => {
  test("day 1: S2's open.dusk1, the day's reactions in S4.0's order, an editing remark with the zone; the editor glyph", () => {
    const d = newDev();
    log(d, tpAt(1, '13:00'), 'caught', 'kit');
    log(d, tpAt(1, '14:00'), 'climb', 'north');
    log(d, tpAt(1, '15:00'), 'fell');
    const ls = duskLines(ctx(d, 'o'), 1, 'Mossdeep');
    expect(ids(ls)).toEqual(['open.dusk1', 'dusk.climb', 'dusk.caught', 'dusk.edit.#']);
    expect(ls.every((l) => l.glyph === 'editor')).toBe(true);
    expect(finalText(ls[2]!.text, ls[2]!.fills)).toBe('Caught again. The log says it was Kit.');
    expect(ls[3]!.fills).toEqual({ zone: 'Mossdeep' });
  });

  test('day 2 reads since yesterday\'s reading; nothing: dusk.none', () => {
    const d = newDev();
    log(d, tpAt(1, '17:00'), 'climb', 'north'); // read at day 1's dusk
    log(d, tpAt(2, '10:00'), 'todo', 'water'); // a TODO done: no todo_none
    expect(ids(duskLines(ctx(d), 2, 'Sunscar'))).toEqual(['dusk.open.#', 'dusk.none', 'dusk.edit.#']);
    log(d, tpAt(1, '19:00'), 'fell'); // after day 1's reading: day 2 reads it
    expect(ids(duskLines(ctx(d), 2, 'Sunscar'))).toEqual(['dusk.open.#', 'dusk.fell', 'dusk.edit.#']);
  });

  test("the later lanes' extras: the cut first, the warning after S4.0's, the bench in place of the sunset (from Odd bot)", () => {
    const d = newDev();
    log(d, tpAt(2, '17:30'), 'sunset', undefined, 'top');
    expect(ids(duskLines(ctx(d, 'o'), 2, 'z', { cut: 'fen', sunset3: true }))).toEqual(['dusk.open.#', 'dusk.cut', 'dusk.sunset3', 'dusk.edit.#']);
    expect(ids(duskLines(ctx(d, 'b'), 2, 'z', { sunset3: true, cutWarn: 'juno' }))).toEqual(['dusk.open.#', 'dusk.sunset', 'dusk.cut_warn', 'dusk.edit.#']);
    log(d, tpAt(2, '17:40'), 'fell');
    expect(ids(duskLines(ctx(d, 'b'), 2, 'z', { cutWarn: 'juno' }))).toEqual(['dusk.open.#', 'dusk.sunset', 'dusk.fell', 'dusk.edit.#']);
    const cut = duskLines(ctx(d, 'o'), 2, 'z', { cut: 'fen' })[1]!;
    expect(finalText(cut.text, cut.fills)).toBe('Fen. Zero interactions, two days. Cutting.');
  });

  test("the build call: S2's open.build1 on day 1, S4.4's pool after; the night's two lines by stage", () => {
    const d = newDev();
    expect(buildCall(ctx(d), 1)?.id).toBe('open.build1');
    expect(buildCall(ctx(d, 'k'), 2)?.id).toMatch(/^dusk\.build\.[01]$/);
    expect(nightLine(ctx(d, 'o'), 2)).toBeNull();
    expect(nightLine(ctx(d, 's'), 2)?.id).toBe('night.00');
    expect(nightLine(ctx(d, 's'), 'dawn')).toBeNull();
    expect(nightLine(ctx(d, 'k'), 'dawn')?.id).toBe('night.dawn');
    expect(nightLine(ctx(d, 'k'), 3)).toBeNull();
  });
});

describe('the dev remembers (S6)', () => {
  test('the waking after a catch: none without one; the Husk\'s name; the same Husk twice; a nameless catch', () => {
    const d = newDev();
    expect(caughtLine(ctx(d))).toBeNull();
    log(d, tpAt(2, '10:00'), 'caught', 'kit');
    const once = caughtLine(ctx(d, 's'))!;
    expect(finalText(once.text, once.fills)).toBe("Kit got you. You're OK. It's just this morning again.");
    log(d, tpAt(2, '11:00'), 'caught', 'kit');
    const twice = caughtLine(ctx(d, 'b'))!;
    expect([twice.id, finalText(twice.text, twice.fills)]).toEqual(['caught.twice', 'Kit. Twice now.']);
    log(d, tpAt(2, '11:30'), 'caught', 'other');
    expect(caughtLine(ctx(d, 's'))!.id).toBe('caught.plain');
    expect(caughtLine(ctx(d, 'o'))!.id).toBe('caught.1');
  });

  test("a catch that went back to dusk says so, in order, each once, and never of the morning", () => {
    const d = newDev(), heard = new Set<string>(), said: string[] = [];
    log(d, tpAt(2, '22:00'), 'caught', 'kit');
    log(d, tpAt(2, '22:10'), 'caught', 'kit');
    for (let l = caughtLine({ ...ctx(d), heard }, true); l; l = caughtLine({ ...ctx(d), heard }, true)) {
      said.push(l.id);
      expect(finalText(l.text, l.fills)).not.toMatch(/morning|dawn/);
      if (l.id.startsWith('caught.dusk.')) expect(lineTemplate(l.id, 'b')).toBe(l.text);
      heard.add(l.text);
    }
    expect(said).toEqual(['caught.dusk.0', 'caught.dusk.1', 'caught.dusk.2', 'caught.twice', 'caught.plain']);
  });

  test("the next run's line (S6.1), then its repeats (S6.2)", () => {
    const d = newDev();
    expect(openerLine(ctx(d), 'sunset', 1, '004')).toMatchObject({ id: 'next.sunset', text: 'New build. I left the bench in.' });
    expect(openerLine(ctx(d), 'sunset', 2, '005')).toMatchObject({ id: 'again.sunset.2', text: 'Again? …Yeah. Again.' });
    expect(openerLine(ctx(d), 'sunset', 9, '012')).toMatchObject({ id: 'again.sunset.3', text: "Every time. It's still good." });
    expect(openerLine(ctx(d), 'late', 3, '012')?.id).toBe('next.late');
    expect(openerLine(ctx(d), 'idle', 1, '002')).toBeNull();
    const w = openerLine(ctx(d), 'write', 1, '007')!;
    expect(finalText(w.text, w.fills)).toBe('Test #007. Someone left a name in my files. I kept it.');
  });
});

describe('the Log tab (§17.1)', () => {
  test('a continued save keeps the original words and names beside rewritten lines with the same id', () => {
    const d = newDev(), tp = tpAt(2, '12:00');
    const id = 'live.talk.2.0', text = lineTemplate(id, 's')!;
    log(d, tp, 'said', id, 's:Kit');
    say(d, tp, { id, text, stage: 's', fills: { person: 'Kit' }, glyph: null });
    expect(d.log[1]).toMatchObject({ subject: id, place: 's2:Kit' });
    expect(devHistory(d).map((r) => r.text)).toEqual([
      'Kit again. The bot was testing the same lines twice, as thorough bots do. Fine.',
      finalText(text, { person: 'Kit' }),
    ]);
  });

  test('retired pool indices and old stage overrides survive without changing unaffected entries', () => {
    const d = newDev(), tp = tpAt(2, '12:00');
    log(d, tp, 'said', 'piece.button.press1.1', 'o');
    log(d, tp, 'said', 'piece.button.near.0', 's');
    log(d, tp, 'said', 'piece.button.press2.0', 'k');
    log(d, tp, 'said', 'piece.button.press1.1', 'k'); // never a valid choice at this stage
    for (const stage of ['k', 'b'] as const) {
      const id = 'piece.button.press1.0';
      say(d, tp, { id, stage, text: lineTemplate(id, stage)!, fills: {}, glyph: null });
    }
    expect(d.log.slice(-2).map((e) => e.place)).toEqual(['k', 'b2']);
    expect(devHistory(d).map((r) => r.text)).toEqual([
      "Please don't.", "A button. It'll leave it. It's a bot. Bots don't wonder about things. Do they.",
      'Two.', 'OK. One press. Fair.', 'An hour.',
    ]);
  });

  test('every line said reads back from its `said` entry: day, clock, words, glyph', () => {
    const d = newDev();
    log(d, tpAt(2, '08:00'), 'talk', 'kit', undefined, 12);
    const lunch = lunchLines(ctx(d, 's'), 2);
    lunch.forEach((l) => say(d, tpAt(2, '12:30'), l));
    const dusk = duskLines(ctx(d, 'k'), 2, 'Ashen Reach');
    dusk.forEach((l) => say(d, tpAt(2, '18:00'), l));
    const night = nightLine(ctx(d, 'k'), 'dawn')!;
    say(d, tpAt(2, '05:00'), night);
    const rows = devHistory(d);
    const all = [...lunch, ...dusk, night];
    expect(rows.map((r) => r.text)).toEqual(all.map((l) => finalText(l.text, l.fills)));
    expect(rows[0]).toMatchObject({ day: 2, time: '12:30', glyph: 'lunch' });
    expect(rows[lunch.length]).toMatchObject({ day: 2, time: '18:00', glyph: 'editor' });
    expect(rows[rows.length - 1]).toMatchObject({ day: 2, time: '05:00', glyph: 'editor' });
    expect(rows.some((r) => r.text === 'You like Kit.')).toBe(true);
  });

  test('a said entry keeps its stage and fills in 40 printable characters; unknown ids read as nothing', () => {
    expect(saidEntry({ id: 'lunch.talk', text: '{person}, {n} times.', fills: { person: 'Kit', n: 4 }, stage: 'o' })).toEqual({ subject: 'lunch.talk', place: 'o:Kit|4' });
    expect(saidEntry({ id: 'dusk.edit.3', text: '{zone} looks wrong. Fixing.', fills: { zone: 'A|B ☃' }, stage: 'b' })).toEqual({ subject: 'dusk.edit.3', place: 'b:A/B ?' });
    expect(saidEntry({ id: 'open.wake', text: '…OK.', fills: {}, stage: 'k' }).place).toBe('k');
    expect(lineTemplate('nope.1', 'b')).toBeNull();
    const d = newDev();
    log(d, tpAt(1, '12:00'), 'said', 'nope');
    log(d, tpAt(1, '12:00'), 'said', 'open.wake', 'b');
    expect(devHistory(d).map((r) => r.text)).toEqual(['…OK. Bot, get up.']);
  });
});

test("day 1's S2 dusk lines are said once a game: a replayed day 1, and a new pass's, dusks from the pools", () => {
  const dev = newDev();
  const c: VoiceCtx = { dev, seed: 5, stage: 'b', nameOf: defaultNameOf, heard: heardOf(dev) };
  const say = (l: DevLine): void => {
    const e = saidEntry(l);
    appendEntry(dev, entryAt(dev, tpAt(1, '18:00'), 'said', e.subject, e.place));
  };
  appendEntry(dev, entryAt(dev, tpAt(1, '17:00'), 'todo', 'x'));
  const first = duskLines(c, 1, 'North', {});
  expect([first[0]!.id, buildCall(c, 1)?.id]).toEqual(['open.dusk1', 'open.build1']);
  first.forEach(say);
  say(buildCall(c, 1)!);
  expect([saidThisPass(dev, 'open.dusk1'), saidThisPass(dev, 'open.build1'), saidThisPass(dev, 'open.wake')]).toEqual([true, true, false]);
  expect(duskLines(c, 1, 'North', {})[0]!.id).toMatch(/^dusk\.open\.\d+$/);
  expect(buildCall(c, 1)?.id).toMatch(/^dusk\.build\.\d+$/);
  const next = { ...dev, pass: dev.pass + 1 };
  expect(saidThisPass(next, 'open.dusk1')).toBe(false);
  expect(duskLines({ ...c, dev: next }, 1, 'North', {}).map((l) => l.id)).not.toContain('open.dusk1');
});

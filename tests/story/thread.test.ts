import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { TimePoint } from '../../src/core/clock';
import { tpAt } from '../../src/core/hours';
import { DevVoice, type VoiceHost } from '../../src/game/devVoice';
import type { StepFrame } from '../../src/game/system';
import { lineTemplate } from '../../src/story/devLines';
import { CYCLE, PHASE_START, absOf, appendEntry, buildTime, ctOf, entryAt, newDev, type DevSave, type LogKind } from '../../src/story/devlog';
import { Heard, NOTHING_HEARD, type HeardView } from '../../src/story/heard';
import type { HumanityStage } from '../../src/story/humanity';
import { DUSK_OPENERS } from '../../src/story/script/s4';
import { LUNCH_CLOSERS, LUNCH_OPENERS } from '../../src/story/script/s3';
import { LIVE, NIGHT_LIFE } from '../../src/story/script/s19live';
import { THREAD, THREAD_AGAIN, THREAD_DRY } from '../../src/story/script/s21thread';
import { BEAT_GAP, ThreadClock, beatFacts, closedNow, threadLine, threadTemplate, type BeatFacts, type BeatMoment } from '../../src/story/thread';
import { dayTodos } from '../../src/story/todos';
import { CAPTION_ROWS, captionPages, wrapCaption } from '../../src/story/typer';

// The thread (S21): the dev's one story over seven days.

const ALL = [...Object.values(THREAD), ...THREAD_AGAIN, THREAD_DRY];
const FACTS: BeatFacts = { stage: 'b', pressed: false, allDone: false, cutTonight: false, starts: 1 };
const heardAll = (...texts: string[]): HeardView => {
  const h = new Heard();
  h.add(...texts);
  return h;
};

describe('the words', () => {
  test("are the approved design's, word for word", () => {
    const md = readFileSync('docs/superpowers/specs/2026-12-26-continuing-story-design.md', 'utf8').replace(/\s+/g, ' ');
    for (const t of ALL) expect(md.includes(`\`${t}\``) || md.includes(`"${t}"`), t).toBe(true);
  });

  test('fit the caption, and are read back by their ids', () => {
    for (const t of ALL) for (const page of captionPages(t)) expect(wrapCaption(page.trim()).length, page).toBeLessThanOrEqual(CAPTION_ROWS);
    for (const [k, t] of Object.entries(THREAD)) expect(lineTemplate(`thread.${k}`, 'b')).toBe(t);
    THREAD_AGAIN.forEach((t, i) => expect(lineTemplate(`thread.again.${i + 1}`, 'k')).toBe(t));
    expect(threadTemplate('thread.dry')).toBe(THREAD_DRY);
    expect([threadTemplate('thread.9.noon'), threadTemplate('thread.again.8'), threadTemplate('lunch.none')]).toEqual([null, null, null]);
  });
});

describe('which beat', () => {
  const id = (day: number, at: BeatMoment, f: Partial<BeatFacts> = {}, heard = NOTHING_HEARD): string | null =>
    threadLine(day, at, { ...FACTS, ...f }, heard)?.id ?? null;

  test('the versions, by what the player did and the stage', () => {
    expect(id(2, 'morning')).toBe('thread.2.morning');
    expect(id(2, 'morning', { pressed: true })).toBe('thread.2.morning.pressed');
    expect([id(4, 'morning', { stage: 'o' }), id(4, 'morning', { stage: 's' }), id(4, 'morning', { stage: 'k' })])
      .toEqual(['thread.4.morning', 'thread.4.morning.s', 'thread.4.morning.s']);
    expect([id(6, 'build'), id(6, 'build', { stage: 's' }), id(6, 'build', { cutTonight: true })]).toEqual(['thread.6.build', 'thread.6.build.s', null]);
    expect([id(6, 'night', { stage: 's' }), id(6, 'night', { stage: 'k' })]).toEqual(['thread.6.night', null]);
    expect([id(7, 'dusk'), id(7, 'dusk', { allDone: true }), id(7, 'dusk', { stage: 's', allDone: true }), id(7, 'dusk', { stage: 'k' })])
      .toEqual(['thread.7.dusk', 'thread.7.dusk.done', 'thread.7.dusk.s', null]);
    expect([id(1, 'build'), id(1, 'morning'), id(7, 'night'), id(8, 'dusk')]).toEqual([null, null, null, null]);
  });

  test('told once, in whichever version', () => {
    expect(id(2, 'morning', {}, heardAll(THREAD['2.morning.pressed']))).toBeNull();
    expect(id(4, 'morning', { stage: 's' }, heardAll(THREAD['4.morning']))).toBeNull();
    expect(id(3, 'noon', {}, heardAll(THREAD['3.noon']))).toBeNull();
  });

  test("the second thread: at a dusk whose own beat was told, and only when day 1 has begun again", () => {
    const heard = heardAll(THREAD['1.dusk'], THREAD['3.dusk']);
    expect(id(1, 'dusk', { starts: 1 }, heard)).toBeNull();
    expect(id(1, 'dusk', { starts: 2 }, heard)).toBe('thread.again.1');
    expect(id(2, 'dusk', { starts: 2 }, heard)).toBe('thread.2.dusk'); // a day not reached before
    expect(id(3, 'dusk', { starts: 2 }, heard)).toBe('thread.again.3');
    expect(id(3, 'noon', { starts: 2 }, heardAll(THREAD['3.noon']))).toBeNull();
    // Day 6 has no dusk of its own: its second-game line comes only when night 6 was reached before.
    expect([id(6, 'dusk', { starts: 2 }, heardAll(THREAD['6.noon'])), id(6, 'dusk', { starts: 2 }, heardAll(THREAD['6.night']))]).toEqual([null, 'thread.again.6']);
    expect(id(7, 'dusk', { starts: 2, stage: 'k' }, heardAll(THREAD['7.dusk']))).toBeNull(); // night 6's choice has its own lines
    expect(id(3, 'dusk', { starts: 3 }, heardAll(THREAD['3.dusk'], THREAD_AGAIN[2]))).toBeNull();
  });

  test('the facts, from the log', () => {
    const d = newDev();
    const log = (day: number, kind: LogKind, subject: string, place?: string): void => void appendEntry(d, entryAt(d, { day, phase: 'day', t: 50 }, kind, subject, place));
    log(1, 'setpiece', 'button', 'press');
    log(1, 'setpiece', 'button', 'press');
    expect(beatFacts(d, 'b', 1, false)).toEqual(FACTS);
    log(1, 'setpiece', 'button', 'press');
    expect(beatFacts(d, 'o', 2, true)).toEqual({ stage: 'o', starts: 2, pressed: true, allDone: false, cutTonight: true });
    for (let day = 1; day <= 6; day++) for (const t of dayTodos(day)) log(day, 'todo', t);
    expect(beatFacts(d, 'b', 1, false)).toMatchObject({ allDone: true, cutTonight: true });
  });
});

describe('when: the clock of beats', () => {
  const clock = () => new ThreadClock((day, at) => threadLine(day, at, FACTS, NOTHING_HEARD));
  const ids = (ls: readonly { id: string }[]): string[] => ls.map((l) => l.id);

  test('one waits its gap; one that missed its time is dropped, a fixed one is said before the next', () => {
    const c = clock();
    c.open(1, 'noon');
    expect(c.take(0)?.id).toBe('thread.1.noon');
    c.telling(10);
    c.open(1, 'dusk');
    expect([c.take(10 + BEAT_GAP - 1), c.take(10 + BEAT_GAP)?.id]).toEqual([null, 'thread.1.dusk']);
    c.open(3, 'morning');
    expect(ids(c.open(3, 'noon'))).toEqual([]);
    expect([c.waits(3, 'morning'), c.waits(3, 'noon')]).toEqual([false, true]);
    expect(ids(c.open(3, 'dusk'))).toEqual(['thread.3.noon']);
  });

  test("the clock jumped over it: a fixed one is still told, never the night's once it is over", () => {
    const c = clock();
    for (const at of ['morning', 'noon', 'dusk'] as const) c.miss(5, at);
    expect([c.waits(5, 'noon'), c.waits(5, 'dusk')]).toEqual([false, true]);
    c.miss(6, 'night');
    expect(c.waits(6, 'night')).toBe(false);
    c.open(6, 'night');
    c.endNight();
    expect(c.waits(6, 'night')).toBe(false);
  });
});

// ---- whole weeks, through the real voice ----

type Player = 'sleeper' | 'runner' | 'talker';
interface Said { id: string; day: number; ct: number; real: number; black: boolean }

/** A week of seconds: the player's way of playing, the beats told and when. */
function week(player: Player, o: { stage?: HumanityStage; heard?: Heard; act?: (dev: DevSave, tp: TimePoint) => void } = {}): Said[] {
  const dev = newDev(), heard = o.heard ?? new Heard(), told: Said[] = [];
  let tp = tpAt(1, '12:00'), veiled = false, real = 0;
  const host: VoiceHost = {
    seed: 4, heard, timePoint: () => tp,
    log: {
      dev, stage: () => o.stage ?? 'b', onBuild: null,
      logEvent: (kind, subject, place) => {
        appendEntry(dev, entryAt(dev, tp, kind, subject, place));
        if (kind === 'said' && subject!.startsWith('thread.')) told.push({ id: subject!.slice(7), day: tp.day, ct: ctOf(tp), real, black: veiled });
      },
    },
    caption: { show: () => {}, hide: () => {}, showSystem: () => {}, hideSystem: () => {}, dispose: () => {} },
    slip: { show: () => {}, step: () => {}, dispose: () => {} },
    instantText: () => false, veiled: () => veiled, captioning: () => veiled, test: () => 1, waited: () => 0,
    quiet: () => player !== 'talker',
  };
  const voice = new DevVoice(host);
  const frames = (seconds: number): void => {
    for (let i = 0; i < seconds * 5; i++) {
      real += 0.2;
      voice.draw(0.2, 0.2);
    }
  };
  const step = (to: TimePoint, jumped = false): void => {
    tp = to;
    voice.step({ dt: 1, tp, jumped, input: {} as StepFrame['input'], player: {} as StepFrame['player'], target: null });
  };
  const at = (now: number): TimePoint => {
    const day = Math.floor(now / CYCLE) + 1, ct = now - (day - 1) * CYCLE;
    const phase = (['dawn', 'night', 'dusk', 'day'] as const).find((p) => ct >= PHASE_START[p])!;
    return { day, phase, t: ct - PHASE_START[phase] };
  };
  step(tp);
  voice.sayCue('open.wake', '…OK.{p} Bot, get up.');
  for (let now = absOf(1, ctOf(tp)) + 1; now < buildTime(7, 1) + 20; now++) {
    const next = at(now);
    if (player === 'sleeper' && next.phase === 'night' && next.t === CONFIG.NIGHTS.sleepAfter) {
      step(next);
      veiled = true;
      const waits = voice.goToSleep();
      frames(2);
      now = absOf(next.day, PHASE_START.dawn);
      step(at(now), true);
      for (let s = 0; waits && voice.tellingOverBlack; s++) {
        expect(s, 'the black is not held for ever').toBeLessThan(24);
        frames(1);
      }
      veiled = false;
      continue;
    }
    step(next);
    o.act?.(dev, next);
    frames(1);
  }
  voice.dispose();
  return told;
}

const MOMENTS: readonly BeatMoment[] = ['wake', 'morning', 'noon', 'dusk', 'build', 'night'];
/** Every beat of a first week in order, but the button's and those of other versions. */
const WEEK = [1, 2, 3, 4, 5, 6, 7].flatMap((day) => MOMENTS.flatMap((at) => {
  const l = threadLine(day, at, FACTS, NOTHING_HEARD);
  return l ? [l.id.slice(7)] : [];
}));

describe('a week', () => {
  test('one who is always on the move hears the whole story, in order, each beat 40 seconds or more after the last', () => {
    const told = week('runner');
    expect(told.map((t) => t.id)).toEqual(WEEK);
    told.slice(1).forEach((t, i) => {
      if (t.id !== '6.build') expect(t.real - told[i]!.real, t.id).toBeGreaterThan(BEAT_GAP);
    });
    for (const t of told) expect(t.id.startsWith(`${t.day}.`), t.id).toBe(true);
  }, 60_000);

  test("one who goes to bed as soon as the bedroll allows hears it too, the night's beats over the black, before the dawn", () => {
    const told = week('sleeper');
    expect(told.map((t) => t.id)).toEqual(WEEK);
    for (const t of told.filter((x) => x.id.endsWith('.night'))) expect([t.black, t.ct < PHASE_START.dawn], t.id).toEqual([true, true]);
  }, 60_000);

  test('one who talks all day still hears the five that are never dropped, before what comes next', () => {
    const told = week('talker');
    expect(told.map((t) => t.id)).toEqual(['1.wake', '3.noon', '5.dusk', '6.build', '6.night', '7.dusk']);
    expect(told.find((t) => t.id === '3.noon')!.ct).toBeLessThanOrEqual(PHASE_START.dusk + 5); // a talk can still save who the screen names
    expect(told.find((t) => t.id === '6.night')).toMatchObject({ day: 6 });
    expect(told.find((t) => t.id === '6.night')!.ct).toBeLessThan(PHASE_START.dawn); // it says "tomorrow"
  }, 60_000);

  test('home from the chase, the night beat comes at once', () => {
    const told = week('runner', { act: (dev, tp) => {
      if (tp.day === 2 && tp.phase === 'night' && tp.t === 10) appendEntry(dev, entryAt(dev, tp, 'todo', 'todo.3.a'));
    } });
    expect(told.find((t) => t.id === '2.night')!.ct).toBeLessThan(ctOf(tpAt(2, '22:30')));
  }, 60_000);

  test('played again from day 1, the dusks have the second thread and the rest is silent', () => {
    const heard = new Heard();
    week('runner', { heard });
    heard.again();
    expect(week('runner', { heard }).map((t) => t.id)).toEqual(['again.1', 'again.2', 'again.3', 'again.4', 'again.5', 'again.6', 'again.7']);
    heard.again();
    expect(week('runner', { heard })).toEqual([]);
  }, 90_000);
});

describe('lines that stop being true', () => {
  const at = (day: number, hhmm: string): number => absOf(day, ctOf(tpAt(day, hhmm)));
  const enemies = LIVE.hithusk[1].b.find((t) => t.includes("They're just enemies"))!;
  const forgot = LIVE.callright[1].b.find((t) => t.includes("I'd forgotten that"))!;

  test("what the dev says of the Husks before night 2's beat is not said after it", () => {
    expect(closedNow(at(3, '10:00'), NOTHING_HEARD).has(enemies)).toBe(false);
    const after = closedNow(at(3, '10:00'), heardAll(THREAD['2.night']));
    expect([after.has(enemies), after.has(forgot), after.has(THREAD['3.noon'])]).toEqual([true, true, false]);
  });

  test('day 7 is a day off: no lunch break, no coming home, no meeting at ten', () => {
    const work = [...Object.values(LUNCH_OPENERS).flat(), ...Object.values(LUNCH_CLOSERS).flat(), ...Object.values(DUSK_OPENERS).flat()];
    const mornings = Object.values(NIGHT_LIFE.dawnUp).flat();
    for (const t of work) expect([closedNow(at(6, '18:00'), NOTHING_HEARD).has(t), closedNow(at(7, '12:30'), NOTHING_HEARD).has(t)], t).toEqual([false, true]);
    for (const t of mornings) expect([closedNow(at(5, '05:30'), NOTHING_HEARD).has(t), closedNow(at(6, '05:30'), NOTHING_HEARD).has(t)], t).toEqual([false, true]);
  });
});

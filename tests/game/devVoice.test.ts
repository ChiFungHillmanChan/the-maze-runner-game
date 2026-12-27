import { describe, expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { tpAt } from '../../src/core/hours';
import { BEAT_REST, DevVoice, HOLD_MAX, LINE_GAP, MOVED_LATE, QUEUE_MAX, type VoiceHost } from '../../src/game/devVoice';
import type { StepFrame } from '../../src/game/system';
import { devHistory, type Glyph, type LogRow } from '../../src/story/devLines';
import { appendEntry, entryAt, newDev, type LogKind, type PatchNote } from '../../src/story/devlog';
import type { HumanityStage } from '../../src/story/humanity';
import { S2 } from '../../src/story/script/s2';
import { finalText, type KeyKind } from '../../src/story/typer';
import { Heard } from '../../src/story/heard';
import { THREAD } from '../../src/story/script/s21thread';

// The dev's voice in a run (beta stage 03): the moments by the clock, the queue, the typing and its clicks, Instant text,
// the black, the opening's line, the catch's waking, the story's dev lines and the slips.

interface RigOpts {
  stage?: HumanityStage;
  caught?: boolean;
  start?: TimePoint;
  /** The thread is still to be told (story/thread; its own tests are tests/story/thread). Missing: told already. */
  thread?: true;
}

function rig(o: RigOpts = {}) {
  const dev = newDev();
  const st = {
    tp: o.start ?? tpAt(1, '12:00'), stage: o.stage ?? 'b', instant: false, veiled: false, spoken: false, captioning: false, waited: null as number | null,
    slipHeld: false, caption: null as { text: string; glyph: Glyph; done: boolean } | null, system: null as string | null, rows: [] as readonly LogRow[],
  };
  const shown: string[] = [];
  const clicks: KeyKind[] = [];
  const slips: PatchNote[] = [];
  const heard = new Heard();
  if (!o.thread) heard.add(...Object.values(THREAD));
  const host: VoiceHost = {
    seed: 11,
    heard,
    timePoint: () => st.tp,
    log: {
      dev,
      logEvent: (kind, subject, place) => void appendEntry(dev, entryAt(dev, st.tp, kind, subject, place)),
      stage: () => st.stage,
      onBuild: null,
    },
    caption: {
      show: (text, glyph, done) => {
        if (st.caption === null) shown.push(text);
        st.caption = { text, glyph, done };
      },
      hide: () => void (st.caption = null),
      showSystem: (text) => void (st.system = text),
      hideSystem: () => void (st.system = null),
      dispose: () => {},
    },
    slip: { show: (n) => void slips.push(n), step: (_dt, talking) => void (st.slipHeld = talking), dispose: () => {} },
    audio: { keyClick: (k) => void clicks.push(k) },
    instantText: () => st.instant,
    veiled: () => st.veiled,
    spoken: () => st.spoken,
    captioning: () => st.captioning,
    test: () => 3,
    waited: () => st.waited,
    setLog: (rows) => void (st.rows = rows),
  };
  const voice = new DevVoice(host, { caught: o.caught });
  const step = (tp: TimePoint, jumped = false): void => {
    st.tp = tp;
    voice.step({ dt: 1 / 60, tp, jumped, input: {} as StepFrame['input'], player: {} as StepFrame['player'], target: null });
  };
  /** `seconds` of real frames drawn, a 60th each. */
  const run = (seconds: number): void => {
    for (let i = 0; i < Math.round(seconds * 60); i++) voice.draw(1 / 60, 1 / 60);
  };
  /** The ids said, oldest first, a pool's pick as `<slot>.#`. */
  const said = (): string[] =>
    dev.log.filter((e) => e.kind === 'said').map((e) => e.subject!.replace(/^((?:lunch|dusk)\.(?:open|close|edit|build)|caught)\.\d+$/, '$1.#'));
  const log = (tp: TimePoint, kind: LogKind, subject?: string): void => void appendEntry(dev, entryAt(dev, tp, kind, subject));
  return { dev, heard, st, host, voice, step, run, said, shown, clicks, slips, log };
}

describe("day 1's lines (S2)", () => {
  test('on an immediate start, the waking comes before the reply to getting up', () => {
    const r = rig();
    r.st.waited = 0;
    r.step(tpAt(1, '12:00'));
    r.voice.sayCue('open.wake', S2['open.wake']);
    r.run(10);
    expect(r.said()).toEqual(['open.wake', 'open.moved']);
  });

  test('a board hint waits for the jump exchange, and is cancelled if the player reads the board', () => {
    for (const read of [false, true]) {
      const r = rig();
      r.voice.awaitingAnswer = () => true;
      r.step(tpAt(1, '12:00'));
      r.step(tpAt(1, '12:16'));
      expect(r.voice.pending).toBe(0);
      if (read) r.voice.noteBoard();
      r.voice.awaitingAnswer = () => false;
      r.voice.sayCue('signal.twice', 'Hello.');
      r.step(tpAt(1, '12:17'));
      r.run(15);
      expect(r.said()).toEqual(read ? ['signal.twice'] : ['signal.twice', 'open.board_hint']);
    }
  });
  test('12:15 the board hint (not once the board is read), 12:30 back to work, 18:00 dusk, 20:59 the first build', () => {
    const r = rig();
    r.step(tpAt(1, '12:00')); // the first step only sets the time
    r.step(tpAt(1, '12:16'));
    r.step(tpAt(1, '12:31'));
    r.run(30);
    expect(r.said()).toEqual(['open.board_hint', 'open.backtowork']);
    r.step(tpAt(1, '18:00'));
    r.run(40);
    expect(r.said().slice(2)).toEqual(['open.dusk1', 'dusk.todo_none', 'dusk.edit.#']);
    r.step(tpAt(1, '20:59'));
    r.run(10);
    expect(r.said().at(-1)).toBe('open.build1');
    // The Log tab has every line, as read.
    expect(r.st.rows.map((x) => x.text).slice(0, 2)).toEqual([finalText(S2['open.board_hint']), S2['open.backtowork']]);

    const b = rig();
    b.voice.noteBoard();
    b.step(tpAt(1, '12:00'));
    b.step(tpAt(1, '12:16'));
    expect(b.voice.pending).toBe(0);
  });

  test("the first input: soon is open.moved, late open.moved_late, between says nothing; once a game", () => {
    for (const [waited, want] of [[4, ['open.moved']], [MOVED_LATE + 5, ['open.moved_late']], [20, []]] as const) {
      const r = rig();
      r.step(tpAt(1, '12:00'));
      r.st.waited = waited;
      r.step(tpAt(1, '12:00'));
      r.step(tpAt(1, '12:00'));
      r.run(8);
      expect(r.said(), String(waited)).toEqual(want);
    }
    const again = rig();
    again.heard.add(S2['open.moved']);
    again.st.waited = 1;
    again.step(tpAt(1, '12:00'));
    expect(again.voice.pending).toBe(0);
  });

  test('a line is said once a game, whoever asks: heard, waiting and on show are all refused; an instruction is not', () => {
    const r = rig();
    r.voice.sayCue('a', 'The same words.');
    r.voice.sayCue('b', 'The same{p} words.');
    expect(r.voice.pending).toBe(1);
    r.run(0.1);
    r.voice.sayCue('c', 'The same words.');
    expect(r.voice.pending).toBe(1);
    r.run(20);
    r.voice.sayCue('d', 'The same words.');
    expect(r.voice.pending).toBe(0);
    expect(r.heard.has('The same words.')).toBe(true);
    for (let i = 0; i < 2; i++) {
      r.voice.sayCue('piece.promptMark.jump.0', 'Jump.');
      expect(r.voice.pending, String(i)).toBe(1);
      r.run(20);
    }
  });

  test("the machine's own line over the black is outside the rule", () => {
    const r = rig();
    r.heard.add(S2['open.black']);
    r.st.captioning = true;
    r.voice.opening();
    r.run(4);
    expect(r.st.system).toBe('Test #003 started.');
  });

  test('a jump past a moment says nothing', () => {
    const r = rig();
    r.step(tpAt(1, '12:00'));
    r.step(tpAt(1, '19:00'), true);
    expect(r.voice.pending).toBe(0);
  });
});

describe('the thread, as it is told', () => {
  test('after the waking, then a silence; with a beat to follow, lunch and dusk have one reaction and no closer', () => {
    const r = rig({ thread: true, start: tpAt(1, '12:00') });
    r.st.waited = 20;
    r.step(tpAt(1, '12:00'));
    r.voice.sayCue('open.wake', S2['open.wake']);
    r.run(4);
    expect(r.said()).toEqual(['open.wake']);
    while (r.st.caption === null || r.said().at(-1) === 'open.wake') r.run(0.1);
    expect(r.said()).toEqual(['open.wake', 'thread.1.wake']);
    while (r.st.caption !== null) r.run(0.1);
    expect(r.voice.pending).toBe(1); // nobody talks over the end of it
    r.run(BEAT_REST + 0.1);
    expect(r.voice.pending).toBe(0);
    r.voice.noteBoard();
    r.step(tpAt(1, '12:31'));
    r.run(60);
    expect(r.said().slice(2)).toEqual(['thread.1.noon']); // in place of "Back to work."
    r.log(tpAt(1, '15:00'), 'climb', 'north');
    r.log(tpAt(1, '15:10'), 'vault', '0');
    r.step(tpAt(1, '18:00'));
    r.run(60);
    expect(r.said().slice(3)).toEqual(['open.dusk1', 'dusk.climb', 'thread.1.dusk']);
  });

  test('lying down: the night beat is said over the black, in that night, and the black waits until it is read', () => {
    const r = rig({ thread: true, start: tpAt(4, '21:30') });
    r.step(tpAt(4, '21:30'));
    r.st.veiled = r.st.captioning = true;
    expect(r.voice.goToSleep()).toBe(true);
    r.step(tpAt(4, '05:00'), true); // the clock goes to the dawn under the black
    r.run(2);
    expect([r.voice.tellingOverBlack, r.st.caption]).toEqual([true, null]);
    expect(finalText(THREAD['4.night']).startsWith(r.st.system!.trim())).toBe(true);
    let s = 2;
    for (; r.voice.tellingOverBlack; s += 0.5) r.run(0.5);
    expect(s).toBeGreaterThan(5);
    expect(r.st.system).toBe(finalText(THREAD['4.night'])); // up until the black lifts
    r.st.veiled = r.st.captioning = false;
    r.run(1);
    expect(r.st.system).toBeNull();
    expect(r.said()).toEqual(['thread.4.night']);
    expect(r.st.rows).toMatchObject([{ day: 4, text: finalText(THREAD['4.night']) }]);
    expect(r.voice.goToSleep()).toBe(false); // told
  });

  test('lying down in the middle of it: it goes on over the black, said once', () => {
    const r = rig({ thread: true, start: tpAt(4, '22:29') });
    r.step(tpAt(4, '22:29'));
    r.step(tpAt(4, '22:31'));
    r.run(1.5);
    const before = r.st.caption!.text;
    r.st.veiled = r.st.captioning = true;
    expect(r.voice.goToSleep()).toBe(true);
    r.run(0.1);
    expect(r.st.caption).toBeNull();
    expect(r.st.system!.startsWith(before)).toBe(true);
    r.run(20);
    expect([r.voice.tellingOverBlack, r.said()]).toEqual([false, ['thread.4.night']]);
  });

  test("night 6's is never dropped: with the build's beat still to be said, both are said over the black", () => {
    for (const speaking of [0, 1.5]) {
      const r = rig({ thread: true, start: tpAt(6, '20:58') });
      r.step(tpAt(6, '20:58'));
      r.voice.sayCue('live.x', 'The bot is at it again.');
      r.step(tpAt(6, '20:59'));
      r.run(speaking);
      r.step(tpAt(6, '21:20'));
      r.st.veiled = r.st.captioning = true;
      expect(r.voice.goToSleep()).toBe(true);
      r.step(tpAt(6, '05:00'), true);
      r.run(60);
      expect([r.voice.tellingOverBlack, r.said().filter((id) => id.startsWith('thread.'))]).toEqual([false, ['thread.6.build', 'thread.6.night']]);
      expect(finalText(THREAD['6.night']).endsWith(r.st.system!)).toBe(true);
    }
  });
});

test("lunch on day 2 and dusk's reactions read the log; the night's lines come by stage", () => {
  const r = rig({ stage: 'k', start: tpAt(2, '12:00') });
  r.log(tpAt(2, '08:00'), 'maze');
  r.step(tpAt(2, '12:00'));
  r.step(tpAt(2, '12:31'));
  r.run(40);
  expect(r.said()).toEqual(['lunch.open.#', 'lunch.out', 'lunch.close.#']);
  expect(r.shown.length).toBe(3);
  r.step({ day: 2, phase: 'night', t: 57 }); // past 18:00, 20:59 and the 00:00 build in one step of play
  r.run(60);
  expect(r.said().slice(3)).toEqual(['dusk.open.#', 'dusk.none', 'dusk.edit.#', 'dusk.build.#', 'night.00']);
  r.step(tpAt(2, '05:01'));
  r.run(10);
  expect(r.said().at(-1)).toBe('night.dawn');
});

describe('the caption', () => {
  test('a rapid sequence of presses keeps the reveal, with a single pair of taps before it', () => {
    const r = rig();
    let knocks = 0;
    r.host.audio!.devKnock = () => { knocks++; };
    r.voice.sayCue('piece.button.press1.0', 'First.');
    r.voice.sayCue('piece.button.press2.0', 'Second.');
    r.voice.sayCue('piece.button.press3.0', 'Third.');
    r.run(0.6);
    expect([knocks, r.said()]).toEqual([1, []]);
    r.run(0.5);
    expect(r.said()).toEqual(['piece.button.press3.0']);
    r.run(5);
    expect(knocks).toBe(1);
  });

  test('the next prompt replaces unsaid instructions, without losing a story cue or the act of refusal', () => {
    const r = rig();
    r.voice.sayCue('open.wake', S2['open.wake']);
    for (const id of ['mark', 'good', 'north', 'good', 'jump', 'good', 'still', 'defy']) {
      r.voice.sayCue(`piece.promptMark.${id}.0`, id);
    }
    r.run(15);
    expect(r.said()).toEqual(['open.wake', 'piece.promptMark.defy.0']);
  });
  test('types a line with its clicks, holds it, hides it, and only then begins the next', () => {
    const r = rig();
    r.voice.sayCue('open.wake', S2['open.wake'], { n: '003' });
    r.voice.sayCue('story', 'Second.');
    r.run(1 / 60);
    expect(r.st.caption).toEqual({ text: '…', glyph: null, done: false });
    expect(r.clicks).toEqual(['key']);
    r.run(2.5);
    expect(r.st.caption).toEqual({ text: '…OK. Bot, get up.', glyph: null, done: true });
    expect(r.clicks.length).toBeGreaterThan(10);
    expect(r.shown).toEqual(['…']); // the second waits its turn
    r.run(HOLD_MAX + LINE_GAP + 0.1);
    expect(r.shown).toEqual(['…', 'S']);
    expect(r.said()).toEqual(['open.wake', 'story']);
    expect(devHistory(r.dev).map((x) => x.text)).toEqual(['…OK. Bot, get up.']); // a line with no script id is not kept for the tab
  });

  test('Instant text shows a line whole at once, with no clicks', () => {
    const r = rig();
    r.st.instant = true;
    r.voice.sayCue('open.wake', S2['open.wake']);
    r.run(1 / 60);
    expect(r.st.caption).toEqual({ text: '…OK. Bot, get up.', glyph: null, done: true });
    expect(r.clicks).toEqual([]);
  });

  test('under the black nothing shows and the queue waits; the catch is answered on waking', () => {
    const r = rig({ caught: true, stage: 'o' });
    r.log(tpAt(1, '13:00'), 'caught', 'kit');
    r.st.veiled = true;
    r.run(2);
    expect([r.st.caption, r.voice.pending]).toEqual([null, 0]);
    r.st.veiled = false;
    r.run(3);
    expect(r.said()).toEqual(['caught.#']);
    expect(['Caught by Kit. Rolling back.', 'Again from dawn.']).toContain(r.st.caption?.text);
  });

  test(`at most ${QUEUE_MAX} lines wait`, () => {
    const r = rig();
    for (let i = 0; i < QUEUE_MAX + 3; i++) r.voice.sayCue('story', `Line ${i}.`);
    expect(r.voice.pending).toBe(QUEUE_MAX);
  });
});

test("the opening's line is typed over the black while its caption lasts, and goes with it", () => {
  const r = rig();
  r.st.captioning = true;
  expect(r.voice.typingOpening).toBe(false);
  r.voice.opening();
  expect(r.voice.typingOpening).toBe(true); // its black waits for it (ui/overlays waitWhile)
  r.run(0.1);
  expect(r.st.system).toBe('Tes'); // typed, a key every 36 ms
  expect(r.voice.typingOpening).toBe(true);
  r.run(1);
  expect(r.st.system).toBe('Test #003 started.');
  expect(r.voice.typingOpening).toBe(false);
  expect(r.dev.log.at(-1)).toMatchObject({ kind: 'said', subject: 'open.black', place: 'b:003' });
  r.st.captioning = false;
  r.run(1 / 60);
  expect(r.st.system).toBeNull();
});

test('a fresh build puts its slip up, a caught-up one does not; a listener set before the voice still hears', () => {
  const r = rig({ start: tpAt(2, '20:00') });
  const heard: number[] = [];
  const earlier = rig();
  earlier.host.log.onBuild = (n) => void heard.push(n.build);
  const v = new DevVoice(earlier.host);
  const note = (day: number, build: 1 | 2 | 3): PatchNote => ({ day, build, lines: [] });
  earlier.host.log.onBuild!(note(1, 1), []);
  expect(heard).toEqual([1]);
  v.dispose();

  r.step(tpAt(2, '20:00'));
  r.host.log.onBuild!(note(2, 1), []);
  r.step({ day: 2, phase: 'night', t: 1 });
  r.host.log.onBuild!(note(1, 3), []); // a load's catch-up: an old night
  r.step({ day: 2, phase: 'night', t: 2 });
  expect(r.slips.map((n) => `${n.day}.${n.build}`)).toEqual(['2.1']);
});

describe('one voice at a time (blind rounds 4 to 6: "two texts, I lose one")', () => {
  test("a line waits while somebody else's words are up, and is said after them", () => {
    const r = rig();
    r.st.spoken = true;
    r.voice.sayCue('live.a', 'I am here.');
    r.run(5);
    expect([r.st.caption, r.said()]).toEqual([null, []]);
    r.st.spoken = false;
    r.run(0.5);
    expect(r.said()).toEqual(['live.a']);
  });

  test('a line already begun is finished: only the next one waits', () => {
    const r = rig();
    r.voice.sayCue('live.a', 'I am here.');
    r.voice.sayCue('live.b', 'Still here.');
    r.run(0.5);
    r.st.spoken = true;
    r.run(1);
    expect(r.st.caption?.text).toBe('I am here.');
    r.run(20);
    expect(r.said()).toEqual(['live.a']);
  });
});

test('the slip is told while the dev talks, so that its time to be read does not run', () => {
  const r = rig();
  r.run(0.1);
  expect(r.st.slipHeld).toBe(false);
  r.voice.sayCue('live.a', 'I am here.');
  r.run(0.5);
  expect(r.st.slipHeld).toBe(true);
  r.run(20);
  expect(r.st.slipHeld).toBe(false);
});

test('the same slip is printed once in a game: an evening played again brings no second copy, a changed one is new', () => {
  const r = rig({ start: tpAt(2, '20:59') });
  const note = (text: string): PatchNote => ({ day: 2, build: 1, lines: [{ id: 'patch.wall', text, mine: true }] });
  const build = (n: PatchNote): void => {
    r.step(tpAt(2, '20:59'));
    r.host.log.onBuild!(n, []);
    r.step(tpAt(2, '21:00'));
  };
  build(note('FIXED    A.'));
  build(note('FIXED    A.'));
  build(note('FIXED    B.'));
  expect(r.slips.map((n) => n.lines[0]!.text)).toEqual(['FIXED    A.', 'FIXED    B.']);
});

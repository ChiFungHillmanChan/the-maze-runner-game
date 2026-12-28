import { describe, expect, test } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import { tpAt } from '../../src/core/hours';
import { DRY_AFTER, DOUBT_AFTER, LiveNarrator, STILL_AFTER, STILL_IN_MAZE, WALK_QUIET, type NarratorLog } from '../../src/game/liveNarrator';
import type { StepFrame } from '../../src/game/system';
import { appendEntry, entryAt, newDev, type LogKind, type PatchNote } from '../../src/story/devlog';
import { GAP, LISTEN_SECONDS, REACT_GAP } from '../../src/story/liveLines';
import { REPLIES } from '../../src/story/script/s19live';
import type { TodoId } from '../../src/story/todos';
import { THREAD_DRY } from '../../src/story/script/s21thread';
import { heardOf } from '../story/heardOf';

// The live narrator in a run (S19): what it hears, when it speaks, and what it leaves alone.

function rig(start = tpAt(1, '13:00')) {
  const dev = newDev();
  const st = { tp: start, busy: false, working: false, pending: 0, piece: false, defer: false, camp: true, dry: false, todos: [] as TodoId[] };
  const heard: ((k: LogKind, s?: string, p?: string) => void)[] = [];
  const said: { id: string; text: string; person?: string | number }[] = [];
  const player = { x: 0, z: 0 };
  const log: NarratorLog = {
    dev, stage: () => 'b', onBuild: null,
    logEvent: (kind, subject, place) => {
      appendEntry(dev, entryAt(dev, st.tp, kind, subject, place));
      for (const f of heard) f(kind, subject, place);
    },
    onEvent: (fn) => (heard.push(fn), () => heard.splice(heard.indexOf(fn), 1)),
  };
  const n = new LiveNarrator({
    seed: 9, log, player, busy: () => st.busy, working: () => st.working, pieceActive: () => st.piece, inCamp: () => st.camp, todos: () => st.todos, nameOf: (s) => s.toUpperCase(),
    voice: {
      get pending() { return st.pending; },
      closed: { has: (t) => (st.dry && t !== THREAD_DRY) || heardOf(dev).has(t) },
      sayCue: (id, text, fills) => {
        said.push({ id: id!, text, person: fills?.person });
        if (st.defer) st.pending++;
        else log.logEvent('said', id!, 'b');
      },
    },
  });
  const step = (tp: TimePoint, jumped = false, input: Partial<StepFrame['input']> = {}): void => {
    st.tp = tp;
    n.step({ dt: 1 / 60, tp, jumped, input: input as StepFrame['input'], player: {} as StepFrame['player'], target: null });
  };
  const run = (seconds: number): void => {
    for (let i = 0; i < Math.round(seconds * 10); i++) n.draw(0.1, 0.1);
  };
  return { dev, st, n, log, said, step, run, player };
}

describe('two jumps for hello', () => {
  test.each(['none', 'once', 'twice', 'many'])('the answer starts with the actual caption and counts %s', (answer) => {
    const r = rig();
    r.st.defer = true;
    r.step(r.st.tp);
    r.log.logEvent('jump');
    r.run(0.1);
    expect(r.said[0]?.id).toBe('live.jump.listen');
    r.log.logEvent('jump'); // still loading the question, so this cannot answer it
    r.run(1);
    r.log.logEvent('said', 'live.jump.listen', 'b');
    r.run(2);
    const n = ['none', 'once', 'twice', 'many'].indexOf(answer);
    for (let i = 0; i < n; i++) {
      r.log.logEvent('jump');
      r.run(0.8);
    }
    r.run(1);
    expect(r.said).toHaveLength(1); // no talking over the question
    r.st.pending = 0;
    r.run(LISTEN_SECONDS);
    expect(r.said.map((l) => l.id)).toEqual(['live.jump.listen', `signal.${answer}`]);
  });

  test('a real landing takes precedence, with no jumping game on the walls', () => {
    const r = rig();
    r.st.camp = false;
    r.step(r.st.tp);
    r.log.logEvent('jump');
    r.run(1);
    expect(r.said).toEqual([]);
    r.log.logEvent('jumpgap');
    r.run(12);
    expect(r.said.map((l) => l.id)).toEqual([expect.stringMatching(/^live\.jumpgap\./)]);
  });

  test('a piece or a clock jump cancels an unanswered question, which is not asked again', () => {
    for (const piece of [true, false]) {
      const r = rig();
      r.step(r.st.tp);
      r.log.logEvent('jump');
      r.run(0.1);
      r.st.piece = piece;
      r.step(r.st.tp, !piece);
      r.run(0.1);
      r.st.piece = false;
      r.run(LISTEN_SECONDS);
      expect(r.said.map((l) => l.id)).toEqual(['live.jump.listen']);
      r.step(tpAt(2, '11:00'));
      r.run(REACT_GAP);
      r.log.logEvent('jump');
      r.run(LISTEN_SECONDS + 1);
      const ids = r.said.map((l) => l.id);
      expect(ids.filter((id) => id === 'live.jump.listen')).toHaveLength(1);
      expect(ids.filter((id) => id.startsWith('signal.'))).toEqual([]);
    }
  });

  test('no invitation on a ledge, even if the jump that queued it was safe', () => {
    const r = rig();
    r.step(r.st.tp);
    r.st.pending = 1;
    r.log.logEvent('jump');
    r.run(0.2);
    r.st.camp = false;
    r.st.pending = 0;
    r.run(8);
    expect(r.said).toEqual([]);
  });

  test('an enthusiastic hello earns the same concern and window scene despite competing chatter', () => {
    const r = rig();
    r.log.logEvent('said', 'signal.many', 'b');
    r.step(tpAt(1, '22:25'));
    r.log.logEvent('fell');
    r.run(REACT_GAP - 1);
    expect(r.said[0]?.id).toBe('live.fell.worry');
    r.step(tpAt(1, '22:30'));
    r.log.logEvent('map');
    r.run(2);
    expect(r.said[1]?.id).toBe('nightlife.notAsleep.window');
  });

  test("once two jumps were the bot's hello, the dev makes no joke of a jump again", () => {
    const jokes = (answer: string): number => {
      const r = rig();
      r.log.logEvent('said', 'live.jump.listen', 'b');
      r.log.logEvent('said', answer, 'b');
      for (let i = 0; i < 12; i++) {
        r.run(REACT_GAP + 1);
        r.log.logEvent('jump');
        r.run(1);
      }
      return r.said.filter((l) => /^live\.jump\.\d/.test(l.id)).length;
    };
    expect(jokes('signal.twice')).toBe(0);
    expect(jokes('signal.many')).toBe(0);
    expect(jokes('signal.none')).toBeGreaterThan(0);
  });

  test('the window, the reply, the memory on waking and the sunset each require their own setup', () => {
    const r = rig();
    r.log.logEvent('said', 'signal.twice', 'b');
    r.step(tpAt(1, '22:40'));
    r.run(0.1);
    r.step(tpAt(1, '01:05'));
    r.run(GAP + 0.1);
    r.step(tpAt(2, '06:00'), true);
    r.run(REACT_GAP + 0.1);
    r.step(tpAt(2, '18:10'));
    r.run(REACT_GAP);
    r.log.logEvent('sunset');
    r.run(0.1);
    expect(r.said.map((l) => l.id)).toEqual(['nightlife.notAsleep.window', 'nightlife.stillUp.answer', 'nightlife.goodnight.wall', 'live.sunset.here']);
    const next = rig();
    next.dev.log.push(...r.dev.log);
    next.dev.pass++;
    next.step(tpAt(1, '22:40'));
    next.run(0.1);
    expect(next.said.at(-1)?.id).toMatch(/^nightlife\.notAsleep\.\d/);
  });
});

describe('the live narrator', () => {
  test('a second person is a first hello, while returning to a friend answers the task', () => {
    const r = rig();
    r.step(r.st.tp);
    r.log.logEvent('said', 'prompt.ask.1a.0', 'b');
    for (const name of ['mara', 'ivo', 'mara']) {
      r.log.logEvent('talk', name);
      r.run(REACT_GAP + 0.1);
    }
    expect(r.said.map((l) => l.person)).toEqual(['MARA', 'IVO', 'MARA']);
    expect(r.said[1]?.id).toMatch(/^live\.talk\.1\./);
    expect(r.said[2]?.text).toBe(REPLIES['live.talk.return']);
  });

  test('walking back after ignoring the greetings prompt lands the second half of the joke', () => {
    const r = rig();
    r.step(r.st.tp);
    r.log.logEvent('said', 'prompt.ask.1a.0', 'b');
    r.log.logEvent('maze');
    r.run(REACT_GAP + 0.1);
    r.log.logEvent('walkback');
    r.run(0.1);
    expect(r.said.map((l) => l.id)).toEqual(['live.maze.rollCall', 'live.maze.button', 'live.walkback.rollCall']);
  });

  test('a correct call names the Husk, a wrong guess never leaks the name', () => {
    const r = rig();
    r.step(r.st.tp);
    r.log.logEvent('callwrong', 'ivo');
    r.run(REACT_GAP + 0.1);
    r.log.logEvent('callright', 'ivo');
    r.run(0.1);
    expect(r.said[0]?.person).toBeUndefined();
    expect(r.said[1]).toMatchObject({ id: 'live.callright.name', person: 'IVO' });
  });
  test('a walk on through the maze is no event: the dev may still doubt itself', () => {
    const r = rig();
    r.step(r.st.tp);
    for (let i = 0; i < 80 && r.said.length === 0; i++) {
      r.player.x += 3;
      r.log.logEvent('walk');
      r.run(1);
    }
    expect(r.said[0]?.id).toMatch(/^doubt\./);
  });

  test('climbing gets a live line at once', () => {
    const r = rig();
    r.step(tpAt(1, '13:00'));
    r.log.logEvent('wall', 'site1');
    r.run(0.1);
    expect(r.said[0]?.id).toMatch(/^live\.climbStart\.1\.\d$/);
  });

  test('a duty worked names the person', () => {
    const r = rig();
    r.step(tpAt(1, '13:00'));
    r.log.logEvent('talk', 'mara', 'duty');
    r.run(0.1);
    expect(r.said[0]?.id).toMatch(/^live\.duty\.1\./);
  });

  test('nothing during a talk or with the dev\'s own lines queued; said after', () => {
    const r = rig();
    r.step(tpAt(1, '13:00'));
    r.st.busy = true;
    r.log.logEvent('maze');
    r.run(2);
    expect(r.said).toEqual([]);
    r.st.busy = false;
    r.st.pending = 1;
    r.run(1);
    expect(r.said).toEqual([]);
    r.st.pending = 0;
    r.run(0.1);
    expect(r.said.map((l) => l.id)).toEqual([expect.stringMatching(/^live\.maze\.1\./), 'live.maze.button']);
  });

  test("day 1's first steps into the maze: the button is near, unless it was pressed, or it is another day", () => {
    const said = (day: number, pressed: boolean): boolean => {
      const r = rig();
      r.step(tpAt(day, '13:00'));
      if (pressed) r.log.logEvent('setpiece', 'button', 'press');
      r.log.logEvent('maze');
      r.run(REACT_GAP + 0.1);
      return r.said.some((l) => l.id === 'live.maze.button');
    };
    expect([said(1, false), said(1, true), said(2, false)]).toEqual([true, false, false]);
  });

  test('no reaction while a set piece is in play (S20): the piece has the floor', () => {
    const r = rig();
    r.st.piece = true;
    r.step(tpAt(1, '13:00'));
    r.log.logEvent('maze');
    r.run(2);
    expect(r.said).toEqual([]);
  });

  test('entering a set piece drops a previous reaction and holds prompts until the player leaves', () => {
    const r = rig();
    r.st.todos = ['todo.1.a'];
    r.step(tpAt(1, '13:00'));
    r.log.logEvent('maze');
    r.st.piece = true;
    r.run(0.1);
    r.step(tpAt(1, '14:00'));
    r.run(0.1);
    expect(r.said).toEqual([]);
    r.st.piece = false;
    r.run(0.1);
    expect(r.said).toEqual([]);
    r.step(tpAt(1, '14:00'));
    r.run(0.1);
    expect(r.said[0]?.id).toMatch(/^prompt\.ask\.1a\./);
  });

  test('a menu or conversation cannot make the player idle or the dev doubt', () => {
    const r = rig();
    r.step(tpAt(1, '13:00'));
    r.st.busy = true;
    r.run(DOUBT_AFTER + STILL_AFTER);
    r.st.busy = false;
    r.run(1);
    expect(r.said).toEqual([]);
  });

  test('moving on cancels an unsaid remark about standing still', () => {
    const r = rig();
    r.st.pending = 1;
    r.run(STILL_AFTER + 0.2);
    r.player.x += 1;
    r.st.pending = 0;
    r.run(0.1);
    expect(r.said).toEqual([]);
  });

  test('a fresh event cancels a doubt waiting for the previous caption', () => {
    const r = rig();
    r.st.pending = 1;
    r.run(DOUBT_AFTER + 0.2);
    r.log.logEvent('room', 'chair');
    r.st.pending = 0;
    r.run(0.1);
    expect(r.said).toEqual([]);
  });

  test('the player can complete a task before the dev has time to ask for it', () => {
    const r = rig();
    r.st.todos = ['todo.1.a'];
    r.step(tpAt(1, '13:00'));
    r.step(tpAt(1, '14:00'));
    r.log.logEvent('todo', 'todo.1.a');
    r.step(tpAt(1, '14:00'));
    r.run(0.1);
    expect(r.said).toEqual([]);
  });

  test.each([
    ['14:00', /^prompt\.ask\.1a\./],
    ['21:00', /^nightlife\.rest\./],
  ] as const)('queued lines do not repeat when the voice starts typing one frame later at %s', (hour, expected) => {
    const r = rig();
    r.st.defer = true;
    if (hour === '14:00') r.st.todos = ['todo.1.a'];
    r.step(tpAt(1, '13:00'));
    r.step(tpAt(1, hour));
    r.run(0.1);
    expect(r.said[0]?.id).toMatch(expected);
    r.step(tpAt(1, hour)); // another step before the queued line is logged
    r.log.logEvent('said', r.said[0]!.id, 'b');
    r.run(0.1);
    r.step(tpAt(1, hour));
    r.st.pending = 0;
    r.run(GAP + 0.2);
    expect(r.said).toHaveLength(1);
  });

  test('a clock jump drops old reactions and prompt requests', () => {
    const r = rig();
    r.st.todos = ['todo.1.a'];
    r.step(tpAt(1, '13:00'));
    r.step(tpAt(1, '14:00'));
    r.log.logEvent('maze');
    r.step(tpAt(2, '08:00'), true);
    r.run(0.1);
    expect(r.said).toEqual([]);
  });

  test('standing still is noticed, once', () => {
    const r = rig();
    r.step(tpAt(1, '13:00'));
    r.run(STILL_AFTER + GAP + 1);
    expect(r.said.some((s) => s.id.startsWith('live.still.'))).toBe(true);
  });

  test("a build's notes are read out after its own lines", () => {
    const r = rig(tpAt(1, '21:00'));
    r.step(tpAt(1, '21:00'));
    const note = { day: 1, build: 1, lines: [{ id: 'patch.shortcut', text: 'x', mine: true, rule: 'P3' }] } as unknown as PatchNote;
    r.log.onBuild?.(note, []);
    r.step(tpAt(1, '21:00'));
    expect(r.said.map((s) => s.id)).toContain('fix.P3');
  });

  test('a night without sleep gets the not-asleep line; a slept night the morning after', () => {
    const r = rig(tpAt(1, '21:30'));
    r.step(tpAt(1, '21:30'));
    r.run(0.1);
    expect(r.said.at(-1)?.id).toMatch(/^nightlife\.rest\./);
    r.step(tpAt(1, '22:40'));
    r.run(GAP + 0.1);
    expect(r.said.at(-1)?.id).toMatch(/^nightlife\.notAsleep\./);
    r.step(tpAt(2, '06:00'), true);
    r.step(tpAt(2, '06:01')); // the one-off wake line survives a regular step
    r.player.x += 1; // awake and moving (standing still would be its own line)
    r.run(GAP + 0.1);
    expect(r.said.at(-1)?.id).toMatch(/^nightlife\.goodnight\./);
  });

  test('two nights slept: the second good night follows the first, and is not the same joke', () => {
    const r = rig(tpAt(1, '22:40'));
    const wake = (day: number) => {
      r.step(tpAt(day, '22:00'));
      r.step(tpAt(day + 1, '06:00'), true);
      r.step(tpAt(day + 1, '06:01'));
      r.player.x += 1;
      r.run(GAP + 0.1);
      return r.said.filter((l) => l.id.startsWith('nightlife.goodnight.')).map((l) => l.id);
    };
    expect(wake(1)).toEqual(['nightlife.goodnight.0']);
    expect(wake(2)).toEqual(['nightlife.goodnight.0', 'nightlife.goodnight.1']);
    expect(wake(3)).toHaveLength(2); // and a third night has nothing new to say
  });

  test('sent out to be chased, the bot is not asked why it is not in bed, until it has been', () => {
    const r = rig(tpAt(2, '21:30'));
    const night = () => r.said.filter((l) => /^nightlife\.(notAsleep|stillUp)\./.test(l.id));
    r.step(tpAt(2, '22:40'));
    r.run(GAP + 0.1);
    expect(night()).toEqual([]);
    r.log.logEvent('todo', 'todo.3.a');
    r.step(tpAt(2, '23:30'));
    r.player.x += 1;
    r.run(2 * GAP);
    expect(night()).toHaveLength(1);
  });

  test('nor is turning the gate wheel over and over', () => {
    const r = rig();
    r.step(r.st.tp);
    for (let i = 0; i < 12; i++) {
      r.run(10);
      r.step(r.st.tp, false, { interact: true });
    }
    expect(r.said.filter((l) => l.id.startsWith('live.still.'))).toEqual([]);
  });

  test('standing at work is not standing still', () => {
    const r = rig();
    r.st.working = true;
    r.step(r.st.tp);
    r.run(120);
    expect(r.said.filter((l) => l.id.startsWith('live.still.'))).toEqual([]);
  });

  test('a run that starts at the dawn (a Continue, a rollback) was not up all night: no line of the night is said', () => {
    const r = rig({ day: 1, phase: 'dawn', t: 0 });
    for (const t of ['05:00', '05:20', '05:40', '05:55']) {
      r.step(tpAt(1, t));
      r.player.x += 1;
      r.run(GAP + 0.1);
    }
    expect(r.said.filter((s) => s.id.startsWith('nightlife.'))).toEqual([]);
  });

  test('a night slept on the bedroll gets the morning-after line: the wake is at dawn, before the day (browser 2026-12-05)', () => {
    const r = rig(tpAt(1, '22:40'));
    r.step(tpAt(1, '22:40'));
    r.run(GAP + 0.1);
    r.step(tpAt(1, '22:50')); // the not-asleep line asks, inside the gap: it waits...
    // Clock.wakeAtDawn(cycle): Sleep until dawn wakes to the dawn of the same day number (the day turns after the dawn).
    r.step({ day: 1, phase: 'dawn', t: 0 }, true);
    r.player.x += 1;
    r.run(GAP + 0.1);
    expect(r.said.at(-1)?.id).toMatch(/^nightlife\.goodnight\./);
    // ...and the dawn running on past 05:30 is not a night stayed up: no "it stayed up all night".
    r.step(tpAt(1, '05:45'));
    r.player.x += 1;
    r.run(GAP + 0.1);
    r.step(tpAt(1, '05:55'));
    r.player.x += 1;
    r.run(GAP + 0.1);
    r.run(3 * GAP);
    // ...and nothing the night asked before the sleep is said the morning after: no "it's not asleep", no "stayed up".
    const after = r.said.slice(r.said.findIndex((l) => l.id.startsWith('nightlife.goodnight.')) + 1).map((l) => l.id);
    expect(after.filter((id) => /^nightlife\.(notAsleep|stillUp|dawnUp)\./.test(id))).toEqual([]);
  });

  test("with nothing new to say of what the player does, five quiet minutes on the dev says so", () => {
    const r = rig();
    r.st.dry = true; // every line of the game was heard
    r.step(r.st.tp);
    const act = (seconds: number): void => {
      for (let i = 0; i < seconds; i += 10) {
        r.player.x += 1;
        r.log.logEvent('map');
        r.run(10);
      }
    };
    act(DRY_AFTER - 10);
    expect(r.said).toEqual([]);
    act(30);
    expect(r.said[0]).toMatchObject({ id: 'thread.dry', text: THREAD_DRY });
    // Not for someone who does nothing at all: that is no lack of words.
    const idle = rig();
    idle.st.dry = true;
    idle.step(idle.st.tp);
    idle.run(DRY_AFTER + 30);
    expect(idle.said.filter((l) => l.id !== 'thread.dry')).toEqual([]);
  });

  test('the ignored TODO is logged at its give-up', () => {
    const r = rig(tpAt(2, '07:00'));
    const n = new LiveNarrator({
      seed: 1, log: r.log, player: r.player, busy: () => false, todos: () => ['todo.2.a'], nameOf: (s) => s,
      voice: { pending: 0, closed: heardOf(r.dev), sayCue: (id) => void appendEntry(r.dev, entryAt(r.dev, r.st.tp, 'said', id!, 'b')) },
    });
    const at = (hhmm: string): void => {
      r.st.tp = tpAt(2, hhmm);
      n.step({ dt: 1 / 60, tp: r.st.tp, jumped: false, input: {} as StepFrame['input'], player: {} as StepFrame['player'], target: null });
      for (let i = 0; i < 500; i++) n.draw(0.1, 0.1);
    };
    for (const t of ['07:00', '10:00', '13:00', '16:00', '19:00', '20:00']) at(t);
    expect(r.dev.log.filter((e) => e.kind === 'ignored').map((e) => e.subject)).toEqual(['todo.2.a']);
  });
});

describe('on foot in the maze (S22)', () => {
  /** `seconds` of walking on. */
  const walk = (r: ReturnType<typeof rig>, seconds: number): void => {
    for (let t = 0; t < seconds; t++) {
      r.player.x += 4;
      r.run(1);
    }
  };
  test('a dead end is remarked on, and the next only after a quiet while; a joke of the player\'s is answered', () => {
    const r = rig();
    r.st.camp = false;
    r.step(r.st.tp);
    walk(r, WALK_QUIET);
    r.n.notice('deadend');
    r.run(0.2);
    expect(r.said.map((l) => l.id)).toEqual([expect.stringMatching(/^live\.deadend\.1\./)]);
    walk(r, REACT_GAP + 1);
    r.n.notice('landmark');
    r.run(0.2);
    expect(r.said).toHaveLength(1);
    r.n.notice('hide');
    r.run(0.2);
    expect(r.said[1]?.id).toMatch(/^live\.hide\.1\./);
    walk(r, WALK_QUIET);
    r.n.notice('landmark');
    r.run(0.2);
    expect(r.said[2]?.id).toMatch(/^live\.landmark\.1\./);
  });

  test("Kit's first note is not the dev's; the next is one of the comments", () => {
    const r = rig();
    r.step(r.st.tp);
    walk(r, WALK_QUIET);
    r.n.notice('note', 'kit');
    r.run(0.2);
    expect(r.said.map((l) => l.id)).toEqual(['live.kit.chalk']);
    walk(r, WALK_QUIET);
    r.n.notice('note', 'kit');
    r.run(0.2);
    expect(r.said[1]?.id).toMatch(/^live\.note\.1\./);
  });

  test('standing still out there is noticed sooner, and nothing is while a set piece is in play', () => {
    const r = rig();
    r.st.camp = false;
    r.step(r.st.tp);
    r.run(STILL_IN_MAZE - 1);
    expect(r.said).toEqual([]);
    r.run(2);
    expect(r.said.map((l) => l.id)).toEqual([expect.stringMatching(/^live\.still\.1\./)]);
    expect(STILL_IN_MAZE).toBeLessThan(STILL_AFTER);
    const p = rig();
    p.st.piece = true;
    p.step(p.st.tp);
    p.run(WALK_QUIET);
    p.n.notice('nose');
    p.st.piece = false;
    p.run(1);
    expect(p.said).toEqual([]);
  });
});

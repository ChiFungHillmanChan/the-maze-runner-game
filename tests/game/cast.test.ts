import { describe, expect, test, vi } from 'vitest';
import type { TimePoint } from '../../src/core/clock';
import type { NpcId } from '../../src/people/cast';
import { arrive, dropFromRoster, presence, rosterOf, unnamedActors } from '../../src/people/roster';
import { arrived } from '../../src/people/lives';
import { hasFlag, livePeople, newPeople, setFlag } from '../../src/people/state';
import { CastSystem, type CastHost } from '../../src/game/cast';
import { LEAVE_SECS } from '../../src/story/cast';
import { PHASE_START, absOf, appendEntry, buildTime, entryAt, interactionsOn, newDev, type LogKind } from '../../src/story/devlog';
import { PatchRegistry, runBuild } from '../../src/story/patches';
import { REPLIES } from '../../src/story/script/s8';


// Beta stage 04 (cast), task 5: the roster as the run plays it (game/cast).

function stand(tp: TimePoint = { day: 1, phase: 'day', t: 100 }) {
  const people = livePeople(newPeople());
  setFlag(people, 'came.tove', 2);
  const before = vi.fn((id: NpcId) => id === 'tove'); // the old rules: say Tove is away
  const sim = { absent: before as (id: NpcId, day: number, cs: number) => boolean };
  const registry = new PatchRegistry();
  const clock = { tp };
  const dev = newDev();
  const log = { dev, logEvent: vi.fn((kind: LogKind, subject?: string, place?: string) => void appendEntry(dev, entryAt(dev, clock.tp, kind, subject, place))) };
  const reachEnding = vi.fn();
  const world = { vaults: [], base: { sealed: { x0: 0, y0: 0, x1: 0, y1: 0 } } } as unknown as CastHost['world'];
  const faceless = vi.fn();
  const said: [string, string][] = [];
  const learned: string[] = [];
  const cast = new CastSystem({
    people, sim, registry, timePoint: () => clock.tp, log, world, husks: () => [], idles: () => 0, reachEnding, faceless, say: (id, text) => void said.push([id, text]),
    learn: (source) => void learned.push(source),
  });
  const changed = vi.fn();
  cast.onChange = changed;
  return { people, sim, registry, cast, clock, changed, dev, reachEnding, faceless, said, learned };
}

const NIGHT = PHASE_START.night;

describe('who is in the base', () => {
  test('the nine off the roster are out from day 1; the ten follow the old rules', () => {
    const { sim } = stand();
    for (const id of ['arlo', 'wren', 'fen', 'ewan', 'bram', 'juno', 'oren', 'cass', 'ivo'] as const) expect(sim.absent(id, 1, 100), id).toBe(true);
    expect(sim.absent('rook', 1, 100)).toBe(false);
    expect(sim.absent('tove', 1, 100)).toBe(true); // the old rule's answer, kept
  });

  test("a reserve is in, whatever the old rules say", () => {
    const { sim, people } = stand();
    rosterOf(people).reserves.push('juno');
    expect(sim.absent('juno', 1, 100)).toBe(false);
  });
});

describe('the nightly cut', () => {
  test("P5 is the cast's: day 3's build cuts the one with no word two days, who walks out, then is gone", () => {
    const { people, registry, sim, changed } = stand({ day: 3, phase: 'night', t: 0 });
    const d = newDev();
    for (const day of [2, 3]) for (const id of ['rook', 'mara', 'pell', 'hollis', 'lio', 'tamsin', 'sol', 'dace', 'tove'] as const) {
      appendEntry(d, entryAt(d, { day, phase: 'day', t: 50 }, 'talk', id));
    }
    const { note } = runBuild(d, { seed: 1, day: 3, build: 1, registry });
    expect(note.lines.map((l) => l.text).slice(0, 2)).toEqual(['REMOVED  Kit. (0 interactions, 2 days)', 'ADDED    Unnamed character ×1']);
    expect(people.story.flags['dropped.kit']).toBe(3);
    expect(changed).toHaveBeenCalled();
    const at = buildTime(3, 1) - absOf(3, 0); // cycle seconds of the cut
    expect(sim.absent('kit', 3, at)).toBe(false); // walking to the lift
    expect(sim.absent('kit', 3, at + LEAVE_SECS - 1)).toBe(false);
    expect(sim.absent('kit', 3, at + LEAVE_SECS)).toBe(true);
    expect(sim.absent('kit', 4, 100)).toBe(true);
    expect(at).toBeGreaterThanOrEqual(NIGHT);
  });

  test('the next dawn brings the unnamed character, played by the first free of the nine, from that day', () => {
    const { people, cast, sim, changed } = stand();
    const r = rosterOf(people);
    r.slots[3] = { who: null, since: 3, cut: { id: 'kit', day: 3 } };
    r.cuts.push({ id: 'kit', day: 3, how: 'rule', at: buildTime(3, 1) });
    cast.onDawn(3);
    expect(r.slots[3]).toEqual({ who: 'unnamed', since: 4, cut: { id: 'kit', day: 3 } });
    expect(changed).toHaveBeenCalledTimes(1);
    expect(sim.absent('arlo', 3, 100)).toBe(true);
    expect(sim.absent('arlo', 4, 0)).toBe(false);
    expect([cast.isUnnamed('arlo'), cast.nameOf('arlo'), cast.nameOf('rook')]).toEqual([true, 'Unnamed', 'Rook']);
    cast.onDawn(4);
    expect(changed).toHaveBeenCalledTimes(1); // nothing new
  });
});

describe("the board's cuts", () => {
  test('a cut on the board is now, stamped, and printed at the next build', () => {
    const { people, cast, clock } = stand({ day: 6, phase: 'day', t: 200 });
    expect(cast.cutOnBoard('pell')).toBe(true);
    expect(rosterOf(people).cuts).toEqual([{ id: 'pell', day: 6, how: 'board', at: absOf(6, 200) }]);
    expect(cast.cutOnBoard('pell')).toBe(false); // gone already
    clock.tp = { day: 6, phase: 'night', t: 0 };
  });

  test('with someone waiting, Cut… gives them the slot at once; Wait sends them to the reserves', () => {
    const { people, cast } = stand({ day: 5, phase: 'day', t: 100 });
    expect(cast.arrive('juno')).toBe('full');
    expect(cast.cutOnBoard('lio')).toBe(true);
    expect(rosterOf(people).slots[5]).toEqual({ who: 'juno', since: 5 });
    expect(cast.arrive('cass')).toBe('full');
    cast.waitOnBoard();
    expect([rosterOf(people).reserves, rosterOf(people).waiting]).toEqual([['cass'], null]);
    arrive(rosterOf(people), 'bram', 5);
    expect(rosterOf(people).waiting).toBe('bram');
  });
});

describe('a newcomer brought back (beta 15a)', () => {
  test('Arlo, back from _cut/ into a free slot, is in the base from that day: his own day 34 no longer holds him', () => {
    const { people, cast } = stand({ day: 5, phase: 'day', t: 100 });
    dropFromRoster(people, 'pell', 4, 'rule');
    expect(arrived(people, 'arlo', 5)).toBe(false);
    expect(cast.arrive('arlo')).toBe('slot');
    expect(arrived(people, 'arlo', 5)).toBe(true);
    expect(presence(rosterOf(people), 'arlo', 5)).toBe('routine');
  });

  test('one who waits comes too, so a Cut… for them later puts them in the base', () => {
    const { people, cast } = stand({ day: 5, phase: 'day', t: 100 });
    expect(cast.arrive('arlo')).toBe('full');
    expect(cast.cutOnBoard('lio')).toBe(true);
    expect(arrived(people, 'arlo', 5)).toBe(true);
  });
});

describe('the messages', () => {
  const frame = (tp: TimePoint) => ({ dt: 0.1, tp, jumped: false, input: {} as never, player: { x: 0, z: 0 } as never, target: null });

  test('one a day, read at the stage the dev is at; Too Soon ends the run at the next 21:00, once', () => {
    const { cast, clock, dev, reachEnding } = stand({ day: 2, phase: 'day', t: 100 });
    expect(cast.leaveMessage('out')).toBe(true);
    expect(cast.leaveMessage('who')).toBe(false);
    expect(dev.log.filter((e) => e.kind === 'message').map((e) => [e.subject, e.place])).toEqual([['out', 'b']]);
    const b = buildTime(2, 1) - absOf(2, 0);
    for (const cs of [b - 2, b - 1, b, b + 1, b + 2]) {
      clock.tp = { day: 2, phase: 'night', t: cs - PHASE_START.night };
      cast.step(frame(clock.tp));
    }
    expect(reachEnding.mock.calls).toEqual([['scare']]);
    clock.tp = { day: 3, phase: 'day', t: 10 };
    expect(cast.canMessage()).toBe(true);
  });

  test("the dev's reply is spoken when it is up: at the day's dusk, or at once when left after it (S8.2; beta 15a)", () => {
    const { cast, clock, said } = stand({ day: 2, phase: 'day', t: 100 });
    cast.leaveMessage('who');
    for (const t of [200, 300]) {
      clock.tp = { day: 2, phase: 'day', t };
      cast.step(frame(clock.tp));
    }
    expect(said).toEqual([]);
    for (const t of [0, 1, 2]) {
      clock.tp = { day: 2, phase: 'dusk', t };
      cast.step(frame(clock.tp));
    }
    expect(said).toEqual([['reply.who', REPLIES.who.b]]);
    // Left at dusk: said at once, at the stage it was left at.
    clock.tp = { day: 3, phase: 'dusk', t: 50 };
    cast.step(frame(clock.tp));
    cast.leaveMessage('walls');
    clock.tp = { day: 3, phase: 'dusk', t: 51 };
    cast.step(frame(clock.tp));
    expect(said.at(-1)).toEqual(['reply.walls', REPLIES.walls.b]);
    // Too Soon has no reply.
    clock.tp = { day: 4, phase: 'day', t: 10 };
    cast.step(frame(clock.tp));
    cast.leaveMessage('out');
    clock.tp = { day: 4, phase: 'dusk', t: 5 };
    cast.step(frame(clock.tp));
    expect(said).toHaveLength(2);
  });

  test('a question is no Too Soon', () => {
    const { cast, clock, reachEnding } = stand({ day: 2, phase: 'day', t: 100 });
    cast.leaveMessage('walls');
    for (const t of [0, 100]) {
      clock.tp = { day: 2, phase: 'night', t };
      cast.step(frame(clock.tp));
    }
    expect(reachEnding).not.toHaveBeenCalled();
  });
});

test("night 6's Pin it sets n6.<choice>, once", () => {
  const { cast, people } = stand({ day: 6, phase: 'night', t: 10 });
  expect(cast.pickNightSix('coop')).toBe(true);
  expect(cast.pickNightSix('white')).toBe(false);
  expect(people.story.flags['n6.coop']).toBe(6);
  expect(people.story.flags['n6.white']).toBeUndefined();
});

test("Rook's first talk on day 1 is the one at the door: it counts, and the pick says what to do first", () => {
  const { cast, people } = stand({ day: 1, phase: 'day', t: 300 });
  const v = cast.talk.own('rook')!;
  expect(v.node).toBe('cast.door');
  expect(people.contacts.map((c) => c.npc)).toEqual(['rook']);
  expect(hasFlag(people, 'met.rook')).toBe(false);
  expect(cast.talk.own('kit')).toBeNull();
  expect(cast.talk.pick('rook', v, 1)).toBeNull(); // the talk ends
  expect(people.story.flags).toMatchObject({ 'day1.button': 1, 'named.rook': 1 });
  expect(cast.talk.own('rook')).toBeNull(); // his own script from here on,
  expect(hasFlag(people, 'met.rook')).toBe(false); // from its first meeting: where this is, and who they are
});

describe("the cast in talks (task 6)", () => {
  const VIEW = { npc: 'rook' as NpcId, node: 'n', lines: ['Hm.'], replies: [{ text: 'a', index: 0 }, { text: 'b', index: 1 }] };

  test("a lead line ahead of their own; \"Don't move tonight.\" from trust 70, its answer, the flag; a silent approach counts", () => {
    const { cast, people, dev, clock } = stand({ day: 2, phase: 'day', t: 30 });
    const v = cast.talk.opening('rook', VIEW);
    expect(v.lines).toEqual(["Board's up. Today it wants: open and close the north gate 5 times.", 'Hm.']);
    expect(v.replies).toHaveLength(2);
    people.trust.rook = 75;
    const offered = cast.talk.opening('rook', VIEW);
    expect(offered.replies[2].text).toBe("Don't move tonight.");
    expect(cast.talk.pick('rook', offered, 0)).toBeUndefined(); // the session's own
    const answer = cast.talk.pick('rook', offered, 2)!;
    expect(answer.lines).toEqual(['Nobody moves. Got it.']);
    expect(people.story.flags['strike.rook']).toBe(2);
    expect(cast.talk.pick('rook', answer, 0)).toBeNull(); // "All right." ends it
    expect(cast.talk.opening('rook', VIEW).replies).toHaveLength(2); // asked today already
    clock.tp = { day: 2, phase: 'dusk', t: 5 };
    cast.talk.silent('sol');
    expect(interactionsOn(dev, 'sol', 2)).toBe(1);
  });

  test("Dace's tape: asked, his answer, and Wren's name learned (§8.5 wren.tape; beta 15a)", () => {
    const { cast, learned } = stand({ day: 2, phase: 'day', t: 30 });
    const v = cast.talk.opening('dace', { ...VIEW, npc: 'dace' });
    const at = v.replies.findIndex((r) => r.text === "What's on that tape?");
    expect(at).toBe(2);
    const answer = cast.talk.pick('dace', v, at)!;
    expect(answer.lines).toEqual(['Found it in the maze. Someone whispering. Take it, it scares me.']);
    expect(learned).toEqual(['wren.tape']);
    expect(cast.talk.pick('dace', answer, 0)).toBeNull();
  });

  test("S9's questions (beta 15d): Pell's \"Where's the exit?\" once a run; Mara's about the box only at trust 70", () => {
    const { cast, people } = stand({ day: 2, phase: 'day', t: 30 });
    const v = cast.talk.opening('pell', { ...VIEW, npc: 'pell' });
    const at = v.replies.findIndex((r) => r.text === "Where's the exit?");
    expect(at).toBe(2);
    const answer = cast.talk.pick('pell', v, at)!;
    expect(answer.lines).toEqual(["It's like it was never drawn."]);
    expect(people.story.flags['asked.pell']).toBe(2);
    expect(cast.talk.pick('pell', answer, 0)).toBeNull();
    expect(cast.talk.opening('pell', { ...VIEW, npc: 'pell' }).replies).toHaveLength(2); // asked: gone for the run
    people.trust.mara = 60;
    expect(cast.talk.opening('mara', { ...VIEW, npc: 'mara' }).replies.map((r) => r.text)).not.toContain("The box's password starts with your name?");
    people.trust.mara = 70;
    const m = cast.talk.opening('mara', { ...VIEW, npc: 'mara' });
    const ask = m.replies.findIndex((r) => r.text === "The box's password starts with your name?");
    expect(cast.talk.pick('mara', m, ask)!.lines).toEqual(["Someone used to call me something else. I don't remember what."]);
  });

  test('the unnamed: named "Unnamed", "(unwritten)" whatever their script, and drawn faceless', () => {
    const { cast, people, faceless, dev } = stand({ day: 3, phase: 'night', t: 1 });
    expect(faceless).toHaveBeenLastCalledWith([]);
    dropFromRoster(people, 'kit', 3, 'rule', 1);
    cast.onDawn(3);
    const actor = [...unnamedActors(rosterOf(people)).values()][0];
    expect(faceless).toHaveBeenLastCalledWith([actor]);
    expect(cast.talk.nameOf(actor)).toBe('Unnamed');
    expect(cast.talk.own(actor)?.lines).toEqual(['(unwritten)']);
    expect(cast.talk.own('rook')).toBeNull();
    expect(cast.talk.nameOf('rook')).toBe('Rook');
    // The talk counts under "unnamed", not the actor's id, which names their Husk too: the dev says "Unnamed".
    expect(interactionsOn(dev, 'unnamed', 3)).toBe(1);
    expect(interactionsOn(dev, actor, 3)).toBe(0);
  });
});

describe('hooks for the other lanes', () => {
  test('the first read of the board sets board.read', () => {
    const { cast, people } = stand({ day: 1, phase: 'day', t: 300 });
    expect(people.story.flags['board.read']).toBeUndefined();
    cast.boardView('Today: x.', null);
    expect(people.story.flags['board.read']).toBe(1);
  });
});

test("the dev's dusk on the roster: tonight's cut and the warning, as ids (DevVoice.duskExtra)", () => {
  const { cast, dev, clock } = stand({ day: 3, phase: 'dusk', t: 1 });
  const TEN: NpcId[] = ['rook', 'mara', 'pell', 'kit', 'hollis', 'lio', 'tamsin', 'sol', 'dace', 'tove'];
  for (const day of [2, 3]) for (const id of TEN) if (id !== 'kit' && !(day === 3 && id === 'pell')) {
    clock.tp = { day, phase: 'day', t: 50 };
    cast.talk.silent(id); // a talk with each, as the log has it
  }
  expect(cast.duskExtra(3)).toEqual({ cut: 'kit', cutWarn: 'pell' });
  expect(cast.duskExtra(1)).toEqual({});
});

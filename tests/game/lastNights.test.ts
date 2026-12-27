import { describe, expect, test, vi } from 'vitest';
import { CONFIG } from '../../src/config';
import { BASE_PROPS, ROOM_WAKE } from '../../src/core/baseLayout';
import type { TimePoint } from '../../src/core/clock';
import { tpAt } from '../../src/core/hours';
import { createWorld } from '../../src/core/world';
import { LastNights, lateRoster, stuckHusks, type LastNightsHost } from '../../src/game/lastNights';
import type { Interaction } from '../../src/game/interact';
import { newPlayer } from '../../src/game/player';
import type { StepFrame } from '../../src/game/system';
import { ROSTER_START, UNNAMED_ACTORS, rosterOf } from '../../src/people/roster';
import { rescuedFlag } from '../../src/people/husks';
import { newPeople, setFlag } from '../../src/people/state';
import type { SceneSite } from '../../src/story/beat';
import { BURROW_ORIGIN } from '../../src/story/burrow';
import { strikeFlag } from '../../src/story/castLines';
import { appendEntry, entryAt, newDev, type DevSave } from '../../src/story/devlog';
import { newEditor } from '../../src/story/editorNight';
import { Heard } from '../../src/story/heard';
import type { BookId } from '../../src/story/ids';
import { NIGHT_SEVEN } from '../../src/story/lastNights';
import { NIGHT_SIX, n6Flag } from '../../src/story/nightSix';
import { COOP_CAP } from '../../src/story/script/s5';
import { AFTER_CHOICE, NIGHT_TALK, NIGHT_TALK_DONE } from '../../src/story/script/s7night';
import { worldSpots } from '../../src/story/worldSpots';

// Beta stage 12's run system on a fake host: the builds held, the dev's lines, Release's sky bar and walk out, Everyone's
// talk and dawn, Co-Developer's editor, the Strike, Shelved, Disconnected's Husks and A Week Late.

const WORLD = createWorld(3);
const FIRE = BASE_PROPS.find((p) => p.id === 'campfire')!;

function rig(o: { dev?: DevSave; broken?: 'dc' | 'late' | null; heard?: Heard } = {}) {
  const people = newPeople();
  const player = newPlayer(0);
  Object.assign(player, { x: ROOM_WAKE.x, z: ROOM_WAKE.z });
  const clock = { tp: tpAt(1, '12:00') as TimePoint };
  const said: [string, string][] = [];
  const endings: [BookId, SceneSite | undefined][] = [];
  const logged: [string, number | undefined][] = [];
  const shown = new Map<string, string>();
  const editor = { isOpen: false, open: vi.fn((_s, done: () => void, stand: () => void) => void Object.assign(editor, { isOpen: true, done, stand })), step: vi.fn(), done: () => {}, stand: () => {} };
  const talk = { isOpen: false, open: vi.fn((_x, reply: (i: number) => void, close: () => void) => void Object.assign(talk, { reply, close })), reply: (_i: number) => {}, close: () => {} };
  const stood: unknown[] = [];
  const freeze = vi.fn(), heard = o.heard ?? new Heard();
  const dev = o.dev ?? newDev();
  const host: LastNightsHost = {
    world: WORLD, people, player, timePoint: () => clock.tp, dev: () => dev,
    logEvent: (kind, _s, _p, n) => {
      logged.push([kind, n]);
      appendEntry(dev, { day: clock.tp.day, tp: 650, kind, n: n ?? 1, p: dev.pass });
    },
    book: () => ({}), say: (id, text) => void said.push([id, text]), reachEnding: (id, site) => void endings.push([id, site]),
    screens: {
      set: (id: string, state: string) => void (state === 'off' ? shown.delete(id) : shown.set(id, state)), clear: () => shown.clear(),
      step: () => {}, dispose: () => {}, isOn: (id: string) => shown.has(id),
    } as unknown as LastNightsHost['screens'],
    editor: () => editor as unknown as ReturnType<LastNightsHost['editor']>, talk: () => talk as unknown as ReturnType<LastNightsHost['talk']>,
    release: vi.fn(), relock: vi.fn(), freeze, standHusks: (list) => void stood.push(list), broken: o.broken ?? null, heard,
    openCoreDoor: vi.fn(), filming: () => false, closePanels: vi.fn(),
  };
  const sys = new LastNights(host);
  const frame = (tp: TimePoint, dt = 0.1): StepFrame => ({ dt, tp, jumped: false, input: {} as StepFrame['input'], player, target: null });
  const at = (day: number, hhmm: string, dt = 0.1): void => {
    clock.tp = tpAt(day, hhmm);
    sys.step(frame(clock.tp, dt));
  };
  const use = (t: Interaction): boolean => sys.use(t, frame(clock.tp));
  return { sys, host, heard, people, player, clock, said, endings, logged, shown, editor, talk, stood, freeze, dev, at, use, frame };
}

describe('night 6', () => {
  test('asked: 21:00 held, the intro said in place of the build call, NEXT on 00:00; the pick says S7.3', () => {
    const r = rig({ dev: newDev(15) });
    expect(r.sys.plan(NIGHT_SIX, 1)).toEqual({ hold: true });
    expect(r.sys.plan(NIGHT_SIX, 2)).toEqual({ next: true });
    expect(r.sys.callFor(NIGHT_SIX)!.map((l) => l.id)).toEqual(['n6.intro']);
    r.sys.picked('all');
    expect(r.said).toEqual([['n6.after.all', AFTER_CHOICE.all]]);
  });

  test('asked: by night the board answers from 21:00 (its question up) until one is pinned (§11.1: "the board lights up")', () => {
    const r = rig({ dev: newDev(15) });
    const board = (): boolean => r.sys.anchors(r.clock.tp).some((a) => a.target.kind === 'board');
    r.clock.tp = tpAt(NIGHT_SIX, '20:50');
    expect(board()).toBe(false); // by day it is the duties' board
    r.clock.tp = tpAt(NIGHT_SIX, '21:01');
    expect(board()).toBe(true);
    expect(r.use({ kind: 'board' })).toBe(false); // the duty board opens it, on its question (game/duties)
    r.clock.tp = tpAt(NIGHT_SIX, '01:00');
    expect(board()).toBe(true);
    setFlag(r.people, n6Flag('white'), NIGHT_SIX);
    expect(board()).toBe(false);
  });

  test('not asked (the dev does not know you): night 6\'s board stays shut by night', () => {
    const r = rig();
    r.clock.tp = tpAt(NIGHT_SIX, '21:01');
    expect(r.sys.anchors(r.clock.tp).some((a) => a.target.kind === 'board')).toBe(false);
  });

  test('"Let me go.": the // TODO cell offers Walk out that night, and it is White, filmed at the door', () => {
    const r = rig();
    setFlag(r.people, n6Flag('white'), NIGHT_SIX);
    r.clock.tp = tpAt(NIGHT_SIX, '22:00');
    const a = r.sys.anchors(r.clock.tp);
    expect(a.map((x) => x.target.kind === 'story' && x.target.use)).toEqual(['letGoOut']);
    expect(a[0]).toMatchObject(worldSpots(WORLD).todo.at);
    expect(r.use(a[0]!.target)).toBe(true);
    expect(r.endings[0]![0]).toBe('white');
    expect(r.endings[0]![1]).toHaveProperty('exit');
  });
});

describe('night 7', () => {
  test("Release's sky bar stays down below: in `_cut/` night 7's 21:00 is Recycle Bin's, and its ceiling bar the only one", () => {
    const r = rig();
    Object.assign(r.player, { x: BURROW_ORIGIN.x, z: BURROW_ORIGIN.z - 10 });
    r.at(NIGHT_SEVEN, '21:00');
    for (let i = 0; i < 20; i++) r.at(NIGHT_SEVEN, '21:00', 0.1);
    expect(r.shown.has('cutbar')).toBe(false);
  });

  test("Release: the S7.5 line, EMPTIED first, the sky's bar for its seconds, and Walk out at the // TODO cell is Release", () => {
    const r = rig();
    expect(r.sys.callFor(NIGHT_SEVEN)!.map((l) => l.text)).toEqual(['Last night. Build, then ship.']);
    expect(r.sys.plan(NIGHT_SEVEN, 1)!.first!.text).toBe('EMPTIED  _cut/ (10 items)');
    r.at(NIGHT_SEVEN, '20:50');
    expect(r.shown.has('cutbar')).toBe(false);
    expect(r.sys.anchors(r.clock.tp)).toEqual([]);
    r.at(NIGHT_SEVEN, '21:00');
    expect(r.shown.get('cutbar')).toBe('on');
    for (let i = 0; i < 120; i++) r.at(NIGHT_SEVEN, '21:01', 0.1);
    expect(r.shown.has('cutbar')).toBe(false);
    const out = r.sys.anchors(r.clock.tp);
    expect(out.map((x) => x.target.kind === 'story' && x.target.use)).toEqual(['shipOut']);
    r.use(out[0]!.target);
    expect(r.endings.map(([id, s]) => [id, s?.exit !== undefined, s?.site])).toEqual([['ship', true, { x: ROOM_WAKE.x, z: ROOM_WAKE.z, yaw: ROOM_WAKE.yaw }]]);
  });

  test("Everyone again in the same game: only answers not had yet are offered; an exchange with none is passed over", () => {
    const heard = new Heard();
    heard.add(NIGHT_TALK[0]!.dev, NIGHT_TALK[0]!.answers[0], ...NIGHT_TALK[1]!.answers);
    const r = rig({ heard });
    setFlag(r.people, n6Flag('all'), NIGHT_SIX);
    r.at(NIGHT_SEVEN, '21:00');
    r.use({ kind: 'board' });
    expect(r.talk.open.mock.calls[0]!.slice(3)).toEqual([[2]]); // "Tell me." and "Why?" have one answer between them
    r.talk.reply(2);
    r.at(NIGHT_SEVEN, '22:25');
    expect(r.said.some(([id]) => id === 'n7.talk.job')).toBe(false);
    expect(r.use({ kind: 'board' })).toBe(false);
    r.at(NIGHT_SEVEN, '23:45');
    expect(r.said.at(-1)![0]).toBe('n7.talk.cut');
    expect(r.said.some(([id]) => id === 'n7.talk.done')).toBe(false);
  });

  test('Everyone with every answer had: the dev says so once, and the board is the board', () => {
    const heard = new Heard();
    heard.add(...NIGHT_TALK.flatMap((x) => [x.dev, ...x.answers]));
    const r = rig({ heard });
    setFlag(r.people, n6Flag('all'), NIGHT_SIX);
    r.at(NIGHT_SEVEN, '21:00');
    r.at(NIGHT_SEVEN, '03:45');
    expect(r.said).toEqual([['n7.talk.done', NIGHT_TALK_DONE]]);
    expect(r.use({ kind: 'board' })).toBe(false);
  });

  test("Everyone: no build, each exchange typed as it opens, the board answers it, and the hold is Everyone's dawn", () => {
    const r = rig();
    setFlag(r.people, n6Flag('all'), NIGHT_SIX);
    expect([1, 2, 3].map((b) => r.sys.plan(NIGHT_SEVEN, b as 1 | 2 | 3))).toEqual([{ hold: true }, { hold: true }, { hold: true }]);
    expect(r.sys.callFor(NIGHT_SEVEN)).toEqual([]);
    r.at(NIGHT_SEVEN, '21:00');
    expect(r.said).toEqual([['n7.talk.why', NIGHT_TALK[0]!.dev]]);
    expect(r.use({ kind: 'board' })).toBe(true);
    expect(r.sys.holding()).toBe(true);
    r.talk.reply(2);
    expect(r.said.at(-1)).toEqual(['n7.talk.why.2', NIGHT_TALK[0]!.answers[2]]);
    expect(r.sys.holding()).toBe(false);
    expect(r.use({ kind: 'board' })).toBe(false); // nothing waiting: the board as ever
    r.at(NIGHT_SEVEN, '01:10');
    expect(r.said.filter(([id]) => /^n7\.talk\.[a-z]+$/.test(id)).map(([id]) => id)).toEqual(['n7.talk.why', 'n7.talk.job', 'n7.talk.cut', 'n7.talk.exit']);
    r.clock.tp = { day: NIGHT_SEVEN, phase: 'night', t: CONFIG.FINAL.holdAt };
    r.sys.step(r.frame(r.clock.tp));
    expect(r.endings).toEqual([]); // _cut/ still holds the nine and Remy: §11.1 no longer met (beta 15d)
    rosterOf(r.people).reserves.push(...UNNAMED_ACTORS);
    setFlag(r.people, rescuedFlag('you'), NIGHT_SIX);
    r.sys.step(r.frame(r.clock.tp));
    expect(r.endings.map(([id, s]) => [id, s?.crowd?.length])).toEqual([['all', 19]]); // the ten and the nine back
  });

  test('Co-Developer: the teach at 20:59, the desk in your room opens the editor, Done is the ending; standing up is not', () => {
    const r = rig();
    setFlag(r.people, n6Flag('coop'), NIGHT_SIX);
    expect(r.sys.callFor(NIGHT_SEVEN)!.map((l) => l.text)).toEqual([COOP_CAP]);
    r.clock.tp = tpAt(NIGHT_SEVEN, '23:00');
    const desk = r.sys.anchors(r.clock.tp);
    expect(desk.map((x) => [x.x, x.z, x.target.kind === 'story' && x.target.use])).toEqual([[ROOM_WAKE.x, ROOM_WAKE.z, 'editorSit']]);
    r.use(desk[0]!.target);
    expect(r.editor.open).toHaveBeenCalledOnce();
    expect(r.editor.open.mock.calls[0]![0]).toEqual(newEditor());
    r.editor.stand();
    expect(r.endings).toEqual([]);
    r.use(desk[0]!.target);
    expect(r.editor.open.mock.calls[1]![0]).toBe(r.editor.open.mock.calls[0]![0]); // the same night's edits, kept
    r.editor.done();
    expect(r.endings.map(([id, s]) => [id, s?.crowd?.length])).toEqual([['coop', 10]]);
  });
});

describe('the Strike and Shelved', () => {
  test('eight told today and you at the fire at 21:00: no build, three still seconds, the strike logged and Strike reached', () => {
    const r = rig();
    ROSTER_START.slice(0, 8).forEach((id) => setFlag(r.people, strikeFlag(id), 3));
    Object.assign(r.player, { x: FIRE.x + 2.5, z: FIRE.z });
    r.at(3, '20:59');
    expect(r.sys.plan(3, 1)).toEqual({ hold: true });
    r.at(3, '21:00', 1);
    r.at(3, '21:00', 1);
    expect(r.endings).toEqual([]);
    r.player.x += 0.5; // moved: the count starts again
    r.at(3, '21:00', 1);
    for (let i = 0; i < 3; i++) r.at(3, '21:00', 1.1);
    expect(r.logged.map(([k]) => k)).toContain('strike');
    expect(r.endings.map(([id, s]) => [id, s?.gone])).toEqual([['strike', ['tove', 'dace'].sort((a, b) => ROSTER_START.indexOf(a as never) - ROSTER_START.indexOf(b as never))]]);
  });

  test('Too Soon: a message with no reply left today, and its 21:00 has no build (the cast reaches the ending)', () => {
    const dev = newDev();
    appendEntry(dev, { day: 2, tp: 300, kind: 'message', subject: 'out', place: 'b', n: 1, p: dev.pass });
    const r = rig({ dev });
    r.at(2, '20:59');
    expect(r.sys.plan(2, 1)).toEqual({ hold: true });
    expect(r.sys.plan(2, 2)).toBeNull();
    r.at(2, '21:00');
    expect(r.endings).toEqual([]);
  });

  test('away from the fire: the build runs', () => {
    const r = rig();
    ROSTER_START.forEach((id) => setFlag(r.people, strikeFlag(id), 3));
    r.at(3, '20:59');
    expect(r.sys.plan(3, 1)).toBeNull();
  });

  test("Shelved: three days in the base with no TODO; the third's 21:00 has no build, and it is Shelved", () => {
    const r = rig();
    for (const day of [1, 2, 3]) {
      r.at(day, day === 1 ? '12:00' : '06:00');
      for (const hh of ['09:00', '12:00', '15:00', '18:00', '20:50']) r.at(day, hh);
      if (day < 3) expect(r.sys.plan(day, 1)).toBeNull();
    }
    expect(r.logged.map(([k, n]) => [k, n])).toEqual([['inbase', 100], ['inbase', 100]]);
    expect(r.sys.plan(3, 1)).toEqual({ hold: true });
    r.at(3, '21:00');
    expect(r.endings.map(([id]) => id)).toEqual(['axed']);
  });
});

describe('a night with no build says no build call (beta 15a)', () => {
  test("Shelved's third day: nothing at 20:59; the two days before, the usual call", () => {
    const r = rig();
    for (const day of [1, 2, 3]) {
      r.at(day, day === 1 ? '12:00' : '06:00');
      for (const hh of ['09:00', '12:00', '15:00', '18:00', '20:50', '20:59']) r.at(day, hh);
      expect(r.sys.callFor(day), `day ${day}`).toEqual(day === 3 ? [] : null);
      if (day < 3) r.sys.plan(day, 1);
    }
  });

  test('Too Soon: nothing at 20:59 of the night it ends the run; the next night as usual', () => {
    const r = rig();
    appendEntry(r.dev, entryAt(r.dev, tpAt(2, '10:00'), 'message', 'human', 'b'));
    r.at(2, '20:59');
    expect(r.sys.callFor(2)).toEqual([]);
    expect(r.sys.callFor(3)).toBeNull();
  });
});

describe('the scenes and the broken starts', () => {
  test("a scene's dev line by its tag; freeze holds the people; a scene's end takes everything down", () => {
    const r = rig();
    r.sys.sceneDev('end.ship.0', 'Test complete. Everything passed.', 'clean');
    r.sys.sceneDev('end.ship.2', 'Not perfect. Good enough to ship.', 'notclean');
    r.sys.sceneDev('end.dc.0', "You disconnected. The whole build's broken.");
    expect(r.said.map(([id]) => id)).toEqual(['end.ship.2', 'end.dc.0']);
    r.sys.sceneScreen('freeze', 'on');
    r.sys.sceneScreen('folder', 'on');
    expect([r.freeze.mock.calls.at(-1), r.shown.get('folder')]).toEqual([[true], 'on']);
    r.sys.screensOff();
    expect([r.freeze.mock.calls.at(-1), r.shown.size]).toEqual([[false], 0]);
  });

  test("Disconnected: four Husks stuck in the walls by the gates, once; A Week Late: dust, three gone for the unnamed, the door open", () => {
    const dc = rig({ broken: 'dc' });
    dc.at(5, '06:10');
    dc.at(5, '06:10');
    expect(dc.stood).toEqual([stuckHusks()]);
    expect(stuckHusks()).toHaveLength(4);
    const late = rig({ broken: 'late' });
    late.at(5, '06:10');
    expect(late.shown.get('dust')).toBe('on');
    const r = rosterOf(late.people);
    expect(r.slots.filter((s) => s.who === 'unnamed')).toHaveLength(3);
    expect(r.cuts).toHaveLength(3);
    expect(late.host.openCoreDoor).toHaveBeenCalledOnce();
    expect(lateRoster(newPeople(), 5, 3)).toHaveLength(3);
  });
});

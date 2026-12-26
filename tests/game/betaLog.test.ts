import { describe, expect, test } from 'vitest';
import type { ClockEvent, TimePoint } from '../../src/core/clock';
import { CYCLE, absOf, buildTime, ctOf, newDev, type DevSave } from '../../src/story/devlog';
import { MID, N, YARD_CENTRE, cellCenter, cellIdx } from '../../src/core/grid';
import { isYard } from '../../src/core/sectors';
import { BetaLog, WALKBACK_CELLS, type BetaHost } from '../../src/game/betaLog';
import { ViewWatch } from '../../src/game/betaMeta';
import type { StepFrame } from '../../src/game/system';
import type { Breakable } from '../../src/people/breakables';
import { applyTrust, livePeople, newPeople } from '../../src/people/state';
import { CONFIG } from '../../src/config';
import { META_TRIGGERS } from '../../src/story/devlog';
import { duskLines, type VoiceCtx } from '../../src/story/devLines';
import { defaultNameOf } from '../../src/story/patches';
import { heardOf } from '../story/heardOf';

// The dev log as a run system (game/betaLog), on a stand-in run: what it sees for itself, what it is told, the builds
// at their hours and caught up after a sleep, and the memory it saves.

/** The cells east of the Yard's centre along its middle row: the last Yard one, then the maze's. */
const row = Array.from({ length: N - MID }, (_, i) => cellIdx(MID + i, MID));
const lastYard = row.filter(isYard).at(-1)!;
const maze = row.filter((c) => !isYard(c)).slice(0, 6);

function stand(dev?: DevSave, start: TimePoint = { day: 1, phase: 'day', t: 0 }, over: Partial<BetaHost> & { continued?: boolean } = {}) {
  let tp = start;
  const people = livePeople(newPeople());
  const player = { ...cellCenter(YARD_CENTRE) };
  const state = { journal: { isOpen: false, tab: 'map' }, touch: false };
  const subs: (() => void)[] = [];
  let preset: 'low' | 'medium' | 'high' | 'ultra' = 'medium';
  const listeners = new Map<string, () => void>();
  const h: BetaHost = {
    seed: 9, timePoint: () => tp, people, player, vaultCells: [maze[3], 9999],
    journal: () => state.journal, touch: () => state.touch,
    graphics: { subscribe: (fn) => (subs.push(fn), () => void subs.splice(subs.indexOf(fn), 1)), presetInForce: () => preset },
    doc: { addEventListener: (t, fn) => void listeners.set(t, fn), removeEventListener: (t) => void listeners.delete(t) },
    ...over,
  };
  const log = new BetaLog(h, { dev, start, continued: over.continued });
  const frame = (jumped = false): StepFrame => ({ dt: 0.1, tp, jumped, input: {} as StepFrame['input'], player: player as StepFrame['player'], target: null });
  return {
    log, people, player, state, subs, listeners,
    /** Moves the clock to `next` and steps (a jump when told). */
    at(next: TimePoint, jumped = false) {
      tp = next;
      log.step(frame(jumped));
    },
    /** Walks the player into `cell` and steps, the clock still. */
    into(cell: number) {
      Object.assign(player, cellCenter(cell));
      log.step(frame());
    },
    clock(e: ClockEvent) {
      log.onClock(e);
    },
    gfx(p: typeof preset) {
      preset = p;
      for (const fn of [...subs]) fn();
    },
    frame,
    get tp() {
      return tp;
    },
  };
}

const day = (d: number, t: number): TimePoint => ({ day: d, phase: 'day', t });
const night = (d: number, t: number): TimePoint => ({ day: d, phase: 'night', t });
const kinds = (d: DevSave): string[] => d.log.map((e) => e.kind);

describe('what it sees for itself', () => {
  test('every talk and duty applyTrust saw, the once-a-day rule or not; a duty is no TODO (the TODOs log their own: game/todoWatch)', () => {
    const s = stand();
    applyTrust(s.people, 'rook', 'talk', 1);
    applyTrust(s.people, 'rook', 'talk', 1);
    applyTrust(s.people, 'pell', 'duty', 1);
    s.at(day(1, 10));
    expect(s.log.dev.log.map((e) => [e.kind, e.subject, e.place, e.n])).toEqual([
      ['talk', 'rook', undefined, 2], ['talk', 'pell', 'duty', 1],
    ]);
    expect(s.log.interactionsOn('rook')).toBe(2);
    expect(s.log.interactionsByPerson()).toEqual({ rook: 2, pell: 1 });
    expect(s.log.interactionsTotal('pell')).toBe(1);
  });

  test('out of the base into the maze, a vault\'s cell, and a walk back of three cells', () => {
    const s = stand();
    s.into(lastYard);
    s.into(maze[0]);
    s.into(maze[1]);
    s.into(maze[2]);
    s.into(maze[3]); // the vault
    s.into(maze[4]);
    s.into(maze[3]);
    s.into(maze[2]);
    expect(kinds(s.log.dev)).toEqual(['maze', 'walk', 'vault', 'vault']);
    expect(s.log.dev.log.find((e) => e.kind === 'walk')?.n).toBe(7); // a cell at a time, in the day's one entry
    s.into(maze[1]);
    expect(s.log.dev.log.at(-1)).toMatchObject({ kind: 'walkback', n: WALKBACK_CELLS });
    s.into(maze[0]); // the same walk back goes on: logged once
    s.into(maze[1]);
    expect(kinds(s.log.dev).filter((k) => k === 'walkback')).toHaveLength(1);
  });

  test('a jump never walks', () => {
    const s = stand();
    Object.assign(s.player, cellCenter(maze[3]));
    s.at(day(1, 5), true);
    expect(s.log.dev.log).toEqual([]);
  });

  test('the journal and the map as they open, touch once a pass, fullscreen, the graphics preset', () => {
    const s = stand();
    s.state.journal = { isOpen: true, tab: 'people' };
    s.at(day(1, 1));
    s.state.journal = { isOpen: true, tab: 'map' };
    s.at(day(1, 2));
    s.state.journal = { isOpen: false, tab: 'map' };
    s.at(day(1, 3));
    s.state.journal = { isOpen: true, tab: 'map' };
    s.state.touch = true;
    s.at(day(1, 4));
    s.at(day(1, 5));
    s.listeners.get('fullscreenchange')!();
    s.gfx('low');
    s.gfx('low');
    s.gfx('ultra');
    expect(s.log.dev.log.map((e) => [e.kind, e.n])).toEqual([
      ['journal', 1], ['map', 1], ['touch', 1], ['journal', 1], ['map', 1], ['fullscreen', 1], ['gfx_down', 1], ['gfx_up', 1],
    ]);
    s.log.dispose();
    expect(s.subs).toHaveLength(0);
    expect(s.listeners.size).toBe(0);
  });

  test('a host with no journal, touch, graphics or page still logs', () => {
    const s = stand(undefined, day(1, 0), { journal: undefined, touch: undefined, graphics: null, doc: null });
    s.at(day(1, 1));
    s.log.logEvent('room', 'chair');
    expect(kinds(s.log.dev)).toEqual(['room']);
  });

  test('a Continue with a log says it came back; a New Game and an empty log do not', () => {
    const dev = newDev();
    dev.log.push({ p: 0, day: 2, tp: 5, kind: 'room', subject: 'chair', n: 1 });
    const c = stand(dev, { day: 3, phase: 'day', t: 0 }, { continued: true });
    c.at(day(3, 0), true);
    expect(c.log.dev.log.at(-1)).toMatchObject({ kind: 'quit', day: 3 });
    const fresh = stand(undefined, day(1, 0), { continued: true });
    fresh.at(day(1, 0), true);
    expect(fresh.log.dev.log).toEqual([]);
  });
});

describe('what it is told', () => {
  test('a catch, a Husk hurt, a house door broken, the truck\'s bump, a pause', () => {
    const s = stand();
    s.log.caught(3);
    s.log.caught(null);
    s.log.hurt(9, 'hit'); // NPC_10: yours
    s.log.hurt(5, 'burn');
    s.log.broken({ kind: 'house', id: 'door.hut3', owners: ['rook'] } as unknown as Breakable, 'axe' as never);
    s.log.broken({ kind: 'fence', id: 'pen.west', owners: ['bram'] } as unknown as Breakable, 'axe' as never);
    s.log.bump();
    s.log.bump();
    s.log.meta('pause');
    expect(s.log.dev.log.map((e) => [e.kind, e.subject, e.place, e.n])).toEqual([
      ['caught', expect.any(String), undefined, 1], ['caught', 'other', undefined, 1], ['hithusk', 'you', 'hit', 1], ['hithusk', expect.any(String), 'burn', 1],
      ['breakdoor', 'rook', 'door.hut3', 1], ['truck', undefined, undefined, 2], ['pause', undefined, undefined, 1],
    ]);
  });

  test('shut in a vault, a catch by nothing is the vault\'s (beta stage 08: §7.3)', () => {
    const s = stand();
    s.into(maze[3]);
    s.log.caught(null);
    expect(s.log.dev.log.filter((e) => e.kind === 'caught').map((e) => e.subject)).toEqual(['vault']);
  });

  test('a later stage\'s label is cut to a log label, never thrown', () => {
    const s = stand();
    s.log.logEvent('room', 'a long name with a newline\nand far more than forty characters in it');
    expect(s.log.dev.log[0].subject).toBe('a long name with a newline?and far more ');
  });

  test('the View switch, from the page', () => {
    const s = stand();
    const w = new ViewWatch('third');
    w.saw('third', s.log);
    w.saw('first', s.log);
    w.saw('first', null);
    w.saw('third', s.log);
    expect(kinds(s.log.dev)).toEqual(['view_first', 'view_third']);
  });
});

describe('the night: sleep, staying awake, and the builds', () => {
  test('the builds come at their hours, each once, in order, and a later stage hears each', () => {
    const s = stand();
    const heard: string[] = [];
    s.log.onBuild = (note) => heard.push(`${note.day}.${note.build}`);
    s.at(night(1, 0));
    s.at(night(1, CONFIG.WAVE_TIMES[1]));
    s.at(night(1, CONFIG.WAVE_TIMES[1] + 1));
    s.at(night(1, CONFIG.WAVE_TIMES[2]));
    expect(heard).toEqual(['1.1', '1.2', '1.3']);
    expect(s.log.dev.notes.map((n) => n.lines.map((l) => l.id))).toEqual([['patch.pink', 'patch.known'], ['patch.empty'], ['patch.empty']]);
  });

  test('a sleep in the base before 21:00 is logged at its dawn with the seconds skipped; the night\'s builds caught up after it', () => {
    const s = stand();
    s.at(day(2, 0), true);
    s.log.use({ kind: 'bedroll' }, s.frame());
    s.log.onDawn(2); // the wake: the clock jumped to the dawn under the fade
    expect(s.log.dev.log.at(-1)).toMatchObject({ kind: 'sleep', place: 'base', day: 2, tp: 0, n: 810 });
    expect(s.log.dev.notes.map((n) => [n.day, n.build])).toEqual([[1, 1], [1, 2], [1, 3], [2, 1], [2, 2], [2, 3]]);
    expect(s.log.dev.notes.at(-3)!.lines.map((l) => l.text)).toContain('ADDED    TODO: Get up.');
  });

  test('a bedroll whose sleep never came is not a sleep', () => {
    const s = stand();
    s.at(day(1, 100));
    s.log.use({ kind: 'bedroll' }, s.frame());
    s.at(day(1, 200));
    s.log.onDawn(1);
    expect(kinds(s.log.dev)).toEqual([]);
  });

  test('a night seen from 21:00 to its dawn with no sleep is a night awake', () => {
    const s = stand();
    s.clock({ type: 'phase', phase: 'night', day: 1 });
    s.log.onDawn(1);
    s.log.onDawn(2); // a night not seen begin
    expect(s.log.dev.log.map((e) => [e.kind, e.day])).toEqual([['awake', 1]]);
  });

  test('a resume drops the notes after it and runs no build before it again', () => {
    const dev = newDev();
    dev.notes.push({ day: 1, build: 1, lines: [] }, { day: 1, build: 2, lines: [] });
    dev.tonight = { day: 1, ids: ['vault'] };
    const s = stand(dev, night(1, (buildTime(1, 1) + buildTime(1, 2)) / 2 - absOf(1, 660)));
    expect(s.log.dev.notes.map((n) => n.build)).toEqual([1]);
    expect(s.log.dev.tonight).toEqual({ day: 1, ids: ['vault'] });
    s.at(night(1, CONFIG.WAVE_TIMES[1]));
    expect(s.log.dev.notes.map((n) => n.build)).toEqual([1, 2]);
    expect(dev.notes).toHaveLength(2); // the save's own memory is never changed
  });

  test('a jump of many days runs the last nights\' builds only', () => {
    const s = stand();
    s.at(day(30, 0), true);
    expect(s.log.dev.notes.map((n) => n.day)).toEqual([27, 27, 27, 28, 28, 28, 29, 29, 29]);
  });
});

describe('the memory it saves', () => {
  test('a copy with every contact so far, which the run goes on without touching', () => {
    const s = stand();
    applyTrust(s.people, 'kit', 'talk', 1);
    const saved = s.log.save();
    expect(saved.log.map((e) => e.subject)).toEqual(['kit']);
    s.log.logEvent('room', 'lamp');
    expect(saved.log).toHaveLength(1);
  });

  test('Humanity and its stage, read from the log', () => {
    const dev = newDev(14);
    const s = stand(dev);
    expect(s.log.stage()).toBe('s');
    s.log.logEvent('room', 'chair');
    expect(s.log.humanity()).toMatchObject({ n: 15, knows: true, knowsDay: 1 });
    expect(s.log.knows()).toBe(true);
  });

  test('today, the counts and the days with no TODO', () => {
    const s = stand(undefined, day(3, 0));
    s.log.logEvent('room', 'chair');
    s.log.logEvent('room', 'lamp');
    expect(s.log.today().map((e) => e.subject)).toEqual(['chair', 'lamp']);
    expect(s.log.countsOn()).toEqual({ room: 2 });
    expect(s.log.zeroTodoDays()).toEqual([1, 2]);
    expect(ctOf(s.tp)).toBe(0);
    expect(CYCLE).toBe(825);
  });
});

describe('S16 end to end (beta stage 10): each meta trigger, as the game feeds it, reaches a dusk once a run', () => {
  test('quit, pause, the preset down and up, first and third person, the journal, the map, touch and fullscreen', () => {
    const dev = newDev();
    dev.log.push({ p: 0, day: 1, tp: 5, kind: 'room', subject: 'chair', n: 1 });
    const s = stand(dev, day(2, 0), { continued: true });
    const view = new ViewWatch('third');
    const ctx = (): VoiceCtx => ({ dev: s.log.dev, seed: 9, stage: 'b', nameOf: defaultNameOf, heard: heardOf(s.log.dev) });
    /** Day `d`'s dusk: the S16 lines it says, each then logged as said (game/devVoice logSaid). */
    const dusk = (d: number): string[] => {
      const metas = duskLines(ctx(), d, 'Zone').map((l) => l.id).filter((id) => id.startsWith('meta.'));
      for (const id of metas) s.log.logEvent('said', id);
      return metas;
    };
    const feed: [string, (d: number) => void][] = [
      ['meta.quit', (d) => s.at(day(d, 1), true)], // a Continue's first step
      ['meta.pause', () => { for (let i = 0; i < 5; i++) s.log.meta('pause'); }], // Game: a focus pause
      ['meta.gfx_down', () => s.gfx('low')],
      ['meta.gfx_up', () => s.gfx('ultra')],
      ['meta.view_first', () => view.saw('first', s.log)], // main.ts: the settings panel saved
      ['meta.view_third', () => view.saw('third', s.log)],
      ['meta.journal', (d) => {
        for (let i = 0; i < 20; i++) {
          s.state.journal = { isOpen: true, tab: 'people' };
          s.at(day(d, 2 + i));
          s.state.journal = { isOpen: false, tab: 'people' };
          s.at(day(d, 2 + i + 0.5));
        }
      }],
      ['meta.map', (d) => {
        for (let i = 0; i < 30; i++) {
          s.state.journal = { isOpen: true, tab: 'map' };
          s.at(day(d, 2 + i));
          s.state.journal = { isOpen: false, tab: 'map' };
          s.at(day(d, 2 + i + 0.5));
        }
      }],
      ['meta.touch', (d) => {
        s.state.touch = true;
        s.at(day(d, 2));
      }],
      ['meta.fullscreen', () => { for (let i = 0; i < 3; i++) s.listeners.get('fullscreenchange')!(); }],
    ];
    expect(feed.map(([id]) => id).sort()).toEqual(Object.keys(META_TRIGGERS).sort());
    let d = 2;
    for (const [id, go] of feed) {
      if (d > 2) s.at(day(d, 1), true);
      go(d);
      expect(dusk(d), `day ${d}: ${id}`).toEqual([id]);
      d++;
    }
    // All of it again on one day: nothing more is said this run.
    s.at(day(d, 1), true);
    for (const [, go] of feed.slice(1)) go(d);
    expect(dusk(d)).toEqual([]);
    expect(s.log.dev.log.filter((e) => e.kind === 'said').map((e) => e.subject).sort()).toEqual(Object.keys(META_TRIGGERS).sort());
  });
});

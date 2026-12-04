import { describe, expect, test, vi } from 'vitest';
import { BASE_PROPS, footprint } from '../../src/core/baseLayout';
import type { TimePoint } from '../../src/core/clock';
import { newRun } from '../../src/core/rules';
import type { WallBox } from '../../src/core/wallBoxes';
import { LiftSystem, type ConsolePad, type LiftParts, type TerminalPad } from '../../src/game/liftSystem';
import type { StoryInput } from '../../src/story/beat';
import { newDev } from '../../src/story/devlog';
import { pageSeven } from '../../src/story/script/s14';
import { newStory } from '../../src/story/state';
import type { TerminalOpen, Typed } from '../../src/ui/scriptTerminal';

// The lift's game side (beta stage 07): the car's door in the collision, the builds' patches on the lift's save, the
// terminal and the console opened for the story, and what the beats leave for the plate card, page 7 and the call ring.

const CAR = footprint(BASE_PROPS.find((p) => p.kind === 'cage')!);
const box = (b: { minX: number; maxX: number; minZ: number; maxZ: number }): WallBox => ({ ...b, line: 'x', moving: false }) as WallBox;
const OTHER = box({ minX: 10, maxX: 11, minZ: 10, maxZ: 11 });

function rig(tp: TimePoint = { day: 3, phase: 'day', t: 100 }) {
  const story = newStory(), run = newRun(), dev = newDev();
  const log: LiftParts['log'] = { onBuild: vi.fn() };
  const ring: LiftParts['ring'] = { bedside: null, onBedCall: null };
  const terminalOpened: { view: TerminalOpen; done: (t: Typed | null) => void }[] = [];
  const consoleOpened: { view: string; take: boolean; done: (t: boolean) => void }[] = [];
  const term: TerminalPad = { isOpen: false, open: (view, done) => void terminalOpened.push({ view, done }), dispose: vi.fn() };
  const cons: ConsolePad = { isOpen: false, open: (view, take, done) => void consoleOpened.push({ view, take, done }), dispose: vi.fn() };
  const plate = { show: vi.fn() }, journal = { setPageSeven: vi.fn() };
  const calls: string[] = [];
  const first = log.onBuild!;
  const parts: LiftParts = {
    story, run, timePoint: () => tp, dev: () => dev, log, ring, terminal: () => term, console: () => cons,
    release: () => void calls.push('release'), relock: () => void calls.push('relock'), plate, pageSeven: journal,
  };
  const sys = new LiftSystem(parts);
  return { sys, parts, story, run, dev, log, ring, first, terminalOpened, consoleOpened, plate, journal, calls };
}

const partsOf = (r: ReturnType<typeof rig>): LiftParts => ({ ...r.parts, log: { onBuild: null }, ring: null });

describe('the car\'s door (§8.1): walked into only while open and up', () => {
  test('chained: the car is solid; cut, and up, it is not; away, solid again', () => {
    const r = rig();
    const live = () => [box(CAR), OTHER];
    expect(r.sys.boxes(live)(0, 0)).toHaveLength(2);
    r.story.lift.chain = 'none';
    expect(r.sys.boxes(live)(0, 0)).toEqual([OTHER]);
    r.sys.run.motion.at = 'down';
    expect(r.sys.boxes(live)(0, 0)).toHaveLength(2);
  });
});

describe('the builds (P13, P16)', () => {
  test('chained after whoever hooked first: a cut chain comes back thick, the glass whole; dispose gives the hook back', () => {
    const r = rig();
    r.story.lift.chain = 'none';
    r.story.lift.glassBroken = true;
    r.log.onBuild!({ day: 2, build: 1, lines: [] }, ['chain', 'glass']);
    expect(r.first).toHaveBeenCalledOnce();
    expect(r.story.lift).toMatchObject({ chain: 'thick', glassBroken: false });
    r.sys.dispose();
    expect(r.log.onBuild).toBe(r.first);
  });
});

describe('the panels (§10.3, §10.4)', () => {
  test('the terminal locked without the six pages; with them it answers, and a printed page 7 comes back as `typed`', () => {
    const r = rig();
    const heard: StoryInput[] = [];
    r.sys.open('terminal', (i) => void heard.push(i));
    expect(r.terminalOpened[0].view).toEqual({ locked: 0 });
    r.terminalOpened[0].done(null);
    expect(heard).toEqual([]);
    for (let i = 0; i < 6; i++) r.run.pages[i] = true;
    r.sys.open('terminal', (i) => void heard.push(i));
    const view = r.terminalOpened[1].view;
    expect('reply' in view && view.reply('Rook', '').id).toBe('term.taken');
    expect('reply' in view && view.reply('Ivo', '').id).toBe('term.cut');
    r.terminalOpened[1].done({ name: 'Ada', line: 'Grew up here.' });
    expect(heard).toEqual([{ kind: 'typed', name: 'Ada', line: 'Grew up here.' }]);
    expect(r.calls).toEqual(['release', 'relock', 'release', 'relock']);
  });

  test('the console: locked by day; at 03:00 on day 5 with low Humanity it offers Take over, heard as `takeOver`', () => {
    const r = rig();
    const heard: StoryInput[] = [];
    r.sys.open('console', (i) => void heard.push(i));
    expect([r.consoleOpened[0].view, r.consoleOpened[0].take]).toEqual(['console.locked', false]);
    r.consoleOpened[0].done(false);
    const late = rig({ day: 5, phase: 'night', t: 120 });
    late.sys.open('console', (i) => void heard.push(i));
    expect([late.consoleOpened[0].view, late.consoleOpened[0].take]).toEqual(['console.open', true]);
    late.consoleOpened[0].done(true);
    expect(heard).toEqual([{ kind: 'takeOver' }]);
  });
});

describe('what the beats leave', () => {
  test('the plate read, page 7 once written, the bedside and its calls, and the axe', () => {
    const r = rig();
    r.sys.run.plate = { name: 'NPC_04', removed: 'Removed: before v0.3', line: null };
    r.sys.step();
    expect(r.plate.show).toHaveBeenLastCalledWith(r.sys.run.plate);
    expect(r.journal.setPageSeven).toHaveBeenLastCalledWith(null);
    Object.assign(r.story, { name: 'Ada' });
    Object.assign(r.story.lift, { door: true, background: 'Grew up here.' });
    r.sys.step();
    expect(r.journal.setPageSeven).toHaveBeenLastCalledWith(pageSeven('Ada', 'Grew up here.'));
    r.sys.run.bedside = { husk: 3, owner: 'juno' };
    expect(r.ring!.bedside!()).toEqual({ husk: 3, owner: 'juno' });
    r.ring!.onBedCall!(3, 'juno', true);
    expect(r.sys.run.calls).toEqual([{ husk: 3, owner: 'juno', right: true }]);
    expect(r.sys.axe()).toBeNull();
    // Page 2, held and read in the journal's Pages tab: Remy's name, once.
    const learn = vi.fn();
    let reading = false;
    const p2 = new LiftSystem({ ...partsOf(r), readingPages: () => reading, learn });
    p2.step();
    r.run.pages[1] = true;
    p2.step();
    expect(learn).not.toHaveBeenCalled();
    reading = true;
    p2.step();
    p2.step();
    expect(learn.mock.calls).toEqual([['remy.page2']]);
    r.story.lift.axes = ['bram', 'cass'];
    expect(r.sys.axe()).toBe('cass');
  });
});

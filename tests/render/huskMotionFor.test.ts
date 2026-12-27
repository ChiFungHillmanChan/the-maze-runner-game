import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import type { HuskMode } from '../../src/core/husk';
import { huskPose, newPose, P, STATES, type MotionState } from '../../src/render/husk/pure/motion';
import { FIRST_STARE, STARE_MAX } from '../../src/game/nightFlow';
import { DROP_GAME, HuskMotion, SPOT_GAME, stateLength } from '../../src/render/husk/pure/motionDriver';
import {
  FLUSH_RATE, REAR_MAX, RISE_RATE, SINK_BURIED, STATE_FOR, motionFor, newMemo, newPlay, resetMemo, type MotionCue, type MotionMemo, type MotionPlay,
} from '../../src/render/husk/pure/motionFor';

const MODES: readonly HuskMode[] = ['patrol', 'investigate', 'chase', 'search', 'sniff', 'flush', 'stunned', 'flee'];
const FPS = 60, DT = 1 / FPS;

/** A frame's cue: patrol, no hold, nothing else going on, with `over` laid on. */
const cue = (over: Partial<MotionCue> = {}): MotionCue => ({
  mode: 'patrol', hold: 0, rising: false, sinking: false, caught: false, burning: false, jumped: false, ...over,
});
/** A memo of a last frame in `mode`, with `over` laid on. */
const memo = (mode: HuskMode = 'patrol', over: Partial<MotionMemo> = {}): MotionMemo => ({ ...newMemo(mode), ...over });
/** motionFor's answer as a value: what it plays, or null. */
const ask = (c: MotionCue, m: MotionMemo, current: MotionState): MotionPlay | null => {
  const out = newPlay();
  return motionFor(c, m, current, out) ? { ...out } : null;
};

/** One frame of a run: the time at its start, the cue, and the state the figure is in after it, how far in. */
interface Step { t: number; play: MotionPlay | null; state: MotionState; at: number }

/**
 * A figure driven as HuskMesh drives it, at 60 fps for `seconds`: each frame motionFor on `script(t)` (t the frame's
 * start), the play it says, then the driver's update. `moving` m/s of travel, for the stride.
 */
function run(script: (t: number) => Partial<MotionCue>, seconds: number, opts: { from?: MotionState; mode?: HuskMode; moving?: number } = {}): Step[] {
  const motion = new HuskMotion(1.3, 'game'), m = newMemo(opts.mode ?? 'patrol'), out = newPlay(), steps: Step[] = [];
  if (opts.from) motion.play(opts.from, true);
  for (let i = 0; i < Math.round(seconds * FPS); i++) {
    const t = i * DT, c = cue(script(t));
    const played = motionFor(c, m, motion.state, out);
    if (played) motion.play(out.state, out.hard, out.rate);
    motion.update(DT, (opts.moving ?? 0) * DT, 0);
    steps.push({ t, play: played ? { ...out } : null, state: motion.state, at: motion.t });
  }
  return steps;
}
const plays = (steps: readonly Step[]) => steps.filter((s) => s.play !== null).map((s) => ({ t: s.t, ...s.play! }));
/** The state the figure is in at the end of the frame closest to `t`. */
const stateAt = (steps: readonly Step[], t: number): MotionState => steps[Math.min(steps.length - 1, Math.round(t * FPS))].state;

test('STATE_FOR: each mode its own state; the flush is its run to the spot on all fours, the stunned stand there its tear', () => {
  expect(STATE_FOR).toEqual({
    patrol: 'patrol', investigate: 'investigate', chase: 'chase', search: 'search', sniff: 'sniff',
    flush: 'chase', stunned: 'flush', flee: 'flee',
    called: 'investigate', raid: 'investigate', // beta stage 06: following you, and the raid's walk to the fence
    struck: 'stunned', reach: 'caught', // beta 15e: the axe's stagger, and NPC_05's arms out
  });
  // The tear chains on to the stagger by itself; the run is a loop.
  expect(STATES.flush.next).toBe('stunned');
  expect(STATES.chase.dur).toBe(0);
});

test('every mode, as it begins from every other, plays its state, softly, at rate 1 but the tear (fit to the stun), unless the figure is in it already', () => {
  for (const from of MODES) {
    for (const to of MODES) {
      if (to === from) continue;
      const got = ask(cue({ mode: to }), memo(from), STATE_FOR[from]);
      if (STATE_FOR[to] === STATE_FOR[from]) expect(got, `${from} -> ${to}`).toBeNull();
      else expect(got, `${from} -> ${to}`).toEqual({ state: STATE_FOR[to], hard: false, rate: STATE_FOR[to] === 'flush' ? FLUSH_RATE : 1 });
    }
  }
});

test('a mode that stays plays nothing more: its one-shot chains on by itself (tear, stagger, then it stands), never again', () => {
  // dev/shots holdHusk's endless stun: the tear plays once as it begins.
  const steps = run(() => ({ mode: 'stunned' }), 6, { mode: 'chase', from: 'chase' });
  expect(plays(steps)).toEqual([{ t: 0, state: 'flush', hard: false, rate: FLUSH_RATE }]);
  const seen = steps.map((s) => s.state).filter((s, i, all) => i === 0 || all[i - 1] !== s);
  expect(seen).toEqual(['flush', 'stunned', 'patrol']);
  // The tear fits the sim's stun (CONFIG.HUSK.flushStun): torn open as the Husk would chase again.
  const tear = STATES.flush.dur / FLUSH_RATE;
  expect(tear).toBeCloseTo(CONFIG.HUSK.flushStun, 9);
  expect(stateAt(steps, tear - 0.05)).toBe('flush');
  expect(stateAt(steps, tear + 0.05)).toBe('stunned');
  expect(stateAt(steps, tear + STATES.stunned.dur + 0.05)).toBe('patrol');
});

test('the drift back: a loop a chain left that is not the mode\'s goes to the mode\'s loop; a one-shot mode never replays', () => {
  expect(ask(cue({ mode: 'chase' }), memo('chase'), 'patrol')).toEqual({ state: 'chase', hard: false, rate: 1 });
  expect(ask(cue({ mode: 'stunned' }), memo('stunned'), 'patrol')).toBeNull();
  // A one-shot still running is left alone while the mode stays, whatever the mode's own state.
  for (const s of ['spot', 'drop', 'flush', 'stunned', 'caught'] as const) expect(ask(cue({ mode: 'search' }), memo('search'), s), s).toBeNull();
});

describe('the spot hold', () => {
  /** Patrol for `lead` s, then the sim spots the player: chase with its 1.2 s hold running down, then the chase proper. */
  const hold = (lead: number, cut?: { at: number; to: Partial<MotionCue> }) => (t: number): Partial<MotionCue> => {
    if (t < lead - 1e-9) return { mode: 'patrol' };
    if (cut && t >= lead + cut.at - 1e-9) return cut.to;
    return { mode: 'chase', hold: Math.max(0, CONFIG.HUSK.spotHold - (t - lead)) };
  };

  test('spot as the hold starts, then nothing: spot 0.85 s, drop 0.35 s, the chase from 1.2 s, the sim\'s hold', () => {
    expect(SPOT_GAME + DROP_GAME).toBeCloseTo(CONFIG.HUSK.spotHold, 12);
    const lead = 0.5, steps = run(hold(lead), 3, { moving: 2 });
    expect(plays(steps)).toEqual([{ t: expect.closeTo(lead, 9), state: 'spot', hard: false, rate: 1 }]);
    for (let s = 0.02; s < SPOT_GAME - 0.02; s += 0.05) expect(stateAt(steps, lead + s), `${s}`).toBe('spot');
    for (let s = SPOT_GAME + 0.02; s < CONFIG.HUSK.spotHold - 0.02; s += 0.05) expect(stateAt(steps, lead + s), `${s}`).toBe('drop');
    for (let s = CONFIG.HUSK.spotHold + 0.02; s < 2.4; s += 0.05) expect(stateAt(steps, lead + s), `${s}`).toBe('chase');
  });

  test('the first sight on the chase night: it stands and looks at you, rears over the last REAR_MAX s and drops as the hold ends', () => {
    const lead = 0.5;
    for (const long of [FIRST_STARE, STARE_MAX]) {
      const steps = run((t) => (t < lead - 1e-9 ? { mode: 'patrol' } : { mode: 'chase', hold: Math.max(0, long - (t - lead)) }), long + 2);
      expect(plays(steps).map((p) => p.state)).toEqual(['investigate', 'spot']);
      for (let s = 0.05; s < long - REAR_MAX - 0.05; s += 0.1) expect(stateAt(steps, lead + s), `${s}`).toBe('investigate');
      for (let s = long - REAR_MAX + 0.05; s < long - DROP_GAME - 0.05; s += 0.1) expect(stateAt(steps, lead + s), `${s}`).toBe('spot');
      for (let s = long - DROP_GAME + 0.05; s < long - 0.05; s += 0.05) expect(stateAt(steps, lead + s), `${s}`).toBe('drop');
      expect(stateAt(steps, lead + long + 0.1)).toBe('chase');
    }
  });

  test('a longer hold rears slower and drops as it ends', () => {
    const lead = 0.5, long = REAR_MAX;
    const steps = run((t) => (t < lead - 1e-9 ? { mode: 'patrol' } : { mode: 'chase', hold: Math.max(0, long - (t - lead)) }), 6);
    expect(plays(steps)).toEqual([{ t: expect.closeTo(lead, 9), state: 'spot', hard: false, rate: expect.any(Number) }]);
    for (let s = 0.05; s < long - DROP_GAME - 0.05; s += 0.1) expect(stateAt(steps, lead + s), `${s}`).toBe('spot');
    for (let s = long - DROP_GAME + 0.05; s < long - 0.05; s += 0.05) expect(stateAt(steps, lead + s), `${s}`).toBe('drop');
    expect(stateAt(steps, lead + long + 0.1)).toBe('chase');
  });

  test('a hold cut short by a flush goes straight to what the sim says: the flush\'s run, on all fours', () => {
    const lead = 0.5, steps = run(hold(lead, { at: 0.4, to: { mode: 'flush' } }), 2);
    expect(plays(steps)).toEqual([
      { t: expect.closeTo(lead, 9), state: 'spot', hard: false, rate: 1 },
      { t: expect.closeTo(lead + 0.4, 9), state: 'chase', hard: false, rate: 1 },
    ]);
    expect(stateAt(steps, lead + 0.45)).toBe('chase');
  });

  test('a hold cut short by the catch plays the catch, and then nothing', () => {
    const lead = 0.5, steps = run(hold(lead, { at: 0.3, to: { mode: 'chase', hold: 0.9, caught: true } }), 3);
    expect(plays(steps).map((p) => p.state)).toEqual(['spot', 'caught']);
    expect(stateAt(steps, lead + 0.35)).toBe('caught');
  });

  test('a chase with no hold (after a stun, or a pursuit that never stopped) is the chase at once', () => {
    expect(ask(cue({ mode: 'chase' }), memo('stunned'), 'stunned')).toEqual({ state: 'chase', hard: false, rate: 1 });
    expect(ask(cue({ mode: 'chase' }), memo('flush'), 'chase')).toBeNull();
  });
});

test('chase to search: search plays once and its first 1.5 s, the stand off all fours, run on', () => {
  const steps = run((t) => ({ mode: t < 0.5 ? 'chase' : 'search' }), 3, { mode: 'chase', from: 'chase', moving: 1 });
  expect(plays(steps)).toEqual([{ t: expect.closeTo(0.5, 9), state: 'search', hard: false, rate: 1 }]);
  expect(stateAt(steps, 2.5)).toBe('search');
});

test('the rise: hard, at RISE_RATE, so it stands as the sim\'s emerge ends; nothing else played while it rises', () => {
  expect(RISE_RATE).toBeCloseTo(STATES.rise.dur / CONFIG.HUSK.emerge, 12);
  expect(stateLength('rise', 'game', RISE_RATE)).toBeCloseTo(CONFIG.HUSK.emerge, 12);
  // The figure's rise, as HuskMesh has it: under 1 until emerge s are up (the sim stands it up then, and hunts).
  const steps = run((t) => ({ rising: t < CONFIG.HUSK.emerge - 1e-9 }), 3, { mode: 'chase', from: 'chase' });
  expect(plays(steps)).toEqual([{ t: 0, state: 'rise', hard: true, rate: RISE_RATE }]);
  expect(stateAt(steps, CONFIG.HUSK.emerge - 0.05)).toBe('rise');
  expect(stateAt(steps, CONFIG.HUSK.emerge + 0.05)).toBe('patrol');
});

test('the dawn sink: played once and never cut, whatever the mode does; buried by SINK_BURIED', () => {
  const steps = run((t) => ({ mode: t < 1 ? 'chase' : 'search', sinking: true }), SINK_BURIED + 0.1, { mode: 'chase', from: 'chase' });
  expect(plays(steps)).toEqual([{ t: 0, state: 'sink', hard: false, rate: 1 }]);
  expect(steps.every((s) => s.state === 'sink')).toBe(true);
  const o = newPose();
  expect(huskPose('sink', SINK_BURIED, 0, 0, 1.3, o).sink).toBe(1);
  expect(huskPose('sink', SINK_BURIED - 0.1, 0, 0, 1.3, o).sink).toBeLessThan(1);
  expect(SINK_BURIED).toBeLessThan(STATES.sink.dur); // freed buried, before its chain on to a rise
});

test('the catch: caught once as it comes, then nothing, whatever the mode; it outranks a sink and a rise', () => {
  const steps = run((t) => ({ mode: t < 1 ? 'chase' : 'patrol', caught: t >= 0.2 - 1e-9 }), 3, { mode: 'chase', from: 'chase' });
  expect(plays(steps)).toEqual([{ t: expect.closeTo(0.2, 9), state: 'caught', hard: false, rate: 1 }]);
  expect(ask(cue({ caught: true, sinking: true, rising: true }), memo(), 'patrol')?.state).toBe('caught');
});

test('the burn: burn once while the story holds it, ahead of all else; let go of and still about, its mode\'s state, hard', () => {
  const steps = run((t) => ({ mode: 'chase', burning: true, caught: t > 1 }), 3.4, { mode: 'chase', from: 'chase' });
  expect(plays(steps)).toEqual([{ t: 0, state: 'burn', hard: false, rate: 1 }]);
  expect(steps.every((s) => s.state === 'burn')).toBe(true);
  expect(ask(cue({ mode: 'chase' }), memo('chase', { burning: true }), 'burn')).toEqual({ state: 'chase', hard: true, rate: 1 });
});

test('a jump cuts hard: whatever it plays, or a loop to itself; a running one-shot runs on', () => {
  expect(ask(cue({ mode: 'chase', jumped: true }), memo('patrol'), 'patrol')).toEqual({ state: 'chase', hard: true, rate: 1 });
  expect(ask(cue({ mode: 'patrol', jumped: true }), memo('patrol'), 'patrol')).toEqual({ state: 'patrol', hard: true, rate: 1 });
  expect(ask(cue({ mode: 'chase', hold: 0.6, jumped: true }), memo('chase', { holding: true }), 'spot')).toBeNull();
  expect(ask(cue({ sinking: true, jumped: true }), memo('patrol', { sinking: true }), 'sink')).toBeNull();
});

test('the memo becomes the frame\'s cue; resetMemo makes it new, in place', () => {
  const m = memo('patrol');
  ask(cue({ mode: 'chase', hold: 1, burning: true, caught: true, rising: true, sinking: true }), m, 'patrol');
  expect(m).toEqual({ mode: 'chase', holding: true, staring: false, rising: true, sinking: true, caught: true, burning: true });
  expect(resetMemo(m, 'search')).toBe(m);
  expect(m).toEqual(newMemo('search'));
});

test('motionFor.ts allocates nothing per call: no new, closure, array or object literal, spread, string or hypot between its markers', () => {
  const src = readFileSync('src/render/husk/pure/motionFor.ts', 'utf8');
  const from = src.indexOf('// ---- per call'), to = src.indexOf('// ---- end of per call');
  expect(from).toBeGreaterThan(0);
  expect(to).toBeGreaterThan(from);
  const code = src.slice(from, to).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  for (const name of ['function motionFor(', 'function resetMemo(', 'function oneShot(']) expect(code, name).toContain(name);
  expect(code).not.toMatch(/\bnew\s|=>|\bfunction\s*\(|\bArray\s*[.(]|\.(?:slice|map|filter|concat|from|assign|push|splice|reduce|forEach|bind)\(|\.\.\.|\bObject\.|`|Math\.hypot\(/);
  expect(code).not.toMatch(/\breturn\s*[[{]/);
  expect(code).not.toMatch(/[=(,:?]\s*\[/);
  expect(code).not.toMatch(/[=(,:?]\s*\{/);
  expect(code).not.toMatch(/\b(?:of|in)\s*[[{]/);
});

test('a played state packs into the figure\'s one array: P.sink reads the sink', () => {
  const motion = new HuskMotion(0.4, 'game'), packed = motion.packed;
  motion.play('sink', true);
  for (let i = 0; i < Math.ceil(SINK_BURIED * FPS); i++) motion.update(DT, 0, 0);
  expect(motion.packed).toBe(packed);
  expect(packed[P.sink]).toBe(1);
});

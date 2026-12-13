import { readFileSync } from 'node:fs';
import { afterEach, expect, test, vi } from 'vitest';
import { CONFIG } from '../../src/config';
import { AudioEngine, ROAR_LEVEL, TOOLS, heartbeatBpm, roarPick } from '../../src/audio/audio';
import { MUSIC } from '../../src/audio/musicCue';
import { FakeAudioContext, FakeParam, built, forbidValueWrites, lastCtx, made, nodes, resetFake, unlockNow, type FakeNode } from './fakeAudio';

test('heartbeat curve', () => { expect(heartbeatBpm(25)).toBe(60); expect(heartbeatBpm(3)).toBe(140); expect(heartbeatBpm(11.5)).toBeCloseTo(100); });

test('the heartbeat is 60 bpm from 20 m out, 140 from 3 m in, and quickens steadily in between', () => {
  expect(heartbeatBpm(20)).toBe(60);
  expect(heartbeatBpm(Infinity)).toBe(60);
  expect(heartbeatBpm(0)).toBe(140);
  for (let d = 3; d < 20; d += 0.5) expect(heartbeatBpm(d)).toBeGreaterThan(heartbeatBpm(d + 0.5));
});

afterEach(() => {
  vi.useRealTimers(); // a build a test left pending never lands
  vi.unstubAllGlobals();
  resetFake();
});

/** Every sound the engine makes, once each. */
function playEverything(a: AudioEngine): void {
  a.setMaster(0.5);
  a.footstep(false);
  a.footstep(true);
  a.step('grass', null, false);
  a.step('stone', { x: 1, z: 2 }, true, 0.5, 1.2);
  a.grindStart(1, { x: 3, z: 4 });
  a.grindStop(1);
  a.horn();
  a.heartbeat(90);
  a.heartbeat(0);
  a.huskClick({ x: -5, z: 2 });
  a.sniff({ x: 1, z: 1 });
  a.wind(0.7);
  a.pickup();
  a.keyClick('key');
  a.keyClick('space', 0.01);
  a.keyClick('back');
  a.devKnock();
  a.buzz();
  a.doorOpen();
  a.setListener(2, 3, 1);
  a.breathStart(4, { x: 1, z: 2 });
  a.breathStop(4);
  a.scream({ x: 20, z: -8 }, { delay: 0.4, pitch: 1.1, length: 1.5 });
  a.murmur({ x: 2, z: -1 }, 0x9e3779b9);
  a.glow(1);
  a.glow(0);
  playBase(a);
}

/** The base's sounds (Task 12), once each: the bell, the cage's lift, every tool, and the cookhouse up and down. */
function playBase(a: AudioEngine): void {
  a.bell({ x: 59, z: -12 });
  a.cageLift({ x: 0, z: 0 }, 10);
  for (const kind of TOOLS) a.tool(kind, { x: 3, z: -4 });
  a.cookhouse(0.8);
  a.cookhouse(0.8);
  a.cookhouse(0);
}

test('the window answers with two taps a third of a second apart', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
  lastCtx.currentTime = 4;
  const from = made.length;
  a.devKnock();
  const starts = made.slice(from).flatMap((node) => node.calls.filter(([fn]) => fn === 'start').map(([, args]) => args[0]));
  expect([...new Set(starts)]).toEqual([4, 4.32]);
});

test('without an AudioContext, unlock and every sound do nothing and never throw', () => {
  expect(globalThis.AudioContext).toBeUndefined(); // Node has none
  const a = new AudioEngine();
  expect(() => {
    playEverything(a);
    a.unlock();
    playEverything(a);
  }).not.toThrow();
  expect(a.state).toBe('unavailable');
  expect(a.probe().grind).toEqual([]);
});

test('without an AudioContext, murmur does nothing and never throws', () => {
  expect(globalThis.AudioContext).toBeUndefined();
  const a = new AudioEngine();
  expect(() => {
    a.murmur({ x: 1, z: 2 }, 0);
    a.unlock();
    a.murmur({ x: 1, z: 2 }, 123456789);
    a.murmur({ x: 1, z: 2 }, -1);
  }).not.toThrow();
  expect(a.state).toBe('unavailable');
});

test('without an AudioContext the new sounds do nothing and never throw', () => {
  expect(globalThis.AudioContext).toBeUndefined();
  const a = new AudioEngine();
  expect(TOOLS).toEqual(['chop', 'till', 'hammer', 'saw', 'pour', 'stir']);
  expect(() => {
    playBase(a);
    a.unlock();
    playBase(a);
    a.cageLift({ x: 0, z: 0 }, -1);
    a.cookhouse(Number.NaN);
    a.silence();
  }).not.toThrow();
  expect(a.state).toBe('unavailable');
});

test('the base sounds: the bell and each tool sound where they are, the lift lasts its seconds, the cookhouse follows its level', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
  lastCtx.currentTime = 2;
  /** The nodes a call makes, its panners' places, and the latest time it schedules: a param's event or a source's end. */
  const heard = (play: () => void) => {
    const from = made.length;
    play();
    const mine = made.slice(from);
    const at = mine.filter((n) => n.panningModel === 'HRTF').map((n) => [(n.positionX as FakeParam).value, (n.positionZ as FakeParam).value]);
    let last = 0;
    for (const n of mine) {
      for (const k of Object.keys(n)) if (n[k] instanceof FakeParam) for (const [, , t] of (n[k] as FakeParam).events) last = Math.max(last, t);
      for (const [method, args] of n.calls) {
        const [when = 0, , length] = args as number[];
        if (method === 'stop') last = Math.max(last, when);
        if (method === 'start' && length !== undefined) last = Math.max(last, when + length);
      }
    }
    return { nodes: mine.length, at, last };
  };
  const bell = heard(() => a.bell({ x: 59, z: -12 }));
  expect(bell.at).toEqual([[59, -12]]);
  expect(bell.last).toBeGreaterThan(2 + 2); // a toll rings on
  for (const kind of [...TOOLS, 'take', 'chain', 'blocked', 'release', 'glass'] as const) {
    const tool = heard(() => a.tool(kind, { x: 3, z: -4 }));
    expect(tool.at, kind).toEqual([[3, -4]]);
    expect(tool.last, kind).toBeLessThan(2 + 1.5); // a stroke, a knock or a pour: brief
  }
  const lift = (s: number) => heard(() => a.cageLift({ x: 0, z: 0 }, s)).last;
  expect(lift(10)).toBeGreaterThan(lift(4) + 5);
  expect(lift(10)).toBeLessThan(2 + 10 + 2);
  // The murmur is one long-lived voice, read by probe(): a new level glides it there, silence() takes it to nothing.
  expect(a.probe().cookhouse).toBe(0);
  a.cookhouse(0.6);
  const loud = a.probe().cookhouse!;
  expect(loud).toBeGreaterThan(0);
  a.cookhouse(0.3);
  expect(a.probe().cookhouse).toBeCloseTo(loud / 2, 5);
  a.silence();
  expect(a.probe().cookhouse).toBe(0);
  // In a suspended context the one-shots wait, the clinks too; the murmur's level still follows.
  lastCtx.state = 'suspended';
  const quiet = made.length;
  a.bell({ x: 0, z: 0 });
  a.tool('chop', { x: 0, z: 0 });
  a.cageLift({ x: 0, z: 0 }, 5);
  for (let i = 0; i < 50; i++) a.cookhouse(1);
  expect(made.length).toBe(quiet);
  expect(a.probe().cookhouse).toBeGreaterThan(loud);
});

test('a murmur is placed at its speaker, is soft and brief, and each voice has its own pitch', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
  lastCtx.currentTime = 2;
  /** The murmur's panner, and its voice's lowest frequency scheduled. */
  const speak = (voice: number) => {
    const from = made.length;
    a.murmur({ x: 5, z: -3 }, voice);
    const mine = made.slice(from);
    const pans = mine.filter((n) => n.panningModel === 'HRTF');
    expect(pans).toHaveLength(1);
    const freqs = mine.filter((n) => n.type === 'sawtooth' || n.type === 'triangle').map((n) => (n.frequency as FakeParam).value);
    expect(freqs.length).toBeGreaterThan(0);
    // Every gain it schedules stays soft, and nothing it schedules runs past 2 s.
    for (const n of mine) {
      for (const k of Object.keys(n)) {
        const p = n[k];
        if (!(p instanceof FakeParam)) continue;
        for (const [, v, t] of p.events) {
          expect(t).toBeLessThanOrEqual(2 + 2);
          if (k === 'gain') expect(v).toBeLessThanOrEqual(0.3);
        }
      }
    }
    return { pan: pans[0], pitch: Math.min(...freqs) };
  };
  const one = speak(1), other = speak(0x7fffffff);
  expect([(one.pan.positionX as FakeParam).value, (one.pan.positionZ as FakeParam).value]).toEqual([5, -3]);
  expect(one.pitch).not.toBeCloseTo(other.pitch, 1);
  // In a suspended context it waits, as every one-shot does.
  lastCtx.state = 'suspended';
  const before = made.length;
  a.murmur({ x: 0, z: 0 }, 1);
  expect(made.length).toBe(before);
});

test('a murmur says a phrase for each line shown: more lines, more syllables, for longer', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
  lastCtx.currentTime = 2;
  /** Syllables said (each is one rise of the voice's gain) and when the last one is scheduled. */
  const say = (lines?: number) => {
    const from = made.length;
    if (lines === undefined) a.murmur({ x: 1, z: 1 }, 7);
    else a.murmur({ x: 1, z: 1 }, 7, lines);
    let syllables = 0, last = 0;
    for (const n of made.slice(from)) {
      const gain = n.gain;
      if (!(gain instanceof FakeParam)) continue;
      for (const [method, , t] of gain.events) {
        if (method === 'linearRampToValueAtTime') syllables++;
        last = Math.max(last, t);
      }
    }
    return { syllables, last };
  };
  for (let i = 0; i < 20; i++) { // the syllables per phrase are random: whatever they come to, three lines say more
    const one = say(1), three = say(3);
    expect(one.syllables).toBeGreaterThanOrEqual(3);
    expect(one.syllables).toBeLessThanOrEqual(5);
    expect(three.syllables).toBeGreaterThan(5);
    expect(three.last).toBeGreaterThan(one.last);
  }
  // Called as before, it says one line's worth; a node with no lines still murmurs once.
  expect(say().syllables).toBeLessThanOrEqual(5);
  expect(say(0).syllables).toBeGreaterThanOrEqual(3);
  // A long node is capped, so the murmur never drones on.
  expect(say(40).last).toBeLessThan(2 + 8);
});

test('the face follows the scheduled syllables and rests between phrases, on interruption and in silence', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  expect(a.murmurOpen).toBe(0);
  unlockNow(a);
  lastCtx.currentTime = 2;
  const from = made.length;
  a.murmur({ x: 1, z: 2 }, 7, 3);
  const env = made.slice(from).find((n) => n.gain instanceof FakeParam && n.gain.events.some(e => e[0] === 'linearRampToValueAtTime'))!.gain as FakeParam;
  const beats = env.events.filter(e => e[0] === 'linearRampToValueAtTime').map(e => e[2]);
  expect(beats.length).toBeGreaterThanOrEqual(9);
  expect(a.murmurOpen).toBe(0);
  for (const time of beats) {
    lastCtx.currentTime = time;
    expect(a.murmurOpen).toBeGreaterThan(0.5);
    expect(a.murmurOpen).toBeLessThanOrEqual(1);
    lastCtx.currentTime = time - 0.049;
    expect(a.murmurOpen).toBe(0);
  }
  lastCtx.currentTime = beats.at(-1)! + 0.3;
  expect(a.murmurOpen).toBe(0);
  a.murmur({ x: 1, z: 2 }, 7);
  lastCtx.currentTime += 0.05;
  expect(a.murmurOpen).toBeGreaterThan(0.5);
  a.hush();
  expect(a.murmurOpen).toBe(0);
});

test('a second murmur cuts off the first, and hush cuts off what is playing, each with a short fade', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
  lastCtx.currentTime = 2;
  /** The voice a murmur made: its throat, and its envelope (the gain that rises syllable by syllable). */
  const say = () => {
    const from = made.length;
    a.murmur({ x: 1, z: 1 }, 7, 4);
    const mine = made.slice(from);
    const env = mine.find((n) => n.gain instanceof FakeParam && n.gain.events.some((e) => e[0] === 'linearRampToValueAtTime'))!.gain as FakeParam;
    const throat = mine.find((n) => n.type === 'sawtooth')!;
    return { env, throat, ends: () => throat.calls.filter(([m]) => m === 'stop').map(([, args]) => args[0] as number) };
  };
  /** Syllables still scheduled after `t`, and whether the envelope's last word is a fall to nothing from `t` on. */
  const ahead = (env: FakeParam, t: number) => env.events.filter((e) => e[2] > t).length;
  const fadesAt = (env: FakeParam, t: number) => {
    const last = env.events[env.events.length - 1];
    return last[0] === 'setTargetAtTime' && last[1] === 0 && last[2] === t && last[3]! <= 0.1;
  };
  const first = say();
  expect(ahead(first.env, 2.4)).toBeGreaterThan(0); // its syllables are scheduled ahead
  const wasEnding = Math.max(...first.ends());
  expect(wasEnding).toBeGreaterThan(2.5);
  lastCtx.currentTime = 2.4;
  const second = say();
  // The first is faded out from now, with none of its syllables left to come, and stops soon, well before its phrases would have ended.
  expect(ahead(first.env, 2.4)).toBe(0);
  expect(fadesAt(first.env, 2.4)).toBe(true);
  expect(Math.min(...first.ends())).toBeLessThan(wasEnding);
  expect(Math.min(...first.ends())).toBeLessThanOrEqual(2.4 + 0.5);
  // The second is whole: it is not the one cut.
  expect(ahead(second.env, 2.4)).toBeGreaterThan(0);
  expect(fadesAt(second.env, 2.4)).toBe(false);
  // hush() ends the one playing; a second hush, or one with nothing playing, does nothing.
  lastCtx.currentTime = 2.6;
  a.hush();
  expect(ahead(second.env, 2.6)).toBe(0);
  expect(fadesAt(second.env, 2.6)).toBe(true);
  expect(Math.min(...second.ends())).toBeLessThanOrEqual(2.6 + 0.5);
  const callsAfter = second.throat.calls.length;
  a.hush();
  expect(second.throat.calls.length).toBe(callsAfter);
  // silence() hushes a murmur too.
  const third = say();
  expect(ahead(third.env, 2.6)).toBeGreaterThan(0);
  a.silence();
  expect(ahead(third.env, 2.6)).toBe(0);
  expect(fadesAt(third.env, 2.6)).toBe(true);
});

test('hush with no AudioContext, or before any murmur, does nothing and never throws', () => {
  const a = new AudioEngine();
  expect(() => a.hush()).not.toThrow();
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const b = new AudioEngine();
  unlockNow(b);
  expect(() => b.hush()).not.toThrow();
});

test('nothing is built until unlock, which builds the graph once', () => {
  vi.useFakeTimers();
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  playEverything(a);
  expect(built).toBe(0);
  expect(a.state).toBe('locked');
  a.unlock();
  a.unlock();
  vi.runAllTimers(); // the build, a task after the gesture
  expect(built).toBe(1);
  expect(a.state).toBe('running');
  expect(() => playEverything(a)).not.toThrow();
});

test("ready: false before the graph and in the tap that unlocks, true once the build lands (rulings R24, R34); never without WebAudio", () => {
  const bare = new AudioEngine();
  bare.unlock();
  expect([bare.ready, bare.state]).toEqual([false, 'unavailable']);
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  expect(a.ready).toBe(false);
  a.prewarm();
  expect(a.ready).toBe(false); // a context, but no graph
  vi.useFakeTimers();
  a.unlock();
  expect(a.ready).toBe(false); // the build is a task away: a decode now would reject
  vi.runOnlyPendingTimers();
  expect(a.ready).toBe(true);
  const b = new AudioEngine();
  expect(b.ready).toBe(false);
  unlockNow(b);
  expect(b.ready).toBe(true);
});

// ---- the build, a task after the gesture ----

/** A context that starts suspended, as a browser's may before a gesture resumes it. */
class SuspendedContext extends FakeAudioContext {
  override state = 'suspended';
}

/** The engine's private master gain. */
const masterOf = (a: AudioEngine): FakeParam => (a as unknown as { g: { master: { gain: FakeParam } } }).g.master.gain;

test('unlock makes the context and resumes it in the gesture, and builds the graph a task later', () => {
  vi.useFakeTimers();
  vi.stubGlobal('AudioContext', SuspendedContext);
  const a = new AudioEngine();
  a.unlock();
  expect(built).toBe(1);
  expect(lastCtx.calls).toEqual(['resume']);
  expect(lastCtx.created).toEqual([]); // not a node, nor a noise buffer, in the tap
  vi.runAllTimers();
  expect(lastCtx.created).toContain('createDynamicsCompressor');
  expect(lastCtx.created).toContain('createBuffer');
  expect(a.probe().grind).toHaveLength(CONFIG.AUDIO.grindVoices);
  expect(a.probe().breath).toHaveLength(CONFIG.AUDIO.breathVoices);
  expect(lastCtx.calls).toEqual(['resume']); // the build neither resumes nor suspends
});

test('an unlock before the build lands (a second tap inside the window) makes no second context or build, and resumes a context not yet running again', () => {
  vi.useFakeTimers();
  vi.stubGlobal('AudioContext', SuspendedContext);
  const a = new AudioEngine();
  a.unlock();
  a.unlock(); // another tap before the build's task has run
  vi.runAllTimers();
  expect(built).toBe(1);
  expect(lastCtx.created.filter((m) => m === 'createDynamicsCompressor')).toHaveLength(1); // one limiter: one graph
  expect(lastCtx.calls).toEqual(['resume', 'resume']);
  expect(a.probe().grind).toHaveLength(CONFIG.AUDIO.grindVoices);
});

test('a fresh context that reads anything but running is resumed in the gesture: iOS can make one interrupted', () => {
  vi.useFakeTimers();
  class Interrupted extends FakeAudioContext {
    override state = 'interrupted'; // made during a call, or while another app holds the audio session
  }
  vi.stubGlobal('AudioContext', Interrupted);
  const a = new AudioEngine();
  a.unlock();
  expect(lastCtx.calls).toEqual(['resume']);
  expect(lastCtx.created).toEqual([]);
});

// ---- prewarm: the context made at idle after load, so the tap only resumes it ----

/** The limiters made on the last context: one per graph built. */
const limiters = (): number => lastCtx.created.filter((m) => m === 'createDynamicsCompressor').length;

test('prewarm makes the context as the browser makes it without a gesture (suspended): no resume, no node, nothing put off', () => {
  vi.useFakeTimers();
  vi.stubGlobal('AudioContext', SuspendedContext);
  const a = new AudioEngine();
  a.prewarm();
  expect(built).toBe(1);
  expect(lastCtx.state).toBe('suspended');
  expect(lastCtx.calls).toEqual([]); // never resumed, nor suspended or closed
  expect(lastCtx.created).toEqual([]); // not a node, nor a noise buffer
  vi.runAllTimers(); // and no build waiting on a timer
  expect(lastCtx.created).toEqual([]);
  expect(lastCtx.calls).toEqual([]);
  expect(a.state).toBe('locked');
  expect(a.probe().grind).toEqual([]);
});

test('an unlock after prewarm makes no second context: it resumes the warm one in the gesture, and the build lands a task later', () => {
  vi.useFakeTimers();
  vi.stubGlobal('AudioContext', SuspendedContext);
  const a = new AudioEngine();
  a.prewarm();
  const warm = lastCtx;
  a.unlock();
  expect(built).toBe(1);
  expect(lastCtx).toBe(warm);
  expect(warm.calls).toEqual(['resume']); // in the gesture
  expect(warm.created).toEqual([]); // and still no node in the tap
  vi.runAllTimers();
  expect(limiters()).toBe(1);
  expect(a.probe().grind).toHaveLength(CONFIG.AUDIO.grindVoices);
  expect(warm.calls).toEqual(['resume']); // the build neither resumes nor suspends
});

test('prewarm twice makes one context', () => {
  vi.stubGlobal('AudioContext', SuspendedContext);
  const a = new AudioEngine();
  a.prewarm();
  a.prewarm();
  expect(built).toBe(1);
  expect(lastCtx.calls).toEqual([]);
});

test('one context and one build whatever order prewarm and unlock run in, each twice, and a prewarm after the build makes none', () => {
  vi.useFakeTimers();
  vi.stubGlobal('AudioContext', SuspendedContext);
  type Call = 'prewarm' | 'unlock';
  const orders: Call[][] = [
    ['prewarm', 'prewarm', 'unlock', 'unlock'],
    ['prewarm', 'unlock', 'prewarm', 'unlock'],
    ['unlock', 'prewarm', 'unlock', 'prewarm'],
    ['unlock', 'unlock', 'prewarm', 'prewarm'],
  ];
  for (const order of orders) {
    resetFake();
    const a = new AudioEngine();
    for (const call of order) a[call]();
    vi.runAllTimers();
    a.prewarm();
    a.unlock();
    vi.runAllTimers();
    expect(built, order.join()).toBe(1);
    expect(limiters(), order.join()).toBe(1);
    // Each unlock resumed the one context (it never reads running here); no prewarm did.
    expect(lastCtx.calls, order.join()).toEqual(['resume', 'resume', 'resume']);
  }
});

test('an unlock with no prewarm still makes the context in the tap, as before; so does one after a prewarm that failed', () => {
  vi.useFakeTimers();
  let refuse = true;
  class Refusing extends SuspendedContext {
    constructor() {
      if (refuse) throw new Error('no context at idle');
      super();
    }
  }
  vi.stubGlobal('AudioContext', Refusing);
  const a = new AudioEngine();
  expect(() => a.prewarm()).not.toThrow();
  expect(built).toBe(0);
  expect(a.state).toBe('locked');
  refuse = false;
  a.unlock();
  expect(built).toBe(1);
  expect(lastCtx.calls).toEqual(['resume']);
  expect(lastCtx.created).toEqual([]);
  vi.runAllTimers();
  expect(limiters()).toBe(1);
});

test('prewarm after dispose makes no context', () => {
  vi.stubGlobal('AudioContext', SuspendedContext);
  const a = new AudioEngine();
  a.dispose();
  a.prewarm();
  expect(built).toBe(0);
  expect(a.state).toBe('closed');
});

test('dispose after prewarm closes the warm context, and nothing is made or built after', () => {
  vi.useFakeTimers();
  vi.stubGlobal('AudioContext', SuspendedContext);
  const a = new AudioEngine();
  a.prewarm();
  const warm = lastCtx;
  a.dispose();
  expect(warm.calls).toEqual(['close']);
  expect(a.state).toBe('closed');
  a.prewarm();
  a.unlock();
  vi.runAllTimers();
  expect(built).toBe(1);
  expect(warm.created).toEqual([]);
  expect(warm.calls).toEqual(['close']);
  expect(a.state).toBe('closed');
});

test('without an AudioContext, prewarm does nothing and never throws', () => {
  expect(globalThis.AudioContext).toBeUndefined(); // Node has none
  const a = new AudioEngine();
  expect(() => { a.prewarm(); a.prewarm(); a.unlock(); }).not.toThrow();
  expect(a.state).toBe('unavailable');
});

test('a warm context is only ever resumed by unlock: suspend and resume before it do not reach it', () => {
  vi.stubGlobal('AudioContext', SuspendedContext);
  const a = new AudioEngine();
  a.prewarm();
  a.resume(); // outside a gesture: the warm context stays as the browser made it
  a.suspend();
  expect(lastCtx.calls).toEqual([]);
  expect(a.state).toBe('locked');
});

test('a warm context that reads interrupted by the tap is resumed in the gesture (iOS, after a call or an app switch)', () => {
  vi.useFakeTimers();
  vi.stubGlobal('AudioContext', SuspendedContext);
  const a = new AudioEngine();
  a.prewarm();
  lastCtx.state = 'interrupted';
  a.unlock();
  expect(lastCtx.calls).toEqual(['resume']);
});

test('after prewarm the build window keeps its guarantees: setMaster and a suspend before it hold, and a sound in a running context lands it', () => {
  vi.useFakeTimers();
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const full = new AudioEngine();
  unlockNow(full);
  const a = new AudioEngine();
  a.prewarm();
  a.setMaster(0.3); // the settings' volume, set before the tap
  a.unlock();
  a.suspend(); // the run's first step, with its sound paused
  vi.runAllTimers();
  expect(masterOf(a).settles()).toBeCloseTo(0.3 * masterOf(full).settles(), 6);
  expect(lastCtx.calls).toEqual(['suspend']); // it read running when made: nothing to resume
  expect(a.state).toBe('suspended');
  // A context the browser made running (a page already tapped): a sound before the build's task lands the build there.
  const b = new AudioEngine();
  b.prewarm();
  b.unlock();
  b.story('chains');
  expect(limiters()).toBe(1);
  expect(lastCtx.created.length).toBeGreaterThan(limiters());
  vi.runAllTimers();
  expect(limiters()).toBe(1);
});

test('dispose before the build calls it off and closes the context, and nothing is built after', () => {
  vi.useFakeTimers();
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  a.unlock();
  a.dispose();
  expect(lastCtx.state).toBe('closed');
  vi.runAllTimers();
  expect(lastCtx.created).toEqual([]);
  expect(a.probe().grind).toEqual([]);
  expect(a.state).toBe('closed');
  // It stays so: a later tap makes no context, and no call makes a node or throws.
  a.unlock();
  vi.runAllTimers();
  expect(built).toBe(1);
  const before = made.length;
  expect(() => {
    playEverything(a);
    a.suspend();
    a.resume();
    a.silence();
    a.dispose();
  }).not.toThrow();
  expect(made.length).toBe(before);
});

test('dispose after the build closes the context, and every call after it does nothing', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
  const ctx = lastCtx;
  a.dispose();
  expect(ctx.state).toBe('closed');
  expect(a.state).toBe('closed');
  expect(a.probe().grind).toEqual([]);
  const before = made.length;
  expect(() => { playEverything(a); a.unlock(); }).not.toThrow();
  expect(made.length).toBe(before);
  expect(built).toBe(1);
});

test('a setMaster before the build lands is the level the graph is built at', () => {
  vi.useFakeTimers();
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const full = new AudioEngine();
  unlockNow(full);
  const a = new AudioEngine();
  a.unlock();
  a.setMaster(0.3); // the settings' volume, set in the same task
  vi.runAllTimers();
  expect(masterOf(a).settles()).toBeCloseTo(0.3 * masterOf(full).settles(), 6);
});

test('a suspend before the build lands leaves the context suspended once it has', () => {
  vi.useFakeTimers();
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  a.unlock();
  a.suspend(); // the run's first step, with its sound paused (a hidden tab, a menu up)
  vi.runAllTimers();
  expect(lastCtx.calls).toEqual(['suspend']);
  expect(a.state).toBe('suspended');
  a.resume();
  expect(lastCtx.calls).toEqual(['suspend', 'resume']);
});

test('per-frame calls before the build lands are dropped, as while locked, and the same calls apply once it has', () => {
  vi.useFakeTimers();
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  a.unlock();
  expect(() => {
    // Each of these is asked again on the next step or frame, so none is worth landing the build early for.
    a.setListener(2, 3, 1);
    a.wind(0.7);
    a.heartbeat(90);
    a.cookhouse(0.8);
    a.grindStart(1, { x: 3, z: 4 });
    a.grindStop(1);
    a.breathStart(4, { x: 1, z: 2 });
    a.breathStop(4);
    a.hush();
    a.hushStory();
    a.silence();
  }).not.toThrow();
  expect(lastCtx.created).toEqual([]);
  expect(a.state).toBe('locked');
  expect(a.probe()).toEqual({ state: 'locked', listener: null, grind: [], breath: [], cookhouse: null, roars: 0 });
  vi.runAllTimers();
  // A fresh graph: no voice claimed, the cookhouse silent; and the same calls again apply, none taken as already done.
  expect(a.probe().grind.every((v) => v.id === null)).toBe(true);
  expect(a.probe().cookhouse).toBe(0);
  a.setListener(2, 3, 1);
  expect(a.probe().listener).toMatchObject({ x: 2, z: 3 });
  a.wind(0.7);
  expect((a as unknown as { g: { wind: { gain: FakeParam } } }).g.wind.gain.settles()).toBeGreaterThan(0);
  a.cookhouse(0.8);
  expect(a.probe().cookhouse).toBeGreaterThan(0);
});

/** Every one-shot the engine makes, each as a run's first frame might ask for it. */
const ONE_SHOTS: [string, (a: AudioEngine) => void][] = [
  ['story chains', (a) => a.story('chains')], // the opening's first sound, at its t = 0
  ['story bell', (a) => a.story('bell', { x: 1, z: 1 })],
  ['footstep', (a) => a.footstep(false)],
  ['step', (a) => a.step('dirt', { x: 1, z: 1 }, false)],
  ['horn', (a) => a.horn()],
  ['bell', (a) => a.bell({ x: 5, z: 5 })],
  ['cageLift', (a) => a.cageLift({ x: 0, z: 0 }, 4)],
  ['tool', (a) => a.tool('chop', { x: 1, z: 1 })],
  ['huskClick', (a) => a.huskClick({ x: 1, z: 1 })],
  ['sniff', (a) => a.sniff({ x: 1, z: 1 })],
  ['scream', (a) => a.scream({ x: 1, z: 1 }, { delay: 0, pitch: 1, length: 1 })],
  ['murmur', (a) => a.murmur({ x: 1, z: 1 }, 7)],
  ['pickup', (a) => a.pickup()],
  ['buzz', (a) => a.buzz()],
  ['doorOpen', (a) => a.doorOpen()],
];

test('a sound asked for while the build is pending lands the build there and plays: a run\'s first frame loses none', () => {
  vi.useFakeTimers();
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const bare = new AudioEngine();
  unlockNow(bare);
  const graph = lastCtx.created.length;
  for (const [name, play] of ONE_SHOTS) {
    const a = new AudioEngine();
    a.unlock();
    expect(lastCtx.created, name).toEqual([]); // the tap still builds nothing
    play(a);
    const limiters = () => lastCtx.created.filter((m) => m === 'createDynamicsCompressor').length;
    expect(limiters(), name).toBe(1); // the graph, built now
    expect(lastCtx.created.length, name).toBeGreaterThan(graph); // and the sound on it
    vi.runAllTimers();
    expect(limiters(), name).toBe(1); // the build's own task finds nothing to do
  }
});

test('a sound asked for while the build is pending in a context the gesture\'s resume has not brought up is dropped, as in a suspended one, and the build waits for its task', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('AudioContext', SuspendedContext);
  const a = new AudioEngine();
  a.unlock();
  await settle(); // the resume has settled, and the context still reads suspended
  for (const [, play] of ONE_SHOTS) play(a);
  expect(lastCtx.created).toEqual([]);
  vi.runAllTimers();
  expect(a.probe().grind).toHaveLength(CONFIG.AUDIO.grindVoices);
});

// ---- the gesture's own resume, in flight ----

/** The microtasks queued so far run: a resume() already settled has its handlers called. */
const settle = (): Promise<void> => Promise.resolve();

/**
 * Chromium's context made without a gesture (prewarm): it reads suspended, and only once the gesture's resume() has
 * settled does it read running, after the run's first frame may have asked for its opening sound.
 */
class WakingContext extends FakeAudioContext {
  override state = 'suspended';
  override resume() {
    this.calls.push('resume');
    return Promise.resolve().then(() => {
      this.state = 'running';
    });
  }
}

/** A resume() that never settles: iOS's, on a context 'interrupted' by a call. */
class StuckContext extends FakeAudioContext {
  override state = 'interrupted';
  override resume() {
    this.calls.push('resume');
    return new Promise<void>(() => {});
  }
}

/** The nodes and buffers one bare graph makes. */
function graphSize(): number {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  unlockNow(new AudioEngine());
  return lastCtx.created.length;
}

test('a sound asked for while the gesture\'s resume is in flight lands the build and plays once: a prewarmed run\'s first frame loses none', async () => {
  vi.useFakeTimers();
  const graph = graphSize();
  vi.stubGlobal('AudioContext', WakingContext);
  for (const [name, play] of ONE_SHOTS) {
    const a = new AudioEngine();
    a.prewarm();
    const ctx = lastCtx;
    a.unlock();
    expect(ctx.state, name).toBe('suspended'); // the resume has not settled
    play(a);
    expect(limiters(), name).toBe(1); // the build, landed now
    const made = ctx.created.length;
    expect(made, name).toBeGreaterThan(graph); // and the sound on it
    a.unlock(); // a second tap inside the window
    await settle();
    vi.runAllTimers();
    expect(ctx.state, name).toBe('running');
    expect(limiters(), name).toBe(1); // no second build
    expect(ctx.created.length, name).toBe(made); // played once: nothing held back plays again
  }
});

test('the same holds for a context made in the tap that reads suspended until its resume settles', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('AudioContext', WakingContext);
  const a = new AudioEngine();
  a.unlock();
  a.story('chains');
  expect(limiters()).toBe(1);
  await settle();
  vi.runAllTimers();
  expect(limiters()).toBe(1);
});

test('per-frame calls while the resume is in flight still wait for the build, as before', () => {
  vi.useFakeTimers();
  vi.stubGlobal('AudioContext', WakingContext);
  const a = new AudioEngine();
  a.prewarm();
  a.unlock();
  a.setListener(2, 3, 1);
  a.wind(0.7);
  a.heartbeat(90);
  a.cookhouse(0.8);
  a.grindStart(1, { x: 3, z: 4 });
  a.breathStart(4, { x: 1, z: 2 });
  expect(lastCtx.created).toEqual([]);
  expect(a.probe().grind).toEqual([]);
});

test('a resume that never settles is taken as running for about 250 ms at most: past that, a sound is dropped as before', () => {
  vi.useFakeTimers();
  vi.stubGlobal('AudioContext', StuckContext);
  const a = new AudioEngine();
  a.prewarm();
  a.unlock();
  vi.advanceTimersByTime(200); // the build's task has run; the resume is still pending
  expect(limiters()).toBe(1);
  const before = lastCtx.created.length;
  a.story('chains');
  expect(lastCtx.created.length).toBeGreaterThan(before); // still inside the bound: it plays
  vi.advanceTimersByTime(100);
  const after = lastCtx.created.length;
  for (const [, play] of ONE_SHOTS) play(a);
  expect(lastCtx.created.length).toBe(after); // past it: nothing piles up in the interrupted context
  a.unlock(); // the next tap tries again, with a bound of its own
  a.story('chains');
  expect(lastCtx.created.length).toBeGreaterThan(after);
});

test('a resume that is refused ends the window: a sound after it is dropped, and the build waits for its task', async () => {
  vi.useFakeTimers();
  class Refused extends FakeAudioContext {
    override state = 'suspended';
    override resume() {
      this.calls.push('resume');
      return Promise.reject(new Error('not allowed'));
    }
  }
  vi.stubGlobal('AudioContext', Refused);
  const a = new AudioEngine();
  a.prewarm();
  a.unlock();
  await settle();
  await settle();
  for (const [, play] of ONE_SHOTS) play(a);
  expect(lastCtx.created).toEqual([]);
  vi.runAllTimers();
  expect(limiters()).toBe(1);
  const built1 = lastCtx.created.length;
  a.story('chains');
  expect(lastCtx.created.length).toBe(built1);
});

test('a suspend, or dispose, ends the window: no sound lands in a context meant to be paused, and nothing builds after dispose', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('AudioContext', StuckContext);
  const a = new AudioEngine();
  a.prewarm();
  a.unlock();
  a.suspend(); // the run's first step, with its sound paused
  a.story('chains');
  expect(lastCtx.created).toEqual([]);
  const b = new AudioEngine();
  b.prewarm();
  const ctx = lastCtx;
  b.unlock();
  b.dispose();
  b.story('chains');
  await settle();
  vi.runAllTimers();
  expect(ctx.created).toEqual([]);
  expect(ctx.calls).toEqual(['resume', 'close']);
  expect(b.state).toBe('closed');
});

test('a build that fails in its task leaves no sound and a closed context, and throws nowhere', () => {
  vi.useFakeTimers();
  class Broken extends FakeAudioContext {
    createDynamicsCompressor(): never {
      throw new Error('no limiter here');
    }
  }
  vi.stubGlobal('AudioContext', Broken);
  const a = new AudioEngine();
  a.unlock();
  expect(() => vi.runAllTimers()).not.toThrow();
  expect(lastCtx.state).toBe('closed');
  expect(a.state).toBe('locked');
  expect(a.probe().grind).toEqual([]);
  expect(() => playEverything(a)).not.toThrow();
  a.unlock(); // as before: a later tap tries again
  expect(built).toBe(2);
});

test('the grind pool holds CONFIG.AUDIO.grindVoices voices; a stopped voice is free for the next piece', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
  const max = CONFIG.AUDIO.grindVoices;
  expect(a.probe().grind).toHaveLength(max);
  for (let id = 1; id <= max + 1; id++) a.grindStart(id, { x: id, z: -id });
  const active = () => a.probe().grind.filter((v) => v.id !== null);
  expect(active().map((v) => v.id).sort((x, y) => x! - y!)).toEqual(Array.from({ length: max }, (_, i) => i + 1));
  expect(active().find((v) => v.id === 3)).toMatchObject({ x: 3, z: -3 });
  a.grindStart(3, { x: 30, z: 0 }); // the same piece again moves its voice
  expect(active().find((v) => v.id === 3)).toMatchObject({ x: 30, z: 0 });
  a.grindStop(3);
  expect(active().some((v) => v.id === 3)).toBe(false);
  a.grindStart(max + 1, { x: 9, z: 9 });
  expect(active().find((v) => v.id === max + 1)).toMatchObject({ x: 9, z: 9 });
  expect(active()).toHaveLength(max);
});

test('the listener faces forward = (sin yaw, 0, -cos yaw) with up = +y', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
  const cases: [number, [number, number, number]][] = [[0, [0, 0, -1]], [Math.PI / 2, [1, 0, 0]], [Math.PI, [0, 0, 1]], [-Math.PI / 2, [-1, 0, 0]]];
  for (const [yaw, forward] of cases) {
    a.setListener(4, -6, yaw);
    const l = a.probe().listener!;
    expect(l.x).toBe(4);
    expect(l.z).toBe(-6);
    l.forward.forEach((c, i) => expect(c).toBeCloseTo(forward[i]));
    expect(l.up).toEqual([0, 1, 0]);
  }
});

test("while a scene films the listener is at its eye and the player's ears wait; the film's end puts it back on them (RN-1)", () => {
  expect(() => new AudioEngine().filmFrom({ x: 1, z: 2, yaw: 0 })).not.toThrow(); // no AudioContext: nothing
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
  a.filmFrom(null); // no ears told yet: the listener is left as it is
  expect(Number.isFinite(a.probe().listener!.x)).toBe(true);
  a.setListener(2, 3, 0);
  const built = nodes;
  a.filmFrom({ x: 300, z: -40, yaw: Math.PI / 2 }); // an ending's movie cuts to the base, facing east
  expect(a.probe().listener).toMatchObject({ x: 300, z: -40 });
  a.probe().listener!.forward.forEach((c, i) => expect(c).toBeCloseTo([1, 0, 0][i]));
  a.setListener(5, 6, Math.PI); // the soundscape's frame, every frame: the film keeps the ears
  expect(a.probe().listener).toMatchObject({ x: 300, z: -40 });
  a.filmFrom({ x: 301, z: -40, yaw: Math.PI / 2 }); // the camera moves, and the ears with it
  expect(a.probe().listener).toMatchObject({ x: 301, z: -40 });
  a.filmFrom(null);
  expect(a.probe().listener).toMatchObject({ x: 5, z: 6 }); // back on the player, where they were last told to be
  a.probe().listener!.forward.forEach((c, i) => expect(c).toBeCloseTo([0, 0, 1][i]));
  a.setListener(7, 8, 0);
  expect(a.probe().listener).toMatchObject({ x: 7, z: 8 }); // and the player's again from then on
  expect(nodes).toBe(built); // it makes no node: nothing sounds for it (ending 6's black stays as silent as it was)
});

/** The roots' drone as the engine holds it: its level and its two sources, or null while it is silent. */
const droneOf = (a: AudioEngine) => (a as unknown as { drone: { env: { gain: FakeParam }; sources: FakeNode[] } | null }).drone;
const callsOf = (n: FakeNode, method: string) => n.calls.filter(([m]) => m === method);

test("the roots' drone lasts as long as the glow: it starts with it, rides its level, and ends when the level is back at 0 (RN-3)", () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
  const quiet = nodes;
  a.glow(0);
  expect(nodes).toBe(quiet); // no glow: nothing is made
  a.glow(0.25); // the glow fades in
  const first = droneOf(a)!;
  expect(first.sources).toHaveLength(2); // the rumble and the hum
  for (const src of first.sources) {
    expect(callsOf(src, 'start')).toHaveLength(1);
    expect(callsOf(src, 'stop')).toHaveLength(0); // no end of its own: it lasts as long as the glow does
  }
  expect(first.env.gain.settles()).toBeCloseTo(0.125);
  const sounding = nodes;
  a.glow(1);
  expect(first.env.gain.settles()).toBeCloseTo(0.5); // the story's glow sound swells to the same
  const moves = first.env.gain.events.length;
  for (let i = 0; i < 600; i++) a.glow(1); // a talk holds the clock for ten seconds: it holds, and nothing piles up
  expect(first.env.gain.events).toHaveLength(moves);
  expect(nodes).toBe(sounding);
  a.hushStory(); // a skipped scene's cut is the story sounds': the drone is not one
  expect(droneOf(a)).toBe(first);
  a.glow(0.4); // the glow fades out
  expect(first.env.gain.settles()).toBeCloseTo(0.2);
  a.glow(0); // and is over, or was cut short (a sleep to dawn)
  expect(droneOf(a)).toBeNull();
  expect(first.env.gain.settles()).toBe(0);
  for (const src of first.sources) expect(callsOf(src, 'stop')).toHaveLength(1);
  const stopAt = callsOf(first.sources[0], 'stop')[0][1][0] as number;
  expect(stopAt).toBeGreaterThan(lastCtx.currentTime); // after the fade, so it never clicks
  expect(stopAt).toBeLessThan(lastCtx.currentTime + 1.5); // and soon: nothing drones on into the morning
  a.glow(0);
  expect(nodes).toBe(sounding);
  a.glow(1); // the next glow: a drone of its own
  expect(droneOf(a)).not.toBe(first);
  expect(droneOf(a)!.env.gain.settles()).toBeCloseTo(0.5);
});

test('a scene hushes the drone and it comes back after; silence() ends it for the rest of that glow (RN-3)', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
  a.glow(1);
  const before = droneOf(a)!;
  a.glow(1, true); // a scene films
  expect(droneOf(a)).toBeNull();
  expect(before.env.gain.settles()).toBe(0);
  for (const src of before.sources) expect(callsOf(src, 'stop')).toHaveLength(1);
  a.glow(1, false); // it ends, and the glow goes on
  const back = droneOf(a)!;
  expect(back.env.gain.settles()).toBeCloseTo(0.5);
  // The run is over, or the last bullet's black is up: the drone goes with every other voice, and the frames still
  // drawn under the black or the end screen, which tell the glow's level as before, do not bring it back.
  a.silence();
  expect(droneOf(a)).toBeNull();
  expect(back.env.gain.settles()).toBe(0);
  const silent = nodes;
  a.glow(1);
  a.glow(1, true); // the ending's movie
  a.glow(1);
  expect(droneOf(a)).toBeNull();
  expect(nodes).toBe(silent);
  a.glow(0); // that glow is over (or the run is put away: GlowFlow.dispose)
  a.glow(1); // so the next one sounds
  expect(droneOf(a)).not.toBeNull();
});

test('in a suspended context one-shots wait (no pile-up on resume), while the grind pool still follows calls', () => {
  class Suspended extends FakeAudioContext {
    override state = 'suspended';
  }
  vi.stubGlobal('AudioContext', Suspended);
  const a = new AudioEngine();
  unlockNow(a);
  expect(a.state).toBe('suspended');
  const graph = nodes;
  a.footstep(false);
  a.huskClick({ x: 1, z: 1 });
  a.horn();
  a.scream({ x: 1, z: 1 }, { delay: 0, pitch: 1, length: 1.6 });
  expect(nodes).toBe(graph);
  a.grindStart(8, { x: 2, z: 2 });
  expect(a.probe().grind.filter((v) => v.id === 8)).toHaveLength(1);
  a.grindStop(8);
  expect(a.probe().grind.some((v) => v.id === 8)).toBe(false);
});

test('R17: a grind voice started as a ratchet says so, and a plain piece reusing it is plain again', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
  a.grindStart(1, { x: 0, z: 5 }, true);
  expect(a.probe().grind.find((v) => v.id === 1)!.ratchet).toBe(true);
  a.grindStop(1);
  for (let id = 2; id < 2 + CONFIG.AUDIO.grindVoices; id++) a.grindStart(id, { x: id, z: 0 });
  expect(a.probe().grind.every((v) => v.ratchet === false)).toBe(true);
});

test('M10: the Husk breath pool holds CONFIG.AUDIO.breathVoices voices, built once; following a Husk makes no nodes', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
  const max = CONFIG.AUDIO.breathVoices;
  expect(max).toBe(3);
  expect(a.probe().breath).toHaveLength(max);
  const graph = nodes;
  for (let id = 1; id <= max + 2; id++) a.breathStart(id, { x: id, z: 1 });
  for (let frame = 0; frame < 100; frame++) a.breathStart(2, { x: 2 + frame / 10, z: 1 }); // a Husk walking
  expect(nodes).toBe(graph);
  const active = () => a.probe().breath.filter((v) => v.id !== null);
  expect(active().map((v) => v.id).sort()).toEqual([1, 2, 3]);
  expect(active().find((v) => v.id === 2)).toMatchObject({ x: 11.9, z: 1 });
  a.breathStop(1);
  a.breathStart(5, { x: -4, z: 0 });
  expect(active().map((v) => v.id).sort()).toEqual([2, 3, 5]);
  a.silence();
  expect(active()).toEqual([]);
});

test('M10: a breath voice handed straight to another Husk dips to silence before it moves', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
  for (let id = 1; id <= CONFIG.AUDIO.breathVoices; id++) a.breathStart(id, { x: 30, z: id });
  const v = (a as unknown as { g: { breath: PooledVoice[] } }).g.breath.find((voice) => voice.id === 2)!;
  lastCtx.currentTime = 2;
  a.breathStop(2);
  v.out.gain.events.length = v.panner.positionX.events.length = 0;
  a.breathStart(9, { x: -5, z: 0 });
  const fall = v.out.gain.events.find(([, value]) => value === 0)!;
  const rise = v.out.gain.events.find(([, value]) => value > 0)!;
  expect(fall[2]).toBe(2);
  expect(v.panner.positionX.events).toEqual([['setValueAtTime', -5, rise[2]]]);
  expect(rise[2]).toBeGreaterThan(fall[2]);
});

/** The engine's private grind pool, for tests that read the automation its params received. */
interface PooledVoice { id: number | null; out: { gain: FakeParam }; panner: { positionX: FakeParam; positionZ: FakeParam }; judderRate: FakeParam }
const poolOf = (a: AudioEngine): PooledVoice[] => (a as unknown as { g: { grind: PooledVoice[] } }).g.grind;

test('a voice handed straight from one piece to another fades out before it moves or changes character', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
  for (let id = 1; id <= CONFIG.AUDIO.grindVoices; id++) a.grindStart(id, { x: 40, z: id }); // the pool is full
  const v = poolOf(a).find((voice) => voice.id === 3)!;
  lastCtx.currentTime = 2;
  a.grindStop(3); // a re-pick drops piece 3 ...
  const params = [v.out.gain, v.panner.positionX, v.panner.positionZ, v.judderRate];
  for (const p of params) p.events.length = 0;
  a.grindStart(99, { x: 3, z: -1 }, true); // ... and hands its voice, still fading, to a near piece as a ratchet
  expect(v.id).toBe(99);
  const [gain, px, pz, judder] = params.map((p) => p.events);
  const fall = gain.find(([, value]) => value === 0)!;
  const rise = gain.find(([, value]) => value > 0)!;
  expect(fall[2]).toBe(2); // the gain dips at once
  for (const ev of [...px, ...pz, ...judder]) {
    expect(ev[0]).toBe('setValueAtTime'); // the move and the new character land as one step, while silent
    expect(ev[2]).toBeGreaterThan(fall[2]);
  }
  expect(px.at(-1)![1]).toBe(3);
  expect(pz.at(-1)![1]).toBe(-1);
  expect(rise[2]).toBeGreaterThanOrEqual(Math.max(px[0][2], judder[0][2])); // and only then comes back up
});

test('a voice that has been free a while is placed at once, as it is already silent', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
  for (let id = 1; id <= CONFIG.AUDIO.grindVoices; id++) a.grindStart(id, { x: 40, z: id });
  const v = poolOf(a).find((voice) => voice.id === 3)!;
  lastCtx.currentTime = 2;
  a.grindStop(3);
  lastCtx.currentTime = 3;
  v.out.gain.events.length = v.panner.positionX.events.length = 0;
  a.grindStart(99, { x: 3, z: -1 });
  expect(v.panner.positionX.events).toEqual([['setValueAtTime', 3, 3]]);
  expect(v.out.gain.events.filter(([, value]) => value === 0)).toEqual([]);
  expect(v.out.gain.events.find(([, value]) => value > 0)![2]).toBe(3);
});

test('suspend and resume pass straight to the context, in order, and do nothing before unlock', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  expect(() => { a.suspend(); a.resume(); }).not.toThrow();
  expect(built).toBe(0);
  unlockNow(a);
  const calls = lastCtx.calls;
  calls.length = 0;
  a.suspend();
  expect(a.state).toBe('suspended');
  a.resume();
  a.suspend();
  a.resume();
  // No guard on the state: a suspend still settling must not swallow the resume that follows it.
  expect(calls).toEqual(['suspend', 'resume', 'suspend', 'resume']);
  a.unlock(); // a later gesture resumes too
  expect(calls.at(-1)).toBe('resume');
});

test('unlock in a later tap resumes a context that is not running (suspended, or iOS interrupted) and leaves a running one alone', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
  const ctx = lastCtx;
  ctx.calls.length = 0;
  a.unlock();
  expect(ctx.calls).toEqual([]); // running: nothing to do
  ctx.state = 'suspended';
  a.unlock();
  expect(ctx.calls).toEqual(['resume']);
  ctx.state = 'interrupted'; // iOS, after an app switch or a call
  a.unlock();
  expect(ctx.calls).toEqual(['resume', 'resume']);
  expect(built).toBe(1);
});

test('T13 carry: stopping a grind voice is final, even inside the 40 ms before a handed-over voice comes back up', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
  for (let id = 1; id <= CONFIG.AUDIO.grindVoices; id++) a.grindStart(id, { x: 40, z: id }); // the pool is full
  const v = poolOf(a).find((voice) => voice.id === 3)!;
  lastCtx.currentTime = 2;
  a.grindStop(3);
  a.grindStart(99, { x: 3, z: -1 }); // handed over still fading: the rise waits until 2.04
  expect(v.id).toBe(99);
  expect(v.out.gain.settles()).toBeGreaterThan(0);
  lastCtx.currentTime = 2.01;
  a.grindStop(99); // stopped before the rise
  expect(v.id).toBeNull();
  expect(v.out.gain.settles()).toBe(0);
  expect(v.out.gain.events.filter(([, value, t]) => value > 0 && t >= 2.01)).toEqual([]);
  lastCtx.currentTime = 2.02;
  a.grindStart(100, { x: 5, z: 5 }); // re-assigned inside the window, then stopped again
  expect(v.id).toBe(100);
  lastCtx.currentTime = 2.03;
  a.grindStop(100);
  expect(v.out.gain.settles()).toBe(0);
});

test('silence stops every grind voice, the wind and the heartbeat; each starts again on its next call', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
  const g = (a as unknown as { g: { wind: { gain: FakeParam }; heart: { env: { gain: FakeParam } } } }).g;
  for (let id = 1; id <= 3; id++) a.grindStart(id, { x: id, z: 0 });
  a.wind(1);
  a.heartbeat(120); // beats are scheduled a little ahead of the audio clock
  expect(g.heart.env.gain.events.some(([, value, t]) => value > 0 && t > lastCtx.currentTime)).toBe(true);
  a.silence();
  expect(a.probe().grind.every((v) => v.id === null)).toBe(true);
  for (const v of poolOf(a)) expect(v.out.gain.settles()).toBe(0);
  expect(g.wind.gain.settles()).toBe(0);
  const windOut = g.wind.gain.events.at(-1)!;
  expect(windOut[0]).toBe('setTargetAtTime');
  expect(windOut[3]).toBeLessThanOrEqual(0.2); // gone in a moment, not over the 1.5 s weather glide
  expect(g.heart.env.gain.settles()).toBe(0);
  expect(g.heart.env.gain.events.some(([, value, t]) => value > 0 && t > lastCtx.currentTime)).toBe(false);
  a.wind(1);
  expect(g.wind.gain.settles()).toBeGreaterThan(0);
  lastCtx.currentTime = 5;
  a.heartbeat(120);
  expect(g.heart.env.gain.events.some(([, value, t]) => value > 0 && t >= 5)).toBe(true);
  expect(() => new AudioEngine().silence()).not.toThrow(); // before unlock
});

test('the scream\'s distortion curve is pinned, and shared by every scream', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
  const curves = (): Float32Array[] => made.filter((n) => n.curve instanceof Float32Array).map((n) => n.curve as Float32Array);
  expect(curves()).toHaveLength(0); // nothing builds it before the first scream
  a.scream({ x: 1, z: 1 }, { delay: 0, pitch: 1, length: 1 });
  a.scream({ x: 2, z: 2 }, { delay: 0, pitch: 1, length: 1 });
  const [first, second] = curves();
  expect(second).toBe(first);
  // FNV-1a 32-bit over the curve's float bits.
  let h = 0x811c9dc5;
  for (const word of new Uint32Array(first.buffer, first.byteOffset, first.length)) {
    for (let shift = 0; shift < 32; shift += 8) h = Math.imul(h ^ ((word >>> shift) & 0xff), 0x01000193) >>> 0;
  }
  expect(first).toHaveLength(1024);
  expect(h).toBe(2460770781);
});

test('the scream\'s curve is worked out at the first scream, once, and not when the module loads', async () => {
  vi.resetModules();
  const tanh = vi.spyOn(Math, 'tanh');
  try {
    const fresh = await import('../../src/audio/audio');
    expect(tanh).not.toHaveBeenCalled();
    vi.stubGlobal('AudioContext', FakeAudioContext);
    const a = new fresh.AudioEngine();
    unlockNow(a);
    a.scream({ x: 1, z: 1 }, { delay: 0, pitch: 1, length: 1 });
    const worked = tanh.mock.calls.length;
    expect(worked).toBeGreaterThan(0);
    a.scream({ x: 2, z: 2 }, { delay: 0, pitch: 1, length: 1 });
    expect(tanh.mock.calls.length).toBe(worked);
  } finally {
    tanh.mockRestore();
  }
});

test('a scream is placed at its spot and fades out within its length', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
  lastCtx.currentTime = 4;
  const from = made.length;
  const cue = { delay: 0.7, pitch: 1.15, length: 1.8 };
  a.scream({ x: 12, z: -30 }, cue);
  const mine = made.slice(from);
  const start = 4 + cue.delay, end = start + cue.length;
  const param = (n: FakeNode, k: string) => n[k] as FakeParam;
  const calls = (n: FakeNode, method: string) => n.calls.filter(([m]) => m === method).map(([, args]) => args);

  // It builds one panner, at its spot, that carries much further than a Husk's clicks.
  const pans = mine.filter((n) => n.panningModel === 'HRTF');
  expect(pans).toHaveLength(1);
  const pan = pans[0];
  expect([param(pan, 'positionX').value, param(pan, 'positionZ').value]).toEqual([12, -30]);
  a.huskClick({ x: 0, z: 0 });
  const click = made.filter((n) => n.panningModel === 'HRTF').at(-1)!;
  expect(pan.refDistance).toBeGreaterThan(click.refDistance as number);
  expect(pan.rolloffFactor).toBeLessThan(click.rolloffFactor as number);

  // Its output gain rises above silence, then settles to 0 by delay + length + 0.5.
  const outs = mine.filter((n) => calls(n, 'connect').some(([to]) => to === pan));
  expect(outs).toHaveLength(1);
  const out = param(outs[0], 'gain');
  expect(Math.max(...out.events.map(([, v]) => v))).toBeGreaterThan(0);
  expect(out.settles()).toBe(0);
  expect(Math.max(...out.events.map(([, , t]) => t))).toBeLessThanOrEqual(end + 0.5);

  // It schedules nothing before delay, and every source it starts is stopped by then too.
  let scheduled = 0;
  for (const n of mine) {
    for (const k of Object.keys(n)) {
      const p = n[k];
      if (!(p instanceof FakeParam)) continue;
      for (const [, , t] of p.events) expect(t).toBeGreaterThanOrEqual(start);
      scheduled += p.events.length;
    }
    const starts = calls(n, 'start');
    for (const [t, , duration] of starts) {
      expect(t).toBeGreaterThanOrEqual(start);
      const stop = duration !== undefined ? (t as number) + (duration as number) : (calls(n, 'stop')[0]?.[0] as number);
      expect(stop).toBeLessThanOrEqual(end + 0.5);
    }
  }
  expect(scheduled).toBeGreaterThan(0);

  // A shriek: two detuned sawtooth voices through a distortion, rising to about 480 Hz × pitch, then falling.
  const saws = mine.filter((n) => n.type === 'sawtooth');
  expect(saws).toHaveLength(2);
  expect(saws[0].detune).not.toEqual(saws[1].detune);
  expect(mine.filter((n) => n.curve instanceof Float32Array)).toHaveLength(1);
  for (const saw of saws) {
    const f = param(saw, 'frequency').events;
    const peak = f.reduce((a, b) => (b[1] > a[1] ? b : a));
    expect(peak[1]).toBeCloseTo(480 * cue.pitch, -1);
    expect(peak[2]).toBeCloseTo(start + 0.25);
    expect(f[0][1]).toBeLessThan(peak[1]);
    expect(f.at(-1)![1]).toBeCloseTo(150 * cue.pitch, -1);
    expect(f.at(-1)![2]).toBeCloseTo(end);
  }
});

test('the fallback scream has no waver or flutter: no oscillator drives any gain or detune', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
  const from = made.length;
  a.scream({ x: 1, z: 1 }, { delay: 0, pitch: 1, length: 1.5 });
  const mine = made.slice(from);
  const saws = mine.filter((n) => n.type === 'sawtooth');
  expect(saws).toHaveLength(2);
  // No sine LFO is built at all, and no oscillator is connected into any param (a gain's level or a detune).
  expect(mine.filter((n) => n.type === 'sine')).toHaveLength(0);
  for (const saw of saws) {
    for (const [m, args] of saw.calls) {
      if (m === 'connect') expect(args[0], 'a saw feeds a node, not a param').not.toBeInstanceOf(FakeParam);
    }
    // Neither saw's detune moves from its fixed offset.
    expect((saw.detune as FakeParam).events).toHaveLength(0);
  }
  // The two saws sit so close that their beat is a slow swell, never a laugh: under 3 Hz at the curve's peak.
  const peak = Math.max(...saws.flatMap((saw) => (saw.frequency as FakeParam).events.map(([, v]) => v)));
  const [d0, d1] = saws.map((saw) => (saw.detune as FakeParam).value);
  expect(d0).not.toBe(d1);
  expect(peak * (2 ** (Math.abs(d1 - d0) / 1200) - 1)).toBeLessThan(3);
});

/** An engine with three recorded roars set, and the roars. */
function roared(): { a: AudioEngine; roars: AudioBuffer[] } {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
  const roars = [0, 1, 2].map(() => lastCtx.createBuffer(1, 44100 * 3) as unknown as AudioBuffer);
  a.setRoars(roars);
  return { a, roars };
}

test('with roars set, a scream plays one of them where it stands', () => {
  const { a, roars } = roared();
  lastCtx.currentTime = 4;
  const from = made.length;
  const cue = { delay: 0.7, pitch: 1.15, length: 1.8 };
  a.scream({ x: 12, z: -30 }, cue);
  const mine = made.slice(from);
  const start = 4 + cue.delay, end = start + cue.length;
  const param = (n: FakeNode, k: string) => n[k] as FakeParam;
  const calls = (n: FakeNode, method: string) => n.calls.filter(([m]) => m === method).map(([, args]) => args);

  const played = mine.filter((n) => roars.includes(n.buffer as AudioBuffer));
  expect(played).toHaveLength(1);
  expect(roars).toContain(played[0].buffer);
  expect(mine.filter((n) => n.type === 'sawtooth')).toHaveLength(0);
  expect(param(played[0], 'playbackRate').value).toBe(1.15);
  expect(played[0].loop).not.toBe(true);
  expect(calls(played[0], 'start')[0][0]).toBeCloseTo(start);
  expect(calls(played[0], 'stop')[0][0] as number).toBeLessThanOrEqual(end + 0.05 + 1e-9);

  const pans = mine.filter((n) => n.panningModel === 'HRTF');
  expect(pans).toHaveLength(1);
  expect([param(pans[0], 'positionX').value, param(pans[0], 'positionZ').value]).toEqual([12, -30]);
  expect(pans[0].refDistance).toBe(8);
  expect(pans[0].rolloffFactor).toBe(0.6);

  const outs = mine.filter((n) => calls(n, 'connect').some(([to]) => to === pans[0]));
  expect(outs).toHaveLength(1);
  const out = param(outs[0], 'gain');
  expect(Math.max(...out.events.map(([, v]) => v))).toBeGreaterThan(0);
  expect(out.settles()).toBe(0);
  expect(Math.max(...out.events.map(([, , t]) => t))).toBeLessThanOrEqual(end);
  // The roar feeds that gain and nothing else, and the gain follows today's envelope: attack, hold to 60%, fall to 30% by 85%, 0 at the end.
  const fed = calls(played[0], 'connect').map(([to]) => to);
  expect(fed).toHaveLength(1);
  expect(fed[0]).toBe(outs[0]); // identity, not deep equality: the fake nodes are proxies
  const len = cue.length;
  const shape = out.events.map(([method, v, t]) => [method, v, t] as const);
  const want = [
    ['setValueAtTime', 0, start], ['linearRampToValueAtTime', ROAR_LEVEL, start + 0.04],
    ['setValueAtTime', ROAR_LEVEL, start + len * 0.6], ['linearRampToValueAtTime', ROAR_LEVEL * 0.3, start + len * 0.85],
    ['linearRampToValueAtTime', 0, end],
  ] as const;
  expect(shape).toHaveLength(want.length);
  shape.forEach(([method, v, t], i) => {
    expect(method).toBe(want[i][0]);
    expect(v).toBeCloseTo(want[i][1], 9);
    expect(t).toBeCloseTo(want[i][2], 9);
  });
});

test('a story scream with roars is cut by hushStory', () => {
  const { a, roars } = roared();
  const from = made.length;
  a.story('scream', { x: 0, z: 0 });
  const roar = made.slice(from).find((n) => roars.includes(n.buffer as AudioBuffer))!;
  expect(roar).toBeDefined();
  const t = lastCtx.currentTime;
  a.hushStory();
  const stops = roar.calls.filter(([m]) => m === 'stop').map(([, args]) => (args as number[])[0]);
  expect(stops).toContain(t + 0.2); // MURMUR.cutStop
});

test('roarPick spreads screams over every variant', () => {
  expect(new Set([0, 1, 2, 3, 4, 5, 6, 7].map((i) => roarPick({ x: i * 3, z: -i }, i, 3))).size).toBe(3);
  expect(roarPick({ x: 5, z: 7 }, 2, 3)).toBe(roarPick({ x: 5, z: 7 }, 2, 3));
  for (let i = 0; i < 50; i++) {
    const k = roarPick({ x: i * 1.7 - 20, z: 13 - i }, i, 3);
    expect(Number.isInteger(k) && k >= 0 && k < 3).toBe(true);
  }
});

test('a probe counts the roars', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
  expect(a.probe().roars).toBe(0);
  const bufs = [0, 1, 2].map(() => lastCtx.createBuffer(1, 100) as unknown as AudioBuffer);
  a.setRoars(bufs);
  expect(a.probe().roars).toBe(3);
  a.setRoars([]);
  expect(a.probe().roars).toBe(0);
});

// ---- the music bus: its volume, its duck and the base pieces ----

/** The engine's private music bus, under its master gain. */
interface Bus { music: FakeNode & { gain: FakeParam }; duck: FakeNode & { gain: FakeParam }; master: FakeNode & { gain: FakeParam } }
const busOf = (a: AudioEngine): Bus => (a as unknown as { g: Bus }).g;

/** A decoded piece, as the fake makes one: `seconds` long. */
const pieceBuffer = (seconds = 120): AudioBuffer => lastCtx.createBuffer(2, seconds * lastCtx.sampleRate) as unknown as AudioBuffer;

/** The source that plays `buffer`, the gain it feeds, and the times it was started and stopped at. */
function pieceOf(buffer: AudioBuffer) {
  const src = made.find((n) => 'buffer' in n && n.buffer === buffer)!;
  const at = (method: string) => src.calls.filter(([m]) => m === method).map(([, args]) => args[0] as number);
  const out = src.calls.find(([m]) => m === 'connect')![1][0] as FakeNode;
  return { src, out, gain: out.gain as FakeParam, starts: at('start'), stops: () => at('stop'), ended: () => (src.onended as () => void)() };
}

/** The latest event on `p` as [method, value, time, time constant?]. */
const lastEvent = (p: FakeParam) => p.events.at(-1)!;

test('music calls before the graph do nothing and keep the levels for the build', () => {
  // No WebAudio at all: nothing throws, and the clock reads 0.
  const none = new AudioEngine();
  expect(() => {
    none.setMusic(true, 0.4);
    none.musicDuck(0.5);
    none.basePlay({} as AudioBuffer, 1, 3);
    none.baseLevel(0.5, 1);
    none.baseStop(1);
    none.unlock();
    none.basePlay({} as AudioBuffer, 1, 3);
  }).not.toThrow();
  expect(none.now()).toBe(0);
  expect(none.probe().music).toBeUndefined();
  // Before unlock, and before the build lands: kept for the build, and nothing queued to burst out after it.
  vi.useFakeTimers();
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  expect(() => { a.setMusic(false, 0.3); a.musicDuck(0.5); a.baseStop(1); a.baseLevel(0, 1); }).not.toThrow();
  expect(a.now()).toBe(0);
  a.unlock();
  const early = {} as AudioBuffer;
  a.basePlay(early, 1, 3); // the build is still a task away
  expect(a.now()).toBe(0);
  vi.runAllTimers();
  const bus = busOf(a);
  expect(bus.music.gain.settles()).toBe(0); // off
  expect(bus.duck.gain.settles()).toBe(0.5);
  expect(made.some((n) => 'buffer' in n && n.buffer === early)).toBe(false); // nothing held back to play now
  expect(a.probe().music).toEqual({ on: false, volume: 0, duck: 0.5, base: false, maze: null });
  expect(a.now()).toBe(lastCtx.currentTime);
  forbidValueWrites(bus.music.gain);
  a.setMusic(true, 0.3);
  expect(bus.music.gain.settles()).toBe(0.3);
  expect(a.probe().music).toMatchObject({ on: true, volume: 0.3 });
});

test('the music bus sits under the master', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
  const bus = busOf(a);
  /** The one node `n` connects to. */
  const into = (n: FakeNode) => {
    const to = n.calls.filter(([m]) => m === 'connect').map(([, args]) => args[0]);
    expect(to).toHaveLength(1);
    return to[0];
  };
  expect(into(bus.music)).toBe(bus.duck);
  expect(into(bus.duck)).toBe(bus.master);
  // At its full level by default: on, volume 1, no duck.
  expect(bus.music.gain.settles()).toBe(1);
  expect(bus.duck.gain.settles()).toBe(1);
  const b = pieceBuffer();
  a.basePlay(b, 1, 3);
  expect(into(pieceOf(b).out)).toBe(bus.music);
});

test('a new base piece fades out the one before', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
  lastCtx.currentTime = 2;
  const b1 = pieceBuffer(), b2 = pieceBuffer();
  a.basePlay(b1, 1, 3);
  const one = pieceOf(b1);
  forbidValueWrites(one.gain);
  expect(one.starts).toEqual([2]); // at now()
  const fadeIn = lastEvent(one.gain);
  expect(fadeIn.slice(0, 3)).toEqual(['setTargetAtTime', 1, 2]);
  expect(fadeIn[3]! * 3).toBeLessThanOrEqual(3 + 1e-9); // about there by the fade's end
  expect(a.probe().music!.base).toBe(true);
  lastCtx.currentTime = 10;
  a.basePlay(b2, 0.8, 3);
  const two = pieceOf(b2);
  expect(two.starts).toEqual([10]);
  expect(one.gain.settles()).toBe(0);
  const out = lastEvent(one.gain);
  expect(out.slice(0, 3)).toEqual(['setTargetAtTime', 0, 10]);
  expect(out[3]! * 3).toBeLessThanOrEqual(3 + 1e-9); // over the same time as the new one's fade-in
  expect(one.stops()).toHaveLength(1);
  expect(one.stops()[0]).toBeGreaterThanOrEqual(10 + 3); // after the fade
  expect(one.stops()[0]).toBeLessThanOrEqual(10 + 3 * 3);
  expect(two.gain.settles()).toBe(0.8);
  expect(two.stops()).toEqual([]);
  // The old piece's end lets it go and leaves the new one playing; the new one's end leaves none.
  one.ended();
  expect(a.probe().music!.base).toBe(true);
  two.ended();
  expect(a.probe().music!.base).toBe(false);
  expect(two.out.calls.some(([m]) => m === 'disconnect')).toBe(true);
});

test('a base piece follows its level, and stops with a fade', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
  lastCtx.currentTime = 2;
  const b = pieceBuffer();
  a.basePlay(b, 1, 3);
  const p = pieceOf(b);
  forbidValueWrites(p.gain);
  lastCtx.currentTime = 5;
  a.baseLevel(0.4, 3); // the fade's seconds, not a time constant
  expect(p.gain.settles()).toBe(0.4);
  expect(lastEvent(p.gain).slice(0, 3)).toEqual(['setTargetAtTime', 0.4, 5]);
  expect(lastEvent(p.gain)[3]).toBeCloseTo(1, 9);
  lastCtx.currentTime = 6;
  a.baseStop(2);
  expect(p.gain.settles()).toBe(0);
  expect(p.stops()[0]).toBeGreaterThanOrEqual(6 + 2);
  expect(a.probe().music!.base).toBe(false);
  const events = p.gain.events.length;
  a.baseLevel(1, 1); // nothing playing: nothing to follow
  a.baseStop(3); // and a slower stop leaves the fade under way alone
  expect(p.gain.events.length).toBe(events);
  expect(p.stops()).toHaveLength(1);
  // A fade of 0, or none that is a number, still fades a little rather than clicking, and never throws.
  const c = pieceBuffer();
  expect(() => a.basePlay(c, Number.NaN, 0)).not.toThrow();
  const q = pieceOf(c);
  expect(lastEvent(q.gain)[3]).toBeGreaterThan(0);
  expect(q.gain.settles()).toBe(0);
  a.baseStop(Number.NaN);
  expect(lastEvent(q.gain)[3]).toBeGreaterThan(0);
});

test('music off fades within offFade and on comes back', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
  const gain = busOf(a).music.gain;
  forbidValueWrites(gain);
  lastCtx.currentTime = 2;
  a.setMusic(true, 0.5);
  expect(gain.settles()).toBe(0.5);
  lastCtx.currentTime = 3;
  a.setMusic(false, 0.5);
  const off = lastEvent(gain);
  expect(off.slice(0, 3)).toEqual(['setTargetAtTime', 0, 3]);
  expect(off[3]! * 3).toBeLessThanOrEqual(MUSIC.offFade + 1e-9); // about silent within offFade
  expect(a.probe().music!.on).toBe(false);
  // The volume moved while off leaves the fade alone.
  const events = gain.events.length;
  a.setMusic(false, 0.7);
  expect(gain.events.length).toBe(events);
  lastCtx.currentTime = 4;
  a.setMusic(true, 0.7);
  expect(gain.settles()).toBe(0.7);
  expect(lastEvent(gain).slice(0, 3)).toEqual(['setTargetAtTime', 0.7, 4]);
  expect(a.probe().music).toMatchObject({ on: true, volume: 0.7 });
  // A volume change while on follows at once, as the master does.
  a.setMusic(true, 0.2);
  expect(gain.settles()).toBe(0.2);
  expect(lastEvent(gain)[3]).toBeLessThan(0.1);
});

/** The latest time a call's new nodes schedule: a param's event, or a source's stop. */
function soundsUntil(play: () => void): number {
  const from = made.length;
  play();
  let last = 0;
  for (const n of made.slice(from)) {
    for (const k of Object.keys(n)) if (n[k] instanceof FakeParam) for (const [, , t] of (n[k] as FakeParam).events) last = Math.max(last, t);
    for (const [method, args] of n.calls) if (method === 'stop') last = Math.max(last, args[0] as number);
  }
  return last;
}

test('the horn and the bell dip the music and give it back', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
  const duck = busOf(a).duck.gain;
  forbidValueWrites(duck);
  /** The duck's value at audio time `t`, from `from`, as its events take it there: every one a setTargetAtTime. */
  const at = (t: number, from = 1) => {
    let v = from, since = -Infinity, target = from, tau = 0;
    for (const [method, value, when, constant] of [...duck.events].sort((x, y) => x[2] - y[2])) {
      if (when > t) break;
      expect(method).toBe('setTargetAtTime');
      if (since > -Infinity) v = target + (v - target) * Math.exp(-(when - since) / tau);
      since = when;
      target = value;
      tau = constant!;
    }
    return since > -Infinity ? target + (v - target) * Math.exp(-(t - since) / tau) : v;
  };
  lastCtx.currentTime = 2;
  const hornEnd = soundsUntil(() => a.horn());
  expect(at(2.5)).toBeLessThan(0.75); // clearly down under it
  expect(at(hornEnd)).toBeGreaterThan(0.98); // and back by its end
  expect(duck.settles()).toBe(1);
  // The bell, the same; and under a talk's duck, a dip goes below it and comes back to it.
  duck.events.length = 0;
  lastCtx.currentTime = 20;
  a.musicDuck(MUSIC.talkDuck);
  lastCtx.currentTime = 30;
  const bellEnd = soundsUntil(() => a.bell({ x: 59, z: -12 }));
  expect(at(30.5)).toBeLessThan(MUSIC.talkDuck * 0.75);
  expect(at(bellEnd)).toBeGreaterThan(MUSIC.talkDuck * 0.98);
  expect(duck.settles()).toBe(MUSIC.talkDuck);
  // In a suspended context the horn waits, and so does its dip.
  lastCtx.state = 'suspended';
  const events = duck.events.length;
  a.horn();
  expect(duck.events.length).toBe(events);
});

test('a grinding gate or wall dips the music while it moves', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
  const duck = busOf(a).duck.gain;
  forbidValueWrites(duck);
  lastCtx.currentTime = 2;
  a.grindStart(1, { x: 3, z: 4 });
  const dipped = duck.settles();
  expect(dipped).toBeLessThan(1);
  expect(dipped).toBeGreaterThan(MUSIC.talkDuck); // a light dip: walls move often
  a.grindStart(2, { x: 5, z: 4 }, true);
  const events = duck.events.length;
  for (let frame = 0; frame < 60; frame++) a.grindStart(2, { x: 5 + frame / 10, z: 4 }, true); // a gate closing
  expect(duck.events.length).toBe(events); // following a piece never moves the duck
  a.grindStop(1);
  expect(duck.settles()).toBe(dipped); // the gate still grinds
  a.grindStop(2);
  expect(duck.settles()).toBe(1);
  // silence() lets every voice go, and the music back up.
  a.grindStart(3, { x: 0, z: 0 });
  expect(duck.settles()).toBe(dipped);
  a.silence();
  expect(duck.settles()).toBe(1);
  // A cutscene's duck holds the music out, grind or not.
  a.musicDuck(MUSIC.cutsceneDuck);
  a.grindStart(4, { x: 0, z: 0 });
  expect(duck.settles()).toBe(0);
  a.grindStop(4);
  expect(duck.settles()).toBe(0);
  a.musicDuck(1);
  expect(duck.settles()).toBe(1);
});

test("the grind's dip reads the pool with a plain loop: no closure on each grindStart and grindStop (review M4)", () => {
  const src = readFileSync('src/audio/audio.ts', 'utf8');
  const from = src.indexOf('  private grinding(g: Graph): void {'), to = src.indexOf('\n  }\n', from);
  expect(from).toBeGreaterThan(0);
  const body = src.slice(from, to).replace(/\/\/.*$/gm, '');
  expect(body).toContain('for (');
  expect(body).not.toMatch(/=>|\bfunction\b|\.(?:some|find|filter|map|forEach|every)\(/);
});

test('silence() stops the base piece', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
  lastCtx.currentTime = 2;
  const b = pieceBuffer();
  a.basePlay(b, 1, 3);
  const p = pieceOf(b);
  lastCtx.currentTime = 4;
  a.silence();
  expect(p.gain.settles()).toBe(0);
  expect(lastEvent(p.gain)[3]).toBeLessThanOrEqual(0.2); // gone in a moment, as everything else is
  expect(p.stops()[0]).toBeGreaterThan(4);
  expect(p.stops()[0]).toBeLessThanOrEqual(4 + 2);
  expect(a.probe().music!.base).toBe(false);
});

test('silence() reaches a piece still fading out, and a shorter fade overtakes a longer one', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
  /** The fade `piece` is on now: [time constant, its source's stop]; the stop is the last one asked for, as in WebAudio. */
  const fade = (piece: ReturnType<typeof pieceOf>) => {
    const [method, value, , tau] = lastEvent(piece.gain);
    expect([method, value]).toEqual(['setTargetAtTime', 0]);
    expect(piece.gain.settles()).toBe(0);
    return { tau: tau!, stop: piece.stops().at(-1)! };
  };
  // A crossfade under way, then the run ends: both pieces go with everything else, not over the crossfade's 3 s.
  lastCtx.currentTime = 2;
  const b1 = pieceBuffer(), b2 = pieceBuffer();
  a.basePlay(b1, 1, 3);
  lastCtx.currentTime = 10;
  a.basePlay(b2, 1, 3);
  const one = pieceOf(b1), two = pieceOf(b2);
  const crossfading = fade(one).stop;
  lastCtx.currentTime = 10.5;
  a.silence();
  for (const piece of [one, two]) {
    const f = fade(piece);
    expect(lastEvent(piece.gain)[2]).toBe(10.5);
    expect(f.tau).toBeLessThanOrEqual(0.2);
    expect(f.stop).toBeLessThanOrEqual(10.5 + 1);
  }
  expect(fade(one).stop).toBeLessThan(crossfading);
  // A piece being stopped slowly, then music turned off: the shorter fade overtakes it too.
  lastCtx.currentTime = 20;
  const s = pieceBuffer();
  a.basePlay(s, 1, 3);
  lastCtx.currentTime = 21;
  a.baseStop(3);
  const slow = fade(pieceOf(s)).stop;
  lastCtx.currentTime = 22;
  a.baseStop(MUSIC.offFade);
  expect(fade(pieceOf(s)).stop).toBeLessThan(slow);
  expect(fade(pieceOf(s)).stop).toBeLessThanOrEqual(22 + 2 * MUSIC.offFade);
  // A third piece with a shorter fade than the crossfade under way: once its fade ends, only it is heard.
  lastCtx.currentTime = 30;
  const c1 = pieceBuffer(), c2 = pieceBuffer(), c3 = pieceBuffer();
  a.basePlay(c1, 1, 3);
  lastCtx.currentTime = 40;
  a.basePlay(c2, 1, 3);
  const oldest = pieceOf(c1), middle = pieceOf(c2);
  const before = fade(oldest).stop;
  lastCtx.currentTime = 41;
  a.basePlay(c3, 1, 0.6);
  for (const piece of [oldest, middle]) {
    const f = fade(piece);
    expect(lastEvent(piece.gain)[2]).toBe(41);
    expect(f.tau * 3).toBeLessThanOrEqual(0.6 + 1e-9); // about silent within the new fade
    expect(f.stop).toBeLessThanOrEqual(41 + 2 * 0.6 + 1e-9);
  }
  expect(fade(oldest).stop).toBeLessThan(before);
  const newest = pieceOf(c3);
  expect(newest.gain.settles()).toBe(1);
  expect(newest.stops()).toEqual([]);
  // A slower fade after it leaves the faster ones alone.
  const events = oldest.gain.events.length, stops = oldest.stops().length;
  lastCtx.currentTime = 41.1;
  a.baseStop(3);
  expect(oldest.gain.events.length).toBe(events);
  expect(oldest.stops()).toHaveLength(stops);
  // A piece that has ended is let go: a later fade asks nothing of it.
  oldest.ended();
  lastCtx.currentTime = 41.2;
  a.silence();
  expect(oldest.gain.events.length).toBe(events);
  expect(oldest.stops()).toHaveLength(stops);
});

test('baseLevel called every frame with the same level and fade adds nothing after the first', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
  lastCtx.currentTime = 2;
  const b = pieceBuffer();
  a.basePlay(b, 1, 3);
  const p = pieceOf(b);
  a.baseLevel(1, 3);
  const events = p.gain.events.length;
  for (let frame = 1; frame <= 60; frame++) {
    lastCtx.currentTime = 2 + frame / 60;
    a.baseLevel(1, 3);
  }
  expect(p.gain.events.length).toBe(events);
  // A new level, or a new fade, is applied again.
  a.baseLevel(0.9, 3);
  expect(p.gain.events.length).toBe(events + 1);
  a.baseLevel(0.9, 1);
  expect(p.gain.events.length).toBe(events + 2);
  a.baseLevel(0.9, 1);
  expect(p.gain.events.length).toBe(events + 2);
  // A new piece starts afresh: the same call applies to it.
  const c = pieceBuffer();
  a.basePlay(c, 0.9, 1);
  const q = pieceOf(c);
  const fresh = q.gain.events.length;
  a.baseLevel(0.9, 1);
  expect(q.gain.events.length).toBe(fresh + 1);
});

test('decode rejects before the graph and decodes after', async () => {
  await expect(new AudioEngine().decode(new ArrayBuffer(8))).rejects.toThrow();
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  await expect(a.decode(new ArrayBuffer(8))).rejects.toThrow(); // locked
  unlockNow(a);
  const b = await a.decode(new ArrayBuffer(8));
  expect(b.duration).toBe(1);
  // A context whose decode throws at once (a detached buffer, an old browser) rejects instead of throwing.
  class Throwing extends FakeAudioContext {
    override decodeAudioData(): never {
      throw new TypeError('detached');
    }
  }
  vi.stubGlobal('AudioContext', Throwing);
  const c = new AudioEngine();
  unlockNow(c);
  let p: Promise<AudioBuffer> | undefined;
  expect(() => { p = c.decode(new ArrayBuffer(8)); }).not.toThrow();
  await expect(p).rejects.toThrow('detached');
});

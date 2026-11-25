import { afterEach, expect, test, vi } from 'vitest';
import { CONFIG } from '../../src/config';
import { AudioEngine, heartbeatBpm } from '../../src/audio/audio';

test('heartbeat curve', () => { expect(heartbeatBpm(25)).toBe(60); expect(heartbeatBpm(3)).toBe(140); expect(heartbeatBpm(11.5)).toBeCloseTo(100); });

test('the heartbeat is 60 bpm from 20 m out, 140 from 3 m in, and quickens steadily in between', () => {
  expect(heartbeatBpm(20)).toBe(60);
  expect(heartbeatBpm(Infinity)).toBe(60);
  expect(heartbeatBpm(0)).toBe(140);
  for (let d = 3; d < 20; d += 0.5) expect(heartbeatBpm(d)).toBeGreaterThan(heartbeatBpm(d + 0.5));
});

// ---- a stand-in AudioContext: every node is a proxy whose params remember their last target ----

/** An AudioParam whose value is its last target, and which logs every automation call as [method, value, time]. */
class FakeParam {
  value = 0;
  /** [method, value, time], plus the time constant for setTargetAtTime. */
  readonly events: [string, number, number, number?][] = [];
  setValueAtTime(v: number, t: number) { return this.log('setValueAtTime', v, t); }
  setTargetAtTime(v: number, t: number, tau: number) { return this.log('setTargetAtTime', v, t, tau); }
  linearRampToValueAtTime(v: number, t: number) { return this.log('linearRampToValueAtTime', v, t); }
  exponentialRampToValueAtTime(v: number, t: number) { return this.log('exponentialRampToValueAtTime', v, t); }
  /** Like the real one: every event at or after `t` is dropped. */
  cancelScheduledValues(t: number) {
    for (let i = this.events.length - 1; i >= 0; i--) if (this.events[i][2] >= t) this.events.splice(i, 1);
    return this;
  }
  /** The value the automation ends on: the target of the latest event still scheduled. */
  settles(): number {
    let last: [string, number, number, number?] | undefined;
    for (const e of this.events) if (!last || e[2] >= last[2]) last = e;
    return last ? last[1] : this.value;
  }
  private log(method: string, v: number, t: number, tau?: number) {
    this.value = v;
    this.events.push(tau === undefined ? [method, v, t] : [method, v, t, tau]);
    return this;
  }
}

const NODE_METHODS = ['connect', 'disconnect', 'start', 'stop', 'setPosition', 'setOrientation'];

/** Any property not set on it reads as an AudioParam, except the node methods, which do nothing. */
function fakeNode(): object {
  nodes++;
  const own: Record<string | symbol, unknown> = {};
  for (const m of NODE_METHODS) own[m] = (to?: unknown) => to;
  return new Proxy(own, {
    get: (t, k) => (k in t ? t[k] : (t[k] = new FakeParam())),
    set: (t, k, v) => ((t[k] = v), true),
  });
}

let built = 0;
let nodes = 0;
let lastCtx: FakeAudioContext;

class FakeAudioContext {
  state = 'running';
  currentTime = 1;
  sampleRate = 8000;
  destination = fakeNode();
  listener = fakeNode() as Record<string, FakeParam>;
  readonly calls: string[] = [];
  constructor() { built++; lastCtx = this; }
  resume() { this.calls.push('resume'); return Promise.resolve(); }
  suspend() { this.calls.push('suspend'); this.state = 'suspended'; return Promise.resolve(); }
  close() { return Promise.resolve(); }
  createBuffer(_channels: number, length: number) {
    const data = new Float32Array(length);
    return { length, duration: length / this.sampleRate, getChannelData: () => data };
  }
}
for (const f of ['createGain', 'createBiquadFilter', 'createOscillator', 'createBufferSource', 'createPanner', 'createDelay', 'createDynamicsCompressor', 'createChannelMerger']) {
  (FakeAudioContext.prototype as unknown as Record<string, () => object>)[f] = fakeNode;
}

afterEach(() => {
  vi.unstubAllGlobals();
  built = 0;
  nodes = 0;
});

/** Every sound the engine makes, once each. */
function playEverything(a: AudioEngine): void {
  a.setMaster(0.5);
  a.footstep(false);
  a.footstep(true);
  a.grindStart(1, { x: 3, z: 4 });
  a.grindStop(1);
  a.horn();
  a.heartbeat(90);
  a.heartbeat(0);
  a.huskClick({ x: -5, z: 2 });
  a.sniff({ x: 1, z: 1 });
  a.gasp();
  a.wind(0.7);
  a.pickup();
  a.buzz();
  a.doorOpen();
  a.setListener(2, 3, 1);
  a.breathStart(4, { x: 1, z: 2 });
  a.breathStop(4);
}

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

test('nothing is built until unlock, which builds the graph once', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  playEverything(a);
  expect(built).toBe(0);
  expect(a.state).toBe('locked');
  a.unlock();
  a.unlock();
  expect(built).toBe(1);
  expect(a.state).toBe('running');
  expect(() => playEverything(a)).not.toThrow();
});

test('the grind pool holds CONFIG.AUDIO.grindVoices voices; a stopped voice is free for the next piece', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  a.unlock();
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
  a.unlock();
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

test('in a suspended context one-shots wait (no pile-up on resume), while the grind pool still follows calls', () => {
  class Suspended extends FakeAudioContext {
    override state = 'suspended';
  }
  vi.stubGlobal('AudioContext', Suspended);
  const a = new AudioEngine();
  a.unlock();
  expect(a.state).toBe('suspended');
  const graph = nodes;
  a.footstep(false);
  a.huskClick({ x: 1, z: 1 });
  a.horn();
  expect(nodes).toBe(graph);
  a.grindStart(8, { x: 2, z: 2 });
  expect(a.probe().grind.filter((v) => v.id === 8)).toHaveLength(1);
  a.grindStop(8);
  expect(a.probe().grind.some((v) => v.id === 8)).toBe(false);
});

test('R17: a grind voice started as a ratchet says so, and a plain piece reusing it is plain again', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  a.unlock();
  a.grindStart(1, { x: 0, z: 5 }, true);
  expect(a.probe().grind.find((v) => v.id === 1)!.ratchet).toBe(true);
  a.grindStop(1);
  for (let id = 2; id < 2 + CONFIG.AUDIO.grindVoices; id++) a.grindStart(id, { x: id, z: 0 });
  expect(a.probe().grind.every((v) => v.ratchet === false)).toBe(true);
});

test('M10: the Husk breath pool holds CONFIG.AUDIO.breathVoices voices, built once; following a Husk makes no nodes', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  a.unlock();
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
  a.unlock();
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
  a.unlock();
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
  a.unlock();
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
  a.unlock();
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

test('T13 carry: stopping a grind voice is final, even inside the 40 ms before a handed-over voice comes back up', () => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  a.unlock();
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
  a.unlock();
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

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
  readonly events: [string, number, number][] = [];
  setValueAtTime(v: number, t: number) { return this.log('setValueAtTime', v, t); }
  setTargetAtTime(v: number, t: number) { return this.log('setTargetAtTime', v, t); }
  linearRampToValueAtTime(v: number, t: number) { return this.log('linearRampToValueAtTime', v, t); }
  exponentialRampToValueAtTime(v: number, t: number) { return this.log('exponentialRampToValueAtTime', v, t); }
  cancelScheduledValues() { return this; }
  private log(method: string, v: number, t: number) {
    this.value = v;
    this.events.push([method, v, t]);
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
  constructor() { built++; lastCtx = this; }
  resume() { return Promise.resolve(); }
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

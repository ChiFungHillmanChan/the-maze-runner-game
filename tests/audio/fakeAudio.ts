// A stand-in AudioContext for the audio tests (moved out of audio.test.ts so storySounds.test.ts shares it).

import { vi } from 'vitest';

// Every node is a proxy whose params remember their last target.

/** An AudioParam whose value is its last target, and which logs every automation call as [method, value, time]. */
export class FakeParam {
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

/** A fake node as a test reads it: any property not set on it is a FakeParam, and `calls` logs its node methods. */
export type FakeNode = Record<string, unknown> & { calls: [string, unknown[]][] };

/** Any property not set on it reads as an AudioParam, except the node methods, which only log their calls. */
export function fakeNode(): object {
  nodes++;
  const calls: [string, unknown[]][] = [];
  const own: Record<string | symbol, unknown> = { calls };
  for (const m of NODE_METHODS) own[m] = (...args: unknown[]) => (calls.push([m, args]), args[0]);
  const node = new Proxy(own, {
    get: (t, k) => (k in t ? t[k] : (t[k] = new FakeParam())),
    set: (t, k, v) => ((t[k] = v), true),
  });
  made.push(node as FakeNode);
  return node;
}

export let built = 0;
export let nodes = 0;
/** Every node made since the last test, in order. */
export let made: FakeNode[] = [];
export let lastCtx: FakeAudioContext;

export class FakeAudioContext {
  state = 'running';
  currentTime = 1;
  sampleRate = 8000;
  destination = fakeNode();
  listener = fakeNode() as Record<string, FakeParam>;
  readonly calls: string[] = [];
  /** Every create* call made on this context, in order: its nodes and its buffers. */
  readonly created: string[] = [];
  constructor() { built++; lastCtx = this; }
  resume() { this.calls.push('resume'); return Promise.resolve(); }
  suspend() { this.calls.push('suspend'); this.state = 'suspended'; return Promise.resolve(); }
  close() { this.calls.push('close'); this.state = 'closed'; return Promise.resolve(); }
  createBuffer(_channels: number, length: number) {
    this.created.push('createBuffer');
    const data = new Float32Array(length);
    return { length, duration: length / this.sampleRate, getChannelData: () => data };
  }
  /** Like the real one's promise form, whatever the bytes: a second of silence, two channels. */
  decodeAudioData(_bytes: ArrayBuffer) {
    return Promise.resolve(this.createBuffer(2, this.sampleRate));
  }
}
for (const f of ['createGain', 'createBiquadFilter', 'createOscillator', 'createBufferSource', 'createPanner', 'createDelay', 'createDynamicsCompressor', 'createChannelMerger', 'createWaveShaper']) {
  (FakeAudioContext.prototype as unknown as Record<string, () => object>)[f] = function (this: FakeAudioContext) {
    this.created.push(f);
    return fakeNode();
  };
}

/**
 * From now on, any `.value` write to `p` that is not one of its own automation calls throws: the param only moves by
 * setTargetAtTime or a ramp. (FakeParam's automation sets `value` itself, so those writes pass.)
 */
export function forbidValueWrites(p: FakeParam): void {
  let v = p.value, inside = false;
  for (const m of ['setValueAtTime', 'setTargetAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime'] as const) {
    const real = (p[m] as (...args: number[]) => FakeParam).bind(p);
    (p as unknown as Record<string, unknown>)[m] = (...args: number[]) => {
      inside = true;
      try {
        return real(...args);
      } finally {
        inside = false;
      }
    };
  }
  Object.defineProperty(p, 'value', {
    get: () => v,
    set: (x: number) => {
      if (!inside) throw new Error('a .value write mid-play');
      v = x;
    },
  });
}

/**
 * unlock(), and the graph's build it puts off to the next task, run now: for a test that wants the graph built. The
 * window in which a one-shot takes a resume still in flight as running (AudioEngine.waking) runs out with it. The
 * timers are faked only around the call, unless the test faked them itself, in which case its other timers due now
 * run too.
 */
export function unlockNow(a: { unlock(): void }): void {
  const faked = vi.isFakeTimers();
  if (!faked) vi.useFakeTimers();
  try {
    a.unlock();
    vi.runOnlyPendingTimers();
  } finally {
    if (!faked) vi.useRealTimers();
  }
}

/** Forgets the nodes and contexts made so far: call it after every test. */
export function resetFake(): void {
  built = 0;
  nodes = 0;
  made = [];
}

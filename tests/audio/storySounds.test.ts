import { afterEach, expect, test, vi } from 'vitest';
import { AudioEngine } from '../../src/audio/audio';
import { STORY_SOUND_LENGTH, playStorySound } from '../../src/audio/storySounds';
import { STORY_SOUNDS, type StorySound } from '../../src/story/ids';
import { FakeAudioContext, FakeParam, fakeNode, lastCtx, made, resetFake, type FakeNode } from './fakeAudio';

afterEach(() => {
  vi.unstubAllGlobals();
  resetFake();
});

/** The sounds the engine already had: story() hands these to its own methods, so playStorySound makes nothing for them. */
const ENGINE_SOUNDS: readonly StorySound[] = ['scream', 'bell', 'horn', 'cageLift', 'doorOpen', 'murmur'];
const OWN_SOUNDS = STORY_SOUNDS.filter((id) => !ENGINE_SOUNDS.includes(id));

const WHEN = 5;
const EPS = 1e-9;

/** Plays one story sound into a fake context and reads what it scheduled. */
function play(id: StorySound, gain?: number) {
  const ctx = new FakeAudioContext();
  const out = fakeNode() as FakeNode;
  const from = made.length;
  const length = gain === undefined ? playStorySound(ctx as unknown as BaseAudioContext, out as unknown as AudioNode, id, WHEN) : playStorySound(ctx as unknown as BaseAudioContext, out as unknown as AudioNode, id, WHEN, gain);
  const mine = made.slice(from).filter((n) => n !== out);
  /** Every time any param is automated at, and the highest value one is sent to. */
  const events: number[] = [];
  let peak = 0;
  /** Every source's end, and the sources that were started with no end. */
  const ends: number[] = [];
  let unstopped = 0;
  let starts = 0;
  for (const n of mine) {
    for (const k of Object.keys(n)) {
      const p = n[k];
      if (!(p instanceof FakeParam)) continue;
      for (const [, v, t] of p.events) {
        events.push(t);
        if (k === 'gain') peak = Math.max(peak, Math.abs(v));
      }
    }
    const stop = n.calls.find(([m]) => m === 'stop');
    for (const [method, args] of n.calls) {
      if (method !== 'start') continue;
      starts++;
      const [at = 0, , duration] = args as number[];
      if (at < WHEN - EPS) events.push(at);
      if (duration !== undefined) ends.push(at + duration);
      else if (stop) ends.push(stop[1][0] as number);
      else unstopped++;
    }
    if (stop) ends.push(stop[1][0] as number);
  }
  return { length, mine, out, events, ends, unstopped, starts, peak };
}

test('STORY_SOUND_LENGTH names a positive length for every StorySound', () => {
  expect(Object.keys(STORY_SOUND_LENGTH).sort()).toEqual([...STORY_SOUNDS].sort());
  for (const id of STORY_SOUNDS) expect(STORY_SOUND_LENGTH[id], id).toBeGreaterThan(0);
});

test('every StorySound schedules nodes that all stop by its STORY_SOUND_LENGTH', () => {
  for (const id of STORY_SOUNDS) {
    const r = play(id);
    if (ENGINE_SOUNDS.includes(id)) {
      expect(r.mine, `${id} is the engine's own`).toHaveLength(0);
      expect(r.length, id).toBe(0);
      continue;
    }
    expect(r.length, id).toBe(STORY_SOUND_LENGTH[id]);
    const end = WHEN + STORY_SOUND_LENGTH[id];
    expect(r.starts, id).toBeGreaterThan(0);
    expect(r.unstopped, `${id}: a source never stops`).toBe(0);
    expect(Math.max(...r.ends), id).toBeLessThanOrEqual(end + EPS);
    expect(Math.max(...r.events), id).toBeLessThanOrEqual(end + EPS);
    expect(Math.min(...r.events), `${id} schedules before it was asked to`).toBeGreaterThanOrEqual(WHEN - EPS);
    expect(r.peak, id).toBeGreaterThan(0);
  }
});

test('chains and breath last the trailer\'s 10 s', () => {
  for (const id of ['chains', 'breath'] as const) {
    expect(STORY_SOUND_LENGTH[id], id).toBe(10);
    const r = play(id);
    expect(r.length, id).toBe(10);
    // It sounds right through, not just at the start: something is still scheduled in the last two seconds.
    expect(Math.max(...r.events), id).toBeGreaterThan(WHEN + 8);
    expect(Math.max(...r.ends), id).toBeGreaterThan(WHEN + 9);
  }
});

test('the gain argument sets the level the sound reaches `out` at', () => {
  for (const id of OWN_SOUNDS) {
    for (const g of [1, 0.4]) {
      const r = play(id, g);
      const bus = r.mine.filter((n) => (n.calls as [string, unknown[]][]).some(([m, args]) => m === 'connect' && args[0] === r.out));
      expect(bus, id).toHaveLength(1);
      expect((bus[0].gain as FakeParam).value, id).toBe(g);
    }
  }
});

test('no story sound drives a gain above 1 at gain 1', () => {
  for (const id of OWN_SOUNDS) expect(play(id).peak, id).toBeLessThanOrEqual(1);
});

// ---- the engine ----

const engine = (): AudioEngine => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  a.unlock();
  lastCtx.currentTime = 2;
  return a;
};

/** The inverse-distance gain a panner gives a listener at (lx, lz): what the Web Audio model does with its own numbers. */
function heard(pan: FakeNode, lx: number, lz: number): number {
  const x = (pan.positionX as FakeParam).value, z = (pan.positionZ as FakeParam).value;
  const d = Math.min(Math.hypot(x - lx, z - lz), pan.maxDistance as number);
  const ref = pan.refDistance as number, roll = pan.rolloffFactor as number;
  return ref / (ref + roll * (Math.max(d, ref) - ref));
}

test('a sound 40 m away is quieter than one 5 m away', () => {
  const a = engine();
  a.setListener(0, 0, 0);
  const panners: FakeNode[] = [];
  for (const at of [{ x: 5, z: 0 }, { x: 40, z: 0 }]) {
    const from = made.length;
    a.story('chains', at);
    const pans = made.slice(from).filter((n) => n.panningModel === 'HRTF');
    expect(pans).toHaveLength(1);
    expect([(pans[0].positionX as FakeParam).value, (pans[0].positionZ as FakeParam).value]).toEqual([at.x, at.z]);
    panners.push(pans[0]);
  }
  const near = heard(panners[0], 0, 0), far = heard(panners[1], 0, 0);
  expect(far).toBeLessThan(near);
  expect(far).toBeLessThan(near / 2);
});

test('a story sound with no place plays in the head, not from a spot', () => {
  const a = engine();
  const from = made.length;
  a.story('flash');
  const mine = made.slice(from);
  expect(mine.length).toBeGreaterThan(0);
  expect(mine.filter((n) => n.panningModel === 'HRTF')).toHaveLength(0);
});

test('the engine\'s own ids go to its existing methods, at the place given, with fixed options', () => {
  const a = engine();
  const at = { x: 12, z: -7 };
  /** The nodes a call makes, and its panners' places. */
  const call = (id: StorySound) => {
    const from = made.length;
    a.story(id, at);
    const mine = made.slice(from);
    const pans = mine.filter((n) => n.panningModel === 'HRTF').map((n) => [(n.positionX as FakeParam).value, (n.positionZ as FakeParam).value]);
    return { mine, pans };
  };
  for (const id of ['scream', 'bell', 'cageLift', 'murmur'] as const) {
    const r = call(id);
    expect(r.mine.length, id).toBeGreaterThan(0);
    expect(r.pans, id).toEqual([[at.x, at.z]]);
  }
  // The scream is the engine's own shriek: two detuned saws through the distortion.
  expect(call('scream').mine.filter((n) => n.type === 'sawtooth')).toHaveLength(2);
  // The horn and the exit door sound everywhere, not from a spot.
  for (const id of ['horn', 'doorOpen'] as const) {
    const r = call(id);
    expect(r.mine.length, id).toBeGreaterThan(0);
    expect(r.pans, id).toEqual([]);
  }
  // With no place given, a spatial one sounds where the listener stands.
  a.setListener(3, 4, 0);
  const from = made.length;
  a.story('bell');
  const pans = made.slice(from).filter((n) => n.panningModel === 'HRTF');
  expect(pans).toHaveLength(1);
  expect([(pans[0].positionX as FakeParam).value, (pans[0].positionZ as FakeParam).value]).toEqual([3, 4]);
});

test('story sounds wait in a suspended context, and nothing throws without WebAudio', () => {
  expect(globalThis.AudioContext).toBeUndefined();
  const none = new AudioEngine();
  expect(() => {
    for (const id of STORY_SOUNDS) none.story(id, { x: 1, z: 1 });
    none.unlock();
    for (const id of STORY_SOUNDS) none.story(id);
    none.hushStory();
  }).not.toThrow();
  const a = engine();
  lastCtx.state = 'suspended';
  const before = made.length;
  for (const id of STORY_SOUNDS) a.story(id, { x: 1, z: 1 });
  expect(made.length).toBe(before);
});

test('the story sounds do not build the shriek curve: that stays for the first scream', () => {
  const a = engine();
  for (const id of OWN_SOUNDS) a.story(id, { x: 2, z: 2 });
  expect(made.filter((n) => n.curve instanceof Float32Array)).toHaveLength(0);
});

test('hushStory fades the story sounds still playing, and silence does too', () => {
  const a = engine();
  /** The gain each story sound plays through, by the panner it feeds. */
  const faders = (): FakeParam[] =>
    made.filter((n) => n.calls.some(([m, args]) => m === 'connect' && (args[0] as FakeNode)?.panningModel === 'HRTF')).map((n) => n.gain as FakeParam);
  a.story('chains', { x: 3, z: 3 });
  a.story('coreHum', { x: 3, z: 3 });
  const before = faders().length;
  expect(before).toBeGreaterThanOrEqual(2);
  const target = (p: FakeParam) => p.events.filter(([m]) => m === 'setTargetAtTime').at(-1);
  expect(faders().every((p) => target(p) === undefined)).toBe(true);
  lastCtx.currentTime = 4;
  a.hushStory();
  const fading = faders().filter((p) => target(p)?.[1] === 0);
  expect(fading.length).toBeGreaterThanOrEqual(2);
  // A sound that has already ended is let alone, and a hush with nothing playing does nothing.
  lastCtx.currentTime = 100;
  const events = faders().reduce((n, p) => n + p.events.length, 0);
  a.hushStory();
  expect(faders().reduce((n, p) => n + p.events.length, 0)).toBe(events);
  // silence() ends them too.
  lastCtx.currentTime = 101;
  a.story('breath', { x: 1, z: 1 });
  a.silence();
  expect(target(faders().at(-1)!)?.[1]).toBe(0);
});

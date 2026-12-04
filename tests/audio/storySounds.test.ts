import { afterEach, expect, test, vi } from 'vitest';
import { AudioEngine } from '../../src/audio/audio';
import { STORY_SOUND_LENGTH, playStorySound } from '../../src/audio/storySounds';
import { STORY_SOUNDS, type StorySound } from '../../src/story/ids';
import { FakeAudioContext, FakeParam, fakeNode, lastCtx, made, resetFake, unlockNow, type FakeNode } from './fakeAudio';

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
  /** When the last gain automation that leaves the sound audible ends: the sound is silent from then on. */
  let silentAt = 0;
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
      if (k === 'gain') {
        const lastAudible = p.events.map(([, v], i) => (v > 0 ? i : -1)).reduce((a, b) => Math.max(a, b), -1);
        if (lastAudible >= 0 && lastAudible + 1 < p.events.length) silentAt = Math.max(silentAt, p.events[lastAudible + 1][2]);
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
  return { length, mine, out, events, ends, unstopped, starts, peak, silentAt };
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
    if (id === 'breath') expect(r.silentAt, 'the breathing is heard to the end').toBeGreaterThan(WHEN + 9.5);
  }
});

test('the glow drones for its 45 s, heard to its last seconds (stage 4)', () => {
  expect(STORY_SOUND_LENGTH.glow).toBe(45);
  const r = play('glow');
  expect(r.length).toBe(45);
  expect(Math.max(...r.ends)).toBeGreaterThan(WHEN + 44);
  expect(r.silentAt, 'it fades out over the last 3 s').toBeGreaterThan(WHEN + 44.9);
  expect(r.peak).toBeLessThanOrEqual(1);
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

test("the exit's shot (stage 6): its own recipe, a crack and a thump, done within 0.6 s", () => {
  expect(OWN_SOUNDS).toContain('shot');
  expect(STORY_SOUND_LENGTH.shot).toBeLessThanOrEqual(0.6);
  const r = play('shot');
  expect(r.length).toBe(STORY_SOUND_LENGTH.shot);
  expect(r.starts).toBeGreaterThanOrEqual(3); // the crack's noise, the thump, the air after
  expect(r.unstopped).toBe(0);
  expect(Math.max(...r.ends)).toBeLessThanOrEqual(WHEN + 0.6 + EPS);
  expect(r.peak).toBeGreaterThan(0.5); // a shot is loud
  expect(r.peak).toBeLessThanOrEqual(1);
  // The crack: a noise source that has stopped within a tenth of a second.
  const sources = r.mine.filter((n) => n.calls.some(([m]) => m === 'start'));
  const crack = sources.find((n) => {
    const [at, , duration] = n.calls.find(([m]) => m === 'start')![1] as number[];
    return duration !== undefined && at === WHEN && duration <= 0.1;
  });
  expect(crack).toBeDefined();
});

// ---- the engine ----

const engine = (): AudioEngine => {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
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

/** The nodes made since `from` that were started, and the times each was told to stop. */
const started = (from: number) =>
  made.slice(from).filter((n) => n.calls.some(([m]) => m === 'start')).map((n) => ({ n, stops: n.calls.filter(([m]) => m === 'stop').map(([, a]) => (a as number[])[0]) }));
/** The gain a story sound plays through: the one node it makes that feeds the master. */
const fadeOf = (a: AudioEngine, from: number): FakeNode => {
  const master = (a as unknown as { g: { master: unknown } }).g.master;
  const fades = made.slice(from).filter((n) => n.calls.some(([m, args]) => m === 'connect' && args[0] === master));
  expect(fades).toHaveLength(1);
  return fades[0];
};
const ended = (n: FakeNode): void => (n.onended as () => void)();
const disconnects = (n: FakeNode): number => n.calls.filter(([m]) => m === 'disconnect').length;
const CUT = 0.2; // MURMUR.cutStop

test('hushStory fades every story sound still playing, stops each of its sources, and lets go of its fade once they end', () => {
  const a = engine();
  // One of the story's own, and the engine's, started through story().
  for (const id of ['chains', 'cageLift', 'bell', 'scream', 'murmur', 'horn', 'doorOpen'] as const) {
    const from = made.length;
    a.story(id);
    const mine = started(from);
    expect(mine.length, id).toBeGreaterThan(0);
    const fade = fadeOf(a, from);
    lastCtx.currentTime = 4;
    a.hushStory();
    // The fade falls to nothing, and no source is left to run on: each is told to stop at the cut time.
    const falls = (fade.gain as FakeParam).events.filter(([m]) => m === 'setTargetAtTime').at(-1);
    expect(falls?.[1], id).toBe(0);
    expect(falls?.[2], id).toBe(4);
    for (const { n, stops } of started(from)) expect(stops.at(-1), `${id}: ${String(n.type)}`).toBeCloseTo(4 + CUT, 9);
    // The fade stays until the last source has ended, so the fade-out is heard; then it is let go.
    expect(disconnects(fade), id).toBe(0);
    for (const { n } of mine) ended(n);
    expect(disconnects(fade), id).toBe(1);
    lastCtx.currentTime = 2;
  }
});

test('hushStory leaves the game\'s own plays of the engine\'s sounds alone', () => {
  const a = engine();
  const from = made.length;
  a.cageLift({ x: 1, z: 1 }, 8);
  a.bell({ x: 1, z: 1 });
  const own = started(from);
  const before = own.map(({ stops }) => stops.length);
  a.story('chains');
  lastCtx.currentTime = 3;
  a.hushStory();
  expect(own.map(({ n }) => n.calls.filter(([m]) => m === 'stop').length)).toEqual(before);
});

test('a story sound whose sources have all ended is forgotten: a later hushStory touches nothing', () => {
  const a = engine();
  const from = made.length;
  a.story('timber', { x: 1, z: 1 });
  const mine = started(from);
  const stopCalls = () => mine.reduce((sum, { n }) => sum + n.calls.filter(([m]) => m === 'stop').length, 0);
  const before = stopCalls();
  for (const { n } of mine) ended(n);
  lastCtx.currentTime = 3;
  a.hushStory();
  expect(stopCalls()).toBe(before);
  expect((a as unknown as { storyVoices: unknown[] }).storyVoices).toHaveLength(0);
});

test('silence() ends the story sounds too', () => {
  const a = engine();
  const from = made.length;
  a.story('breath');
  const mine = started(from);
  lastCtx.currentTime = 5;
  a.silence();
  for (const { stops } of started(from)) expect(stops.at(-1)).toBeCloseTo(5 + CUT, 9);
});

test("beta 15d: night 2's ten things waking, ten muffled sounds in turn under a low-pass, done by its 7 s", () => {
  expect(OWN_SOUNDS).toContain('stir');
  const r = play('stir');
  expect(r.length).toBe(7);
  expect(r.starts).toBeGreaterThanOrEqual(10);
  expect(r.unstopped).toBe(0);
  expect(r.peak).toBeLessThanOrEqual(1);
});

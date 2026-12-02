import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { AudioEngine, STEP_FALLOFF, STEP_LEVEL } from '../../src/audio/audio';
import { Soundscape } from '../../src/audio/soundscape';
import { STEP_FILES } from '../../src/audio/stepFiles';
import { CONFIG } from '../../src/config';
import { BaseLife, Nearest } from '../../src/game/baseLife';
import { goatInto } from '../../src/render/animals';
import type { Surface } from '../../src/render/base/pure/surface';
import { FakeAudioContext, FakeParam, lastCtx, made, resetFake, unlockNow, type FakeNode } from './fakeAudio';

// The footsteps (base detail part 4, §4.1; plan Task 8): five recorded takes for each ground a foot can stand on, played
// by AudioEngine.step, which falls back to today's step made in code (footstep) until a ground's takes have decoded.

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  resetFake();
});

const SURFACES: readonly Surface[] = ['grass', 'dirt', 'soil', 'plank', 'stone'];

/** An engine on the fake context, its graph built, with five takes set for every ground (or for none), and the takes. */
function engine(withTakes = true): { a: AudioEngine; takes: Record<Surface, AudioBuffer[]> } {
  vi.stubGlobal('AudioContext', FakeAudioContext);
  const a = new AudioEngine();
  unlockNow(a);
  const takes = {} as Record<Surface, AudioBuffer[]>;
  for (const s of SURFACES) {
    takes[s] = [0, 1, 2, 3, 4].map(() => lastCtx.createBuffer(1, 2000) as unknown as AudioBuffer);
    if (withTakes) a.setSteps(s, takes[s]);
  }
  return { a, takes };
}

/** The nodes `play` made. */
function during(play: () => void): FakeNode[] {
  const from = made.length;
  play();
  return made.slice(from);
}

const param = (n: FakeNode, k: string): FakeParam => n[k] as FakeParam;
const calls = (n: FakeNode, method: string): unknown[][] => n.calls.filter(([m]) => m === method).map(([, args]) => args);
/** The node `n` feeds (its one connect). */
const feeds = (n: FakeNode): unknown => {
  const to = calls(n, 'connect');
  expect(to).toHaveLength(1);
  return to[0][0];
};
const masterOf = (a: AudioEngine): unknown => (a as unknown as { g: { master: unknown } }).g.master;
/** The recorded source a step played (one of `takes`), and the gain it plays through. */
function played(nodes: FakeNode[], takes: readonly AudioBuffer[]): { src: FakeNode; out: FakeNode } {
  const srcs = nodes.filter((n) => takes.includes(n.buffer as AudioBuffer));
  expect(srcs).toHaveLength(1);
  const out = nodes.find((n) => n === feeds(srcs[0]))!;
  expect(out).toBeDefined();
  return { src: srcs[0], out };
}

test('each surface has five files', () => {
  expect(Object.keys(STEP_FILES).sort()).toEqual([...SURFACES].sort());
  for (const s of SURFACES) {
    expect(STEP_FILES[s], s).toHaveLength(5);
    STEP_FILES[s].forEach((url, i) => expect(url).toMatch(new RegExp(`${s}-${i + 1}\\.m4a`)));
  }
  // On disk: the 25 takes and nothing else, each a small mono AAC file. Each is over Vite's 4 KB inline limit, so the build
  // emits it as a file of its own (fetched once armed) rather than a data URL in the page's code.
  const dir = join('src', 'audio', 'sfx', 'steps');
  expect(readdirSync(dir).sort()).toEqual(SURFACES.flatMap((s) => [1, 2, 3, 4, 5].map((k) => `${s}-${k}.m4a`)).sort());
  for (const name of readdirSync(dir)) {
    const size = statSync(join(dir, name)).size;
    expect(size, name).toBeGreaterThan(4096);
    expect(size, name).toBeLessThan(16_000);
  }
});

test("with samples set, a step plays one of its surface's, panned where it is; the player's has no panner", () => {
  const { a, takes } = engine();
  lastCtx.currentTime = 3;
  // Someone's step, where their foot fell: one take of the ground's, once, through its level and a panner there.
  const theirs = during(() => a.step('stone', { x: 4, z: -7 }, false));
  const { src, out } = played(theirs, takes.stone);
  expect(src.loop).not.toBe(true);
  expect(param(src, 'playbackRate').value).toBe(1);
  expect(calls(src, 'start')).toEqual([[3]]);
  expect(param(out, 'gain').value).toBeCloseTo(STEP_LEVEL, 9);
  const pans = theirs.filter((n) => n.panningModel === 'HRTF');
  expect(pans).toHaveLength(1);
  expect(feeds(out)).toBe(pans[0]);
  expect([param(pans[0], 'positionX').value, param(pans[0], 'positionZ').value]).toEqual([4, -7]);
  expect([pans[0].refDistance, pans[0].rolloffFactor]).toEqual([2, 1.4]);
  expect(STEP_FALLOFF).toEqual({ ref: 2, rolloff: 1.4 });
  expect(feeds(pans[0])).toBe(masterOf(a));
  expect(theirs.filter((n) => n.type === 'sine' || n.loop === true)).toEqual([]); // nothing of the step made in code
  // Yours: the same, on the listener, with no panner.
  const yours = during(() => a.step('grass', null, false));
  const mine = played(yours, takes.grass);
  expect(yours.some((n) => n.panningModel === 'HRTF')).toBe(false);
  expect(feeds(mine.out)).toBe(masterOf(a));
  // Step after step, never the same take twice running, and the ground's takes in turn.
  const picks: number[] = [];
  for (let i = 0; i < 40; i++) picks.push(takes.plank.indexOf(played(during(() => a.step('plank', null, false)), takes.plank).src.buffer as AudioBuffer));
  for (let i = 1; i < picks.length; i++) expect(picks[i], `step ${i}`).not.toBe(picks[i - 1]);
  expect(new Set(picks).size).toBeGreaterThanOrEqual(3);
});

test('before samples decode, the synthesised step plays', () => {
  const { a: bare } = engine(false);
  /** What `play` asked the context to make, in order. */
  const createdBy = (play: () => void): string[] => {
    const from = lastCtx.created.length;
    play();
    return lastCtx.created.slice(from);
  };
  // On the listener: footstep itself, nothing more and nothing placed.
  const synth = createdBy(() => bare.footstep(true, 0.5));
  expect(synth).toContain('createOscillator');
  expect(createdBy(() => bare.step('grass', null, true, 0.5))).toEqual(synth);
  // Someone's: the same step, placed where their foot fell, as softly and as briskly as asked.
  const theirs = during(() => bare.step('dirt', { x: 3, z: 1 }, true, 0.5));
  const pans = theirs.filter((n) => n.panningModel === 'HRTF');
  expect(pans).toHaveLength(1);
  expect([param(pans[0], 'positionX').value, param(pans[0], 'positionZ').value]).toEqual([3, 1]);
  expect([pans[0].refDistance, pans[0].rolloffFactor]).toEqual([2, 1.4]);
  const place = theirs.filter((n) => calls(n, 'connect').some(([to]) => to === pans[0]));
  expect(place).toHaveLength(1); // the gain footstep builds on for this call, in place of the master
  expect(param(place[0], 'gain').value).toBe(1);
  const envs = theirs.filter((n) => calls(n, 'connect').some(([to]) => to === place[0]));
  expect(envs).toHaveLength(2); // the grit's envelope and the heel's
  const peaks = envs.map((n) => Math.max(...param(n, 'gain').events.map(([, v]) => v))).sort((x, y) => x - y);
  expect(peaks[0]).toBeCloseTo(0.14 * 0.5, 9); // footstep's sprint grit, at the volume asked
  expect(peaks[1]).toBeCloseTo(0.16 * 0.5, 9); // and its heel
  expect(theirs.filter((n) => n.type === 'sine')).toHaveLength(1);
  // Takes set for one ground leave the others on the step made in code; none set again goes back to it.
  const { a, takes } = engine(false);
  a.setSteps('grass', takes.grass);
  expect(during(() => a.step('soil', null, false)).some((n) => n.type === 'sine')).toBe(true);
  expect(during(() => a.step('grass', null, false)).some((n) => n.type === 'sine')).toBe(false);
  a.setSteps('grass', []);
  expect(during(() => a.step('grass', null, false)).some((n) => n.type === 'sine')).toBe(true);
});

test('running plays louder and a touch higher', () => {
  const { a, takes } = engine();
  const walk = played(during(() => a.step('plank', null, false)), takes.plank);
  const run = played(during(() => a.step('plank', null, true)), takes.plank);
  expect(param(run.out, 'gain').value / param(walk.out, 'gain').value).toBeCloseTo(1.25, 9);
  expect(param(walk.src, 'playbackRate').value).toBe(1);
  expect(param(run.src, 'playbackRate').value).toBeCloseTo(1.06, 9);
  // A rate asked for goes on top (a goat's hoof: the dirt step, higher and soft).
  const hoof = played(during(() => a.step('dirt', { x: 0, z: 0 }, false, 0.3, 1.6)), takes.dirt);
  expect(param(hoof.src, 'playbackRate').value).toBeCloseTo(1.6, 9);
  expect(param(hoof.out, 'gain').value).toBeCloseTo(STEP_LEVEL * 0.3, 9);
});

test('crouched plays at CROUCH.stepVolume', () => {
  const { a, takes } = engine();
  const C = CONFIG.CROUCH;
  expect(C.stepVolume).toBeGreaterThan(0);
  expect(C.stepVolume).toBeLessThan(1);
  const soft = played(during(() => a.step('soil', null, false, C.stepVolume)), takes.soil);
  expect(param(soft.out, 'gain').value).toBeCloseTo(STEP_LEVEL * C.stepVolume, 9);
  // A volume past 0..1 is held to it.
  expect(param(played(during(() => a.step('soil', null, false, 3)), takes.soil).out, 'gain').value).toBeCloseTo(STEP_LEVEL, 9);
});

test("a story's hush cuts a step sample", () => {
  // Every step source is logged as the story's own are (sourceLog): a step played while a story sound starts (here a
  // stand-in for the story's scream that steps instead) is the story's to cut, as the synth's sources are.
  const { a, takes } = engine();
  const self = a as unknown as { scream: (pos: { x: number; z: number }) => void };
  self.scream = (pos) => a.step('grass', pos, false);
  const nodes = during(() => a.story('scream', { x: 2, z: 2 }));
  const { src } = played(nodes, takes.grass);
  const t = lastCtx.currentTime;
  a.hushStory();
  expect(calls(src, 'stop').map(([at]) => at)).toContain(t + 0.2); // MURMUR.cutStop
  // And the step made in code, before a ground's takes decode, likewise.
  const { a: bare } = engine(false);
  (bare as unknown as typeof self).scream = (pos) => bare.step('soil', pos, false);
  const synth = during(() => bare.story('scream', { x: 2, z: 2 })).filter((n) => n.type === 'sine' || n.loop === true);
  expect(synth).toHaveLength(2);
  const at = lastCtx.currentTime;
  bare.hushStory();
  for (const s of synth) expect(calls(s, 'stop').map(([x]) => x)).toContain(at + 0.2);
});

/** `fn`'s text as it runs, its comments taken out. */
const codeOf = (fn: unknown): string => String(fn).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
/** What makes an object in a function's own text (tests/render/footfall's reading): a spy cannot see `new` or a literal. */
const ALLOCATES: readonly (readonly [string, RegExp])[] = [
  ['new', /\bnew\s/],
  ['an array literal', /(?:^|[=(,:?[!&|]|\breturn|\bconst|\blet)\s*\[/m],
  ['an object literal', /(?:[=(,:?[]|\breturn)\s*\{/],
  ['a closure', /=>|\bfunction\b(?!\s+\w+\s*\()/],
  ['a spread', /\.\.\./],
  ['a template string', /`/],
  ['an iterator', /\bfor\s*\([^;)]*\bof\b/],
  ['an allocating call', /\.(?:map|filter|slice|concat|forEach|reduce|flat|flatMap|entries|keys|values|sort|clone)\(|\bArray\.from\b|\bObject\.(?:keys|values|entries|assign)\b/],
];

test('the steps a frame hears are picked making nothing', () => {
  // Read for what makes an object: what runs each frame to pick the steps heard (yours on the timer or the feet, the
  // people's nearest, the goat's hooves, and the slots they are ranked in), not the engine's step, whose nodes are the
  // sound itself. The new code measures distance without Math.hypot (its arguments; tests/render/base/surface's rule).
  const own = (proto: object, name: string): unknown => (proto as Record<string, unknown>)[name];
  const read: [string, unknown][] = [
    ['Soundscape.footsteps', own(Soundscape.prototype, 'footsteps')], ['Soundscape.yourFeet', own(Soundscape.prototype, 'yourFeet')],
    ['BaseLife.footsteps', BaseLife.prototype.footsteps], ['BaseLife.hooves', own(BaseLife.prototype, 'hooves')],
    ['Nearest.offer', Nearest.prototype.offer], ['Nearest.clear', Nearest.prototype.clear], ['goatInto', goatInto],
  ];
  for (const [name, fn] of read) {
    const text = codeOf(fn);
    expect(text.length, name).toBeGreaterThan(20);
    for (const [what, re] of ALLOCATES) expect(re.test(text), `${name} makes ${what}`).toBe(false);
    if (name !== 'Soundscape.footsteps') expect(/\bhypot\b/.test(text), `${name} calls Math.hypot`).toBe(false); // the timer's speed reads as it always has
  }
});

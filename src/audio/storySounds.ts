import type { StorySound } from '../story/ids';

// The story's own sounds (Phase 4), synthesised: none of them is an audio file (the story's scream cue is the Husks'
// scream, AudioEngine.scream, which plays a recorded roar once the roars have loaded).
// Each is a one-shot that builds its nodes, schedules them to stop by its length and lets them go. AudioEngine.story()
// places them, fades them with distance and cuts them off; this file only makes them. Cosmetic, so Math.random is allowed.

/**
 * The engine's own sounds, which story() hands to the methods the game already has, with these fixed options (a scene
 * cue carries no options): a scream's cue, how long a cage lift runs, and whose murmur this is and how many lines it says.
 */
export const STORY_ENGINE = {
  scream: { delay: 0, pitch: 1, length: 1.6 },
  cageLiftSeconds: 8,
  murmur: { voice: 0x9e3779b9, lines: 2 },
} as const;

/** Seconds each StorySound sounds for: every node it schedules has stopped by then. The engine's own are its nominal length. */
export const STORY_SOUND_LENGTH: Record<StorySound, number> = {
  // The story's own.
  chains: 10, breath: 10, hatch: 3.5, flash: 1.6, cry: 3.1, slab: 3.2, fire: 3, blaze: 6, burn: 3.5, coreHum: 8, timber: 1.5,
  crowd: 6, swing: 1, glow: 45, shot: 0.5, stir: 7, liftDoors: 1.5,
  // The engine's own, at the options above.
  scream: STORY_ENGINE.scream.length, bell: 7.3, horn: 8.5, cageLift: STORY_ENGINE.cageLiftSeconds + 1, doorOpen: 3, murmur: 2,
};

/** The sounds the engine already had: playStorySound makes nothing for these, and story() plays them through the engine's methods. */
export const ENGINE_SOUNDS: ReadonlySet<StorySound> = new Set<StorySound>(['scream', 'bell', 'horn', 'cageLift', 'doorOpen', 'murmur']);

/**
 * Plays the story sound `id` into `out` from audio time `when`, at `gain` (1 is the sound's own level), and returns its
 * length in seconds. Every source it starts is also pushed onto `sources`, so a caller can stop them early. A sound the
 * engine already had (scream, bell, horn, cageLift, doorOpen, murmur) is the engine's to play: this makes nothing for
 * it and returns 0.
 */
export function playStorySound(
  ctx: BaseAudioContext, out: AudioNode, id: StorySound, when: number, gain = 1, sources: AudioScheduledSourceNode[] = [],
): number {
  if (ENGINE_SOUNDS.has(id)) return 0;
  const len = STORY_SOUND_LENGTH[id];
  const { white, brown } = noiseFor(ctx);
  const bus = mix(ctx, gain, out);
  SOUNDS[id as OwnSound]({ ctx, bus, at: when, len, white, brown, sources });
  return len;
}

// ---- building blocks ----

type OwnSound = Exclude<StorySound, 'scream' | 'bell' | 'horn' | 'cageLift' | 'doorOpen' | 'murmur'>;

/** What one sound is built from: where it goes, when it starts, how long it lasts, and the noise to cut from. */
interface Rig {
  ctx: BaseAudioContext;
  bus: GainNode;
  at: number;
  len: number;
  white: AudioBuffer;
  brown: AudioBuffer;
  /** Every source started, so the caller can stop them early. */
  sources: AudioScheduledSourceNode[];
}

const noiseMemo = new WeakMap<BaseAudioContext, { white: AudioBuffer; brown: AudioBuffer }>();

/** Looping noise for this context, made at the first story sound and kept: white is flat; brown is mostly low rumble. */
function noiseFor(ctx: BaseAudioContext): { white: AudioBuffer; brown: AudioBuffer } {
  let n = noiseMemo.get(ctx);
  if (!n) {
    const make = (seconds: number, brown: boolean): AudioBuffer => {
      const buf = ctx.createBuffer(1, Math.round(seconds * ctx.sampleRate), ctx.sampleRate);
      const d = buf.getChannelData(0);
      let b = 0, peak = 0;
      for (let i = 0; i < d.length; i++) {
        const w = Math.random() * 2 - 1;
        d[i] = brown ? (b = (b + 0.02 * w) / 1.02) : w;
      }
      if (brown) {
        // Ends matched and mean removed, so it loops without a click.
        const drift = d[d.length - 1] - d[0];
        let mean = 0;
        for (let i = 0; i < d.length; i++) mean += d[i] -= (drift * i) / (d.length - 1);
        mean /= d.length;
        for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs((d[i] -= mean)));
        for (let i = 0; i < d.length; i++) d[i] *= 0.9 / (peak || 1);
      }
      return buf;
    };
    noiseMemo.set(ctx, (n = { white: make(2, false), brown: make(4, true) }));
  }
  return n;
}

function mix(ctx: BaseAudioContext, v: number, to?: AudioNode): GainNode {
  const n = ctx.createGain();
  n.gain.value = v;
  if (to) n.connect(to);
  return n;
}

function band(ctx: BaseAudioContext, type: BiquadFilterType, freq: number, q = 0.707): BiquadFilterNode {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  return f;
}

/** Connects the nodes in order, and returns the first: where a source plugs into the chain. */
function link(first: AudioNode, ...rest: AudioNode[]): AudioNode {
  let tail = first;
  for (const n of rest) {
    tail.connect(n);
    tail = n;
  }
  return first;
}

/** Noise looping into `to` from `from` to `until` s after the start, read from a random place in the buffer. */
function noise(r: Rig, buf: AudioBuffer, to: AudioNode, from = 0, until = r.len, rate = 1): AudioBufferSourceNode {
  const s = r.ctx.createBufferSource();
  s.buffer = buf;
  s.loop = true;
  s.playbackRate.value = rate;
  s.connect(to);
  s.start(r.at + from, Math.random() * (buf.duration - 0.01), until - from);
  r.sources.push(s);
  return s;
}

/** An oscillator into `to` from `from` to `until` s after the start. */
function tone(r: Rig, type: OscillatorType, freq: number, to: AudioNode, from = 0, until = r.len): OscillatorNode {
  const o = r.ctx.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  o.connect(to);
  o.start(r.at + from);
  o.stop(r.at + until);
  r.sources.push(o);
  return o;
}

/** A slow wobble (an LFO) of `depth` on `param`, running `from` to `until` s after the start. */
function wobble(r: Rig, rate: number, depth: number, param: AudioParam, from = 0, until = r.len): void {
  const lfo = r.ctx.createOscillator();
  lfo.frequency.value = rate;
  const scale = mix(r.ctx, depth);
  lfo.connect(scale);
  scale.connect(param);
  lfo.start(r.at + from);
  lfo.stop(r.at + until);
  r.sources.push(lfo);
}

/** A gain that is silent, swells to `peak` over `attack` s, holds, and is silent again over the last `release` s of `from`..`until`. */
function swell(r: Rig, peak: number, attack: number, release: number, from = 0, until = r.len, to: AudioNode = r.bus): GainNode {
  const g = mix(r.ctx, 0, to), p = g.gain, a = r.at + from, b = r.at + until;
  p.setValueAtTime(0, a);
  p.linearRampToValueAtTime(peak, a + attack);
  p.setValueAtTime(peak, b - release);
  p.linearRampToValueAtTime(0, b);
  return g;
}

/** A spike on `p` at `t`: up to `peak` over `attack` s, then a decay with time constant `tau`. */
function blip(p: AudioParam, t: number, peak: number, attack: number, tau: number): void {
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(peak, t + attack);
  p.setTargetAtTime(0, t + attack, tau);
}

/** Pops of burning wood from `from` to `until` s, `rateFrom` a second thickening to `rateTo`, each up to `peak`, in a band at `centre` Hz. */
function crackle(r: Rig, from: number, until: number, rateFrom: number, rateTo: number, peak: number, centre: number): void {
  const pops = mix(r.ctx, 0, r.bus);
  noise(r, r.white, link(band(r.ctx, 'highpass', 1200), band(r.ctx, 'bandpass', centre, 0.8), pops), from, until);
  // Exponential gaps between pops, the rate moving from rateFrom to rateTo as the time passes.
  let t = from;
  while ((t += -Math.log(1 - Math.random()) / (rateFrom + ((rateTo - rateFrom) * (t - from)) / (until - from))) < until - 0.1) {
    blip(pops.gain, r.at + t, peak * (0.3 + 0.7 * Math.random()), 0.001, 0.004 + 0.012 * Math.random());
  }
}

type Voice = (r: Rig) => void;

// ---- the sounds ----

/**
 * Chains grinding (10 s, the trailer's): a low strained rumble that judders as the load shifts, under links knocking
 * against each other at uneven gaps, in three ringing pitches.
 */
const chains: Voice = (r) => {
  const body = mix(r.ctx, 0.6);
  noise(r, r.brown, link(band(r.ctx, 'lowpass', 220), body));
  wobble(r, 2.3, 0.25, body.gain);
  body.connect(swell(r, 0.3, 0.6, 1.2));
  // The links: noise knocks, and three iron rings struck in turn, from 0.4 s to 1 s before the end.
  const knock = mix(r.ctx, 0, r.bus);
  noise(r, r.white, link(band(r.ctx, 'bandpass', 2600, 2.5), knock), 0.4, r.len - 1);
  const rings = [2100, 3090, 4370].map((f) => {
    const env = mix(r.ctx, 0, r.bus);
    tone(r, 'sine', f, env, 0.4, r.len - 0.8);
    return env;
  });
  let t = 0.4, k = 0;
  while ((t += 0.12 + Math.random() * 0.55) < r.len - 1.1) {
    blip(knock.gain, r.at + t, 0.12 + Math.random() * 0.1, 0.002, 0.012);
    blip(rings[k++ % 3].gain, r.at + t, 0.03 + Math.random() * 0.03, 0.002, 0.035 + Math.random() * 0.04);
  }
};

/**
 * Held breathing (10 s): three breaths, each a little quicker, the band of air opening on the way in and closing on
 * the way out, with a hitch between.
 */
const breath: Voice = (r) => {
  const air = band(r.ctx, 'bandpass', 600, 0.9);
  const env = mix(r.ctx, 0, r.bus);
  noise(r, r.white, link(air, band(r.ctx, 'lowpass', 1500), env));
  wobble(r, 5, 0.012, env.gain);
  env.gain.setValueAtTime(0, r.at);
  let c = 0;
  for (const period of [3.8, 3.3, 2.9]) {
    const t = r.at + c;
    air.frequency.setValueAtTime(500, t);
    air.frequency.linearRampToValueAtTime(900, t + 0.28 * period);
    air.frequency.linearRampToValueAtTime(450, t + 0.92 * period);
    env.gain.linearRampToValueAtTime(0.16, t + 0.28 * period); // in
    env.gain.linearRampToValueAtTime(0.02, t + 0.34 * period); // the hitch
    env.gain.linearRampToValueAtTime(0.2, t + 0.46 * period); // out
    env.gain.linearRampToValueAtTime(0, t + 0.92 * period);
    c += period;
  }
  env.gain.setValueAtTime(0, r.at + r.len);
};

/** The hatch sliding (3.5 s): a clunk as it lets go, stone grinding along its rails with a thin squeal, a heavy thud as it stops. */
const hatch: Voice = (r) => {
  const knock = mix(r.ctx, 0, r.bus);
  const clunk = tone(r, 'sine', 90, knock, 0, 0.5);
  clunk.frequency.setValueAtTime(90, r.at);
  clunk.frequency.exponentialRampToValueAtTime(45, r.at + 0.15);
  blip(knock.gain, r.at, 0.5, 0.004, 0.05);
  const grit = band(r.ctx, 'lowpass', 160);
  noise(r, r.brown, link(grit, swell(r, 0.35, 0.3, 0.4, 0.15, 3)), 0.15, 3);
  grit.frequency.setValueAtTime(160, r.at + 0.15);
  grit.frequency.linearRampToValueAtTime(420, r.at + 1.4);
  grit.frequency.linearRampToValueAtTime(200, r.at + 3);
  tone(r, 'sawtooth', 41, link(band(r.ctx, 'lowpass', 120), swell(r, 0.14, 0.3, 0.4, 0.15, 3)), 0.15, 3);
  const squeal = tone(r, 'triangle', 1100, swell(r, 0.025, 0.4, 0.5, 0.3, 2.8), 0.3, 2.8);
  squeal.frequency.setValueAtTime(1100, r.at + 0.3);
  squeal.frequency.linearRampToValueAtTime(1500, r.at + 2.8);
  wobble(r, 6, 40, squeal.frequency, 0.3, 2.8);
  noise(r, r.white, link(band(r.ctx, 'bandpass', 2400, 1.5), swell(r, 0.05, 0.4, 0.5, 0.3, 2.8)), 0.3, 2.8);
  const stop = mix(r.ctx, 0, r.bus);
  const thud = tone(r, 'sine', 70, stop, 3.05, 3.5);
  thud.frequency.setValueAtTime(70, r.at + 3.05);
  thud.frequency.exponentialRampToValueAtTime(34, r.at + 3.35);
  blip(stop.gain, r.at + 3.05, 0.55, 0.005, 0.1);
};

/** A memory flash (1.6 s): air drawn in, then a bright glassy strike that rings down in beating pairs. */
const flash: Voice = (r) => {
  const draw = mix(r.ctx, 0, r.bus);
  noise(r, r.white, link(band(r.ctx, 'highpass', 3000), draw), 0, 0.55);
  draw.gain.setValueAtTime(0, r.at);
  draw.gain.linearRampToValueAtTime(0.1, r.at + 0.5);
  draw.gain.setValueAtTime(0, r.at + 0.55);
  const ring = swell(r, 1, 0.01, 0.3, 0.5, r.len);
  [660, 990, 1320, 1980, 2640].forEach((f, i) => {
    for (const beat of [0, 1.3 + i * 0.4]) {
      const env = mix(r.ctx, 0, ring);
      tone(r, i % 2 ? 'triangle' : 'sine', f + beat, env, 0.5);
      blip(env.gain, r.at + 0.5, 0.09 / (1 + i * 0.4), 0.006, 0.22);
    }
  });
};

/**
 * A far cry (3.1 s): one voice calling out of the distance, climbing, sagging and giving out, soft through a muffle,
 * with two echoes off far walls after it.
 */
const cry: Voice = (r) => {
  const voice = swell(r, 0.2, 0.12, 0.3, 0, 2);
  const mouth = band(r.ctx, 'lowpass', 1400);
  const saw = tone(r, 'sawtooth', 380, mouth, 0, 2.05);
  saw.frequency.setValueAtTime(380, r.at);
  saw.frequency.exponentialRampToValueAtTime(560, r.at + 0.5);
  saw.frequency.exponentialRampToValueAtTime(430, r.at + 1.4);
  saw.frequency.exponentialRampToValueAtTime(300, r.at + 2);
  wobble(r, 5.5, 12, saw.detune, 0, 2.05);
  const throat = mix(r.ctx, 1, voice);
  mouth.connect(band(r.ctx, 'bandpass', 800, 3)).connect(throat);
  mouth.connect(band(r.ctx, 'bandpass', 1500, 5)).connect(mix(r.ctx, 0.6, voice));
  noise(r, r.white, link(band(r.ctx, 'bandpass', 1800, 1.1), mix(r.ctx, 0.03, voice)), 0, 2.05);
  for (const [delay, level] of [[0.45, 0.3], [0.95, 0.14]]) {
    const echo = r.ctx.createDelay(2);
    echo.delayTime.value = delay;
    voice.connect(echo).connect(mix(r.ctx, level, r.bus));
  }
};

/** Stone dragging (3.2 s): a deep grind that catches and lets go, a rasp of grit over it, and the thump as it settles. */
const slab: Voice = (r) => {
  const body = mix(r.ctx, 0.9);
  noise(r, r.brown, link(band(r.ctx, 'lowpass', 260), body), 0, 2.9);
  wobble(r, 4.5, 0.35, body.gain, 0, 2.9);
  body.connect(swell(r, 0.4, 0.3, 0.4, 0, 2.9));
  tone(r, 'sawtooth', 34, link(band(r.ctx, 'lowpass', 90), swell(r, 0.12, 0.3, 0.4, 0, 2.9)), 0, 2.9);
  const grit = mix(r.ctx, 0.5);
  noise(r, r.white, link(band(r.ctx, 'bandpass', 700, 2.2), grit, swell(r, 0.06, 0.3, 0.4, 0, 2.9)), 0, 2.9);
  wobble(r, 9, 0.4, grit.gain, 0, 2.9);
  const set = mix(r.ctx, 0, r.bus);
  const thump = tone(r, 'sine', 55, set, 2.9, r.len);
  thump.frequency.setValueAtTime(55, r.at + 2.9);
  thump.frequency.exponentialRampToValueAtTime(30, r.at + 3.2);
  blip(set.gain, r.at + 2.9, 0.5, 0.006, 0.09);
};

/** Fire catching (3 s): a few pops, a soft low whoomp as the flame takes, then the crackle thickening. */
const fire: Voice = (r) => {
  const whoomp = band(r.ctx, 'lowpass', 200);
  noise(r, r.brown, link(whoomp, swell(r, 0.3, 0.3, 0.9, 0.4, 2.6)), 0.4, 2.6);
  whoomp.frequency.setValueAtTime(200, r.at + 0.4);
  whoomp.frequency.linearRampToValueAtTime(900, r.at + 0.9);
  whoomp.frequency.linearRampToValueAtTime(300, r.at + 2.6);
  noise(r, r.white, link(band(r.ctx, 'highpass', 4000), swell(r, 0.05, 1.2, 0.6, 0.4, 2.9)), 0.4, 2.9);
  crackle(r, 0.05, 2.85, 3, 25, 0.28, 2600);
};

/** A blaze (6 s): a roar that builds and gusts, with the crackle dense through it. */
const blaze: Voice = (r) => {
  const roar = mix(r.ctx, 0.8);
  noise(r, r.brown, link(band(r.ctx, 'lowpass', 700), roar));
  wobble(r, 0.4, 0.2, roar.gain);
  wobble(r, 0.9, 0.12, roar.gain);
  roar.connect(swell(r, 0.4, 1.2, 1.5));
  noise(r, r.white, link(band(r.ctx, 'bandpass', 1200, 0.6), swell(r, 0.11, 1.5, 1.5)));
  crackle(r, 0, r.len - 0.2, 20, 40, 0.3, 2200);
};

/**
 * A Husk burning (3.5 s): a thin wail that climbs and gives out, rasped with breath, in the crackle and the roar of the
 * fire round it. It is not the Husks' scream: that is the engine's.
 */
const burn: Voice = (r) => {
  const wail = swell(r, 0.16, 0.05, 1.2, 0, 3.2);
  const saw = tone(r, 'sawtooth', 480, link(band(r.ctx, 'lowpass', 2200), band(r.ctx, 'bandpass', 900, 4), wail), 0, 3.25);
  saw.frequency.setValueAtTime(480, r.at);
  saw.frequency.exponentialRampToValueAtTime(700, r.at + 0.5);
  saw.frequency.exponentialRampToValueAtTime(240, r.at + 3);
  wobble(r, 8, 110, saw.detune, 0, 3.25);
  noise(r, r.white, link(band(r.ctx, 'bandpass', 1800, 1.1), mix(r.ctx, 0.5, wail)), 0, 3.2);
  noise(r, r.brown, link(band(r.ctx, 'lowpass', 500), swell(r, 0.12, 0.5, 0.8)));
  crackle(r, 0, r.len - 0.2, 20, 20, 0.25, 2400);
};

/** The core humming (8 s): a low chord whose two lowest notes beat against each other, a faint shimmer high above, breathing slowly. */
const coreHum: Voice = (r) => {
  const body = mix(r.ctx, 1);
  for (const [f, level] of [[55, 0.5], [110.5, 0.3], [165, 0.12]]) tone(r, 'sine', f, mix(r.ctx, level, body));
  tone(r, 'sawtooth', 55.3, link(band(r.ctx, 'lowpass', 200), mix(r.ctx, 0.15, body)));
  const shimmer = mix(r.ctx, 0.02, body);
  for (const f of [880, 1318]) tone(r, 'sine', f, shimmer);
  wobble(r, 0.5, 0.015, shimmer.gain);
  wobble(r, 0.35, 0.2, body.gain);
  body.connect(swell(r, 0.22, 2.5, 2.5));
};

/** Timber thudding (1.5 s): three hollow knocks of wood on wood, a little apart and not quite alike. */
const timber: Voice = (r) => {
  const knock = mix(r.ctx, 0, r.bus);
  const tap = mix(r.ctx, 0, r.bus);
  const body = tone(r, 'sine', 150, knock, 0, 1.3);
  noise(r, r.white, link(band(r.ctx, 'bandpass', 450, 3), tap), 0, 1.3);
  for (const [t, f] of [[0, 150], [0.38, 135], [0.74, 160]]) {
    body.frequency.setValueAtTime(f, r.at + t);
    body.frequency.exponentialRampToValueAtTime(70, r.at + t + 0.09);
    blip(knock.gain, r.at + t, 0.6, 0.003, 0.05);
    blip(tap.gain, r.at + t, 0.35, 0.002, 0.02);
  }
};

/**
 * A crowd's murmur (6 s): five bands of breath that rise and fall in their own time, under three low voices going on
 * and off. A murmur, not a word.
 */
const crowd: Voice = (r) => {
  const room = band(r.ctx, 'lowpass', 1800);
  room.connect(swell(r, 0.5, 1.4, 1.6));
  [350, 520, 780, 1100, 1500].forEach((centre, i) => {
    const layer = mix(r.ctx, 0.35, room);
    noise(r, r.white, link(band(r.ctx, 'bandpass', centre, 1.3), layer));
    wobble(r, [2.2, 3.1, 3.7, 4.4, 5.3][i], 0.2, layer.gain);
  });
  [118, 152, 201].forEach((f, i) => {
    const voice = mix(r.ctx, 0.04, room);
    tone(r, 'sawtooth', f, link(band(r.ctx, 'bandpass', 500 + i * 150, 1.2), voice));
    wobble(r, [2.7, 3.3, 3.9][i], 0.025, voice.gain);
  });
};

/** A brand swung (1 s): a rush of air that climbs and falls away, and a flutter of flame in it. */
const swing: Voice = (r) => {
  const air = band(r.ctx, 'bandpass', 350, 1.2);
  const rush = mix(r.ctx, 0, r.bus);
  noise(r, r.white, link(air, rush));
  air.frequency.setValueAtTime(350, r.at);
  air.frequency.exponentialRampToValueAtTime(1700, r.at + 0.34);
  air.frequency.exponentialRampToValueAtTime(300, r.at + 0.95);
  rush.gain.setValueAtTime(0, r.at);
  rush.gain.linearRampToValueAtTime(0.5, r.at + 0.34);
  rush.gain.linearRampToValueAtTime(0, r.at + 0.9);
  const flame = mix(r.ctx, 0.5);
  noise(r, r.white, link(band(r.ctx, 'bandpass', 2500, 0.8), flame, swell(r, 0.06, 0.15, 0.4)));
  wobble(r, 17, 0.4, flame.gain);
};

/**
 * The roots glowing (45 s, as stage 4's glow): a low drone in the head, brown noise under a 120 Hz low-pass with a 38 Hz
 * sine beneath it, swelling to 0.5 over 2 s, holding, and gone over the last 3 s, with the glow's own fades. This one is
 * a scene's to cue (ending 20's movie); the run's own glow sounds the same drone for as long as it lasts
 * (AudioEngine.glow), which may not be 45 s.
 */
const glow: Voice = (r) => {
  const drone = swell(r, 0.5, 2, 3);
  noise(r, r.brown, link(band(r.ctx, 'lowpass', 120), mix(r.ctx, 0.7, drone)));
  tone(r, 'sine', 38, mix(r.ctx, 0.3, drone));
};

/**
 * A shot at the exit (0.5 s, stage 6): a crack of bright noise gone in about 0.02 s, over a low thump that drops in pitch
 * and dies within 0.25 s, then the air after it, a soft low rush fading to the end. No gun is seen: this and the
 * crosshair carry the shot.
 */
const shot: Voice = (r) => {
  const crack = mix(r.ctx, 0, r.bus);
  noise(r, r.white, link(band(r.ctx, 'highpass', 1800), crack), 0, 0.06);
  blip(crack.gain, r.at, 0.9, 0.001, 0.006);
  const knock = mix(r.ctx, 0, r.bus);
  const thump = tone(r, 'sine', 120, knock, 0, 0.3);
  thump.frequency.setValueAtTime(120, r.at);
  thump.frequency.exponentialRampToValueAtTime(42, r.at + 0.25);
  blip(knock.gain, r.at, 0.7, 0.003, 0.06);
  const air = mix(r.ctx, 0, r.bus);
  noise(r, r.brown, link(band(r.ctx, 'lowpass', 500), air), 0.01, r.len);
  air.gain.setValueAtTime(0, r.at + 0.01);
  air.gain.linearRampToValueAtTime(0.25, r.at + 0.03);
  air.gain.linearRampToValueAtTime(0, r.at + r.len);
};

/** When each of the ten wakes, in seconds from the start: one every 0.6 s or so, not quite even. */
const STIR_AT = [0.2, 0.75, 1.2, 1.9, 2.4, 3.1, 3.6, 4.3, 4.9, 5.6] as const;

/**
 * Ten things waking under the floor (7 s; night 2's 21:00 at the base centre, beta 15d): ten muffled low sounds in
 * turn, a knock and then a breath, each a little fainter than the one before, all through a 300 Hz low-pass, as if
 * heard through earth.
 */
const stir: Voice = (r) => {
  const floor = band(r.ctx, 'lowpass', 300);
  floor.connect(r.bus);
  STIR_AT.forEach((t, i) => {
    const near = 1 - i * 0.05;
    if (i % 2 === 0) {
      const knock = mix(r.ctx, 0, floor);
      const o = tone(r, 'sine', 80 - i * 3, knock, t, t + 0.6);
      o.frequency.setValueAtTime(80 - i * 3, r.at + t);
      o.frequency.exponentialRampToValueAtTime(38, r.at + t + 0.3);
      blip(knock.gain, r.at + t, 0.7 * near, 0.006, 0.08);
    } else {
      noise(r, r.brown, link(band(r.ctx, 'bandpass', 180 + i * 10, 1.1), swell(r, 0.45 * near, 0.35, 0.5, t, t + 1.2, floor)), t, t + 1.2);
    }
  });
};

/** The landing signal, the leaves rolling apart and the two buffers hitting their stops a little out of sync. */
const liftDoors: Voice = (r) => {
  for (const [hz, gain] of [[698, 0.082], [1048, 0.032], [1410, 0.014]]) {
    const ring = mix(r.ctx, 0, r.bus);
    tone(r, 'sine', hz, ring);
    blip(ring.gain, r.at, gain, 0.006, 0.21);
  }
  noise(r, r.brown, link(band(r.ctx, 'lowpass', 370), swell(r, 0.23, 0.29, 0.33, 0.08, 1.12)), 0.08, 1.12);
  noise(r, r.white, link(band(r.ctx, 'bandpass', 1260, 1.3), swell(r, 0.049, 0.31, 0.37, 0.08, 1.12)), 0.08, 1.12);
  for (const t of [1.05, 1.12]) {
    const stop = mix(r.ctx, 0, r.bus);
    tone(r, 'sine', 105, stop, t);
    blip(stop.gain, r.at + t, 0.15, 0.006, 0.033);
  }
};

const SOUNDS: Record<OwnSound, Voice> = { chains, breath, hatch, flash, cry, slab, fire, blaze, burn, coreHum, timber, crowd, swing, glow, shot, stir, liftDoors };

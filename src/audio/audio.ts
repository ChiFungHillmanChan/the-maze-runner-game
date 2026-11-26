import { CONFIG } from '../config';

// Every sound in the game, synthesised with WebAudio: there are no audio files. AudioEngine only makes sounds;
// when to make them is soundscape.ts's job (ruling R16).
//
// - Nothing is built until unlock(), which must run inside a user gesture, and nothing throws without WebAudio.
// - AudioParams only move by setTargetAtTime or ramps, never by a .value write mid-play, so nothing zippers.
// - One-shots build their nodes and let them go. Wind, the heartbeat and the grind and breath pools are built once
//   and reused.
// - The sound field is flat: the listener and every source sit at y = 0, so panning goes by bearing alone.

/** A point on the ground in world metres. */
export interface SoundPos {
  readonly x: number;
  readonly z: number;
}

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

/** Beats per minute: CONFIG.AUDIO.heartbeat.slow at `far` m or more from the nearest Husk, `fast` at `near` or less. */
export function heartbeatBpm(nearestHuskDist: number): number {
  const { far, near, slow, fast } = CONFIG.AUDIO.heartbeat;
  return slow + (fast - slow) * clamp01((far - nearestHuskDist) / (far - near));
}

/** The DEV debug read: the listener and the grind and breath pools as their AudioParams stand now. */
export interface AudioProbe {
  state: AudioContextState | 'locked' | 'unavailable';
  /** Null before unlock. */
  listener: { x: number; z: number; forward: [number, number, number]; up: [number, number, number] } | null;
  /** One entry per pooled voice; `id` is null while the voice is free. */
  grind: { id: number | null; x: number; z: number; gain: number; ratchet: boolean }[];
  /** Likewise for the Husk breath voices; `id` is the Husk's. */
  breath: { id: number | null; x: number; z: number; gain: number }[];
}

// ---- levels and timings (sound design, not spec values) ----

/** Overall loudness at setMaster(1), ahead of the limiter. */
const MASTER = 0.8;
/** Time constants (s) for param glides: the listener and master, grind voices fading in or following, fading out. */
const GLIDE_FAST = 0.02;
const GLIDE_VOICE = 0.1;
const GLIDE_RELEASE = 0.15;
const GLIDE_WIND = 1.5;
/** A yaw change bigger than this (a snap into a hide spot) turns the listener at once instead of gliding. */
const LISTENER_SNAP = Math.PI / 2;

const GRIND_LEVEL = 0.55;
const WIND_PEAK = 0.3;
/** Wind changes smaller than this are not worth a new glide. */
const WIND_STEP = 0.01;
const HEART_LEVEL = 0.35;
const BREATH_LEVEL = 0.45;
/** Heartbeats are scheduled this far ahead of the audio clock. */
const HEART_LOOKAHEAD = 0.2;
/** How long doorOpen() rumbles by default: as long as the exit door takes to sink (Doors). */
const DOOR_SECONDS = 2;

/**
 * A voice let go less than HANDOVER s ago is still fading. Handed to a new piece, it first dips to silence with time
 * constant HANDOVER_DIP, and only HANDOVER_GAP s later moves, takes its new character and comes back up.
 */
const HANDOVER = 0.3;
const HANDOVER_DIP = 0.008;
const HANDOVER_GAP = 0.04;
/** R17: a vault door grinding through its warning is a slow, deep ratchet: judder rate and depth, and pitch scales. */
const RATCHET = { judder: 2.2, depth: 0.55, rumble: 0.7, grit: 0.65 };

/** Inverse distance falloff: full level within `ref` metres. */
interface Falloff {
  ref: number;
  rolloff: number;
}
const GRIND_FALLOFF: Falloff = { ref: 4, rolloff: 1 };
const HUSK_FALLOFF: Falloff = { ref: 2, rolloff: 1.1 };
/** A Husk's scream carries across the maze: full level within 8 m, and a slow fall beyond. */
const SCREAM_FALLOFF: Falloff = { ref: 8, rolloff: 0.6 };
/** Someone talking is heard close by: full level within 2 m, and a fast fall beyond. */
const VOICE_FALLOFF: Falloff = { ref: 2, rolloff: 1.4 };

/**
 * A murmur under a talk's lines (spec §13): a phrase for each line shown, `phrases` at most, `pause` s apart. A phrase
 * is `syllables` [fewest, most] of `length` [shortest, longest] s, `gap` s apart. A voice's pitch lies in `pitch` Hz
 * and its vowel band in `vowel` Hz, both from its number; each syllable moves them by up to ±`wander` of themselves,
 * and each phrase falls by `fall`. All of it goes through a lowpass at `muffle` Hz, so it is a voice and never a word.
 * Peak level `level`.
 */
const MURMUR = {
  phrases: 4, pause: 0.22, syllables: [3, 5], length: [0.09, 0.17], gap: 0.05, pitch: [95, 240], vowel: [450, 1100], wander: 0.06,
  fall: 0.08, muffle: 1400, level: 0.14,
} as const;

/** The dusk horn: [Hz, detune in cents] per sawtooth (D2 twice, A2, D3), and [delay s, level] per far-wall echo. */
const HORN_VOICES: readonly [number, number][] = [[73.42, -5], [73.42, 6], [110, 3], [146.83, -4]];
const HORN_ECHOES: readonly [number, number][] = [[0.6, 0.32], [1.35, 0.16]];
/** Seconds the horn holds before it dies away. */
const HORN_HOLD = 4.2;
/** When each sniff of a sniff() starts, in seconds. */
const SNIFF_TIMES = [0, 0.22, 0.44, 1.0, 1.22];

/**
 * A Husk's scream at pitch 1. The voice: Hz `from`, up to `peak` by `rise` s, sagging to `sag` by `sagAt` of its
 * length, falling to `to` at the end, wavering by up to `waver` cents (about ±6%) at 8-11 Hz; the two saws sit
 * `detune` cents apart. The throat: two formants [Hz, Q, level]. The breath: noise in a band at `raspBand` Hz,
 * swelling from `rasp` to `raspTail` as the scream dies, and rattled by the voice by ±`rattle`.
 *
 * Levels: the formants pass at most 4/π of the squared-off voice, so formants and rasp together peak near 0.8;
 * `flutter` only takes level away, and the envelope peaks at `level`, so under 0.6 reaches the panner.
 */
const SHRIEK = {
  from: 420, peak: 950, rise: 0.25, sag: 820, sagAt: 0.6, to: 300,
  waver: 100, detune: [-13, 11],
  formants: [[900, 5, 0.3], [2600, 7, 0.22]] as const,
  raspBand: 1800, rasp: 0.1, raspTail: 0.18, rattle: 0.07,
  /** The waver also shakes the level by this share, so the throat flutters as the pitch does. */
  flutter: 0.12,
  attack: 0.04, level: 0.7,
};
/** The scream's distortion: a hard tanh soft clip that squares the saws off and fills in their harmonics. */
const SHRIEK_CURVE = (() => {
  const n = 1024, drive = 4, c = new Float32Array(n);
  for (let i = 0; i < n; i++) c[i] = Math.tanh(drive * ((2 * i) / (n - 1) - 1)) / Math.tanh(drive);
  return c;
})();

// ---- the graph ----

/** A long-lived spatial voice in a pool: a grind voice or a breath voice. */
interface PoolVoice {
  /** The piece or Husk it sounds for, or null while free. */
  id: number | null;
  out: GainNode;
  panner: PannerNode;
  /** Audio time it was last let go: the voice free longest is taken first. */
  freeSince: number;
}

interface GrindVoice extends PoolVoice {
  /** Sounding as a ratchet (a warning vault door) rather than a sliding wall. */
  ratchet: boolean;
  /** The params a ratchet changes, and their plain values. */
  judderRate: AudioParam;
  judderDepth: AudioParam;
  rumblePitch: AudioParam;
  gritTone: AudioParam;
  plain: { judder: number; depth: number; rumble: number; grit: number };
}

interface Heart {
  env: GainNode;
  pitch: AudioParam;
  /** Audio time of the last beat scheduled. */
  last: number;
}

interface Graph {
  ctx: AudioContext;
  master: GainNode;
  white: AudioBuffer;
  brown: AudioBuffer;
  wind: GainNode;
  heart: Heart;
  grind: GrindVoice[];
  breath: PoolVoice[];
}

function audioContextClass(): typeof AudioContext | undefined {
  const g = globalThis as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  return g.AudioContext ?? g.webkitAudioContext;
}

/**
 * The game's sound. Long-lived voices (wind, heartbeat, grind pool) follow every call once the graph exists;
 * one-shots also need the context running, so sounds never pile up in a suspended context and burst out on resume.
 */
export class AudioEngine {
  private g: Graph | null = null;
  private level = 1;
  /** The wind level last applied, -1 for none yet. */
  private windAt = -1;
  /** The listener as last applied. */
  private readonly lis = { x: NaN, z: NaN, yaw: NaN };

  get state(): AudioProbe['state'] {
    if (this.g) return this.g.ctx.state;
    return audioContextClass() ? 'locked' : 'unavailable';
  }

  /**
   * Call from a user gesture: builds the graph the first time, and later resumes a context that is not running
   * (suspended, or iOS's 'interrupted' after an app switch, which only a gesture's resume brings back). A running one is
   * left alone.
   */
  unlock(): void {
    if (this.g) {
      if (this.g.ctx.state !== 'running') this.resume();
      return;
    }
    const Ctx = audioContextClass();
    if (!Ctx) return;
    let ctx: AudioContext | null = null;
    try {
      ctx = new Ctx();
      this.g = build(ctx, this.level);
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    } catch {
      // No sound rather than a broken game.
      ctx?.close().catch(() => {});
      this.g = null;
    }
  }

  /**
   * Pause: the audio clock stops, so everything scheduled waits with it. Neither call checks the state first, so a
   * suspend still settling can never swallow the resume that follows it; the context runs them in order.
   */
  suspend(): void {
    this.g?.ctx.suspend().catch(() => {});
  }

  resume(): void {
    this.g?.ctx.resume().catch(() => {});
  }

  /** Every long-lived voice falls silent: the grind and breath pools, the wind and the heartbeat. Each starts on its next call. */
  silence(): void {
    const g = this.g;
    if (!g) return;
    for (const v of g.grind) if (v.id !== null) this.grindStop(v.id);
    for (const v of g.breath) if (v.id !== null) this.breathStop(v.id);
    const t = g.ctx.currentTime, h = g.heart;
    // Not wind(0): its slow weather glide would blow on under the end screen for seconds.
    g.wind.gain.cancelScheduledValues(t);
    glide(g.wind.gain, 0, t, GLIDE_RELEASE);
    this.windAt = 0;
    h.env.gain.cancelScheduledValues(t); // the beats already scheduled ahead
    glide(h.env.gain, 0, t, GLIDE_FAST);
    h.last = -Infinity;
  }

  /** Overall volume, 0..1. Kept for unlock when called before it. */
  setMaster(v: number): void {
    this.level = v;
    const g = this.g;
    if (g) glide(g.master.gain, v * MASTER, g.ctx.currentTime, GLIDE_FAST);
  }

  /** Ears at (x, z), facing forward = (sin yaw, 0, −cos yaw) with up = +y. */
  setListener(x: number, z: number, yaw: number): void {
    const g = this.g;
    if (!g) return;
    const l = this.lis;
    if (Math.abs(x - l.x) < 1e-3 && Math.abs(z - l.z) < 1e-3 && Math.abs(yaw - l.yaw) < 1e-4) return;
    const snap = !(Math.abs(Math.atan2(Math.sin(yaw - l.yaw), Math.cos(yaw - l.yaw))) < LISTENER_SNAP);
    l.x = x;
    l.z = z;
    l.yaw = yaw;
    const L = g.ctx.listener, t = g.ctx.currentTime;
    const fx = Math.sin(yaw), fz = -Math.cos(yaw);
    if (!L.positionX) {
      L.setPosition(x, 0, z);
      L.setOrientation(fx, 0, fz, 0, 1, 0);
      return;
    }
    glide(L.positionX, x, t, GLIDE_FAST);
    glide(L.positionZ, z, t, GLIDE_FAST);
    // Gliding the forward vector through a half turn would pass through zero length, so a big turn jumps.
    const turn = snap ? jump : glide;
    turn(L.forwardX, fx, t, GLIDE_FAST);
    turn(L.forwardZ, fz, t, GLIDE_FAST);
  }

  // ---- long-lived voices ----

  /**
   * Lowpassed noise with a rumble, from `pos`, for the moving piece `id`; again for the same id follows it.
   * `ratchet` makes it the slower, deeper judder of a vault door grinding through its warning (R17).
   */
  grindStart(id: number, pos: SoundPos, ratchet = false): void {
    const g = this.g;
    if (!g) return;
    const t = g.ctx.currentTime;
    const held = g.grind.find((v) => v.id === id);
    if (held) {
      movePanner(held.panner, pos, t, GLIDE_VOICE);
      if (held.ratchet !== ratchet) voiceCharacter(held, ratchet, t, glide);
      return;
    }
    const claimed = claim(g.grind, id, t);
    if (!claimed) return; // every voice is taken; the soundscape decides which pieces get them
    const { voice, at } = claimed;
    movePanner(voice.panner, pos, at, 0);
    if (voice.ratchet !== ratchet) voiceCharacter(voice, ratchet, at, jump);
    glide(voice.out.gain, GRIND_LEVEL, at, GLIDE_VOICE);
  }

  grindStop(id: number): void {
    if (this.g) release(this.g.grind, id, this.g.ctx.currentTime);
  }

  /** A slow, rasping breath from Husk `id` at `pos` (M10); again for the same id follows it. */
  breathStart(id: number, pos: SoundPos): void {
    const g = this.g;
    if (!g) return;
    const t = g.ctx.currentTime;
    const held = g.breath.find((v) => v.id === id);
    if (held) return movePanner(held.panner, pos, t, GLIDE_VOICE);
    const claimed = claim(g.breath, id, t);
    if (!claimed) return;
    movePanner(claimed.voice.panner, pos, claimed.at, 0);
    glide(claimed.voice.out.gain, BREATH_LEVEL, claimed.at, GLIDE_VOICE);
  }

  breathStop(id: number): void {
    if (this.g) release(this.g.breath, id, this.g.ctx.currentTime);
  }

  /** Beats per minute, or 0 for none. Call every frame while it plays: beats are scheduled a little ahead. */
  heartbeat(bpm: number): void {
    const g = this.g;
    if (!g || !(bpm > 0)) return;
    const h = g.heart, now = g.ctx.currentTime, period = 60 / bpm;
    // From silence, or after a stall, the first beat comes at once instead of a burst of missed ones.
    if (h.last + period < now) h.last = now + 0.02 - period;
    while (h.last + period < now + HEART_LOOKAHEAD) {
      h.last += period;
      beat(h, h.last, period);
    }
  }

  /** 0..1, gliding there over a few seconds. */
  wind(level: number): void {
    const g = this.g;
    if (!g) return;
    const v = clamp01(level);
    if (v === this.windAt || (Math.abs(v - this.windAt) < WIND_STEP && v !== 0 && v !== 1)) return;
    this.windAt = v;
    glide(g.wind.gain, v * WIND_PEAK, g.ctx.currentTime, GLIDE_WIND);
  }

  // ---- one-shots ----

  /** One step: grit and a heel knock, brighter and louder sprinting. `volume` (0..1) scales it: crouched steps are soft. */
  footstep(sprint: boolean, volume = 1): void {
    const g = this.live;
    if (!g) return;
    const { ctx } = g, t = ctx.currentTime, v = clamp01(volume);
    const env = gain(ctx, 0, g.master);
    const src = noise(ctx, g.white, 0.85 + Math.random() * 0.3);
    src.connect(filter(ctx, 'highpass', 90)).connect(filter(ctx, 'lowpass', (sprint ? 1500 : 950) + Math.random() * 250, 0.9)).connect(env);
    pulse(env.gain, t, (sprint ? 0.14 : 0.08) * v, 0.004, sprint ? 0.05 : 0.038);
    src.start(t, Math.random(), 0.3);
    // The heel: a short low knock under the grit.
    const knock = osc(ctx, 'sine', 110);
    knock.frequency.setValueAtTime(110, t);
    knock.frequency.exponentialRampToValueAtTime(55, t + 0.08);
    const knockEnv = gain(ctx, 0, g.master);
    knock.connect(knockEnv);
    pulse(knockEnv.gain, t, (sprint ? 0.16 : 0.1) * v, 0.003, 0.03);
    knock.start(t);
    knock.stop(t + 0.25);
  }

  /** The dusk horn: a low brass chord that swells, holds and dies away, with two echoes off far walls. */
  horn(): void {
    const g = this.live;
    if (!g) return;
    const { ctx } = g, t = ctx.currentTime, end = t + HORN_HOLD + 3;
    const env = gain(ctx, 0, g.master);
    for (const [delay, level] of HORN_ECHOES) {
      const echo = ctx.createDelay(2);
      echo.delayTime.value = delay;
      env.connect(echo).connect(gain(ctx, level, g.master));
    }
    const tone = filter(ctx, 'lowpass', 180, 1.2);
    tone.connect(env);
    const mix = gain(ctx, 0.25, tone);
    const vibrato = osc(ctx, 'sine', 4.6);
    const depth = gain(ctx, 7); // cents
    vibrato.connect(depth);
    for (const [f, detune] of HORN_VOICES) {
      const o = osc(ctx, 'sawtooth', f);
      o.detune.value = detune;
      depth.connect(o.detune);
      o.frequency.setValueAtTime(f * 0.93, t);
      o.frequency.exponentialRampToValueAtTime(f, t + 0.6);
      o.connect(mix);
      o.start(t);
      o.stop(end);
    }
    vibrato.start(t);
    vibrato.stop(end);
    tone.frequency.setValueAtTime(180, t);
    tone.frequency.linearRampToValueAtTime(820, t + 1.4);
    tone.frequency.linearRampToValueAtTime(520, t + HORN_HOLD);
    tone.frequency.setTargetAtTime(160, t + HORN_HOLD, 0.5);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(0.5, t + 0.9);
    env.gain.setValueAtTime(0.5, t + HORN_HOLD);
    env.gain.setTargetAtTime(0, t + HORN_HOLD, 0.45);
  }

  /** A burst of two to four sharp clicks from `pos`. */
  huskClick(pos: SoundPos): void {
    const g = this.live;
    if (!g) return;
    const { ctx } = g, t = ctx.currentTime;
    const env = gain(ctx, 0, panner(ctx, HUSK_FALLOFF, pos, g.master));
    const src = noise(ctx, g.white);
    src.connect(filter(ctx, 'bandpass', 2200 + Math.random() * 1400, 3)).connect(env);
    const clicks = 2 + Math.floor(Math.random() * 3);
    const gap = 0.04 + Math.random() * 0.03;
    for (let i = 0; i < clicks; i++) pulse(env.gain, t + i * gap, 2.2 - i * 0.3, 0.0015, 0.006);
    src.start(t, Math.random(), clicks * gap + 0.1);
  }

  /** Short wet sniffs from `pos`: three, a pause, two more. */
  sniff(pos: SoundPos): void {
    const g = this.live;
    if (!g) return;
    const { ctx } = g, t = ctx.currentTime;
    const env = gain(ctx, 0, panner(ctx, HUSK_FALLOFF, pos, g.master));
    const band = filter(ctx, 'bandpass', 1100, 1.4);
    const src = noise(ctx, g.white);
    src.connect(band).connect(env);
    for (const at of SNIFF_TIMES) {
      env.gain.setValueAtTime(0, t + at);
      env.gain.linearRampToValueAtTime(0.9, t + at + 0.07);
      env.gain.setTargetAtTime(0, t + at + 0.07, 0.04);
      band.frequency.setValueAtTime(1100, t + at);
      band.frequency.linearRampToValueAtTime(2100, t + at + 0.15);
    }
    src.start(t, Math.random(), SNIFF_TIMES[SNIFF_TIMES.length - 1] + 0.4);
  }

  /**
   * A Husk's scream from `pos`, starting `delay` s from now and silent again `length` s later: two detuned saws,
   * distorted, through two throat formants, over a rasp of breath. It shoots up, wails and falls away with a fast
   * waver; `pitch` scales the voice and the throat together.
   */
  scream(pos: SoundPos, opts: { delay: number; pitch: number; length: number }): void {
    const g = this.live;
    if (!g) return;
    const { ctx } = g, S = SHRIEK, k = opts.pitch, len = opts.length;
    const t = ctx.currentTime + Math.max(0, opts.delay), end = t + len, stop = end + 0.05;
    const env = gain(ctx, 0, panner(ctx, SCREAM_FALLOFF, pos, g.master));
    const flutter = gain(ctx, 1 - S.flutter, env);
    // The voice: two saws a few cents apart, wavering together, squared off by the shaper.
    const shaper = ctx.createWaveShaper();
    shaper.curve = SHRIEK_CURVE;
    shaper.oversample = '4x'; // the clipped saws are bright: keep their top end from folding back down
    const voices = gain(ctx, 0.5, shaper);
    const waver = osc(ctx, 'sine', 8 + Math.random() * 3);
    const waverDepth = gain(ctx, 0); // cents
    waver.connect(waverDepth);
    waver.connect(gain(ctx, S.flutter)).connect(flutter.gain);
    waverDepth.gain.setValueAtTime(S.waver * 0.4, t);
    waverDepth.gain.linearRampToValueAtTime(S.waver, t + S.rise + 0.15); // full waver once at the top
    for (const cents of S.detune) {
      const o = osc(ctx, 'sawtooth', S.from * k);
      o.detune.value = cents;
      waverDepth.connect(o.detune);
      const f = o.frequency;
      f.setValueAtTime(S.from * k, t);
      f.exponentialRampToValueAtTime(S.peak * k, t + S.rise);
      f.exponentialRampToValueAtTime(S.sag * k, t + len * S.sagAt);
      f.exponentialRampToValueAtTime(S.to * k, end);
      o.connect(voices);
      o.start(t);
      o.stop(stop);
    }
    // The throat: the voice's harmonics sweep through two formants, the lower opening as the scream climbs.
    const [[f1, q1, l1], [f2, q2, l2]] = S.formants;
    const mouth = filter(ctx, 'bandpass', f1 * k, q1);
    shaper.connect(mouth).connect(gain(ctx, l1, flutter));
    shaper.connect(filter(ctx, 'bandpass', f2 * k, q2)).connect(gain(ctx, l2, flutter));
    mouth.frequency.setValueAtTime(f1 * k * 0.75, t);
    mouth.frequency.linearRampToValueAtTime(f1 * k, t + S.rise);
    mouth.frequency.linearRampToValueAtTime(f1 * k * 0.85, end);
    // The breath: hissing noise, rattled by the voice itself, louder as the scream gives out.
    const rasp = gain(ctx, S.rasp, flutter);
    const src = noise(ctx, g.white, 0.9 + Math.random() * 0.2);
    src.connect(filter(ctx, 'bandpass', S.raspBand * k, 1.1)).connect(rasp);
    shaper.connect(gain(ctx, S.rattle)).connect(rasp.gain);
    rasp.gain.setValueAtTime(S.rasp, t);
    rasp.gain.linearRampToValueAtTime(S.raspTail, end);
    // A fast attack, a hold, and a release over the last 40%: two ramps, so it falls fast and then trails off.
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(S.level, t + S.attack);
    env.gain.setValueAtTime(S.level, t + len * 0.6);
    env.gain.linearRampToValueAtTime(S.level * 0.3, t + len * 0.85);
    env.gain.linearRampToValueAtTime(0, end);
    src.start(t, Math.random(), len + 0.05);
    waver.start(t);
    waver.stop(stop);
  }

  /**
   * Someone talking, from `pos`: a phrase of a few soft syllables for each of the `lines` shown (one at least, and
   * MURMUR.phrases at most), muffled so no word is heard. `voice` (a hash of who it is) gives them their own pitch and
   * vowel, so each person sounds like themselves every time.
   */
  murmur(pos: SoundPos, voice: number, lines = 1): void {
    const g = this.live;
    if (!g) return;
    const { ctx } = g, M = MURMUR, t0 = ctx.currentTime;
    const phrases = Math.min(Math.max(1, Math.floor(lines)), M.phrases);
    const v = voice >>> 0;
    const pitch = M.pitch[0] + ((v & 0xffff) / 0xffff) * (M.pitch[1] - M.pitch[0]);
    const vowel = M.vowel[0] + ((v >>> 16) / 0xffff) * (M.vowel[1] - M.vowel[0]);
    const env = gain(ctx, 0, panner(ctx, VOICE_FALLOFF, pos, g.master));
    const muffle = filter(ctx, 'lowpass', M.muffle);
    muffle.connect(env);
    const mouth = filter(ctx, 'bandpass', vowel, 1.6);
    mouth.connect(muffle);
    const throat = osc(ctx, 'sawtooth', pitch);
    throat.connect(mouth);
    const wander = (x: number): number => x * (1 + (Math.random() * 2 - 1) * M.wander);
    let t = t0 + 0.02;
    for (let phrase = 0; phrase < phrases; phrase++) {
      if (phrase > 0) t += M.pause - M.gap; // a breath between lines
      const n = M.syllables[0] + Math.floor(Math.random() * (M.syllables[1] - M.syllables[0] + 1));
      for (let i = 0; i < n; i++) {
        const len = M.length[0] + Math.random() * (M.length[1] - M.length[0]);
        throat.frequency.setTargetAtTime(wander(pitch) * (1 - (M.fall * i) / n), t, 0.02);
        mouth.frequency.setTargetAtTime(wander(vowel), t, 0.03);
        env.gain.setValueAtTime(0, t);
        env.gain.linearRampToValueAtTime(M.level, t + 0.03);
        env.gain.setTargetAtTime(0, t + len * 0.6, len * 0.25);
        t += len + M.gap;
      }
    }
    throat.start(t0);
    throat.stop(t + 0.3);
  }

  /** Taking a page: a crinkle of paper and a soft two-note chime. */
  pickup(): void {
    const g = this.live;
    if (!g) return;
    const { ctx } = g, t = ctx.currentTime;
    const paper = gain(ctx, 0, g.master);
    const src = noise(ctx, g.white);
    src.connect(filter(ctx, 'highpass', 2400)).connect(paper);
    for (const [at, peak] of [[0, 0.16], [0.07, 0.11], [0.15, 0.08]]) pulse(paper.gain, t + at, peak, 0.004, 0.025);
    src.start(t, Math.random(), 0.4);
    for (const [f, at] of [[784, 0.05], [1175, 0.17]]) {
      const bell = osc(ctx, 'sine', f);
      const env = gain(ctx, 0, g.master);
      bell.connect(env);
      pulse(env.gain, t + at, 0.09, 0.01, 0.3);
      bell.start(t + at);
      bell.stop(t + at + 1.8);
    }
  }

  /** A wrong code on the exit panel: a short, low, beating buzz. */
  buzz(): void {
    const g = this.live;
    if (!g) return;
    const { ctx } = g, t = ctx.currentTime;
    const env = gain(ctx, 0, g.master);
    const tone = filter(ctx, 'lowpass', 1300, 0.8);
    tone.connect(env);
    for (const f of [98, 103.6]) {
      const o = osc(ctx, 'square', f);
      o.connect(tone);
      o.start(t);
      o.stop(t + 0.7);
    }
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(0.09, t + 0.012);
    env.gain.setValueAtTime(0.09, t + 0.42);
    env.gain.setTargetAtTime(0, t + 0.42, 0.03);
  }

  /** The exit door sinking: a juddering stone rumble for `seconds`, then a thud as it bottoms out. */
  doorOpen(seconds = DOOR_SECONDS): void {
    const g = this.live;
    if (!g) return;
    const { ctx } = g, t = ctx.currentTime, end = t + seconds + 1;
    const env = gain(ctx, 0, g.master);
    const body = gain(ctx, 0.75, env);
    const grit = noise(ctx, g.brown);
    grit.connect(filter(ctx, 'lowpass', 260)).connect(body);
    const rumble = osc(ctx, 'sawtooth', 30);
    rumble.connect(filter(ctx, 'lowpass', 110)).connect(gain(ctx, 0.4, body));
    const judder = osc(ctx, 'sine', 7);
    judder.connect(gain(ctx, 0.25)).connect(body.gain);
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(0.3, t + 0.25);
    env.gain.setValueAtTime(0.3, t + seconds - 0.3);
    env.gain.setTargetAtTime(0, t + seconds - 0.3, 0.12);
    grit.start(t, Math.random(), seconds + 1);
    for (const o of [rumble, judder]) {
      o.start(t);
      o.stop(end);
    }
    const thud = osc(ctx, 'sine', 60);
    thud.frequency.setValueAtTime(60, t + seconds);
    thud.frequency.exponentialRampToValueAtTime(32, t + seconds + 0.3);
    const thudEnv = gain(ctx, 0, g.master);
    thud.connect(thudEnv);
    pulse(thudEnv.gain, t + seconds, 0.45, 0.006, 0.11);
    thud.start(t + seconds);
    thud.stop(end);
  }

  /** DEV debug read of the listener and the grind pool. */
  probe(): AudioProbe {
    const g = this.g;
    if (!g) return { state: this.state, listener: null, grind: [], breath: [] };
    const L = g.ctx.listener, l = this.lis;
    const listener: AudioProbe['listener'] = L.positionX
      ? { x: L.positionX.value, z: L.positionZ.value, forward: [L.forwardX.value, L.forwardY.value, L.forwardZ.value], up: [L.upX.value, L.upY.value, L.upZ.value] }
      : { x: l.x, z: l.z, forward: [Math.sin(l.yaw), 0, -Math.cos(l.yaw)], up: [0, 1, 0] };
    const read = (v: PoolVoice) => ({ id: v.id, x: v.panner.positionX?.value ?? NaN, z: v.panner.positionZ?.value ?? NaN, gain: v.out.gain.value });
    const grind = g.grind.map((v) => ({ ...read(v), ratchet: v.ratchet }));
    return { state: g.ctx.state, listener, grind, breath: g.breath.map(read) };
  }

  /** The graph, when one-shots can play now. */
  private get live(): Graph | null {
    return this.g?.ctx.state === 'running' ? this.g : null;
  }
}

// ---- building blocks ----

/**
 * Takes the pool's voice free longest for `id`, or null when every one is taken. A voice let go less than HANDOVER
 * s ago is still fading for its last owner, so it dips to silence first: `at` is when it is silent, and only then may
 * it move, change character and come back up.
 */
function claim<V extends PoolVoice>(pool: V[], id: number, t: number): { voice: V; at: number } | null {
  let free: V | undefined;
  for (const v of pool) if (v.id === null && (!free || v.freeSince < free.freeSince)) free = v;
  if (!free) return null;
  free.id = id;
  free.out.gain.cancelScheduledValues(t); // a rise still pending from an earlier hand-over
  if (t - free.freeSince >= HANDOVER) return { voice: free, at: t };
  glide(free.out.gain, 0, t, HANDOVER_DIP);
  return { voice: free, at: t + HANDOVER_GAP };
}

/** Lets go of the voice `id` holds, fading it out. */
function release(pool: PoolVoice[], id: number, t: number): void {
  const v = pool.find((voice) => voice.id === id);
  if (!v) return;
  v.id = null;
  v.freeSince = t;
  // A hand-over's rise may still be scheduled up to HANDOVER_GAP ahead; dropping it makes the stop final.
  v.out.gain.cancelScheduledValues(t);
  glide(v.out.gain, 0, t, GLIDE_RELEASE);
}

function glide(p: AudioParam, v: number, t: number, tau: number): void {
  p.setTargetAtTime(v, t, tau);
}

/** setValueAtTime under glide's signature, so either can be picked. */
function jump(p: AudioParam, v: number, t: number, _tau?: number): void {
  p.setValueAtTime(v, t);
}

/** A spike on `p`: up to `peak` over `attack` seconds, then a decay with time constant `tau`. */
function pulse(p: AudioParam, t: number, peak: number, attack: number, tau: number): void {
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(peak, t + attack);
  p.setTargetAtTime(0, t + attack, tau);
}

function gain(ctx: BaseAudioContext, v: number, to?: AudioNode): GainNode {
  const n = ctx.createGain();
  n.gain.value = v;
  if (to) n.connect(to);
  return n;
}

function filter(ctx: BaseAudioContext, type: BiquadFilterType, freq: number, q = 0.707): BiquadFilterNode {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  return f;
}

function osc(ctx: BaseAudioContext, type: OscillatorType, freq: number): OscillatorNode {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  return o;
}

/** A looping noise source; one-shots stop it with start()'s duration. */
function noise(ctx: BaseAudioContext, buffer: AudioBuffer, rate = 1): AudioBufferSourceNode {
  const s = ctx.createBufferSource();
  s.buffer = buffer;
  s.loop = true;
  s.playbackRate.value = rate;
  return s;
}

/** An HRTF panner at `pos` feeding `to`. */
function panner(ctx: BaseAudioContext, f: Falloff, pos: SoundPos, to: AudioNode): PannerNode {
  const p = ctx.createPanner();
  p.panningModel = 'HRTF';
  p.distanceModel = 'inverse';
  p.refDistance = f.ref;
  p.rolloffFactor = f.rolloff;
  p.maxDistance = 10000;
  if (p.positionX) {
    p.positionX.value = pos.x;
    p.positionY.value = 0;
    p.positionZ.value = pos.z;
  } else p.setPosition(pos.x, 0, pos.z);
  p.connect(to);
  return p;
}

/** Glides a long-lived panner to `pos`; a time constant of 0 puts it there at once. */
function movePanner(p: PannerNode, pos: SoundPos, t: number, tau: number): void {
  if (!p.positionX) return p.setPosition(pos.x, 0, pos.z);
  const set = tau > 0 ? glide : jump;
  set(p.positionX, pos.x, t, tau);
  set(p.positionZ, pos.z, t, tau);
}

/**
 * `seconds` of mono noise. White is flat; brown is integrated white, so mostly low rumble, with its mean removed
 * and its ends matched so it loops without a click. Cosmetic, so Math.random is allowed.
 */
function noiseBuffer(ctx: BaseAudioContext, seconds: number, brown: boolean): AudioBuffer {
  const buf = ctx.createBuffer(1, Math.round(seconds * ctx.sampleRate), ctx.sampleRate);
  const d = buf.getChannelData(0);
  const n = d.length;
  let b = 0;
  for (let i = 0; i < n; i++) {
    const w = Math.random() * 2 - 1;
    d[i] = brown ? (b = (b + 0.02 * w) / 1.02) : w;
  }
  if (brown) {
    const drift = d[n - 1] - d[0];
    let mean = 0;
    for (let i = 0; i < n; i++) mean += (d[i] -= (drift * i) / (n - 1));
    mean /= n;
    let peak = 0;
    for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs((d[i] -= mean)));
    for (let i = 0; i < n; i++) d[i] *= 0.9 / (peak || 1);
  }
  return buf;
}

function build(ctx: AudioContext, level: number): Graph {
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -10;
  limiter.knee.value = 6;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.25;
  limiter.connect(ctx.destination);
  const master = gain(ctx, level * MASTER, limiter);
  const white = noiseBuffer(ctx, 2, false);
  const brown = noiseBuffer(ctx, 6, true);
  const L = ctx.listener;
  if (L.positionX) {
    L.positionY.value = 0;
    L.forwardY.value = 0;
    L.upX.value = 0;
    L.upY.value = 1;
    L.upZ.value = 0;
  } else L.setOrientation(0, 0, -1, 0, 1, 0);
  return {
    ctx,
    master,
    white,
    brown,
    wind: windVoice(ctx, brown, master),
    heart: heartVoice(ctx, brown, master),
    grind: Array.from({ length: CONFIG.AUDIO.grindVoices }, () => grindVoice(ctx, white, brown, master)),
    breath: Array.from({ length: CONFIG.AUDIO.breathVoices }, () => breathVoice(ctx, white, master)),
  };
}

/** Two decorrelated bands of brown noise, one per ear, whose pitch howls and whose level gusts. Starts silent. */
function windVoice(ctx: AudioContext, brown: AudioBuffer, master: AudioNode): GainNode {
  const level = gain(ctx, 0, master);
  const gusts = gain(ctx, 0.8, level);
  const merge = ctx.createChannelMerger(2);
  merge.connect(gusts);
  const gust = osc(ctx, 'sine', 0.11);
  gust.connect(gain(ctx, 0.25)).connect(gusts.gain);
  const howl = osc(ctx, 'sine', 0.07);
  const howlDepth = gain(ctx, 160);
  howl.connect(howlDepth);
  for (const ear of [0, 1]) {
    const band = filter(ctx, 'bandpass', 420 + ear * 80, 0.6);
    howlDepth.connect(band.frequency);
    const src = noise(ctx, brown);
    src.connect(band).connect(merge, 0, ear);
    src.start(0, Math.random() * brown.duration);
  }
  gust.start();
  howl.start();
  return level;
}

/** A soft low thump (a triangle that drops in pitch, plus muffled noise) gated by an envelope the beats drive. */
function heartVoice(ctx: AudioContext, brown: AudioBuffer, master: AudioNode): Heart {
  const env = gain(ctx, 0);
  env.connect(filter(ctx, 'lowpass', 320)).connect(gain(ctx, HEART_LEVEL, master));
  const body = osc(ctx, 'triangle', 55);
  body.connect(env);
  const thump = noise(ctx, brown);
  thump.connect(filter(ctx, 'lowpass', 160)).connect(gain(ctx, 0.5, env));
  body.start();
  thump.start(0, Math.random() * brown.duration);
  return { env, pitch: body.frequency, last: -Infinity };
}

/** One lub-dub at audio time `t`; the dub follows closer at a fast rate. */
function beat(h: Heart, t: number, period: number): void {
  const dub = t + Math.min(0.18, period * 0.35);
  pulse(h.env.gain, t, 1, 0.012, 0.03);
  pulse(h.env.gain, dub, 0.6, 0.012, 0.03);
  h.pitch.setValueAtTime(68, t);
  h.pitch.exponentialRampToValueAtTime(42, t + 0.1);
  h.pitch.setValueAtTime(62, dub);
  h.pitch.exponentialRampToValueAtTime(40, dub + 0.1);
}

/**
 * One pooled grind voice: brown-noise grit and a sawtooth rumble, a little white-noise scrape, all juddering at
 * a few hertz, through an HRTF panner. Every voice gets its own pitches and noise offsets so a chorus of them does
 * not phase. Silent until grindStart.
 */
function grindVoice(ctx: AudioContext, white: AudioBuffer, brown: AudioBuffer, master: AudioNode): GrindVoice {
  const plain = { judder: 5 + Math.random() * 4, depth: 0.3, rumble: 34 + Math.random() * 10, grit: 380 + Math.random() * 160 };
  const p = panner(ctx, GRIND_FALLOFF, { x: 0, z: 0 }, master);
  const out = gain(ctx, 0, p);
  const body = gain(ctx, 0.7, out);
  const grit = noise(ctx, brown, 0.9 + Math.random() * 0.2);
  const gritTone = filter(ctx, 'lowpass', plain.grit, 0.9);
  grit.connect(gritTone).connect(body);
  const scrape = noise(ctx, white);
  scrape.connect(filter(ctx, 'bandpass', 1400 + Math.random() * 500, 1.2)).connect(gain(ctx, 0.1, body));
  const rumble = osc(ctx, 'sawtooth', plain.rumble);
  rumble.connect(filter(ctx, 'lowpass', 130)).connect(gain(ctx, 0.35, body));
  const judder = osc(ctx, 'sine', plain.judder);
  const depth = gain(ctx, plain.depth);
  judder.connect(depth).connect(body.gain);
  grit.start(0, Math.random() * brown.duration);
  scrape.start(0, Math.random() * white.duration);
  rumble.start();
  judder.start();
  return {
    id: null, out, panner: p, freeSince: -Infinity, ratchet: false,
    judderRate: judder.frequency, judderDepth: depth.gain, rumblePitch: rumble.frequency, gritTone: gritTone.frequency, plain,
  };
}

/**
 * One pooled Husk breath: white noise through a throaty band, rattled at a low buzz for the rasp, swelling and
 * fading on a slow breath cycle whose pitch lifts on the draw in. Each voice breathes at its own rate. Silent until
 * breathStart.
 */
function breathVoice(ctx: AudioContext, white: AudioBuffer, master: AudioNode): PoolVoice {
  const p = panner(ctx, HUSK_FALLOFF, { x: 0, z: 0 }, master);
  const out = gain(ctx, 0, p);
  const cycle = gain(ctx, 0.5, out);
  const rasp = gain(ctx, 0.55, cycle);
  const band = filter(ctx, 'bandpass', 520 + Math.random() * 160, 2.2);
  const src = noise(ctx, white, 0.8 + Math.random() * 0.2);
  src.connect(band).connect(rasp);
  const rattle = osc(ctx, 'sawtooth', 24 + Math.random() * 8);
  rattle.connect(gain(ctx, 0.45)).connect(rasp.gain);
  const lung = osc(ctx, 'sine', 0.22 + Math.random() * 0.08);
  lung.connect(gain(ctx, 0.5)).connect(cycle.gain);
  lung.connect(gain(ctx, 220)).connect(band.frequency);
  src.start(0, Math.random() * white.duration);
  rattle.start();
  lung.start();
  return { id: null, out, panner: p, freeSince: -Infinity };
}

/** Moves a grind voice to the ratchet's character or back to its own plain one. */
function voiceCharacter(v: GrindVoice, ratchet: boolean, t: number, set: typeof glide): void {
  v.ratchet = ratchet;
  const p = v.plain;
  set(v.judderRate, ratchet ? RATCHET.judder : p.judder, t, GLIDE_VOICE);
  set(v.judderDepth, ratchet ? RATCHET.depth : p.depth, t, GLIDE_VOICE);
  set(v.rumblePitch, p.rumble * (ratchet ? RATCHET.rumble : 1), t, GLIDE_VOICE);
  set(v.gritTone, p.grit * (ratchet ? RATCHET.grit : 1), t, GLIDE_VOICE);
}

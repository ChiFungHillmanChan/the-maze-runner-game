import { MUSIC } from './musicCue';
import { ZONE_MUSIC, barSeconds, mazeLayers, mazeTempo, midiHz } from './zoneMusic';

// The maze's music, synthesised: a low drone, a high pad on each bar's chord, a struck pulse on the zone's pattern
// and a ticking, each layer levelled by mazeLayers and the whole quickening with mazeTempo. A first draft for the ear:
// the owner tunes it by listening.
//
// - Built once with the engine's graph and reused, like the heartbeat: every node is long-lived, and a step is a
//   strike on an envelope, scheduled a little ahead (LOOKAHEAD) as the heartbeat's beats are. A frame allocates
//   nothing, except a new mix when urgency has moved.
// - Steps keep a grid of 16 to the bar. A frame hitch longer than the lookahead skips the steps it missed and the grid
//   holds; nothing bursts out after a stall, and a paused context's clock stands still, so nothing piles up.
// - One voice: a stop or a resolve fades it, and a play while it is still audible (a step back out through the gate)
//   picks the grid up where it is, so flickering across the gate line never restarts the bar or strikes it again.
// - The pulse sits well above the heartbeat (heartVoice: a thump at 40 to 68 Hz under a 320 Hz lowpass), and is struck
//   and wooden rather than a thud, so it never reads as a second heartbeat.
// - Every AudioParam, levels and pitches alike, moves only by setTargetAtTime once built, never by a .value write; with
//   no ramps, taking back the steps scheduled ahead (cancelScheduledValues) never jumps.

type Layer = 'drone' | 'pad' | 'pulse' | 'tick';
const LAYERS: readonly Layer[] = ['drone', 'pad', 'pulse', 'tick'];

/** Steps in a bar: the 16ths the zones' pulse patterns are written in. */
const STEPS = 16;
/**
 * Steps and chords are scheduled this far ahead of the audio clock: the heartbeat's HEART_LOOKAHEAD (audio.ts), kept
 * here so this file never imports the engine that builds it.
 */
const LOOKAHEAD = 0.2;
/** A start's first bar line falls this long after the call, as the heartbeat's first beat does, in time for the audio thread. */
const START = 0.02;
/** The shortest fade's time constant (s), so a fade of 0, or one that is not a number, still never clicks (GLIDE_FAST). */
const MIN_TAU = 0.02;

// ---- levels and timings (sound design, not spec values; tuned by ear) ----

/** The voice's level into the music bus, and each layer's at full (mazeLayers 1): spare and not loud at urgency 0. */
const VOICE_LEVEL = 0.6;
const LEVEL: Readonly<Record<Layer, number>> = { drone: 0.5, pad: 0.4, pulse: 0.35, tick: 0.6 };
/** The layers glide to a new urgency's mix with this time constant (s), and only once urgency has moved URGENCY_STEP. */
const LAYER_GLIDE = 0.8;
const URGENCY_STEP = 0.004;

/**
 * The drone: two sawtooths at the zone's root, `detune` cents apart, and a sine an octave up, through a lowpass at
 * `cutoff` Hz that a slow LFO sways by ±`sway` Hz; one saw drifts by ±`drift` cents, so their beating never settles.
 * Under it, the maze's air: brown noise in a band at `air` Hz, swelling with the sway. A new zone's root glides in with
 * time constant `glide` s, a slide into the new key; a fresh start takes it with `startGlide`, under its fade in.
 */
const DRONE = {
  detune: [-6, 5], saw: 0.3, octave: 0.12, cutoff: 420, q: 0.9, sway: 140, swayRate: 0.07, drift: 9, driftRate: 0.045,
  air: 650, airQ: 0.8, airLevel: 0.2, airSwell: 0.12, glide: 0.3, startGlide: 0.02,
} as const;
/** The drone's oscillators, as multiples of the root. */
const DRONE_RATIOS = [1, 1, 2] as const;
/**
 * The pad: a triangle per `spread` entry, `octave` semitones over the root, voicing the bar's chord upward (a voice
 * past the chord's last note takes its first an octave up), each off by its `spread` cents and all drifting by
 * ±`drift` cents, seasick and never settled, through a lowpass at `cutoff` Hz. The chord moves at the bar line with
 * time constant `glide` s.
 */
const PAD = { octave: 24, spread: [-7, 4, -3, 6], drift: 10, driftRate: 0.21, cutoff: 2400, mix: 0.12, glide: 0.06 } as const;
/**
 * The pulse: a struck tone on the zone's key note in the octave from MIDI `note` (C5, 523 Hz, up to B5), with an
 * inharmonic partial at `partial` times it, so it knocks like wood. A strike rises with time constant `attack`, holds
 * `hold` s and dies away with `decay`; its pitch moves to a new key with `glide`.
 */
const PULSE = { note: 72, partial: 2.76, partialMix: 0.25, attack: 0.003, hold: 0.012, decay: 0.11, glide: 0.02 } as const;
/** The ticking, on every second step: white noise in a narrow band, a tick at `tick` Hz on the beat, a softer tock at `tock` Hz between. */
const TICK = { tick: 5200, tock: 3400, q: 6, tockLevel: 0.6, attack: 0.0008, hold: 0.003, decay: 0.012 } as const;
/**
 * The resolve: the pulse and the ticking drop with time constant `drop` s, the pad swells to at least `pad` of its
 * level with `swell`, and the chord holds for `hold` of MUSIC.resolve, then dies away, about silent at its end.
 */
const RESOLVE = { drop: 0.12, pad: 0.7, swell: 0.4, hold: 0.4 } as const;
/** A stop or a resolve takes back the strikes scheduled ahead; an envelope already sounding falls with this time constant (s). */
const HALT = 0.02;

/** A strike's shape: rise with time constant `attack`, hold `hold` s, die away with `decay`. */
interface Strike {
  attack: number;
  hold: number;
  decay: number;
}

const finite01 = (x: number): number => (Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0);

/**
 * The maze music's voice, into `out` (the music bus). The director calls play() every frame in the maze by day, stop()
 * at the gates' close or on leaving, and resolve() on coming home during the speed-up.
 */
export class MazeVoice {
  private readonly output: GainNode;
  private readonly layers: Readonly<Record<Layer, GainNode>>;
  private readonly drone: readonly OscillatorNode[];
  private readonly pad: readonly OscillatorNode[];
  private readonly pulseTones: readonly OscillatorNode[];
  private readonly pulseEnv: GainNode;
  /** The tick on the beat, the tock between. */
  private readonly tickEnvs: readonly [GainNode, GainNode];

  private sounding = false;
  /** The zone sounding, and the one asked for, which takes over at the next bar line. */
  private zone = 0;
  private want = 0;
  private tempo = mazeTempo(0);
  /** The audio time of the next step to schedule, its place in the bar, and the bars since the zone's first chord. */
  private next = 0;
  private index = 0;
  private bar = 0;
  /**
   * The next bar line moves the drone's and the pulse's pitch too, the drone's with this time constant (s): after a
   * fresh start, a new zone, or a pick-up (a halt may have taken a new zone's retune back). 0: it doesn't.
   */
  private retune = 0;
  /** The urgency the layers were last mixed for (NaN: none since the start), and the pad's share in that mix. */
  private mixedAt = NaN;
  private padShare = 0;
  /** When the output is about silent: Infinity while it plays, the end of its fade once stopped or resolving. */
  private silentBy = -Infinity;

  constructor(ctx: BaseAudioContext, out: AudioNode, white: AudioBuffer, brown: AudioBuffer) {
    const z = ZONE_MUSIC[0];
    this.output = gain(ctx, 0, out);
    const layer = () => gain(ctx, 0, this.output);
    this.layers = { drone: layer(), pad: layer(), pulse: layer(), tick: layer() };

    const root = midiHz(z.root);
    const droneTone = filter(ctx, 'lowpass', DRONE.cutoff, DRONE.q);
    droneTone.connect(this.layers.drone);
    const saws = DRONE.detune.map((cents) => tone(ctx, 'sawtooth', root, gain(ctx, DRONE.saw, droneTone), cents));
    this.drone = [...saws, tone(ctx, 'sine', root * DRONE_RATIOS[2], gain(ctx, DRONE.octave, droneTone))];
    const air = gain(ctx, DRONE.airLevel, this.layers.drone);
    loop(ctx, brown).connect(filter(ctx, 'bandpass', DRONE.air, DRONE.airQ)).connect(air);
    lfo(ctx, DRONE.swayRate, [[droneTone.frequency, DRONE.sway], [air.gain, DRONE.airSwell]]);
    lfo(ctx, DRONE.driftRate, [[saws[1].detune, DRONE.drift]]);

    const padTone = filter(ctx, 'lowpass', PAD.cutoff);
    padTone.connect(this.layers.pad);
    const padMix = gain(ctx, PAD.mix, padTone);
    this.pad = PAD.spread.map((cents, v) => tone(ctx, 'triangle', midiHz(z.root + PAD.octave + voicing(z.chords[0], v)), padMix, cents));
    lfo(ctx, PAD.driftRate, this.pad.map((o) => [o.detune, PAD.drift] as const));

    this.pulseEnv = gain(ctx, 0, this.layers.pulse);
    const key = keyHz(z.root);
    this.pulseTones = [
      tone(ctx, 'sine', key, this.pulseEnv),
      tone(ctx, 'sine', key * PULSE.partial, gain(ctx, PULSE.partialMix, this.pulseEnv)),
    ];

    const hiss = loop(ctx, white);
    const band = (hz: number): GainNode => {
      const env = gain(ctx, 0, this.layers.tick);
      hiss.connect(filter(ctx, 'bandpass', hz, TICK.q)).connect(env);
      return env;
    };
    this.tickEnvs = [band(TICK.tick), band(TICK.tock)];
  }

  /** The zone sounding, the tempo (bpm) and whether it plays (false once stopped or resolving). */
  get state(): { zone: number; tempo: number; sounding: boolean } {
    return { zone: this.zone, tempo: this.tempo, sounding: this.sounding };
  }

  /**
   * Call every frame in the maze, at the audio time `now`: the music of `zone` (a ZONE_MUSIC index; anything else keeps
   * the zone sounding) at `urgency` (0..1). Stopped or resolving, it fades in over MUSIC.crossfade: picking the grid up
   * where it is while still audible, else afresh on the zone's first chord. A new zone takes over at the next bar line;
   * the tempo and the mix follow urgency at once, so a zone border never stalls the speed-up.
   */
  play(now: number, zone: number, urgency: number): void {
    const u = finite01(urgency);
    if (Number.isInteger(zone) && zone >= 0 && zone < ZONE_MUSIC.length) this.want = zone;
    if (!this.sounding) this.start(now);
    this.mix(now, u);
    this.tempo = mazeTempo(u);
    const step = barSeconds(this.tempo) / STEPS;
    if (this.next < now) {
      // A stall: skip what it missed, on the same grid.
      const missed = Math.ceil((now - this.next) / step), at = this.index + missed;
      this.next += missed * step;
      this.bar += Math.floor(at / STEPS);
      this.index = at % STEPS;
    }
    while (this.next < now + LOOKAHEAD) {
      this.step(this.next);
      this.next += step;
    }
  }

  /**
   * Fades out over `fade` s from `now`, and the strikes scheduled ahead are taken back. A stop asked again with a fade
   * that ends later adds nothing; one that ends sooner (silence(), the gates during a resolve) overtakes it.
   */
  stop(now: number, fade: number): void {
    if (this.sounding) this.halt(now);
    const tau = Math.max(MIN_TAU, (Number.isFinite(fade) ? fade : 0) / 3), by = now + 3 * tau;
    if (!(by < this.silentBy)) return;
    this.silentBy = by;
    const p = this.output.gain;
    p.cancelScheduledValues(now);
    p.setTargetAtTime(0, now, tau);
  }

  /**
   * Coming home during the speed-up: the pulse and the ticking drop out, the bar's chord holds over the drone, and it
   * dies away, about silent MUSIC.resolve s from `now`. Does nothing unless playing.
   */
  resolve(now: number): void {
    if (!this.sounding) return;
    this.halt(now);
    for (const k of ['pulse', 'tick'] as const) {
      const p = this.layers[k].gain;
      p.cancelScheduledValues(now);
      p.setTargetAtTime(0, now, RESOLVE.drop);
    }
    this.layers.pad.gain.setTargetAtTime(Math.max(this.padShare, RESOLVE.pad) * LEVEL.pad, now, RESOLVE.swell);
    const hold = MUSIC.resolve * RESOLVE.hold;
    this.silentBy = now + MUSIC.resolve;
    const p = this.output.gain;
    p.cancelScheduledValues(now);
    // Four time constants from the end of the hold to MUSIC.resolve: about −35 dB by then.
    p.setTargetAtTime(0, now + hold, (MUSIC.resolve - hold) / 4);
  }

  /**
   * Plays again at `now`, fading in over MUSIC.crossfade. Still audible from a stop or a resolve, it picks the grid up
   * where it is (the steps the halt took back are skipped); otherwise it starts afresh: the first bar line in a moment,
   * on the zone's first chord.
   */
  private start(now: number): void {
    this.sounding = true;
    if (now < this.silentBy) this.retune = DRONE.glide;
    else {
      this.zone = this.want;
      this.next = now + START;
      this.index = this.bar = 0;
      this.retune = DRONE.startGlide;
    }
    this.silentBy = Infinity;
    const p = this.output.gain;
    p.cancelScheduledValues(now); // a stop's or a resolve's fade still to come
    p.setTargetAtTime(VOICE_LEVEL, now, MUSIC.crossfade / 3);
  }

  /** Stops playing at `now`: the strikes and the chord changes scheduled ahead are taken back. */
  private halt(now: number): void {
    this.sounding = false;
    this.mixedAt = NaN;
    for (const env of [this.pulseEnv, ...this.tickEnvs]) {
      env.gain.cancelScheduledValues(now);
      env.gain.setTargetAtTime(0, now, HALT); // a strike cut off before its decay was scheduled
    }
    for (const o of [...this.drone, ...this.pad, ...this.pulseTones]) o.frequency.cancelScheduledValues(now);
  }

  /** The layers glide to urgency `u`'s mix, once it has moved enough to matter (or reached 0 or 1). */
  private mix(now: number, u: number): void {
    const last = this.mixedAt;
    if (u === last || (Math.abs(u - last) < URGENCY_STEP && u !== 0 && u !== 1)) return;
    this.mixedAt = u;
    const m = mazeLayers(u);
    this.padShare = m.pad;
    for (const k of LAYERS) this.layers[k].gain.setTargetAtTime(m[k] * LEVEL[k], now, LAYER_GLIDE);
  }

  /** One step at audio time `t`: a bar line's chord, the pulse's strike if the zone's pattern has one, the ticking on every second step. */
  private step(t: number): void {
    const i = this.index;
    if (i === 0) this.barLine(t);
    const accent = ZONE_MUSIC[this.zone].pulse[i];
    if (accent > 0) strike(this.pulseEnv.gain, t, accent, PULSE);
    if (i % 2 === 0) strike(this.tickEnvs[(i / 2) % 2].gain, t, i % 4 === 0 ? 1 : TICK.tockLevel, TICK);
    if (++this.index === STEPS) {
      this.index = 0;
      this.bar++;
    }
  }

  /** A bar line at `t`: a zone asked for takes over here, on its first chord; the pad moves to the bar's chord. */
  private barLine(t: number): void {
    if (this.want !== this.zone) {
      this.zone = this.want;
      this.bar = 0;
      this.retune = DRONE.glide;
    }
    const z = ZONE_MUSIC[this.zone], chord = z.chords[this.bar % z.chords.length];
    this.pad.forEach((o, v) => o.frequency.setTargetAtTime(midiHz(z.root + PAD.octave + voicing(chord, v)), t, PAD.glide));
    const glide = this.retune;
    if (!(glide > 0)) return;
    this.retune = 0;
    const root = midiHz(z.root), key = keyHz(z.root);
    this.drone.forEach((o, v) => o.frequency.setTargetAtTime(root * DRONE_RATIOS[v], t, glide));
    this.pulseTones.forEach((o, v) => o.frequency.setTargetAtTime(v === 0 ? key : key * PULSE.partial, t, PULSE.glide));
  }
}

/** The pad voice `v`'s note in `chord`, upward: past the chord's last note it takes the chord again an octave up. */
function voicing(chord: readonly number[], v: number): number {
  return chord[v % chord.length] + 12 * Math.floor(v / chord.length);
}

/** The pulse's pitch for a zone whose root is MIDI `root`: its key note in the octave from PULSE.note. */
function keyHz(root: number): number {
  return midiHz(PULSE.note + (((root % 12) + 12) % 12));
}

/** A step's strike on an envelope at `t`: only setTargetAtTime, so taking it back (cancelScheduledValues) never jumps. */
function strike(p: AudioParam, t: number, peak: number, s: Strike): void {
  p.setTargetAtTime(peak, t, s.attack);
  p.setTargetAtTime(0, t + s.hold, s.decay);
}

// ---- building blocks (the engine's own are not exported; these set values only while the voice is built) ----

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

/** A long-lived oscillator at `hz`, `cents` off, into `to`, started now. */
function tone(ctx: BaseAudioContext, type: OscillatorType, hz: number, to: AudioNode, cents = 0): OscillatorNode {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = hz;
  o.detune.value = cents;
  o.connect(to);
  o.start();
  return o;
}

/** A long-lived loop of `buffer`, from a random point so no two voices line up, started now. */
function loop(ctx: BaseAudioContext, buffer: AudioBuffer): AudioBufferSourceNode {
  const s = ctx.createBufferSource();
  s.buffer = buffer;
  s.loop = true;
  s.start(0, Math.random() * buffer.duration);
  return s;
}

/** A slow sine at `rate` Hz swaying each param by ± its depth. */
function lfo(ctx: BaseAudioContext, rate: number, targets: readonly (readonly [AudioParam, number])[]): void {
  const o = ctx.createOscillator();
  o.type = 'sine';
  o.frequency.value = rate;
  for (const [param, depth] of targets) {
    const d = gain(ctx, depth);
    o.connect(d);
    d.connect(param);
  }
  o.start();
}

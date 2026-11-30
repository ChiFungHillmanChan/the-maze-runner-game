import { MUSIC } from './musicCue';
import { ZONE_MUSIC, barSeconds, mazeLayers, mazeTempo, midiHz } from './zoneMusic';

// The maze's music, synthesised: a low drone, a high pad on each bar's chord, a struck pulse on the zone's pattern
// and a ticking, each layer levelled by mazeLayers and the whole quickening with mazeTempo. A first draft for the ear:
// the owner tunes it by listening.
//
// - Its nodes (a bank) are built at the first play after silence and let go once a stop's or a resolve's fade has fully
//   ended, so nothing runs while it is silent. While a bank plays, every node is reused: a step is a strike on an
//   envelope, scheduled a little ahead (LOOKAHEAD) as the heartbeat's beats are, and a frame allocates nothing except a
//   new mix when urgency has moved.
// - Steps keep a grid of 16 to the bar. A frame hitch longer than the lookahead skips the steps it missed and the grid
//   holds; nothing bursts out after a stall, and a paused context's clock stands still, so nothing piles up.
// - One voice: a stop or a resolve fades it, and a play while it still has its bank (a step back out through the gate)
//   picks the grid up where it is, so flickering across the gate line never restarts the bar or strikes it again.
// - A new zone crossfades through a bar line: the pad and the pulse ease down before it and the new zone's ease up
//   after, while the drone slides into the new key; the tempo, the mix and the ticking carry straight across.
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
 * time constant `glide` s, a slide into the new key.
 */
const DRONE = {
  detune: [-6, 5], saw: 0.3, octave: 0.12, cutoff: 420, q: 0.9, sway: 140, swayRate: 0.07, drift: 9, driftRate: 0.045,
  air: 650, airQ: 0.8, airLevel: 0.2, airSwell: 0.12, glide: 0.3,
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
/**
 * A zone change's crossfade (s): the pad and the pulse ease down over this long before the bar line it takes over at,
 * and the new zone's up over this long after (about there: three time constants).
 */
const ZONE_EASE = 1.5;
/** A faded bank is let go this many time constants into its fade: about −52 dB, so stopping it never clicks. */
const FADE_STOP = 6;

/** A strike's shape: rise with time constant `attack`, hold `hold` s, die away with `decay`. */
interface Strike {
  attack: number;
  hold: number;
  decay: number;
}

const finite01 = (x: number): number => (Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0);

/** The voice's nodes while it sounds or fades: built at a fresh start, let go once its fade has fully ended. */
interface Bank {
  output: GainNode;
  layers: Readonly<Record<Layer, GainNode>>;
  /** The pad and the pulse go through it, so a zone change can ease them down before its bar line and up after. */
  shift: GainNode;
  drone: readonly OscillatorNode[];
  pad: readonly OscillatorNode[];
  pulseTones: readonly OscillatorNode[];
  pulseEnv: GainNode;
  /** The tick on the beat, the tock between. */
  tickEnvs: readonly [GainNode, GainNode];
  /** Every source in it, all started at the build: stopped when it goes. */
  sources: readonly AudioScheduledSourceNode[];
  /** How many audio nodes the build made for it, sources and all (the dev read's mazeNodes, W-MU). */
  nodes: number;
}

/** The bank's letting go, due at audio time `at`: a silent clock on the audio thread ends then and lets it go. */
interface Release {
  at: number;
  clock: OscillatorNode;
  mute: GainNode;
}

/**
 * The maze music's voice, into `out` (the music bus). The director calls play() every frame in the maze by day, stop()
 * at the gates' close or on leaving, and resolve() on coming home during the speed-up.
 */
export class MazeVoice {
  private readonly ctx: BaseAudioContext;
  private readonly out: AudioNode;
  private readonly white: AudioBuffer;
  private readonly brown: AudioBuffer;
  /** The nodes, from a fresh start until the fade after a stop or a resolve has fully ended; null otherwise. */
  private bank: Bank | null = null;
  private release: Release | null = null;

  private sounding = false;
  /** The zone sounding, and the one asked for, which takes over at a bar line. */
  private zone = 0;
  private want = 0;
  private tempo = mazeTempo(0);
  /** The audio time of the next step to schedule, its place in the bar, and the bars since the zone's first chord. */
  private next = 0;
  private index = 0;
  private bar = 0;
  /** Bar lines still to be scheduled before `want` takes over, the last of them its own; 0 while no change is under way. */
  private shiftIn = 0;
  /**
   * The next bar line moves the drone's and the pulse's pitch too, the drone's with this time constant (s): after a new
   * zone, or a pick-up (a halt may have taken a new zone's retune back). 0: it doesn't.
   */
  private retune = 0;
  /** The urgency the layers were last mixed for (NaN: none since the start), and the pad's share in that mix. */
  private mixedAt = NaN;
  private padShare = 0;
  /** When the output is about silent: Infinity while it plays, the end of its fade once stopped or resolving. */
  private silentBy = -Infinity;
  /** wallClock's time (ms) at the bank's last build, null before the first. */
  private lastBuild: number | null = null;

  /** Builds nothing: the nodes wait for the first play. `wallClock` stamps each build (performance.now() ms; a test's own). */
  constructor(ctx: BaseAudioContext, out: AudioNode, white: AudioBuffer, brown: AudioBuffer, private readonly wallClock: () => number = () => performance.now()) {
    this.ctx = ctx;
    this.out = out;
    this.white = white;
    this.brown = brown;
  }

  /** The zone sounding, the tempo (bpm) and whether it plays (false once stopped or resolving). */
  get state(): { zone: number; tempo: number; sounding: boolean } {
    return { zone: this.zone, tempo: this.tempo, sounding: this.sounding };
  }

  /** The audio nodes its bank holds, 0 with none (before the first play, and once let go): the dev read's (W-MU). */
  get nodes(): number {
    return this.bank?.nodes ?? 0;
  }

  /** performance.now() (ms) at the bank's last build, null before the first; a let-go keeps it: the dev read's (W-MU). */
  get builtAt(): number | null {
    return this.lastBuild;
  }

  /**
   * Call every frame in the maze, at the audio time `now`: the music of `zone` (a ZONE_MUSIC index; anything else keeps
   * the zone sounding) at `urgency` (0..1). Stopped or resolving, it fades in over MUSIC.crossfade: picking the grid up
   * where it is while its fade still has the nodes, else afresh on the zone's first chord. A new zone crossfades in
   * through the first bar line at least ZONE_EASE s ahead; the tempo and the mix follow urgency at once, so a zone
   * border never stalls the speed-up.
   */
  play(now: number, zone: number, urgency: number): void {
    const u = finite01(urgency);
    if (Number.isInteger(zone) && zone >= 0 && zone < ZONE_MUSIC.length) this.want = zone;
    if (this.release && this.release.at <= now) this.letGo(); // its clock's end is still on its way
    if (!this.sounding) this.start(now);
    const b = this.bank!;
    this.mix(b, now, u);
    this.tempo = mazeTempo(u);
    const step = barSeconds(this.tempo) / STEPS;
    if (this.next < now) {
      // A stall: skip what it missed, on the same grid. The bar lines it skipped count towards a zone change.
      const missed = Math.ceil((now - this.next) / step), at = this.index + missed;
      if (this.shiftIn > 0) {
        const skipped = Math.floor((at - 1) / STEPS) - Math.floor((this.index - 1) / STEPS);
        this.shiftIn = Math.max(1, this.shiftIn - skipped);
      }
      this.next += missed * step;
      this.bar += Math.floor(at / STEPS);
      this.index = at % STEPS;
    }
    this.plan(b, now, step);
    while (this.next < now + LOOKAHEAD) {
      this.step(b, this.next);
      this.next += step;
    }
  }

  /**
   * Fades out over `fade` s from `now`, the strikes scheduled ahead taken back, and lets the nodes go once the fade has
   * fully ended. A stop asked again with a fade that ends later adds nothing; one that ends sooner (silence(), the gates
   * during a resolve) overtakes it.
   */
  stop(now: number, fade: number): void {
    if (this.release && this.release.at <= now) this.letGo();
    const b = this.bank;
    if (!b) return;
    if (this.sounding) this.halt(b, now);
    const tau = Math.max(MIN_TAU, (Number.isFinite(fade) ? fade : 0) / 3), by = now + 3 * tau;
    if (!(by < this.silentBy)) return;
    this.silentBy = by;
    const p = b.output.gain;
    p.cancelScheduledValues(now);
    p.setTargetAtTime(0, now, tau);
    this.releaseAt(now + FADE_STOP * tau);
  }

  /**
   * Coming home during the speed-up: the pulse and the ticking drop out, the bar's chord holds over the drone, and it
   * dies away, about silent MUSIC.resolve s from `now`; the nodes go once it has. Does nothing unless playing.
   */
  resolve(now: number): void {
    const b = this.bank;
    if (!this.sounding || !b) return;
    this.halt(b, now);
    for (const k of ['pulse', 'tick'] as const) {
      const p = b.layers[k].gain;
      p.cancelScheduledValues(now);
      p.setTargetAtTime(0, now, RESOLVE.drop);
    }
    b.layers.pad.gain.setTargetAtTime(Math.max(this.padShare, RESOLVE.pad) * LEVEL.pad, now, RESOLVE.swell);
    // Four time constants from the end of the hold to MUSIC.resolve: about −35 dB by then.
    const hold = MUSIC.resolve * RESOLVE.hold, tau = (MUSIC.resolve - hold) / 4;
    this.silentBy = now + MUSIC.resolve;
    const p = b.output.gain;
    p.cancelScheduledValues(now);
    p.setTargetAtTime(0, now + hold, tau);
    this.releaseAt(now + hold + FADE_STOP * tau);
  }

  /** Lets the nodes go at once, whatever they are doing: the context is closing. */
  dispose(): void {
    this.letGo();
  }

  /**
   * Plays again at `now`, fading in over MUSIC.crossfade. While its fade still has the nodes, it picks the grid up
   * where it is (the steps the halt took back are skipped); otherwise it builds them afresh: the first bar line in a
   * moment, on the zone's first chord.
   */
  private start(now: number): void {
    this.sounding = true;
    this.silentBy = Infinity;
    if (this.bank) {
      this.dropClock();
      this.retune = DRONE.glide;
    } else {
      this.zone = this.want;
      this.next = now + START;
      this.index = this.bar = this.shiftIn = this.retune = 0;
      this.bank = build(this.ctx, this.out, this.white, this.brown, this.zone);
      this.lastBuild = this.wallClock();
    }
    const p = this.bank.output.gain;
    p.cancelScheduledValues(now); // a stop's or a resolve's fade still to come
    p.setTargetAtTime(VOICE_LEVEL, now, MUSIC.crossfade / 3);
  }

  /**
   * Stops playing at `now`: the strikes and the chord changes scheduled ahead are taken back, and a zone change under
   * way is called off (the pad and the pulse come back up; a pick-up plans it again).
   */
  private halt(b: Bank, now: number): void {
    this.sounding = false;
    this.mixedAt = NaN;
    this.shiftIn = 0;
    for (const env of [b.pulseEnv, ...b.tickEnvs]) {
      env.gain.cancelScheduledValues(now);
      env.gain.setTargetAtTime(0, now, HALT); // a strike cut off before its decay was scheduled
    }
    for (const o of [...b.drone, ...b.pad, ...b.pulseTones]) o.frequency.cancelScheduledValues(now);
    b.shift.gain.cancelScheduledValues(now);
    b.shift.gain.setTargetAtTime(1, now, ZONE_EASE / 3);
  }

  /** The nodes go once the fade has fully ended, at audio time `at`, unless a play picks them up first. */
  private releaseAt(at: number): void {
    this.dropClock();
    const clock = this.ctx.createOscillator(), mute = gain(this.ctx, 0, this.out); // in the graph, so it runs
    clock.connect(mute);
    const r: Release = { at, clock, mute };
    clock.onended = () => {
      if (this.release === r) this.letGo();
    };
    clock.start();
    clock.stop(at);
    this.release = r;
  }

  /** The release clock, if one runs, stops and goes, its end unheeded. */
  private dropClock(): void {
    const r = this.release;
    this.release = null;
    if (!r) return;
    r.clock.onended = null;
    try {
      r.clock.stop();
    } catch {
      // already ended
    }
    r.clock.disconnect();
    r.mute.disconnect();
  }

  /** Every source in the bank stops and every node goes; the next play builds it again. */
  private letGo(): void {
    this.dropClock();
    const b = this.bank;
    this.bank = null;
    this.sounding = false;
    this.silentBy = -Infinity;
    this.mixedAt = NaN; // the next bank's layers start at 0, so its first play mixes them, whatever the urgency
    if (!b) return;
    for (const src of b.sources) {
      try {
        src.stop();
      } catch {
        // already ended
      }
      src.disconnect();
    }
    b.output.disconnect();
  }

  /** The layers glide to urgency `u`'s mix, once it has moved enough to matter (or reached 0 or 1). */
  private mix(b: Bank, now: number, u: number): void {
    const last = this.mixedAt;
    if (u === last || (Math.abs(u - last) < URGENCY_STEP && u !== 0 && u !== 1)) return;
    this.mixedAt = u;
    const m = mazeLayers(u);
    this.padShare = m.pad;
    for (const k of LAYERS) b.layers[k].gain.setTargetAtTime(m[k] * LEVEL[k], now, LAYER_GLIDE);
  }

  /**
   * A zone asked for: the change takes the first bar line still to be scheduled that is at least ZONE_EASE s ahead,
   * and the pad and the pulse start easing down ZONE_EASE s before it. Asked back for the zone sounding before then, the
   * change is called off and they ease back up.
   */
  private plan(b: Bank, now: number, step: number): void {
    const p = b.shift.gain;
    if (this.want === this.zone) {
      if (this.shiftIn === 0) return;
      this.shiftIn = 0;
      p.cancelScheduledValues(now);
      p.setTargetAtTime(1, now, ZONE_EASE / 3);
      return;
    }
    if (this.shiftIn > 0) return; // under way: its bar line takes whichever zone is asked for then
    let at = this.next + ((STEPS - this.index) % STEPS) * step, lines = 1;
    for (; at - now < ZONE_EASE; lines++) at += STEPS * step;
    this.shiftIn = lines;
    p.setTargetAtTime(0, at - ZONE_EASE, ZONE_EASE / 3);
  }

  /** One step at audio time `t`: a bar line's chord, the pulse's strike if the zone's pattern has one, the ticking on every second step. */
  private step(b: Bank, t: number): void {
    const i = this.index;
    if (i === 0) this.barLine(b, t);
    const accent = ZONE_MUSIC[this.zone].pulse[i];
    if (accent > 0) strike(b.pulseEnv.gain, t, accent, PULSE);
    if (i % 2 === 0) strike(b.tickEnvs[(i / 2) % 2].gain, t, i % 4 === 0 ? 1 : TICK.tockLevel, TICK);
    if (++this.index === STEPS) {
      this.index = 0;
      this.bar++;
    }
  }

  /**
   * A bar line at `t`: a zone change due here takes over, on its first chord, its pad and pulse easing up; the pad
   * moves to the bar's chord.
   */
  private barLine(b: Bank, t: number): void {
    if (this.shiftIn > 0 && --this.shiftIn === 0) {
      this.zone = this.want;
      this.bar = 0;
      this.retune = DRONE.glide;
      // The ease down was planned at the tempo of its asking: after a jump in urgency the bar line can come before it,
      // so whatever of it is still to come is taken back, and the ease up always ends at 1.
      b.shift.gain.cancelScheduledValues(t);
      b.shift.gain.setTargetAtTime(1, t, ZONE_EASE / 3);
    }
    const z = ZONE_MUSIC[this.zone], chord = z.chords[this.bar % z.chords.length];
    b.pad.forEach((o, v) => o.frequency.setTargetAtTime(padHz(z.root, chord, v), t, PAD.glide));
    const glide = this.retune;
    if (!(glide > 0)) return;
    this.retune = 0;
    const root = midiHz(z.root), key = keyHz(z.root);
    b.drone.forEach((o, v) => o.frequency.setTargetAtTime(root * DRONE_RATIOS[v], t, glide));
    b.pulseTones.forEach((o, v) => o.frequency.setTargetAtTime(v === 0 ? key : key * PULSE.partial, t, PULSE.glide));
  }
}

/** A fresh bank for `zone`, into `out`, at its pitches and silent: every source started now. */
function build(ctx: BaseAudioContext, out: AudioNode, white: AudioBuffer, brown: AudioBuffer, zone: number): Bank {
  const z = ZONE_MUSIC[zone], sources: AudioScheduledSourceNode[] = [], from = made;
  const started = <S extends AudioScheduledSourceNode>(s: S): S => (sources.push(s), s);
  const output = gain(ctx, 0, out), shift = gain(ctx, 1, output);
  const layers = { drone: gain(ctx, 0, output), pad: gain(ctx, 0, shift), pulse: gain(ctx, 0, shift), tick: gain(ctx, 0, output) };

  const root = midiHz(z.root);
  const droneTone = filter(ctx, 'lowpass', DRONE.cutoff, DRONE.q);
  droneTone.connect(layers.drone);
  const saws = DRONE.detune.map((cents) => started(tone(ctx, 'sawtooth', root, gain(ctx, DRONE.saw, droneTone), cents)));
  const drone = [...saws, started(tone(ctx, 'sine', root * DRONE_RATIOS[2], gain(ctx, DRONE.octave, droneTone)))];
  const air = gain(ctx, DRONE.airLevel, layers.drone);
  started(loop(ctx, brown)).connect(filter(ctx, 'bandpass', DRONE.air, DRONE.airQ)).connect(air);
  started(lfo(ctx, DRONE.swayRate, [[droneTone.frequency, DRONE.sway], [air.gain, DRONE.airSwell]]));
  started(lfo(ctx, DRONE.driftRate, [[saws[1].detune, DRONE.drift]]));

  const padTone = filter(ctx, 'lowpass', PAD.cutoff);
  padTone.connect(layers.pad);
  const padMix = gain(ctx, PAD.mix, padTone);
  const pad = PAD.spread.map((cents, v) => started(tone(ctx, 'triangle', padHz(z.root, z.chords[0], v), padMix, cents)));
  started(lfo(ctx, PAD.driftRate, pad.map((o) => [o.detune, PAD.drift] as const)));

  const pulseEnv = gain(ctx, 0, layers.pulse);
  const key = keyHz(z.root);
  const pulseTones = [
    started(tone(ctx, 'sine', key, pulseEnv)),
    started(tone(ctx, 'sine', key * PULSE.partial, gain(ctx, PULSE.partialMix, pulseEnv))),
  ];

  const hiss = started(loop(ctx, white));
  const band = (hz: number): GainNode => {
    const env = gain(ctx, 0, layers.tick);
    hiss.connect(filter(ctx, 'bandpass', hz, TICK.q)).connect(env);
    return env;
  };
  const tickEnvs: [GainNode, GainNode] = [band(TICK.tick), band(TICK.tock)];
  return { output, layers, shift, drone, pad, pulseTones, pulseEnv, tickEnvs, sources, nodes: made - from };
}

/** The pad voice `v`'s pitch (Hz) on `chord` over MIDI `root`. */
function padHz(root: number, chord: readonly number[], v: number): number {
  return midiHz(root + PAD.octave + voicing(chord, v));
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

/** The nodes the blocks below have made, all told: build() counts its bank's from it (Bank.nodes). Never read a frame. */
let made = 0;

function gain(ctx: BaseAudioContext, v: number, to?: AudioNode): GainNode {
  made++;
  const n = ctx.createGain();
  n.gain.value = v;
  if (to) n.connect(to);
  return n;
}

function filter(ctx: BaseAudioContext, type: BiquadFilterType, freq: number, q = 0.707): BiquadFilterNode {
  made++;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  return f;
}

/** A long-lived oscillator at `hz`, `cents` off, into `to`, started now. */
function tone(ctx: BaseAudioContext, type: OscillatorType, hz: number, to: AudioNode, cents = 0): OscillatorNode {
  made++;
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
  made++;
  const s = ctx.createBufferSource();
  s.buffer = buffer;
  s.loop = true;
  s.start(0, Math.random() * buffer.duration);
  return s;
}

/** A slow sine at `rate` Hz swaying each param by ± its depth, started now. */
function lfo(ctx: BaseAudioContext, rate: number, targets: readonly (readonly [AudioParam, number])[]): OscillatorNode {
  made++;
  const o = ctx.createOscillator();
  o.type = 'sine';
  o.frequency.value = rate;
  for (const [param, depth] of targets) {
    const d = gain(ctx, depth);
    o.connect(d);
    d.connect(param);
  }
  o.start();
  return o;
}

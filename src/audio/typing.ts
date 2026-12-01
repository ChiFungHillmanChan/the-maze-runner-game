import type { KeyKind } from '../story/typer';

// The dev's keyboard (beta spec §17.1): every typed character of a caption is a key click, synthesised (no samples):
// a short band of noise for the switch and a low thock for the keycap landing. A space is softer and lower, a backspace
// sharper. `jitter` (0..1) varies each key a little, so a line never ticks like a metronome.

/** How loud a key is at the master (the clicks sit under the world's sounds). */
const LEVEL: Readonly<Record<KeyKind, number>> = { key: 0.06, space: 0.045, back: 0.07 };
const BAND: Readonly<Record<KeyKind, number>> = { key: 3200, space: 1600, back: 4200 };
const THOCK: Readonly<Record<KeyKind, number>> = { key: 190, space: 130, back: 220 };

/** Plays one key of `kind` at time `t` into `out`, from the engine's white-noise buffer. */
export function typeClick(ctx: BaseAudioContext, out: AudioNode, white: AudioBuffer, kind: KeyKind, t: number, jitter: number): void {
  const level = LEVEL[kind] * (0.85 + 0.3 * jitter);
  const tick = ctx.createGain();
  tick.gain.value = 0;
  tick.connect(out);
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = BAND[kind] * (0.9 + 0.2 * jitter);
  band.Q.value = 1.4;
  const src = ctx.createBufferSource();
  src.buffer = white;
  src.connect(band).connect(tick);
  tick.gain.setValueAtTime(0, t);
  tick.gain.linearRampToValueAtTime(level, t + 0.002);
  tick.gain.setTargetAtTime(0, t + 0.004, 0.01);
  src.start(t, jitter * Math.max(0, white.duration - 0.1), 0.06);

  const thock = ctx.createOscillator();
  thock.type = 'triangle';
  thock.frequency.value = THOCK[kind] * (0.9 + 0.2 * jitter);
  const body = ctx.createGain();
  body.gain.value = 0;
  thock.connect(body).connect(out);
  body.gain.setValueAtTime(0, t);
  body.gain.linearRampToValueAtTime(level * 0.6, t + 0.003);
  body.gain.setTargetAtTime(0, t + 0.006, 0.014);
  thock.start(t);
  thock.stop(t + 0.09);
}

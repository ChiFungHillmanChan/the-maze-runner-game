import { isPhone, presetBelow, type AutoRecord, type Choice, type Device, type Preset, type ReadonlyAutoRecord } from './settings';

// Auto: read the graphics chip's name, then choose a preset from what a short test measured. Pure, so it runs in Node:
// no three.js, no DOM. The part that does the measuring in the browser builds on these.

export type ChipClass = 'software' | 'integrated' | 'apple' | 'discrete' | 'unknown';

const SOFTWARE = /swiftshader|llvmpipe|softpipe|basic render|software/i;
const APPLE = /apple/i;
// Tested before `INTEGRATED`, so Intel's Arc cards (a model number: A770, B580) and Radeon RX/Pro count as discrete
// although their names say Intel or AMD. Arc without a card's model number ("Arc Graphics", "Arc 140V") is built in.
const DISCRETE = /nvidia|geforce|quadro|\barc(\(tm\))?\s+[ab]\d{3}|radeon\s*(\(tm\))?\s+(rx|pro)\b/i;
// Ryzen's built-in Vega ("Radeon(TM) RX Vega 11 Graphics", "Vega 8 Graphics") says RX, so it is tested before `DISCRETE`.
// A desktop "Radeon RX Vega 56" has no "Graphics" after its number. These strings are from public reports, not devices.
const APU = /radeon\s*(\(tm\))?\s+(rx\s+)?vega\s+\d{1,2}\s+graphics/i;
const INTEGRATED = /intel|\buhd\b|iris|radeon|\bamd\b|mali|adreno|powervr/i;
/** Chrome on a Mac: "ANGLE (Apple, ANGLE Metal Renderer: <the chip>, …)", whatever made the chip (R22h). */
const METAL = /Metal Renderer:\s*(.*)$/i;

/**
 * What kind of chip a WebGL renderer string names. Unreadable or unknown names are 'unknown'. Behind Apple's Metal it
 * reads the chip's own name, so an Intel or AMD Mac is not taken for Apple silicon.
 */
export function classifyRenderer(s: string): ChipClass {
  if (!s.trim()) return 'unknown';
  const name = METAL.exec(s)?.[1] ?? s;
  if (SOFTWARE.test(name)) return 'software';
  if (APPLE.test(name)) return 'apple';
  if (APU.test(name)) return 'integrated';
  if (DISCRETE.test(name)) return 'discrete';
  if (INTEGRATED.test(name)) return 'integrated';
  return 'unknown';
}

/** The chip's name without the wrappers the browser puts around it, for showing to the player. */
export function chipName(s: string): string {
  if (!s.trim()) return 'Unknown graphics';
  if (/swiftshader/i.test(s)) return 'SwiftShader';
  const name = s
    .replace(/^ANGLE \([^,]*,\s*/, '') // the "ANGLE (Vendor, " wrapper
    .replace(/^ANGLE Metal Renderer:\s*/, '') // Apple's Metal prefix
    .replace(/\s+(Direct3D|vs_).*$/, '') // the Direct3D version and shader models after the name
    .replace(/\s*\(0x[0-9a-f]+\)/gi, '') // the hex device id
    .replace(/\s*\([a-z0-9_]+,\s.*$/i, '') // Mesa's tail: " (radeonsi, renoir, LLVM 15.0.7, …), OpenGL 4.6)"
    .replace(/,.*$/, '') // ", Unspecified Version)", ", D3D11)" and whatever else trails
    .trim();
  return name || 'Unknown graphics';
}

/** A touch screen that is not a phone. */
const isTablet = (d: Device): boolean => d.touch && !isPhone(d);

/**
 * The highest preset Auto may pick (R22a): Low on a phone or a software chip, Medium on a tablet or an integrated chip,
 * else High. It never picks Ultra. The test walks down from here.
 */
export function autoCap(chip: ChipClass, d: Device): Preset {
  if (chip === 'software' || isPhone(d)) return 'low';
  if (chip === 'integrated' || isTablet(d)) return 'medium';
  return 'high';
}

/**
 * `r` with its preset brought down to what R22a lets Auto pick for its chip on this device, for a record saved before
 * R22a. What it measured and its confirm mark stay. The same object when it is already within the cap.
 */
export function cappedRecord(r: AutoRecord, d: Device): AutoRecord {
  const cap = autoCap(classifyRenderer(r.renderer), d);
  return presetRank(r.preset) > presetRank(cap) ? { ...r, preset: cap } : r;
}

/**
 * The preset to use when nothing was measured (R22s, spec §6.3.4: today's device rules, made more cautious): one under
 * the cap, never below Low. Medium for an Apple, discrete or unknown chip on a desktop, Low for an integrated chip, a
 * tablet, a phone or a software chip. The title before any test, a run started before the test measured anything, and
 * a record from another chip all stand no higher, so a weak computer the test has not yet measured is never drawn at
 * what it may have found too heavy.
 */
export function fallbackPreset(chip: ChipClass, d: Device): Preset {
  return presetBelow(autoCap(chip, d));
}

/** A frame time that holds 55 fps. */
export const FRAME_FIT_MS = 1000 / 55;
/** The graphics chip's own time for a frame, when it could be read, that still leaves room for the rest. */
export const GPU_FIT_MS = 12;

/** The mean of `samples` after dropping the slowest and the fastest tenth; Infinity for none, so it never fits. */
export function frameMs(samples: readonly number[]): number {
  if (samples.length === 0) return Infinity;
  const sorted = [...samples].sort((a, b) => a - b);
  const drop = Math.floor(sorted.length * 0.1);
  const kept = sorted.slice(drop, sorted.length - drop);
  return kept.reduce((sum, x) => sum + x, 0) / kept.length;
}

/**
 * The median of `samples` (R22b: one hitch is not the pace); Infinity for none, so it never fits. `scratch` is sorted in
 * place of a copy, so a caller that judges every frame can reuse one array: the samples fill its start and Infinity the
 * rest, which sorts last. With none, or one smaller than `samples`, one is made for this call only.
 */
export function medianMs(samples: ArrayLike<number>, scratch?: Float64Array): number {
  const n = samples.length;
  if (n === 0) return Infinity;
  const s = scratch !== undefined && scratch.length >= n ? scratch : new Float64Array(n);
  s.set(samples);
  s.fill(Infinity, n);
  s.sort();
  const mid = n >> 1;
  return n % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export interface Measured {
  preset: Preset;
  ms: number;
  /** Whether `ms` is the graphics chip's own time rather than the whole frame's. */
  gpu: boolean;
  /** The test's time ran out while this preset was being measured: it did not fit (R15h), and the answer is confirmed later (R22d). */
  cut?: boolean;
  /**
   * The graphics chip's own times only: how many draws of the test scene each of the preset's timed frames held (the
   * busy frame, gfx/probe's busyDraws), `ms` being one draw's. Absent on frame times. The saved record keeps none of it.
   */
  k?: number;
}

/** Whether a measured time fits: within the graphics chip's limit for its own time, else the frame's. */
export const fits = (m: { ms: number; gpu?: boolean }): boolean => m.ms <= (m.gpu ? GPU_FIT_MS : FRAME_FIT_MS);

const ORDER: readonly Preset[] = ['low', 'medium', 'high', 'ultra'];
/** A preset's place, Low first. */
export const presetRank = (p: Preset): number => ORDER.indexOf(p);
const rank = presetRank;

/**
 * The highest measured preset, at or below the cap for the chip and the device, that fits; Low if none does. With
 * nothing measured (the test was stopped or never ran) the device fallback, one under the cap (R22s).
 */
export function pickPreset(chip: ChipClass, d: Device, measured: readonly Measured[]): Preset {
  if (measured.length === 0) return fallbackPreset(chip, d);
  const cap = rank(autoCap(chip, d));
  for (const p of ['high', 'medium', 'low'] as const) {
    if (rank(p) > cap) continue;
    const m = measured.find((x) => x.preset === p);
    if (m && fits(m)) return p;
  }
  return 'low';
}

/**
 * Whether Auto has to measure again: it has not yet, the graphics chip is not the one it measured, its answer asked to be
 * confirmed (R22d, or a first loss of the context during the test: lostOnce), or it measured under another look of the
 * test than `look`, today's (PROBE_LOOK), so its pick may be too high for what the test draws now. That last reason is
 * Auto's alone: with a preset or Custom chosen by hand (`choice`) nothing is measured and the record's stamp is left as
 * it is. A record that measured nothing (a software chip's Low, or the test's own crash, or a second loss in a row) has
 * no look to be stale and asks no confirming, so a test that failed is not asked for on every load.
 */
/**
 * Whether `record` is a first loss's of the context during the load test on `renderer` (startup's lostDuringTest,
 * compilehole item 4): Low, unmeasured, asking to be confirmed. No test's answer is so (testRecord asks to confirm only
 * what it measured, and a test stopped after a first loss leaves the loss's record as it was: R22s), so the loss in the
 * test that confirms it is the second in a row.
 */
export function lostOnce(record: Pick<ReadonlyAutoRecord, 'renderer' | 'confirm' | 'measured'>, renderer: string): boolean {
  return record.renderer === renderer && record.confirm === true && record.measured.length === 0;
}

export function needsTest(record: Pick<ReadonlyAutoRecord, 'renderer' | 'confirm' | 'look' | 'measured'> | null, renderer: string, choice: Choice, look: number): boolean {
  if (record === null || record.renderer !== renderer || record.confirm === true) return true;
  return choice === 'auto' && record.measured.length > 0 && record.look !== look;
}

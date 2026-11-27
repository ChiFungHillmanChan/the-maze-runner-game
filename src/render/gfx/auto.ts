import { isPhone, type AutoRecord, type Device, type Preset } from './settings';

// Auto: read the graphics chip's name, then choose a preset from what a short test measured. Pure, so it runs in Node:
// no three.js, no DOM. The part that does the measuring in the browser builds on these.

export type ChipClass = 'software' | 'integrated' | 'apple' | 'discrete' | 'unknown';

const SOFTWARE = /swiftshader|llvmpipe|softpipe|basic render|software/i;
const APPLE = /apple/i;
// Tested before `INTEGRATED`, so Intel Arc and Radeon RX/Pro count as discrete although their names say Intel or AMD.
const DISCRETE = /nvidia|geforce|quadro|\barc\b|radeon(\(tm\))?\s+(rx|pro)\b/i;
const INTEGRATED = /intel|\buhd\b|iris|radeon|\bamd\b|mali|adreno|powervr/i;

/** What kind of chip a WebGL renderer string names. Unreadable or unknown names are 'unknown'. */
export function classifyRenderer(s: string): ChipClass {
  if (!s.trim()) return 'unknown';
  if (SOFTWARE.test(s)) return 'software';
  if (APPLE.test(s)) return 'apple';
  if (DISCRETE.test(s)) return 'discrete';
  if (INTEGRATED.test(s)) return 'integrated';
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
    .replace(/,.*$/, '') // ", Unspecified Version)", ", D3D11)" and whatever else trails
    .trim();
  return name || 'Unknown graphics';
}

/** A touch screen that is not a phone. */
const isTablet = (d: Device): boolean => d.touch && !isPhone(d);

/** The preset to use when nothing was measured: by the chip and the device. */
export function fallbackPreset(chip: ChipClass, d: Device): Preset {
  if (chip === 'software' || isPhone(d)) return 'low';
  if (chip === 'integrated' || isTablet(d)) return 'medium';
  return 'high';
}

/** The highest preset Auto may pick for the chip; it never picks Ultra. */
export function autoCap(chip: ChipClass): Preset {
  return chip === 'software' ? 'low' : chip === 'integrated' ? 'medium' : 'high';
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

export interface Measured {
  preset: Preset;
  ms: number;
  /** Whether `ms` is the graphics chip's own time rather than the whole frame's. */
  gpu: boolean;
}

const ORDER: readonly Preset[] = ['low', 'medium', 'high', 'ultra'];
const rank = (p: Preset): number => ORDER.indexOf(p);

/**
 * The highest measured preset, at or below the chip's cap, that fits; Low if none does. With nothing measured (the
 * test was stopped or never ran) the device fallback.
 */
export function pickPreset(chip: ChipClass, d: Device, measured: readonly Measured[]): Preset {
  if (measured.length === 0) return fallbackPreset(chip, d);
  const cap = rank(autoCap(chip));
  for (const p of ['high', 'medium', 'low'] as const) {
    if (rank(p) > cap) continue;
    const m = measured.find((x) => x.preset === p);
    if (m && m.ms <= (m.gpu ? GPU_FIT_MS : FRAME_FIT_MS)) return p;
  }
  return 'low';
}

/** Whether Auto has to measure again: it has not yet, or the graphics chip is not the one it measured. */
export function needsTest(record: Pick<AutoRecord, 'renderer'> | null, renderer: string): boolean {
  return record === null || record.renderer !== renderer;
}

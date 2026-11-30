import { CONFIG } from '../../config';
import type { KV, QualitySetting } from '../../core/save';
import type { Tier } from '../quality';

// The graphics settings: a choice (Auto, a preset, or Custom) and the values it stands for, kept under their own
// storage key. Pure, so it runs in Node: no three.js, no DOM. The controller, the menu and the scene build on these
// names. Nothing here throws: blocked storage, bad JSON and values of the wrong shape read as the preset's own.

export type Preset = 'low' | 'medium' | 'high' | 'ultra';
export type Choice = 'auto' | Preset | 'custom';
export type ShadowLevel = 'off' | 'low' | 'medium' | 'high' | 'ultra';

export interface GraphicsValues {
  /** Millions of pixels a frame may draw at most: the resolution ceiling a preset sets. */
  pixelBudget: number;
  /**
   * The Husk pool's point lights a run's build makes (of CONFIG.HUSKS.lights at most): fixed for the run, so the scene's
   * light count, and with it every lit program, never changes in play (the story's wiring reads it here at the build; a
   * change mid-run takes effect at the next run). Every lit fragment loops every light, so Low keeps the 3 nearest
   * Husks' (lightkey). A preset sets it, as it sets the pixel budget: no player setting.
   */
  huskLights: number;
  dynamicRes: boolean;
  /** The render scale the player picks, 0.5..1 in 0.05 steps. */
  resScale: number;
  /** Frames per second to hold; 0 is no limit. */
  fpsLimit: 30 | 60 | 0;
  shadows: ShadowLevel;
  ao: boolean;
  grass: 'short' | 'normal' | 'dense';
  detail: 'near' | 'medium' | 'far';
  glow: boolean;
  textures: 'low' | 'high';
  smoothing: boolean;
  fx: 'low' | 'high';
  /** People detail: metres within which people have faces (§6.1); beyond, their model's own features. */
  faces: number;
  /** Whether the game may step the preset down by itself when the frame rate drops. */
  autoSmooth: boolean;
  showFps: boolean;
}

/** A setting the player can change: all of them but the budget and the Husk lights, which only a preset sets. */
export type SettingKey = Exclude<keyof GraphicsValues, 'pixelBudget' | 'huskLights'>;

/**
 * What Auto learned about this device: the renderer it saw, the preset it settled on, and what it measured. The flags
 * are optional and only ever true, so a record saved before them loads as it was.
 */
export interface AutoRecord {
  renderer: string;
  preset: Preset;
  /**
   * Each preset's time; `gpu` when it is the graphics chip's own time rather than the whole frame's (R22e), and `cut` when
   * the test ended while that preset was being measured (its deadline, or a stop: R22s), each saved only when true.
   */
  measured: { preset: Preset; ms: number; gpu?: boolean; cut?: true }[];
  /** The answer is in doubt (far under the cap, or cut short): the next load tests once more (R22d). */
  confirm?: true;
  /**
   * The answer came from a test stopped part-way (R22s: Play, or the page hidden), and is set only with `confirm`. Its
   * walk never finished, so it is no first answer for R22d: the next walk that finishes stands on its own (testRecord).
   */
  stopped?: true;
  /**
   * The look of the test scene that measured this (PROBE_LOOK in gfx/probe when it did). Missing on a record saved before
   * the stamp, or whose stamp was not a positive integer: that reads as a stale stamp, not a corrupt record. Auto
   * measures again when it is not today's look (needsTest). Never set on a record that measured nothing.
   */
  look?: number;
}

/** An auto record, read-only all the way down. */
export interface ReadonlyAutoRecord {
  readonly renderer: string;
  readonly preset: Preset;
  readonly measured: readonly Readonly<AutoRecord['measured'][number]>[];
  readonly confirm?: true;
  readonly stopped?: true;
  readonly look?: number;
}

export interface GraphicsSettings {
  choice: Choice;
  values: GraphicsValues;
  auto: AutoRecord | null;
  firstRunDone: boolean;
  smoothStreak: number;
  steppedLastSession: boolean;
}

export interface Device {
  touch: boolean;
  shortSide: number;
}

export const GRAPHICS_KEY = 'shiftwall.graphics.v1';

/**
 * The settings that do something yet and so are shown: stage 0's, since stage 1b Soft corner shadows and Glow & colour
 * (gfx/finish), and since stage 2 Grass, Detail distance, Texture quality and Fog, smoke & fireflies (the base in look C:
 * its grass, its trees' leaves, its texture sets, and the fire's smoke, mist and motes). The rest wait for their stages.
 */
export const AVAILABLE: ReadonlySet<SettingKey> = new Set<SettingKey>([
  'dynamicRes',
  'resScale',
  'fpsLimit',
  'shadows',
  'ao',
  'grass',
  'detail',
  'glow',
  'textures',
  'smoothing',
  'fx',
  'autoSmooth',
  'showFps',
]);

/** A touch screen smaller than a tablet, by the same cut-off the old Graphics tiers use. */
export function isPhone(d: Device): boolean {
  return d.touch && d.shortSide < CONFIG.QUALITY.tabletShortSide;
}

const PRESETS: readonly Preset[] = ['low', 'medium', 'high', 'ultra'];
const CHOICES: readonly Choice[] = ['auto', ...PRESETS, 'custom'];
const SHADOWS: readonly ShadowLevel[] = ['off', 'low', 'medium', 'high', 'ultra'];

/** The design table: what each preset stands for, before the device trims it. */
const TABLE: Record<Preset, GraphicsValues> = {
  low: { pixelBudget: 1.0, huskLights: 3, dynamicRes: true, resScale: 1, fpsLimit: 60, shadows: 'low', ao: false, grass: 'short', detail: 'near', glow: false, textures: 'low', smoothing: false, fx: 'low', faces: 8, autoSmooth: true, showFps: false },
  medium: { pixelBudget: 2.2, huskLights: 6, dynamicRes: true, resScale: 1, fpsLimit: 60, shadows: 'medium', ao: false, grass: 'normal', detail: 'medium', glow: true, textures: 'high', smoothing: false, fx: 'high', faces: 15, autoSmooth: true, showFps: false },
  high: { pixelBudget: 4.0, huskLights: 6, dynamicRes: true, resScale: 1, fpsLimit: 60, shadows: 'high', ao: true, grass: 'normal', detail: 'far', glow: true, textures: 'high', smoothing: true, fx: 'high', faces: 25, autoSmooth: true, showFps: false },
  ultra: { pixelBudget: 8.0, huskLights: 6, dynamicRes: false, resScale: 1, fpsLimit: 0, shadows: 'ultra', ao: true, grass: 'dense', detail: 'far', glow: true, textures: 'high', smoothing: true, fx: 'high', faces: 40, autoSmooth: false, showFps: false },
};

/**
 * A setting's value as device `d` may have it: a phone never draws 4096 px shadows (spec §6.6, R22l), so Ultra shadows
 * are High there. Everything else as given.
 */
export function forDevice<K extends keyof GraphicsValues>(k: K, v: GraphicsValues[K], d: Device): GraphicsValues[K] {
  return k === 'shadows' && v === 'ultra' && isPhone(d) ? ('high' as GraphicsValues[K]) : v;
}

/**
 * A fresh copy of `p`'s values for `d`: Low on a phone draws no shadows and holds 30 fps, to spare the battery, and a
 * phone's Ultra shadows are High (forDevice).
 */
export function presetValues(p: Preset, d: Device): GraphicsValues {
  const v = { ...TABLE[p] };
  if (p === 'low' && isPhone(d)) {
    v.shadows = 'off';
    v.fpsLimit = 30;
  }
  v.shadows = forDevice('shadows', v.shadows, d);
  return v;
}

/**
 * Each setting's levels, lightest first: what "lower" means for it (R22i), for lowering a Custom mix and for checking a
 * keep-smooth step. Dynamic resolution and Keep it smooth on are the lighter, as each lets the game lower itself; a
 * frame rate limit of 0 is none, the heaviest. The pixel budget, the Husk lights, the scale and the faces go by value.
 * Show frame rate is a display preference and has no order: lowering never touches it.
 */
const LIGHTEST_FIRST: { readonly [K in Exclude<keyof GraphicsValues, 'pixelBudget' | 'huskLights' | 'resScale' | 'faces' | 'showFps'>]: readonly GraphicsValues[K][] } = {
  dynamicRes: [true, false],
  fpsLimit: [30, 60, 0],
  shadows: SHADOWS,
  ao: [false, true],
  grass: ['short', 'normal', 'dense'],
  detail: ['near', 'medium', 'far'],
  glow: [false, true],
  textures: ['low', 'high'],
  smoothing: [false, true],
  fx: ['low', 'high'],
  autoSmooth: [true, false],
};

/** A setting's levels, lightest first; undefined for one that goes by value or has no order. */
export function levelsOf<K extends keyof GraphicsValues>(k: K): readonly GraphicsValues[K][] | undefined {
  return (LIGHTEST_FIRST as Partial<Record<keyof GraphicsValues, readonly unknown[]>>)[k] as readonly GraphicsValues[K][] | undefined;
}

/** How heavy `v` is for setting `k`, to compare with another of its levels; null when it has no place (Show frame rate). */
function weight<K extends keyof GraphicsValues>(k: K, v: GraphicsValues[K]): number | null {
  if (k === 'showFps') return null;
  const levels = levelsOf(k);
  if (levels === undefined) return typeof v === 'number' ? v : null;
  const i = levels.indexOf(v);
  return i < 0 ? null : i;
}

/** Whether `a` is strictly lighter than `b` for setting `k`; never for a level with no place. */
export function lighter<K extends keyof GraphicsValues>(k: K, a: GraphicsValues[K], b: GraphicsValues[K]): boolean {
  const wa = weight(k, a);
  const wb = weight(k, b);
  return wa !== null && wb !== null && wa < wb;
}

/** `v` with each setting no heavier than `cap`'s: `cap`'s level where it is lighter, else `v`'s own (R22i). A fresh object. */
export function capValues(v: Readonly<GraphicsValues>, cap: Readonly<GraphicsValues>): GraphicsValues {
  const out = { ...v };
  const take = <K extends keyof GraphicsValues>(k: K): void => {
    if (lighter(k, cap[k], v[k])) out[k] = cap[k];
  };
  (Object.keys(out) as (keyof GraphicsValues)[]).forEach(take);
  return out;
}

/** One check per field: whether a stored value is one the setting allows. */
const VALID: { [K in keyof GraphicsValues]: (x: unknown) => x is GraphicsValues[K] } = {
  pixelBudget: (x): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0.5 && x <= 8,
  huskLights: (x): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 1 && x <= CONFIG.HUSKS.lights,
  dynamicRes: isBool,
  resScale: (x): x is number => typeof x === 'number' && x >= 0.5 && x <= 1 && Math.abs(x * 20 - Math.round(x * 20)) < 1e-6,
  fpsLimit: (x): x is 30 | 60 | 0 => x === 30 || x === 60 || x === 0,
  shadows: (x): x is ShadowLevel => SHADOWS.includes(x as ShadowLevel),
  ao: isBool,
  grass: (x): x is 'short' | 'normal' | 'dense' => x === 'short' || x === 'normal' || x === 'dense',
  detail: (x): x is 'near' | 'medium' | 'far' => x === 'near' || x === 'medium' || x === 'far',
  glow: isBool,
  textures: (x): x is 'low' | 'high' => x === 'low' || x === 'high',
  smoothing: isBool,
  fx: (x): x is 'low' | 'high' => x === 'low' || x === 'high',
  faces: (x): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 1 && x <= 40,
  autoSmooth: isBool,
  showFps: isBool,
};

function isBool(x: unknown): x is boolean {
  return typeof x === 'boolean';
}

const isPreset = (x: unknown): x is Preset => PRESETS.includes(x as Preset);
const isChoice = (x: unknown): x is Choice => CHOICES.includes(x as Choice);

/** `raw`'s fields where they are allowed, else `base`'s: one bad field never costs the others. `only` limits which are read. */
function readValues(raw: unknown, base: GraphicsValues, only?: (keyof GraphicsValues)[]): GraphicsValues {
  const out = { ...base };
  if (typeof raw !== 'object' || raw === null) return out;
  const r = raw as Record<string, unknown>;
  const set = <K extends keyof GraphicsValues>(k: K): void => {
    if (VALID[k](r[k])) out[k] = r[k] as GraphicsValues[K];
  };
  (only ?? (Object.keys(VALID) as (keyof GraphicsValues)[])).forEach(set);
  return out;
}

function readAuto(raw: unknown): AutoRecord | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const a = raw as Record<string, unknown>;
  if (typeof a.renderer !== 'string' || !isPreset(a.preset) || !Array.isArray(a.measured)) return null;
  const measured: AutoRecord['measured'] = [];
  for (const m of a.measured) {
    const e = m as { preset?: unknown; ms?: unknown; gpu?: unknown; cut?: unknown } | null;
    if (typeof e !== 'object' || e === null || !isPreset(e.preset) || typeof e.ms !== 'number' || !Number.isFinite(e.ms)) return null;
    const one: AutoRecord['measured'][number] = e.gpu === true ? { preset: e.preset, ms: e.ms, gpu: true } : { preset: e.preset, ms: e.ms };
    if (e.cut === true) one.cut = true;
    measured.push(one);
  }
  const record: AutoRecord = { renderer: a.renderer, preset: a.preset, measured };
  if (a.confirm === true) record.confirm = true;
  if (a.stopped === true) record.stopped = true;
  if (typeof a.look === 'number' && Number.isInteger(a.look) && a.look >= 1) record.look = a.look;
  return record;
}

function readStored(kv: KV | null): unknown {
  try {
    const raw = kv?.getItem(GRAPHICS_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/**
 * The stored settings, or on a first start (nothing stored, or nothing readable) the old Graphics row's choice: High
 * and Low carry over as those presets, Auto as Auto. Auto takes the values of today's `autoPreset` and a named preset
 * those of the table, so a saved one follows later retuning; both keep the saved Show frame rate. Only Custom keeps its
 * stored values, field by field: a field that is missing or not allowed takes the Medium preset's, but for the Husk
 * lights, which take those of the preset the mix stands on (presetOf), as a mix keeps its preset's: a mix saved before
 * they were a value, on Low's shadows, keeps Low's.
 */
export function loadGraphics(kv: KV | null, d: Device, legacy: QualitySetting, autoPreset: Preset): GraphicsSettings {
  const s = readStored(kv) as Record<string, unknown> | null;
  const stored = typeof s === 'object' && s !== null && !Array.isArray(s) && isChoice(s.choice) ? s : null;
  const choice: Choice = stored ? (stored.choice as Choice) : legacy;
  const base = presetValues(choice === 'auto' ? autoPreset : choice === 'custom' ? 'medium' : choice, d);
  const whole = (x: unknown): number => (typeof x === 'number' && Number.isInteger(x) && x >= 0 ? x : 0);
  const values = stored ? readValues(stored.values, base, choice === 'custom' ? undefined : ['showFps']) : base;
  values.shadows = forDevice('shadows', values.shadows, d); // a mix saved on a desktop and read on a phone (R22l)
  if (choice === 'custom' && !VALID.huskLights((stored?.values as { huskLights?: unknown } | null | undefined)?.huskLights)) {
    values.huskLights = presetValues(legacyTier(values), d).huskLights;
  }
  return {
    choice,
    // Only Custom keeps its stored values, so a saved preset follows the table when later stages retune it. Show frame
    // rate is a display preference and is kept in every case.
    values,
    auto: stored ? readAuto(stored.auto) : null,
    firstRunDone: stored?.firstRunDone === true,
    smoothStreak: whole(stored?.smoothStreak),
    steppedLastSession: stored?.steppedLastSession === true,
  };
}

/** False when there is no storage or the write was refused; never throws. */
export function saveGraphics(kv: KV | null, s: GraphicsSettings): boolean {
  if (!kv) return false;
  try {
    kv.setItem(
      GRAPHICS_KEY,
      JSON.stringify({
        choice: s.choice,
        values: s.values,
        auto: s.auto,
        firstRunDone: s.firstRunDone,
        smoothStreak: s.smoothStreak,
        steppedLastSession: s.steppedLastSession,
      }),
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * `c` as the choice: a preset (or Auto, by `autoPreset`) brings its values, all but Show frame rate, which is the
 * player's display preference and stays; Custom keeps the values in hand.
 */
export function choose(s: GraphicsSettings, c: Choice, d: Device, autoPreset: Preset): GraphicsSettings {
  if (c === 'custom') return { ...s, choice: c };
  return { ...s, choice: c, values: { ...presetValues(c === 'auto' ? autoPreset : c, d), showFps: s.values.showFps } };
}

/** One setting changed by hand: the choice becomes Custom and the other values stay. Show frame rate leaves the choice be. */
export function setValue<K extends SettingKey>(s: GraphicsSettings, k: K, v: GraphicsValues[K]): GraphicsSettings {
  return { ...s, choice: k === 'showFps' ? s.choice : 'custom', values: { ...s.values, [k]: v } };
}

/** The old tier a set of values draws like: by its shadows, the part that cost the most. */
export function legacyTier(v: GraphicsValues): Tier {
  if (v.shadows === 'off' || v.shadows === 'low') return 'low';
  return v.shadows === 'medium' ? 'medium' : 'high';
}

/** The preset the settings stand on: Auto's, the choice itself, or for Custom the nearest by its old tier. */
export function presetOf(s: Pick<GraphicsSettings, 'choice' | 'values'>, autoPreset: Preset): Preset {
  if (s.choice === 'auto') return autoPreset;
  return s.choice === 'custom' ? legacyTier(s.values) : s.choice;
}

/** The next preset down; Low is the floor. */
export function presetBelow(p: Preset): Preset {
  return p === 'ultra' ? 'high' : p === 'high' ? 'medium' : 'low';
}

/**
 * One preset lower than where the settings stand, never heavier in any setting:
 * - a named preset: the one below, by name;
 * - Auto (R22j): Auto's record for `renderer` goes one preset lower (a record of what it measured keeps that, and asks
 *   no more to be confirmed; with none, or another chip's, an unmeasured one below the guess), and the choice stays Auto,
 *   so later tests still reach the player;
 * - Custom (R22i): each setting takes the lower preset's level only where that is lighter, and keeps its own otherwise.
 *   It stays Custom. At the floor nothing changes.
 */
export function lowerOne(s: GraphicsSettings, d: Device, autoPreset: Preset, renderer: string): GraphicsSettings {
  const to = presetBelow(presetOf(s, autoPreset));
  if (s.choice === 'custom') return { ...s, values: capValues(s.values, presetValues(to, d)) };
  if (s.choice !== 'auto') return choose(s, to, d, autoPreset);
  const r = s.auto;
  const auto: AutoRecord = r !== null && r.renderer === renderer ? { renderer, preset: to, measured: r.measured.map((m) => ({ ...m })), ...(r.look === undefined ? {} : { look: r.look }) } : { renderer, preset: to, measured: [] };
  return choose({ ...s, auto }, 'auto', d, to);
}

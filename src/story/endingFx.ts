import { tr } from '../core/i18n';
import { S5_TEXTS } from './script/s5';
import { columns, planLine, type Fills } from './typer';

// The endings' special screens and effects (beta spec §17.10; beta stage 11): what an ending's scene turns on and off
// with its `fx` cues (story/scene), and what the screens show at a moment of the scene. The scene is data; the game's
// EndingFxSystem keeps the effects on and draws them (ui/endingFx, audio/endingSounds, render). Also the time a dev
// line takes in the dev's caption, so a scene leaves it room, and the script's S5.2 texts as the screens print them.
// Pure.

/**
 * The effects a scene can turn on: the frame held still (`freeze`), one buffer of sound repeating (`stuck`), Not
 * Responding's black screen (`crash`), Sunset's photo-mode camera icon (`camera`), Swap's monitor (`monitor`), a slip of
 * board text (`slip`), Recycle Bin's ceiling bar (`bar`) and its beds going (`beds`), MAZE!!'s credits (`credits`) and
 * tune (`tune`), White's void (`white`), No Walls' walls (`walls`), and Keep Them Company's second sitter (`sitter`).
 */
export const ENDING_FX = ['freeze', 'stuck', 'crash', 'camera', 'monitor', 'slip', 'bar', 'beds', 'credits', 'tune', 'white', 'walls', 'sitter'] as const;
export type EndingFx = (typeof ENDING_FX)[number];

/** The states each effect's cue may name: `off` takes it down; the others put it up (or change it). */
export const FX_STATES: Readonly<Record<EndingFx, readonly string[]>> = {
  freeze: ['on', 'off'],
  stuck: ['on', 'off'],
  crash: ['on', 'off'],
  camera: ['on', 'off'],
  monitor: ['on', 'off'],
  slip: ['double', 'out', 'off'],
  bar: ['on', 'off'],
  beds: ['on', 'off'],
  credits: ['on', 'off'],
  tune: ['on', 'off'],
  white: ['on', 'off'],
  walls: ['down', 'rise', 'off'],
  sitter: ['on', 'off'],
};

export function isEndingFx(x: unknown): x is EndingFx {
  return typeof x === 'string' && (ENDING_FX as readonly string[]).includes(x);
}

/** An effect as its last cue left it: its state, the scene time it came, and the seconds its change takes (0: at once). */
export interface FxOn {
  state: string;
  at: number;
  over: number;
}

/** The effects up now, each as its last cue left it. */
export type FxActive = Partial<Record<EndingFx, FxOn>>;

// ---- the script's texts

/**
 * S5.2's text `id` as a screen prints it: the parts the script cell puts in backticks, in order (the cell's other words
 * say how it is shown), in the language on. `bin.bar` is one part with `{n}` in it; `first.credits` four.
 */
export function scriptTexts(id: string): string[] {
  const en = S5_TEXTS[id];
  if (en === undefined) throw new Error(`S5.2 has no text "${id}"`);
  const cell = tr(en); // the translation keeps the cell's backticks: the parts are taken from it
  return [...cell.matchAll(/`([^`]*)`/g)].map((m) => m[1]!);
}

// ---- the dev's lines in a scene

/**
 * The dev's caption's timing (game/devVoice: HOLD_MIN, HOLD_MAX, the hold per character and LINE_GAP), mirrored here so a
 * scene can be timed without the game; a test keeps the two equal.
 */
export const DEV_HOLD = Object.freeze({ min: 2.5, max: 6, perChar: 0.055, gap: 0.35 });

/** Seconds the dev's caption takes over `text`: typed (story/typer), held to be read, and the gap before the next line. */
export function devSpan(text: string, fills: Fills = {}): number {
  const plan = planLine(tr(text), fills);
  const hold = Math.min(DEV_HOLD.max, Math.max(DEV_HOLD.min, columns(plan.final) * DEV_HOLD.perChar));
  return plan.length / 1000 + hold + DEV_HOLD.gap;
}

// ---- the screens

/** What the endings' special screens show at a moment (ui/endingFx draws it). */
export interface FxScreens {
  /** Not Responding's black screen and its white text (S5.2 crash.text), or null. */
  crash: string | null;
  /** Sunset's photo-mode camera icon, at the screen's edge. */
  camera: boolean;
  /** Swap's monitor: the bezel round the picture. */
  monitor: boolean;
  /** A slip of board text pinned up (Stand-In's notes, Off the Map's log): its lines, or null. */
  slip: readonly string[] | null;
  /** Recycle Bin's bar on the tunnel's ceiling: its label and how full it is (0..1), or null. */
  bar: { label: string; value: number } | null;
  /** The First Game's credits: their lines and how many show so far, or null. */
  credits: { lines: readonly string[]; shown: number } | null;
  /** White's void over the picture: 0 none, 1 all white. */
  white: number;
}

export const NO_SCREENS: FxScreens = Object.freeze({ crash: null, camera: false, monitor: false, slip: null, bar: null, credits: null, white: 0 });

/** What the screens need of the run: the bar's count (Recycle Bin's items: binCount). */
export interface FxContext {
  items: number;
}

/** How far a change begun at `on.at` over `on.over` seconds has got by `t`, 0..1 (1 at once for a change with no time). */
export function fxProgress(on: FxOn, t: number): number {
  if (on.over <= 0) return t >= on.at ? 1 : 0;
  return Math.min(1, Math.max(0, (t - on.at) / on.over));
}

const SLIPS: Readonly<Record<string, string>> = { double: 'double.notes', out: 'out.log' };

/** The screens the effects `active` show at scene time `t`. */
export function fxScreens(active: FxActive, t: number, ctx: FxContext): FxScreens {
  const on = (fx: EndingFx): FxOn | null => {
    const a = active[fx];
    return a && a.state !== 'off' ? a : null;
  };
  const slip = on('slip'), bar = on('bar'), credits = on('credits'), white = on('white');
  const creditLines = scriptTexts('first.credits');
  return {
    crash: on('crash') ? scriptTexts('crash.text')[0]! : null,
    camera: on('camera') !== null,
    monitor: on('monitor') !== null,
    slip: slip ? scriptTexts(SLIPS[slip.state] ?? 'out.log') : null,
    bar: bar ? { label: scriptTexts('bin.bar')[0]!.replace('{n}', String(ctx.items)), value: fxProgress(bar, t) } : null,
    // The credits come up a line at a time over the cue's `over`.
    credits: credits ? { lines: creditLines, shown: Math.min(creditLines.length, 1 + Math.floor(fxProgress(credits, t) * creditLines.length)) } : null,
    white: white ? fxProgress(white, t) : 0,
  };
}

/** Recycle Bin's count (S5.2 bin.bar's `{n}`): every sleeper in `_cut/` now, and you, the one more item. */
export function binCount(sleepers: number): number {
  return Math.max(0, sleepers) + 1;
}

// ---- Recycle Bin's beds

/** Of the bin's run, the share each bed takes as a grey square before it is gone; the last bed goes by BIN_SPAN. */
export const BIN_SQUARE = 0.08;
export const BIN_SPAN = 0.85;

/**
 * `_cut/`'s beds and sleepers as the bin empties them, `progress` (0..1) of the way: one by one, the furthest from `from`
 * (where you stand) first, each a grey square (`square`) for a moment and then gone (`gone`, which draws nothing). A
 * sleeper goes with its bed (the same `key`, its plate). The rest of `props` stand as they are.
 */
export function binDress<P extends { id: string; key?: string; state: string; x: number; z: number }>(props: readonly P[], progress: number, from: { x: number; z: number }): P[] {
  const beds = props.filter((p) => p.id === 'bed').sort((a, b) => Math.hypot(b.x - from.x, b.z - from.z) - Math.hypot(a.x - from.x, a.z - from.z));
  if (beds.length === 0) return [...props];
  const step = BIN_SPAN / beds.length, stateOf = new Map<string | undefined, string>();
  beds.forEach((b, i) => {
    const at = i * step;
    if (progress >= at + BIN_SQUARE) stateOf.set(b.key, 'gone');
    else if (progress >= at) stateOf.set(b.key, 'square');
  });
  return props.map((p) => {
    const s = (p.id === 'bed' || p.id === 'sleeper') ? stateOf.get(p.key) : undefined;
    return s ? { ...p, state: s } : p;
  });
}

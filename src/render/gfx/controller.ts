import type { KV } from '../../core/save';
import { stepNotice, streakNotice } from './copy';
import { KeepSmooth } from './smooth';
import { AVAILABLE, choose, lowerOne, presetBelow, presetOf, saveGraphics, setValue } from './settings';
import type { AutoRecord, Choice, Device, GraphicsSettings, GraphicsValues, Preset, SettingKey } from './settings';

// The graphics controller: the player's saved settings, and this session's automatic "keep it smooth" steps on top of
// them. It applies both to the scene through a small view, hands the frame-rate limit to the loop, and tells the player
// what it did. Pure but for the view and the storage, so it runs in Node. Steps are never saved.

export interface GraphicsView {
  /** Applies the values at `scale`. True when shadows turned on or off, so the shaders must be recompiled. */
  applyGraphics(v: Readonly<GraphicsValues>, scale: number): boolean;
}

/** Changing one of these starts keeping-it-smooth afresh: it sets the scale's floor, top or the frame rate it aims for. */
const RESTARTS: ReadonlySet<SettingKey> = new Set<SettingKey>(['dynamicRes', 'resScale', 'fpsLimit']);

/** How early (ms) a frame may come and still be due under the frame-rate limit: frame times jitter a little. */
const DUE_SLACK_MS = 2;

/** A streak of this many sessions in a row that needed a step suggests the preset below. */
const STREAK = 3;

/** An auto record, read-only all the way down. */
export interface ReadonlyAutoRecord {
  readonly renderer: string;
  readonly preset: Preset;
  readonly measured: readonly Readonly<AutoRecord['measured'][number]>[];
}

/** What a caller may read: the saved settings, read-only all the way down, so a caller cannot corrupt what is saved. */
export type ReadonlySettings = Readonly<Omit<GraphicsSettings, 'values' | 'auto'>> & {
  readonly values: Readonly<GraphicsValues>;
  readonly auto: ReadonlyAutoRecord | null;
};

/** Whether two sets of values are the same, field by field. */
function sameValues(a: Readonly<GraphicsValues>, b: Readonly<GraphicsValues>): boolean {
  return (Object.keys(a) as (keyof GraphicsValues)[]).every((k) => a[k] === b[k]);
}

/** The levels of each setting a step can lower, lowest first: a step must be strictly below the saved level. */
const LEVELS: Partial<Record<SettingKey, readonly unknown[]>> = {
  shadows: ['off', 'low', 'medium', 'high', 'ultra'],
  grass: ['short', 'normal', 'dense'],
  detail: ['near', 'medium', 'far'],
  fx: ['low', 'high'],
  ao: [false, true],
  glow: [false, true],
};

/** Whether `level` is strictly below `saved` for `key`. A setting with no levels never is. */
function below(key: SettingKey, level: unknown, saved: unknown): boolean {
  const order = LEVELS[key];
  return order !== undefined && order.indexOf(level) < order.indexOf(saved) && order.indexOf(level) >= 0;
}

type Step = { key: SettingKey; prior: GraphicsValues[SettingKey] };

export class GraphicsController {
  private s: GraphicsSettings;
  private view: GraphicsView | null = null;
  private smooth: KeepSmooth;
  /** This session's automatic steps: a setting and the level it now stands at, in the order they came. */
  private readonly steps = new Map<SettingKey, GraphicsValues[SettingKey]>();
  /** The step taken last and the level it replaced, for KeepSmooth to undo; null once it cannot. */
  private lastStep: Step | null = null;
  /** The settings the player undid: never stepped again this session. One set, reused. */
  private readonly blocked = new Set<SettingKey>();
  /** The saved values with the steps on top; replaced (never changed) when either changes. */
  private eff: GraphicsValues;
  private readonly subs = new Set<() => void>();
  /** Whether a view asked for a recompile that frame() has not yet reported. */
  private pending = false;
  /** When the last frame let through was due (the limit's phase); -Infinity before the first. */
  private last = -Infinity;
  /** Whether the session before this one took a step, as saved at load. */
  private readonly steppedLastSession: boolean;
  /** Whether this session has had a step kept: the first one counts toward the streak, and only the first. */
  private counted = false;
  /** The step KeepSmooth was judging when frame() last looked, so that a judgement is seen without allocating. */
  private watching: SettingKey | null = null;

  constructor(
    private readonly kv: KV | null,
    s: GraphicsSettings,
    private readonly d: Device,
    private readonly fallback: () => Preset,
    private readonly notify: (text: string) => void,
    private readonly available: ReadonlySet<SettingKey> = AVAILABLE,
  ) {
    this.steppedLastSession = s.steppedLastSession;
    this.s = { ...s, steppedLastSession: false };
    // Auto's values follow the preset Auto stands on today, whatever was saved.
    if (this.s.choice === 'auto') this.s = choose(this.s, 'auto', d, this.autoPreset());
    this.eff = this.s.values;
    this.smooth = new KeepSmooth(this.eff);
    this.save();
  }

  /** As saved. */
  get settings(): ReadonlySettings {
    return this.s;
  }

  /** The saved values with this session's automatic steps on top. The same object until something changes. */
  effective(): Readonly<GraphicsValues> {
    return this.eff;
  }

  /** Settings stepped down this session. */
  lowered(): SettingKey[] {
    return [...this.steps.keys()];
  }

  /** The render scale to draw at now. */
  get scale(): number {
    return this.smooth.scale;
  }

  /** The preset Auto stands on: what Auto measured on this device, or the device's own guess. */
  autoPreset(): Preset {
    return this.s.auto?.preset ?? this.fallback();
  }

  /** Saves the choice; clears this session's steps, blocks and KeepSmooth. */
  choose(c: Choice): void {
    this.s = choose(this.s, c, this.d, this.autoPreset());
    this.restart();
    this.saveApplyNotify();
  }

  /** Saves one value (the choice becomes Custom) and drops that setting's step. */
  set<K extends SettingKey>(k: K, v: GraphicsValues[K]): void {
    this.s = setValue(this.s, k, v);
    this.dropStep(k);
    this.refresh();
    if (RESTARTS.has(k)) {
      this.rebuildSmooth();
      this.lastStep = null;
    }
    if (k === 'fpsLimit') this.last = -Infinity;
    this.saveApplyNotify();
  }

  /** Drops the setting's step and blocks it for the rest of the session. */
  undo(k: SettingKey): void {
    this.dropStep(k);
    this.blocked.add(k);
    this.refresh();
    this.apply();
    this.emit();
  }

  /** Saves one preset lower than where the settings stand, and returns it. */
  lowerOne(): Preset {
    this.s = lowerOne(this.s, this.d, this.autoPreset());
    this.restart();
    this.saveApplyNotify();
    return this.s.choice as Preset;
  }

  /** Saves what Auto learned; when Auto is the choice, its values follow. */
  setAuto(r: AutoRecord): void {
    this.s = { ...this.s, auto: r };
    if (this.s.choice === 'auto') {
      this.s = choose(this.s, 'auto', this.d, this.autoPreset());
      this.refresh();
      this.rebuildSmooth();
      this.lastStep = null;
      this.last = -Infinity;
      this.saveApplyNotify();
      return;
    }
    this.save();
    this.emit();
  }

  /**
   * Auto with nothing measured stands on the device's guess, which can change once the graphics chip is read (the
   * fallback closure): its values follow it. Saves no record, so the test still runs; does nothing when the guess
   * gives the same values, Auto has measured, or Auto is not the choice.
   */
  refreshAuto(): void {
    if (this.s.choice !== 'auto' || this.s.auto !== null) return;
    const next = choose(this.s, 'auto', this.d, this.autoPreset());
    if (sameValues(next.values, this.s.values)) return;
    this.s = next;
    this.refresh();
    this.rebuildSmooth();
    this.lastStep = null;
    this.last = -Infinity;
    this.saveApplyNotify();
  }

  markFirstRunDone(): void {
    this.s = { ...this.s, firstRunDone: true };
    this.save();
    this.emit();
  }

  /** Gives the scene a view and applies the effective values to it at once. */
  attach(view: GraphicsView | null): void {
    this.view = view;
    this.apply();
  }

  /**
   * Counts one played frame of `played` seconds, and applies what keeping-it-smooth decides. True when shadows were
   * turned on or off since the last call, so the shaders must be recompiled. Allocates nothing unless something changes.
   */
  frame(played: number): boolean {
    const r = this.smooth.frame(played, this.eff, this.blocked, this.available);
    const watched = this.watching;
    if (watched !== null && this.smooth.pending !== watched) this.judged(watched, r);
    if (r !== null) {
      if (r.kind === 'scale') this.apply();
      else if (r.kind === 'step') this.step(r.key, r.to);
      else this.drop(r.key);
    }
    this.watching = this.smooth.pending;
    if (!this.pending) return false;
    this.pending = false;
    return true;
  }

  /**
   * Whether a frame is due at `now` (ms) under the frame-rate limit. The limit keeps its phase: each frame let through
   * moves the time it was due by one interval, not to `now`, so 30 holds 30 a second on a 75, 100 or 144 Hz display
   * too. After a stall of two intervals or more (and at the first frame) it starts again from `now`: a frame skipped is
   * not made up.
   */
  drawDue(now: number): boolean {
    const limit = this.eff.fpsLimit;
    if (limit === 0) {
      this.last = now;
      return true;
    }
    const interval = 1000 / limit;
    const since = now - this.last;
    if (since < interval - DUE_SLACK_MS) return false;
    this.last = since >= 2 * interval ? now : this.last + interval;
    return true;
  }

  subscribe(fn: () => void): () => void {
    this.subs.add(fn);
    return () => {
      this.subs.delete(fn);
    };
  }

  /** An automatic step down: applied and announced, never saved. */
  private step(key: SettingKey, to: GraphicsValues[SettingKey]): void {
    const prior = this.eff[key];
    this.steps.set(key, to);
    this.lastStep = { key, prior };
    this.refresh();
    this.apply();
    this.notify(stepNotice(key));
    this.emit();
  }

  /** KeepSmooth found its last step useless: back to the level before it, with no word to the player. */
  private drop(key: SettingKey): void {
    const step = this.lastStep;
    this.lastStep = null;
    if (step === null || step.key !== key || !this.steps.has(key)) return;
    if (below(key, step.prior, this.s.values[key])) this.steps.set(key, step.prior);
    else this.steps.delete(key); // the level before the step was the saved one (or the saved one has since come down to it)
    this.refresh();
    this.apply();
    this.emit();
  }

  /** KeepSmooth has finished with the step on `key` (the frame's result `r` says how): one that was kept counts toward the streak. */
  private judged(key: SettingKey, r: ReturnType<KeepSmooth['frame']>): void {
    if (r !== null && r.kind === 'undo') return; // it did not help: a cap, not slowness
    if (!this.steps.has(key)) return; // taken away meanwhile
    this.keep();
  }

  /**
   * This session's first kept step counts toward the streak of sessions in a row that needed one, and at three the
   * player is offered the preset below. Only a step that helped counts: a frame cap is not slowness.
   */
  private keep(): void {
    if (this.counted) return;
    this.counted = true;
    const streak = this.steppedLastSession ? this.s.smoothStreak + 1 : 1;
    this.s = { ...this.s, smoothStreak: streak, steppedLastSession: true };
    if (streak >= STREAK) {
      this.notify(streakNotice(presetBelow(presetOf(this.s, this.autoPreset()))));
      this.s = { ...this.s, smoothStreak: 0 };
    }
    this.save();
    this.emit();
  }

  /** A new choice: nothing the session learnt carries over. */
  private restart(): void {
    this.steps.clear();
    this.blocked.clear();
    this.lastStep = null;
    this.last = -Infinity;
    this.refresh();
    this.rebuildSmooth();
  }

  private saveApplyNotify(): void {
    this.save();
    this.apply();
    this.emit();
  }

  /**
   * Rebuilds the effective values: the saved ones with the steps on top. A step is only ever below the saved level, so
   * one that no longer is (the saved value came down to it or past it) is dropped here: nothing is raised automatically.
   */
  private refresh(): void {
    for (const [k, level] of this.steps) if (!below(k, level, this.s.values[k])) this.dropStep(k);
    if (this.steps.size === 0) {
      this.eff = this.s.values;
      return;
    }
    const e: GraphicsValues = { ...this.s.values };
    for (const [k, v] of this.steps) (e as unknown as Record<string, unknown>)[k] = v;
    this.eff = e;
  }

  /** Takes `k`'s step away (not by KeepSmooth's own undo): if KeepSmooth has yet to judge it, it is told to let go. */
  private dropStep(k: SettingKey): void {
    this.steps.delete(k);
    if (this.lastStep?.key === k) this.lastStep = null;
    this.smooth.forget(k);
  }

  private apply(): void {
    if (this.view?.applyGraphics(this.eff, this.smooth.scale)) this.pending = true;
  }

  private save(): void {
    saveGraphics(this.kv, this.s);
  }

  /** A fresh KeepSmooth, at the top of its scale (the slider's), with nothing pending. */
  private rebuildSmooth(): void {
    this.smooth = new KeepSmooth(this.eff);
    this.watching = null;
  }

  private emit(): void {
    for (const fn of [...this.subs]) fn();
  }
}

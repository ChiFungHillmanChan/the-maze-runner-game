import type { KV } from '../../core/save';
import { cappedRecord, presetRank } from './auto';
import { restoredNotice, stepNotice, streakNotice, type LoweredTo } from './copy';
import { markPlayFrame } from './inPlay';
import { FramePace } from './pace';
import { KeepSmooth } from './smooth';
import { AVAILABLE, capValues, choose, forDevice, lighter, lowerOne, presetBelow, presetOf, presetValues, saveGraphics, setValue } from './settings';
import type { AutoRecord, Choice, Device, GraphicsSettings, GraphicsValues, Preset, ReadonlyAutoRecord, SettingKey } from './settings';

export type { ReadonlyAutoRecord } from './settings';

// The graphics controller: the player's saved settings, this session's lowering (after a lost graphics context, or on
// a software chip), and this session's automatic "keep it smooth" steps on top of them. It applies them to the scene
// through a small view, hands the frame-rate limit to the loop, and tells the player what it did. Pure but for the view
// and the storage, so it runs in Node. Neither the session's lowering nor the steps are saved.

export interface GraphicsView {
  /**
   * Applies the values `v` at `scale`; `chosen` are the values before this session's steps, which pick the draw route
   * (gfx/finishPlan: a step never changes it). True when shadows turned on or off or the route changed, so the shaders
   * must be recompiled.
   */
  applyGraphics(v: Readonly<GraphicsValues>, scale: number, chosen: Readonly<GraphicsValues>): boolean;
}

/** Changing one of these starts keeping-it-smooth afresh: it sets the scale's floor, top or the frame rate it aims for. */
const RESTARTS: ReadonlySet<SettingKey> = new Set<SettingKey>(['dynamicRes', 'resScale', 'fpsLimit']);

/** A streak of this many sessions in a row that needed a step suggests the preset below. */
const STREAK = 3;

/** What a caller may read: the saved settings, read-only all the way down, so a caller cannot corrupt what is saved. */
export type ReadonlySettings = Readonly<Omit<GraphicsSettings, 'values' | 'auto'>> & {
  readonly values: Readonly<GraphicsValues>;
  readonly auto: ReadonlyAutoRecord | null;
};

/** Whether two sets of values are the same, field by field. */
function sameValues(a: Readonly<GraphicsValues>, b: Readonly<GraphicsValues>): boolean {
  return (Object.keys(a) as (keyof GraphicsValues)[]).every((k) => a[k] === b[k]);
}

/** Whether `level` is strictly below `saved` for `key`, by the settings' own order (settings.ts lighter). */
function below(key: SettingKey, level: GraphicsValues[SettingKey], saved: GraphicsValues[SettingKey]): boolean {
  return lighter(key, level as never, saved as never);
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
  /** Presets below the saved one this session draws, after lost graphics contexts (R22j); never saved. */
  private sessionDrop = 0;
  /** The highest preset this session draws, whatever is saved: Low on a software chip (R22k); null for none. */
  private sessionCap: Preset | null = null;
  /** Lost graphics contexts this session that the test was not charged with. */
  private losses = 0;
  /** The saved values with this session's lowering on top: what the steps step down from. The saved object itself when none. */
  private base: GraphicsValues;
  /** The base with the steps on top; replaced (never changed) when either changes. */
  private eff: GraphicsValues;
  private readonly subs = new Set<() => void>();
  /** The graphics chip as the browser names it, once chipRead has it; null before. */
  private chip: string | null = null;
  /** Whether the device can draw into half-float targets (main.ts hands it over once): the Graphics menu greys out what needs them. */
  private float = true;
  /** The settings keep-smooth may step: `available`, less what needs half-float targets while the device has none. Built once, not per frame. */
  private steppable: ReadonlySet<SettingKey>;
  /** Whether a view asked for a recompile that frame() has not yet reported. */
  private pending = false;
  /** The frame-rate limit's pacing, and the display's frame period it learns (R22p). */
  private readonly pace = new FramePace();
  /** Whether the session before this one took a step, as saved at load. */
  private readonly steppedLastSession: boolean;
  /** Whether this session has had a step kept: the first one counts toward the streak, and only the first. */
  private counted = false;
  /** The step KeepSmooth was judging when frame() last looked, so that a judgement is seen without allocating. */
  private watching: SettingKey | null = null;
  /** Whether a run has attached this session: only a session that played saves that it took no step (M17). */
  private played = false;
  /**
   * Frames drawn this session (frame() calls), and of them the frames of play: time passed, or the frame-rate limit
   * was asked (a conversation, which plays no time but is no held view).
   */
  private drawnCount = 0;
  private playedCount = 0;
  /** drawDue's answer since frame() last ran: a frame the limit let through counts as played, even with no time. */
  private gated = false;

  constructor(
    private readonly kv: KV | null,
    s: GraphicsSettings,
    private readonly d: Device,
    private readonly fallback: () => Preset,
    private readonly notify: (text: string) => void,
    private readonly available: ReadonlySet<SettingKey> = AVAILABLE,
  ) {
    this.steppedLastSession = s.steppedLastSession;
    this.steppable = available;
    this.s = s; // steppedLastSession stays as loaded until a run attaches (M17)
    // A record saved before R22a may stand above its chip's cap: bring it down, and the save below keeps it down.
    if (s.auto !== null) this.s = { ...s, auto: cappedRecord(s.auto, d) };
    // Auto's values follow the preset Auto stands on today, whatever was saved.
    if (this.s.choice === 'auto') this.s = choose(this.s, 'auto', d, this.autoPreset());
    this.base = this.eff = this.s.values;
    this.smooth = new KeepSmooth(this.eff);
    this.save();
  }

  /**
   * Whether the device can draw into half-float targets. Without them it draws straight to the screen, so Smoothing, Soft
   * corner shadows and Glow & colour have no effect (gfx/finishPlan, R4-A2). Their saved values are left as they are.
   */
  get floatTargets(): boolean {
    return this.float;
  }

  /** What the device can do, as main.ts reads it from the renderer once; tells the menu. */
  setFloatTargets(ok: boolean): void {
    if (ok === this.float) return;
    this.float = ok;
    // Without half-float targets nothing of these is drawn, so a step on one would lighten nothing (R4-A15).
    this.steppable = ok ? this.available : new Set([...this.available].filter((k) => k !== 'ao' && k !== 'glow' && k !== 'smoothing'));
    for (const fn of [...this.subs]) fn();
  }

  /** As saved. */
  get settings(): ReadonlySettings {
    return this.s;
  }

  /** The saved values with this session's automatic steps on top. The same object until something changes. */
  effective(): Readonly<GraphicsValues> {
    return this.eff;
  }

  /**
   * The values chosen: the saved ones with this session's own lowering, before keep-smooth's steps. They pick the draw
   * route (finishPlan), so a run's scene starts on them (scene.setChosenSource, R3-7). The same object until they change.
   */
  chosen(): Readonly<GraphicsValues> {
    return this.base;
  }

  /** Settings stepped down this session. */
  lowered(): SettingKey[] {
    return [...this.steps.keys()];
  }

  /** Whether this session draws lower than saved: a step, or the session's own lowering (R22j, R22k). */
  loweredThisSession(): boolean {
    return this.steps.size > 0 || this.base !== this.s.values;
  }

  /** The preset drawn now, before any steps: the saved one, or the session's lower one. For Custom, its nearest. */
  presetInForce(): Preset {
    return this.sessionTarget() ?? presetOf(this.s, this.autoPreset());
  }

  /** Frames drawn this session: every frame() call. */
  get framesDrawn(): number {
    return this.drawnCount;
  }

  /**
   * Frames of play this session: the frames frame() saw with time passing, or that drawDue let through though no time
   * passed (a conversation); a pause's held redraws, which never ask drawDue, not among them (R22q).
   */
  get framesPlayed(): number {
    return this.playedCount;
  }

  /** The render scale to draw at now. */
  get scale(): number {
    return this.smooth.scale;
  }

  /**
   * The preset Auto stands on: what Auto measured, or the device's own guess. A record measured on another graphics
   * chip than today's (a laptop's graphics switch, a profile copied to another machine) is trusted no higher than that
   * guess until the test has measured this chip. Before chipRead the chip is unknown, and the record stands as it is.
   */
  autoPreset(): Preset {
    const record = this.s.auto;
    if (record === null) return this.fallback();
    if (this.chip === null || this.chip === record.renderer) return record.preset;
    const guess = this.fallback();
    return presetRank(guess) < presetRank(record.preset) ? guess : record.preset;
  }

  /**
   * Saves the choice; clears this session's steps, blocks and KeepSmooth, and the lowering after a lost context: the
   * player chose. A software chip's Low stays.
   */
  choose(c: Choice): void {
    this.s = choose(this.s, c, this.d, this.autoPreset());
    this.sessionDrop = 0;
    this.restart();
    this.saveApplyNotify();
  }

  /**
   * Saves one value (the choice becomes Custom) and drops that setting's step. A phone's Ultra shadows are High
   * (R22l). Any setting but Show frame rate ends the lowering after a lost context, so the player gets what they set:
   * the rest are saved at that lowering's levels (droppedValues), not raised back by a tap. A software chip's Low is the
   * session's own and is never saved.
   */
  set<K extends SettingKey>(k: K, v: GraphicsValues[K]): void {
    const relowered = k !== 'showFps' && this.sessionDrop > 0;
    const from = relowered ? { ...this.s, values: this.droppedValues() } : this.s;
    this.s = setValue(from, k, forDevice(k, v, this.d));
    if (relowered) this.sessionDrop = 0;
    this.dropStep(k);
    this.refresh();
    if (RESTARTS.has(k) || relowered) {
      this.rebuildSmooth();
      this.lastStep = null;
    }
    if (k === 'fpsLimit' || relowered) this.pace.restart();
    this.saveApplyNotify();
  }

  /**
   * Drops the setting's step and blocks it for the rest of the session. A setting the lowering after a lost context
   * brought down, with no step of its own, is the player asking for the saved level: that lowering ends (as choosing
   * the preset in use does), so the tap is never lost.
   */
  undo(k: SettingKey): void {
    if (!this.steps.has(k) && this.sessionDrop > 0 && this.base[k] !== this.s.values[k]) {
      this.sessionDrop = 0;
      this.restart();
      this.apply();
      this.emit();
      return;
    }
    this.dropStep(k);
    this.blocked.add(k);
    this.refresh();
    this.apply();
    this.emit();
  }

  /**
   * Saves one preset lower than where the settings stand, never heavier in any setting (settings.ts lowerOne): a
   * preset by name, Auto by its record for `renderer` (it stays Auto), Custom setting by setting. Returns where that
   * left what is drawn, for the notice. The game lowers, not the player: the crash guard at load, a run whose build
   * threw (main.ts startFailed) and a second lost context. So the session's steps still below what is drawn stay, and
   * so does what the player undid (settle).
   */
  lowerOne(renderer: string): LoweredTo {
    const before = this.base;
    this.s = lowerOne(this.s, this.d, this.autoPreset(), renderer);
    this.settle();
    this.saveApplyNotify();
    return this.loweredTo(before);
  }

  /**
   * The graphics context came back after a loss (R22j), and the player is told where it restarted. A loss the test was
   * charged with (`charged`, R18j) lowers nothing more and does not count. Any other draws one preset lower: the
   * session's first for this session only, so an unrelated loss (sleep, the app in the background) costs nothing for
   * good; each after it saves the lower choice too (lowerOne: Auto stays Auto). Either way the session's steps still
   * below what is drawn stay, and so does what the player undid (settle): a loss is not the player's choice.
   */
  contextRestored(renderer: string, charged: boolean): void {
    if (charged) {
      this.notify(restoredNotice(this.s.choice === 'custom' ? null : this.presetInForce()));
      return;
    }
    if (++this.losses > 1) {
      this.notify(restoredNotice(this.lowerOne(renderer)));
      return;
    }
    const before = this.base;
    this.sessionDrop++;
    this.settle();
    this.apply();
    this.emit();
    this.notify(restoredNotice(this.loweredTo(before)));
  }

  /** This session draws no higher than `p`, whatever is chosen, and saves nothing: a software chip's Low (R22k). */
  capSession(p: Preset): void {
    this.sessionCap = p;
    this.restart();
    this.apply();
    this.emit();
  }

  /** Saves what Auto learned; when Auto is the choice, its values follow. */
  setAuto(r: AutoRecord): void {
    this.s = { ...this.s, auto: r };
    if (this.s.choice === 'auto') {
      this.s = choose(this.s, 'auto', this.d, this.autoPreset());
      this.refresh();
      this.rebuildSmooth();
      this.lastStep = null;
      this.pace.restart();
      this.saveApplyNotify();
      return;
    }
    this.save();
    this.emit();
  }

  /**
   * The graphics chip has been read (`renderer`, as the browser names it). Auto's preset can change with it: the
   * device's guess follows the chip (the fallback closure), and a record measured on another chip no longer stands above
   * that guess (autoPreset). Auto's values follow. Saves no record, so the test still runs and writes the real one; does
   * nothing when the preset gives the same values or Auto is not the choice.
   */
  chipRead(renderer: string): void {
    this.chip = renderer;
    if (this.s.choice !== 'auto') return;
    const next = choose(this.s, 'auto', this.d, this.autoPreset());
    if (sameValues(next.values, this.s.values)) return;
    this.s = next;
    this.refresh();
    this.rebuildSmooth();
    this.lastStep = null;
    this.pace.restart();
    this.saveApplyNotify();
  }

  markFirstRunDone(): void {
    this.s = { ...this.s, firstRunDone: true };
    this.save();
    this.emit();
  }

  /**
   * Gives the scene a view and applies the effective values to it at once. A new run starts keeping-it-smooth afresh,
   * as each run did before stage 0 (R22r): the scale at its top and no hold, though this session's steps stay. The
   * session's first run saves that it has taken no step yet (M17): a visit that never plays keeps the streak.
   */
  attach(view: GraphicsView | null): void {
    this.view = view;
    if (view !== null) {
      // TODO(stage 1, R22r): keep-smooth gives up on a computer whose processor is the limit: lowering the resolution
      // gains nothing there, so RenderScale holds and no effect is ever stepped. Tell that apart by how busy the frame
      // is, and give RenderScale's own check the settle window its steps have: "a hitch from the scale change itself
      // can hold resolution for the run at ~45–51 fps". Stage 1 has the device numbers to tune both.
      this.rebuildSmooth();
      this.lastStep = null;
      if (!this.played) {
        this.played = true;
        if (this.s.steppedLastSession) {
          this.s = { ...this.s, steppedLastSession: false };
          this.save();
        }
      }
    }
    this.apply();
  }

  /**
   * Counts one played frame of `played` seconds, and applies what keeping-it-smooth decides. True when shadows were
   * turned on or off since the last call, so the shaders must be recompiled. Allocates nothing unless something changes.
   * A frame of play gives the Finish the word (gfx/inPlay: markPlayFrame), which its frame's start takes: one warm kind
   * there, never a held redraw's batch (heldbatch), whatever the gap since the last frame drawn.
   */
  frame(played: number): boolean {
    this.drawnCount++;
    if (played > 0 || this.gated) {
      this.playedCount++;
      markPlayFrame();
    }
    this.gated = false;
    const r = this.smooth.frame(played, this.eff, this.blocked, this.steppable);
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
   * Whether the frame at `now` (its rAF timestamp, ms) is due under the frame-rate limit, paced evenly (pace.ts, R22p):
   * the lowest even rate at or above the limit, so 60 on a 144 Hz display draws every other frame (72), never a
   * 1-2-1-2 pattern; no limit, every frame. A frame skipped is not made up. A change of limit draws the next frame.
   */
  drawDue(now: number): boolean {
    this.gated = this.pace.due(now, this.eff.fpsLimit);
    return this.gated;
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
    if (below(key, step.prior, this.base[key])) this.steps.set(key, step.prior);
    else this.steps.delete(key); // the level before the step was the base (or the base has since come down to it)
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

  /**
   * Nothing the session learnt carries over: the steps and blocks go too, then settle. For the player's own choice
   * (choose, and undo's tap that ends a lost context's lowering) and a software chip's cap (capSession, at load).
   */
  private restart(): void {
    this.steps.clear();
    this.blocked.clear();
    this.settle();
  }

  /**
   * What is drawn starts again from a new base that the game, not the player, lowered (contextRestored, lowerOne), and
   * restart's last part. Keeping-it-smooth and the pacing start afresh. The steps and blocks stay; refresh drops a step
   * that is no longer below the base. KeepSmooth can no longer take back a step it was still trying out (lastStep
   * goes), but the player's Undo still takes back any step.
   */
  private settle(): void {
    this.lastStep = null;
    this.pace.restart();
    this.refresh();
    this.rebuildSmooth();
  }

  private saveApplyNotify(): void {
    this.save();
    this.apply();
    this.emit();
  }

  /**
   * Rebuilds the effective values: the base (the saved ones with the session's lowering) with the steps on top. A step
   * is only ever below the base, so one that no longer is (the base came down to it or past it) is dropped here:
   * nothing is raised automatically.
   */
  private refresh(): void {
    this.base = this.sessionBase();
    for (const [k, level] of this.steps) if (!below(k, level, this.base[k])) this.dropStep(k);
    if (this.steps.size === 0) {
      this.eff = this.base;
      return;
    }
    const e: GraphicsValues = { ...this.base };
    for (const [k, v] of this.steps) (e as unknown as Record<string, unknown>)[k] = v;
    this.eff = e;
  }

  /** The preset this session draws in place of the saved one, or null when it draws the saved values. */
  private sessionTarget(): Preset | null {
    if (this.sessionDrop === 0 && this.sessionCap === null) return null;
    const p = this.droppedPreset();
    return this.sessionCap !== null && presetRank(p) > presetRank(this.sessionCap) ? this.sessionCap : p;
  }

  /** The saved preset (for Custom, its nearest) brought down by the lowering after lost contexts, before a software chip's cap. */
  private droppedPreset(): Preset {
    let p = presetOf(this.s, this.autoPreset());
    for (let i = 0; i < this.sessionDrop; i++) p = presetBelow(p);
    return p;
  }

  /** The saved values, each no heavier than droppedPreset's: what a tap during that lowering starts from. Never the cap's. */
  private droppedValues(): GraphicsValues {
    return capValues(this.s.values, presetValues(this.droppedPreset(), this.d));
  }

  /** The saved values, each no heavier than the session's preset's (capValues): never raised. The saved object when nothing changes. */
  private sessionBase(): GraphicsValues {
    const target = this.sessionTarget();
    if (target === null) return this.s.values;
    const v = capValues(this.s.values, presetValues(target, this.d));
    return sameValues(v, this.s.values) ? this.s.values : v;
  }

  /** Where a lowering left what is drawn, `before` being the base it started from (copy.ts LoweredTo). */
  private loweredTo(before: Readonly<GraphicsValues>): LoweredTo {
    if (this.s.choice !== 'custom') return this.presetInForce();
    return sameValues(before, this.base) ? 'lowest' : 'custom';
  }

  /** Takes `k`'s step away (not by KeepSmooth's own undo): if KeepSmooth has yet to judge it, it is told to let go. */
  private dropStep(k: SettingKey): void {
    this.steps.delete(k);
    if (this.lastStep?.key === k) this.lastStep = null;
    this.smooth.forget(k);
  }

  private apply(): void {
    if (this.view?.applyGraphics(this.eff, this.smooth.scale, this.base)) this.pending = true;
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

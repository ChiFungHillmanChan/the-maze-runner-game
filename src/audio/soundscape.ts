import { CONFIG } from '../config';
import type { TimePoint } from '../core/clock';
import type { Husk, HuskMode } from '../core/husk';
import { vaultWarningAt } from '../core/timeline';
import type { Vault } from '../core/vaults';
import { pieceDistanceSq } from '../render/maze/pure/contacts';
import { surfaceAt } from '../render/base/pure/surface';
import type { FootRing } from '../render/footfall';
import { heartbeatBpm, type AudioEngine, type SoundPos } from './audio';

// When the game makes which sound: your footsteps (on the timer in first person, on your body's feet in third), Husk
// clicks, sniffs and breathing, the heartbeat, the wind, and which moving pieces grind. Game calls update() once a frame
// and the one-off moments (horn, pickup, buzz, door) straight on the AudioEngine (ruling R16). A vault door grinds through
// its whole warning (ruling R17). The base's own sounds (the bell, the cage, the tools, the cookhouse, the people's steps
// and the goats') are base life's (game/baseLife), levelled here like the wind.

const A = CONFIG.AUDIO;
/** Moving at least this fast (m/s) counts as walking; faster than STEP_MAX is a teleport (a wake, stepping out). */
const STEP_MIN = 1.5;
const STEP_MAX = CONFIG.PLAYER.sprint * 1.5;

/** The AudioEngine calls the soundscape makes; the tests stand a recorder in for it. */
export type SoundOut = Pick<
  AudioEngine,
  'step' | 'grindStart' | 'grindStop' | 'breathStart' | 'breathStop' | 'heartbeat' | 'huskClick' | 'sniff' | 'wind' | 'setListener' | 'silence'
>;

/**
 * A wall piece that moved on the last pose (a shift wall, gate leaf or vault door): its id and where it stands now. A
 * maze Piece fits; it is updated in place as it slides, so a voice re-picked later hears where it went.
 */
export interface Mover extends SoundPos {
  readonly id: number;
}

/** A vault and its door piece, which grinds from its vaultWarn until it has shut (vaultWarningAt). */
export interface WarnDoor {
  readonly vault: Vault;
  readonly door: Mover;
}

export interface SoundFrame {
  /** Real seconds since the last frame, clamped like the logic step. */
  dt: number;
  tp: TimePoint;
  player: { readonly x: number; readonly z: number; readonly yaw: number; readonly noisy: boolean; readonly crouched: boolean };
  hidden: boolean;
  /** The player's steps make no sound: a blackout, the exit door opening, or the run over. */
  silentSteps: boolean;
  husks: readonly Husk[];
  /** The pieces that moved on this frame's pose. */
  movers: readonly Mover[];
  preShift?: readonly (Mover & { alongX: boolean; halfLen: number; halfT: number })[];
  /** Self-propelled ground metres on this frame. No free steps from moving walls or teleports. */
  stride?: number;
  land?: 'ground' | 'stone';
  /**
   * How your steps are heard: 'third' while your body is shown (third person, the camera out of your head), on its feet
   * as they touch down (`feet`); 'first' otherwise, on the timer.
   */
  view: 'first' | 'third';
  /** This frame's touch-downs (render/footfall): yours are who −1; the people's are base life's to hear. */
  feet: FootRing;
}

/** Wind by day: full all day, dying away over dusk, still at night, rising again over dawn. */
export function windLevel(tp: TimePoint): number {
  switch (tp.phase) {
    case 'day':
      return 1;
    case 'dusk':
      return 1 - tp.t / CONFIG.DUSK;
    case 'night':
      return 0;
    case 'dawn':
      return tp.t / CONFIG.DAWN;
  }
}

/**
 * The cookhouse at mealtimes (sound design, not spec values): its murmur is full with COOK_FULL or more people eating
 * there, full within COOK_NEAR m of them, and gone COOK_FAR m away.
 */
const COOK_FULL = 6;
const COOK_NEAR = 6;
const COOK_FAR = 40;

/**
 * The cookhouse murmur's level (AudioEngine.cookhouse), 0..1, for `eaters` people eating there whose middle is `dist`
 * m from the player: more of them louder, and falling away steadily from COOK_NEAR to COOK_FAR m. None, none.
 */
export function cookhouseLevel(dist: number, eaters: number): number {
  const crowd = Math.min(1, Math.max(0, eaters) / COOK_FULL);
  const near = Math.min(1, Math.max(0, (COOK_FAR - dist) / (COOK_FAR - COOK_NEAR)));
  return crowd * near;
}

export class Soundscape {
  /** Seconds until the next footstep may fall. */
  private stepWait = 0;
  private stepPhase = 0;
  private landingWait = 0;
  private impending = -1;
  private lastX = NaN;
  private lastZ = NaN;
  /** Per Husk id: seconds to its next click, and its mode on the last frame. */
  private readonly clickWait = new Map<number, number>();
  private readonly modes = new Map<number, HuskMode>();
  /** Ids of the pieces with a grind voice now. */
  private readonly grinding = new Set<number>();
  /** Seconds to the next grind re-pick. */
  private repick = 0;
  /** Ids of the Husks with a breath voice now, and seconds to the next breath re-pick. */
  private readonly breathing = new Set<number>();
  private breathRepick = 0;
  /** The doors warning on this frame. */
  private readonly warning: Mover[] = [];
  /** Set by stop(): the run is over, and no later frame may sound again. */
  private stopped = false;

  /** `random` is cosmetic (click spacing), so Math.random is allowed. */
  constructor(
    private readonly out: SoundOut,
    private readonly doors: readonly WarnDoor[] = [],
    private readonly random: () => number = Math.random,
  ) {}

  update(f: SoundFrame): void {
    if (this.stopped) return; // the frame that ended the run still calls; its wind would rise under the end screen
    this.out.setListener(f.player.x, f.player.z, f.player.yaw);
    this.footsteps(f);
    this.husks(f);
    this.breathe(f);
    this.out.heartbeat(this.bpm(f));
    this.out.wind(windLevel(f.tp));
    this.grind(f);
  }

  /** The run is won, lost or put away: every long-lived voice goes silent, for good. */
  stop(): void {
    this.stopped = true;
    this.grinding.clear();
    this.breathing.clear();
    this.out.silence();
  }

  /**
   * Your steps, each on the ground under it (surfaceAt), on the listener. In first person every 0.5 s walking and 0.33 s
   * sprinting; crouched, CROUCH.stepInterval times as far apart as walking, at CROUCH.stepVolume; the first step of a
   * walk falls at once. With your body shown (view 'third'), on its feet instead (yourFeet), and the timer stands down.
   * None while hidden or with your steps silenced.
   */
  private footsteps(f: SoundFrame): void {
    const p = f.player;
    const speed = Math.hypot(p.x - this.lastX, p.z - this.lastZ) / f.dt; // NaN on the first frame
    this.lastX = p.x;
    this.lastZ = p.z;
    const heard = !f.hidden && !f.silentSteps;
    this.landingWait = Math.max(0, this.landingWait - f.dt);
    if (heard && f.land) {
      this.out.step(f.land === 'stone' ? 'stone' : surfaceAt(p.x, p.z), null, true, 1, 0.84);
      this.landingWait = 0.13;
      this.stepPhase = 0;
    }
    if (this.landingWait > 0) return;
    if (f.view === 'third' && heard) this.yourFeet(f.feet, p.crouched);
    if (f.stride !== undefined) {
      if (!heard || f.view === 'third') { this.stepPhase = 0; return; }
      const length = p.crouched ? CONFIG.CROUCH.walk * A.stepWalk * CONFIG.CROUCH.stepInterval
        : p.noisy ? CONFIG.PLAYER.sprint * A.stepSprint : CONFIG.PLAYER.walk * A.stepWalk;
      this.stepPhase += f.stride / length;
      if (this.stepPhase >= 1 - 1e-8) {
        this.stepPhase = Math.max(0, this.stepPhase - 1);
        this.out.step(surfaceAt(p.x, p.z), null, p.noisy, p.crouched ? CONFIG.CROUCH.stepVolume : 1);
      }
      return;
    }
    const walking = f.view !== 'third' && heard && speed >= STEP_MIN && speed <= STEP_MAX;
    if (!walking) {
      this.stepWait = Math.max(0, this.stepWait - f.dt);
      return;
    }
    if (this.stepWait <= 0) {
      const ground = surfaceAt(p.x, p.z);
      if (p.crouched) {
        this.out.step(ground, null, false, CONFIG.CROUCH.stepVolume);
        this.stepWait += A.stepWalk * CONFIG.CROUCH.stepInterval;
      } else {
        this.out.step(ground, null, p.noisy);
        this.stepWait += p.noisy ? A.stepSprint : A.stepWalk;
      }
    }
    this.stepWait -= f.dt;
  }

  /**
   * Your body's touch-downs this frame (who −1 in `feet`): each a step on the ground under that foot, on the listener, at
   * a run as its stride was, and at CROUCH.stepVolume crouched.
   */
  private yourFeet(feet: FootRing, crouched: boolean): void {
    for (let i = 0; i < feet.count; i++) {
      const e = feet.events[i];
      if (e.who !== -1) continue;
      if (crouched) this.out.step(surfaceAt(e.x, e.z), null, e.run, CONFIG.CROUCH.stepVolume);
      else this.out.step(surfaceAt(e.x, e.z), null, e.run);
    }
  }

  /** Each Husk clicks every 1–3 s, and sniffs as it starts a sniff. */
  private husks(f: SoundFrame): void {
    for (const h of f.husks) {
      if (h.mode === 'sniff' && this.modes.get(h.id) !== 'sniff') this.out.sniff(h);
      this.modes.set(h.id, h.mode);
      let wait = (this.clickWait.get(h.id) ?? this.clickGap()) - f.dt;
      if (wait <= 0) {
        this.out.huskClick(h);
        wait += this.clickGap();
      }
      this.clickWait.set(h.id, wait);
    }
    if (this.modes.size > f.husks.length) {
      for (const id of this.modes.keys()) {
        if (f.husks.some((h) => h.id === id)) continue;
        this.modes.delete(id);
        this.clickWait.delete(id);
      }
    }
  }

  /**
   * About 4 times a second the nearest Husks within breathRange, up to breathVoices of them, are given the pooled
   * breath voices, which also moves each voice along with its Husk. The rest, and Husks gone at dawn, fall silent.
   */
  private breathe(f: SoundFrame): void {
    if ((this.breathRepick -= f.dt) > 0) return;
    this.breathRepick = A.breathRepick;
    const { x, z } = f.player;
    const dist = (h: Husk): number => Math.hypot(h.x - x, h.z - z);
    const near = f.husks.filter((h) => dist(h) <= A.breathRange).sort((a, b) => dist(a) - dist(b)).slice(0, A.breathVoices);
    for (const id of this.breathing) {
      if (near.some((h) => h.id === id)) continue;
      this.out.breathStop(id);
      this.breathing.delete(id);
    }
    for (const h of near) {
      this.out.breathStart(h.id, h);
      this.breathing.add(h.id);
    }
  }

  private clickGap(): number {
    return A.clickMin + this.random() * (A.clickMax - A.clickMin);
  }

  /** At night while hidden, or with a Husk within 20 m; 0 (silent) otherwise. */
  private bpm(f: SoundFrame): number {
    if (f.tp.phase !== 'night') return 0;
    let nearest = Infinity;
    for (const h of f.husks) nearest = Math.min(nearest, Math.hypot(h.x - f.player.x, h.z - f.player.z));
    return f.hidden || nearest <= A.heartbeat.far ? heartbeatBpm(nearest) : 0;
  }

  /**
   * A vault door warning now takes a voice ahead of every wall piece, from the frame vaultWarningAt turns true (the
   * vaultWarn event, or a debug jump into the window) until it turns false (vaultClosed, or a jump out). Other
   * voices stop the frame their piece stops moving. About 4 times a second the rest are re-picked for the nearest
   * moving pieces, which also moves each voice along with its piece; the first wall pieces to move get one at once.
   */
  private grind(f: SoundFrame): void {
    const warning = this.warning;
    warning.length = 0;
    for (const d of this.doors) if (vaultWarningAt(d.vault, f.tp)) warning.push(d.door);
    // One nearby tension sound leaves room for the doors and sliding pieces in the fixed voice pool.
    let closest: Mover | undefined, radiusSq = 12 * 12;
    if (f.preShift) for (const p of f.preShift) {
      const d = pieceDistanceSq(p, f.player.x, f.player.z);
      if (d < radiusSq) { closest = p; radiusSq = d; }
    }
    if (closest) warning.push(closest);
    const impending = closest?.id ?? -1;
    if (this.impending !== impending) {
      this.impending = impending;
      this.repick = 0;
    }
    const has = (list: readonly Mover[], id: number): boolean => list.some((m) => m.id === id);
    for (const id of this.grinding) {
      if (has(warning, id) || has(f.movers, id)) continue;
      this.out.grindStop(id);
      this.grinding.delete(id);
    }
    // A warning door without a voice, or wall pieces moving with none voiced (a wave starting), are picked at once.
    const unvoiced = warning.some((d) => !this.grinding.has(d.id));
    let wallVoiced = false;
    for (const id of this.grinding) if (!has(warning, id)) wallVoiced = true;
    if (unvoiced || (!wallVoiced && f.movers.some((m) => !has(warning, m.id)))) this.repick = 0;
    if ((this.repick -= f.dt) > 0) return;
    this.repick = A.grindRepick;
    const { x, z } = f.player;
    const dist = (m: Mover): number => Math.hypot(m.x - x, m.z - z);
    const byDistance = (a: Mover, b: Mover): number => dist(a) - dist(b);
    const wall = f.movers.filter((m) => !has(warning, m.id)).sort(byDistance);
    const chosen = [...[...warning].sort(byDistance), ...wall].slice(0, A.grindVoices);
    for (const id of this.grinding) {
      if (has(chosen, id)) continue;
      this.out.grindStop(id);
      this.grinding.delete(id);
    }
    for (const m of chosen) {
      this.out.grindStart(m.id, m, has(warning, m.id));
      this.grinding.add(m.id);
    }
  }
}

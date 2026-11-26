import { CONFIG } from '../config';
import { vaultOpensOn } from './rules';
import type { Vault } from './vaults';

export type Phase = 'day' | 'dusk' | 'night' | 'dawn';

/** `day` is the cycle, a whole number from 1 with no upper end. Dawn belongs to the cycle whose night just ended. */
export interface TimePoint { day: number; phase: Phase; t: number }

export type ClockEvent =
  | { type: 'phase'; phase: Phase; day: number }
  | { type: 'wave'; day: number; wave: 1 | 2 | 3 }
  | { type: 'gatesClosing' }
  | { type: 'gatesOpening' }
  | { type: 'vaultOpen' | 'vaultWarn' | 'vaultClosed'; vault: number };

const PHASE_ORDER: readonly Phase[] = ['day', 'dusk', 'night', 'dawn'];
export const PHASE_LENGTH: Readonly<Record<Phase, number>> = {
  day: CONFIG.DAY, dusk: CONFIG.DUSK, night: CONFIG.NIGHT, dawn: CONFIG.DAWN,
};

interface Scheduled { at: number; event: ClockEvent }

function checkDay(day: number): void {
  if (!Number.isInteger(day) || day < 1) throw new RangeError(`day ${day} is not a whole day from 1`);
}

/** Throws unless `tp` lies inside the run: a whole day from 1, a phase, and a finite t within that phase. */
function checkTimePoint(tp: TimePoint): void {
  checkDay(tp.day);
  if (!PHASE_ORDER.includes(tp.phase)) throw new RangeError(`unknown phase ${String(tp.phase)}`);
  const len = PHASE_LENGTH[tp.phase];
  if (!Number.isFinite(tp.t) || tp.t < 0 || tp.t > len) throw new RangeError(`t ${tp.t} is outside 0..${len} for ${tp.phase}`);
}

/**
 * Events inside a phase, as (time within the phase, event), in time order. Ties keep
 * schedule order (waves, then vault events by vault index). Events at t = 0 are fired
 * on entering the phase, right after its `phase` event: wave 1 opens every night.
 */
function scheduleFor(phase: Phase, day: number, vaults: readonly Pick<Vault, 'period'>[]): Scheduled[] {
  const out: Scheduled[] = [];
  // The gates close every dusk and reopen every dawn, without end.
  if (phase === 'dusk') out.push({ at: CONFIG.DUSK - CONFIG.GATE_CLOSE, event: { type: 'gatesClosing' } });
  if (phase === 'dawn') out.push({ at: 0, event: { type: 'gatesOpening' } });
  if (phase === 'night') {
    CONFIG.WAVE_TIMES.forEach((at, i) => out.push({ at, event: { type: 'wave', day, wave: (i + 1) as 1 | 2 | 3 } }));
    const [, open, close] = CONFIG.WAVE_TIMES;
    vaults.forEach((v, vault) => {
      if (!vaultOpensOn(v, day)) return;
      out.push({ at: open, event: { type: 'vaultOpen', vault } });
      out.push({ at: close - CONFIG.VAULT_WARN, event: { type: 'vaultWarn', vault } });
      out.push({ at: close + CONFIG.VAULT_DOOR_TIME, event: { type: 'vaultClosed', vault } });
    });
  }
  return out.sort((a, b) => a.at - b.at); // Array.sort is stable
}

/**
 * Pure day/dusk/night/dawn clock. An event scheduled at T fires when an advance crosses
 * or reaches it (t_before < T <= t_after), however many phases one `advance` spans.
 */
export class GameClock {
  private _day: number;
  private _phase: Phase;
  private _t: number;

  /** `vaults` gives each vault's rota (Vault.period). Throws a RangeError for a start outside the run (see jumpTo). */
  constructor(
    private readonly vaults: readonly Pick<Vault, 'period'>[],
    start: TimePoint = { day: 1, phase: 'day', t: 0 },
  ) {
    checkTimePoint(start);
    this._day = start.day;
    this._phase = start.phase;
    this._t = start.t;
  }

  get day(): number { return this._day; }
  get phase(): Phase { return this._phase; }
  get t(): number { return this._t; }

  timePoint(): TimePoint { return { day: this._day, phase: this._phase, t: this._t }; }

  /**
   * Puts the clock at `tp` as if it had been constructed there. Emits nothing; events between are skipped. Throws a
   * RangeError, leaving the clock as it was, for a day that is not a whole number from 1 or a t that is not finite or
   * outside its phase.
   */
  jumpTo(tp: TimePoint): void {
    checkTimePoint(tp);
    this._day = tp.day;
    this._phase = tp.phase;
    this._t = tp.t;
  }

  /** Dawn of `cycle`, which must be a whole day from 1. */
  wakeAtDawn(cycle: number): void {
    checkDay(cycle);
    this._day = cycle;
    this._phase = 'dawn';
    this._t = 0;
  }

  advance(dt: number): ClockEvent[] {
    const events: ClockEvent[] = [];
    if (!(dt > 0)) return events;

    let left = dt;
    for (;;) {
      const toEnd = PHASE_LENGTH[this._phase] - this._t;
      const step = Math.min(left, toEnd);
      const from = this._t;
      const to = from + step;
      for (const s of scheduleFor(this._phase, this._day, this.vaults)) {
        if (s.at > from && s.at <= to) events.push(s.event);
      }
      left -= step;
      if (step < toEnd) { this._t = to; return events; }
      this.enterNextPhase(events);
      if (left <= 0) return events;
    }
  }

  /** Moves to the next phase and emits its entry events. */
  private enterNextPhase(events: ClockEvent[]): void {
    const i = PHASE_ORDER.indexOf(this._phase);
    // Dawn belongs to the cycle whose night just ended, so the day counter rolls over leaving dawn.
    if (i === PHASE_ORDER.length - 1) this._day += 1;
    this._phase = PHASE_ORDER[(i + 1) % PHASE_ORDER.length];
    this._t = 0;
    events.push({ type: 'phase', phase: this._phase, day: this._day });
    for (const s of scheduleFor(this._phase, this._day, this.vaults)) {
      if (s.at === 0) events.push(s.event);
    }
  }
}

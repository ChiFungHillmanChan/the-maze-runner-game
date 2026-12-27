import type { ClockEvent, TimePoint } from '../core/clock';
import { worldToCell } from '../core/grid';
import { isYard } from '../core/sectors';
import type { Breakable, Breaker } from '../people/breakables';
import { ownerOf, type HuskOwner } from '../people/husks';
import { takeContacts, type PeopleState } from '../people/state';
import { presetRank } from '../render/gfx/auto';
import type { Preset } from '../render/gfx/settings';
import {
  CYCLE, absOf, appendEntry, buildTime, copyDev, ctOf, entryAt, interactionsByPerson, interactionsOn, interactionsTotal, newDev, pruneFrom,
  todayEvents, zeroTodoDays, countsOn, type DevSave, type LogEntry, type LogKind, type NoteLine, type PatchNote,
} from '../story/devlog';
import { humanityOf, type Humanity, type HumanityStage } from '../story/humanity';
import { PatchRegistry, recordBuild, runBuild } from '../story/patches';
import type { Interaction } from './interact';
import type { RunSystem, StepFrame } from './system';

// The dev log as a run system (beta spec §4, §6, S16): it keeps the run's DevSave (story/devlog), writes what the
// player does into it, and runs the nightly builds (story/patches) at 21:00, 00:00 and 03:00, catching up those a sleep
// or a jump went past. Most of what it logs it sees for itself (the talks and duties applyTrust queued, the bedroll,
// the way out into the maze, a vault's cell, a walk back, the journal and the map, fullscreen, the graphics preset,
// touch, a Continue); the rest Game and the other systems hand it through small hooks (a catch, a Husk hurt, a door
// broken, the truck's bump, a pause). Later stages log their own events with logEvent and fill the patch registry.

/** What the dev log reads of the run. Every part but the time, the people and the player may be missing (the test rigs'). */
export interface BetaHost {
  readonly seed: number;
  timePoint(): TimePoint;
  /** The people state: its queued contacts (applyTrust) are taken each step. */
  readonly people: PeopleState;
  readonly player: { readonly x: number; readonly z: number };
  /** The vaults' cells: walking into one is P9's entry. */
  readonly vaultCells: readonly number[];
  /** The journal as it stands this step: open or shut, and on which tab. */
  journal?(): { readonly isOpen: boolean; readonly tab: string } | null;
  /** Whether the run is played by touch. */
  touch?(): boolean;
  /** The session's graphics: a change of the preset in force is gfx_up or gfx_down (S16). */
  readonly graphics?: { subscribe?(fn: () => void): () => void; presetInForce?(): Preset } | null;
  /** The page, for its fullscreen changes. */
  readonly doc?: { addEventListener?(type: string, fn: () => void): void; removeEventListener?(type: string, fn: () => void): void } | null;
}

export interface BetaStart {
  /** The memory the save brought (none: a run from before the beta, or a New Game). */
  dev?: DevSave;
  /** The time the run starts at: notes of builds after it are dropped (pruneFrom), and no build before it is run again. */
  start: TimePoint;
  /** A Continue of a stored run (not a New Game, not a death's reload): the dev notes it came back (meta.quit). */
  continued?: boolean;
}

/** The longest stack of cells a walk back is read from. */
const TRAIL_MAX = 64;
/** Cells retraced in a row that count as walking back (§6). */
export const WALKBACK_CELLS = 3;
/** Game seconds after the bedroll's use by which its sleep has come (the fade is a second or two): later, it was refused. */
const SLEEP_LATE = 30;
/** The most builds one catch-up runs (a debug jump of many days runs the last three nights only). */
const MAX_CATCH_UP = 9;

/** `s` as a log label: printable ASCII, 1 to 40 characters (devlog's LABEL). */
function label(s: string): string {
  const t = s.replace(/[^\x20-\x7e]/g, '?').slice(0, 40);
  return t === '' ? '?' : t;
}

export class BetaLog implements RunSystem {
  /** The memory as the run holds it. Later stages read it with the selectors (story/devlog); only this system writes it. */
  readonly dev: DevSave;
  /** The nightly patch's handlers, rule id → handler: the defaults, which later stages replace or add to (story/patches). */
  readonly registry = new PatchRegistry();
  /** Heard after each build is recorded, in time order: the note and the ids it changed (the world's stages act on it). */
  onBuild: ((note: PatchNote, changed: readonly string[]) => void) | null = null;
  /**
   * Beta stage 12 (game/lastNights): a build's plan, asked as it runs. Held: no build (no notes, nothing changed); `next`
   * moves night 6's NEXT line; `first` goes on top of the notes (Release's `EMPTIED  _cut/`).
   */
  buildPlan: ((day: number, build: 1 | 2 | 3) => { hold?: true; next?: boolean; first?: NoteLine } | null) | null = null;
  /** The pink stretch's zone (stage 08's world); none: story/patches picks one by the seed. */
  pinkZone: (() => string | undefined) | null = null;
  /** What the handlers later stages set are handed (PatchCtx.extra), read at each build. */
  buildExtra: (() => Readonly<Record<string, unknown>>) | null = null;

  /** absOf seconds up to which the builds are done. */
  private doneUpTo: number;
  private lastCell: number;
  /** The cells walked, newest last, for a walk back. */
  private trail: number[] = [];
  private retraced = 0;
  private journalWas = false;
  private mapWas = false;
  /** The bedroll was used at this time, its sleep not yet logged (onDawn). */
  private sleptAt: TimePoint | null = null;
  private sleptIn: 'base' | 'out' = 'base';
  /** The day whose 21:00 a step of play saw: awake all night if no sleep comes before its dawn. */
  private nightOf = 0;
  private continued: boolean;
  private stepped = false;
  private presetWas: number | null = null;
  private readonly undo: (() => void)[] = [];
  /** Who hears each event as it is written (the live narrator, game/liveNarrator). */
  private readonly listeners: ((kind: LogKind, subject?: string, place?: string) => void)[] = [];

  constructor(private readonly host: BetaHost, o: BetaStart) {
    this.dev = o.dev ? copyDev(o.dev) : newDev();
    pruneFrom(this.dev, o.start);
    this.doneUpTo = absOf(o.start.day, ctOf(o.start));
    this.continued = o.continued === true;
    this.lastCell = worldToCell(host.player.x, host.player.z);
    const g = host.graphics;
    if (g && typeof g.subscribe === 'function' && typeof g.presetInForce === 'function') {
      const read = (): number => presetRank(g.presetInForce!());
      this.presetWas = read();
      this.undo.push(g.subscribe(() => {
        const now = read();
        if (this.presetWas !== null && now !== this.presetWas) this.meta(now < this.presetWas ? 'gfx_down' : 'gfx_up');
        this.presetWas = now;
      }));
    }
    const doc = host.doc;
    if (doc && typeof doc.addEventListener === 'function') {
      const onFull = (): void => this.meta('fullscreen');
      doc.addEventListener('fullscreenchange', onFull);
      this.undo.push(() => doc.removeEventListener?.('fullscreenchange', onFull));
    }
  }

  // ---- what others call ----

  /** Whose Husk an id is: the ten's by default; the run's Husk system (beta stage 06) gives one that knows NPC_11+. */
  ownerOfHusk: (id: number) => HuskOwner | null = (id) => ownerOf(id);

  /** Calls `fn` with every event written from now on (subject and place as logged); returns the way to stop. */
  onEvent(fn: (kind: LogKind, subject?: string, place?: string) => void): () => void {
    this.listeners.push(fn);
    return () => {
      const i = this.listeners.indexOf(fn);
      if (i >= 0) this.listeners.splice(i, 1);
    };
  }

  /** Writes `kind` at the run's time now (later stages' events too). A subject or place is cut to a log label. */
  logEvent(kind: LogKind, subject?: string, place?: string, n = 1): void {
    this.logAt(this.host.timePoint(), kind, subject, place, n);
  }

  /**
   * The player was caught: by Husk `husk` (its owner is the subject), or by something else (null): shut in a vault at
   * 03:00 (`vault`, beta stage 08: §7.3), else the truck's trap (`other`).
   */
  caught(husk: number | null): void {
    const other = this.host.vaultCells.includes(this.lastCell) ? 'vault' : 'other';
    this.logEvent('caught', husk === null ? other : this.ownerOfHusk(husk) ?? `husk${husk}`);
  }

  /** Husk `id` was hit (the fire's swing) or burned (the trap): P6. */
  hurt(id: number, how: 'hit' | 'burn'): void {
    this.logEvent('hithusk', this.ownerOfHusk(id) ?? `husk${id}`, how);
  }

  /** `piece` was broken: a house door is P10's. */
  broken(piece: Breakable, _by: Breaker): void {
    if (piece.kind === 'house') this.logEvent('breakdoor', piece.owners[0] ?? 'nobody', piece.id);
  }

  /** The truck bumped a wall at speed: P11. */
  bump(): void {
    this.logEvent('truck');
  }

  /** A meta event of S16 (pause, a view switch, …). */
  meta(kind: Extract<LogKind, 'pause' | 'gfx_down' | 'gfx_up' | 'view_first' | 'view_third' | 'journal' | 'quit' | 'map' | 'touch' | 'fullscreen'>): void {
    this.logEvent(kind);
  }

  /** The memory to save: a copy, with every contact queued so far written in. */
  save(): DevSave {
    this.takeContacts(this.host.timePoint());
    return copyDev(this.dev);
  }

  // ---- what later stages read ----

  humanity(): Humanity {
    return humanityOf(this.dev);
  }

  stage(): HumanityStage {
    return this.humanity().stage;
  }

  knows(): boolean {
    return this.humanity().knows;
  }

  /** This pass's entries of day `day` (today by default). */
  today(day = this.host.timePoint().day): LogEntry[] {
    return todayEvents(this.dev, day);
  }

  countsOn(day = this.host.timePoint().day): Partial<Record<LogKind, number>> {
    return countsOn(this.dev, day);
  }

  interactionsOn(id: string, day = this.host.timePoint().day): number {
    return interactionsOn(this.dev, id, day);
  }

  interactionsByPerson(day = this.host.timePoint().day): Record<string, number> {
    return interactionsByPerson(this.dev, day);
  }

  interactionsTotal(id: string): number {
    return interactionsTotal(this.dev, id);
  }

  /** The days before today with no TODO done. */
  zeroTodoDays(): number[] {
    return zeroTodoDays(this.dev, this.host.timePoint().day);
  }

  // ---- the run system ----

  use(t: Interaction, f: StepFrame): boolean {
    if (t.kind === 'bedroll') {
      this.sleptAt = f.tp;
      this.sleptIn = isYard(worldToCell(f.player.x, f.player.z)) ? 'base' : 'out';
    }
    return false;
  }

  step(f: StepFrame): void {
    const tp = f.tp;
    if (!this.stepped) {
      this.stepped = true;
      if (this.continued && this.dev.log.length > 0) this.logAt(tp, 'quit');
    }
    this.takeContacts(tp);
    if (this.sleptAt && !f.jumped && absOf(tp.day, ctOf(tp)) - absOf(this.sleptAt.day, ctOf(this.sleptAt)) > SLEEP_LATE) this.sleptAt = null;
    if (this.host.touch?.() === true && !this.dev.log.some((e) => e.p === this.dev.pass && e.kind === 'touch')) this.logAt(tp, 'touch');
    const j = this.host.journal?.() ?? null;
    const open = j?.isOpen === true, onMap = open && j?.tab === 'map';
    if (open && !this.journalWas) this.logAt(tp, 'journal');
    if (onMap && !this.mapWas) this.logAt(tp, 'map');
    this.journalWas = open;
    this.mapWas = onMap;
    const cell = worldToCell(this.host.player.x, this.host.player.z);
    if (cell !== this.lastCell) {
      if (!f.jumped) this.walked(tp, this.lastCell, cell);
      else this.trail = [cell];
      this.lastCell = cell;
    }
    this.catchUp(absOf(tp.day, ctOf(tp)));
  }

  onClock(e: ClockEvent): void {
    if (e.type === 'phase' && e.phase === 'night') this.nightOf = e.day;
  }

  onDawn(cycle: number): void {
    const dawn: TimePoint = { day: cycle, phase: 'dawn', t: 0 };
    if (this.sleptAt && this.sleptAt.day === cycle) {
      this.logAt(this.sleptAt, 'sleep', undefined, this.sleptIn, Math.max(1, Math.round(absOf(cycle, ctOf(dawn)) - absOf(cycle, ctOf(this.sleptAt)))));
    } else if (this.nightOf === cycle) this.logAt(dawn, 'awake');
    this.sleptAt = null;
    this.nightOf = 0;
    this.takeContacts(dawn);
    this.catchUp(absOf(cycle, ctOf(dawn)));
  }

  dispose(): void {
    for (const u of this.undo.splice(0)) u();
  }

  // ---- inside ----

  private logAt(tp: TimePoint, kind: LogKind, subject?: string, place?: string, n = 1): void {
    appendEntry(this.dev, entryAt(this.dev, tp, kind, subject === undefined ? undefined : label(subject), place === undefined ? undefined : label(place), n));
    for (const fn of [...this.listeners]) fn(kind, subject, place);
  }

  /** The contacts applyTrust queued: each is an interaction (`talk`, place `duty` for a duty). The TODOs log their own (game/todoWatch). */
  private takeContacts(tp: TimePoint): void {
    for (const c of takeContacts(this.host.people)) {
      const at = c.day === tp.day ? tp : { day: c.day, phase: 'day' as const, t: 0 };
      this.logAt(at, 'talk', c.npc, c.e === 'duty' ? 'duty' : undefined);
    }
  }

  /** A step from cell `from` into `to`: out of the base into the maze, into a vault, and a walk back. */
  private walked(tp: TimePoint, from: number, to: number): void {
    if (from >= 0 && isYard(from) && to >= 0 && !isYard(to)) this.logAt(tp, 'maze');
    if (from >= 0 && to >= 0 && !isYard(to)) this.logAt(tp, 'walk');
    const v = this.host.vaultCells.indexOf(to);
    if (v >= 0) this.logAt(tp, 'vault', String(v));
    const t = this.trail;
    if (t.length >= 2 && t[t.length - 2] === to && !isYard(to)) {
      t.pop();
      this.retraced++;
      if (this.retraced === WALKBACK_CELLS) this.logAt(tp, 'walkback', undefined, undefined, WALKBACK_CELLS);
    } else {
      t.push(to);
      if (t.length > TRAIL_MAX) t.shift();
      this.retraced = 0;
    }
  }

  /** Runs every build whose time is past (doneUpTo, now], in order, at most MAX_CATCH_UP of them. */
  private catchUp(now: number): void {
    if (now <= this.doneUpTo) return;
    const due: { day: number; build: 1 | 2 | 3; at: number }[] = [];
    const first = Math.max(1, Math.floor(this.doneUpTo / CYCLE) + 1), last = Math.floor(now / CYCLE) + 1;
    for (let day = Math.max(first, last - 3); day <= last; day++) {
      for (const build of [1, 2, 3] as const) {
        const at = buildTime(day, build);
        if (at > this.doneUpTo && at <= now) due.push({ day, build, at });
      }
    }
    this.doneUpTo = now;
    for (const b of due.slice(-MAX_CATCH_UP)) this.build(b.day, b.build);
  }

  private build(day: number, build: 1 | 2 | 3): void {
    const plan = this.buildPlan?.(day, build) ?? null;
    if (plan?.hold) return; // no build tonight (beta stage 12): no notes, nothing changed
    const { note, changed } = runBuild(this.dev, {
      seed: this.host.seed, day, build, registry: this.registry, stage: humanityOf(this.dev).stage, pinkZone: this.pinkZone?.(), extra: this.buildExtra?.(),
      ...(plan?.next !== undefined ? { next: plan.next } : {}),
    });
    if (plan?.first) note.lines.unshift(plan.first);
    recordBuild(this.dev, note, changed);
    this.onBuild?.(note, changed);
  }
}

import type { TimePoint } from '../core/clock';
import { npcDef, type NpcId } from '../people/cast';
import {
  arrive, cutFor, dropFromRoster, fillUnnamed, presence, rosterOf, unnamedActors, unnamedSlotOf, waitReserve, type RosterSave, isRemy, type RosterWho,
} from '../people/roster';
import type { PeopleSim } from '../people/sim';
import type { PeopleState } from '../people/state';
import { LEAVE_SECS, cutHandler, cutTonight, stayedBoth, zeroToday } from '../story/cast';
import { absOf, buildTime, ctOf, type DevSave, type LogKind } from '../story/devlog';
import type { BookId } from '../story/ids';
import { canLeave, messageReplies, stageNow, tooSoonDue } from '../story/messages';
import type { MessageId } from '../story/script/s8';
import { plainLine } from '../story/script/s9';
import { n6Flag, pickedChoice, type NightSixChoice } from '../story/nightSix';
import { rescuedFlag } from '../people/husks';
import { cameFlag } from '../people/lives';
import type { HeardView } from '../story/heard';
import type { NameSource } from '../story/huskNames';
import { CUT_DAY, dutyBoardView, type DutyBoardView, type NoteSlip } from '../story/dutyBoard';
import { applyTrust, hasFlag, setFlag } from '../people/state';
import { DOOR_FLAG, doorDue, doorPick, doorTalk } from '../story/beats/door';
import {
  askView, decorateOpening, isAskPick, isEndPick, isNamePick, isStrikePick, leadLine, nameOption, nameView, strikeFlag, strikeOffered, strikeView,
  unnamedTalk, zonesTonight,
} from '../story/castLines';
import { askOption, nameTold, type AskOption } from '../story/askLines';
import { p4Line } from '../story/patchEffects';
import type { TalkBeta } from './people';
import type { PatchRegistry } from '../story/patches';
import { BOARD_LINES } from '../story/script/s18';
import type { RunSystem, StepFrame } from './system';
import { TodoWatch, type TodoHost } from './todoWatch';

// The cast (beta stage 04): the roster of ten over the pool, as the run plays it. It sets rule P5's handler (the
// nightly cut, story/cast), keeps the people the roster leaves out out of the base (the nine cut before the test from
// day 1, and anyone cut, once they have walked to the lift), lets the unnamed character's actor in, fills each emptied
// slot with the unnamed character at the next dawn, and makes the board's cuts. The roster itself rides on the people
// block (people/roster), so a save holds it and a rollback restores it.

export interface CastHost extends Omit<TodoHost, 'roster' | 'absent' | 'log'> {
  people: PeopleState;
  /** The dev log: the TODOs and the messages write to it. */
  log: { readonly dev: DevSave; logEvent(kind: LogKind, subject?: string, place?: string): void };
  /** What was heard in this game (story/heard): a person's lead line is said once. */
  heard?: HeardView;
  /** Ends the run with ending `id` (Too Soon, at the 21:00 after the message). */
  reachEnding(id: BookId): void;
  /** The people's sim, whose `absent` hook the cast wraps (after the runner's and the story's). */
  sim: Pick<PeopleSim, 'absent'>;
  /** The dev log's patch registry: P5's handler is the cast's. */
  registry: Pick<PatchRegistry, 'set'>;
  timePoint(): TimePoint;
  /** Draws these people faceless (render/people PeopleView.faceless): the unnamed character's actors. */
  faceless?(ids: readonly NpcId[]): void;
  /** The next night of the Chart House forecast (its number and the zones it moves): Dace's dusk line. */
  nextNight?(): { night: number; zones: readonly number[] } | null;
  /** A line the dev says (DevVoice.sayCue): the reply to a message as it is up (S8.2, "also spoken"; beta 15a). */
  say?(id: string, text: string): void;
  /** A Husk's name learned (HuskSystem.learn): a talk's name option (§8.5 fen.tamsin, wren.tape; beta 15a). */
  learn?(source: NameSource): void;
}

/**
 * The log's subject for a talk with the unnamed character: their actor's id is a Husk owner's too, so a talk logged
 * under it would read as that Husk; the dev names this one "Unnamed" (patches defaultNameOf).
 */
export const UNNAMED_SUBJECT = 'unnamed';

/** The flag the duty board's first read sets: the day. */
export const BOARD_READ = 'board.read';

/** The name a person goes by on the board, in a talk and over their head: the unnamed character's actor is "Unnamed". */
export function castName(r: RosterSave, id: NpcId): string {
  return unnamedSlotOf(r, id) >= 0 ? BOARD_LINES.unnamed : npcDef(id).name;
}

/** What the cast needs of the duty board's panel (ui/dutyBoard DutyBoardPanel). */
export interface BoardPanel {
  readonly isOpen: boolean;
  update(view: DutyBoardView): void;
  onCut: (id: NpcId) => void;
  onDont: () => void;
  onWait: () => void;
  onMessage: (id: MessageId) => void;
  onPick: (choice: NightSixChoice) => void;
}

export class CastSystem implements RunSystem {
  /** Heard when the roster changes (a cut, an unnamed character's coming, an arrival): the board redraws. */
  onChange: (() => void) | null = null;
  /** The TODOs' detectors (game/todoWatch), stepped with the cast. Later stages mark their lines with `todos.done`. */
  readonly todos: TodoWatch;
  /** absOf seconds of the last step: Too Soon comes at the first 21:00 a step passes after the message. */
  private lastNow = -1;
  /** The replies spoken this session (S8.2), by the message's second and id. */
  private readonly spoken = new Set<string>();
  /** Slips pinned on the board's Patch notes tab over the dev's own (beta stage 10: A Week Late's seven, game/loadWindow). */
  pinned: readonly NoteSlip[] = [];
  /** The board's duty and Chart House lines as last read. */
  private boardLines: { today: string | null; tonight: string | null } = { today: null, tonight: null };

  /**
   * The cast's part in talks (game/people PeopleSystem.beta): the names, a talk's lead line (S9), the "Don't move
   * tonight." option and its answer, the unnamed character's "(unwritten)", and a silent approach counted.
   */
  readonly talk: TalkBeta = {
    nameOf: (id) => this.nameOf(id),
    own: (id) => {
      const h = this.host, { day } = h.timePoint();
      if (id === 'rook' && doorDue(h.timePoint(), h.people, h.heard)) {
        applyTrust(h.people, id, 'talk', day);
        return doorTalk();
      }
      if (!this.isUnnamed(id)) return null;
      this.host.log.logEvent('talk', UNNAMED_SUBJECT); // their actor's id names a Husk too: the log keeps them apart
      return unnamedTalk(id);
    },
    opening: (id, view) => {
      const h = this.host, tp = h.timePoint(), st = h.people, trust = st.trust[id] ?? 0;
      const fresh = (l: string | null): string | null => (l === null || h.heard?.has(plainLine(l)) === true ? null : l);
      const lead = fresh(leadLine({
        id, day: tp.day, ct: ctOf(tp), phase: tp.phase, trust, dev: h.log.dev, roster: this.roster, flags: st.story.flags,
        idles: h.idles(), zone: zonesTonight(h.nextNight?.() ?? null, tp.day),
      })) ?? fresh(p4Line(h.log.dev, id, this.nameOf(id), tp.day));
      const name = nameOption(id, st.story.flags, h.log.dev), ask = this.askOf(id);
      return decorateOpening(view, lead, strikeOffered(id, trust, tp.phase, st.story.flags, tp.day), name?.text ?? null, ask?.text ?? null);
    },
    pick: (id, view, shown) => {
      if (isEndPick(view, shown)) return null;
      const door = doorPick(view, shown);
      if (door) {
        const { day } = this.host.timePoint();
        setFlag(this.host.people, DOOR_FLAG[door], day);
        setFlag(this.host.people, `named.${id}`, day); // not met: his own first talk (who we are, where this is) is still to come
        applyTrust(this.host.people, id, 'intro', day);
        return null;
      }
      if (isNamePick(view, shown)) {
        const name = nameOption(id, this.host.people.story.flags, this.host.log.dev);
        if (name === null) return null;
        this.host.learn?.(name.source);
        return nameView(id, name.answer);
      }
      if (isAskPick(view, shown)) {
        const ask = this.askOf(id);
        if (ask === null) return null;
        setFlag(this.host.people, ask.flag, this.host.timePoint().day);
        return askView(id, ask.answer);
      }
      if (!isStrikePick(view, shown)) return undefined;
      setFlag(this.host.people, strikeFlag(id), this.host.timePoint().day);
      return strikeView(id);
    },
    silent: (id) => this.host.log.logEvent('talk', id),
  };

  /** What a talk with `id` offers to ask, or to tell: a name first (story/askLines). */
  private askOf(id: NpcId): AskOption | null {
    const { story: { flags }, trust } = this.host.people;
    return nameTold(id, flags, this.roster) ?? askOption(id, trust[id] ?? 0, flags);
  }

  constructor(private readonly host: CastHost) {
    this.todos = new TodoWatch({ ...host, log: host.log, roster: () => this.roster, absent: (id, day, cs) => host.sim.absent(id, day, cs) });
    host.registry.set('P5', cutHandler({
      people: () => host.people,
      cut: (id, day) => {
        dropFromRoster(host.people, id, day, 'rule', buildTime(day, 1));
        this.changed();
      },
      nameOf: (id) => npcDef(id).name,
    }));
    const before = host.sim.absent;
    host.sim.absent = (id, day, cs) => {
      const r = this.roster;
      switch (presence(r, id, day)) {
        case 'routine': return before(id, day, cs);
        case 'in': return false;
        case 'out': return !this.walkingOut(r, id, day, cs);
      }
    };
    this.showFaces();
  }

  /** The run's roster. */
  get roster(): RosterSave {
    return rosterOf(this.host.people);
  }

  /** Whether `id` is in the base today: on the roster, in reserve, or an unnamed one come (beta 15a: a Husk is not). */
  inBase(id: NpcId): boolean {
    return presence(this.roster, id, this.host.timePoint().day) !== 'out';
  }

  /** Whether `id` is the unnamed character now (their actor): faceless, named "Unnamed", every line "(unwritten)". */
  isUnnamed(id: NpcId): boolean {
    return unnamedSlotOf(this.roster, id) >= 0;
  }

  /** The name `id` goes by now. */
  nameOf(id: NpcId): string {
    return castName(this.roster, id);
  }

  /**
   * The board's Cut (beta §7.5): `id` is cut now. With someone waiting they take the slot at once (cutFor); else the slot
   * is empty until the unnamed character comes at the next dawn. The next 21:00 build prints it. False: not on it.
   */
  cutOnBoard(id: NpcId): boolean {
    const tp = this.host.timePoint(), when = absOf(tp.day, ctOf(tp)), r = this.roster;
    const ok = r.waiting !== null ? cutFor(this.host.people, id, tp.day, when) : dropFromRoster(this.host.people, id, tp.day, 'board', when);
    if (ok) this.changed();
    return ok;
  }

  /** The board's Wait: the one waiting sits with the reserves. */
  waitOnBoard(): void {
    if (this.roster.waiting === null) return;
    waitReserve(this.roster);
    this.changed();
  }

  /**
   * Stage 07's hook: someone back from `_cut/` today; 'full' when they wait for the board's Cut… or Wait. A newcomer
   * (Arlo's own day is 34) has come from today (`came.<id>`, people/lives arrived), or the base never shows them (beta 15a).
   */
  arrive(id: RosterWho): 'slot' | 'full' {
    const day = this.host.timePoint().day;
    const out = arrive(this.roster, id, day);
    if (!isRemy(id) && npcDef(id).arrivesOn !== undefined && !hasFlag(this.host.people, cameFlag(id))) setFlag(this.host.people, cameFlag(id), day);
    this.changed();
    return out;
  }

  /**
   * S8.2: the reply is pinned under the slip (the board) and also spoken, as it is up (beta 15a). From the last step's
   * second on, so one left after dusk in a held frame (the board open) is caught; each once.
   */
  private speakReplies(now: number): void {
    for (const { message, reply } of messageReplies(this.host.log.dev, this.lastNow - 1e-6, now)) {
      const key = `${message.at}|${message.id}`;
      if (this.spoken.has(key)) continue;
      this.spoken.add(key);
      this.host.say?.(`reply.${message.id}`, reply);
    }
  }

  /** Whether a message can be left today: one a day. */
  canMessage(): boolean {
    return canLeave(this.host.log.dev, this.host.timePoint().day);
  }

  /** The board's Message: slip `id` is left now, read at the dev's stage as it stands. False: one is up today already. */
  leaveMessage(id: MessageId): boolean {
    if (!this.canMessage()) return false;
    this.host.log.logEvent('message', id, stageNow(this.host.log.dev));
    this.changed();
    return true;
  }

  /** Night 6's Pin it (§11.1): `choice` is set as the flag `n6.<choice>`, once; what follows is stage 12's. */
  pickNightSix(choice: NightSixChoice): boolean {
    if (pickedChoice(this.host.people.story.flags) !== null) return false;
    setFlag(this.host.people, n6Flag(choice), this.host.timePoint().day);
    this.changed();
    this.onPicked?.(choice);
    return true;
  }

  /** Night 6's choice was pinned (beta stage 12: the dev's S7.3 line after it, game/lastNights). */
  onPicked: ((choice: NightSixChoice) => void) | null = null;

  /**
   * The duty board as it stands (story/dutyBoard), with `today` (what the duty board says of today's duty) and
   * `tonight` (the Chart House lines); both are kept for the redraws after a cut, a message or a pick. The first read
   * sets BOARD_READ.
   */
  boardView(today: string | null = this.boardLines.today, tonight: string | null = this.boardLines.tonight): DutyBoardView {
    this.boardLines = { today, tonight };
    const tp = this.host.timePoint();
    if (!hasFlag(this.host.people, BOARD_READ)) setFlag(this.host.people, BOARD_READ, tp.day); // stage 03's open.board_hint
    const view = dutyBoardView({
      dev: this.host.log.dev, people: this.host.people, day: tp.day, now: absOf(tp.day, ctOf(tp)), today, tonight,
      idles: this.host.idles(), nameOf: (id) => this.nameOf(id), remyBack: hasFlag(this.host.people, rescuedFlag('you')), // beta 12: NPC_10 back
    });
    const card = view.todo.cards[0];
    if (card) this.todos.addProgress(card, tp);
    return this.pinned.length === 0 ? view : { ...view, notes: [...this.pinned, ...view.notes] };
  }

  /**
   * The dev's dusk lines on the roster (S4 dusk.cut, dusk.cut_warn; DevVoice.duskExtra): whom tonight's build cuts
   * (P5, as it stands at 18:00) and whom to warn about, as log subjects (their ids).
   */
  duskExtra(day: number): { cut?: string; cutWarn?: string } {
    const s = this.host.people, d = this.host.log.dev, stayed = (id: NpcId): boolean => stayedBoth(s, id, day);
    const cut = cutTonight(d, this.roster, day, stayed), warn = zeroToday(d, this.roster, day, stayed);
    return { ...(cut !== null && { cut }), ...(warn !== null && { cutWarn: warn }) };
  }

  /** Hands the duty board's buttons to the cast, and redraws it, while open, whenever the roster or the board changes. */
  wireBoard(panel: BoardPanel): void {
    panel.onCut = (id) => void this.cutOnBoard(id);
    panel.onDont = () => {
      if (this.host.timePoint().day === CUT_DAY) this.host.log.logEvent('refuse_cut');
    };
    panel.onWait = () => this.waitOnBoard();
    panel.onMessage = (id) => void this.leaveMessage(id);
    panel.onPick = (choice) => void this.pickNightSix(choice);
    this.onChange = () => {
      if (panel.isOpen) panel.update(this.boardView());
    };
  }

  step(f: StepFrame): void {
    this.todos.step(f);
    const now = absOf(f.tp.day, ctOf(f.tp));
    if (this.lastNow >= 0 && now > this.lastNow) {
      if (tooSoonDue(this.host.log.dev, this.lastNow, now)) this.host.reachEnding('scare');
    }
    if (this.lastNow >= 0 && now >= this.lastNow) this.speakReplies(now);
    this.lastNow = now;
  }

  onDawn(cycle: number): void {
    if (fillUnnamed(this.roster, cycle + 1) > 0) this.changed();
  }

  dispose(): void {
    this.onChange = null;
  }

  /** The roster changed outside the cast (beta stage 10: a name deleted, game/deleteTool): faces and the board. */
  refresh(): void {
    this.changed();
  }

  /** The roster changed: the unnamed character's actors go faceless, and the board redraws. */
  private changed(): void {
    this.showFaces();
    this.onChange?.();
  }

  private showFaces(): void {
    this.host.faceless?.([...unnamedActors(this.roster).values()]);
  }

  /** Whether `id`, cut, is still walking to the lift at `cs` of `day` (beats/leaving walks them). */
  private walkingOut(r: RosterSave, id: NpcId, day: number, cs: number): boolean {
    const now = absOf(day, cs);
    return r.cuts.some((c) => c.id === id && c.at !== undefined && now >= c.at && now < c.at + LEAVE_SECS);
  }
}

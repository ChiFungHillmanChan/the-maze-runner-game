import { CONFIG } from '../config';
import { BASE_PROPS, ROOM_WAKE, toWorld } from '../core/baseLayout';
import type { TimePoint } from '../core/clock';
import { CELL_COUNT, worldToCell } from '../core/grid';
import { isYard } from '../core/sectors';
import type { World } from '../core/world';
import type { NpcId } from '../people/cast';
import { rescuedFlag } from '../people/husks';
import { placeSpot } from '../people/places';
import { ROSTER_START, dropFromRoster, fillUnnamed, rosterOf } from '../people/roster';
import { hasFlag, type PeopleSave } from '../people/state';
import type { HuskStand, SceneSite } from '../story/beat';
import type { EndingsBook } from '../story/book';
import { absOf, buildTime, ctOf, type DevSave, type LogKind } from '../story/devlog';
import type { DevLine } from '../story/devLines';
import { newEditor, type EditorState } from '../story/editorNight';
import { endingSite } from '../story/endingSites';
import { variantFacts, variantHolds } from '../story/endingVariants';
import { LET_GO } from '../story/endingAnchors';
import { exitSites } from '../story/exitStand';
import { humanityOf } from '../story/humanity';
import type { BookId } from '../story/ids';
import {
  NIGHT_SEVEN, STRIKE_REACH, STRIKE_STILL, axedDue, afterPick, buildPlan, cutItems, endsAtBuild, lastCall, lastMode, openReplies, strikeReady, strikers, talkOpen,
  type BuildPlan, type SaidLine,
} from '../story/lastNights';
import { NIGHT_SIX, everyoneMet, pickedChoice, questionUp, type NightSixChoice } from '../story/nightSix';
import { S18B } from '../story/script/s18b';
import { S18W } from '../story/script/s18w';
import { NIGHT_TALK, NIGHT_TALK_DONE } from '../story/script/s7night';
import type { HeardView } from '../story/heard';
import { tooSoonDue } from '../story/messages';
import { worldSpots } from '../story/worldSpots';
import { isBelow } from '../story/burrow';
import type { EditorPanel } from '../ui/editorNight';
import { CUTBAR_FOR, isScreenId, type EndingScreens } from '../ui/endingScreens';
import type { NightTalkPanel } from '../ui/nightTalk';
import type { Interaction, UseAnchor } from './interact';
import type { PlayerState } from './player';
import type { RunSystem, StepFrame } from './system';

// The last nights and the Stay and Dev endings' triggers in the run (beta spec §11, §12.4, §12.5, §12.8; beta stage 12).
// The rules are story/lastNights'; this applies them: the build plan BetaLog asks before each build (held builds print
// nothing), the dev's 20:59 lines (DevVoice.buildCallFor) and S7.3 after the pick, Release's `_cut/` bar across the sky
// and its walk out of the `// TODO` cell, "Let me go."'s walk out (White), Everyone's talk on the board and its dawn,
// Co-Developer's editor at your room's desk, the Strike's stand at the fire, Shelved's three days, Disconnected's Husks
// stuck in walls, A Week Late's world; and, for every scene, its dev lines (by their variant tags), its special
// screens and its `freeze`. It steps before the duties and the story, whose board and `story` uses it may take first.

export interface LastNightsHost {
  world: World;
  people: PeopleSave;
  player: PlayerState;
  timePoint(): TimePoint;
  dev(): DevSave;
  logEvent(kind: LogKind, subject?: string, place?: string, n?: number): void;
  book(): EndingsBook;
  /** What was heard in this game (story/heard): night 7's talk offers only answers not had yet. */
  readonly heard: HeardView;
  /** The dev's caption: a line said now. */
  say(id: string, text: string): void;
  reachEnding(id: BookId, site?: SceneSite): void;
  screens: EndingScreens;
  editor(): EditorPanel;
  talk(): NightTalkPanel;
  /** The input let go of and the pointer freed while a panel is up, and taken back as it closes. */
  release(): void;
  relock(): void;
  /** Everyone held still mid-motion (PeopleSystem.frozen). */
  freeze(on: boolean): void;
  /** Husks stood where the list says (NightFlow.standAll), or none ([]). */
  standHusks(list: readonly HuskStand[]): void;
  /** What this start opens on: Disconnected's or A Week Late's window, or null. */
  broken: 'dc' | 'late' | null;
  /** The sealed door open, as a week of play would have left it (A Week Late). */
  openCoreDoor(): void;
  /** A scene is being filmed. */
  filming(): boolean;
  /** The run is over: the editor and the talk panel, if made, are taken out. */
  closePanels(): void;
}

/** Real seconds the use anchors reach from (the story's NAME_REACH). */
const REACH = 1.6;
/** Above the story's uses where they meet (a keepsake's is 3). */
const PRIORITY = 4;
const FIRE = BASE_PROPS.find((p) => p.id === 'campfire')!;
const BOARD = BASE_PROPS.find((p) => p.kind === 'board')!;
/** Where the board is read from (duties' BOARD_FACE). */
const BOARD_FACE = toWorld(BOARD, 0, BOARD.d / 2);
/** 21:00 in cycle seconds: Shelved's share counts the day up to it. */
const DAY_END = 660;
/** A Week Late: how many of the ten are gone, by the seed, and the unnamed in their places. */
const LATE_GONE = 3;

export class LastNights implements RunSystem {
  /** Tonight's 21:00 has no build, for the Strike's stand, Shelved or Too Soon. Decided at the build (plan). */
  private stop: { day: number; why: 'strike' | 'axed' | 'scare' } | null = null;
  /** Real seconds you have stood still at the fire since the Strike's build was stopped. */
  private still = 0;
  private lastSpot: { x: number; z: number } | null = null;
  private reached = false;
  /** The game seconds of the day (06:00–21:00) so far and how many in the base, for Shelved's share. */
  private share = { day: 0, all: 0, base: 0, logged: 0 };
  private prev: number | null = null;
  /** Release's `_cut/` bar across the sky: real seconds it has been up (null: not up), and whether it has been. */
  private bar: number | null = null;
  private barDone = false;
  /** Everyone's talk: the exchanges said (their dev line typed), and those answered. */
  private talkSaid = -1;
  private readonly answered = new Set<number>();
  private editorState: EditorState | null = null;
  /** A talk panel is up (the run is held under it). */
  private talking = false;
  private lateDone = false;
  private dcStood = false;

  constructor(private readonly host: LastNightsHost) {}

  // ---- the hooks others call ----

  /** BetaLog.buildPlan: the plan for this build. A stopped 21:00 is decided here, as the build runs. */
  plan(day: number, build: 1 | 2 | 3): BuildPlan | null {
    if (build === 1) this.decideStop(day);
    const r = rosterOf(this.host.people);
    return buildPlan(day, build, {
      dev: this.host.dev(), flags: this.host.people.story.flags, roster: r, remyBack: this.remyBack(), stopped: this.stop?.day === day,
    });
  }

  /**
   * DevVoice.buildCallFor: the dev's 20:59 lines on the last nights, else null (the usual); none at all when 21:00 ends
   * the run with no build (Shelved, Too Soon; beta 15a).
   */
  callFor(day: number): DevLine[] | null {
    if (endsAtBuild(this.host.dev(), day, this.shareSoFar(day))) return [];
    const lines = lastCall(day, { dev: this.host.dev(), flags: this.host.people.story.flags });
    return lines === null ? null : lines.map((l) => this.devLine(l));
  }

  /** CastSystem.onPicked: the dev's S7.3 line(s) after night 6's choice. */
  picked(choice: NightSixChoice): void {
    for (const l of afterPick(choice, this.host.book().first !== undefined)) this.host.say(l.id, l.text);
  }

  /** Where ending `id`'s scene is filmed: one site for each of the Stay and Dev endings (story/endingSites). */
  siteFor(id: BookId, cue?: SceneSite): SceneSite {
    return endingSite(id, this.host.world, rosterOf(this.host.people), cue);
  }

  /** A scene's dev cue: said when its tag holds for the run as it stands. */
  sceneDev(id: string, text: string, only?: string): void {
    if (only !== undefined) {
      const f = variantFacts(this.host.dev(), rosterOf(this.host.people), this.host.book(), pickedChoice(this.host.people.story.flags) === 'white');
      if (!variantHolds(only, f)) return;
    }
    this.host.say(id, text);
  }

  /** A scene's screen cue: `freeze` holds the people, any other is a special screen. */
  sceneScreen(id: string, state: string): void {
    if (id === 'freeze') this.host.freeze(state !== 'off');
    else this.host.screens.set(id, state);
  }

  /** A scene ended: its screens down, the people free (Release's sky bar too, which a scene would cover). */
  screensOff(): void {
    this.host.screens.clear();
    this.host.freeze(false);
  }

  /** The state special screen `id` is up in, or null when it is down. */
  screenState(id: string): string | null {
    return isScreenId(id) ? this.host.screens.stateOf(id) : null;
  }

  /** What the special screens fill in: the items `_cut/` empties, your name. */
  facts(name: string | null): { cut: number; name: string | null } {
    return { cut: cutItems({ roster: rosterOf(this.host.people), remyBack: this.remyBack() }), name };
  }

  // ---- the run system ----

  anchors(tp: TimePoint): readonly UseAnchor[] {
    const out: UseAnchor[] = [];
    const todo = worldSpots(this.host.world).todo.at;
    const now = absOf(tp.day, ctOf(tp));
    const flags = this.host.people.story.flags;
    const story = (use: 'shipOut' | 'letGoOut' | 'editorSit', prompt: string, verb: string): Interaction => ({ kind: 'story', use, prompt, verb });
    if (this.lastNight(tp, now) && lastMode(flags) === 'release') {
      out.push({ ...todo, reach: REACH, priority: PRIORITY, target: story('shipOut', S18W['world.write.out'], S18W['world.write.out.verb']) });
    }
    if (pickedChoice(flags) === 'white' && tp.day === NIGHT_SIX && tp.phase === 'night') {
      out.push({ ...todo, reach: REACH, priority: PRIORITY, target: story('letGoOut', S18W['world.write.out'], S18W['world.write.out.verb']) });
    }
    if (this.lastNight(tp, now) && lastMode(flags) === 'coop') {
      out.push({ x: ROOM_WAKE.x, z: ROOM_WAKE.z, reach: REACH, priority: PRIORITY, target: story('editorSit', S18B['editor.sit'], S18B['editor.sit.verb']) });
    }
    // Night 6's question (§11.1: at 21:00 "the board lights up and the dev asks"): the board, shut by night (duties),
    // answers until one is pinned; the duty board opens it on the question (lane 14: it was never offered by night).
    if (questionUp(this.host.dev(), tp.day, now, pickedChoice(flags) !== null)) {
      out.push({ ...BOARD_FACE, reach: CONFIG.DUTIES.reach, priority: PRIORITY, target: { kind: 'board' } });
    }
    // Everyone's night: the board (shut by night: duties) answers while an exchange waits for its reply.
    if (this.lastNight(tp, now) && lastMode(flags) === 'all' && this.waiting(now) !== undefined) {
      out.push({ ...BOARD_FACE, reach: CONFIG.DUTIES.reach, priority: PRIORITY, target: { kind: 'board' } });
    }
    return out;
  }

  use(t: Interaction, f: StepFrame): boolean {
    const now = absOf(f.tp.day, ctOf(f.tp));
    if (t.kind === 'board' && this.lastNight(f.tp, now) && lastMode(this.host.people.story.flags) === 'all') return this.openTalk(now);
    if (t.kind !== 'story') return false;
    switch (t.use) {
      case 'shipOut':
        this.reach('ship');
        return true;
      case 'letGoOut':
        this.reach('white', { ...exitSites(this.host.world.exit), ...LET_GO }); // White's own take for "Let me go." (stage 11's end.white.go)
        return true;
      case 'editorSit':
        this.openEditor();
        return true;
      default:
        return false;
    }
  }

  step(f: StepFrame): void {
    const { tp } = f, now = absOf(tp.day, ctOf(tp));
    this.countShare(tp, now);
    this.brokenWorld();
    if (this.reached) return;
    const mode = lastMode(this.host.people.story.flags);
    if (this.lastNight(tp, now)) {
      // Release's bar is the sky's: none below, where night 7's 21:00 is Recycle Bin's, with its own bar on the tunnel's
      // ceiling (two bars at once, two counts, in the endings play-test).
      if (mode === 'release' && !isBelow(this.host.player.x, this.host.player.z)) this.skyBar(f.dt);
      if (mode === 'all') this.talkOn(now);
      // Everyone's dawn: at the deadline's hold, ahead of its Release (game: one ending a run), while §11.1's needs still
      // hold (a cut or a deletion since the pick: the deadline's Release; beta 15d).
      if (mode === 'all' && tp.t >= CONFIG.FINAL.holdAt - 1e-6 && everyoneMet(rosterOf(this.host.people), this.remyBack())) return this.reach('all');
    }
    const stop = this.stop;
    if (stop === null || stop.day !== tp.day || now < buildTime(tp.day, 1)) return;
    if (stop.why === 'axed') return this.reach('axed');
    if (stop.why === 'strike') this.strikeStand(f.dt);
  }

  draw(_dt: number, realDt: number): void {
    this.host.screens.step(realDt);
    const ed = this.editorState && this.host.editor();
    if (ed?.isOpen) ed.step(realDt);
  }

  holding(): boolean {
    return (this.editorState !== null && this.host.editor().isOpen) || this.talking;
  }

  dispose(): void {
    this.host.screens.dispose();
    this.host.freeze(false);
    this.host.closePanels();
  }

  // ---- inside ----

  private remyBack(): boolean {
    return hasFlag(this.host.people, rescuedFlag('you'));
  }

  private devLine(l: SaidLine): DevLine {
    return { id: l.id, text: l.text, fills: {}, glyph: 'editor', stage: humanityOf(this.host.dev()).stage };
  }

  /** Night 7 from its 21:00 (the demo's last night). */
  private lastNight(tp: TimePoint, now: number): boolean {
    return tp.day === NIGHT_SEVEN && tp.phase === 'night' && now >= buildTime(NIGHT_SEVEN, 1);
  }

  private reach(id: BookId, cue?: SceneSite): void {
    if (this.reached) return;
    this.reached = true;
    this.host.reachEnding(id, this.siteFor(id, cue));
  }

  /** 21:00's build: stopped by the Strike's stand (enough told, you at the fire) or by Shelved's third day. */
  private decideStop(day: number): void {
    this.closeDay(day);
    const r = rosterOf(this.host.people), flags = this.host.people.story.flags, p = this.host.player;
    const at = buildTime(day, 1);
    if (strikeReady(flags, r, day) && Math.hypot(p.x - FIRE.x, p.z - FIRE.z) <= STRIKE_REACH) this.stop = { day, why: 'strike' };
    else if (axedDue(this.host.dev(), day)) this.stop = { day, why: 'axed' };
    else if (tooSoonDue(this.host.dev(), at - 1, at)) this.stop = { day, why: 'scare' }; // the cast reaches Too Soon at it
  }

  /** The Strike: still at the fire for STRIKE_STILL real seconds, and the build fails (logged: +5 Humanity, kept). */
  private strikeStand(dt: number): void {
    const p = this.host.player, last = this.lastSpot;
    this.lastSpot = { x: p.x, z: p.z };
    const moved = last !== null && Math.hypot(p.x - last.x, p.z - last.z) > 0.02;
    this.still = moved || Math.hypot(p.x - FIRE.x, p.z - FIRE.z) > STRIKE_REACH ? 0 : this.still + dt;
    if (this.still < STRIKE_STILL) return;
    this.host.logEvent('strike');
    this.reach('strike', { gone: ROSTER_START.filter((id) => !strikers(this.host.people.story.flags, rosterOf(this.host.people), this.host.timePoint().day).includes(id)) });
  }

  /** Shelved's share: the game seconds of each day's 06:00–21:00 and how many of them in the base; logged at 21:00. */
  private countShare(tp: TimePoint, now: number): void {
    const prev = this.prev;
    this.prev = now;
    if (this.share.day !== tp.day) this.share = { day: tp.day, all: 0, base: 0, logged: this.share.logged };
    if (prev === null || now <= prev || ctOf(tp) >= DAY_END) return;
    const d = Math.min(now - prev, now - absOf(tp.day, 0));
    const cell = worldToCell(this.host.player.x, this.host.player.z);
    this.share.all += d;
    if (cell >= 0 && cell < CELL_COUNT && isYard(cell)) this.share.base += d;
  }

  /** `day`'s share in the base so far, in percent, or null when none is counted (Shelved's `inbase` reading). */
  private shareSoFar(day: number): number | null {
    const s = this.share;
    return s.day !== day || s.all <= 0 ? null : Math.max(1, Math.round((s.base / s.all) * 100));
  }

  /** `day`'s share in the base, logged once, at its 21:00 (a day with no seconds counted logs nothing). */
  private closeDay(day: number): void {
    const s = this.share, share = this.shareSoFar(day);
    if (share === null || s.logged === day) return;
    s.logged = day;
    this.host.logEvent('inbase', undefined, undefined, share);
  }

  /** Release: the `_cut/` bar across the sky from 21:00, up for its CUTBAR_FOR seconds and a breath, once. */
  private skyBar(dt: number): void {
    if (this.bar === null) {
      if (this.barDone) return;
      this.bar = 0;
      this.host.screens.set('cutbar', 'on');
      return;
    }
    this.bar += dt;
    if (this.bar < CUTBAR_FOR + 1) return;
    this.bar = null;
    this.barDone = true;
    this.host.screens.set('cutbar', 'off');
  }

  /**
   * Everyone's night: each exchange's dev line said as it opens; the board has it until it is answered. An exchange
   * whose every answer was had on an earlier night 7 is passed over, and with all six so the dev says that, once.
   */
  private talkOn(now: number): void {
    const open = talkOpen(now), { heard } = this.host;
    while (this.talkSaid < open) {
      const i = ++this.talkSaid, x = NIGHT_TALK[i]!;
      if (i === 0 && NIGHT_TALK.every((t) => openReplies(t, heard).length === 0)) this.host.say('n7.talk.done', NIGHT_TALK_DONE);
      if (openReplies(x, heard).length === 0) this.answered.add(i);
      else this.host.say(`n7.talk.${x.id}`, x.dev);
    }
  }

  /** The first exchange open by `now` and not yet answered, if any. */
  private waiting(now: number): number | undefined {
    const open = Math.min(talkOpen(now), this.talkSaid);
    for (let k = 0; k <= open; k++) if (!this.answered.has(k)) return k;
    return undefined;
  }

  private openTalk(now: number): boolean {
    this.talkOn(now);
    const i = this.waiting(now);
    if (i === undefined) return false; // nothing waiting: the board as ever
    const x = NIGHT_TALK[i]!;
    this.talking = true;
    this.host.release();
    this.host.talk().open(x, (reply) => {
      this.answered.add(i);
      this.talking = false;
      this.host.relock();
      this.host.say(`n7.talk.${x.id}.${reply}`, x.answers[reply]!);
    }, () => {
      this.talking = false;
      this.host.relock();
    }, openReplies(x, this.host.heard));
    return true;
  }

  /** Co-Developer: sit at the desk, and the editor opens; Done (seated, with an exit) is the ending. */
  private openEditor(): void {
    this.editorState ??= newEditor();
    this.host.release();
    this.host.editor().open(this.editorState, () => {
      this.host.relock();
      this.reach('coop');
    }, () => this.host.relock());
  }

  /** Disconnected's Husks stuck in walls, through the window and its scene; A Week Late's dust, the gone and the open door. */
  private brokenWorld(): void {
    const h = this.host;
    if (h.broken === 'dc' && !this.dcStood) {
      this.dcStood = true;
      h.standHusks(stuckHusks());
    }
    if (h.broken === 'late' && !this.lateDone) {
      this.lateDone = true;
      h.screens.set('dust', 'on');
      lateRoster(h.people, h.timePoint().day, h.world.seed);
      h.openCoreDoor();
    }
  }
}

/** Disconnected: four Husks stuck in the walls one cell out of each gate, half sunk, facing in. */
export function stuckHusks(): HuskStand[] {
  return (['gateN', 'gateE', 'gateS', 'gateW'] as const).map((g, i) => {
    const s = placeSpot(g, 0), out = 2 + CONFIG.CELL;
    return { id: i * 2, x: s.x + Math.sin(s.yaw) * out, z: s.z - Math.cos(s.yaw) * out, yaw: s.yaw + Math.PI };
  });
}

/** A Week Late: LATE_GONE of the ten (by the seed) gone from the roster, the unnamed in their places. */
export function lateRoster(people: PeopleSave, day: number, seed: number): NpcId[] {
  const r = rosterOf(people);
  const ten = ROSTER_START.filter((id) => r.slots.some((s) => s.who === id));
  const gone: NpcId[] = [];
  for (let k = 0; k < LATE_GONE && ten.length > 0; k++) gone.push(ten.splice((seed + k * 7) % ten.length, 1)[0]!);
  for (const id of gone) dropFromRoster(people, id, day, 'rule');
  fillUnnamed(rosterOf(people), day);
  return gone;
}

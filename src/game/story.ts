import type { ClockEvent, TimePoint } from '../core/clock';
import type { NpcId } from '../people/cast';
import { runnerStatusOn } from '../people/runner';
import { hasFlag, type PeopleState } from '../people/state';
import { createBeyond } from '../render/beyond';
import { hasEnding, type EndingsBook } from '../story/book';
import { ENDING_NOS } from '../story/endings';
import { FREE_RULES, type Beat, type PropView, type StoryCtx, type StoryCue, type StoryInput, type StoryRules } from '../story/beat';
import type { GunLineBeat } from '../story/beats/gunLine';
import { makeBeats, runBeats, type BeatsOut } from '../story/beats/index';
import { haulTarget } from '../story/beats/truck';
import { overheard } from '../story/beats/whisper';
import { Director } from '../story/director';
import { keptPassword } from '../story/falseName';
import { TWENTY_FIRST } from '../story/husks';
import { mission, personCard, type PinId, type SceneId } from '../story/ids';
import { missionBoard, missionsTab, pinnedCard, type MissionBoardView, type MissionCard, type MissionsTabView } from '../story/missionBoard';
import { actFor, completeMission, GRAPH, openMissions } from '../story/missions';
import { cardPerson, peopleCardsMemo } from '../story/peopleCards';
import { suggestName } from '../story/names';
import type { Scene, SceneFrame } from '../story/scene';
import { sceneFor } from '../story/scenes/index';
import type { StorySave } from '../story/state';
import { personTarget, targetSlot } from '../story/targets';
import { offerTest } from '../story/testHooks';
import { HAUL_CARD } from '../story/truck';
import { warningCards } from '../story/warnings';
import { EndingMovies } from './endingMovies';
import { storyAnchors, type Interaction, type UseAnchor } from './interact';
import { buildCtx, runCue, type StoryParts } from './storyHost';
import type { RunSystem, StepFrame } from './system';

// The story system (Phase 4, Part 4a's end): the beats (story/beats) stepped with the run. Each step builds the beats'
// context from the run, hands them every input the run raised since the last step in one batch, writes the act the
// talks read, carries out their cues, stages the people their roles name (story/director) and gives the UI the story's
// lines and missions. A dawn runs the beats at once, so the dawn's save holds what it did. Phase 3's runner test and
// days are heard through their hooks, set once here. It draws the story's props and owns the slope beyond the exit door,
// and opens the name entry when it is asked for and nothing is in its way (Task 34). It owns the endings' movies
// (stage 10, EndingMovies): Game holds an ending back on them, and they hear each scene end here.

/** The state of the ending's `beyond` prop (scenes/act34) that shows the slope beyond the exit door. */
export const BEYOND_SHOWN = 'on';

/** Which endings `book` holds, as bits: all the board reads of the book (hasEnding). */
function endingsIn(book: EndingsBook): number {
  let bits = 0;
  for (const n of ENDING_NOS) if (hasEnding(book, n)) bits |= 1 << n;
  return bits;
}

/** The people's cards while nobody will talk (StorySystem.quiet): none. */
const NO_CARDS: readonly MissionCard[] = [];

/** The step's board, Missions tab and overheard lines (StoryView), with what they were built from (StorySystem.views). */
interface StepViews {
  board: MissionBoardView;
  missions: MissionsTabView;
  overheard: readonly string[];
  /** Whom the pinned card sends you to, when it is a person's card (cardPerson): the bowl's is whoever it is for now. */
  pinNpc: NpcId | null;
  /** The people's cards' list: a new one when the flags (walked a few times a second), the day, trust or anything else they read changed. */
  cards: readonly MissionCard[];
  pin: PinId | null;
  outRow: number;
  /** The player's name, which the kept password is made of. */
  name: string | null;
  /** Whether nobody would talk (StorySystem.quiet): the people's cards are left off then. */
  quiet: boolean;
  /** endingsIn the book. */
  endings: number;
}

/**
 * When, in the trap's burn (huskBurns), the Husk it takes is hidden (P4-X36): under the scene's first flash, the blaze,
 * so it is seen in the fire for "It's right there" and goes as the dead end goes up; from the first frame with no flash.
 */
export function burnHideAt(s: Scene): number {
  let at = Infinity;
  for (const c of s.cues) if (c.kind === 'flash' && c.t < at) at = c.t;
  return at === Infinity ? 0 : at;
}

/** A step's beat props with a scene's frame laid over them: the scene's win for each id it names, and the rest stay. */
export function mergeProps(beats: readonly PropView[], scene: readonly PropView[]): PropView[] {
  if (scene.length === 0) return [...beats];
  const named = new Set(scene.map((p) => p.id));
  return [...beats.filter((p) => !named.has(p.id)), ...scene];
}

/** The opening's marks a save can hold: Found seen (its mission), and the arrival done. */
const openingSeen = (p: PeopleState): number => Number(hasFlag(p, mission('trailer'))) + Number(hasFlag(p, mission('arrival')));

export class StorySystem implements RunSystem {
  private readonly director = new Director();
  /** What the run raised since the last step (slams, test events, uses, signals, scenes done, the name): the next batch. */
  private queued: StoryInput[] = [];
  /** What the beats said at their last run, and the context they ran in. */
  private out: BeatsOut | null = null;
  private ctx: StoryCtx | null = null;
  /**
   * The Husk the trap's burn takes (P4-X36): seen in the fire once its scene has started, hidden from the scene's time
   * `at` (burnHideAt) or its end, whichever comes first, and until it is over; null with none.
   */
  private burning: { id: number; started: boolean; at: number; hidden: boolean } | null = null;
  /**
   * How much of the opening the New Game's start save already holds (P4-PF12), or the run started with: Found seen,
   * and the arrival done. Each is written as it happens, since Rook's first talk can be left with nothing told, and a
   * death on day 1 then reloads a save that must know Found was seen.
   */
  private openingSaved: number;
  /** The grass slope and dawn sky beyond the exit door (render/beyond), in the scene from the start and hidden until the ending. */
  private readonly beyond: ReturnType<typeof createBeyond>;
  /**
   * The props of the last frame a scene drew, laid over the beats' until the beats have run again and heard it end: a
   * scene ends in a draw, so the beats' props are still those of before it, and what it handed over (the player's own
   * beam, Task 35) would blink out for a frame.
   */
  private sceneLast: readonly PropView[] = [];
  /**
   * The twenty-first was stood by the last draw's props. Its sink is sent once, the draw it goes: the exit's twenty
   * (NightFlow.standAll, stage 6) stand Sol's Husk under the same id, and a sink sent every draw would take it down.
   */
  private stood21 = false;
  /** The name entry a beat asked for (its suggestion), waiting while a scene or a talk is up (P4-X17); null with none. */
  private nameAsked: string | null = null;
  /** An old save that passed the test unnamed is owed one name entry, at the first safe moment (P4-X17). */
  private nameOwed: boolean;
  /** The endings' movies (stage 10): an ending reached for the first time waits on its movie, which plays as any scene does. */
  readonly movies: EndingMovies;
  /** The people's view-only cards for the board (SP-6), made again only when what they read changes. */
  private readonly peopleCards = peopleCardsMemo();
  /** Where a pinned person's card leads (StoryView.pinAt): one target, written afresh each step. */
  private readonly pinSlot = targetSlot();
  /** The step's views as last built (views): null before the first step. */
  private built: StepViews | null = null;

  /**
   * `story` is the run's live story block (Game.story). The beats are made for this run alone (makeBeats), since some keep
   * the run's own memory in their closures.
   */
  constructor(private readonly p: StoryParts, readonly story: StorySave, private readonly beats: readonly Beat[] = makeBeats()) {
    const { runnerSys, people, cutscene } = p;
    // An ending's movie goes ahead of any scene waiting: the ending is reached now, and ending 6's black is handed to
    // its movie alone (Game.afterLastBullet).
    this.movies = new EndingMovies((c) => cutscene.play(c, true), () => p.book(), (n) => p.movieSeen?.(n));
    runnerSys.onSlam = (inBase) => this.queue({ kind: 'slam', inBase });
    runnerSys.onTestResult = (e) => this.queue({ kind: 'test', e });
    runnerSys.canOfferTest = () => offerTest(people.state.story.flags);
    // Phase 3 leaves out the dead and the runners kept out; the rescue holds Ivo too, from found until home or lost.
    const phase3 = people.sim.absent;
    people.sim.absent = (id, day, cs) => (id === 'ivo' && this.holdsIvo()) || phase3(id, day, cs);
    people.onStory = (npc, scenes, signals) => {
      for (const id of scenes) cutscene.play({ id });
      for (const signal of signals) this.queue({ kind: 'signal', signal, npc });
    };
    people.storyName = () => this.story.name;
    // Nobody talks to someone holding the stolen gun (SL-12): the gun line's own beat says when it is out.
    const gun = this.beats.find((b): b is GunLineBeat => b.id === 'gun.line');
    people.gunOut = () => (gun?.line() ?? null) !== null;
    people.onTalkClosed = (npc, story) => this.queue({ kind: 'talkClosed', npc, scene: cutscene.filming() || cutscene.waiting(), story });
    cutscene.onStart = (id) => {
      if (id !== 'huskBurns' || !this.burning) return; // the Husk the burn's cue named
      this.burning.started = true;
      this.p.night.burnHusk(this.burning.id); // its figure burns in the fire until the flash hides it
      this.hideBurnt(false);
    };
    cutscene.onDone = (id, skipped, ended) => {
      this.movies.done(id); // an ending's movie is over: the ending goes on (its black), before the beats hear of it
      if (id === 'huskBurns') this.hideBurnt(true); // skipped before the flash: gone with the scene, not seen in the spent trap
      this.queue({ kind: 'sceneDone', id, skipped });
      this.sceneEnded(ended);
    };
    // A scene's props lie over the beats' (Task 26): one it does not name stays, a core on the ground among them. Its
    // last frame's stay laid over them until the beats have heard it end (sceneLast).
    cutscene.setProps({
      apply: (scene) => {
        if (cutscene.filming()) this.sceneLast = scene;
        this.show(mergeProps(this.out?.props ?? [], this.sceneLast));
      },
    });
    this.beyond = createBeyond(p.world.exit);
    p.kit.scene.add(this.beyond.group);
    this.openingSaved = openingSeen(people.state);
    this.nameOwed = story.name === null && hasFlag(people.state, mission('test'));
    this.setAct();
  }

  /** The rules the beats bend now (pace, sprint, the held night and gates, noise, sleep, the live exit): Game reads them. */
  rules(): Readonly<StoryRules> {
    return this.out?.rules ?? FREE_RULES;
  }

  /**
   * Whether the run opens on a scene the beats are about to cue (Beat.opensOnScene: a New Game's Found), from the saved
   * state alone, so it holds before their first step too: the cutscenes draw black until a scene starts (R15).
   */
  opensOnScene(): boolean {
    const st = this.p.people.state, day = this.p.clock.timePoint().day;
    for (const b of this.beats) if (b.opensOnScene?.(st, day) === true) return true;
    return false;
  }

  /**
   * Whether a beat cues a scene as scene `id` ends (Beat.cuesOnEnd; the opening no longer uses it), on the step after:
   * the cutscenes draw the frames between black (R25).
   */
  cuesOnEnd(id: SceneId): boolean {
    for (const b of this.beats) if (b.cuesOnEnd?.(id) === true) return true;
    return false;
  }

  /** Whether a beat may open a talk as scene `id` ends (Beat.talksOnEnd: Rook's after Found), on the step after (R33). */
  talksOnEnd(id: SceneId): boolean {
    for (const b of this.beats) if (b.talksOnEnd?.(id) === true) return true;
    return false;
  }

  /** The story's props now, as the beats place them. */
  props(): readonly PropView[] {
    return this.out?.props ?? [];
  }

  anchors(_tp: TimePoint): readonly UseAnchor[] {
    return this.out ? storyAnchors(this.out.uses) : [];
  }

  use(t: Interaction): boolean {
    if (t.kind !== 'story') return false;
    this.queue({ kind: 'use', use: t.use });
    return true;
  }

  /** What a code on the live exit panel came to (the final run), for the next batch (P4-PF8). */
  panel(result: 'win' | 'wrong' | 'incomplete'): void {
    this.queue({ kind: 'panel', result });
  }

  /** A shot at the exit along `yaw` and `pitch` (the left button under pointer lock, or the touch Fire button), for the next batch. */
  fire(yaw: number, pitch: number): void {
    this.queue({ kind: 'fire', yaw, pitch });
  }

  /** The clock's own events, for the next batch. A dawn's work is onDawn's: a sleep, a wake or a jump brings no events. */
  onClock(e: ClockEvent): void {
    this.queue({ kind: 'clock', e });
  }

  /**
   * A dawn ends `cycle`: the beats run at once on it, so the dawn's save (which comes next) holds what they did (P4-PF4).
   * What the run raised before it and the beats have not heard yet (a talk that closed in the night's last second) goes
   * first in the same batch, so nothing of the old day is heard after the new one.
   */
  onDawn(cycle: number): void {
    this.run(0, [...this.take(), { kind: 'dawn', cycle }]);
  }

  step(f: StepFrame): void {
    if (f.jumped) this.director.jump(); // a wake, a Continue or a debug jump: no follower walks the jump
    this.run(f.dt, this.take());
    this.sceneLast = [];
    this.stage(this.p.cutscene.actors(), f.dt);
    this.askName(this.ctx!);
    const { board, missions, overheard: heard, pinNpc } = this.views(f.dt);
    // A pinned person's card (SP-6) leads to the person, while they are about in the Yard; the haul's (SP-7) to its
    // crates, then the store, and never to Lio, where neither step is done (NG-8).
    const pinAt = board.pinned === HAUL_CARD ? haulTarget(this.ctx!, this.pinSlot)
      : pinNpc === null ? null : personTarget(this.ctx!, pinNpc, this.pinSlot);
    this.p.ui.storyView = { hud: this.out!.hud, board, missions, overheard: heard, pinAt };
    // The burnt Husk is gone once its scene is over (the beat's removeHusk); one still about shows again.
    if (this.burning?.started && this.p.cutscene.playingId !== 'huskBurns') {
      this.p.night.hideHusk(null);
      this.p.night.burnHusk(null);
      this.burning = null;
    }
  }

  /**
   * The step's board, Missions tab and overheard lines (the fragments, then the false name's kept password, SL-9),
   * built again only when something they read changes (GM-11), so a step with nothing changed builds nothing. They
   * read the flags, the day and trust (Mend fences), which the people's cards read too, so their list is a new one
   * when any of those changed (peopleCardsMemo); the pin; the nights out in a row (Rest); the player's name (the
   * password is made of it); whether anyone would talk (quiet); and which endings the book holds, from the step's own
   * book (buildCtx).
   *
   * The memo walks the flags a few times a second, by the step's `dt`, and not every step (NF-8): so what is here is
   * at most CARDS_EVERY_S behind a flag written by itself. Everything else is read each step, and a change in any of
   * it (the day, the act, the hands, trust, the stores; the pin, the gun line or the exit night going live, a night
   * out, the name, the book) has the flags walked in that same step, so no gate is ever late.
   */
  private views(dt: number): StepViews {
    const people = this.p.people.state, day = this.p.clock.timePoint().day;
    const endings = endingsIn(this.ctx!.book), quiet = this.quiet(), { pin, outRow, name } = this.story, was = this.built;
    const same = was !== null && was.pin === pin && was.outRow === outRow && was.name === name && was.quiet === quiet && was.endings === endings;
    const cards = same ? this.peopleCards(people, day, dt) : this.peopleCards(people, day);
    if (same && was.cards === cards) return was;
    const { flags } = people.story;
    const board = this.boardView(null, null);
    const heard = [...overheard(flags), ...keptPassword(flags, name)];
    const pinNpc = personCard(board.pinned) === null ? null : cardPerson(pinnedCard(board));
    // The pin as boardView left it: one it took off (its card gone) is no change at the next step.
    return (this.built = {
      board, missions: missionsTab(board, flags), overheard: heard, pinNpc, cards, pin: this.story.pin, outRow, name, quiet, endings,
    });
  }

  /**
   * Whether nobody will talk now (NF-5): the stolen gun is out, and everyone keeps away from it and says nothing
   * (people gunToast, SL-12), or the exit night's stand is live. The people's cards send you to a talk or a small ask,
   * so the board holds none of them then, and a pin on one falls back as a gone card's does (boardView).
   */
  private quiet(): boolean {
    return this.p.people.gunOut() || this.story.final?.live === true;
  }

  /**
   * The player pins mission `id` or a person's card (the board's or the Missions tab's Pin), or takes the pin off with
   * null: the story block keeps it.
   */
  pin(id: PinId | null): void {
    this.story.pin = id;
  }

  /**
   * The mission board now (spec 9.8), from the graph, the endings book and the warnings up, with the Today card's line
   * and tonight's passed through, and with the people's view-only cards (story/peopleCards, SP-6) after the graph's
   * requests, none of them while nobody will talk (quiet). Read by hand (the duty board), it has every flag as it is
   * now: the memo is asked with no step's time. A pin on a mission that is no longer open, or on a person's
   * card that is gone, is taken off (Decision 14);
   * one the board's three request cards leave off keeps its pin (SP-1), since the Missions tab still lists it.
   */
  boardView(today: string | null, tonight: string | null): MissionBoardView {
    const people = this.p.people.state, pin = this.story.pin, day = this.p.clock.timePoint().day;
    const board = missionBoard({
      flags: people.story.flags, day, book: this.p.book(), warnings: warningCards({ outRow: this.story.outRow, people }),
      people: this.quiet() ? NO_CARDS : this.peopleCards(people, day), pin, today, tonight,
    });
    if (pin !== null && board.pinned !== pin) this.story.pin = null;
    return board;
  }

  /** The name entry or the box's keypad holds time still while it is open (a talk's pause), and scenes wait for it. */
  holding(): boolean {
    return this.p.names.isOpen || (this.p.keypad?.isOpen ?? false);
  }

  /** The beats' props, drawn; while a scene plays it draws them with its own laid over (setProps). */
  draw(): void {
    this.hideBurnt(false); // after the scene's advance, before the frame is rendered
    if (!this.p.cutscene.filming()) this.show(mergeProps(this.props(), this.sceneLast));
  }

  dispose(): void {
    this.p.props.dispose();
    this.beyond.group.removeFromParent();
    this.beyond.dispose();
  }

  /** Debug Alt+X: the first open mission is marked done now, and the toast says which. */
  nextMission(): string {
    const st = this.p.people.state, day = this.p.clock.timePoint().day;
    const id = openMissions(st.story.flags, day)[0];
    if (id === undefined || !completeMission(st, id, day, GRAPH.def(id).outcomes[0])) return 'No mission open today (debug)';
    this.setAct();
    return `Mission done: ${id} (debug)`;
  }

  private queue(i: StoryInput): void {
    this.queued.push(i);
  }

  /** What the run raised since the beats last ran, taken: their next batch. */
  private take(): StoryInput[] {
    const inputs = this.queued;
    this.queued = [];
    return inputs;
  }

  /**
   * The story's props drawn (render/storyProps), and the slope beyond the exit door shown once a frame names it (the
   * ending's `beyond` prop). The run is won out on that grass, so from then on it stays, to the run's last frame. The
   * twenty-first (the `husk21` prop, stage 4) is a Husk figure of the night's, stood where the prop says, or sunk with none.
   */
  private show(props: readonly PropView[]): void {
    this.p.props.apply(props);
    if (props.some((v) => v.id === 'beyond' && v.state === BEYOND_SHOWN)) this.beyond.group.visible = true;
    const at = props.find((v) => v.id === 'husk21');
    if (at) this.p.night.stand(TWENTY_FIRST, { x: at.x, z: at.z, yaw: at.yaw });
    else if (this.stood21) this.p.night.stand(TWENTY_FIRST, null);
    this.stood21 = at !== undefined;
  }

  /**
   * The name entry opens once it is asked for and no scene or talk is up (P4-X17): a beat's ask waits for them, and an
   * old save that passed the test unnamed is asked once, by day in the base with no panel or fade up. It answers with a
   * `named` input, which the name beat takes.
   */
  private askName(c: StoryCtx): void {
    const { names, cutscene, people } = this.p;
    if (names.isOpen || cutscene.filming() || people.talkingTo !== null) return;
    if (this.nameAsked === null && this.nameOwed && this.story.name === null && c.tp.phase === 'day' && c.player.inBase && !this.panelUp()) {
      this.nameAsked = suggestName(c.seed);
    }
    const suggestion = this.nameAsked;
    if (suggestion === null) return;
    this.nameAsked = null;
    this.nameOwed = false;
    names.open(suggestion, (name) => this.queue({ kind: 'named', name }));
  }

  /**
   * The box's keypad, as a beat asks for it (stage 7): it answers with a `keyed` input, the five letters keyed or null
   * when the player stepped away. With no keypad, or one already open, the answer is null, on the next step.
   */
  private openKeypad(): void {
    const keypad = this.p.keypad;
    if (!keypad || keypad.isOpen) {
      this.queue({ kind: 'keyed', code: null });
      return;
    }
    keypad.open((code) => this.queue({ kind: 'keyed', code }));
  }

  /** The burn's Husk is hidden once its scene reaches the flash, or once the scene is `over`: once. */
  private hideBurnt(over: boolean): void {
    const b = this.burning, cut = this.p.cutscene;
    if (!b?.started || b.hidden) return;
    if (!over && (cut.playingId !== 'huskBurns' || (cut.sceneTime() ?? 0) < b.at)) return;
    b.hidden = true;
    this.p.night.hideHusk(b.id);
  }

  /** A panel the player reads, or a fade, is up: the journal, a board, a page, the exit panel or the blackout. */
  private panelUp(): boolean {
    const ui = this.p.ui;
    return ui.journal.isOpen || ui.board.isOpen || ui.pageOverlay.isOpen || ui.exitPanel.isOpen || ui.blackout.active;
  }

  private holdsIvo(): boolean {
    const r = this.story.rescue;
    return r !== null && r.phase !== 'calling';
  }

  /** The act the talks read (C5): the day after the pass a runner, and the later acts as their missions open. */
  private setAct(): void {
    const st = this.p.people.state, day = this.p.clock.timePoint().day;
    st.story.act = actFor(st.story.flags, day, runnerStatusOn(this.p.runner, day) !== 'none');
  }

  /** The beats run on `inputs`, `dt` seconds into the step; the act follows, then their cues are carried out. */
  private run(dt: number, inputs: readonly StoryInput[]): void {
    const c = (this.ctx = buildCtx(this.p, this.story, dt));
    const out = (this.out = runBeats(this.beats, c, inputs));
    this.setAct();
    this.carryOut(out.cues);
    const seen = openingSeen(c.people);
    if (seen > this.openingSaved) {
      this.openingSaved = seen;
      this.p.rewriteStart();
    }
  }

  /**
   * The cues, in order (runCue). The name entry waits its moment (askName), and the box's keypad opens at once (openKeypad); a page handed over with the story's own toast
   * shows that toast alone, the count folded in (Game.takePage); a placing is a jump for the trail; and the Husk a burn's
   * cue names is the one its scene hides.
   */
  private carryOut(cues: readonly StoryCue[]): void {
    for (let i = 0; i < cues.length; i++) {
      const cue = cues[i];
      if (cue.kind === 'nameEntry') {
        if (!this.p.names.isOpen) this.nameAsked = cue.suggestion;
        continue;
      }
      if (cue.kind === 'keypad') {
        this.openKeypad();
        continue;
      }
      const next = cues[i + 1];
      if (cue.kind === 'page' && next?.kind === 'toast') {
        this.p.takePage(cue.page, next.text);
        i++;
        continue;
      }
      if (cue.kind === 'scene' && cue.id === 'huskBurns') {
        this.burning = cue.husk === undefined ? null : { id: cue.husk, started: false, at: burnHideAt(sceneFor('huskBurns')), hidden: false };
      }
      runCue(this.p, cue);
      if (cue.kind === 'place') this.director.jump();
    }
  }

  /** Who the story stands where now (Director), on the people's story layer. */
  private stage(actors: SceneFrame['actors'] | null, dt: number): void {
    const c = this.ctx;
    if (!c) return;
    this.p.people.stage('story', this.director.step(c, this.out?.stage ?? [], actors, (id) => this.p.people.inView(id), dt));
  }

  /**
   * A scene let its actors go (onDone, as the frame it ended on is drawn): they stand where it ended until the director
   * lets them go too (C28), from this very frame, so none is seen back at their routine first. A scene that moved the
   * player starts the trail again.
   */
  private sceneEnded(ended: SceneFrame['actors']): void {
    const before = this.ctx?.player;
    this.ctx = buildCtx(this.p, this.story, 0);
    const now = this.ctx.player;
    if (!before || Math.hypot(now.x - before.x, now.z - before.z) > 1e-3) this.director.jump();
    this.stage(ended, 0);
  }
}

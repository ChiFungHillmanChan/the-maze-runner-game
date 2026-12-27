import { tr } from '../core/i18n';
import type { RosterWho } from '../people/roster';
import type { DevSave, LogKind } from '../story/devlog';
import type { AudioEngine } from '../audio/audio';
import { CONFIG } from '../config';
import type { GameClock } from '../core/clock';
import { worldToCell, type Walls } from '../core/grid';
import type { RunState } from '../core/rules';
import { isYard } from '../core/sectors';
import { wallsAt } from '../core/timeline';
import type { World } from '../core/world';
import { coverOf, seenBy } from '../people/cover';
import type { HuskOwner } from '../people/husks';
import { zoneOf } from '../people/rota';
import type { RunnerSave } from '../people/runner';
import { CHART_BOARD } from '../people/runnerPlaces';
import type { SceneKit } from '../render/scene';
import type { StoryPropsView } from '../render/storyProps';
import type { NpcId } from '../people/cast';
import type { HuskStand, SceneSite, StoryCtx, StoryCue, StoryInput } from '../story/beat';
import type { EndingsBook } from '../story/book';
import type { NameSource } from '../story/huskNames';
import type { Heard } from '../story/heard';
import type { BookId } from '../story/ids';
import type { StorySave } from '../story/state';
import type { LiftEvent } from '../story/lift';
import { finalText } from '../story/typer';
import type { CutscenePlayer } from './cutscene';
import type { DevVoice } from './devVoice';
import type { Doors } from './doors';
import type { GameUi } from './gameUi';
import type { NightFlow } from './nightFlow';
import type { PeopleSystem } from './people';
import type { PlayerState } from './player';
import type { RunnerSystem } from './runner';

// What the story acts on in the running game (Phase 4): the run's parts as the story system sees them, the beats'
// context built from them each step, and the cues carried out on them. Game hands the parts over whole when it builds
// the story system, so later tasks reach the run through here and never through Game.

/** The box's keypad as the story opens it (game/keypadPrompt, through Game): it frees the mouse and lets go of every key first. */
export interface KeypadOpener {
  readonly isOpen: boolean;
  /** Shows the keypad empty; `onDone` gets the five letters keyed, or null when the player stepped away. */
  open(onDone: (code: string | null) => void): void;
}

/** The run's parts the story reads and acts on (Game's, given whole as the story system is built). */
export interface StoryParts {
  seed: number;
  world: World;
  clock: GameClock;
  run: RunState;
  player: PlayerState;
  people: PeopleSystem;
  runner: RunnerSave;
  runnerSys: RunnerSystem;
  night: NightFlow;
  doors: Doors;
  ui: GameUi;
  audio: AudioEngine;
  cutscene: CutscenePlayer;
  /** The dev's voice (beta stage 03): the story's lines as the dev go to its caption. None: said as a plain line. */
  voice?: Pick<DevVoice, 'sayCue'> & Partial<Pick<DevVoice, 'pending'>>;
  kit: SceneKit;
  /** The story's props in the world (render/storyProps), made once a run with its trap light; the story system frees it. */
  props: Pick<StoryPropsView, 'apply' | 'dispose'>;
  liftAction?(event: LiftEvent): void;
  touch(): boolean;
  /**
   * The New Game's start save again, with the story as it is now (P4-PF12), while it is still the run's latest save:
   * once the arrival is done, so a reload before the first dawn never plays the opening again.
   */
  rewriteStart(): void;
  /** A page handed over by the story: taken as one found in the maze is, with `toast` saying so in place of the count's own. */
  takePage(page: number, toast: string | null): void;
  /** The browser's endings book as it stands (GameHooks.book): the missions whose needs name an ending read it. */
  book(): EndingsBook;
  /**
   * The story reached ending `id` (its `ending` cue): the run plays its scene the first time, fades to its card and
   * runs its endingActions. `site` is where its scene is filmed, when the beat names one.
   */
  reachEnding(id: BookId, site?: SceneSite): void;
  /** The story caught the player (its `caught` cue): as a Husk's touch (Game's catch), a rollback to this morning. */
  caught?(): void;
  /** A breakable set alight by the story (BreakSystem.ignite(id, false)): a root wall. False when it cannot burn. */
  ignite?(id: string): boolean;
  /** The night's Husks cleared and these stood still at the exit (NightFlow.standAll); an empty list sinks every stood one. */
  husks?(stand: readonly HuskStand[]): void;
  /** One stood Husk sinks (NightFlow.stand(id, null)). */
  huskDown?(id: number): void;
  /** A short cut to black: a person shot at the exit is never shown falling (spec 10.6). `atOnce`: black from this frame (NG-3). */
  cut?(atOnce?: boolean): void;
  /** `who`'s Husk was shot at the exit: the session keeps it in the endings book (GameHooks), for the journal's People tab. */
  freed?(who: HuskOwner): void;
  /** Ending `id`'s scene ended, watched or skipped (NG-2): the session's book owes it no longer (GameHooks.onMovieSeen). */
  movieSeen?(id: BookId): void;
  /** The box's keypad (stage 7): the story system opens it on a `keypad` cue, and hears it close as a `keyed` input. */
  keypad?: KeypadOpener;
  /** The dev's memory (game/betaLog), read by the beats as StoryCtx.dev (beta stage 05). */
  dev?(): Readonly<DevSave>;
  /** What was heard in this game (story/heard). */
  heard?: Pick<Heard, 'has' | 'add'>;
  /** A duty's work is in hand (game/duties). */
  working?(): boolean;
  /** An entry for the dev's log (its `log` cue: betaLog.logEvent). */
  log?(kind: LogKind, subject?: string, place?: string, n?: number): void;
  /** A fall of more than 10 m (its `oob` cue): black at once, under the `OUT OF BOUNDS` flash. */
  oob?(): void;
  /** A Husk's name learned (beta stage 06's `learn` cue): HuskSystem.learn. */
  learn?(source: NameSource): void;
  /** Beta stage 07 (game/liftSystem): the terminal or the console, opened on the story's cue; `answer` hears its input. */
  lift?: { open(kind: 'terminal' | 'console', answer: (i: StoryInput) => void): void };
  /** Beta stage 07's `arrive` cue: someone back from `_cut/` takes a roster slot or waits (CastSystem.arrive). */
  arrive?(id: RosterWho): void;
}

/**
 * The beats' context now (StoryCtx), `dt` seconds into the step: the clock's time, the walls as they stand with Phase 3's
 * locks, the player's zone on today's rota (zoneOf, null on a day they do not run), the player in the base or not and
 * their lantern lit or not, the people as they are drawn and met (the staged among them), tonight's Husks, and who
 * sees whom from the whisperers' cover.
 */
export function buildCtx(p: StoryParts, story: StorySave, dt: number): StoryCtx {
  const tp = p.clock.timePoint();
  const people = p.people.state;
  const { x, z, yaw, pitch, crouched, noisy } = p.player;
  const cell = worldToCell(x, z);
  const player = {
    x, z, yaw, pitch, cell, crouched, sprinting: noisy, hidden: p.night.hiddenIn >= 0, inBase: cell >= 0 && isYard(cell), lantern: p.night.lanternOn,
    coarse: p.touch(),
  };
  const poses = p.people.poses;
  let cover: ReturnType<typeof coverOf> | null = null;
  // The walls are built when a beat first reads them this step, never before (perf, 2026-12-17): wallsAt copies the
  // whole edge array (about 48 kB) and most steps read none of it, so building it every frame was garbage for nothing.
  let walls: Walls | null = null;
  return {
    seed: p.seed, world: p.world, tp, dt, people, runner: p.runner, zone: zoneOf(p.runnerSys.rotaOn(tp.day), 'player'), story, run: p.run,
    get walls(): Walls {
      return (walls ??= wallsAt(p.world, tp, p.run));
    },
    player, poses, husks: p.night.views(),
    seenBy: (id) => {
      const w = poses.find((q) => q.id === id && q.onStage);
      return w !== undefined && seenBy(w, player, (cover ??= coverOf(people.beds)));
    },
    talking: p.people.talkingTo, mayTalk: p.people.figuresReady && !p.voice?.pending, working: p.working?.() === true,
    book: p.book(),
    ...(p.dev ? { dev: p.dev() } : {}),
    ...(p.heard ? { heard: p.heard } : {}),
  };
}

/**
 * Carries out one of the beats' cues: a scene waits its turn in the player's queue, a talk opens wherever its partner
 * stands (one that cannot is logged), a line goes up on the overlay's strip, a toast and a sound are themselves, and a
 * placing moves the player there. A page is taken (with its count's toast); the core door opens for good; Pell's board
 * opens on today's lines where it hangs; the Husks are burnt away, driven back, drawn and watched by the night; the run
 * ends, won, on its exit ending; an ending the story reaches fades to its card, its movie first at its site
 * (Game.reachEnding); and a Husk is sent home or sunk where it stands (NightFlow.send, sinkAway). A root
 * wall is set alight, the exit's Husks are stood and sunk, a shot person is cut away, the session hears whose Husk was
 * shot at the exit, and the last bullet falls (ending 6), through the parts the host has: one it lacks does nothing.
 * The box's keypad is the story system's own: it answers with a `keyed` input.
 */
export function runCue(p: StoryParts, cue: StoryCue): void {
  switch (cue.kind) {
    case 'scene':
      p.cutscene.play({ id: cue.id, site: cue.site });
      return;
    case 'talk':
      // Refused: someone hurt, off stage or out of the base, or a talk already open. The beats never ask again.
      if (!p.people.talkTo(cue.npc)) console.warn(`[shiftwall] the story's talk with "${cue.npc}" could not open`);
      return;
    case 'say':
      if (cue.who === 'dev') {
        if (p.voice) p.voice.sayCue(cue.id, cue.text, cue.fills);
        else p.cutscene.say(null, finalText(tr(cue.text), cue.fills));
      } else if (p.heard?.has(cue.text) !== true) { // once a game, like the dev's: Kit's calls from the foot came at every climb
        p.heard?.add(cue.text);
        p.cutscene.say(cue.who, cue.text);
      }
      return;
    case 'toast':
      p.ui.notify(cue.text);
      return;
    case 'sound':
      p.audio.story(cue.id, cue.at);
      return;
    case 'liftAction':
      p.liftAction?.(cue.event);
      return;
    case 'place':
      Object.assign(p.player, { x: cue.spot.x, z: cue.spot.z, yaw: cue.spot.yaw });
      if (cue.level) p.player.pitch = 0;
      return;
    case 'page':
      p.takePage(cue.page, null);
      return;
    case 'coreDoor':
      p.doors.openCoreDoor(); // run.coreDoorOpen, which Phase 3's mapStage follows; the Husks path through it at once
      return;
    case 'board':
      openBoard(p);
      return;
    case 'removeHusk':
      p.night.remove(cue.id);
      return;
    case 'repel':
      p.night.repel(cue.x, cue.z, cue.yaw, cue.reach, cue.seconds);
      return;
    case 'lure':
      p.night.lure(cue.x, cue.z, cue.radius, cue.nearest);
      return;
    case 'watch':
      p.night.watch(cue.at);
      return;
    case 'meet':
      p.night.meet(p.player, cue.id);
      return;
    case 'ignite':
      p.ignite?.(cue.id);
      return;
    case 'husks':
      p.husks?.(cue.stand);
      return;
    case 'huskDown':
      p.huskDown?.(cue.id);
      return;
    case 'cut':
      if (cue.atOnce) p.cut?.(true);
      else p.cut?.();
      return;
    case 'freed':
      p.freed?.(cue.who);
      return;
    case 'ending':
      p.reachEnding(cue.id, cue.site);
      return;
    case 'caught':
      p.caught?.();
      return;
    case 'home':
      p.night.send(cue.id, cue.at);
      return;
    case 'lead':
      p.night.lead(cue.id, cue.at);
      return;
    case 'sinkHusk':
      p.night.sinkAway(cue.id);
      return;
    case 'learn':
      p.learn?.(cue.source);
      return;
    case 'keypad':
    case 'terminal':
    case 'console':
      return; // StorySystem's
    case 'arrive':
      p.arrive?.(cue.id);
      return;
    case 'log':
      p.log?.(cue.log, cue.subject, cue.place, cue.n);
      return;
    case 'oob':
      p.oob?.();
      return;
  }
}

/**
 * Pell's board (beat 6): Phase 3's Chart House board, open on today's lines (GameUi.openBoard: boardLines on the runner
 * system's board now), as reading it by hand opens it, with the journal put away first. Only within MAP.boardReach of
 * where it hangs (P4-PF11): her beat walks the player there first.
 */
function openBoard(p: StoryParts): void {
  if (Math.hypot(p.player.x - CHART_BOARD.x, p.player.z - CHART_BOARD.z) > CONFIG.MAP.boardReach) return;
  const tp = p.clock.timePoint();
  p.ui.journal.close();
  p.ui.openBoard(p.runnerSys.knowledge(tp).board, tp);
}

import type { RosterWho } from '../people/roster';
import type { ClockEvent, TimePoint } from '../core/clock';
import type { Walls } from '../core/grid';
import type { HuskMode } from '../core/husk';
import type { RunState } from '../core/rules';
import type { World } from '../core/world';
import type { NpcId } from '../people/cast';
import type { HuskOwner } from '../people/husks';
import type { Spot } from '../people/places';
import type { NpcPose } from '../people/routine';
import type { RunnerSave } from '../people/runner';
import type { TestEvent } from '../people/runnerTest';
import type { PeopleState } from '../people/state';
import type { EndingsBook } from './book';
import type { ShotTarget } from './gun';
import type { AnchorName, BookId, MissionId, SceneId, SceneMotion, StoryPropId, StorySignal, StorySound } from './ids';
import type { StorySave } from './state';
import type { DevSave, LogKind } from './devlog';
import type { Pad } from './tops';
import type { HeardView } from './heard';
import type { NameSource } from './huskNames';
import type { LiftEvent } from './lift';
import type { Chalk } from './lostName';

// The beat's shapes (Phase 4): what a beat is given, what it can be told, and what it can ask for. Types only. A beat
// is a pure step over its context; the game turns its cues into scenes, sounds and talks.

/** The story's point on the ground (`Spot`, people/places, adds the way someone faces). */
export type Pt = { x: number; z: number };

/** The player as a beat sees them. Phase 3's SlamWatch judges slams, so there are no slam fields. */
export interface StoryPlayer {
  x: number;
  z: number;
  yaw: number;
  cell: number;
  crouched: boolean;
  sprinting: boolean;
  hidden: boolean;
  inBase: boolean;
  /** The lantern is lit (NightFlow.lanternOn); missing is off. */
  lantern?: boolean;
  /** The look's pitch, radians up from level (Kit's route picks a mark by it: story/climbRoute); missing is level. */
  pitch?: number;
  /** The look is a thumb's, on a touch screen: coarse, so Kit's route widens its aim for the next mark. Missing is a mouse's. */
  coarse?: boolean;
}

export interface HuskView {
  id: number;
  x: number;
  z: number;
  mode: HuskMode;
}

export interface StoryCtx {
  seed: number;
  world: World;
  tp: TimePoint;
  dt: number;
  people: PeopleState;
  /** Phase 3's block, which a beat may pass to `grantForecast`. */
  runner: RunnerSave;
  /** The player's zone in today's rota (`zoneOf(rota, 'player')`): null on a day they do not run. */
  zone: number | null;
  story: StorySave;
  run: Readonly<RunState>;
  /** `wallsAt`'s, Phase 3's locks included. */
  walls: Walls;
  player: StoryPlayer;
  poses: readonly NpcPose[];
  husks: readonly HuskView[];
  seenBy(id: NpcId): boolean;
  talking: NpcId | null;
  /** The figures are drawn and the dev has nothing to say: a beat may open a talk of its own. Missing in rigs: it may. */
  mayTalk?: boolean;
  /** A duty's work is in hand (game/duties): no beat offers another load to carry. */
  working?: boolean;
  /** The dev's memory (game/betaLog), read only: the climb ladder and the sunset read it (beta stage 05). Missing in old rigs. */
  dev?: Readonly<DevSave>;
  /** What was heard in this game (story/heard). Missing in old rigs: nothing was. */
  heard?: HeardView;
  /** The browser's endings book as it stands: what a beat that waits on an ending reads. */
  book: EndingsBook;
}

export type StoryUseKind =
  | 'cache' | 'trapSet' | 'trapLight' | 'coreTake' | 'socket' | 'swing' | 'tubeTake' | 'tubeGive'
  // Stage 4: looking at the twenty-first at the dusk count.
  | 'twentyfirst'
  // Stage 5: a memory picked up and given back, and Hollis's bundle from the old camp.
  | 'memoryTake' | 'memoryGive' | 'campTake' | 'campGive'
  // Stage 6: a root wall set alight, the box opened, and the stand's three choices at the exit.
  | 'burnRoot' | 'openBox' | 'lowerGun' | 'walkOut' | 'stayBehind'
  // Stage 9: the truck's wheel and battery picked up in the maze, and fitted at the truck.
  | 'partTake' | 'partFit'
  // Stage 7: a password keyed into the box, the stolen gun put down or your own Husk left standing, and the false name's
  // jacket read and Mara called by it.
  | 'keyBox' | 'putDown' | 'leaveAlone' | 'readJacket' | 'callLena'
  // Stage 10: the way down and up, the heart shot or given back, Hollis asked along, Kit's climb, and the sap tasted and drunk.
  | 'goDown' | 'climbUp' | 'shootHeart' | 'touchHeart' | 'askHollis' | 'climbWall' | 'tasteSap' | 'drinkSap'
  // Ending 14's climb (spec 10.3), on the wall: a reach for the next mark, the way down, and a Use with neither
  // offered (wallStray: never offered itself; Game sends it, and it is a fumble when the look is on a wrong mark).
  | 'wallReach' | 'wallStray' | 'wallDown'
  // S20: the set pieces' button, the floating wall's note, the dev's desk (story/beats/setPieces).
  | 'pieceButton' | 'pieceNote' | 'pieceDesk'
  // Beta stage 05: on a wall top, sit and stand; a log taken and put down on a stack; Mara asked for gloves.
  | 'topSit' | 'topStand' | 'stackTake' | 'stackPlace' | 'askGloves'
  // Beta stage 06: a place a Husk's name is learned, looked at closer (story/huskNames).
  | 'nameRead'
  // Beta stage 08: the door tool taken in vault 2 and used on a wall, and the `// TODO` cell's Write door walked out of.
  | 'toolTake' | 'doorMake' | 'writeOut'
  // Beta stage 12: Release's walk out of the `// TODO` cell on night 7, "Let me go."'s on night 6, and the editor's desk.
  | 'shipOut' | 'letGoOut' | 'editorSit'
  // Beta stage 09: Sit beside a protagonist in the grey zone (game/grey answers it, before the story's own).
  | 'greySit'
  | 'greyPlay'
  // Beta stage 07: the axes, the fire case's glass, the chain, the lift's ↓ and ↑, a tree felled, the shaft climbed, a bed
  // in `_cut/` slept in and Ewan's bedpost read, the terminal and the console.
  | 'axeTake' | 'glassBreak' | 'fireAxeTake' | 'chainCut' | 'liftDown' | 'liftUp' | 'treeFell' | 'shaftClimb' | 'bedSleep'
  | 'bedPost' | 'terminal' | 'console'
  // Beta stage 13: a keepsake on your room's shelf looked at closer, and a thing put down in your room or picked up again
  // (game/roomSystem answers them, before the story).
  | 'keepsake' | 'roomPlace' | 'roomTake'
  // Beta 15d: the bedroll by day and getting up (game/daySleep), the north gate's wheel, a landmark memento taken and put back.
  | 'daySleep' | 'getUp' | 'gateWheel' | 'mementoTake' | 'mementoPut'
  // Beta 15e: the axe swung at a Husk (game/axeSwing answers it), and a wall-top name note read.
  | 'axeSwing' | 'wallNote';

export type StoryInput =
  | { kind: 'sceneDone'; id: SceneId; skipped: boolean }
  | { kind: 'use'; use: StoryUseKind }
  | { kind: 'clock'; e: ClockEvent }
  | { kind: 'dawn'; cycle: number }
  | { kind: 'signal'; signal: StorySignal; npc: NpcId }
  // `scene`: one was filming or waiting as it closed (a reply's own plays next). `story`: the story itself opened it (a `talk` cue).
  | { kind: 'talkClosed'; npc: NpcId; scene: boolean; story: boolean }
  | { kind: 'panel'; result: 'win' | 'wrong' | 'incomplete' }
  | { kind: 'slam'; inBase: boolean } // Phase 3's onSlam
  | { kind: 'test'; e: TestEvent } // Phase 3's onTestResult
  /** A shot at the exit (stage 6): the left button under pointer lock, or the touch Fire button, along the look. */
  | { kind: 'fire'; yaw: number; pitch: number }
  /** The box's keypad closed (stage 7): the five letters keyed, or null when the player stepped away. */
  | { kind: 'keyed'; code: string | null }
  /** The script terminal wrote a character (beta stage 07): the name and the line, as story/terminal took them. */
  | { kind: 'typed'; name: string; line: string }
  /** The console's Take over pressed (beta stage 07). */
  | { kind: 'takeOver' }
  /**
   * The jump (Space; game/jump), as Game flies it: `jump` the step it leaves the ground or a top, `flying` each step it
   * is in the air after, and `landed` the step it comes down at (x, z), with `y0` the feet's height it left (beats/climb
   * lands it on a top, or lets it fall).
   */
  | { kind: 'jump' }
  | { kind: 'flying' }
  | { kind: 'landed'; x: number; z: number; y0: number };

/** Something the player can do here: where, from how far, what it says and which wins when two are in reach. */
export interface StoryUse {
  use: StoryUseKind;
  x: number;
  z: number;
  reach: number;
  priority: number;
  prompt: string;
  verb: string;
}

/**
 * The places a scene is filmed at, as a beat names them, and who stands in its crowd. `gone` are those of its cast who
 * are in no frame of it: whoever the stolen gun's line shot (beats/gunLine). Beta stage 11: a spot may stand raised `y` m
 * (Sunset's top), and `take` picks an ending scene's other take (White after "Let me go": `end.white.go`, story/movies).
 */
export type SceneSite = Partial<Record<AnchorName, Spot & { y?: number }>> & { crowd?: readonly NpcId[]; gone?: readonly NpcId[]; take?: 'go' };

export interface Ending {
  out: readonly NpcId[];
  stayed: readonly NpcId[];
  lost: readonly NpcId[];
}

/** A Husk stood still at the exit (NightFlow.standAll). */
export interface HuskStand {
  id: number;
  x: number;
  z: number;
  yaw: number;
}

export type StoryCue =
  /** A scene; a `huskBurns` one names the Husk it burns (`husk`, the fire beat's pick), which the game hides while it plays (P4-X36). */
  | { kind: 'scene'; id: SceneId; site?: SceneSite; husk?: number }
  | { kind: 'talk'; npc: NpcId }
  | { kind: 'say'; who: NpcId | null; text: string }
  /** A line the dev says (beta stage 03): typed in the dev's caption (game/devVoice); `text` keeps its markup, `fills` fill it. */
  | { kind: 'say'; who: 'dev'; text: string; id: string; fills?: Readonly<Record<string, string | number>> }
  | { kind: 'toast'; text: string }
  | { kind: 'sound'; id: StorySound; at?: Pt }
  | { kind: 'liftAction'; event: LiftEvent }
  /** The player put on `spot`, facing its way. With `level` the look is put on the horizon too (a fall from the wall: NG-3). */
  | { kind: 'place'; spot: Spot; level?: true }
  | { kind: 'page'; page: number }
  | { kind: 'coreDoor' }
  | { kind: 'removeHusk'; id: number }
  | { kind: 'repel'; x: number; z: number; yaw: number; reach: number; seconds: number }
  | { kind: 'lure'; x: number; z: number; radius: number; nearest: boolean }
  | { kind: 'watch'; at: Pt | null }
  /** A Husk comes to meet the player out in the maze (NightFlow.meet): Husk `id`, while it is out tonight. */
  | { kind: 'meet'; id?: number }
  /** A breakable set alight (stage 8's BreakSystem.ignite(id, false)): a root wall, by the story's own use. */
  | { kind: 'ignite'; id: string }
  /** The night's Husks cleared and these stood still (NightFlow.standAll); an empty list sinks every stood one. */
  | { kind: 'husks'; stand: readonly HuskStand[] }
  /** One stood Husk sinks (NightFlow.stand(id, null)). */
  | { kind: 'huskDown'; id: number }
  /**
   * A short cut to black: a person shot at the exit is never shown falling (spec 10.6). With `atOnce` it is black from
   * this very frame, not after its short fade: for a `place` in the same batch that must never be seen (NG-3).
   */
  | { kind: 'cut'; atOnce?: true }
  /** `who`'s Husk was shot at the exit: the endings book keeps it, so the journal can show what it held (spec 6.2). */
  | { kind: 'freed'; who: HuskOwner }
  /**
   * An ending the story reaches (beta spec §12): the game plays its scene the first time, fades to its card and runs
   * endingActions. `site` is where its scene is filmed (story/movies), when the beat names one.
   */
  | { kind: 'ending'; id: BookId; site?: SceneSite }
  /** A catch the story makes (a sleeper woken, the box's trap): as a Husk's touch, a rollback to this morning. */
  | { kind: 'caught' }
  /** Husk `id` walks to `at` (NightFlow.send): home, before dawn (stage 10). */
  | { kind: 'home'; id: number; at: Pt }
  /** Husk `id`, following the player, walks to `at` for this step in place of them (NightFlow.lead). */
  | { kind: 'lead'; id: number; at: Pt }
  /** Husk `id` sinks where it stands, seen (NightFlow.sinkAway). */
  | { kind: 'sinkHusk'; id: number }
  /** Open the box's keypad (stage 7): the story system's own, as the name entry is. It answers with a `keyed` input. */
  | { kind: 'keypad' }
  /** An entry in the dev's log (game/betaLog logEvent): the climb's (beta stage 05). */
  | { kind: 'log'; log: LogKind; subject?: string; place?: string; n?: number }
  /** A fall of more than 10 m (spec §9.1): the screen flashes `OUT OF BOUNDS` over a cut (with a `place` in the room). */
  | { kind: 'oob' }
  /** A Husk's name learned at `source` (beta stage 06): the run's flag, the names book and its toast (HuskSystem.learn). */
  | { kind: 'learn'; source: NameSource }
  /** Beta stage 07: the script terminal and the console open (the story system's own, as the keypad is). */
  | { kind: 'terminal' }
  | { kind: 'console' }
  /** Beta stage 07: someone back from `_cut/` takes a roster slot, or waits for one (CastSystem.arrive). */
  | { kind: 'arrive'; id: RosterWho }
  | { kind: 'board' }; // open Phase 3's Chart House board

/** Where a beat puts someone while it runs. */
export type StageRole =
  | { kind: 'hold'; spot: Spot; motion?: SceneMotion }
  | { kind: 'follow'; spacing: number }
  | { kind: 'guide'; route: readonly Pt[] }
  | { kind: 'column'; index: number }
  | { kind: 'hidden' };

export interface StageCall {
  id: NpcId;
  role: StageRole;
}

/** The rules of the world a beat can bend. The slowest `pace` wins; `sprint`, `sleep` and `lantern` need every beat's yes; the rest, any one's. */
export interface StoryRules {
  pace: number;
  sprint: boolean;
  holdNight: boolean;
  gatesHeld: boolean;
  noisy: boolean;
  sleep: boolean;
  exitLive: boolean;
  /** The gun is up at the exit: only the look turns, and the player does not move (any one's). */
  armed: boolean;
  /** The lantern may be lit (every beat's yes): no once its oil is gone below (stage 10). */
  lantern: boolean;
  /**
   * The player is on Kit's route up the wall (ending 14's climb, beats/climb): held at (x, z) with the eye `y` m above
   * where it is on the ground, and only the look turns. Left out when nobody is on the wall.
   */
  perch?: { readonly x: number; readonly z: number; readonly y: number };
  /**
   * The player is on a wall top (beta stage 05, story/tops): the feet `y` m up, sitting or not. Game walks them on the
   * tops of that height (raised: the finished walls stand 2 m higher; pads: the stacks' tops) and lifts the eye, the
   * body and the chase. Left out on the ground and on a face.
   */
  top?: { readonly y: number; readonly sit: boolean; readonly raised: boolean; readonly pads: readonly Pad[] };
}

export const FREE_RULES: Readonly<StoryRules> = Object.freeze({
  pace: 1, sprint: true, holdNight: false, gatesHeld: false, noisy: false, sleep: true, exitLive: false, armed: false, lantern: true,
});

/**
 * A place the story has shown or named to the player, for the guide's card and trail (game/guide): where it is and
 * what it is called (`Ivo's cache`). With no objective it is the place of `mission`, which the guide shows it with.
 */
export interface StoryTarget {
  x: number;
  z: number;
  label: string;
  mission?: MissionId;
  /** What the guide's card says to do there, in place of the mission's objective (Earn your place: who, and what). */
  step?: string;
}

/** One thing to do at a place, as the card says it. */
export interface PlaceStep {
  readonly text: string;
  readonly target: { readonly x: number; readonly z: number; readonly label: string; readonly reach?: number };
}

/** The first name as the card and the chalk read it (story/beats/lostName). */
export type LostHud =
  | {
    readonly stage: 'seek'; readonly title: string; readonly text: string;
    /** What to do for it, the gate the chalk starts from, and whether the player stands by the chalk now. */
    readonly follow: string; readonly gate: PlaceStep['target']; readonly onChalk: boolean; readonly chalk: Chalk | null;
  }
  /** `chalk`: still on the floor for the rest of the day it led to the name. */
  | { readonly stage: 'call'; readonly title: string; readonly text: string; readonly gate: PlaceStep['target']; readonly chalk: Chalk | null }
  /** `opens`: the gates' word once they are shut to everybody else; `door`: what still keeps the lift's door shut, in the order it is done. */
  | { readonly stage: 'home'; readonly title: string; readonly text: string; readonly opens: string; readonly door: readonly PlaceStep[] };

/** What the HUD's story lines say. The test's timer is Phase 3's run line. */
export interface StoryHud {
  /** The wheel and mementos own their counts. Other tests are watched by the cast. */
  mementoTarget?: Pt & { returning: boolean };
  testCount?: { id: 'todo.2.a' | 'todo.4.a'; current: number; total: number };
  /** The first name (story/lostName), while there is something to do for it: the card's part (game/lostCard) and the chalk (game/chalkTrail). */
  lost?: LostHud;
  objective: string | null;
  meter: { label: string; value: number } | null;
  items: string | null;
  /** Where the objective, or with none the open mission it names, is done, when the player knows the place. */
  target?: StoryTarget | null;
  /** The gun at the exit: the bullets left and what is still there to hit; null or absent when it is not up. */
  gun?: { bullets: number; targets: readonly ShotTarget[] } | null;
}

export interface PropView {
  id: StoryPropId;
  /** Tells apart two props of one id shown at once (the final run's four beams); without it the id is the prop. */
  key?: string;
  state: string;
  x: number;
  z: number;
  yaw: number;
  /** Its height off the ground, when not on it (the sunset bench on a wall top). */
  y?: number;
}

export interface Beat {
  id: string;
  uses?(c: StoryCtx): readonly StoryUse[];
  step(c: StoryCtx, inputs: readonly StoryInput[], out: StoryCue[]): void;
  stage?(c: StoryCtx): readonly StageCall[];
  rules?(c: StoryCtx): Partial<StoryRules>;
  hud?(c: StoryCtx): Partial<StoryHud>;
  props?(c: StoryCtx): readonly PropView[];
  /**
   * Whether the run opens on a scene this beat is about to cue (the opening's Found, on a New Game's first day), read
   * from the saved state alone, so it holds before the beats' first step too. Until a scene starts, the run's frames
   * are drawn black, as the scene's own opening fade draws it (game/cutscene, R15).
   */
  opensOnScene?(people: PeopleState, day: number): boolean;
  /**
   * Whether this beat cues a scene as scene `id` ends (none yet: main's cage opening cued its arrival as its trailer ended), on the step after it.
   * The frames between the two are drawn black, as a scene's own fade draws it, never the play view (game/cutscene, R25).
   */
  cuesOnEnd?(id: SceneId): boolean;
  /**
   * Whether this beat may open a talk as scene `id` ends (Rook's after Found and after the council, Ivo's after
   * rescueFound), on the step after it. Third person's way out of that scene is judged by the talk it hands to, whose
   * framing ends the hand-back on the step after, not by the chase (game/Game, R33).
   */
  talksOnEnd?(id: SceneId): boolean;
}

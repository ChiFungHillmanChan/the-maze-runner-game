import type { ClockEvent, TimePoint } from '../core/clock';
import type { Walls } from '../core/grid';
import type { HuskMode } from '../core/husk';
import type { RunState } from '../core/rules';
import type { World } from '../core/world';
import type { NpcId } from '../people/cast';
import type { Spot } from '../people/places';
import type { NpcPose } from '../people/routine';
import type { RunnerSave } from '../people/runner';
import type { TestEvent } from '../people/runnerTest';
import type { PeopleState } from '../people/state';
import type { AnchorName, MissionId, SceneId, SceneMotion, StoryPropId, StorySignal, StorySound } from './ids';
import type { StorySave } from './state';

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
}

export type StoryUseKind = 'cache' | 'trapSet' | 'trapLight' | 'coreTake' | 'socket' | 'swing';

export type StoryInput =
  | { kind: 'sceneDone'; id: SceneId; skipped: boolean }
  | { kind: 'use'; use: StoryUseKind }
  | { kind: 'clock'; e: ClockEvent }
  | { kind: 'dawn'; cycle: number }
  | { kind: 'signal'; signal: StorySignal; npc: NpcId }
  | { kind: 'talkClosed'; npc: NpcId }
  | { kind: 'named'; name: string }
  | { kind: 'panel'; result: 'win' | 'wrong' | 'incomplete' }
  | { kind: 'slam'; inBase: boolean } // Phase 3's onSlam
  | { kind: 'test'; e: TestEvent }; // Phase 3's onTestResult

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

/** The places a scene is filmed at, as a beat names them, and who stands in its crowd. */
export type SceneSite = Partial<Record<AnchorName, Spot>> & { crowd?: readonly NpcId[] };

export interface Ending {
  out: readonly NpcId[];
  stayed: readonly NpcId[];
  lost: readonly NpcId[];
}

export type StoryCue =
  /** A scene; a `huskBurns` one names the Husk it burns (`husk`, the fire beat's pick), which the game hides while it plays (P4-X36). */
  | { kind: 'scene'; id: SceneId; site?: SceneSite; husk?: number }
  | { kind: 'talk'; npc: NpcId }
  | { kind: 'say'; who: NpcId | null; text: string }
  | { kind: 'toast'; text: string }
  | { kind: 'sound'; id: StorySound; at?: Pt }
  | { kind: 'place'; spot: Spot }
  | { kind: 'page'; page: number }
  | { kind: 'coreDoor' }
  | { kind: 'removeHusk'; id: number }
  | { kind: 'repel'; x: number; z: number; yaw: number; reach: number; seconds: number }
  | { kind: 'lure'; x: number; z: number; radius: number; nearest: boolean }
  | { kind: 'watch'; at: Pt | null }
  | { kind: 'nameEntry'; suggestion: string }
  | { kind: 'finalSave'; spot: Spot }
  | { kind: 'end'; ending: Ending }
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

/** The rules of the world a beat can bend. The slowest `pace` wins; `sprint` and `sleep` need every beat's yes; the rest, any one's. */
export interface StoryRules {
  pace: number;
  sprint: boolean;
  holdNight: boolean;
  gatesHeld: boolean;
  noisy: boolean;
  sleep: boolean;
  exitLive: boolean;
}

export const FREE_RULES: Readonly<StoryRules> = Object.freeze({
  pace: 1, sprint: true, holdNight: false, gatesHeld: false, noisy: false, sleep: true, exitLive: false,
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

/** What the HUD's story lines say. The test's timer is Phase 3's run line. */
export interface StoryHud {
  objective: string | null;
  meter: { label: string; value: number } | null;
  items: string | null;
  /** Where the objective, or with none the open mission it names, is done, when the player knows the place. */
  target?: StoryTarget | null;
}

export interface PropView {
  id: StoryPropId;
  /** Tells apart two props of one id shown at once (the final run's four beams); without it the id is the prop. */
  key?: string;
  state: string;
  x: number;
  z: number;
  yaw: number;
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
   * Whether the run opens on a scene this beat is about to cue (the opening's trailer, on a New Game's first day), read
   * from the saved state alone, so it holds before the beats' first step too. Until a scene starts, the run's frames
   * are drawn black, as the scene's own opening fade draws it (game/cutscene, R15).
   */
  opensOnScene?(people: PeopleState, day: number): boolean;
  /**
   * Whether this beat cues a scene as scene `id` ends (the opening's arrival as the trailer ends), on the step after it.
   * The frames between the two are drawn black, as a scene's own fade draws it, never the play view (game/cutscene, R25).
   */
  cuesOnEnd?(id: SceneId): boolean;
  /**
   * Whether this beat may open a talk as scene `id` ends (Rook's after the arrival and after the council, Ivo's after
   * rescueFound), on the step after it. Third person's way out of that scene is judged by the talk it hands to, whose
   * framing ends the hand-back on the step after, not by the chase (game/Game, R33).
   */
  talksOnEnd?(id: SceneId): boolean;
}

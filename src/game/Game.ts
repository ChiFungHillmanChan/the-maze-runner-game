import { Color, Vector3, type Object3D, type WebGLRenderer } from 'three';
import type { AudioEngine } from '../audio/audio';
import type { MusicDirector, MusicFrame } from '../audio/musicDirector';
import { Soundscape, type SoundFrame } from '../audio/soundscape';
import { CONFIG } from '../config';
import { HOUSE_ROOMS, ROOM_WAKE, roomAt, shelterRoof } from '../core/baseLayout';
import { GameClock, clockJumped, type ClockEvent, type TimePoint } from '../core/clock';
import { YARD_CENTRE, worldToCell } from '../core/grid';
import { tr } from '../core/i18n';
import { MapMemory } from '../core/mapMemory';
import { exitUnlocked, newRun, type RunState } from '../core/rules';
import type { Stroke } from '../core/mapMarks';
import { clearSlot, loadSlotMarks, saveSlot, saveSlotMarks, type KV, type PlayerBody, type SaveData, type Settings } from '../core/save';
import { isYard, sectorOfCell } from '../core/sectors';
import { activeShift, shiftingIds, stateIndexAt, wallsAt } from '../core/timeline';
import { FigureLight } from '../render/figure/probe';
import { cachePlacement, MazeVisibility } from '../render/maze/visibility';
import { pieceDistanceSq } from '../render/maze/pure/contacts';
import { MotionCamera } from './motionCamera';
import type { WallBox } from '../core/wallBoxes';
import { createWorld, type World } from '../core/world';
import type { NpcId } from '../people/cast';
import { killNpc } from '../people/lives';
import { placeSpot, type Spot } from '../people/places';
import { huskIdsOut, type HuskOwner, rescuedFlag } from '../people/husks';
import { becomeRunner, copyRunner, grantForecast, hasMap, runnerStatusOn, type RunnerSave } from '../people/runner';
import { hasFlag, livePeople, setFlag, snapshotPeople, type PeopleState } from '../people/state';
import { CHALK_SEEN } from '../story/askLines';
import { REACH } from '../people/work';
import { cycleSeconds } from '../people/routine';
import type { Comer } from '../render/base/doors';
import type { HouseView } from '../render/base/houseView';
import { knownByName } from '../ui/nameTags';
import { buildLandmarks } from '../render/landmarks';
import { WallDust, applyPoses, applyVaultGlyphs, buildMazeMeshes, openExitWall, type MazeMeshes } from '../render/maze';
import { buildBase, type BaseProps } from '../render/base';
import { centreGrassOn } from '../render/base/grass';
import { FOLIAGE_SEE } from '../render/base/trees';
import type { CharacterKit } from '../render/characters';
import { FootDust, StopWatch } from '../render/footDust';
import { FootRing } from '../render/footfall';
import type { GraphicsController } from '../render/gfx/controller';
import { legacyTier } from '../render/gfx/settings';
import { GuideTrail } from '../render/guideTrail';
import { HeldThings } from '../render/held';
import { GREY_SKY, GREY_VIEW } from '../render/grey/greySky';
import { GreyView } from '../render/grey/greyView';
import { roomLook } from '../render/roomView';
import { HuskGlowLayer } from '../render/husk/glowLayer';
import { PlayerFigure, type PlayerWork } from '../render/playerFigure';
import { buildBurrows, buildExit, buildHideSpots, buildHideVeil, buildPage, type ExitProp } from '../render/props';
import type { Props } from '../render/propsFile';
import { onProps, type PropsAtlas } from '../render/propsLoad';
import type { Tier } from '../render/quality';
import { VIEW_FOV, createScene, disposeObjects, shakeAmplitude, skyView, type SceneKit } from '../render/scene';
import { applySky, firstBuildSky, sceneSky, skyAt } from '../render/sky';
import { StoryPropsView } from '../render/storyProps';
import { LiftHand } from '../render/liftHand';
import { LiftActions } from './liftActions';
import { makeTextures } from '../render/textures';
import { Heard } from '../story/heard';
import type { PropView, SceneSite, StoryRules } from '../story/beat';
import { reachedCount, type EndingsBook, type ReachedEnding } from '../story/book';
import { burrowBoxes, isBelow } from '../story/burrow';
import { endingTitle } from '../story/endings';
import { fromOpening, isGray } from '../story/grey';
import { aimAt, aimRay, GUN_RECOIL } from '../story/gun';
import { remembers, type BookId, type PinId, type SceneId } from '../story/ids';
import { catchSite, movieSite } from '../story/movies';
import { exitSites } from '../story/exitStand';
import type { EndSiteCtx } from '../story/endingAnchors';
import { flatDay } from '../story/noWalls';
import { FlatWalls } from '../render/flatWalls';
import { EndingFxView } from '../ui/endingFx';
import { EndingFxSystem } from './endingFx';
import { rootBreakables } from '../story/rootWalls';
import type { SceneFrame } from '../story/scene';
import { copyStory, migrateStory, type StorySave } from '../story/state';
import { BoxKeypad } from '../ui/boxKeypad';
import { openGreyGame } from '../ui/greyArcade';
import { CutPlate } from '../ui/cutPlate';
import { DevConsole } from '../ui/devConsole';
import { ScriptTerminal } from '../ui/scriptTerminal';
import { makeBeats } from '../story/beats/index';
import { sleepersInSight } from '../story/sleeperShots';
import { AxeSwingSystem } from './axeSwing';
import { RemySystem } from './remy';
import { LiftSystem } from './liftSystem';
import { boardLines } from '../ui/chartBoard';
import { debugRequested } from '../ui/controls';
import { DevCaption } from '../ui/devCaption';
import { reloadCard } from '../ui/endingView';
import { gunView } from '../ui/gunHud';
import { CutsceneOverlay, letterboxPx, type OverlayFrame } from '../ui/cutscene';
import { DebugOverlay } from '../ui/debug';
import { FrameStats, ProfilePanel, profileRequested } from '../ui/performance';
import { hudDay } from '../ui/hud';
import { boardHeading } from '../ui/missionBoard';
import { PatchSlip } from '../ui/patchSlip';
import { liveBoxSource, type BoxSource } from './collision';
import { BaseLife } from './baseLife';
import { BURROW_HEADROOM, lanternShown, liftDeckY, lightPoint, stepBoxes } from './below';
import { castLantern, holdBack } from './lanternClear';
import { Beacons } from '../render/beacons';
import { withStacks } from './stackBoxes';
import { BreakSystem } from './breaks';
import { CastSystem } from './cast';
import { GuideCoach } from './guideCoach';
import { fieldReport } from './fieldGuide';
import { pinnedClue } from '../ui/routeTracker';
import { ToolSystem } from './deleteTool';
import type { Broken } from './buildGuard';
import { LoadWindow } from './loadWindow';
import { LastNights } from './lastNights';
import { EditorPanel } from '../ui/editorNight';
import { EndingScreens } from '../ui/endingScreens';
import { NightTalkPanel } from '../ui/nightTalk';
import { ARM, ChaseRig, bendYaw, copyCam, lookNear, lookNearChase, pivotHeight, wideFov, type ChaseCam } from './chase';
import { defaultNameOf } from '../story/patches';
import { benchHandler, sunsetThirdToday } from '../story/sunset';
import { CLIMB_UI } from '../story/script/s18';
import { ClimbLooks } from './climbLooks';
import { MazeWalk } from './mazeWalk';
import { ChalkTrail } from './chalkTrail';
import { MISSED_REACH, TopWalk, UP_SAFE, eyeOver, holdOnWall, liftOf, wallTarget, withoutClimb } from './climb';
import { CutscenePlayer, type SceneGate } from './cutscene';
import { DevVoice, type SpeechPort } from './devVoice';
import { LiveNarrator } from './liveNarrator';
import { REPLIES } from '../story/script/s19live';
import { newPieceRun, type PieceRun } from '../story/beats/setPieces';
import { fixedEdits } from '../story/setPieces';

/** S20: no set-piece edits (day 1). */
const NO_PIECE_EDITS = Object.freeze({ open: [] as readonly number[], closed: [] as readonly number[] });
import { CHASE_NIGHT, dayTodos, extraTodos } from '../story/todos';
import { lostStage } from '../story/lostName';
import { addDebugKeys } from './debugKeys';
import { Doors } from './doors';
import { DutySystem } from './duties';
import { afterMovie } from './endingMovies';
import { GameUi, betaTodo, type UiRun } from './gameUi';
import { GlowFlow } from './glowFlow';
import { GreySystem } from './grey';
import { RoomSystem } from './roomSystem';
import { KeepsakeCloseUp } from '../ui/keepsakeCloseUp';
import { Input, type InputFrame } from './input';
import { findInteraction, type Interaction, type UseAnchor } from './interact';
import { KeypadPrompt } from './keypadPrompt';
import { BuildLook } from './buildLook';
import { HUSK_POOL, NightFlow } from './nightFlow';
import { pauseKeyLetsGo, viewHeld, type PauseReason } from './pause';
import { COMPILE_DEADLINE_MS, PeopleSystem } from './people';
import { LOOK_RATE, MAX_PITCH, eyeHeight, followRules, lookOnly, newPlayer, wakeUp, type MoveInput, type PlayerState } from './player';
import { Locomotion } from './locomotion';
import { catchesOn, eveningSave } from './carry';
import { pad } from './gamepad';
import { RunControl } from './runControl';
import { RunnerSystem } from './runner';
import {
  DEATH_CAPTION, NAMES_KEPT, SaveWarning, TIP_HOLD, continueSpot, continueTime, dawnSave, eveningTip, holdClock, reloadCaption, runFlow, startSave, startStored,
  trappedAt, type DeathReload, type FlowAction, type FlowEvent,
} from './runFlow';
import { screamPlan, spotScreams } from './scream';
import { BEYOND_SHOWN, StorySystem } from './story';
import { BetaLog } from './betaLog';
import { PatchEffects } from './patchEffects';
import { DaySleep } from './daySleep';
import { LeadWatch } from './leadWatch';
import { DaySleepVeil } from '../ui/daySleepVeil';
import { doorStrength, doorsFixedOn, truckTop } from '../story/patchEffects';
import { WorldSystem } from './worldSystem';
import { WorldLooksView } from '../render/worldLooks';
import { HuskSystem } from './huskSystem';
import type { RunSystem, StepFrame } from './system';
import { routeProgress } from '../story/routeProgress';
import { replay } from './replay';
import { NO_RESPONSE_AFTER, TestStart, touched } from './testStart';
import { TruckSystem } from './truck';

/** Longest logic step. A tab switch or GC pause can hand one frame several seconds (Review Focus 1). */
export const clampDt = (dt: number): number => Math.min(dt, 0.1);

/**
 * Runs every one of `parts` in order, each in its own try, so one that throws still lets the rest free what they hold.
 * The first throw is rethrown once all have run.
 */
function freeAll(parts: readonly (() => void)[]): void {
  let thrown: { error: unknown } | null = null;
  for (const free of parts) {
    try {
      free();
    } catch (error) {
      thrown ??= { error };
    }
  }
  if (thrown) throw thrown.error;
}

/** Whether camera `c` stands within CHASE.sceneNear of the eye at (x, eye, z) (R29). */
function atEye(c: Readonly<ChaseCam>, x: number, eye: number, z: number): boolean {
  const dx = c.x - x, dy = c.y - eye, dz = c.z - z;
  return dx * dx + dy * dy + dz * dz <= CONFIG.CHASE.sceneNear * CONFIG.CHASE.sceneNear;
}

/**
 * Whether a scene filmed as written opening on camera `c` is eased into from `from`, the camera third person drew last:
 * `c` stands within CHASE.sceneNear of the eye at (x, eye, z) (R29), and looks within CHASE.sceneTurn of `from` (R33),
 * so the ease is a push in, never a turn (finalStart's first camera at your eye looks back at the gate).
 */
function nearEye(c: Readonly<ChaseCam>, from: Readonly<ChaseCam>, x: number, eye: number, z: number): boolean {
  return atEye(c, x, eye, z) && lookNear(from, c);
}

/** How far camera `c` stands from the point (x, y, z), in metres. */
function distTo(c: Readonly<ChaseCam>, x: number, y: number, z: number): number {
  const dx = c.x - x, dy = c.y - y, dz = c.z - z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/**
 * Whether the hand-back may blend the chase out of a scene's last camera `c`, you at (x, z) with your eye at `eye` (R30).
 * A scene filmed as written must end within CHASE.sceneNear of your eye, as its way in must open there (R29); a scene
 * with a third track (`tracked`) within the chase's own full arm (ARM) of your head's pivot, as the arrival's last key,
 * the talk's two-shot about 2 m off, does. Inside that reach the blend's start lies in the walls queried round you, which
 * it is checked against (ChaseRig.follow, A); a camera further off (a scene ending at a gate across the base) cuts. The
 * turn is the hand-back's own test (lookNearChase, R33).
 */
function nearBack(c: Readonly<ChaseCam>, tracked: boolean, x: number, eye: number, z: number): boolean {
  if (!tracked) return atEye(c, x, eye, z);
  const dx = c.x - x, dy = c.y - pivotHeight(eye), dz = c.z - z;
  return dx * dx + dy * dy + dz * dz <= ARM * ARM;
}

/** At a duty's work your body turns to the thing worked at from this far off it or more (m): nearer, there is no way to face. */
const WORK_FACE_MIN = 0.2;
/** Real seconds to fade to black when falling asleep, and when caught; then wake (or reload) under the black. */
const SLEEP_FADE_OUT = 1.2;
/** The longest the sleep's black waits for the dev's words over it (s): the longest is night 6's, about 13 s spoken. */
const SLEEP_WAIT = 24;
const CAUGHT_FADE_OUT = 1.5;
/** Seconds a New Game's opening black holds its caption (S2 open.black) before the hold and fade back in. */
const OPEN_HOLD = 2;
/**
 * Real seconds from a run's first frame drawn to the base music's pieces starting to load, so the first frames never
 * share the network or the decoder with them (spec: nothing is fetched before the run's first frames are stable).
 */
export const MUSIC_ARM_AFTER = 3;
/** The light the ending is drawn in once the slope beyond the door shows: the morning's (render/beyond's dawn). */
const ENDING_LIGHT: TimePoint = { day: 1, phase: 'day', t: 0 };
/** A hidden player is locked in place and skips collision: no wall slides through a hide spot. */
const NO_BOXES: BoxSource = () => [];
/** The lantern's light keeps this far under a ceiling as it passes over your head (m). */
const ROOF_GAP = 0.4;
/** No wall box: the chase's arm up on a top (beta stage 05). */
const NO_WALL_BOXES: readonly WallBox[] = Object.freeze([]);
/** Real seconds to black for the story's `cut` (stage 6): a person shot at the exit is gone when it lifts (spec 10.6). */
const CUT_FADE = 0.12;
/**
 * A step's input while right is held in third person (the orbit): you stand, a sprint ends and a crouch is kept (no
 * Shift, no C press), and the look is not yours (the rig takes it). One frame for every such step, made once.
 */
const ORBIT_STILL: Readonly<MoveInput> = Object.freeze({ forward: 0, strafe: 0, sprint: false, lookDX: 0, lookDY: 0, crouch: false });
/** Metres a second a jump's landing on a lower top falls the rest of the way: about as fast as it came down. */
const SETTLE_RATE = 5;

/** What the session (main.ts) hears from a run, and the things a run asks of it. */
export interface GameHooks {
  /** True while a menu of the session's is over the run (settings). */
  menuOpen(): boolean;
  /** The pause reason changed; null means running again. */
  onPause(reason: PauseReason | null): void;
  /**
   * The player died and the screen is black: the session starts the run again from `last`, the run's own latest save
   * (its last dawn's, or the New Game's) as held here whether or not storage took it, with the map's `marks` as drawn
   * (spec §9; deathSave) and the `ending` the reload comes after, for its card and caption. That ends this run.
   * Called once, mid-frame; nothing more of this frame runs after it. `live` is the run as it stands (liveSave), whose
   * story the rollback carries what the dev remembers from (game/carry rollbackSave).
   */
  onDeath(last: SaveData, marks: Stroke[], ending: ReachedEnding | null, live: SaveData): void;
  /**
   * Ending `ending` restarts the run (beta spec §12 "After"): `day1` on the same seed's day 1, `reinstall` a new test on a
   * new seed. The screen is black; the session builds the save (game/carry day1Save, reinstallSave) from `live`, the run
   * as it stands, stores it and starts the run from it under the ending's card, as a death's reload does. That ends this
   * run. Called once, mid-frame. Missing (a test's hooks), the run reloads as onDeath would.
   */
  onRestart?(after: 'day1' | 'reinstall', live: SaveData, marks: Stroke[], ending: ReachedEnding | null): void;
  /**
   * Ending `id` was reached on day `day`: the session writes it in the browser's endings book (spec 10.2) and answers
   * whether this was the first time (the full card) or not (the short one). It answers even where storage is blocked.
   */
  onEnding(id: BookId, day: number): boolean;
  /**
   * Ending `id`'s scene ended, watched or skipped (NG-2): the session's book, which has owed it since the ending was
   * reached, owes it no longer. A run closed in the scene never says this, and the scene plays the next time.
   */
  onMovieSeen?(id: BookId): void;
  /** The browser's endings book as it stands: the journal's Endings tab. */
  book(): EndingsBook;
  /** `who`'s Husk was shot at the exit: the session keeps it in the endings book, so the People tab can show what it held. */
  onFreed?(who: HuskOwner): void;
}

export interface GameOptions {
  uiRoot: HTMLElement;
  /** Shared by every run of the session. */
  renderer: WebGLRenderer;
  audio: AudioEngine;
  /** The dev's spoken lines (audio/devSpeech, one for the page); none: the dev's lines are only typed. */
  speech?: SpeechPort | null;
  seed: number;
  /**
   * Continue (or a reload after a death): start at its cycle's dawn with its pages, map, counts, core door and people.
   * Its seed wins over `seed`. None is a New Game, which first writes its own start save (startSave) to `slot`.
   */
  save?: SaveData | null;
  /** The body a New Game picked (the save's own wins on a Continue); none is the man. */
  body?: PlayerBody;
  /** A New Game's test number (core/keep beginTest), on its start save's story; none is 0. */
  test?: number;
  /**
   * A New Game's opening black (beta spec §16; S2 open.black, the session's `Test #{n} started.`): the run starts under
   * black, the dev's voice types the line over it (game/devVoice opening), held OPEN_HOLD s, then fades in on the
   * waking. None starts as ever.
   */
  opening?: string | null;
  /**
   * Day 1's clock waits for the first input, and two still minutes reach No Response (game/testStart). The session's
   * runs do; none (a test's rig) never waits.
   */
  testStart?: boolean;
  /** The save slot (1..SLOTS) the run's dawn autosaves and marks go to. */
  slot: number;
  /**
   * A reload after a death (R10), with its `save`: the run starts under the death fade's black, its caption still up,
   * and fades in at the reloaded dawn with a wake's hold and fade back in. Time stands still until it has. It brings the
   * map's marks as drawn, whether the run has warned of a refused save (M5), and whether storage refused the death's
   * own save (R18), which the run then says as it would for a refused dawn save, once a run (startStored).
   */
  reload?: DeathReload | null;
  /** Where the slot is kept; null when storage is blocked. */
  kv: KV | null;
  /** What a Continue opens on when it is not the run as saved (beta stage 10, game/buildGuard brokenStart): none by default. */
  broken?: Broken | null;
  /** What was heard in this game (story/heard), held by the session across a reload; none: nothing was. */
  heard?: Heard;
  /** Read every frame, so a change applies at once. */
  settings: Settings;
  hooks: GameHooks;
  /** Touch mode: the touch controls instead of the pointer lock. It can also come on later (setTouch). */
  touch: boolean;
  /**
   * The session's graphics: the values the scene starts at, keep-smooth's steps fed each frame drawn, and the
   * frame-rate limit. The session attaches it to the run's view (`view`), so a change in Settings applies at once.
   */
  graphics: GraphicsController;
  /**
   * The people's figures, loading since the page opened and shared by every run (ruling C8): they join the scene once
   * loaded, and if the load fails the run plays on without them.
   */
  characters: Promise<CharacterKit>;
  /**
   * The session's music director (audio/musicDirector), one for the page: each frame of play tells it the time, the
   * place and what holds the run, and the run's end (a win, a loss, a death's reload, a quit) stops it.
   */
  music: Pick<MusicDirector, 'update' | 'stop'>;
  /**
   * Lets the base music's pieces load (PieceLoader.arm) once the sound's graph is built, as a decode before it fails
   * (ruling R24), which lifts the hold the run's start put on them (ruling R33). Says whether to stop asking: true once
   * armed, or where no graph ever comes. Asked from MUSIC_ARM_AFTER s after the run's first frame drawn, each frame
   * until it answers true.
   */
  armMusic(): boolean;
}

/** One run, from its first frame to dispose(). */
export class Game {
  readonly seed: number;
  /** The player's body: the save's, else the one a New Game picked, else the man. */
  readonly body: PlayerBody;
  readonly world: World;
  readonly player: PlayerState;
  readonly view: SceneKit;
  readonly input: Input;
  readonly maze: MazeMeshes;
  private readonly mazeVisibility: MazeVisibility;
  readonly clock: GameClock;
  readonly run: RunState = newRun();
  readonly memory: MapMemory;
  /**
   * Trust, the story's flags, the stores and the fields (people/state), from the save it started from. Every dawn saves
   * a snapshot of it; a death reloads that dawn's.
   */
  readonly people: PeopleState;
  /**
   * The runner test's pass and best time, and the map's forecast (people/runner), a copy of the save's (a New Game's is
   * newRunner(), from startSave). Every dawn saves a copy of it; a death reloads that dawn's.
   */
  readonly runner: RunnerSave;
  /**
   * The story's own block (story/state): the player's name, the gate blocks, the rescue, the trap, the core, the items
   * and the final run. A copy of the save's; a save without one (Phase 3's) is migrated (migrateStory), which marks the
   * missions it is past in `people`'s flags. Every dawn saves a copy of it; a death reloads that dawn's.
   */
  readonly story: StorySave;
  /** Day 1's start: the clock waits for the first input (beta stage 01). */
  readonly testStart: TestStart;
  private readonly buildLook = new BuildLook();
  /** The Husks, hiding, breath and the lantern. */
  readonly night: NightFlow;
  readonly ui: GameUi;
  /**
   * People, duties, base life (game/baseLife) and the runner test (game/runner) plug in here (RunSystem); Game steps, draws
   * and frees them in order.
   */
  readonly systems: RunSystem[] = [];
  /** The dev log (beta stage 02, game/betaLog): the first run system; later stages log to it and fill its patch registry. */
  readonly betaLog: BetaLog;
  /** The world's edits over the walls (beta stage 08, game/worldSystem); lane 09 sets its `enterGrey`. */
  readonly worldSys: WorldSystem;
  /** The dev's voice (beta stage 03): the captions, the slips, the dev's moments by the clock. */
  readonly voice: DevVoice;
  /** What was heard in this game (story/heard): the dev's lines and the camp's, each said once. */
  readonly heard: Heard;
  /** The endings' effects (beta stage 11, game/endingFx): their screens and sounds, the frame held, No Walls' walls, the bin's beds. */
  private endFx: EndingFxSystem | null = null;
  /** The run's Husks (beta stage 06): names learned, calling, catches, the raid. Later stages' hooks: Game.husks.learn and the rest. */
  readonly husks: HuskSystem;
  /** The lift (beta stage 07, game/liftSystem): its run shared with the beats, the terminal and console, the car's door. */
  readonly lift: LiftSystem;
  private readonly liftActions: LiftActions;
  private readonly liftHand: LiftHand;
  /** S20: the set pieces' run (beats/setPieces): the piece in play and its live wall edits. */
  readonly pieceRun: PieceRun = newPieceRun();
  /** Beta 15e: the axe swung at a Husk (game/axeSwing). */
  readonly axe: AxeSwingSystem;
  /** Beta 15e: Remy (NPC_10) restored, standing in the base by day. */
  readonly remy: RemySystem;
  /** Everyone in the base, walking their routines (people/sim), drawn as figures (render/people). */
  readonly peopleSystem: PeopleSystem;
  /** The duty board, the fields' work and its tactile tasks, and the beds as they grow (game/duties). */
  readonly duties: DutySystem;
  /** The runner test, the runners' days and the Chart House board (game/runner). */
  readonly runnerSystem: RunnerSystem;
  /** The base's own life (game/baseLife): it hears the people's steps each frame (footsteps). */
  private readonly life: BaseLife;
  /** The story's cutscenes (game/cutscene): while one plays time stands still, and Game films it from the scene's camera. */
  readonly cutscene: CutscenePlayer;
  /** The story (game/story): its beats, cues and staging, stepped after the cutscenes. */
  readonly storySystem: StorySystem;
  /** The roster of ten over the pool (beta stage 04, game/cast): the nightly cut, the unnamed character, the board's cuts. */
  readonly cast: CastSystem;
  /** The delete tool in hand (beta stage 10, game/deleteTool): raised with X, twenty shots, a hit deletes a name for good. */
  readonly tool: ToolSystem;
  /** A broken Continue's two minutes, and the build mark for the next load (beta stage 10, game/loadWindow). */
  readonly loadWindow: LoadWindow;
  /** The last nights and the Stay and Dev endings' triggers, scenes' dev lines and special screens (beta stage 12, game/lastNights). */
  readonly lastNights: LastNights;
  /** The grey zone outside the outer wall (beta stage 09, game/grey): stage 08's ways out call Game.grey.enterGrey(from). */
  readonly grey: GreySystem;
  /** Beta stage 13: your room's keepsakes and the things put down in it (game/roomSystem). */
  readonly room: RoomSystem;
  /** What can be broken (game/breaks, spec 11.1): strikes, the axes, the firebrand, Ewan's mend; stage 9 rams and stage 6 ignites through it. */
  readonly breaks: BreakSystem;
  /**
   * The old truck (game/truck, stage 9; spec 11.2 and 6.5): Lio's rides and his lesson, your own driving, the gate trap,
   * the ram and the night lure. The last of the systems: it steps once the story has placed the player and the breaks
   * know what still stands.
   */
  readonly truck: TruckSystem;
  /**
   * The guide's footprint trail (render/guideTrail) to the Today card's target, laid by GameUi. In the scene from the
   * build's first compile, so its program never links mid-run; hidden while Settings has it off, and while a scene films.
   */
  readonly trail: GuideTrail;
  /** Whether the trail is on, as last told it: Settings has it on and no scene films. */
  private trailOn: boolean;
  /**
   * The third-person chase camera (game/chase): its arm, the right-button orbit and the body's facing. Placed in each
   * frame third person draws (chaseWanted): the chase out of a scene, a scene's own third camera in one with a third track,
   * and the ease into one filmed as written (R29).
   */
  readonly rig = new ChaseRig(VIEW_FOV);
  /** Beta stage 05: the walk on the wall tops while the story holds you up there. */
  private readonly topWalk = new TopWalk();
  private readonly motion = new Locomotion(
    !(import.meta.env.DEV && typeof location !== 'undefined' && new URLSearchParams(location.search).has('instantRun')),
    import.meta.env.DEV && typeof location !== 'undefined' && new URLSearchParams(location.search).has('highHop') ? CONFIG.JUMP.air : undefined,
  );
  private get flight() { return this.motion.flight; }
  private landingDust = false;
  private readonly lens = new MotionCamera();
  private lastSlide = -1;
  private flightY0 = 0;
  /**
   * A jump just come down onto a lower top: the height it left, read at the next frame drawn against the top's, and
   * the drop still to fall to it (eased out at SETTLE_RATE), so a landing up to CONFIG.JUMP.landBelow down never snaps.
   */
  private settleFrom: number | null = null;
  private settle = 0;
  /** Beta 15c: the grey worlds' glowing cubes, seen far off from a top (spec §9.4; render/beacons). */
  private readonly beacons = new Beacons();
  /**
   * The player's own figure (render/playerFigure), in the body picked: in the scene from the build, untransformed at the
   * world's origin, and shown only while third person draws with the camera out of the head (ChaseRig.bodyShown).
   */
  readonly you: PlayerFigure;
  /**
   * The tools in hand (render/held): the people's and yours, one draw. In the scene only once the props file has come and
   * the root hears its atlas; placed each frame after both figures' mixers, before the draw. The dev views read what it shows.
   */
  readonly heldThings: HeldThings;
  /** Takes the run's props listener off the list (render/propsLoad onProps): a run freed before the file comes. */
  private dropProps: () => void = () => {};
  /** Whether the last step walked (a move asked for and let through), and the way: the player's yaw turned by the move's angle. */
  private walking = false;
  private walkYaw = 0;
  /** The chase was wanted at the last frame drawn (chaseWanted, out of a scene): a frame it comes back in starts the chase as new. */
  private chaseOn = false;
  /** The last frame drawn was third person (the chase placed): the lantern hangs at the hand, and a talk's look is measured from the eye. */
  private lastThird = false;
  /** First person, the lantern's light hangs in the scene where lanternClear put it (not on the camera): it goes back once unlit. */
  private lanternFree = false;
  /** Where the lantern's light goes this frame and its strength (lanternClear holdBack's), reused. */
  private readonly lanternAt = { x: 0, y: 0, z: 0, scale: 1 };
  /** The camera's facing this frame, reused. */
  private readonly lanternLook = new Vector3();
  /** The last frame drawn was a scene's, in third person: the first frame after it hands back blended from lastCam. */
  private sceneThird = false;
  /** That frame was a third track's (filmThird): its hand-back is near within ARM of your pivot, not sceneNear (R30). */
  private sceneTracked = false;
  /** The last frame drawn was a scene's, in either view: a scene's first frame is the one after none. */
  private lastShot = false;
  /** A scene filmed as written is being eased into from the chase (filmWritten, R29). */
  private easing = false;
  /** The scene the last scene frame drawn was of: the hand-back asks the story whether a talk follows it (R33). */
  private sceneId: SceneId | null = null;
  /**
   * A hand-back blend started into a talk that may follow its scene, turned past sceneTurn from the chase (R33): on the
   * next frame drawn after a step the talk's framing ends it, or, with no talk open, it is ended there (a cut).
   */
  private talkSeam = false;
  /**
   * The run's systems stepped (the story among them) since the last frame drawn: only then can a talk cued by a scene's
   * end have opened, so only then is talkSeam judged (re-review 3: a pause on the seam steps nothing).
   */
  private stepped = false;
  /**
   * The camera the last third-person frame was placed at (play or scene), copied field by field (made once): the hand-back
   * blends the chase from a scene's last, and the ease into a scene filmed as written starts from play's last (R29).
   */
  private readonly lastCam: ChaseCam = { x: 0, y: 0, z: 0, lookX: 0, lookY: 0, lookZ: 0, fov: VIEW_FOV };
  /** A third-person talk or scene frame's camera, its fov widened for a narrow screen (widened, R26). */
  private readonly wideCam: ChaseCam = { x: 0, y: 0, z: 0, lookX: 0, lookY: 0, lookZ: 0, fov: VIEW_FOV };
  /** Which way the drawn camera looks: the delete tool's ring (written in place). */
  private readonly ringTo = new Vector3();
  /** The chase placed this frame framed a talk (placeChase): that frame is drawn widened, the plain chase never. */
  private talkFramed = false;
  /** The duty's work your body shows in this frame's chase (placeChase), or null: read only in a frame the chase drew. */
  private workShown: PlayerWork | null = null;
  /** Seconds sat on a wall top so far (beta stage 05): the sit's moment. */
  private satFor = 0;
  // ---- stage 7: the box's keypad and the last bullet ----
  /** The box's keypad as the story opens it (game/keypadPrompt): its pad (ui/boxKeypad) is built the first time it opens. */
  private readonly keypad: KeypadPrompt;
  /** The cutscenes' bars, subtitles and skip ring (ui/cutscene), built when the first scene shows. */
  private sceneOverlay: CutsceneOverlay | null = null;
  /** The black a scene that ended faded leaves over the world as it clears (CutsceneHost.fade), built when first needed. */
  private handBack: HTMLElement | null = null;
  /** The bar and the subtitles' reach last set on the run's UI for the skip ring and the touch Skip target (showScene). */
  private sceneLayout = { bar: -1, subs: '' };
  /** This frame's input (update polls it): a scene's skip hold reads it as the frame is drawn. */
  private frameInput: Pick<InputFrame, 'skipHeld' | 'forward' | 'strafe'> = { forward: 0, strafe: 0 };
  /**
   * The right code at the live panel (panelWon): from then to the run's end no Husk catches the player, so the run won
   * at the open door is never lost in the step the beats hear it, nor in the one that hears the ending's sceneDone.
   */
  private exitWon = false;
  /** Game seconds per real second. The debug keys Alt+1/2/3 set it. */
  timeScale = 1;
  /** Present with ?debug=1. */
  readonly debug: DebugOverlay | null;
  readonly audio: AudioEngine;
  private readonly soundscape: Soundscape;
  /** The soundscape's frame: the live player, Husks and moving pieces, with the rest refreshed in place each frame. */
  private readonly sound: SoundFrame;
  /** The music director's frame, refreshed in place each frame of play (updateMusic). */
  private readonly musicFrame: MusicFrame = { now: 0, tp: { day: 1, phase: 'day', t: 0 }, place: 'base', zone: -1, talking: false, cutscene: false };
  /** The rAF time (ms) of the run's first frame drawn, -1 before it; and whether armMusic has said to stop asking. */
  private firstDrawn = -1;
  /**
   * Your body's wait (R27): the kit failed, or none came that could build it; the page time of the run's first frame;
   * and whether COMPILE_DEADLINE_MS of it has passed since (the people's own bound). Past it, a body not yet in counts as
   * gone (bodyGone) until it comes.
   */
  private kitFailed = false;
  private bodyFrom = -1;
  private bodyLate = false;
  private armSettled = false;
  private readonly dust = new WallDust();
  /**
   * This frame's touch-downs (render/footfall): cleared as each frame starts, filled as a frame is drawn (your figure's,
   * then the people's near), and heard after it: yours by the soundscape, the people's by base life. A frame the limit
   * leaves undrawn hears none, so none is heard twice.
   */
  private readonly feet = new FootRing();
  /** The dust the frame's touch-downs kick up on dirt and soil, and the watch on your speed for the puff of a stop. */
  private readonly footDust = new FootDust();
  private readonly stopWatch = new StopWatch();
  /** Indexed by page - 1. */
  private readonly pageProps: Object3D[];
  private readonly exitProp: ExitProp;
  /** The base's buildings, fields, forest and campfire. */
  private readonly base: BaseProps;
  /** The walk-in houses' rooms, doors and shutters (render/base/houseView): the dev views read them. */
  get houses(): HouseView {
    return this.base.houses;
  }
  /** The exit door's escape and the core door. */
  private readonly doors: Doors;
  /** The pointer lock, touch mode and engagement, and the pause they make. */
  private readonly control: RunControl;
  private readonly stats: FrameStats | null;
  private readonly profile: ProfilePanel | null;
  private raf = 0;
  private last = -1;
  /** Seconds of play since the last frame drawn: keep-smooth hears them with the next frame drawn (keepQuality). */
  private played = 0;
  /** Callback work between draws, including the previous draw and intervening simulation ticks. */
  private workMs = 0;
  /** The view's seconds (`dt`, `realDt`) since the last frame drawn: the frames the limit skips keep theirs for the next. */
  private drawDt = 0;
  private drawRealDt = 0;
  /** Real time for the HUD, including time under a menu. */
  private hudDt = 0;
  private readonly useAnchors: UseAnchor[] = [];
  /** The clock's time at the last step of play (StepFrame), null before the first: what each step's jump is measured from. */
  private stepTp: TimePoint | null = null;
  /** Real seconds of play, for what the view animates on its own (glyph pulse, shake); still while paused. */
  private viewSeconds = 0;
  /**
   * The view's real seconds (the sum of `realDt`), for the base's wind and fire: they move in play, in a scene and in a
   * talk, and hold only while the view is held.
   */
  private windSeconds = 0;
  /**
   * Who may open a house's door this frame (render/base/doors): you, then each of the people on stage, written in place
   * each frame (never made anew); and where you were the frame before, for which way you are going.
   */
  private readonly comers: Comer[] = Array.from({ length: 32 }, () => ({ x: 0, z: 0, dx: 0, dz: 0 }));
  private lastX = Number.NaN;
  private lastZ = Number.NaN;
  /** The fog's colour as this frame draws it, for the wall dust's haze: written each frame (placedFogColor), made once. */
  private readonly dustFog = new Color();
  /** The camera's height: down while crouched, easing (eyeHeight). */
  private eye: number = CONFIG.PLAYER.eye;
  /** See lastSave. */
  private latest: SaveData;
  /** The evening of a night a catch goes back to (replays), taken as its dusk began (game/carry eveningSave), until that night's dawn. */
  private evening: SaveData | null = null;
  /** The ending's slope beyond the door has shown (BEYOND_SHOWN): it, and the morning light, stay to the run's end. */
  private beyondShown = false;
  /** The run's one toast for a save storage refused (M5). */
  private readonly saveWarning: SaveWarning;
  /**
   * The last ending this run reached, in the book since that moment (inBook), handed on with a death's reload
   * ('reload'), or null.
   */
  private reached: ReachedEnding | null = null;
  /**
   * The ending (or the catch) that has begun (GM-2): its scene or its own black is up, and the run ends with it, in a
   * reload. Any other black lifts again: the story's cut over a person shot, a sleep, a reload's wake.
   */
  private begun: BookId | 'caught' | null = null;
  /**
   * An ending the story cued under a black that lifts again, as the call that begins it (GM-2: the gun line's last bullet
   * into Ivo is a `cut` and ending 9 in one batch). It begins on the first step after that black, ahead of everything
   * else in the step: an ending is never dropped for a black that is not an ending's.
   */
  private owed: (() => void) | null = null;
  /** The bedroll's fade is up and its sleep has not come yet: an ending reached now wins over the sleep (mayBegin). */
  private asleep = false;
  /** An ending's movie is over and its black is up, the ending itself still to come (blackAfter): update's next frame does it, paused or not. */
  private movieBlack = false;

  constructor(private readonly opts: GameOptions) {
    const { renderer, kv, slot } = opts;
    // A New Game writes its start save first, so a death before the first dawn reloads day 1 (Review Focus 2); its
    // marks go with it, empty, so none of the slot's old run's come back.
    const save = opts.save ?? startSave(opts.seed, opts.body, opts.test);
    // A Continue read its save from storage; a death's reload wrote its own (deathSave), which storage may have refused.
    const stored = startStored(opts.save, opts.reload, () => saveSlot(kv, slot, save, []));
    this.saveWarning = new SaveWarning(opts.reload?.saveWarned);
    this.testStart = new TestStart(opts.testStart !== true);
    this.heard = opts.heard ?? new Heard();
    this.latest = save;
    this.seed = save.seed;
    this.body = save.body ?? opts.body ?? 'man';
    this.audio = opts.audio;
    this.world = createWorld(this.seed);
    this.memory = new MapMemory(save.seen);
    this.people = livePeople(save.people);
    if (save.resume === 'dusk' && this.replays(save.cycle)) this.evening = save; // caught again: the same evening
    this.runner = copyRunner(save.runner);
    this.story = save.story ? copyStory(save.story) : migrateStory(this.people, save.cycle, save.coreDoorOpen, this.runner);
    const { pages, caught, nightsOutside, coreDoorOpen } = save;
    Object.assign(this.run, { pages: [...pages], caught, nightsOutside, coreDoorOpen });
    this.view = createScene(renderer, opts.graphics.effective());
    // From here a throw (a system that fails to build) is rethrown as it was, once what holds the page is freed, each
    // only if made by then and in dispose()'s order: the input and the pointer control (their listeners off the page);
    // the people (ended, so their kit landing later builds and compiles nothing); GameUi (its elements out of uiRoot);
    // then the scene kit (the Finish unbound, so nothing is in play over the title, and the warm the early compile asked
    // for draws nothing). The other systems stay as they are (jank-yard review, Minor 1; jtidy review 1, Important 2;
    // the jtidy follow-up).
    try {
      const tex = makeTextures();
      const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      for (const t of Object.values(tex)) t.anisotropy = anisotropy;
      this.maze = buildMazeMeshes(this.world, tex);
      const hiding = buildHideSpots(this.world.hideSpots, tex), burrows = buildBurrows(this.world.burrows, tex);
      const landmarks = buildLandmarks(this.world);
      const cellProps = [hiding, burrows, landmarks];
      for (const root of [this.view.scene, this.maze.group, ...cellProps]) cachePlacement(root);
      this.mazeVisibility = new MazeVisibility(this.maze, this.world.fixed, this.view.lights.sun, cellProps);
      this.view.scene.add(this.maze.group, this.dust.points, this.footDust.points);
      this.pageProps = this.world.pages.map((pp) => buildPage(pp, tex));
      this.exitProp = buildExit(this.world.exit);
      this.base = buildBase(tex);
      // A house's door creaks and its latch clicks as it swings (render/base/doors, audio door).
      this.base.houses.doors.sound = Game.doorSound(this.audio);
      this.view.scene.add(
        landmarks, hiding, burrows, this.exitProp, this.base, ...this.pageProps,
      );
      this.syncPages();
      const veil = buildHideVeil(tex);
      this.view.camera.add(veil);
      // The Husks' lights are counted once, here: the values' huskLights at the build (Low's 3), fixed for the run. A
      // night's Husks are those whose people have come by then (stage 4: 18, then 19, then 20).
      this.night = new NightFlow(
        this.world, this.view.scene, veil, this.run, this.opts.graphics.effective().huskLights, (day) => huskIdsOut(this.people, day, this.story.husks.extra),
      );
      if (this.evening) this.night.catches = catchesOn(save); // the chase's evening again: the first Husk stares longer
      // The glow's green bodies (spec 7.2): in the scene beside the night's figures from the first compile, hidden until a glow.
      const glowLayer = new HuskGlowLayer(HUSK_POOL);
      this.view.scene.add(glowLayer.root);
      this.doors = new Doors({
        world: this.world, run: this.run, night: this.night, exitProp: this.exitProp, audio: this.audio, viewSeconds: () => this.viewSeconds,
        timePoint: () => this.clock.timePoint(), notify: (text) => this.ui.notify(text), won: () => this.reachEnding('ship'),
      });
      const storyProps = new StoryPropsView(this.view.scene); // the trap's light is in the scene from the first compile (Task 18)
      this.liftActions = new LiftActions(storyProps, this.audio, () => opts.settings.reducedMotion);
      this.liftHand = new LiftHand(this.view.scene);
      this.trail = new GuideTrail(); // the guide's prints: in the scene from the first compile, hidden until a path
      this.view.scene.add(this.trail.root, this.beacons.group); // beta 15c: the grey's cubes seen from a top, hidden till then
      // Your figure, from the first compile too (its face layer's program with it), untransformed at the world's origin:
      // its face is put by the head's world matrix. Its kit is heard before the people's (below), so the compile their
      // kit's landing asks for finds your body in the scene as well.
      this.you = new PlayerFigure(this.body);
      this.view.scene.add(this.you);
      opts.characters.then((kit) => {
        this.you.setKit(kit);
        if (!this.you.ready) this.kitFailed = true; // the kit came without your body or one of its clips
      }, () => void (this.kitFailed = true));
      this.trailOn = opts.settings.guideTrail;
      this.trail.setEnabled(this.trailOn);
      // The ending's world beyond the door is seen through the open exit: its light plane makes way, and the outer wall
      // behind it opens on the doorway (Task 18), from the frame the story shows the slope (BEYOND_SHOWN) to the run's
      // end, as the slope itself stays (StorySystem's latch).
      const showProps = (shown: readonly PropView[]): void => {
        storyProps.apply(this.endFx?.dress(shown) ?? shown); // beta stage 11: Recycle Bin's beds
        if (this.beyondShown || !shown.some((p) => p.id === 'beyond' && p.state === BEYOND_SHOWN)) return;
        this.beyondShown = true;
        // Write Yourself, Everyone and Co-Developer bypass the panel that usually sinks the slab.
        this.worldSys.releaseExit();
        this.exitProp.setOpen(1);
        this.exitProp.showBeyond(true);
        openExitWall(this.maze, true);
      };
      void this.compileAll();
      // Continue wakes at the dawn of the saved cycle, where the player stood then; a new run (cycle 0) starts at the
      // afternoon of day 1 (CONFIG.FIRST_DAY_START) in your room (ROOM_WAKE); the final run's save (and a death in the run) at the dusk it began, at
      // its gate (P4-PF7). A core door opened before this session stands open from the first frame.
      // A spot inside a vault or the shut sealed block (only a hand-edited import names one) starts in the room too (M6).
      const start = continueTime(save.cycle, save.resume, catchesOn(save));
      this.clock = new GameClock(this.world.vaults, start);
      this.player = newPlayer(YARD_CENTRE);
      const trapped = (cell: number): boolean => trappedAt(this.world, this.run, cell);
      Object.assign(this.player, continueSpot(save.pos, liveBoxSource(this.world, start, this.doors.corePose(), this.held, this.run.edits), trapped));
      this.soundscape = new Soundscape(this.audio, this.world.vaults.map((vault, i) => ({ vault, door: this.maze.pieces.vaultDoors[i] })));
      this.sound = {
        // Only the Husks in range of the player: the frozen ones far off make no sound.
        dt: 0, tp: this.clock.timePoint(), player: this.player, hidden: false, silentSteps: false, husks: this.night.active, movers: this.maze.moving,
        view: 'first', feet: this.feet, preShift: this.maze.warnings,
      };

      const run: UiRun = {
        world: this.world, memory: this.memory, run: this.run, player: this.player, night: this.night, people: this.people, trail: this.trail,
      };
      this.ui = new GameUi(opts.uiRoot, run, () => this.panelWon(), () => this.panelWrong());
      const canvas = renderer.domElement;
      this.input = new Input(canvas, canvas.ownerDocument, this.ui.touchSource);
      this.control = new RunControl({
        input: this.input, ui: this.ui, audio: this.audio, hooks: this.controlHooks(), status: () => this.run.status, escaping: () => this.doors.escaping,
        holding: () => this.systems.some((s) => s.holding?.() ?? false),
        drawGate: (now) => this.opts.graphics.drawDue(now), // the frame-rate limit
        filming: () => this.systems.some((s) => s.filming?.() ?? false),
        exitLive: () => this.storySystem.rules().exitLive,
        armed: () => this.storySystem.rules().armed, // stage 6: the touch controls' 'aim' set while the gun is up
      }, canvas, opts.touch);
      // The dev log first: its contacts, builds and log are in before any other system reads them (beta stage 02).
      this.betaLog = new BetaLog({
        seed: this.seed, timePoint: () => this.clock.timePoint(), people: this.people, player: this.player, vaultCells: this.world.vaults.map((v) => v.cell),
        journal: () => this.ui.journal, touch: () => this.control.touch, graphics: opts.graphics, doc: canvas.ownerDocument,
      }, { dev: save.dev, start, continued: opts.save != null && opts.reload == null });
      this.systems.push(this.betaLog);
      this.betaLog.registry.set('P19', benchHandler); // beta stage 05: the sunset bench
      this.systems.push(new PatchEffects({ world: this.world, dev: () => this.betaLog.dev })); // beta 15d: P9's vault window
      this.systems.push(new LeadWatch({ husks: () => this.night.husks, poses: () => this.peopleSystem.poses, log: (k, s) => this.betaLog.logEvent(k, s) })); // beta 15d: §6 lead
      this.systems.push(new DaySleep({ // beta 15d: the bedroll by day (P7)
        player: this.player, rules: () => this.storySystem.rules(), scale: { get: () => this.timeScale, set: (n) => void (this.timeScale = n) },
        log: (k, s, p, n) => this.betaLog.logEvent(k, s, p, n), veil: typeof this.ui.root.ownerDocument?.createElement === 'function' ? new DaySleepVeil(this.ui.root) : null,
      }));
      this.night.onHurt = (id, how) => this.betaLog.hurt(id, how);
      this.husks = new HuskSystem({
        seed: this.seed, kv, story: this.story, people: this.people, night: this.night, player: this.player, timePoint: () => this.clock.timePoint(),
        notify: (text) => this.ui.notify(text), notifyWords: (text) => this.ui.notifyWords(text), log: this.betaLog, dev: () => this.betaLog.dev, uiRoot: this.ui.root, touch: () => this.control.touch,
        smash: (piece) => this.breaks.smash(piece),
      });
      this.systems.push(this.husks);
      this.betaLog.ownerOfHusk = (id) => this.husks.ownerOf(id);
      this.peopleSystem = new PeopleSystem({
        seed: this.seed, scene: this.view.scene, camera: this.view.camera, characters: opts.characters, compile: () => this.compileAll(),
        timePoint: () => this.clock.timePoint(), timeScale: () => this.timeScale, tier: () => this.graphicsTier(), player: this.player,
        eyeY: () => (this.lastThird ? this.eye : this.view.camera.matrixWorld.elements[13]), // the eye, not the chase camera
        chaseAt: () => (this.lastThird ? this.view.camera.position : null), // R19: the people it passes through are not drawn
        people: this.people, heard: this.heard, dialogue: this.ui.dialogue, audio: this.audio, notify: (text) => this.ui.notify(text), notifyWords: (text) => this.ui.notifyWords(text), touch: () => this.control.touch,
        freeLock: () => this.control.freeLock(), requestLock: () => this.control.requestLock(), journalOpen: () => this.ui.journal.isOpen,
      });
      const notify = (text: string): void => this.ui.notify(text), journalOpen = (): boolean => this.ui.journal.isOpen;
      this.you.lighting = this.peopleSystem.view.lighting = new FigureLight(this.base.houses.life, this.maze.walls.look.light);
      this.peopleSystem.view.enableContacts();
      this.duties = new DutySystem({
        seed: this.seed, scene: this.view.scene, people: this.people, crowd: this.peopleSystem, panel: this.ui.taskHud,
        dutyLine: (text) => (this.ui.duty = text), notify, heard: this.heard, audio: this.audio, journalOpen, calledOff: () => this.ui.cardSource === 'todo', openBoard: (today) => this.openMissionBoard(today),
        boardWords: (w) => this.base.showDutyBoard(w),
        dev: () => this.betaLog.dev, idles: () => this.story.idles, // the painted board is the beta's: today's TODO and the roster
      });
      // A day the player runs has no board duty. Set before the first step: the duties work a day's duty out once.
      this.duties.runsToday = (day) => runnerStatusOn(this.runner, day) !== 'none';
      run.duties = this.duties; // the Today card reads the day's duty and the task running
      // The tools in hand: the people's from their view's hands, yours from your figure and the duty's step. When the props
      // file has come (at once, if a run before this one had it), arrive marks the root as hearing the atlas, and only then
      // does the root join the scene: the scene hears an aware thing as it joins (gfx/aware), and tells it the graphics in
      // force. Nothing shows until the compile it asks for has built the batch's programs and its warm draws have drawn
      // it; it is held before it joins, so a compile that throws leaves it held (the throw is the listener's, and logged),
      // and nothing shows that no compile built. The renderer uploads the atlas at the arrival, not at a tool's first frame.
      this.heldThings = new HeldThings(this.peopleSystem.view, this.you, this.duties, this.view.renderer);
      const life = (this.life = new BaseLife({
        seed: this.seed, scene: this.view.scene, people: this.people, crowd: this.peopleSystem, base: this.base,
        timePoint: () => this.clock.timePoint(), audio: this.audio, notify, journalOpen,
        inBase: (id) => this.cast.inBase(id), // beta 15a: the wreck's toast names Ewan, a Husk
      }));
      // BedsView keeps its own per-field gate and shadow population checks.
      this.mazeVisibility.trackYard(this.base, life.goats);
      // The session's listener list holds the run only weakly (Game.propsTo): a run that is never disposed (a test's, a
      // failed start's) is not kept alive by the props file it waited for. After the beds (duties) and the food (life),
      // which take their models from it too: a file already in calls back at once.
      this.dropProps = onProps(Game.propsTo(new WeakRef(this)));
      // The runner test at its post in the Yard, with the course and the Chart House board drawn (game/runner).
      const runnerSys = (this.runnerSystem = new RunnerSystem({
        betaMap: true,
        seed: this.seed, world: this.world, memory: this.memory, run: this.run, scene: this.view.scene, runner: this.runner,
        people: this.people, player: this.player, crowd: this.peopleSystem, notify, setRunLine: (t) => (this.ui.runLine = t),
        timeScale: () => this.timeScale, journalOpen, audio: this.audio,
      }));
      // The Chart House board read where it hangs, and what the map knows at each map tick: its stage, the charted cells
      // and the board, the same board while nothing on it changes (Journal.setBoard and boardLocks keep theirs by it).
      runnerSys.onBoard = (v) => this.ui.openBoard(v, this.clock.timePoint());
      run.knowledge = (tp) => runnerSys.knowledge(tp);
      this.systems.push(this.peopleSystem, this.duties, life, runnerSys); // the people step first: the others read where they stand
      // The cutscenes, last: a scene's pose of the cage is drawn over base life's, and it starts on a step of play.
      this.cutscene = new CutscenePlayer({
        kit: this.view, people: this.peopleSystem, audio: this.audio, cage: life.cage, player: this.player,
        overlay: { show: (f) => this.showScene(f), hide: () => this.hideScene() },
        fade: (level) => this.handBackFade(level),
        anchors: () => ({ player: { x: this.player.x, z: this.player.z, yaw: this.player.yaw }, npc: (id) => this.npcSpot(id), place: placeSpot, site: {} }),
        input: () => this.frameInput, gate: () => this.sceneGate(), name: () => this.story.name,
        opening: () => this.storySystem.opensOnScene(), // the story's, built next
        waitBody: () => this.bodyComing(),
        handsOn: (id) => this.storySystem.cuesOnEnd(id), // the story's, built next
        // Beta stage 12: a scene's dev lines and special screens (game/lastNights, built below).
        dev: (id, text, only) => this.lastNights.sceneDev(id, text, only),
        screen: (id, state) => this.lastNights.sceneScreen(id, state),
        screensOff: () => this.lastNights.screensOff(),
        fx: (c) => this.endFx?.cue(c), // beta stage 11: the endings' effects
      });
      this.systems.push(this.cutscene);
      // The dev's voice (beta stage 03), after the cutscenes and before the story, whose dev lines it types.
      this.voice = new DevVoice({
        seed: this.seed, timePoint: () => this.clock.timePoint(), log: this.betaLog, heard: this.heard, caption: new DevCaption(this.ui.root), slip: new PatchSlip(this.ui.root),
        audio: this.audio, speech: opts.speech ?? null, instantText: () => this.opts.settings.instantText === true, veiled: () => this.ui.blackout.active || this.ui.endingCard.isOpen,
        spoken: () => this.peopleSystem.talkingTo !== null || this.ui.wordsUp || this.cutscene.saying,
        quiet: () => !this.taken() && this.pieceRun.active === null && !this.night.husks.some((h) => h.mode === 'chase'),
        captioning: () => this.ui.blackout.captioning, test: () => this.story.test, waited: () => this.testStart.waited, setLog: (rows) => this.ui.journal.setLog(rows),
      }, { caught: opts.reload != null && opts.reload.ending == null, dusk: this.evening !== null });
      this.systems.push(this.voice);
      this.endFx = new EndingFxSystem({ // beta stage 11: the endings' effects, drawn after the scene's frame and the story's props
        view: this.ui.root.ownerDocument ? new EndingFxView(this.ui.root) : null, audio: this.audio, sceneTime: () => this.cutscene.sceneTime(),
        walls: new FlatWalls(this.maze), flatDay: () => flatDay(this.betaLog.dev, this.clock.timePoint(), this.story.climbKept), player: this.player,
      });
      this.systems.push(this.endFx);
      this.voice.duskExtra = (day) => ({ sunset3: sunsetThirdToday(this.betaLog.dev, day), ...this.cast.duskExtra(day) }); // beta 05 → 03: the bench's dusk line; 04 → 03: tonight's cut and the warning
      this.voice.nameOf = (s) => this.husks.spoken(s) ?? defaultNameOf(s); // beta 06 → 03: a Husk is its plate until its name is learned
      // ---- stage 7: the box's keypad, before the story that opens it ----
      // It takes the keyboard, so every key and touch is let go of and the mouse freed as it opens, and again as it closes,
      // which takes the pointer back. Step away is Escape too, a press the browser
      // may refuse the lock on; the run then waits on "Click to resume", as after any lost lock, and that click takes it.
      const panelControls = {
        release: () => {
          this.input.releaseAll();
          this.ui.touchSource.release();
          this.control.freeLock();
        },
        relock: () => {
          this.input.releaseAll();
          this.ui.touchSource.release();
          this.control.requestLock();
        },
      };
      this.keypad = new KeypadPrompt(() => new BoxKeypad(this.opts.uiRoot), panelControls);
      // Beta stage 09: the grey zone, before the story, whose use takes every story use (the grey's Sit is greySit).
      this.grey = new GreySystem({
        ...panelControls, notify, chime: () => this.audio.pickup(),
        arcade: this.ui.root.ownerDocument
          ? (id, owned, win, leave) => openGreyGame(this.opts.uiRoot, id, owned, win, leave, this.audio, opts.speech)
          : undefined,
        player: this.player, timePoint: () => this.clock.timePoint(), story: this.story, eye: () => this.view.camera.position,
        log: (kind, subject, place) => this.betaLog.logEvent(kind, subject, place), reachEnding: (id, site) => this.reachEnding(id, site),
        look: new GreyView(this.view.scene, undefined, () => this.cutscene.playingId === 'end.out' ? this.cutscene.sceneTime() : null),
      });
      this.systems.push(this.grey);
      const coach = new GuideCoach();
      const repeat = reachedCount(opts.hooks.book()) > 0;
      this.ui.journal.fieldReport = () => fieldReport(this.people, this.betaLog.dev, this.clock.timePoint(),
        this.lift.run.followers, repeat, this.husks.learned);
      this.ui.beta = { // beta 15b: the HUD's beta part (the Today card's TODO, the grey zone, page 7)
        coach: (g, tp, touch, below, checklist) => {
          const cell = worldToCell(this.player.x, this.player.z);
          return coach.run(g, tp, {
            world: this.world, player: this.player, dev: this.betaLog.dev, people: this.people, story: this.story,
            poses: this.peopleSystem.poses, hud: this.ui.storyView.hud, lift: this.lift.run, learned: this.husks.learned,
            pages: this.run.pages, journal: this.ui.journal.isOpen, pin: this.ui.journal.mapPin, clue: pinnedClue(),
            idle: this.testStart.begun ? 0 : NO_RESPONSE_AFTER - this.testStart.left, replay: repeat && replay.quick, touch, below,
            wall: this.storySystem.rules().perch ? 'face' : this.story.climb.up ? 'top' : null,
            zone: cell >= 0 ? this.ui.journal.chart?.zones[sectorOfCell(cell)] : undefined,
          }, checklist);
        },
        underground: () => ({ dev: this.betaLog.dev, lift: this.lift.run, extra: this.story.husks.extra }),
        checklist: (tp) => this.cast.todos.checklist(tp),
        todo: (day) => betaTodo(this.betaLog.dev, day, this.story.idles), inGrey: () => this.grey.inside, pageSeven: () => this.story.lift.door && this.story.name !== null,
      };
      // Beta stage 13: your room (its shelves' keepsakes, their close-up, the logs put down), before the story.
      this.room = new RoomSystem({
        player: this.player, story: this.story, kv: opts.kv, eye: () => this.view.camera.position,
        look: roomLook(this.view.scene, () => this.view.camera), log: (kind, subject) => this.betaLog.logEvent(kind, subject),
        closeUp: () => (this.ui.root.ownerDocument ? new KeepsakeCloseUp(this.opts.uiRoot, this.ui.root) : null),
        release: () => {
          this.input.releaseAll();
          this.ui.touchSource.release();
          this.control.freeLock();
        },
        relock: () => this.control.requestLock(),
      });
      this.systems.push(this.room);
      // Beta stage 07: the lift, before the story that shares its run (makeBeats) and opens its panels.
      const release = (): void => {
        this.input.releaseAll();
        this.ui.touchSource.release();
      };
      this.lift = new LiftSystem({
        story: this.story, run: this.run, timePoint: () => this.clock.timePoint(), dev: () => this.betaLog.dev, log: this.betaLog, ring: this.husks,
        terminal: () => new ScriptTerminal(this.opts.uiRoot), console: () => new DevConsole(this.opts.uiRoot),
        release: () => {
          release();
          this.control.freeLock();
        },
        relock: () => {
          release();
          this.control.requestLock();
        },
        plate: this.ui.root.ownerDocument ? new CutPlate(this.ui.root) : null, pageSeven: this.ui.journal, // none on a test's stand-in root
        readingPages: () => this.ui.journal.isOpen && this.ui.journal.tab === 'pages', learn: (source) => void this.husks.learn(source),
      });
      this.systems.push(this.lift);
      this.axe = new AxeSwingSystem({ // beta 15e: the axe swung at a Husk (§8.2), asked before the story
        held: () => this.lift.axe() !== null, player: this.player, night: this.night, speak: (id, text) => this.husks.speak(id, text),
        swing: (at) => this.audio.story('swing', at), hit: (at) => this.audio.tool('chop', at),
        blocked: () => this.cutscene.filming() || this.ui.journal.isOpen || this.husks.ringOpen,
      });
      this.heldThings.axeSwing = this.axe; // the axe in your fist while you swing it (render/held)
      this.systems.push(this.axe);
      this.remy = new RemySystem({ roster: () => this.cast.roster, timePoint: () => this.clock.timePoint() }, this.view.scene, opts.characters, this.ui.nameTags.root); // beta 15e
      this.systems.push(this.remy);
      // The story, after the cutscenes and Phase 3's runner system, whose hooks it sets as it is built.
      this.storySystem = new StorySystem({
        seed: this.seed, world: this.world, clock: this.clock, run: this.run, player: this.player, people: this.peopleSystem, runner: this.runner,
        runnerSys: this.runnerSystem, night: this.night, doors: this.doors, ui: this.ui, audio: this.audio, cutscene: this.cutscene, kit: this.view, voice: this.voice,
        props: { apply: showProps, dispose: () => storyProps.dispose() },
        liftAction: event => this.liftActions.start(event),
        touch: () => this.control.touch,
        rewriteStart: () => this.rewriteStart(), takePage: (page, toast) => this.takePage(page, toast),
        book: () => opts.hooks.book(), reachEnding: (id, site) => this.reachEnding(id, site), caught: () => this.act({ kind: 'catch' }),
        movieSeen: (id) => opts.hooks.onMovieSeen?.(id),
        // A Husk shot at the exit: the session's book hears whose it was, and the journal is handed the book as it now stands.
        freed: (who) => {
          opts.hooks.onFreed?.(who);
          this.ui.journal.setEndings(opts.hooks.book());
        },
        // Stage 6: a root wall set alight (the breaks are built below, before the first step), the exit's twenty stood
        // and sunk, and the short cut to black over a person shot.
        ignite: (id) => this.breaks.ignite(id, false),
        husks: (list) => {
          this.night.clear();
          this.night.standAll(list);
        },
        huskDown: (id) => this.night.stand(id, null),
        // With no fade out the veil starts black (Blackout.start): what the cue places in this step is never on show (NG-3).
        cut: (atOnce) => {
          this.cutscene.unsay(); // a line being said goes with the picture: a person shot says no more
          void this.ui.blackout.start(atOnce ? 0 : CUT_FADE, () => {}, null);
        },
        // Stage 7: the box's keypad.
        keypad: this.keypad,
        // Beta stage 05: the dev's memory for the climb ladder and the sunset, its log, and a fall's OUT OF BOUNDS.
        dev: () => this.betaLog.dev,
        heard: this.heard, working: () => this.duties.runner.run !== null,
        log: (kind, subject, place, n) => this.betaLog.logEvent(kind, subject, place, n),
        oob: () => {
          this.cutscene.unsay();
          void this.ui.blackout.start(0, () => {}, CLIMB_UI.oob);
        },
        learn: (source) => void this.husks.learn(source), // beta stage 06: a Husk's name learned
        lift: this.lift, arrive: (id) => void this.cast.arrive(id), // beta stage 07: the terminal, the console, one restored
      }, this.story, makeBeats(this.lift.run, this.pieceRun));
      // Beta stage 08: the world's edits (holes, doors, seals, the pink stretch) on the run before the story reads its walls.
      this.worldSys = new WorldSystem({
        world: this.world, seed: this.seed, run: this.run, story: this.story, dev: () => this.betaLog.dev, log: this.betaLog, player: this.player,
        setWalls: (tp) => this.night.setWalls(wallsAt(this.world, tp, this.run)), raid: () => this.husks.raid(),
        written: () => this.story.lift.door, // beta 07 → 08: Write Yourself's door in the `// TODO` cell
        flat: () => this.endFx?.flat === true, // beta stage 11: No Walls' flat day
        pieces: (tp) => (tp.day >= 2 ? fixedEdits(this.world, this.betaLog.dev) : NO_PIECE_EDITS), // S20: the set pieces' doorways and fixes
        live: () => this.pieceRun, // S20: the Two Doors' live seal
        enterGrey: (how, cell, dir) => this.grey.enterGrey(fromOpening(cell, dir, how)), // beta 08 → 09: out through the outer wall
        view: { looks: new WorldLooksView(this.maze, this.view.scene), timePoint: () => this.clock.timePoint(), seconds: () => this.viewSeconds },
      });
      this.systems.push(this.worldSys, this.storySystem);
      // Beta stage 04: the roster, after the story, whose absent hook it wraps.
      this.cast = new CastSystem({
        people: this.people, sim: this.peopleSystem.sim, registry: this.betaLog.registry, timePoint: () => this.clock.timePoint(),
        testCount: () => this.ui.storyView.hud?.testCount,
        log: this.betaLog, heard: this.heard, world: this.world, husks: () => this.night.husks, idles: () => this.story.idles, reachEnding: (id) => this.reachEnding(id),
        faceless: (ids) => this.peopleSystem.setFaceless(ids), notify: (text) => this.ui.notify(text),
        nextNight: () => this.runnerSystem.knowledge(this.clock.timePoint()).board.next,
        say: (id, text) => this.voice.sayCue(id, text), // beta 15a: S8.2's replies, spoken
        learn: (source) => void this.husks.learn(source), // beta 15a: Tamsin's and Dace's names (§8.5)
      });
      this.peopleSystem.beta = this.cast.talk; // the cast's lines, names and "Don't move tonight." in talks
      this.systems.push(this.cast);
      // Beta stage 10: the delete tool, after the cast, whose roster a deletion changes.
      this.tool = new ToolSystem({
        tool: this.story.tool, people: this.people, player: this.player, timePoint: () => this.clock.timePoint(), night: this.night,
        ownerOf: (id) => this.husks.ownerOf(id), poses: () => this.peopleSystem.poses, isUnnamed: (id) => this.cast.isUnnamed(id),
        sleepers: () => sleepersInSight(this.player.x, this.player.z, this.story.husks.extra, this.people.story.flags, this.clock.timePoint()), // beta 15e
        log: (kind, subject) => this.betaLog.logEvent(kind, subject), rosterChanged: () => this.cast.refresh(),
        sound: (at) => this.audio.story('shot', at), reachEnding: (id) => this.reachEnding(id), uiRoot: this.ui.root, touch: () => this.control.touch,
        notify: (text) => this.ui.notify(text),
        ring: () => {
          const { position: at, quaternion } = this.view.camera, to = this.ringTo.set(0, 0, -1).applyQuaternion(quaternion);
          return { x: at.x, y: at.y, z: at.z, dx: to.x, dy: to.y, dz: to.z };
        },
        blocked: () => this.cutscene.filming() || this.systems.some((s) => s.holding?.() ?? false) || this.ui.journal.isOpen || this.ui.board.isOpen
          || this.ui.missionBoard.isOpen || this.husks.ringOpen || this.keypad.isOpen || this.storySystem.rules().armed,
      });
      this.systems.push(this.tool);
      this.loadWindow = new LoadWindow({
        broken: opts.broken ?? null, kv, slot, seed: this.seed, player: this.player, sealed: this.world.base.sealed,
        learn: (source) => void this.husks.learn(source), reachEnding: (id) => this.reachEnding(id), boardOpen: () => this.ui.missionBoard.isOpen,
        pin: (slips) => void (this.cast.pinned = slips),
      });
      this.systems.push(this.loadWindow);
      // Resolve the cast’s TODOs before the narrator judges missed deadlines on this same frame.
      // The live narrator (S19, the spoken dev's test branch): the dev talking while you play, through the voice above.
      const narrator = new LiveNarrator({
        seed: this.seed, log: this.betaLog, voice: this.voice, player: this.player, busy: () => this.taken(),
        todos: (day) => [...dayTodos(day), ...extraTodos(this.betaLog.dev, day, this.story.idles)],
        nameOf: (s) => this.husks.spoken(s) ?? defaultNameOf(s),
        // On a wall or its top nobody is standing about: `Standing still again` came to someone hanging by their hands.
        working: () => this.duties.runner.run !== null || !!this.storySystem.rules().perch || !!this.storySystem.rules().top,
        pieceActive: () => this.pieceRun.active !== null, // S20: a set piece has the floor
        inCamp: () => !this.story.climb.up && isYard(worldToCell(this.player.x, this.player.z)),
      });
      this.voice.awaitingAnswer = () => narrator.awaitingAnswer;
      this.systems.push(narrator);
      // Beta stage 12: the last nights and the Stay and Dev endings. It steps before the duties and the story, whose
      // board and `story` uses it may take first (night 7's talk, the walks out, the editor's desk).
      const relock = (): void => {
        this.input.releaseAll();
        this.ui.touchSource.release();
        this.control.requestLock();
      };
      let editor: EditorPanel | null = null, talk: NightTalkPanel | null = null;
      this.lastNights = new LastNights({
        world: this.world, people: this.people, player: this.player, timePoint: () => this.clock.timePoint(), dev: () => this.betaLog.dev,
        logEvent: (kind, subject, place, n) => this.betaLog.logEvent(kind, subject, place, n), book: () => opts.hooks.book(), heard: this.heard,
        say: (id, text) => this.voice.sayCue(id, text), reachEnding: (id, site) => this.reachEnding(id, site),
        screens: new EndingScreens(this.ui.root, () => this.lastNights.facts(this.story.name)),
        editor: () => (editor ??= new EditorPanel(this.opts.uiRoot)), talk: () => (talk ??= new NightTalkPanel(this.opts.uiRoot)),
        release: () => {
          this.input.releaseAll();
          this.ui.touchSource.release();
          this.control.freeLock();
        },
        relock, freeze: (on) => void (this.peopleSystem.frozen = on),
        standHusks: (list) => {
          this.night.clear();
          this.night.standAll(list);
        },
        broken: opts.broken ?? null, filming: () => this.cutscene.filming(),
        // A Week Late's sealed door: open from the first frame, with no toast (doors.corePose: no opening time).
        openCoreDoor: () => {
          if (this.run.coreDoorOpen) return;
          this.run.coreDoorOpen = true;
          this.night.setWalls(wallsAt(this.world, this.clock.timePoint(), this.run));
        },
        closePanels: () => {
          editor?.dispose();
          talk?.dispose();
        },
      });
      this.systems.splice(this.systems.indexOf(this.duties), 0, this.lastNights);
      this.betaLog.buildPlan = (day, build) => this.lastNights.plan(day, build);
      this.voice.buildCallFor = (day) => this.lastNights.callFor(day);
      this.cast.onPicked = (choice) => this.lastNights.picked(choice);
      // Beta stage 05: the finished walls raised, the spikes and air wall round you while up, the dev's floating notes.
      this.systems.push(new ClimbLooks({
        scene: this.view.scene, world: this.world, seed: this.seed, maze: this.maze, player: this.player, story: this.story,
        dev: () => this.betaLog.dev, rules: () => this.storySystem.rules(), book: () => opts.hooks.book(), filming: () => this.cutscene.filming(),
      }));
      // On foot in the maze (S22): the notes on its walls, and what the walk comes to that the dev may remark on.
      this.systems.push(new MazeWalk({
        scene: this.view.scene, world: this.world, player: this.player, walls: () => this.night.walls, dev: () => this.betaLog.dev, heard: this.heard,
        log: (kind, subject, place) => this.betaLog.logEvent(kind, subject, place), notice: (trigger, subject) => narrator.notice(trigger, subject),
        hidden: () => this.night.hiddenIn >= 0, husks: () => this.night.husks,
        away: () => this.taken() || this.story.climb.up != null || !!this.storySystem.rules().perch || this.truck?.seated === true
          || this.duties.runner.run !== null || isBelow(this.player.x, this.player.z) || this.airborne,
      }));
      this.systems.push(new ChalkTrail(this.view.scene, () => this.ui.storyView?.hud, () => { // S23: Kit's chalk to the first name
        // "I never gave her any chalk": at her first arrow, not at the first of her words on a wall, on the way home (blind play, round 7).
        if (!this.heard.has(REPLIES['live.kit.chalk'])) narrator.notice('note', 'kit');
        if (!hasFlag(this.people, CHALK_SEEN)) setFlag(this.people, CHALK_SEEN, this.clock.timePoint().day); // from now on she can be asked about them
      }));
      // The glow (spec 7.2), each drawn frame: the green bodies, the roots, the HUD's line, the map marks and its sound.
      // It draws the night's Husks, and the exit's stand clears those and stands its own (NightFlow.standAll), which the
      // glow cannot draw: so, as while a scene films, none shows from the stand's cue to the run's end, whether or not
      // one of them still stands (RN-6; NightFlow.standUp, under which no night rises either).
      this.systems.push(new GlowFlow({
        seed: this.seed, timePoint: () => this.clock.timePoint(), husks: () => this.night.husks, extra: () => this.story.husks.extra, layer: glowLayer, ivy: this.maze.ivy,
        eye: () => this.view.camera.position, ui: this.ui, audio: this.audio, hasMap: () => hasMap(this.runner), seconds: () => this.viewSeconds,
        filming: () => this.cutscene.filming() || this.night.standUp,
      }));
      // Breaking things (spec 11.1), after the story: its pieces, chips and fire are in the scene for the last compile.
      this.breaks = new BreakSystem({
        seed: this.seed, world: this.world, scene: this.view.scene, people: this.people, player: this.player, crowd: this.peopleSystem,
        timePoint: () => this.clock.timePoint(),
        doorShown: (prop, broken) => this.base.houses.setBroken(prop, broken),
        doorOpen: (prop) => this.base.houses.doorOpen(prop),
        brand: { count: () => this.story.items.swings, spend: () => void (this.story.items.swings = Math.max(0, this.story.items.swings - 1)) },
        remembers: (id) => (id === 'bram' || id === 'cass') && remembers(this.people.story.flags, id),
        audio: this.audio, notify, journalOpen,
        roots: rootBreakables(this.world), // stage 6: the root walls by the sealed zone, set alight only by the story
        onBroken: (piece, by) => this.betaLog.broken(piece, by),
        axe: () => this.lift.axe(), // unseen by the cast
        toolStroke: () => this.liftActions.start({ action: 'work' }),
        inBase: (id) => this.cast.inBase(id), // beta 15a: Ewan mends only in the base
        strikesScale: (kind) => (kind === 'house' ? doorStrength(this.betaLog.dev) : 1), // beta 15d: P10
        doorsFixed: (day) => doorsFixedOn(this.betaLog.dev, day),
      });
      this.systems.push(this.breaks);
      // The Missions tab's pins go to the story block; the duty board's Close button takes the mouse back
      // in that click (a refusal lands on "Click to resume", as a lost lock does). E and Esc are update's.
      const pin = (id: PinId): void => this.storySystem.pin(id);
      this.ui.journal.onPin = pin;
      this.cast.wireBoard(this.ui.missionBoard); // beta stage 04: the duty board's cuts, messages and night-6 pick
      this.ui.nameTags.nameOf = (id) => this.cast.nameOf(id); // the unnamed character's "Unnamed"
      this.ui.nameTags.headOf = (id, out) => this.peopleSystem.view.headAt(id, out);
      this.ui.missionBoard.onClose = () => this.control.requestLock();

      // The map pen: a Continue brings back the slot's marks, and each finished stroke is saved (RunControl gives the
      // mouse back when the pen is done).
      const journal = this.ui.journal;
      journal.survey = () => ({ dev: this.betaLog.dev, people: this.people, story: this.story, pieces: this.pieceRun, pink: this.worldSys.pinkZone() });
      journal.setMarks(opts.reload?.marks ?? (opts.save ? loadSlotMarks(kv, slot, this.seed) : []));
      journal.onMarksChanged = (strokes) => {
        saveSlotMarks(this.opts.kv, this.opts.slot, this.seed, strokes);
      };
      this.debug = debugRequested(location.search) ? this.createDebug(this.ui.root) : null;
      journal.setEndings(opts.hooks.book());
      journal.bookExtras = () => ({
        names: this.husks.learned, deleted: this.story.tool.deleted.map((d) => d.who),
        progress: routeProgress({ tp: this.clock.timePoint(), dev: this.betaLog.dev, story: this.story, flags: this.people.story.flags,
          roster: this.cast.roster, pages: this.run.pages, begun: this.testStart.begun }),
      });
      const dusk = this.evening !== null && opts.reload?.ending === null; // the chase's evening, after a catch: its tip, time to read it
      if (opts.reload) this.ui.blackout.start(0, () => {}, reloadCaption(opts.reload, dusk ? Math.max(1, catchesOn(save!)) : 0, this.evening?.cycle), dusk ? { then: { after: TIP_HOLD, work: () => {} } } : {});
      else if (opts.opening && !replay.quick && this.ui.blackout.start(0, () => {}, '', { then: { after: OPEN_HOLD, work: () => {} }, waitWhile: () => this.voice.typingOpening })) {
        this.voice.opening(); // typed over the black, which waits for the line's last character
      }
      // The ending's card over the black (beta spec §17.10; its keepsake the first time only); the run is held until it
      // goes, and its button takes the mouse back (the session asks for no lock under it: reloadCard).
      const card = reloadCard(opts.reload?.ending, reachedCount(opts.hooks.book()));
      if (card) this.ui.endingCard.show(card, () => this.control.requestLock(), opts.reload?.credits ?? null);
      this.warnIfRefused(stored); // blocked storage refuses even the start save: say so from the first frame
      // ---- stage 9: the truck, the last system, in the scene (her posts hidden) for the last compile ----
      // She rams through the breaks, lures through the night, and her gate trap's death is a catch: ending 10 (spec 11.2).
      // Her walls are this step's own: the clock's time, the core door and the held gates, as the player's are.
      this.truck = new TruckSystem({
        world: this.world, scene: this.view.scene, people: this.people, player: this.player, crowd: this.peopleSystem,
        timePoint: () => this.clock.timePoint(),
        boxes: () => liveBoxSource(this.world, this.clock.timePoint(), this.doors.corePose(), this.held, this.run.edits),
        ram: (x, z, r) => this.breaks.ram(x, z, r),
        lure: (x, z, r) => this.night.lure(x, z, r, false),
        die: () => {
          if (!this.exitWon) this.act({ kind: 'catch' }); // as a Husk's touch: a won exit is never lost to it (GM-9)
        },
        say: (who, text) => this.cutscene.say(who, text),
        notify, touch: this.ui.touchSource, audio: this.audio, journalOpen, onBump: () => this.betaLog.bump(),
        topSpeed: () => truckTop(this.betaLog.dev), // beta 15d: P11
      });
      this.systems.push(this.truck);
      this.peopleSystem.view.truck = this.truck.pose;
      this.peopleSystem.view.soilDust = this.footDust;
      // Again, now every system is built: the beds, the goats and the cage came after the early compile, which overlaps
      // the GPU's compile with the rest of the build. The programs already built are found again, so this builds only
      // what came late, whether the people's kit is in, late or failed (its own compile comes only with the kit).
      void this.compileAll();
      if (profileRequested(location.search)) {
        this.stats = new FrameStats(5000);
        this.profile = new ProfilePanel(this.ui.root, this.stats);
      } else {
        this.stats = import.meta.env.DEV ? new FrameStats(1000) : null;
        this.profile = null;
      }
    } catch (e) {
      try {
        freeAll([
          () => this.input?.dispose(),
          () => this.liftHand?.dispose(),
          () => this.control?.dispose(),
          () => this.peopleSystem?.dispose(),
          () => {
            this.dropProps();
            this.heldThings?.root.removeFromParent();
            this.heldThings?.dispose(); // done: a props file landing later builds nothing
          },
          () => this.ui?.dispose(),
          () => {
            this.trail?.root.removeFromParent();
            this.trail?.dispose();
          },
          () => {
            this.you?.removeFromParent();
            this.you?.dispose(); // done: its kit landing later builds nothing
          },
          () => this.view.dispose(),
        ]);
      } catch {
        // the build's own error is the one startFailed reports
      }
      throw e;
    }
  }

  /**
   * The run's latest save as this session built it: the one it started from (a New Game's start save, a Continue's,
   * a reload's), then each dawn's, whether or not storage took it. A death reloads from it; Export save downloads it.
   * The dev's memory is the run's as it stands now, so a rollback never forgets what the dev saw (beta stage 02).
   */
  get lastSave(): SaveData {
    return { ...this.latest, dev: this.betaLog.save() };
  }

  /** Whether a catch on `day`'s night goes back to that evening: the chase's, and any the first name can be called on (story/lostName). */
  private replays(day: number): boolean {
    return day === CHASE_NIGHT || lostStage(this.world, this.people, day, false) === 'call';
  }

  /** What a rollback goes back to: the last save, or for a catch on such a night (replays) that evening. */
  private get backTo(): SaveData {
    return this.reached === null && this.evening ? this.evening : this.lastSave;
  }

  /** Whether this run has said storage refused a save (M5); a death's reload carries it (DeathReload.saveWarned). */
  get saveWarned(): boolean {
    return this.saveWarning.given;
  }

  /** The run's first refused save puts up a toast pointing to Export save (M5); any other save says nothing. */
  private warnIfRefused(stored: boolean): void {
    const toast = this.saveWarning.after(stored);
    if (toast) this.ui.notify(toast);
  }

  start(): void {
    if (this.raf) return;
    this.input.flush(); // nothing pressed before the start fires after it
    this.last = -1;
    this.raf = requestAnimationFrame(this.frame);
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.stats?.pause();
    FOLIAGE_SEE.uSee.value = 0; // no fade left for what draws next (the graphics test, the title, a bench) (R32, re-review 3)
  }

  /** Turns touch mode on or off, mid-run too (RunControl.setTouch). */
  setTouch(on: boolean): void {
    this.control.setTouch(on);
  }

  /** The rotate card went up (true) or down (RunControl.setUpright). */
  setUpright(on: boolean): void {
    this.control.setUpright(on);
  }

  /** Takes the run's input back; call from a click or tap (RunControl.requestLock). */
  requestLock(): void {
    this.control.requestLock();
  }

  /**
   * Stops the run and frees all it made: listeners, its UI layer, the scene's GPU resources and its sounds. The input
   * and the pointer control go first, so nothing reaches a half-freed run; then the systems, the last added first (one
   * may lean on those before it); then the rest. Every part is freed even if one before it throws (freeAll).
   */
  dispose(): void {
    freeAll([
      () => this.stop(),
      () => this.input.dispose(),
      () => this.liftHand.dispose(),
      () => this.control.dispose(),
      ...[...this.systems].reverse().map((s) => () => s.dispose()),
      () => this.night.reset(),
      () => this.night.dispose(), // the Husks' herd out of the scene before view.dispose frees what is left in it
      () => centreGrassOn(null), // the grass round the camera again: no place of this run's is left named
      () => this.soundscape.stop(),
      () => this.opts.music.stop(),
      () => this.debug?.dispose(),
      () => this.profile?.dispose(),
      () => this.keypad.dispose(), // stage 7: the pad, if it was ever opened
      () => this.ui.dispose(),
      () => {
        // Out of the scene first, so the scene's own disposal never meets the trail's freed buffers.
        this.trail.root.removeFromParent();
        this.trail.dispose();
      },
      () => {
        // Out of the scene first, as the people's figures: the scene's disposal would free the kit's shared buffers.
        this.you.removeFromParent();
        this.you.dispose();
      },
      () => {
        // Out of the scene first too: the scene's disposal would free the props' geometries and the atlas, which the
        // session keeps for the next run. A props file landing later builds nothing.
        this.dropProps();
        this.heldThings.root.removeFromParent();
        this.heldThings.dispose();
      },
      () => this.view.dispose(),
      () => disposeObjects(...this.pageProps), // taken pages are no longer in the scene
    ]);
  }

  /**
   * The props listener for `run`, holding it only weakly. Made in a static method, apart from the constructor's scope: a
   * closure made there shares that scope's context, which holds the run itself, and the session's listener list would
   * keep every run ever started alive.
   */
  /** A house door's sound on `audio`, made apart from the constructor's scope (as propsTo is), so it holds the audio alone. */
  private static doorSound(audio: Game['audio']): (open: boolean, x: number, z: number) => void {
    return (open, x, z) => audio.door?.(open, { x, z });
  }

  private static propsTo(run: WeakRef<Game>): (props: Props, atlas: PropsAtlas) => void {
    return (props, atlas) => run.deref()?.propsArrived(props, atlas);
  }

  /**
   * The props file is in (onProps): the fields' crops, the food and the goats swap their placeholders for the models it
   * holds (base detail part 5), and the tools in hand are built on it, held until the compile it asks for has run. The one
   * compile builds the programs of all of it.
   */
  private propsArrived(props: Props, atlas: PropsAtlas): void {
    // The rooms' things: the file's models where it has them, else their code-built placeholders (render/base/houseView).
    this.base.houses.furnish(props.geometry, atlas.material);
    this.duties.beds.useProps(props, atlas);
    this.life.food.useProps(props, atlas);
    this.life.goats.useProps(props, atlas); // the rigged goat, skinned from its bones' texture
    if (!this.heldThings.arrive(props, atlas)) {
      void this.compileAll(); // the crops' and the food's models, if any came
      return;
    }
    let compiled!: (done: PromiseLike<unknown>) => void;
    this.heldThings.holdUntil(new Promise<unknown>((settle) => (compiled = settle)));
    this.view.scene.add(this.heldThings.root);
    compiled(this.compileAll());
  }

  private readonly frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    const elapsed = this.last < 0 ? 0 : (now - this.last) / 1000;
    this.last = now;
    if (this.bodyFrom < 0) this.bodyFrom = now;
    else if (!this.bodyLate && now - this.bodyFrom >= COMPILE_DEADLINE_MS) this.bodyLate = true;
    const workStart = performance.now();
    this.feet.clear();

    const paused = this.control.checkPause();
    const held = viewHeld(paused);
    const due = this.control.drawDue(now, held);
    // A paused frame still draws, but no time passes for anything that plays: logic, animation and sound timers.
    const dt = paused ? 0 : clampDt(elapsed);
    this.viewSeconds += dt;
    this.played += paused ? 0 : elapsed;
    this.update(dt, paused, due);
    if (!this.raf) return; // a death handed the session a reload, which disposed this run
    // The frame's real seconds, which a talk's partner animates by, unless the view holds still (the pause menu).
    const realDt = held ? 0 : clampDt(elapsed);
    // A frame drawn animates by the seconds since the last one drawn, at most one frame's (clampDt); a held view by none,
    // and what it held is dropped, so the first frame after does not jump.
    this.drawDt = held ? 0 : this.drawDt + dt;
    this.drawRealDt = held ? 0 : this.drawRealDt + realDt;
    this.hudDt += clampDt(elapsed);
    let drawMs: number | null = null;
    if (due) {
      const start = this.stats ? performance.now() : 0;
      if (this.firstDrawn < 0) this.firstDrawn = now;
      this.keepQuality(this.played); // keep-smooth judges the frames drawn, not those the frame-rate limit skips
      this.played = this.workMs = 0;
      const drawn = this.draw(clampDt(this.drawDt), clampDt(this.drawRealDt), paused !== null);
      if (this.stats && drawn) drawMs = performance.now() - start;
      this.drawDt = this.drawRealDt = 0;
    }
    const tp = this.clock.timePoint();
    if (due) {
      this.ui.updateHud(tp, this.hudDt);
      this.hudDt = 0;
    }
    // Not `paused`: read before update, it misses the frame that ends the run.
    if (this.run.status === 'playing' && (due || !held)) {
      const sound = this.sound; // after draw: its applyPoses lists the pieces moving as of the last frame drawn
      sound.dt = dt;
      sound.tp = tp;
      sound.hidden = this.night.hiddenIn >= 0;
      sound.silentSteps = this.ui.blackout.active || this.doors.escaping || this.truck.seated || this.flight !== null; // stage 9: no footsteps from the seat; none in the air
      sound.view = this.you.figure !== null ? 'third' : 'first'; // your body shown at the last frame drawn: your steps are its feet's
      sound.stride = dt ? this.motion.distance : 0;
      sound.land = dt && this.motion.landed && (this.flightY0 === 0 || this.storySystem.rules().top)
        ? this.flightY0 > 0 ? 'stone' : 'ground' : undefined;
      this.soundscape.update(sound);
      this.life.footsteps(this.feet, this.player, realDt); // on the real seconds the people are stepped by
      if (due) this.updateMusic(tp);
    }
    this.armMusicLater(now);
    if (due) this.debug?.update(now, tp, this.player, this.timeScale, this.run.pages, this.night, this.run);

    const workMs = performance.now() - workStart;
    if (!paused) this.workMs += workMs;
    if (this.stats) {
      const r = this.view.renderer;
      if (held || r.domElement.ownerDocument.hidden || (due && drawMs === null)) return this.stats.pause();
      const s = this.stats.record(now, workMs, drawMs, r.info.render);
      if (s) {
        this.profile?.sample(s, this.opts.graphics, r.domElement, this.control.touch, paused ?? tp.phase);
        if (import.meta.env.DEV) console.log(
          `[shiftwall] ${s.fps} fps | ${s.callbackHz} callbacks/s | p95 ${s.p95Ms} ms | ${s.busyPercent}% busy | ` +
          `${s.drawMs} ms draw, ${s.otherMs} ms other | ${s.calls} draws, ${s.triangles} tris`,
        );
      }
    }
  };

  /**
   * The music director's frame (audio/musicDirector): the audio clock, the time, the place by the cell stood in (the Yard
   * is the base, as the story's own test has it: storyHost's buildCtx), the zone of that cell, and whether a talk or a
   * scene holds the run, which the director ducks the music under.
   */
  private updateMusic(tp: TimePoint): void {
    const f = this.musicFrame, cell = worldToCell(this.player.x, this.player.z);
    f.now = this.audio.now();
    f.tp = tp;
    f.place = cell >= 0 && isYard(cell) ? 'base' : 'maze';
    f.zone = sectorOfCell(cell);
    f.talking = this.peopleSystem.talkingTo !== null;
    f.cutscene = this.cutscene.playingId !== null;
    this.opts.music.update(f);
  }

  /**
   * From MUSIC_ARM_AFTER s after the run's first frame drawn, asks the session to let the base music's pieces load (and
   * so lift the hold the run's start put on them), each frame until it says to stop (it waits for the sound's graph:
   * ruling R24), then never again.
   */
  private armMusicLater(now: number): void {
    if (this.armSettled || this.firstDrawn < 0 || now - this.firstDrawn < MUSIC_ARM_AFTER * 1000) return;
    this.armSettled = this.opts.armMusic();
  }

  /** The old graphics tier the values in force draw like (legacyTier), for what still goes by tiers (the people's figures). */
  private graphicsTier(): Tier {
    return legacyTier(this.opts.graphics.effective());
  }

  /**
   * Feeds keep-smooth (GraphicsController.frame) a frame drawn, `played` seconds of play after the one drawn before it
   * (0 while paused, which it does not count); the controller applies what it decides to the view. Shadows turned on or
   * off change every lit shader.
   */
  private keepQuality(played: number): void {
    if (this.opts.graphics.frame(played, this.workMs)) void this.compileAll();
  }

  /**
   * Compiles every material in the scene, the Husks' and the veil's too, so nightfall and the first hide never stall
   * on a shader compile, without waiting on each shader where the browser can (compileAsync). Settles once the shaders
   * are ready: the people show their figures only then (PeopleSystem).
   */
  private compileAll(): Promise<unknown> {
    return this.night.warmUp(() => this.view.compile());
  }

  private update(dt: number, paused: PauseReason | null, due: boolean): void {
    this.walking = false; // until a step of play walks
    this.input.filming = this.cutscene.filming(); // the mouse looks nowhere in a scene
    const input = this.input.poll(); // polled while paused too, so nothing queues up for the resume
    this.frameInput = input;
    if (this.opts.settings.invertY) input.lookDY = -input.lookDY;
    this.husks.steal(input); // beta stage 06: the call ring, open, takes the mouse's travel and the view holds still
    // E or Esc puts the mission board away, as Done and M end the map pen, and takes the mouse back: the board holds the
    // run, so this is heard paused, and the press goes no further. In touch mode Pause does it: it is the one control
    // left up under the board (controlsShown's 'board' set; Use is away), beside its own Close and a tap off the sheet.
    if (this.ui.missionBoard.isOpen && (input.interact || input.pause)) {
      this.ui.missionBoard.close();
      this.control.requestLock();
      input.interact = input.pause = false;
    }
    // Esc shuts the journal while it has the mouse (RunControl.reading), which takes the lock back: nothing is paused.
    if (!paused && this.control.reading && this.ui.journal.isOpen && input.pause) {
      this.ui.journal.close();
      input.pause = false;
    }
    // In touch mode Pause (or Esc) lets go, as Esc frees the pointer lock on a desktop; the next frame pauses. Not in a
    // scene, where Esc held is the skip.
    if (pauseKeyLetsGo(this.control.touch, paused) && input.pause) this.control.disengage('pause');
    if (!paused && input.pause && pad.active && !this.control.touch) this.control.freeLock();
    this.ui.use = null;
    if (paused) {
      this.motion.hold();
      if (this.movieBlack) {
        // An ending's movie is over (GM-5): the ending goes on now, under whatever holds the run. Esc, held to skip the
        // movie, has freed the pointer, and the pause menu's Quit must not find the ending still to come.
        this.ui.blackout.step(0);
        return;
      }
      if (this.ui.exitPanel.isOpen) this.ui.overlayKeys(input); // E or Esc still closes the exit panel
      // A lost pointer lock (Esc on a desktop) or the Pause button puts the Chart House board away: the pause menu
      // never sits over it.
      if (paused === 'focus') this.ui.board.close();
      this.ui.holdMap(paused === 'scene'); // a scene puts the board away and hides the mini map at once
      return;
    }
    // ---- stage 10: below the roots ----
    // Whether the player stands in the burrow as this step starts (story/burrow isBelow). Below, the cave's walls are
    // theirs, the night's Husks above stand still, the lantern may burn at any hour while it has oil, nobody sits in
    // the truck, and the guide's map stays held (Decision 12). The night held and no save are the story's rules.
    const below = isBelow(this.player.x, this.player.z);
    // Beta stage 09: out in the grey zone (story/grey isGray) the walls are its own, the Husks stand still, nobody sits in
    // the truck and the map is held, as below.
    const grey = isGray(this.player.x, this.player.z);
    this.ui.holdMap(below || grey); // above, the mini map is back on the next map step
    if (this.ui.blackout.active) {
      this.motion.reset();
      this.ui.blackout.step(dt); // time stands still under the fade
      return;
    }
    if (this.owed) {
      // The black an ending waited for has lifted (GM-2): the ending begins, its fade or its movie, and nothing else
      // of the run comes before it.
      const begin = this.owed;
      this.owed = null;
      begin();
      if (this.run.status === 'playing') this.cutscene.startNext();
      if (this.cutscene.filming()) this.ui.holdMap(true);
      return;
    }
    const rules = this.stepRules();
    // The clock also stands still while the door opens, so nothing can end the run under the escape; the final run's
    // night holds at FINAL.holdAt, so its dawn never comes (C24). Nor while an ending waits on its movie (GM-1): the
    // exit's beat lets its night go in the step it cues the end, and the dawn after it must not come.
    const holdAt = rules.holdNight || this.storySystem.movies.pending !== null ? CONFIG.FINAL.holdAt : null;
    // The game seconds this step moves the clock: what a step that is no jump moves it by (clockJumped, below).
    // Day 1's clock waits for the first input; two still minutes on it are No Response (game/testStart). A broken
    // Continue's two minutes (game/loadWindow) are their own ending's: No Response does not count under them, or a day-1
    // Continue left still would reach it in the same second and Disconnected or A Week Late never could.
    const start = this.loadWindow.active ? 'wait' : this.testStart.step(this.clock.timePoint().day, dt, touched(input));
    if (start === 'idle') return this.reachEnding('idle');
    // On day 1 it stands still while the journal or the Chart House board is read, as it does in a talk and at the duty
    // board; not while you walk with the journal up.
    const walks = input.forward !== 0 || input.strafe !== 0;
    const reading = this.clock.timePoint().day === 1 && (this.ui.board.isOpen || (this.ui.journal.isOpen && !walks));
    const passed = this.doors.escaping || start === 'wait' || this.loadWindow.active || reading ? 0 : holdClock(this.clock.timePoint(), dt * this.timeScale, holdAt);
    if (this.doors.escaping) this.doors.stepDoor(dt);
    else for (const e of this.clock.advance(passed)) this.onClockEvent(e);
    if (this.run.status !== 'playing' || this.ui.blackout.active) return; // a catch, a win or a vault that sealed the run (the clock never ends it)
    const tp = this.clock.timePoint();
    const night = this.night;
    // Walls are posed for the new time first, so one that closed over the player pushes them out this step. Below
    // (stage 10) the walls are the burrow's own, which never move.
    const boxes = grey ? this.grey.boxes : stepBoxes(below, this.lift.boxes(withStacks(liveBoxSource(this.world, tp, this.doors.corePose(), this.held, this.run.edits, this.loadWindow.broken || this.endFx?.flat === true), this.story.climb.stacks))); // beta 07: the car's open door; 11: the flat day's shift walls; 15c: the stacks
    const hidden = night.hiddenIn >= 0;
    // ---- stage 9: the seat ----
    // The gun wins over the seat, so nobody is ever seated and armed at once: while the story holds the gun up (stage
    // 6's `armed`) a drive ends where it is, and the truck offers no use (the anchors below). In the story the two never
    // meet anyway: the gun goes up only at the exit, where the story has placed you, and that jump ends a drive itself.
    // Stage 10: nor is anybody seated below the roots. The way down is a jump too, and this says so outright.
    // Nor while the story holds the gates (the exit night's walk, the gun line's flight: GM-9, SL-6): nobody wedges her
    // in a gate, and is shut out to die, on the way to the door.
    // Ending 14's climb (spec 10.3): on Kit's route the story's rules hold the player on a perch (StoryRules.perch).
    // Nobody walks or sits in the truck there: only the look turns, Use is the route's own (game/climb), and draw
    // lifts the eye by the perch's height.
    const perch = rules.perch ?? null;
    const top = rules.top ?? null; // beta stage 05: on a wall top you walk the tops (game/climb TopWalk)
    // Nor with the stolen gun out (NG-7), from the moment it is taken to its line's ending, whatever the phase's rules:
    // the silence before the last bullet holds neither the gun up nor the gates, and nothing is offered in it.
    const noTruck = rules.armed || rules.gatesHeld || below || grey || perch !== null || top !== null || this.peopleSystem.gunOut();
    if (noTruck) this.truck.endDrive();
    // Seated, nobody walks: the stick is hers (the move call below zeroes the walk and keeps the look).
    const free = this.ui.overlayKeys(input) && !hidden && !this.truck.seated && perch === null;
    // GM-3: no shot under what hides the world, as no Use is offered there (`covered`, below). The journal keeps the
    // pointer lock, so a click on it is Fire.
    const sees = !(this.ui.board.isOpen || this.ui.missionBoard.isOpen || this.ui.journal.isOpen);
    // Nor does the mouse that reads a page turn the view behind it (four blind players shut the journal on the ground at
    // their feet), but for whoever walks with the journal up.
    const look = sees || input.forward !== 0 || input.strafe !== 0 ? LOOK_RATE * this.opts.settings.sensitivity : 0;
    // Right held in third person (never on touch, which has no right button): you stand, and the look orbits the camera
    // round you instead of turning you (ChaseRig.look), its pitch as first person's (invertY applied above). Never with
    // the gun up, on a perch or in the truck's seat: those frames are first person's or the truck's (chaseWanted).
    const orbiting = input.orbitHeld === true && !this.control.touch && this.chaseWanted();
    const jumped = clockJumped(this.stepTp, tp, passed);
    if (jumped || hidden || perch !== null || this.truck.seated) this.motion.reset();
    const control = free && !orbiting && !this.cutscene.filming() && rules.pace > 0 && top?.sit !== true;
    if (!control) this.motion.hold();
    this.ui.jumpCells = 0;
    let flew = false;
    if (rules.armed) {
      this.stepArmed(input, free && sees, look); // stage 6: the gun up at the exit, the look alone
      this.walking = false;
      this.motion.reset();
    } else {
      const move = orbiting ? ORBIT_STILL : free ? input : { ...input, forward: 0, strafe: 0, sprint: false, crouch: false, jump: false };
      flew = this.stepFlight(move, rules, boxes, hidden, dt, look, control);
      if (control && top && !flew && (move.forward || move.strafe)) this.ui.jumpCells = this.motion.jumpCells(this.player, move.sprint);
      this.ui.gun.show(null);
    }
    this.buildLook.step(tp, dt, input, this.player, control && sees, jumped);
    this.rig.look(orbiting, input.lookDX * look, -input.lookDY * look, this.player.pitch);
    if (perch) holdOnWall(this.player, perch);
    // In the air (and the step it lands, before the story has said at what height) nothing puts you on the tops.
    if (top && !flew) {
      const ride = this.topWalk.step(this.player, top, this.world, tp);
      this.you.ride(ride.x, ride.z);
      this.motion.placed(this.player);
    } else if (!top) this.topWalk.reset();
    night.up = liftOf(rules) > UP_SAFE;
    night.holdView(this.player);
    // Under the opening's black (a New Game's Found due, not yet started) no panel opens and nothing is offered: the
    // journal, the pen, a page, the exit panel, the board or a talk would hold Found, unseen under the black (R17).
    const busy = this.ui.pageOverlay.isOpen || this.ui.exitPanel.isOpen || this.doors.escaping || this.cutscene.openingBlack;
    if ((input.journal || input.hints) && !busy && !hidden) this.ui.toggleJournal(input.hints); // no journal from inside the vines
    if (input.pen && !busy && !hidden) this.control.openPen();
    this.ui.stepMap(dt, tp);
    // Stage 10: the lantern only while the story lets it burn (StoryRules.lantern: its oil below), and below at any hour.
    if (input.lantern && rules.lantern) night.toggleLantern(tp.phase, below);
    if (!rules.lantern) night.lanternOn = false;
    // The run systems' use targets (RunSystem.anchors) are weighed with the built-in ones.
    // No prompt over the Chart House board or the journal, which hide the world: nothing is offered under them.
    const covered = this.ui.board.isOpen || this.ui.missionBoard.isOpen || this.ui.journal.isOpen;
    // Input and simulation still run on skipped callbacks. Only a press, a hold or an active duty needs
    // a fresh target between HUD draws. Keep all of those, including short taps at high refresh rates.
    let target: Interaction | null = null;
    if (!hidden && !busy && !covered && !flew && (due || input.interact || input.useHeld || this.duties.runner.run)) {
      const anchors = this.useAnchors;
      anchors.length = 0;
      for (const s of this.systems) {
        if (!s.anchors || (noTruck && s === this.truck)) continue;
        const list = s.anchors(tp);
        for (let i = 0; i < list.length; i++) anchors.push(list[i]);
      }
      // On the wall nothing but the route's own offer; and no way onto it from the seat or with the gun up.
      target = perch || top ? wallTarget(anchors)
        : findInteraction(this.player, this.world, this.run, tp, rules.armed || this.truck.seated ? withoutClimb(anchors) : anchors, rules);
    }
    // Whether the clock jumped since the last step, once for every system (a sleep, a wake, a debug jump, the first step).
    const f: StepFrame = { dt, tp, jumped, input, player: this.player, target, sprintImpact: this.motion.impact };
    this.stepTp = tp;
    if (hidden) {
      this.ui.use = { kind: 'stepOut' };
      if (input.interact) night.stepOut(this.player, boxes);
    } else {
      this.ui.use = target;
      if (target && input.interact) {
        this.interact(target, f);
        // the E that read a board: no prompt on the sheet it just opened
        if (this.ui.board.isOpen || this.ui.missionBoard.isOpen) this.ui.use = null;
      } else if (perch && input.interact && !busy && !covered) this.interact(MISSED_REACH, f); // NG-1: a Use on the wall with nothing offered is the story's to judge
    }
    if (this.doors.escaping) return;
    for (const s of this.systems) s.step?.(f);
    this.stepped = true;
    // A lift ride can move the player between layers in the story step. The lantern belongs to the destination.
    // The surface hunt needs both the player and this frame's collision boxes above ground, including on return.
    const nowBelow = isBelow(this.player.x, this.player.z);
    night.sync(tp, nowBelow);
    const event = below || nowBelow || grey ? 'none' : night.step(dt, input.forward !== 0 || input.strafe !== 0, this.player, boxes);
    // The Husks that rose this frame (once the big shift is done, or after a debug jump) scream from their burrows: the
    // nearest CONFIG.SCREAM.maxVoices of them.
    for (const c of screamPlan(night.takeRisen(), Math.random, this.player)) this.audio.scream(c.pos, c);
    // A Husk that spotted the player this frame screams where it stands, in its spot hold.
    for (const c of spotScreams(night.takeSpotted(), Math.random, this.player)) this.audio.scream(c.pos, c);
    if (night.airEvent === 'in') this.ui.journal.close(); // no journal from inside the vines, as with a hide by hand
    if (event === 'flush') this.ui.journal.close();
    else if (event === 'caught' && !this.exitWon) {
      // Stand-In for the same Husk's third catch, or your own Husk's touch let come without a sprint (beta stage 06:
      // HuskSystem.caught tallies it); every other catch is a rollback to this morning.
      const ending = this.husks.caught(night.catcher, this.player.noisy);
      if (ending) this.reachEnding(ending, this.catchSpot());
      else this.act({ kind: 'catch' });
    }
    // A waiting scene starts last, once the step has settled: a catch in this very step has started the death fade
    // (the scene's gate waits for it), so the fade is never held under a scene. The first time (stage 10) the catch has
    // asked for its movie instead, which goes ahead of any scene waiting and starts here.
    if (this.run.status === 'playing') this.cutscene.startNext();
    if (this.cutscene.filming()) this.ui.holdMap(true); // on the frame it starts, not the next
  }

  /** A jump is in the air (Space; game/jump): the live dev reads it. */
  get airborne(): boolean {
    return this.flight !== null;
  }

  /** How far a jump lifts the eye and your body over the feet's height the story holds: its flight, or a drop still to fall. */
  private get jumpH(): number {
    return (this.flight?.h ?? 0) + this.settle;
  }

  /**
   * A frame drawn `dt` s on: a jump that came down on a lower top (the story has its height by now) starts the drop to
   * it from the height it left, and a drop under way falls on at SETTLE_RATE. A fall or a climb down is no drop.
   */
  private settleJump(dt: number): void {
    if (this.settleFrom !== null) {
      const d = this.settleFrom - liftOf(this.storySystem.rules());
      this.settleFrom = null;
      if (d > 0 && d <= CONFIG.JUMP.landBelow + 1e-6) this.settle = d;
    }
    this.settle = Math.max(0, this.settle - SETTLE_RATE * dt);
  }

  /** Take-off, free flight and landing are story edges. Deliver each once even on a multi-tick frame. */
  private stepFlight(move: Readonly<MoveInput>, rules: Readonly<StoryRules>, boxes: BoxSource, hidden: boolean, dt: number, look: number, control: boolean): boolean {
    const p = this.player, top = rules.top != null, m = this.motion;
    const room = !top && (move.jump || m.flight || m.landingAge < 0.1) ? roomAt(p.x, p.z) : -1;
    m.step(p, move, hidden || top ? NO_BOXES : boxes, dt, look, top, control, room < 0 ? Infinity : HOUSE_ROOMS[room].ceiling);
    const direction = m.flight ?? m;
    this.walking = Math.hypot(direction.vx, direction.vz) > 0.05;
    if (this.walking) this.walkYaw = Math.atan2(direction.vx, -direction.vz);
    if (m.launched) {
      this.flightY0 = liftOf(rules);
      this.storySystem.flight({ kind: 'jump' });
    } else if (m.landed) {
      this.storySystem.flight({ kind: 'landed', x: p.x, z: p.z, y0: this.flightY0 });
      this.topWalk.reset();
      this.settleFrom = this.flightY0;
      this.landingDust = !top;
    } else if (m.flight) this.storySystem.flight({ kind: 'flying' });
    return m.flight !== null || m.landed;
  }

  /** Where `id` is now, for a scene's anchors: someone the people leave out cannot anchor a scene, which then cannot be placed. */
  private npcSpot(id: NpcId): Spot {
    const pose = this.peopleSystem.poses.find((p) => p.id === id);
    if (!pose) throw new Error(`${id} is not in the base`);
    return { x: pose.x, z: pose.z, yaw: pose.yaw };
  }

  /**
   * Draws a scene's overlay frame, and keeps two lengths on the run's UI for what sits by it (styles.css): the bar's
   * height as the overlay draws it (`--cutscene-bar`, which the touch layer cannot read from the overlay's own), and how
   * far up from the bottom the subtitle rows reach (`--cutscene-subs`). The skip ring and the touch Skip target both
   * sit over the higher of the two, so they always coincide and no subtitle row ever runs under them. The rows are
   * measured only when what they say, or the window's size, changes.
   */
  private showScene(f: OverlayFrame): void {
    const root = this.ui.root, win = root.ownerDocument.defaultView, layout = this.sceneLayout;
    (this.sceneOverlay ??= new CutsceneOverlay(root)).show(f);
    const height = win?.innerHeight ?? 0;
    const bar = letterboxPx(height, Math.min(1, Math.max(0, f.letterbox)));
    if (bar !== layout.bar) {
      layout.bar = bar;
      root.style.setProperty('--cutscene-bar', `${bar}px`);
    }
    const said = `${f.line?.who}:${f.line?.text}|${f.live?.who}:${f.live?.text}|${win?.innerWidth}x${height}`;
    if (said !== layout.subs) {
      layout.subs = said;
      let top = height;
      for (const row of root.querySelectorAll('.cutscene-row:not([hidden])')) top = Math.min(top, row.getBoundingClientRect().top);
      root.style.setProperty('--cutscene-subs', `${Math.ceil(height - top)}px`);
    }
  }

  /** Takes a scene's overlay down, and the lengths it kept with it. */
  private hideScene(): void {
    this.sceneOverlay?.hide();
    if (this.sceneLayout.bar < 0) return;
    this.sceneLayout = { bar: -1, subs: '' };
    for (const name of ['--cutscene-bar', '--cutscene-subs']) this.ui.root.style.removeProperty(name);
  }

  /** The black left over the world after a scene that ended faded, `level` 0 (clear) to 1 (black). */
  private handBackFade(level: number): void {
    if (level <= 0 && !this.handBack) return;
    const root = this.ui.root;
    this.handBack ??= root.appendChild(Object.assign(root.ownerDocument.createElement('div'), { className: 'cutscene-handback' }));
    this.handBack.style.opacity = String(Math.min(1, Math.max(0, level)));
  }

  /**
   * The session's hooks as RunControl reads them: the ending card and the mission board hold the run as a session menu
   * does (stage 1's and stage 2's Review Focus 5).
   */
  private controlHooks(): GameHooks {
    const hooks = this.opts.hooks;
    return {
      ...hooks, menuOpen: () => hooks.menuOpen() || this.ui.endingCard.isOpen || this.ui.missionBoard.isOpen,
      onPause: (reason) => {
        this.profile?.paused(reason === 'focus');
        if (reason === 'focus') this.betaLog.meta('pause'); // S16: the dev counts the pauses
        hooks.onPause(reason);
      },
    };
  }

  /**
   * The duty board read (DutyHost.openBoard): the mission board opens over the run on the story's board (StorySystem
   * boardView) with `today`, what the duty board says, and tonight's first two lines from the Chart House board, under
   * the day and the gates (boardHeading). The journal and the Chart House board are put away first, and the mini map
   * with them (GameUi.openMissionBoard); the mouse is freed so Pin and Close can be clicked, and the run is held under
   * it (controlHooks).
   */
  private openMissionBoard(today: string): void {
    const tp = this.clock.timePoint();
    const tonight = boardLines(this.runnerSystem.knowledge(tp).board, tp, this.world).slice(0, 2).join(' ');
    this.voice.noteBoard(); // day 1's 12:15 hint is not needed
    this.ui.journal.close();
    this.ui.board.close();
    this.ui.openMissionBoard(this.cast.boardView(today, tonight), boardHeading(tp));
    this.control.freeLock();
  }

  /** What a scene waits for (sceneMayStart): a talk, a menu or overlay, the blackout, a hiding spot, a hidden tab. */
  private sceneGate(): SceneGate {
    const ui = this.ui;
    return {
      talking: this.systems.some((s) => s.holding?.() ?? false),
      menuOpen: this.opts.hooks.menuOpen() || ui.endingCard.isOpen || ui.journal.isOpen || ui.pageOverlay.isOpen || ui.exitPanel.isOpen
        || ui.board.isOpen || ui.missionBoard.isOpen,
      blackout: ui.blackout.active,
      hidden: this.night.hiddenIn >= 0,
      tabHidden: this.view.renderer.domElement.ownerDocument.hidden === true,
    };
  }

  /** E or Use on `t`: the journal closes, then each run system may take the press (RunSystem.use) before Game acts. */
  private interact(t: Interaction, f: StepFrame): void {
    this.ui.journal.close();
    if (this.systems.some((s) => s.use?.(t, f))) return;
    if (t.kind === 'page') this.takePage(t.page);
    else if (t.kind === 'exit' && t.cold === undefined && exitUnlocked(this.run.pages)) this.ui.exitPanel.open(this.run.pages);
    else if (t.kind === 'hide') this.night.hide(t.spot, this.player);
    else if (t.kind === 'bedroll') {
      // Wake at this cycle's dawn while the screen is black (ruling R4). The clock jumps there, so waves 2 and 3 and
      // the vault doors are applied under the fade: the walls are read from the time. The dev's words for the night are
      // said over it (DevVoice.goToSleep), and it waits for them.
      const told = !this.ui.blackout.active && this.voice.goToSleep();
      this.asleep = this.ui.blackout.start(SLEEP_FADE_OUT, () => {
        this.asleep = false;
        this.flow({ kind: 'sleep', night: this.clock.day });
      }, told ? '' : null, told ? { waitWhile: () => this.voice.tellingOverBlack, waitMax: SLEEP_WAIT } : {});
      this.ui.use = null;
    }
  }

  /** Something has the player's ear: a talk, a scene, the black, a card, a menu. */
  private taken(): boolean {
    return this.peopleSystem.talkingTo !== null || this.cutscene.playingId !== null || this.ui.blackout.active || this.ui.endingCard.isOpen
      || this.opts.hooks.menuOpen() || this.systems.some((s) => s.holding?.() ?? false);
  }

  private pagesFound(): number {
    return this.run.pages.filter(Boolean).length;
  }

  /**
   * Page `page` is the player's: out of the world, open on the screen and counted in a toast. One the story hands over
   * comes with the story's own `toast`, which then says the count too, so the two never stack (Task 21).
   */
  private takePage(page: number, toast: string | null = null): void {
    this.run.pages[page - 1] = true;
    this.syncPages();
    this.ui.openPage(page);
    const count = `Page ${this.pagesFound()}/${CONFIG.PAGES}`;
    this.ui.notify(toast ? `${toast} (${count})` : count);
    this.audio.pickup();
  }

  /**
   * The New Game's start save again with the story as it now stands (P4-PF12): the people, the runner block and the
   * story, so a reload before the first dawn never plays the trailer and the arrival again. Only while the run's latest
   * save is still that start save (cycle 0): after a dawn, the dawn's save holds all of it.
   */
  private rewriteStart(): void {
    if (this.latest.cycle !== 0) return;
    const data: SaveData = {
      ...startSave(this.seed, this.body), people: snapshotPeople(this.people), runner: copyRunner(this.runner), story: copyStory(this.story), dev: this.betaLog.save(),
    };
    this.latest = data;
    this.warnIfRefused(saveSlot(this.opts.kv, this.opts.slot, data, this.ui.journal.marks));
  }

  /**
   * The run as it stands now, as a save (dawnSave at today's cycle): what an ending's after-kind carries from
   * (game/carry). Never stored as it is.
   */
  private liveSave(): SaveData {
    const day = this.clock.timePoint().day;
    return { ...dawnSave(this.seed, day, this.run, this.player, this.memory.toJSON(), this.people, this.runner, this.story, this.body), dev: this.betaLog.save() };
  }

  /** The run's gates are held open (RunWalls.gatesHeld, from the story's rules): the walls, the map and the Husks take them. */
  private get held(): boolean {
    return this.run.gatesHeld === true;
  }

  /**
   * The story's rules (StorySystem.rules(), from its last step) put on the run for this step: the gates held, the loud
   * night (the Husks hear the player as if sprinting) and the player's pace and sprint. Returned for the rest the step
   * reads: the held clock, the bedroll and the live exit panel.
   */
  private stepRules(): Readonly<StoryRules> {
    const rules = this.storySystem.rules();
    this.run.gatesHeld = rules.gatesHeld;
    this.night.forceNoise = rules.noisy;
    this.ui.clockHeld = rules.holdNight;
    followRules(this.player, rules);
    return rules;
  }

  /**
   * A step with the gun up at the exit (StoryRules.armed, stage 6): only the look turns, and nobody walks. A press of
   * `fire` (the left button under the lock, or the touch Fire button) while the gun is up is a shot along the look,
   * for the story's next batch, and the muzzle kicks the pitch up by GUN_RECOIL. The gun's HUD shows the bullets left
   * and whose Husk the crosshair is on, from the story's last step (its `hud.gun`); hidden while it has none.
   */
  private stepArmed(input: InputFrame, free: boolean, look: number): void {
    const p = this.player, gun = this.ui.storyView.hud?.gun ?? null;
    lookOnly(p, input, look);
    p.noisy = false; // standing still: no sprint carried over into the stand
    if (input.fire && free && gun !== null) {
      this.storySystem.fire(p.yaw, p.pitch);
      p.pitch = Math.min(MAX_PITCH, p.pitch + GUN_RECOIL);
    }
    this.ui.gun.show(gun && gunView(gun, aimAt(aimRay(p.x, p.z, p.yaw, p.pitch), gun.targets), this.control.touch));
  }

  /**
   * The right code on the exit's panel. In the final run (the panel is live) the door goes down at once, under the
   * glow, and the story hears the win as a `panel` input: its ending opens on the open door, and its `end` cue ends the
   * run (P4-PF8). Outside it the panel never answers (C22), so the door's own escape is only a fallback.
   */
  private panelWon(): void {
    if (!this.storySystem.rules().exitLive) return this.doors.startEscape();
    this.exitWon = true;
    this.exitProp.setOpen(1);
    this.audio.doorOpen();
    this.storySystem.panel('win');
  }

  /** A wrong code: the buzz, and in the final run the story hears it too. */
  private panelWrong(): void {
    this.audio.buzz();
    if (this.storySystem.rules().exitLive) this.storySystem.panel('wrong');
  }

  /** Collected pages leave the world, and the exit dials light once every page is held. */
  private syncPages(): void {
    replay.rememberPages(this.run.pages);
    this.pageProps.forEach((o, i) => {
      if (this.run.pages[i]) o.removeFromParent();
    });
    this.exitProp.setLit(exitUnlocked(this.run.pages));
  }

  private onClockEvent(e: ClockEvent): void {
    const tp = this.clock.timePoint();
    if (e.type === 'phase' && e.phase === 'dusk') this.audio.horn();
    else if (e.type === 'phase' && e.phase === 'night') this.night.sync(tp);
    else if (e.type === 'phase' && e.phase === 'dawn') this.flow({ kind: 'dawn', cycle: e.day });
    else if (e.type === 'wave' || e.type === 'vaultWarn' || e.type === 'vaultClosed') {
      this.night.setWalls(wallsAt(this.world, tp, this.run)); // the Husks path round the new walls at once (ruling R13)
      if (e.type === 'vaultWarn') this.ui.notify('The vault door is grinding shut.');
      if (e.type === 'vaultClosed') this.flow({ kind: 'vaultClosed', vaultCell: this.world.vaults[e.vault].cell, god: this.night.god });
    }
    for (const s of this.systems) s.onClock?.(e, tp);
    if (e.type === 'phase' && e.phase === 'dusk' && this.replays(tp.day)) this.evening = eveningSave(this.liveSave());
  }

  /**
   * Every turning point of the run comes through here: every dawn (the clock's own, every wake and the debug jumps,
   * ruling R4), a vault shutting, the end of a catch or sleep fade and the win. runFlow decides; this does. No dawn
   * comes while an ending waits on its movie (GM-1), by the clock (update holds it), a sleep or a debug jump: the save
   * the ending goes on from is the dawn before it (spec 10.1), and a dawn's save here would take its place.
   */
  private flow(e: FlowEvent): void {
    if ((e.kind === 'dawn' || e.kind === 'sleep') && this.storySystem.movies.pending !== null) return;
    const s = { status: this.run.status, playerCell: worldToCell(this.player.x, this.player.z), caughtTonight: this.night.caughtTonight };
    for (const a of runFlow(e, s)) this.act(a);
  }

  private act(a: FlowAction): void {
    switch (a.kind) {
      case 'catch':
        return this.onCaught();
      case 'countCaught':
        this.run.caught++;
        return this.night.clear();
      case 'reload':
        return this.opts.hooks.onDeath(this.backTo, this.ui.journal.marks.map((s) => [...s]), this.reached, this.liveSave());
      case 'day1':
      case 'reinstall': {
        const marks = this.ui.journal.marks.map((s) => [...s]);
        const { onRestart, onDeath } = this.opts.hooks;
        return onRestart ? onRestart(a.kind, this.liveSave(), marks, this.reached) : onDeath(this.lastSave, marks, this.reached, this.liveSave());
      }
      case 'wake':
        wakeUp(this.player); // standing, while the screen is black: the eye rises under it
        return this.clock.wakeAtDawn(a.cycle);
      case 'dawn':
        this.night.dawn();
        if (a.nightOutside) this.run.nightsOutside++;
        // Every system's dawn work (the fields grow: PeopleSystem.onDawn), in order, before the dawn's save (the next
        // action) snapshots it: a reload right after it has the grown beds (Review Focus 2). Not on a system's onClock,
        // which comes after, and which a wake or a debug jump never brings.
        for (const s of this.systems) s.onDawn?.(a.cycle);
        return;
      case 'save': {
        // The marks follow the save: a same-seed New Game that drew nothing never brings back the old run's on Continue.
        // Every dawn wake is in your room (beta §7.2): Continue and a rollback put the player by the bedroll.
        const data = dawnSave(this.seed, a.cycle, this.run, ROOM_WAKE, this.memory.toJSON(), this.people, this.runner, this.story, this.body);
        data.dev = this.betaLog.save(); // the dev's memory, its night's builds done (BetaLog.onDawn, above)
        this.latest = data; // held even if storage refuses it: a death still resumes this dawn
        this.evening = null;
        this.warnIfRefused(saveSlot(this.opts.kv, this.opts.slot, data, this.ui.journal.marks));
        return;
      }
      case 'clearSave':
        return clearSlot(this.opts.kv, this.opts.slot);
      case 'ending':
        // In the book since it was reached (mayBegin), which said whether it was the first time; the card shows with
        // the reload. One that came by no trigger of the run's (a debug key) is written in here.
        if (this.reached?.id !== a.id) this.inBook(a.id);
        return;
    }
  }

  /**
   * Whether ending `what` (or a catch) begins now (GM-10). Every ending and catch comes through here (a Husk's touch,
   * the story's `ending` cue, the exit's door), with `begin`, the caller's own call, kept when it has to wait. The triggers latch (a beat cues its
   * ending once, the truck's gate kills once), so an ending turned away here without a word would be gone for good.
   *  - Another ending has begun, or waits: refused. One ending a run. This is the one place an ending is refused, and
   *    the console says which.
   *  - The bedroll's fade is up, its sleep not yet come (the step you lay down in): the ending wins and the sleep is off,
   *    so no dawn is saved between the ending and the dawn it goes on from.
   *  - Any other black lifts again (the story's cut over a person shot, a wake's fade back in): the ending waits for it
   *    (`owed`, begun by update on the first step after), and this is false for now.
   */
  private mayBegin(what: BookId | 'caught', begin: () => void): boolean {
    if (this.begun !== null || this.owed !== null) {
      const name = (w: BookId | 'caught'): string => (w === 'caught' ? 'a catch' : `ending ${w}`);
      const first = this.begun === null ? 'another ending waiting on a black' : `${name(this.begun)} under way`;
      console.warn(`[shiftwall] ${name(what)} was reached with ${first}: it is ignored`);
      return false;
    }
    // In the book once, as it is reached, and not again when a black it waited for has lifted. A catch is no ending.
    if (what !== 'caught' && this.reached?.id !== what) this.inBook(what);
    if (this.asleep) {
      this.asleep = false;
      this.ui.blackout.clear();
    }
    if (this.ui.blackout.active) {
      this.owed = begin;
      return false;
    }
    this.begun = what;
    return true;
  }

  /**
   * Ending `id` goes in the browser's book (spec 10.2) the moment it is reached, before its fade, its wait for another
   * black or its scene: a quit to the title or a closed tab after that cannot lose it. The session answers whether it
   * was the first time (the full card, with the reload). The book owes the scene from here until it has ended (NG-2,
   * story/book `movieOwed`), which is what says it plays: now, or the next time if this one is cut off.
   */
  private inBook(id: BookId): void {
    this.reached = { id, first: this.opts.hooks.onEnding(id, hudDay(this.clock.timePoint())) };
    this.ui.journal.setEndings(this.opts.hooks.book());
  }

  /**
   * Caught in the open, or sealed in a vault: a rollback to this morning, no ending (beta spec §7.1). A talk open (it
   * may have opened in this very step) ends with nothing applied, and every overlay closes, so the fade is never held
   * under them; the screen fades to black on DEATH_CAPTION, and under the black the run reloads its last save. One
   * ending a run, and never under another black (mayBegin).
   */
  private onCaught(): void {
    if (!this.mayBegin('caught', () => this.onCaught())) return;
    this.betaLog.caught(this.night.catcher); // the Husk's catch, or the truck's trap (null)
    this.peopleSystem.endTalk();
    this.ui.closeOverlays();
    this.night.noteCaught();
    let caption: string = this.evening ? eveningTip(this.evening.cycle, this.night.catches + 1) : DEATH_CAPTION;
    if (isBelow(this.player.x, this.player.z)) {
      caption = this.lift.run.wrongCall
        ? tr('That name woke the sleeper. Only call a name you know.')
        : tr('A sleeper woke up. When the meter rises, stop and turn off your lantern.');
      caption += ' ' + tr(NAMES_KEPT); // a day lost with no word of what was not (blind play, round 5)
    }
    this.ui.blackout.start(CAUGHT_FADE_OUT, () => this.flow({ kind: 'caught', night: this.clock.day }), caption);
  }

  /**
   * The story reached ending `id` (its `ending` cue, the exit's door, your own Husk's touch): as a catch fades, a talk
   * ends with nothing applied and every overlay closes, then the screen fades to black on the ending's name. Under the
   * black runFlow's 'story' event records it and the run goes on as the ending says, with no catch counted
   * (countsCatch). The first time its scene plays before the black, at `site` when the caller names one. Nothing while
   * an ending's own fade is up, or while an ending's scene is pending: a second ending is ignored. Under a black that
   * lifts again (the story's cut, GM-2) it waits, and begins once that black is gone (`owed`): the beat that cued it has
   * latched, and will never cue it again (mayBegin).
   */
  private reachEnding(id: BookId, site?: SceneSite): void {
    if (!this.mayBegin(id, () => this.reachEnding(id, site))) return;
    this.peopleSystem.endTalk();
    this.ui.closeOverlays();
    const go = (): void => this.flow({ kind: 'story', id });
    if (this.playMovie(id, movieSite(id, this.lastNights.siteFor(id, site), this.endSite()), () => this.blackAfter(id, endingTitle(id), go))) return;
    this.ui.blackout.start(CAUGHT_FADE_OUT, go, endingTitle(id));
  }

  // ---- stage 10: the endings' movies ----
  /**
   * Ending `id`'s scene, when it plays: the first time the ending is reached, with no other scene pending
   * (EndingMovies.reach). It is filmed at `site`, ahead of any scene waiting, and the ending is held back until it is
   * done, watched or skipped: `black` then starts the ending's own black, a cut on the movie's last frame (afterMovie),
   * under which the ending goes on exactly as it would have. False when nothing plays, and the caller fades as it did
   * before the movies. A scene waits while the player hides (SceneGate), and an ending must not wait on that: a hidden
   * player steps out of the vines first.
   */
  private playMovie(id: BookId, site: SceneSite, black: () => void): boolean {
    if (!this.storySystem.movies.reach(id, black, site)) return false;
    if (this.night.hiddenIn >= 0) {
      this.night.stepOut(this.player, liveBoxSource(this.world, this.clock.timePoint(), this.doors.corePose(), this.held, this.run.edits));
    }
    return true;
  }

  /**
   * The black after ending `id`'s scene (afterMovie): a cut on the scene's last frame under `caption`, and under it the
   * ending itself, `work` (the book, then the reload). The work is done on the
   * very next frame, paused or not (GM-5, `movieBlack`): a movie skipped with Esc leaves the pause menu over this black.
   * No other black is up when a movie ends (a scene starts under none); were one, this takes its place, so the ending
   * is not lost to a start refused (GM-10).
   */
  private endSite(): EndSiteCtx {
    const p = this.player;
    return {
      player: { x: p.x, z: p.z, yaw: p.yaw }, lift: liftOf(this.storySystem.rules()), exit: exitSites(this.world.exit),
      people: this.peopleSystem.poses.filter((q) => q.onStage).map((q) => q.id),
    };
  }

  private blackAfter(id: BookId, caption: string | null, work: () => void): void {
    const done = (): void => {
      this.movieBlack = false;
      work();
    };
    this.ui.blackout.clear();
    this.movieBlack = this.ui.blackout.start(0, done, caption, afterMovie(id));
  }

  /**
   * Where a catch's ending is filmed (movies catchSite: Stand-In's): the Husk whose catch the night's last step
   * returned, as it stands now, facing you; or your own spot when no Husk made the catch.
   */
  private catchSpot(): SceneSite {
    const catcher = this.night.views().find((v) => v.id === this.night.catcher) ?? null;
    return catchSite(this.player, catcher);
  }

  /**
   * Paused, the view still draws but holds still: no glyph pulse or shake. `realDt` is the frame's real seconds
   * (clamped as dt is), which the run systems and the base's wind and fire animate by even while time stands still (a
   * scene, a talk), and 0 while the view is held (pause viewHeld: every pause but a scene and a talk).
   */
  /**
   * The walk-in houses' frame (render/base/houseLife): their rooms shown by the camera, lit by the cycle's time, and their
   * doors opened by you and the people near them, going toward them. Writes numbers in place; makes nothing.
   */
  private houseFrame(dt: number, tp: TimePoint): void {
    const p = this.player, c = this.comers, you = c[0];
    const mx = Number.isNaN(this.lastX) ? 0 : p.x - this.lastX, mz = Number.isNaN(this.lastZ) ? 0 : p.z - this.lastZ, step = Math.hypot(mx, mz);
    you.x = p.x; you.z = p.z;
    you.dx = step > 1e-4 ? mx / step : 0; you.dz = step > 1e-4 ? mz / step : 0;
    this.lastX = p.x; this.lastZ = p.z;
    let n = 1;
    const poses = this.peopleSystem.sim.poses;
    for (let i = 0; i < poses.length && n < c.length; i++) {
      const q = poses[i];
      if (!q.onStage) continue;
      const k = c[n++], going = q.speed > 0.05;
      k.x = q.x; k.z = q.z;
      k.dx = going ? Math.sin(q.yaw) : 0; k.dz = going ? -Math.cos(q.yaw) : 0;
    }
    // Your meal's vegetables lie on your board from the first chop to the meal's end (render/base/life).
    const run = this.duties.runner.run;
    const yourBoard = run !== null && run.def.id === 'cook.meal' && (run.stepIndex > 1 || (run.stepIndex === 1 && run.progress > 0));
    this.base.houses.update({ camera: this.view.camera, cycle: cycleSeconds(tp), seconds: this.windSeconds, dt, comers: c, n, people: poses, yourBoard });
  }

  /** A single nearby lock event, in the same frame as its settled pose. Skip seeks and broken layouts. */
  private seatWalls(tp: TimePoint, playing: boolean): void {
    const before = this.lastSlide;
    this.lastSlide = this.loadWindow.broken ? -1 : activeShift(tp);
    if (!playing || before < 1 || this.lastSlide !== -1 || this.loadWindow.broken || tp.phase !== 'night'
      || stateIndexAt(tp) !== before || tp.t - CONFIG.WAVE_TIMES[(before - 1) % CONFIG.WAVE_TIMES.length] > CONFIG.SHIFT_DURATION + 0.25) return;
    let nearest = -1, d2 = 144;
    for (const id of shiftingIds(this.world, before)) {
      const d = pieceDistanceSq(this.maze.pieces.shift[id], this.player.x, this.player.z);
      if (d < d2) { d2 = d; nearest = id; }
    }
    if (nearest >= 0) {
      this.audio.wallLock(this.maze.pieces.shift[nearest]);
      this.lens.lock(1 - Math.sqrt(d2) / 12);
    }
  }

  private draw(dt: number, realDt: number, paused: boolean): boolean {
    const { scene } = this.view;
    const tp = this.clock.timePoint();
    const shot = this.cutscene.advance(realDt); // a scene's frame on its real seconds, or null: filmed below
    applyPoses(this.maze, this.world, tp, this.doors.corePose(), this.held, this.loadWindow.broken);
    this.seatWalls(tp, !shot && !paused);
    applyVaultGlyphs(this.maze, this.world, tp, this.viewSeconds);
    // From the frame after the slope first shows (BEYOND_SHOWN is set in the systems' draw, after this pick, so that first
    // frame keeps the held night's light under the ending's flash at full white) the run is drawn in a morning's light,
    // though its clock still holds the night: the held night's 25 m fog and 35 m far plane would hide the slope and its sky.
    // Stage 10: below the roots the light is the held night's whatever the hour (below.ts lightPoint), by where the eye
    // is: the scene's camera while one films, else the player. So the cave's fog and far plane stay short.
    const eye = shot ? shot.cam : this.player;
    // Beta stage 09: out in the grey zone, its flat grey whatever the hour: no sky dome, the fog the Sky's own grey.
    const inGrey = isGray(eye.x, eye.z);
    // Beta 15c: Sunset's scene holds the sun on the horizon, the haze lifted (render/sky sceneSky).
    // Day 1's 21:00 lifts the night's fog while the walls first move (render/sky firstBuildSky).
    const lit = lightPoint(eye, this.beyondShown ? ENDING_LIGHT : tp);
    const sky = inGrey ? GREY_SKY : sceneSky(shot ? this.cutscene.playingId : null, firstBuildSky(skyAt(lit), lit)), look = inGrey ? GREY_VIEW : skyView(sky);
    applySky(sky, this.view.lights, scene, look.background);
    if (shot) this.view.dimLights(shot.lights); // once, after applySky, which sets the lights afresh
    this.view.keepSkyFog(this.beyondShown || inGrey); // and the ending's fog the Sky's with its light, not the exit door's placed colour
    this.view.showSky(!inGrey);
    // At night the 25 m fog hides all past 35 m, so none of it is drawn; the plane comes in only once the background
    // is the fog colour, so it never cuts a hard edge at dusk (R17).
    this.view.setFar(look.far);
    this.view.sunDir.copy(sky.sunDir);
    // The wind and the fire on the view's real seconds: a scene's campfire flickers and its grass sways. The flicker is
    // a pure sum of sines (fireFlicker), so the same second always looks the same.
    this.windSeconds += realDt;
    this.base.update(this.windSeconds);
    this.houseFrame(dt, tp);
    const mazeLight = this.maze.walls.look.light;
    mazeLight.enableCompute(this.opts.graphics.computeSky ? navigator.gpu : undefined);
    mazeLight.update(this.night.walls);
    this.night.animate(dt, realDt); // the burn's Husk on the scene's real seconds
    // The lantern is the camera's own light, so it is held off while a scene films (BG-3), but for a film's eye below,
    // where the cave has no light of its own (game/below lanternShown). Its state is the player's still, back with play.
    this.view.setLantern(lanternShown(this.night.lanternOn, shot?.cam ?? null, inGrey));
    // The trail: on or off as Settings has it now, and off while a scene films (its prints are the player's, not the
    // scene's); told only on a change, and that hides or shows its root alone, so nothing is added and nothing relinks.
    // Its glow runs on the view's real seconds, as the wind's.
    const trailOn = this.opts.settings.guideTrail && !shot && !inGrey;
    if (trailOn !== this.trailOn) this.trail.setEnabled((this.trailOn = trailOn));
    this.trail.update(realDt, this.player);

    const p = this.player;
    // The grind shakes only the rendered camera; the player's own position never sees it.
    this.eye = eyeHeight(this.eye, p.crouched, dt);
    this.settleJump(dt);
    // Stage 9: seated in the truck, the frame is filmed from behind her (TruckSystem.camera), in either view; a scene's
    // shot wins.
    const truckCam = shot ? null : this.truck.camera();
    const fixed = this.opts.settings.reducedMotion || !!shot || !!truckCam || this.peopleSystem.talkSpot !== null;
    const velocity = this.flight ?? this.motion;
    this.lens.step(dt, Math.hypot(velocity.vx, velocity.vz), this.motion.landingAge, fixed);
    // Third person (chaseWanted): a scene with a third track filmed with you in it (filmThird); a scene with none filmed as
    // written, from its own camera with no body, the frame first person draws (filmWritten, R29); else the chase behind
    // you, or a talk from the side. A frame the rig cannot place (its arm under minArm, or a talk walled on both sides) is
    // drawn first person, the body hidden.
    const wanted = this.chaseWanted(), filming = shot !== null && shot.third !== null && wanted;
    this.liftActions.update(dt);
    const written = shot !== null && !filming && wanted;
    const chase = !shot && wanted;
    if (chase && !this.chaseOn) this.rig.reset(p.yaw); // a switch into third: the chase as new, the body facing your way
    // The first frame after a hand-back into a talk (talkSeam) drawn after a step: the talk opened ends the blend
    // (ChaseRig.talk); with none, the blend toward the chase, a turn, is ended here, a cut (R33). Until a step, as under a
    // pause landing on the seam, the kept frame holds: the story has had no step in which to open the talk, and a held
    // view's blend does not move (re-review 3).
    const stepped = this.stepped;
    this.stepped = false;
    if (this.talkSeam && stepped) {
      this.talkSeam = false;
      if (chase && this.peopleSystem.talkSpot === null) this.rig.endBlend();
    }
    // The hand-back from a scene seen in third and watched to its end: the chase blends from the scene's last camera.
    // After the reset, which would end the blend: a scene's frames are never the chase's, so the first frame after one
    // always resets. A skipped scene hands back with a plain cut, the reset alone: its camera was mid-scene, and the blend
    // is not cut by walls (R8). So does one last drawn first person (sceneThird false), one whose last camera is not
    // near you (nearBack: a scene ending at a gate across the base, R30), and one whose last camera looks more than
    // sceneTurn away from the chase (R33: an ease is never a turn). Unless a talk may follow the scene (the arrival's
    // last key is the talk's framing, 53° off the chase): the talk, opening on the step after, ends the blend at its
    // first frame, which is the scene's last camera to within a 400th of the way; with no talk, the next frame cuts.
    if (chase && this.sceneThird && !this.cutscene.lastSkipped && nearBack(this.lastCam, this.sceneTracked, p.x, this.eye, p.z)) {
      const turned = !lookNearChase(this.lastCam, p.yaw, p.pitch);
      this.talkSeam = turned && this.sceneId !== null && this.storySystem.talksOnEnd(this.sceneId);
      if (!turned || this.talkSeam) this.rig.blendFrom(this.lastCam);
    }
    // A scene filmed as written, on its first frame: eased into from play's last third-person camera when its own first
    // camera is within sceneNear of your eye and the frame is not black; cut to when it opens on a cut-away or a full
    // fade's black, after a first-person frame, or under the black before it (R15, R25's two scenes back to back) (R29).
    if (written && !this.lastShot) {
      this.easing = this.lastThird && !this.cutscene.startedOnBlack && shot.fade < 1 && nearEye(shot.cam, this.lastCam, p.x, this.eye, p.z);
      if (this.easing) this.rig.startEase(this.lastCam);
    } else if (!written) this.easing = false;
    this.chaseOn = chase;
    this.sceneThird = shot !== null && wanted;
    this.sceneTracked = filming;
    this.lastShot = shot !== null;
    if (shot) this.sceneId = this.cutscene.playingId ?? this.sceneId; // a scene's frames, its last too
    // One visual support for the body, first-person eye, follow camera and lantern. The landing never moves the player.
    const rules = this.storySystem.rules(), support = liftOf(rules);
    const feetY = support + this.jumpH + (shot || truckCam || support > 0 ? 0 : liftDeckY(p.x, p.z));
    const third = filming ? this.filmThird(shot) : written ? this.filmWritten(tp, shot) : chase && this.placeChase(tp, dt, realDt, feetY);
    if (filming) {
      // A scene filmed with you in it (filmThird placed its camera), the sun's shadows following you.
      this.view.followShadow(shot.you!.x, shot.you!.z);
    } else if (shot) {
      // A scene films from its own camera (filmWritten placed it in third person), the sun's shadows following it.
      if (!written) this.view.placeCamera(shot.cam);
      this.view.followShadow(shot.cam.x, shot.cam.z);
    } else if (truckCam) {
      this.view.placeCamera(truckCam);
      this.view.followShadow(this.truck.pose.x, this.truck.pose.z); // the sun's shadows follow her
    } else if (third) {
      const cam = this.talkFramed ? this.widened(this.rig.cam) : this.rig.cam;
      if (!this.talkFramed) {
        cam.fov += this.lens.widen;
        // The body fades at a short arm. Keep the crosshair aligned with the return from a talk.
        cam.lookY += this.lens.lift;
        cam.y += this.lens.lift;
      }
      this.view.placeCamera(cam);
      copyCam(cam, this.lastCam); // where an ease into a scene filmed as written starts (R29)
      this.view.followShadow(p.x, p.z);
    } else {
      // On Kit's route (ending 14) the eye is the perch's height up the wall.
      this.view.placeEye(p, paused || fixed ? 0 : shakeAmplitude(this.maze.moving, p.x, p.z) + this.axe.kick(), this.viewSeconds,
        eyeOver(rules, this.eye) + feetY + this.lens.lift, VIEW_FOV + this.lens.widen);
      this.view.followShadow(p.x, p.z);
    }
    this.beacons.place(this.view.camera.position, look.far, !shot && !inGrey && this.storySystem.rules().top != null); // beta 15c: from a top
    // The yard's grass stands round you while the chase camera draws (and while a scene filmed as written eases out of
    // it), not round the camera 3 m behind you; round the camera itself in every other frame: first person, where it is
    // your eye, and a scene's own camera, which may be a cut-away far from you.
    centreGrassOn(third && !filming ? p.x : null, p.z);
    // The lantern at your hand each frame third person draws, and back on the camera once as it stops: a run that never
    // draws third person never moves it. Lit, its light keeps LANTERN_NEAR from the walls (game/lanternClear), in either
    // view: close up its inverse-square falloff turned a wall white.
    if (this.night.lanternOn && !shot) {
      const at = third ? this.rig.hand : this.view.lanternEye(this.lanternAt);
      const look = this.view.camera.getWorldDirection(this.lanternLook), flat = Math.hypot(look.x, look.z) || 1;
      const boxes = this.boxesAt(tp, p.x, p.z);
      const held = third ? castLantern(at, look.x / flat, look.z / flat, boxes, this.lanternAt, p, this.ceilingAt(p) - ROOF_GAP)
        : holdBack(at, look.x / flat, look.z / flat, boxes, CONFIG.LANTERN_NEAR, this.lanternAt);
      this.view.mountLantern(held);
      this.view.scaleLantern(held.scale);
      this.lanternFree = !third;
    } else {
      this.view.scaleLantern(1);
      if (third) this.view.mountLantern(this.rig.hand);
      else if (this.lastThird || this.lanternFree) {
        this.view.mountLantern(null);
        this.lanternFree = false;
      }
    }
    this.lastThird = third;
    this.seeFoliage(third, chase, shot); // the foliage fade's edge for this frame's camera (R32)
    // Your body, shown only then and with the camera out of your head. Its legs keep pace with how far it really moved
    // since the last frame drawn (R18: the figure reads it off the places it is given), so a walk into a wall stands; a
    // crouch with no step holds its clip where it is. In a scene with a third track, where the scene has you; in one
    // filmed as written, where you are, shown only while its ease in still draws the camera out of your head (R29).
    // Something in your hand (the duty's carried, R8) changes nothing of your gait (R40): render/held hangs it in the fist.
    const bodyShown = third && this.rig.bodyShown && this.bodyIn;
    const gesture = this.liftActions.event;
    // Only one prop per hand. During a pickup the carried item gives way, then returns at the end of the gesture.
    const stowed = shot || truckCam || inGrey || this.peopleSystem.talkSpot || this.night.hiddenIn >= 0 ||
      rules.armed || this.tool.raised || rules.perch || rules.top?.sit || (third && (!bodyShown || this.axe.swinging)) ||
      (!gesture && (this.duties.carried || this.duties.working));
    const held = stowed ? null : this.lift.axe();
    const action = gesture?.action ?? (this.axe.swinging ? 'work' : null);
    const seconds = !gesture && this.axe.swinging ? this.axe.swingTime : this.liftActions.seconds;
    this.you.setLiftPose(third ? held : null, action, seconds, !shot && !!this.duties.carried);
    const flight = this.flight;
    this.you.setMotionState(shot || !flight ? null : flight.t / flight.duration, shot ? Infinity : this.motion.landingAge,
      third && chase && !this.talkFramed ? this.rig.reach : Infinity, shot ? undefined : this.motion.speed);
    this.you.outline(inGrey); // beta stage 09: out in the grey your body is a faint outline, with no shadow
    if (filming) {
      const you = shot.you!;
      this.you.update(you.x, you.y, you.z, you.yaw, false, bodyShown, realDt);
    } else {
      // At a duty's work, in a frame the chase draws, it does the work where it stands (placeChase's workShown).
      // Sat on a wall top (beta stage 05), the body sits down and stays sat.
      const sat = rules.top?.sit === true;
      this.satFor = sat ? this.satFor + realDt : 0;
      const swung = third && chase && this.axe.swinging; // beta 15e: the axe's swing, shown as the pound's stroke
      const work = sat ? 'sit' : swung ? 'pound' : third && chase && !held ? this.workShown : null;
      this.you.update(p.x, feetY, p.z, this.rig.bodyYaw, p.crouched, bodyShown, realDt, work, sat ? this.satFor : swung ? this.axe.swingTime : this.duties.workTime);
    }
    // Your touch-downs, while your body is shown: the soundscape hears them. At a run only sprinting, as first person's
    // steps (R33): your walk plays the jog clip. A scene's film of you is no sprint of yours.
    if (this.flight === null) this.you.feet(this.feet, !filming && p.noisy); // no touch-down in the air
    // Your stop, kicking up dust where you stand on dirt or soil, while your body is shown (not in a scene's film of you).
    if (this.landingDust && !filming && !this.flight) this.footDust.stop(p.x, p.z);
    this.landingDust = false;
    if (!bodyShown || filming || this.flight || this.motion.landingAge < 0.12) this.stopWatch.reset();
    else if (this.stopWatch.step(realDt, this.you.groundSpeed)) this.footDust.stop(p.x, p.z);
    // The fog as this frame draws it, from where the camera now stands (the placed fog, stage 3 Task 15): the Sky's colour
    // in the Yard, the corridor's in the maze, in a scene the same dimmed with the lights. Read once the camera is placed,
    // so a cut's first frame has the new place's haze (SR-5). It writes dustFog; getHex() allocates nothing.
    this.dust.update(dt, this.maze.moving, this.view.placedFogColor(this.dustFog).getHex(), p.x, p.z, this.maze.warnings);
    for (const s of this.systems) s.draw?.(dt, realDt); // with the camera placed: the people cull by this frame's view
    this.peopleSystem.view.updateContacts(this.you, !shot && !inGrey);
    this.peopleSystem.view.feet(this.feet); // theirs, as just drawn, near the eye: base life hears them
    this.footDust.update(dt, this.feet, this.dustFog.getHex()); // the frame's touch-downs, yours and theirs, kick up dust (dustFog: the fog just placed)
    // The tools in hand, at the fists as this frame's mixers and proportions left them: yours above, the people's in
    // their draw. None in first person (your body is not shown) nor in a hand that is not fully animated.
    this.heldThings.update(held !== null);
    const stride = Math.min(1, this.motion.speed / CONFIG.PLAYER.walk) * Math.sin(this.viewSeconds * 10);
    this.liftHand.show(held, action, seconds, this.view.camera, third ? this.you : null, stride, this.opts.settings.reducedMotion);
    this.mazeVisibility.update(this.view.camera.position, this.night.walls, !!shot || inGrey || this.loadWindow.broken, this.view.camera);
    const drawn = this.endFx?.frozen !== true; // a frozen frame (Not Responding) draws nothing new
    if (drawn) this.view.draw();
    // The names over heads, from the camera as just rendered; none while a scene films, a pause holds the game (a talk,
    // a menu) or the journal is open.
    this.ui.nameTags.update(this.peopleSystem.poses, this.view.camera, paused || shot !== null || this.ui.journal.isOpen, this.tagged);
    this.husks.drawPlates(this.view.camera, paused || shot !== null || this.ui.journal.isOpen); // beta stage 06: the plates and the ring
    this.remy.drawTag(this.view.camera, paused || shot !== null || this.ui.journal.isOpen); // beta 15e: Remy's plate
    return drawn;
  }

  /**
   * Whether third person draws this frame: Settings has it, your body is in or still coming (R27: the chase is placed
   * from the first frame while it loads, and the body appears once in; first person only with the kit failed, or past
   * its deadline with no body), and you are not hidden in the vines. Nor at the redesign's first-person moments: the gun
   * up at the exit (its aim is the eye's, stage 6), Kit's perch up a wall (the eye lifted, and the body has no climb,
   * stage 10), and the truck's seat (her own chase camera films it in either view, stage 9).
   */
  private chaseWanted(): boolean {
    if (this.opts.settings.view !== 'third' || this.bodyGone || this.night.hiddenIn >= 0) return false;
    const rules = this.storySystem.rules();
    return !rules.armed && !rules.perch && !this.truck.seated;
  }

  /** Your body is in: your figure built and the people's in too (their compile settled, or its deadline passed). */
  private get bodyIn(): boolean {
    return this.you.ready && this.peopleSystem.figuresReady;
  }

  /** Your body is not coming: the kit failed, or COMPILE_DEADLINE_MS passed from the run's first frame with it not in. */
  private get bodyGone(): boolean {
    return this.kitFailed || (this.bodyLate && !this.bodyIn);
  }

  /**
   * A scene waits for your body (R27): in third person, until it is in, failed, or past its deadline, so no scene films
   * without it. The opening's black (R15) holds meanwhile, and R17's hold with it. First person never waits.
   */
  private bodyComing(): boolean {
    return this.opts.settings.view === 'third' && !this.bodyIn && !this.bodyGone;
  }

  // ---- per call (the third-person placing, M4): nothing made here; the box query (boxesAt, below) makes its own
  /**
   * The chase for this frame drawn: the body turns to the way you walk, or standing to the camera's facing; then a talk
   * open frames you both from the side (on your left if walls stand on your right, and first person if on both), or else
   * the chase follows behind you, cut by the walls, doors and props; one box query at the player serves either. True when
   * it placed the camera: rig.cam and rig.hand are this frame's only then.
   */
  private placeChase(tp: TimePoint, dt: number, realDt: number, feetY: number): boolean {
    const p = this.player, rig = this.rig;
    const talk = this.peopleSystem.talkSpot;
    // At a duty's work (DutySystem.working) your body does the work, standing, turned to the thing worked at as it turns
    // to the way it walks: the drawn body only, your own facing stays the camera's. Not while you walk (the gait's) or
    // talk (the talk frames you at 2 m). Standing on the thing itself, it keeps the way it faces.
    const work = talk === null && !this.walking ? this.duties.working : null;
    this.workShown = work;
    const boxes = this.boxesAt(tp, p.x, p.z);
    const target = !this.walking && !talk ? this.liftActions.target : null;
    if (!target && work === null) {
      // As the feet brake, the shoulders can already turn back towards the camera heading.
      const steering = this.flight !== null || this.frameInput.forward !== 0 || this.frameInput.strafe !== 0;
      rig.face(this.walking && steering, this.walkYaw, p.yaw, dt);
    }
    else {
      const at = target ?? this.duties.workSpot, dx = at.x - p.x, dz = at.z - p.z;
      let to = dx * dx + dz * dz > WORK_FACE_MIN * WORK_FACE_MIN ? Math.atan2(dx, -dz) : rig.bodyYaw;
      // A work that bends to the ground bends where the head goes into nothing: beside a wall you stand against, not into it.
      if (!target && (work === 'tend' || work === 'gather')) to = bendYaw(p.x, p.z, to, REACH.foot, boxes);
      rig.face(true, to, p.yaw, dt);
    }
    this.talkFramed = talk !== null;
    // Up on a top (beta stage 05) the chase is lifted with you, and no wall down there cuts its arm.
    const rules = this.storySystem.rules(), lift = liftOf(rules);
    if (talk) return rig.talk(p, this.eye, talk.x, talk.z, boxes);
    // Inside a walk-in house (base detail part 6.7) the camera keeps under its ceiling, and the doorway's guard holds.
    // In and before your own room, open at the front, under its roof: else the first thing a New Game shows is thatch.
    return rig.follow(p, eyeOver(rules, this.eye), lift > 0 ? NO_WALL_BOXES : boxes, realDt, feetY, lift > 0 ? Infinity : this.ceilingAt(p), lift > 0 ? null : shelterRoof, lift === 0 && this.inOpenMaze(p));
  }

  /** Whether `p` is out in the maze, between its walls with only sky above: not the Yard, whose eaves and roofs would hold a raised camera. */
  private inOpenMaze(p: Readonly<{ x: number; z: number }>): boolean {
    const cell = worldToCell(p.x, p.z);
    return cell >= 0 && !isYard(cell);
  }

  /** How high the ceiling is over `p` (m): the burrow's cables, a walk-in house's, or none. */
  private ceilingAt(p: Readonly<{ x: number; z: number }>): number {
    const room = roomAt(p.x, p.z);
    return isBelow(p.x, p.z) ? BURROW_HEADROOM : room < 0 ? Infinity : HOUSE_ROOMS[room].ceiling;
  }

  /**
   * `c` at the fov that keeps a 16:9 frame's width on this screen (wideFov, R26), in a camera of Game's own (written in
   * place; nothing allocates): for a third-person talk and a third-person scene frame only. Only the fov changes, so the
   * walls the rig measured from that place still hold.
   */
  private widened(c: Readonly<ChaseCam>): ChaseCam {
    copyCam(c, this.wideCam);
    this.wideCam.fov = wideFov(c.fov, this.view.camera.aspect);
    return this.wideCam;
  }

  /**
   * A frame of a scene with a third track, filmed in third person: its own third camera as it is (film), widened for a
   * narrow screen (R26), you where the track has you. The camera placed is kept (lastCam) for the hand-back. Always
   * placed: rig.hand is this frame's.
   */
  private filmThird(shot: SceneFrame): boolean {
    this.rig.film(shot.you!, shot.third!); // a third track's frame has both
    const cam = this.widened(this.rig.cam);
    this.view.placeCamera(cam);
    copyCam(cam, this.lastCam);
    return true;
  }

  /**
   * A frame of a scene with no third track, in third person: filmed as written, from its own camera as first person draws
   * it, with no body, no lantern at the hand and nothing else of third person's (R29); but while its ease in runs (its
   * first `sceneBlend` s on its own seconds), the camera eased from play's last to it (ChaseRig.ease), the lantern at
   * your hand and the body shown from `bodyArm` out; a frame whose eased camera would stand in a box's margin ends the ease
   * (A). The camera placed is kept (lastCam) for the hand-back. True for an ease frame (drawn as third person), false
   * once the scene's own camera is drawn.
   */
  private filmWritten(tp: TimePoint, shot: SceneFrame): boolean {
    const u = (this.cutscene.sceneTime() ?? 0) / CONFIG.CHASE.sceneBlend;
    const p = this.player;
    if (this.easing && u < 1 && this.rig.ease(p, this.eye, shot.cam, u, this.boxesAt(tp, p.x, p.z))) {
      this.view.placeCamera(this.rig.cam);
      copyCam(this.rig.cam, this.lastCam);
      return true;
    }
    this.easing = false;
    this.view.placeCamera(shot.cam);
    copyCam(shot.cam, this.lastCam);
    return false;
  }
  /**
   * The far edge of the foliage fade for this frame's camera (R32), written to FOLIAGE_SEE: in a frame drawn third
   * person, needles and leaves nearer the camera than the frame's subject plus CHASE.see.past fade out (render/base/trees),
   * and the camera never moves for them. The subject: your head's pivot for the chase (the orbit and the hand-back blend
   * too) and for an ease into a scene filmed as written; the farther of the two heads (at the eye) for a talk's two-shot;
   * your figure's head (its eye over its feet) for a third track's frame. Every frame drawn first person writes 0, which
   * fades nothing, so no third-person value outlives its frame. One number: nothing allocates.
   */
  private seeFoliage(third: boolean, chase: boolean, shot: SceneFrame | null): void {
    let see = 0;
    if (third) {
      const c = this.rig.cam, p = this.player, you = shot === null ? null : shot.you;
      const talk = chase && this.talkFramed ? this.peopleSystem.talkSpot : null;
      if (you !== null) see = distTo(c, you.x, you.y + CONFIG.PLAYER.eye, you.z);
      else if (talk !== null) see = Math.max(distTo(c, p.x, this.eye, p.z), distTo(c, talk.x, CONFIG.PLAYER.eye, talk.z));
      else see = distTo(c, p.x, pivotHeight(this.eye), p.z);
      see += CONFIG.CHASE.see.past;
    }
    FOLIAGE_SEE.uSee.value = see;
  }
  // ---- end of per call (the third-person placing, M4)

  /**
   * The walls, doors and props of one box query at (x, z), as they stand at `tp`: all the chase's arm can meet from there.
   * It allocates, as the step's query does (liveBoxSource: a PosesAt, a closure and a list per call, and a box per moving
   * piece in reach); an allocation-free query would reach into collision, core/timeline and core/wallBoxes (M4, left).
   */
  private boxesAt(tp: TimePoint, x: number, z: number): readonly WallBox[] {
    if (isGray(x, z)) return this.grey.boxes(x, z); // beta stage 09: the grey zone's own
    if (isBelow(x, z)) return burrowBoxes(x, z); // beta 15c: below, `_cut/`'s own, or the chase's arm runs on into the rock
    return liveBoxSource(this.world, tp, this.doors.corePose(), this.held, this.run.edits)(x, z);
  }

  /**
   * Whether `id` gets a name tag this frame: someone you have talked with at least once (knownByName: you have heard
   * their name) or brought home by their name, whose figure is drawn (in, and not culled). A stranger has none.
   */
  private readonly tagged = (id: NpcId): boolean =>
    (knownByName(this.people, id) || hasFlag(this.people, rescuedFlag(id)) || this.cast.isUnnamed(id)) && this.peopleSystem.view.figure(id)?.root.visible === true; // the unnamed's "Unnamed" plate, met or not

  private createDebug(uiRoot: HTMLElement): DebugOverlay {
    const debug = new DebugOverlay(uiRoot, this.world);
    const { clock, run, night, player, audio, ui } = this;
    addDebugKeys(debug, {
      clock, run, night, player, audio, ui, people: this.peopleSystem.sim, setTimeScale: (scale) => (this.timeScale = scale), flow: (e) => this.flow(e),
      syncPages: () => this.syncPages(), openCoreDoor: () => this.doors.openCoreDoor(), volume: () => this.opts.settings.volume,
      cutscene: this.cutscene,
      story: { nextMission: () => this.storySystem.nextMission() },
      runnerDebug: {
        passTest: () => becomeRunner(this.runner, clock.day, CONFIG.RUNNER_TEST.limit),
        fullForecast: () => grantForecast(this.runner, 'rescue'),
        loseIvo: () => killNpc(this.people, 'ivo', clock.day),
      },
    });
    return debug;
  }
}

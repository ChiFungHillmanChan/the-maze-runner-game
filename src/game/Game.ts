import { Color, type Object3D, type WebGLRenderer } from 'three';
import type { AudioEngine } from '../audio/audio';
import type { MusicDirector, MusicFrame } from '../audio/musicDirector';
import { Soundscape, type SoundFrame } from '../audio/soundscape';
import { CONFIG } from '../config';
import { GameClock, clockJumped, type ClockEvent, type TimePoint } from '../core/clock';
import { YARD_CENTRE, worldToCell } from '../core/grid';
import { MapMemory } from '../core/mapMemory';
import { exitUnlocked, newRun, type RunState } from '../core/rules';
import type { Stroke } from '../core/mapMarks';
import { clearSlot, loadSlotMarks, saveSlot, saveSlotMarks, type KV, type PlayerBody, type SaveData, type Settings } from '../core/save';
import { isYard, sectorOfCell } from '../core/sectors';
import { wallsAt } from '../core/timeline';
import type { WallBox } from '../core/wallBoxes';
import { createWorld, type World } from '../core/world';
import type { NpcId } from '../people/cast';
import { killNpc } from '../people/lives';
import { placeSpot, type Spot } from '../people/places';
import { becomeRunner, copyRunner, grantForecast, runnerStatusOn, type RunnerSave } from '../people/runner';
import { livePeople, snapshotPeople, type PeopleState } from '../people/state';
import { REACH } from '../people/work';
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
import { PlayerFigure, type PlayerWork } from '../render/playerFigure';
import { buildBurrows, buildExit, buildHideSpots, buildHideVeil, buildPage, type ExitProp } from '../render/props';
import { onProps } from '../render/propsLoad';
import type { Tier } from '../render/quality';
import { VIEW_FOV, createScene, disposeObjects, shakeAmplitude, skyView, type SceneKit } from '../render/scene';
import { applySky, skyAt } from '../render/sky';
import { StoryPropsView } from '../render/storyProps';
import { makeTextures } from '../render/textures';
import type { Ending, PropView, StoryRules } from '../story/beat';
import type { SceneId } from '../story/ids';
import type { SceneFrame } from '../story/scene';
import { copyStory, migrateStory, type StorySave } from '../story/state';
import { debugRequested } from '../ui/controls';
import { CutsceneOverlay, letterboxPx, type OverlayFrame } from '../ui/cutscene';
import { DebugOverlay, FrameStats } from '../ui/debug';
import { hudDay } from '../ui/hud';
import type { RunSummary } from '../ui/menus';
import { NameEntry } from '../ui/nameEntry';
import { liveBoxSource, type BoxSource } from './collision';
import { BaseLife } from './baseLife';
import { ARM, ChaseRig, bendYaw, copyCam, lookNear, lookNearChase, pivotHeight, wideFov, type ChaseCam } from './chase';
import { CutscenePlayer, type SceneGate } from './cutscene';
import { addDebugKeys } from './debugKeys';
import { Doors } from './doors';
import { DutySystem } from './duties';
import { GameUi, type UiRun } from './gameUi';
import { Input, type InputFrame } from './input';
import { findInteraction, type Interaction } from './interact';
import { NightFlow } from './nightFlow';
import { pauseKeyLetsGo, viewHeld, type PauseReason } from './pause';
import { COMPILE_DEADLINE_MS, PeopleSystem } from './people';
import { LOOK_RATE, eyeHeight, followRules, newPlayer, stepPlayer, wakeUp, type MoveInput, type PlayerState } from './player';
import { RunControl } from './runControl';
import { RunnerSystem } from './runner';
import {
  DEATH_CAPTION, SaveWarning, continueSpot, continueTime, dawnSave, finalSave, holdClock, runFlow, startSave, startStored, trappedAt,
  type DeathReload, type FlowAction, type FlowEvent,
} from './runFlow';
import { screamPlan, spotScreams } from './scream';
import { BEYOND_SHOWN, StorySystem } from './story';
import type { NamePrompt } from './storyHost';
import type { RunSystem, StepFrame } from './system';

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
const CAUGHT_FADE_OUT = 1.5;
/**
 * Real seconds from a run's first frame drawn to the base music's pieces starting to load, so the first frames never
 * share the network or the decoder with them (spec: nothing is fetched before the run's first frames are stable).
 */
export const MUSIC_ARM_AFTER = 3;
/** The light the ending is drawn in once the slope beyond the door shows: the morning's (render/beyond's dawn). */
const ENDING_LIGHT: TimePoint = { day: 1, phase: 'day', t: 0 };
/** A hidden player is locked in place and skips collision: no wall slides through a hide spot. */
const NO_BOXES: BoxSource = () => [];
/**
 * A step's input while right is held in third person (the orbit): you stand, a sprint ends and a crouch is kept (no
 * Shift, no C press), and the look is not yours (the rig takes it). One frame for every such step, made once.
 */
const ORBIT_STILL: Readonly<MoveInput> = Object.freeze({ forward: 0, strafe: 0, sprint: false, lookDX: 0, lookDY: 0, crouch: false });

/** What the session (main.ts) hears from a run, and the things a run asks of it. */
export interface GameHooks {
  /** True while a menu of the session's is over the run (settings). */
  menuOpen(): boolean;
  /** The pause reason changed; null means running again. */
  onPause(reason: PauseReason | null): void;
  /** The run was won or lost. Called once. */
  onEnd(summary: RunSummary): void;
  /**
   * The player died and the screen is black: the session starts the run again from `last`, the run's own latest save
   * (its last dawn's, or the New Game's) as held here whether or not storage took it, with the map's `marks` as drawn
   * (spec §9; deathSave). That ends this run. Called once, mid-frame; nothing more of this frame runs after it.
   */
  onDeath(last: SaveData, marks: Stroke[]): void;
}

export interface GameOptions {
  uiRoot: HTMLElement;
  /** Shared by every run of the session. */
  renderer: WebGLRenderer;
  audio: AudioEngine;
  seed: number;
  /**
   * Continue (or a reload after a death): start at its cycle's dawn with its pages, map, counts, core door and people.
   * Its seed wins over `seed`. None is a New Game, which first writes its own start save (startSave) to `slot`.
   */
  save?: SaveData | null;
  /** The body a New Game picked (the save's own wins on a Continue); none is the man. */
  body?: PlayerBody;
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
  /** The Husks, hiding, breath and the lantern. */
  readonly night: NightFlow;
  readonly ui: GameUi;
  /**
   * People, duties, base life (game/baseLife) and the runner test (game/runner) plug in here (RunSystem); Game steps, draws
   * and frees them in order.
   */
  readonly systems: RunSystem[] = [];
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
  /** The chase placed this frame framed a talk (placeChase): that frame is drawn widened, the plain chase never. */
  private talkFramed = false;
  /** The duty's work your body shows in this frame's chase (placeChase), or null: read only in a frame the chase drew. */
  private workShown: PlayerWork | null = null;
  /** The name entry (ui/nameEntry), built the first time the story asks for the name: after the session's pause menu. */
  private nameEntry: NameEntry | null = null;
  /** The cutscenes' bars, subtitles and skip ring (ui/cutscene), built when the first scene shows. */
  private sceneOverlay: CutsceneOverlay | null = null;
  /** The black a scene that ended faded leaves over the world as it clears (CutsceneHost.fade), built when first needed. */
  private handBack: HTMLElement | null = null;
  /** The bar and the subtitles' reach last set on the run's UI for the skip ring and the touch Skip target (showScene). */
  private sceneLayout = { bar: -1, subs: '' };
  /** This frame's input (update polls it): a scene's skip hold reads it as the frame is drawn. */
  private frameInput: Pick<InputFrame, 'skipHeld'> = {};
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
  /** The exit door's escape and the core door. */
  private readonly doors: Doors;
  /** The pointer lock, touch mode and engagement, and the pause they make. */
  private readonly control: RunControl;
  private readonly stats = import.meta.env.DEV ? new FrameStats() : null;
  private raf = 0;
  private last = -1;
  /** Seconds of play since the last frame drawn: keep-smooth hears them with the next frame drawn (keepQuality). */
  private played = 0;
  /** The view's seconds (`dt`, `realDt`) since the last frame drawn: the frames the limit skips keep theirs for the next. */
  private drawDt = 0;
  private drawRealDt = 0;
  /** The clock's time at the last step of play (StepFrame), null before the first: what each step's jump is measured from. */
  private stepTp: TimePoint | null = null;
  /** Real seconds of play, for what the view animates on its own (glyph pulse, shake); still while paused. */
  private viewSeconds = 0;
  /**
   * The view's real seconds (the sum of `realDt`), for the base's wind and fire: they move in play, in a scene and in a
   * talk, and hold only while the view is held.
   */
  private windSeconds = 0;
  /** The fog's colour as this frame draws it, for the wall dust's haze: written each frame (placedFogColor), made once. */
  private readonly dustFog = new Color();
  /** The camera's height: down while crouched, easing (eyeHeight). */
  private eye: number = CONFIG.PLAYER.eye;
  /** See lastSave. */
  private latest: SaveData;
  /** The ending's slope beyond the door has shown (BEYOND_SHOWN): it, and the morning light, stay to the run's end. */
  private beyondShown = false;
  /** The run's one toast for a save storage refused (M5). */
  private readonly saveWarning: SaveWarning;

  constructor(private readonly opts: GameOptions) {
    const { renderer, kv, slot } = opts;
    // A New Game writes its start save first, so a death before the first dawn reloads day 1 (Review Focus 2); its
    // marks go with it, empty, so none of the slot's old run's come back.
    const save = opts.save ?? startSave(opts.seed, opts.body);
    // A Continue read its save from storage; a death's reload wrote its own (deathSave), which storage may have refused.
    const stored = startStored(opts.save, opts.reload, () => saveSlot(kv, slot, save, []));
    this.saveWarning = new SaveWarning(opts.reload?.saveWarned);
    this.latest = save;
    this.seed = save.seed;
    this.body = save.body ?? opts.body ?? 'man';
    this.audio = opts.audio;
    this.world = createWorld(this.seed);
    this.memory = new MapMemory(save.seen);
    this.people = livePeople(save.people);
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
      this.view.scene.add(this.maze.group, this.dust.points, this.footDust.points);
      this.pageProps = this.world.pages.map((pp) => buildPage(pp, tex));
      this.exitProp = buildExit(this.world.exit);
      this.base = buildBase(tex);
      this.view.scene.add(
        buildLandmarks(this.world), buildHideSpots(this.world.hideSpots, tex), buildBurrows(this.world.burrows, tex), this.exitProp, this.base, ...this.pageProps,
      );
      this.syncPages();
      const veil = buildHideVeil(tex);
      this.view.camera.add(veil);
      // The Husks' lights are counted once, here: the values' huskLights at the build (Low's 3), fixed for the run.
      this.night = new NightFlow(this.world, this.view.scene, veil, this.run, this.opts.graphics.effective().huskLights);
      this.doors = new Doors({
        world: this.world, run: this.run, night: this.night, exitProp: this.exitProp, audio: this.audio, viewSeconds: () => this.viewSeconds,
        timePoint: () => this.clock.timePoint(), notify: (text) => this.ui.notify(text), won: () => this.flow({ kind: 'win' }),
      });
      const storyProps = new StoryPropsView(this.view.scene); // the trap's light is in the scene from the first compile (Task 18)
      this.trail = new GuideTrail(); // the guide's prints: in the scene from the first compile, hidden until a path
      this.view.scene.add(this.trail.root);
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
        storyProps.apply(shown);
        if (this.beyondShown || !shown.some((p) => p.id === 'beyond' && p.state === BEYOND_SHOWN)) return;
        this.beyondShown = true;
        this.exitProp.showBeyond(true);
        openExitWall(this.maze, true);
      };
      void this.compileAll();
      // Continue wakes at the dawn of the saved cycle, where the player stood then; a new run (cycle 0) starts at the
      // afternoon of day 1 (CONFIG.FIRST_DAY_START) at SPAWN, by the hatch; the final run's save (and a death in the run) at the dusk it began, at
      // its gate (P4-PF7). A core door opened before this session stands open from the first frame.
      // A spot inside a vault or the shut sealed block (only a hand-edited import names one) starts at SPAWN too (M6).
      const start = continueTime(save.cycle, save.resume);
      this.clock = new GameClock(this.world.vaults, start);
      this.player = newPlayer(YARD_CENTRE);
      const trapped = (cell: number): boolean => trappedAt(this.world, this.run, cell);
      Object.assign(this.player, continueSpot(save.pos, liveBoxSource(this.world, start, this.doors.corePose(), this.held), trapped));
      this.soundscape = new Soundscape(this.audio, this.world.vaults.map((vault, i) => ({ vault, door: this.maze.pieces.vaultDoors[i] })));
      this.sound = {
        // Only the Husks in range of the player: the frozen ones far off make no sound.
        dt: 0, tp: this.clock.timePoint(), player: this.player, hidden: false, silentSteps: false, husks: this.night.active, movers: this.maze.moving,
        view: 'first', feet: this.feet,
      };

      const run: UiRun = {
        world: this.world, memory: this.memory, run: this.run, player: this.player, night: this.night, people: this.people, trail: this.trail,
      };
      this.ui = new GameUi(opts.uiRoot, run, () => this.panelWon(), () => this.panelWrong());
      const canvas = renderer.domElement;
      this.input = new Input(canvas, canvas.ownerDocument, this.ui.touchSource);
      this.control = new RunControl({
        input: this.input, ui: this.ui, audio: this.audio, hooks: opts.hooks, status: () => this.run.status, escaping: () => this.doors.escaping,
        holding: () => this.systems.some((s) => s.holding?.() ?? false),
        drawGate: (now) => this.opts.graphics.drawDue(now), // the frame-rate limit
        filming: () => this.systems.some((s) => s.filming?.() ?? false),
        exitLive: () => this.storySystem.rules().exitLive,
      }, canvas, opts.touch);
      this.peopleSystem = new PeopleSystem({
        seed: this.seed, scene: this.view.scene, camera: this.view.camera, characters: opts.characters, compile: () => this.compileAll(),
        timePoint: () => this.clock.timePoint(), timeScale: () => this.timeScale, tier: () => this.graphicsTier(), player: this.player,
        eyeY: () => (this.lastThird ? this.eye : this.view.camera.matrixWorld.elements[13]), // the eye, not the chase camera
        chaseAt: () => (this.lastThird ? this.view.camera.position : null), // R19: the people it passes through are not drawn
        people: this.people, dialogue: this.ui.dialogue, audio: this.audio, notify: (text) => this.ui.notify(text), touch: () => this.control.touch,
        freeLock: () => this.control.freeLock(), requestLock: () => this.control.requestLock(), journalOpen: () => this.ui.journal.isOpen,
      });
      const notify = (text: string): void => this.ui.notify(text), journalOpen = (): boolean => this.ui.journal.isOpen;
      this.duties = new DutySystem({
        seed: this.seed, scene: this.view.scene, people: this.people, crowd: this.peopleSystem, panel: this.ui.taskHud,
        dutyLine: (text) => (this.ui.duty = text), notify, audio: this.audio, journalOpen,
        boardWords: (w) => this.base.showDutyBoard(w), readBoard: (w) => this.ui.openDutyBoard(w),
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
      this.dropProps = onProps((props, atlas) => {
        if (!this.heldThings.arrive(props, atlas)) return;
        let compiled!: (done: PromiseLike<unknown>) => void;
        this.heldThings.holdUntil(new Promise<unknown>((settle) => (compiled = settle)));
        this.view.scene.add(this.heldThings.root);
        compiled(this.compileAll());
      });
      const life = (this.life = new BaseLife({
        seed: this.seed, scene: this.view.scene, people: this.people, crowd: this.peopleSystem, base: this.base,
        timePoint: () => this.clock.timePoint(), audio: this.audio, notify, journalOpen,
      }));
      // The runner test at its post in the Yard, with the course and the Chart House board drawn (game/runner).
      const runnerSys = (this.runnerSystem = new RunnerSystem({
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
      });
      this.systems.push(this.cutscene);
      // The story, after the cutscenes and Phase 3's runner system, whose hooks it sets as it is built.
      this.storySystem = new StorySystem({
        seed: this.seed, world: this.world, clock: this.clock, run: this.run, player: this.player, people: this.peopleSystem, runner: this.runner,
        runnerSys: this.runnerSystem, night: this.night, doors: this.doors, ui: this.ui, audio: this.audio, cutscene: this.cutscene, kit: this.view,
        props: { apply: showProps, dispose: () => storyProps.dispose() },
        names: this.namePrompt(), touch: () => this.control.touch, writeFinal: (spot) => this.writeFinal(spot),
        endRun: (e) => this.endRun(e), rewriteStart: () => this.rewriteStart(), takePage: (page, toast) => this.takePage(page, toast),
      }, this.story);
      this.systems.push(this.storySystem);

      // The map pen: a Continue brings back the slot's marks, and each finished stroke is saved (RunControl gives the
      // mouse back when the pen is done).
      const journal = this.ui.journal;
      journal.setMarks(opts.reload?.marks ?? (opts.save ? loadSlotMarks(kv, slot, this.seed) : []));
      journal.onMarksChanged = (strokes) => {
        saveSlotMarks(this.opts.kv, this.opts.slot, this.seed, strokes);
      };
      this.debug = debugRequested(location.search) ? this.createDebug(this.ui.root) : null;
      if (opts.reload) this.ui.blackout.start(0, () => {}, DEATH_CAPTION);
      this.warnIfRefused(stored); // blocked storage refuses even the start save: say so from the first frame
      // Again, now every system is built: the beds, the goats and the cage came after the early compile, which overlaps
      // the GPU's compile with the rest of the build. The programs already built are found again, so this builds only
      // what came late, whether the people's kit is in, late or failed (its own compile comes only with the kit).
      void this.compileAll();
    } catch (e) {
      try {
        freeAll([
          () => this.input?.dispose(),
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
   */
  get lastSave(): SaveData {
    return this.latest;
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
      () => this.control.dispose(),
      ...[...this.systems].reverse().map((s) => () => s.dispose()),
      () => this.night.reset(),
      () => this.night.dispose(), // the Husks' herd out of the scene before view.dispose frees what is left in it
      () => centreGrassOn(null), // the grass round the camera again: no place of this run's is left named
      () => this.soundscape.stop(),
      () => this.opts.music.stop(),
      () => this.debug?.dispose(),
      () => this.nameEntry?.dispose(),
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

  private readonly frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    const elapsed = this.last < 0 ? 0 : (now - this.last) / 1000;
    this.last = now;
    if (this.bodyFrom < 0) this.bodyFrom = now;
    else if (!this.bodyLate && now - this.bodyFrom >= COMPILE_DEADLINE_MS) this.bodyLate = true;
    const workStart = performance.now();
    this.feet.clear();

    const paused = this.control.checkPause();
    // A paused frame still draws, but no time passes for anything that plays: logic, animation and sound timers.
    const dt = paused ? 0 : clampDt(elapsed);
    this.viewSeconds += dt;
    this.played += paused ? 0 : elapsed;
    this.update(dt, paused);
    if (!this.raf) return; // a death handed the session a reload, which disposed this run
    // The frame's real seconds, which a talk's partner animates by, unless the view holds still (the pause menu).
    const held = viewHeld(paused), realDt = held ? 0 : clampDt(elapsed);
    // A frame drawn animates by the seconds since the last one drawn, at most one frame's (clampDt); a held view by none,
    // and what it held is dropped, so the first frame after does not jump.
    this.drawDt = held ? 0 : this.drawDt + dt;
    this.drawRealDt = held ? 0 : this.drawRealDt + realDt;
    if (this.control.drawDue(now, held)) {
      if (this.firstDrawn < 0) this.firstDrawn = now;
      this.keepQuality(this.played); // keep-smooth judges the frames drawn, not those the frame-rate limit skips
      this.played = 0;
      this.draw(clampDt(this.drawDt), clampDt(this.drawRealDt), paused !== null);
      this.drawDt = this.drawRealDt = 0;
    }
    const tp = this.clock.timePoint();
    this.ui.updateHud(tp, clampDt(elapsed)); // on real seconds: the card and its trail keep up through a pause or a talk
    if (this.run.status === 'playing') { // not `paused`: read before update, it misses the frame that ends the run
      const sound = this.sound; // after draw: its applyPoses lists the pieces moving as of the last frame drawn
      sound.dt = dt;
      sound.tp = tp;
      sound.hidden = this.night.hiddenIn >= 0;
      sound.silentSteps = this.ui.blackout.active || this.doors.escaping;
      sound.view = this.you.figure !== null ? 'third' : 'first'; // your body shown at the last frame drawn: your steps are its feet's
      this.soundscape.update(sound);
      this.life.footsteps(this.feet, this.player, realDt); // on the real seconds the people are stepped by
      this.updateMusic(tp);
    }
    this.armMusicLater(now);
    this.debug?.update(now, tp, this.player, this.timeScale, this.run.pages, this.night, this.run);

    this.stats?.record(now, elapsed, performance.now() - workStart, this.view.renderer.info);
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
    if (this.opts.graphics.frame(played)) void this.compileAll();
  }

  /**
   * Compiles every material in the scene, the Husks' and the veil's too, so nightfall and the first hide never stall
   * on a shader compile, without waiting on each shader where the browser can (compileAsync). Settles once the shaders
   * are ready: the people show their figures only then (PeopleSystem).
   */
  private compileAll(): Promise<unknown> {
    return this.night.warmUp(() => this.view.compile());
  }

  private update(dt: number, paused: PauseReason | null): void {
    this.walking = false; // until a step of play walks
    this.input.filming = this.cutscene.filming(); // the mouse looks nowhere in a scene
    const input = this.input.poll(); // polled while paused too, so nothing queues up for the resume
    this.frameInput = input;
    if (this.opts.settings.invertY) input.lookDY = -input.lookDY;
    // In touch mode Pause (or Esc) lets go, as Esc frees the pointer lock on a desktop; the next frame pauses. Not in a
    // scene, where Esc held is the skip.
    if (pauseKeyLetsGo(this.control.touch, paused) && input.pause) this.control.disengage('pause');
    this.ui.use = null;
    if (paused) {
      if (this.ui.exitPanel.isOpen) this.ui.overlayKeys(input); // E or Esc still closes the exit panel
      // A lost pointer lock (Esc on a desktop) or the Pause button puts the Chart House board away: the pause menu
      // never sits over it.
      if (paused === 'focus') this.ui.board.close();
      this.ui.holdMap(paused === 'scene'); // a scene puts the board away and hides the mini map at once
      return;
    }
    this.ui.holdMap(false); // the mini map is back on the next map step
    if (this.ui.blackout.active) {
      this.ui.blackout.step(dt); // time stands still under the fade
      return;
    }
    const rules = this.stepRules();
    // The clock also stands still while the door opens, so nothing can end the run under the escape; the final run's
    // night holds at FINAL.holdAt, so its dawn never comes (C24).
    const holdAt = rules.holdNight ? CONFIG.FINAL.holdAt : null;
    // The game seconds this step moves the clock: what a step that is no jump moves it by (clockJumped, below).
    const passed = this.doors.escaping ? 0 : holdClock(this.clock.timePoint(), dt * this.timeScale, holdAt);
    if (this.doors.escaping) this.doors.stepDoor(dt);
    else for (const e of this.clock.advance(passed)) this.onClockEvent(e);
    if (this.run.status !== 'playing' || this.ui.blackout.active) return; // a catch, a win or a vault that sealed the run (the clock never ends it)
    const tp = this.clock.timePoint();
    const night = this.night;
    // Walls are posed for the new time first, so one that closed over the player pushes them out this step.
    const boxes = liveBoxSource(this.world, tp, this.doors.corePose(), this.held);
    const hidden = night.hiddenIn >= 0;
    const free = this.ui.overlayKeys(input) && !hidden;
    const look = LOOK_RATE * this.opts.settings.sensitivity;
    // Right held in third person (never on touch, which has no right button): you stand, and the look orbits the camera
    // round you instead of turning you (ChaseRig.look), its pitch as first person's (invertY applied above).
    const orbiting = input.orbitHeld === true && !this.control.touch && this.chaseWanted();
    const move = orbiting ? ORBIT_STILL : free ? input : { ...input, forward: 0, strafe: 0, sprint: false, crouch: false };
    stepPlayer(this.player, move, hidden ? NO_BOXES : boxes, dt, look);
    this.walking = move.forward !== 0 || move.strafe !== 0;
    this.walkYaw = this.player.yaw + Math.atan2(move.strafe, move.forward);
    this.rig.look(orbiting, input.lookDX * look, -input.lookDY * look, this.player.pitch);
    night.holdView(this.player);
    // Under the opening's black (a New Game's trailer due, not yet started) no panel opens and nothing is offered: the
    // journal, the pen, a page, the exit panel, the board or a talk would hold the trailer, unseen under the black (R17).
    const busy = this.ui.pageOverlay.isOpen || this.ui.exitPanel.isOpen || this.doors.escaping || this.cutscene.openingBlack;
    if (input.journal && !busy && !hidden) this.ui.toggleJournal(); // no journal from inside the vines
    if (input.pen && !busy && !hidden) this.control.openPen();
    this.ui.stepMap(dt, tp);
    if (input.lantern) night.toggleLantern(tp.phase);
    // The run systems' use targets (RunSystem.anchors) are weighed with the built-in ones.
    // No prompt over the Chart House board or the journal, which hide the world: nothing is offered under them.
    const covered = this.ui.board.isOpen || this.ui.journal.isOpen;
    const anchors = this.systems.flatMap((s) => s.anchors?.(tp) ?? []);
    const target = hidden || busy || covered ? null : findInteraction(this.player, this.world, this.run, tp, anchors, rules);
    // Whether the clock jumped since the last step, once for every system (a sleep, a wake, a debug jump, the first step).
    const f: StepFrame = { dt, tp, jumped: clockJumped(this.stepTp, tp, passed), input, player: this.player, target };
    this.stepTp = tp;
    if (hidden) {
      this.ui.use = { kind: 'stepOut' };
      if (input.interact) night.stepOut(this.player, boxes);
    } else {
      this.ui.use = target;
      if (target && input.interact) {
        this.interact(target, f);
        if (this.ui.board.isOpen) this.ui.use = null; // the E that read the board: no prompt on the sheet it just opened
      }
    }
    if (this.doors.escaping) return;
    for (const s of this.systems) s.step?.(f);
    this.stepped = true;
    night.sync(tp);
    const event = night.step(dt, input.forward !== 0 || input.strafe !== 0, this.player, boxes);
    // The Husks that rose this frame (once the big shift is done, or after a debug jump) scream from their burrows: the
    // nearest CONFIG.SCREAM.maxVoices of them.
    for (const c of screamPlan(night.takeRisen(), Math.random, this.player)) this.audio.scream(c.pos, c);
    // A Husk that spotted the player this frame screams where it stands, in its spot hold.
    for (const c of spotScreams(night.takeSpotted(), Math.random, this.player)) this.audio.scream(c.pos, c);
    if (night.airEvent === 'in') this.ui.journal.close(); // no journal from inside the vines, as with a hide by hand
    if (event === 'flush') this.ui.journal.close();
    else if (event === 'caught' && !this.exitWon) this.act({ kind: 'catch' });
    // A waiting scene starts last, once the step has settled: a catch in this very step has started the death fade
    // (the scene's gate waits for it), so the fade is never held under a scene.
    this.cutscene.startNext();
    if (this.cutscene.filming()) this.ui.holdMap(true); // on the frame it starts, not the next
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

  /** What a scene waits for (sceneMayStart): a talk, a menu or overlay, the blackout, a hiding spot, a hidden tab. */
  private sceneGate(): SceneGate {
    const ui = this.ui;
    return {
      talking: this.systems.some((s) => s.holding?.() ?? false),
      menuOpen: this.opts.hooks.menuOpen() || ui.journal.isOpen || ui.pageOverlay.isOpen || ui.exitPanel.isOpen || ui.board.isOpen,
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
      // the vault doors are applied under the fade: the walls are read from the time.
      this.ui.blackout.start(SLEEP_FADE_OUT, () => this.flow({ kind: 'sleep', night: this.clock.day }));
      this.ui.use = null;
    }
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
    const data: SaveData = { ...startSave(this.seed, this.body), people: snapshotPeople(this.people), runner: copyRunner(this.runner), story: copyStory(this.story) };
    this.latest = data;
    this.warnIfRefused(saveSlot(this.opts.kv, this.opts.slot, data, this.ui.journal.marks));
  }

  /** The final run's save (finalSave), resuming at today's dusk at `spot`: to the slot, and held as the latest, so a death in the run reloads it. */
  private writeFinal(spot: Spot): void {
    const day = this.clock.timePoint().day;
    const data = finalSave(this.seed, day, this.run, spot, this.memory.toJSON(), this.people, this.runner, this.story, this.body);
    this.latest = data;
    this.warnIfRefused(saveSlot(this.opts.kv, this.opts.slot, data, this.ui.journal.marks));
  }

  /** The story ended the run (its `end` cue), won: the slot is cleared and the session hears it, with the roll call (P4-PF8). */
  private endRun(e: Ending): void {
    this.flow({ kind: 'win', ending: e });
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

  /**
   * The name entry as the story opens it (Task 32): built on first use (after the session's pause menu, which shares
   * its layer), it takes the keyboard, so every key held is let go of and the mouse freed as it opens, and again as it
   * closes; the press that closes it takes the pointer lock back.
   */
  private namePrompt(): NamePrompt {
    const isOpen = (): boolean => this.nameEntry?.isOpen ?? false;
    return {
      get isOpen() {
        return isOpen();
      },
      open: (suggestion, onDone) => {
        const entry = (this.nameEntry ??= new NameEntry(this.opts.uiRoot));
        this.input.releaseAll();
        this.ui.touchSource.release();
        this.control.freeLock();
        entry.open(suggestion, (name) => {
          this.input.releaseAll();
          this.ui.touchSource.release();
          this.control.requestLock();
          onDone(name);
        });
      },
    };
  }

  /** Collected pages leave the world, and the exit dials light once every page is held. */
  private syncPages(): void {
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
  }

  /**
   * Every turning point of the run comes through here: every dawn (the clock's own, every wake and the debug jumps,
   * ruling R4), a vault shutting, the end of a catch or sleep fade and the win. runFlow decides; this does.
   */
  private flow(e: FlowEvent): void {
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
        return this.opts.hooks.onDeath(this.latest, this.ui.journal.marks.map((s) => [...s]));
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
        const data = dawnSave(this.seed, a.cycle, this.run, this.player, this.memory.toJSON(), this.people, this.runner, this.story, this.body);
        this.latest = data; // held even if storage refuses it: a death still resumes this dawn
        this.warnIfRefused(saveSlot(this.opts.kv, this.opts.slot, data, this.ui.journal.marks));
        return;
      }
      case 'clearSave':
        return clearSlot(this.opts.kv, this.opts.slot);
      case 'end':
        return this.end(a.won, a.ending);
    }
  }

  /**
   * Caught in the open, or sealed in a vault: death. A talk open (it may have opened in this very step) ends with
   * nothing applied, and every overlay closes, so the fade is never held under them; the screen fades to black on "The
   * maze took you.". Under the black the run reloads its last save.
   */
  private onCaught(): void {
    if (this.ui.blackout.active) return;
    this.peopleSystem.endTalk();
    this.ui.closeOverlays();
    this.night.noteCaught();
    this.ui.blackout.start(CAUGHT_FADE_OUT, () => this.flow({ kind: 'caught', night: this.clock.day }), DEATH_CAPTION);
  }

  /**
   * Won or lost (runFlow has cleared the save): every sound stops, the pointer is freed for the end screen's buttons.
   * `ending` is the story's roll call, for the end screen.
   */
  private end(won: boolean, ending?: Ending): void {
    this.ui.endRun();
    this.run.status = won ? 'won' : 'lost';
    this.soundscape.stop();
    this.opts.music.stop();
    this.control.freeLock();
    const { caught, nightsOutside } = this.run;
    const summary: RunSummary = { won, day: hudDay(this.clock.timePoint()), pages: this.pagesFound(), nightsOutside, caught, seed: this.seed };
    if (ending) summary.ending = ending;
    this.opts.hooks.onEnd(summary);
  }

  /**
   * Paused, the view still draws but holds still: no glyph pulse or shake. `realDt` is the frame's real seconds
   * (clamped as dt is), which the run systems and the base's wind and fire animate by even while time stands still (a
   * scene, a talk), and 0 while the view is held (pause viewHeld: every pause but a scene and a talk).
   */
  private draw(dt: number, realDt: number, paused: boolean): void {
    const { scene } = this.view;
    const tp = this.clock.timePoint();
    const shot = this.cutscene.advance(realDt); // a scene's frame on its real seconds, or null: filmed below
    applyPoses(this.maze, this.world, tp, this.doors.corePose(), this.held);
    applyVaultGlyphs(this.maze, this.world, tp, this.viewSeconds);
    // From the frame after the slope first shows (BEYOND_SHOWN is set in the systems' draw, after this pick, so that first
    // frame keeps the held night's light under the ending's flash at full white) the run is drawn in a morning's light,
    // though its clock still holds the night: the held night's 25 m fog and 35 m far plane would hide the slope and its sky.
    const sky = skyAt(this.beyondShown ? ENDING_LIGHT : tp), look = skyView(sky);
    applySky(sky, this.view.lights, scene, look.background);
    if (shot) this.view.dimLights(shot.lights); // once, after applySky, which sets the lights afresh
    this.view.keepSkyFog(this.beyondShown); // and the ending's fog the Sky's with its light, not the exit door's placed colour
    // At night the 25 m fog hides all past 35 m, so none of it is drawn; the plane comes in only once the background
    // is the fog colour, so it never cuts a hard edge at dusk (R17).
    this.view.setFar(look.far);
    this.view.sunDir.copy(sky.sunDir);
    // The wind and the fire on the view's real seconds: a scene's campfire flickers and its grass sways. The flicker is
    // a pure sum of sines (fireFlicker), so the same second always looks the same.
    this.windSeconds += realDt;
    this.base.update(this.windSeconds);
    this.night.animate(dt, realDt); // the burn's Husk on the scene's real seconds
    this.view.setLantern(this.night.lanternOn);
    // The trail: on or off as Settings has it now, and off while a scene films (its prints are the player's, not the
    // scene's); told only on a change, and that hides or shows its root alone, so nothing is added and nothing relinks.
    // Its glow runs on the view's real seconds, as the wind's.
    const trailOn = this.opts.settings.guideTrail && !shot;
    if (trailOn !== this.trailOn) this.trail.setEnabled((this.trailOn = trailOn));
    this.trail.update(realDt, this.player);

    const p = this.player;
    // The grind shakes only the rendered camera; the player's own position never sees it.
    this.eye = eyeHeight(this.eye, p.crouched, dt);
    // Third person (chaseWanted): a scene with a third track filmed with you in it (filmThird); a scene with none filmed as
    // written, from its own camera with no body, the frame first person draws (filmWritten, R29); else the chase behind
    // you, or a talk from the side. A frame the rig cannot place (its arm under minArm, or a talk walled on both sides) is
    // drawn first person, the body hidden.
    const wanted = this.chaseWanted(), filming = shot !== null && shot.third !== null && wanted;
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
    const third = filming ? this.filmThird(shot) : written ? this.filmWritten(tp, shot) : chase && this.placeChase(tp, dt, realDt);
    if (filming) {
      // A scene filmed with you in it (filmThird placed its camera), the sun's shadows following you.
      this.view.followShadow(shot.you!.x, shot.you!.z);
    } else if (shot) {
      // A scene films from its own camera (filmWritten placed it in third person), the sun's shadows following it.
      if (!written) this.view.placeCamera(shot.cam);
      this.view.followShadow(shot.cam.x, shot.cam.z);
    } else if (third) {
      const cam = this.talkFramed ? this.widened(this.rig.cam) : this.rig.cam;
      this.view.placeCamera(cam);
      copyCam(cam, this.lastCam); // where an ease into a scene filmed as written starts (R29)
      this.view.followShadow(p.x, p.z);
    } else {
      this.view.placeEye(p, paused ? 0 : shakeAmplitude(this.maze.moving, p.x, p.z), this.viewSeconds, this.eye);
      this.view.followShadow(p.x, p.z);
    }
    // The yard's grass stands round you while the chase camera draws (and while a scene filmed as written eases out of
    // it), not round the camera 3 m behind you; round the camera itself in every other frame: first person, where it is
    // your eye, and a scene's own camera, which may be a cut-away far from you.
    centreGrassOn(third && !filming ? p.x : null, p.z);
    // The lantern at your hand each frame third person draws, and back on the camera once as it stops: a run that never
    // draws third person never moves it.
    if (third) this.view.mountLantern(this.rig.hand);
    else if (this.lastThird) this.view.mountLantern(null);
    this.lastThird = third;
    this.seeFoliage(third, chase, shot); // the foliage fade's edge for this frame's camera (R32)
    // Your body, shown only then and with the camera out of your head. Its legs keep pace with how far it really moved
    // since the last frame drawn (R18: the figure reads it off the places it is given), so a walk into a wall stands; a
    // crouch with no step holds its clip where it is. In a scene with a third track, where the scene has you; in one
    // filmed as written, where you are, shown only while its ease in still draws the camera out of your head (R29).
    // Something in your hand (the duty's carried, R8) walks and runs with the carry gaits, once it is drawn there (R34:
    // with the props file late, missing or without its model, the plain gaits).
    const carried = this.duties.carried, carrying = carried !== null && this.heldThings.has(carried);
    const bodyShown = third && this.rig.bodyShown && this.bodyIn;
    if (filming) {
      const you = shot.you!;
      this.you.update(you.x, you.y, you.z, you.yaw, false, bodyShown, realDt, null, 0, carrying);
    } else {
      // At a duty's work, in a frame the chase draws, it does the work where it stands (placeChase's workShown).
      const work = third && chase ? this.workShown : null;
      this.you.update(p.x, 0, p.z, this.rig.bodyYaw, p.crouched, bodyShown, realDt, work, this.duties.workTime, carrying);
    }
    // Your touch-downs, while your body is shown: the soundscape hears them. At a run only sprinting, as first person's
    // steps (R33): your walk plays the jog clip. A scene's film of you is no sprint of yours.
    this.you.feet(this.feet, !filming && p.noisy);
    // Your stop, kicking up dust where you stand on dirt or soil, while your body is shown (not in a scene's film of you).
    if (!bodyShown || filming) this.stopWatch.reset();
    else if (this.stopWatch.step(realDt, this.you.groundSpeed)) this.footDust.stop(p.x, p.z);
    // The fog as this frame draws it, from where the camera now stands (the placed fog, stage 3 Task 15): the Sky's colour
    // in the Yard, the corridor's in the maze, in a scene the same dimmed with the lights. Read once the camera is placed,
    // so a cut's first frame has the new place's haze (SR-5). It writes dustFog; getHex() allocates nothing.
    this.dust.update(dt, this.maze.moving, this.view.placedFogColor(this.dustFog).getHex());
    for (const s of this.systems) s.draw?.(dt, realDt); // with the camera placed: the people cull by this frame's view
    this.peopleSystem.view.feet(this.feet); // theirs, as just drawn, near the eye: base life hears them
    this.footDust.update(dt, this.feet, this.dustFog.getHex()); // the frame's touch-downs, yours and theirs, kick up dust (dustFog: the fog just placed)
    // The tools in hand, at the fists as this frame's mixers and proportions left them: yours above, the people's in
    // their draw. None in first person (your body is not shown) nor in a hand that is not fully animated.
    this.heldThings.update();
    this.view.draw();
    // The names over heads, from the camera as just rendered; none while a scene films, a pause holds the game (a talk,
    // a menu) or the journal is open.
    this.ui.nameTags.update(this.peopleSystem.poses, this.view.camera, paused || shot !== null || this.ui.journal.isOpen, this.tagged);
  }

  /**
   * Whether third person draws this frame: Settings has it, your body is in or still coming (R27: the chase is placed
   * from the first frame while it loads, and the body appears once in; first person only with the kit failed, or past
   * its deadline with no body), and you are not hidden in the vines.
   */
  private chaseWanted(): boolean {
    return this.opts.settings.view === 'third' && !this.bodyGone && this.night.hiddenIn < 0;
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
  private placeChase(tp: TimePoint, dt: number, realDt: number): boolean {
    const p = this.player, rig = this.rig;
    const talk = this.peopleSystem.talkSpot;
    // At a duty's work (DutySystem.working) your body does the work, standing, turned to the thing worked at as it turns
    // to the way it walks: the drawn body only, your own facing stays the camera's. Not while you walk (the gait's) or
    // talk (the talk frames you at 2 m). Standing on the thing itself, it keeps the way it faces.
    const work = talk === null && !this.walking ? this.duties.working : null;
    this.workShown = work;
    const boxes = this.boxesAt(tp, p.x, p.z);
    if (work === null) rig.face(this.walking, this.walkYaw, p.yaw, dt);
    else {
      const at = this.duties.workSpot, dx = at.x - p.x, dz = at.z - p.z;
      let to = dx * dx + dz * dz > WORK_FACE_MIN * WORK_FACE_MIN ? Math.atan2(dx, -dz) : rig.bodyYaw;
      // A work that bends to the ground bends where the head goes into nothing: beside a wall you stand against, not into it.
      if (work === 'tend' || work === 'gather') to = bendYaw(p.x, p.z, to, REACH.foot, boxes);
      rig.face(true, to, p.yaw, dt);
    }
    this.talkFramed = talk !== null;
    return talk ? rig.talk(p, this.eye, talk.x, talk.z, boxes) : rig.follow(p, this.eye, boxes, realDt);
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
    return liveBoxSource(this.world, tp, this.doors.corePose(), this.held)(x, z);
  }

  /**
   * Whether `id` gets a name tag this frame: someone you have talked with at least once (knownByName: you have heard
   * their name), whose figure is drawn (in, and not culled). A stranger has none.
   */
  private readonly tagged = (id: NpcId): boolean =>
    knownByName(this.people, id) && this.peopleSystem.view.figure(id)?.root.visible === true;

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

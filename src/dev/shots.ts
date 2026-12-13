import { CONFIG } from '../config';
import { AXE_SPOT, CASE_SPOT } from '../story/beats/lift';
import { BASE_PROPS, WALKIN_HOUSES, footprint, roomAt, toWorld, type BaseBox, type BaseProp } from '../core/baseLayout';
import { GOAT_COUNT, Goats, goatMood, goatSpeed, goatSpot } from '../render/animals';
import type { TimePoint } from '../core/clock';
import { GLOW } from '../core/glow';
import type { ViewSetting } from '../core/save';
import {
  CELL_COUNT, DIRS, MID, SIDE_UNIT, WALL_FACE, anchorOf, canPass, cellCenter, cellIdx, cellXY, edgeCells, edgeCenter, edgeOfSide, neighbor,
  worldToCell, type Dir,
} from '../core/grid';
import { isYard, sectorOfCell } from '../core/sectors';
import { landmarkSpot, type ExitPlacement } from '../core/placements';
import { vaultWarningAt, wallsAt } from '../core/timeline';
import { TRUCK_HOME, doorSpot, truckPoint } from '../core/truck';
import type { Game } from '../game/Game';
import { WORLD_VIEWS, worldViews, type WorldView } from './worldShots';
import { END_VIEWS, endViews, type EndView } from './endShots';
import type { ChaseRig } from '../game/chase';
import type { Interaction } from '../game/interact';
import { guideFor, type Guide, type GuideSource } from '../game/guide';
import { guidePath } from '../game/guidePath';
import type { Input } from '../game/input';
import type { MoveInput } from '../game/player';
import { breakable, burntFlag } from '../people/breakables';
import { CAST, castIndex, type NpcId } from '../people/cast';
import { stationSpot, type StationId } from '../people/duties';
import { heldByPerson } from '../people/held';
import { COURSE } from '../people/runnerPlaces';
import { absentAt } from '../people/lives';
import { placeSpot, type Spot } from '../people/places';
import { PeopleSim } from '../people/sim';
import { newPeople, setFlag, type PeopleState } from '../people/state';
import { TASKS, type DutyRunner, type Frame, type TaskRun } from '../people/tasks';
import { segmentClear } from '../people/walkGraph';
import type { PlaceId } from '../people/places';
import { TASK_BEATS, TASK_SECONDS, workMotion, type Task } from '../people/work';
import { EYE_LINE } from '../render/characters';
import { surfaceAt } from '../render/base/pure/surface';
import { STILL_SPEED } from '../render/playerFigure';
import type { GuidePoint, GuideTrail } from '../render/guideTrail';
import type { GraphicsView } from '../render/gfx/controller';
import type { Preset } from '../render/gfx/settings';
import { sessionSurfaces } from '../render/gfx/surfaces';
import { HuskMesh } from '../render/husk';
import { HERD_NAME } from '../render/husk/herd';
import { CORE_COLOR } from '../render/husk/pure/frame';
import { EXIT_DOOR, type ExitProp } from '../render/props';
import { TOOL_IDS, type ToolId } from '../render/propsFile';
import { VIEW_FOV } from '../render/scene';
import type { Ending, SceneSite } from '../story/beat';
import { BOX_STAND, boxSite } from '../story/box';
import { burrowStart, heartSpot, isBelow, mouthAt } from '../story/burrow';
import { BED_OFF, BOTTOM, bedsOf } from '../story/cutBeds';
import { GARDEN_SPOT } from '../story/deep';
import { FIVE, GREY_ORIGIN, greyWorld, type GreyWay, type GreyWorldId } from '../story/grey';
import { copyGrey } from '../story/greySave';
import { FOOT, kitRoute, lookAt, perchOf, topOf, type Route } from '../story/climbRoute';
import type { PatchNote } from '../story/devlog';
import { climbSite, sapSite } from '../story/deepSites';
import type { StagePose } from '../story/director';
import { completeMission } from '../story/missions';
import { resolveAt, type SceneCall, type SceneCue } from '../story/scene';
import { F, MEMORY_PEOPLE, mission, type SceneId } from '../story/ids';
import { movieSite } from '../story/oldMovies';
import { RIGHT_ROOT, rootWalls } from '../story/rootWalls';
import { SCENES, sceneFor } from '../story/scenes';
import { insideGate, nearestGate, rescueSite, trapCellOk } from '../story/sites';
import { GATE_NAMES } from '../story/targets';
import { WINDED } from '../story/beats/climb';
import { cacheSpot } from '../story/beats/rescue';
import { STAND_HUSKS, exitSites, standHuskOf, standLayout, standLook, walkOutRoute } from '../story/exitStand';
import { partCell, type PartId } from '../story/truck';
import { socketSite, trapSpot } from '../story/beats/fire';
import { placeShare } from '../render/maze/pure/shade';
import { YARD_GATES, placedShare } from '../render/gfx/placedFog';
import type { World } from '../core/world';
import * as THREE from 'three';
import type { MazeMeshes } from '../render/maze';
import { NEAR_MESH } from '../render/maze/nearDetail';
import { TUFT_REACH } from '../render/maze/pure/kit';
import { fireSeat } from '../render/base/yard';
import { CAMPFIRE, FIRESIDE, GLOW_DAYS, PRESETS, ROOM_BACK, SETTLE_MS, corridorYaw, glowNight, goBelow, heartStand, pastOpening, roomStand, yawToward } from './bench';
import { MASK_LAYER, maskMeshes, onMaskLayer } from './lookMask';

// The screenshot tool (dev server only: main.ts runs it for ?shots=1&preset=<p>, scripts/shots.mjs drives it): one New
// Game on the benchmark's seed in slot 3 at a fixed preset, as the benchmark plays, put in one view after another (the
// cookhouse at breakfast, the base and a corridor at three times of day, a hide spot at night, three of Phase 4's
// story sets, and four more it needs: its shaft, a core and a vault's glyph at night, and the exit by day; then Task 8's
// night against today's renderer, read in crops, and its previews). Each view settles for SETTLE_MS, then the page logs
// `SHOT <name> {luma, centre, calls, reads, crops, period}` (the frame's luma, its centre half's, its draw calls,
// whether it reads as a night frame, and the luma and colour of its crops, if it has any, with their means over a
// core's pulse) and waits for `window.__shotTaken()` (the script calls it once
// it has the picture) before the next. A live light from the sky bakes each view's sky afresh (jump), so the order the
// views come in does not change them. A view that cannot be reached logs `SHOT-SKIPPED <name> <why>` instead, and the
// next is shot all the same; `SHOTS done` ends it, and `SHOTS failed <why>` stops it early. It drives the run
// through what Game exposes (clock, player, night, world, people, view, cutscene) and touches no story file. Three flags
// change what it does: bare=1 draws without the finishing passes on the route the preset chose (R3-11), step=1
// runs the step drill instead of the views (stepDrill, R3-8), and view=third draws the run in third person (the
// TP_VIEWS are skipped without it). The parsing and the maths are pure and tested
// (tests/dev/shots.test.ts); the rest needs a browser. Run it only on a throwaway browser profile (scripts/shots.mjs
// makes one): it overwrites the graphics settings and save slot 3.

export type ShotName =
  | 'base-breakfast'
  | 'base-afternoon' | 'base-dusk' | 'base-night'
  | 'corridor-afternoon' | 'corridor-dusk' | 'corridor-night' | 'corridor-night-lantern'
  | 'hide-night'
  | 'shaft' | 'story-dark' | 'ending'
  | 'shaft-night' | 'core-prop-night' | 'vault-glyph-night' | 'exit-day'
  | 'people-breakfast' | 'people-day' | 'people-talk' | 'people-low' | 'people-cast'
  | 'people-dusk' | 'people-sit' | 'people-night' | 'people-scream' | 'people-crown'
  | 'portrait-front' | 'portrait-turn' | 'hand-rest' | 'hand-work'
  | 'dusk-west' | 'dawn-east' | 'coat-close' | 'seat-close'
  | 'hut-eaves' | 'cook-eaves' | 'hut-eaves-dusk' | 'cook-eaves-dusk'
  | 'portrait-eyes' | 'portrait-profile' | 'portrait-beard' | 'portrait-dusk'
  | 'portrait-shade' | 'portrait-night'
  | 'stone-rake' | 'stone-corner' | 'paving-close' | 'paving-glint' | 'paving-lantern'
  | 'gate-close-lantern' | 'shift-iron-day' | 'hide-day' | 'ivy-close' | 'fern-close'
  | 'hide-close' | 'hide-lantern' | 'ivy-up' | 'stone-lantern' | 'shift-track'
  | 'statue-face' | 'statue-lamp' | 'statue-drape' | 'statue-dusk'
  | 'fountain-day' | 'fountain-lamp' | 'arch-day' | 'sun-day' | 'standing-stones' | 'tree-relic'
  | 'vault-glyph-day' | 'vault-glyph-lamp' | 'root-lamp'
  | 'page-night-5' | 'page-night-15' | 'husk-night-10' | 'husk-night-20' | 'husk-night-10-lantern' | 'husk-night-20-lantern'
  | 'husk-night-30' | 'husk-night-34' | 'husk-night-36'
  | 'story-dark-night' | 'husk-burns' | 'ember-gate' | 'ember-burrow'
  | 'story-post' | 'story-post-course'
  | 'fields-sown' | 'fields-ripe' | 'cage-rise'
  | 'maze-programs' | 'gate-night-5-lantern' | 'landmark-day' | 'ivy-long-day' | 'core-prop-day'
  | 'maze-dusk' | 'maze-dusk-up' | 'gate-dusk' | 'gate-day' | 'yard-dusk-tops' | 'corridor-ns-noon' | 'corridor-ns-morning' | 'rescue-dawn-30' | 'rescue-dawn-70'
  | 'corridor-dusk-deep'
  | 'husk-night-10-twin'
  | 'story-stone' | 'story-slab' | 'story-trap-burnt' | 'story-socket' | 'story-socket-filled' | 'story-timber'
  | 'ending-out' | 'ending-back' | 'ending-sky' | 'story-programs'
  | 'guide-day' | 'guide-dusk' | 'guide-night'
  | 'tp-wall' | 'tp-orbit'
  | 'board-near' | 'board-far' | 'chart-map'
  | 'held-farmer' | 'held-ringer'
  | 'held-cook' | 'carry-you' | 'dust-run'
  | 'crops-ripe' | 'crops-sown' | 'crops-cut' | 'goats' | 'goat-walk' | 'goat-graze' | 'goat-idle' | 'store-food'
  | 'house-day' | 'house-night' | 'house-bed' | 'room-hut' | 'room-hut-dusk' | 'room-cook' | 'room-workshop' | 'room-healer' | 'room-chart' | 'room-tower' | 'door-third'
  | (typeof LIFE_VIEWS)[number]
  | (typeof YARD_VIEWS)[number]
  | (typeof TRACK_VIEWS)[number]
  | (typeof WIND_VIEWS)[number]
  | (typeof SIGHT_VIEWS)[number]
  | (typeof BEYOND_VIEWS)[number]
  | WorldView
  | EndView;

/**
 * The night as it plays, measured against today's renderer (Task 8, R8-1): a page's glow on a dark wall from 5 m and
 * 15 m, and a Husk down the corridor at 10 m and 20 m with the lantern out and lit, each read in crops (ShotReading's
 * crops) as well as whole. Appended to SHOTS after the views before them; shot before the ending, as every view is
 * (shotOrder).
 */
export const NIGHT_TODAY_VIEWS = [
  'page-night-5', 'page-night-15', 'husk-night-10', 'husk-night-20', 'husk-night-10-lantern', 'husk-night-20-lantern',
] as const satisfies readonly ShotName[];

/**
 * Stage 5 Part B's no-Husk twin (B3, the floor's N3): husk-night-10 with the herd hidden, the same eye and the same
 * `wall` and floor crops, shot straight after it in the same page load (FOLLOWS), so the difference of the two (washOf)
 * is the core light's own wash on the wall, and High's bake noise cancels in it. No jump, so no bake of its own: the
 * night is cleared on its pair's clock, held still (hideHerd). Appended to SHOTS after the blocks before it.
 */
export const NIGHT_TWIN_VIEWS = ['husk-night-10-twin'] as const satisfies readonly ShotName[];

/**
 * The follow-on rule: a view that reads against the one shot just before it on the page (its leader). Asking for it
 * brings its leader (shotsWanted), it is shot straight after it (shotOrder), and it skips itself if its leader was not.
 */
export const FOLLOWS: Readonly<Partial<Record<ShotName, ShotName>>> = {
  'husk-night-10-twin': 'husk-night-10',
  'wind-talk-b': 'wind-talk-a',
  'wind-burn-b': 'wind-burn-a',
};

/**
 * Stage 1b's R8-7 track (F1-4): from EVENING (dusk 0) through DUSK, EMBER, GLOAM and MOONSET to the night's settled
 * level (night 12 s), on day 1. And dawn's first seconds (M-5), read alongside it, outside the rule.
 */
export const DUSK_TRACK: readonly TimePoint[] = [
  ...[0, 6, 12, 20, 28, 36, 45, 50, 55.2, 56.8, 58.4, 60].map((t) => ({ day: 1, phase: 'dusk' as const, t })),
  ...[3, 6, 12].map((t) => ({ day: 1, phase: 'night' as const, t })),
];
export const DAWN_INFO: TimePoint = { day: 1, phase: 'dawn', t: 3 };

/** A track view's name: where it stands (corridor-dusk's eye or base-dusk's) and its time point, e.g. track-corridor-dusk-55.2. */
export function trackName(where: 'corridor' | 'base', tp: TimePoint): string {
  return `track-${where}-${tp.phase}-${tp.t}`;
}

/**
 * Stage 5 Part B's dusk track (PB7, in place of stage 1b's scratch driver): corridor-dusk's and base-dusk's views at each
 * point of DUSK_TRACK and at DAWN_INFO, the corridor's first (trackName's names, written out so they are ShotNames),
 * each on a clock held at its point to its SHOT. Their frame means are R8-7's track (trackFaults). Appended to SHOTS after
 * NIGHT_TWIN_VIEWS.
 */
export const TRACK_VIEWS = [
  'track-corridor-dusk-0', 'track-corridor-dusk-6', 'track-corridor-dusk-12', 'track-corridor-dusk-20', 'track-corridor-dusk-28',
  'track-corridor-dusk-36', 'track-corridor-dusk-45', 'track-corridor-dusk-50', 'track-corridor-dusk-55.2', 'track-corridor-dusk-56.8',
  'track-corridor-dusk-58.4', 'track-corridor-dusk-60', 'track-corridor-night-3', 'track-corridor-night-6', 'track-corridor-night-12',
  'track-corridor-dawn-3',
  'track-base-dusk-0', 'track-base-dusk-6', 'track-base-dusk-12', 'track-base-dusk-20', 'track-base-dusk-28',
  'track-base-dusk-36', 'track-base-dusk-45', 'track-base-dusk-50', 'track-base-dusk-55.2', 'track-base-dusk-56.8',
  'track-base-dusk-58.4', 'track-base-dusk-60', 'track-base-night-3', 'track-base-night-6', 'track-base-night-12',
  'track-base-dawn-3',
] as const;

/**
 * Stage 5 Part B's wind pairs (C10: the wind froze in scenes and talks, fixed upstream by 758a182): a talk with Rook
 * at the fire, and the burn's scene in the maze, each shot twice a second apart (WIND_GAP_MS), the -b on its -a's view
 * kept up (KEEPS), so a crop of what the wind moves (the fire, the grass; the tufts, the mist) differs between them
 * (windMoved) and a crop of what it does not (`still`) does not. One SHOT a view: runShots' loop is unchanged (m15).
 */
export const WIND_VIEWS = ['wind-talk-a', 'wind-talk-b', 'wind-burn-a', 'wind-burn-b'] as const;
/** The leaders whose view stays up for their follower (Handover): a wind pair's -a. The twin's pair is undone as before. */
export const KEEPS: ReadonlySet<ShotName> = new Set<ShotName>(['wind-talk-a', 'wind-burn-a']);

/**
 * Stage 5 Part C's views (C1), appended after WIND_VIEWS: the story's pieces in close-up, each at its own beat's site and
 * the moment its scene is at its best (PART_C_AT), then the ending at three more moments, then the story's compile check.
 * story-stone is the fallen stone (rescueFound's kneel), story-slab the cache's slab as it is dragged (cacheSettle),
 * story-trap-burnt the trap after the burn (huskBurns), story-socket and story-socket-filled the core door's socket empty
 * and filled (coreDoor), story-timber the first beam jammed in a gate (finalStart); all at night but the timber, at dusk.
 * The lit trap is husk-burns (T8_PREVIEWS, at BURN_AT), so it is not shot twice. ending-out has the door behind the camera
 * as the column walks out, ending-back looks back at the grass, ending-sky is the sky after the cut. story-programs is the
 * compile check: shot alone on a fresh page (?only=story-programs), it plays every first show the story has, one step
 * each (PROGRAM_STEPS), and carries the renderer's program count before its first frame and at its end, as
 * maze-programs does (ShotReading.programs): equal means nothing compiled on the way, and what each step made is named
 * under it (`steps`).
 */
export const PART_C_VIEWS = [
  'story-stone', 'story-slab', 'story-trap-burnt', 'story-socket', 'story-socket-filled', 'story-timber',
  'ending-out', 'ending-back', 'ending-sky', 'story-programs',
] as const satisfies readonly ShotName[];
/** The views the ending's light and open wall outlast: shot last, in this order (shotOrder). */
export const ENDING_VIEWS = ['ending', 'ending-out', 'ending-back', 'ending-sky', 'story-programs'] as const satisfies readonly ShotName[];

/** A Part C view that shoots one scene: every one but the compile check. */
type PartCView = Exclude<(typeof PART_C_VIEWS)[number], 'story-programs'>;

/** The first of `id`'s cues `which` takes, by its time: a re-timed scene moves the view with it. */
function cueTime(id: SceneId, what: string, which: (c: SceneCue) => boolean): number {
  const cue = sceneFor(id).cues.find(which);
  if (!cue) throw new Error(`the scene "${id}" has no cue for ${what}`);
  return cue.t;
}
const propCue = (prop: string, state?: string) => (c: SceneCue): boolean => c.kind === 'prop' && c.id === prop && (state === undefined || c.state === state);
/** The ending's camera keys: the two before its cut are the moments the ending's out and back views stand at; the cut is the sky's. */
const endingKeys = (): { out: number; back: number; cut: number } => {
  const keys = sceneFor('ending').camera, cut = keys.findIndex((k) => k.cut);
  if (cut < 2) throw new Error('the ending has no cut after two camera keys');
  return { out: keys[cut - 2].t, back: keys[cut - 1].t, cut: keys[cut].t };
};

/**
 * Each Part C view's moment, in its scene's own seconds, read from the scene's data (never a literal), so a story re-time
 * moves the view with it: story-stone two seconds into the kneel (rescueFound's second camera key), story-slab 0.4 s into
 * the slab's drag (cacheSettle's `slab` sound), story-trap-burnt 0.6 s after the trap is set burnt, story-socket 2 s into
 * coreDoor (the socket is set empty at 0) and story-socket-filled 1 s after it is set filled, story-timber 1 s after
 * finalStart's first beam goes in; ending-out and ending-back are the ending's two camera keys before its cut, and
 * ending-sky is 2 s past the cut.
 */
const partCMoments = (): Record<PartCView, number> => ({
  'story-stone': sceneFor('rescueFound').camera[1].t + 2,
  'story-slab': cueTime('cacheSettle', 'the slab sound', (c) => c.kind === 'sound' && c.id === 'slab') + 0.4,
  'story-trap-burnt': cueTime('huskBurns', 'the trap burnt', propCue('trap', 'burnt')) + 0.6,
  'story-socket': cueTime('coreDoor', 'the socket', propCue('socket')) + 2,
  'story-socket-filled': cueTime('coreDoor', 'the socket filled', propCue('socket', 'filled')) + 1,
  'story-timber': cueTime('finalStart', 'the first timber', propCue('timber')) + 1,
  'ending-out': endingKeys().out,
  'ending-back': endingKeys().back,
  'ending-sky': endingKeys().cut + 2,
});
export const PART_C_AT: Readonly<Record<PartCView, number>> = /* @__PURE__ */ partCMoments();

/**
 * Stage 5 Task 9's far views: a Husk at night with the lantern out, 30, 34 and 36 m down a corridor (huskAt, with stage
 * 1b's crops), all three down one corridor of these depths (huskDepths): the core still seen at 30 m, and faded by 34 m
 * and 36 m with no pop (the story's cores seen to about 32 m, gone by 35 m). In SHOTS just before NIGHT_TODAY_VIEWS, so
 * the blocks after it keep their places counted from the end; scripts/shots.mjs takes each picture by its name.
 */
export const HUSK_FAR_DEPTHS = [30, 34, 36] as const;
export const HUSK_FAR_VIEWS = ['husk-night-30', 'husk-night-34', 'husk-night-36'] as const satisfies readonly ShotName[];

/**
 * Task 8's previews, before and after its light: the story's dark at night (Found's watchers with its lights all
 * the way down, as story-dark is by day), the trap's burn with its Husk in shot (huskBurns), and EMBER's light as the
 * gates close, on a gate and on a burrow (two frames: no straight run near the Yard sees both on the shots' seed).
 * Appended after NIGHT_TODAY_VIEWS.
 */
export const T8_PREVIEWS = ['story-dark-night', 'husk-burns', 'ember-gate', 'ember-burrow'] as const satisfies readonly ShotName[];

/**
 * Stage 2 Task 13's story views, before and after the base's swap: the runner test's intro (testIntro) from its camera
 * at the start post (act1's POST_VIEW), on Mara's face and then down the course. Appended after T8_PREVIEWS.
 */
export const T13_VIEWS = ['story-post', 'story-post-course'] as const satisfies readonly ShotName[];

/**
 * Stage 2 Task 14's compile checks: the fields' first sown stage, their first ripe stage and the cage's first rise, each
 * the one thing in the base that shows long after the run's compile (a bed turns at a dawn; the cage comes up on a cage
 * day). Each carries the renderer's program count before the change and after it (ShotReading.programs): equal means
 * nothing compiled mid-run. Appended after T13_VIEWS.
 */
export const T14_VIEWS = ['fields-sown', 'fields-ripe', 'cage-rise'] as const satisfies readonly ShotName[];

/**
 * Stage 3 Task 14's compile check: the maze's first minute in look C, from the corridor by afternoon through its dusk (the
 * mist sheets), a night's first wave (the shift walls grinding, their dust, the locks rising) with the lantern lit and two
 * Husks out, and a jump of over 100 m (the near detail refilled round the eye), back to the corridor. It carries the
 * renderer's program count before its first frame and at the end, with the programs made between (ShotReading.programs):
 * equal means nothing compiled on the way. Shot alone on a fresh page (?only=maze-programs), the count before is all the
 * run's build made, read at its first frame (atFirstDraw): the build's warms at the end of its task are in it (jtidy).
 * Appended after T14_VIEWS. Then its Step 8 check (desktop-3a's ruling): a shut gate at night seen from GATE_SEEN m out with
 * the lantern lit, read in crops of its leaves (`leaf`) and the wall beside it on each side (`wall<side>`): within the
 * lantern's reach the leaf must show lit, not as a black hole, as the player tells by it that the way is shut. Then two of
 * its carried picture checks, by afternoon: a landmark at its foot (F-8: no plinth step before what stands on a wall), and
 * the hanging curtain that reaches furthest down, on a face along a straight corridor (ledger 161: the ivy against the
 * mockup's long curtains), and core-prop-night's story prop by day (F-36: nothing of the near detail through it).
 */
export const S3_T14_VIEWS = [
  'maze-programs', 'gate-night-5-lantern', 'landmark-day', 'ivy-long-day', 'core-prop-day',
] as const satisfies readonly ShotName[];

/**
 * Stage 3 Task 15's views, for the corridor's fog at a low sun (the placed fog). maze-dusk stands deep enough in a corridor
 * for its fog to be all the corridor's (deepView: F-15's view, the corridor views standing where it is about a sixth), and
 * maze-dusk-up looks up from there at the wall tops and the slot of sky over them (SR-1(d): no seam where the fog meets the
 * dome); gate-dusk looks back from GATE_DUSK_SEEN m out through an open gate into the Yard; yard-dusk-tops looks from the
 * Yard at its north wall's top and the sky over it (SR-1(d) where the fog is the Sky's). corridor-ns-noon and -morning
 * stand in a north-south corridor with its floor open to the sun from the south (nsCorridor: ledger 160, the bounce of
 * every sun above 30°). rescue-dawn-30 and -70 are act 2's dawn rescue (dawnSafe, at a cache in the full fog) at its
 * lights' first cue, 0.3, and its second, 0.7 (SR-1(c): the story session judges the colour on them). corridor-dusk-deep,
 * added in fix round 1 (the controller's ruling), is Task 15's headline beside maze-dusk.jpg: level down a long corridor
 * (DEEP_LONG steps or more), standing DEEP_CLEAR m or more from every door (clearOfDoors), so no gate's hold reaches it; the
 * dusk floor (F-35, SR-1(c)) binds it too. Gate-day repeats the open gate in daylight, with the opposite wall
 * beyond the far plane. Look for sky showing through that wall just above the horizon.
 */
export const S3_T15_VIEWS = [
  'maze-dusk', 'maze-dusk-up', 'gate-dusk', 'yard-dusk-tops', 'corridor-ns-noon', 'corridor-ns-morning', 'rescue-dawn-30', 'rescue-dawn-70',
  'gate-day', 'corridor-dusk-deep',
] as const satisfies readonly ShotName[];

/**
 * The guide's views (docs/superpowers/specs/2026-11-29-guide-design.md): the HUD's Today card and its footprint trail
 * (render/guideTrail) as the game's own guide lays them, each held until both have caught up with its set-up
 * (guideShown). guide-day stands by the woodcutting's tree in the NW forest at noon, the task at its carry with the logs
 * in hand, the trail on the walk graph to the woodpile; guide-dusk stands three cells out from a gate at dusk, the card's
 * way home leading back through it; guide-night is guide-day's trail by night, its glow in the dark. Appended after
 * PART_C_VIEWS; shot before the ending's views, as every view is (shotOrder).
 */
export const GUIDE_VIEWS = ['guide-day', 'guide-dusk', 'guide-night'] as const satisfies readonly ShotName[];
/** A guide view. */
export type GuideView = (typeof GUIDE_VIEWS)[number];

/**
 * The third-person views (the third-person plan's Task 7), shot only on a page that asked for third person (?view=third,
 * viewRequested, which runShotsPage draws the run in): without it each is skipped with THIRD_NOT_ASKED (thirdOnly), and
 * every view before them shoots in first person as it did. tp-wall stands you with a wall TP_WALL_BACK m behind, so the
 * chase's arm is cut short, CHASE.clear off it (wallStand); tp-orbit holds the right-button orbit TP_ORBIT_YAW round to
 * your face (holdOrbit). (Main's tp-arrival, tp-trailer and tp-climb filmed the cage arrival's third track, which this
 * game's opening, Found, does not have.) Appended after GUIDE_VIEWS; shot before the ending's views, as every view is
 * (shotOrder).
 */
export const TP_VIEWS = ['tp-wall', 'tp-orbit'] as const satisfies readonly ShotName[];

/**
 * Beta stage 09's views, out in the grey zone (game/grey), on an afternoon, through a hole in the outer wall by the Yard
 * (Game.grey.enterGrey, as stage 08's ways out call it), home again after, with the worlds seen as they were:
 * - grey-out: on the grey as you come out, looking away from the wall over the floor to the worlds' cubes far off;
 * - grey-wall: turned back to the wall, its hole open and pink-edged; grey-door: a door-tool door's; grey-shut: the
 *   hole patched once shut, from far enough out (45 m) that its shutting is no Off the Map;
 * - grey-jump, grey-rally, grey-pal, grey-signal, grey-untitled: each world from just outside its cube, its protagonist
 *   waiting; grey-maze: MAZE!!, there once all five are seen.
 * Shot on a page in each view (?view=third), they are both views: in third person your body is its outline. Among the
 * sights (SIGHT_VIEWS), before the glow's and those below the roots.
 */
export const GREY_VIEWS = [
  'grey-out', 'grey-wall', 'grey-door', 'grey-shut',
  'grey-jump', 'grey-rally', 'grey-pal', 'grey-signal', 'grey-untitled', 'grey-maze',
] as const;
/**
 * The redesign's new sights (the forgotten names' end-to-end test), each set up through what its own beat reads (a
 * flag, a use, the clock) or filmed from its own movie, and undone after:
 * - husk-rag: two Husks stood close in the lantern's light, Mara's and your own, each with its rag (people/husks).
 * - roots-grown, roots-burnt: the root wall over the sealed door, from the same eye, before and after its burn.
 * - box-shut, box-open, box-wide: the wayfinders' box by the Chart House door from gunTaken's own first shot, shut (the
 *   player's eye there) and open (the film), and from further back with Mara beside it.
 * - truck-broken, truck-fixed: the truck in her bay the day after, Lio at her door; part-wheel, part-battery: each part
 *   where it lies in the maze, Lio beside it.
 * - landing-rest, landing-wreck: the stores' landing in the yard's middle from one eye, on an afternoon no wreck comes
 *   and on a wreck day's, its crates set down beside it (game/baseLife's storesAt).
 * - route-foot, route-up: Kit's route up the north wall as the climb's beat takes you up it (story/beats/climb), from
 *   the first mark, at the wall's foot, and from a few marks up, the look on the next mark, which is the lit one.
 * - climb-top, ladder-raised, ladder-spikes, ladder-air, stack-tall (beta stage 05): on the base's north wall top over
 *   the rim of Kit's route, looking along it with the dev's notes in the air; the walls raised by the ladder's first fix
 *   from a few marks up the 13; the last mark under the rim with the second fix's spikes, and with the third's air
 *   wall; a stack of twelve logs in the Yard. Shot on a page in each view (?view=third), they are both views.
 * - sap-root: Sol's root at the forest's edge, Sol beside it.
 * - garden-climb, garden-top: ending 14's movie at the wall's top and over the garden.
 * - glow-night, glow-night-lantern: the first night the seed's roots glow, the clock held in the glow, the night's own
 *   Husks out and three more held near (one down the corridor, two a cell to either side of it, behind its walls).
 * - burrow-start, burrow-start-day, burrow-sleeper, burrow-heart: down in `_cut/` as the lift's ride leaves you (goBelow),
 *   the lantern lit: the landing by the sign by night and by day (the same picture, if below is dark at any hour; by
 *   day the beds down the passage are slept in), Juno's bed by day from a crouch along its passage, and the heart
 *   room's two machines and its door from its far end by night (NPC_10's bed past the door empty, the shirt on it).
 * - end7-alive, end7-dead, end7-fire: ending 7's movie on the heart before and after the shot, gone down for as the
 *   run has you when it plays, and at the base's fire.
 * Appended after GUIDE_VIEWS; shot before the ending's views, as every view before them is (shotOrder). The views that
 * go below come last: the page's endings book keeps ending 13 from the first of them to the page's end.
 */
export const SIGHT_VIEWS = [
  'husk-rag',
  'roots-grown', 'roots-burnt',
  'box-shut', 'box-open', 'box-wide',
  'truck-broken', 'truck-fixed', 'part-wheel', 'part-battery',
  'landing-rest', 'landing-wreck',
  'route-foot', 'route-up',
  'climb-top', 'ladder-raised', 'ladder-spikes', 'ladder-air', 'stack-tall',
  'sap-root',
  'garden-climb', 'garden-top',
  ...GREY_VIEWS,
  'glow-night', 'glow-night-lantern',
  'burrow-start', 'burrow-start-day', 'burrow-sleeper', 'burrow-heart',
  'end7-alive', 'end7-dead', 'end7-fire',
] as const;
/**
 * The sights that show the slope beyond the exit door, shot after the ending's views (shotOrder): each brings the
 * ending's light and open wall itself, and they stay. exit-stand is the stand's own eye in the doorway on the twenty
 * Husks stood on the landing, exit-stand-near the same from STAND_NEAR m out past the door. Then two movies, each at
 * the moments that show the maker's house: ending 8's (your walk out past those who left, the lit window, her door
 * shut, open with her in it, and her line) and ending 20's (the heart alive and given, Hollis at her open door, her
 * line, and everyone walking out of the maze).
 */
export const BEYOND_VIEWS = [
  'exit-stand', 'exit-stand-near',
  'end8-walk', 'end8-window', 'end8-house', 'end8-door', 'end8-line',
  'end20-heart', 'end20-given', 'end20-house', 'end20-line', 'end20-out',
] as const;

/** The sights that are a movie's frame: the scene each is filmed from, and the second of it the view holds (filmScene). */
export const SIGHT_FILMS = {
  'box-open': { id: 'gunTaken', at: 1.2 },
  'garden-climb': { id: 'end14', at: 5.2 },
  'garden-top': { id: 'end14', at: 12 },
  'end7-alive': { id: 'end7', at: 2.5 },
  'end7-dead': { id: 'end7', at: 4.4 },
  'end7-fire': { id: 'end7', at: 12 },
  'end8-walk': { id: 'end8', at: 3 },
  'end8-window': { id: 'end8', at: 5.8 },
  'end8-house': { id: 'end8', at: 7 },
  'end8-door': { id: 'end8', at: 9 },
  'end8-line': { id: 'end8', at: 10.8 },
  'end20-heart': { id: 'end20', at: 3 },
  'end20-given': { id: 'end20', at: 8.5 },
  'end20-house': { id: 'end20', at: 12 },
  'end20-line': { id: 'end20', at: 17 },
  'end20-out': { id: 'end20', at: 23 },
} as const satisfies Partial<Record<(typeof SIGHT_VIEWS)[number] | (typeof BEYOND_VIEWS)[number], { id: SceneId; at: number }>>;
/** A sight that is a movie's frame. */
export type SightFilm = keyof typeof SIGHT_FILMS;

/**
 * The duty board and the Chart House map, in the afternoon (base detail, part 2): board-near stands 2.5 m in front of
 * the board's face (today's notice must read there), board-far 15 m back (its "DUTIES" header must read), chart-map 4 m
 * in front of the Chart House's map (its title and zone letters). Placed from BASE_PROPS and toWorld only, so the same
 * views shoot on a tree without the board's words, for a before and after. In SHOTS after TP_VIEWS, before the beta's sights.
 * (Main's lift close-ups, LIFT_VIEWS, are not here: the beta draws no headframe, winch or rising car to shoot.)
 */
export const BOARD_VIEWS = ['board-near', 'board-far', 'chart-map'] as const satisfies readonly ShotName[];

/**
/**
 * The tools in hand in pictures (base detail part 4, R12), to check render/held's grip table by: each shot in first
 * person on any page, on a held clock (heldAt) at a moment its person stands at that work (workMoment, HELD_AT).
 * held-farmer is by day, a crouch's eye (chest height) 2 m from Sol hoeing the fields' row, looking at the haft
 * between his hands and the blade; held-ringer is Kit at the dusk bell, from beside her, her hands low in the frame and
 * the rope running up the tower's face above them. Each waits for the tool, or the rope, to show in a frame
 * (HeldThings.showing), and is skipped with its reason when nobody is at that work then or it never shows. Placed
 * after BOARD_VIEWS, before the beta's sights (which stay last in SHOTS).
 */
export const HELD_VIEWS = ['held-farmer', 'held-ringer'] as const satisfies readonly ShotName[];
export type HeldView = (typeof HELD_VIEWS)[number];

/**
 * Part 4's movement in pictures (base detail part 4, Task 11's views), appended after HELD_VIEWS. held-cook is Tamsin,
 * the cook, at her pot on the hearth inside the cookhouse (her bench step, people/work kitchen, since part 6b), seen
 * from beside her in the room: shot as the held views are (heldView), in first person on any page. carry-you is you, in third person, walking west away from the
 * serving spot with a meal's bowl hanging in your hand (CARRY_AT); dust-run is you sprinting south down the
 * north-south cross path, the dust your feet kick up on its dirt trailing behind you (DUST_AT). Those two are
 * third-person views (thirdOnly: skipped without ?view=third), each with the orbit held ahead of you to your right
 * (holdOrbit), looking back at you, and your legs driven through the input the run reads (holdMove) only once all is
 * in, so you go for the settle's own SETTLE_MS before the picture (goView). Shot before the ending's views, as every
 * view is (shotOrder).
 */
export const MOVE_VIEWS = ['held-cook', 'carry-you', 'dust-run'] as const satisfies readonly ShotName[];
/**
 * Part 5's farm in pictures (base detail part 5), appended after MOVE_VIEWS, before the beta's sights: each by day 1's
 * afternoon, from a standing eye. crops-ripe, crops-sown and crops-cut are the four fields at once, every bed ripe, sown
 * or harvested (bare and cut: its stubble), from the track between the pen and the fields, field1's wheat and field2's
 * cabbages near, field3's beans and field4's squash beyond; goats is the pen from outside its fence, the goats walking,
 * grazing and idle about it; goat-walk, goat-graze and goat-idle are one goat close, side on, walking, putting its head
 * down to graze and standing about (goatMoment; ?goatStep=k shoots k × GOAT_STEP s on, for a series); store-food is the cookhouse's east end with the store's baskets of the harvest against its
 * wall (the stores' crops, up to 8) and the serving table's bowls at its front corner beyond (the stores' meals, up to 6),
 * the stores set full. Each puts what it set back after.
 */
export const FARM_VIEWS = ['crops-ripe', 'crops-sown', 'crops-cut', 'goats', 'goat-walk', 'goat-graze', 'goat-idle', 'store-food'] as const satisfies readonly ShotName[];
/**
 * Base detail part 6a's walk-in houses: a hut from outside by day, at night as its lamp is lit and after bed time with its
 * curtains drawn; inside a hut (and at dusk, its lamp lit), the cookhouse, the workshop, the healer's and the Chart House
 * by afternoon; the bell tower's ground room; and you walking up to a hut's door in third person as it swings open
 * (thirdOnly: skipped without ?view=third). The rooms' views wait for the props file (their furniture). After the
 * farm views, before the sights.
 */
export const HOUSE_VIEWS = [
  'house-day', 'house-night', 'house-bed', 'room-hut', 'room-hut-dusk', 'room-cook', 'room-workshop', 'room-healer', 'room-chart', 'room-tower', 'door-third',
] as const satisfies readonly ShotName[];

/**
 * Base detail part 6b's people living in the houses: hut 1 at night with Rook, Pell and Kit asleep in their beds;
 * inside the cookhouse as Tamsin cooks; Mara at her worktable; Hollis at his bench; and Kit by the rope in the bell
 * tower's ground room. Each waits for the props file (the rooms' furniture) and for its people to be where the routine
 * puts them. After the houses, before the sights.
 */
export const LIFE_VIEWS = [
  'life-sleep', 'life-cook', 'life-healer', 'life-workshop', 'life-bell',
] as const;

/** Only on request, so the review never changes the usual benchmark or its world state. */
export const YARD_VIEWS = [
  'cook-door', 'cook-prep', 'cook-hearth',
  'cook-hands',
  'empty-cook', 'empty-healer', 'empty-workshop', 'yard-fire',
  'board-near-dusk', 'board-far-dusk', 'chart-map-dusk',
  'yard-huts', 'yard-shelter', 'room-map-detail', 'yard-kitchen', 'yard-kitchen-dusk',
  'yard-workshop', 'yard-workshop-dusk', 'yard-clinic', 'yard-clinic-dusk', 'yard-tower',
  'yard-tower-dusk', 'yard-map', 'yard-map-dusk', 'yard-dusk', 'bunk-1',
  'bunk-2', 'bunk-3', 'bunk-4', 'bunk-5', 'bunk-6',
  'yard-block', 'yard-block-empty', 'yard-case', 'yard-case-empty', 'yard-case-broken',
  'yard-case-broken-empty', 'life-stir', 'life-serve', 'life-saw', 'life-wheel',
  'life-listen', 'life-inspect', 'life-patient',
] as const;

/** A view of someone at a step of their work, by HELD_AT: the held views, and the cook's. */
export type WorkView = HeldView | 'held-cook';

/**
 * Every view: by the time of day, then Phase 4's sets, then the views added since (each block at the end, so a merge
 * keeps them). Breakfast is first: the busiest frame the README promises (everyone at the cookhouse), whose draw calls
 * the SHOT line carries (R3-2). They are not all shot in this order: see shotOrder.
 */
export const SHOTS: readonly ShotName[] = [
  'base-breakfast',
  'base-afternoon', 'corridor-afternoon',
  'base-dusk', 'corridor-dusk',
  'base-night', 'corridor-night', 'corridor-night-lantern', 'hide-night',
  'shaft', 'story-dark', 'ending',
  'shaft-night', 'core-prop-night', 'vault-glyph-night', 'exit-day',
  'people-breakfast', 'people-day', 'people-talk', 'people-low', 'people-cast',
  'people-dusk', 'people-sit', 'people-night', 'people-scream', 'people-crown',
  'portrait-front', 'portrait-turn', 'hand-rest', 'hand-work',
  'dusk-west', 'dawn-east', 'coat-close', 'seat-close',
  'hut-eaves', 'cook-eaves', 'hut-eaves-dusk', 'cook-eaves-dusk',
  'portrait-eyes', 'portrait-profile', 'portrait-beard', 'portrait-dusk',
  'portrait-shade', 'portrait-night',
  'stone-rake', 'stone-corner', 'paving-close', 'paving-glint', 'paving-lantern',
  'gate-close-lantern', 'shift-iron-day', 'hide-day', 'ivy-close', 'fern-close',
  'hide-close', 'hide-lantern', 'ivy-up', 'stone-lantern', 'shift-track',
  'statue-face', 'statue-lamp', 'statue-drape', 'statue-dusk',
  'fountain-day', 'fountain-lamp', 'arch-day', 'sun-day', 'standing-stones', 'tree-relic',
  'vault-glyph-day', 'vault-glyph-lamp', 'root-lamp',
  ...HUSK_FAR_VIEWS,
  ...NIGHT_TODAY_VIEWS,
  ...T8_PREVIEWS,
  ...T13_VIEWS,
  ...T14_VIEWS,
  ...S3_T14_VIEWS,
  ...S3_T15_VIEWS,
  ...NIGHT_TWIN_VIEWS,
  ...TRACK_VIEWS,
  ...WIND_VIEWS,
  ...PART_C_VIEWS,
  ...GUIDE_VIEWS,
  ...TP_VIEWS,
  ...BOARD_VIEWS,
  ...HELD_VIEWS,
  ...MOVE_VIEWS,
  ...FARM_VIEWS,
  ...HOUSE_VIEWS,
  ...LIFE_VIEWS,
  ...SIGHT_VIEWS,
  ...BEYOND_VIEWS,
];

/**
 * The views in the order they are shot: `names` as they come, each follower straight after its leader (FOLLOWS; one
 * whose leader is not in `names` stays where it is), the ending's views last but for the sights beyond the door
 * (ENDING_VIEWS, then BEYOND_VIEWS, each in its order). The run keeps its morning light, and the outer wall open on the
 * slope, from the ending to its end (Game's beyondShown), so a view shot after it, at night or in front of the shut
 * exit, would show the ending's light and doorway instead of its own; BEYOND_VIEWS are in that light and at that
 * doorway in the run too, and come after story-programs so its count stays the ending's own.
 */
export function shotOrder(names: readonly ShotName[]): ShotName[] {
  const led = (n: ShotName): boolean => names.some((l) => FOLLOWS[n] === l);
  const out: ShotName[] = [];
  const put = (n: ShotName): void => {
    out.push(n);
    for (const f of names) if (FOLLOWS[f] === n) put(f);
  };
  const last: readonly ShotName[] = [...ENDING_VIEWS, ...BEYOND_VIEWS];
  for (const n of names) if (!last.includes(n) && !led(n)) put(n);
  return [...out, ...last.filter((n) => names.includes(n))];
}

/**
 * Staged poses for `ids` in rows facing `from`, motion 'idle': row r is `ahead + r * rowGap` m out along `yaw` (0 faces
 * north, -z), its people `gap` m apart, centred, left to right as `from` sees them, `perRow` to a row (all in one by
 * default). Each is turned back to the eye. Pure: the people views stage them (PeopleSystem.stage).
 */
export function lineUp(
  from: { x: number; z: number }, yaw: number, ids: readonly NpcId[], ahead: number, gap: number, perRow = ids.length, rowGap = 2,
): StagePose[] {
  const per = Math.max(1, perRow);
  const fx = Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = Math.sin(yaw);
  return ids.map((id, i) => {
    const row = Math.floor(i / per), inRow = Math.min(per, ids.length - row * per);
    const side = ((i % per) - (inRow - 1) / 2) * gap, out = ahead + row * rowGap;
    const x = from.x + fx * out + rx * side, z = from.z + fz * out + rz * side;
    return { id, x, z, yaw: yawToward(x, z, from.x, from.z), motion: 'idle' as const };
  });
}

/** Where people-day, people-dusk and people-night stand: the fireside spot, looking at the campfire. */
export const PEOPLE_AT: { readonly x: number; readonly z: number; readonly yaw: number } = {
  x: FIRESIDE.x, z: FIRESIDE.z, yaw: yawToward(FIRESIDE.x, FIRESIDE.z, CAMPFIRE.x, CAMPFIRE.z),
};

/**
 * Where people-cast stands: on the north-south cross path, 30 m south of the hatch and looking up it, so its two rows of
 * nine (5 m and 7 m out, 8 m wide) fill the path's width with every building at least 4 m to either side.
 */
export const CAST_AT: { readonly x: number; readonly z: number; readonly yaw: number } = { x: 0, z: 30, yaw: 0 };

/** The distance from `p` to the nearest point of `b` (0 inside it). */
export function distanceToBox(p: { x: number; z: number }, b: BaseBox): number {
  return Math.hypot(Math.max(b.minX - p.x, 0, p.x - b.maxX), Math.max(b.minZ - p.z, 0, p.z - b.maxZ));
}

/** How near a prop's footprint, and the campfire's middle, a person or the eye of a people view may stand. */
const PROP_CLEAR = 0.6;
const FIRE_CLEAR = 2;

/** Whether (x, z) is open ground: clear of every prop by PROP_CLEAR m and of the campfire by FIRE_CLEAR m. */
function openGround(x: number, z: number): boolean {
  return BASE_PROPS.every((p) => distanceToBox({ x, z }, footprint(p)) > PROP_CLEAR) && Math.hypot(x - CAMPFIRE.x, z - CAMPFIRE.z) > FIRE_CLEAR;
}

/** A view's eye, from where a person stands: the ground position, the yaw (0 faces north, -z) and pitch (up is positive). */
export interface Eye {
  x: number;
  z: number;
  yaw: number;
  pitch: number;
}

/**
 * Where a point `up` m high over the ground at (x, z) falls in the frame of the player's camera at `eye` (CONFIG.PLAYER.eye
 * up, VIEW_FOV tall, `aspect` wide): its depth in front of the lens and its place in the frame, each -1..1 edge to edge;
 * null at or behind the lens. Pure; the shots tool's breakfast view is chosen by it.
 */
export function project(eye: Eye, aspect: number, x: number, z: number, up: number, eyeY: number = CONFIG.PLAYER.eye): { depth: number; nx: number; ny: number } | null {
  const dx = x - eye.x, dz = z - eye.z, y = up - eyeY;
  const along = dx * Math.sin(eye.yaw) - dz * Math.cos(eye.yaw), side = dx * Math.cos(eye.yaw) + dz * Math.sin(eye.yaw);
  const depth = along * Math.cos(eye.pitch) + y * Math.sin(eye.pitch), rise = y * Math.cos(eye.pitch) - along * Math.sin(eye.pitch);
  if (depth < 0.1) return null;
  const tan = Math.tan((VIEW_FOV * Math.PI) / 360);
  return { depth, nx: side / (depth * tan * aspect), ny: rise / (depth * tan) };
}

/** What a view that shows people's faces keeps clear: nobody this near the lens, and bodies this wide (radius, m: arms and hair). */
const FACE_MIN_DIST = 1.2;
const BODY_RADIUS = 0.5;
/** Someone walking is not where they were when the picture is taken: keep this far from them (m). */
const MOVER_MIN_DIST = 4;
/** A mover this near is a body the frame's sides must not cut; further out they are small, and the tool cannot place them to the metre. */
const MOVER_CUT_DIST = 10;
/** A person's forward vector must point this near the camera (dot of it with the way to the camera) to show their face. */
const FACE_DOT = 0.5;
const BREAKFAST_FACES = 3;
/** The candidate spots round the eaters: rings of these radii (m), a spot every 10 degrees on each. */
const BREAKFAST_RINGS: readonly number[] = [3, 4, 5, 6, 7, 8, 9, 10];
const BREAKFAST_BEARINGS = 36;

/** The people at `poses` who are on stage, with where they stand: the figures a view could see. */
type Standing = { id: NpcId; x: number; z: number; yaw: number; activity: string; gait: string; onStage: boolean };

/** Whether a person's body is cut by the left or right edge of the frame, in the middle 80 % of its height. */
export function cutBySide(eye: Eye, aspect: number, p: { x: number; z: number }): boolean {
  const rx = Math.cos(eye.yaw) * BODY_RADIUS, rz = Math.sin(eye.yaw) * BODY_RADIUS;
  const a = project(eye, aspect, p.x - rx, p.z - rz, 0.9), b = project(eye, aspect, p.x + rx, p.z + rz, 0.9);
  if (!a || !b) return false;
  const feet = project(eye, aspect, p.x, p.z, 0), head = project(eye, aspect, p.x, p.z, 1.75);
  if (!feet || !head || Math.max(feet.ny, head.ny) < -0.8 || Math.min(feet.ny, head.ny) > 0.8) return false;
  return (Math.abs(a.nx) < 1) !== (Math.abs(b.nx) < 1);
}

/**
 * The eaters (activity 'eat', on stage, standing still: one on the way to the cookhouse is moving) whose faces `eye` sees:
 * head in the frame, forward vector within FACE_DOT of the camera.
 */
export function facesSeen(eye: Eye, aspect: number, poses: readonly Standing[]): Standing[] {
  return poses.filter((p) => {
    if (p.activity !== 'eat' || p.gait !== 'still' || !p.onStage) return false;
    const to = Math.hypot(eye.x - p.x, eye.z - p.z) || 1;
    const dot = (Math.sin(p.yaw) * (eye.x - p.x) - Math.cos(p.yaw) * (eye.z - p.z)) / to;
    const head = project(eye, aspect, p.x, p.z, EYE_LINE.stand);
    return dot >= FACE_DOT && head !== null && Math.abs(head.nx) < 1 && Math.abs(head.ny) < 1;
  });
}

/** How long after the jump the breakfast view's picture may be taken, in game seconds (SETTLE_MS, and a slow machine's frames). */
const BREAKFAST_SPAN = 8;
/** The sim steps this many game seconds at a time when the track is played (a frame's worth is finer; walkers yield at this grain). */
const TRACK_STEP = 0.25;

/**
 * Everyone's poses at `tp` and each second after it for `seconds` (from a new sim on `seed`, the player standing at
 * `player`, whom walkers stop for): where the people are when a view jumped to `tp` is shot, whenever in its settling
 * that is. The first is the jump's own. Out of the base is as a new game has it (people/lives absentAt): the newcomers
 * have not come.
 */
export function posesTrack(seed: number, tp: TimePoint, seconds: number, player: { x: number; z: number } = { x: 1e6, z: 1e6 }): Standing[][] {
  const sim = new PeopleSim(seed), out: Standing[][] = [], fresh = newPeople();
  sim.absent = (id, day, cs) => absentAt(fresh, id, day, cs);
  sim.step(tp, 0, player);
  out.push([...sim.poses]);
  for (let k = 1; k <= seconds; k++) {
    for (let i = 1; i <= 1 / TRACK_STEP; i++) sim.step({ ...tp, t: tp.t + k - 1 + i * TRACK_STEP }, TRACK_STEP, player);
    out.push([...sim.poses]);
  }
  return out;
}

/** The fewest faces `eye` shows over `track`, or 0 when at any moment someone is too near, a body is cut at a side, or a view is spoilt. */
function facesOver(eye: Eye, aspect: number, track: readonly (readonly Standing[])[]): number {
  let faces = Infinity;
  for (const poses of track) {
    const here = poses.filter((p) => p.onStage);
    if (here.some((p) => Math.hypot(p.x - eye.x, p.z - eye.z) < (p.gait === 'still' ? FACE_MIN_DIST : MOVER_MIN_DIST))) return 0;
    if (here.some((p) => (p.gait === 'still' || Math.hypot(p.x - eye.x, p.z - eye.z) < MOVER_CUT_DIST) && cutBySide(eye, aspect, p))) return 0;
    faces = Math.min(faces, facesSeen(eye, aspect, poses).length);
  }
  return faces;
}

/**
 * The breakfast view's eye, from where the player could stand at the cookhouse's eating arc: a spot on rings round the
 * standing eaters' middle (nearest ring first, then by bearing, so the choice is the same every time) that is open
 * ground. The spots are ranked by the faces they show with nobody in the way, and the first whose own track (posesTrack
 * with the player standing there: walkers yield to them) keeps all of it, at every moment the picture may be taken, wins:
 * nobody within FACE_MIN_DIST (a mover, MOVER_MIN_DIST), no body cut at either side of the frame, at least
 * BREAKFAST_FACES faces. It looks at the group's middle at the height of a standing face (EYE_LINE.stand). Throws when
 * none does.
 */
export function breakfastEye(seed: number, tp: TimePoint, aspect: number): Eye {
  const free = posesTrack(seed, tp, BREAKFAST_SPAN);
  const eaters = free[0].filter((p) => p.onStage && p.activity === 'eat' && p.gait === 'still');
  if (eaters.length < BREAKFAST_FACES) throw new Error(`only ${eaters.length} are eating at the cookhouse`);
  const mx = eaters.reduce((n, p) => n + p.x, 0) / eaters.length, mz = eaters.reduce((n, p) => n + p.z, 0) / eaters.length;
  const spots: { eye: Eye; faces: number }[] = [];
  for (const r of BREAKFAST_RINGS) {
    for (let k = 0; k < BREAKFAST_BEARINGS; k++) {
      const a = (k / BREAKFAST_BEARINGS) * 2 * Math.PI, x = mx + Math.sin(a) * r, z = mz - Math.cos(a) * r;
      if (!openGround(x, z)) continue;
      const eye: Eye = { x, z, yaw: yawToward(x, z, mx, mz), pitch: Math.atan2(EYE_LINE.stand - CONFIG.PLAYER.eye, r) };
      const faces = facesOver(eye, aspect, free);
      if (faces >= BREAKFAST_FACES) spots.push({ eye, faces });
    }
  }
  spots.sort((a, b) => b.faces - a.faces); // stable: ring, then bearing, among equals
  for (const { eye } of spots) if (facesOver(eye, aspect, posesTrack(seed, tp, BREAKFAST_SPAN, eye)) >= BREAKFAST_FACES) return eye;
  throw new Error(`no spot near the eaters shows ${BREAKFAST_FACES} faces with nobody close and no body cut at the sides`);
}

/** Whether the page asked for the screenshot tool (?shots=1): the one reading of it, which main.ts shares with shotPreset. */
export function shotsRequested(search: string): boolean {
  return new URLSearchParams(search).get('shots') === '1';
}

/** The preset of ?shots=1&preset=<p> (high when none is named), or null for no shots or a bad preset. */
export function shotPreset(search: string): Preset | null {
  if (!shotsRequested(search)) return null;
  const p = new URLSearchParams(search).get('preset') ?? 'high';
  return PRESETS.find((x) => x === p) ?? null;
}

/**
 * The views ?only=<a,b> names, each follower's leader with it (FOLLOWS), in SHOTS order (every view without it), or null
 * when it names one there is not, or none.
 */
export function shotsWanted(search: string): ShotName[] | null {
  const only = new URLSearchParams(search).get('only');
  if (only === null) return [...SHOTS];
  const names = only.split(',').map((s) => s.trim());
  const onAsk: readonly string[] = [...WORLD_VIEWS, ...END_VIEWS, ...YARD_VIEWS];
  if (names.some((n) => !SHOTS.some((s) => s === n) && !onAsk.includes(n))) return null;
  return [
    ...SHOTS.filter((s) => names.includes(s) || names.some((n) => FOLLOWS[n as ShotName] === s)),
    ...WORLD_VIEWS.filter((n) => names.includes(n)),
    ...END_VIEWS.filter((n) => names.includes(n)),
    ...YARD_VIEWS.filter((n) => names.includes(n)),
  ];
}

/** Whether the page asked to draw bare (?bare=1, R3-11): the preset's route, but no finishing pass on it. */
export function bareRequested(search: string): boolean {
  return new URLSearchParams(search).get('bare') === '1';
}

/**
 * `view`, drawing with Soft corner shadows and Glow & colour off in the values drawn, while the values chosen, and so
 * the draw route, stay as chosen (R3-11): on Medium and up, the passes route with no finishing pass, to set the route
 * alone beside Low. What the scene answers comes back.
 */
export function bareView(view: GraphicsView): GraphicsView {
  return { applyGraphics: (v, scale, chosen) => view.applyGraphics({ ...v, ao: false, glow: false }, scale, chosen) };
}

/**
 * The view the page asked to draw the run in (?view=third): third person for `third` alone, first person otherwise, as
 * the benchmark draws it. runShotsPage sets the run's from it and never saves it; the TP_VIEWS need third (thirdOnly).
 */
export function viewRequested(search: string): ViewSetting {
  return new URLSearchParams(search).get('view') === 'third' ? 'third' : 'first';
}

/** Whether the page asked for the step drill (?step=1, R3-8): its own flag, apart from drill.ts's ?drill=. */
export function stepRequested(search: string): boolean {
  return new URLSearchParams(search).get('step') === '1';
}

/** The frames the step drill watches after each change: the longest of them is what the change cost. */
export const STEP_FRAMES = 30;

/**
 * The longest frame of those that ended at `stamps` (rAF timestamps, ms), after a change made at `t0`: the first frame
 * is counted from the change itself, so a stall in the change shows. To a tenth of a ms; 0 for none.
 */
export function longestFrame(t0: number, stamps: readonly number[]): number {
  let prev = t0, longest = 0;
  for (const t of stamps) {
    longest = Math.max(longest, t - prev);
    prev = t;
  }
  return Math.round(longest * 10) / 10;
}

/** A frame's brightness, 0..1: the mean of its pixels' sRGB luma, and the 10th and 90th percentiles (nearest rank). */
export interface Luma {
  mean: number;
  p10: number;
  p90: number;
}

/** Rec. 709's weights, applied to the sRGB-encoded values as they are (luma, not luminance). */
const LUMA_WEIGHTS = [0.2126, 0.7152, 0.0722] as const;
const round4 = (x: number): number => Math.round(x * 1e4) / 1e4;

/** The luma of an RGBA frame (ImageData's layout, alpha ignored), to 4 places. */
export function lumaOf(rgba: Uint8ClampedArray): Luma {
  const n = Math.floor(rgba.length / 4);
  if (n === 0) return { mean: 0, p10: 0, p90: 0 };
  const [wr, wg, wb] = LUMA_WEIGHTS;
  const values = new Float64Array(n);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const y = (wr * rgba[4 * i] + wg * rgba[4 * i + 1] + wb * rgba[4 * i + 2]) / 255;
    values[i] = y;
    sum += y;
  }
  values.sort();
  const rank = (p: number): number => values[Math.max(0, Math.ceil((n * p) / 100) - 1)];
  return { mean: round4(sum / n), p10: round4(rank(10)), p90: round4(rank(90)) };
}

/**
 * The mean luma of the middle half of a `width` x `height` RGBA frame each way (its centre quarter by area), to 4
 * places, as lumaOf weighs it: what a vignette at the edges leaves alone (R3-4). 0 for an empty frame.
 */
export function centreLuma(rgba: Uint8ClampedArray, width: number, height: number): number {
  const x0 = Math.floor(width / 4), y0 = Math.floor(height / 4);
  const x1 = x0 + Math.max(1, Math.floor(width / 2)), y1 = y0 + Math.max(1, Math.floor(height / 2));
  const [wr, wg, wb] = LUMA_WEIGHTS;
  let sum = 0, n = 0;
  for (let y = y0; y < Math.min(y1, height); y++) {
    for (let x = x0; x < Math.min(x1, width); x++) {
      const i = 4 * (y * width + x);
      sum += (wr * rgba[i] + wg * rgba[i + 1] + wb * rgba[i + 2]) / 255;
      n++;
    }
  }
  return n === 0 ? 0 : round4(sum / n);
}

/** What a SHOT line carries: the frame's luma, its centre half's mean (centreLuma), and the draw calls and triangles it took (its shadow passes too). */
export interface ShotReading extends Luma {
  centre: number;
  calls: number;
  tris?: number;
  /**
   * A compile check (T14_VIEWS): the renderer's program count with the base as it stood just before the view's change
   * and with the change drawn. Absent for every other view.
   */
  programs?: {
    before: number;
    after: number;
    /** maze-programs: the frames the renderer had drawn when `before` was read, and the programs made since (addedPrograms). */
    drawn?: number;
    added?: string[];
    /** story-programs: each step it played, in order, with the programs made while that step showed, or why it did not play. */
    steps?: ProgramStepReading[];
  };
  /** Whether the frame reads as a night frame should (reads, NIGHT_FLOORS); false for a day's, which is too light. */
  reads: boolean;
  /** The luma of each of the view's crops (R8-1), by name, and the canvas pixels it was read on; none for a view with no crops. */
  crops?: Record<string, CropReading>;
  /**
   * A corridor view's frame read without the maze's pieces as well (stage 3 Task 14, the controller's ruling on
   * corridor-night's p10): its luma with every cell a piece covers, as the frame shows it, left out (maskedLuma, on a
   * PieceMask of pieceMeshes), and the share of cells kept. Absent for every other view.
   */
  masked?: Luma & { kept: number };
  /**
   * A view with crops: each crop's mean luma and colour averaged over PULSE_MS of frames after the settling, one period
   * of a Husk's core pulse, so a crop a core lights does not read the pulse's phase (F1-3); `frames` is how many.
   */
  period?: { frames: number; crops: Record<string, { mean: number; rgb: Rgb }> };
  /** A track view (TRACK_VIEWS): the clock as its frame was read, held at its time point (clockOff). Absent for every other view. */
  clock?: TimePoint;
  /**
   * A follower read on its leader's view kept up (a wind pair's -b): the ms from its leader's SHOT reading to its own
   * first frame read, WIND_GAP_MS aimed at (a picture of the leader slower than that makes it more). Absent for every other view.
   */
  sinceLeader?: number;
}

/**
 * A night frame reads (Task 8) when its mean luma is within `mean`, neither black nor a day, and its 90th percentile
 * stands `spread` or more above its 10th: walls, paths and what stands on them are told apart, not one flat murk. The
 * floors are today's night's (R8-6): 0.85 x the smallest mean and the smallest spread of the four night views at the
 * renderer before 1b, rounded down to 0.005.
 */
export const NIGHT_FLOORS = { mean: [0.025, 0.25], spread: 0.04 } as const;

/** Whether a night frame of luma `l` reads (NIGHT_FLOORS). */
export function reads(l: Luma): boolean {
  const [lo, hi] = NIGHT_FLOORS.mean;
  return l.mean >= lo && l.mean <= hi && l.p90 - l.p10 >= NIGHT_FLOORS.spread;
}

/** A crop's luma, its mean colour (rgbOf), and its box on the canvas. */
export interface CropReading extends Luma {
  rgb: Rgb;
  box: PixelBox;
}

/** A mean colour as the canvas shows it: red, green and blue, each 0 to 1, to 4 places. */
export type Rgb = [number, number, number];

/** The mean colour of an RGBA frame (rgba's display values over 255), to 4 places; black for an empty one. */
export function rgbOf(rgba: Uint8ClampedArray): Rgb {
  const n = Math.floor(rgba.length / 4);
  if (n === 0) return [0, 0, 0];
  const sum = [0, 0, 0];
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) sum[k] += rgba[4 * i + k];
  return [round4(sum[0] / n / 255), round4(sum[1] / n / 255), round4(sum[2] / n / 255)];
}

/**
 * The Husk's own contribution to a crop (the floor's N3): its colour in a view with the Husk (`withHusk`, husk-night-10's)
 * less the same crop in its no-Husk twin (`twin`), channel by channel, to 4 places.
 */
export function washOf(withHusk: Rgb, twin: Rgb): Rgb {
  return [round4(withHusk[0] - twin[0]), round4(withHusk[1] - twin[1]), round4(withHusk[2] - twin[2])];
}

/**
 * The floor's hue rule (N3, binding) on a colour, a wash (washOf): it passes when G > 0, G ≥ 1.10 R and G ≥ 1.20 B, as
 * products, so no channel at or under 0 is divided by. `gr` and `gb` are G/R and G/B to 3 places, null for a channel at
 * or under 0.
 */
export function greenRule(c: Rgb): { gr: number | null; gb: number | null; pass: boolean } {
  const [r, g, b] = c;
  const over = (d: number): number | null => (d > 0 ? Math.round((g / d) * 1e3) / 1e3 : null);
  return { gr: over(r), gb: over(b), pass: g > 0 && g >= 1.1 * r && g >= 1.2 * b };
}

/**
 * What the no-Husk twin reads of the night on a frame (hideHerd): the night's Husks, the Husk figures shown and the
 * herd's packed ones (its count) in the scene graph, the Husks' pool lights lit, the clock, and the light's bakes.
 */
export interface TwinReading {
  husks: number;
  shown: number;
  packed: number;
  lit: number;
  clock: TimePoint;
  /** The light's bakes since the pair's jump ended (a live jump's own two come before): in the pair's settle and read, and the twin's. */
  bakes: number;
}

const clockText = (tp: TimePoint): string => `day ${tp.day} ${tp.phase} ${tp.t}`;

/**
 * The first fault in the twin's `readings` (the first taken just after the night's clear(), then one a frame read), by
 * the frames in order, then the checks: a Husk in the night, a figure shown, a figure packed, a light lit, the clock
 * moved since the clear, the light baked since the pair's jump (review 1: from the jump, so a bake in the pair's own
 * read counts too). Null when there is none: no Husk has come back or risen, the clock has stood still, and pair and
 * twin are lit by the one map.
 */
export function twinFault(readings: readonly TwinReading[]): string | null {
  if (readings.length === 0) return null;
  const at = readings[0].clock;
  for (const r of readings) {
    if (r.husks > 0) return `a Husk is in the twin: the night has ${r.husks}`;
    if (r.shown > 0) return `a Husk is in the twin: ${r.shown} figure${r.shown === 1 ? '' : 's'} shown`;
    if (r.packed > 0) return `a Husk is in the twin: the herd packs ${r.packed}`;
    if (r.lit > 0) return `a Husk is in the twin: ${r.lit} of its lights lit`;
    if (r.clock.day !== at.day || r.clock.phase !== at.phase || r.clock.t !== at.t) {
      return `the clock moved in the twin: ${clockText(at)} to ${clockText(r.clock)}`;
    }
    if (r.bakes > 0) return `the light baked in the twin: ${r.bakes} bake${r.bakes === 1 ? '' : 's'} since its pair's jump`;
  }
  return null;
}

/** How far a track view's clock may read from its time point at its SHOT, in game seconds (clockOff). */
export const TRACK_SLACK = 0.05;

/** Why a track view's `clock` at its SHOT is not its time point `tp` (another day or phase, or over TRACK_SLACK s off), or null. */
export function clockOff(tp: TimePoint, clock: TimePoint): string | null {
  if (clock.day === tp.day && clock.phase === tp.phase && Math.abs(clock.t - tp.t) <= TRACK_SLACK + 1e-9) return null;
  return `the clock read ${clockText(clock)} at the shot, not ${clockText(tp)}`;
}

/** A point of a track that breaks R8-7 (trackFaults): its index, what it is held against, and its luma less that, to 4 places. */
export interface TrackFault {
  at: number;
  against: 'previous' | 'darkest' | 'settled';
  by: number;
}

/** R8-7's tolerance (F1-4): a difference counts when it is over 3 % of what it is held against and over one display level. */
const TRACK_SHARE = 0.03;
const TRACK_LEVEL = 1 / 255;

/**
 * R8-7 (stage 1b F1-4) on a track's frame `means`, in time order: a point fails when it is brighter than the point
 * before it, or than the darkest so far, by over TRACK_SHARE and over TRACK_LEVEL; and when it is darker than `settled`
 * (the night 12 s mean) by the same. Each point's faults in that order.
 */
export function trackFaults(means: readonly number[], settled: number): TrackFault[] {
  const out: TrackFault[] = [];
  const over = (a: number, b: number): number | null => {
    const by = round4(a - b);
    return by > TRACK_SHARE * b && by > TRACK_LEVEL ? by : null;
  };
  let darkest = Infinity;
  means.forEach((m, at) => {
    if (at > 0) {
      const rise = over(m, means[at - 1]), lift = over(m, darkest);
      if (rise !== null) out.push({ at, against: 'previous', by: rise });
      if (lift !== null) out.push({ at, against: 'darkest', by: lift });
    }
    const under = over(settled, m);
    if (under !== null) out.push({ at, against: 'settled', by: -under });
    darkest = Math.min(darkest, m);
  });
  return out;
}

/** How long after its -a's SHOT reading a wind pair's -b reads its first frame, in ms. */
export const WIND_GAP_MS = 1000;

/**
 * Whether the wind moved a crop between a pair's two readings: its period-mean colour (ShotReading.period) differs in
 * any channel at all. A frozen wind draws the same frames, so the same mean to the last bit.
 */
export function windMoved(a: Rgb, b: Rgb): boolean {
  return a.some((c, i) => c !== b[i]);
}

/**
 * The luma of a `w` x `h` RGBA frame (lumaOf) with the cells a mask covers left out, and the share of the cells kept, to
 * 4 places. `mask` is `mw` x `mh`, one byte a pixel (1 in), rows top-down, as lookMask's MaskPass reads it at the
 * canvas's size over the same picture; a frame cell goes if any mask pixel in it is in, so a piece's edge, which the small
 * frame blends with what stands behind it, goes too.
 */
export function maskedLuma(rgba: Uint8ClampedArray, w: number, h: number, mask: Uint8Array, mw: number, mh: number): Luma & { kept: number } {
  const hit = new Uint8Array(w * h);
  for (let y = 0; y < mh; y++) {
    const row = Math.floor((y * h) / mh) * w;
    for (let x = 0; x < mw; x++) if (mask[y * mw + x]) hit[row + Math.floor((x * w) / mw)] = 1;
  }
  const keep: number[] = [];
  for (let i = 0; i < w * h; i++) if (!hit[i]) keep.push(i);
  const out = new Uint8ClampedArray(4 * keep.length);
  keep.forEach((c, k) => out.set(rgba.subarray(4 * c, 4 * c + 4), 4 * k));
  return { ...lumaOf(out), kept: round4(keep.length / (w * h)) };
}

/** What pieceMeshes reads of the maze's meshes. */
export type MazePieces = Pick<MazeMeshes, 'gateLeaves' | 'vaultDoors' | 'coreDoor' | 'vaultGlyphs' | 'coreGlyph'> & { locks: { mesh: THREE.Mesh } };

/**
 * The maze's pieces, as F-7 has them keep today's colours: the gate leaves, the vault doors, the core door, the lock
 * slabs and the plaques over the doors (every mesh of a glyph's but its marks, which glow in their own material).
 */
export function pieceMeshes(maze: MazePieces): THREE.Mesh[] {
  const plaques = [...maze.vaultGlyphs, maze.coreGlyph].flatMap((g) => [...maskMeshes(g.group), ...maskMeshes(g.inner)].filter((m) => !g.marks.includes(m)));
  return [...maze.gateLeaves, ...maze.vaultDoors, maze.coreDoor, maze.locks.mesh, ...plaques];
}

/**
 * What can stand in front of a piece in the frame: every mesh under `root` drawn as `layers` sees it (visible, on one of
 * its layers) that writes colour and depth and is neither see-through nor cut out (transparent, alphaTest), less the
 * `pieces`. So a mist sheet, a curtain of ivy or the sky does not hide a piece in the mask, and a wall or a Husk does.
 */
export function maskOccluders(root: THREE.Object3D, pieces: readonly THREE.Mesh[], layers: THREE.Layers): THREE.Mesh[] {
  const skip = new Set<THREE.Object3D>(pieces), out: THREE.Mesh[] = [];
  root.traverseVisible((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || skip.has(m) || !m.layers.test(layers)) return;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    if (mats.every((x) => x.visible && !x.transparent && !(x.alphaTest > 0) && x.depthWrite && x.colorWrite)) out.push(m);
  });
  return out;
}

/** The layer a PieceMask's occluders draw on: no layer the game uses (shadowWarm's WARM_LAYER is 30, lookMask's MASK_LAYER 31). */
const OCCLUDER_LAYER = 29;

/**
 * The maze's pieces as the frame shows them (ShotReading.masked), after lookMask's MaskPass (stage 5 Task 8): a draw of
 * its own at the canvas's size, into a target of its own (the canvas is left as drawn). What can stand in front of the
 * pieces (maskOccluders) is drawn black first, then the pieces white through its depth, so a piece behind a wall is not
 * in the mask. No fog, background or shadow update; it puts back everything it changed.
 */
class PieceMask {
  private readonly target = new THREE.WebGLRenderTarget(1, 1);
  private readonly black = new THREE.MeshBasicMaterial({ color: 0x000000, fog: false, toneMapped: false });
  private readonly white = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false, side: THREE.DoubleSide, toneMapped: false });
  private rgba = new Uint8Array(4);

  constructor(private readonly renderer: THREE.WebGLRenderer) {}

  /** `pieces` as `camera` sees them in `scene`: a w x h mask, one byte a pixel (1 a piece's), rows top-down, as MaskPass's. */
  read(scene: THREE.Scene, camera: THREE.Camera, pieces: readonly THREE.Mesh[]): Uint8Array {
    const r = this.renderer, { width: w, height: h } = r.domElement;
    if (this.target.width !== w || this.target.height !== h) this.target.setSize(w, h);
    if (this.rgba.length !== 4 * w * h) this.rgba = new Uint8Array(4 * w * h);
    const occluders = maskOccluders(scene, pieces, camera.layers);
    const undo = onMaskLayer(pieces);
    for (const o of occluders) o.layers.enable(OCCLUDER_LAYER);
    const layers = camera.layers.mask, override = scene.overrideMaterial, background = scene.background;
    const before = r.getRenderTarget(), clear = r.getClearColor(new THREE.Color()), alpha = r.getClearAlpha();
    const shadows = r.shadowMap.autoUpdate, autoClear = r.autoClear;
    try {
      scene.background = null;
      r.shadowMap.autoUpdate = false;
      r.autoClear = false;
      r.setRenderTarget(this.target);
      r.setClearColor(0x000000, 1);
      r.clear();
      camera.layers.set(OCCLUDER_LAYER);
      scene.overrideMaterial = this.black;
      r.render(scene, camera);
      camera.layers.set(MASK_LAYER);
      scene.overrideMaterial = this.white;
      r.render(scene, camera);
      r.readRenderTargetPixels(this.target, 0, 0, w, h, this.rgba);
    } finally {
      camera.layers.mask = layers;
      scene.overrideMaterial = override;
      scene.background = background;
      r.shadowMap.autoUpdate = shadows;
      r.autoClear = autoClear;
      r.setClearColor(clear, alpha);
      r.setRenderTarget(before);
      for (const o of occluders) o.layers.disable(OCCLUDER_LAYER);
      undo();
    }
    const mask = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) if (this.rgba[4 * (y * w + x)] > 127) mask[(h - 1 - y) * w + x] = 1; // the target's rows are bottom-up
    }
    return mask;
  }
}

/**
 * The period means of a view's crop readings, one reading a frame (ShotReading's period): each crop's mean luma and
 * mean colour over the frames, to 4 places. None for no readings or no crops.
 */
export function periodMean(readings: readonly ShotReading[]): ShotReading['period'] {
  const first = readings[0]?.crops;
  if (!first) return undefined;
  const crops: Record<string, { mean: number; rgb: Rgb }> = {};
  for (const name of Object.keys(first)) {
    const seen = readings.map((r) => r.crops?.[name]).filter((c): c is CropReading => c !== undefined);
    const avg = (f: (c: CropReading) => number): number => round4(seen.reduce((a, c) => a + f(c), 0) / seen.length);
    crops[name] = { mean: avg((c) => c.mean), rgb: [avg((c) => c.rgb[0]), avg((c) => c.rgb[1]), avg((c) => c.rgb[2])] };
  }
  return { frames: readings.length, crops };
}

/** A point in the world, in metres. */
export interface WorldPoint {
  x: number;
  y: number;
  z: number;
}

/** A box of whole canvas pixels: its top-left corner (y down the canvas), its width and its height. */
export interface PixelBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A projection's rounding is not exact: a corner this close to a pixel's edge is on it. */
const PIXEL_EPS = 1e-6;

/**
 * The box of a `width` x `height` canvas's pixels that `points` fall in, seen through `viewProjection` (a camera's
 * projection times its inverse world matrix, column-major as three's Matrix4.elements): every pixel the box round their
 * projections touches, clipped to the canvas. Null for no points, a point at or behind the camera, or a box off the
 * canvas.
 */
export function pixelBox(points: readonly WorldPoint[], viewProjection: ArrayLike<number>, width: number, height: number): PixelBox | null {
  const e = extentOf(points, viewProjection, width, height);
  if (!e) return null;
  const left = Math.max(0, Math.floor(e.x0 + PIXEL_EPS)), top = Math.max(0, Math.floor(e.y0 + PIXEL_EPS));
  const right = Math.min(width, Math.ceil(e.x1 - PIXEL_EPS)), bottom = Math.min(height, Math.ceil(e.y1 - PIXEL_EPS));
  return right > left && bottom > top ? { x: left, y: top, w: right - left, h: bottom - top } : null;
}

/** Where `points` fall on a `width` x `height` canvas, in its pixels unrounded (y down): their extent. Null as pixelBox's. */
function extentOf(points: readonly WorldPoint[], m: ArrayLike<number>, width: number, height: number): { x0: number; y0: number; x1: number; y1: number } | null {
  if (points.length === 0) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const { x, y, z } of points) {
    const w = m[3] * x + m[7] * y + m[11] * z + m[15];
    if (!(w > 0)) return null;
    const px = (((m[0] * x + m[4] * y + m[8] * z + m[12]) / w + 1) / 2) * width;
    const py = ((1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w) / 2) * height;
    x0 = Math.min(x0, px);
    x1 = Math.max(x1, px);
    y0 = Math.min(y0, py);
    y1 = Math.max(y1, py);
  }
  return { x0, y0, x1, y1 };
}

/** Whether `points` fall wholly on a `width` x `height` canvas seen through `viewProjection`: none behind the eye, none off it. */
export function wholeIn(points: readonly WorldPoint[], viewProjection: ArrayLike<number>, width: number, height: number): boolean {
  const e = extentOf(points, viewProjection, width, height);
  return e !== null && e.x0 >= 0 && e.y0 >= 0 && e.x1 <= width && e.y1 <= height;
}

/** Whether two boxes of pixels share a pixel (an edge alone is not one). */
export function boxesMeet(a: PixelBox, b: PixelBox): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** An ellipse on a canvas or a crop: its centre, and its radii across and down, in pixels (unrounded, y down). */
export interface Disc {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

/**
 * The disc inscribed in where `points` fall on the canvas (extentOf): for a square face round a sphere's centre, square
 * to the eye, the sphere's disc on the screen. Null as pixelBox's.
 */
export function discOf(points: readonly WorldPoint[], viewProjection: ArrayLike<number>, width: number, height: number): Disc | null {
  const e = extentOf(points, viewProjection, width, height);
  return e && { cx: (e.x0 + e.x1) / 2, cy: (e.y0 + e.y1) / 2, rx: (e.x1 - e.x0) / 2, ry: (e.y1 - e.y0) / 2 };
}

/**
 * The pixels of a `w` x `h` RGBA crop whose centres fall in `disc` (given in the crop's own pixels), as RGBA, in order:
 * the crop read as its disc, not its box. Empty when no pixel's centre is in it.
 */
export function inDisc(rgba: Uint8ClampedArray, w: number, h: number, disc: Disc): Uint8ClampedArray {
  const out: number[] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5 - disc.cx) / disc.rx, v = (y + 0.5 - disc.cy) / disc.ry;
      if (u * u + v * v > 1) continue;
      const i = 4 * (y * w + x);
      out.push(rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3]);
    }
  }
  return Uint8ClampedArray.from(out);
}

/** The line that stops the page early, for the script to report. */
export function fail(why: string): void {
  console.log(`SHOTS failed ${why}`);
}

/** The line for a view the page could not shoot, for the script to report: one line, the reason last. */
export function skip(name: string, why: string): void {
  console.log(`SHOT-SKIPPED ${name} ${why}`);
}

/** An error's message on one line (the script reads the page's console line by line). */
export function oneLine(e: unknown): string {
  return (e instanceof Error ? e.message : String(e)).replace(/\s+/g, ' ').trim() || 'no reason given';
}

/**
 * A failure that leaves the run unfit for the views after it (a story scene that will not end would film over them all),
 * so the whole run stops: the one throw shootEach does not skip past.
 */
export class RunSpoilt extends Error {}

/**
 * Shoots each of `names` in turn. A view whose `shoot` throws is skipped (`skipped` hears its name, and why on one line)
 * and the next is shot all the same; a RunSpoilt alone stops it, thrown on to the caller. Resolves with the names skipped.
 */
export async function shootEach<N extends string>(
  names: readonly N[],
  shoot: (name: N) => Promise<void>,
  skipped: (name: N, why: string) => void,
): Promise<N[]> {
  const out: N[] = [];
  for (const name of names) {
    try {
      await shoot(name);
    } catch (e) {
      if (e instanceof RunSpoilt) throw e;
      skipped(name, oneLine(e));
      out.push(name);
    }
  }
  return out;
}

// --- In the browser ------------------------------------------------------------------------------------------------

/** The day every view is on: day 1, whose opening and first night runShots marks seen. */
const DAY = 1;
/** The clock of day 1's afternoon, dusk and night, as every view takes them (views() and Part C's sites share them). */
const AFTERNOON_POINT: TimePoint = { day: DAY, phase: 'day', t: CONFIG.DAY * 0.7 };
const DUSK_POINT: TimePoint = { day: DAY, phase: 'dusk', t: CONFIG.DUSK / 3 };
const NIGHT_POINT: TimePoint = { day: DAY, phase: 'night', t: CONFIG.NIGHTS.riseAt + 1 };
/** A view settles for SETTLE_MS and at least this many frames, so a start or a compile that holds the page up is waited out. */
const SETTLE_FRAMES = 20;
/** One period of a Husk core's pulse (render/husk's 2.3 rad/s), in ms: how long a view's crops are read for their period means. */
const PULSE_MS = ((2 * Math.PI) / 2.3) * 1000;
/** The Husks out of the nearest burrow in the night corridor views (debugSpawn), and how far from the hide spot its view stands. */
const CORRIDOR_HUSKS = 2;
const HIDE_BACK = 6;
/** The luma is read from the frame drawn small, into a canvas this size. */
const LUMA_W = 96;
const LUMA_H = 54;
/** A crop is read at the canvas's own pixels, drawn down to this many a side if it is bigger. */
const CROP_MAX = 256;
/** How long a story scene may take to start and reach its moment before the run is given up on. */
const SCENE_WAIT_MS = 60_000;
/** The moment of each story scene shot: Found's corridor as you wake, its yard and watchers, the ending's doorway. */
const WAKE_AT = 4;
const DARK_AT = 14;
const ENDING_AT = 2.6;
/** testIntro's seconds on Mara's face from POST_VIEW, and looking down the course from it (story/scenes/act1). */
const POST_FACE_AT = 5;
const POST_COURSE_AT = 9.5;
/** The trap's burn scene (huskBurns) a second after the core drops (its 6.6 s), the camera still at the trap's back. */
const CORE_AT = 7.6;
/** How far out of the dead end the core lies, as its scene's site: the camera stands about 1.1 m behind the trap, so about 4 m from it. */
const CORE_OUT = 3;
/** The shortest straight way out of a dead end a core's view needs, in cells, so the corridor goes on behind the core. */
const CORE_RUN = 3;
/** How far in front of a vault's door the glyph's view stands (3D distance to the mark is about 5.5 m), and how far the exit's. */
const GLYPH_BACK = 4;
const EXIT_BACK = 9;
/** How close the eye may come to a wall it stands against. */
const EYE_CLEARANCE = 0.5;

/**
 * Puts the run in a view; it may wait for frames. What it returns runs once the picture is taken. A view that throws
 * has undone what it did to the run first (filmScene puts the player's hooks back), so the next view can be shot.
 */
type View = (game: Game) => Promise<(() => Promise<void>) | void>;

/**
 * Why `name` may not be shot after `before` (the view whose SHOT line came just before it on this page; null for none,
 * or a skip): it follows a leader (FOLLOWS) that is not `before`. Null for a view that follows nothing, or one straight
 * after its leader.
 */
export function leaderFault(name: ShotName, before: ShotName | null): string | null {
  const leader = FOLLOWS[name];
  return leader === undefined || leader === before ? null : `${name} must follow ${leader}`;
}

/** A view's undo, run once it is shot (or skipped in its shot): it puts back what the view left running. */
type Undo = (() => Promise<void>) | void;

/** Runs `after`, if any; a throw in it spoils the run (`spoilt`). */
async function undo(after: Undo, spoilt: (e: unknown) => Error): Promise<void> {
  await after?.().catch((e: unknown) => {
    throw spoilt(e);
  });
}

/**
 * One view's turn (runShots' shoot): a follower not straight after its leader is skipped before anything is set up
 * (leaderFault); then the view is set up (`set`; a throw there is a skip: the view has undone itself), then `shot` (its
 * settle and SHOT line), and what the view left running (a scene held still, a held clock) is put back on every path,
 * the shot's throw's too. An undo that throws spoils the run (`spoilt`). With `keep` (a leader kept up for its
 * follower, KEEPS), a view shot is not undone: its undo is handed to `keep` instead, for its follower to run.
 */
export async function viewTurn(
  name: ShotName,
  before: ShotName | null,
  set: () => ReturnType<View>,
  shot: () => Promise<void>,
  spoilt: (e: unknown) => Error,
  keep?: (after: Undo) => void,
): Promise<void> {
  const why = leaderFault(name, before);
  if (why) throw new Error(why);
  const after = await set();
  try {
    await shot();
  } catch (e) {
    await undo(after, spoilt);
    throw e;
  }
  if (keep) keep(after);
  else await undo(after, spoilt);
}

/** A leader's view kept up for its follower (Handover): its undo, the crops it read (viewCrops, discCrops), and when its SHOT reading was taken (performance.now()). */
export interface Kept {
  leader: ShotName;
  after: Undo;
  crops: readonly (readonly [string, () => readonly WorldPoint[]])[];
  discs: readonly string[];
  at: number;
}

/**
 * Holds a leader's view kept up for its follower (a wind pair's -a for its -b), one at a time: the follower takes it,
 * undo and all; before any other view, and at the run's end, it is let go (its undo run, once).
 */
export class Handover {
  private kept: Kept | null = null;

  keep(k: Kept): void {
    this.kept = k;
  }

  /** The view kept for `follower` (its leader's, FOLLOWS), no longer kept; null when none is kept for it. */
  take(follower: ShotName): Kept | null {
    const k = this.kept;
    if (!k || FOLLOWS[follower] !== k.leader) return null;
    this.kept = null;
    return k;
  }

  /** Lets the kept view go, its undo run, unless `next` is its follower (null: the run's end). An undo that throws spoils the run. */
  async letGo(next: ShotName | null, spoilt: (e: unknown) => Error): Promise<void> {
    const k = this.kept;
    if (!k || (next !== null && FOLLOWS[next] === k.leader)) return;
    this.kept = null;
    await undo(k.after, spoilt);
  }
}

interface ShotsWindow {
  __shotTaken?: () => void;
}

const nextFrame = (): Promise<number> => new Promise((resolve) => requestAnimationFrame(resolve));
export const frames = async (n: number): Promise<void> => {
  for (let i = 0; i < n; i++) await nextFrame();
};
/** Frames until `ready`, or a throw after `ms` of them. */
async function until(ready: () => boolean, ms: number, what: string): Promise<void> {
  const from = performance.now();
  while (!ready()) {
    if (performance.now() - from > ms) throw new Error(what);
    await nextFrame();
  }
}

const stand = (game: Game, x: number, z: number, yaw: number, pitch: number): void => {
  Object.assign(game.player, { x, z, yaw, pitch });
};

/**
 * The crops of the view being shot (R8-1), by name: each gives, as its frame is read, the world points whose box on
 * the canvas (pixelBox) it is. A view adds its own; each view starts with none.
 */
const viewCrops = new Map<string, () => readonly WorldPoint[]>();
/** Which of the view's crops are read as the disc inscribed in their box (discOf, inDisc), not the whole box. */
const discCrops = new Set<string>();
/** The meshes the view's frame is read without as well (ShotReading.masked), if it asks; each view starts with none. */
let viewMask: (() => readonly THREE.Mesh[]) | null = null;
/** A check the view's every frame read runs first (the twin's, hideHerd): a throw skips the view with its reason. Each view starts with none. */
let viewGuard: (() => void) | null = null;
/** A track view's time point: each frame read carries the clock (ShotReading.clock), and one off it skips the view (clockOff). Each view starts with none. */
let viewAt: TimePoint | null = null;
/** A follower on its leader's view kept up (followOn): its leader's SHOT reading's time, which it reads WIND_GAP_MS after (settle). Each view starts with none. */
let viewFrom: number | null = null;
/** When the last SHOT reading was taken (settle), performance.now(): a kept leader's (Kept.at). */
let readAt = 0;
/** The leader's view kept up for its follower, if any (KEEPS). */
const handover = new Handover();

/** The corners of a box `half` m each side of (x, z) along (ux, uz), from `y0` m up to `y1` m: one face of it. */
function face(x: number, z: number, ux: number, uz: number, half: number, y0: number, y1: number): WorldPoint[] {
  return [y0, y1].flatMap((y) => [-half, half].map((s) => ({ x: x + ux * s, y, z: z + uz * s })));
}

/**
 * wind-talk-a's grass: a spot of the yard's grass (grassShare about 0.8) 10 m out from FIRESIDE, 25 degrees right of the
 * campfire as the eye faces it: outside the fire's bare ring, and clear of its flames and of its smoke, which leans
 * east, to the view's left.
 */
export const TALK_GRASS = { x: 11.4, z: 17.4 } as const;
/**
 * wind-talk-a's `still`: hut1's front (west) wall, between its corner post and its lamp (the lamp is left of the door),
 * below the eave and above the grass. All of it lies beyond the campfire light's reach (render/base's FIRE_RANGE, 11 m),
 * so neither the wind nor the fire's flicker moves it: the talk's control (the plan's "within 1/255").
 */
export const TALK_STILL = { x: 17.84, z: 22.25, half: 0.3, y0: 1.0, y1: 1.7 } as const;

/**
 * wind-talk-a's crops, as the eye sees them from FIRESIDE facing CAMPFIRE: `fire`, a face across the view over the
 * campfire from its logs to above its flames; `grass`, a face across the view at TALK_GRASS from the ground to above
 * the tallest blades; and `still`, TALK_STILL along hut1's front.
 */
export function talkCrops(): Record<'fire' | 'grass' | 'still', WorldPoint[]> {
  const dx = CAMPFIRE.x - FIRESIDE.x, dz = CAMPFIRE.z - FIRESIDE.z, d = Math.hypot(dx, dz), rx = -dz / d, rz = dx / d;
  const s = TALK_STILL;
  return {
    fire: face(CAMPFIRE.x, CAMPFIRE.z, rx, rz, 0.35, 0.15, 1.0),
    grass: face(TALK_GRASS.x, TALK_GRASS.z, rx, rz, 0.4, 0, 0.5),
    still: face(s.x, s.z, 0, 1, s.half, s.y0, s.y1),
  };
}

/** The corners of a floor patch round (x, z): `across` m each side along (rx, rz), `along` m each way along (fx, fz). */
function floorPatch(x: number, z: number, fx: number, fz: number, along: number, across: number): WorldPoint[] {
  const rx = -fz, rz = fx;
  return [-along, along].flatMap((a) => [-across, across].map((b) => ({ x: x + fx * a + rx * b, y: 0, z: z + fz * a + rz * b })));
}

/** The steps straight on from `cell` toward `d` while the way is open (a shut side is 0): openRun's count less its own cell. */
export function openSteps(walls: ReturnType<typeof wallsAt>, cell: number, d: Dir): number {
  let run = 0;
  for (let c = cell; canPass(walls, c, d); c = neighbor(c, d)) run++;
  return run;
}

/**
 * The light from the sky's mode, as its ENV lines tell the dev server (render/scene's env.report, gfx/envLight): the
 * build's, then each bake's. Null until one is logged. Watched from this module's load on the shots page (watchEnv).
 */
let envSeen: string | null = null;
/** The bakes the page's ENV lines have told of (envLine), the build's not counted. */
let envBakes = 0;
/** envBakes as the last jump ended (jump): the twin counts the bakes since its pair's (hideHerd). */
let jumpBakes = 0;

/** What a console line says of the light (an ENV line): its mode, if it gives one, and whether it is a bake's; null for any other line. */
export function envLine(text: unknown): { mode: string | null; bake: boolean } | null {
  const m = typeof text === 'string' ? /^ENV (\{.*\})$/.exec(text) : null;
  if (!m) return null;
  const line = JSON.parse(m[1]) as { mode?: string; build?: number };
  return { mode: line.mode ?? null, bake: line.build === undefined };
}

/** Hears the page's ENV lines for envSeen and envBakes, passing every line on as it was. */
function watchEnv(): void {
  const log = console.log.bind(console);
  console.log = (...args: unknown[]): void => {
    const env = envLine(args[0]);
    if (env) {
      envSeen = env.mode ?? envSeen;
      if (env.bake) envBakes++;
    }
    log(...args);
  };
}
if (typeof location !== 'undefined' && shotsRequested(location.search)) watchEnv();

/**
 * A time point well away from `tp` in the light from the sky (by envDue's measure, a jump): the far end of the day for
 * a day's point, noon for the others. A live light bakes again at each jump to it and back (M-3).
 */
export function farFrom(tp: TimePoint): TimePoint {
  if (tp.phase === 'day') return { day: tp.day, phase: 'day', t: tp.t < CONFIG.DAY / 2 ? CONFIG.DAY * 0.95 : CONFIG.DAY * 0.05 };
  return { day: tp.day, phase: 'day', t: CONFIG.DAY / 2 };
}
/** The frames a jump to farFrom is drawn for, so the live light bakes there before the jump to the view's own point. */
const FAR_FRAMES = 2;

/**
 * The clock at `tp`, the lantern out, and at night none but the Husks a view asks for: the night's own rise at the first
 * step after the jump (NightFlow.sync), and are cleared after it, so each view is the same whatever was shot before it;
 * at dawn none at all (a day or a dusk sync clears them itself).
 * A live light from the sky (envSeen) bakes `tp`'s sky afresh: the clock goes to farFrom(tp) for FAR_FRAMES first, so
 * the jump to `tp` is a jump to it too, and no map of the view before is left on the scene (M-3); held, the maps are
 * the build's whatever the order. The bakes told of as it ends are marked (jumpBakes): at night, after its three
 * frames, so a live jump's own two (each told of on the frame after it) are in the mark. With `own`, the night's own
 * Husks are left out as they rose (the glow's views: a night as a player meets it).
 */
export async function jump(game: Game, tp: TimePoint, own = false): Promise<void> {
  if (envSeen === 'live') {
    game.clock.jumpTo(farFrom(tp));
    await frames(FAR_FRAMES);
  }
  game.clock.jumpTo(tp);
  game.night.lanternOn = false;
  if (tp.phase === 'night') {
    await frames(3);
    if (!own) game.night.clear();
  }
  // A dawn is cleared too: NightFlow.sync leaves the Husks alone at dawn (the game's own dawn sends them down), and a
  // jump brings no dawn, so a night view's Husks would stand in a dawn view after it (review 2).
  if (tp.phase === 'dawn') game.night.clear();
  jumpBakes = envBakes;
}

/** Where the breakfast view stands: north of the cookhouse's eating arc, looking south over it to the cookhouse's door. */
const BREAKFAST_AT = { x: -20, z: -4 };
const COOKHOUSE_DOOR = { x: -20, z: 10.8 };

/** How far maze-programs jumps the eye from the corridor, in metres: well past the near detail's reach, so it all refills. */
const MAZE_JUMP = 120;
/** Frames a T14_VIEWS view draws before it counts the renderer's programs. */
const PROGRAM_FRAMES = 6;
/** The renderer's program count, as a T14_VIEWS reading carries it. */
const programCount = (game: Game): number => game.view.renderer.info.programs?.length ?? 0;
/** What a T14_VIEWS view saw before its change: the reading pairs it with the count after; each view starts it afresh. */
let programsBefore: number | null = null;
/** maze-programs: the renderer's programs, and the frames it had drawn, as they stood when it read its count before. */
let programsSeen: { programs: readonly ProgramName[]; drawn: number } | null = null;
/** story-programs: what each of its steps made, as it plays; the reading takes it. Each view starts it afresh. */
let programSteps: ProgramStepReading[] | null = null;
/** What a step of story-programs made (ShotReading.programs.steps): the programs first seen while it showed, or why it did not play. */
export interface ProgramStepReading {
  step: string;
  added: string[];
  failed?: string;
}
/** What addedPrograms reads of a program: three's WebGLProgram's shader name and cache key. */
export interface ProgramName {
  name: string;
  cacheKey: string;
}
/** A copy of the renderer's programs now (renderer.info.programs changes in place), and the frames it has drawn. */
const programsOf = (game: Game): { programs: readonly ProgramName[]; drawn: number } => {
  const { info } = game.view.renderer;
  return { programs: [...(info.programs ?? [])], drawn: info.render.frame };
};
/**
 * Runs `fn` once, just before the scene kit's next frame is drawn, and resolves once that frame is drawn (or has thrown:
 * its error is the frame's). For a view shot straight after startRun that is the run's first frame: the build's task is
 * over by then, its warms with it (gfx/finish's warmBuild: the shadow warm of what came after the run's compile, the
 * people's kit's compile, the main pass's warm), and no frame has drawn anything yet. The kit's draw is put back first.
 */
export function atFirstDraw(kit: { draw(): void }, fn: () => void): Promise<void> {
  return new Promise((done) => {
    const draw = kit.draw;
    kit.draw = () => {
      kit.draw = draw;
      try {
        fn();
        draw.call(kit);
      } finally {
        done();
      }
    };
  });
}

/**
 * The programs in `now` that were not in `before` (by identity: a new program with an old key is still new), each named
 * by its shader and the end of its cache key, where a patched material's customProgramCacheKey sits.
 */
export function addedPrograms(before: readonly ProgramName[], now: readonly ProgramName[]): string[] {
  const seen = new Set(before);
  return now.filter((p) => !seen.has(p)).map((p) => `${p.name} …${p.cacheKey.slice(-48)}`);
}

/** How far out from a shut gate's line its view stands (S3_T14_VIEWS), and the band, metres up, its crops read. */
const GATE_SEEN = 5;
const GATE_BAND = { y0: 0.8, y1: 2.2 } as const;
/** How far in from each end of the shut leaves their crop keeps, clear of the corner posts they run into. */
const LEAF_INSET = 0.7;
/** The wall crop beside a gate: how far past the corner post its middle is, and its half-width. */
const BESIDE = { past: 0.8, half: 0.5 } as const;
/** The sides across a gate's way out, in DIRS order: where the wall beside it is looked for. */
const ACROSS: Record<Dir, readonly [Dir, Dir]> = { N: ['E', 'W'], E: ['N', 'S'], S: ['E', 'W'], W: ['N', 'S'] };

/** Where a gate's view stands and looks, and its wall crops' world points, one a side across its way out (gateView). */
export interface GateView {
  gate: Dir;
  x: number;
  z: number;
  yaw: number;
  walls: { side: Dir; points: WorldPoint[] }[];
}

/**
 * The view of the first gate, in DIRS order, whose way out runs straight on far enough for the eye to stand `metres` out
 * from the gate's line (EYE_CLEARANCE short of the wall that ends it), looking back at the gate; null if none does. Its
 * wall crops, over GATE_BAND, one for each side across the way out (ACROSS's order): where the gate's outside cell is open
 * on that side, the Yard's wall on the gate's own face past the corner post; where it is shut, that cell's own wall by
 * the gate, past the post.
 */
export function gateView(gates: Readonly<Record<Dir, number>>, walls: ReturnType<typeof wallsAt>, metres: number): GateView | null {
  const half = CONFIG.CELL / 2, post = CONFIG.WALL_T / 2;
  for (const d of DIRS) {
    const [a, b] = edgeCells(gates[d]), out = isYard(a) ? b : a, back = metres - half;
    if (openSteps(walls, out, d) * CONFIG.CELL + half - EYE_CLEARANCE < back) continue;
    const c = cellCenter(out), [ux, uz] = SIDE_UNIT[d], { y0, y1 } = GATE_BAND;
    const beside = ACROSS[d].map((side) => {
      const [vx, vz] = SIDE_UNIT[side];
      if (canPass(walls, out, side)) {
        const along = half + post + BESIDE.past;
        return { side, points: face(c.x - ux * WALL_FACE + vx * along, c.z - uz * WALL_FACE + vz * along, vx, vz, BESIDE.half, y0, y1) };
      }
      const toward = half - post - BESIDE.past;
      return { side, points: face(c.x + vx * WALL_FACE - ux * toward, c.z + vz * WALL_FACE - uz * toward, ux, uz, BESIDE.half, y0, y1) };
    });
    return { gate: d, x: c.x + ux * back, z: c.z + uz * back, yaw: DIRS.indexOf(AWAY[d]) * (Math.PI / 2), walls: beside };
  }
  return null;
}

/**
 * How far out from a gate's line gate-dusk stands (gateView): placeShare is 1 there, but placedFog's gate hold leaves the
 * fog a third of the corridor's (GATE_NEAR to GATE_FAR), so the doorway is judged warm from here.
 */
export const GATE_DUSK_SEEN = 12;
/** maze-dusk's way on, in open steps, at the least; and how far maze-dusk-up and yard-dusk-tops look up, in radians. */
const DEEP_RUN = 3;
/**
 * corridor-dusk-deep's way on, in open steps, at the least (a long corridor, as maze-dusk.jpg looks down: 32 m or more),
 * and how far, at the least, its eye stands from every door (doorsOf), in metres: the controller's 20 m, as far as the
 * gates' hold reaches (placedFog's GATE_FAR).
 */
export const DEEP_LONG = 8;
export const DEEP_CLEAR = 20;
const DEEP_UP = 0.45;
const TOPS_UP = 0.2;
/** A north-south corridor's open steps north and south of the eye (nsCorridor), and how far it looks down at its floor. */
const NS_AHEAD = 4;
const NS_BEHIND = 3;
const NS_PITCH = -0.12;
/** The rescue's cache: its way out runs straight this many steps at least, so the scene's camera outside stands in a corridor. */
const CACHE_OUT = 2;
/**
 * The second of dawnSafe its two frames are filmed at: faded up (DAWN_FADE_IN from 0.4 s), the dawn's card gone (from 1 s,
 * for 3 s), Ivo still sitting (he stands at 4.6 s).
 */
const RESCUE_AT = 4.5;

const isFull = (cell: number): boolean => {
  const c = cellCenter(cell);
  return placeShare(c.x, c.z) >= 1;
};

/**
 * The doors out of a place, by their middles: the Yard's four gates (placedFog's YARD_GATES), the exit's door on its
 * outer wall (as the ending's site has it, endingSite) and the sealed block's core door.
 */
export function doorsOf(world: World): { x: number; z: number }[] {
  const exit = endingSite(world.exit).exit!;
  const [a, b] = edgeCells(world.base.sealed.door).map(cellCenter);
  return [...YARD_GATES.map((g) => ({ x: g.x, z: g.z })), { x: exit.x, z: exit.z }, { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }];
}

/** corridor-dusk-deep's cells: the middle in the corridor's own placed fog (placedShare 1), DEEP_CLEAR m or more from every door. */
export function clearOfDoors(doors: readonly { x: number; z: number }[], cell: number): boolean {
  const c = cellCenter(cell);
  return placedShare(c.x, c.z) >= 1 && doors.every((d) => Math.hypot(c.x - d.x, c.z - d.z) >= DEEP_CLEAR);
}

/**
 * maze-dusk's eye: the nearest cell outside the Yard, by open steps from `from`, whose middle is in the corridor's own fog
 * (placeShare 1), or is one `ok` takes, and from which a straight way of `run` open steps or more runs on, never back the
 * way it came; it looks down the longest such way (the first in DIRS order of the longest). Null if none is reached.
 */
export function deepView(walls: ReturnType<typeof wallsAt>, from: number, run: number, ok: (cell: number) => boolean = isFull): { cell: number; d: Dir } | null {
  const came = new Map<number, Dir>(), queue = [from];
  const seen = new Set([from]);
  for (let i = 0; i < queue.length; i++) {
    const cell = queue[i];
    const by = came.get(cell);
    if (by && ok(cell)) {
      let best: Dir | null = null, most = 0;
      for (const d of DIRS) {
        const n = d === AWAY[by] ? 0 : openSteps(walls, cell, d);
        if (n > most) [best, most] = [d, n];
      }
      if (best && most >= run) return { cell, d: best };
    }
    for (const d of DIRS) {
      if (!canPass(walls, cell, d)) continue;
      const next = neighbor(cell, d);
      if (seen.has(next) || isYard(next)) continue;
      seen.add(next);
      came.set(next, d);
      queue.push(next);
    }
  }
  return null;
}

/**
 * A north-south corridor's eye (ledger 160): the nearest cell outside the Yard, by open steps from `from`, in the corridor's
 * own fog, with `ahead` open steps north of it and `behind` south, so no wall across the way stands near enough to the south
 * to shade the floor ahead from a high sun there. Null if none is reached.
 */
export function nsCorridor(walls: ReturnType<typeof wallsAt>, from: number, ahead: number, behind: number): number | null {
  return nearestBy(walls, from, (cell) => isFull(cell) && openSteps(walls, cell, 'N') >= ahead && openSteps(walls, cell, 'S') >= behind)?.cell ?? null;
}

/**
 * The rescue's cache for rescue-dawn: the nearest dead end outside the Yard, by open steps from `from`, that the story could
 * cache Ivo in (`ok`: trapCellOk's barred cells), in the corridor's own fog, its way out running straight `out` open steps
 * or more. Null if none is reached.
 */
export function rescueCache(walls: ReturnType<typeof wallsAt>, from: number, out: number, ok: (cell: number) => boolean): number | null {
  return nearestBy(walls, from, (cell) => {
    const ways = DIRS.filter((d) => canPass(walls, cell, d));
    return ways.length === 1 && isFull(cell) && openSteps(walls, cell, ways[0]) >= out && ok(cell);
  })?.cell ?? null;
}

/**
 * The shut leaves' crop: the face of their box (`box`, in world space) toward the gate's way out, `inset` m in from each
 * end, from `y0` m up to `y1` m.
 */
export function leafFace(box: { min: WorldPoint; max: WorldPoint }, gate: Dir, y0: number, y1: number, inset: number): WorldPoint[] {
  const [ux, uz] = SIDE_UNIT[gate], alongX = ux === 0;
  const x = ux > 0 ? box.max.x : ux < 0 ? box.min.x : (box.min.x + box.max.x) / 2;
  const z = uz > 0 ? box.max.z : uz < 0 ? box.min.z : (box.min.z + box.max.z) / 2;
  const span = alongX ? box.max.x - box.min.x : box.max.z - box.min.z;
  return face(x, z, alongX ? 1 : 0, alongX ? 0 : 1, span / 2 - inset, y0, y1);
}

/** How far back across the corridor a landmark's view stands at most, from its cell's middle, and how high up it looks. */
const LANDMARK_BACK = 4;
const LANDMARK_LOOK_Y = 0.9;
/** How many cells down the corridor from a curtain its view stands, and its pitch: a little up, the curtain's foot in view. */
const IVY_ALONG = 2;
const IVY_PITCH = 0.2;

/** Where a picture check's view stands and how it looks. */
export interface Look {
  x: number;
  z: number;
  yaw: number;
  pitch: number;
}

/**
 * A landmark at its foot (F-8): the one nearest `from` (by grid distance) that stands against one wall (`spots[i]` a side,
 * not a corner), seen straight on from its own cell, backed off across the corridor as far as the way allows (up to
 * LANDMARK_BACK m from the cell's middle, EYE_CLEARANCE short of a wall), looking LANDMARK_LOOK_Y m up its wall. `index`
 * is the landmark's in `cells`; null when every one stands in a corner.
 */
export function landmarkView(cells: readonly number[], spots: readonly string[], walls: ReturnType<typeof wallsAt>, from: number): (Look & { index: number }) | null {
  const [fx, fy] = cellXY(from);
  let index = -1, nearest = Infinity;
  cells.forEach((cell, i) => {
    if (spots[i].length !== 1) return;
    const [x, y] = cellXY(cell), d = Math.hypot(x - fx, y - fy);
    if (d < nearest) [index, nearest] = [i, d];
  });
  if (index < 0) return null;
  const side = spots[index] as Dir, c = cellCenter(cells[index]), [ux, uz] = SIDE_UNIT[side];
  const back = Math.min(LANDMARK_BACK, openSteps(walls, cells[index], AWAY[side]) * CONFIG.CELL + WALL_FACE - EYE_CLEARANCE);
  return { index, x: c.x - ux * back, z: c.z - uz * back, yaw: Math.atan2(ux, -uz), pitch: pitchTo(LANDMARK_LOOK_Y, WALL_FACE + back) };
}

/**
 * The hanging curtain that reaches furthest down (ledger 161), among those on a face along a straight corridor: seen as the
 * corridor views see a wall, from IVY_ALONG cells down that corridor (ACROSS's order, the first that runs so far),
 * looking back along it, the curtain on the side wall ahead. `faces` are the hanging curtains as the maze placed them: the
 * cell each hangs in, its wall's side, its reach in metres. `face` is the curtain's index; null when none has the corridor.
 */
export function longIvyView(faces: readonly { cell: number; side: Dir; reach: number }[], walls: ReturnType<typeof wallsAt>): (Look & { face: number }) | null {
  let best: (Look & { face: number }) | null = null;
  faces.forEach((f, face) => {
    if (best && f.reach <= faces[best.face].reach) return;
    const along = ACROSS[f.side].find((d) => openSteps(walls, f.cell, d) >= IVY_ALONG);
    if (!along) return;
    let cell = f.cell;
    for (let i = 0; i < IVY_ALONG; i++) cell = neighbor(cell, along);
    const e = cellCenter(cell), [ux, uz] = SIDE_UNIT[AWAY[along]];
    best = { face, x: e.x, z: e.z, yaw: Math.atan2(ux, -uz), pitch: IVY_PITCH };
  });
  return best;
}

/** The maze's hanging curtains as placed (MazeMeshes.ivy, world space): each one's cell, its wall's side and its reach (m). */
function hangingCurtains(game: Game): { cell: number; side: Dir; reach: number }[] {
  const out: { cell: number; side: Dir; reach: number }[] = [], m = new THREE.Matrix4(), e = m.elements;
  for (const mesh of game.maze.ivy) {
    mesh.updateMatrixWorld(true);
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      m.premultiply(mesh.matrixWorld);
      if (e[13] < CONFIG.WALL_H / 2) continue; // a climbing one, from the foot
      const fx = e[8], fz = e[10]; // the card's +z: out from its wall, into the cell
      const side: Dir = Math.abs(fx) > Math.abs(fz) ? (fx > 0 ? 'W' : 'E') : fz > 0 ? 'N' : 'S';
      out.push({ cell: worldToCell(e[12], e[14]), side, reach: Math.hypot(e[4], e[5], e[6]) });
    }
  }
  return out;
}

/**
 * A shut gate at `tp` (gateView), GATE_SEEN m out, the lantern lit; its crops the leaves' face (`leaf`) and the wall
 * beside it on each side (`wall<side>`).
 */
const gateShut = (tp: TimePoint): View => async (game) => {
  await jump(game, tp);
  const v = gateView(game.world.base.gateEdges, wallsAt(game.world, tp, game.run), GATE_SEEN);
  if (!v) throw new Error(`no gate's way out runs straight on for ${GATE_SEEN} m`);
  stand(game, v.x, v.z, v.yaw, 0);
  game.night.lanternOn = true;
  const i = DIRS.indexOf(v.gate) * 2, box = new THREE.Box3();
  for (const leaf of game.maze.gateLeaves.slice(i, i + 2)) box.expandByObject(leaf);
  const leaf = leafFace(box, v.gate, GATE_BAND.y0, GATE_BAND.y1, LEAF_INSET);
  viewCrops.set('leaf', () => leaf);
  for (const { side, points } of v.walls) viewCrops.set(`wall${side}`, () => points);
};
/** maze-dusk (and -up, looking `pitch` up): at deepView's cell, looking down its way on. */
const mazeDeep = (tp: TimePoint, pitch: number): View => async (game) => {
  await jump(game, tp);
  const v = deepView(wallsAt(game.world, tp, game.run), cellIdx(MID, CONFIG.YARD_MIN - 1), DEEP_RUN);
  if (!v) throw new Error(`no cell in the corridor's own fog has ${DEEP_RUN} straight steps on`);
  const { x, z } = cellCenter(v.cell);
  stand(game, x, z, DIRS.indexOf(v.d) * (Math.PI / 2), pitch);
};

/** corridor-dusk-deep: level down a long corridor (DEEP_LONG steps or more), clear of every door (clearOfDoors). */
const corridorDeep = (tp: TimePoint): View => async (game) => {
  await jump(game, tp);
  const doors = doorsOf(game.world);
  const v = deepView(wallsAt(game.world, tp, game.run), cellIdx(MID, CONFIG.YARD_MIN - 1), DEEP_LONG, (cell) => clearOfDoors(doors, cell));
  if (!v) throw new Error(`no cell ${DEEP_CLEAR} m from every door has ${DEEP_LONG} straight steps on`);
  const { x, z } = cellCenter(v.cell);
  stand(game, x, z, DIRS.indexOf(v.d) * (Math.PI / 2), 0);
};

/** Day and dusk, GATE_DUSK_SEEN m out from a gate's line (gateView), looking back through it into the Yard. */
const gateOpen = (tp: TimePoint): View => async (game) => {
  await jump(game, tp);
  const v = gateView(game.world.base.gateEdges, wallsAt(game.world, tp, game.run), GATE_DUSK_SEEN);
  if (!v) throw new Error(`no gate's way out runs straight on for ${GATE_DUSK_SEEN} m`);
  stand(game, v.x, v.z, v.yaw, 0);
};

/** corridor-ns: at nsCorridor's cell, looking north along it, a little down at its floor. */
const nsView = (tp: TimePoint): View => async (game) => {
  await jump(game, tp);
  const cell = nsCorridor(wallsAt(game.world, tp, game.run), cellIdx(MID, CONFIG.YARD_MIN - 1), NS_AHEAD, NS_BEHIND);
  if (cell === null) throw new Error(`no north-south corridor in the corridor's own fog runs ${NS_AHEAD} steps on and ${NS_BEHIND} back`);
  const { x, z } = cellCenter(cell);
  stand(game, x, z, 0, NS_PITCH);
};

/**
 * rescue-dawn: act 2's dawnSafe as the story plays it, at the dawn its beat fires at (the dawn's first second: time stands
 * still while it plays), at a cache (rescueCache) placed as beats/rescue's cacheSpot places it, filmed at RESCUE_AT s with
 * its lights at `lights`.
 */
const rescueDawn = (lights: number): View => async (game) => {
  const tp: TimePoint = { day: DAY, phase: 'dawn', t: 0 };
  await jump(game, tp);
  const walls = wallsAt(game.world, tp, game.run), from = cellIdx(MID, CONFIG.YARD_MIN - 1);
  const cache = rescueCache(walls, from, CACHE_OUT, (c) => trapCellOk(game.world, walls, c));
  if (cache === null) throw new Error('no dead end in the corridor\'s own fog for the rescue\'s cache');
  const { x, z } = cellCenter(cache);
  stand(game, x, z, 0, 0);
  return filmScene(game, { id: 'dawnSafe', site: { cache: cacheSpot(walls, cache) } }, RESCUE_AT, lights);
};

/** Day 7's cage (people/cage cageEvent) shut, and 4 s into its lift (CONFIG.CAGE: it rises from riseAt, the hatch open by 2 s in). */
const CAGE_SHUT: TimePoint = { day: 7, phase: 'day', t: 30 };
const CAGE_RISING: TimePoint = { day: 7, phase: 'day', t: 66 };
/** By the fields, looking at field1 over its near edge; and by the hatch, looking at it. */
const FIELDS_AT = { x: 26, z: -23, toX: 30, toZ: -34 };
const CAGE_AT = { x: -4, z: 8 };
/** A held view's person at their work, and where its eye stands (HELD_VIEWS, and MOVE_VIEWS' held-cook). */
export interface HeldAt {
  readonly who: NpcId;
  readonly task: Task;
  readonly place: PlaceId;
  /** From when the moment is looked for (workMoment), and for how many seconds after. */
  readonly from: TimePoint;
  readonly span: number;
  /** The second into the task's loop the held clock stands at (people/work TASK_BEATS: the hoe at the ground, the rope at the bottom of its pull). */
  readonly beat: number;
  /** How far the eye stands from them (m), and at which turns from their front (rad, in order: the first on open ground wins). */
  readonly dist: number;
  readonly turns: readonly number[];
  /** Whether the eye is a crouch's (CONFIG.CROUCH.eye: about a standing person's chest), or a standing one's. */
  readonly crouch: boolean;
  /** Where their hands are at that beat, about: `reach` m ahead of them, `hands` m up. */
  readonly reach: number;
  readonly hands: number;
  /** The height the eye looks at, over the hands' spot: the hands themselves, or above them so the rope shows. */
  readonly look: number;
}

/**
 * held-farmer: Sol, the beta's farmer (Bram, cut before the test, works only the forest), tends the fields' row on day 1's afternoon (from AFTERNOON_POINT), the
 * hoe's blade in the ground at the first beat of the stroke it is swung with (pound's, people/work workMotion), the eye
 * 2 m off, from his side (his front is the bed), on the middle of the haft between his hands and the blade.
 * held-ringer: Kit, the lookout, pulls the dusk bell's rope from dusk's first second (people/work ring), at the bottom
 * of a pull, inside the tower's ground room by the rope (part 6b); the eye 1.3 m to her side inside the room (heldEye:
 * the first turn clear in it), looking above her hands so the rope's lowest part shows.
 * held-cook: Tamsin, the cook, at work in her kitchen all day (part 6b: people/work kitchen); from the afternoon's start
 * (as the farmer's), at her pot on the hearth, a stroke of the ladle landing (bench's first beat). The eye stands 2.2 m
 * off inside the cookhouse, beside her and a little behind (the first turn clear in the room), at a standing eye,
 * looking at her hands over the pot. The view waits for the ladle once the props file holds it (heldView).
 */
export const HELD_AT: Readonly<Record<WorkView, HeldAt>> = {
  'held-farmer': {
    who: 'sol', task: 'tend', place: 'fields', from: { day: 1, phase: 'day', t: CONFIG.DAY * 0.7 }, span: 60, beat: TASK_BEATS.pound[0],
    dist: 2, turns: [1.2, -1.2, 1.6, -1.6, 0.8, -0.8, 2, -2, 2.4, -2.4], crouch: true, reach: 0.6, hands: 0.55, look: 0.55,
  },
  'held-ringer': {
    who: 'kit', task: 'ring', place: 'bellTower', from: { day: 1, phase: 'dusk', t: 0 }, span: 7, beat: TASK_BEATS.ring[0],
    dist: 1.3, turns: [Math.PI / 2, -Math.PI / 2, 2.0, -2.0, 2.4, -2.4, 1.2, -1.2], crouch: false, reach: 0.3, hands: 1.3, look: 1.9,
  },
  'held-cook': {
    who: 'tamsin', task: 'bench', place: 'cookhouse', from: { day: 1, phase: 'day', t: CONFIG.DAY * 0.7 }, span: 90, beat: TASK_BEATS.bench[0],
    dist: 2.2, turns: [-1.9, -1.6, -2.2, 1.9, 1.6, 2.2, -2.6, 2.6], crouch: false, reach: 0.55, hands: 1.05, look: 1.15,
  },
};

/**
 * The first moment from `from`, a TRACK_STEP at a time for `span` s, at which `who` stands still on stage at `task` at
 * `place` with the loop of the motion it is done with there (people/work workMotion) `beat` s in (within half a step),
 * on a new sim of `seed`: where a view's jump to it puts them,
 * whom its held clock keeps there (heldAt). Null when there is none. Pure.
 */
export function workMoment(seed: number, who: NpcId, task: Task, place: PlaceId, from: TimePoint, span: number, beat: number): TimePoint | null {
  const sim = new PeopleSim(seed), loop = TASK_SECONDS[workMotion(task, place)];
  for (let k = 0; k * TRACK_STEP <= span; k++) {
    const tp: TimePoint = { ...from, t: from.t + k * TRACK_STEP };
    sim.step(tp, k === 0 ? 0 : TRACK_STEP, { x: 1e6, z: 1e6 });
    const p = sim.poses.find((q) => q.id === who);
    if (!p?.onStage || p.gait !== 'still' || p.task !== task || p.place !== place || p.since === undefined) continue;
    const into = ((p.since % loop) + loop) % loop;
    if (Math.abs(into - beat) <= TRACK_STEP / 2) return tp;
  }
  return null;
}

/**
 * Where held view `name`'s eye stands for `who` (where they stand, and their yaw): HELD_AT's distance out at its first
 * turn from their front that is open ground, looking at their hands' spot at the view's look height, from a crouch's
 * eye or a standing one's. Throws when no turn is open. Pure.
 */
export function heldEye(name: WorkView, who: { x: number; z: number; yaw: number }): Eye {
  const at = HELD_AT[name], eyeY = at.crouch ? CONFIG.CROUCH.eye : CONFIG.PLAYER.eye;
  const hx = who.x + Math.sin(who.yaw) * at.reach, hz = who.z - Math.cos(who.yaw) * at.reach;
  // Someone at work inside a walk-in house (part 6b) is seen from inside the same room, clear of its walls and things.
  const room = roomAt(who.x, who.z);
  const open = (x: number, z: number): boolean => (room < 0 ? openGround(x, z) : roomAt(x, z) === room && segmentClear(x, z, x, z));
  for (const turn of at.turns) {
    const a = who.yaw + turn, x = who.x + Math.sin(a) * at.dist, z = who.z - Math.cos(a) * at.dist;
    if (!open(x, z)) continue;
    return { x, z, yaw: yawToward(x, z, hx, hz), pitch: Math.atan2(at.look - eyeY, Math.hypot(hx - x, hz - z)) };
  }
  throw new Error(`no open ground ${at.dist} m from ${at.who} for ${name}`);
}


/** Every bed bare, counted; then every bed `stage`: the fields' first draw of it. Puts the beds back bare after. */
const fieldsAs = (stage: 'sown' | 'ripe'): View => async (game) => {
  await jump(game, { day: 1, phase: 'day', t: 30 });
  for (const b of game.people.beds) b.stage = 'bare';
  stand(game, FIELDS_AT.x, FIELDS_AT.z, yawToward(FIELDS_AT.x, FIELDS_AT.z, FIELDS_AT.toX, FIELDS_AT.toZ), -0.3);
  await frames(PROGRAM_FRAMES);
  programsBefore = programCount(game);
  for (const b of game.people.beds) b.stage = stage;
  return async () => {
    for (const b of game.people.beds) b.stage = 'bare';
  };
};

// --- Part 5's farm (FARM_VIEWS) ------------------------------------------------------------------------------------

/** The crops' eye: on the track between the pen and the fields, looking north-west over field1's wheat and field2's cabbages to field3 and field4. */
export const CROPS_AT = { x: 36.5, z: -24.4, toX: 31, toZ: -36, pitch: -0.3 };
/** The goats' eye: outside the pen's north fence, looking south into it. */
export const GOATS_AT = { x: 36, z: -22.6, toX: 37.5, toZ: -16, pitch: -0.32 };
/** The store's eye: north-east of the cookhouse, close on its east end and the store's baskets at its foot (the serving table is round at its front's west corner, out of this view). */
export const FOOD_AT = { x: -10.8, z: 11.4, toX: -14.2, toZ: 16, pitch: -0.32 };

/**
 * Every bed `look`: ripe, sown, or harvested (bare, its stubble standing: Bed.cut), from CROPS_AT. The beds are put
 * back as they were after.
 */
const cropsAs = (look: 'ripe' | 'sown' | 'cut'): View => async (game) => {
  await jump(game, AFTERNOON_POINT);
  const beds = game.people.beds, was = beds.map((b) => ({ ...b }));
  for (const b of beds) {
    b.stage = look === 'cut' ? 'bare' : look;
    if (look === 'cut') b.cut = true;
    else delete b.cut;
  }
  stand(game, CROPS_AT.x, CROPS_AT.z, yawToward(CROPS_AT.x, CROPS_AT.z, CROPS_AT.toX, CROPS_AT.toZ), CROPS_AT.pitch);
  await frames(PROGRAM_FRAMES);
  return async () => {
    beds.forEach((b, i) => {
      delete b.cut;
      Object.assign(b, was[i]);
    });
  };
};

/** goats: the pen from GOATS_AT by afternoon, the goats about it. */
const goatsView: View = async (game) => {
  await jump(game, AFTERNOON_POINT);
  stand(game, GOATS_AT.x, GOATS_AT.z, yawToward(GOATS_AT.x, GOATS_AT.z, GOATS_AT.toX, GOATS_AT.toZ), GOATS_AT.pitch);
  await frames(PROGRAM_FRAMES);
};

/** A goat series' step (s): ?goatStep=k shoots the moment k steps on. */
export const GOAT_STEP = 0.2;
/**
 * The first moment past a minute in (s) that goat `i` does `what`, by the pure clock (goatSpeed, goatMood): walking
 * (its walk weight past 0.95), starting to graze (its graze weight rising through 0.5: its head goes down from there),
 * or idling (its idle weight past 0.9).
 */
export function goatMoment(i: number, what: 'walk' | 'graze' | 'idle'): number {
  const mood = { walk: 0, graze: 0, idle: 0 }, PEN = footprint(BASE_PROPS.find((p) => p.kind === 'pen')!);
  let was = 1; // a rise through 0.5 from below, not a bout already on at the minute
  for (let t = 60; t < 3600; t += 0.05) {
    goatMood(i, t, goatSpeed(i, t, PEN), mood);
    if (what === 'walk' && mood.walk > 0.95) return t;
    if (what === 'graze' && was <= 0.5 && mood.graze > 0.5) return t;
    if (what === 'idle' && mood.idle > 0.9) return t;
    was = mood.graze;
  }
  throw new Error(`goat ${i} never does ${what} in an hour`);
}

/**
 * goat-walk, goat-graze, goat-idle: a goat close, from outside the pen's north fence (as GOATS_AT; the fence keeps you out),
 * at its goatMoment (+ ?goatStep × GOAT_STEP): of the five, the one nearest that fence then. The goats' clock is held there
 * (Goats.devClock) and run up to it from three seconds before in thirtieths, so its stride and its head are as play would
 * have them; the clock given back after.
 */
const goatClose = (what: 'walk' | 'graze' | 'idle'): View => async (game) => {
  await jump(game, AFTERNOON_POINT);
  const goats = game.view.scene.getObjectByName('goats') as Goats | undefined;
  if (!goats) throw new Error('no goats in the scene');
  await until(() => goats.modelled, HELD_WAIT_MS, 'the props file never came in, so the goats were never modelled');
  const step = Number(new URLSearchParams(location.search).get('goatStep') ?? 0) || 0;
  const PEN = footprint(BASE_PROPS.find((p) => p.kind === 'pen')!);
  let at = 0, best = Infinity;
  for (let i = 0; i < GOAT_COUNT; i++) {
    const t = goatMoment(i, what) + step * GOAT_STEP, g = goatSpot(i, t, PEN);
    if (g.z - PEN.minZ < best) [best, at] = [g.z - PEN.minZ, t];
  }
  for (let t = at - 3; t < at; t += 1 / 30) {
    goats.devClock = t;
    goats.update(t);
  }
  goats.devClock = at;
  goats.update(at);
  let gx = 0, gz = 0;
  for (let i = 0; i < GOAT_COUNT; i++) {
    const g = goatSpot(i, at, PEN);
    if (Math.abs(g.z - PEN.minZ - best) < 1e-9) [gx, gz] = [g.x, g.z];
  }
  const ex = gx + 0.8, ez = PEN.minZ - 0.9, d = Math.hypot(gx - ex, gz - ez);
  stand(game, ex, ez, yawToward(ex, ez, gx, gz), -Math.min(0.7, Math.atan2(1.15, d)));
  await frames(PROGRAM_FRAMES);
  return async () => {
    goats.devClock = null;
  };
};

/** store-food: the stores full of crops and meals (eight baskets at the store, six bowls on the serving table), from FOOD_AT, on the baskets; put back after. */
const storeFood: View = async (game) => {
  await jump(game, AFTERNOON_POINT);
  const stores = game.people.stores, was = { crops: stores.crops, meals: stores.meals };
  stores.crops = 8;
  stores.meals = 6;
  stand(game, FOOD_AT.x, FOOD_AT.z, yawToward(FOOD_AT.x, FOOD_AT.z, FOOD_AT.toX, FOOD_AT.toZ), FOOD_AT.pitch);
  await frames(PROGRAM_FRAMES);
  return async () => {
    Object.assign(stores, was);
  };
};

/** At the fire: from the fireside spot, looking at the campfire, the people about. */
const base = (tp: TimePoint): View => async (game) => {
  await jump(game, tp);
  stand(game, FIRESIDE.x, FIRESIDE.z, yawToward(FIRESIDE.x, FIRESIDE.z, CAMPFIRE.x, CAMPFIRE.z), -0.12);
};

/**
 * A track view (TRACK_VIEWS): `view` at `tp` on a held clock, its scale 0 from just before the view's jump, so the jump
 * lands on `tp` (a night's three frames to its clear included) and the clock stands there until the SHOT; each frame
 * read carries the clock and is checked against `tp` (viewAt). Returns the view's own undo, then the scale put back; a
 * throw in the view puts it back first.
 */
export const heldAt = (tp: TimePoint, view: (tp: TimePoint) => View): View => async (game) => {
  const scale = game.timeScale;
  game.timeScale = 0;
  let after: (() => Promise<void>) | void;
  try {
    after = await view(tp)(game);
  } catch (e) {
    game.timeScale = scale;
    throw e;
  }
  viewAt = tp;
  return async () => {
    try {
      await after?.();
    } finally {
      game.timeScale = scale;
    }
  };
};

/**
 * Just outside the north gate, looking down the longest open run into the maze at that time (by day the gate is open,
 * and the longest run of all is back through it, across the Yard); at night with two Husks out, and the lantern if
 * `lantern`.
 */
const corridor = (tp: TimePoint, lantern = false): View => async (game) => {
  await jump(game, tp);
  const cell = cellIdx(MID, CONFIG.YARD_MIN - 1);
  const { x, z } = cellCenter(cell);
  stand(game, x, z, corridorYaw(wallsAt(game.world, tp, game.run), cell, 'S'), 0);
  if (tp.phase !== 'night') return;
  for (let i = 0; i < CORRIDOR_HUSKS; i++) game.night.debugSpawn(game.player, game.clock.timePoint());
  game.night.lanternOn = lantern;
};

/** Across the north approach, with the yard and the corridor in opposite directions. */
const pavingView = (tp: TimePoint, pitch: number, back: number): View => async game => {
  await jump(game, tp);
  const gate = gateView(game.world.base.gateEdges, wallsAt(game.world, tp, game.run), back);
  if (!gate) throw new Error('no straight approach to a gate');
  const [ux, uz] = SIDE_UNIT[gate.gate];
  stand(game, gate.x + uz * .64, gate.z - ux * .64, gate.yaw - .24, pitch);
  game.night.lanternOn = tp.phase === 'night';
};

/** A fixed corner near the north gate. Both distances aim at the same return. */
const cornerView = (close: boolean, tp = AFTERNOON_POINT): View => async game => {
  await jump(game, tp);
  game.night.lanternOn = tp.phase === 'night';
  for (let row = CONFIG.YARD_MIN - 1; row >= 1; row--) {
    const cell = cellIdx(MID, row);
    const side = DIRS.find((d, i) => !canPass(game.world.fixed, cell, d) && !canPass(game.world.fixed, cell, DIRS[(i + 1) % 4]));
    if (!side) continue;
    const c = cellCenter(cell), [ux, uz] = SIDE_UNIT[side];
    const s = close ? 1.08 : -.6, across = close ? .57 : .92;
    stand(game, c.x + ux * s, c.z + uz * s, Math.atan2(ux, -uz) + across, close ? -.23 : -.31);
    return;
  }
  throw new Error('no fixed corner on the north approach');
};

const ironView = (track: boolean): View => async game => {
  await jump(game, AFTERNOON_POINT);
  await frames(2);
  const c = cellCenter(cellIdx(MID, CONFIG.YARD_MIN - 1));
  const distance = (p: { x: number; z: number }) => Math.hypot(c.x - p.x, c.z - p.z);
  const [p] = [...game.maze.pieces.shift].sort((a, b) => distance(a) - distance(b));
  if (!p) throw new Error('no sliding wall');
  if (track) {
    const tx = p.x0 * 2 + p.dx - p.x, tz = p.z0 * 2 + p.dz - p.z;
    const x = tx + (p.alongX ? 0 : .91), z = tz + (p.alongX ? .91 : 0);
    const was = game.player.crouched;
    stand(game, x, z, yawToward(x, z, tx + (p.x - tx) * .20, tz + (p.z - tz) * .20), -.71);
    game.player.crouched = true;
    return async () => { game.player.crouched = was; };
  }
  const x = p.x + (p.alongX ? .46 : 1.6), z = p.z + (p.alongX ? 1.6 : .46);
  stand(game, x, z, yawToward(x, z, p.x + (p.alongX ? 1.24 : 0), p.z + (p.alongX ? 0 : 1.24)), -.35);
};

/** Choose the nearest climbing curtain by cell, independent of the order batches are drawn in. */
const foliageView = (fern: boolean): View => async game => {
  await jump(game, AFTERNOON_POINT);
  const m = new THREE.Matrix4(), e = m.elements;
  const start = cellCenter(cellIdx(MID, CONFIG.YARD_MIN - 1));
  let best = Infinity, x = 0, z = 0, yaw = 0;
  for (const mesh of game.maze.ivy) {
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      if (e[13] > 0) continue;
      const cell = worldToCell(e[12], e[14]);
      if (cell < 0 || isYard(cell)) continue;
      const centre = cellCenter(cell), dist = Math.hypot(centre.x - start.x, centre.z - start.z);
      if (dist >= best) continue;
      best = dist;
      x = centre.x;
      z = centre.z;
      yaw = yawToward(x, z, e[12], e[14]);
    }
  }
  if (!Number.isFinite(best)) throw new Error('no climbing ivy');
  if (!fern) return stand(game, x, z, yaw, .18);
  game.maze.near.eye(x, z);
  const plants = game.maze.near.getObjectByName('nearPlants') as THREE.InstancedMesh;
  const cell = worldToCell(x, z);
  for (let i = 0; i < plants.count; i++) {
    plants.getMatrixAt(i, m);
    if (worldToCell(e[12], e[14]) !== cell || Math.hypot(e[4], e[5], e[6]) < .33) continue;
    yaw = yawToward(x, z, e[12], e[14]);
    const was = game.player.crouched;
    stand(game, e[12] - Math.sin(yaw) * .9, e[14] + Math.cos(yaw) * .9, yaw, -.68);
    game.player.crouched = true;
    return async () => { game.player.crouched = was; };
  }
  throw new Error('no fern under the climbing ivy');
};

/** `view`, its frame read without the maze's pieces as well (ShotReading.masked). */
const withoutPieces = (view: View): View => async (game) => {
  const after = await view(game);
  viewMask = () => pieceMeshes(game.maze);
  return after;
};

const AWAY: Record<Dir, Dir> = { N: 'S', E: 'W', S: 'N', W: 'E' };

/**
 * HIDE_BACK m straight out from a hide spot's anchor, facing it: the first spot (world.hideSpots' order) whose cell is
 * open on the side facing it at that time, so the view is not of the back of a wall (or of the grid's edge, on the seed
 * whose first spot is on the outer wall); the first spot if none is.
 */
const hide = (tp: TimePoint, nearYard = false, back = HIDE_BACK): View => async (game) => {
  await jump(game, tp);
  const walls = wallsAt(game.world, tp, game.run), spots = game.world.hideSpots;
  const distance = (cell: number) => {
    const c = cellCenter(cell);
    return Math.hypot(c.x, c.z);
  };
  const ordered = nearYard ? [...spots].sort((a, b) => distance(a.cell) - distance(b.cell)) : spots;
  const spot = ordered.find((s) => canPass(walls, s.cell, AWAY[s.side])) ?? ordered[0];
  if (!spot) throw new Error('the maze has no hide spots');
  const a = anchorOf(spot.cell, spot.side), [nx, nz] = SIDE_UNIT[spot.side];
  const x = a.x - nx * back, z = a.z - nz * back;
  if (nearYard) game.night.lanternOn = tp.phase === 'night';
  stand(game, x, z, yawToward(x, z, a.x, a.z), 0);
};

/** A Husk's torso, from its hips to its shoulders, and how wide each side of its middle: its crop, the core within. */
const TORSO = { y0: 1.15, y1: 2.05, half: 0.14 } as const;
/** How far each way a wall crop runs along the wall, and how far from a cell's corner it stays (the joins are not wall). */
const WALL_CROP_HALF = 0.6;
const CORNER_CLEAR = 0.1;
/** The floor patches the lantern's reach is read on (R8-1): their depths, and their half-length and half-width. */
const FLOOR_AT = [5, 10] as const;
const FLOOR_HALF = { along: 0.5, across: 0.4 } as const;
/** A floor patch this near the Husk is left out: its feet and roots stand on it. */
const FLOOR_CLEAR = 2;
/** The burn's core crop: this many m each side of the core's centre, which is CORE_Y up (render/husk's CORE_AT). */
const CORE_HALF = 0.12;
const CORE_Y = 1.68;
/** The Husk views' crop of the core's middle (`coreMid`), inside its 0.075 m sphere: its colour is the core's own (F1-3). */
const CORE_MID_HALF = 0.03;
/**
 * The core's sphere (render/husk's `core` at CORE_AT): its radius, and how far it sits before the Husk's middle, the way
 * the Husk faces. Its disc on the screen is the `coreDisc` crop, the core-green rule's (fix round 1, the story's ruling).
 */
const CORE_R = 0.075;
const CORE_FWD = 0.15;
/** How far down the corridor the Husk views hold their Husk (R8-1). */
const HUSK_DEPTHS = [10, 20] as const;

/** The depths a Husk view at `metres` finds its corridor by: the far views' (HUSK_FAR_DEPTHS) for theirs, else HUSK_DEPTHS. */
export function huskDepths(metres: number): readonly number[] {
  return (HUSK_FAR_DEPTHS as readonly number[]).includes(metres) ? HUSK_FAR_DEPTHS : HUSK_DEPTHS;
}
/** How long, in ms of real time, a Husk view waits for its Husks to stand (untilRisen) before it is skipped (dev/bench's burn film too). */
export const RISE_LIMIT_MS = 10_000;
/** Frames drawn before untilRisen first looks: the pool has given a Husk just out of its burrow a figure by then. */
const RISE_FIRST_FRAMES = 2;

/** The cell `steps` on from `cell` toward `d`. */
function cellOn(cell: number, d: Dir, steps: number): number {
  let c = cell;
  for (let i = 0; i < steps; i++) c = neighbor(c, d);
  return c;
}

/**
 * Where a Husk view's wall crop is, `metres` down a corridor that runs from `cell`'s centre toward `d`: the closed side
 * (the left first) of the cell just past the Husk, `along` m down, kept clear of that cell's corners; null when that
 * cell is open on both sides.
 */
export function wallBeside(walls: ReturnType<typeof wallsAt>, cell: number, d: Dir, metres: number): { side: Dir; along: number } | null {
  const k = Math.floor((metres + WALL_CROP_HALF + CONFIG.CELL / 2) / CONFIG.CELL), c = cellOn(cell, d, k);
  const lo = k * CONFIG.CELL - CONFIG.CELL / 2 + WALL_CROP_HALF + CORNER_CLEAR;
  const hi = k * CONFIG.CELL + CONFIG.CELL / 2 - WALL_CROP_HALF - CORNER_CLEAR;
  const turn = DIRS.indexOf(d);
  const side = [DIRS[(turn + 3) % 4], DIRS[(turn + 1) % 4]].find((s) => !canPass(walls, c, s));
  return side ? { side, along: Math.min(hi, Math.max(lo, metres)) } : null;
}

/**
 * The corridor the Husk views stand in (R8-1): the cell nearest `from` by open steps, outside the Yard, with a run
 * toward some side open past the farthest of `depths` (HUSK_DEPTHS unless given: the Husk's cell and one more) and a
 * closed wall level with each depth (wallBeside). The north gate's own run, which corridor-night looks down, is too
 * short on most seeds.
 */
export function huskCorridor(
  walls: ReturnType<typeof wallsAt>, from: number, depths: readonly number[] = HUSK_DEPTHS,
): { cell: number; d: Dir } | null {
  const far = Math.max(...depths), need = Math.floor((far + CONFIG.CELL / 2) / CONFIG.CELL) + 1;
  const seen = new Set([from]), queue = [from];
  for (let i = 0; i < queue.length; i++) {
    const cell = queue[i];
    if (!isYard(cell)) {
      for (const d of DIRS) {
        if (openSteps(walls, cell, d) >= need && depths.every((m) => wallBeside(walls, cell, d, m))) return { cell, d };
      }
    }
    for (const d of DIRS) {
      if (!canPass(walls, cell, d)) continue;
      const next = neighbor(cell, d);
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return null;
}

/**
 * A Husk out of the nearest burrow (debugSpawn), held still at (x, z) facing (tx, tz) each frame until the returned stop
 * is called: stunned, so it neither walks nor lunges. Throws, holding nothing, if none came out. dev/bench's burn film holds its Husk so.
 */
export function holdHusk(game: Game, x: number, z: number, tx: number, tz: number): () => void {
  game.night.debugSpawn(game.player, game.clock.timePoint());
  const h = game.night.husks.at(-1);
  if (!h) throw new Error('no Husk came out');
  let holding = true;
  const hold = (): void => {
    if (!holding) return;
    Object.assign(h, { x, z, heading: yawToward(x, z, tx, tz), mode: 'stunned', timer: 1e9, path: [] });
    requestAnimationFrame(hold);
  };
  hold();
  return () => {
    holding = false;
  };
}

/**
 * untilRisen's check: every shown Husk figure stands, its body's sink (HuskMesh.bodyY, (rise - 1) x BURY) 0, which
 * a rise reaches exactly (render/husk clamps it at 1). A hidden figure (an idle one in the pool) is not counted.
 */
export function allRisen(figures: readonly { shown: boolean; bodyY: number }[]): boolean {
  return figures.every((f) => !f.shown || f.bodyY === 0);
}

/**
 * Frames until every shown Husk figure in the scene graph stands (allRisen), looked at from the RISE_FIRST_FRAMES-th
 * frame on, once the pool has given a Husk just spawned its figure; the core Husk has no rise of its own to read (I-4).
 * After `limitMs` of real time it throws, and the view is skipped with the reason.
 */
export async function untilRisen(game: Game, limitMs: number): Promise<void> {
  const from = performance.now();
  await frames(RISE_FIRST_FRAMES);
  for (;;) {
    const figures: HuskMesh[] = [];
    game.view.scene.traverse((o) => {
      if (o instanceof HuskMesh) figures.push(o);
    });
    if (allRisen(figures)) return;
    if (performance.now() - from >= limitMs) throw new Error('the Husk did not finish rising');
    await nextFrame();
  }
}

/**
 * What the no-Husk twin (and a dawn view's test) reads of the night now (TwinReading): the night's Husks and the clock, and from the scene graph
 * the Husk figures shown, the herd's count (its meshes' instance count: what its last sync packed) and the pool's lights
 * lit (the point lights of the core's colour, HuskPool's alone), with `bakes` as told. Throws when the herd or its
 * lights are not in the scene.
 */
export function twinReading(game: Game, bakes: number): TwinReading {
  const scene = game.view.scene, herd = scene.getObjectByName(HERD_NAME), core = new THREE.Color(CORE_COLOR);
  if (!herd) throw new Error('the herd is not in the scene');
  let shown = 0, packed = 0, lights = 0, lit = 0;
  scene.traverse((o) => {
    if (o instanceof HuskMesh && o.shown) shown++;
    const l = o as THREE.PointLight;
    if (!l.isPointLight || !l.color.equals(core)) return;
    lights++;
    if (l.intensity > 0) lit++;
  });
  if (lights === 0) throw new Error('the Husks\' lights are not in the scene');
  for (const m of herd.children) if ((m as THREE.InstancedMesh).isInstancedMesh) packed = Math.max(packed, (m as THREE.InstancedMesh).count);
  return { husks: game.night.husks.length, shown, packed, lit, clock: game.clock.timePoint(), bakes };
}

/** The light's bakes since the last jump: the twin's pair's (jump marks the count as it ends). */
const bakesSinceJump = (): number => envBakes - jumpBakes;

/**
 * The no-Husk twin's herd hidden (the controller's ruling on I-1): the clock held (timeScale 0), then the night cleared,
 * so no Husk is left to draw or light. Held, the clock stands at the night's t its pair left it at, short of the next
 * wave (CONFIG.WAVE_TIMES), and the night's own Husks never come back: clear() keeps the night's spawned mark, and
 * sync spawns a night's Husks once. Returns `guard`, which the view runs on every frame read (viewGuard): it checks the
 * frame against the first reading, taken just after the clear (twinFault), so the earliest the twin can be shot on is
 * the frame after it, and the light's `bakes` since the pair's jump (review 1) are counted on every reading, the first
 * too. And `after`, the clock's scale put back, which the run calls whatever becomes of the shot (viewTurn); a throw
 * here puts it back first.
 */
export function hideHerd(game: Game, bakes: () => number = bakesSinceJump): { guard: () => void; after: () => Promise<void> } {
  const scale = game.timeScale;
  try {
    game.timeScale = 0;
    game.night.clear();
    const seen = [twinReading(game, bakes())];
    const guard = (): void => {
      seen.push(twinReading(game, bakes()));
      const why = twinFault(seen);
      if (why) throw new Error(why);
    };
    return {
      guard,
      after: async () => {
        game.timeScale = scale;
      },
    };
  } catch (e) {
    game.timeScale = scale;
    throw e;
  }
}

/**
 * The first cell outside the Yard, by open steps from `from`, that `wanted` takes, and the side the last step came in
 * by (from the cell before it); null if none is reached.
 */
export function nearestBy(walls: ReturnType<typeof wallsAt>, from: number, wanted: (cell: number) => boolean): { cell: number; from: Dir } | null {
  const came = new Map<number, Dir>(), queue = [from];
  const seen = new Set([from]);
  for (let i = 0; i < queue.length; i++) {
    const cell = queue[i];
    const by = came.get(cell);
    if (by && wanted(cell)) return { cell, from: by };
    for (const d of DIRS) {
      if (!canPass(walls, cell, d)) continue;
      const next = neighbor(cell, d);
      if (seen.has(next) || isYard(next)) continue;
      seen.add(next);
      came.set(next, d);
      queue.push(next);
    }
  }
  return null;
}

/**
 * At the start of a long straight corridor near the north gate (huskCorridor), looking down it, with one Husk held still
 * `metres` down the middle of it, facing the player, the lantern lit if `lantern` (R8-1). Its crops: the Husk's torso
 * (`husk`), the side wall level with it (`wall`, wallBeside), its core's middle (`coreMid`, F1-3) and its core's whole
 * disc (`coreDisc`, read as a disc), and the floor down
 * the middle at FLOOR_AT (`floor5`, `floor10`) where the Husk is not standing on it. The Husk is put back each frame until the picture is taken; the
 * next view's jump clears it. Without `husk` (the no-Husk twin), the same view on the clock its pair left, with no jump,
 * no Husk held and no rise waited for: the same eye, its `wall` and floor crops alone, and the herd hidden (hideHerd).
 */
const huskAt = (tp: TimePoint, metres: number, lantern = false, husk = true): View => async (game) => {
  if (husk) await jump(game, tp);
  const walls = wallsAt(game.world, tp, game.run);
  const corridor = huskCorridor(walls, cellIdx(MID, CONFIG.YARD_MIN - 1), huskDepths(metres));
  if (!corridor) throw new Error('no corridor near the north gate is long and straight enough');
  const { cell, d } = corridor, [fx, fz] = SIDE_UNIT[d], yaw = DIRS.indexOf(d) * (Math.PI / 2);
  const wall = wallBeside(walls, cell, d, metres)!;
  const { x, z } = cellCenter(cell), hx = x + fx * metres, hz = z + fz * metres;
  const [sx, sz] = SIDE_UNIT[wall.side];
  const wx = x + fx * wall.along + sx * WALL_FACE, wz = z + fz * wall.along + sz * WALL_FACE;
  stand(game, x, z, yaw, 0);
  const stop = husk ? holdHusk(game, hx, hz, x, z) : null;
  game.night.lanternOn = lantern;
  if (husk) viewCrops.set('husk', () => face(hx, hz, -fz, fx, TORSO.half, TORSO.y0, TORSO.y1));
  viewCrops.set('wall', () => face(wx, wz, fx, fz, WALL_CROP_HALF, TORSO.y0, TORSO.y1));
  if (husk) {
    viewCrops.set('coreMid', () => face(hx, hz, -fz, fx, CORE_MID_HALF, CORE_Y - CORE_MID_HALF, CORE_Y + CORE_MID_HALF));
    const cx = hx - fx * CORE_FWD, cz = hz - fz * CORE_FWD; // the Husk faces the player, back up the corridor
    viewCrops.set('coreDisc', () => face(cx, cz, -fz, fx, CORE_R, CORE_Y - CORE_R, CORE_Y + CORE_R));
    discCrops.add('coreDisc');
  }
  for (const at of FLOOR_AT) {
    if (Math.abs(at - metres) < FLOOR_CLEAR) continue;
    const patch = floorPatch(x + fx * at, z + fz * at, fx, fz, FLOOR_HALF.along, FLOOR_HALF.across);
    viewCrops.set(`floor${at}`, () => patch);
  }
  if (!stop) {
    const { guard, after } = hideHerd(game);
    viewGuard = guard;
    return after;
  }
  try {
    await untilRisen(game, RISE_LIMIT_MS);
  } catch (e) {
    stop();
    throw e;
  }
  return async () => stop();
};

/** A page's paper and the glow on the wall round it: its crop (R8-1), a square this many m each side of its centre. */
const GLOW_HALF = 0.3;
/** How high a page's centre hangs (render/props' PAGE_Y), and how far out of the wall the glow is. */
const PAGE_Y = 1.5;
const GLOW_OUT = 0.015;
/** A crop of the same wall beside the page, clear of its glow: this far along the wall from its centre, and as big. */
const PAGE_WALL_ALONG = 1.15;

/**
 * `metres` straight out from a page on a dark wall at night, facing it, the lantern out (R8-1): the first page that
 * hangs on a wall (none held, none in a vault) with the way open that far back from it. Its crops: the page and its glow
 * (`glow`), and the same wall beside it (`wall`).
 */
const pageAt = (tp: TimePoint, metres: number): View => async (game) => {
  await jump(game, tp);
  const walls = wallsAt(game.world, tp, game.run);
  // The spot stands this many cells back from the page's own.
  const back = Math.floor((metres - WALL_FACE + CONFIG.CELL / 2) / CONFIG.CELL);
  const pp = game.world.pages.find((p) => p.cell >= 0 && !p.held && p.vault < 0 && openSteps(walls, p.cell, AWAY[p.side]) >= back);
  if (!pp) throw new Error(`no page on a wall has the way open ${metres} m back from it`);
  const c = cellCenter(pp.cell), [nx, nz] = SIDE_UNIT[pp.side];
  const px = c.x + nx * WALL_FACE, pz = c.z + nz * WALL_FACE;
  const x = px - nx * metres, z = pz - nz * metres;
  stand(game, x, z, yawToward(x, z, px, pz), 0);
  const gx = px - nx * GLOW_OUT, gz = pz - nz * GLOW_OUT;
  viewCrops.set('glow', () => face(gx, gz, -nz, nx, GLOW_HALF, PAGE_Y - GLOW_HALF, PAGE_Y + GLOW_HALF));
  // Beside it on the same wall face, toward whichever end of the face has room (the face is the cell's width).
  const bx = gx - nz * PAGE_WALL_ALONG, bz = gz + nx * PAGE_WALL_ALONG;
  viewCrops.set('wall', () => face(bx, bz, -nz, nx, GLOW_HALF / 2, PAGE_Y - GLOW_HALF, PAGE_Y + GLOW_HALF));
};

/**
 * The dead end nearest the north gate that the burn's trap stands in, placed as story/beats/fire.ts's trapSpot places it:
 * its centre (`c`), facing out through its one open side (`ux`, `uz` the side's unit, `trap` the site).
 */
function burnEnd(walls: ReturnType<typeof wallsAt>): { c: { x: number; z: number }; ux: number; uz: number; trap: { x: number; z: number; yaw: number } } {
  const end = nearestBy(walls, cellIdx(MID, CONFIG.YARD_MIN - 1), (cell) => DIRS.filter((d) => canPass(walls, cell, d)).length === 1);
  if (!end) throw new Error('no dead end near the north gate');
  const c = cellCenter(end.cell), open = DIRS.find((d) => canPass(walls, end.cell, d))!, [ux, uz] = SIDE_UNIT[open];
  return { c, ux, uz, trap: trapSpot(walls, end.cell) };
}

/** The burn's moment (huskBurns): its Husk in the fire after "It's right there", before the first flash hides it. */
export const BURN_AT = 2;
/** How far out of the dead end from the trap's centre the burn's Husk stands: in the fire (FIRE.burnRadius is 1.5 m). */
const BURN_HUSK_OUT = 1.2;
/** How far back into the dead end from the trap's centre the scene's camera stands (scenes/act34's BEHIND_FIRE). */
const BURN_EYE_BACK = 1.3;

/**
 * The burn's staging, as husk-burns shoots it and dev/bench's story phase films it: the trap in burnEnd's dead end, its
 * Husk BURN_HUSK_OUT m out from the trap's centre, in the fire, and the eye BURN_EYE_BACK m back into the dead end (where
 * the scene's camera stands), looking at the Husk.
 */
export function burnStage(walls: ReturnType<typeof wallsAt>): ReturnType<typeof burnEnd> & { husk: { x: number; z: number }; eye: { x: number; z: number; yaw: number } } {
  const end = burnEnd(walls), { c, ux, uz } = end;
  const husk = { x: c.x + ux * BURN_HUSK_OUT, z: c.z + uz * BURN_HUSK_OUT };
  const ex = c.x - ux * BURN_EYE_BACK, ez = c.z - uz * BURN_EYE_BACK;
  return { ...end, husk, eye: { x: ex, z: ez, yaw: yawToward(ex, ez, husk.x, husk.z) } };
}

/**
 * The trap's burn at night with its Husk in shot (huskBurns at BURN_AT, Task 8's preview of the core): the trap in the
 * dead end nearest the north gate, placed as story/beats/fire.ts's trapSpot places it (its centre, facing out through
 * its one open side), and a Husk held in its fire facing the scene's camera. Its crops: the Husk's torso (`husk`) and
 * its core (`core`). With `wind` (wind-burn-a), the same scene with the wind's crops instead (burnWindCrops), picked
 * once the scene's camera stands at BURN_AT.
 */
const huskBurns = (tp: TimePoint, wind = false): View => async (game) => {
  await jump(game, tp);
  const { c, ux, uz, trap, husk, eye } = burnStage(wallsAt(game.world, tp, game.run));
  const { x: ex, z: ez } = eye, { x: hx, z: hz } = husk;
  stand(game, ex, ez, eye.yaw, 0);
  const stop = holdHusk(game, hx, hz, ex, ez);
  if (!wind) {
    viewCrops.set('husk', () => face(hx, hz, -uz, ux, TORSO.half, TORSO.y0, TORSO.y1));
    viewCrops.set('core', () => face(hx, hz, -uz, ux, CORE_HALF, CORE_Y - CORE_HALF, CORE_Y + CORE_HALF));
  }
  let done: (() => Promise<void>) | null = null;
  try {
    await untilRisen(game, RISE_LIMIT_MS);
    done = await filmScene(game, { id: 'huskBurns', site: { trap } }, BURN_AT);
    if (wind) {
      await frames(BURN_PICK_FRAMES);
      burnWindCrops(game, { x: c.x, z: c.z, ux, uz, hx, hz });
    }
    const release = done;
    return async () => {
      stop();
      await release();
    };
  } catch (e) {
    stop();
    await done?.();
    throw e;
  }
};

/** Frames the burn's scene is drawn at BURN_AT before its wind crops are picked: the near detail filled round its camera. */
const BURN_PICK_FRAMES = 2;
/** A tuft or a mist sheet is cropped only this many ground metres or more from the eye: nearer, the frame cuts a tuft, and a sheet fades out. */
const TUFT_NEAR = 1.2;
const MIST_NEAR = 2;
/** A tuft is cropped only this tall or taller (its instance's height, m): the wall-foot clumps, not the floor's sprigs. */
const TUFT_LEAST = 0.15;
/** The Husk's whole figure, which no wind crop's box may meet (the figure moves of itself): this many m each side, floor to over its head. */
const HUSK_CLEAR = { half: 0.5, y1: 2.1 } as const;
/** A mist crop: this far to the side of its sheet's middle (away from the Husk), and this many m each way. */
const MIST_SIDE = 0.7;
const MIST_HALF = 0.3;
/**
 * The burn's `still`: a face of the dead end's side walls above the mist (its sheets reach 2.08 m), BURN_STILL.half m each
 * way along the wall and from y0 to y1 up it. The burn's camera stands 1.3 m back in the dead end at the player's eye
 * (1.7 m) and looks out of it, 17 degrees down, so the top of the frame cuts the side walls low: only 2.2 to 2.5 m at the
 * mouth end, and a sliver further in (a face of 2.3 to 2.8 m, as this was, never fits), and the back wall is
 * behind the eye. This is the band between the mist and the frame's top, at the mouth end where that is highest. Nothing
 * that moves of itself reaches it: the trap's flames and glow stop at 2.0 m, tufts and rocks at 0.6 m, the mist at 2.08 m,
 * the base's campfire (its flicker, its motes) is over 80 m off, and the Husk's box ends at 2.1 m. The Husk's core light
 * (6 m) and the trap's light (10 m) do reach it, but the first is read as its period mean like every crop, and the second
 * is steady while the scene is held at BURN_AT (the burn's flashes come from 3.3 s).
 */
const BURN_STILL = { y0: 2.2, y1: 2.4, half: 0.25 } as const;
/** Where along the dead end's run (m out from its centre) `still` is tried, the mouth end first: its far edge is the cell's own wall's end, 1.7 m. */
const BURN_STILL_ALONG = [1.45, 1.35, 1.25] as const;

/**
 * The faces wind-burn-a's `still` may take, the first to fit first: BURN_STILL_ALONG on either side wall of the dead end
 * whose trap stands at (x, z) and faces out along (ux, uz), BURN_STILL.half each way along the wall and BURN_STILL.y0 to
 * BURN_STILL.y1 up it.
 */
export function burnStillFaces(site: { x: number; z: number; ux: number; uz: number }): WorldPoint[][] {
  const { x, z, ux, uz } = site;
  return BURN_STILL_ALONG.flatMap((a) => [1, -1].map((side) =>
    face(x - side * uz * WALL_FACE + ux * a, z + side * ux * WALL_FACE + uz * a, ux, uz, BURN_STILL.half, BURN_STILL.y0, BURN_STILL.y1),
  ));
}

/** The first of burnStillFaces that `clear` takes, or null. */
export function burnStill(site: { x: number; z: number; ux: number; uz: number }, clear: (points: WorldPoint[]) => boolean): WorldPoint[] | null {
  return burnStillFaces(site).find(clear) ?? null;
}

/**
 * Whether a face is a fit crop on the burn's view: wholly on the `width` x `height` canvas seen through `viewProjection`,
 * and clear of the box the Husk standing at (hx, hz) takes (HUSK_CLEAR), the trap facing out along (ux, uz).
 */
export function clearOfHusk(
  site: { ux: number; uz: number; hx: number; hz: number }, viewProjection: ArrayLike<number>, width: number, height: number,
): (points: WorldPoint[]) => boolean {
  const { ux, uz, hx, hz } = site;
  const husk = pixelBox(face(hx, hz, -uz, ux, HUSK_CLEAR.half, 0, HUSK_CLEAR.y1), viewProjection, width, height);
  return (points) => {
    if (!wholeIn(points, viewProjection, width, height)) return false;
    return !husk || !boxesMeet(pixelBox(points, viewProjection, width, height)!, husk);
  };
}

/** The instances of the scene's instanced mesh `name`, in the world: each one's place and its scale across and up. */
function instancesOf(game: Game, name: string): { x: number; y: number; z: number; sx: number; sy: number }[] {
  const mesh = game.view.scene.getObjectByName(name) as THREE.InstancedMesh | undefined;
  if (!mesh?.isInstancedMesh) throw new Error(`no ${name} in the scene`);
  const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
  const out: { x: number; y: number; z: number; sx: number; sy: number }[] = [];
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, m);
    m.premultiply(mesh.matrixWorld).decompose(p, q, sc);
    out.push({ x: p.x, y: p.y, z: p.z, sx: sc.x, sy: sc.y });
  }
  return out;
}

/**
 * wind-burn-a's crops, picked on the burn's scene as its camera stands: `tuft`, the nearest tall tuft (nearTufts) and
 * `mist`, the side of the nearest sheet (mazeMist) away from the Husk, each wholly in the frame, as far out as the eye
 * lets them be whole, and clear of the Husk's figure; and `still`, a face of the dead end's side walls above the mist,
 * the first of BURN_STILL_ALONG on either side that is whole in the frame and clear of the Husk. Each crop is a face
 * across the eye's line to it. Throws, naming it, when one cannot be placed.
 */
function burnWindCrops(game: Game, site: { x: number; z: number; ux: number; uz: number; hx: number; hz: number }): void {
  const camera = game.view.camera, { width, height } = game.view.renderer.domElement;
  const vp = camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse).elements;
  const ex = camera.matrixWorld.elements[12], ez = camera.matrixWorld.elements[14];
  const { x, z, ux, uz, hx, hz } = site;
  const clear = clearOfHusk({ ux, uz, hx, hz }, vp, width, height);
  /** The unit across the eye's line to (px, pz), on the ground. */
  const across = (px: number, pz: number): [number, number] => {
    const d = Math.hypot(px - ex, pz - ez) || 1;
    return [-(pz - ez) / d, (px - ex) / d];
  };
  const byNear = <T extends { x: number; z: number }>(list: readonly T[], least: number): T[] =>
    list.filter((p) => Math.hypot(p.x - ex, p.z - ez) >= least).sort((a, b) => Math.hypot(a.x - ex, a.z - ez) - Math.hypot(b.x - ex, b.z - ez));
  const tuft = byNear(instancesOf(game, NEAR_MESH.tufts).filter((t) => t.sy >= TUFT_LEAST), TUFT_NEAR).map((t) => {
    const [ax, az] = across(t.x, t.z);
    return face(t.x, t.z, ax, az, Math.max(0.1, TUFT_REACH * t.sx), t.y, t.y + t.sy);
  }).find(clear);
  if (!tuft) throw new Error('no tuft is wholly in the frame clear of the Husk');
  const mist = byNear(instancesOf(game, NEAR_MESH.mist), MIST_NEAR).map((m) => {
    const [ax, az] = across(m.x, m.z), side = Math.hypot(m.x + ax - hx, m.z + az - hz) >= Math.hypot(m.x - ax - hx, m.z - az - hz) ? 1 : -1;
    return face(m.x + side * ax * MIST_SIDE, m.z + side * az * MIST_SIDE, ax, az, MIST_HALF, Math.max(0.1, m.y - MIST_HALF), m.y + MIST_HALF);
  }).find(clear);
  if (!mist) throw new Error('no mist sheet is wholly in the frame clear of the Husk');
  const still = burnStill({ x, z, ux, uz }, clear);
  if (!still) throw new Error('no face of the dead end\'s side walls above the mist is wholly in the frame');
  viewCrops.set('tuft', () => tuft);
  viewCrops.set('mist', () => mist);
  viewCrops.set('still', () => still);
}

/**
 * A wind pair's -b (WIND_VIEWS): its -a's view, kept up (Handover), with no jump and no stand: the same crops, read from
 * WIND_GAP_MS after the -a's SHOT reading (viewFrom, settle). Its undo is the -a's.
 */
const followOn = (name: ShotName): View => async () => {
  const k = handover.take(name);
  if (!k) throw new Error(`${FOLLOWS[name] ?? 'its leader'}'s view was not kept up`);
  for (const [n, points] of k.crops) viewCrops.set(n, points);
  for (const n of k.discs) discCrops.add(n);
  viewFrom = k.at;
  return k.after;
};

/** EMBER's previews (R8-5): a second past EMBER's key, the gates closing (they close over CONFIG.GATE_CLOSE s from it). */
const EMBER_T = CONFIG.DUSK - CONFIG.GATE_CLOSE + 1;
/** How far out from the north gate's outside cell's centre the gate's preview stands, beyond the cells open before it. */
const GATE_BACK = 1.5;
/** How far into the cell before a burrow its preview stands, and how far it looks down to the burrow's mark. */
const BURROW_BACK = 1;
const BURROW_PITCH = -0.3;

/** Outside the north gate at EMBER, back from it as far as the way is open (a cell at most), looking at it closing. */
const emberGate = (tp: TimePoint): View => async (game) => {
  await jump(game, tp);
  const walls = wallsAt(game.world, tp, game.run), out = cellIdx(MID, CONFIG.YARD_MIN - 1);
  const back = Math.min(openSteps(walls, out, 'N'), 1) * CONFIG.CELL + GATE_BACK, c = cellCenter(out), [nx, nz] = SIDE_UNIT.N;
  stand(game, c.x + nx * back, c.z + nz * back, DIRS.indexOf('S') * (Math.PI / 2), 0);
  await untilRisen(game, RISE_LIMIT_MS);
};

/** At EMBER, a cell back from the burrow nearest the north gate by open steps, along the way in, looking down at its mark. */
const emberBurrow = (tp: TimePoint): View => async (game) => {
  await jump(game, tp);
  const walls = wallsAt(game.world, tp, game.run), burrows = new Set(game.world.burrows);
  const near = nearestBy(walls, cellIdx(MID, CONFIG.YARD_MIN - 1), (cell) => burrows.has(cell));
  if (!near) throw new Error('no burrow is reached from the north gate');
  const b = cellCenter(near.cell), [ux, uz] = SIDE_UNIT[near.from], back = CONFIG.CELL + BURROW_BACK;
  stand(game, b.x - ux * back, b.z - uz * back, DIRS.indexOf(near.from) * (Math.PI / 2), BURROW_PITCH);
  await untilRisen(game, RISE_LIMIT_MS);
};

/** The ending's anchors: the doorway, and the grass beyond it, as the story's own exitSites places them (story/exitStand.ts). */
export function endingSite(exit: ExitPlacement): SceneSite {
  return exitSites(exit);
}

/**
 * Where a Part C view puts its scene: its beat's own site, copied by the beat's source line as endingSite copies the
 * ending's (review S12). `rescue` is Ivo's cell and the cache's, as the beat takes them from rescueSite (the other views
 * pass none). `walls` are the ones the view's stand is placed on too: a cache's mouth and the trap's dead end are the same all night.
 */
export function partCSite(view: PartCView, world: World, walls: ReturnType<typeof wallsAt>, rescue: { ivo: number; cache: number }): SceneSite {
  const { sealed } = world.base;
  switch (view) {
    case 'story-stone':
    case 'story-slab': // rescue.ts:85-86 (anchors): Ivo's spot (siteSpot, :80) and the cache's (cacheSpot, :73)
      return { site: { ...cellCenter(rescue.ivo), yaw: 0 }, cache: cacheSpot(walls, rescue.cache) };
    case 'story-trap-burnt': // fire.ts's trapSpot, as husk-burns places it
      return { trap: burnEnd(walls).trap };
    case 'story-socket':
    case 'story-socket-filled': // fire.ts's socketSite `spot`: the core door's outside cell's anchor, facing the wall
      return { socket: socketSite(world).spot };
    case 'story-timber': // final.ts:72-74 (gateSpot): the gate nearest the sealed door, FINAL.gateIn m inside, no crowd
      return { gate: insideGate(nearestGate(sealed.outside), CONFIG.FINAL.gateIn) };
    case 'ending-out':
    case 'ending-back':
    case 'ending-sky': // final.ts:47, :141
      return endingSite(world.exit);
    default: {
      const unreachable: never = view;
      throw new Error(`no site is written for ${String(unreachable)}`);
    }
  }
}

/** The days rescueCells tries, from the first, for a day the story could place a rescue on. */
const RESCUE_DAYS = 14;
/** How far from Ivo's centre, along an open side of his cell, the player stands in the rescue's close-ups: inside his cell, within CONFIG.RESCUE.reach. */
const FOUND_BACK = 1.5;
/**
 * Ivo's and the cache's cells for the rescue's close-ups, placed as the game places a rescue (story/sites' rescueSite, as
 * beats/rescue's tryStart calls it): from the cell outside the north gate in the zone it lies in, on `seed`, the first day
 * (from 1) that has a site. Deterministic; the tests pin the bench seed's choice, so a story change that moves it fails
 * loudly. Null if no day has one.
 */
export function rescueCells(world: World, walls: ReturnType<typeof wallsAt>, seed: number): { day: number; zone: number; ivo: number; cache: number } | null {
  const from = cellIdx(MID, CONFIG.YARD_MIN - 1), zone = sectorOfCell(from);
  for (let day = 1; day <= RESCUE_DAYS; day++) {
    const site = rescueSite(world, walls, from, zone, seed, day);
    if (site) return { day, zone, ivo: site.ivo, cache: site.cache };
  }
  return null;
}

/** Where the player stands to see Ivo from: in his cell, FOUND_BACK m along its first open side, facing him. */
export function foundStand(walls: ReturnType<typeof wallsAt>, ivo: number): { x: number; z: number; yaw: number } {
  const side = DIRS.find((d) => canPass(walls, ivo, d));
  if (!side) throw new Error('the rescue\'s cell has no open side');
  const [ux, uz] = SIDE_UNIT[side], at = cellCenter(ivo);
  return { x: at.x + ux * FOUND_BACK, z: at.z + uz * FOUND_BACK, yaw: Math.atan2(-ux, uz) };
}

/** The scene each close-up films (the six before the ending's), and the time of day its beat plays it in. */
const CLOSE_UPS = ['story-stone', 'story-slab', 'story-trap-burnt', 'story-socket', 'story-socket-filled', 'story-timber'] as const satisfies readonly PartCView[];
export const CLOSE_UP_SCENE: Record<(typeof CLOSE_UPS)[number], SceneId> = {
  'story-stone': 'rescueFound', 'story-slab': 'cacheSettle', 'story-trap-burnt': 'huskBurns',
  'story-socket': 'coreDoor', 'story-socket-filled': 'coreDoor', 'story-timber': 'finalStart',
};

/**
 * Where the player stands for story-slab: where cacheSettle's beat hands them back, the scene's own `endAt` (PLAYER_OUT out
 * along the cache's mouth, turned to the slab), resolved on the cache's spot. Its camera refs the cache alone, so the
 * maze's near detail must be about the cache and not about Ivo's cell, 3 to 8 steps off.
 */
export function slabStand(walls: ReturnType<typeof wallsAt>, cache: number): { x: number; z: number; yaw: number } {
  const end = sceneFor('cacheSettle').endAt;
  if (!end) throw new Error('cacheSettle hands the player back nowhere');
  const spot = cacheSpot(walls, cache);
  const none = (): never => {
    throw new Error('cacheSettle\'s hand-back is measured from the cache alone');
  };
  const { x, z, yaw } = resolveAt(end, { player: spot, npc: none, place: none, site: { cache: spot } });
  return { x, z, yaw };
}

/** The clock a close-up is shot at: night, but for the timber, at finalStart's dusk. */
export const closeUpClock = (view: (typeof CLOSE_UPS)[number]): TimePoint => (view === 'story-timber' ? DUSK_POINT : NIGHT_POINT);

/** Where the player stands for a close-up (the maze's near detail follows them): by its site, or for the rescue's two where their scene's camera is. */
export function closeUpStand(
  view: (typeof CLOSE_UPS)[number], walls: ReturnType<typeof wallsAt>, rescue: { ivo: number; cache: number }, site: SceneSite,
): { x: number; z: number; yaw: number } {
  if (view === 'story-stone') return foundStand(walls, rescue.ivo);
  if (view === 'story-slab') return slabStand(walls, rescue.cache);
  const at = site.trap ?? site.socket ?? site.gate;
  if (!at) throw new Error(`no place to stand for ${view}`);
  return { x: at.x, z: at.z, yaw: at.yaw };
}

/** The coreDoor beat only plays after the right root is gone. A direct cutscene preview
 * bypasses that prerequisite. Restore just our flag even if the player fails to start or end. */
export async function socketPreview(people: PeopleState, film: () => Promise<() => Promise<void>>): Promise<() => Promise<void>> {
  const flags = people.story.flags, key = burntFlag(RIGHT_ROOT);
  if (Object.hasOwn(flags, key)) return film();
  setFlag(people, key, DAY);
  try {
    const release = await film();
    return async () => {
      try { await release(); }
      finally { delete flags[key]; }
    };
  } catch (error) {
    delete flags[key];
    throw error;
  }
}

/**
 * A Part C close-up: the clock jumped to its beat's time of day (night; dusk for the timber, finalStart's "Dusk."), the
 * player stood by its site (the maze's near detail follows them), and the scene held at its moment (PART_C_AT) at the
 * beat's own site (partCSite). The framing is the scene's own camera: the view changes none.
 */
async function closeUp(game: Game, view: (typeof CLOSE_UPS)[number]): Promise<() => Promise<void>> {
  await jump(game, closeUpClock(view));
  const walls = wallsAt(game.world, NIGHT_POINT, game.run);
  const rescue = view === 'story-stone' || view === 'story-slab' ? rescueCells(game.world, walls, game.seed) : { ivo: 0, cache: 0 };
  if (!rescue) throw new Error(`no day up to ${RESCUE_DAYS} places a rescue from the north gate's zone`);
  const site = partCSite(view, game.world, walls, rescue);
  const at = closeUpStand(view, walls, rescue, site);
  stand(game, at.x, at.z, at.yaw, 0);
  const film = () => filmScene(game, { id: CLOSE_UP_SCENE[view], site }, PART_C_AT[view]);
  return site.socket ? socketPreview(game.people, film) : film();
}

/** The ending held at `at` s from its open door, the door down as the run's panel win leaves it (the ending view, and ending-out, -back and -sky). */
async function endingAt(game: Game, at: number): Promise<() => Promise<void>> {
  await jump(game, AFTERNOON_POINT);
  const exit = game.view.scene.getObjectByName('exit') as ExitProp | undefined;
  if (typeof exit?.setOpen !== 'function') throw new Error('the exit door is not in the scene');
  exit.setOpen(1); // the door is down as the ending begins (Game's panelWon)
  return filmScene(game, { id: 'ending', site: endingSite(game.world.exit) }, at);
}

/**
 * A story scene, held still at `at` s (and its lights at `lights`, if given) for its picture, through the run's own
 * cutscene player. While it plays, its frames are asked for at `at` and no further (the frame is a pure function of the
 * scene's time, so it jumps straight there); once the picture is taken it runs to its end in one frame. The story never
 * hears that it ended, so it plays nothing after it (the opening beat would follow Found with Rook's talk). The player's hooks are put back once it is over.
 */
export async function filmScene(game: Game, call: SceneCall, at: number, lights: number | null = null): Promise<() => Promise<void>> {
  const cut = game.cutscene;
  const { advance, onDone } = cut;
  let release = false;
  cut.advance = (realDt) => {
    const mine = cut.playingId === call.id, t = cut.sceneTime() ?? 0;
    const f = advance.call(cut, !mine ? realDt : release ? Number.MAX_SAFE_INTEGER : Math.max(0, at - t));
    if (f && mine && lights !== null) f.lights = lights;
    return f;
  };
  cut.onDone = (id, skipped, ended) => {
    if (id !== call.id) onDone?.(id, skipped, ended);
  };
  const restore = (): void => {
    cut.advance = advance;
    cut.onDone = onDone;
  };
  try {
    cut.play(call);
    await until(() => cut.playingId === call.id && (cut.sceneTime() ?? 0) >= at, SCENE_WAIT_MS, `the scene "${call.id}" did not reach ${at} s`);
  } catch (e) {
    restore();
    throw e;
  }
  return async () => {
    release = true;
    try {
      await until(() => cut.playingId !== call.id, SCENE_WAIT_MS, `the scene "${call.id}" did not end`);
    } finally {
      restore();
    }
  };
}

/** How many cells in a row, from `cell`'s own, are open the way `d` runs (the cell itself counts, so a shut side is 1). */
function openRun(walls: Uint8Array, cell: number, d: Dir): number {
  let n = 1;
  for (let c = cell; canPass(walls, c, d); c = neighbor(c, d)) n++;
  return n;
}

/** The eye's pitch to see a point `up` m high from `back` m away, level with it. */
const pitchTo = (up: number, back: number): number => Math.atan2(up - CONFIG.PLAYER.eye, back);

/**
 * The trap's own place for a core (Phase 4's story, fire beat): the first dead end the story would set a trap in
 * (trapCellOk, at `tp`'s walls) with CORE_RUN cells of straight way out of it. The way out, and the dead end's centre.
 */
function coreSite(game: Game, tp: TimePoint): { d: Dir; x: number; z: number } {
  const walls = wallsAt(game.world, tp, game.run);
  for (let cell = 0; cell < CELL_COUNT; cell++) {
    if (!trapCellOk(game.world, walls, cell)) continue;
    const d = DIRS.find((x) => canPass(walls, cell, x))!;
    if (openRun(walls, cell, d) >= CORE_RUN) return { d, ...cellCenter(cell) };
  }
  throw new Error(`the maze has no dead end with ${CORE_RUN} cells of straight way out`);
}

/**
 * Phase 4's burning, held a second after the core drops: the trap's scene (huskBurns), filmed in a dead end, with the
 * core's site moved CORE_OUT m up the way out so the story's own camera, behind the trap, looks at it from about 4 m.
 */
async function coreView(game: Game, tp: TimePoint): Promise<() => Promise<void>> {
  const { d, x, z } = coreSite(game, tp), [ux, uz] = SIDE_UNIT[d], yaw = Math.atan2(ux, -uz);
  stand(game, x, z, yaw, 0);
  const trap = { x, z, yaw };
  return filmScene(game, { id: 'huskBurns', site: { trap, site: { x: x + ux * CORE_OUT, z: z + uz * CORE_OUT, yaw } } }, CORE_AT);
}

/**
 * Out from a vault's door, GLYPH_BACK m (or what the corridor allows) of the way the door faces: the vault with the
 * longest straight way out, looking at the glyph over its doorway, which stands at CONFIG.PLAQUES.markY. The glyph is
 * calm: it pulses only in the warning before a vault night's door (vaultWarningAt), which `tp` is outside of.
 */
function glyphView(game: Game, tp: TimePoint, distance = GLYPH_BACK): void {
  const walls = wallsAt(game.world, tp, game.run);
  const way = game.world.vaults.map((v) => {
    const d = DIRS.find((side) => edgeOfSide(v.cell, side) === v.door)!;
    return { v, d, cells: openRun(walls, neighbor(v.cell, d), d) };
  });
  const { v, d, cells } = way.reduce((a, b) => (b.cells > a.cells ? b : a));
  if (vaultWarningAt(v, tp)) throw new Error('the vault glyph is in its warning, pulsing');
  const door = edgeCenter(v.door), [ux, uz] = SIDE_UNIT[d];
  const back = Math.min(distance, CONFIG.CELL * cells - CONFIG.WALL_T - EYE_CLEARANCE);
  const x = door.x + ux * back, z = door.z + uz * back;
  stand(game, x, z, yawToward(x, z, door.x, door.z), pitchTo(CONFIG.PLAQUES.markY, back));
}

/**
 * Inside the maze, in line with the exit door and as far from it as the walls allow (up to EXIT_BACK m): the sealed
 * block's cells are walled, so on some seeds it is not far. The door is down, the daylight plane in its opening and the
 * light spilling in: what Phase 4 shows of it before the ending, which brings the world beyond. Returns the door shut again.
 */
function exitView(game: Game, tp: TimePoint): () => Promise<void> {
  const exit = game.view.scene.getObjectByName('exit') as ExitProp | undefined;
  if (typeof exit?.setOpen !== 'function') throw new Error('the exit door is not in the scene');
  const { cell, side } = game.world.exit, inward = AWAY[side], [ux, uz] = SIDE_UNIT[inward];
  const walls = wallsAt(game.world, tp, game.run);
  const c = cellCenter(cell), half = CONFIG.CELL / 2;
  // from the cell's centre, back to the last open cell's far wall, less the eye's room; the door is `half` out the other way
  const reach = CONFIG.CELL * (openRun(walls, cell, inward) - 1) + WALL_FACE - EYE_CLEARANCE;
  const back = Math.min(EXIT_BACK - half, reach);
  const x = c.x + ux * back, z = c.z + uz * back, door = { x: c.x - ux * half, z: c.z - uz * half };
  stand(game, x, z, yawToward(x, z, door.x, door.z), pitchTo(EXIT_DOOR.h / 2, back + half));
  exit.setOpen(1);
  return async () => exit.setOpen(0);
}

// --- The people views (stage 4) --------------------------------------------------------------------------------------

/** Rook, Tamsin and Mara: the three the day, dusk and night views line up, and how far ahead of PEOPLE_AT, and how far apart. */
const TRIO: readonly NpcId[] = ['rook', 'tamsin', 'mara'];
const TRIO_AHEAD = 2.4;
const TRIO_GAP = 0.9;
/** The talk's eye from Rook, the sitter's and the scream's from Mara, in metres. */
const TALK_FROM = 1.8;
const SITTER_FROM = 2.5;
const SCREAM_FROM = 3;
/** The low view's pair, and how far ahead of PEOPLE_AT and apart; its pitch (up, from a crouch). */
const LOW_AHEAD = 1.5;
const LOW_GAP = 0.8;
const LOW_PITCH = 0.35;
/** The turns from someone's front (rad, nearest first, either side) a view may stand at when their front is not open ground. */
const FRONT_TURNS: readonly number[] = [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.6, -1.6];

/** Who is on stage now, as they are drawn and met (PeopleSystem.poses), with a figure to see; a throw says why not. */
function onStage(game: Game, id: NpcId): { x: number; z: number; yaw: number } {
  const pose = game.peopleSystem.poses.find((p) => p.id === id);
  if (!pose?.onStage) throw new Error(`${id} is not on stage`);
  if (!game.peopleSystem.view.figure(id)) throw new Error(`${id} has no figure`);
  return { x: pose.x, z: pose.z, yaw: pose.yaw };
}

/**
 * Where the eye stands `dist` m from `who`, looking at them: straight out from their front, or the nearest turn from it
 * (FRONT_TURNS) where that is open ground (a sitter's front is the fire, a worker's the wall they work at).
 */
function eyeFacing(who: { x: number; z: number; yaw: number }, dist: number): { x: number; z: number; yaw: number } {
  for (const turn of FRONT_TURNS) {
    const a = who.yaw + turn, x = who.x + Math.sin(a) * dist, z = who.z - Math.cos(a) * dist;
    if (openGround(x, z)) return { x, z, yaw: yawToward(x, z, who.x, who.z) };
  }
  throw new Error(`no open ground ${dist} m in front of (${who.x.toFixed(1)}, ${who.z.toFixed(1)})`);
}

/**
 * Puts a people view in at `tp`, the sim having placed everyone as the clock says (the sim steps in the frame's draw),
 * then `set` it up (it may hand back a cleanup of its own, run first). The cleanup returned, which a throw in `set` runs
 * first too, ends a talk, clears the scene stage and stands the player up from a crouch.
 */
async function peopleAt(game: Game, tp: TimePoint, set: () => void | Promise<void | (() => Promise<void>)>): Promise<() => Promise<void>> {
  await jump(game, tp);
  await frames(2);
  let own: void | (() => Promise<void>);
  const undo = async (): Promise<void> => {
    try {
      await own?.();
    } finally {
      game.peopleSystem.endTalk();
      game.peopleSystem.stage('scene', null);
      game.player.crouched = false;
    }
  };
  try {
    own = await set();
  } catch (e) {
    await undo();
    throw e;
  }
  return undo;
}

/** From PEOPLE_AT, the trio lined up TRIO_AHEAD m ahead (the day, dusk and night views). */
const trio = (tp: TimePoint): View => (game) => peopleAt(game, tp, () => {
  game.peopleSystem.stage('scene', lineUp(PEOPLE_AT, PEOPLE_AT.yaw, TRIO, TRIO_AHEAD, TRIO_GAP));
  stand(game, PEOPLE_AT.x, PEOPLE_AT.z, PEOPLE_AT.yaw, 0);
});

/** Same lens as the trio, near enough to see the rims of the eyelids and the lip seam. */
const portrait = (id: NpcId, turn: number, distance = 0.96, pitch = -0.18, tp = AFTERNOON_POINT): View => (game) => peopleAt(game, tp, () => {
  const [pose] = lineUp(PEOPLE_AT, PEOPLE_AT.yaw, [id], distance, 0);
  game.peopleSystem.stage('scene', [{ ...pose, yaw: pose.yaw + turn }]);
  stand(game, PEOPLE_AT.x, PEOPLE_AT.z, PEOPLE_AT.yaw, pitch);
});

/** Whether the page asked for the dusk run (?dusk=1, Task 5) instead of the views. */
export function duskRequested(search: string): boolean {
  return new URLSearchParams(search).get('dusk') === '1';
}

/**
 * The dusk run (?dusk=1): once the start has settled (SETTLE_MS at the run's morning), at the fire from dusk's first
 * second, the clock left running through the whole of it (CONFIG.DUSK s), every frame timed. Logs
 * `DUSK {frames, worstMs, over25, over50, from, to}`; the dev server's ENV line for each bake of the light falls within.
 */
async function duskRun(game: Game): Promise<void> {
  for (const from = performance.now(); performance.now() - from < SETTLE_MS;) await nextFrame();
  await base({ day: DAY, phase: 'dusk', t: 0 })(game);
  const from = game.clock.timePoint(), t0 = performance.now(), ms: number[] = [];
  for (let prev = t0; prev - t0 < CONFIG.DUSK * 1000;) {
    const now = await nextFrame();
    ms.push(now - prev);
    prev = now;
  }
  const worstMs = Math.round(Math.max(...ms) * 10) / 10, over = (limit: number): number => ms.filter((m) => m > limit).length;
  console.log(`DUSK ${JSON.stringify({ frames: ms.length, worstMs, over25: over(25), over50: over(50), from, to: game.clock.timePoint() })}`);
}

// --- The guide's views (GUIDE_VIEWS): the Today card and its footprint trail -----------------------------------------

/**
 * Each guide view's clock: guide-day at noon on day 1; guide-dusk a third into day 2's dusk, the gates still open and the
 * way home called (game/guide's home rule: out in the maze from the day's last minute through dusk); guide-night at the
 * views' night (NIGHT_POINT).
 */
export const GUIDE_AT: Readonly<Record<GuideView, TimePoint>> = {
  'guide-day': { day: DAY, phase: 'day', t: CONFIG.DAY / 2 },
  'guide-dusk': { day: DAY + 1, phase: 'dusk', t: CONFIG.DUSK / 3 },
  'guide-night': NIGHT_POINT,
};
/** How far out from a gate's line guide-dusk stands (gateView), in metres: three cells into the maze. */
export const GUIDE_GATE_OUT = 3 * CONFIG.CELL;
/** How far down the trail a guide view looks, in metres along its path, at the ground there: the prints run up the frame to it. */
export const GUIDE_LOOK = 10;
/** How long a guide view waits for the card and the trail to catch up (the guide's 0.25 s tick, the trail's 0.5 s path), in ms. */
const GUIDE_WAIT_MS = 10_000;
/** Frames drawn once they have, so the prints just written are on the canvas; and after a jump, so its step is over. */
const GUIDE_FRAMES = 2;
/** How near the trail's ends must lie to the player and to the guide's target, in metres. */
const GUIDE_NEAR = 0.25;
/** Two of GameUi's map ticks (0.25 s of frame time each, a frame counted to 0.1 s at most): its walls, the trail's way through the maze, are the clock's. */
const MAP_WAIT = { ms: 600, frames: 8 } as const;

/** The point `metres` along `path` from its first point, or its last for a path shorter than that. Pure. */
export function alongPath(path: readonly GuidePoint[], metres: number): GuidePoint {
  if (path.length === 0) throw new RangeError('an empty path has no points along it');
  let left = metres;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], d = Math.hypot(b.x - a.x, b.z - a.z);
    if (d > 0 && d >= left) return { x: a.x + ((b.x - a.x) * left) / d, z: a.z + ((b.z - a.z) * left) / d };
    left -= d;
  }
  const end = path[path.length - 1];
  return { x: end.x, z: end.z };
}

/**
 * guide-day's and guide-night's eye, with the woodpile it is led to: where the woodcutting's chop is done (stationSpot's
 * fellTree, by the next tree to fell once `felled` are down, in the NW forest), looking GUIDE_LOOK m down the trail's way
 * to the woodpile (guidePath from there, as GameUi lays it: the walk graph's, both ends in the Yard), at the ground there.
 * Pure.
 */
export function woodEye(day: number, seed: number, felled: number): { eye: Eye; target: GuidePoint; path: GuidePoint[] } {
  const at = stationSpot('fellTree', day, seed, felled), target = stationSpot('woodpile', day, seed, felled);
  const path = guidePath(at, target, null);
  if (!path) throw new Error('the trail has no way through the Yard from the tree to the woodpile');
  const look = alongPath(path, GUIDE_LOOK), d = Math.hypot(look.x - at.x, look.z - at.z);
  return { eye: { x: at.x, z: at.z, yaw: yawToward(at.x, at.z, look.x, look.z), pitch: pitchTo(0, d) }, target, path };
}

/**
 * guide-day's task, worked through the duties' own runner (people/tasks DutyRunner) as far as the view shows it: the
 * woodcutting (wood.fell) begun at `now`, then fed the frames the player's own work gives it, each one it counts (past
 * TALK.openGrace, at the step's station): its chop held DUTIES.hold s at the tree a count (let go between, so no rest is waited), its carry's
 * first load taken up at the tree and put down at the woodpile, and the second taken up. So the carry is the step now,
 * 1 of its 2 loads in, the logs in hand. The stores are untouched: a task takes and gives only at its end. Pure; throws
 * when the task is refused or does not come to stand there (a task re-tuned).
 */
export function woodAtCarry(runner: DutyRunner, people: PeopleState, day: number, now = 0): TaskRun {
  const def = TASKS['wood.fell'], tree: StationId = 'fellTree', pile: StationId = 'woodpile';
  const refused = runner.start(def, people, now, 1, null);
  if (refused) throw new Error(`the woodcutting would not start: ${refused}`);
  const run = runner.run!;
  let t = now + CONFIG.TALK.openGrace;
  const feed = (f: Omit<Frame, 'now'>): void => {
    t += f.dt;
    runner.step({ ...f, now: t }, people, day, []);
  };
  for (let n = 0; run.stepIndex === 0 && n <= def.steps[0].count; n++) {
    feed({ dt: 0, held: false, pressed: false, at: tree }); // let go: the next hold starts at once, with no rest after the count
    feed({ dt: CONFIG.DUTIES.hold, held: true, pressed: false, at: tree });
  }
  for (const at of [tree, pile, tree]) feed({ dt: 1, held: false, pressed: true, at }); // up at the tree, down at the pile, up again
  if (runner.run !== run || run.stepIndex !== 1 || run.progress !== 1 || !run.carrying) {
    throw new Error(`the woodcutting stands at step ${run.stepIndex + 1}, ${run.progress} / ${run.target}${run.carrying ? ', carrying' : ''}, not at its carry's second load in hand`);
  }
  return run;
}

/** The paths GameUi has laid on the run's trail since watchTrail began (GuideTrail.setPath, each passed on as it came). */
interface TrailWatch {
  /** The latest, copied: null before the first, or for the trail put away. */
  last(): readonly GuidePoint[] | null;
  /** Puts setPath back. */
  stop(): void;
}

/** Watches `trail`'s paths (TrailWatch), from now until its stop. */
function watchTrail(trail: GuideTrail): TrailWatch {
  const setPath = trail.setPath;
  let last: GuidePoint[] | null = null;
  trail.setPath = (points) => {
    last = points ? points.map((p) => ({ x: p.x, z: p.z })) : null;
    setPath.call(trail, points);
  };
  return {
    last: () => last,
    stop: () => {
      trail.setPath = setPath;
    },
  };
}

/** What the Today card shows (ui/guideCard), read off the page: its title, its now step's count and its where line; null while hidden. */
function cardShown(game: Game): { title: string; count: string; where: string } | null {
  const card = game.ui.root.querySelector<HTMLElement>('.hud-objective');
  if (!card || card.hidden) return null;
  const text = (selector: string): string => {
    const el = card.querySelector<HTMLElement>(selector);
    return el && !el.hidden ? (el.textContent ?? '') : '';
  };
  return { title: text('.hud-objective-text'), count: text('.hud-guide-step.now .hud-guide-step-count'), where: text('.hud-guide-where') };
}

/** The guide as GameUi works it out now (game/guide guideFor, from the run's parts as its stepGuide reads them): what the card is to show. */
function guideNow(game: Game): Guide {
  const tp = game.clock.timePoint(), { player, ui } = game;
  return guideFor({
    tp, player, story: ui.storyView.hud, held: ui.clockHeld || game.run.gatesHeld === true, duties: game.duties.guideView(tp, player),
    runLine: ui.runLine, flags: game.people.story.flags, touch: ui.root.classList.contains('touch-mode'), pin: ui.storyView.board.pinned,
  });
}

/**
 * Waits until the Today card shows the guide the view set up (guideNow, which must come from `source` and have a place):
 * its title, its now step's count and a where line on its place; and the latest path GameUi has laid on the trail since
 * `watch` began runs from the player to that place. Then GUIDE_FRAMES frames more. Throws after GUIDE_WAIT_MS, with what
 * the card and the trail showed.
 */
async function guideShown(game: Game, watch: TrailWatch, source: GuideSource): Promise<Guide> {
  const g = guideNow(game), t = g.target;
  if (g.source !== source || t === null) throw new Error(`the guide speaks for its ${g.source} (${g.title || g.steps[0]?.text}), not its ${source} with a place`);
  const count = g.steps.find((s) => s.state === 'now')?.count ?? '';
  const near = (p: GuidePoint | undefined, q: GuidePoint): boolean => p !== undefined && Math.hypot(p.x - q.x, p.z - q.z) <= GUIDE_NEAR;
  const ready = (): boolean => {
    const card = cardShown(game), path = watch.last();
    return card !== null && card.title === g.title && card.count === count && card.where.includes(t.label)
      && path !== null && near(path[0], game.player) && near(path[path.length - 1], t);
  };
  try {
    await until(ready, GUIDE_WAIT_MS, 'the guide did not catch up');
  } catch {
    const path = watch.last(), end = path?.[path.length - 1];
    const trail = path && end ? `${path.length} points to (${end.x.toFixed(1)}, ${end.z.toFixed(1)})` : 'none';
    throw new Error(`the Today card and its trail did not come to ${g.title} at the ${t.label} in ${GUIDE_WAIT_MS} ms: the card shows ${JSON.stringify(cardShown(game))}, the trail ${trail}`);
  }
  await frames(GUIDE_FRAMES);
  return g;
}

/**
 * guide-day and guide-night: at `tp`, the player by the woodcutting's tree, looking down the trail (woodEye), and, once
 * the jump's step is over (a jump drops a task: StepFrame.jumped), the woodcutting begun and worked to its carry with the
 * logs in hand (woodAtCarry), so the Today card shows its steps and the trail runs on the walk graph to the woodpile. The
 * game drops a task at nightfall; begun after it, this one stands by night too, so the night's card and trail are the
 * day's, in the dark. Undone, the task is dropped, consuming nothing.
 */
const guideWood = (tp: TimePoint): View => async (game) => {
  const watch = watchTrail(game.trail);
  const after = async (): Promise<void> => {
    watch.stop();
    game.duties.runner.abandon();
  };
  try {
    await jump(game, tp);
    const { eye } = woodEye(tp.day, game.seed, game.people.felled);
    stand(game, eye.x, eye.z, eye.yaw, eye.pitch);
    await frames(GUIDE_FRAMES); // the jump's step over, and the card seen with no task, so the task's is a new guide and a new path
    woodAtCarry(game.duties.runner, game.people, tp.day);
    await guideShown(game, watch, 'task');
  } catch (e) {
    await after();
    throw e;
  }
  return after;
};

/**
 * guide-dusk: at `tp` (a dusk), GUIDE_GATE_OUT m out from a gate (gateView), looking back at it and down at the trail,
 * stood there once GameUi's map tick has the dusk's walls (MAP_WAIT), on which the trail's way through the maze is found.
 * The card's way home (game/guide's home rule: the gate nearest the player) must be that gate.
 */
const guideHome = (tp: TimePoint): View => async (game) => {
  const watch = watchTrail(game.trail);
  try {
    await jump(game, tp);
    const v = gateView(game.world.base.gateEdges, wallsAt(game.world, tp, game.run), GUIDE_GATE_OUT);
    if (!v) throw new Error(`no gate's way out runs straight on for ${GUIDE_GATE_OUT} m`);
    for (let n = 0, from = performance.now(); n < MAP_WAIT.frames || performance.now() - from < MAP_WAIT.ms; n++) await nextFrame();
    stand(game, v.x, v.z, v.yaw, pitchTo(0, GUIDE_LOOK));
    const g = await guideShown(game, watch, 'home');
    if (g.target?.label !== GATE_NAMES[v.gate]) throw new Error(`the way home is the ${g.target?.label}, not the ${GATE_NAMES[v.gate]} the view looks at`);
  } catch (e) {
    watch.stop();
    throw e;
  }
  return async () => watch.stop();
};

// --- The redesign's sights (SIGHT_VIEWS, BEYOND_VIEWS) -----------------------------------------------------------------

/** The afternoon after day 1: a mission that opens the morning after its need is open by it, and a truck fixed on day 1 runs. */
const NEXT_AFTERNOON: TimePoint = { day: DAY + 1, phase: 'day', t: AFTERNOON_POINT.t };
/** The final run's held night (FINAL.holdAt): the stand's hour, the view's clock standing at it. */
const STAND_POINT: TimePoint = { day: DAY, phase: 'night', t: CONFIG.FINAL.holdAt };
/** Seconds past the glow's fade in at which the glow's views hold the clock: its full level. */
const GLOW_HELD = 3;
/** The Husks the glow's views hold near, each `[m ahead, m to the right]` of the eye: down the corridor in plain sight, then a cell to either side of it. */
const GLOW_NEAR_HUSKS: readonly (readonly [number, number])[] = [[8, 0], [6, CONFIG.CELL], [13, -CONFIG.CELL]];
/** husk-rag: whose Husk stands, how far ahead of the eye and how far to its right, in metres; and the eye's pitch on them. */
const RAG_HUSKS = [['mara', 2.4, -0.5], ['you', 4.4, 0.9]] as const;
const RAG_PITCH = -0.06;
/** Metres out past the door exit-stand-near stands: the front arc 6.6 m off, its ends still in the frame. */
export const STAND_NEAR = 3;
/** Everyone out: the roll ending 8's movie is filmed with (movieSite's crowd). */
const ALL_OUT: Ending = { out: MEMORY_PEOPLE, stayed: [], lost: [] };

/** An eye a sight stands at. */
export interface SightEye {
  x: number;
  z: number;
  yaw: number;
  pitch: number;
}

/** `m` m ahead of `from` along `yaw` and `side` m to its right: forward is (sin yaw, -cos yaw), right is (cos yaw, sin yaw). */
const offset = (from: { x: number; z: number }, yaw: number, m: number, side = 0): { x: number; z: number } => ({
  x: from.x + Math.sin(yaw) * m + Math.cos(yaw) * side, z: from.z - Math.cos(yaw) * m + Math.sin(yaw) * side,
});
/** The eye at (x, z), `eye` m up, turned to (tx, tz) and pitched to a point `up` m high there. */
const eyeOn = (x: number, z: number, tx: number, tz: number, up: number, eye: number = CONFIG.PLAYER.eye): SightEye => ({
  x, z, yaw: yawToward(x, z, tx, tz), pitch: Math.atan2(up - eye, Math.hypot(tx - x, tz - z)),
});

/**
 * How far out from a root wall's face its views stand: within its own cell, or further when the cell is open behind the
 * eye; and their pitch: up its 5 m while it is grown, level once it is burnt, when all that is left is its stumps on
 * the floor and the soot over them (the first pictures, pitched up, cut the stumps off at the frame's foot).
 */
export const ROOT_BACK = 2.9;
export const ROOT_BACK_OPEN = 4.6;
export const ROOT_PITCH = { grown: 0.16, burnt: 0 } as const;
/** Where roots-grown and roots-burnt stand: square on to the root wall over the sealed door (rootWalls' first), out from its face along the way it faces. */
export function rootEye(world: World, walls: ReturnType<typeof wallsAt>, burnt = false): SightEye {
  const w = rootWalls(world)[0];
  const at = offset(w.wall, w.wall.yaw, canPass(walls, w.cell, AWAY[w.side]) ? ROOT_BACK_OPEN : ROOT_BACK);
  return { ...at, yaw: w.spot.yaw, pitch: burnt ? ROOT_PITCH.burnt : ROOT_PITCH.grown };
}

/** box-wide's eye from where you stand to use the box: metres back and to the right; Mara stands where boxSet has her (scenes/box's PLACE.mara). */
const BOX_WIDE = { back: 3.2, right: 1.5 } as const;
const BOX_MARA = { fwd: 1.25, right: -0.8 } as const;
/**
 * The box's eye. Close, it is gunTaken's own first shot (scenes/gun's ON_BOX: 0.6 m behind where you stand to use the
 * box and 0.5 m to the right, at the standing eye, on a point 0.9 m up over the box), so box-shut and box-open are one
 * frame before and after; `wide`, from BOX_WIDE, on the box itself.
 */
export function boxEye(wide = false): SightEye {
  const { spot } = boxSite();
  const eye = wide ? offset(spot, spot.yaw, -BOX_WIDE.back, BOX_WIDE.right) : offset(spot, spot.yaw, -0.6, 0.5);
  const box = offset(spot, spot.yaw, BOX_STAND);
  return eyeOn(eye.x, eye.z, box.x, box.z, wide ? 0.6 : 0.9);
}

/** Where the truck's views stand: off her front left corner, her whole length in the frame, the workshop behind her. */
export function truckEye(): SightEye {
  const eye = truckPoint(TRUCK_HOME, 7, -5.5), mid = truckPoint(TRUCK_HOME, 0.5);
  return eyeOn(eye.x, eye.z, mid.x, mid.z, 1.2);
}

/**
 * When the landing's views are taken: the same hour of the afternoon on a day no wreck comes and on the first wreck
 * day, hours past the time its stores are set down (people/wrecks' WRECK_AT).
 */
export const LANDING_POINTS: { readonly rest: TimePoint; readonly wreck: TimePoint } = {
  rest: NEXT_AFTERNOON, wreck: { ...NEXT_AFTERNOON, day: CONFIG.CAGE.every },
};
/**
 * Where the landing's views stand: in the open yard north of the stores' landing, looking south over it, the landing
 * left of the middle and the corner a wreck's crates are set down in right of it (render/base's crateGeometry).
 */
export function landingEye(): SightEye {
  const hatch = BASE_PROPS.find((p) => p.kind === 'cage')!;
  return eyeOn(hatch.x + 2.5, hatch.z - 9.5, hatch.x + 2.6, hatch.z - 2.5, 0.4);
}

/** Kit's route's views: the mark held when each is taken (the first is touched from the ground), the mark past it the lit one. */
export const ROUTE_HELD = { 'route-foot': 0, 'route-up': 4 } as const;
/** The frames a reach, the route's start or a mark climbed down is waited for: four seconds of them at 60 a second. */
export const REACH_FRAMES = 240;
/**
 * Frames climbTo asks for the route's start (beta 15c): Kit's line at its foot holds it while she talks ('kit.air' is
 * long), and a fall's winded spell (story/beats/climb WINDED s of play) for longer: ladder-spikes' long hold for its
 * picture runs the grip out, and the fall comes after it. Three spells' worth at 60 a second, for the frames the
 * picture's capture holds play still.
 */
export const START_FRAMES = Math.ceil(WINDED * 3 * 60);
/** What of a game the route's views drive: the story's uses and its rules, and the player's place and look. */
export interface RouteGame {
  player: { x: number; z: number; yaw: number; pitch: number };
  storySystem: { use(t: Interaction): boolean; rules(): { perch?: { y: number } | null; top?: unknown } };
}
const routeUse = (use: 'climbWall' | 'wallReach' | 'wallDown'): Interaction => ({ kind: 'story', use, prompt: '', verb: '' });
/** The mark whose perch the story's rules hold the player on (FOOT: the ground's, held for the last step down), or null off the wall or in a move. */
function markHeld(game: RouteGame, route: Route): number | null {
  const y = game.storySystem.rules().perch?.y;
  if (y === undefined) return null;
  for (let at = FOOT; at <= topOf(route); at++) if (Math.abs(perchOf(at, route).y - y) < 1e-9) return at;
  return null;
}
/** Steps until `done`, or a throw after REACH_FRAMES of them. */
async function routeWait(done: () => boolean, next: () => Promise<unknown>, what: string): Promise<void> {
  for (let i = 0; i < REACH_FRAMES && !done(); i++) await next();
  if (!done()) throw new Error(what);
}
/**
 * Up Kit's route as the climb's beat takes you (story/beats/climb), to mark `held`: stood at its foot, the route's own
 * start heard on the next step, then the reach for each next mark with the look on it, each move waited out. It leaves
 * the look right on the mark past `held`: the lit one, and play's own reach. The run must have Kit remembering, by
 * day. Throws when the start or a reach is not made within REACH_FRAMES steps.
 */
export async function climbTo(game: RouteGame, held: number, next: () => Promise<unknown> = nextFrame, route: Route = kitRoute()): Promise<void> {
  const foot = route.foot;
  Object.assign(game.player, { x: foot.x, z: foot.z, yaw: foot.yaw, pitch: 0 });
  await next(); // a step with the player at the foot
  // Its start asked each frame until heard: a talk or a winded spell holds it a while (START_FRAMES).
  for (let i = 0; i < START_FRAMES && markHeld(game, route) !== 0; i++) {
    game.storySystem.use(routeUse('climbWall'));
    await next();
  }
  if (markHeld(game, route) !== 0) throw new Error("Kit's route was not started");
  for (let at = 0; at < held; at++) {
    Object.assign(game.player, lookAt(at, at + 1, route));
    game.storySystem.use(routeUse('wallReach'));
    await routeWait(() => markHeld(game, route) === at + 1, next, `mark ${at + 1} of Kit's route was not reached`);
  }
  Object.assign(game.player, lookAt(held, held + 1, route));
  await next(); // a step with the look on the next mark: its reach is offered
}
/** Back down it by the route's own way down, a mark at a time, until the story's rules hold the player nowhere. Nothing to do on the ground. */
export async function climbOff(game: RouteGame, next: () => Promise<unknown> = nextFrame, route: Route = kitRoute()): Promise<void> {
  const onWall = (): boolean => game.storySystem.rules().perch != null;
  while (onWall()) {
    await routeWait(() => !onWall() || markHeld(game, route) !== null, next, "a move on Kit's route did not end");
    const at = markHeld(game, route);
    if (at === null || !onWall()) break;
    if (at === FOOT) {
      await routeWait(() => !onWall(), next, "Kit's route did not let go at its foot");
      break;
    }
    Object.assign(game.player, lookAt(at, at - 1, route));
    game.storySystem.use(routeUse('wallDown'));
    await routeWait(() => !onWall() || markHeld(game, route) === at - 1, next, `mark ${at} of Kit's route was not climbed down`);
  }
}

/**
 * Over the rim onto the wall's top (beta stage 05): up Kit's route to the last mark under it, then the reach over, waited
 * out until the story's rules have you on the top. The ladder must leave the rim open (no spikes, no air wall).
 */
export async function climbOver(game: RouteGame, next: () => Promise<unknown> = nextFrame, route: Route = kitRoute()): Promise<void> {
  const rim = topOf(route);
  await climbTo(game, rim - 1, next, route);
  game.storySystem.use(routeUse('wallReach'));
  await routeWait(() => game.storySystem.rules().top != null, next, "the rim of Kit's route did not put you on the top");
}

/** The ladder's first `step` fixes staged for a view: P1 lines in a note of this pass (story/ladder counts them). Its undo takes them out. */
export function stageLadder(notes: PatchNote[], step: number): () => void {
  const note: PatchNote = { day: 0, build: 1, lines: Array.from({ length: step }, (_, i) => ({ id: `shot.ladder.${i}`, text: '', mine: true, rule: 'P1' })) };
  notes.push(note);
  return () => {
    const i = notes.indexOf(note);
    if (i >= 0) notes.splice(i, 1);
  };
}

/** How far from a part its view stands, out through an open side of its cell, and how far to the side of it Lio stands. */
export const PART_BACK = 3;
export const PART_SIDE = 1;
/** Where a part's view stands and where Lio stands beside the part: null when its cell is shut on every side at `walls`. */
export function partEye(world: World, walls: ReturnType<typeof wallsAt>, part: PartId): { eye: SightEye; beside: { x: number; z: number } } | null {
  const cell = partCell(world, part), at = cellCenter(cell);
  const d = DIRS.find((x) => canPass(walls, cell, x));
  if (!d) return null;
  const [ux, uz] = SIDE_UNIT[d];
  return { eye: eyeOn(at.x + ux * PART_BACK, at.z + uz * PART_BACK, at.x, at.z, 0.3), beside: { x: at.x - uz * PART_SIDE, z: at.z + ux * PART_SIDE } };
}

/**
 * How far back from the sap root its view stands, on the open ground it faces away from (the way you come to it), and
 * how far to the side of the root Sol stands. The root stands in the open on the forest's edge (story/deepSites, BG-1),
 * so it is seen from here: in among the trunks, where it stood first, the wood's own boughs hung between it and any eye.
 */
export const SAP_BACK = 3;
const SAP_SIDE = 1.1;
/** Where sap-root stands (SAP_BACK m behind the root, out of the trees) and where Sol stands beside the root. */
export function sapEye(): { eye: SightEye; beside: { x: number; z: number } } {
  const root = sapSite(), eye = offset(root, root.yaw, -SAP_BACK);
  return { eye: eyeOn(eye.x, eye.z, root.x, root.z, 0.3), beside: offset(root, root.yaw, 0, SAP_SIDE) };
}

/** The bed burrow-sleeper looks at (story/cutBeds BED_CELLS, beta spec §8.5): Juno's, sitting up facing the lift, as if waiting to go up. */
export const SLEEPER_SHOWN = 'juno';
/** How far along its passage from the bed's cell the view crouches. */
export const SLEEPER_BACK = 4.8;
/**
 * `_cut/`'s views' eyes (beta spec §8.4), each with whether it crouches: where the lift leaves you (BOTTOM, by the
 * sign), Juno's bed from along its passage at a crouch, and the heart room's two machines and door from its far end
 * (dev/bench roomStand). Every one is out of every bed's reach as it stands, the lantern lit (story/cutBeds
 * bedStirRadius: crouched and still, none at all), so no view wakes a sleeper (a catch, which would roll back).
 */
export function belowEyes(): Record<'start' | 'sleeper' | 'heart', SightEye & { crouched: boolean }> {
  const s = bedsOf([]).find((b) => b.owner === SLEEPER_SHOWN)!.spot, heart = heartSpot(), room = roomStand();
  // A bed lies along its wall: its cell's centre is BED_OFF m ahead of it, and its passage runs to its right.
  const eye = offset(offset(s, s.yaw, BED_OFF), s.yaw, 0, SLEEPER_BACK);
  return {
    start: { x: BOTTOM.x, z: BOTTOM.z, yaw: 0, pitch: 0, crouched: false },
    sleeper: { ...eyeOn(eye.x, eye.z, s.x, s.z, 0.3, CONFIG.CROUCH.eye), crouched: true },
    heart: { ...eyeOn(room.x, room.z, heart.x, heart.z + 2 * ROOM_BACK, 0.9), crouched: false },
  };
}

/**
 * How a sight's film is set: the scene's call on its own beat's or movie's site (story/movies' movieSite, with what the
 * beat's cue adds), the second it is held at, the clock, whether the exit door is down first, and where the player
 * stands: where the run has them when that scene plays (at the box; at the foot of Kit's route; at the heart, below;
 * in the exit's doorway), since the maze's and the base's near detail follow the player and not the scene's camera.
 */
export function sightFilm(view: SightFilm, world: World, seed: number): { call: SceneCall; at: number; tp: TimePoint; stand: Spot; door: boolean } {
  const { id, at } = SIGHT_FILMS[view];
  const deep = { heart: heartSpot(), burrow: burrowStart() };
  switch (id) {
    case 'gunTaken': { // gunBox.ts's cue: the `box` anchor is where you stand to use it
      const { spot } = boxSite();
      return { call: { id, site: { box: spot } }, at, tp: AFTERNOON_POINT, stand: spot, door: false };
    }
    case 'end14': { // climb.ts:33
      const site = climbSite();
      return { call: { id, site: movieSite(14, world, { site, garden: GARDEN_SPOT }) }, at, tp: AFTERNOON_POINT, stand: site, door: false };
    }
    case 'end7': // burrow.ts's shootHeart
      return { call: { id, site: movieSite(7, world, deep) }, at, tp: NIGHT_POINT, stand: heartStand(), door: false };
    case 'end8': // the stand's end (exit.ts), everyone out
      return { call: { id, site: movieSite(8, world, undefined, ALL_OUT) }, at, tp: AFTERNOON_POINT, stand: standLayout(world.exit, seed, STAND_HUSKS, []).you, door: true };
    case 'end20': // burrow.ts's touchHeart
      return { call: { id, site: movieSite(20, world, deep) }, at, tp: AFTERNOON_POINT, stand: heartStand(), door: true };
  }
}

/** The exit door down, as the run's panel win leaves it (endingAt's). */
function doorDown(game: Game): void {
  const exit = game.view.scene.getObjectByName('exit') as ExitProp | undefined;
  if (typeof exit?.setOpen !== 'function') throw new Error('the exit door is not in the scene');
  exit.setOpen(1);
}

/** Frames until no Husk figure is shown (the stood ones have sunk and gone back to the pool), or RISE_LIMIT_MS of them: it never throws, as an undo may not. */
async function untilSunk(game: Game): Promise<void> {
  const from = performance.now();
  for (;;) {
    let shown = false;
    game.view.scene.traverse((o) => {
      if (o instanceof HuskMesh && o.shown) shown = true;
    });
    if (!shown || performance.now() - from >= RISE_LIMIT_MS) return;
    await nextFrame();
  }
}

type SightUndo = void | (() => void | Promise<void>);
/**
 * A sight: the clock at `tp` (the night's own Husks left out with `own`), then `set`. Its undo is `set`'s own, then the
 * story's flags put back as they stood (whatever `set`, or a beat under it, set), the staged people let go, the lantern
 * out and the player standing. A throw in `set` undoes the same first.
 */
const sight = (tp: TimePoint, set: (game: Game) => SightUndo | Promise<SightUndo>, own = false): View => async (game) => {
  const flags = game.people.story.flags, before = { ...flags };
  let after: SightUndo;
  const undo = async (): Promise<void> => {
    try {
      await after?.();
    } finally {
      for (const k of Object.keys(flags)) if (!Object.hasOwn(before, k)) delete flags[k];
      Object.assign(flags, before);
      game.peopleSystem.stage('scene', null);
      game.night.lanternOn = false;
      game.player.crouched = false;
    }
  };
  try {
    await jump(game, tp, own);
    after = await set(game);
  } catch (e) {
    await undo();
    throw e;
  }
  return undo;
};

const look = (game: Game, e: SightEye): void => stand(game, e.x, e.z, e.yaw, e.pitch);

/** Frame the same mounted landmark at different times. In the wall frame +x
 * runs to the viewer's right. Stand inside the cell for the two detail views. */
const carving = (kind: string, tp: TimePoint, detail?: 'face' | 'drape'): View => sight(tp, game => {
  const cells = game.world.landmarks.filter(l => l.kind === kind).map(l => l.cell);
  const v = landmarkView(cells, cells.map(c => landmarkSpot(game.world, c)), wallsAt(game.world, tp, game.run), cellIdx(MID, CONFIG.YARD_MIN - 1));
  if (!v) throw new Error(`no flat face for ${kind}`);
  game.night.lanternOn = tp.phase === 'night';
  const centre = cellCenter(cells[v.index]), dx = Math.sin(v.yaw), dz = -Math.cos(v.yaw);
  if (!detail) return stand(game, v.x, v.z, v.yaw, pitchTo(2.04, Math.hypot(v.x - centre.x, v.z - centre.z) + WALL_FACE));
  const face = detail === 'face', across = face ? .53 : -.5, back = face ? .16 : 1.05;
  game.player.crouched = face;
  stand(game, centre.x - dx * back - dz * across, centre.z - dz * back + dx * across, v.yaw + .19, face ? -.41 : .55);
});

// --- Beta stage 09: the grey zone (GREY_VIEWS) ---------------------------------------------------------------------------

/**
 * A grey zone view: out through a `way` in the outer wall (Game.grey.enterGrey) from where the jump left you, shut at
 * once if `shut` (its end now), then `set` puts the eye; a few frames for the zone's look to be made. Undone: home where
 * you left from (the trip ends as you are back in the maze) and the worlds seen as they were.
 */
const greyView = (way: GreyWay, set: (game: Game) => void, shut = false): View => sight(AFTERNOON_POINT, async (game) => {
  const seen = copyGrey(game.story.grey), p = game.player, from = { x: p.x, z: p.z, yaw: p.yaw, way };
  game.grey.enterGrey(from, shut ? game.clock.timePoint() : undefined);
  set(game);
  for (let i = 0; i < 4; i++) await nextFrame();
  return () => {
    Object.assign(game.story.grey, seen);
    stand(game, from.x, from.z, from.yaw, 0);
  };
});

/** World `id` from 4 m outside its cube, facing it, a little down; MAZE!! there (all five seen) for its own. */
const greyWorldView = (id: GreyWorldId): View => greyView('hole', (game) => {
  const w = greyWorld(id);
  if (id === 'maze') game.story.grey.seen = [...FIVE];
  stand(game, w.x, w.z + w.size / 2 + 4, 0, id === 'maze' ? -0.32 : -0.12);
});
/** `id` staged at `at`, turned to the eye: someone to read a prop's size against. */
const beside = (game: Game, id: NpcId, at: { x: number; z: number }, eye: { x: number; z: number }): void =>
  game.peopleSystem.stage('scene', [{ id, x: at.x, z: at.z, yaw: yawToward(at.x, at.z, eye.x, eye.z), motion: 'idle' }]);

/** Up again from below: stood at the mouth, where the burrow's beat lets the cave go on its next step. */
export async function upAgain(game: Game): Promise<void> {
  const mouth = mouthAt(game.world);
  stand(game, mouth.x, mouth.z, mouth.yaw, 0);
  await frames(2);
}

/**
 * A sight that is a movie's frame (SIGHT_FILMS), set as sightFilm says and held through the run's own cutscene player
 * (filmScene). A film the run plays with the player below (the heart's two) is gone down for first, as the beat takes
 * you (dev/bench's goBelow), the lantern lit: the movie names the cave and the heart itself, but the sleepers are the
 * burrow beat's own props, drawn only once you have gone down, and the beat's heart lies under the movie's as it does
 * in the run (game/story's mergeProps: the scene's wins for each id it names).
 */
const filmed = (view: SightFilm): View => async (game) => {
  const film = sightFilm(view, game.world, game.seed), below = isBelow(film.stand.x, film.stand.z);
  await jump(game, film.tp);
  if (film.door) doorDown(game);
  if (below) await goBelow(game);
  const up = async (): Promise<void> => {
    if (!below) return;
    game.night.lanternOn = false;
    await upAgain(game);
  };
  let release: () => Promise<void>;
  try {
    stand(game, film.stand.x, film.stand.z, film.stand.yaw, 0);
    if (below) game.night.lanternOn = true;
    release = await filmScene(game, film.call, film.at);
  } catch (e) {
    await up();
    throw e;
  }
  return async () => {
    try {
      await release();
    } finally {
      await up();
    }
  };
};

/** The root wall over the sealed door by day, grown or, with its `burnt.root.0` flag set as its burn sets it, burnt (beats/roots). */
const rootsView = (burnt: boolean): View => sight(AFTERNOON_POINT, (game) => {
  look(game, rootEye(game.world, wallsAt(game.world, AFTERNOON_POINT, game.run), burnt));
  if (burnt) setFlag(game.people, burntFlag(rootWalls(game.world)[0].id), DAY);
});

/**
 * Kit's route by day from mark `held`, climbed as the beat takes you (climbTo), and climbed down again after: the
 * flags go back only once the player is on the ground, since the beat steps the climb only while Kit remembers.
 */
const routeView = (held: number): View => sight(AFTERNOON_POINT, async (game) => {
  setFlag(game.people, mission('memkit'), DAY);
  setFlag(game.people, F.kitChalk, DAY);
  await climbTo(game, held);
  return () => climbOff(game);
});

/** Beta stage 05's views: the climb-top's look a little down the strip; the mark each ladder view holds on the raised route. */
export const TOP_PITCH = -0.18;
export const LADDER_HELD = { 'ladder-raised': 4, 'ladder-spikes': 11, 'ladder-air': 11 } as const;
/** The stack's logs (a climbable stack: six or more) and how far back its eye stands, each way. */
export const STACK_SHOWN = 12;
export const STACK_BACK = 5;

/** Off a wall's top for a view's undo: out of the save, which lets go of you (beats/climb), and back to the foot of Kit's route. */
export async function offTop(game: Game): Promise<void> {
  game.story.climb.up = null;
  for (let i = 0; i < REACH_FRAMES && game.storySystem.rules().top != null; i++) await nextFrame();
  const foot = kitRoute().foot;
  stand(game, foot.x, foot.z, foot.yaw, 0);
}

/**
 * The ladder's first `step` fixes in force (stageLadder), then up the raised route to mark `held`, the look on the next;
 * climbed down after, the fixes taken out once you are on the ground.
 */
const ladderView = (step: number, held: number): View => sight(AFTERNOON_POINT, async (game) => {
  const unstage = stageLadder(game.betaLog.dev.notes, step), route = kitRoute(true);
  try {
    await climbTo(game, held, nextFrame, route);
  } catch (e) {
    unstage();
    throw e;
  }
  return async () => {
    try {
      await climbOff(game, nextFrame, route);
    } finally {
      unstage();
    }
  };
});

/** The truck in her bay the afternoon after day 1, Lio at her driver's door: broken, or running with her fix mission done on day 1 (story/truck's truckFixed). */
const truckView = (fixed: boolean): View => sight(NEXT_AFTERNOON, (game) => {
  const eye = truckEye();
  look(game, eye);
  beside(game, 'lio', doorSpot(TRUCK_HOME, 'driver'), eye);
  if (fixed) setFlag(game.people, mission('truck'), DAY);
});

/** A truck part where it lies, the afternoon after Lio remembers (her fix mission open, beats/truck), Lio beside it. */
const partView = (part: PartId): View => sight(NEXT_AFTERNOON, (game) => {
  setFlag(game.people, mission('memlio'), DAY);
  const at = partEye(game.world, wallsAt(game.world, NEXT_AFTERNOON, game.run), part);
  if (!at) throw new Error(`the ${part}'s cell is shut on every side`);
  look(game, at.eye);
  beside(game, 'lio', at.beside, at.eye);
});

/**
 * The glow (spec 7.2): the first night the seed's roots glow, the clock held GLOW_HELD s past its fade in, just outside
 * the north gate looking down the corridor, as corridor-night does. The night's own Husks are out on their homes (far
 * from the gate: small in the green), and GLOW_NEAR_HUSKS more are held near, so one green body lies over a Husk in
 * plain sight and two show through the corridor's walls.
 */
const glowView = (lantern: boolean): View => async (game) => {
  const glow = glowNight(game.seed);
  if (!glow) throw new Error(`no night of the first ${GLOW_DAYS} glows on this seed`);
  const tp: TimePoint = { day: glow.day, phase: 'night', t: glow.start + GLOW.fadeIn + GLOW_HELD };
  const scale = game.timeScale;
  game.timeScale = 0; // the clock stands in the glow, at its full level, however long the Husks take to stand
  let after: (() => Promise<void>) | void;
  try {
    after = await sight(tp, async () => {
      const cell = cellIdx(MID, CONFIG.YARD_MIN - 1), from = cellCenter(cell);
      const yaw = corridorYaw(wallsAt(game.world, tp, game.run), cell, 'S');
      stand(game, from.x, from.z, yaw, 0);
      const stops: (() => void)[] = [];
      const undo = (): void => {
        for (const stop of stops) stop();
        game.night.clear();
      };
      try {
        for (const [m, side] of GLOW_NEAR_HUSKS) {
          const at = offset(from, yaw, m, side);
          stops.push(holdHusk(game, at.x, at.z, from.x, from.z));
        }
        await untilRisen(game, RISE_LIMIT_MS);
      } catch (e) {
        undo();
        throw e;
      }
      game.night.lanternOn = lantern;
      return undo;
    }, true)(game);
  } catch (e) {
    game.timeScale = scale;
    throw e;
  }
  return async () => {
    try {
      await after?.();
    } finally {
      game.timeScale = scale;
    }
  };
};

/** Down in `_cut/` at `tp` above, as the lift's ride leaves you (dev/bench's goBelow), the lantern lit, at one of belowEyes; up again after. */
const belowView = (tp: TimePoint, which: keyof ReturnType<typeof belowEyes>): View => sight(tp, async (game) => {
  await goBelow(game);
  const eye = belowEyes()[which];
  look(game, eye);
  game.player.crouched = eye.crouched;
  game.night.lanternOn = true;
  return () => upAgain(game);
});

/**
 * The stand at the exit (spec 8.1) as the run comes to it: the ending filmed first and let run out (the door down, the
 * slope shown, the morning's light from then on), the clock held at the final run's night, the twenty Husks stood on
 * their arcs (standLayout, NightFlow.standAll, as the exit's beat cues them), and the player in the doorway where the
 * beat puts them, or `out` m out past it. The people the beat stands behind the player are not staged.
 */
const exitStandView = (out: number): View => async (game) => {
  const release = await endingAt(game, ENDING_AT);
  await release();
  const scale = game.timeScale;
  game.timeScale = 0;
  try {
    await jump(game, STAND_POINT);
    const layout = standLayout(game.world.exit, game.seed, STAND_HUSKS, []);
    game.night.clear(); // as the game's own cue does (Game's standAll host): the pool's figures are all free for the twenty
    game.night.standAll(layout.husks, standLook);
    if (game.night.standingCount !== layout.husks.length) throw new Error(`only ${game.night.standingCount} of the ${layout.husks.length} Husks stood at the exit`);
    const { you } = layout, at = offset(you, you.yaw, out);
    stand(game, at.x, at.z, you.yaw, 0);
  } catch (e) {
    game.timeScale = scale;
    game.night.standAll([]);
    throw e;
  }
  return async () => {
    game.timeScale = scale;
    game.night.standAll([]);
    await untilSunk(game);
  };
};

// --- story-programs: the story's first shows, one step each (RN-2) ------------------------------------------------------

/**
 * story-programs' steps, in the order it plays them: every first show the story has, on a real GL context, each by the
 * name a finding takes. A program made after the run's first frame is a compile in the middle of play, and the reading
 * names it under the step that was showing when it was made (ShotReading.programs.steps).
 * - night, lantern: the corridor by night, and with the lantern lit. Nothing of the story's shows, so what the night's
 *   own light makes is not laid at the first story piece shown in it.
 * - found: the opening at WAKE_AT. stone, slab, socket, socket-filled, timber: the pieces from before the redesign that
 *   a beat still shows (rescue.ts; roots.ts's coreDoor; exit.ts's finalStart), each its Part C close-up (PROGRAM_CLOSE_UPS).
 *   The trap's burn is not played: no beat cues huskBurns now.
 * - roots-grown, then roots-burning and roots-burnt on the same wall: the root wall over the sealed door, set alight
 *   as its beat's cue does (BreakSystem.ignite: the breaks' fire), and burnt out (its stumps, and the charcoal chips).
 * - break: the pen's gate rammed as the truck rams it (BreakSystem.ram): its broken look and the chips thrown.
 * - box-shut to heart-dead, and exit-stand to movie-out: the sight of that step (PROGRAM_SIGHTS). house and house-door
 *   are ending 8's movie at her shut door and her open one; heart-given, movie-house and movie-out are ending 20's, the
 *   one movie played through every prop it has (the heart given, her door with Hollis before it, everyone out).
 * - ending: the exit door open on the slope; the run is drawn in the ending's light from here on.
 * - shot, on exit-stand's twenty: the gun's hit as the stand plays it (standShot).
 * A sleeper stirring is not played: it stirs only within its reach, a second and a half from waking, which is ending 10.
 */
export const PROGRAM_STEPS = [
  'night', 'lantern', 'found', 'stone', 'slab', 'socket', 'socket-filled', 'timber',
  'roots-grown', 'roots-burning', 'roots-burnt', 'break',
  'box-shut', 'box-open', 'truck-broken', 'truck-fixed', 'part-wheel', 'part-battery', 'sap', 'garden',
  'husk-rag', 'glow', 'burrow', 'sleeper', 'heart', 'heart-dead',
  'ending', 'exit-stand', 'shot', 'house', 'house-door', 'heart-given', 'movie-house', 'movie-out',
] as const;
export type ProgramStep = (typeof PROGRAM_STEPS)[number];
/** The steps that are one of the sights' views (SIGHT_VIEWS, BEYOND_VIEWS), as that view shows it. */
export const PROGRAM_SIGHTS = {
  'roots-grown': 'roots-grown', 'box-shut': 'box-shut', 'box-open': 'box-open', 'truck-broken': 'truck-broken', 'truck-fixed': 'truck-fixed',
  'part-wheel': 'part-wheel', 'part-battery': 'part-battery', sap: 'sap-root', garden: 'garden-top', 'husk-rag': 'husk-rag', glow: 'glow-night',
  burrow: 'burrow-start', sleeper: 'burrow-sleeper', heart: 'burrow-heart', 'heart-dead': 'end7-dead',
  'exit-stand': 'exit-stand', house: 'end8-house', 'house-door': 'end8-door',
  'heart-given': 'end20-given', 'movie-house': 'end20-house', 'movie-out': 'end20-out',
} as const satisfies Partial<Record<ProgramStep, ShotName>>;
/** The steps that are a Part C close-up: the pieces from before the redesign that a beat still shows. */
export const PROGRAM_CLOSE_UPS = {
  stone: 'story-stone', slab: 'story-slab', socket: 'story-socket', 'socket-filled': 'story-socket-filled', timber: 'story-timber',
} as const satisfies Partial<Record<ProgramStep, (typeof CLOSE_UPS)[number]>>;
/** The steps that are something done to the step shown before them, which stays up: the root wall's burn, and the gun's hit. */
export const PROGRAM_FOLLOWS = ['roots-burning', 'roots-burnt', 'shot'] as const satisfies readonly ProgramStep[];
/** The steps story-programs shows itself (its own views in the page's code). */
export const PROGRAM_OWN = ['night', 'lantern', 'found', 'break', 'ending'] as const satisfies readonly ProgramStep[];

/** How long the root wall's burn may take to end (the breaks' BURN_SECONDS is 6 s), in ms of frames. */
const BURN_WAIT_MS = 20_000;
/** How far back from where the pen's gate is broken from the break's step stands, how high on the gate it looks, and the ram's radius: the gate alone. */
const BREAK_BACK = 3;
const BREAK_LOOK = 0.8;
const RAM_RADIUS = 0.5;

/** Where the break's step stands and what it rams: the pen's gate, from out in front of it. */
export function breakEye(): { eye: SightEye; at: { x: number; z: number } } {
  const gate = breakable('pen.gate'), eye = offset(gate.spot, gate.spot.yaw, -BREAK_BACK);
  return { eye: eyeOn(eye.x, eye.z, gate.at.x, gate.at.z, BREAK_LOOK), at: gate.at };
}

/**
 * The pen's gate rammed as the truck rams it (BreakSystem.ram), in the afternoon: its broken look, and the chips its
 * break throws. Its undo puts the story's flags back and has the breaks draw them again (their view is re-applied only
 * on a change of their own: a dawn's, with nothing left broken for Ewan to mend). The trust the break cost stays lost.
 */
const breakView: View = async (game) => {
  const flags = game.people.story.flags, before = { ...flags };
  await jump(game, AFTERNOON_POINT);
  const { eye, at } = breakEye();
  look(game, eye);
  await frames(2);
  if (game.breaks.ram(at.x, at.z, RAM_RADIUS).length === 0) throw new Error("the ram broke nothing at the pen's gate");
  return async () => {
    for (const k of Object.keys(flags)) if (!Object.hasOwn(before, k)) delete flags[k];
    Object.assign(flags, before);
    game.breaks.onDawn(game.clock.timePoint().day);
  };
};

/**
 * The gun's hit as the stand plays it (exit.ts's fire), on exit-stand's twenty: the Husk of the first of the block goes
 * down (Game's huskDown), and its person walks out on their own way (walkOutRoute), a metre out past the door.
 */
function standShot(game: Game): void {
  const who = standLayout(game.world.exit, game.seed, STAND_HUSKS, MEMORY_PEOPLE).people[0];
  game.night.stand(standHuskOf(who.id), null);
  const way = walkOutRoute(game.world.exit, who), from = way[1], to = way[2];
  game.peopleSystem.stage('scene', [{ id: who.id, x: to.x, z: to.z, yaw: yawToward(from.x, from.z, to.x, to.z), motion: 'walk' }]);
}
// --- The third-person views (TP_VIEWS): your body on screen --------------------------------------------------------

/** The reason a third-person view is skipped with on a page that did not ask for third person (?view=third). */
export const THIRD_NOT_ASKED = 'third person not asked for';
/** How long a third-person view waits for your figure and the people's to come in before it is skipped. */
const THIRD_WAIT_MS = 30_000;

/**
 * `view` as a third-person view: on a page that asked for third person (`asked`, viewRequested), set up once your
 * figure and the people's are in, as Game draws third person only then (its chaseWanted), so the picture is never first
 * person under a third-person name; otherwise it throws THIRD_NOT_ASKED before it touches the run, and runShots skips it
 * with that. What `view` hands back is its undo.
 */
export const thirdOnly = (asked: ViewSetting, view: View): View => async (game) => {
  if (asked !== 'third') throw new Error(THIRD_NOT_ASKED);
  await until(() => game.you.ready && game.peopleSystem.figuresReady, THIRD_WAIT_MS, 'your figure or the people\'s did not come in, so third person is not drawn');
  return view(game);
};

/** How far behind you tp-wall's wall stands, in metres: well inside the chase's flat arm (CHASE.back), so the arm is cut, CHASE.clear off the wall. */
export const TP_WALL_BACK = 1.2;

/**
 * tp-wall's stand: in the nearest cell outside the Yard by open steps from `from` (nearestBy) with a side shut and the
 * side across from it open (the first such side in DIRS' order), `back` m from that wall's face down the cell's middle,
 * facing away from it, down the way open across. Null when no cell reached has one.
 */
export function wallStand(walls: ReturnType<typeof wallsAt>, from: number, back: number): { x: number; z: number; yaw: number } | null {
  const backWall = (cell: number): Dir | undefined => DIRS.find((s) => !canPass(walls, cell, s) && canPass(walls, cell, AWAY[s]));
  const found = nearestBy(walls, from, (cell) => backWall(cell) !== undefined);
  if (!found) return null;
  const side = backWall(found.cell)!, c = cellCenter(found.cell), [ux, uz] = SIDE_UNIT[side], out = WALL_FACE - back;
  return { x: c.x + ux * out, z: c.z + uz * out, yaw: Math.atan2(-ux, uz) };
}

/** tp-wall: by afternoon, a wall TP_WALL_BACK m behind you (wallStand), near the north gate's outside cell. */
const tpWall: View = async (game) => {
  await jump(game, AFTERNOON_POINT);
  const at = wallStand(wallsAt(game.world, AFTERNOON_POINT, game.run), cellIdx(MID, CONFIG.YARD_MIN - 1), TP_WALL_BACK);
  if (!at) throw new Error('no cell near the north gate has a shut side with the way across from it open');
  stand(game, at.x, at.z, at.yaw, 0);
};

/** How far tp-orbit turns the orbit round from behind you, in radians: about 150 degrees, so the camera stands in front of you, a little to one side, and sees your face. */
export const TP_ORBIT_YAW = 2.6;
/** Frames tp-orbit lets the chase run before it turns the orbit: a frame that switches into third person starts the chase as new (ChaseRig.reset), which would undo the turn. */
const ORBIT_FRAMES = 2;

/**
 * The right-button orbit held for a picture: `rig`'s orbit turned `yaw` round once, then each of the run's own look calls
 * (Game.update's, every frame) made a hold with no turn of its own, whatever the page's input says, so the orbit stays
 * where it was put. (Turning by `yaw` on every frame would spin it: ChaseRig.look adds its turn to the orbit's.) The undo
 * hands the run its own look back; its next call lets go, and the orbit eases back behind you.
 */
export function holdOrbit(rig: Pick<ChaseRig, 'look'>, yaw: number): () => Promise<void> {
  const look = rig.look;
  look.call(rig, true, yaw, 0, 0);
  rig.look = (_held, _dYaw, _dPitch, pitch) => look.call(rig, true, 0, 0, pitch);
  return async () => {
    rig.look = look;
  };
}

/** tp-orbit: on the cross path by afternoon (CAST_AT: open ground, the people about), the orbit held round to your face (holdOrbit) to its SHOT. */
const tpOrbit: View = async (game) => {
  await jump(game, AFTERNOON_POINT);
  stand(game, CAST_AT.x, CAST_AT.z, CAST_AT.yaw, 0);
  await frames(ORBIT_FRAMES);
  return holdOrbit(game.rig, TP_ORBIT_YAW);
};

// --- Part 4's movement (MOVE_VIEWS): you carrying, and the dust of your run --------------------------------------------

/**
 * Your legs driven for a picture, as a player holding keys drives them: each frame's input (Game.update polls `input`
 * once a frame) as the page gives it, with `move` laid over it (W held; Shift held too for a sprint). stepPlayer moves
 * you by it, so your speed, your stamina and your sprint's noise (p.noisy: what makes your steps and your dust a run's,
 * R33) are the game's own, never set by hand. The undo hands the run its own poll back: you stop on the next frame.
 */
export function holdMove(input: Pick<Input, 'poll'>, move: Readonly<Partial<MoveInput>>): () => Promise<void> {
  const poll = input.poll;
  input.poll = () => ({ ...poll.call(input), ...move });
  return async () => {
    input.poll = poll;
  };
}

/** A view that walks or runs you (carry-you, dust-run): where you set off and the way you go, your look, the orbit held, and your pace. */
export interface GoAt {
  readonly x: number;
  readonly z: number;
  /** The way you face and go: a player's yaw (0 faces north, −z). */
  readonly yaw: number;
  /** Your look's pitch (up is positive): the chase's down-angle follows it (chaseDown), so a pitch up lowers the camera. */
  readonly pitch: number;
  /** How far the orbit is held round from behind you (holdOrbit), radians: negative is to your right, past a quarter turn ahead of you. */
  readonly orbit: number;
  /** W and Shift held (a sprint), or W alone (a walk). */
  readonly sprint: boolean;
}

/**
 * carry-you: from the serving spot at the cookhouse's west front corner (people/duties `serve`: where a bowl is taken,
 * people/state takeBowl), walking west on the grass in front of the cookhouse and the healer's; the camera ahead of you
 * on your right, the side the bowl hangs at (render/held: a bowl by its rim from the right fist), looking back at you,
 * the cookhouse's front behind you; a little up, so the camera stands a little lower than the chase's own.
 */
export const CARRY_AT: GoAt = { ...stationSpot('serve', 1, 0, 0), yaw: -Math.PI / 2, pitch: 0.2, orbit: -2.2, sprint: false };

/**
 * dust-run: on the north-south cross path south of the hatch, sprinting south down its middle; the camera ahead of you
 * on your right (west: the afternoon sun behind it), looking back up the path at you and the dust behind your feet, and
 * as low as level with the chase's pivot (pitch up by the chase's own down-angle, CHASE.down), so the puffs stand
 * against the path, not under the lens.
 */
export const DUST_AT: GoAt = { x: 0, z: 8, yaw: Math.PI, pitch: CONFIG.CHASE.down * (Math.PI / 180), orbit: -2.1, sprint: true };

/** How long you must have been going as a movement view's frame is read, in ms (the walk or the sprint well in, the dust behind you laid). */
export const GO_BEFORE_MS = 1000;

/** Your instance in the tools in hand: after the people's, just before the rope's (HeldThings.showing). */
const yourSlot = (held: Game['heldThings']): number => held.ropeSlot - 1;

/**
 * A third-person view that walks or runs you (MOVE_VIEWS): by afternoon, you at `at` with a full bar (as after a rest),
 * `ready` set up (what must show first; it undoes itself if it throws), ORBIT_FRAMES for the chase to start (a frame
 * that switches into third person starts it as new, which would undo a turn) and its orbit then held at `at.orbit`,
 * the textures asked for so far settled, and only then your legs driven (holdMove): so you go for the settle's own
 * SETTLE_MS and the picture's time from there, well inside a full bar's sprint (PLAYER.sprintSeconds) and the path.
 * `guard` checks each frame read (viewGuard), given how long you have been going in ms. The undo stops your legs, lets
 * the orbit go, then runs `ready`'s own.
 */
async function goView(game: Game, at: GoAt, ready: () => Promise<(() => void) | void>, guard: (going: number) => void): Promise<() => Promise<void>> {
  await jump(game, AFTERNOON_POINT);
  stand(game, at.x, at.z, at.yaw, at.pitch);
  game.player.stamina = 1;
  const undos: (() => unknown)[] = [];
  const undo = async (): Promise<void> => {
    for (const u of [...undos].reverse()) await u();
  };
  const own = await ready();
  if (own) undos.push(own);
  try {
    // The guide's prints off (Settings' Guide trail turns them off too; Game tells the trail only when its own setting
    // changes), so the only marks by your feet are the view's own: your dust, your carry. Put back as they were after.
    const trail = game.trail, shown = trail.root.visible;
    trail.setEnabled(false);
    undos.push(() => trail.setEnabled(shown));
    await frames(ORBIT_FRAMES);
    undos.push(holdOrbit(game.rig, at.orbit));
    await sessionSurfaces().settled();
    undos.push(holdMove(game.input, { forward: 1, sprint: at.sprint }));
  } catch (e) {
    await undo();
    throw e;
  }
  const from = performance.now();
  viewGuard = () => guard(performance.now() - from);
  return undo;
}

/** The common checks of a movement view's frame: you have gone GO_BEFORE_MS at least, your body shown. */
function going(game: Game, ms: number): void {
  if (ms < GO_BEFORE_MS) throw new Error(`you had been going only ${Math.round(ms)} ms as the frame was read`);
  if (game.you.figure === null) throw new Error('your body was not shown as the frame was read');
}

/**
 * carry-you: a meal in your hands (people/state's hands, as the serving spot's Take a bowl leaves them, with nothing
 * taken from the stores), so you carry its bowl (people/held carriedByPlayer: the bowl whatever the task), and you walk
 * once it shows in your hand (R34: only with its model drawn there), with your own walk (R40). The bowl is the one carried
 * thing whose model the props file holds today; a meal in hand carries it on any day, with no duty running, so the view
 * goes on showing it as the other carried things' models come in. The undo empties your hands back as they were.
 */
const carryYou: View = (game) => goView(game, CARRY_AT, async () => {
  const people = game.people, was = people.hands;
  people.hands = 'meal';
  const back = (): void => void (people.hands = was);
  try {
    const held = game.heldThings, thing = game.duties.carried;
    if (thing === null) throw new Error('a meal in your hands, and nothing carried');
    await until(() => held.mesh !== null && !held.holding, HELD_WAIT_MS, 'the props file never came in, or its compile never let the tools go');
    if (!held.has(thing)) throw new Error(`the props file holds no model of the ${thing}`);
    await until(() => held.showing(yourSlot(held)), HELD_WAIT_MS, `the ${thing} never showed in your hand`);
  } catch (e) {
    back();
    throw e;
  }
  return back;
}, (ms) => {
  going(game, ms);
  if (!game.heldThings.showing(yourSlot(game.heldThings))) throw new Error('nothing showed in your hand as the frame was read');
  if (game.you.groundSpeed < STILL_SPEED) throw new Error('you were not walking as the frame was read');
});

/**
 * dust-run: you sprinting (DUST_AT), your feet's touch-downs at a run (Game: `p.noisy`, R33) kicking up the run's puffs
 * on the path's dirt (render/footDust; on Low every second one). Each frame read checks you are still sprinting on the
 * dirt: a bar run out, or a run off the path, skips the view with its reason rather than show a walk's dust.
 */
const dustRun: View = (game) => goView(game, DUST_AT, async () => {}, (ms) => {
  going(game, ms);
  const p = game.player;
  if (!p.noisy) throw new Error('you were not sprinting as the frame was read');
  if (surfaceAt(p.x, p.z) !== 'dirt') throw new Error(`you were off the path's dirt as the frame was read, at (${p.x.toFixed(1)}, ${p.z.toFixed(1)})`);
});

/**
 * Each view, by name. Made when the page runs (not when the module loads), so a production build, which drops the page,
 * keeps none of its reads of CONFIG.
 */
function views(): Record<ShotName, View> {
  /** Whether the page asked for third person: the TP_VIEWS are shot only then. */
  const asked = viewRequested(location.search);
  /**
   * Breakfast (the README's check: t 68 of day 1, everyone at the cookhouse: they are all there a minute after setting
   * off, people/routine MEAL_BY, and none leaves for work before t 85), the day's afternoon, its dusk, and its night a
   * second after the Husks rise (NIGHTS.riseAt).
   */
  const BREAKFAST: TimePoint = { day: DAY, phase: 'day', t: 68 };
  const AFTERNOON = AFTERNOON_POINT, DUSK = DUSK_POINT, NIGHT = NIGHT_POINT;
  const EMBER: TimePoint = { day: DAY, phase: 'dusk', t: EMBER_T };
  // Stage 5 Part B's dusk track: corridor-dusk's view and base-dusk's at each point, the clock held (TRACK_VIEWS).
  const track = Object.fromEntries((['corridor', 'base'] as const).flatMap((where) => [...DUSK_TRACK, DAWN_INFO].map((tp) => [
    trackName(where, tp), heldAt(tp, where === 'corridor' ? (t) => withoutPieces(corridor(t)) : base),
  ]))) as Record<(typeof TRACK_VIEWS)[number], View>;
  return {
    ...worldViews(), // beta stage 08's world views, shot only when named
    ...endViews(), // beta stage 11's endings' key frames, shot only when named
    // The crowd at the cookhouse's eating arc, the cookhouse behind them.
    'base-breakfast': async (game) => {
      await jump(game, BREAKFAST);
      const { x, z } = BREAKFAST_AT;
      stand(game, x, z, yawToward(x, z, COOKHOUSE_DOOR.x, COOKHOUSE_DOOR.z), -0.08);
    },
    'base-afternoon': base(AFTERNOON),
    'base-dusk': base(DUSK),
    'base-night': base(NIGHT),
    'corridor-afternoon': withoutPieces(corridor(AFTERNOON)),
    'corridor-dusk': withoutPieces(corridor(DUSK)),
    'corridor-night': withoutPieces(corridor(NIGHT)),
    'corridor-night-lantern': withoutPieces(corridor(NIGHT, true)),
    'hide-night': withoutPieces(hide(NIGHT)),
    // Found's corridor outside the south gate, as you wake (the name kept from the old opening's shaft).
    shaft: async (game) => {
      await jump(game, AFTERNOON);
      return filmScene(game, { id: 'found' }, WAKE_AT);
    },
    // A scene in the base by day, its lights all the way down: the story's dark.
    'story-dark': async (game) => {
      await jump(game, AFTERNOON);
      return filmScene(game, { id: 'found' }, DARK_AT, 0);
    },
    // From the open exit door, out over the slope and the dawn sky beyond it.
    ending: (game) => endingAt(game, ENDING_AT),
    // The views Phase 4 needed after the new light (R9-3), all shot before the ending (shotOrder).
    // Found's corridor as 'shaft' frames it, at night.
    'shaft-night': async (game) => {
      await jump(game, NIGHT);
      return filmScene(game, { id: 'found' }, WAKE_AT);
    },
    // The core loose in a dead end at night, about 4 m ahead.
    'core-prop-night': async (game) => {
      await jump(game, NIGHT);
      return coreView(game, NIGHT);
    },
    // A vault's warning glyph at night, calm, over its door.
    'vault-glyph-night': async (game) => {
      await jump(game, NIGHT);
      glyphView(game, NIGHT);
    },
    'vault-glyph-day': sight(AFTERNOON, game => glyphView(game, AFTERNOON)),
    'vault-glyph-lamp': sight(NIGHT, game => {
      glyphView(game, NIGHT, 2.85);
      game.night.lanternOn = true;
    }),
    'root-lamp': sight(NIGHT, game => {
      look(game, rootEye(game.world, wallsAt(game.world, NIGHT, game.run), false));
      game.night.lanternOn = true;
    }),
    'statue-face': carving('statue', AFTERNOON, 'face'),
    'statue-lamp': carving('statue', NIGHT, 'face'),
    'statue-drape': carving('statue', AFTERNOON, 'drape'),
    'statue-dusk': carving('statue', DUSK),
    'fountain-day': carving('fountain', AFTERNOON),
    'fountain-lamp': carving('fountain', NIGHT),
    'arch-day': carving('arch', AFTERNOON),
    'sun-day': carving('sun', AFTERNOON),
    'standing-stones': carving('stones', AFTERNOON),
    'tree-relic': carving('tree', AFTERNOON),
    // The exit door from inside the sealed block by afternoon, down, the daylight in its opening.
    'exit-day': async (game) => {
      await jump(game, AFTERNOON);
      return exitView(game, AFTERNOON);
    },
    // The people (stage 4), one block: the cast as today's look draws them, by day, dusk and night, close and far.
    // The cookhouse's eaters from where the player could stand at the arc, picked (breakfastEye) to show faces: nobody
    // within 1.2 m, no body cut at the frame's sides, at least three faces toward the lens, at every second the picture
    // may be taken in (the people walk about while it settles: posesTrack).
    'people-breakfast': (game) => peopleAt(game, BREAKFAST, () => {
      const eye = breakfastEye(game.seed, BREAKFAST, game.view.camera.aspect);
      stand(game, eye.x, eye.z, eye.yaw, eye.pitch);
    }),
    'people-day': trio(AFTERNOON),
    'portrait-front': portrait('tamsin', 0),
    'portrait-eyes': portrait('tamsin', -0.21, 0.53, -0.27),
    'portrait-profile': portrait('mara', 1.14, 0.70),
    'portrait-beard': portrait('rook', -0.24, 0.53, -0.17),
    'portrait-dusk': portrait('tamsin', 0.36, 0.76, -0.18, DUSK),
    'portrait-shade': portrait('cass', -0.18, 0.59, -0.23),
    'portrait-night': portrait('cass', -0.18, 0.59, -0.23, NIGHT),
    'stone-rake': cornerView(true),
    'stone-corner': cornerView(false),
    'paving-close': pavingView(AFTERNOON, -.94, 7),
    'paving-glint': pavingView(AFTERNOON, -.36, 9),
    'paving-lantern': pavingView(NIGHT, -.74, 5),
    'gate-close-lantern': pavingView(NIGHT, -.15, 2),
    'shift-iron-day': ironView(false),
    'shift-track': ironView(true),
    'hide-day': hide(AFTERNOON, true, 4),
    'hide-close': hide(AFTERNOON, true, 1.28),
    'hide-lantern': hide(NIGHT, true, 2.8),
    'ivy-up': async game => {
      await foliageView(false)(game);
      game.player.pitch = .89;
    },
    'stone-lantern': cornerView(true, NIGHT),
    'ivy-close': foliageView(false),
    'fern-close': foliageView(true),
    'hut-eaves': roomView('hut1', [-5.6, 6.5], [0, 0], .31, AFTERNOON),
    'cook-eaves': roomView('cookhouse', [8, 10], [0, 0], .28, AFTERNOON),
    'hut-eaves-dusk': roomView('hut1', [-5.6, 6.5], [0, 0], .31, DUSK),
    'cook-eaves-dusk': roomView('cookhouse', [8, 10], [0, 0], .28, DUSK),
    'dusk-west': async game => {
      await jump(game, DUSK);
      stand(game, FIRESIDE.x, FIRESIDE.z, -Math.PI / 2, .24);
    },
    'dawn-east': async game => {
      await jump(game, { day: DAY, phase: 'dawn', t: CONFIG.DAWN * .5 });
      stand(game, FIRESIDE.x, FIRESIDE.z, Math.PI / 2, .24);
    },
    'coat-close': game => peopleAt(game, AFTERNOON, () => {
      const [pose] = lineUp(PEOPLE_AT, PEOPLE_AT.yaw, ['tamsin'], .94, 0);
      game.peopleSystem.stage('scene', [{ ...pose, yaw: pose.yaw + .28 }]);
      stand(game, PEOPLE_AT.x, PEOPLE_AT.z, PEOPLE_AT.yaw, -.48);
    }),
    'seat-close': game => peopleAt(game, AFTERNOON, () => {
      const seat = fireSeat(0), angle = seat.turn + .85;
      const x = seat.x + Math.sin(angle) * 1.04, z = seat.z + Math.cos(angle) * 1.04;
      stand(game, x, z, yawToward(x, z, seat.x, seat.z), -.65);
      game.player.crouched = true;
    }),
    'hand-rest': game => peopleAt(game, AFTERNOON_POINT, () => {
      const [pose] = lineUp(PEOPLE_AT, PEOPLE_AT.yaw, ['sol'], .72, 0);
      game.peopleSystem.stage('scene', [{ ...pose, yaw: pose.yaw - 1.3 }]);
      stand(game, PEOPLE_AT.x, PEOPLE_AT.z, PEOPLE_AT.yaw, -.76);
      game.player.crouched = true;
    }),
    'hand-work': heldView('held-farmer', true),
    'portrait-turn': portrait('rook', 0.49),
    // Rook's talk open, the panel up, the player facing him from 1.8 m.
    // A real talkTo: it changes the run's trust with Rook and sets met.rook, which is harmless for a shot (slot 3, a throwaway run).
    'people-talk': (game) => peopleAt(game, AFTERNOON, () => {
      const rook = onStage(game, 'rook'), eye = eyeFacing(rook, TALK_FROM);
      stand(game, eye.x, eye.z, eye.yaw, 0);
      if (!game.peopleSystem.talkTo('rook')) throw new Error('the talk with rook did not open');
    }),
    // The backs of two heads from a crouch.
    'people-low': (game) => peopleAt(game, AFTERNOON, () => {
      const pair = lineUp(PEOPLE_AT, PEOPLE_AT.yaw, ['bram', 'juno'], LOW_AHEAD, LOW_GAP).map((p) => ({ ...p, yaw: PEOPLE_AT.yaw }));
      game.peopleSystem.stage('scene', pair);
      stand(game, PEOPLE_AT.x, PEOPLE_AT.z, PEOPLE_AT.yaw, LOW_PITCH);
      game.player.crouched = true;
    }),
    // All eighteen in two rows of nine (the two who arrive later too), on the cross path.
    'people-cast': (game) => peopleAt(game, AFTERNOON, () => {
      game.peopleSystem.stage('scene', lineUp(CAST_AT, CAST_AT.yaw, CAST.map((c) => c.id), 5, 1, 9, 2));
      stand(game, CAST_AT.x, CAST_AT.z, CAST_AT.yaw, 0);
    }),
    'people-dusk': trio(DUSK),
    // Someone sitting at the fire, from 2.5 m, a little above. The first at the fire who has sat down: at dusk some are
    // still on their way (their activity is the fire's already).
    'people-sit': (game) => peopleAt(game, { ...DUSK, t: 49 }, () => {
      const sitter = game.peopleSystem.poses.find((p) => p.activity === 'fire' && p.gait === 'still' && p.onStage);
      if (!sitter) throw new Error('nobody is sitting at the fire');
      const eye = eyeFacing(onStage(game, sitter.id), SITTER_FROM);
      stand(game, eye.x, eye.z, eye.yaw, -0.15);
    }),
    'people-night': trio(NIGHT),
    // A hatless head's crown (Mara lying, in the afternoon sun): from 0.9 m beyond her head, along her, looking down at it.
    'people-crown': (game) => peopleAt(game, AFTERNOON, async () => {
      const id = 'mara';
      game.peopleSystem.stage('scene', [{ id, x: CAST_AT.x, z: CAST_AT.z - 5, yaw: 0, motion: 'lie' }]);
      stand(game, CAST_AT.x, CAST_AT.z, 0, -0.3);
      for (const from = performance.now(); performance.now() - from < 4000;) await nextFrame(); // she lies down
      await frames(10);
      const f = game.peopleSystem.view.figure(id)!;
      f.root.updateMatrixWorld(true);
      const at = (n: string) => f.root.getObjectByName(n)!.matrixWorld.elements;
      const h = at('Head'), hip = at('Hips');
      const dx = h[12] - hip[12], dz = h[14] - hip[14], len = Math.hypot(dx, dz) || 1;
      const ex = h[12] + (dx / len) * 0.9, ez = h[14] + (dz / len) * 0.9;
      stand(game, ex, ez, yawToward(ex, ez, h[12], h[14]), pitchTo(h[13], 0.9));
    }),
    // The first night's scream, cut to Mara as she speaks: the player 3 m from her, facing her.
    'people-scream': (game) => peopleAt(game, NIGHT, () => {
      const line = SCENES.firstNight?.lines[1];
      if (!line) throw new Error('the first night scene, or its second line (Mara\'s first), is not written');
      const mara = onStage(game, 'mara'), eye = eyeFacing(mara, SCREAM_FROM);
      stand(game, eye.x, eye.z, eye.yaw, 0);
      return filmScene(game, { id: 'firstNight' }, line.t + 0.5);
    }),
    // R8-1: the night against today's renderer.
    'page-night-5': pageAt(NIGHT, 5),
    'page-night-15': pageAt(NIGHT, 15),
    'husk-night-10': huskAt(NIGHT, 10),
    'husk-night-20': huskAt(NIGHT, 20),
    'husk-night-10-lantern': huskAt(NIGHT, 10, true),
    'husk-night-20-lantern': huskAt(NIGHT, 20, true),
    // Task 9's far views: one corridor of the far depths, the lantern out.
    'husk-night-30': huskAt(NIGHT, 30),
    'husk-night-34': huskAt(NIGHT, 34),
    'husk-night-36': huskAt(NIGHT, 36),
    // Stage 5 Part B's no-Husk twin: husk-night-10 with the herd hidden, shot straight after it (FOLLOWS; viewTurn
    // skips it unless husk-night-10's SHOT came just before).
    'husk-night-10-twin': (game) => huskAt(NIGHT, 10, false, false)(game),
    ...track,
    // Stage 5 Part B's wind pairs (WIND_VIEWS): Rook's talk opened as people-talk opens it, the eye at FIRESIDE facing
    // CAMPFIRE (the talk turns only its pitch, toward his eyes, so the crops stay in its view); and husk-burns' scene.
    // Each -b is its -a's view kept up, read a second after it.
    'wind-talk-a': (game) => peopleAt(game, AFTERNOON, () => {
      onStage(game, 'rook');
      stand(game, FIRESIDE.x, FIRESIDE.z, yawToward(FIRESIDE.x, FIRESIDE.z, CAMPFIRE.x, CAMPFIRE.z), 0);
      if (!game.peopleSystem.talkTo('rook')) throw new Error('the talk with rook did not open');
      for (const [name, points] of Object.entries(talkCrops())) viewCrops.set(name, () => points);
    }),
    'wind-talk-b': followOn('wind-talk-b'),
    'wind-burn-a': huskBurns(NIGHT, true),
    'wind-burn-b': followOn('wind-burn-b'),
    // Task 8's previews: the story's dark at night, the burn's Husk, EMBER's gate and burrow.
    'story-dark-night': async (game) => {
      await jump(game, NIGHT);
      return filmScene(game, { id: 'found' }, DARK_AT, 0);
    },
    'husk-burns': huskBurns(NIGHT),
    'ember-gate': emberGate(EMBER),
    'ember-burrow': emberBurrow(EMBER),
    // Task 13's: the runner test's intro at its post, as the story cues it (its site the course's post).
    'story-post': async (game) => {
      await jump(game, AFTERNOON);
      return filmScene(game, { id: 'testIntro', site: { site: COURSE.post } }, POST_FACE_AT);
    },
    'story-post-course': async (game) => {
      await jump(game, AFTERNOON);
      return filmScene(game, { id: 'testIntro', site: { site: COURSE.post } }, POST_COURSE_AT);
    },
    // Task 14's: every bed sown, then every bed ripe, from the same spot by the fields; the cage's first rise.
    'fields-sown': fieldsAs('sown'),
    'fields-ripe': fieldsAs('ripe'),
    'cage-rise': async (game) => {
      await jump(game, CAGE_SHUT);
      stand(game, CAGE_AT.x, CAGE_AT.z, yawToward(CAGE_AT.x, CAGE_AT.z, 0, 0), -0.12);
      await frames(PROGRAM_FRAMES);
      programsBefore = programCount(game);
      await jump(game, CAGE_RISING);
    },
    // Stage 3 Task 14's: the maze's first minute, counted at the afternoon and back in the corridor after it all.
    'maze-programs': async (game) => {
      const WAVE: TimePoint = { day: DAY, phase: 'night', t: CONFIG.WAVE_TIMES[0] + CONFIG.SHIFT_DURATION / 2 };
      // Shot alone on a fresh page: counted at the run's first frame, so all its build made is in it, the build's warms
      // too (at the end of its task, after startRun has returned: gfx/finish), and whatever a frame then makes is not.
      await atFirstDraw(game.view, () => {
        programsBefore = programCount(game);
        programsSeen = programsOf(game);
      });
      await corridor(AFTERNOON)(game);
      await frames(PROGRAM_FRAMES);
      for (const step of [corridor(DUSK), corridor(WAVE, true)]) {
        await step(game);
        await frames(PROGRAM_FRAMES);
      }
      const far = cellCenter(cellIdx(MID + Math.ceil(MAZE_JUMP / CONFIG.CELL), CONFIG.YARD_MIN - 1));
      stand(game, far.x, far.z, 0, 0);
      await frames(PROGRAM_FRAMES);
      await corridor(WAVE, true)(game);
    },
    // Stage 3 Task 14's Step 8 check: a shut gate at night from 5 m, by lantern.
    'gate-night-5-lantern': gateShut(NIGHT),
    // Its picture checks (fix round 1): a landmark at its foot, and the longest-reaching ivy curtain, by afternoon.
    'landmark-day': async (game) => {
      await jump(game, AFTERNOON);
      const cells = game.world.landmarks.map((l) => l.cell);
      const walls = wallsAt(game.world, AFTERNOON, game.run);
      const v = landmarkView(cells, cells.map((c) => landmarkSpot(game.world, c)), walls, cellIdx(MID, CONFIG.YARD_MIN - 1));
      if (!v) throw new Error('every landmark stands in a corner');
      stand(game, v.x, v.z, v.yaw, v.pitch);
    },
    'ivy-long-day': async (game) => {
      await jump(game, AFTERNOON);
      const v = longIvyView(hangingCurtains(game), wallsAt(game.world, AFTERNOON, game.run));
      if (!v) throw new Error('no hanging curtain is on a face along a straight corridor');
      stand(game, v.x, v.z, v.yaw, v.pitch);
    },
    'core-prop-day': async (game) => {
      await jump(game, AFTERNOON);
      return coreView(game, AFTERNOON);
    },
    // Stage 3 Task 15's: the corridor's fog at a low sun, deep in a corridor, through a gate, over the walls, by day and at dawn.
    'maze-dusk': mazeDeep(DUSK, 0),
    'maze-dusk-up': mazeDeep(DUSK, DEEP_UP),
    'gate-dusk': gateOpen(DUSK),
    'gate-day': gateOpen(AFTERNOON_POINT),
    'yard-dusk-tops': async (game) => {
      await jump(game, DUSK);
      stand(game, CAST_AT.x, CAST_AT.z, 0, TOPS_UP);
    },
    'corridor-ns-noon': nsView({ day: DAY, phase: 'day', t: CONFIG.DAY * 0.5 }),
    'corridor-ns-morning': nsView({ day: DAY, phase: 'day', t: CONFIG.DAY * 0.1 }),
    'rescue-dawn-30': rescueDawn(0.3),
    'rescue-dawn-70': rescueDawn(0.7),
    'corridor-dusk-deep': corridorDeep(DUSK),
    // Stage 5 Part C's (PART_C_VIEWS): the story's pieces in close-up at their beats' sites, the ending at three more moments.
    'story-stone': (game) => closeUp(game, 'story-stone'),
    'story-slab': (game) => closeUp(game, 'story-slab'),
    'story-trap-burnt': (game) => closeUp(game, 'story-trap-burnt'),
    'story-socket': (game) => closeUp(game, 'story-socket'),
    'story-socket-filled': (game) => closeUp(game, 'story-socket-filled'),
    'story-timber': (game) => closeUp(game, 'story-timber'),
    'ending-out': (game) => endingAt(game, PART_C_AT['ending-out']),
    'ending-back': (game) => endingAt(game, PART_C_AT['ending-back']),
    'ending-sky': (game) => endingAt(game, PART_C_AT['ending-sky']),
    // Its compile check (RN-2): every first show the story has, one step each (PROGRAM_STEPS), the programs each made noted under it.
    'story-programs': async (game) => {
      // Shot alone on a fresh page, counted at the run's first frame as maze-programs is (the build's warms are in it).
      await atFirstDraw(game.view, () => {
        programsBefore = programCount(game);
        programsSeen = programsOf(game);
      });
      const steps: ProgramStepReading[] = (programSteps = []);
      let seen = programsSeen!.programs;
      /** The step's frames drawn, and the programs made since the last mark put under its name. */
      const mark = async (step: ProgramStep): Promise<void> => {
        await frames(PROGRAM_FRAMES);
        const now = programsOf(game).programs;
        steps.push({ step, added: addedPrograms(seen, now) });
        seen = now;
      };
      const failed = (step: ProgramStep, e: unknown): void => {
        steps.push({ step, added: [], failed: e instanceof Error ? e.message : String(e) });
        console.warn(`[shiftwall] story-programs: the step "${step}" did not play`, e);
      };
      const all = views();
      const wall = rootWalls(game.world)[0], flags = game.people.story.flags;
      const own: Record<(typeof PROGRAM_OWN)[number], View> = {
        night: corridor(NIGHT),
        lantern: corridor(NIGHT, true),
        found: async () => {
          await jump(game, AFTERNOON);
          return filmScene(game, { id: 'found' }, WAKE_AT);
        },
        break: breakView,
        ending: () => endingAt(game, PART_C_AT['ending-sky']),
      };
      const follows: Record<(typeof PROGRAM_FOLLOWS)[number], () => void | Promise<void>> = {
        'roots-burning': () => {
          if (!game.breaks.ignite(wall.id)) throw new Error('the root wall would not light');
        },
        'roots-burnt': () => until(() => Object.hasOwn(flags, burntFlag(wall.id)), BURN_WAIT_MS, 'the root wall did not burn out'),
        shot: () => standShot(game),
      };
      const viewOf = (step: ProgramStep): View => {
        if (step in PROGRAM_SIGHTS) return all[PROGRAM_SIGHTS[step as keyof typeof PROGRAM_SIGHTS]];
        if (step in PROGRAM_CLOSE_UPS) return () => closeUp(game, PROGRAM_CLOSE_UPS[step as keyof typeof PROGRAM_CLOSE_UPS]);
        return own[step as (typeof PROGRAM_OWN)[number]];
      };
      /** The step shown now, kept up for a step that follows on it and for the picture; let go before the next is shown. */
      let held: (() => Promise<void>) | null = null;
      const letGo = async (): Promise<void> => {
        const undo = held;
        held = null;
        game.peopleSystem.stage('scene', null); // the shot's walker, if one was staged
        await undo?.();
      };
      for (const step of PROGRAM_STEPS) {
        try {
          if ((PROGRAM_FOLLOWS as readonly ProgramStep[]).includes(step)) {
            if (!held) throw new Error('the step it follows on is not up'); // nothing is done to a step that did not play: its undo is not there to take it back
            await follows[step as (typeof PROGRAM_FOLLOWS)[number]]();
          } else {
            await letGo();
            const undo = await viewOf(step)(game);
            held = async () => void (await undo?.());
          }
          await mark(step);
        } catch (e) {
          failed(step, e);
        }
      }
      return letGo;
    },
    // The guide's (GUIDE_VIEWS): the Today card and its trail by day in the Yard, at dusk out in the maze, and by night.
    'guide-day': guideWood(GUIDE_AT['guide-day']),
    'guide-dusk': guideHome(GUIDE_AT['guide-dusk']),
    'guide-night': guideWood(GUIDE_AT['guide-night']),
    // The third-person views (TP_VIEWS): your body on screen, each skipped unless the page asked for third person.
    'tp-wall': thirdOnly(asked, tpWall),
    'tp-orbit': thirdOnly(asked, tpOrbit),
    // The redesign's sights (SIGHT_VIEWS), then those beyond the door (BEYOND_VIEWS); the movies' frames among them last.
    'husk-rag': sight(NIGHT, (game) => {
      const cell = cellIdx(MID, CONFIG.YARD_MIN - 1), from = cellCenter(cell);
      const yaw = corridorYaw(wallsAt(game.world, NIGHT, game.run), cell, 'S');
      stand(game, from.x, from.z, yaw, RAG_PITCH);
      const ids = RAG_HUSKS.map(([owner, m, side]) => {
        const id = standHuskOf(owner), at = offset(from, yaw, m, side);
        game.night.stand(id, { ...at, yaw: yawToward(at.x, at.z, from.x, from.z) }, standLook(id));
        return id;
      });
      game.night.lanternOn = true;
      return async () => {
        for (const id of ids) game.night.stand(id, null);
        await untilSunk(game);
      };
    }),
    'roots-grown': rootsView(false),
    'roots-burnt': rootsView(true),
    'box-shut': sight(AFTERNOON, (game) => look(game, boxEye())),
    'box-wide': sight(AFTERNOON, (game) => {
      const eye = boxEye(true), { spot } = boxSite();
      look(game, eye);
      beside(game, 'mara', offset(spot, spot.yaw, BOX_MARA.fwd, BOX_MARA.right), eye);
    }),
    'truck-broken': truckView(false),
    'truck-fixed': truckView(true),
    'part-wheel': partView('wheel'),
    'part-battery': partView('battery'),
    // The stores' landing on a day like any other and on a wreck day, the clock alone between them (base life sets the crates down).
    'landing-rest': sight(LANDING_POINTS.rest, (game) => look(game, landingEye())),
    'landing-wreck': sight(LANDING_POINTS.wreck, (game) => look(game, landingEye())),
    // Kit's route from the first mark and from a few up, the next mark lit: she remembers, her chalk already told (no toast).
    'route-foot': routeView(ROUTE_HELD['route-foot']),
    'route-up': routeView(ROUTE_HELD['route-up']),
    // Beta stage 05: the top, the ladder's fixes, a stack.
    'climb-top': sight(AFTERNOON_POINT, async (game) => {
      await climbOver(game);
      const foot = kitRoute().foot;
      Object.assign(game.player, { yaw: foot.yaw + Math.PI / 2, pitch: TOP_PITCH }); // along the wall, the maze to the left
      for (let i = 0; i < 4; i++) await nextFrame(); // the notes made and shown
      return () => offTop(game);
    }),
    'ladder-raised': ladderView(1, LADDER_HELD['ladder-raised']),
    'ladder-spikes': ladderView(2, LADDER_HELD['ladder-spikes']),
    'ladder-air': ladderView(3, LADDER_HELD['ladder-air']),
    'stack-tall': sight(AFTERNOON_POINT, (game) => {
      const stacks = game.story.climb.stacks, foot = kitRoute().foot, cell = worldToCell(foot.x, foot.z + 2 * CONFIG.CELL);
      const stack = { cell, n: STACK_SHOWN };
      stacks.push(stack);
      const at = cellCenter(cell);
      look(game, eyeOn(at.x + STACK_BACK, at.z + STACK_BACK, at.x, at.z, 0.35));
      return () => {
        const i = stacks.indexOf(stack);
        if (i >= 0) stacks.splice(i, 1);
      };
    }),
    // Sol remembers, his note already read (no toast over the picture): the root weeps (beats/sap).
    'sap-root': sight(AFTERNOON, (game) => {
      setFlag(game.people, mission('memsol'), DAY);
      setFlag(game.people, F.solNote, DAY);
      const at = sapEye();
      look(game, at.eye);
      beside(game, 'sol', at.beside, at.eye);
    }),
    'glow-night': glowView(false),
    'glow-night-lantern': glowView(true),
    'burrow-start': belowView(NIGHT, 'start'),
    'burrow-start-day': belowView(AFTERNOON, 'start'),
    'burrow-sleeper': belowView(AFTERNOON, 'sleeper'), // by day: the beds are empty at night (beta spec §8.4)
    'burrow-heart': belowView(NIGHT, 'heart'),
    // Beta stage 09: out in the grey zone.
    'grey-out': greyView('hole', (game) => void (game.player.pitch = 0.04)),
    'grey-wall': greyView('hole', (game) => stand(game, GREY_ORIGIN.x + 3, GREY_ORIGIN.z - 10, Math.PI + 0.15, 0.18)),
    'grey-door': greyView('door', (game) => stand(game, GREY_ORIGIN.x + 1.5, GREY_ORIGIN.z - 6, Math.PI + 0.1, 0.04)),
    'grey-shut': greyView('hole', (game) => stand(game, GREY_ORIGIN.x + 6, GREY_ORIGIN.z - 45, Math.PI + 0.1, 0.12), true),
    'grey-jump': greyWorldView('jump'),
    'grey-rally': greyWorldView('rally'),
    'grey-pal': greyWorldView('pal'),
    'grey-signal': greyWorldView('signal'),
    'grey-untitled': greyWorldView('untitled'),
    'grey-maze': greyWorldView('maze'),
    'exit-stand': exitStandView(0),
    'exit-stand-near': exitStandView(STAND_NEAR),
    ...(Object.fromEntries((Object.keys(SIGHT_FILMS) as SightFilm[]).map((view) => [view, filmed(view)])) as Record<SightFilm, View>),
    // The duty board's words and the Chart House map (BOARD_VIEWS, main's base detail part 2).
    'board-near': facing('dutyBoard', 0, 2.5, 0),
    'board-far': facing('dutyBoard', 0, 15, 0.03),
    'chart-map': facing('chartHouse', 2.6, 4, 0),
    // The tools in hand (HELD_VIEWS): the farmer's hoe by day, the ringer's rope at the dusk bell.
    'held-farmer': heldView('held-farmer'),
    'held-ringer': heldView('held-ringer'),
    // Part 4's movement (MOVE_VIEWS): the cook at her sill by the serving spot (first person, as the held views), then
    // you carrying a bowl and you sprinting down the cross path, each skipped unless the page asked for third person.
    'held-cook': heldView('held-cook'),
    'carry-you': thirdOnly(asked, carryYou),
    'dust-run': thirdOnly(asked, dustRun),
    // Part 5's farm (FARM_VIEWS): the fields at each stage, the goats, the store's baskets and the serving table's bowls.
    'crops-ripe': cropsAs('ripe'),
    'crops-sown': cropsAs('sown'),
    'crops-cut': cropsAs('cut'),
    goats: goatsView,
    'goat-walk': goatClose('walk'),
    'goat-graze': goatClose('graze'),
    'goat-idle': goatClose('idle'),
    'store-food': storeFood,
    // Part 6a's houses (HOUSE_VIEWS).
    'house-day': houseOut(AFTERNOON_POINT),
    'house-night': houseOut(NIGHT_POINT),
    'house-bed': houseOut(BED_POINT),
    // Clear the sweep of the inward-opening door, even when a shot catches it partway open.
    'room-hut': roomView('hut2', [-.85, .6], [1.4, -1.6], -.18, AFTERNOON_POINT),
    'room-hut-dusk': roomView('hut2', [-.85, .6], [1.4, -1.6], -.18, DUSK_POINT),
    'room-cook': roomView('cookhouse', [-4.9, 3.0], [4.6, -0.4], -0.1, AFTERNOON_POINT),
    'room-workshop': roomView('workshop', [-4.6, 3.3], [1.5, -3.6], -0.12, AFTERNOON_POINT),
    'room-healer': roomView('healer', [-4.0, 2.5], [2.6, -2.2], -0.12, AFTERNOON_POINT),
    'room-chart': roomView('chartHouse', [4.0, 2.4], [-3.6, -0.3], -0.12, AFTERNOON_POINT),
    'room-tower': roomView('bellTower', [1.3, 1.35], [0.2, -1.1], 0.3, AFTERNOON_POINT),
    'door-third': thirdOnly(asked, doorThird),
    // Part 6b's people in the houses (LIFE_VIEWS).
    'life-sleep': lifeView('hut1', [0.75, 1.65], [-0.5, -0.9], -0.42, () => LIFE_SLEEP, ['rook', 'pell', 'kit']),
    'life-cook': lifeView('cookhouse', [0.1, 1.5], [3.1, -1.4], -0.3, lifeCook, ['tamsin']),
    'cook-door': roomView('cookhouse', [0, 3.58], [1.42, -1.18], -.16, AFTERNOON_POINT),
    'cook-prep': lifeView('cookhouse', [1.04, -1.11], [2.72, -2.08], -.31, lifeCook, ['tamsin']),
    'cook-hands': lifeView('cookhouse', [4.4, -1.23], [2.72, -2.08], -.31, lifeCook, ['tamsin']),
    'empty-cook': roomView('cookhouse', [0, 3.58], [1.42, -1.18], -.16, BREAKFAST),
    'empty-healer': roomView('healer', [-3.12, 2.37], [2.68, -1.31], -.14, BREAKFAST),
    'empty-workshop': roomView('workshop', [-3.95, 2.63], [1.5, -3.6], -.12, BREAKFAST),
    'yard-fire': roomView('campfire', [-2.95, 4.7], [0, 0], -.21, AFTERNOON_POINT),
    'board-near-dusk': facing('dutyBoard', 0, 2.5, 0, DUSK_POINT),
    'board-far-dusk': facing('dutyBoard', 0, 15, .03, DUSK_POINT),
    'chart-map-dusk': facing('chartHouse', 2.6, 4, 0, DUSK_POINT),
    'cook-hearth': roomView('cookhouse', [2.2, 1.44], [4.44, 0], -.29, AFTERNOON_POINT),
    'yard-huts': roomView('hut1', [-11, 15], [12, -8], .054, AFTERNOON_POINT),
    'yard-shelter': roomView('shelter', [2.8, 6.7], [0, 0], -.04, AFTERNOON_POINT),
    'room-map-detail': roomView('chartHouse', [.86, 1.27], [.45, -.32], -.56, AFTERNOON_POINT),
    'yard-kitchen': roomView('cookhouse', [-7, 15], [0, 0], .055, AFTERNOON_POINT),
    'yard-kitchen-dusk': roomView('cookhouse', [-7, 15], [0, 0], .055, DUSK_POINT),
    'yard-workshop': roomView('workshop', [-6, 16], [0, 0], .055, AFTERNOON_POINT),
    'yard-workshop-dusk': roomView('workshop', [-6, 16], [0, 0], .055, DUSK_POINT),
    'yard-clinic': roomView('healer', [6, 14], [0, 0], .055, AFTERNOON_POINT),
    'yard-clinic-dusk': roomView('healer', [6, 14], [0, 0], .055, DUSK_POINT),
    'yard-tower': roomView('bellTower', [-5, 12], [0, 0], .21, AFTERNOON_POINT),
    'yard-tower-dusk': roomView('bellTower', [-5, 12], [0, 0], .21, DUSK_POINT),
    'yard-map': roomView('chartHouse', [6, 14], [0, 0], .055, AFTERNOON_POINT),
    'yard-map-dusk': roomView('chartHouse', [6, 14], [0, 0], .055, DUSK_POINT),
    'yard-dusk': roomView('hut1', [-11, 15], [12, -8], .054, DUSK_POINT),
    'bunk-1': roomView('hut1', [.35, 1.76], [-.41, -1.08], -.28, AFTERNOON_POINT),
    'bunk-2': roomView('hut2', [.35, 1.76], [-.41, -1.08], -.28, AFTERNOON_POINT),
    'bunk-3': roomView('hut3', [.35, 1.76], [-.41, -1.08], -.28, AFTERNOON_POINT),
    'bunk-4': roomView('hut4', [.35, 1.76], [-.41, -1.08], -.28, AFTERNOON_POINT),
    'bunk-5': roomView('hut5', [.35, 1.76], [-.41, -1.08], -.28, AFTERNOON_POINT),
    'bunk-6': roomView('hut6', [.35, 1.76], [-.41, -1.08], -.28, AFTERNOON_POINT),
    'yard-block': yardDisplay('block', false),
    'yard-block-empty': yardDisplay('block', true),
    'yard-case': yardDisplay('case', false),
    'yard-case-empty': yardDisplay('case', true),
    'yard-case-broken': yardDisplay('case', false, true),
    'yard-case-broken-empty': yardDisplay('case', true, true),
    'life-stir': lifeView('cookhouse', [1.94, 1.33], [3.85, -.48], -.38, () => STATION_TIMES.stir, ['tamsin']),
    'life-serve': lifeView('cookhouse', [1.45, -1.05], [-.05, .31], -.31, () => STATION_TIMES.serve, ['tamsin']),
    'life-saw': lifeView('workshop', [-1.09, -1.11], [-2.45, .52], -.35, () => STATION_TIMES.saw, ['hollis']),
    'life-wheel': lifeView('workshop', [1.83, 3.28], [3.18, 1.43], -.36, () => STATION_TIMES.wheel, ['hollis']),
    'life-patient': patientView,
    'life-listen': jobPortrait('dace', STATION_TIMES.listen, -.8, -.21, true),
    'life-inspect': jobPortrait('lio', STATION_TIMES.inspect, 1.05, 2.11),
    'life-healer': lifeView('healer', [0.6, 2.2], [-2.4, -0.8], -0.22, () => LIFE_HEALER, ['mara']),
    'life-workshop': lifeView('workshop', [4.2, 2.9], [-1.2, -1.2], -0.2, () => LIFE_WORKSHOP, ['hollis']),
    'life-bell': lifeView('bellTower', [1.2, 1.4], [-0.3, -0.5], 0.05, () => LIFE_BELL, ['kit']),
  };
}

// --- Part 6a's walk-in houses (HOUSE_VIEWS) ------------------------------------------------------------------------

/** The night after bed time (people/routine 690 s; night starts at 660): the huts' curtains drawn, their lamps still glowing. */
const BED_POINT: TimePoint = { day: DAY, phase: 'night', t: 45 };
/** The hut the house views look at: Mara's, on the east row. */
const HOUSE_HUT = 'hut2';
const propById = (id: string): BaseProp => {
  const p = BASE_PROPS.find((q) => q.id === id);
  if (!p) throw new Error(`no prop ${id}`);
  return p;
};

/** A hut from outside at `tp`: 6.5 m out from its front, a little to the left of its door, its window and door in view. */
const houseOut = (tp: TimePoint): View => async (game) => {
  await jump(game, tp);
  const p = propById(HOUSE_HUT), at = toWorld(p, -2.6, p.d / 2 + 6.5), face = toWorld(p, 0.2, p.d / 2);
  stand(game, at.x, at.z, yawToward(at.x, at.z, face.x, face.z), 0.06);
};

/**
 * Inside house `id` at `tp`: standing at `from` (in its frame: x along its front, z out of it) looking toward `to`, once
 * the props file is in and the rooms are furnished (render/base/houseView furnish), so its things show.
 */
const roomView = (id: string, from: readonly [number, number], to: readonly [number, number], pitch: number, tp: TimePoint): View => async (game) => {
  await jump(game, tp);
  const p = propById(id), at = toWorld(p, from[0], from[1]), look = toWorld(p, to[0], to[1]);
  stand(game, at.x, at.z, yawToward(at.x, at.z, look.x, look.z), pitch);
  await until(() => game.houses.placeholders !== null, HELD_WAIT_MS, 'the props file never came in, so the rooms were never furnished');
};

// --- Part 6b's people in the houses (LIFE_VIEWS) ------------------------------------------------------------------

/** At people/routine's BED_BY, 100 s into the night: everyone asleep, the hut's lamp not yet out (render/base/pure/roomLight HUT_LATE). */
const LIFE_SLEEP: TimePoint = { day: DAY, phase: 'night', t: 100 };
/** Mid-morning, everyone at their work: Mara's round at the healer's, Hollis's in the workshop. */
const LIFE_HEALER: TimePoint = { day: DAY, phase: 'day', t: 250 };
const LIFE_WORKSHOP: TimePoint = { day: DAY, phase: 'day', t: 255 };
/** Dusk's second toll: Kit at the rope in the tower's ground room (people/work BELL_TOLLS). */
const LIFE_BELL: TimePoint = { day: DAY, phase: 'dusk', t: 3 };

/** Bench seed, measured during real rounds. Rook occupies the end cot on day five. */
const atWork = (t: number, day = 1): TimePoint => ({ day, phase: 'day', t });
export const STATION_TIMES = {
  stir: atWork(215.0), serve: atWork(227.55), saw: atWork(211.93), wheel: atWork(226.27),
  checkCot: atWork(195.14, 5), listen: atWork(200.4), inspect: atWork(234.12),
};
/** Day jumps trigger the story's staging and roster cuts. Sample the pair independently,
 * giving both the figure and blanket renderers the same routine while the run stays on day one. */
export function showCotRound(game: Game): () => void {
  const sim = new PeopleSim(game.seed);
  sim.step(STATION_TIMES.checkCot, 0, game.player);
  const pair = sim.poses.filter(p => p.id === 'mara' || p.id === 'rook');
  const house = WALKIN_HOUSES.findIndex(h => h.id === 'healer');
  if (pair.length !== 2 || !pair.every(p => roomAt(p.x, p.z) === house && p.gait === 'still'
    && (p.id === 'rook' ? p.activity === 'hurt' : p.task === 'tend'))) throw new Error('no bedside round at this seed');
  const others = (p: { id: NpcId }) => p.id !== 'rook' && p.id !== 'mara';
  const view = game.peopleSystem.view, houses = game.houses;
  const figures = view.update, rooms = houses.update;
  view.update = (poses, ...args) => figures.call(view, [...poses.filter(others), ...pair], ...args);
  houses.update = frame => rooms.call(houses, { ...frame, people: [...frame.people.filter(others), ...pair] });
  return () => { view.update = figures; houses.update = rooms; };
}
const patientView: View = heldAt(atWork(STATION_TIMES.checkCot.t), tp => async game => {
  await roomView('healer', [.97, -1.9], [3.41, -1.53], -.32, tp)(game);
  const restore = showCotRound(game);
  try {
    await frames(PROGRAM_FRAMES);
    return async () => restore();
  } catch (error) {
    restore();
    throw error;
  }
});
const jobPortrait = (id: NpcId, tp: TimePoint, dx: number, dz: number, crouch = false): View => heldAt(tp, () => async game => {
  await jump(game, tp);
  await frames(PROGRAM_FRAMES);
  const p = onStage(game, id), x = p.x + dx, z = p.z + dz;
  const was = game.player.crouched;
  stand(game, x, z, yawToward(x, z, p.x, p.z), crouch ? .33 : -.19);
  if (crouch) game.player.crouched = true;
  return async () => { game.player.crouched = was; };
});

/** Only replace the two fields read by the prop builder. Never run a story interaction for a photo. */
const yardDisplay = (which: 'case' | 'block', empty: boolean, broken = false): View => heldAt(AFTERNOON_POINT, tp => async game => {
  await jump(game, tp);
  const lift = game.story.lift, { axes, glassBroken } = lift;
  const { x, z } = which === 'case' ? CASE_SPOT : AXE_SPOT;
  const cx = x + .58, cz = z + (which === 'case' ? -1.8 : 1.85);
  stand(game, cx, cz, yawToward(cx, cz, x, z), which === 'case' ? -.21 : -.57);
  lift.axes = empty ? [which === 'case' ? 'cass' : 'bram'] : [];
  lift.glassBroken = broken;
  return async () => { lift.axes = axes; lift.glassBroken = glassBroken; };
});

/** The cook chopping at her board, mid-morning (people/work kitchen): her first knife stroke landing on a held clock. */
const lifeCook = (seed: number): TimePoint => {
  const tp = workMoment(seed, 'tamsin', 'pound', 'cookhouse', { day: DAY, phase: 'day', t: 200 }, 240, TASK_BEATS.pound[0]);
  if (tp === null) throw new Error('Tamsin never chops at her board in the morning');
  return tp;
};

/**
 * Inside house `id` at the moment `when` gives for the run's seed, on a held clock (heldAt), as roomView stands you,
 * once each of `who` is in that house's room where the routine puts them (core/baseLayout roomAt), so a picture never
 * shows an empty room by mistake.
 */
const lifeView = (
  id: string, from: readonly [number, number], to: readonly [number, number], pitch: number, when: (seed: number) => TimePoint, who: readonly NpcId[],
): View => async (game) => {
  const tp = when(game.seed);
  return heldAt(tp, () => async (g) => {
    await roomView(id, from, to, pitch, tp)(g);
    const house = WALKIN_HOUSES.findIndex((h) => h.id === id);
    await until(() => who.every((w) => {
      const p = g.peopleSystem.poses.find((q) => q.id === w);
      return p !== undefined && roomAt(p.x, p.z) === house;
    }), HELD_WAIT_MS, `${who.join(', ')} not all in ${id}`);
    await frames(PROGRAM_FRAMES);
  })(game);
};

/**
 * door-third: you walking up to a hut's door by afternoon, 2.6 m out, the orbit a little to your left: the door swings
 * in as you come within 2 m of it (render/base/doors). Each frame read checks you are walking and the door is opening.
 */
const doorThird: View = (game) => {
  const p = propById(HOUSE_HUT), at = toWorld(p, 0, p.d / 2 + 2.6), door = toWorld(p, 0, p.d / 2);
  const go: GoAt = { x: at.x, z: at.z, yaw: yawToward(at.x, at.z, door.x, door.z), pitch: 0.05, orbit: 0.55, sprint: false };
  const leaf = WALKIN_HOUSES.findIndex((h) => h.id === HOUSE_HUT);
  return goView(game, go, async () => {}, (ms) => {
    going(game, ms);
    if (game.houses.doors.swingOf(leaf) <= 0) throw new Error('the hut\'s door had not begun to open as the frame was read');
  });
};

/** How long a held view waits for its tool to show (the props file after the page's first frame, and its compile), in ms. */
const HELD_WAIT_MS = 20_000;

/**
 * A held view (HELD_VIEWS, and held-cook): its moment (workMoment) on a held clock, the eye where heldEye puts it, then
 * frames until the props file is in (HeldThings.mesh) and its compile has let the tools go (holding), then until the tool
 * (the farmer's) or the rope (the ringer's) shows, and PROGRAM_FRAMES more. A tool the file holds no model of (the cook's ladle until Tripo makes it) is drawn in no hand
 * (R34): its view does not wait for it, and the hands work empty. A throw names what was missing.
 */
const heldView = (name: WorkView, detail = false): View => async (game) => {
  const at = HELD_AT[name];
  const tp = workMoment(game.seed, at.who, at.task, at.place, at.from, at.span, at.beat);
  if (tp === null) throw new Error(`${at.who} is not at ${at.task} at the ${at.place} within ${at.span} s of ${JSON.stringify(at.from)}`);
  return heldAt(tp, () => (g) => peopleAt(g, tp, async () => {
    const who = onStage(g, at.who);
    const eye = heldEye(name, who);
    if (detail) {
      const x = who.x + Math.sin(who.yaw) * at.reach, z = who.z - Math.cos(who.yaw) * at.reach;
      eye.x = x + .58 * Math.sin(who.yaw + 1.02);
      eye.z = z - .58 * Math.cos(who.yaw + 1.02);
      eye.yaw = yawToward(eye.x, eye.z, x, z);
      eye.pitch = Math.atan2(.77 - CONFIG.CROUCH.eye, .58);
    }
    stand(g, eye.x, eye.z, eye.yaw, eye.pitch);
    g.player.crouched = at.crouch;
    const rope = at.task === 'ring', held = g.heldThings, slot = rope ? held.ropeSlot : castIndex(at.who);
    const tool = rope ? null : heldByPerson({ task: at.task, place: at.place, activity: 'work', gait: 'still' });
    await until(() => held.mesh !== null && !held.holding, HELD_WAIT_MS, 'the props file never came in, or its compile never let the tools go');
    if (rope || (tool !== null && held.has(tool))) {
      await until(() => held.showing(slot), HELD_WAIT_MS, `${rope ? 'the rope' : 'the tool'} never showed in ${at.who}'s hand`);
    }
    await frames(PROGRAM_FRAMES);
  }))(game);
};

/**
 * A view in the afternoon standing `back` m out from the front face of the prop `id`, at `along` m along it, looking
 * square at that point of the face with `pitch` (BOARD_VIEWS).
 */
const facing = (id: string, along: number, back: number, pitch: number, tp = AFTERNOON_POINT): View => async (game) => {
  await jump(game, tp);
  const p = BASE_PROPS.find((q) => q.id === id)!;
  const at = toWorld(p, along, p.d / 2 + back), face = toWorld(p, along, p.d / 2);
  stand(game, at.x, at.z, yawToward(at.x, at.z, face.x, face.z), pitch);
};

/**
 * Reads the frame on the canvas: its luma, its centre half's, and the draw calls it took (renderer.info counts a whole
 * frame, every pass in it: gfx/finish). Call it in the frame's own task, before the browser clears the buffer.
 */
function frameReader(game: Game, canvas: HTMLCanvasElement): () => ShotReading {
  const small = Object.assign(canvas.ownerDocument.createElement('canvas'), { width: LUMA_W, height: LUMA_H });
  const ctx = small.getContext('2d', { willReadFrequently: true });
  const crop = Object.assign(canvas.ownerDocument.createElement('canvas'), { width: CROP_MAX, height: CROP_MAX });
  const cropCtx = crop.getContext('2d', { willReadFrequently: true });
  if (!ctx || !cropCtx) throw new Error('no 2D canvas to read the luma with');
  let pieceMask: PieceMask | null = null;
  /** The view's crops: each one's box of the canvas as the camera stood for this frame, drawn down to CROP_MAX at most. */
  const crops = (): Record<string, CropReading> | undefined => {
    if (viewCrops.size === 0) return undefined;
    const camera = game.view.camera;
    const vp = camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse).elements;
    const out: Record<string, CropReading> = {};
    for (const [name, points] of viewCrops) {
      const box = pixelBox(points(), vp, canvas.width, canvas.height);
      if (!box) throw new Error(`the crop ${name} is not in the frame`);
      const w = Math.min(box.w, CROP_MAX), h = Math.min(box.h, CROP_MAX);
      cropCtx.clearRect(0, 0, CROP_MAX, CROP_MAX);
      cropCtx.drawImage(canvas, box.x, box.y, box.w, box.h, 0, 0, w, h);
      const { data } = cropCtx.getImageData(0, 0, w, h);
      const disc = discCrops.has(name) ? discOf(points(), vp, canvas.width, canvas.height) : null;
      const sx = w / box.w, sy = h / box.h; // the crop as drawn down, against the canvas
      const pixels = disc ? inDisc(data, w, h, { cx: (disc.cx - box.x) * sx, cy: (disc.cy - box.y) * sy, rx: disc.rx * sx, ry: disc.ry * sy }) : data;
      out[name] = { ...lumaOf(pixels), rgb: rgbOf(pixels), box };
    }
    return out;
  };
  return () => {
    viewGuard?.();
    ctx.drawImage(canvas, 0, 0, LUMA_W, LUMA_H);
    const { data } = ctx.getImageData(0, 0, LUMA_W, LUMA_H);
    const luma = lumaOf(data);
    const reading: ShotReading = { ...luma, centre: centreLuma(data, LUMA_W, LUMA_H), calls: game.view.renderer.info.render.calls, tris: game.view.renderer.info.render.triangles, reads: reads(luma) };
    if (programsBefore !== null) reading.programs = { before: programsBefore, after: programCount(game) };
    if (reading.programs && programsSeen) {
      reading.programs.drawn = programsSeen.drawn;
      reading.programs.added = addedPrograms(programsSeen.programs, programsOf(game).programs);
    }
    if (reading.programs && programSteps) reading.programs.steps = programSteps;
    if (viewAt) {
      const clock = game.clock.timePoint(), why = clockOff(viewAt, clock);
      if (why) throw new Error(why);
      reading.clock = clock;
    }
    if (viewMask) { // after the frame's counts: the mask's own draw is not the frame's
      const r = game.view.renderer;
      pieceMask ??= new PieceMask(r);
      const mask = pieceMask.read(game.view.scene, game.view.camera, viewMask());
      reading.masked = maskedLuma(data, LUMA_W, LUMA_H, mask, r.domElement.width, r.domElement.height);
    }
    const c = crops();
    return c ? { ...reading, crops: c } : reading;
  };
}

/**
 * Once every texture asked for so far is painted and in (Surfaces.settled; the frames go on being drawn meanwhile, so
 * the pacer can hand the bytes over), SETTLE_MS and SETTLE_FRAMES of frames, then the reading of the last; for a view
 * with crops, then PULSE_MS more of frames, each read, and the reading of the last with the crops' period means
 * (periodMean). The run's frame was drawn in an animation-frame callback asked for before this one (Game asks for its
 * next at the top of each), so it is on the canvas here. A follower on its leader's view kept up (`from`, its leader's
 * SHOT reading's time) does not settle: its first frame is read WIND_GAP_MS after `from` (or, if the leader's picture
 * took longer, at once), and the reading carries how long after (sinceLeader). Marks when its last frame was read (readAt).
 */
async function settle(read: () => ShotReading, from: number | null = null): Promise<ShotReading> {
  await sessionSurfaces().settled();
  if (from === null) {
    const start = performance.now();
    for (let n = 1; ; n++) {
      await nextFrame();
      if (n >= SETTLE_FRAMES && performance.now() - start >= SETTLE_MS) break;
    }
  } else {
    do await nextFrame(); while (performance.now() - from < WIND_GAP_MS);
  }
  const since = from === null ? null : Math.round(performance.now() - from);
  const first = read();
  let out = first;
  if (first.crops) {
    const seen = [first];
    for (const at = performance.now(); performance.now() - at < PULSE_MS;) {
      await nextFrame();
      seen.push(read());
    }
    out = { ...seen[seen.length - 1], period: periodMean(seen) };
  }
  readAt = performance.now();
  return since === null ? out : { ...out, sinceLeader: since };
}

/** Logs the view's SHOT line and waits for the script to take its picture. */
function taken(name: string, luma: ShotReading): Promise<void> {
  const win = window as unknown as ShotsWindow;
  return new Promise((done) => {
    win.__shotTaken = () => {
      win.__shotTaken = undefined;
      done();
    };
    console.log(`SHOT ${name} ${JSON.stringify(luma)}`);
  });
}

/** The views counted at the run's first frame (atFirstDraw), each shot alone on a fresh page: no frame may pass before them. */
export const AT_FIRST_FRAME: ReadonlySet<ShotName> = new Set<ShotName>(['maze-programs', 'story-programs']);

/**
 * Readies a run that has just been started for pictures: the opening and the first night's scene are marked seen, so
 * no story scene films over the views; God mode is on, so no Husk ends the run; and the touch controls the page plays
 * with (for want of a pointer lock) are hidden.
 */
function prepare(game: Game, canvas: HTMLCanvasElement): void {
  for (const id of ['trailer', 'night1'] as const) completeMission(game.people, id, DAY);
  game.night.god = true;
  const style = canvas.ownerDocument.createElement('style');
  style.textContent = '.touch { display: none !important; }';
  canvas.ownerDocument.head.append(style);
}

/**
 * Shoots the `wanted` views on a run that has just been started (call it straight after `startRun`, before the run's
 * first frame), readied by prepare. It logs `SHOTS planned <n>`, the views it will shoot (the leaders of those asked for
 * included), before the first. A view that cannot be reached is skipped (`SHOT-SKIPPED <name> <why>`) and the
 * rest are shot; it ends with `SHOTS done`, or `SHOTS failed <why>` when the run cannot be set up or a view cannot be
 * undone once shot.
 */
export async function runShots(game: Game, canvas: HTMLCanvasElement, wanted: readonly ShotName[] = SHOTS): Promise<void> {
  try {
    prepare(game, canvas);
    const q = new URLSearchParams(location.search), isProp = (v: string | null): v is ToolId => TOOL_IDS.some((id) => id === v);
    const hold = q.get('hold'), carry = q.get('carry'); // a model's grip in the held and carry views (HeldThings.devHold)
    if (isProp(hold)) game.heldThings.devHold = hold;
    if (isProp(carry)) game.heldThings.devCarry = carry;
    const read = frameReader(game, canvas), all = views();
    let opened = false;
    let last: ShotName | null = null;
    /** A view kept up for its follower and let go before another view, or at the end (Handover), whose undo threw. */
    const spoilt = (e: unknown): Error => new RunSpoilt(`the view kept up for its follower could not be undone: ${oneLine(e)}`);
    const shoot = async (name: ShotName): Promise<void> => {
      // The test begun and the opening black lifted before the first view that is not counted at the run's first frame:
      // under the black no step of play runs, so a view that waits on the story's step (the way down, a climb) never got one.
      if (!opened && !AT_FIRST_FRAME.has(name)) {
        await pastOpening(game);
        opened = true;
      }
      await handover.letGo(name, spoilt);
      viewCrops.clear();
      discCrops.clear();
      programsBefore = null;
      programsSeen = null;
      programSteps = null;
      viewMask = null;
      viewGuard = null;
      viewAt = null;
      viewFrom = null;
      const before = last;
      last = null;
      await viewTurn(name, before, () => all[name](game), async () => {
        await taken(name, await settle(read, viewFrom));
        last = name;
      }, (e) => new RunSpoilt(`the view ${name} could not be undone: ${oneLine(e)}`), KEEPS.has(name) ? (after) => {
        handover.keep({ leader: name, after, crops: [...viewCrops], discs: [...discCrops], at: readAt });
      } : undefined);
    };
    if (duskRequested(location.search)) await duskRun(game);
    else {
      const order = shotOrder(wanted);
      console.log(`SHOTS planned ${order.length}`); // the script's time for the preset scales with it
      await shootEach(order, shoot, skip);
    }
    await handover.letGo(null, spoilt);
  } catch (e) {
    return fail(oneLine(e));
  }
  console.log('SHOTS done');
}

/** The part of the graphics controller the step drill drives. */
export interface StepGraphics {
  set(k: 'ao' | 'glow', v: boolean): void;
  choose(c: Preset): void;
}

/**
 * The step drill (?shots=1&preset=high&step=1, R3-8), on a run that has just been started, readied as for the views:
 * at base-dusk, Soft corner shadows off, then Glow & colour off, then both back on, then the Low preset. The first three
 * keep the route (Smoothing stays on), so nothing recompiles; Low changes it, as only a menu choice can. After each
 * change it times the next STEP_FRAMES frames (longestFrame), then lets the view settle and logs `SHOT step-<change>`
 * for the script to take its picture, so each picture shows the change took (`step-before` first). First it times as
 * many frames with no change at all (`still`), the yardstick for the rest: on a busy GPU the frames run long anyway.
 * Logs `STEP {"still":ms,"ao":ms,"glow":ms,"undo":ms,"route":ms}`, then `SHOTS done`; `SHOTS failed <why>` if it
 * cannot finish.
 */
export async function stepDrill(game: Game, graphics: StepGraphics): Promise<void> {
  try {
    const canvas = game.view.renderer.domElement;
    prepare(game, canvas);
    await views()['base-dusk'](game);
    const read = frameReader(game, canvas);
    await taken('step-before', await settle(read));
    const changes: readonly (readonly ['ao' | 'glow' | 'undo' | 'route', () => void])[] = [
      ['ao', () => graphics.set('ao', false)],
      ['glow', () => graphics.set('glow', false)],
      ['undo', () => {
        graphics.set('ao', true);
        graphics.set('glow', true);
      }],
      ['route', () => graphics.choose('low')],
    ];
    /** The longest of the STEP_FRAMES frames after `change` is made, the change's own time in the first. */
    const timed = async (change: () => void): Promise<number> => {
      await nextFrame();
      const t0 = performance.now();
      change();
      const stamps: number[] = [];
      for (let i = 0; i < STEP_FRAMES; i++) stamps.push(await nextFrame());
      return longestFrame(t0, stamps);
    };
    const ms: Record<string, number> = { still: await timed(() => {}) };
    for (const [name, change] of changes) {
      ms[name] = await timed(change);
      await taken(`step-${name}`, await settle(read));
    }
    console.log(`STEP ${JSON.stringify(ms)}`);
  } catch (e) {
    return fail(oneLine(e));
  }
  console.log('SHOTS done');
}

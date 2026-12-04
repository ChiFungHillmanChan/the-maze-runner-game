import { CONFIG } from '../../config';
import { DIRS, SIDE_UNIT, WALL_FACE, canPass, cellCenter, worldToCell, type Dir, type Walls } from '../../core/grid';
import { isYard, sectorOfCell } from '../../core/sectors';
import type { NpcId } from '../../people/cast';
import { isAlive, keepOut } from '../../people/lives';
import type { Spot } from '../../people/places';
import { grantForecast, runnerStatusOn } from '../../people/runner';
import { SPECIALS, applyTrust, hasFlag, setFlag, specialNews, type TrustChange } from '../../people/state';
import type {
  Beat, PropView, Pt, SceneSite, StageCall, StoryCtx, StoryCue, StoryHud, StoryInput, StoryRules, StoryTarget, StoryUse,
} from '../beat';
import { F } from '../ids';
import { completeMission, missionStatus } from '../missions';
import { gatesShutIn, homeMetres, rescueSite, rescueWindow } from '../sites';
import type { RescueState } from '../state';
import { aim, homeTarget, targetSlot } from '../targets';

// The rescue (Phase 4, beat 8): a wayfinder, Ivo, does not come home. You find him and his cache, then help him home
// before the gates shut, or leave him. The mission ends `home` or `hurt`: lost or left, Ivo is found at his gate at dawn,
// badly hurt, and never dies (spec 7.1); his map tube lies where he spent the night (beats/maptube), and it brings
// Pell's forecast. Its state is `story.rescue`, `story.tube` and the story's flags; every rule here is a pure step over them.

/** Who thinks less of you for leaving him: the six who would have gone out for him. */
export const ABANDON: readonly NpcId[] = ['mara', 'cass', 'oren', 'juno', 'kit', 'rook'];

const R = CONFIG.RESCUE;

/** How near (m) the cache's mouth the player must stand to settle him in. */
const CACHE_REACH = 2.5;
/** At most one lure for noise this often (s): the same rate as the fire's, so a long sprint does not draw every Husk about. */
export const NOISE_LURE_EVERY = 10;
/** The flag, holding the day, that a rescue was begun: the same day does not begin another (C13: the next runner day tries again). */
const TRIED = 'rescue.tried';
/** The flag, holding the day, that a free Ivo came out of his cache to you and now follows: only then can he be brought home. */
const WITH_YOU = 'rescue.with';
/** Ivo's special, `cache`: brought home with you, it is his whatever his trust (P4-X22), as Mara's route is for the first run. */
const SPECIAL_IVO = 'special.ivo';
/** The flag, holding the dawn's day, that he was freed from the cache: a free Ivo waits there through one more full day. */
const FREED = 'rescue.freed';
/** The flag, holding the day, that a free Ivo never fetched made his own way home: the rescue closed without the player. */
const ALONE = 'rescue.alone';
/** Dawns, counted from the one that freed him, after which a free Ivo nobody came for goes home on his own. */
const OWN_WAY_AFTER = 2;
/** What a free Ivo nobody fetched tells, coming home by himself. */
export const OWN_WAY = 'Ivo made his own way back at first light, without his map tube.';
/** The escort's range (m): Ivo counts as with the player, entering the base, while he is this near. */
const ESCORT_RANGE = CONFIG.ESCORT.guideWait;
/** The settling use outranks a talk at the same spot (so do the map tube's, beats/maptube). */
export const CACHE_PRIORITY = 2;
/** The cache's slab stands this far (m) inside its cell's wall face: half its thickness. */
const SLAB_INSET = 0.15;
/** Ivo lies this far (m) from the cache cell's centre toward its dead end, behind the slab. */
const CACHE_DEPTH = 0.8;

const dist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.z - b.z);

/** Whether a repeat of every `every` s fell inside this step, counted in the phase's own seconds. */
const crossed = (c: StoryCtx, every: number): boolean => Math.floor(c.tp.t / every) !== Math.floor((c.tp.t - c.dt) / every);

/** The way someone looking along (x, z) faces, in the people's convention (0 faces -z). */
const facing = (x: number, z: number): number => Math.atan2(x, -z);

/** The way out of the cache's cell: its one open side (the first, should a shifting wall have made it more), N if none. */
function mouthOf(walls: Walls, cell: number): Dir {
  return DIRS.find((d) => canPass(walls, cell, d)) ?? 'N';
}

/**
 * The cache's slab, which stands in the cache's own cell: across the cell's one way out, just inside its mouth, so the
 * dead end lies behind it. A prop's +z is the way through, so its yaw turns +z into the dead end.
 */
export function slabPose(walls: Walls, cell: number): { x: number; z: number; yaw: number } {
  const [ux, uz] = SIDE_UNIT[mouthOf(walls, cell)];
  const at = cellCenter(cell);
  return { x: at.x + ux * (WALL_FACE - SLAB_INSET), z: at.z + uz * (WALL_FACE - SLAB_INSET), yaw: Math.atan2(-ux, -uz) };
}

/** Where Ivo lies in the cache: the dead-end side of its cell, behind the slab, facing the way out. */
export function cacheSpot(walls: Walls, cell: number): Spot {
  const [ux, uz] = SIDE_UNIT[mouthOf(walls, cell)];
  const at = cellCenter(cell);
  return { x: at.x - ux * CACHE_DEPTH, z: at.z - uz * CACHE_DEPTH, yaw: facing(ux, uz) };
}

/** Where he is pinned: the middle of his cell. */
const siteSpot = (cell: number): Spot => ({ ...cellCenter(cell), yaw: 0 });

/** What the night guards: Ivo where he lies, pinned or cached. */
const heldAt = (c: StoryCtx, r: RescueState): Spot => (r.phase === 'cached' ? cacheSpot(c.walls, r.cache) : siteSpot(r.ivo));

/** A scene's anchors: where he lay and where the cache is. */
const anchors = (c: StoryCtx, r: RescueState): { site: Spot; cache: Spot } => ({ site: siteSpot(r.ivo), cache: cacheSpot(c.walls, r.cache) });

/** Who is in the base to see him come home: on stage in the Yard and alive, Ivo himself not among them. */
function crowdOf(c: StoryCtx): NpcId[] {
  const ids: NpcId[] = [];
  for (const p of c.poses) {
    const cell = worldToCell(p.x, p.z);
    if (p.onStage && p.id !== 'ivo' && cell >= 0 && isYard(cell) && isAlive(c.people, p.id) && !ids.includes(p.id)) ids.push(p.id);
  }
  return ids;
}

/** Moves each one's trust by `event` (CONFIG.TRUST's `rescue` and `abandon`), and tells of any live special it unlocks. */
function trustAll(c: StoryCtx, ids: readonly NpcId[], event: 'rescue' | 'abandon', out: StoryCue[]): void {
  const changes: TrustChange[] = [];
  for (const id of ids) {
    const change = applyTrust(c.people, id, event, c.tp.day);
    if (change) changes.push(change);
  }
  for (const text of specialNews(changes)) out.push({ kind: 'toast', text });
}

/** The rescue is over, one way or another: its state goes, and the night's second watch with it. */
function finish(c: StoryCtx, out: StoryCue[]): void {
  c.story.rescue = null;
  out.push({ kind: 'watch', at: null });
}

// ---- the stages of a rescue ----

/** C13: a runner's day, late, with you outside in your zone and your way home too long to share but short enough alone. */
function tryStart(c: StoryCtx, out: StoryCue[]): void {
  const { tp, player } = c;
  // `homeMetres` is a search of the whole grid: ask once a second, not every frame.
  if (!crossed(c, 1) || tp.phase !== 'day' || tp.t < R.minT || c.zone === null) return;
  if (runnerStatusOn(c.runner, tp.day) !== 'runs' || missionStatus('rescue', c.people.story.flags, tp.day) !== 'open') return;
  if (c.people.story.flags[TRIED] === tp.day) return;
  if (player.inBase || sectorOfCell(player.cell) !== c.zone || !isAlive(c.people, 'ivo')) return;
  if (!rescueWindow(homeMetres(c.walls, player.cell), gatesShutIn(tp))) return;
  const site = rescueSite(c.world, c.walls, player.cell, c.zone, c.seed, tp.day);
  if (!site) return; // nowhere to put him in this zone: the next runner day tries again
  c.story.rescue = { day: tp.day, ivo: site.ivo, cache: site.cache, slab: site.slab, phase: 'calling' };
  setFlag(c.people, TRIED, tp.day);
  out.push({ kind: 'say', who: null, text: 'Somewhere ahead, someone is calling out.' });
}

/** The cry, every few seconds, while he is out of reach and not being talked to. */
function cry(c: StoryCtx, r: RescueState, out: StoryCue[]): void {
  if (c.talking === null && crossed(c, R.cryEvery)) out.push({ kind: 'sound', id: 'cry', at: siteSpot(r.ivo) });
}

/** Calling: until you reach him, or the day runs out, or you go home first, and then nothing happened. */
function calling(c: StoryCtx, r: RescueState, out: StoryCue[]): void {
  if (c.tp.phase !== 'day' || c.tp.day !== r.day || c.player.inBase) {
    finish(c, out);
    return;
  }
  if (dist(c.player, siteSpot(r.ivo)) > R.reach) {
    cry(c, r, out);
    return;
  }
  r.phase = 'pinned';
  setFlag(c.people, F.found, c.tp.day);
  keepOut(c.people, 'ivo', c.tp.day); // he neither comes home nor charts at dusk
  out.push({ kind: 'scene', id: 'rescueFound', site: anchors(c, r) });
}

/** C14's night for Ivo pinned or cached: a second watch at him, Husks drawn to him, and what a breach costs. */
function night(c: StoryCtx, r: RescueState, out: StoryCue[]): void {
  const at = heldAt(c, r);
  const near = dist(c.player, at);
  out.push({ kind: 'watch', at });
  if (c.tp.phase !== 'night') return; // the Husks are about only at night
  const noisy = c.player.sprinting && near <= R.noiseNear && crossed(c, NOISE_LURE_EVERY);
  if (noisy || crossed(c, R.drawEvery)) out.push({ kind: 'lure', x: at.x, z: at.z, radius: R.drawCells * CONFIG.CELL, nearest: true });
  if (near > R.guard && c.husks.some((h) => dist(h, at) <= R.breach)) {
    r.phase = 'lost'; // told at dawn
    out.push({ kind: 'watch', at: null });
  }
}

/** Whether Ivo is with the player: on stage within the escort's range of them, or already in the base himself. */
function ivoWith(c: StoryCtx): boolean {
  const ivo = c.poses.find((p) => p.id === 'ivo' && p.onStage);
  if (!ivo) return false;
  const cell = worldToCell(ivo.x, ivo.z);
  return (cell >= 0 && isYard(cell)) || dist(c.player, ivo) <= ESCORT_RANGE;
}

/** He is home with you: the crowd, the trust, his cache, the forecast. */
function home(c: StoryCtx, out: StoryCue[]): void {
  // He is in the base now, so today's keep-out ends: Phase 3 must not count him out of it for the rest of the day.
  delete c.people.story.flags[`out.ivo.${c.tp.day}`];
  const crowd = crowdOf(c);
  out.push({ kind: 'scene', id: 'rescueHome', site: { crowd } });
  setFlag(c.people, F.helped, c.tp.day);
  setFlag(c.people, F.home, c.tp.day);
  trustAll(c, [...crowd, 'ivo'], 'rescue', out);
  // His cache is the deed's reward whatever his trust (P4-X22). The rescue's trust may just have unlocked and told it: only a still-locked one is told here.
  if (!hasFlag(c.people, SPECIAL_IVO)) {
    setFlag(c.people, SPECIAL_IVO, c.tp.day);
    out.push({ kind: 'toast', text: SPECIALS.ivo!.label });
  }
  grantForecast(c.runner, 'rescue');
  completeMission(c.people, 'rescue', c.tp.day, 'home');
  finish(c, out);
}

/** His map tube lies in `cell` until the player picks it up (beats/maptube). */
const dropTube = (c: StoryCtx, cell: number): void => {
  c.story.tube = { cell, carried: false };
};

/**
 * You walked into the base with him still pinned out there: he is left. He gets himself to a gate in the night, hurt
 * (found at dawn: beats/maptube), and his map tube stays where he lay.
 */
function leave(c: StoryCtx, r: RescueState, out: StoryCue[]): void {
  setFlag(c.people, F.left, c.tp.day);
  setFlag(c.people, F.hurt, c.tp.day);
  dropTube(c, r.ivo);
  trustAll(c, ABANDON.filter((id) => isAlive(c.people, id)), 'abandon', out);
  completeMission(c.people, 'rescue', c.tp.day, 'hurt');
  finish(c, out);
}

/**
 * Where the morning after a loss looks (A-M4): `site` is the place he spent the night, read from its way out as a cache
 * is read (cacheSpot), and `cache` is given only when that place was his cache, so the scene's open slab stands only then.
 * He can only have been in the cache if you chose to help him: every way from pinned to cached goes through `ivo.help`,
 * so a loss without it was a loss where he lay, under the stone.
 */
function lostSite(c: StoryCtx, r: RescueState): SceneSite {
  if (!hasFlag(c.people, F.help)) return { site: cacheSpot(c.walls, r.ivo) };
  const cache = cacheSpot(c.walls, r.cache);
  return { site: cache, cache };
}

/**
 * The morning he is not there to see: where he spent the night, empty but for his map tube. He got away to a gate in
 * the night, hurt (`ivo.hurt` is the night's day, the cycle this dawn ends). Sol still talks, because you went out for him.
 */
function dawnLost(c: StoryCtx, r: RescueState, cycle: number, out: StoryCue[]): void {
  out.push({ kind: 'scene', id: 'dawnLost', site: lostSite(c, r) });
  setFlag(c.people, F.hurt, cycle);
  dropTube(c, hasFlag(c.people, F.help) ? r.cache : r.ivo);
  setFlag(c.people, F.helped, c.tp.day);
  setFlag(c.people, F.lost, c.tp.day);
  completeMission(c.people, 'rescue', c.tp.day, 'hurt');
  finish(c, out);
}

/**
 * Nobody came for him in two days: he makes his own way back at first light, unhurt but without his map tube, which he
 * left in the cache. The rescue closes `hurt`, alone: no trust, no forecast, no special. The tube brings Pell's forecast.
 */
function ownWay(c: StoryCtx, r: RescueState, out: StoryCue[]): void {
  delete c.people.story.flags[`out.ivo.${c.tp.day}`];
  setFlag(c.people, F.helped, c.tp.day);
  setFlag(c.people, F.home, c.tp.day);
  setFlag(c.people, ALONE, c.tp.day);
  dropTube(c, r.cache);
  out.push({ kind: 'toast', text: OWN_WAY });
  completeMission(c.people, 'rescue', c.tp.day, 'hurt');
  finish(c, out);
}

/** He came through the night: out of the cache, and free to follow you home. */
function dawnSafe(c: StoryCtx, r: RescueState, out: StoryCue[]): void {
  r.phase = 'free';
  setFlag(c.people, FREED, c.tp.day);
  out.push({ kind: 'scene', id: 'dawnSafe', site: { cache: cacheSpot(c.walls, r.cache) } });
  out.push({ kind: 'watch', at: null });
}

/**
 * What a dawn does, wherever you are (a bed skips the night, but none is offered while he is pinned or cached): a rescue
 * never reached is forgotten, a loss is told where it happened, and a night in the cache is over. Then he waits, free, at
 * the cache until you come to him (`free`).
 */
function dawn(c: StoryCtx, r: RescueState, cycle: number, out: StoryCue[]): void {
  if (r.phase === 'calling') finish(c, out);
  else if (r.phase === 'lost') dawnLost(c, r, cycle, out);
  else if (r.phase === 'cached') dawnSafe(c, r, out);
  else if (r.phase === 'free' && !hasFlag(c.people, WITH_YOU)) {
    const freed = c.people.story.flags[FREED];
    if (freed === undefined) setFlag(c.people, FREED, c.tp.day); // freed before the day was noted: counts from now
    else if (c.tp.day >= freed + OWN_WAY_AFTER) ownWay(c, r, out);
  }
}

function settle(c: StoryCtx, r: RescueState, out: StoryCue[]): void {
  if (r.phase !== 'carried') return;
  r.phase = 'cached';
  out.push({ kind: 'scene', id: 'cacheSettle', site: anchors(c, r) });
}

function step(c: StoryCtx, inputs: readonly StoryInput[], out: StoryCue[]): void {
  if (!c.story.rescue) {
    tryStart(c, out);
    return;
  }
  for (const input of inputs) {
    const r = c.story.rescue;
    if (!r) return;
    if (input.kind === 'use' && input.use === 'cache') settle(c, r, out);
    else if (input.kind === 'sceneDone' && input.id === 'rescueFound' && r.phase === 'pinned') out.push({ kind: 'talk', npc: 'ivo' });
    else if (input.kind === 'dawn') dawn(c, r, input.cycle, out);
  }
  const r = c.story.rescue;
  if (!r) return;
  // While the rescue holds him he stays out of the base, day after day (Phase 3's keep-out covers one day at a time).
  if (r.phase !== 'calling' && r.phase !== 'lost') keepOut(c.people, 'ivo', c.tp.day);
  switch (r.phase) {
    case 'calling':
      calling(c, r, out);
      break;
    case 'pinned':
      // Undecided, he is held as the cache holds him (PF18); the way to settle it is help (his talk) or home without him.
      if (hasFlag(c.people, F.help)) r.phase = 'carried';
      else if (c.player.inBase) leave(c, r, out);
      else {
        cry(c, r, out);
        night(c, r, out);
      }
      break;
    case 'cached':
      night(c, r, out);
      break;
    case 'carried':
      if (c.player.inBase && ivoWith(c)) home(c, out);
      break;
    case 'free':
      // He waits at the cache until you come to him, then follows; only an Ivo who is with you as you enter is brought home.
      if (!hasFlag(c.people, WITH_YOU) && !c.player.inBase && dist(c.player, cacheSpot(c.walls, r.cache)) <= R.reach) {
        setFlag(c.people, WITH_YOU, c.tp.day);
      }
      if (c.player.inBase && hasFlag(c.people, WITH_YOU) && ivoWith(c)) home(c, out);
      break;
    case 'lost':
      break;
  }
}

// ---- what the rescue shows ----

function uses(c: StoryCtx): readonly StoryUse[] {
  const r = c.story.rescue;
  if (r?.phase !== 'carried') return [];
  const at = slabPose(c.walls, r.slab);
  return [{ use: 'cache', x: at.x, z: at.z, reach: CACHE_REACH, priority: CACHE_PRIORITY, prompt: 'Settle Ivo in the cache', verb: 'Settle' }];
}

function stage(c: StoryCtx): readonly StageCall[] {
  const r = c.story.rescue;
  switch (r?.phase) {
    case 'pinned': return [{ id: 'ivo', role: { kind: 'hold', spot: siteSpot(r.ivo), motion: 'hurt' } }];
    case 'cached': return [{ id: 'ivo', role: { kind: 'hold', spot: cacheSpot(c.walls, r.cache), motion: 'sit' } }];
    case 'carried': return [{ id: 'ivo', role: { kind: 'follow', spacing: CONFIG.ESCORT.spacing } }];
    case 'free':
      return hasFlag(c.people, WITH_YOU)
        ? [{ id: 'ivo', role: { kind: 'follow', spacing: CONFIG.ESCORT.spacing } }]
        : [{ id: 'ivo', role: { kind: 'hold', spot: cacheSpot(c.walls, r.cache), motion: 'idle' } }];
    case 'lost': return [{ id: 'ivo', role: { kind: 'hidden' } }];
    default: return [];
  }
}

/**
 * Carrying him you go at half pace, and cannot sprint. While he is out there, pinned or in the cache, no bed is offered:
 * the night is sat out, at his side or awake at home, and its lures and breaches decide him (C14). A sleep would jump
 * the clock past them to a dawn that frees him whatever happened.
 */
function rules(c: StoryCtx): Partial<StoryRules> {
  const phase = c.story.rescue?.phase;
  if (phase === 'carried') return { pace: R.pace, sprint: false };
  if (phase === 'pinned' || phase === 'cached') return { sleep: false };
  return {};
}

const OBJECTIVES: Partial<Record<RescueState['phase'], string>> = {
  calling: 'Someone is calling for help. Find them before the gates close.',
  pinned: 'Ivo is hurt and cannot walk on his own. Talk to him, and decide.',
  carried: "Get Ivo to his cache, the slab in the dead end close by, or home if you can.",
  cached: "Stay close to Ivo's cache and keep the Husks from it until morning. No sleep tonight.",
  free: 'Take Ivo home. He follows once you reach him.',
};

/**
 * Where each phase's objective is done, for the guide, once the player knows the place: Ivo where he lies, his cache
 * (named to them), Ivo waiting there, and home once he follows. Calling has none: finding him is the task. Written into
 * `out`, the beat's own (story/targets).
 */
function target(c: StoryCtx, r: RescueState, out: StoryTarget): StoryTarget | null {
  switch (r.phase) {
    case 'pinned': {
      const p = cellCenter(r.ivo); // siteSpot's place
      return aim(out, p.x, p.z, 'Ivo');
    }
    case 'carried': {
      const p = slabPose(c.walls, r.slab);
      return aim(out, p.x, p.z, "Ivo's cache");
    }
    case 'cached': {
      const p = cacheSpot(c.walls, r.cache);
      return aim(out, p.x, p.z, "Ivo's cache");
    }
    case 'free': {
      if (hasFlag(c.people, WITH_YOU)) return homeTarget(c.player.cell, out);
      const p = cacheSpot(c.walls, r.cache);
      return aim(out, p.x, p.z, 'Ivo');
    }
    default: return null;
  }
}

function hud(c: StoryCtx, out: StoryTarget): Partial<StoryHud> {
  const r = c.story.rescue;
  return r && OBJECTIVES[r.phase] ? { objective: OBJECTIVES[r.phase], target: target(c, r, out) } : {};
}

/** The stone over him until you free him, and the slab at the cache: drawn aside until the night, shut through it. */
function props(c: StoryCtx): readonly PropView[] {
  const r = c.story.rescue;
  if (!r) return [];
  const out: PropView[] = [];
  if (r.phase === 'calling' || r.phase === 'pinned') out.push({ id: 'stone', state: 'fallen', ...cellCenter(r.ivo), yaw: 0 });
  if (r.phase !== 'calling') out.push({ id: 'slab', state: r.phase === 'cached' ? 'shut' : 'open', ...slabPose(c.walls, r.slab) });
  return out;
}

/** The rescue's beat, with a target of its own for the guide (hud's `out`), made once with it. */
function rescueBeat(): Beat {
  const at = targetSlot('rescue');
  // Ivo's talk on the step after rescueFound, while he is still pinned (step).
  return { id: 'rescue', step, uses, stage, rules, hud: (c) => hud(c, at), props, talksOnEnd: (id) => id === 'rescueFound' };
}

export function makeRescueBeats(): Beat[] {
  return [rescueBeat()];
}

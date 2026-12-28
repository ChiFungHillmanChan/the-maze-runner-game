import { BASE_PROPS, BEDROLL_ANCHOR, SHELTER } from '../../core/baseLayout';
import { piecePads, pieceSites } from '../setPieces';
import { CONFIG } from '../../config';
import { DIRS, SIDE_UNIT, edgeOfSide, worldToCell } from '../../core/grid';
import { shiftPoseAt } from '../../core/timeline';
import { burntFlag } from '../../people/breakables';
import { isAlive } from '../../people/lives';
import type { Spot } from '../../people/places';
import type { Beat, PropView, StageCall, StoryCtx, StoryCue, StoryHud, StoryInput, StoryRules, StoryUse } from '../beat';
import {
  FOOT, ROUTE, aimAt, climbDown, columnRoute, fumble, kitRoute, kitWatch, reachUp, regrip, routeFoot, startAtRim, startClimb, stepClimb, topOf,
  type Climb, type Route,
} from '../climbRoute';
import { SITE_REACH } from '../deepSites';
import { hasFlag } from '../../people/state';
import { isRaised, kitChalked, kitLine, ladderStep, rimRule } from '../ladder';
import { flatMorningDue, noWallsReached } from '../noWalls';
import { timesFired } from '../patches';
import { rootWalls } from '../rootWalls';
import { S9_CLIMB } from '../script/s9climb';
import { CLIMB_UI } from '../script/s18';
import { STACK, nearStack, placeItem, stackAt, stackPad, type Stack } from '../stacks';
import { SUNSET, WEST, benchGiven, benchSpot, newWatch, spotOf, sunsetRun, watchSunset } from '../sunset';
import { stageLine } from '../devLines';
import { stageNow } from '../messages';
import { DUSK_REACTIONS } from '../script/s4';
import { faceAhead, faceOff, landingTop, overGap, sideOff, topAt, topsNear, wallTopY, zoneName, type Pad, type Top, type TopWorld } from '../tops';

// The climb (beta stage 05, spec §9): every way up a wall and what is up there. Kit's chalk route by the north gate from
// day 1, by the climb ladder's step (story/ladder: raised, spikes, the air wall, the chalk wiped); a column of holds
// wherever you face a white-model wall or a root wall; a stack's side. The route's feel is the old one (story/
// climbRoute: look at the next hold and reach, the grip, the ledges, NG-1's fumble). The rim puts you on the top unless a
// fix stops you there. On a top (story/tops) you walk the strips, sit facing west, stand, and climb down whichever side
// you look down over. A grip run out is a fall: under 10 m you land at the foot; over it the screen flashes OUT OF BOUNDS
// and you wake in your room, and the log has `fell`. What the dev reads is logged here: `wall` at a start, `climb` for a
// walk on a finished top or a way down its other side (P1), `texture` on a white top (P2), `sunset` (P19), `stack`
// (P20), `crash` (P12). Up on a top is saved (StorySave.climb.up); a reload mid-face is the ground. On the tops you may
// sprint, and jump (Space; game/jump): Game flies you, nothing holds or drops you in the air, and where you come down a
// top within reach takes you at its height (story/tops landingTop), else it is a fall as above. Logged: `jump` for every
// jump (one entry a day), `jumpgap` for a gap crossed.

/** A jump's landing, as Game hands it to the story (game/jump). */
type Landed = Extract<StoryInput, { kind: 'landed' }>;

export const CLIMB = { prompt: "Climb Kit's route", verb: 'Climb' } as const;
export const REACH_FOR = { prompt: 'Reach for the mark', verb: 'Reach' } as const;
export const CLIMB_DOWN = { prompt: 'Climb down', verb: 'Down' } as const;
/** Kit's calls from the foot: the start, a ledge gained, a Use on a wrong mark, a fall. */
export const KIT_START = 'Look at the next mark up, then reach for it. Rest where the stone juts out.';
export const KIT_LEDGE = 'Good. Shake your arms out before you go on.';
export const KIT_SLIP = 'Not that one. The next mark up.';
export const KIT_FALL = 'You hung on too long. Get your breath, then try again.';
/** The HUD meter's label on the wall. */
export const GRIP = 'Grip';
/** Seconds a way up is shut after a fall, while you get your breath. */
export const WINDED = 20;
/** A fall from this high or more is OUT OF BOUNDS (§9.1). */
export const FALL_OOB = 10;
/** Metres walked on a finished top that make it a walk the dev sees (P1). */
export const WALK_LOG = 1.5;
/** Kit says her step's line within this of her route's foot. */
const KIT_HEARD = 6;
/**
 * A look this far below level over a top's side offers the way down. At 0.6 it was `Sit` still with the ground in view
 * under the chase camera, which looks 13° lower than you do, and the card says to look down (blind play, round 6).
 */
const LOOK_DOWN = -0.3;
/** This near (m) the line of Kit's marks along the top, the way down is by them. */
const KIT_SIDE = 2;
/** The pace on a top: a balance beam. */
const TOP_PACE = 0.6;
/** Within this of Mara she can be asked for gloves; within this of the workshop a log can be taken. */
const ASK_REACH = 2.5, LOG_REACH = 2.5;
/** Over a talk (0) and a keepsake's take beside it. */
const PRIORITY = 2;
/** On the wall or a top the climb's use is on your own place, over every other use there is. */
export const ON_WALL = { reach: 0.5, priority: 9 } as const;

const NO_RULES: Partial<StoryRules> = Object.freeze({});
const NO_HUD: Partial<StoryHud> = Object.freeze({});
const NO_USES: readonly StoryUse[] = Object.freeze([]);
const NO_STAGE: readonly StageCall[] = Object.freeze([]);
const NO_PADS: readonly Pad[] = Object.freeze([]);

/** Where the logs are taken from: the workshop's front. */
const WORKSHOP = BASE_PROPS.find((p) => p.kind === 'workshop')!;
/** Where a fall over 10 m wakes you: your bedroll, facing the shelter's front. */
export const ROOM: Spot = Object.freeze({ x: BEDROLL_ANCHOR.x, z: BEDROLL_ANCHOR.z, yaw: Math.atan2(SHELTER.x - BEDROLL_ANCHOR.x, -(SHELTER.z - BEDROLL_ANCHOR.z)) });

/** What a climb on a face is up: its route and what the dev files it under. */
interface Site {
  kind: 'kit' | 'wall' | 'root' | 'stack';
  route: Route;
  finished: boolean;
  white: boolean;
  /** The stretch (a top's id) or the site: the log's subject. */
  subject: string;
  cell: number;
  /** Begun from a top (the way down): its bottom is a crossing when it is on the other side from the way up. */
  down: boolean;
  /** The side the climb is on: the face's outward normal. */
  nx: number;
  nz: number;
  /** The way up's side and whether its walk was logged: a way down on the other side of a finished top is P1. */
  upN: { x: number; z: number } | null;
  logged: boolean;
  /** The wall held on to, as the climb began on it, or -1: none there to fail (a stack, a wall end past its last cell). */
  edge?: number;
}

/** On a top: how high, sitting, the walk so far, and what Game reads (`rule`, written in place). */
interface Up {
  rule: { y: number; sit: boolean; raised: boolean; pads: readonly Pad[] };
  walked: number;
  lastX: number;
  lastZ: number;
  logged: boolean;
  upN: { x: number; z: number } | null;
  /** Written to the save at least once: from then on the save is the truth (stepTopOf). */
  kept: boolean;
  /** Where the jump in the air now left from, and at what height (for `jumpgap`); null with none. */
  from: { x: number; z: number; y: number } | null;
}

const say = (c: StoryCtx, who: 'kit' | 'mara', text: string): StoryCue => ({ kind: 'say', who: isAlive(c.people, who) ? who : null, text });
const log = (l: Omit<Extract<StoryCue, { kind: 'log' }>, 'kind'>): StoryCue => ({ kind: 'log', ...l });

export function climbBeat(): Beat {
  let climb: Climb | null = null;
  let site: Site | null = null;
  let up: Up | null = null;
  let winded = 0;
  /** The day Mara was asked with too little cloth: no asking again that day (her talk is hers again). */
  let askedOn = 0;
  /** The rim was reached and a fix holds you under it (the air wall): every step looks again. */
  let atRim = false;
  let restored = false;
  const watch = newWatch();
  const grip = { label: GRIP, value: 1 };
  const gripHud: Partial<StoryHud> = { meter: grip };
  let faceRules: Partial<StoryRules> = NO_RULES;
  let topRules: Partial<StoryRules> = NO_RULES;
  /** The stacks' pads, rebuilt when a stack changes. */
  let padsKey = '';
  let pads: readonly Pad[] = NO_PADS;
  // The uses, each kept and written in place where it moves with you.
  const kitStart: StoryUse = { use: 'climbWall', x: 0, z: 0, reach: 2 * SITE_REACH, priority: PRIORITY, ...CLIMB };
  const wallStart: StoryUse = { use: 'climbWall', x: 0, z: 0, reach: 1, priority: PRIORITY, ...CLIMB_UI.wall };
  const stackStart: StoryUse = { use: 'climbWall', x: 0, z: 0, reach: 1, priority: PRIORITY, ...CLIMB_UI.stack };
  const reach: StoryUse = { use: 'wallReach', x: 0, z: 0, ...ON_WALL, ...REACH_FOR };
  const down: StoryUse = { use: 'wallDown', x: 0, z: 0, ...ON_WALL, ...CLIMB_DOWN };
  const sit: StoryUse = { use: 'topSit', x: 0, z: 0, ...ON_WALL, ...CLIMB_UI.sit };
  const stand: StoryUse = { use: 'topStand', x: 0, z: 0, ...ON_WALL, ...CLIMB_UI.stand };
  const take: StoryUse = { use: 'stackTake', x: WORKSHOP.x, z: WORKSHOP.z, reach: LOG_REACH + Math.max(WORKSHOP.w, WORKSHOP.d) / 2, priority: 1, ...CLIMB_UI.take };
  const place: StoryUse = { use: 'stackPlace', x: 0, z: 0, reach: 1, priority: 1, ...CLIMB_UI.place };
  const gloves: StoryUse = { use: 'askGloves', x: 0, z: 0, reach: ASK_REACH, priority: 1, ...CLIMB_UI.gloves };

  /** The pads you can stand on: the climbable stacks, and from day 2 the set pieces' floating slabs (S20, story/setPieces). */
  const padsOf = (c: StoryCtx): readonly Pad[] => {
    const stacks = c.story.climb.stacks;
    const extra = c.dev !== undefined && c.tp.day >= 2 ? piecePads(c.world, c.dev) : [];
    const key = stacks.map((s) => `${s.cell}:${s.n}`).join(',') + '|' + extra.map((p) => `${p.id}:${p.y}`).join(',');
    if (key !== padsKey) {
      padsKey = key;
      pads = Object.freeze([...stacks.filter((s) => s.n >= STACK.climbable).map(stackPad), ...extra]);
    }
    return pads;
  };
  const topWorld = (c: StoryCtx, step: number): TopWorld => ({ layout: c.world, pose: shiftPoseAt(c.world, c.tp), raised: isRaised(step), pads: padsOf(c) });

  const onFace = (c: StoryCtx, cl: Climb, s: Site): void => {
    climb = cl;
    site = s;
    up = null;
    atRim = false;
    faceRules = { pace: 0, sprint: false, sleep: false, perch: cl.perch };
    c.story.climb.up = null;
  };
  const onTop = (c: StoryCtx, y: number, sitting: boolean, step: number, upN: Up['upN'], logged: boolean): void => {
    up = { rule: { y, sit: sitting, raised: isRaised(step), pads: padsOf(c) }, walked: 0, lastX: c.player.x, lastZ: c.player.z, logged, upN, kept: false, from: null };
    // A sprint on the tops (the owner, 2026-12-05): a sprint's jump carries three cells to a walk's two.
    topRules = { pace: sitting ? 0 : TOP_PACE, sprint: true, sleep: false, top: up.rule };
    climb = null;
    site = null;
    atRim = false;
  };
  const toGround = (c: StoryCtx): void => {
    climb = null;
    site = null;
    up = null;
    atRim = false;
    c.story.climb.up = null;
  };

  /** A fall from `h` m (§9.1): under FALL_OOB you land at `foot`; over it a cut, the flash, your room, and `fell`. */
  const fall = (c: StoryCtx, out: StoryCue[], h: number, foot: Readonly<Spot>, kit: boolean): void => {
    winded = WINDED;
    toGround(c);
    if (h < FALL_OOB) {
      out.push({ kind: 'cut', atOnce: true }, { kind: 'place', spot: { x: foot.x, z: foot.z, yaw: foot.yaw }, level: true });
      if (kit) out.push(say(c, 'kit', KIT_FALL));
      return;
    }
    // The flash is its own black, at once (Game's blackout with the S18 caption): the drop is never on show (NG-3).
    out.push({ kind: 'oob' }, { kind: 'place', spot: { ...ROOM }, level: true }, log({ log: 'fell' }));
  };

  /** Over the rim of `s`'s route: onto the top above it, when there is one of its height. */
  const over = (c: StoryCtx, out: StoryCue[], s: Site, step: number): boolean => {
    const r = s.route, half = CONFIG.WALL_T / 2;
    const x = s.kind === 'stack' ? stackAt({ cell: s.cell, n: 0 }).x : r.base.x - s.nx * half;
    const z = s.kind === 'stack' ? stackAt({ cell: s.cell, n: 0 }).z : r.base.z - s.nz * half;
    const t = topAt(topWorld(c, step), x, z, r.rim, 0.4);
    if (!t) return false;
    out.push({ kind: 'place', spot: { x, z, yaw: c.player.yaw } });
    if (t.white) out.push(log({ log: 'texture', subject: t.id, place: zoneName(t.cell) }));
    onTop(c, r.rim, false, step, s.down ? s.upN : { x: s.nx, z: s.nz }, s.logged);
    return true;
  };

  /**
   * The way down from top `t`, on the side looked over: by Kit's marks beside them, else a column from its rim, or null
   * with no ground there. A column laid over her marks had its holds left where hers are right: a player looked at each
   * chalked stone and nothing answered, and hung there for 100 s (blind play, round 7).
   */
  const wayDown = (c: StoryCtx, t: Top): Site | null => {
    const { nx, nz } = sideOff(t, c.player.yaw), x = c.player.x, z = c.player.z;
    const step = stepOf(c), kit = kitRoute(isRaised(step));
    if (kitChalked(step) && t.finished && nz === 1 && t.y === kit.rim && Math.abs(x - kit.base.x) <= KIT_SIDE && Math.abs(z + CONFIG.WALL_T / 2 - kit.base.z) < CONFIG.WALL_T) {
      return { kind: 'kit', route: kit, finished: true, white: false, subject: 'north', cell: t.cell, down: true, nx, nz, upN: up?.upN ?? null, logged: up?.logged ?? false };
    }
    const r = columnRoute('down', { x, z }, nx, nz, faceOff(t, x, z, nx, nz), t.y);
    if (worldToCell(r.foot.x, r.foot.z) < 0) return null; // never down the outside of the outer wall
    return {
      kind: t.id[0] === 'k' ? 'stack' : 'wall', route: r, finished: t.finished, white: t.white, subject: t.id, cell: t.cell, down: true, nx, nz,
      upN: up?.upN ?? null, logged: up?.logged ?? false,
    };
  };

  const startKit = (c: StoryCtx, out: StoryCue[], step: number): void => {
    const r = kitRoute(isRaised(step));
    onFace(c, startClimb(c.player, r), { kind: 'kit', route: r, finished: true, white: false, subject: 'north', cell: worldToCell(r.base.x, r.base.z), down: false, nx: 0, nz: 1, upN: null, logged: false });
    c.story.climb.kit = step; // whoever is on her route needs no `Try my route`: said once they had climbed it by night (blind play, round 5)
    out.push(say(c, 'kit', KIT_START), log({ log: 'wall', subject: 'kit' }));
  };

  /** The stack within reach that can be climbed, if any. */
  const stackHere = (c: StoryCtx): Stack | null => c.story.climb.stacks.find((s) => s.n >= STACK.climbable && nearStack(s, c.player.x, c.player.z)) ?? null;
  /** The root walls standing (not burnt). */
  const rootAt = (c: StoryCtx, cell: number, side: string): boolean =>
    rootWalls(c.world).some((w) => w.cell === cell && w.side === side && !hasFlag(c.people, burntFlag(w.id)));
  /** A face in front that can be climbed anywhere: a white-model wall or a root wall. */
  const climbableFace = (c: StoryCtx): ReturnType<typeof faceAhead> => {
    if (!c.walls) return null;
    const f = faceAhead(c.walls, c.player.x, c.player.z, c.player.yaw);
    if (!f) return null;
    // A loose page on a white wall takes precedence. Once collected the original climb is available again.
    if (c.world.pages.some((p) => p.cell === f.cell && p.side === f.side && !c.run.pages[p.page - 1])) return null;
    const marked = c.dev && c.tp.day >= 2 && pieceSites(c.world).some((s) => s.launch?.edge === f.edge);
    return f.white || marked || rootAt(c, f.cell, f.side) ? f : null;
  };

  const startWall = (c: StoryCtx, out: StoryCue[], step: number): boolean => {
    const s = stackHere(c);
    if (s) {
      const at = stackAt(s), dx = c.player.x - at.x, dz = c.player.z - at.z;
      const nx = Math.abs(dx) >= Math.abs(dz) ? Math.sign(dx) || 1 : 0, nz = nx === 0 ? Math.sign(dz) || 1 : 0;
      const r = columnRoute('stack', at, nx, nz, STACK.half, s.n * STACK.item);
      onFace(c, startClimb(c.player, r), { kind: 'stack', route: r, finished: false, white: false, subject: `k${s.cell}`, cell: s.cell, down: false, nx, nz, upN: null, logged: false });
      out.push(log({ log: 'wall', subject: 'stack' }));
      return true;
    }
    const f = climbableFace(c);
    if (!f) return false;
    const root = !f.white;
    const t = topAt(topWorld(c, step), c.player.x - f.nx * (f.dist + CONFIG.WALL_T / 2), c.player.z - f.nz * (f.dist + CONFIG.WALL_T / 2), CONFIG.WALL_H, 0.5)
      ?? topAt(topWorld(c, step), c.player.x - f.nx * (f.dist + CONFIG.WALL_T / 2), c.player.z - f.nz * (f.dist + CONFIG.WALL_T / 2), CONFIG.WALL_H + 2, 0.5);
    const rim = t?.y ?? CONFIG.WALL_H;
    const r = columnRoute(root ? 'root' : 'white', c.player, f.nx, f.nz, -f.dist, rim);
    onFace(c, startClimb(c.player, r), {
      kind: root ? 'root' : 'wall', route: r, finished: !f.white, white: f.white, subject: t?.id ?? `c${f.cell}`, cell: f.cell, down: false, nx: f.nx, nz: f.nz, upN: null, logged: false,
    });
    out.push(log({ log: 'wall', subject: root ? 'root' : 'white' }));
    return true;
  };

  const placeLog = (c: StoryCtx, out: StoryCue[]): void => {
    const cell = worldToCell(c.player.x, c.player.z);
    if (cell < 0) return;
    const kept = c.story.climbKept, { result, n } = placeItem(c.story.climb.stacks, cell, kept.stackCap);
    if (result === 'full') return;
    if (result === 'crash') {
      kept.stackCap = true; // P12: "for this seed forever" (carried by Back to day 1)
      out.push(log({ log: 'crash', place: String(cell) }), { kind: 'ending', id: 'crash' });
      return;
    }
    c.story.climb.carry = null;
    out.push(log({ log: 'stack', place: String(cell), n }));
  };

  const askMara = (c: StoryCtx, out: StoryCue[]): void => {
    const stores = c.people.stores;
    if (stores.cloth >= 2) {
      stores.cloth -= 2;
      c.story.climb.gloves = true;
      out.push(say(c, 'mara', S9_CLIMB['mara.gloves_give']));
    } else {
      askedOn = c.tp.day;
      out.push(say(c, 'mara', S9_CLIMB['mara.gloves_ask']));
    }
  };

  /** The sunset watch, on a top or the ground: a sunset logged, and Sunset on the seventh dusk at one high spot. */
  const sunset = (c: StoryCtx, out: StoryCue[], onTopNow: boolean): void => {
    if (!watchSunset(watch, c.tp, c.player.x, c.player.z, c.player.yaw, c.dt)) return;
    const spot = spotOf(c.player.x, c.player.z);
    out.push(log({ log: 'sunset', subject: spot, place: onTopNow ? 'top' : 'ground' }));
    if (!onTopNow || !c.dev) return;
    const walkedToday = c.dev.log.some((e) => e.p === c.dev!.pass && e.day === c.tp.day && e.kind === 'climb');
    const run = walkedToday ? 0 : sunsetRun(c.dev, c.tp.day - 1, spot) + 1;
    // The run reaches the bench: the dev says so now, as tonight's build gives it (S4 dusk.sunset3; 18:00's reading
    // comes before the sunset is logged, so the dusk call never could; beta 15a). The Bot has no line.
    if (run === SUNSET.bench && !benchGiven(c.dev)) {
      const text = stageLine(DUSK_REACTIONS['dusk.sunset3'], stageNow(c.dev));
      if (text !== null) out.push({ kind: 'say', who: 'dev', id: 'dusk.sunset3', text });
    }
    if (run >= SUNSET.days && c.tp.day >= SUNSET.days) out.push({ kind: 'ending', id: 'sunset' });
  };

  /**
   * Whether the wall climbed is still there: a stretch can fail at 03:00, and a shift wall slide off. Only one that stood
   * as the climb began can: a top reaches past its last cell, and at its end the cell at the foot has no wall at all.
   */
  const standing = (c: StoryCtx, cl: Climb, s: Site): boolean => {
    if (!c.walls || s.kind === 'stack') return true;
    if (s.edge === undefined) {
      const cell = worldToCell(cl.route.foot.x, cl.route.foot.z);
      const side = DIRS.find((d) => SIDE_UNIT[d][0] === -s.nx && SIDE_UNIT[d][1] === -s.nz);
      const edge = cell < 0 || side === undefined ? -1 : edgeOfSide(cell, side);
      s.edge = edge >= 0 && c.walls[edge] === 1 ? edge : -1;
    }
    return s.edge < 0 || c.walls[s.edge] === 1;
  };

  /** The route up the face as it stands now: the ladder's first fix raises the finished walls, with whoever is on one. */
  const routeNow = (cl: Climb, s: Site, step: number): Route => {
    if (s.kind === 'kit') return kitRoute(isRaised(step));
    const rim = wallTopY(false, isRaised(step));
    // Neither a stack's, a white wall's nor a shift wall's: the fix leaves those as they are (story/tops shiftTop).
    if (!s.finished || s.subject[0] === 's' || cl.route.rim === rim) return cl.route;
    return columnRoute(cl.route.id, cl.route.base, s.nx, s.nz, 0, rim);
  };

  const stepFace = (c: StoryCtx, cl: Climb, s: Site, inputs: readonly StoryInput[], out: StoryCue[], step: number): void => {
    if (cl.at !== FOOT && !standing(c, cl, s)) {
      const { x, z, yaw } = cl.route.foot;
      toGround(c);
      out.push({ kind: 'cut', atOnce: true }, { kind: 'place', spot: { x, z, yaw }, level: true });
      return;
    }
    const route = routeNow(cl, s, step);
    if (route !== cl.route) {
      regrip(cl, route);
      s.route = route;
    }
    const top = topOf(cl.route);
    if (cl.at === FOOT && cl.left === 0) {
      // Down at the foot: a way down the far side of a finished wall from the way up is a crossing (P1).
      if (s.down && s.finished && !s.logged && s.upN && s.upN.x * s.nx + s.upN.z * s.nz < 0) out.push(log({ log: 'climb', subject: s.subject }));
      toGround(c);
      return;
    }
    for (const i of inputs) {
      if (i.kind !== 'use') continue;
      if (i.use === 'wallReach') reachUp(cl);
      else if (i.use === 'wallDown') climbDown(cl);
      else if (i.use === 'wallStray' && aimOf(c, cl) === 'stray' && fumble(cl) && s.kind === 'kit') out.push(say(c, 'kit', KIT_SLIP));
    }
    const e = stepClimb(cl, c.dt);
    if (e === 'ledge' && s.kind === 'kit') out.push(say(c, 'kit', KIT_LEDGE));
    if (e === 'fell') return fall(c, out, cl.perch.y, cl.route.foot, s.kind === 'kit');
    if (e === 'top') atRim = true;
    if (cl.at !== top || cl.left > 0) atRim = false;
    if (!atRim) return;
    // At the rim: the ladder's fixes hold a finished wall's (never a root wall's, a white one's or a stack's).
    const rule = s.finished && (s.kind === 'kit' || s.kind === 'wall') ? rimRule(step, c.story.climb.gloves, c.tp) : 'over';
    if (rule === 'spikes') return fall(c, out, cl.perch.y, cl.route.foot, s.kind === 'kit');
    if (rule !== 'over' || over(c, out, s, step)) return;
    // No top to climb out onto: you hold on as at any mark, and not for good.
    cl.grip = Math.max(0, cl.grip - c.dt / ROUTE.grip);
    if (cl.grip === 0) fall(c, out, cl.perch.y, cl.route.foot, s.kind === 'kit');
  };

  /**
   * A jump from a top come down (`i`): onto the top within reach of where it came down, in the height band (landingTop),
   * whose height you are on from now; `jumpgap` when it went over a gap on the way. With none there, the fall. The top,
   * or null after a fall.
   */
  const land = (c: StoryCtx, u: Up, w: TopWorld, i: Landed, out: StoryCue[]): Top | null => {
    const from = u.from, t = landingTop(w, i.x, i.z, i.y0);
    u.from = null;
    if (!t) {
      fall(c, out, i.y0, { x: i.x, z: i.z, yaw: c.player.yaw }, false);
      return null;
    }
    if (from && overGap(w, from, i, from.y, t.y)) out.push(log({ log: 'jumpgap' }));
    u.rule.y = t.y; // Game's walk on the tops (TopWalk) puts you on it at this height from the next step
    u.lastX = i.x; // the flight is no walk (P1)
    u.lastZ = i.z;
    return t;
  };

  const stepTopOf = (c: StoryCtx, u: Up, inputs: readonly StoryInput[], out: StoryCue[], step: number): void => {
    // The save is the truth: a top taken out of it from outside (a day put back, a dev's shot undone) lets go of you
    // where you stand; whoever took it places you.
    if (u.kept && c.story.climb.up === null) return toGround(c);
    const w = topWorld(c, step);
    u.rule.raised = w.raised;
    u.rule.pads = w.pads;
    let flying = false, landed: Landed | null = null;
    for (const i of inputs) {
      if (i.kind === 'jump') u.from = { x: c.player.x, z: c.player.z, y: u.rule.y };
      else if (i.kind === 'flying') flying = true;
      else if (i.kind === 'landed') landed = i;
    }
    // Where a jump came down: the top you are on now, and where on it (the nearest point, as the walk will put you).
    const at = { x: c.player.x, z: c.player.z };
    let t: Top | null;
    if (landed) {
      t = land(c, u, w, landed, out);
      if (!t) return;
      at.x = Math.min(t.x + t.hx, Math.max(t.x - t.hx, landed.x));
      at.z = Math.min(t.z + t.hz, Math.max(t.z - t.hz, landed.z));
    } else {
      // In the air nothing holds you and nothing has slid from under you, and the save keeps the top you left.
      if (flying) return;
      t = topAt(w, c.player.x, c.player.z, u.rule.y, 0.05);
      if (!t) return fall(c, out, u.rule.y, { x: c.player.x, z: c.player.z, yaw: c.player.yaw }, false); // the top slid from under you
      u.walked += Math.hypot(c.player.x - u.lastX, c.player.z - u.lastZ);
      u.lastX = c.player.x;
      u.lastZ = c.player.z;
    }
    if (t.finished && !u.logged && u.walked >= WALK_LOG) {
      u.logged = true;
      out.push(log({ log: 'climb', subject: t.id }));
    }
    for (const i of inputs) {
      if (i.kind !== 'use') continue;
      if (i.use === 'topSit' && !u.rule.sit) {
        u.rule.sit = true;
        topRules = { ...topRules, pace: 0 };
        out.push({ kind: 'place', spot: { x: c.player.x, z: c.player.z, yaw: WEST } });
      } else if (i.use === 'topStand' && u.rule.sit) {
        u.rule.sit = false;
        topRules = { ...topRules, pace: TOP_PACE };
      } else if (i.use === 'wallDown' && !u.rule.sit) {
        const s = wayDown(c, t);
        if (s) {
          // Over the edge, turned to face the wall: the holds below are in front of you.
          onFace(c, startAtRim(s.route), s);
          out.push({ kind: 'place', spot: { ...s.route.foot } });
          return;
        }
      }
    }
    sunset(c, out, true);
    const save = c.story.climb;
    if (save.up) Object.assign(save.up, { x: at.x, z: at.z, y: u.rule.y, sit: u.rule.sit });
    else save.up = { x: at.x, z: at.z, y: u.rule.y, sit: u.rule.sit };
    u.kept = true;
  };

  const stepGround = (c: StoryCtx, inputs: readonly StoryInput[], out: StoryCue[], step: number): void => {
    winded = Math.max(0, winded - c.dt);
    const foot = routeFoot(), line = kitLine(step);
    if (line && c.story.climb.kit !== step && c.talking === null && c.tp.phase !== 'night' && isAlive(c.people, 'kit')
      && Math.hypot(c.player.x - foot.x, c.player.z - foot.z) <= KIT_HEARD) {
      c.story.climb.kit = step; // on the story block: a reload does not say it again (beta 15a)
      out.push(say(c, 'kit', S9_CLIMB[line]));
    }
    sunset(c, out, false);
    if (c.talking !== null) return;
    for (const i of inputs) {
      if (i.kind !== 'use') continue;
      if (i.use === 'climbWall' && winded === 0) {
        if (kitChalked(step) && Math.hypot(c.player.x - foot.x, c.player.z - foot.z) <= SITE_REACH) return startKit(c, out, step);
        if (startWall(c, out, step)) return;
      } else if (i.use === 'stackTake' && c.story.climb.carry === null && c.people.stores.logs > 0) {
        c.people.stores.logs -= 1;
        c.story.climb.carry = 'log';
      } else if (i.use === 'stackPlace' && c.story.climb.carry === 'log') placeLog(c, out);
      else if (i.use === 'askGloves' && !c.story.climb.gloves) askMara(c, out);
    }
  };

  /** What the look is on from where `cl` hangs: a thumb's look gets the wider aim for the next mark. */
  const aimOf = (c: StoryCtx, cl: Climb): ReturnType<typeof aimAt> => aimAt(cl.at, c.player.yaw, c.player.pitch ?? 0, c.player.coarse === true, cl.route);

  /** The ladder step the dev's memory is at now. */
  const stepOf = (c: StoryCtx): number => ladderStep(c.dev);

  return {
    id: 'deep.climb',
    step(c, inputs, out) {
      const step = stepOf(c), kept = c.story.climbKept;
      // Every jump, on the ground or a top, is one the dev hears of (one entry a day: story/devlog).
      if (climb === null && inputs.some((i) => i.kind === 'jump')) out.push(log({ log: 'jump' }));
      // Beta stage 11 (§12.1): the day after the fifth fix is flat all day (story/noWalls), opened by its morning's scene;
      // its dusk is No Walls, once a pass.
      if (c.dev && flatMorningDue(c.dev, c.tp, kept)) {
        kept.flatPass = c.dev.pass;
        // Its camera is at your eye (`site`, your spot) and the ten outside the gate (`crowd`). The scene's site is the
        // whole site it is filmed on: with no `site` it could not be placed, and the run skipped it (beta stage 14).
        const site = { x: c.player.x, z: c.player.z, yaw: c.player.yaw };
        out.push({ kind: 'scene', id: 'nowall.morning', site: { site, crowd: c.poses.filter((p) => p.onStage).map((p) => p.id) } });
      }
      if (c.dev && noWallsReached(c.dev, c.tp, kept)) {
        kept.nowallPass = c.dev.pass;
        out.push({ kind: 'ending', id: 'nowall' });
        return;
      }
      if (!kept.bench && c.dev && timesFired(c.dev, 'P19') > 0) {
        const at = benchSpot(c.dev), w = at && topWorld(c, step);
        const t = at && w ? topsNear(w, at.x, at.z).filter((k) => k.id[0] !== 'k').sort((a, b) => Math.hypot(a.x - at.x, a.z - at.z) - Math.hypot(b.x - at.x, b.z - at.z))[0] : undefined;
        if (at && t) kept.bench = { x: Math.min(t.x + t.hx, Math.max(t.x - t.hx, at.x)), z: Math.min(t.z + t.hz, Math.max(t.z - t.hz, at.z)), y: t.y };
      }
      if (!restored) {
        restored = true;
        const saved = c.story.climb.up;
        if (saved) {
          onTop(c, saved.y, saved.sit, step, null, false);
          out.push({ kind: 'place', spot: { x: saved.x, z: saved.z, yaw: saved.sit ? WEST : c.player.yaw } });
          c.story.climb.up = saved;
          return;
        }
      }
      if (climb && site) return stepFace(c, climb, site, inputs, out, step);
      if (up) return stepTopOf(c, up, inputs, out, step);
      stepGround(c, inputs, out, step);
    },
    uses(c): readonly StoryUse[] {
      if (climb) {
        if (climb.left > 0 || climb.at === FOOT) return NO_USES;
        reach.x = down.x = climb.perch.x;
        reach.z = down.z = climb.perch.z;
        const aim = aimOf(c, climb);
        return aim === 'reach' ? [reach] : aim === 'down' ? [down] : NO_USES;
      }
      if (up) {
        sit.x = stand.x = down.x = c.player.x;
        sit.z = stand.z = down.z = c.player.z;
        if (up.rule.sit) return [stand];
        if ((c.player.pitch ?? 0) <= LOOK_DOWN) {
          const t = topAt(topWorld(c, stepOf(c)), c.player.x, c.player.z, up.rule.y, 0.05);
          return t && wayDown(c, t) ? [down] : NO_USES;
        }
        return [sit];
      }
      if (c.talking !== null) return NO_USES;
      const step = stepOf(c), list: StoryUse[] = [];
      if (winded === 0) {
        const foot = routeFoot();
        // Offered by the foot to whoever faces the wall: its place is the face ahead of you. At the foot itself, 1.2 m
        // out, it was behind anyone who stood at the wall and looked up at the marks (blind play, 2026-12-27).
        if (kitChalked(step) && Math.hypot(c.player.x - foot.x, c.player.z - foot.z) <= SITE_REACH) {
          kitStart.x = c.player.x;
          kitStart.z = kitRoute().marks[0].z;
          list.push(kitStart);
        }
        const s = stackHere(c);
        if (s) {
          stackStart.x = c.player.x;
          stackStart.z = c.player.z;
          list.push(stackStart);
        } else if (climbableFace(c)) {
          wallStart.x = c.player.x;
          wallStart.z = c.player.z;
          list.push(wallStart);
        }
      }
      const save = c.story.climb;
      // Not to someone at a duty's work: the log in their arms was one too many, and stood in its way (blind play, 2026-12-27).
      if (save.carry === null && c.working !== true && c.people.stores.logs > 0) list.push(take);
      if (save.carry === 'log' && worldToCell(c.player.x, c.player.z) >= 0) {
        place.x = c.player.x;
        place.z = c.player.z;
        list.push(place);
      }
      if (!save.gloves && step >= 2 && askedOn !== c.tp.day) {
        const mara = c.poses.find((p) => p.id === 'mara');
        if (mara) {
          gloves.x = mara.x;
          gloves.z = mara.z;
          list.push(gloves);
        }
      }
      return list.length > 0 ? list : NO_USES;
    },
    rules: () => (climb ? faceRules : up ? topRules : NO_RULES),
    hud() {
      if (!climb) return NO_HUD;
      grip.value = climb.grip;
      return gripHud;
    },
    stage: (c) => (climb && site?.kind === 'kit' && isAlive(c.people, 'kit') && c.tp.phase === 'day' ? kitWatches() : NO_STAGE),
    // Kit's chalk on the wall (render/deepProps' route), the 11 marks or the raised 13, with the next one lit while you
    // climb it; the stacks; the dev's bench.
    props(c): readonly PropView[] {
      const step = stepOf(c), out: PropView[] = [];
      if (kitChalked(step)) {
        const raised = isRaised(step), r = kitRoute(raised);
        // On the way down the lit one is the one below: none from the first, whose next is the ground.
        const on = climb && site?.kind === 'kit' && climb.at >= 0 ? climb.at : null;
        const next = on === null ? 0 : site!.down ? Math.max(0, on - 1) : on < topOf(r) ? on + 1 : 0;
        out.push({ id: 'route', state: raised ? (next === 0 ? 'raised' : `rnext${next}`) : next === 0 ? 'chalked' : `next${next}`, x: routeFoot().x, z: r.marks[0].z, yaw: 0 });
      }
      for (const s of c.story.climb.stacks) {
        const at = stackAt(s);
        out.push({ id: 'stack', key: `stack${s.cell}`, state: `n${s.n}`, x: at.x, z: at.z, yaw: 0 });
      }
      const b = c.story.climbKept.bench;
      if (b) out.push({ id: 'bench', state: 'placed', x: b.x, z: b.z, y: b.y, yaw: WEST });
      return out;
    },
  };
}

/** Kit stood at the foot to watch, while she lives: one call, kept. */
let watching: readonly StageCall[] | null = null;
const kitWatches = (): readonly StageCall[] =>
  (watching ??= Object.freeze([Object.freeze({ id: 'kit', role: Object.freeze({ kind: 'hold', spot: kitWatch(), motion: 'idle' }) } as const)]));

import { CONFIG } from '../config';
import type { NpcId } from '../people/cast';
import type { PlaceId, Spot } from '../people/places';
import { TALK_LIMITS } from '../people/talk';
import type { PropView, SceneSite } from './beat';
import { CAPTION_COLS, CAPTION_ROWS, finalText } from './typer';
import { FX_STATES, isEndingFx, type EndingFx } from './endingFx';
import { GATE_SCENES, type AnchorName, type SceneId, type SceneMotion, type StoryPropId, type StorySound } from './ids';

// The scene format (Phase 4, C2): a cutscene is data. Keyed tracks (camera, actors, subtitles, cues) with every position an
// `At`, relative to a named anchor and never a world coordinate, so one scene fits every seed. `sceneFrame` is a pure
// function of the scene, the time and the anchors: the game only applies frames. `checkScene` finds what a writer got wrong
// without a GPU. Pure: no three, no DOM.
//
// Scene files import from here (`readFor`, the types), so this module must never import the scenes: `scenes/index.ts`
// holds the table and `sceneFor`. The exported functions are declarations, not consts, so scene files may call them while they load.

// --- Positions -----------------------------------------------------------------------------------------------------

/** Where a position is measured from: a named anchor (the player's end spot, a site point), a place's slot or a person's spot. */
export type AtRef = AnchorName | { place: PlaceId; slot: number } | { npc: NpcId };

/**
 * A position: the reference's spot, then metres along its facing (`fwd`) and to its right (`right`), `up` metres above the
 * ground (the standing eye when left out), and `turn` radians added to the way it faces.
 */
export interface At {
  ref: AtRef;
  fwd?: number;
  right?: number;
  up?: number;
  turn?: number;
}

/** What `At`s are measured from: the player's end spot, who is where when the scene starts, the places, and the beat's site. */
export interface AnchorCtx {
  player: Spot;
  npc(id: NpcId): Spot;
  place(p: PlaceId, slot: number): Spot;
  site: SceneSite;
}

/**
 * The people's measured eye line in metres above the feet, standing idle and sitting: the height a camera aims at to put a
 * face mid-frame (a look's `up`). It is render's `EYE_LINE`, copied here because scene files never import render; a test
 * keeps the two equal.
 */
export const FACE_UP: { readonly stand: number; readonly sit: number } = { stand: 1.57, sit: 1.37 };

/** `at`, aimed at the face of a person standing (or sitting): for a camera's `look` only, never for a mark, a walk target or an eye. It returns a copy and replaces any `up` already on `at`. */
export function atFace(at: At, pose: keyof typeof FACE_UP = 'stand'): At {
  return { ...at, up: FACE_UP[pose] };
}

export interface Placed {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

const yawToward = (fromX: number, fromZ: number, toX: number, toZ: number): number => Math.atan2(toX - fromX, -(toZ - fromZ));

function spotOf(ref: AtRef, a: AnchorCtx): Spot & { y?: number } {
  if (typeof ref === 'string') {
    if (ref === 'player') return a.player;
    const spot = a.site[ref];
    if (!spot) throw new Error(`the anchor "${ref}" is not placed`);
    return spot;
  }
  return 'npc' in ref ? a.npc(ref.npc) : a.place(ref.place, ref.slot);
}

/** The world position and facing an `At` means. Forward is (sin yaw, -cos yaw), right is (cos yaw, sin yaw). */
export function resolveAt(at: At, a: AnchorCtx): Placed {
  const s = spotOf(at.ref, a);
  const fwd = at.fwd ?? 0, right = at.right ?? 0;
  const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
  return {
    x: s.x + sin * fwd + cos * right,
    // A site's spot may stand raised (beta stage 11: the top Sunset is watched from): every height is measured from it.
    y: (at.up ?? CONFIG.PLAYER.eye) + (s.y ?? 0),
    z: s.z - cos * fwd + sin * right,
    yaw: s.yaw + (at.turn ?? 0),
  };
}

// --- The tracks ----------------------------------------------------------------------------------------------------

/**
 * A camera key. Keys ease (smoothstep) from the one before; a `cut` key jumps there at its `t`. A key `of` someone is a
 * shot of them: with them gone from the scene (`site.gone`) it is left out, and the camera stays with the keys before
 * it. The first key always stands.
 */
export interface CamKey {
  t: number;
  eye: At;
  look: At;
  fov?: number;
  cut?: boolean;
  of?: NpcId;
}

/**
 * A "you" key, on a scene's third track: where you stand from `t`, `at.up` your feet's height (0 when left out), facing
 * `at`'s way. Keys ease (smoothstep) from the one before, the facing the short way round; a `cut` key jumps there at its `t`.
 */
export interface YouKey {
  t: number;
  at: At;
  cut?: boolean;
}

/**
 * An order to one actor from `t`. With `to` it walks there in a straight line (`speed` m/s) in `motion` (walk when left
 * out), then stands facing `face` when given, else the way it walked, in `then` when given, else in its resting motion
 * (the cast's, or the last stay-put mark's). Without `to` it stays: `motion` becomes its resting motion and `face` turns it
 * at once. `then` is how to pose on arrival whenever the arrival is: a later mark may not come before the walk can end.
 */
export interface ActorMark {
  who: NpcId;
  t: number;
  to?: At;
  speed?: number;
  motion?: SceneMotion;
  then?: SceneMotion;
  face?: At;
}

/**
 * A group placed from `site.crowd`: in `rows` rows `gap` m apart, centred on `at`, facing its way, the rows stretching
 * behind it. With `to` the group walks there from `t` (0 when left out) in `motion`, then stands; without it, `motion` is
 * how it stands.
 */
export interface Crowd {
  at: At;
  to?: At;
  t?: number;
  rows: number;
  gap: number;
  motion: SceneMotion;
}

export type Speaker = NpcId | 'you' | { crowd: number } | null;

/** A subtitle. `for` defaults to `readFor(text)`. */
export interface SubLine {
  t: number;
  who: Speaker;
  text: string;
  for?: number;
}

/** What happens at `t` and only then: the one-shot cues, presentation only (a beat acts on `sceneDone`, never on these). */
export type SceneCue = { t: number } & (
  | { kind: 'sound'; id: StorySound; at?: At }
  | { kind: 'fade'; to: number; over: number }
  | { kind: 'flash'; over: number }
  | { kind: 'lights'; level: number; over: number }
  /** `over`: for a cage `rising`, how many seconds its ease up takes, so a later `open` cue can come while the car is still rising (see storyCage); without it the ease runs to the next cage cue. */
  | { kind: 'prop'; id: StoryPropId; state: string; at?: At; over?: number }
  | { kind: 'card'; text: string; for: number }
  /**
   * A line the dev types in their caption (the dev's layer, never a subtitle: S0), id'd for the Log tab. `only`: a tag
   * of story/endingVariants that must hold for the run (`clean`, `knows`, `first`…), else the line is not said.
   */
  | { kind: 'dev'; id: string; text: string; only?: string }
  /** A special screen over the world (§17.10: the uninstall window, the folder, the `_cut/` bar…) put in `state`; `off` takes it down. A scene's end takes every one down. */
  | { kind: 'screen'; id: string; state: string }
  /** Beta stage 11: an ending's special screen or effect (story/endingFx) put up, changed or taken down; a change takes `over` s. */
  | { kind: 'fx'; fx: EndingFx; state: string; over?: number }
);

export interface CastMember {
  who: NpcId;
  at: At;
  motion?: SceneMotion;
}

export interface Scene {
  id: SceneId;
  length: number;
  letterbox: boolean;
  cast: CastMember[];
  crowd?: Crowd;
  camera: CamKey[];
  /** A moving platform carries both the eye and its target while the camera pans independently. */
  cameraHeight?: (seconds: number) => number;
  marks: ActorMark[];
  lines: SubLine[];
  cues: SceneCue[];
  /** Where the player is handed back, when it is not where they stood. */
  endAt?: At;
  /**
   * The scene in third person, made by hand: where you stand and the camera that films you. Without it, third person
   * films the scene as it was written, from its own camera with no body: the frames first person draws (R29).
   */
  third?: { you: readonly YouKey[]; camera: readonly CamKey[] };
}

export interface SceneFrame {
  cam: { x: number; y: number; z: number; lookX: number; lookY: number; lookZ: number; fov: number };
  /**
   * You, for third person: your feet's point and the way you face, from the scene's third track; null for a scene with
   * none, which third person films as written, with no body (R29). How your legs go is your figure's own: it keeps pace
   * with how fast this point moves (R18).
   */
  you: { x: number; y: number; z: number; yaw: number } | null;
  /** The scene's own third-person camera (its third track's), or null for a scene with none: then `cam` alone (R29). */
  third: SceneFrame['cam'] | null;
  actors: { who: NpcId; x: number; z: number; yaw: number; motion: SceneMotion }[];
  line: { who: NpcId | 'you' | null; text: string } | null;
  /** 0 clear, 1 black. */
  fade: number;
  /** 0 none, 1 white. */
  flash: number;
  /** 1 as the world is, 0 dark. */
  lights: number;
  /** The share of the screen's height each bar takes: 0 for a scene with none, easing (smoothstep) up to `SCENES.letterbox` over `SCENES.barsIn` and back to 0 over the same time before the end. */
  letterbox: number;
  card: string | null;
  props: PropView[];
}

/** A scene with a third track: third person films it with you in it (R29). No scene has one yet: Found is filmed as written. */
export type ThirdScene = Scene & { third: NonNullable<Scene['third']> };
/** A frame of a ThirdScene: you and its third camera are always there. */
export interface ThirdFrame extends SceneFrame {
  you: NonNullable<SceneFrame['you']>;
  third: SceneFrame['cam'];
}

/** An actor's pace when a mark names none. */
export const ACTOR_SPEED = 1.4;
/** A camera's field of view when a key names none, in degrees. */
const DEFAULT_FOV = 70;

/** How long a line stays up: `max(readMin, chars / readRate)`. */
export function readFor(text: string): number {
  return Math.max(CONFIG.SCENES.readMin, text.length / CONFIG.SCENES.readRate);
}

const smoothstep = (u: number): number => u * u * (3 - 2 * u);
const lerp = (a: number, b: number, u: number): number => a + (b - a) * u;
const lineEnd = (l: SubLine): number => l.t + (l.for ?? readFor(l.text));
const byTime = <T extends { t: number }>(xs: readonly T[]): T[] => xs.map((x, i) => [x, i] as const).sort((p, q) => p[0].t - q[0].t || p[1] - q[1]).map((p) => p[0]);

// --- Camera --------------------------------------------------------------------------------------------------------

/** The key in force at `t` (the last at or before it), and the next one when `t` is easing toward it: none when that is a cut, or `t` is not past the key in force. */
function keysAt<K extends { t: number; cut?: boolean }>(keys: readonly K[], t: number): { k: K; next: K | null } {
  let i = 0;
  while (i + 1 < keys.length && keys[i + 1].t <= t) i++;
  const k = keys[i], next = keys[i + 1];
  return { k, next: next && !next.cut && next.t > k.t && t > k.t ? next : null };
}

function cameraAt(all: readonly CamKey[], t: number, a: AnchorCtx): SceneFrame['cam'] {
  const gone = a.site.gone;
  const keys = gone?.length ? all.filter((k, n) => n === 0 || k.of === undefined || !gone.includes(k.of)) : all;
  const { k, next } = keysAt(keys, t);
  const place = (key: CamKey) => ({ eye: resolveAt(key.eye, a), look: resolveAt(key.look, a), fov: key.fov ?? DEFAULT_FOV });
  const from = place(k);
  let eye = from.eye, look = from.look, fov = from.fov;
  if (next) {
    const to = place(next);
    const u = smoothstep((t - k.t) / (next.t - k.t));
    eye = { x: lerp(eye.x, to.eye.x, u), y: lerp(eye.y, to.eye.y, u), z: lerp(eye.z, to.eye.z, u), yaw: 0 };
    look = { x: lerp(look.x, to.look.x, u), y: lerp(look.y, to.look.y, u), z: lerp(look.z, to.look.z, u), yaw: 0 };
    fov = lerp(fov, to.fov, u);
  }
  return { x: eye.x, y: eye.y, z: eye.z, lookX: look.x, lookY: look.y, lookZ: look.z, fov };
}

// --- You (third person) --------------------------------------------------------------------------------------------

/** Where a "you" key's `at` puts your feet: its `up` over the ground, 0 when left out (resolveAt's own default is the eye). */
const feetAt = (at: At, a: AnchorCtx): Placed => resolveAt({ ...at, up: at.up ?? 0 }, a);

/** `x` wrapped to [−π, π]: the short way round. */
const wrapPi = (x: number): number => x - 2 * Math.PI * Math.round(x / (2 * Math.PI));

/**
 * You at `t`, from a third track's "you" keys, eased as the camera is, the facing the short way round. A scene with no
 * third track has no you (R29). Whether you walk, and how fast your legs go, your figure reads off how far this point
 * moves frame to frame (render/playerFigure playerGait): a scene has no say of its own.
 */
function youAt(third: NonNullable<Scene['third']>, t: number, a: AnchorCtx): NonNullable<SceneFrame['you']> {
  const { k, next } = keysAt(third.you, t);
  const from = feetAt(k.at, a);
  if (!next) return { x: from.x, y: from.y, z: from.z, yaw: from.yaw };
  const to = feetAt(next.at, a);
  const u = smoothstep((t - k.t) / (next.t - k.t));
  return {
    x: lerp(from.x, to.x, u),
    y: lerp(from.y, to.y, u),
    z: lerp(from.z, to.z, u),
    yaw: from.yaw + wrapPi(to.yaw - from.yaw) * u,
  };
}

// --- Actors --------------------------------------------------------------------------------------------------------

interface Pose {
  x: number;
  z: number;
  yaw: number;
  motion: SceneMotion;
}

/** Walks `start` through its marks (in time order) to `t`. */
function actorAt(start: Placed, rest0: SceneMotion, marks: readonly ActorMark[], t: number, a: AnchorCtx): Pose {
  let x = start.x, z = start.z, yaw = start.yaw, rest = rest0;
  for (let i = 0; i < marks.length; i++) {
    const m = marks[i];
    if (m.t > t) break;
    const nextT = marks[i + 1]?.t ?? Infinity;
    if (m.to) {
      const to = resolveAt(m.to, a);
      const dist = Math.hypot(to.x - x, to.z - z);
      const dur = dist / (m.speed ?? ACTOR_SPEED);
      const travel = dist > 0 ? yawToward(x, z, to.x, to.z) : yaw;
      const until = Math.min(t, nextT);
      if (until - m.t < dur) {
        const u = (until - m.t) / dur;
        const px = lerp(x, to.x, u), pz = lerp(z, to.z, u);
        if (t < nextT) return { x: px, z: pz, yaw: travel, motion: m.motion ?? 'walk' };
        // The next mark cuts this walk short: it starts from where the actor had got to.
        x = px; z = pz; yaw = travel;
        continue;
      }
      x = to.x; z = to.z; yaw = travel;
      if (m.then) rest = m.then;
    } else if (m.motion) rest = m.motion;
    if (m.face) {
      const f = resolveAt(m.face, a);
      if (Math.hypot(f.x - x, f.z - z) > 1e-6) yaw = yawToward(x, z, f.x, f.z);
      else yaw = f.yaw;
    }
  }
  return { x, z, yaw, motion: rest };
}

/** Where each of `n` crowd members stands in a block of `rows` rows centred on `c`, facing its way. */
function crowdSlots(c: Placed, n: number, rows: number, gap: number): { x: number; z: number }[] {
  const r = Math.max(1, Math.floor(rows));
  const cols = Math.ceil(n / r);
  const sin = Math.sin(c.yaw), cos = Math.cos(c.yaw);
  const out: { x: number; z: number }[] = [];
  for (let i = 0; i < n; i++) {
    const row = Math.floor(i / cols), col = i % cols;
    const inRow = Math.min(cols, n - row * cols);
    const right = (col - (inRow - 1) / 2) * gap, fwd = -row * gap;
    out.push({ x: c.x + sin * fwd + cos * right, z: c.z - cos * fwd + sin * right });
  }
  return out;
}

function crowdAt(crowd: Crowd, members: readonly NpcId[], t: number, a: AnchorCtx): SceneFrame['actors'] {
  const from = resolveAt(crowd.at, a);
  const here = crowdSlots(from, members.length, crowd.rows, crowd.gap);
  if (!crowd.to) return members.map((who, i) => ({ who, x: here[i].x, z: here[i].z, yaw: from.yaw, motion: crowd.motion }));
  const to = resolveAt(crowd.to, a);
  const there = crowdSlots(to, members.length, crowd.rows, crowd.gap);
  const dist = Math.hypot(to.x - from.x, to.z - from.z);
  const dur = dist / ACTOR_SPEED;
  const since = t - (crowd.t ?? 0);
  if (since <= 0) return members.map((who, i) => ({ who, x: here[i].x, z: here[i].z, yaw: from.yaw, motion: 'idle' }));
  const moving = since < dur;
  const u = moving ? since / dur : 1;
  const travel = dist > 0 ? yawToward(from.x, from.z, to.x, to.z) : from.yaw;
  return members.map((who, i) => ({
    who,
    x: lerp(here[i].x, there[i].x, u),
    z: lerp(here[i].z, there[i].z, u),
    yaw: moving ? travel : to.yaw,
    motion: moving ? crowd.motion : 'idle',
  }));
}

// --- Cues ----------------------------------------------------------------------------------------------------------

/** A level that moves to each cue's target over its `over` seconds, starting from wherever the last one had got to. */
function ramp(cues: readonly { t: number; to: number; over: number }[], initial: number, t: number): number {
  const at = (f: number, to: number, t0: number, over: number, now: number) => (over <= 0 || now >= t0 + over ? to : f + ((to - f) * (now - t0)) / over);
  let from = initial, to = initial, t0 = -Infinity, over = 0;
  for (const c of cues) {
    if (c.t > t) break;
    from = at(from, to, t0, over, c.t);
    to = c.to; t0 = c.t; over = c.over;
  }
  return at(from, to, t0, over, t);
}

const fadeAt = (s: Scene, t: number): number =>
  ramp(byTime(s.cues).flatMap((c) => (c.kind === 'fade' ? [{ t: c.t, to: c.to, over: c.over }] : [])), 0, t);
const lightsAt = (s: Scene, t: number): number =>
  ramp(byTime(s.cues).flatMap((c) => (c.kind === 'lights' ? [{ t: c.t, to: c.level, over: c.over }] : [])), 1, t);

function flashAt(s: Scene, t: number): number {
  let v = 0;
  for (const c of s.cues) if (c.kind === 'flash' && c.over > 0 && t >= c.t && t < c.t + c.over) v = Math.max(v, 1 - (t - c.t) / c.over);
  return v;
}

/** The anchors some props stand at when a cue gives no `at`. The others (the shaft, stone, slab, timber and core) need an `at`. */
const PROP_ANCHORS: Readonly<Partial<Record<StoryPropId, AnchorName>>> = {
  cage: 'cage', trap: 'trap', socket: 'socket', beyond: 'beyond', burrow: 'burrow', heart: 'heart', garden: 'garden',
};

type PropCue = SceneCue & { kind: 'prop' };

/** Where a prop cue puts its prop: its `at`, else its own anchor; null when it has neither (or the site did not place it). */
function propPlace(c: PropCue, a: AnchorCtx): Placed | null {
  const home = PROP_ANCHORS[c.id];
  const at = c.at ?? (home ? { ref: home } : null);
  if (!at) return null;
  try {
    return resolveAt(at, a);
  } catch {
    return null;
  }
}

/**
 * A prop's yaw in the prop frame (`PropView.yaw`, three's `rotation.y`, +z the prop's front) from a scene `At`'s yaw. A
 * scene's yaw is the people's: forward is (sin yaw, -cos yaw). Three turns the opposite way about the vertical, so the
 * one is the other's negative. Written `0 - yaw` so a yaw of 0 stays 0, never -0.
 */
export const propYawFromScene = (yaw: number): number => 0 - yaw;

/**
 * The props the cues have set by `t`, last state each, in the prop frame (each cue's yaw goes through `propYawFromScene`).
 * A prop that cannot be placed is left out: a frame never throws for one.
 */
function propsAt(s: Scene, t: number, a: AnchorCtx): PropView[] {
  const last = new Map<StoryPropId, PropCue>();
  for (const c of byTime(s.cues)) if (c.kind === 'prop' && c.t <= t) last.set(c.id, c);
  return [...last.values()].flatMap((c) => {
    const p = propPlace(c, a);
    return p ? [{ id: c.id, state: c.state, x: p.x, z: p.z, yaw: propYawFromScene(p.yaw) }] : [];
  });
}

/**
 * The line up at `t`. A crowd line is said by whoever stands at its place in `site.crowd`; when nobody does (a crowd of
 * none, one or two), it is dropped, so a small crowd never leaves a line on screen with no one to say it. In a scene with
 * a crowd, a line named for someone not cast is theirs to say from the crowd: it is dropped when they are not in it.
 */
function lineAt(s: Scene, t: number, a: AnchorCtx): SceneFrame['line'] {
  const l = byTime(s.lines).find((x) => t >= x.t && t < lineEnd(x));
  if (!l) return null;
  if (typeof l.who === 'object' && l.who !== null) {
    const who = a.site.crowd?.[l.who.crowd];
    return who === undefined ? null : { who, text: l.text };
  }
  const named = l.who;
  if (named !== null && named !== 'you' && a.site.gone?.includes(named)) return null; // nobody gone says a line
  if (named !== null && named !== 'you' && s.crowd && !s.cast.some((c) => c.who === named) && !(a.site.crowd ?? []).includes(named)) return null;
  return { who: l.who, text: l.text };
}

/** The scene at time `t` (clamped to 0..length), pure: the same scene, time and anchors always give the same frame. */
export function sceneFrame(s: ThirdScene, t: number, a: AnchorCtx): ThirdFrame;
export function sceneFrame(s: Scene, t: number, a: AnchorCtx): SceneFrame;
export function sceneFrame(s: Scene, t: number, a: AnchorCtx): SceneFrame {
  const now = Math.min(Math.max(t, 0), s.length);
  const marks = byTime(s.marks);
  const actors: SceneFrame['actors'] = s.cast.filter((c) => !a.site.gone?.includes(c.who)).map((c) => {
    const start = resolveAt(c.at, a);
    const mine = marks.filter((m) => m.who === c.who);
    return { who: c.who, ...actorAt(start, c.motion ?? 'idle', mine, now, a) };
  });
  if (s.crowd) actors.push(...crowdAt(s.crowd, a.site.crowd ?? [], now, a));
  const card = s.cues.find((c) => c.kind === 'card' && now >= c.t && now < c.t + c.for);
  const cam = cameraAt(s.camera, now, a);
  if (s.cameraHeight) {
    const rise = s.cameraHeight(now);
    cam.y += rise;
    cam.lookY += rise;
  }
  return {
    cam,
    actors,
    line: lineAt(s, now, a),
    fade: fadeAt(s, now),
    flash: flashAt(s, now),
    lights: lightsAt(s, now),
    letterbox: s.letterbox ? CONFIG.SCENES.letterbox * smoothstep(Math.min(1, now / CONFIG.SCENES.barsIn, (s.length - now) / CONFIG.SCENES.barsIn)) : 0,
    card: card && card.kind === 'card' ? card.text : null,
    props: propsAt(s, now, a),
    you: s.third ? youAt(s.third, now, a) : null,
    third: s.third ? cameraAt(s.third.camera, now, a) : null,
  };
}

/**
 * The cues in `(t0, t1]`, in time order: each fires once however the frames split a scene. The first call of a scene
 * passes a `t0` below 0 so a cue at 0 is not missed.
 */
export function cuesBetween(s: Scene, t0: number, t1: number): SceneCue[] {
  return byTime(s.cues).filter((c) => c.t > t0 && c.t <= t1);
}

/** Where the player is handed back: `endAt`, else where they stood. */
export function sceneEnd(s: Scene, a: AnchorCtx): Spot {
  if (!s.endAt) return a.player;
  const p = resolveAt(s.endAt, a);
  return { x: p.x, z: p.z, yaw: p.yaw };
}

// --- Checks --------------------------------------------------------------------------------------------------------

/** One world a scene must fit: where the anchors fall, and whether a point is inside a wall or a solid. */
export interface SceneProbe {
  anchors: AnchorCtx;
  blocked(x: number, z: number): boolean;
}

const lengthLimit = (s: Scene): number =>
  (GATE_SCENES as readonly SceneId[]).includes(s.id) ? CONFIG.SCENES.gateMax : CONFIG.SCENES.sceneMax;

const clip = (text: string): string => (text.length > 40 ? `${text.slice(0, 40)}...` : text);

/** What is wrong with a scene, as plain sentences; none when it is sound. Each probe is one world's anchors. */
export function checkScene(s: Scene, probes: readonly SceneProbe[]): string[] {
  const found = new Set<string>();
  const fault = (m: string) => found.add(`${s.id}: ${m}`);

  const max = lengthLimit(s);
  if (s.length > max) fault(`${s.length} s long, over the ${max} s limit`);

  if (s.camera.length === 0) fault('no camera keys');
  else {
    if (s.camera[0].t !== 0) fault(`the first camera key is at ${s.camera[0].t}, not 0`);
    if (s.camera.some((k, i) => i > 0 && k.t < s.camera[i - 1].t)) fault('the camera keys are not in time order');
    if (s.camera[s.camera.length - 1].t > s.length) fault('a camera key falls after the scene ends');
  }
  // The third track's two runs of keys, each as the camera's: from 0, in time order, none after the end.
  const track = (what: string, keys: readonly { t: number }[]) => {
    if (keys.length === 0) {
      fault(`the third track has no ${what} keys`);
      return;
    }
    if (keys[0].t !== 0) fault(`the third track's first ${what} key is at ${keys[0].t}, not 0`);
    if (keys.some((k, i) => i > 0 && k.t < keys[i - 1].t)) fault(`the third track's ${what} keys are not in time order`);
    if (keys.some((k) => k.t > s.length)) fault(`a third track ${what} key falls after the scene ends`);
  };
  if (s.third) {
    track('"you"', s.third.you);
    track('camera', s.third.camera);
  }

  const sorted = byTime(s.lines);
  for (const l of s.lines) {
    if (l.text.length > TALK_LIMITS.line) fault(`a line over ${TALK_LIMITS.line} characters: ${clip(l.text)}`);
    if (lineEnd(l) > s.length) fault(`a line runs past the end: ${clip(l.text)}`);
  }
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].t < lineEnd(sorted[i - 1])) fault(`two lines overlap: ${clip(sorted[i - 1].text)} and ${clip(sorted[i].text)}`);
  }

  // Beta stage 11: the dev's lines fit the caption, and each effect is one the game knows, in a state it has.
  for (const c of s.cues) {
    if (c.kind === 'dev' && finalText(c.text).length > CAPTION_COLS * CAPTION_ROWS) fault(`a dev line over ${CAPTION_COLS * CAPTION_ROWS} characters: ${clip(c.text)}`);
    if (c.kind === 'fx' && (!isEndingFx(c.fx) || !FX_STATES[c.fx].includes(c.state))) fault(`an effect the game has not: ${String(c.fx)} ${c.state}`);
    if ((c.kind === 'dev' || c.kind === 'fx') && c.t > s.length) fault(`a ${c.kind} cue falls after the scene ends`);
  }

  const cast = s.cast.map((c) => c.who);
  const seen = new Set<NpcId>();
  for (const who of cast) {
    if (seen.has(who)) fault(`${who} is in the cast twice`);
    seen.add(who);
  }
  for (const m of s.marks) if (!seen.has(m.who)) fault(`a mark names ${m.who}, who is not in the cast`);

  const ends = fadeAt(s, s.length) >= 1;
  probes.forEach((probe, n) => {
    const a = probe.anchors;
    const where = `probe ${n}`;
    const crowd = a.site.crowd ?? [];
    for (const l of s.lines) {
      if (l.who === null || l.who === 'you') continue;
      if (typeof l.who === 'object') {
        if (!s.crowd || l.who.crowd >= crowd.length || l.who.crowd < 0) fault(`a line is spoken by crowd member ${l.who.crowd}, who is not there (${where})`);
      } else if (!seen.has(l.who) && !crowd.includes(l.who)) fault(`${l.who} speaks but is not in the cast or the crowd`);
    }
    try {
      const stand = (what: string, p: { x: number; z: number }) => {
        if (probe.blocked(p.x, p.z)) fault(`${what} inside a wall or a solid (${where})`);
      };
      for (const c of s.cast) stand(`${c.who} starts`, resolveAt(c.at, a));
      for (const m of s.marks) if (m.to) stand(`${m.who}'s mark at ${m.t} s is`, resolveAt(m.to, a));
      const ordered = byTime(s.marks);
      for (const c of s.cast) {
        let from = resolveAt(c.at, a), free = 0;
        for (const m of ordered) {
          if (m.who !== c.who) continue;
          if (m.t < free - 1e-6) fault(`${c.who}'s mark at ${m.t} s comes before its walk can arrive, at ${free.toFixed(2)} s (${where})`);
          if (!m.to) continue;
          const to = resolveAt(m.to, a);
          free = m.t + Math.hypot(to.x - from.x, to.z - from.z) / (m.speed ?? ACTOR_SPEED);
          from = to;
        }
      }
      if (s.crowd) {
        const { rows, gap } = s.crowd;
        const place = (at: At) => crowdSlots(resolveAt(at, a), crowd.length, rows, gap);
        place(s.crowd.at).forEach((p, i) => stand(`crowd member ${crowd[i]} starts`, p));
        if (s.crowd.to) place(s.crowd.to).forEach((p, i) => stand(`crowd member ${crowd[i]} ends`, p));
      }
      if (s.camera.length > 0 && !ends) {
        const eye = resolveAt(s.camera[s.camera.length - 1].eye, a);
        const end = sceneEnd(s, a);
        const off = Math.hypot(eye.x - end.x, eye.y - CONFIG.PLAYER.eye, eye.z - end.z);
        if (off > CONFIG.SCENES.endEye) fault(`the last camera key is ${off.toFixed(2)} m from the player's eye, over ${CONFIG.SCENES.endEye} (${where})`);
      }
      if (s.third) {
        for (const k of s.third.you) feetAt(k.at, a);
        for (const k of s.third.camera) { resolveAt(k.eye, a); resolveAt(k.look, a); }
        // In third person you are handed back where you were last shown: on the ground at the end spot.
        const last = s.third.you[s.third.you.length - 1];
        if (last && !ends) {
          const feet = feetAt(last.at, a), end = sceneEnd(s, a);
          const off = Math.hypot(feet.x - end.x, feet.y, feet.z - end.z);
          if (off > CONFIG.SCENES.endEye) fault(`the third track's last "you" key is ${off.toFixed(2)} m from the hand-back spot, over ${CONFIG.SCENES.endEye} (${where})`);
        }
      }
      for (const c of s.cues) {
        if (c.kind === 'prop') {
          if (!c.at && !PROP_ANCHORS[c.id]) fault(`a prop cue for ${c.id} at ${c.t} s has no \`at\`, and ${c.id} has no anchor of its own`);
          else if (!propPlace(c, a)) fault(`a prop cue for ${c.id} at ${c.t} s has no place: its anchor is not placed (${where})`);
        } else if (c.kind === 'sound' && c.at) resolveAt(c.at, a);
      }
      for (const k of s.camera) { resolveAt(k.eye, a); resolveAt(k.look, a); }
      for (const m of s.marks) if (m.face) resolveAt(m.face, a);
    } catch (e) {
      fault(`${e instanceof Error ? e.message : String(e)} (${where})`);
    }
  });
  return [...found];
}

// --- Skipping and waiting ------------------------------------------------------------------------------------------

/**
 * The hold-to-skip ring. It fires once after `SCENES.skipHold` s held, and not again until the key is let go, so a hold
 * never carries into the next scene: `reset()` at a scene's start keeps a key still held from counting.
 */
export class SkipHold {
  private held = 0;
  private latched = false;

  /** Feed one frame; true on the frame the hold completes. */
  update(held: boolean, dt: number): boolean {
    if (!held) {
      this.held = 0;
      this.latched = false;
      return false;
    }
    if (this.latched) return false;
    this.held += dt;
    if (this.held < CONFIG.SCENES.skipHold) return false;
    this.latched = true;
    return true;
  }

  /** How full the ring is, 0..1. */
  get progress(): number {
    return Math.min(1, this.held / CONFIG.SCENES.skipHold);
  }

  reset(): void {
    if (this.held > 0) this.latched = true;
    this.held = 0;
  }
}

export interface SceneCall {
  id: SceneId;
  site?: SceneSite;
}

/**
 * Scenes waiting their turn, first in first out. A scene already waiting is not queued twice. One pushed `first` goes
 * ahead of those waiting (stage 10: an ending's movie, since the ending is reached now and nothing may play before it).
 */
export class SceneQueue {
  private waiting: SceneCall[] = [];

  push(c: SceneCall, first = false): void {
    if (this.waiting.some((w) => w.id === c.id)) return;
    if (first) this.waiting.unshift(c);
    else this.waiting.push(c);
  }

  /** The next scene when `may` (nothing is playing and the game is free), else none. */
  next(may: boolean): SceneCall | null {
    return may ? (this.waiting.shift() ?? null) : null;
  }

  get size(): number {
    return this.waiting.length;
  }

  /** The scene that starts next, still waiting; null with none. */
  get head(): SceneCall | null {
    return this.waiting[0] ?? null;
  }
}

/** A scene waits while a talk, a menu, a blackout, a hiding spot or a hidden tab is up. */
export function sceneMayStart(s: { talking: boolean; menuOpen: boolean; blackout: boolean; hidden: boolean; tabHidden: boolean }): boolean {
  return !(s.talking || s.menuOpen || s.blackout || s.hidden || s.tabHidden);
}

import { CONFIG } from '../config';
import { segmentEntry, type WallBox } from '../core/wallBoxes';

// The third-person chase camera's maths (view 2): a camera behind and above you on an arm from a pivot over your head,
// that pitch swings round the pivot, right-button orbits, and walls, doors and props (moving ones too) cut short. Also
// the body's turn, the lantern's hand, a talk's two-shot from the side, the ease into a scene filmed as written, and the
// hand-back blend from a scene's last camera. Pure: no three, no DOM. Game hands `cam` to the scene kit's placeCamera.
//
// Yaw is a Player's: 0 faces −z, increasing clockwise, so forward is (sin yaw, −cos yaw) and right is (cos yaw, sin yaw).
// A positive pitch looks up. A down-angle is the camera's angle below the pivot, as seen from the pivot.

const C = CONFIG.CHASE;
const DEG = Math.PI / 180;
/** Up the wall: see ChaseRig.follow's `open`. */
const OVER = C.over, OVER_HEAD = OVER.head * DEG, OVER_TURN = (OVER.down - C.down) * DEG, OVER_MAX = 80 * DEG;
const DOWN = C.down * DEG, DOWN_MIN = C.pitchMin * DEG, DOWN_MAX = C.pitchMax * DEG;

/** The pivot's height over the feet at the standing eye: `overHead` over the head top, less the drop along the 13° line. */
export const PIVOT_Y = C.headTop + C.overHead - C.back * Math.tan(DOWN);
/** The full arm from the pivot to the camera: `back` m flat on the 13° line. The orbit's constant radius. */
export const ARM = C.back / Math.cos(DOWN);
/** The frame a third-person talk or scene is made for: 16:9. */
const WIDE = 16 / 9;
/** How far wideFov may open a fov: its half-angle's tangent at most this many times the given one's. */
const WIDE_CAP = 1.5;
/** The talk's camera from the midpoint between you: `talk.dist` m flat, `talk.angle`° off your line, this far back along it and aside. */
const TALK_BACK = C.talk.dist * Math.cos(C.talk.angle * DEG), TALK_ASIDE = C.talk.dist * Math.sin(C.talk.angle * DEG);

/** A bend is clear of a box by this (m): half a head's width. */
const BEND_ROOM = 0.15;
/** The points along a bend's reach that are tried against a box: nearer together than the thinnest rail is wide with its room. */
const BEND_SAMPLES = 5;
/** bendYaw turns a twelfth of a turn at a time, this many times at most either way: a quarter turn. */
const BEND_STEP = Math.PI / 6, BEND_TURNS = 3;

/**
 * Indoors (base detail part 6.7): while the pivot is in a walk-in house's room the camera keeps `under` m beneath its
 * ceiling; and a frame turned first person by a short arm stays first person until the arm has had `room` m of room for
 * `hold` s (the doorway flicker guard).
 */
export const INDOOR = Object.freeze({ under: 0.3, room: 0.9, hold: 0.25 });

/** A camera: where it is, the point it looks at, and its vertical fov in degrees. StoryCam's shape. */
export interface ChaseCam { x: number; y: number; z: number; lookX: number; lookY: number; lookZ: number; fov: number }
/** A point in the world. */
export interface Spot3 { x: number; y: number; z: number }
/** The height of a roof over (x, z); Infinity under the open sky. */
export type RoofOver = (x: number, z: number) => number;
/** What the chase follows: a Player is one. */
export interface ChaseFrom { x: number; z: number; yaw: number; pitch: number }
/** You in a scene: `y` is the feet, `yaw` the way you face. */
export interface SceneYou { x: number; y: number; z: number; yaw: number }

/**
 * The chase camera's state: the eased arm, the orbit and its return, the hand-back blend and the body's facing. Each
 * placing call (follow, talk) writes `cam` and `hand` and says whether it placed the camera; false means draw that
 * frame from the first-person eye with the body hidden. film and ease always place it. All of it is made here, once: no
 * call allocates.
 */
export class ChaseRig {
  /** The camera as placed: valid after a placing call returned true, or after film. */
  readonly cam: ChaseCam;
  /** The lantern's point: valid after a placing call returned true, or after film. */
  readonly hand: Spot3;
  /** The way the body faces, as a yaw. */
  bodyYaw = 0;
  /** The chase arm, eased: in at once, out at `outSpeed`. Talks and scenes leave it as it is. */
  arm = ARM;
  /** How far the camera has gone up the wall behind you (m), eased: 0 in the plain chase. */
  private lift = 0;
  /** How much wider than its own the view is up there (degrees), eased. */
  private wide = 0;
  private readonly fov: number;
  /** The arm of the last placing call (the full arm for a film); under `bodyArm` the body is hidden. */
  private shownArm = 0;
  private held = false;
  private orbitYaw = 0;
  private orbitPitch = 0;
  /** Seconds into the orbit's return, from the offsets it started at; −1 when none is running. */
  private backT = -1;
  private backYaw = 0;
  private backPitch = 0;
  /** The scene's last camera, and seconds into the hand-back blend from it; −1 when none is running. */
  private readonly from: ChaseCam;
  private blendT = -1;
  /** Indoors, first person held by the flicker guard (INDOOR), and the seconds the arm has had its room since. */
  private indoorHeld = false;
  private roomFor = 0;

  constructor(fov: number) {
    this.fov = fov;
    this.cam = { x: 0, y: 0, z: 0, lookX: 0, lookY: 0, lookZ: 0, fov };
    this.from = { x: 0, y: 0, z: 0, lookX: 0, lookY: 0, lookZ: 0, fov };
    this.hand = { x: 0, y: 0, z: 0 };
  }

  // ---- per call
  /** Whether the body is drawn: the last placing call's arm reached `bodyArm` (under it the camera is in your head). */
  get bodyShown(): boolean {
    return this.shownArm >= C.bodyArm;
  }

  /** How far the camera is from you, for the body's fade: the arm, or from up the wall the whole way down to you. */
  get reach(): number {
    return this.lift > 0 ? this.shownArm : this.arm;
  }

  /**
   * The right-button orbit, each frame. While `held`, the offsets take the look: yaw freely, pitch only as far as keeps the
   * down-angle within its clamp at the player's `pitch` (so a pull past the clamp is not stored up). On release the yaw
   * offset is wrapped to (−π, π] and both ease back to 0 over `orbitBack` (follow steps it); a fresh hold stops that
   * return where it is.
   */
  look(held: boolean, dYaw: number, dPitch: number, pitch: number): void {
    if (held) {
      this.held = true;
      this.backT = -1;
      this.orbitYaw += dYaw;
      this.orbitPitch = Math.min(DOWN - DOWN_MIN - pitch, Math.max(DOWN - DOWN_MAX - pitch, this.orbitPitch + dPitch));
    } else if (this.held) {
      this.held = false;
      this.orbitYaw = wrapPi(this.orbitYaw);
      this.backYaw = this.orbitYaw;
      this.backPitch = this.orbitPitch;
      this.backT = 0;
    }
  }

  /** Turns the body toward the way it walks or, standing, the camera's facing, at `turnRate` at most. */
  face(walking: boolean, walkYaw: number, cameraYaw: number, dt: number): void {
    this.bodyYaw = stepYaw(this.bodyYaw, walking ? walkYaw : cameraYaw, C.turnRate * dt);
  }

  /**
   * The chase behind `p`, whose eye is at `eye` (a crouch lowers the pivot with it): the orbit's return steps, the arm is
   * cut by `boxes` and eased, never left in any box's margin (marginStop: on past it, or short of it; R28, A), and under
   * `minArm` it answers false (draw first person; a running hand-back blend ends, as the view has already jumped).
   * Otherwise it places the camera, blended from a scene's last one while a hand-back runs, and hangs the hand by the
   * body's facing. A blend frame whose camera would stand in a box's margin ends the blend there: that frame and the rest
   * are the chase's own (A). `ceiling` is the room's while the pivot is inside a walk-in house (core/baseLayout roomAt),
   * Infinity outdoors: indoors the camera keeps INDOOR.under beneath it, and a frame turned first person stays so until
   * the arm has had INDOOR.room m of room for INDOOR.hold s, so a doorway's edge does not flicker the view. `roof` gives
   * the height of an open room's roof over the camera's own spot (core/baseLayout shelterRoof): it keeps as far beneath that.
   * `open` (out in the maze, nothing but sky over you): with a wall close behind you the camera goes up it and looks down
   * over your head, `over.lift` m at an arm of `over.full` or less, and opens its view, so such a frame is never first
   * person. (Blind rounds 3 to 6: with your back to a wall the screen was one stone of the wall across. Round 7: at 2.8 m
   * it was a jump onto the roof.)
   */
  follow(p: Readonly<ChaseFrom>, eye: number, boxes: readonly WallBox[], dt: number, feetY = 0, ceiling = Infinity, roof: RoofOver | null = null, open = false): boolean {
    this.stepOrbit(dt);
    const yaw = p.yaw + this.orbitYaw, down = chaseDown(p.pitch + this.orbitPitch);
    const dirX = -Math.sin(yaw), dirZ = Math.cos(yaw), reach = ARM * Math.cos(down);
    const cut = armCut(p.x, p.z, dirX, dirZ, reach, boxes);
    this.arm = ARM * marginStop(p.x, p.z, dirX, dirZ, reach, easeArm(this.arm, ARM * cut, dt) / ARM, cut, boxes);
    this.shownArm = this.arm;
    const indoors = ceiling < Infinity;
    const near = open ? smooth01((OVER.from - this.arm) / (OVER.from - OVER.full)) : 0;
    this.lift += Math.min(OVER.speed * dt, Math.max(-OVER.fall * dt, OVER.lift * near - this.lift));
    this.wide += Math.min(OVER.open * dt, Math.max(-OVER.close * dt, OVER.wide * near - this.wide));
    if (this.arm < C.minArm && !open) {
      this.lift = 0;
      this.wide = 0;
      this.blendT = -1;
      this.indoorHeld = indoors;
      this.roomFor = 0;
      return false;
    }
    if (this.indoorHeld) {
      if (!indoors) this.indoorHeld = false;
      else if (ARM * cut >= INDOOR.room) {
        this.roomFor += dt;
        if (this.roomFor >= INDOOR.hold) this.indoorHeld = false;
      } else this.roomFor = 0;
      if (this.indoorHeld) {
        this.blendT = -1;
        this.shownArm = 0;
        return false;
      }
    }
    this.pose(p.x, feetY + pivotHeight(eye), p.z, dirX, dirZ, down, this.arm, this.fov + this.wide);
    if (this.lift > 0) {
      this.raise(p, feetY, dirX, dirZ, down);
      this.shownArm = fromPivot(this.cam, p.x, feetY + pivotHeight(eye), p.z);
    }
    const top = roof === null ? ceiling : Math.min(ceiling, roof(this.cam.x, this.cam.z));
    if (this.cam.y > top - INDOOR.under) this.cam.y = top - INDOOR.under;
    if (this.blendT >= 0) {
      this.blendT += dt;
      const u = this.blendT / C.sceneBlend;
      if (u >= 1 || !blendClear(this.from, this.cam, u, p.x, p.z, boxes)) this.blendT = -1;
      else {
        blendCam(this.from, this.cam, u, this.cam);
        // The body from `bodyArm` out only: a blend from a scene's last camera (at your eye) starts inside your head (R29).
        this.shownArm = Math.min(this.arm, fromPivot(this.cam, p.x, feetY + pivotHeight(eye), p.z));
      }
    }
    handPoint(p.x, feetY, p.z, this.bodyYaw, this.hand);
    return true;
  }

  /**
   * A talk as a two-shot from the side (R16): with `d` the way from you to the partner and M the midpoint between you,
   * the camera stands `talk.dist` m from M, `talk.angle`° off the line through you both on the side behind you, at
   * `eye`, and looks at M `talk.lookUp` m up; the body turns to the partner. Your right first; if walls stand in it (the
   * flat line from M to the camera, grown by `clear`, meets a box, or the camera's line to your head or to the partner's
   * meets one as it stands, a thin one too, and furniture as high as a face: nothing may stand between the camera and a
   * face) your left; if both, it
   * answers false and the talk is drawn first person. A talk framing is never cut short. The chase arm is left as it was. A hand-back blend still
   * running ends (R14): the talk is on screen now, so after it the chase is placed plainly, never blended from a
   * scene's stale camera.
   */
  talk(p: Readonly<ChaseFrom>, eye: number, partnerX: number, partnerZ: number, boxes: readonly WallBox[]): boolean {
    this.blendT = -1;
    let dx = partnerX - p.x, dz = partnerZ - p.z;
    const len = Math.sqrt(dx * dx + dz * dz);
    if (len > 1e-9) {
      dx /= len;
      dz /= len;
    } else {
      dx = Math.sin(p.yaw);
      dz = -Math.cos(p.yaw);
    }
    this.bodyYaw = Math.atan2(dx, -dz);
    const mx = (p.x + partnerX) / 2, mz = (p.z + partnerZ) / 2;
    // Your right of the way to the partner is (−dz, dx): the right side first, then the left.
    for (let side = 1; side >= -1; side -= 2) {
      const x = mx - dx * TALK_BACK - dz * TALK_ASIDE * side, z = mz - dz * TALK_BACK + dx * TALK_ASIDE * side;
      if (!talkClear(mx, mz, x, z, boxes) || !sightClear(x, z, p.x, p.z, boxes) || !sightClear(x, z, partnerX, partnerZ, boxes)) continue;
      const c = this.cam;
      c.x = x;
      c.y = eye;
      c.z = z;
      c.lookX = mx;
      c.lookY = C.talk.lookUp;
      c.lookZ = mz;
      c.fov = this.fov;
      const back = len / 2 - TALK_BACK;
      this.shownArm = Math.sqrt(back * back + TALK_ASIDE * TALK_ASIDE); // from you to the camera, flat
      handPoint(p.x, 0, p.z, this.bodyYaw, this.hand);
      return true;
    }
    this.shownArm = 0;
    return false;
  }

  /**
   * A frame of the ease into a scene filmed as written (R29): the camera `u` (0..1, smoothed) of the way from the one
   * startEase was given (the camera third person drew last) to the scene's `to`. Its arm, for the body, is how far the
   * camera stands from the pivot over `p` (at `eye`), so the body is drawn only from `bodyArm` out, never from inside
   * your head. The hand hangs at `p`, by the body's facing. False, placing nothing, when that camera would stand in the
   * margin of one of `boxes` (A): the ease ends there, and the scene's own camera is drawn.
   */
  ease(p: Readonly<ChaseFrom>, eye: number, to: Readonly<ChaseCam>, u: number, boxes: readonly WallBox[]): boolean {
    this.blendT = -1;
    if (!blendClear(this.from, to, u, p.x, p.z, boxes)) return false;
    blendCam(this.from, to, u, this.cam);
    this.shownArm = fromPivot(this.cam, p.x, pivotHeight(eye), p.z);
    handPoint(p.x, 0, p.z, this.bodyYaw, this.hand);
    return true;
  }

  /** A hand-made scene camera, as it is; the hand hangs at `you`, and it counts as a full arm, so the body is shown. */
  film(you: Readonly<SceneYou>, cam: Readonly<ChaseCam>): void {
    copyCam(cam, this.cam);
    handPoint(you.x, you.y, you.z, you.yaw, this.hand);
    this.shownArm = ARM;
  }

  /** Starts the hand-back: the chase blends from `from` (the scene's last camera) over `sceneBlend`. */
  blendFrom(from: Readonly<ChaseCam>): void {
    copyCam(from, this.from);
    this.blendT = 0;
  }

  /** Ends a running hand-back blend: the chase is placed plainly from the next frame (a cut; R33's talk seam). */
  endBlend(): void {
    this.blendT = -1;
  }

  /** Starts the ease into a scene filmed as written (ease): from `from`, the camera third person drew last (R29). */
  startEase(from: Readonly<ChaseCam>): void {
    copyCam(from, this.from);
    this.blendT = -1;
  }

  /**
   * The camera as posed, `lift` m up the wall and tilted down until your head is OVER.head under the middle of the frame,
   * no further: what is ahead is what you are walking into. It climbs late, and comes down slowly: a wall brushed past
   * threw it up and back within a second (blind play, round 7: a jump, said three of three). It keeps the way it faces.
   */
  private raise(p: Readonly<ChaseFrom>, feetY: number, dirX: number, dirZ: number, down: number): void {
    const c = this.cam, bx = c.x - p.x, bz = c.z - p.z;
    c.y += this.lift;
    const head = Math.atan2(c.y - feetY - C.headTop, Math.sqrt(bx * bx + bz * bz));
    const turn = Math.min(OVER_TURN, Math.max(0, head - OVER_HEAD - DOWN)) * Math.min(1, this.lift / OVER.ease);
    const d = Math.min(OVER_MAX, down + turn), flat = Math.cos(d) * ARM;
    c.lookX = c.x - dirX * flat;
    c.lookY = c.y - Math.sin(d) * ARM;
    c.lookZ = c.z - dirZ * flat;
  }

  /** The chase as new: the arm out full, no orbit and no blend, the body facing `bodyYaw`. */
  reset(bodyYaw: number): void {
    this.arm = ARM;
    this.lift = 0;
    this.wide = 0;
    this.held = false;
    this.orbitYaw = 0;
    this.orbitPitch = 0;
    this.backT = -1;
    this.blendT = -1;
    this.indoorHeld = false;
    this.roomFor = 0;
    this.bodyYaw = bodyYaw;
  }

  /** The orbit's return, `dt` on: the offsets at 1 − smoothstep of the share of `orbitBack` gone, and 0 after it. */
  private stepOrbit(dt: number): void {
    if (this.backT < 0) return;
    this.backT += dt;
    const u = this.backT / C.orbitBack;
    if (u >= 1) {
      this.orbitYaw = 0;
      this.orbitPitch = 0;
      this.backT = -1;
      return;
    }
    const k = 1 - smooth01(u);
    this.orbitYaw = this.backYaw * k;
    this.orbitPitch = this.backPitch * k;
  }

  /** The camera `arm` m from the pivot (px, py, pz), `down` below it along the flat (dirX, dirZ), looking at the pivot. */
  private pose(px: number, py: number, pz: number, dirX: number, dirZ: number, down: number, arm: number, fov: number): void {
    const c = this.cam, flat = Math.cos(down) * arm;
    c.x = px + dirX * flat;
    c.y = py + Math.sin(down) * arm;
    c.z = pz + dirZ * flat;
    c.lookX = px;
    c.lookY = py;
    c.lookZ = pz;
    c.fov = fov;
  }
}

/** The camera's down-angle in radians for the player's `pitch` (up is positive): `down` less the pitch, clamped. */
export function chaseDown(pitch: number): number {
  return Math.min(DOWN_MAX, Math.max(DOWN_MIN, DOWN - pitch));
}

/** The pivot's height over the feet for an eye at `eye`: a crouch lowers it by as much as the eye drops. */
export function pivotHeight(eye: number): number {
  return PIVOT_Y - (CONFIG.PLAYER.eye - eye);
}

/**
 * The share (0..1) of the flat arm from (px, pz) along (dirX, dirZ) over `reach` m that is left before the first box,
 * each grown by `clear`. A pivot inside a grown box measures from the raw box instead, and one inside the raw box too
 * ignores it (the player is already past that wall's face). A line that passes only through a box's margin and comes
 * out again does not cut (the corner rule, I1): it cuts only if it meets the box itself or ends inside the margin. So a
 * body sliding off a corner, its back line clipping the corner's margin, keeps its arm instead of dropping into its head.
 * A thin box (a trunk, a post: see isThin) never cuts (R28), but a walk-in house's wall always does; a house's furniture
 * never cuts (the camera passes over it). marginStop then keeps the camera's own place out of every margin: a thin
 * box's, and one a line only passes through (A).
 */
export function armCut(px: number, pz: number, dirX: number, dirZ: number, reach: number, boxes: readonly WallBox[]): number {
  const bx = px + dirX * reach, bz = pz + dirZ * reach;
  let share = 1;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (b.furniture || isThin(b)) continue;
    let entry = segmentEntry(px, pz, bx, bz, b, C.clear);
    if (entry === Infinity) continue;
    const raw = segmentEntry(px, pz, bx, bz, b, 0);
    if (entry === 0) entry = raw;
    else if (raw === Infinity && !within(b, bx, bz, C.clear)) continue; // through the margin only, and out again
    if (entry === 0) continue;
    if (entry < share) share = entry;
  }
  return share;
}

/** Whether (x, z) is inside box `b` grown by `grow` on every side (its edge counts). */
function within(b: Readonly<WallBox>, x: number, z: number, grow: number): boolean {
  return x >= b.minX - grow && x <= b.maxX + grow && z >= b.minZ - grow && z <= b.maxZ + grow;
}

/**
 * Whether box `b` is thin: both its flat sides at most `CHASE.thin` (a trunk, a post). Walls, doors and big props are
 * not, nor ever a walk-in house's wall (part 6.7: a short piece between a door and a window still stops the camera).
 */
export function isThin(b: Readonly<WallBox>): boolean {
  return !b.wall && b.maxX - b.minX <= C.thin && b.maxZ - b.minZ <= C.thin;
}

/**
 * The share `s` (at most `cut`) of the flat arm from (px, pz) along (dirX, dirZ) over `reach` m, moved off every box it
 * would end in, grown by `clear`, thin or not (R28, A): on past the box while `cut` allows (an arm easing out passes a
 * trunk, or the corner of a margin its line only grazes (I1), in one step), else back to just short of it. armCut lets
 * a line pass through a thin box or a margin; this keeps the camera's own place out of them, wherever the ease or another
 * box's cut leaves it. A box holding the pivot itself is ignored, as armCut does; one whose margin holds the pivot (you
 * by a wall's end, inside the square of its margin's corner) keeps that margin all the same: the camera goes on past it
 * or, with no room past it, to no arm at all (first person).
 */
export function marginStop(px: number, pz: number, dirX: number, dirZ: number, reach: number, s: number, cut: number, boxes: readonly WallBox[]): number {
  const bx = px + dirX * reach, bz = pz + dirZ * reach;
  let t = s;
  for (let pass = 0; pass <= boxes.length; pass++) {
    const i = marginAt(px + (bx - px) * t, pz + (bz - pz) * t, px, pz, boxes);
    if (i < 0) return t;
    const exit = 1 - segmentEntry(bx, bz, px, pz, boxes[i], C.clear);
    if (!(exit < cut)) break;
    t = exit;
  }
  t = s;
  for (let pass = 0; pass <= boxes.length; pass++) {
    const i = marginAt(px + (bx - px) * t, pz + (bz - pz) * t, px, pz, boxes);
    if (i < 0) return t;
    t = segmentEntry(px, pz, bx, bz, boxes[i], C.clear);
  }
  return t;
}

/**
 * The index of a box (not holding the pivot at (px, pz)) whose margin, `clear` all round, the flat point (x, z) is
 * inside, by more than a hair; −1 when none.
 */
function marginAt(x: number, z: number, px: number, pz: number, boxes: readonly WallBox[]): number {
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (b.furniture || within(b, px, pz, 0)) continue;
    const g = C.clear - 1e-9;
    if (x > b.minX - g && x < b.maxX + g && z > b.minZ - g && z < b.maxZ + g) return i;
  }
  return -1;
}

/**
 * Whether a blend `u` of the way from camera `from` to `to` (blendCam's smoothstep) stands clear of every box's margin,
 * as marginStop measures it from the pivot at (px, pz) (A).
 */
function blendClear(from: Readonly<ChaseCam>, to: Readonly<ChaseCam>, u: number, px: number, pz: number, boxes: readonly WallBox[]): boolean {
  const k = smooth01(u), r = 1 - k;
  return marginAt(from.x * r + to.x * k, from.z * r + to.z * k, px, pz, boxes) < 0;
}

/** Whether the flat line from (mx, mz) to (x, z), grown by `clear`, meets none of `boxes`: a talk framing stands only where it is whole. */
export function talkClear(mx: number, mz: number, x: number, z: number, boxes: readonly Pick<WallBox, 'minX' | 'maxX' | 'minZ' | 'maxZ' | 'furniture' | 'tall'>[]): boolean {
  for (let i = 0; i < boxes.length; i++) if ((!boxes[i].furniture || boxes[i].tall) && segmentEntry(mx, mz, x, z, boxes[i], C.clear) !== Infinity) return false;
  return true;
}

/** Whether the flat line from (x, z) to (tx, tz) meets none of `boxes` as they stand (no margin): a face seen from a camera. */
export function sightClear(x: number, z: number, tx: number, tz: number, boxes: readonly Pick<WallBox, 'minX' | 'maxX' | 'minZ' | 'maxZ' | 'furniture' | 'tall'>[]): boolean {
  for (let i = 0; i < boxes.length; i++) if ((!boxes[i].furniture || boxes[i].tall) && segmentEntry(x, z, tx, tz, boxes[i], 0) !== Infinity) return false;
  return true;
}

/**
 * The vertical fov (degrees) that keeps a 16:9 frame's width at `fov` on a screen of `aspect` (R26): narrower than 16:9,
 * 2·atan(tan(fov/2)·(16/9)/aspect), the tangent at most 1.5 times fov's; at 16:9 or wider, `fov` as it is. Game draws a
 * third-person talk and a third-person scene frame at it; never a first-person frame or the plain chase.
 */
export function wideFov(fov: number, aspect: number): number {
  if (!(aspect < WIDE)) return fov;
  const t = Math.tan((fov * DEG) / 2);
  return (2 * Math.atan(Math.min((t * WIDE) / aspect, WIDE_CAP * t))) / DEG;
}

/** The arm this frame: in to `cut` at once, out toward it at `outSpeed` at most. */
export function easeArm(current: number, cut: number, dt: number): number {
  return cut < current ? cut : Math.min(cut, current + C.outSpeed * dt);
}

/** `from` turned toward `to` by `maxStep` at most, the short way round, never past `to`. Not wrapped: it stays continuous. */
export function stepYaw(from: number, to: number, maxStep: number): number {
  const d = wrapPi(to - from);
  if (Math.abs(d) <= maxStep) return from + d;
  return d < 0 ? from - maxStep : from + maxStep;
}

/**
 * The way a body at (x, z) faces to bend to the ground toward `want` (rad, the player's convention) with its head and
 * hands in nothing solid: `want` itself when the ground ahead is clear of `boxes` out to `reach` m (how far ahead of
 * its feet a bent body puts its head), else the nearest way either side of it, a twelfth of a turn at a time up to a
 * quarter turn (along a wall it stands against), that is clear; and `want` when none is. Right of `want` is tried
 * before left at each step. It depends on nothing but where the body stands, so it is the same every frame it stands
 * there. It makes nothing.
 */
export function bendYaw(x: number, z: number, want: number, reach: number, boxes: readonly WallBox[]): number {
  for (let k = 0; k <= 2 * BEND_TURNS; k++) {
    const yaw = want + ((k + 1) >> 1) * BEND_STEP * (k % 2 === 1 ? 1 : -1);
    if (bendClear(x, z, yaw, reach, boxes)) return yaw;
  }
  return want;
}

/** Whether the ground from a body's feet at (x, z) out to `reach` m the way `yaw` is clear of every box, by BEND_ROOM. */
function bendClear(x: number, z: number, yaw: number, reach: number, boxes: readonly WallBox[]): boolean {
  const sx = Math.sin(yaw), sz = -Math.cos(yaw);
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    for (let n = 1; n <= BEND_SAMPLES; n++) {
      const d = (reach * n) / BEND_SAMPLES, px = x + sx * d, pz = z + sz * d;
      if (px > b.minX - BEND_ROOM && px < b.maxX + BEND_ROOM && pz > b.minZ - BEND_ROOM && pz < b.maxZ + BEND_ROOM) return false;
    }
  }
  return true;
}

/** The lantern's point, written into `out`: at the right hand of a body at (x, feetY, z) facing `bodyYaw`. */
export function handPoint(x: number, feetY: number, z: number, bodyYaw: number, out: Spot3): Spot3 {
  const L = C.lantern, s = Math.sin(bodyYaw), c = Math.cos(bodyYaw);
  out.x = x + L.right * c + L.ahead * s;
  out.y = feetY + L.up;
  out.z = z + L.right * s - L.ahead * c;
  return out;
}

/**
 * `from` toward `to` by smoothstep(u) (u clamped to 0..1) on every field, written into `out` (which may be `to`). The
 * place and the look point move by the same weights, so the blended look (look point less place) is (1 − s)·a + s·b,
 * a and b the two ends' looks: with a and b less than 180° apart (the eases' sceneTurn bound, R33) that sum never
 * vanishes and lies between them, so every blended frame looks within the angle between the ends of each end, and the
 * look point never passes through the camera. Two looks nearly opposite (a turn) would swing through the ground.
 */
export function blendCam(from: Readonly<ChaseCam>, to: Readonly<ChaseCam>, u: number, out: ChaseCam): ChaseCam {
  const s = smooth01(u), r = 1 - s;
  out.x = from.x * r + to.x * s;
  out.y = from.y * r + to.y * s;
  out.z = from.z * r + to.z * s;
  out.lookX = from.lookX * r + to.lookX * s;
  out.lookY = from.lookY * r + to.lookY * s;
  out.lookZ = from.lookZ * r + to.lookZ * s;
  out.fov = from.fov * r + to.fov * s;
  return out;
}

/** cos CHASE.sceneTurn: two cameras may be eased between only when their looks are nearer than it (R33). */
const TURN_COS = Math.cos((C.sceneTurn * Math.PI) / 180);

/** Whether the look (ax, ay, az) is within sceneTurn of (bx, by, bz); a look of no length never is. */
function turnWithin(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
  const la = ax * ax + ay * ay + az * az, lb = bx * bx + by * by + bz * bz;
  if (la < 1e-12 || lb < 1e-12) return false;
  return ax * bx + ay * by + az * bz >= TURN_COS * Math.sqrt(la * lb);
}

/**
 * Whether cameras `a` and `b` look the same way to within CHASE.sceneTurn, each from its place to its look point (R33):
 * the way into a scene filmed as written eases only then.
 */
export function lookNear(a: Readonly<ChaseCam>, b: Readonly<ChaseCam>): boolean {
  return turnWithin(a.lookX - a.x, a.lookY - a.y, a.lookZ - a.z, b.lookX - b.x, b.lookY - b.y, b.lookZ - b.z);
}

/**
 * Whether camera `c` looks within CHASE.sceneTurn of the chase behind a player facing `yaw` at `pitch`, its orbit at
 * rest (the chase as reset): the way it looks at its pivot, whatever its arm (R33). The way out of a scene eases only then.
 */
export function lookNearChase(c: Readonly<ChaseCam>, yaw: number, pitch: number): boolean {
  const down = chaseDown(pitch), flat = Math.cos(down);
  return turnWithin(c.lookX - c.x, c.lookY - c.y, c.lookZ - c.z, Math.sin(yaw) * flat, -Math.sin(down), -Math.cos(yaw) * flat);
}

/** How far camera `c` stands from the pivot (px, py, pz), in metres. */
function fromPivot(c: Readonly<ChaseCam>, px: number, py: number, pz: number): number {
  const dx = c.x - px, dy = c.y - py, dz = c.z - pz;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

/** `from` copied into `to`, field by field. */
export function copyCam(from: Readonly<ChaseCam>, to: ChaseCam): void {
  to.x = from.x;
  to.y = from.y;
  to.z = from.z;
  to.lookX = from.lookX;
  to.lookY = from.lookY;
  to.lookZ = from.lookZ;
  to.fov = from.fov;
}

/** smoothstep over 0..1, `u` clamped. */
function smooth01(u: number): number {
  const t = u <= 0 ? 0 : u >= 1 ? 1 : u;
  return t * t * (3 - 2 * t);
}

/** `a` wrapped to (−π, π]. */
function wrapPi(a: number): number {
  return a - 2 * Math.PI * Math.ceil((a - Math.PI) / (2 * Math.PI));
}
// ---- end of per call

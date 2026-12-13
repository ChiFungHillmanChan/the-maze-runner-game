import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BASE_PROPS, toWorld } from '../core/baseLayout';
import { roomItems } from '../core/houseRooms';
import { WORK_LOOK, heldByPerson, heldByPlayer } from '../people/held';
import type { TaskId } from '../people/tasks';
import { makeAware } from './gfx/aware';
import { legacyTier } from './gfx/settings';
import { castsInTurn, type InTurn } from './gfx/shadowWarm';
import type { TextureUploader } from './gfx/surfaces';
import { tierCasts, type PersonHand } from './people';
import type { PlayerWork } from './playerFigure';
import { ATLAS_GRID, ROPE_CELL, TOOL_IDS, isTool, type PropEntry, type Props, type ToolId } from './propsFile';
import type { PropsAtlas } from './propsLoad';
import type { Tier } from './quality';

// The tools in hand (spec part 4): hands hold the tool of the job while working, and are empty otherwise. Every tool in
// every hand is one THREE.BatchedMesh on the props atlas's one material, so all of them are one draw, and one shadow
// call where the people cast (High). It has an instance for each person's right hand, one for yours and one for the
// bell rope; each frame, after both figures' mixers and their proportions, each is put at its fist, or hidden.
//
// A tool shows only in a hand drawn and fully animated this frame (render/people PersonHand: within the animate
// distance, not hidden, not held), at the work of its own (people/held: not walking between strokes, not talking, not
// in a scene's motion), and never in first person (your body is not shown, so its fist is null). Until the props file
// has come (render/propsLoad onProps) there is no mesh and nobody holds anything; a tool the file does not hold is
// skipped. One hand holds one thing, the right (R9).
//
// THE GRIP (R11). An instance's matrix is its fist bone's world matrix with the bone's scale taken out whole (its
// PROPORTIONS.fist, 0.72, and the figure's own: the kit's bones are about 0.6 m to their unit), so the tool is in metres
// in the fist's frame, then the tool's grip (gripMatrix). The fist's frame, the bone's own (so the same in every
// motion), measured on the committed kit's bodies (all alike) and read against Idle and bench, is:
//   +Y  from the wrist along the hand to the knuckles (Idle: the arm hangs, so it points down);
//   +X  out of the back of the hand (the palm faces -X; Idle: away from the thigh);
//   +Z  across the knuckles toward the thumb (Idle: forward). The fist's vertices reach 0.11 m along it past the
//       bone, against 0.06 m back: the thumb's side.
// The line the fingers close round, the hole through a fist, runs across the knuckles: the fist's Z. So a haft lies
// along Z. A headed tool (the hoe, the axe, the hammer) stands on its head in the props file (its blade at its foot,
// scripts/props), and is held near the top of its haft with its foot's way, its own −Y, out of the thumb's side, as a
// hammer or an axe is held (R13): pound's strike turns the thumb's side forward and down to the work (render/clips). A
// small thing is turned with its top to the thumb's side, which is up in bench's hands on a surface. The hole's middle,
// HAND, is the middle of the fist's vertices in that frame, in metres, measured
// with the proportions on: 7 cm from the wrist, 1 cm to the palm's side, and 2.5 cm toward the thumb (the box's middle
// across the knuckles, as the thumb pulls the vertices' mean further). The bodies differ from it by 3 mm at most.
// Tests cannot see how a tool looks in the hand: the numbers are this one table (HAND, GRIP), for the pictures to tune.

/** The middle of the hole through the fist, in metres in the fist bone's frame with its scale taken out (see THE GRIP). */
export const HAND: Readonly<{ x: number; y: number; z: number }> = Object.freeze({ x: -0.012, y: 0.07, z: 0.025 });

/** How a fist holds one thing: the point of it at HAND, and how it is turned. */
export interface Grip {
  /** Where along its own +Y the fist holds it, as a share of its height from its foot: 0.3 up a haft, 0.5 for its middle. */
  readonly at: number;
  /** Its turn into the fist's frame, in radians about x, then y, then z (an XYZ Euler): [π/2, 0, 0] lays its +Y along the fist's +Z. */
  readonly turn: readonly [number, number, number];
}

/**
 * A headed tool (the hoe, the axe, the hammer, the sickle, the ladle: R13), standing on its head in the file: held near
 * the top of its haft, `at` of its height up from its foot, its own −Y (toward its head) along the fist's +Z, out of the
 * thumb's side. Tuned on the hoe (1.4 m) in the held-farmer picture after pound's strike was reworked: at 0.85, at the
 * first beat, the right fist is 0.21 m below the haft's top, the left on the haft below it, and the blade rests on the
 * bed's top in front of him; at 0.93 the blade sinks into the bed. The website's models (2026-12-04) bear it out: the
 * axe and the hammer stand head down, and so do the sickle (its hook at the foot, its grip the top third) and the ladle
 * (its bowl at the foot), so they are held as the rest, by the handle's top, not 30% up, which was the blade and the bowl.
 */
const HEAD: Grip = Object.freeze({ at: 0.85, turn: Object.freeze([-Math.PI / 2, 0, 0] as const) });
/**
 * Another long tool (`axis: 'long'` in scripts/props/prompts.json, standing along +Y), held 30% up its length from its
 * foot, its +Y out of the thumb's side: the knife, which stands on its handle (the lower 40% of it) with its blade up.
 */
const HAFT: Grip = Object.freeze({ at: 0.3, turn: Object.freeze([Math.PI / 2, 0, 0] as const) });
/** A small thing, held at its middle. */
const MIDDLE: Grip = Object.freeze({ at: 0.5, turn: Object.freeze([Math.PI / 2, 0, 0] as const) });

/** Each thing's grip (THE GRIP): the one table to tune from pictures. */
export const GRIP: Readonly<Record<ToolId, Grip>> = Object.freeze({
  hoe: HEAD, axe: HEAD, hammer: HEAD, ladle: HEAD, sickle: HEAD, knife: HAFT,
  seedBag: MIDDLE, wateringCan: MIDDLE, bucket: MIDDLE, mortar: MIDDLE, bowl: MIDDLE, basket: MIDDLE, resinPot: MIDDLE, log: MIDDLE,
});

/**
 * What you carry (R8) is held otherwise: upright, turned with your figure, whatever the wrist does (you walk, jog and
 * sprint with it as with none, R40, the arm swinging), its point CARRY_AT of its height up, in its middle across, at
 * HAND in the right fist: a basket, a bucket or a can by its handle, a bowl or a pot by its rim, hanging from the hand.
 */
export const CARRY_AT = 0.9;
/**
 * A log is carried on the right shoulder: its middle SHOULDER_TOP m over the shoulder's joint (the upper arm's root),
 * and half its thickness more, SHOULDER_OUT m further to your right, its length along your front. The joint and not the
 * fist, as the fist swings with the walk and the run (R40): the log stays on the shoulder whatever the arm does.
 * SHOULDER_OUT is tuned in the carry-you picture with the website's log (0.6 m by 0.24): straight over the joint it ran
 * through the figure's cheek, the heads being wide.
 */
export const SHOULDER_TOP = 0.1;
export const SHOULDER_OUT = 0.12;

/**
 * The thing `e` as you carry it, in your figure's upright frame in metres with the grip point at its origin, into
 * `out`: hanging (CARRY_AT), or for a log lying along +Z (your front) with its underside on the origin's level. Made
 * once a thing, when the props arrive.
 */
export function carryMatrix(e: PropEntry, out: THREE.Matrix4): THREE.Matrix4 {
  const { min, max } = e.bounds;
  const middle = new THREE.Matrix4().makeTranslation(-(min[0] + max[0]) / 2, -(min[1] + max[1]) / 2, -(min[2] + max[2]) / 2);
  if (e.id !== 'log') return out.makeTranslation(0, (min[1] + max[1]) / 2 - (min[1] + CARRY_AT * (max[1] - min[1])), 0).multiply(middle);
  // Its longest side to +Z: a log standing along +Y turned a quarter about x (its z then up), one along x a quarter
  // about y (its y up), one along z as it is.
  const size = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  const long = size[1] >= size[0] && size[1] >= size[2] ? 1 : size[0] >= size[2] ? 0 : 2;
  const turn = new THREE.Matrix4();
  if (long === 1) turn.makeRotationX(Math.PI / 2);
  else if (long === 0) turn.makeRotationY(-Math.PI / 2);
  const up = long === 1 ? size[2] : size[1];
  return out.makeTranslation(0, up / 2, 0).multiply(turn).multiply(middle);
}

/** `e`'s id, which must be a tool's: grips and carries are only made for the tools in hand. */
function toolOf(e: PropEntry): ToolId {
  if (!isTool(e.id)) throw new RangeError(`${e.id} is not a tool in hand`);
  return e.id;
}

/**
 * The thing `e` as its fist holds it, in the fist's frame in metres, into `out`: its point GRIP[e.id].at of its height
 * up from its foot, in the middle of its bounds across, put at HAND, turned by GRIP[e.id].turn. Made once a thing, when
 * the props arrive.
 */
export function gripMatrix(e: PropEntry, out: THREE.Matrix4): THREE.Matrix4 {
  const g = GRIP[toolOf(e)], { min, max } = e.bounds;
  const foot = new THREE.Matrix4().makeTranslation(-(min[0] + max[0]) / 2, -(min[1] + g.at * (max[1] - min[1])), -(min[2] + max[2]) / 2);
  const turn = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(g.turn[0], g.turn[1], g.turn[2], 'XYZ'));
  return out.makeTranslation(HAND.x, HAND.y, HAND.z).multiply(turn).multiply(foot);
}

/**
 * Where the bell rope comes from, in world metres: the hole in the bell tower's ground-room ceiling it hangs through
 * (core/houseRooms: the rope's own top, TOWER_CEILING up). The ringer stands inside by it (people/places byRope, half a
 * metre off), so it comes down to her fists near straight, a little slanted.
 */
export const BELL_ROPE: Readonly<{ x: number; y: number; z: number }> = (() => {
  const tower = BASE_PROPS.find((p) => p.kind === 'bellTower')!;
  const rope = roomItems(tower.id, 'bellTower').find((i) => i.spot === 'rope')!;
  const at = toWorld(tower, rope.x, rope.z);
  return Object.freeze({ x: at.x, y: rope.y + rope.size[2], z: at.z });
})();

/** The bell rope's radius (m): a hand's grip of hemp. */
export const ROPE_RADIUS = 0.012;

/**
 * The bell rope as the batch holds it: a thin open cylinder a metre long, up +Y from its foot (scaled each frame to run
 * from the ringer's fist to BELL_ROPE), every uv at the middle of the atlas's rope cell (ROPE_CELL), one flat colour.
 */
export function ropeGeometry(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(ROPE_RADIUS, ROPE_RADIUS, 1, 6, 1, true).translate(0, 0.5, 0);
  const uv = g.getAttribute('uv');
  const u = (ROPE_CELL[0] + 0.5) / ATLAS_GRID, v = (ROPE_CELL[1] + 0.5) / ATLAS_GRID;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u, v);
  return g;
}

/** In a two-handed grip the palm cups one side of the bowl, leaving its centre clear. */
export const BOWL_SIDE = .088;
export const PLANE_TILT = 2.02, PLANE_GRIP = .102;

/** A little wooden smoothing plane with a sole, pitched iron, wedge, front knob and rear tote.
 * Like the rope it is assembled once in the hand frame, sampling the atlas's plain brown swatch. */
export function planeGeometry(): THREE.BufferGeometry {
  const parts = [
    new THREE.BoxGeometry(.085, .047, .258).translate(0, .0235, .035),
    new THREE.BoxGeometry(.065, .069, .014).rotateX(-.67).translate(0, .061, .062),
    new THREE.BoxGeometry(.044, .036, .024).rotateX(-.67).translate(0, .063, .084),
    new THREE.CylinderGeometry(.018, .022, .037, 8).translate(0, .062, .13),
    new THREE.SphereGeometry(.023, 8, 5).translate(0, .088, .13),
    new THREE.BoxGeometry(.035, .087, .034).rotateX(-.26).translate(0, .084, -.013),
    new THREE.BoxGeometry(.041, .024, .074).translate(0, .13, -.023),
  ];
  const g = mergeGeometries(parts)!;
  for (const part of parts) part.dispose();
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (ROPE_CELL[0] + .5) / ATLAS_GRID, (ROPE_CELL[1] + .5) / ATLAS_GRID);
  return g.translate(0, -PLANE_GRIP, 0).rotateX(-PLANE_TILT).translate(HAND.x, HAND.y, HAND.z);
}

/** The people's hands, as their view leaves them each frame (render/people PeopleView.hands). */
export interface PeopleHands {
  readonly hands: readonly PersonHand[];
}

/**
 * Your hand, as your figure leaves it each frame (render/playerFigure): the right fist while shown, the figure's root it
 * is on (placed and turned with you), and the work it plays.
 */
export interface PlayerHand {
  readonly fist: THREE.Object3D | null;
  readonly figure: THREE.Object3D | null;
  readonly working: PlayerWork | null;
}

/** The task and step of the work your body shows (game/duties DutySystem's), null for none; and what you carry (R8). */
export interface PlayerTask {
  readonly workTask: TaskId | null;
  readonly workStep: number;
  readonly carried: ToolId | null;
}

const UP = new THREE.Vector3(0, 1, 0);

/**
 * The tools in hand. `root` is an empty group until the props arrive (arrive): then it holds the one mesh, and it is
 * marked as hearing the atlas (makeAware), so the atlas follows the texture size in play. The scene hears an aware thing
 * only when it joins (gfx/aware's contract), so the run adds the root to its scene only after arrive. Its instances: one
 * per person in the people's hands' order, then yours, then the rope, then the warm instance. A disposed one is done:
 * nothing arrives after.
 *
 * The warm instance (warmSlot): the rope's geometry at no size, shown in the batch's draw list for good. A warm draw
 * (gfx/shadowWarm's depth, gfx/mainWarm's main pass: the compile the arrival asks for, a graphics change after) shows
 * the mesh and draws what its list holds; three draws nothing, so builds no pipeline, for a BatchedMesh whose instances
 * are all hidden, as for an InstancedMesh of none (which the warms give one). With it, every warm draw is a real draw of
 * the batch, and none of it is seen: its triangles have no size. The batch is never culled per instance (R15), so a warm
 * draw draws the warm instance wherever its camera looks. While no tool shows, the mesh is hidden (no frame draws it)
 * and the warm instance is in its list; while tools show, the warm instance is out of it, and a frame draws the tools.
 */
export class HeldThings {
  readonly root = new THREE.Group();
  private batch: THREE.BatchedMesh | null = null;
  /** Each thing's geometry in the batch, or -1 where the props file holds none. */
  private readonly geometryOf = Object.fromEntries(TOOL_IDS.map((id) => [id, -1])) as Record<ToolId, number>;
  /** Each thing's grip (gripMatrix), made once. */
  private readonly grips = Object.fromEntries(TOOL_IDS.map((id) => [id, new THREE.Matrix4()])) as Record<ToolId, THREE.Matrix4>;
  /** Each thing as it is carried (carryMatrix), made once. */
  private readonly carries = Object.fromEntries(TOOL_IDS.map((id) => [id, new THREE.Matrix4()])) as Record<ToolId, THREE.Matrix4>;
  /** The fist shoulderOf last looked up from, and the upper arm it found (null: none within reach). */
  private armFist: THREE.Object3D | null = null;
  private upperArm: THREE.Object3D | null = null;
  /** The geometry each instance shows now, so a frame sets one only when it changes. */
  private plane = -1;
  private slotGeometry = new Int32Array(0);
  private readonly playerSlot: number;
  /** The bell rope's instance. */
  readonly ropeSlot: number;
  /** The warm instance: the rope's geometry at no size, always in the draw list (see the class). */
  private readonly warmSlot: number;
  /** The rope's own geometry, copied into the batch: freed with it. */
  private rope: THREE.BufferGeometry | null = null;
  /** The old tier the graphics values told (legacyTier): the people's shadows' (tierCasts). */
  private toldTier: Tier | null = null;
  /** Whether the shadow warm has built the batch's depth (castsInTurn): it casts only then, so no frame builds it. */
  private depth: InTurn | null = null;
  /** While the latest holdUntil has not settled, nothing shows. */
  private held = false;
  private holds = 0;
  private gone = false;
  private warned = false;
  // Made once, written each frame.
  private readonly m = new THREE.Matrix4();
  private readonly at = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  /**
   * Dev only (the shots page's ?hold= and ?carry=, src/dev/shots): a thing shown in place of whatever a working person
   * holds, and in place of what you carry, so each model's grip can be seen in the same pose. Null in play.
   */
  devHold: ToolId | null = null;
  devCarry: ToolId | null = null;
  /**
   * The axe you swing at a Husk (beta 15e, game/axeSwing), set once the run has it: while it swings and your body plays
   * the swing's stroke (pound), the axe is in your fist, as at a duty's felling. Null: no swing is ever shown with one.
   */
  axeSwing: { readonly swinging: boolean } | null = null;

  /** `uploader` (the renderer) uploads the atlas as the props arrive, and after (PropsAtlas.uploadWith); null uploads nothing. */
  constructor(
    private readonly people: PeopleHands,
    private readonly player: PlayerHand,
    private readonly duty: PlayerTask,
    private readonly uploader: TextureUploader | null = null,
  ) {
    this.root.name = 'held';
    this.playerSlot = people.hands.length;
    this.ropeSlot = people.hands.length + 1;
    this.warmSlot = people.hands.length + 2;
  }

  /** The one mesh, once the props have arrived; null before. */
  get mesh(): THREE.BatchedMesh | null {
    return this.batch;
  }

  /**
   * Whether the last update showed instance `slot`'s thing in a frame: a person's tool at their CAST index, yours after
   * them, then the rope (ropeSlot). For the dev views that wait for a tool to show.
   */
  showing(slot: number): boolean {
    return this.batch !== null && this.batch.visible && slot < this.warmSlot && this.batch.getVisibleAt(slot);
  }

  /**
   * Whether a compile holds the tools back (holdUntil): nothing shows, and has() is false, until it settles. For the dev
   * views, which ask has() whether the file holds a thing only once it has.
   */
  get holding(): boolean {
    return this.held;
  }

  /**
   * The props have come: the batch is built on the atlas's material, sized to the geometries present and the rope, every
   * hand and the rope hidden, the warm instance in its list; the root is marked as hearing `atlas` and the batch as
   * hearing the graphics (for the tier), and the atlas is uploaded by the renderer given, before anything can show. True
   * when it built; false after dispose, on a second arrival, or when the batch cannot be built (one warning, nobody
   * holds anything, nothing throws). Add the root to the scene after, so the scene hears both.
   */
  arrive(props: Props, atlas: PropsAtlas): boolean {
    if (this.gone || this.batch !== null) return false;
    const rope = ropeGeometry(), plane = planeGeometry();
    let batch: THREE.BatchedMesh | null = null;
    try {
      let verts = rope.getAttribute('position').count + plane.getAttribute('position').count;
      let indices = rope.getIndex()!.count + plane.getIndex()!.count;
      for (const [id, g] of props.geometry) {
        if (!isTool(id)) continue; // the file's other things (crops, food, furniture) are drawn by their own views
        verts += g.getAttribute('position').count;
        indices += g.getIndex()?.count ?? 0;
      }
      const slots = this.warmSlot + 1;
      batch = new THREE.BatchedMesh(slots, verts, indices, atlas.material);
      for (const e of props.entries) {
        const g = props.geometry.get(e.id), id = e.id;
        if (!g || !isTool(id)) continue;
        this.geometryOf[id] = batch.addGeometry(g);
        gripMatrix(e, this.grips[id]);
        if (id === 'bowl') this.grips.bowl.elements[12] -= BOWL_SIDE;
        carryMatrix(e, this.carries[id]);
      }
      this.plane = batch.addGeometry(plane);
      const ropeId = batch.addGeometry(rope);
      this.slotGeometry = new Int32Array(slots).fill(ropeId);
      for (let i = 0; i < slots; i++) batch.setVisibleAt(batch.addInstance(ropeId), false);
      batch.setMatrixAt(this.warmSlot, this.m.makeScale(0, 0, 0));
      batch.setVisibleAt(this.warmSlot, true);
    } catch (e) {
      batch?.dispose();
      rope.dispose();
      for (const id of TOOL_IDS) this.geometryOf[id] = -1;
      if (!this.warned) console.warn(`[shiftwall] the tools in hand could not be built; hands stay empty: ${e instanceof Error ? e.message : String(e)}`);
      this.warned = true;
      return false;
    } finally {
      plane.dispose();
    }
    batch.name = 'heldThings';
    // Not culled whole: the batch's one sphere would be fitted once and go stale as people walk; nor per instance (R15:
    // the warm instance's draw must stay real wherever a warm's camera looks). Opaque and few: not sorted. Hidden till a
    // tool shows (idle).
    batch.frustumCulled = false;
    batch.sortObjects = false;
    this.batch = batch;
    this.idle();
    this.depth = castsInTurn(batch, () => tierCasts(this.toldTier));
    makeAware(batch, {
      graphics: (v) => {
        this.toldTier = legacyTier(v);
      },
    });
    makeAware(this.root, atlas);
    this.root.add(batch);
    this.rope = rope;
    if (this.uploader !== null) atlas.uploadWith(this.uploader); // now, not in the first frame a tool shows
    return true;
  }

  /**
   * Shows nothing until `compiled` settles (the compile the arrival asked for): every hand and the rope hidden, the mesh
   * too, the warm instance alone in its list, unculled, so the warm draws of that compile draw a real instance of the
   * batch in the main pass and, where the people cast, in the depth pass. A later hold takes over from this one.
   */
  holdUntil(compiled: PromiseLike<unknown>): void {
    const hold = ++this.holds;
    this.held = true;
    this.idle();
    const release = (): void => {
      if (hold === this.holds) this.held = false;
    };
    compiled.then(release, release);
  }

  // ---- per call

  /**
   * Whether `id` can be drawn in a hand: the props have arrived and the batch was built, no compile holds the tools back
   * (holdUntil: nothing shows then), and the file holds a model of it: update shows a thing in a hand only then (R34,
   * R39). It makes nothing.
   */
  has(id: ToolId): boolean {
    return this.batch !== null && !this.held && this.geometryOf[id] >= 0;
  }

  /**
   * Puts each instance at its fist for this frame, or hides it: each person's tool (heldByPerson) in their hand while
   * the people view says it is drawn and fully animated at its own work, yours while your body is shown (at work, the
   * step's tool, heldByPlayer, from the duty's task and step and the work your figure plays, even with a meal in hand,
   * R37; not at work, what you carry, the duty's `carried`: carry), and the bell rope from the first ringer's fist to
   * BELL_ROPE. Run it after both figures' updates (their mixers and proportions), before the frame is drawn: it brings
   * each fist's world matrix up to date. With
   * nothing shown the mesh is hidden, so it costs no draw, and the warm instance is in the list (see the class); with
   * tools shown it is out of it. It casts only where the people do (tierCasts) and once its depth is warmed. Before the
   * props arrive, and while held (holdUntil), it does nothing. It makes nothing: it runs every frame.
   */
  update(playerHandBusy = false): void {
    const batch = this.batch;
    if (batch === null || this.held) return;
    const hands = this.people.hands;
    let shown = 0, roped = false;
    for (let i = 0; i < hands.length; i++) {
      const hand = hands[i];
      const fist = hand.fist, pose = fist === null ? null : hand.pose;
      const tool = pose === null ? null : heldByPerson(pose);
      const block = pose?.activity === 'work' && pose.gait === 'still' && pose.action && WORK_LOOK[pose.action].plane;
      shown += block ? this.put(i, this.plane, this.metres(fist!, this.m)) : this.place(i, tool !== null && this.devHold !== null ? this.devHold : tool, fist);
      if (pose !== null && !roped && pose.task === 'ring' && pose.gait === 'still') roped = this.placeRope(fist!);
    }
    // Yours: at work, the duty's tool (or nothing), over a meal held (R37); not at work, what you carry.
    const p = this.player, carried = this.duty.carried !== null && this.devCarry !== null ? this.devCarry : this.duty.carried;
    if (playerHandBusy) batch.setVisibleAt(this.playerSlot, false);
    else shown += carried !== null && p.working === null ? this.carry(carried, p.fist, p.figure)
      : this.axeSwing?.swinging === true && p.working === 'pound' ? this.place(this.playerSlot, 'axe', p.fist)
      : this.place(this.playerSlot, heldByPlayer(this.duty.workTask, this.duty.workStep, p.working === 'sit' ? null : p.working), p.fist); // sat on a wall top: no duty's work
    if (roped) shown++;
    else batch.setVisibleAt(this.ropeSlot, false);
    const on = shown > 0;
    batch.visible = on;
    batch.setVisibleAt(this.warmSlot, !on);
    batch.castShadow = on && tierCasts(this.toldTier) && this.depth!.warmed;
  }

  /**
   * Nothing shows: every hand and the rope hidden, the mesh too, its shadow off, and the warm instance in the list, so it
   * is what a warm draw draws, wherever its camera looks (the batch is never culled per instance).
   */
  private idle(): void {
    const batch = this.batch;
    if (batch === null) return;
    for (let i = 0; i < this.warmSlot; i++) batch.setVisibleAt(i, false);
    batch.setVisibleAt(this.warmSlot, true);
    batch.visible = false;
    batch.perObjectFrustumCulled = false;
    batch.castShadow = false;
  }

  /** Instance `slot` holding `id` in `fist`, or hidden for none (or a thing the props file lacks): 1 if shown, else 0. */
  private place(slot: number, id: ToolId | null, fist: THREE.Object3D | null): number {
    const batch = this.batch!;
    const g = id === null || fist === null ? -1 : this.geometryOf[id];
    if (g < 0) {
      batch.setVisibleAt(slot, false);
      return 0;
    }
    return this.put(slot, g, this.metres(fist!, this.m).multiply(this.grips[id!]));
  }

  private put(slot: number, g: number, matrix: THREE.Matrix4): number {
    const batch = this.batch!;
    batch.setMatrixAt(slot, matrix);
    if (this.slotGeometry[slot] !== g) {
      batch.setGeometryIdAt(slot, g);
      this.slotGeometry[slot] = g;
    }
    batch.setVisibleAt(slot, true);
    return 1;
  }

  /**
   * Your instance carrying `id` (R8): upright and turned as `figure` is, hanging at HAND in `fist` (CARRY_AT), or a log
   * on the shoulder over the arm's upper joint (SHOULDER_TOP; at the fist as the rest where the arm has none). Hidden in
   * first person (no fist), with no figure, or for a thing the props file lacks: 1 if shown, else 0.
   */
  private carry(id: ToolId, fist: THREE.Object3D | null, figure: THREE.Object3D | null): number {
    const batch = this.batch!, slot = this.playerSlot;
    const g = fist === null || figure === null ? -1 : this.geometryOf[id];
    if (g < 0) {
      batch.setVisibleAt(slot, false);
      return 0;
    }
    figure!.getWorldQuaternion(this.turn);
    const upper = id === 'log' ? this.shoulderOf(fist!) : null;
    if (upper !== null) upper.getWorldPosition(this.at).add(this.dir.set(-SHOULDER_OUT, SHOULDER_TOP, 0).applyQuaternion(this.turn)); // −x: your right
    else this.at.set(HAND.x, HAND.y, HAND.z).applyMatrix4(this.metres(fist!, this.m));
    batch.setMatrixAt(slot, this.m.compose(this.at, this.turn, this.scale.set(1, 1, 1)).multiply(this.carries[id]));
    if (this.slotGeometry[slot] !== g) {
      batch.setGeometryIdAt(slot, g);
      this.slotGeometry[slot] = g;
    }
    batch.setVisibleAt(slot, true);
    return 1;
  }

  /**
   * The upper arm `fist` hangs from (its arm's root, the shoulder's joint), up to three bones up; null for none. Looked
   * up once a fist.
   */
  private shoulderOf(fist: THREE.Object3D): THREE.Object3D | null {
    if (fist !== this.armFist) {
      this.armFist = fist;
      this.upperArm = null;
      let o = fist.parent;
      for (let n = 0; n < 3 && o !== null; n++, o = o.parent) {
        if (o.name === 'UpperArmR' || o.name === 'UpperArm.R') {
          this.upperArm = o;
          break;
        }
      }
    }
    return this.upperArm;
  }

  /** The rope from HAND in `fist` up to BELL_ROPE: true when placed (false only for a fist at the rope point itself). */
  private placeRope(fist: THREE.Object3D): boolean {
    const batch = this.batch!;
    const at = this.at.set(HAND.x, HAND.y, HAND.z).applyMatrix4(this.metres(fist, this.m));
    const dir = this.dir.set(BELL_ROPE.x - at.x, BELL_ROPE.y - at.y, BELL_ROPE.z - at.z);
    const length = dir.length();
    if (!(length > 0)) return false;
    this.turn.setFromUnitVectors(UP, dir.divideScalar(length));
    batch.setMatrixAt(this.ropeSlot, this.m.compose(at, this.turn, this.scale.set(1, length, 1)));
    batch.setVisibleAt(this.ropeSlot, true);
    return true;
  }

  /**
   * `fist`'s world matrix, brought up to date (its parents' first), with its scale taken out whole into `out`: the fist's
   * frame in metres. Every scale on the way is uniform (the proportions and the figure's height are set by setScalar).
   */
  private metres(fist: THREE.Object3D, out: THREE.Matrix4): THREE.Matrix4 {
    fist.updateWorldMatrix(true, false);
    const e = fist.matrixWorld.elements;
    const k = 1 / Math.sqrt(e[0] * e[0] + e[1] * e[1] + e[2] * e[2]);
    return out.copy(fist.matrixWorld).scale(this.scale.set(k, k, k));
  }

  // ---- end of per call

  /**
   * Frees the batch (its geometry and its matrices) and the rope's own geometry, out of the scene first; the atlas, its
   * material and the props' geometries are the session's and stay. It is done after: nothing arrives or shows.
   */
  dispose(): void {
    if (this.gone) return;
    this.gone = true;
    this.root.removeFromParent();
    if (this.batch) {
      this.batch.removeFromParent();
      this.batch.dispose();
      this.batch = null;
    }
    this.rope?.dispose();
    this.rope = null;
  }
}

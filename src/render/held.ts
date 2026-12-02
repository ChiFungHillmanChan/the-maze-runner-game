import * as THREE from 'three';
import { BASE_PROPS, toWorld } from '../core/baseLayout';
import { heldByPerson, heldByPlayer } from '../people/held';
import type { TaskId } from '../people/tasks';
import { makeAware } from './gfx/aware';
import { legacyTier } from './gfx/settings';
import { castsInTurn, type InTurn } from './gfx/shadowWarm';
import type { TextureUploader } from './gfx/surfaces';
import { tierCasts, type PersonHand } from './people';
import type { PlayerWork } from './playerFigure';
import { ATLAS_GRID, PROP_IDS, ROPE_CELL, type PropEntry, type PropId, type Props } from './propsFile';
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
// PROPORTIONS.fist, 0.8, and the figure's own: the kit's bones are about 0.6 m to their unit), so the tool is in metres
// in the fist's frame, then the tool's grip (gripMatrix). The fist's frame, the bone's own (so the same in every
// motion), measured on the committed kit's bodies (all alike) and read against Idle and bench, is:
//   +Y  from the wrist along the hand to the knuckles (Idle: the arm hangs, so it points down);
//   +X  out of the back of the hand (the palm faces -X; Idle: away from the thigh);
//   +Z  across the knuckles toward the thumb (Idle: forward). The fist's vertices reach 0.11 m along it past the
//       bone, against 0.06 m back: the thumb's side.
// The line the fingers close round, the hole through a fist, runs across the knuckles: the fist's Z. So a haft lies
// along Z, its own +Y (its head or blade: a long tool stands along +Y, scripts/props) out of the thumb's side, as a
// hammer or an axe is held; a small thing is turned the same way, its top to the thumb's side, which is up in bench's
// hands on a surface. The hole's middle, HAND, is the middle of the fist's vertices in that frame, in metres, measured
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

/** A long tool (`axis: 'long'` in scripts/props/prompts.json, standing along +Y), held 30% up its length from its foot. */
const HAFT: Grip = Object.freeze({ at: 0.3, turn: Object.freeze([Math.PI / 2, 0, 0] as const) });
/** A small thing, held at its middle. */
const MIDDLE: Grip = Object.freeze({ at: 0.5, turn: Object.freeze([Math.PI / 2, 0, 0] as const) });

/** Each thing's grip (THE GRIP): the one table to tune from pictures. */
export const GRIP: Readonly<Record<PropId, Grip>> = Object.freeze({
  hoe: HAFT, axe: HAFT, hammer: HAFT, ladle: HAFT, knife: HAFT, sickle: HAFT,
  seedBag: MIDDLE, wateringCan: MIDDLE, bucket: MIDDLE, mortar: MIDDLE, bowl: MIDDLE, basket: MIDDLE, resinPot: MIDDLE, log: MIDDLE,
});

/**
 * The thing `e` as its fist holds it, in the fist's frame in metres, into `out`: its point GRIP[e.id].at of its height
 * up from its foot, in the middle of its bounds across, put at HAND, turned by GRIP[e.id].turn. Made once a thing, when
 * the props arrive.
 */
export function gripMatrix(e: PropEntry, out: THREE.Matrix4): THREE.Matrix4 {
  const g = GRIP[e.id], { min, max } = e.bounds;
  const foot = new THREE.Matrix4().makeTranslation(-(min[0] + max[0]) / 2, -(min[1] + g.at * (max[1] - min[1])), -(min[2] + max[2]) / 2);
  const turn = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(g.turn[0], g.turn[1], g.turn[2], 'XYZ'));
  return out.makeTranslation(HAND.x, HAND.y, HAND.z).multiply(turn).multiply(foot);
}

/**
 * Where the bell rope comes from, in world metres: over the bell tower's door, at the belfry's floor (9.9 m, where its
 * stone shaft and cornice end: render/base/houses bellTower), just out past the cornice (the wall's face is the tower's
 * half depth less 0.1 m, the cornice stands 0.2 m proud of it, and the rope 3 cm clear). The ringer stands at the door
 * step, 1.2 m out from the wall, so the rope comes down the tower's face to her, slanting out, clear of the wall.
 */
export const BELL_ROPE: Readonly<{ x: number; y: number; z: number }> = (() => {
  const tower = BASE_PROPS.find((p) => p.kind === 'bellTower')!;
  const at = toWorld(tower, 0, tower.d / 2 - 0.1 + 0.2 + 0.03);
  return Object.freeze({ x: at.x, y: 9.9, z: at.z });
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

/** The people's hands, as their view leaves them each frame (render/people PeopleView.hands). */
export interface PeopleHands {
  readonly hands: readonly PersonHand[];
}

/** Your hand, as your figure leaves it each frame (render/playerFigure): the right fist while shown, and the work it plays. */
export interface PlayerHand {
  readonly fist: THREE.Object3D | null;
  readonly working: PlayerWork | null;
}

/** The task and step of the work your body shows (game/duties DutySystem's), null for none. */
export interface PlayerTask {
  readonly workTask: TaskId | null;
  readonly workStep: number;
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
 * the batch, and none of it is seen: its triangles have no size. While no tool shows, the mesh is hidden (no frame draws
 * it) and not culled per instance, so a warm draw draws the warm instance wherever its camera looks; while tools show,
 * each is culled by its own sphere.
 */
export class HeldThings {
  readonly root = new THREE.Group();
  private batch: THREE.BatchedMesh | null = null;
  /** Each thing's geometry in the batch, or -1 where the props file holds none. */
  private readonly geometryOf = Object.fromEntries(PROP_IDS.map((id) => [id, -1])) as Record<PropId, number>;
  /** Each thing's grip (gripMatrix), made once. */
  private readonly grips = Object.fromEntries(PROP_IDS.map((id) => [id, new THREE.Matrix4()])) as Record<PropId, THREE.Matrix4>;
  /** The geometry each instance shows now, so a frame sets one only when it changes. */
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
   * The props have come: the batch is built on the atlas's material, sized to the geometries present and the rope, every
   * hand and the rope hidden, the warm instance in its list; the root is marked as hearing `atlas` and the batch as
   * hearing the graphics (for the tier), and the atlas is uploaded by the renderer given, before anything can show. True
   * when it built; false after dispose, on a second arrival, or when the batch cannot be built (one warning, nobody
   * holds anything, nothing throws). Add the root to the scene after, so the scene hears both.
   */
  arrive(props: Props, atlas: PropsAtlas): boolean {
    if (this.gone || this.batch !== null) return false;
    const rope = ropeGeometry();
    let batch: THREE.BatchedMesh | null = null;
    try {
      let verts = rope.getAttribute('position').count, indices = rope.getIndex()!.count;
      for (const g of props.geometry.values()) {
        verts += g.getAttribute('position').count;
        indices += g.getIndex()?.count ?? 0;
      }
      const slots = this.warmSlot + 1;
      batch = new THREE.BatchedMesh(slots, verts, indices, atlas.material);
      for (const e of props.entries) {
        const g = props.geometry.get(e.id);
        if (!g) continue;
        this.geometryOf[e.id] = batch.addGeometry(g);
        gripMatrix(e, this.grips[e.id]);
      }
      const ropeId = batch.addGeometry(rope);
      this.slotGeometry = new Int32Array(slots).fill(ropeId);
      for (let i = 0; i < slots; i++) batch.setVisibleAt(batch.addInstance(ropeId), false);
      batch.setMatrixAt(this.warmSlot, this.m.makeScale(0, 0, 0));
      batch.setVisibleAt(this.warmSlot, true);
    } catch (e) {
      batch?.dispose();
      rope.dispose();
      for (const id of PROP_IDS) this.geometryOf[id] = -1;
      if (!this.warned) console.warn(`[shiftwall] the tools in hand could not be built; hands stay empty: ${e instanceof Error ? e.message : String(e)}`);
      this.warned = true;
      return false;
    }
    batch.name = 'heldThings';
    // Not culled whole: the batch's one sphere would be fitted once and go stale as people walk (each tool is culled by
    // its own while tools show: update). Opaque and few: not sorted. Hidden till a tool shows (idle).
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
   * Puts each instance at its fist for this frame, or hides it: each person's tool (heldByPerson) in their hand while
   * the people view says it is drawn and fully animated at its own work, yours (heldByPlayer, from the duty's task and
   * step and the work your figure plays) while your body is shown, and the bell rope from the first ringer's fist to
   * BELL_ROPE. Run it after both figures' updates (their mixers and proportions), before the frame is drawn: it brings
   * each fist's world matrix up to date. With nothing shown the mesh is hidden, so it costs no draw, and not culled per
   * instance (the warm instance's draw: see the class); with tools shown each is culled by its own sphere. It casts only
   * where the people do (tierCasts) and once its depth is warmed. Before the props arrive, and while held (holdUntil), it
   * does nothing. It makes nothing: it runs every frame.
   */
  update(): void {
    const batch = this.batch;
    if (batch === null || this.held) return;
    const hands = this.people.hands;
    let shown = 0, roped = false;
    for (let i = 0; i < hands.length; i++) {
      const hand = hands[i];
      const fist = hand.fist, pose = fist === null ? null : hand.pose;
      shown += this.place(i, pose === null ? null : heldByPerson(pose), fist);
      if (pose !== null && !roped && pose.task === 'ring' && pose.gait === 'still') roped = this.placeRope(fist!);
    }
    const p = this.player;
    shown += this.place(this.playerSlot, heldByPlayer(this.duty.workTask, this.duty.workStep, p.working), p.fist);
    if (roped) shown++;
    else batch.setVisibleAt(this.ropeSlot, false);
    const on = shown > 0;
    batch.visible = on;
    batch.perObjectFrustumCulled = on;
    batch.castShadow = on && tierCasts(this.toldTier) && this.depth!.warmed;
  }

  /**
   * Nothing shows: every hand and the rope hidden, the mesh too, its shadow off, and not culled per instance, so the warm
   * instance (always in the list) is what a warm draw draws, wherever its camera looks.
   */
  private idle(): void {
    const batch = this.batch;
    if (batch === null) return;
    for (let i = 0; i < this.warmSlot; i++) batch.setVisibleAt(i, false);
    batch.visible = false;
    batch.perObjectFrustumCulled = false;
    batch.castShadow = false;
  }

  /** Instance `slot` holding `id` in `fist`, or hidden for none (or a thing the props file lacks): 1 if shown, else 0. */
  private place(slot: number, id: PropId | null, fist: THREE.Object3D | null): number {
    const batch = this.batch!;
    const g = id === null || fist === null ? -1 : this.geometryOf[id];
    if (g < 0) {
      batch.setVisibleAt(slot, false);
      return 0;
    }
    batch.setMatrixAt(slot, this.metres(fist!, this.m).multiply(this.grips[id!]));
    if (this.slotGeometry[slot] !== g) {
      batch.setGeometryIdAt(slot, g);
      this.slotGeometry[slot] = g;
    }
    batch.setVisibleAt(slot, true);
    return 1;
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

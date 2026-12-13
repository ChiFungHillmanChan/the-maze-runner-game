import * as THREE from 'three';
import { CONFIG } from '../../config';
import { MID } from '../../core/grid';
import { makeAware } from '../gfx/aware';
import { ivyLeafUV } from '../gfx/paint/mazeCards';
import type { GraphicsValues } from '../gfx/settings';
import type { PavingContacts } from './pavingContacts';
import { FERN_SPREAD, KIT, KIT_KINDS, LEAF_BOX, ROCK_SEED, STONE_SEED, fillCell, slotOf, type KitKind, type KitLevel } from './pure/kit';
import { zoneOf, type MazeLayout } from './pure/layout';
import { chunkyBox, plantGeo, rockGeo, tuftGeo } from './shapes';

// The near detail (stage 3 Task 8, ruling M1): rubble against the plinth, the plinth's stones, grass tufts and plants at the
// wall's foot and in the floor, ivy leaves on the face's own ivy and mist sheets, in the cells round the eye. Each kind is
// one InstancedMesh, one draw (rocks and leaves cast, so two more in the shadow pass), sized for the farthest level: 49
// cells, each a block of the kind's `per` instances. A cell's block is its slot, slotOf of the cell: toroidal, so a cell
// keeps its block while it stays in reach, and a step into the next cell rewrites only the row or column that came into
// reach (seven blocks a kind; thirteen on a diagonal). A jump, or a change of Detail distance, rewrites every block.
//
// Weak machines (Global Constraints): the eye runs every frame and makes nothing — the matrices, the tints, the held cells
// and the upload ranges are all made here, once. A crossing writes 2,030 instances at `far` (seven cells of 290), a jump or
// a change of level 14,210; between them it writes none. A crossing's blocks go up alone: each block has its own range
// object, pushed onto three's list once until the renderer takes the list (three merges and clears it in place). A full
// refill (no slot keeps its cell: a jump, a change of level, the eye gone nowhere or back) marks its level's draw at once,
// from instance 0. Where that is half its buffer or more (goesWhole: `far`'s is all of it), it pushes no range (ledger 166,
// s3tidy 1b): it empties the list and the whole buffer goes up, in three's one-call path (updateRanges.length === 0, no
// sort), as the herd's do, since a push onto a list three emptied makes its backing store again (V8 drops it at length 0).
// Under half (`near`, most of `medium`), one range over the level's draw goes up, as before, so Low never sends `far`'s
// 1.08 MB; a kind the level draws none of sends nothing. Each attribute's onUpload hook, set once here, says when the whole
// has gone up. Nothing compiles in play: every mesh is built with its colour attribute, so the program it draws with is
// the one it is first drawn with, and a count of 0 still draws (and compiles) at the warm draw.
//
// Culling: every mesh has frustumCulled false. Its instances lie in the 7 × 7 cells round the eye, a square 28 m wide with
// the eye in its middle cell, so any bounds would hold the camera and no frustum would ever leave them out; and the bounds
// would cost a pass over up to 9,800 matrices at each refill. Each light's shadow pass draws the two that cast as well.

/** What each kind wears. The caller owns them (they may be shared); `owned` is what dispose frees. */
export interface NearMaterials {
  readonly rocks: THREE.Material;
  readonly stones: THREE.Material;
  readonly tufts: THREE.Material;
  readonly plants: THREE.Material;
  readonly leaves: THREE.Material;
  readonly mist: THREE.Material;
}

/** Each kind's mesh, by name. */
export const NEAR_MESH: Readonly<Record<KitKind, string>> = Object.freeze({
  rocks: 'nearRocks', stones: 'nearStones', tufts: 'nearTufts', plants: 'nearPlants', leaves: 'nearLeaves', mist: 'mazeMist',
});

/** Cells a kind's mesh holds: the farthest level's square. */
const SLOTS = (2 * KIT.far.reach + 1) ** 2;
const MIST = KIT_KINDS.indexOf('mist');

/**
 * The ivy leaf's quad: the blade's box of Task 6's leaf card (IVY_LEAF_BOX, 162 × 148 texels), LEAF_BOX.w wide and LEAF_BOX.h
 * high at card size 1, facing +z, the blade's base at the origin and its tip up. Its UVs are ivyLeafUV's, for the game's
 * DataTexture (flipY false, row 0 at v = 0, so v0 is the tip): the quad's v runs up, so its foot is v1 and its top v0. The
 * petiole below the box is left out (LEAF_BOX).
 */
export function leafGeo(): THREE.BufferGeometry {
  const { u0, v0, u1, v1 } = ivyLeafUV(), w = LEAF_BOX.w / 2, h = LEAF_BOX.h;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-w, 0, 0, w, 0, 0, w, h, 0, -w, h, 0], 3));
  // Cup the blade toward the midrib without changing the two-triangle
  // silhouette its shadow and the placement bounds use.
  const normals: number[] = [];
  const n = new THREE.Vector3();
  for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    n.set(-0.41 * x, y * 0.27, 1).normalize();
    normals.push(n.x, n.y, n.z);
  }
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([u0, v1, u1, v1, u1, v0, u0, v0], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

/**
 * The near detail's fern: plantGeo's six fronds (their UVs and 48 triangles), each turned so the six spread
 * evenly over ±FERN_SPREAD about +z instead of all round, the mockup's fan (its `fern`: fronds within ±80° of the face's
 * normal). The kit turns a plant by a wall to the wall's normal, so no frond reaches into the plinth (M-1).
 */
export function fernGeo(): THREE.BufferGeometry {
  const g = plantGeo(), p = g.getAttribute('position') as THREE.BufferAttribute, uv = g.getAttribute('uv');
  const each = p.count / FRONDS;
  for (let k = 0; k < FRONDS; k++) {
    const d = -FERN_SPREAD + (2 * FERN_SPREAD * k) / (FRONDS - 1) - (2 * Math.PI * k) / FRONDS, c = Math.cos(d), sn = Math.sin(d);
    // Older outer fronds bend over and stretch further. The shorter upright
    // shoots between them share the root, staying within the original fan.
    const [reach, rise, droop, roll] = FROND_SHAPE[k];
    for (let i = k * each; i < (k + 1) * each; i++) {
      const x = p.getX(i) * reach, z = p.getZ(i) * reach, t = 1 - uv.getY(i);
      const y = p.getY(i) * rise + t * (roll * (uv.getX(i) - 0.5) - droop * t);
      p.setXYZ(i, x * c + z * sn, y, -x * sn + z * c);
    }
  }
  // plantGeo winds each strip with its front facing down. The leaf shader
  // lights both sides with one normal, so give it the upper side of the arch.
  g.computeVertexNormals();
  const n = g.getAttribute('normal');
  for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
  return g;
}

/** Reach and rise as fractions of plantGeo's arch, tip drop and roll in metres. */
const FROND_SHAPE = [
  [0.87, 0.72, 0.14, 0.086], [0.77, 0.96, 0.04, -0.095], [1, 0.87, 0.09, 0.065],
  [0.69, 1, 0.035, -0.05], [0.93, 0.91, 0.08, -0.089], [0.97, 0.68, 0.16, 0.075],
] as const;
const FRONDS = FROND_SHAPE.length;

/** A range of an attribute that is to go up, made once: three's list holds it until the renderer takes the list. */
interface Range { start: number; count: number }

/**
 * One attribute's uploads: a range for each slot's block and one over a level's draw, which of them are on three's list,
 * and whether all of it is to go up.
 */
interface Uploads {
  readonly attr: THREE.InstancedBufferAttribute;
  readonly size: number;
  readonly slot: readonly Range[];
  readonly all: Range;
  readonly onList: Uint8Array;
  allOnList: boolean;
  /** The whole buffer goes up at the next upload: three's list is left empty, so the renderer sends all of it in one call. */
  whole: boolean;
}

function uploads(attr: THREE.InstancedBufferAttribute): Uploads {
  const slot: Range[] = [];
  for (let i = 0; i < SLOTS; i++) slot.push({ start: 0, count: 0 });
  const u: Uploads = { attr, size: attr.itemSize, slot, all: { start: 0, count: 0 }, onList: new Uint8Array(SLOTS), allOnList: false, whole: false };
  attr.onUpload(() => { u.whole = false; }); // made once: the renderer has sent what was asked (WebGLAttributes, every upload)
  return u;
}

/**
 * Whether a full refill that writes `span` of an attribute's `length` numbers (its level's draw, from 0) sends the whole
 * buffer, in three's one-call path with no range (nothing pushed, nothing made), rather than one range over the span: at
 * half the buffer or more (s3tidy 1b). `far`'s span is the whole buffer; `medium`'s about a third, but its sheets' 25 of 49;
 * `near`'s under a fifth. A crossing is never decided by its span: its seven blocks may stand one a row (slotOf), spanning
 * 43 of the 49, and go up as their own seven.
 */
export function goesWhole(span: number, length: number): boolean {
  return 2 * span >= length;
}

export class NearDetail extends THREE.Group {
  /** Instances the last eye wrote (filled or cleared), of every kind. */
  get written(): number { return this.wrote; }

  private readonly meshes: THREE.InstancedMesh[] = [];
  private readonly matrices: Float32Array[] = [];
  private readonly tints: Float32Array[] = [];
  private readonly marks: Uploads[] = [];
  /** The cell each slot holds; NaN when it holds none. */
  private readonly heldX = new Float64Array(SLOTS).fill(NaN);
  private readonly heldZ = new Float64Array(SLOTS).fill(NaN);
  /** The level told, the level drawn (null until the first eye), whether the sheets draw. */
  private want: KitLevel = KIT.near;
  private level: KitLevel | null = null;
  private sheets = false;
  /** The eye's cell; NaN when it is nowhere. Whether everything is cleared. */
  private cx = NaN;
  private cz = NaN;
  private blank = true;
  /** Whether every cell in reach of the eye is in the Yard or off the grid (nothing is drawn). */
  private empty = false;
  private wrote = 0;
  private disposed = false;

  constructor(private readonly layout: MazeLayout, materials: NearMaterials, private readonly owned?: { dispose(): void },
    private readonly contacts?: PavingContacts) {
    super();
    this.name = 'nearDetail';
    const geos: Record<KitKind, THREE.BufferGeometry> = {
      rocks: rockGeo(ROCK_SEED), stones: chunkyBox(STONE_SEED), tufts: tuftGeo(), plants: fernGeo(), leaves: leafGeo(),
      mist: new THREE.PlaneGeometry(1, 1),
    };
    for (const k of KIT_KINDS) {
      const cap = SLOTS * KIT.far.per[k], mesh = new THREE.InstancedMesh(geos[k], materials[k], cap);
      mesh.name = NEAR_MESH[k];
      (mesh.instanceMatrix.array as Float32Array).fill(0); // the constructor set them to the identity: none stands yet
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
      mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.castShadow = k === 'rocks' || k === 'leaves';
      mesh.receiveShadow = k !== 'mist';
      this.meshes.push(mesh);
      this.matrices.push(mesh.instanceMatrix.array as Float32Array);
      this.tints.push(mesh.instanceColor.array as Float32Array);
      this.marks.push(uploads(mesh.instanceMatrix), uploads(mesh.instanceColor));
      this.add(mesh);
    }
    makeAware(this, { graphics: (v) => this.graphics(v), eye: (x, z) => this.eye(x, z) });
  }

  /** Detail distance picks the level (drawn from the next eye on); fx low hides the sheets at once. Writes nothing. */
  graphics(v: Readonly<GraphicsValues>): void {
    this.want = KIT[v.detail];
    this.sheets = v.fx !== 'low';
    this.recount();
  }

  // ---- the update path: eye and everything it calls. It makes no object, array, closure or string. -------------------------

  /** Where the eye is, before each draw: refills the slots that now hold another cell, or all of them after a jump or a change of level. */
  eye(x: number, z: number): void {
    this.wrote = 0;
    const want = this.want, r = want.reach, n = this.layout.n;
    const cx = Math.floor(x / CONFIG.CELL + 0.5) + MID, cz = Math.floor(z / CONFIG.CELL + 0.5) + MID;
    // Nowhere (not a number, or so far that no cell in reach is on the grid): nothing stands. Cleared once.
    if (!Number.isFinite(cx) || !Number.isFinite(cz) || cx + r < 0 || cz + r < 0 || cx - r > n - 1 || cz - r > n - 1) {
      if (want !== this.level) this.apply();
      if (!this.empty) {
        this.empty = true;
        this.recount();
      }
      if (!this.blank) this.clearAll();
      this.contacts?.clear();
      return;
    }
    if (want !== this.level) this.apply();
    else if (cx === this.cx && cz === this.cz) return;
    // No slot keeps its cell (a jump of a reach's width or more, a change of level, back from nowhere: this.cx NaN): a full
    // refill, its level's draw marked at once, so no block's range is pushed as each is written.
    const w = 2 * r + 1;
    if (!(Math.abs(cx - this.cx) < w && Math.abs(cz - this.cz) < w)) this.markLevel();
    this.cx = cx;
    this.cz = cz;
    this.blank = false;
    // Every cell in reach in the Yard or off the grid: the slots are filled (with nothing) as anywhere, and nothing is drawn (M-3).
    const empty = this.emptyAround(cx, cz, r);
    if (empty !== this.empty) {
      this.empty = empty;
      this.recount();
    }
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const s = slotOf(cx + dx, cz + dz, r);
        if (this.heldX[s] === cx + dx && this.heldZ[s] === cz + dz) continue;
        this.refill(s, cx + dx, cz + dz);
      }
    }
    if (empty) this.contacts?.clear();
    else this.contacts?.paint(this, cx, cz, want, this.matrices);
  }

  /** Draws the level told: its counts, every slot empty. The eye then fills every slot, a full refill (markLevel). */
  private apply(): void {
    this.level = this.want;
    this.recount();
    this.heldX.fill(NaN);
    this.heldZ.fill(NaN);
    this.cx = NaN;
    this.cz = NaN;
  }

  /** Whether every cell within `r` of (cx, cz) is in the Yard or off the grid: no kind writes a thing there. */
  private emptyAround(cx: number, cz: number, r: number): boolean {
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) if (zoneOf(this.layout, cx + dx, cz + dz) !== 0) return false;
    return true;
  }

  /**
   * Each kind's count: the level's slots times its `per`; none before the first eye, none while every cell in reach is empty
   * (M-3: High's vertices and shadow pass saved in the Yard), and no sheets at fx low (they are filled either way, so turning
   * them on writes nothing). Counts only: nothing compiles.
   */
  private recount(): void {
    const l = this.level, w = l === null ? 0 : 2 * l.reach + 1;
    for (let k = 0; k < KIT_KINDS.length; k++) {
      const on = l !== null && !this.empty && (k !== MIST || this.sheets);
      this.meshes[k].count = on ? w * w * l!.per[KIT_KINDS[k]] : 0;
    }
  }

  /** Writes cell (x, z) into slot `s` of every kind, and marks the blocks for upload. */
  private refill(s: number, x: number, z: number): void {
    const l = this.level!;
    for (let k = 0; k < KIT_KINDS.length; k++) {
      const per = l.per[KIT_KINDS[k]];
      if (per === 0) continue;
      fillCell(KIT_KINDS[k], this.layout, x, z, per, this.matrices[k], s * per, this.tints[k]);
      this.mark(this.marks[k * 2], s, per);
      this.mark(this.marks[k * 2 + 1], s, per);
      this.wrote += per;
    }
    this.heldX[s] = x;
    this.heldZ[s] = z;
  }

  /** Puts slot `s`'s block (of `per` instances) on three's list, unless it, or a range over all, is on it, or the whole goes up. */
  private mark(u: Uploads, s: number, per: number): void {
    u.attr.needsUpdate = true;
    if (u.whole) return; // the whole goes up: this block with it
    if (u.attr.updateRanges.length === 0) { // the renderer has taken the list (or none was made): nothing of ours is on it
      u.onList.fill(0);
      u.allOnList = false;
    }
    if (u.allOnList || u.onList[s] === 1) return;
    const range = u.slot[s];
    range.start = s * per * u.size; // set again each time: three's merge changes a range's count in place
    range.count = per * u.size;
    u.attr.updateRanges.push(range);
    u.onList[s] = 1;
  }

  /**
   * Sends the whole buffer at the next upload: three's list emptied of any blocks marked since the last (the whole covers
   * them) and left empty, so the renderer sends the array in one call. It pushes nothing, so it makes nothing (ledger 166).
   */
  private markWhole(u: Uploads): void {
    if (u.attr.updateRanges.length > 0) u.attr.clearUpdateRanges();
    u.onList.fill(0);
    u.allOnList = false;
    u.whole = true;
    u.attr.needsUpdate = true;
  }

  /** A full refill's uploads: each kind's draw at the level drawn (markAll); a kind it draws none of sends nothing. */
  private markLevel(): void {
    const l = this.level!, w = 2 * l.reach + 1;
    for (let k = 0; k < KIT_KINDS.length; k++) {
      const n = w * w * l.per[KIT_KINDS[k]];
      if (n === 0) continue; // not drawn (count 0); and a range of count 0 would send the whole array (WebGL 2's length 0)
      this.markAll(this.marks[k * 2], n);
      this.markAll(this.marks[k * 2 + 1], n);
    }
  }

  /**
   * The first `instances` to go up, for a full refill: the whole buffer (markWhole) when they are half of it or more
   * (goesWhole), else one range over them in place of any on three's list, the range made once (as before 7a271d2).
   */
  private markAll(u: Uploads, instances: number): void {
    const count = instances * u.size;
    if (u.whole || goesWhole(count, u.attr.array.length)) {
      this.markWhole(u);
      return;
    }
    u.attr.needsUpdate = true;
    if (u.attr.updateRanges.length === 0) u.allOnList = false; // the renderer has taken the list
    if (u.allOnList) { // on the list already, alone: widened in place
      if (count > u.all.count) u.all.count = count;
      return;
    }
    if (u.attr.updateRanges.length > 0) u.attr.clearUpdateRanges(); // the range over all covers every block on it
    u.onList.fill(0);
    u.all.start = 0;
    u.all.count = count;
    u.attr.updateRanges.push(u.all);
    u.allOnList = true;
  }

  /** Nothing stands: every instance sixteen zeros, every slot empty. */
  private clearAll(): void {
    const l = this.level!, w = 2 * l.reach + 1;
    for (let k = 0; k < KIT_KINDS.length; k++) {
      this.matrices[k].fill(0);
      this.tints[k].fill(0);
      this.wrote += w * w * l.per[KIT_KINDS[k]];
    }
    this.markLevel();
    this.heldX.fill(NaN);
    this.heldZ.fill(NaN);
    this.cx = NaN;
    this.cz = NaN;
    this.blank = true;
  }

  // ---- end of the update path --------------------------------------------------------------------------------------------

  /** Frees the meshes, their geometries and `owned`, once. The materials are the caller's. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const m of this.meshes) {
      m.geometry.dispose();
      m.dispose();
    }
    this.owned?.dispose();
  }
}

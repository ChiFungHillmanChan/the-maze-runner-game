import * as THREE from 'three';
import { WALKIN_HOUSES, type BaseProp } from '../../core/baseLayout';
import { FLOOR_Y, HOUSE_FORMS, PLINTH_H, SIDES, TOWER_CEILING, outerHalf, sideFrame, type WalkInKind } from '../../core/houseForm';
import { FURNITURE_MODEL, HEARTHS, HEARTH_TOP, roomItems, roomLights, type FurnitureKind, type RoomItem } from '../../core/houseRooms';
import { fitModel, type FitMode } from '../propsFit';
import { contactUV, TOPS, wallUV } from './contact';
import { insideWall, POST } from './pure/insideWall';
import { buildItem } from './furniture';
import { CHANNELS } from './pure/probeGrid';
import { CHEEK, fireShare, readBounce, skyShare } from './roomLight';
import { oak, PLANK_PITCH } from './materials';
import { dressRoom } from './roomDetails';
import { Solid, frameOf, type Slot } from './solid';

// The walk-in houses' rooms (base detail parts 6.2 and 6.5), built once at load: every house's inside shell (its floor of
// planks or flags at 0.02 m, plaster between exposed timber on its walls cut round the door and windows, its rafters,
// ridge beam and the roof's underside boards, the cookhouse's hearth and the Chart House's fireplace, the bell tower's
// ceiling and hatch), one merged geometry per texture (plaster, timber, stone); and their furniture, the code-built
// placeholders (render/base/furniture) and, once the props file holds them, its models, each a geometry of its own. Every
// vertex carries its house (aHouse), diffuse skylight from the openings (aDay), baked indirect light, roughness and
// contact UVs. render/base/interior combines them with the live lights. Nothing here runs per frame.

/** How far the inside plaster stands in from the walls' inner face, so the outer walls' faces never show through it. */
const SKIN = 0.012;
/** The longest side of a cell the floors, walls and ceilings are cut into, so their baked light and shade read. */
const CELL = 0.55;
/** The plank floors' and the flags' tints. */
const FLOOR_PLANKS = 0xfff0dc;
const FLOOR_FLAGS = 0xf4ece0;
const PLASTER = 0xf4ece0;
const BOARDS = 0xc8b4a0;
const SOOT = 0x3a3430;
const HEARTH_STONE = 0xe2d7c5;
// Dry, planed oak inside, while the outside beams retain their dark finish.
const BEAM = 0xffebd6;

/** One house's inside measures, in its own frame. */
export interface RoomForm {
  readonly index: number;
  readonly prop: BaseProp & { kind: WalkInKind };
  readonly frame: THREE.Matrix4;
  /** Inner half sizes: the room runs −ix..ix along the front, −iz..iz across. */
  readonly ix: number;
  readonly iz: number;
  /** The walls' top inside (the eaves; the bell tower's ceiling), and the slope of the ceiling boards (0 flat). */
  readonly top: number;
  readonly slope: number;
}

/** Each walk-in house's inside measures, in WALKIN_HOUSES order. */
export const ROOM_FORMS: readonly RoomForm[] = WALKIN_HOUSES.map((p, index) => {
  const f = HOUSE_FORMS[p.kind], { W, D } = outerHalf(p.w, p.d), tower = p.kind === 'bellTower';
  return { index, prop: p, frame: frameOf(p), ix: W - f.wallT, iz: D - f.wallT, top: tower ? TOWER_CEILING : PLINTH_H + f.wallH, slope: tower ? 0 : f.rise / D };
});

/** The ceiling's height over (·, z) inside room `r` (its boards' underside), in its frame. */
export const ceilingAt = (r: RoomForm, z: number): number => r.top + r.slope * Math.max(0, r.iz - Math.abs(z));

/** The arrays a mesh is built into: every interior attribute, in the world. */
export class Build {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly uv: number[] = [];
  readonly col: number[] = [];
  readonly house: number[] = [];
  readonly glow: number[] = [];
  readonly tex: number[] = [];
  readonly pull: number[] = [];
  readonly life: number[] = [];
  readonly kinds: FurnitureKind[] = [];
  readonly idx: number[] = [];
  get count(): number {
    return this.pos.length / 3;
  }

  /** Appends `g` (a Solid's slot, in the world), with this texture share and glow for every vertex (or each its own), each one's pull, and its life slot. */
  absorb(g: THREE.BufferGeometry | null, tex: number, glow: number | ((y: number) => number), pull?: (at: THREE.Vector3, out: THREE.Vector3) => void, life = 0, kind?: FurnitureKind): void {
    if (!g) return;
    const base = this.count, p = g.getAttribute('position'), n = g.getAttribute('normal'), u = g.getAttribute('uv'), c = g.getAttribute('color'), h = g.getAttribute('aHouse');
    for (let i = 0; i < p.count; i++) {
      this.pos.push(p.getX(i), p.getY(i), p.getZ(i));
      this.nor.push(n.getX(i), n.getY(i), n.getZ(i));
      this.uv.push(u.getX(i), u.getY(i));
      this.col.push(c.getX(i), c.getY(i), c.getZ(i));
      this.house.push(h.getX(i));
      this.glow.push(typeof glow === 'number' ? glow : glow(p.getY(i)));
      this.tex.push(tex);
      if (pull) pull(_p.set(p.getX(i), p.getY(i), p.getZ(i)), _n);
      else _n.set(0, 0, 0);
      this.pull.push(_n.x, _n.y, _n.z);
      this.life.push(life);
      if (kind) this.kinds[base + i] = kind;
    }
    const ix = g.getIndex()!;
    for (let i = 0; i < ix.count; i++) this.idx.push(base + ix.getX(i));
    g.dispose();
  }

  geometry(shell = false): THREE.BufferGeometry | null {
    if (this.idx.length === 0) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    // Recover 15 bytes per vertex from the five former float flags for the RGB
    // coefficients, finish, fire visibility and contact UVs.
    g.setAttribute('aHouse', new THREE.BufferAttribute(new Uint8Array(this.house), 1));
    g.setAttribute('aDay', new THREE.BufferAttribute(new Uint8Array(this.count), 1, true));
    // A signed byte is sufficient for ember and lamp intensity. Its other byte now holds fire visibility.
    g.setAttribute('aGlow', new THREE.BufferAttribute(Int8Array.from(this.glow, v => Math.round(v * 127)), 1, true));
    g.setAttribute('aTex', new THREE.BufferAttribute(new Uint8Array(this.tex), 1));
    // Only furniture can move. Static shell meshes reuse this shader input for
    // a signed daylight vector, saving nine bytes per vertex over the offset.
    g.setAttribute('aPull', shell ? new THREE.BufferAttribute(new Int8Array(this.pull.length), 3, true)
      : new THREE.Float32BufferAttribute(this.pull, 3));
    // Every vertex writer pushes one of each: a short attribute would be read past its end on the GPU (6b's shells went missing so).
    for (const [name, arr, size] of [['nor', this.nor, 3], ['uv', this.uv, 2], ['col', this.col, 3], ['house', this.house, 1], ['glow', this.glow, 1], ['tex', this.tex, 1], ['pull', this.pull, 3], ['life', this.life, 1]] as const) {
      if (arr.length !== this.count * size) throw new Error(`rooms: ${name} has ${arr.length / size} of ${this.count} vertices`);
    }
    g.setAttribute('aLife', new THREE.BufferAttribute(new Uint8Array(this.life), 1));
    g.setIndex(new THREE.BufferAttribute(this.count > 65535 ? new Uint32Array(this.idx) : new Uint16Array(this.idx), 1));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

const _p = new THREE.Vector3();
const _n = new THREE.Vector3();

/** A writer of cut-up planes into a Build, in one house's frame. */
class Planes {
  private readonly rot = new THREE.Matrix3();
  constructor(private readonly b: Build, private readonly F: THREE.Matrix4, private readonly house: number) {
    this.rot.setFromMatrix4(F);
  }

  private vert(x: number, y: number, z: number, n: THREE.Vector3, u: number, v: number, c: THREE.Color, glow: number): void {
    _p.set(x, y, z).applyMatrix4(this.F);
    _n.copy(n).applyMatrix3(this.rot).normalize();
    const b = this.b;
    b.pos.push(_p.x, _p.y, _p.z); b.nor.push(_n.x, _n.y, _n.z); b.uv.push(u, v); b.col.push(c.r, c.g, c.b);
    b.house.push(this.house); b.glow.push(glow); b.tex.push(glow > 0 ? 0 : 1); b.pull.push(0, 0, 0); b.life.push(0);
  }

  /**
   * The plane o + a·A + b·B over the cells between `as` and `bs` (sorted breaks), less those `skip` says, facing A × B;
   * its uvs (a, b) in metres.
   */
  grid(o: THREE.Vector3, A: THREE.Vector3, B: THREE.Vector3, as: readonly number[], bs: readonly number[], color: number, skip?: (a: number, b: number) => boolean): void {
    const c = new THREE.Color(color), n = new THREE.Vector3().crossVectors(A, B).normalize();
    for (let i = 0; i + 1 < as.length; i++) for (let j = 0; j + 1 < bs.length; j++) {
      const a0 = as[i], a1 = as[i + 1], b0 = bs[j], b1 = bs[j + 1];
      if (skip?.((a0 + a1) / 2, (b0 + b1) / 2)) continue;
      const base = this.b.count;
      for (const [a, b] of [[a0, b0], [a1, b0], [a1, b1], [a0, b1]] as const) {
        this.vert(o.x + a * A.x + b * B.x, o.y + a * A.y + b * B.y, o.z + a * A.z + b * B.z, n, a, b, c, 0);
      }
      this.b.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }

  /** A hot core, banked out into broken pockets of embers and a cool ash rim. */
  embers(x: number, y: number, half: number): void {
    const up = new THREE.Vector3(0, 1, 0), hot = new THREE.Color(0xdf5717), ash = new THREE.Color(0x322626);
    const start = this.b.count, steps = 9;
    this.vert(x, y + .04, 0, up, 0, 0, hot, .47);
    for (let i = 0; i < steps; i++) {
      const angle = 2 * Math.PI * i / steps, dx = .31 * Math.cos(angle), z = -half * Math.sin(angle);
      const r = .6 + .15 * Math.cos(i * 4);
      this.vert(x + dx * r, y + .02, z * r, up, 0, 0, hot, .19 + .14 * Math.sin(i * 2));
      this.vert(x + dx, y + .006, z, up, 0, 0, ash, .006);
      const a = start + 1 + i * 2, b = start + 1 + ((i + 1) % steps) * 2;
      this.b.idx.push(start, a, b, a, a + 1, b, b, a + 1, b + 1);
    }
  }

  /** A four-cornered face (counter-clockwise from the side it faces), its uvs given. */
  quad(pts: readonly (readonly [number, number, number])[], uvs: readonly (readonly [number, number])[], color: number): void {
    const c = new THREE.Color(color), [p0, p1, , p3] = pts;
    const n = new THREE.Vector3(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]).cross(new THREE.Vector3(p3[0] - p0[0], p3[1] - p0[1], p3[2] - p0[2])).normalize();
    const base = this.b.count;
    pts.forEach((q, k) => this.vert(q[0], q[1], q[2], n, uvs[k][0], uvs[k][1], c, 0));
    this.b.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}

/** a0..a1 cut at every one of `cuts` inside it and then into steps no longer than CELL. */
export function breaks(a0: number, a1: number, cuts: readonly number[] = []): number[] {
  const fixed = [...new Set([a0, a1, ...cuts.filter((c) => c > a0 + 1e-4 && c < a1 - 1e-4)])].sort((x, y) => x - y), out: number[] = [];
  for (let i = 0; i + 1 < fixed.length; i++) {
    const n = Math.max(1, Math.ceil((fixed[i + 1] - fixed[i]) / CELL - 1e-6));
    for (let k = 0; k < n; k++) out.push(fixed[i] + ((fixed[i + 1] - fixed[i]) * k) / n);
  }
  out.push(a1);
  return out;
}

/** The walls' inside: plaster from the floor to the top, cut round the openings, with its timber (posts, plates, sills). */
function walls(r: RoomForm, plaster: Planes, s: Solid): void {
  const k = r.prop.kind;
  for (const side of SIDES) {
    // The wall's inner face in the house frame: its u along it, and its normal into the room.
    const ends = side === 'left' || side === 'right', half = ends ? r.iz : r.ix, inset = (ends ? r.ix : r.iz) - SKIN;
    const sf = sideFrame(side, 1, 1), ux = sf.ux, uz = sf.uz, nx = -sf.nx, nz = -sf.nz;
    const o = new THREE.Vector3(-nx * inset, 0, -nz * inset); // the face's middle at the floor's level
    const { holes, beams } = insideWall(k, side, half, r.top);
    // Seen from inside, the face's a runs against u (so A × up faces into the room).
    const A = new THREE.Vector3(-ux, 0, -uz), B = new THREE.Vector3(0, 1, 0);
    const as = breaks(-half, half, holes.flatMap((h) => [-h.u1, -h.u0]));
    const bs = breaks(FLOOR_Y, r.top, holes.flatMap((h) => [h.y0, h.y1]));
    plaster.grid(o, A, B, as, bs, PLASTER, (a, b) => holes.some((h) => -a > h.u0 && -a < h.u1 && b > h.y0 && b < h.y1));
    // Its timber, in the wall's frame (u along it, w out from its face into the room).
    const at = (u: number, w: number): [number, number] => [-nx * inset + ux * u + nx * w, -nz * inset + uz * u + nz * w];
    for (const { u0, u1, y0, y1, depth } of beams) {
      const [x0, z0] = at(u0, 0), [x1, z1] = at(u1, depth);
      s.box('wood', (x0 + x1) / 2, y0, (z0 + z1) / 2, Math.abs(x1 - x0) || depth, y1 - y0, Math.abs(z1 - z0) || depth, oak(x0, y0, z0, BEAM));
    }
  }
  // The corner posts.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) s.box('wood', sx * (r.ix - SKIN - POST / 2), FLOOR_Y, sz * (r.iz - SKIN - POST / 2), POST, r.top - FLOOR_Y, POST, oak(sx * r.ix, FLOOR_Y, sz * r.iz, BEAM));
}

/** The floor: planks or flags over the whole room, at FLOOR_Y. */
function floor(r: RoomForm, planks: Planes, flags: Planes): void {
  const on = HOUSE_FORMS[r.prop.kind].floor === 'planks' ? planks : flags;
  on.grid(new THREE.Vector3(0, FLOOR_Y, 0), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, -1), breaks(-r.ix, r.ix), breaks(-r.iz, r.iz), on === planks ? FLOOR_PLANKS : FLOOR_FLAGS);
}

/**
 * A cottage's ceiling: the roof's underside boards from the wall plates up to the ridge, a plaster gable at each end,
 * the rafters under the boards, the ridge beam and tie beams across at the eaves.
 */
function pitched(r: RoomForm, plaster: Planes, boards: Planes, s: Solid): void {
  const { ix, iz, top, slope } = r, apex = ceilingAt(r, 0), len = Math.hypot(iz, apex - top), th = Math.atan(slope);
  const up = Math.sin(th), back = Math.cos(th), as = breaks(-ix, ix);
  // The front slope: from the front wall's top (z = iz) up and back to the ridge; the back one mirrored.
  boards.grid(new THREE.Vector3(0, top, iz), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, up, -back), as.map((a) => -a).reverse(), breaks(0, len), BOARDS);
  boards.grid(new THREE.Vector3(0, top, -iz), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, up, back), as, breaks(0, len), BOARDS);
  // The gables: strips from the eaves to the ridge, narrowing.
  const strips = Math.max(2, Math.ceil((apex - top) / CELL));
  for (const sx of [-1, 1]) {
    const x = sx * (ix - SKIN);
    for (let i = 0; i < strips; i++) {
      const y0 = top + ((apex - top) * i) / strips, y1 = top + ((apex - top) * (i + 1)) / strips;
      const h0 = slope > 0 ? iz - (y0 - top) / slope : iz, h1 = slope > 0 ? Math.max(0.001, iz - (y1 - top) / slope) : iz;
      // Facing into the room (−sx): counter-clockwise seen from there.
      const pts: [number, number, number][] = sx > 0 ? [[x, y0, -h0], [x, y0, h0], [x, y1, h1], [x, y1, -h1]] : [[x, y0, h0], [x, y0, -h0], [x, y1, -h1], [x, y1, h1]];
      plaster.quad(pts, pts.map((q) => [q[2] * -sx, q[1]] as const), PLASTER);
    }
  }
  // Rafters under the boards, about every 0.9 m; the ridge beam; tie beams across at the eaves.
  const n = Math.max(2, Math.round((2 * ix) / 0.9));
  for (let i = 0; i <= n; i++) {
    const x = Math.max(-ix + 0.06, Math.min(ix - 0.06, -ix + (i * 2 * ix) / n));
    for (const sz of [-1, 1]) {
      const cy = (top + apex) / 2 - 0.07 * back, cz = sz * (iz / 2 - 0.07 * up);
      s.box('wood', x, cy - 0.07, cz, 0.09, 0.14, len, { ...oak(x, cy, cz, BEAM), rot: [sz * th, 0, 0] });
    }
  }
  s.box('wood', 0, apex - 0.24, 0, 2 * ix, 0.22, 0.18, oak(0, apex, 0, BEAM));
  const ties = Math.max(1, Math.round((2 * ix) / 2.6));
  for (let i = 0; i < ties; i++) {
    const x = -ix + ((i + 0.5) * 2 * ix) / ties;
    if (r.prop.kind === 'cookhouse' && x > HEARTHS.cookhouse.slab - 0.3) continue;
    s.box('wood', x, top - 0.2, 0, 0.16, 0.2, 2 * iz, oak(x, top, 0, BEAM));
  }
}

/** The bell tower's ground room's ceiling: boards on two beams, the hatch the ladder leads to, the rope's hole. */
function towerCeiling(r: RoomForm, boards: Planes, s: Solid): void {
  const { ix, iz, top } = r;
  boards.grid(new THREE.Vector3(0, top, 0), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1), breaks(-ix, ix), breaks(-iz, iz), BOARDS);
  for (const x of [-0.9, 0.3]) s.box('wood', x, top - 0.22, 0, 0.2, 0.22, 2 * iz, oak(x, top, 0, BEAM));
  // The hatch over the ladder (core/houseRooms bellTower: the ladder at x 0.85, z −1.55): a frame and its shut boards.
  const hx = 0.85, hz = -1.15, hw = 0.8;
  s.box('wood', hx, top - 0.03, hz, hw, 0.03, hw, { color: 0x8a7460 });
  for (const sz of [-1, 1]) s.box('wood', hx, top - 0.08, hz + sz * (hw / 2 + 0.04), hw + 0.16, 0.08, 0.08, oak(hx, top, hz + sz, BEAM));
  for (const sx of [-1, 1]) s.box('wood', hx + sx * (hw / 2 + 0.04), top - 0.08, hz, 0.08, 0.08, hw, oak(hx + sx, top, hz, BEAM));
  s.cyl('stone', hx - 0.2, top - 0.07, hz, 0.06, 0.02, 8, { color: 0x3a3c3e });
  // The rope's hole: a dark ring where it goes up.
  s.cyl('stone', -0.2, top - 0.01, -0.35, 0.07, 0.01, 8, { color: 0x201c18 });
}

/** The cookhouse's hearth (core/houseRooms HEARTHS): a raised slab, a firebox open to the room, its breast up to the ridge; embers glowing. */
function hearth(r: RoomForm, stone: Planes, s: Solid): void {
  const kind = r.prop.kind;
  if (kind !== 'cookhouse' && kind !== 'chartHouse') return;
  const h = HEARTHS[kind], dir = h.open, wall = dir < 0 ? r.ix - SKIN : -(r.ix - SKIN), mouth = dir < 0 ? h.x0 : h.x1;
  const lo = Math.min(wall, mouth), hi = Math.max(wall, mouth), slab0 = Math.min(h.slab, wall), slab1 = Math.max(h.slab, wall);
  const top = kind === 'cookhouse' ? HEARTH_TOP : 0.12, cheek = CHEEK[kind], apex = ceilingAt(r, 0), backT = 0.22;
  const grey = { color: HEARTH_STONE }, dark = { color: SOOT };
  s.box('stone', (slab0 + slab1) / 2, FLOOR_Y, 0, slab1 - slab0, top - FLOOR_Y, h.z1 - h.z0 + 0.4, grey);
  // The firebox's back, sooted, and its cheeks.
  // Keep the rear vertices between the cheeks so the base catches the fire's direct light.
  const back = wall + dir * backT / 2;
  s.box('stone', back, top, 0, backT, h.h - top, h.z1 - h.z0 - 2 * cheek, dark);
  for (const sz of [-1, 1]) {
    s.box('stone', (lo + hi) / 2, top, sz * ((h.z1 - h.z0) / 2 - cheek / 2), hi - lo, h.h - top, cheek, grey);
    s.box('stone', (lo + hi) / 2 - dir * 0.01, top, sz * ((h.z1 - h.z0) / 2 - cheek - 0.005), hi - lo - 0.02, h.h - top - 0.05, 0.01, dark);
  }
  // The oak lintel over the mouth, and the breast above it to the ridge.
  s.box('wood', mouth + dir * 0.06, h.h - 0.24, 0, 0.18, 0.26, h.z1 - h.z0 + 0.2, oak(mouth, h.h, 0, 0xe3c4a2));
  s.box('stone', (lo + hi) / 2, h.h, 0, hi - lo, apex - h.h, h.z1 - h.z0, grey);
  s.box('stone', (lo + hi) / 2, h.h - 0.05, 0, hi - lo - 0.1, 0.05, h.z1 - h.z0 - 2 * cheek, dark);
  const fx = mouth - dir * (kind === 'cookhouse' ? .74 : .52), fw = (h.z1 - h.z0) / 2 - cheek - .08;
  // Solid rotates round the cylinder's centre. Rest both charred logs on the slab.
  const half = fw * .81;
  for (const sign of [-1, 1]) s.cyl('wood', fx + sign * .14, top + .061 - half, 0, .06, half * 2, 6,
    { color: 0x643620, rot: [Math.PI / 2, 0, .17 * sign] });
  stone.embers(fx, top, fw);
}

/** The room's shells, by slot: plaster, timber and stone, each one geometry for every house. */
export interface Shells {
  readonly plaster: THREE.BufferGeometry;
  readonly wood: THREE.BufferGeometry;
  readonly stone: THREE.BufferGeometry;
}

/** Every walk-in house's shell, merged by slot, its light and shade baked. */
export function buildShells(): Shells {
  const plaster = new Build(), wood = new Build(), stone = new Build();
  for (const r of ROOM_FORMS) {
    const s = new Solid();
    s.at(r.frame);
    s.tag = r.index;
    const pl = new Planes(plaster, r.frame, r.index), wd = new Planes(wood, r.frame, r.index), st = new Planes(stone, r.frame, r.index);
    floor(r, wd, st);
    walls(r, pl, s);
    if (r.prop.kind === 'bellTower') towerCeiling(r, wd, s);
    else pitched(r, pl, wd, s);
    hearth(r, st, s);
    plaster.absorb(s.geometry('plaster'), 1, 0);
    wood.absorb(s.geometry('wood'), 1, 0);
    stone.absorb(s.geometry('stone'), 1, 0);
  }
  const out = { plaster: plaster.geometry(true)!, wood: wood.geometry(true)!, stone: stone.geometry(true)! };
  for (const slot of SHELL_SLOTS) bake(out[slot], false, [], slot);
  return out;
}

/** An item's frame in the world: its house's, then its place and turn. */
export function itemFrame(r: RoomForm, i: RoomItem): THREE.Matrix4 {
  return r.frame.clone().multiply(new THREE.Matrix4().makeTranslation(i.x, i.y, i.z)).multiply(new THREE.Matrix4().makeRotationY(i.rot));
}

/**
 * A curtain's pull by day: each of its points drawn in along its rail to a quarter of the way from its outer edge
 * (`edge`, along its own x), as the world's offset from where it hangs drawn.
 */
function gather(F: THREE.Matrix4, edge: number): (at: THREE.Vector3, out: THREE.Vector3) => void {
  const inv = F.clone().invert(), rot = new THREE.Matrix3().setFromMatrix4(F), q = new THREE.Vector3();
  return (at, out) => {
    q.copy(at).applyMatrix4(inv);
    out.set((edge + (q.x - edge) * 0.25) - q.x, 0, 0).applyMatrix3(rot);
  };
}

/**
 * How each kind's model fills its item's box (render/propsFit): the tables, the desk, the workbench, the benches, the
 * chests and the sawhorse to the box with their working surface at its height (what the layout sets on them stands
 * there); a bed and the small pan and board to the footprint; the things against a wall by its width and height; the
 * herbs hung from their beam. Every other kind is one scale inside its box.
 */
export const MODEL_FIT: Partial<Readonly<Record<FurnitureKind, FitMode>>> = {
  tableLong: 'surface', tableSmall: 'surface', writingDesk: 'surface', workbench: 'surface', bench: 'surface', chest: 'surface', sawhorse: 'surface',
  bed: 'footprint', pan: 'footprint', choppingBoard: 'footprint',
  shelfJars: 'wall', scrollRack: 'wall', toolWall: 'wall', pegsClothes: 'wall',
  hangingHerbs: 'hang',
};

/** A model's geometry fitted into item `i`'s box (MODEL_FIT), placed in the world. */
function fitted(model: THREE.BufferGeometry, r: RoomForm, i: RoomItem): THREE.BufferGeometry {
  return fitModel(model, i.size, MODEL_FIT[i.kind]).applyMatrix4(itemFrame(r, i));
}

/** Share of a lantern model's height, from its foot, that is its glass (lit as the placeholder's glass is: aGlow −1). */
export const LANTERN_GLASS: readonly [number, number] = [0.18, 0.78];

/** A modelled lantern's glow by height (world y, the model `g` stood upright): its glass band glows as a lit lamp, the rest not. */
function lanternGlass(g: THREE.BufferGeometry): (y: number) => number {
  g.computeBoundingBox();
  const lo = g.boundingBox!.min.y, h = Math.max(g.boundingBox!.max.y - lo, 1e-3);
  return (y) => {
    const t = (y - lo) / h;
    return t >= LANTERN_GLASS[0] && t <= LANTERN_GLASS[1] ? -1 : 0;
  };
}

/** A hung lantern's chain, from its top up to the ceiling, in its item's frame. */
function chain(s: Solid, r: RoomForm, i: RoomItem): void {
  s.cyl('stone', 0, i.size[2], 0, 0.008, ceilingAt(r, i.z) - i.y - i.size[2], 4, { color: 0x3a3c3e });
}

/** The furniture: the code-built placeholders' geometry and the props file's models' (null when none is in yet). */
export interface Furniture {
  readonly placeholders: THREE.BufferGeometry | null;
  readonly models: THREE.BufferGeometry | null;
  /** How many items each holds. */
  readonly counts: { readonly placeholders: number; readonly models: number };
  /**
   * Each house's run of each one's index (ROOM_FORMS order: [start, count]), so a house is drawn alone (its drawRange):
   * the rooms not shown cost nothing, not even their vertices.
   */
  readonly spans: { readonly placeholders: readonly (readonly [number, number])[]; readonly models: readonly (readonly [number, number])[] };
}

/**
 * Every room's things: each drawn as the props file's model when `models` holds the one its kind is drawn as
 * (core/houseRooms FURNITURE_MODEL), else as its code-built placeholder; light and shade baked.
 */
export function buildFurniture(models: ReadonlyMap<string, THREE.BufferGeometry> | null): Furniture {
  const ph = new Build(), md = new Build(), counts = { placeholders: 0, models: 0 };
  const spans = { placeholders: [] as [number, number][], models: [] as [number, number][] };
  for (const r of ROOM_FORMS) {
    const at = [ph.idx.length, md.idx.length];
    const items = roomItems(r.prop.id, r.prop.kind);
    for (const i of items) {
      // The bell rope hangs with the rooms' life (render/base/life): hidden while someone pulls it.
      if (i.kind === 'bellRope') continue;
      const id = FURNITURE_MODEL[i.kind], model = id ? models?.get(id) : undefined;
      if (model) {
        const g = fitted(model, r, i), n = g.getAttribute('position').count;
        // The props file's models carry position, normal and uv: white, of house r.
        g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(n * 3).fill(1), 3));
        g.setAttribute('aHouse', new THREE.Float32BufferAttribute(new Float32Array(n).fill(r.index), 1));
        if (!g.getIndex()) g.setIndex(Array.from({ length: n }, (_, k) => k));
        md.absorb(g, 1, i.kind === 'lantern' ? lanternGlass(g) : 0, undefined, 0, i.kind);
        counts.models++;
        // A hung lantern's chain is code-built, whatever draws the lantern.
        if (i.kind === 'lantern' && i.y > 1) {
          const s = new Solid();
          s.at(itemFrame(r, i));
          s.tag = r.index;
          chain(s, r, i);
          ph.absorb(s.geometry('stone'), 0, 0);
        }
        continue;
      }
      const s = new Solid();
      s.at(itemFrame(r, i));
      s.tag = r.index;
      buildItem(s, i);
      // A lantern hangs on a chain from the ceiling; a curtain is gathered to its side by day.
      if (i.kind === 'lantern' && i.y > 1) chain(s, r, i);
      const pull = i.kind === 'curtain' ? gather(itemFrame(r, i), (i.variant ?? 1) * (i.size[0] / 2)) : undefined;
      ph.absorb(s.geometry('wood'), 1, 0, pull, 0, i.kind);
      ph.absorb(s.geometry('plaster'), 0, 0, pull, 0, i.kind);
      ph.absorb(s.geometry('stone'), 0, 0, pull, 0, i.kind);
      ph.absorb(s.geometry('glass'), 0, -1, pull, 0, i.kind);
      counts.placeholders++;
    }
    const details = new Solid().at(r.frame);
    details.tag = r.index;
    dressRoom(details, r, items, itemFrame);
    ph.absorb(details.geometry('wood'), 1, 0);
    ph.absorb(details.geometry('plaster'), 0, 0);
    // The kitchen's clinkers glow through the cracks, with a cooler crust on top.
    ph.absorb(details.geometry('glass'), 0, y => Math.max(.008, .21 - 2.3 * (y - HEARTH_TOP)));
    spans.placeholders.push([at[0], ph.idx.length - at[0]]);
    spans.models.push([at[1], md.idx.length - at[1]]);
  }
  const out = { placeholders: ph.geometry(), models: md.geometry(), counts, spans };
  if (out.placeholders) bake(out.placeholders, true, ph.kinds);
  if (out.models) bake(out.models, true, md.kinds);
  return out;
}

const INV = ROOM_FORMS.map(r => r.frame.clone().invert());
const FINISH: Partial<Record<FurnitureKind, number>> = {
  cookPot: .34, pan: .29, knife: .24, hammer: .4, lantern: .3, ladle: .38, potChain: .36,
  bowl: .38, mug: .39, waterJug: .42, mortar: .63, basinStand: .58,
  tableLong: .62, tableSmall: .65, writingDesk: .56, workbench: .69, chest: .71, bench: .71,
  chart: .96, rug: .98, bed: .94, bedBare: .94, curtain: .97,
};

/** Attach the three offline irradiance fields as normalized bytes. The shader only scales
 * these by the current source colours. The fourth daylight byte holds the material finish,
 * and the fourth hearth byte is the visibility of direct firelight through the opening. */
export function bake(g: THREE.BufferGeometry, things: boolean, kinds: readonly FurnitureKind[] = [], shell?: keyof Shells): void {
  const pos = g.getAttribute('position'), nor = g.getAttribute('normal'), col = g.getAttribute('color'), house = g.getAttribute('aHouse'), day = g.getAttribute('aDay');
  const p = new THREE.Vector3(), n = new THREE.Vector3(), rot = new THREE.Matrix3(), rgb = new Float32Array(CHANNELS);
  const indirect = new Uint8Array(4 * pos.count), fire = new Uint8Array(4 * pos.count), lamp = new Uint8Array(3 * pos.count);
  const contact = new Uint16Array(2 * pos.count), uv = g.getAttribute('uv');
  const direction = shell ? new THREE.Vector3() : undefined, sky = g.getAttribute('aPull');
  for (let i = 0; i < pos.count; i++) {
    const h = Math.round(house.getX(i)), r = ROOM_FORMS[h], kind = kinds[i];
    p.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(INV[h]);
    n.set(nor.getX(i), nor.getY(i), nor.getZ(i)).applyMatrix3(rot.setFromMatrix4(INV[h])).normalize();
    day.setX(i, skyShare(h, p, n, direction));
    if (direction) {
      direction.applyMatrix3(rot.transpose());
      sky.setXYZ(i, direction.x, direction.y, direction.z);
    }
    readBounce(h, p.x, p.y, p.z, rgb);
    for (let k = 0; k < 3; k++) {
      indirect[i * 4 + k] = Math.round(rgb[k] * 255);
      fire[i * 4 + k] = Math.round(rgb[k + 3] * 255);
      lamp[i * 3 + k] = Math.round(rgb[k + 6] * 255);
    }
    indirect[i * 4 + 3] = Math.round((FINISH[kind] ?? 0) * 255);
    fire[i * 4 + 3] = Math.round(fireShare(h, p) * 255);
    if (shell === 'wood' && p.y <= FLOOR_Y + .001 && n.y > .9) {
      // Quarter-metre floorboards. Keep the lengths and knots in real metres.
      uv.setY(i, uv.getY(i) * PLANK_PITCH / .25);
    }
    if (shell === 'stone' && (r.prop.kind === 'cookhouse' || r.prop.kind === 'chartHouse')) {
      // Unfold one continuous course across the firebox and round both corners.
      // A box's original vertical v measures from its foot, so both vertices
      // of the deeper plinth use its own front edge. Leave floor flags alone.
      const hearth = HEARTHS[r.prop.kind], dir = hearth.open;
      const front = dir < 0 ? hearth.x0 : hearth.x1;
      const top = r.prop.kind === 'cookhouse' ? HEARTH_TOP : .12;
      const u = -dir * p.z;
      if (Math.abs(n.y) < .01) {
        const edge = p.y - uv.getY(i) < top - .001 ? hearth.slab : front;
        uv.setXY(i, u + n.z * (p.x - edge), p.y - top);
      } else if (n.y > .99 && Math.abs(p.y - top) < .001) {
        uv.setXY(i, u, -dir * (p.x - hearth.slab));
      }
    }
    // UVs cover whole triangles even on the curved atlas models. Orientation is masked per pixel.
    if (shell === 'plaster') wallUV(h, p, n, contact, i);
    else if ((!things && p.y <= FLOOR_Y + .001 && n.y > .9) || kind === 'rug') contactUV(h, p.x, p.z, false, contact, i);
    if (TOPS.has(kind) || (!things && Math.abs(p.y - HEARTH_TOP) < .001 && n.y > .9))
      contactUV(h, p.x, p.z, true, contact, i);
    // The shade: near the floor and each wall, a vertex not on it.
    let ao = 1;
    const near = (dist: number): void => {
      if (dist > 0.025) ao *= 1 - 0.47 * Math.exp(-dist / 0.35);
    };
    if (p.y - FLOOR_Y > 0.025) ao *= 1 - 0.22 * Math.exp(-(p.y - FLOOR_Y) / 0.3);
    near(r.ix - p.x); near(p.x + r.ix); near(r.iz - p.z); near(p.z + r.iz);
    if (things) ao *= 0.67 + 0.33 * Math.min(1, Math.max(0, (p.y - FLOOR_Y) / 0.5));
    if (r.prop.kind === 'cookhouse' && p.x > HEARTHS.cookhouse.x0 - .18 && p.y > HEARTHS.cookhouse.h - .26) {
      const up = Math.max(0, p.y - HEARTHS.cookhouse.h);
      ao *= 1 - .77 * Math.exp(-up * .8 - p.z * p.z / (.77 + up));
    }
    col.setXYZ(i, col.getX(i) * ao, col.getY(i) * ao, col.getZ(i) * ao);
  }
  g.setAttribute('aIndirect', new THREE.BufferAttribute(indirect, 4, true));
  g.setAttribute('aFire', new THREE.BufferAttribute(fire, 4, true));
  g.setAttribute('aLamp', new THREE.BufferAttribute(lamp, 3, true));
  g.setAttribute('aContact', new THREE.BufferAttribute(contact, 2, true));
  day.needsUpdate = col.needsUpdate = true;
}

/** Each house's warm lights in the world (slot 0 its fire or none, slot 1 its lamp), from core/houseRooms roomLights. */
export function lightsOf(r: RoomForm): { fire: THREE.Vector3 | null; lamp: THREE.Vector3 | null } {
  const ls = roomLights(r.prop.id, r.prop.kind), at = (l: { x: number; y: number; z: number }): THREE.Vector3 => new THREE.Vector3(l.x, l.y, l.z).applyMatrix4(r.frame);
  const fire = ls.find((l) => l.fire), lamp = ls.find((l) => !l.fire);
  return { fire: fire ? at(fire) : null, lamp: lamp ? at(lamp) : null };
}

/** The slots a shell is drawn in, in order. */
export const SHELL_SLOTS: readonly Extract<Slot, 'plaster' | 'wood' | 'stone'>[] = ['plaster', 'wood', 'stone'];

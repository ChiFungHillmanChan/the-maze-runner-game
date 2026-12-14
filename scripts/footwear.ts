import { BufferAttribute, Color, MathUtils, Quaternion, Vector3, type AnimationClip } from 'three';
import type { BodyTemplate, Motion } from '../src/render/characters';
import { FOOT_DOWN } from '../src/render/footfall';

// The left boot, in thousandths of a bind unit from the ankle (+z toe, +x outside).
// Keep the roll envelope used by rollFeet and the bed blend. Reflect x for the right boot.
const N = 12; // open edge of the shin

function bootShape() {
  const points: [number, number, number, number][] = [], faces: number[] = [];
  const add = (x: number, y: number, z: number, rgb: number) => N + points.push([x, y, z, rgb]) - 1;

  // Walk two contours together. They can meet at either end or share a corner on a bend.
  function join(a: number[], b: number[]) {
    if (a.length !== b.length) throw new Error('Boot contours do not match');
    for (let i = 1; i < a.length; i++) {
      const l = a[i - 1], r = b[i - 1], u = a[i], v = b[i];
      if (l !== r && l !== u) faces.push(l, r, u);
      if (r !== v && u !== v) faces.push(u, r, v);
    }
  }
  const closed = (row: number[]) => [...row, row[0]];
  const both = (half: number[][]) => [...half, ...half.slice(1, -1).reverse().map(([x, ...rest]) => [-x, ...rest])];
  let edge = Array.from({ length: N }, (_, i) => i);
  function cuff(half: number[][]) {
    const row = both(half).map(([x, y, z, rgb]) => add(x, y, z, rgb));
    join(closed(edge), closed(row));
    edge = row;
  }
  // A rolled, padded edge around the recessed opening. Dip it below the ankle on both sides.
  cuff([
    [0, 157, 105, 0x79533d], [63, 158, 93, 0x835739], [92, 161, 51, 0x966849],
    [97, 153, 0, 0x885c43], [86, 159, -47, 0x886047], [57, 166, -85, 0x916747], [0, 168, -98, 0x80543a],
  ]);
  cuff([
    [0, 143, 110, 0x442e26], [59, 135, 97, 0x5a3929], [87, 127, 54, 0x3f2a20],
    [93, 120, 0, 0x37231e], [83, 129, -47, 0x42291f], [54, 134, -85, 0x533426], [0, 136, -98, 0x40261e],
  ]);

  // Crease at the instep, then a sloping tongue and rounded toe cap.
  const tongue = [[130, 123], [98, 162], [77, 201], [66, 245]];
  cuff([
    [0, 130, 123, 0x36221a], [52, 120, 123, 0x835537], [82, 99, 68, 0x67432f],
    [88, 104, 0, 0x765039], [79, 108, -45, 0x6f4b36], [53, 113, -83, 0x80553c], [0, 115, -97, 0x654131],
  ]);
  const rows = [[edge[N - 1], edge[0], edge[1]]];
  for (const [y, z] of tongue.slice(1)) {
    const toe = z > 220;
    const row = [-1, 0, 1].map(s => add(52 * s, y - 10 * Math.abs(s), z,
      toe ? 0x885b41 : s ? 0x76503b : 0x493020));
    join(rows[rows.length - 1], row);
    rows.push(row);
  }

  // From toe to heel: outer width, length, inner width, lift under the tread, height of
  // the shoulder. Widen at the ball. Scoop out the arch above a distinct heel block.
  const last = both([
    [0, 300, 0, 16, 39], [54, 285, 61, 11, 40], [88, 248, 92, 3, 43], [100, 191, 98, 0, 46],
    [96, 149, 88, 0, 50], [89, 113, 77, 0, 55], [82, 57, 71, 15, 60], [83, 39, 75, 0, 62],
    [86, -42, 80, 0, 66], [61, -85, 56, 0, 65], [0, -104, 0, 0, 64],
  ]);
  // Each corner of the toe cap fans out to two points on the curved shoulder.
  const side = (c: number) => [rows[3][c], rows[3][c], rows[2][c], rows[1][c], rows[0][c]];
  edge = [rows[3][1], ...side(2), ...edge.slice(2, N - 1), ...side(0).reverse()];
  function layer(width: number, length: number, height: (y: number, lift: number, z: number) => number, rgb: number) {
    const row = last.map(([x, z, inner, rise, y]) =>
      add((x < 0 ? -inner : x) * width, height(y, rise, z), (z - 100) * length + 100, rgb));
    join(closed(edge), closed(row));
    edge = row;
    return row;
  }
  // The welt curves with the lifted toe but bridges the arch.
  const welt = (base: number) => (_: number, rise: number, z: number) => base + rise * (z > 100 ? .7 : .175);
  const shoulder = layer(.90, .92, y => y, 0x73472e);
  const lower = layer(.96, .958, welt(1), 0x362219);
  layer(1, 1, welt(-5), 0x9b704b); // exposed edge of the welt
  layer(.997, 1, welt(-16), 0x392921);
  layer(.965, .98, (_, rise) => -41 + rise, 0x211d1b);
  const heel = edge.length / 2;
  join(edge.slice(0, heel + 1), [edge[0], ...edge.slice(heel).reverse()]);

  // Fold the exposed leather over the toe. The piping follows the actual panel edges
  // around both flanks of the boot before disappearing under the welt.
  const inner = last.length - 3;
  const seam = [lower[3], shoulder[3], ...rows[2].slice().reverse(), shoulder[inner], lower[inner]];
  const trim = (dz: number, relief: number, color: number) => seam.map((v, i) => {
    const [x, y, z] = points[v - N];
    const side = Math.max(-1, Math.min(1, (3 - i) * .5));
    return add(x + side * relief, y + (1 - Math.abs(side)) * relief, z + dz, color);
  });
  const roll = trim(5, 3, 0x8a5b39);
  join(roll, trim(0, 2, 0x321d13));
  join(trim(9, -1, 0x633e28), roll);

  // Crimp the eyelets onto the same sloped tongue as the laces. The centre of each
  // crossing sits higher than its ends, alternating which strand passes over the other.
  const height = (x: number, z: number) => {
    const k = z <= tongue[1][1] ? 0 : 1;
    const [a, b] = tongue[k], [c, d] = tongue[k + 1];
    return a + (c - a) * (z - b) / (d - b) - 10 * Math.abs(x) / 52;
  };
  const eyelets = [130, 162, 194];
  for (const z of eyelets) for (const x of [-44, 44]) {
    const hole = add(x, height(x, z) + 1, z, 0x100e0b);
    const ring = Array.from({ length: 6 }, (_, i) => {
      const a = i * Math.PI / 3, u = x + 8 * Math.sin(a), v = z + 7 * Math.cos(a);
      return add(u, height(u, v) + 2, v, i < 3 ? 0xae8051 : 0x63472c);
    });
    ring.forEach((v, i) => faces.push(hole, v, ring[(i + 1) % ring.length]));
  }
  for (const pair of [0, 1]) for (const direction of [-1, 1]) {
    const lift = direction === 1 - 2 * pair ? 7 : 3;
    const start = eyelets[pair], end = eyelets[pair + 1];
    const cord = (dz: number, ridge: number, rgb: number) => [-1, 0, 1].map(s => {
      const x = s * 44, z = MathUtils.lerp(start, end, (1 + s * direction) / 2) + dz;
      return add(x, height(x, z) + (s ? 2 : lift) + ridge, z, rgb);
    });
    const crest = cord(0, 3, 0xb49066), back = cord(-4, 0, 0x704c31), front = cord(4, 0, 0x593d2b);
    join(back, crest);
    join(crest, front);
    join(front, back);
    faces.push(back[0], front[0], crest[0], back[2], crest[2], front[2]);
  }
  return { points, faces };
}

const shape = bootShape();

// Travel per full cycle in bind units. Includes the ankle roll through the planted part
// of the stride. The speed of the skinned soles is measured by the playerFigure tests.
const CYCLE = { walk: 2.128, crouchWalk: 2.108, jog: 3.627 };

/** Replace the short rounded feet below the last shin ring. Keep the body indexed, in one draw.
 * Duplicate only the rim at the join so a triangle never mixes leather and skin in the shader. */
export function fitBoots(body: BodyTemplate): void {
  const mesh = body.mesh, g = mesh.geometry, p = g.getAttribute('position');
  const skin = body.parts.indexOf('Skin'), part = g.getAttribute('part'), boot = body.parts.length;
  const oldJoints = g.getAttribute('skinIndex') as BufferAttribute, oldWeights = g.getAttribute('skinWeight') as BufferAttribute;
  const keep: number[] = [], remap = new Int32Array(p.count).fill(-1);
  const rims: number[][] = [[], []];
  const source = g.index!.array, index: number[] = [];
  const used = new Set<number>();
  const cut = (v: number) => part.getX(v) === skin && p.getY(v) < .14;
  for (let i = 0; i < source.length; i += 3) {
    const a = source[i], b = source[i + 1], c = source[i + 2];
    if (cut(a) || cut(b) || cut(c)) continue;
    index.push(a, b, c);
    used.add(a).add(b).add(c);
  }
  for (let i = 0; i < p.count; i++) {
    if (part.getX(i) === skin) {
      if (p.getY(i) < .14) continue;
      if (p.getY(i) < .22) rims[Number(p.getX(i) < 0)].push(i);
    }
    if (used.has(i)) {
      remap[i] = keep.length;
      keep.push(i);
    }
  }
  for (let i = 0; i < index.length; i++) index[i] = remap[index[i]];
  const count = keep.length + 2 * (N + shape.points.length);
  if (count >= 65535) throw new Error('Boots exceed the 16-bit body index budget');
  for (const [name, src] of Object.entries(g.attributes)) {
    if (!(src.array instanceof Uint8Array || src.array instanceof Float32Array)) throw new Error('Unexpected body attribute ' + name);
    const Type = src.array instanceof Uint8Array ? Uint8Array : Float32Array;
    const dst = new BufferAttribute(new Type(count * src.itemSize), src.itemSize);
    keep.forEach((i, j) => dst.copyAt(j, src as BufferAttribute, i));
    g.setAttribute(name, dst);
  }
  body.parts = [...body.parts, 'Leather'];
  const pos = g.getAttribute('position'), color = g.getAttribute('color'), label = g.getAttribute('part');
  const joints = g.getAttribute('skinIndex') as BufferAttribute, weights = g.getAttribute('skinWeight') as BufferAttribute;
  const tint = new Color();
  let cursor = keep.length;
  for (const [side, rim] of rims.entries()) {
    const foot = mesh.skeleton.bones.findIndex(b => b.name === (side ? 'FootR' : 'FootL'));
    if (rim.length !== N || foot < 0) throw new Error('Expected a foot below each 12-point ankle rim');
    const at = new Vector3().setFromMatrixPosition(mesh.skeleton.boneInverses[foot].clone().invert());
    const sign = side ? -1 : 1;
    const angle = (i: number) => (Math.atan2(sign * (p.getX(i) - at.x), p.getZ(i) - at.z) * N / (2 * Math.PI) + N + .5) % N;
    rim.sort((a, b) => angle(a) - angle(b));
    const add = (x: number, y: number, z: number, rgb: number) => {
      const i = cursor++;
      pos.setXYZ(i, x, y, z);
      label.setX(i, boot);
      tint.setHex(rgb);
      color.setXYZ(i, tint.r, tint.g, tint.b);
      joints.setX(i, foot);
      weights.setX(i, 1);
      return i;
    };
    const start = cursor;
    for (const v of rim) {
      const i = add(p.getX(v), p.getY(v), p.getZ(v), 0x241b18);
      // Let the cuff bend between the shin and the independent ankle. Match the
      // exposed skin edge exactly, including when the lower leg folds back.
      const shin = oldJoints.getX(v);
      if (oldWeights.getX(v) < .99) throw new Error('Expected a rigid shin rim');
      for (const edge of [i, remap[v]]) if (edge >= 0) {
        joints.setXYZW(edge, shin, foot, 0, 0);
        weights.setXYZW(edge, .06, .94, 0, 0);
      }
    }
    for (const [x, y, z, colour] of shape.points) add(at.x + sign * x / 1000, at.y + y / 1000, at.z + z / 1000, colour);
    for (let i = 0; i < shape.faces.length; i += 3) {
      const a = start + shape.faces[i], b = start + shape.faces[i + 1], c = start + shape.faces[i + 2];
      if (side) index.push(a, c, b);
      else index.push(a, b, c);
    }
  }
  g.setIndex(new BufferAttribute(Uint16Array.from(index), 1));
}

/** Foot targets are independent of the shin. Limit pitch to the room under the toe or heel
 * at each key, before sharing the clips. The prone sleeper rests on the uppers. */
export function rollFeet(clips: ReadonlyMap<Motion, AnimationClip>): void {
  const flat = new Quaternion(0, .703, .711, 0).normalize(), inverse = flat.clone().invert();
  const q = new Quaternion(), axis = new Vector3(1, 0, 0);
  for (const [name, clip] of clips) for (const bone of ['FootL', 'FootR']) {
    const rot = clip.tracks.find(t => t.name === bone + '.quaternion')!;
    const pos = clip.tracks.find(t => t.name === bone + '.position')!;
    if (pos.times.length !== rot.times.length || pos.times.some((v, i) => v !== rot.times[i])) throw new Error('Foot keys must align');
    for (let i = 0; i < pos.times.length; i++) {
      const j = 3 * i + 1;
      const sleep = name === 'lie' ? MathUtils.smoothstep(pos.times[i] / clip.duration, .45, .78) : 0;
      if (name === 'jog' || name === 'walk' || name === 'crouchWalk') {
        // Keep the original pace through contact. Each foot rolls off independently, then
        // blends back into its recorded swing. The right Run foot previously dipped below ground.
        const [left, right] = FOOT_DOWN[name], first = bone === 'FootL';
        const phase = pos.times[i] / clip.duration - (first ? left : right);
        const step = phase - Math.floor(phase + .2);
        // A walking step overlaps its partner briefly. Jogging has a flight phase.
        const end = name === 'jog' ? .19 : (first ? 1 + right - left : left - right) + .02;
        const out = Math.max(-step, step - end);
        const weight = MathUtils.smoothstep(out, .04, .16);
        pos.values[j + 1] = MathUtils.lerp((name === 'jog' ? .446 : .573) - CYCLE[name] * step, pos.values[j + 1], weight);
        const clearance = .044 + .16 * MathUtils.smoothstep(out, -.03, .08);
        pos.values[j] = MathUtils.lerp(clearance, Math.max(clearance, pos.values[j]), weight);
      }
      const height = Math.max(pos.values[j], .044);
      q.fromArray(rot.values, 4 * i).multiply(inverse);
      const pitch = 2 * Math.atan2(q.x, q.w);
      const room = (height - .044) * .55;
      const roll = MathUtils.clamp(Math.atan2(Math.sin(pitch), Math.cos(pitch)), -room / .105, room / .31);
      const turn = MathUtils.lerp(roll, Math.PI, sleep);
      // The toe passes below the ankle as the sleeper rolls onto the front. Clear
      // the mattress through that arc, then settle onto the toe and cuff.
      pos.values[j] = sleep > 0
        ? Math.max(height, .044 + .13 * sleep, .31 * Math.sin(turn) + .06)
        : height;
      q.setFromAxisAngle(axis, turn).multiply(flat).toArray(rot.values, 4 * i);
    }
  }
}

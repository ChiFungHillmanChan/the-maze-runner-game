import { BufferAttribute, Color, MathUtils, Quaternion, Vector3, type AnimationClip } from 'three';
import type { BodyTemplate, Motion } from '../src/render/characters';
import { FOOT_DOWN } from '../src/render/footfall';

// Footprint from toe to heel, in the kit's bind pose (+z forward).
// x, z, rise of sole, height at the upper. The two sides of the last meet at toe and heel.
const half = [
  [0, .30, .015, .068], [.071, .28, .010, .073], [.099, .19, .002, .092],
  [.094, .081, 0, .106], [.088, -.029, 0, .104], [.062, -.091, 0, .099], [0, -.101, 0, .096],
];
const outline = [...half, ...half.slice(1, -1).reverse().map(([x, z, rise, h]) => [-x, z, rise, h])];
const N = outline.length;
const SOLE = .041;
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
  const count = keep.length + 2 * (6 * N + 1);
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
    const angle = (i: number) => (Math.atan2(p.getX(i) - at.x, p.getZ(i) - at.z) * N / (2 * Math.PI) + N + .5) % N;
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
      const i = add(p.getX(v), p.getY(v), p.getZ(v), 0x392820);
      // Let the cuff bend between the shin and the independent ankle. Match the
      // exposed skin edge exactly, including when the lower leg folds back.
      const shin = oldJoints.getX(v);
      if (oldWeights.getX(v) < .99) throw new Error('Expected a rigid shin rim');
      for (const edge of [i, remap[v]]) if (edge >= 0) {
        joints.setXYZW(edge, shin, foot, 0, 0);
        weights.setXYZW(edge, .06, .94, 0, 0);
      }
    }
    for (let level = 0; level < 5; level++) {
      for (let k = 0; k < N; k++) {
        const [x, z, rise, h] = outline[k], a = k * Math.PI * 2 / N;
        const base = at.y + rise - SOLE;
        if (level === 0) add(at.x + .095 * Math.sin(a), at.y + .119, at.z + .111 * Math.cos(a), 0x835538);
        if (level === 1) add(at.x + x * .94, at.y + h, at.z + z * .96, 0x67422e);
        if (level === 2) add(at.x + x, base + .04, at.z + z, 0x432d23);
        if (level === 3) add(at.x + x * 1.04, base + .029, at.z + z, 0x976947);
        if (level === 4) add(at.x + x, base, at.z + z, 0x211d1b);
      }
    }
    const centre = add(at.x, at.y - SOLE, at.z + .09, 0x211d1b);
    for (let k = 0; k < N; k++) {
      const next = (k + 1) % N;
      for (let ring = 0; ring < 5; ring++) {
        const a = start + N * ring + k, b = start + N * ring + next;
        index.push(a, a + N, b, b, a + N, b + N);
      }
      index.push(centre, start + N * 5 + next, start + N * 5 + k);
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

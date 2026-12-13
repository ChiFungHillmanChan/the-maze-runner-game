import { Bone, BufferAttribute, Matrix4, Skeleton, Vector3 } from 'three';
import { PROPORTIONS, type BodyTemplate } from '../src/render/characters';

// Millimetres in the right wrist's frame at the median body scale. +Y runs down the
// hand, +X towards its back, +Z towards the thumb. Reflect X to build the left hand.
const UNIT = 1 / (610 * PROPORTIONS.fist);
const TAU = 2 * Math.PI;
const V = (x: number, y: number, z: number) => new Vector3(x, y, z);
type Section = [centre: Vector3, radius: number, bone: number, other?: number, blend?: number];

/** Replace both mitts at bake time. Keep the original wrist, skin material and grip
 * point. Share three hinges across the four fingers, with two more for opposition. */
export function fitHands(body: BodyTemplate): void {
  const mesh = body.mesh, g = mesh.geometry, pos = g.getAttribute('position');
  const skin = body.parts.indexOf('Skin'), part = g.getAttribute('part');
  const bones = mesh.skeleton.bones.slice(), inverses = mesh.skeleton.boneInverses.slice();
  const source = g.index!.array, index: number[] = [], keep: number[] = [];
  const remap = new Int32Array(pos.count).fill(-1);
  const cut = (i: number) => part.getX(i) === skin && Math.abs(pos.getX(i)) > 1.15;
  for (let i = 0; i < source.length; i += 3) {
    const a = source[i], b = source[i + 1], c = source[i + 2];
    if (cut(a) || cut(b) || cut(c)) continue;
    index.push(a, b, c);
    remap[a] = remap[b] = remap[c] = 0;
  }
  for (let i = 0; i < pos.count; i++) if (remap[i] === 0) remap[i] = keep.push(i) - 1;
  for (let i = 0; i < index.length; i++) index[i] = remap[index[i]];
  const sample = keep.find(i => part.getX(i) === skin)!;
  const added: { point: Vector3; bone: number; other: number; blend: number; surface: number }[] = [];
  // Find the open end of the sleeve, ignoring the split between a shirt
  // and the jacket over it. Every internal edge has exactly two faces.
  const edges = new Set<number>();
  for (let i = 0; i < source.length; i += 3) {
    for (let j = 0; j < 3; j++) {
      const a = source[i + j], b = source[i + (j + 1) % 3];
      if (part.getX(a) === skin || Math.abs(pos.getX(a)) < 1.16 || Math.abs(pos.getX(b)) < 1.16) continue;
      const key = Math.min(a, b) * pos.count + Math.max(a, b);
      if (!edges.delete(key)) edges.add(key);
    }
  }
  const cuffs = new Set<number>();
  for (const key of edges) cuffs.add(Math.floor(key / pos.count)).add(key % pos.count);

  for (const side of ['R', 'L']) {
    const sign = side === 'R' ? 1 : -1;
    const wrist = bones.findIndex(b => b.name === 'Fist' + side);
    const arm = bones.findIndex(b => b.name === 'LowerArm' + side);
    if (wrist < 0 || arm < 0 || skin < 0) throw new Error('Expected the kit wrist and forearm');
    const bind = inverses[wrist].clone().invert();
    const local = (p: Vector3) => V(sign * p.x, p.y, p.z).multiplyScalar(UNIT);
    function hinge(name: string, pivot: Vector3, parent = wrist, at = V(0, 0, 0)) {
      const bone = new Bone();
      bone.name = name + side;
      bone.position.subVectors(local(pivot), local(at));
      bones[parent].add(bone);
      inverses.push(new Matrix4().makeTranslation(local(pivot).negate()).multiply(inverses[wrist]));
      return bones.push(bone) - 1;
    }
    const knuckle = V(13, 79, 0), middle = V(-10, 98, 0), end = V(-33, 88, 0);
    const finger = hinge('Finger', knuckle), curl = hinge('Curl', middle, finger, knuckle);
    const tip = hinge('Tip', end, curl, middle);
    const base = V(-4, 27, 42), thumb = hinge('Thumb', base);
    const pad = hinge('Pad', V(-31, 57, 67), thumb, base);

    function add(p: Vector3, bone: number, other = 0, blend = 0) {
      const point = local(p).applyMatrix4(bind);
      return keep.length + added.push({ point, bone, other, blend, surface: sample }) - 1;
    }
    function tri(a: number, b: number, c: number) {
      if (sign > 0) index.push(a, b, c);
      else index.push(a, c, b);
    }
    function bridge(a: number[], b: number[]) {
      for (let i = 0; i < a.length; i++) {
        const j = (i + 1) % a.length;
        tri(a[i], b[i], a[j]);
        tri(a[j], b[i], b[j]);
      }
    }
    function cap(ring: number[], centre: number) {
      ring.forEach((v, i) => tri(v, centre, ring[(i + 1) % ring.length]));
    }

    // Stitch short sleeves into their exposed forearm. On long sleeves turn
    // the cuff inward to meet the wrist, with a hard edge at the skin.
    const rim = keep.filter(i => part.getX(i) === skin && -sign * pos.getX(i) > .92);
    if (rim.length !== 0 && rim.length !== 12) throw new Error('Unexpected forearm boundary');
    function angle(i: number) {
      const p = new Vector3().fromBufferAttribute(pos, i).applyMatrix4(inverses[wrist]);
      return (Math.atan2(p.z - .02, sign * p.x + .03) / TAU + 1 + 1 / 24) % 1;
    }
    let prev = rim.sort((a, b) => angle(a) - angle(b)).map(i => remap[i]);
    function palm(x: number, y: number, z: number, width: number, span: number, blend = 0) {
      const ring = Array.from({ length: 12 }, (_, i) => {
        const a = i * TAU / 12;
        return add(V(x + width * Math.cos(a), y, z + span * Math.sin(a)), wrist, arm, blend);
      });
      if (prev.length) bridge(prev, ring);
      else {
        const edge = [...cuffs].filter(i => -sign * pos.getX(i) > 0).sort((a, b) => angle(a) - angle(b));
        if (edge.length !== ring.length) throw new Error('Expected one open cuff per wrist');
        bridge(edge.map(i => remap[i]), ring.map((v, i) =>
          keep.length + added.push({ ...added[v - keep.length], surface: edge[i] }) - 1));
      }
      prev = ring;
    }
    palm(-4, -15, 13, 26, 32, .65);
    palm(0, 12, 14, 25, 35);
    palm(5, 42, 16, 21, 43);
    palm(12, 69, 16, 16, 43);
    palm(14, 80, 16, 10, 38);
    cap(prev, add(V(13, 88, 16), wrist));

    // Sweep each digit along a bent centreline. Project a fixed lateral axis
    // onto each cross section to avoid rolling at a change of curvature.
    function digit(path: Section[], lateral: Vector3) {
      let last: number[] = [];
      for (const [i, [p, radius, bone, other, blend]] of path.entries()) {
        const a = path[Math.max(0, i - 1)][0], b = path[Math.min(path.length - 1, i + 1)][0];
        const axis = b.clone().sub(a).normalize();
        const u = axis.clone().cross(lateral).normalize(), v = u.clone().cross(axis);
        const ring = Array.from({ length: 6 }, (_, k) => {
          const angle = TAU * k / 6;
          return add(p.clone().addScaledVector(u, radius * Math.cos(angle))
            .addScaledVector(v, radius * Math.sin(angle)), bone, other, blend);
        });
        if (last.length) bridge(last, ring);
        else cap(ring.slice().reverse(), add(p, bone, other, blend));
        if (i === path.length - 1) cap(ring, add(p.clone().addScaledVector(axis, .48 * radius), bone));
        last = ring;
      }
    }
    // Little finger to index. Vary the fingertip arc and knuckle heights so
    // the fingers nest around the handle, then fall in a fan when released.
    for (const [z, r, short] of [[-15, 8.8, 11], [5, 10.3, 2], [26, 10.7, 0], [47, 10.1, 5]]) {
      digit([
        [V(14, 68, z), r * .92, wrist],
        [V(13, 81 - .35 * short, z), r * 1.06, wrist, finger, .52],
        [V(-10, 99 - .4 * short, z), r, finger, curl, .48],
        [V(-33 + .18 * short, 88, z), r * .92, curl, tip, .45],
        [V(-40 + .23 * short, 69 + .7 * short, z + 1), r * .85, tip],
        [V(-39 + .32 * short, 63 + short, z + 2), r * .6, tip],
      ], V(0, 0, 1));
    }
    digit([
      [V(-4, 16, 34), 15, wrist],
      [V(-11, 36, 48), 18, wrist, thumb, .47],
      [V(-29, 56, 62), 13, thumb, pad, .48],
      [V(-44, 76, 57), 11, pad],
      [V(-48, 84, 44), 10, pad],
      [V(-48, 85, 38), 7, pad],
    ], V(1, .72, 0));
  }

  for (const [name, src] of Object.entries(g.attributes)) {
    if (!(src.array instanceof Uint8Array || src.array instanceof Float32Array)) throw new Error('Unexpected attribute ' + name);
    const Type = src.array instanceof Uint8Array ? Uint8Array : Float32Array;
    const dst = new BufferAttribute(new Type((keep.length + added.length) * src.itemSize), src.itemSize);
    keep.forEach((i, j) => dst.copyAt(j, src as BufferAttribute, i));
    added.forEach(({ point, bone, other, blend, surface }, j) => {
      const i = j + keep.length;
      if (name === 'position') dst.setXYZ(i, point.x, point.y, point.z);
      else if (name === 'skinIndex') dst.setXY(i, bone, other);
      else if (name === 'skinWeight') dst.setXY(i, 1 - blend, blend);
      else dst.copyAt(i, src as BufferAttribute, surface);
    });
    g.setAttribute(name, dst);
  }
  g.setIndex(new BufferAttribute(new Uint16Array(index), 1));
  mesh.bind(new Skeleton(bones, inverses), mesh.bindMatrix);
  body.root.updateMatrixWorld(true);
}

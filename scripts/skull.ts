import { BufferAttribute, Vector3 } from 'three';
import type { BodyTemplate } from '../src/render/characters';

/** Follow the tangents of the existing skull along long, curved edges.
 * Share each new point across its two triangles. The original normals
 * still meet the separate face along the cheekbones and temples. */
export function roundSkull(t: BodyTemplate, rigid: number[]): void {
  const g = t.mesh.geometry, p = g.getAttribute('position'), n = g.getAttribute('normal');
  const part = g.getAttribute('part'), skin = t.parts.indexOf('Skin');
  const weights = g.getAttribute('skinWeight');
  const skull = new Set(rigid.filter(i => part.getX(i) === skin && weights.getX(i) === 1 && p.getY(i) < 2.62));
  const middle = new Map<number, number>();
  const points: { a: number; b: number; position: Vector3; normal: Vector3 }[] = [];
  const midpoint = (a: number, b: number) => {
    if (!skull.has(a) || !skull.has(b)) return -1;
    const key = Math.min(a, b) * p.count + Math.max(a, b);
    if (middle.has(key)) return middle.get(key)!;
    const u = new Vector3().fromBufferAttribute(p, a), v = new Vector3().fromBufferAttribute(p, b);
    const position = u.clone().lerp(v, .5);
    // Leave the frontal patch beneath the eyes and mouth in place.
    if (position.z > .42 && position.y > 2.19) return -1;
    const l = new Vector3().fromBufferAttribute(n, a), r = new Vector3().fromBufferAttribute(n, b);
    const d = v.sub(u);
    // Cubic Bezier midpoint with both tangents projected into the surface.
    const bend = r.clone().multiplyScalar(d.dot(r)).addScaledVector(l, -d.dot(l)).multiplyScalar(.125);
    // Ignore bends smaller than about 1.2 mm at the character's final scale.
    if (bend.lengthSq() < .0048 ** 2) return -1;
    const index = p.count + points.length;
    points.push({ a, b, position: position.add(bend), normal: l.add(r).normalize() });
    middle.set(key, index);
    return index;
  };

  const index = g.index!.array, faces: number[] = [];
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i], b = index[i + 1], c = index[i + 2];
    const ab = midpoint(a, b), bc = midpoint(b, c), ca = midpoint(c, a);
    if (ab < 0 && bc < 0 && ca < 0) faces.push(a, b, c);
    else if (ab >= 0 && bc >= 0 && ca >= 0) faces.push(a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca);
    else {
      // Rotate a partial split so the first edge is cut and the last is whole.
      const [u, v, w, x, y] = (ab >= 0 && ca < 0) ? [a, b, c, ab, bc]
        : (bc >= 0 && ab < 0) ? [b, c, a, bc, ca] : [c, a, b, ca, ab];
      faces.push(u, x, w);
      if (y < 0) faces.push(x, v, w);
      else faces.push(x, v, y, x, y, w);
    }
  }
  const count = p.count + points.length;
  if (count >= 65535) throw new Error('Skull exceeds 16-bit body index budget');
  for (const [name, src] of Object.entries(g.attributes)) {
    if (!(src.array instanceof Uint8Array || src.array instanceof Float32Array)) throw new Error('Unexpected body attribute ' + name);
    const Type = src.array instanceof Uint8Array ? Uint8Array : Float32Array;
    const dst = new BufferAttribute(new Type(count * src.itemSize), src.itemSize, src.normalized);
    dst.array.set(src.array);
    points.forEach(({ a, b, position, normal }, j) => {
      const i = p.count + j;
      if (name === 'position') dst.setXYZ(i, position.x, position.y, position.z);
      else if (name === 'normal') dst.setXYZ(i, normal.x, normal.y, normal.z);
      else if (name === 'groom') dst.setZ(i, Math.round(.5 * (src.getZ(a) + src.getZ(b))));
      else dst.copyAt(i, src as BufferAttribute, a);
    });
    g.setAttribute(name, dst);
  }
  g.setIndex(new BufferAttribute(Uint16Array.from(faces), 1));
  points.forEach((_, i) => rigid.push(p.count + i));
}

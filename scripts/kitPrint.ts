// A print of a whole character kit, for telling two kits apart bit for bit (the bake, scripts/bakeKit.ts, and the kit
// tests): the kit built from the GLBs at bake time and the kit the page decodes from src/render/baked/kit.bin. Two
// kits whose prints are equal are the same kit: the same objects of the same classes, holding the same bits, sharing
// the same arrays and objects in the same places. Node only (node:crypto); the page never prints a kit.

import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type * as THREE from 'three';
import type { CharacterKit } from '../src/render/characters';

/**
 * The own keys the print leaves out, by class name; a class's list also holds for its subclasses (a Bone's are
 * Object3D's). Nothing else is left out: every other own key, enumerable or not, is printed.
 */
export const PRINT_SKIPS: Readonly<Record<string, readonly string[]>> = {
  // uuid and id come from global counters, so every build of the one kit has its own. parent is printed from the other
  // side: the tree is walked from the root down its children, so a node in the wrong place shows there.
  Object3D: ['uuid', 'id', 'parent'],
  // uuid and id: global counters, as for Object3D.
  BufferGeometry: ['uuid', 'id'],
  // id: a global counter.
  BufferAttribute: ['id'],
  // uuid: random, made new for each skeleton.
  Skeleton: ['uuid'],
  // uuid: random, made new for each clip.
  AnimationClip: ['uuid'],
};

type Printed = unknown;

const f64 = new DataView(new ArrayBuffer(8));

/** A number's 64 bits as hex, so -0 differs from 0 and NaN equals NaN. */
function bits(n: number): string {
  f64.setFloat64(0, n);
  return f64.getBigUint64(0).toString(16).padStart(16, '0');
}

function sha256(a: ArrayBufferView): string {
  return createHash('sha256').update(new Uint8Array(a.buffer, a.byteOffset, a.byteLength)).digest('hex');
}

/** The keys PRINT_SKIPS leaves out of an object, from its class and every class above it. */
function skipsOf(o: object): ReadonlySet<string> {
  const out = new Set<string>();
  for (let p = Object.getPrototypeOf(o); p !== null && p !== Object.prototype; p = Object.getPrototypeOf(p)) {
    for (const k of PRINT_SKIPS[p.constructor.name] ?? []) out.add(k);
  }
  return out;
}

/**
 * One walk of a kit. Every object and array is printed where it is first met, and as the path of that place wherever
 * it is met again, so two kits print the same only if they share the same things.
 */
class Printer {
  private readonly seen = new Map<object, string>();

  print(v: unknown, path: string): Printed {
    switch (typeof v) {
      case 'number': return { f64: bits(v) };
      case 'string': case 'boolean': return v;
      case 'undefined': return { undefined: true };
      case 'function': return { fn: v.name };
      case 'object': if (v === null) return null; break;
      default: throw new Error(`printKit: ${path} is a ${typeof v}`);
    }
    const first = this.seen.get(v);
    if (first === undefined) this.seen.set(v, path);
    // An array's bytes, by hash; `at` is where it was first met (here, if this is the first time).
    if (ArrayBuffer.isView(v)) {
      return { type: v.constructor.name, length: (v as unknown as ArrayLike<number>).length, sha256: sha256(v), at: first ?? path };
    }
    if (first !== undefined) return { same: first };
    if (Array.isArray(v)) return v.map((x, i) => this.print(x, `${path}[${i}]`));
    if (v instanceof Map) return this.entries('Map', [...v], path);
    // A material as three.js saves it, which is every setting that changes how it draws.
    if ((v as THREE.Material).isMaterial) {
      const { uuid: _uuid, ...json } = (v as THREE.Material).toJSON();
      return { class: v.constructor.name, json };
    }
    const skip = skipsOf(v);
    const own = Object.getOwnPropertyNames(v).filter((k) => !skip.has(k));
    return this.entries(Object.getPrototypeOf(v)?.constructor?.name ?? null, own.map((k) => [k, (v as Record<string, unknown>)[k]]), path);
  }

  /** An object or a Map: its class, its keys in order (which the print keeps, as toEqual does not) and its values. */
  private entries(className: string | null, entries: [unknown, unknown][], path: string): Printed {
    const keys: string[] = [];
    const own: Record<string, Printed> = {};
    for (const [k, x] of entries) {
      if (typeof k !== 'string') throw new Error(`printKit: ${path} has a key that is not a string`);
      keys.push(k);
      own[k] = this.print(x, `${path}.${k}`);
    }
    return { class: className, keys, own };
  }
}

/** The kit as plain JSON-able data: equal prints are identical kits (see the top of this file). */
export function printKit(kit: CharacterKit): unknown {
  return new Printer().print(kit, 'kit');
}

/** The path, in the prints of two kits, of the first place they differ. */
export function firstDifference(a: unknown, b: unknown, path: string): string {
  if (typeof a === 'object' && typeof b === 'object' && a !== null && b !== null && Array.isArray(a) === Array.isArray(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const x = (a as Record<string, unknown>)[k], y = (b as Record<string, unknown>)[k];
      if (!isDeepStrictEqual(x, y)) return firstDifference(x, y, `${path}/${k}`);
    }
  }
  return path;
}

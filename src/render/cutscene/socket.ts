import * as THREE from 'three';
import type { Part } from '../props';

type Point = [number, number, number];

/**
 * The socket faces +z at chest height. Its throat descends behind the claws to
 * a bed just in front of the soot. The crystal cue changes the light caught by
 * the inside faces only. Both states use the same projected stone and one draw.
 */
export function socketParts(y: number, filled: boolean): Part[] {
  const faces = new Map<number, number[]>();
  function triangle(tint: number, a: Point, b: Point, c: Point): void {
    let list = faces.get(tint);
    if (!list) faces.set(tint, (list = []));
    list.push(...a, ...b, ...c);
  }
  function quad(tint: number, a: Point, b: Point, c: Point, d: Point): void {
    triangle(tint, a, b, c);
    triangle(tint, a, c, d);
  }

  // The crystal already casts a bright green halo. Keep the metal tarnished
  // and the reflected colour local to the lip so the crystal stays distinct.
  const iron = 0x332d28, brass = 0x8d6236, lip = 0xbf955a, verdigris = 0x3f574e;
  const reflected = filled ? 0x6eac5e : brass;
  const step = Math.PI / 3;
  const wear = [0.006, 0.002, 0.015, 0.004, 0.019, 0.009];
  const point = (i: number, radius: number, depth: number, chip = 0): Point => {
    const a = (i + 0.5) * step, r = radius - chip * wear[i];
    return [r * Math.cos(a), y + r * Math.sin(a), depth];
  };

  // From the shoulder at the wall, over the worn step and inset iron band,
  // down the inner bevel to the crystal bed. The side faces are flat cut.
  let outer = wear.map((_, i) => point(i, 0.66, -0.018));
  function band(radius: number, depth: number, tint: number, chip = 0): void {
    const inner = outer.map((_, i) => point(i, radius, depth, chip));
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6;
      quad(tint, outer[i], outer[j], inner[j], inner[i]);
    }
    outer = inner;
  }
  band(0.66, 0.071, 0x524a42);
  band(0.628, 0.108, 0x92846b, 1);
  band(0.595, 0.108, 0x695e4e);
  band(0.583, 0.094, iron);
  band(0.556, 0.094, verdigris);
  band(0.544, 0.116, brass);
  band(0.45, 0.116, 0x514638);
  band(0.434, 0.106, iron);
  band(0.412, 0.137, 0x704825);
  band(0.39, 0.137, lip);
  band(0.365, 0.112, reflected);
  band(0.324, 0.048, filled ? 0x419c40 : 0x484137);
  band(0.286, 0.026, filled ? 0x24662c : 0x262320);
  for (let i = 0; i < 6; i++) {
    triangle(filled ? 0x274525 : 0x14110e, outer[i], outer[(i + 1) % 6], [0, y, 0.026]);

    // At alternating corners a cast claw reaches into the hollow. Its high
    // spine catches light, with a shadow underneath and a polished tip.
    const a = (i + 0.5) * step, c = Math.cos(a), s = Math.sin(a);
    const at = (r: number, across: number, z: number): Point => [r * c - across * s, y + r * s + across * c, z];
    const tip = at(i % 2 ? 0.277 : 0.445, 0, i % 2 ? 0.179 : 0.14);
    const crest = at(i % 2 ? 0.35 : 0.498, 0, i % 2 ? 0.207 : 0.16);
    const base = at(0.578, 0, 0.124);
    const l = at(0.472, -0.045, 0.138), r = at(0.472, 0.045, 0.138);
    triangle(reflected, tip, l, crest);
    triangle(i % 2 ? lip : brass, tip, crest, r);
    triangle(brass, l, base, crest);
    triangle(0x82603c, crest, base, r);
    const heel = at(0.546, 0, 0.082);
    triangle(iron, l, tip, heel);
    triangle(iron, tip, r, heel);
    triangle(verdigris, base, l, heel);
    triangle(verdigris, r, base, heel);

    // Flush hexagonal bosses on the flats between claws.
    const boss: Point = [0.432 * Math.cos(i * step), y + 0.432 * Math.sin(i * step), 0.141];
    const stud = (j: number): Point => [boss[0] + Math.cos(j * step) * 0.031, boss[1] + Math.sin(j * step) * 0.031, 0.115];
    for (let j = 0; j < 6; j++) triangle(j < 3 ? lip : brass, stud(j), stud((j + 1) % 6), boss);
  }

  return [...faces].map(([color, vertices]) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geo.computeVertexNormals();
    return { geo, color };
  });
}

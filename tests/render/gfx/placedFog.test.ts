import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../../src/config';
import type { TimePoint } from '../../../src/core/clock';
import { cellCenter, cellIdx, edgeCells } from '../../../src/core/grid';
import { generateBaseMaze } from '../../../src/core/mazeGen';
import {
  GATE_FAR, GATE_NEAR, HAZE_LOW_FROM, HAZE_LOW_TO, YARD_GATES, placedFog, placedShare,
} from '../../../src/render/gfx/placedFog';
import { PLACE_BLEND, corridorFog, placeShare, type Rgb } from '../../../src/render/maze/pure/shade';
import { skyAt, type Sky } from '../../../src/render/sky';

const AFTERNOON: TimePoint = { day: 1, phase: 'day', t: CONFIG.DAY * 0.7 };
const NOON: TimePoint = { day: 1, phase: 'day', t: CONFIG.DAY * 0.5 };
const DUSK: TimePoint = { day: 1, phase: 'dusk', t: CONFIG.DUSK / 3 };
const NIGHT: TimePoint = { day: 1, phase: 'night', t: CONFIG.NIGHT / 2 };
const c = new THREE.Color();
const luma = (x: { r: number; g: number; b: number }): number => 0.2126 * x.r + 0.7152 * x.g + 0.0722 * x.b;
const lin = (hex: number): THREE.Color => new THREE.Color(hex);
/** A colour's channels in display levels (sRGB, 0..255): what a player sees step by. */
const levels = (x: THREE.Color): number[] => {
  const s = x.getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace);
  return [s.r * 255, s.g * 255, s.b * 255];
};
/** The largest channel difference between two colours, in display levels. */
const step = (a: THREE.Color, b: THREE.Color): number => {
  const la = levels(a), lb = levels(b);
  return Math.max(...la.map((v, i) => Math.abs(v - lb[i])));
};
/** Every moment with a low sun or a turn to or from the night: dusk, dawn and the morning's first minutes, each second or so. */
const lowSkies = (): Sky[] => {
  const out: Sky[] = [];
  for (let t = 0; t <= CONFIG.DUSK; t += 1) out.push(skyAt({ day: 1, phase: 'dusk', t }));
  for (let t = 0; t <= CONFIG.DAWN; t += 0.5) out.push(skyAt({ day: 1, phase: 'dawn', t }));
  for (let t = 0; t <= 90; t += 2) out.push(skyAt({ day: 2, phase: 'day', t }));
  for (const t of [0, 1, CONFIG.NIGHT - 1, CONFIG.NIGHT]) out.push(skyAt({ day: 1, phase: 'night', t }));
  return out;
};

describe('the placed fog: the Sky\'s fog in the Yard, the corridor\'s in the maze, blended over metres', () => {
  test('in the Yard the fog is the Sky\'s at every time; in the maze by day and by night too', () => {
    for (const tp of [AFTERNOON, DUSK, NIGHT]) expect(placedFog(skyAt(tp), 0, 0, c).getHex()).toBe(skyAt(tp).fogColor);
    for (const tp of [NOON, NIGHT]) expect(placedFog(skyAt(tp), 0, 200, c).getHex()).toBe(skyAt(tp).fogColor);
  });

  test('in the maze at dusk it is cooler than the Sky\'s and no darker than 0.55 of it', () => {
    const s = skyAt(DUSK), f = placedFog(s, 0, 200, c);
    expect(f.b).toBeGreaterThan(f.r);
    expect(luma(f)).toBeGreaterThanOrEqual(0.55 * luma(lin(s.fogColor)) - 1e-6);
  });

  test('it is the Sky\'s fog and corridorFog mixed by placedShare, in linear light', () => {
    const s = skyAt(DUSK), sky = lin(s.fogColor), corridor = corridorFog(s, [0, 0, 0]);
    for (const [x, z] of [[0, -72], [0, -76], [0, -84], [-79, 10], [40, 81], [316, 0], [0, 200]]) {
      const u = placedShare(x, z), f = placedFog(s, x, z, c);
      const want = [sky.r + (corridor[0] - sky.r) * u, sky.g + (corridor[1] - sky.g) * u, sky.b + (corridor[2] - sky.b) * u];
      expect([f.r, f.g, f.b].map((v, i) => Math.abs(v - want[i])).every((d) => d < 1e-12), `${x}, ${z}`).toBe(true);
    }
  });

  test('it turns smoothly through the gate: no step over 12 m bigger than a twelfth of the whole', () => {
    expect(PLACE_BLEND).toBe(12);
    const s = skyAt(DUSK), yard = placedFog(s, 0, 0, new THREE.Color()), deep = placedFog(s, 0, -200, new THREE.Color());
    const whole = [Math.abs(deep.r - yard.r), Math.abs(deep.g - yard.g), Math.abs(deep.b - yard.b)];
    expect(Math.max(...whole)).toBeGreaterThan(0.05); // there is a change to make: the test is not of a constant
    const last = placedFog(s, 0, -60, new THREE.Color());
    for (let z = -61; z >= -95; z -= 1) {
      const f = placedFog(s, 0, z, c);
      const d = [Math.abs(f.r - last.r), Math.abs(f.g - last.g), Math.abs(f.b - last.b)];
      for (let i = 0; i < 3; i++) expect(d[i], `${z} m`).toBeLessThanOrEqual(whole[i] / 12 + 1e-12);
      last.copy(f);
    }
  });

  test('SR-1(a): two positions 0.1 m apart differ by less than a just-visible step (one display level), at every low sun', () => {
    const a = new THREE.Color(), b = new THREE.Color();
    let most = 0;
    for (const s of lowSkies()) {
      // through the north gate and on to the outer wall, through a corner of the Yard, and along the Yard's east edge
      for (let m = 55; m <= 330; m += 0.1) {
        most = Math.max(most, step(placedFog(s, 0, -m, a), placedFog(s, 0, -(m + 0.1), b)));
        most = Math.max(most, step(placedFog(s, m, m, a), placedFog(s, m + 0.1, m + 0.1, b)));
      }
      for (let z = -90; z <= 90; z += 0.1) most = Math.max(most, step(placedFog(s, 76, z, a), placedFog(s, 76, z + 0.1, b)));
    }
    expect(most).toBeGreaterThan(0); // it does change along the way
    expect(most).toBeLessThan(1);
  });

  test('ledger 43: the dusk\'s end and the night\'s start at one place give one colour, though isMoon flips there; so do the night\'s end and the dawn', () => {
    const a = new THREE.Color(), b = new THREE.Color();
    for (const [x, z] of [[0, 0], [0, -76], [0, 200], [150, -150]]) {
      const end = skyAt({ day: 1, phase: 'dusk', t: CONFIG.DUSK }), start = skyAt({ day: 1, phase: 'night', t: 0 });
      expect(end.isMoon).not.toBe(start.isMoon);
      expect(step(placedFog(end, x, z, a), placedFog(start, x, z, b)), `dusk to night at ${x}, ${z}`).toBeLessThan(1);
      const late = skyAt({ day: 1, phase: 'night', t: CONFIG.NIGHT }), dawn = skyAt({ day: 1, phase: 'dawn', t: 0 });
      expect(step(placedFog(late, x, z, a), placedFog(dawn, x, z, b)), `night to dawn at ${x}, ${z}`).toBeLessThan(1);
    }
  });

  test('it writes the colour given and returns it, and makes nothing: the corridor\'s colour goes through an array made once', () => {
    const out = new THREE.Color();
    expect(placedFog(skyAt(DUSK), 0, 200, out)).toBe(out);
    const src = readFileSync('src/render/gfx/placedFog.ts', 'utf8');
    for (const fn of ['export function placedFog(', 'export function placedShare(']) {
      const at = src.indexOf(fn);
      expect(at, fn).toBeGreaterThan(-1);
      const body = src.slice(at, src.indexOf('\n}', at) + 2);
      expect(body, fn).not.toMatch(/new |=>|[=(,]\s*\[|[=(,]\s*\{/); // no object, array literal or closure on the way
    }
    const scratch: Rgb = [0, 0, 0];
    expect(corridorFog(skyAt(DUSK), scratch)).toBe(scratch); // corridorFog writes its out: nothing made per call
  });

  test('the dome\'s low haze reaches up to about 30°, as high as a wall\'s top stands at the far plane: 24° to 34°', () => {
    expect(HAZE_LOW_FROM).toBeCloseTo(Math.sin((24 * Math.PI) / 180), 15);
    expect(HAZE_LOW_TO).toBeCloseTo(Math.sin((34 * Math.PI) / 180), 15);
  });
});

/** Each gate's way out of the Yard, a unit vector: from the Yard's middle through the gate. */
const outOf = (g: { x: number; z: number }): [number, number] => {
  const l = Math.hypot(g.x, g.z);
  return [g.x / l, g.z / l];
};
/** cc2ecb1's placed fog, before the gate cap: the Sky's and corridorFog mixed by placeShare. */
const uncapped = (s: Sky, x: number, z: number): THREE.Color => {
  const sky = lin(s.fogColor), corridor = corridorFog(s, [0, 0, 0]), u = placeShare(x, z);
  return new THREE.Color(sky.r + (corridor[0] - sky.r) * u, sky.g + (corridor[1] - sky.g) * u, sky.b + (corridor[2] - sky.b) * u);
};
const near = (a: THREE.Color, b: THREE.Color): boolean => [a.r - b.r, a.g - b.g, a.b - b.b].every((d) => Math.abs(d) < 1e-12);
const gateDistance = (x: number, z: number): number => Math.min(...YARD_GATES.map((g) => Math.hypot(x - g.x, z - g.z)));

/** gate-dusk's spot: how far out from a gate's line the view stands (shots' GATE_DUSK_SEEN). */
const GATE_DUSK_SPOT = 12;

describe('near the Yard\'s gates the corridor\'s share is held off, so the warm Sky fog stays by the doorway', () => {
  test('the gates are the layout\'s own: the middle of each of mazeGen\'s gate edges, whatever the seed', () => {
    expect(YARD_GATES.length).toBe(4);
    for (const seed of [1, 20261128]) {
      const want = Object.values(generateBaseMaze(seed).gateEdges).map((e) => {
        const [a, b] = edgeCells(e).map(cellCenter);
        return [(a.x + b.x) / 2, (a.z + b.z) / 2];
      });
      for (const [x, z] of want) expect(YARD_GATES.some((g) => g.x === x && g.z === z), `${x}, ${z}`).toBe(true);
    }
  });

  test('the edges: the Yard\'s own fog to GATE_NEAR (2 cells) from a gate, the corridor\'s all its own from GATE_FAR (5 cells), at the Yard\'s own 1/12 a metre', () => {
    expect(GATE_NEAR).toBe(8);
    expect(GATE_FAR).toBe(20);
    expect(GATE_FAR - GATE_NEAR).toBe(PLACE_BLEND); // the plan's 1/12 a metre: never steeper than the Yard's edge
    expect(placedShare(0, -70 - (GATE_NEAR + GATE_FAR) / 2)).toBeCloseTo(0.5, 12); // half way, a linear ramp
    expect(placedShare(0, -70 - GATE_DUSK_SPOT)).toBeCloseTo(1 / 3, 12); // gate-dusk's spot: a third of the corridor's
  });

  test('the plan\'s 1/12 a metre on the walk out through each of the four gates, and away from them: the min of two 1/12 ramps', () => {
    expect(PLACE_BLEND).toBe(12);
    const s = skyAt(DUSK), yard = placedFog(s, 0, 0, new THREE.Color()), deep = placedFog(s, 0, -200, new THREE.Color());
    const whole = [Math.abs(deep.r - yard.r), Math.abs(deep.g - yard.g), Math.abs(deep.b - yard.b)];
    expect(Math.max(...whole)).toBeGreaterThan(0.05); // there is a change to make: the test is not of a constant
    // out through each of the four gates, from 10 m inside the Yard to 40 m out, and at x = 40, 40 m from the north gate
    const lines: [number, number, number, number][] = YARD_GATES.map((g) => [g.x, g.z, ...outOf(g)] as [number, number, number, number]);
    lines.push([40, -70, 0, -1]);
    for (const [x0, z0, ux, uz] of lines) {
      const last = placedFog(s, x0 - ux * 10, z0 - uz * 10, new THREE.Color());
      for (let m = -9; m <= 40; m += 1) {
        const f = placedFog(s, x0 + ux * m, z0 + uz * m, c);
        const d = [Math.abs(f.r - last.r), Math.abs(f.g - last.g), Math.abs(f.b - last.b)];
        for (let i = 0; i < 3; i++) expect(d[i], `${x0}, ${z0}: ${m} m`).toBeLessThanOrEqual(whole[i] / PLACE_BLEND + 1e-12);
        last.copy(f);
      }
    }
  });

  test('(i) at each gate, looking out, the fog is the Yard\'s up to GATE_NEAR at every dusk second, warm at gate-dusk\'s spot (R > G > B, a third of the corridor\'s), and nearer the Sky\'s to GATE_FAR', () => {
    const levels3 = (x: THREE.Color): number[] => levels(x);
    for (let t = 0; t <= CONFIG.DUSK; t += 1) {
      const s = skyAt({ day: 1, phase: 'dusk', t });
      for (const g of YARD_GATES) {
        const [ux, uz] = outOf(g);
        for (const m of [1, 4, 6, GATE_NEAR]) {
          expect(placedFog(s, g.x + ux * m, g.z + uz * m, c).getHex(), `${m} m out at dusk ${t} s`).toBe(s.fogColor);
        }
      }
    }
    const s = skyAt(DUSK), sky = lin(s.fogColor);
    const off = (f: THREE.Color): number => Math.hypot(f.r - sky.r, f.g - sky.g, f.b - sky.b);
    for (const g of YARD_GATES) {
      const [ux, uz] = outOf(g), x = g.x + ux * GATE_DUSK_SPOT, z = g.z + uz * GATE_DUSK_SPOT;
      const [r, gr, b] = levels3(placedFog(s, x, z, c)), was = levels3(uncapped(s, x, z));
      expect(r > gr && gr > b, `R > G > B at gate-dusk's spot: ${[r, gr, b].map(Math.round)}`).toBe(true);
      expect(was[2]).toBeGreaterThan(was[0]); // cc2ecb1's was the corridor's violet there: blue over red
      for (const m of [10, GATE_DUSK_SPOT, 14, 16, 18]) {
        const px = g.x + ux * m, pz = g.z + uz * m;
        expect(off(placedFog(s, px, pz, c)), `${m} m out`).toBeLessThan(off(uncapped(s, px, pz)) - 1e-6);
      }
    }
  });

  test('pure: the same place and Sky give the same colour, whatever was asked before; no clock, no chance, nothing kept', () => {
    const s = skyAt(DUSK), first = placedFog(s, 0, -80, new THREE.Color()).getHex(), share = placedShare(0, -80);
    for (const [x, z] of [[0, 0], [300, 300], [0, -200], [Number.NaN, 4], [76, 0]]) placedFog(skyAt(NIGHT), x, z, c);
    expect(placedFog(s, 0, -80, c).getHex()).toBe(first);
    expect(placedShare(0, -80)).toBe(share);
    expect(placedShare(Number.NaN, 0)).toBe(0);
    const src = readFileSync('src/render/gfx/placedFog.ts', 'utf8');
    expect(src).not.toMatch(/Math\.random|Date\.|performance\.|requestAnimationFrame/);
    expect(Object.isFrozen(YARD_GATES) && YARD_GATES.every((g) => Object.isFrozen(g))).toBe(true);
  });

  test('only the Yard\'s gates: each in the middle of a side of the Yard, and the sealed block\'s core door and exit wall out of the ramp\'s reach', () => {
    const edge = ((CONFIG.YARD_MAX - CONFIG.YARD_MIN + 1) * CONFIG.CELL) / 2;
    for (const g of YARD_GATES) {
      expect(Math.max(Math.abs(g.x), Math.abs(g.z))).toBe(edge);
      expect(Math.min(Math.abs(g.x), Math.abs(g.z))).toBe(0);
    }
    for (const seed of [1, 7, 99, 20261128]) {
      const { sealed } = generateBaseMaze(seed);
      for (let x = sealed.x0; x <= sealed.x1; x++) {
        for (let y = sealed.y0; y <= sealed.y1; y++) {
          const p = cellCenter(cellIdx(x, y));
          expect(gateDistance(p.x, p.z), `seed ${seed}`).toBeGreaterThan(GATE_FAR + CONFIG.CELL);
        }
      }
      const [a, b] = edgeCells(sealed.door).map(cellCenter), dx = (a.x + b.x) / 2, dz = (a.z + b.z) / 2;
      expect(placedShare(dx, dz)).toBe(placeShare(dx, dz));
    }
  });

  test('deep in the corridors, and everywhere GATE_FAR or more from a gate, it is cc2ecb1\'s to the last bit', () => {
    let seen = 0;
    for (const s of [skyAt(DUSK), skyAt({ day: 1, phase: 'dawn', t: CONFIG.DAWN }), skyAt({ day: 2, phase: 'day', t: 30 })]) {
      for (const [x, z] of [[0, -100], [0, -200], [100, 0], [-150, -40], [-79, 40], [40, 81], [316, 0]]) {
        expect(gateDistance(x, z)).toBeGreaterThanOrEqual(GATE_FAR);
        expect(near(placedFog(s, x, z, c), uncapped(s, x, z)), `${x}, ${z}`).toBe(true);
      }
      for (let x = -330; x <= 330; x += 7) {
        for (let z = -330; z <= 330; z += 7) {
          if (gateDistance(x, z) < GATE_FAR) continue;
          if (!near(placedFog(s, x, z, c), uncapped(s, x, z))) throw new Error(`changed at ${x}, ${z}`);
          seen++;
        }
      }
    }
    expect(seen).toBeGreaterThan(20000);
  });

  test('the Yard is unchanged: the Sky\'s fog everywhere in it, at every low sun', () => {
    for (const s of lowSkies()) {
      for (let x = -70; x <= 70; x += 5) {
        for (let z = -70; z <= 70; z += 5) {
          if (placedFog(s, x, z, c).getHex() !== s.fogColor) throw new Error(`changed at ${x}, ${z}`);
        }
      }
    }
  });

  test('SR-1(a) on the walk in through each gate: no step of a display level over 0.1 m, from the Yard to 30 m in, on the way and beside it, and across it', () => {
    const a = new THREE.Color(), b = new THREE.Color();
    let most = 0;
    for (const s of lowSkies()) {
      for (const g of YARD_GATES) {
        const [ux, uz] = outOf(g), vx = -uz, vz = ux;
        // from 10 m inside the Yard to 30 m out, on the way's middle and 1.5 m either side of it
        for (const side of [-1.5, 0, 1.5]) {
          for (let m = -10; m < 30; m += 0.1) {
            const x = g.x + ux * m + vx * side, z = g.z + uz * m + vz * side;
            most = Math.max(most, step(placedFog(s, x, z, a), placedFog(s, x + ux * 0.1, z + uz * 0.1, b)));
          }
        }
        // across the way, at depths before the ramp, through it and past its end
        for (const m of [2, 6, 10, 13, 16.5, 20, 24, 28]) {
          for (let t = -30; t < 30; t += 0.1) {
            const x = g.x + ux * m + vx * t, z = g.z + uz * m + vz * t;
            most = Math.max(most, step(placedFog(s, x, z, a), placedFog(s, x + vx * 0.1, z + vz * 0.1, b)));
          }
        }
      }
    }
    expect(most).toBeGreaterThan(0);
    expect(most).toBeLessThan(1);
  });
});

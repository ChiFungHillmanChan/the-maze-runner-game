import * as THREE from 'three';
import { mulberry32 } from '../../core/rng';
import { fbm, smooth } from '../gfx/paint/noise';
import { DISPLAY_HELD_GLSL } from '../gfx/unlit';
import { WIND, WIND_GLSL } from '../gfx/wind';

// In the exit's own frame, +z out of the door. All of the land, from the closest poppy to the
// far snow line, is one opaque batch. The low sun is always in the same place relative to the
// door, even when the maze puts the exit on a different side, so its light is baked into the colours.
type Height = (z: number, x: number) => number;

class Land {
  readonly rnd = mulberry32(1407);
  private pos: number[] = [];
  private colors: number[] = [];
  private motion: number[] = [];
  private faces: number[] = [];

  vertex(x: number, y: number, z: number, c: THREE.Color, bend = 0, flight = 0): number {
    this.pos.push(x, y, z);
    this.colors.push(c.r, c.g, c.b);
    this.motion.push(bend, flight);
    return this.pos.length / 3 - 1;
  }

  tri(a: number, b: number, c: number): void {
    this.faces.push(a, b, c);
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.faces.push(a, b, c, a, c, d);
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    g.setAttribute('aMotion', new THREE.Float32BufferAttribute(this.motion, 2));
    g.setIndex(this.faces);
    return g;
  }
}

/** Sharp folded ranges opening on a saddle under the sun. Each summit runs out into
 * a spur toward the valley, washed in the colour of the mist at the foot. */
function ranges(b: Land, sun: number): void {
  const mist = new THREE.Color(0xffd7ac), snow = new THREE.Color(0xfff2e5);
  const c = new THREE.Color(), haze = new THREE.Color(0xf0c2a8);
  for (const [layer, radius, dark, light] of [
    [0, 88, 0x65618c, 0xf1ac9a], [1, 68, 0x474f77, 0xbb7d83], [2, 50, 0x365263, 0x988976],
  ]) {
    const shadow = new THREE.Color(dark), lit = new THREE.Color(light);
    const steps = 180;
    const rows = 5;
    const summit = (u: number): number => {
      const a = (u - 0.5) * 3.04, gap = smooth(0, 0.48, Math.abs(a - sun));
      const noise = fbm(u, 0.7, 13 - 3 * layer, 1, 5, 57 + layer);
      const edge = fbm(u, 0.4, 44, 1, 3, 27 + layer) - 0.5;
      return Math.max(0.018 + 0.009 * Math.sin(42 * a), (0.044 + gap * (0.186 + 0.086 * Math.sin(a * 7 + layer * 2.8)))
        * (1 - 0.28 * layer) + (noise - 0.44) * (0.065 + gap * 0.23) + gap * edge * 0.078);
    };
    for (let i = 0; i <= steps; i++) {
      const u = i / steps, a = (u - 0.5) * 3.04;
      const height = summit(u), h = radius * height;
      const flank = Math.sign(a - sun) * (summit(u + 0.018) - summit(u - 0.018));
      const face = smooth(-0.035, 0.082, flank);
      const sunlit = (1 - smooth(0, 0.61, Math.abs(a - sun))) * 0.66;
      const spur = Math.sign(a - sun) * smooth(0, 0.25, height) * Math.cos(a * 3.5) * 0.112 * (1 - smooth(1.3, 1.5, Math.abs(a)));
      for (let j = 0; j < rows; j++) {
        const t = j / (rows - 1);
        const d = a + spur * t + 0.004 * (b.rnd() - 0.5);
        const r = radius - t * 12;
        const y = j === rows - 1 ? -5 : h * (1 - t) * (j === 0 ? 1 : 0.8 + b.rnd() * 0.26);
        c.copy(shadow).lerp(lit, face * (1 - t) ** 2 * 0.63);
        if (layer === 0) c.lerp(snow, smooth(0.225, 0.256, y / radius) * (0.38 + 0.6 * face));
        c.lerp(haze, t * (0.94 - 0.17 * layer)).lerp(mist, sunlit);
        const index = b.vertex(r * Math.sin(d), y, r * Math.cos(d), c);
        if (i > 0 && j > 0) b.quad(index - rows - 1, index - 1, index, index - rows);
      }
    }
    // A fine treeline breaks up the near ridge against the haze.
    if (layer === 2) {
      for (let i = 0; i < 600; i++) {
        const u = (i + b.rnd()) / 600, a = (u - 0.5) * 3.04;
        const k = Math.floor(u * steps), t = u * steps - k;
        const h = (summit(k / steps) * (1 - t) + summit((k + 1) / steps) * t) * radius;
        const x = radius * Math.sin(a), z = radius * Math.cos(a);
        const w = 0.08 + b.rnd() * 0.15;
        c.copy(shadow).lerp(mist, 0.12 + 0.63 * (1 - smooth(0, 0.61, Math.abs(a - sun))));
        const dx = w * Math.cos(a), dz = -w * Math.sin(a);
        b.tri(b.vertex(x - dx, h - 1.1, z - dz, c), b.vertex(x + dx, h - 1.1, z + dz, c),
          b.vertex(x, h + 0.25 + 0.86 * b.rnd(), z, c));
      }
    }
  }
}

/** Fir trees. The high points of each irregular skirt catch the bronze morning rim. */
function forest(b: Land, floor: Height): void {
  const bark = new THREE.Color(0x392b2b), shade = new THREE.Color(0x123138), gold = new THREE.Color(0xd29846);
  const haze = new THREE.Color(0xa49991), c = new THREE.Color();
  function fir(x: number, z: number, h: number, detail: boolean): void {
    const y = floor(z, x) - 0.14, r = h * 0.019, xLean = (b.rnd() - 0.5) * 0.14 * h;
    const mist = smooth(14, 50, Math.hypot(x, z)) * 0.57;
    c.copy(bark).lerp(haze, mist);
    b.tri(b.vertex(x - r, y, z, c), b.vertex(x + r, y, z, c), b.vertex(x + xLean, y + h, z, c));
    b.tri(b.vertex(x, y, z - r, c), b.vertex(x, y, z + r, c), b.vertex(x + xLean, y + h, z, c));
    const tiers = detail ? 16 : 6, sides = detail ? 20 : 6;
    const width = h * (0.126 + b.rnd() * 0.087);
    const green = new THREE.Color().setHex(b.rnd() < 0.5 ? 0x496337 : 0x315449);
    for (let j = 0; j < tiers; j++) {
      const t = j / tiers, top = 0.32 + 0.68 * (j + 1) / tiers;
      const w = width * (1 - 0.9 * t) * (0.7 + b.rnd() * 0.34);
      c.copy(green).lerp(gold, 0.09 + 0.17 * t).lerp(haze, mist);
      const apex = b.vertex(x + top * xLean, y + h * top, z, c, 0.04 * t);
      for (let k = 0; k < sides; k++) {
        const a = (k + j * 0.3) * Math.PI * 2 / sides;
        const reach = w * (0.84 + b.rnd() * 0.5 - 0.57 * (k % 2));
        const f = 0.1 + t * 0.82 + (0.14 - 0.1 * t) * b.rnd();
        const dx = Math.cos(a), dz = Math.sin(a);
        c.copy(shade).lerp(green, t * 0.4 + b.rnd() * 0.4).lerp(gold, Math.max(0, dz - dx * Math.sign(x) * 0.4) * 0.74).lerp(haze, mist);
        b.vertex(x + xLean * f + reach * dx, y + h * f, z + reach * dz, c, 0.04 * t);
        b.tri(apex, apex + 1 + k, apex + 1 + ((k + 1) % sides));
      }
    }
  }
  for (let i = 0; i < 170; i++) {
    const a = (b.rnd() - 0.5) * 2.42;
    if (Math.abs(a + 0.19) < 0.23) continue;
    const radius = 27 + b.rnd() * 8;
    fir(radius * Math.sin(a), radius * Math.cos(a), 1.15 + b.rnd() * 4.6, false);
  }
  // Leave both the breadth of the landing (including the house) and the walkers' lanes clear.
  for (const [x, z, h] of [[11, 19, 7.9], [8.5, 21, 4.6], [17.8, 18.5, 9.7], [-18.5, 21, 7], [-16, 22, 5.3], [-12.5, 24, 4]]) {
    fir(x, z, h, true);
  }
}

/** Tufts, seed heads and splashes of wildflowers. Worn short down the middle of the landing. */
function meadow(b: Land, floor: Height): void {
  const deep = new THREE.Color(0x244126), green = new THREE.Color(0x75a439), gold = new THREE.Color(0xf9de83);
  const petals = [0xfff4dc, 0xffcc39, 0xed443d, 0xfff2cf, 0x9582eb].map((p) => new THREE.Color(p));
  const tip = new THREE.Color();
  for (let i = 0; i < 3020; i++) {
    const z = 0.45 + 27 * b.rnd() ** 1.3, x = (b.rnd() - 0.5) * (10 + z * 1.4);
    const path = smooth(0.74, 2.55, Math.abs(x + Math.sin(z * 0.47) * 0.49));
    const patch = fbm(x / 40, z / 40, 12, 12, 3, 72);
    const scale = (0.19 + 0.81 * path) * (0.44 + patch * 1.3);
    const h = (0.12 + 0.25 * b.rnd()) * scale;
    const y = floor(z, x) - 0.015;
    tip.copy(green).lerp(gold, (0.21 + 0.66 * patch) * b.rnd());
    for (let j = 0; j < 5; j++) {
      const px = x + b.rnd() * 0.3, pz = z + b.rnd() * 0.3, w = 0.016 + h * 0.07;
      const a = b.rnd() * 6.28, dx = w * Math.cos(a), dz = w * Math.sin(a);
      const bend = (b.rnd() - 0.3) * h;
      b.tri(b.vertex(px - dx, y, pz - dz, deep), b.vertex(px + dx, y, pz + dz, deep),
        b.vertex(px + bend, y + h * (0.47 + 0.66 * b.rnd()), pz + 0.1, tip, h * 0.38));
    }
    if (path < 0.4 || patch < 0.56 || b.rnd() > 0.54) continue;
    const top = y + h * 1.33, sway = h * 0.38, r = 0.025 + h * 0.059;
    const petal = petals[Math.floor(fbm(x / 30, z / 30, 11, 11, 3, 42) * petals.length)];
    b.quad(b.vertex(x - 0.009, y, z, deep), b.vertex(x + 0.009, y, z, deep),
      b.vertex(x + 0.006, top, z, green, sway), b.vertex(x - 0.006, top, z, green, sway));
    const core = b.vertex(x, top, z, gold, sway);
    for (let p = 0; p < 10; p++) {
      const a = p * Math.PI / 5, reach = p % 2 === 0 ? r : 0.55 * r;
      b.vertex(x + reach * Math.cos(a), top + reach * (0.35 + Math.sin(a) * 0.68), z + reach * Math.sin(a), petal, sway);
      b.tri(core, core + 1 + p, core + 1 + ((p + 1) % 10));
    }
  }
}

/** The first living things in the open sky. Each gull has a phase shared by both wings. */
function flock(b: Land): void {
  const wing = new THREE.Color(0x4f4250);
  for (let i = 0; i < 11; i++) {
    const x = 3 + i * 1.17, y = 12.1 + 0.4 * Math.abs(i - 4) + b.rnd() * 1.6, z = 42 + b.rnd() * 6;
    const phase = i + 1, span = 0.38 + b.rnd() * 0.29;
    const body = b.vertex(x, y, z, wing, 0, phase);
    for (const s of [-1, 1]) {
      const joint = b.vertex(x + span * 0.45 * s, y + 0.17, z, wing, 0.14, phase);
      const elbow = b.vertex(x + span * 0.43 * s, y + 0.07, z + 0.1, wing, 0.14, phase);
      const tip = b.vertex(x + span * s, y + 0.09, z + 0.15, wing, 0.34, phase);
      b.tri(body, joint, elbow);
      b.tri(elbow, joint, tip);
    }
  }
}

export function dawnLandscape(floor: Height, sun: number): THREE.Mesh {
  const b = new Land();
  ranges(b, sun);
  forest(b, floor);
  meadow(b, floor);
  flock(b);
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, vertexColors: true, uniforms: { uTime: WIND.uTime },
    vertexShader: /* glsl */ `
      uniform float uTime;
      attribute vec2 aMotion;
      varying vec3 tint;
      ${WIND_GLSL}
      void main() {
        vec3 p = position;
        if (aMotion.y > 0.) {
          float flight = uTime * 0.11;
          p.x += 15. * sin(flight);
          p.y += aMotion.x * sin(6. * uTime + aMotion.y) + 1.3 * cos(flight + aMotion.y * .2);
          p.z += 6. * cos(flight);
        } else if (aMotion.x > 0.) {
          p.x += windAt(p) * aMotion.x;
        }
        tint = color;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 tint;
      ${DISPLAY_HELD_GLSL}
      void main() {
        gl_FragColor = vec4(displayHeld(tint), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(b.geometry(), mat);
  mesh.name = 'dawnLandscape';
  return mesh;
}

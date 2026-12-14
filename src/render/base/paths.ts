import * as THREE from 'three';
import { BASE_PATHS, BASE_PROPS, footprint, type BaseBox } from '../../core/baseLayout';
import { PLACE_SLOTS } from '../../people/places';
import { FIRE_CLEAR } from '../gfx/paint/baseMask';
import { noise3 } from '../gfx/paint/noise';
import { sessionSurfaces, type Surfaces } from '../gfx/surfaces';
import { LOG_LENGTH, fireSeat } from './yard';
import { yardBounce } from './yardLight';

// The yard's worn paths and its dirt plots (the mockup's buildGround ribbons): one flat mesh of `dirt` just over the
// ground, its edges soft and ragged from `pathedge` on a second UV set, so the grass meets dirt, not a ruled line. A
// ribbon for each path (BASE_PATHS), and a plot under each field and the herb bed (P2: today's soil there), the pen and
// the fire's ring of trodden earth, where the yard's mask grows no grass. One draw, casting nothing.

/**
 * A ribbon runs this far past its path's sides, so its soft edge reaches under the first blades: the yard's mask grows
 * none for 0.4 m or so round a path, and none where its texel is bare (grownShare), and without it a strip of bare ground
 * showed between the dirt and the grass.
 */
export const PATH_OUT = 0.8;
/**
 * How wide every soft edge is, in metres: over it `pathedge`'s v runs from 0 (the outer edge) to its middle, ½, where it is
 * whole whatever its noise. The same on every path and plot, so a cross path's edge is a spur's, not four times as broad.
 */
export const EDGE_BAND = 1;
/** A plot's dirt runs this far past its footprint: whole over the footprint, ragged beyond it. */
const PLOT_OUT = PATH_OUT + EDGE_BAND;
/**
 * The fire's ring of trodden earth runs this far past where the yard's mask grows no grass round it (baseMask's
 * FIRE_CLEAR): the first blades stand up to a texel's diagonal further out (0.88 m), where their texel no longer reaches
 * that circle, and without it a ring of bare ground showed between the dirt and the grass, as it did along the paths.
 */
export const FIRE_OUT = 0.9;
/** The fire's ring: whole to EDGE_BAND short of this, ragged from there out, under the first blades. */
export const FIRE_RING = FIRE_CLEAR + FIRE_OUT;
/** Segments in each quarter turn of a plot's corner. */
const CORNER_SEGS = 8;
/** Just over the ground, as today's paths lie. */
const LIFT = 0.006;

/** A path's dirt: its path's box grown PATH_OUT across, and `along` its longer axis. */
export interface Ribbon {
  readonly box: BaseBox;
  readonly along: 'x' | 'z';
}

/**
 * The ribbon of BASE_PATHS[i]. A cross path (the first two) runs gate to gate and no further. A spur runs EDGE_BAND on
 * into the cross path at its inner end, so its square end lies under the cross path's whole dirt, and PATH_OUT under its
 * door at the other.
 */
function ribbonOf(b: BaseBox, i: number): Ribbon {
  const along = b.maxX - b.minX > b.maxZ - b.minZ ? 'x' : 'z';
  const [lo, hi] = along === 'x' ? [b.minX, b.maxX] : [b.minZ, b.maxZ];
  const cross = i < 2, innerLo = Math.abs(lo) < Math.abs(hi);
  const l0 = cross ? lo : lo - (innerLo ? EDGE_BAND : PATH_OUT), l1 = cross ? hi : hi + (innerLo ? PATH_OUT : EDGE_BAND);
  return along === 'x'
    ? { along, box: { minX: l0, maxX: l1, minZ: b.minZ - PATH_OUT, maxZ: b.maxZ + PATH_OUT } }
    : { along, box: { minX: b.minX - PATH_OUT, maxX: b.maxX + PATH_OUT, minZ: l0, maxZ: l1 } };
}

/** The paths' ribbons, in BASE_PATHS order. */
export const RIBBONS: readonly Ribbon[] = BASE_PATHS.map(ribbonOf);

/** A dirt plot: everything within `out` m of `core` (a box, or a point), its last EDGE_BAND soft. */
export interface Plot {
  readonly id: string;
  readonly core: BaseBox;
  readonly out: number;
}

const fire = BASE_PROPS.find((p) => p.kind === 'campfire')!;

/** The plots: under each field and the herb bed (P2), the pen, and the fire's ring. */
export const PLOTS: readonly Plot[] = [
  ...BASE_PROPS.filter((p) => p.kind === 'field' || p.kind === 'herbBed' || p.kind === 'pen').map((p) => ({ id: p.id, core: footprint(p), out: PLOT_OUT })),
  { id: fire.id, core: { minX: fire.x, maxX: fire.x, minZ: fire.z, maxZ: fire.z }, out: FIRE_RING },
];

/** The dirt is laid in cells about this many metres a side, so each corner can take its own shade (dirtShade). */
const CELL = 1;

/**
 * How light the dirt lies at (x, z), within 0.84 to 1.16 of its texture and about 1 on the whole: patches some 6 m across
 * and smaller ones among them, so the texture's 2 m copy does not read as a checker down a long path.
 */
export function dirtShade(x: number, z: number): number {
  return 0.84 + 0.32 * (0.5 * noise3(x / 6, 0.5, z / 6, 11) + 0.5 * noise3(x / 1.6, 1.5, z / 1.6, 12));
}

/** The mesh's arrays, filled ribbon by ribbon and plot by plot. */
class Lay {
  readonly pos: number[] = [];
  readonly uv: number[] = [];
  readonly uv1: number[] = [];
  readonly colour: number[] = [];
  readonly index: number[] = [];

  /** A vertex at (x, z) on the ground: the dirt in metres (u east, v north), its shade, the edge's alpha at (u1, v1). */
  vertex(x: number, z: number, u1: number, v1: number, gain = 1, cool = 0): number {
    const shade = dirtShade(x, z) * gain;
    this.pos.push(x, 0, z);
    this.uv.push(x, -z);
    this.uv1.push(u1, v1);
    this.colour.push(shade * (1 - cool), shade, shade * (1 + cool));
    return this.pos.length / 3 - 1;
  }

  /** The triangle a, b, c, wound to face up. */
  triangle(a: number, b: number, c: number): void {
    const p = this.pos, ax = p[a * 3], az = p[a * 3 + 2];
    const up = (p[b * 3 + 2] - az) * (p[c * 3] - ax) - (p[b * 3] - ax) * (p[c * 3 + 2] - az);
    if (up >= 0) this.index.push(a, b, c);
    else this.index.push(a, c, b);
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.triangle(a, b, c);
    this.triangle(a, c, d);
  }

  /** A ribbon in cells: across, the soft band (v 0 to ½) at each side and whole between; along, u in metres. */
  ribbon({ box, along }: Ribbon): void {
    const [a0, a1] = along === 'x' ? [box.minZ, box.maxZ] : [box.minX, box.maxX];
    const [l0, l1] = along === 'x' ? [box.minX, box.maxX] : [box.minZ, box.maxZ];
    const cols: [number, number][] = [[a0, 0]];
    if (a1 - a0 > 2 * EDGE_BAND) {
      const m0 = a0 + EDGE_BAND, m1 = a1 - EDGE_BAND, n = Math.max(1, Math.round((m1 - m0) / CELL));
      for (let k = 0; k <= n; k++) cols.push([m0 + ((m1 - m0) * k) / n, 0.5]);
    }
    cols.push([a1, 1]);
    // Drier along the walked strip. The dirt catches moisture and shadow against the roots at either verge.
    // Only shift the edge noise on the outside row, leaving UV scale along the whole strip alone.
    const at = (l: number, a: number, v: number): number => {
      const edge = Math.abs((2 * a - a0 - a1) / (a1 - a0));
      const clump = noise3(l * 0.63, a, 0.2, 19);
      const damp = edge * edge * (0.55 + 0.45 * clump);
      const u = v === 0.5 ? l : l + 0.7 * (clump - 0.5);
      const gain = 1.04 - 0.38 * damp, cool = 0.12 * damp;
      return along === 'x' ? this.vertex(l, a, u, v, gain, cool) : this.vertex(a, l, u, v, gain, cool);
    };
    const rows = Math.max(1, Math.round((l1 - l0) / CELL));
    let was = cols.map(([a, v]) => at(l0, a, v));
    for (let r = 1; r <= rows; r++) {
      const l = l0 + ((l1 - l0) * r) / rows, now = cols.map(([a, v]) => at(l, a, v));
      for (let k = 0; k + 1 < cols.length; k++) this.quad(was[k], was[k + 1], now[k + 1], now[k]);
      was = now;
    }
  }

  /** Put the contact shadows in the dirt itself. Concentrate the vertices under the logs and the edge of the hearth. */
  fireside(band: BandStep[]): void {
    const seats = Array.from({ length: PLACE_SLOTS.campfire }, (_, i) => {
      const { x, z, turn } = fireSeat(i);
      return { x, z, c: Math.cos(turn), s: Math.sin(turn), r: Math.hypot(x - fire.x, z - fire.z) };
    });
    const inner = Math.min(...seats.map(p => p.r)), outer = Math.max(...seats.map(p => p.r));
    const centre = this.vertex(fire.x, fire.z, 0, 0.5, 0.21);
    let was: number[] | null = null;
    // Sample the soft edge at either side of the bark. A single sample per row of logs spreads its shadow
    // right across the 30 cm to the next ring of vertices, especially on the outside of the seats.
    const rings = [
      0.91, 1.26, inner - 0.27, inner - 0.125, inner, inner + 0.125, (inner + outer) / 2,
      outer - 0.125, outer, outer + 0.125, FIRE_RING - EDGE_BAND,
    ];
    for (const r of rings) {
      const now = band.map((b) => {
        // Duplicate the rim's inner row at constant UV. Interpolating its outer chart's 26 m of u across
        // the last 25 cm of dirt picks the coarsest alpha mip and exposes a ring of grass through the seats.
        if (r === FIRE_RING - EDGE_BAND) return this.vertex(b.x, b.z, 0, 0.5);
        const f = r / (FIRE_RING - EDGE_BAND);
        const x = fire.x + (b.x - fire.x) * f, z = fire.z + (b.z - fire.z) * f;
        // A soot-darkened fringe outside the hearth. Further out, a soft shadow for each log, tapering past the cuts.
        let light = r < 1 ? 0.18 + 0.14 * noise3(x * 4, z * 4, 1) : r < 1.5 ? 0.84 : 1;
        if (r >= inner - 0.27) for (const p of seats) {
          const dx = x - p.x, dz = z - p.z;
          const u = Math.max(0, Math.abs(dx * p.c - dz * p.s) - LOG_LENGTH * 0.46);
          // The underside of the octagonal log rests on a flat about 9.6 cm wide.
          const v = Math.max(0, Math.abs(dx * p.s + dz * p.c) - 0.048);
          const d2 = u * u + v * v;
          if (d2 < 0.12) light *= 1 - 0.8 * Math.exp(-d2 / 0.0125);
        }
        return this.vertex(x, z, 0, 0.5, light);
      });
      for (let i = 0; i + 1 < now.length; i++) {
        if (was) this.quad(was[i], now[i], now[i + 1], was[i + 1]);
        else this.triangle(centre, now[i], now[i + 1]);
      }
      was = now;
    }
  }

  /**
   * A plot: its band (bandOf), its outer edge v 0 and its inner ½; then its whole middle (v ½ wherever its u), in rings
   * about CELL × 2 apart from its rim in to its core's centre.
   */
  plot(plot: Plot): void {
    const band = bandOf(plot);
    const ring = band.map((b) => ({ inner: this.vertex(b.x, b.z, b.u, 0.5), outer: this.vertex(b.ox, b.oz, b.u, 0) }));
    for (let i = 0; i + 1 < ring.length; i++) this.quad(ring[i].inner, ring[i].outer, ring[i + 1].outer, ring[i + 1].inner);
    if (plot.id === fire.id) return this.fireside(band);
    const { core } = plot, cx = (core.minX + core.maxX) / 2, cz = (core.minZ + core.maxZ) / 2;
    const reach = Math.max(...band.map((b) => Math.hypot(b.x - cx, b.z - cz)));
    const rings = Math.max(1, Math.round(reach / (2 * CELL)));
    const centre = this.vertex(cx, cz, 0, 0.5);
    let was: number[] | null = null;
    for (let k = 1; k <= rings; k++) {
      const f = k / rings, now = band.map((b) => this.vertex(cx + (b.x - cx) * f, cz + (b.z - cz) * f, 0, 0.5));
      for (let i = 0; i + 1 < now.length; i++) {
        if (was) this.quad(was[i], now[i], now[i + 1], was[i + 1]);
        else this.triangle(centre, now[i], now[i + 1]);
      }
      was = now;
    }
  }
}

/** One step round a plot's band: its inner edge (x, z), its outer edge (ox, oz), and u there. */
export interface BandStep {
  readonly x: number;
  readonly z: number;
  readonly ox: number;
  readonly oz: number;
  readonly u: number;
}

/**
 * Round a plot's soft band, from out − EDGE_BAND of its core to `out`: at each corner a quarter turn of the core's outward
 * normal in equal steps, then straight on to the next corner (a point has no sides), back to where it began. Along
 * the band, u runs on in metres along its middle, round the corners too, and ends on a whole number of metres, as
 * `pathedge` repeats a copy a metre: so the band meets itself where it closes.
 */
export function bandOf({ id, core, out }: Plot): BandStep[] {
  const inner = out - EDGE_BAND, mid = (inner + out) / 2;
  const corners: [number, number][] = [[core.maxX, core.minZ], [core.maxX, core.maxZ], [core.minX, core.maxZ], [core.minX, core.minZ]];
  const round: [number, number, number, number][] = []; // the core's point and its outward normal
  const midOf = (r: readonly number[]): [number, number] => [r[0] + r[2] * mid, r[1] + r[3] * mid];
  const sameAs = (a: readonly number[], b?: readonly number[]): boolean => {
    if (b === undefined) return false;
    const [ax, az] = midOf(a), [bx, bz] = midOf(b);
    return Math.hypot(ax - bx, az - bz) < 1e-9;
  };
  // Three spokes per seat through the log's middle and near each end.
  const segments = id === fire.id ? Math.ceil(PLACE_SLOTS.campfire * 3 / 4) : CORNER_SEGS;
  corners.forEach(([cx, cz], k) => {
    for (let s = 0; s <= segments; s++) {
      const a = -Math.PI / 2 + (k + s / segments) * (Math.PI / 2), r = [cx, cz, Math.cos(a), Math.sin(a)] as [number, number, number, number];
      // A point (the fire's core): its corners' turns meet one another, and the last meets the first.
      if (sameAs(r, round.at(-1)) || (k === 3 && s === segments && sameAs(r, round[0]))) continue;
      round.push(r);
    }
  });
  round.push(round[0]);
  const along = [0];
  for (let i = 1; i < round.length; i++) {
    const [ax, az] = midOf(round[i - 1]), [bx, bz] = midOf(round[i]);
    along.push(along[i - 1] + Math.hypot(bx - ax, bz - az));
  }
  const length = along[along.length - 1], k = Math.max(1, Math.round(length)) / length;
  return round.map(([cx, cz, nx, nz], i) => ({ x: cx + nx * inner, z: cz + nz * inner, ox: cx + nx * out, oz: cz + nz * out, u: along[i] * k }));
}

/**
 * Keep the dirt's colour and relief together across every intersection. Turning both maps off the path axes
 * breaks the two-metre repeat down the sightline. Leave the soft edge on its own uv1 chart.
 */
const PATH_UV = /* glsl */ `
const mat2 pathTurn = mat2(0.94604, -0.32404, 0.32404, 0.94604);
vMapUv = pathTurn * vMapUv;
vNormalMapUv = pathTurn * vNormalMapUv;
`;

/**
 * The blue-red difference is the moisture tint painted into each ribbon's edges (zero on the plots).
 * Darker silt pockets catch the damp before the pale chips. Vary that line with three broad drifts in
 * world space, then carry the same wetness into the roughness. No new texture or varying.
 */
const PATH_DAMP = /* glsl */ `
vec3 pathPhase = vMapUv.x * vec3(0.29, 0.47, 1.71) + vMapUv.y * vec3(-0.17, 0.76, -0.57);
vec3 pathDrift = abs(2.0 * fract(pathPhase) - 1.0);
float pathHollow = dot(smoothstep(0.0, 1.0, pathDrift), vec3(0.36, 0.37, 0.27)) - 0.5;
float pathVerge = clamp(6.0 * (vColor.b - vColor.r), 0.0, 1.0);
float pathWet = smoothstep(0.08, 0.50, pathHollow + 0.52 * pathVerge + 3.4 * (0.116 - diffuseColor.g));
diffuseColor.rgb *= 1.04 - vec3(0.36, 0.32, 0.26) * pathWet;
`;

function after(src: string, chunk: string, code: string): string {
  if (!src.includes(chunk)) throw new Error(`the yard paths' shader patch found no ${chunk}`);
  return src.replace(chunk, chunk + '\n' + code);
}

/**
 * The yard's paths and plots, 'basePaths': one mesh at y 0.006, of `dirt` on UVs in world metres shaded in patches
 * (dirtShade, its vertex colours), its edges' alpha `pathedge` on uv1 (u along in metres, v across, clamped),
 * transparent, writing no depth, drawn over the ground by a polygon offset and before every other see-through thing
 * (renderOrder -1). It takes shadows and casts none.
 */
export function buildPaths(s: Surfaces = sessionSurfaces()): THREE.Mesh {
  const lay = new Lay();
  for (const r of RIBBONS) lay.ribbon(r);
  for (const p of PLOTS) lay.plot(p);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(lay.pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: lay.pos.length / 3 }, () => [0, 1, 0]).flat(), 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(lay.uv, 2));
  geo.setAttribute('uv1', new THREE.Float32BufferAttribute(lay.uv1, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(lay.colour, 3));
  geo.setIndex(lay.index);

  const dirt = s.set('dirt'), edge = s.set('pathedge');
  // The edge's alpha: on the second UV set, and clamped across, so a side's v never wraps round to the other side's.
  edge.map.wrapT = THREE.ClampToEdgeWrapping;
  edge.map.channel = 1;
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    map: dirt.map, normalMap: dirt.normalMap, roughness: dirt.rough, vertexColors: true, alphaMap: edge.map, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }));
  mesh.material.onBeforeCompile = (shader) => {
    shader.vertexShader = after(shader.vertexShader, '#include <begin_vertex>', PATH_UV);
    const frag = after(shader.fragmentShader, '#include <map_fragment>', PATH_DAMP);
    shader.fragmentShader = after(frag, '#include <roughnessmap_fragment>', 'roughnessFactor -= 0.46 * pathWet;');
    yardBounce(shader);
  };
  mesh.material.customProgramCacheKey = () => 'yardPaths';
  mesh.name = 'basePaths';
  // First of the see-through things: the fire's haze, smoke and sparks, drawn after it, lie over the dirt.
  mesh.renderOrder = -1;
  mesh.position.y = LIFT;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}

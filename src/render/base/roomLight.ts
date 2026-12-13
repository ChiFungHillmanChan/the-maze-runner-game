import * as THREE from 'three';
import { roomAt } from '../../core/baseLayout';
import { HOUSE_FORMS } from '../../core/houseForm';
import { HEARTHS, HEARTH_TOP, roomLights } from '../../core/houseRooms';
import { APERTURES, type InteriorShared } from './interior';
import generated from './irradiance.json';
import { CHANNELS, PROBE_GRIDS } from './pure/probeGrid';
import { frameOf } from './solid';

// The bake stores square-root encoded bytes (more precision in shadow). Decode once, then
// trilinear interpolation stays linear for the mesh builder and moving bodies alike.
const fields = new Map<string, Float32Array>();
const probes = PROBE_GRIDS.map(g => {
  const kind = g.p.kind;
  if (!fields.has(kind)) {
    const bytes = atob(generated[kind]);
    // Lift diffuse skylight in deep rooms while leaving the direct window spots alone.
    fields.set(kind, Float32Array.from(bytes, (c, i) =>
      Math.min(1, (c.charCodeAt(0) / 255) ** 2 * (i % CHANNELS < 3 ? 1.48 : 1))));
  }
  return fields.get(kind)!;
});
const inverse = PROBE_GRIDS.map(g => frameOf(g.p).invert());
const clamp = (x: number) => Math.min(1, Math.max(0, x));

/** Width of the firebox's stone side walls, in the same frame as the hearth mesh. */
export const CHEEK = { cookhouse: .3, chartHouse: .2 };
const mouths = PROBE_GRIDS.map(({ p }) => {
  if (p.kind !== 'cookhouse' && p.kind !== 'chartHouse') return null;
  const hearth = HEARTHS[p.kind], lamp = roomLights(p.id, p.kind).find(l => l.fire)!;
  const x = hearth.open < 0 ? hearth.x0 : hearth.x1;
  return {
    x, sign: hearth.open, depth: Math.abs(x - lamp.x), y: lamp.y,
    width: (hearth.z1 - hearth.z0) / 2 - CHEEK[p.kind],
    bottom: p.kind === 'cookhouse' ? HEARTH_TOP : .12, top: hearth.h - .24,
  };
});

/** Intersect the ray to the fire with its opening. The nearer the shadow falls to the
 * jambs, the sharper the edge. Inside, the lit faces of the firebox see the whole source. */
export function fireShare(h: number, p: THREE.Vector3): number {
  const m = mouths[h];
  if (!m) return 0;
  const t = m.depth / (m.depth + Math.max(0, (p.x - m.x) * m.sign));
  const y = m.y + (p.y - m.y) * t;
  const edge = Math.min(m.width - Math.abs(p.z * t), y - m.bottom, m.top - y);
  return smooth(.5 + (edge + .035) / (.06 + .4 * (1 - t)));
}

/** Indirect irradiance in the room's frame, in RGB triplets for sky, hearth and lamp. */
export function readBounce(h: number, x: number, y: number, z: number, out: Float32Array): void {
  const { ix, iz, top, nx, ny, nz } = PROBE_GRIDS[h], data = probes[h];
  const u = clamp(.5 + .5 * x / (ix - .18)) * (nx - 1), v = clamp((y - .18) / (top - .36)) * (ny - 1);
  const w = clamp(.5 + .5 * z / (iz - .18)) * (nz - 1);
  const i = Math.min(nx - 2, Math.floor(u)), j = Math.min(ny - 2, Math.floor(v)), k = Math.min(nz - 2, Math.floor(w));
  const a = u - i, b = v - j, c = w - k;
  const base = (i + nx * (j + ny * k)) * CHANNELS;
  out.fill(0);
  for (let t = 0; t < 8; t++) {
    const p = base + CHANNELS * ((t & 1) + nx * ((t >> 1 & 1) + ny * (t >> 2)));
    const weight = (t & 1 ? a : 1 - a) * (t & 2 ? b : 1 - b) * (t & 4 ? c : 1 - c);
    for (let d = 0; d < CHANNELS; d++) out[d] += weight * data[p + d];
  }
}

/** Diffuse skylight through the openings. A body samples the average across orientations.
 * Shells also keep the irradiance-weighted direction toward the openings, in house space.
 * Opposing windows cancel out in this vector, leaving their diffuse energy intact. */
export function skyShare(h: number, p: THREE.Vector3, n?: THREE.Vector3, direction?: THREE.Vector3): number {
  let sum = 0;
  direction?.set(0, 0, 0);
  for (const o of PROBE_GRIDS[h].openings) {
    const x = o.x - p.x, y = o.y - p.y, z = o.z - p.z, area = o.w * o.h * (o.door ? .5 : 1);
    const depth = -x * o.nx - z * o.nz;
    let pool = 0;
    if (!o.door && y > 0 && n && n.y > 0) {
      const across = x * o.nz - z * o.nx + .32 * depth, offset = depth - 1.45 * y;
      pool = n.y * .43 * Math.exp(-across * across / (.32 + .2 * area) - offset * offset / 2.5);
    }
    const r2 = x * x + y * y + z * z, inv = 1 / Math.sqrt(Math.max(.001, r2));
    const facing = n ? .28 + .72 * Math.max(0, (n.x * x + n.y * y + n.z * z) * inv) : .5;
    const weight = pool + area * (.25 + .75 * Math.max(0, depth * inv)) * facing / (r2 + 1.2);
    sum += weight;
    if (direction) {
      direction.x += x * inv * weight;
      direction.y += y * inv * weight;
      direction.z += z * inv * weight;
    }
  }
  const share = 1 - Math.exp(-2.4 * sum);
  if (direction && sum > 0) direction.multiplyScalar(share / sum);
  return share;
}

function smooth(t: number): number {
  const x = clamp(t);
  return x * x * (3 - 2 * x);
}

/** Same opening projection as the shader, softened over a body's width. */
function sunShare(s: InteriorShared, h: number, x: number, y: number, z: number): number {
  if (!s.uDetail.value || s.uSunCol.value.r <= .001) return 0;
  const sun = s.uSun.value;
  let share = 0;
  for (let k = 0; k < PROBE_GRIDS[h].openings.length; k++) {
    const index = h * APERTURES + k, face = s.uFace.value[index], pane = s.uPane.value[index];
    const incidence = -sun.x * face.x - sun.z * face.y;
    if (!face.w || incidence <= .12) continue;
    const dx = x - pane.x, dz = z - pane.z, t = (dx * face.x + dz * face.y) / incidence;
    const u = face.y * (dx + sun.x * t) - face.x * (dz + sun.z * t);
    const border = Math.min(pane.w - Math.abs(u), face.z - Math.abs(y - pane.y + sun.y * t));
    share += face.w * smooth((incidence - .12) / .3) * smooth(.5 + border / .55);
  }
  return share;
}

const point = new THREE.Vector3();
const light = new Float32Array(CHANNELS);

/** Incident light at chest height for moving people. Blend smoothly into outdoor light at the threshold. */
export function sampleRoomLight(s: InteriorShared, x: number, y: number, z: number, out: THREE.Color): number {
  const h = roomAt(x, z);
  out.setRGB(0, 0, 0);
  if (h < 0 || y < 0 || y > PROBE_GRIDS[h].top) return 0;
  const g = PROBE_GRIDS[h], p = point.set(x, y, z).applyMatrix4(inverse[h]);
  readBounce(h, p.x, p.y, p.z, light);
  const day = skyShare(h, p), sky = s.uDayCol.value;
  const fire = s.uLamp.value[2 * h], lamp = s.uLamp.value[2 * h + 1], warm = s.uWarm.value;
  const direct = .52 * (fireShare(h, p) * fire.w / (1 + .55 * distance2(fire, x, y, z)) + lamp.w / (1 + .55 * distance2(lamp, x, y, z)));
  out.setRGB(
    sky.r * (.78 * day + light[0]) + warm.r * (direct + fire.w * light[3] + lamp.w * light[6]),
    sky.g * (.96 * day + light[1]) + warm.g * (direct + fire.w * light[4] + lamp.w * light[7]),
    sky.b * (1.2 * day + light[2]) + warm.b * (direct + fire.w * light[5] + lamp.w * light[8]),
  );
  // The body shader retains direct scene lights. Only the diffuse part of the sunspot belongs here.
  const sun = .15 * sunShare(s, h, x, y, z), radiance = s.uSunCol.value;
  out.r += sun * radiance.r;
  out.g += sun * radiance.g;
  out.b += sun * radiance.b;
  const fromDoor = Math.max(0, Math.abs(p.x) - HOUSE_FORMS[g.p.kind].door.w / 2);
  return smooth(Math.max((g.iz - p.z) / .75, fromDoor / .3));
}

function distance2(l: THREE.Vector4, x: number, y: number, z: number): number {
  return (l.x - x) ** 2 + (l.y - y) ** 2 + (l.z - z) ** 2;
}

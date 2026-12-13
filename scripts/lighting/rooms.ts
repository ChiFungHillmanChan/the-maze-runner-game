import { FLOOR_Y, HOUSE_FORMS, outerHalf, type WalkInKind } from '../../src/core/houseForm';
import { HEARTHS, HEARTH_TOP, isSolidFurniture, itemBox, roomItems, roomLights } from '../../src/core/houseRooms';
import { CHANNELS, PROBE_GRIDS, type ProbeGrid } from '../../src/render/base/pure/probeGrid';

// Diffuse radiosity, in metres in a house's frame. The offline solver only sees structural
// geometry, the big furniture and the hearth. Swapping in detailed models cannot change the bake.
type Point = { x: number; y: number; z: number };
type Patch = Point & { nx: number; ny: number; nz: number; area: number; rgb: number[] };
type Box = { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number };
const LIME = [.67, .61, .50], WOOD = [.32, .19, .11], STONE = [.38, .33, .29];

function surfaces({ p, ix, iz, top, openings }: ProbeGrid) {
  const f = HOUSE_FORMS[p.kind], slope = f.rise / outerHalf(p.w, p.d).D;
  const patches: Patch[] = [], blockers: Box[] = [];
  const face = (w: number, h: number, place: (u: number, v: number, area: number) => void) => {
    const a = Math.ceil(w / .86), b = Math.ceil(h / .86);
    for (let i = 0; i < a; i++) for (let j = 0; j < b; j++)
      place((i + .5) * w / a, (j + .5) * h / b, w * h / (a * b));
  };
  const flat = (b: Box, rgb: number[]) => face(b.x1 - b.x0, b.z1 - b.z0, (u, v, area) =>
    patches.push({ x: b.x0 + u, y: b.y1 + .005, z: b.z0 + v, nx: 0, ny: 1, nz: 0, area, rgb }));
  flat({ x0: -ix, x1: ix, z0: -iz, z1: iz, y0: 0, y1: FLOOR_Y }, f.floor === 'planks' ? WOOD : STONE);
  const len = Math.hypot(1, slope);
  for (const sign of [-1, 1]) {
    face(2 * ix, iz, (u, v, area) => patches.push({
      x: u - ix, y: top + (iz - v) * slope, z: sign * v,
      nx: 0, ny: -1 / len, nz: -sign * slope / len, area: area * len, rgb: WOOD,
    }));
    for (const end of [true, false]) face(2 * (end ? iz : ix), top + (end ? slope * iz : 0), (u, y, area) => {
      const x = end ? sign * ix : u - ix, z = end ? u - iz : sign * iz;
      if (y > top + (iz - Math.abs(z)) * slope) return;
      if (openings.some(o => Math.abs(x - o.x) < o.w / 2 && Math.abs(z - o.z) < o.w / 2 && Math.abs(y - o.y) < o.h / 2)) return;
      patches.push({ x, y, z, nx: end ? -sign : 0, ny: 0, nz: end ? 0 : -sign, area, rgb: LIME });
    });
  }
  for (const i of roomItems(p.id, p.kind)) {
    if (!isSolidFurniture(i.kind)) continue;
    const slab = ['tableLong', 'tableSmall', 'bench', 'workbench', 'writingDesk'].includes(i.kind);
    const y1 = i.y + i.size[2], b = { ...itemBox(i), y0: slab ? y1 - .1 : i.y, y1 };
    blockers.push(b);
    flat(b, WOOD);
  }
  if (p.kind === 'cookhouse' || p.kind === 'chartHouse') {
    const h = HEARTHS[p.kind], y1 = p.kind === 'cookhouse' ? HEARTH_TOP : .12;
    const slab = { ...h, x0: Math.min(h.slab, h.x0), x1: Math.max(h.slab, h.x1), y0: 0, y1 };
    flat(slab, STONE);
    blockers.push(slab);
    const cheek = p.kind === 'cookhouse' ? .3 : .2;
    blockers.push({ ...h, y0: y1, y1: h.h, z0: h.z1 - cheek }, { ...h, y0: y1, y1: h.h, z1: h.z0 + cheek });
    blockers.push({ ...h, y0: h.h - .2, y1: top + iz * slope });
    const mouth = h.open < 0 ? h.x0 : h.x1;
    face(h.z1 - h.z0, top - h.h, (u, v, area) =>
      patches.push({ x: mouth + h.open * .01, y: h.h + v, z: h.z0 + u, nx: h.open, ny: 0, nz: 0, area, rgb: STONE }));
  }
  return { patches, blockers };
}

/** Segment against the solid parts of a room. Bias the ends so patches don't shade themselves. */
function visible(a: Point, b: Point, boxes: Box[]): boolean {
  const rx = 1 / (b.x - a.x || 1e-9), ry = 1 / (b.y - a.y || 1e-9), rz = 1 / (b.z - a.z || 1e-9);
  for (const box of boxes) {
    const x0 = (box.x0 - a.x) * rx, x1 = (box.x1 - a.x) * rx;
    const y0 = (box.y0 - a.y) * ry, y1 = (box.y1 - a.y) * ry;
    const z0 = (box.z0 - a.z) * rz, z1 = (box.z1 - a.z) * rz;
    if (Math.max(.001, Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1))
      < Math.min(.999, Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1))) return false;
  }
  return true;
}

function solve(grid: ProbeGrid, reflections: number): string {
  const { p, ix, iz, top, nx, ny, nz } = grid;
  const { patches, blockers } = surfaces(grid), lights = roomLights(p.id, p.kind);
  const n = patches.length, transfer = new Float64Array(n * n);
  let flux = new Float64Array(n * CHANNELS);
  // First hit from each source and pairwise diffuse view factors. A finite patch
  // subtends at most a hemisphere, even if its neighbour is very close.
  patches.forEach((a, i) => {
    const incident = (b: Point, opening?: ProbeGrid['openings'][number]) => {
      const x = b.x - a.x, y = b.y - a.y, z = b.z - a.z, r2 = x * x + y * y + z * z;
      const cos = (a.nx * x + a.ny * y + a.nz * z) / Math.sqrt(r2 + 1e-5);
      if (cos <= 0 || !visible(a, b, blockers)) return 0;
      if (!opening) return cos / (1 + .55 * r2);
      const seen = Math.max(0, -opening.nx * x - opening.nz * z) / Math.sqrt(r2 + 1e-5);
      return 4.1 * (opening.door ? .5 : 1) * opening.w * opening.h * seen * cos / (r2 + .65);
    };
    const day = grid.openings.reduce((v, o) => v + incident(o, o), 0);
    for (let k = 0; k < 3; k++) flux[i * CHANNELS + k] = day * a.rgb[k];
    for (const l of lights) {
      const power = incident(l);
      for (let k = 0; k < 3; k++) flux[i * CHANNELS + (l.fire ? 3 : 6) + k] = power * a.rgb[k];
    }
    for (let j = 0; j < i; j++) {
      const b = patches[j], x = b.x - a.x, y = b.y - a.y, z = b.z - a.z;
      const ca = a.nx * x + a.ny * y + a.nz * z, cb = -(b.nx * x + b.ny * y + b.nz * z);
      if (ca <= 0 || cb <= 0 || !visible(a, b, blockers)) continue;
      const r2 = x * x + y * y + z * z;
      const f = ca * cb / (r2 * (Math.PI * r2 + Math.max(a.area, b.area)));
      transfer[i * n + j] = f * b.area;
      transfer[j * n + i] = f * a.area;
    }
  });
  const total = flux.slice();
  for (let bounce = 1; bounce < reflections; bounce++) {
    const next = new Float64Array(flux.length);
    patches.forEach((a, i) => {
      for (let j = 0; j < n; j++) {
        const factor = transfer[i * n + j];
        if (factor > 0) for (let k = 0; k < CHANNELS; k++) next[i * CHANNELS + k] += factor * flux[j * CHANNELS + k];
      }
      for (let k = 0; k < CHANNELS; k++) total[i * CHANNELS + k] += next[i * CHANNELS + k] *= a.rgb[k % 3];
    });
    flux = next;
  }
  // Omnidirectional probes, inset from the envelope. Move a probe buried in furniture
  // to a free side so it can't inject a black point into the interpolated field.
  const data = Buffer.alloc(nx * ny * nz * CHANNELS);
  let at = 0;
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    const q = { x: (2 * x / (nx - 1) - 1) * (ix - .18), y: .18 + y / (ny - 1) * (top - .36), z: (2 * z / (nz - 1) - 1) * (iz - .18) };
    for (const b of blockers) {
      if (q.x < b.x0 || q.x > b.x1 || q.z < b.z0 || q.z > b.z1 || q.y < b.y0 || q.y > b.y1) continue;
      if (b.y1 < top) q.y = b.y1 + .06;
      else q.x = q.x < 0 ? b.x1 + .06 : b.x0 - .06;
    }
    const sum = new Float64Array(CHANNELS);
    let weight = 0;
    patches.forEach((a, i) => {
      const dx = q.x - a.x, dy = q.y - a.y, dz = q.z - a.z, r2 = dx * dx + dy * dy + dz * dz;
      const facing = a.nx * dx + a.ny * dy + a.nz * dz;
      if (facing <= 0 || !visible(a, q, blockers)) return;
      const angle = facing * a.area / (Math.sqrt(r2) * (r2 + .25 * a.area));
      weight += angle;
      for (let k = 0; k < CHANNELS; k++) sum[k] += angle * total[i * CHANNELS + k];
    });
    if (weight === 0) throw new Error(`No visible surfaces from probe in ${p.kind}`);
    for (const c of sum) data[at++] = Math.round(255 * Math.sqrt(Math.min(1, c / Math.max(weight, 1))));
  }
  return data.toString('base64');
}

export function bakeIrradiance(reflections = 3): Record<WalkInKind, string> {
  const result = {} as Record<WalkInKind, string>;
  for (const g of PROBE_GRIDS) result[g.p.kind] ??= solve(g, reflections);
  return result;
}

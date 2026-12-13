import { N, CELL_COUNT, V_EDGES, type Walls } from '../../../core/grid';

// Each row of the light field is one cell wide. RGBA packs four corner samples, so the shader needs
// one nearest read, and interpolates within the current room. Filtering never leaks through a solid wall.
// Bits match WALL_BITS in layout.ts. Open sky is approximated with four horizon distances, then two
// diffuse transfers through open edges. Walls reflect a fraction back into the cell.
const offsets = [-N, 1, N, -1];
const BOUNCES = 2;
const RANGE = 4;

export function wallMask(c: number, edges: Walls): number {
  const x = c % N, z = Math.floor(c / N), west = c - z - 1;
  return (z === 0 || edges[V_EDGES + c - N] ? 1 : 0) |
    (x === N - 1 || edges[west + 1] ? 2 : 0) |
    (z === N - 1 || edges[V_EDGES + c] ? 4 : 0) |
    (x === 0 || edges[west] ? 8 : 0);
}

function horizon(mask: Uint8Array, c: number): number {
  let sum = 0;
  for (let d = 0; d < 4; d++) {
    const bit = 1 << d;
    let j = c;
    for (let k = 1; k <= RANGE && !(mask[j] & bit); k++, j += offsets[d]) sum += 1 / k;
  }
  return Math.min(1, sum * 0.155);
}

// Cells meeting a corner share a value exactly when connected at that corner. Include the far side of
// a bend only if the diagonal cell can be reached, even if it takes three open sides to get there.
function corner(v: Float32Array, m: Uint8Array, c: number, x: number, z: number): number {
  const a = x === 1 ? 2 : 8, b = z === N ? 4 : 1;
  const openX = !(m[c] & a), openZ = !(m[c] & b);
  const crossX = openX && !(m[c + x] & b), crossZ = openZ && !(m[c + z] & a);
  let total = v[c], count = 1;
  if (openX || (crossZ && !(m[c + x] & b))) { total += v[c + x]; count++; }
  if (openZ || (crossX && !(m[c + z] & a))) { total += v[c + z]; count++; }
  if (crossX || crossZ) { total += v[c + x + z]; count++; }
  return Math.round(total * 255 / count);
}

export class IrradianceGrid {
  readonly bytes = new Uint8Array(CELL_COUNT * 4);
  readonly mask = new Uint8Array(CELL_COUNT);
  private readonly steps = Array.from({ length: BOUNCES + 1 }, () => new Float32Array(CELL_COUNT));
  private readonly dirty = new Uint8Array(CELL_COUNT);
  private readonly queue = new Uint16Array(CELL_COUNT);
  private size = 0;
  private valid = false;

  private mark(c: number): void {
    if (this.dirty[c]) return;
    this.dirty[c] = 1;
    this.queue[this.size++] = c;
  }

  rebuild(walls: Walls): void {
    this.valid = false;
    this.update(walls);
  }

  // On a door/shift event, recompute only the changed neighbourhood. No work on ordinary animation
  // frames. WebGPU's optional higher angular resolution result replaces just the sky term.
  update(walls: Walls, sky?: Float32Array): boolean {
    for (let c = 0; c < CELL_COUNT; c++) {
      const bits = wallMask(c, walls);
      if (bits === this.mask[c] && this.valid && !sky) continue;
      this.mask[c] = bits;
      if (!this.valid || sky) { this.mark(c); continue; }
      const x = c % N;
      for (let z = Math.max(0, c - x - (RANGE + BOUNCES + 2) * N);
        z < CELL_COUNT && z <= c - x + (RANGE + BOUNCES + 2) * N; z += N) {
        for (let i = Math.max(0, x - RANGE - BOUNCES - 2); i <= Math.min(N - 1, x + RANGE + BOUNCES + 2); i++)
          this.mark(z + i);
      }
    }
    if (!this.size) return false;
    this.valid = true;
    for (let i = 0; i < this.size; i++) {
      const c = this.queue[i], base = horizon(this.mask, c);
      this.steps[0][c] = sky ? base * 0.52 + sky[c] * 0.48 : base;
    }
    for (let k = 1; k <= BOUNCES; k++) {
      const prev = this.steps[k - 1], next = this.steps[k];
      for (let i = 0; i < this.size; i++) {
        const c = this.queue[i], bits = this.mask[c];
        let sum = 0;
        for (let d = 0; d < 4; d++) sum += bits & (1 << d) ? prev[c] * 0.55 : prev[c + offsets[d]];
        next[c] = 0.56 * this.steps[0][c] + 0.11 * sum;
      }
    }
    const v = this.steps[BOUNCES], mask = this.mask, bytes = this.bytes;
    for (let i = 0; i < this.size; i++) {
      const c = this.queue[i];
      bytes[4*c] = corner(v, mask, c, -1, -N);
      bytes[4*c+1] = corner(v, mask, c, 1, -N);
      bytes[4*c+2] = corner(v, mask, c, -1, N);
      bytes[4*c+3] = corner(v, mask, c, 1, N);
      this.dirty[c] = 0;
    }
    this.size = 0;
    return true;
  }
}

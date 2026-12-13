import { DataTexture, RedFormat, RGBAFormat, UnsignedByteType } from 'three';
import { N, worldToCell, toGrid, type Walls } from '../../core/grid';
import { IrradianceGrid } from './pure/irradiance';
import { PavingContacts } from './pavingContacts';

// Even prior to the first world update (look page and Auto) a neutral field is bound. The baseline is
// always computed synchronously. A failed or stale optional compute bake cannot block a frame or a save.
export class MazeLightField {
  /** Fraction of the first metre of the inner walls above the flags during No Walls. */
  readonly wallFoot = { value: 1 };
  readonly grid = new IrradianceGrid();
  readonly texture = new DataTexture(this.grid.bytes, N, N, RGBAFormat, UnsignedByteType);
  // One byte per cell for the floor reflection. Includes moving barriers, unlike the static layout map.
  readonly wallMask = new DataTexture(this.grid.mask, N, N, RedFormat, UnsignedByteType);
  private last: Walls | null = null;
  private pending = false;
  private revision = 0;
  private closed = false;
  private gpu?: GPU;
  private failed = false;
  private job?: import('./gpuHorizon').HorizonJob;
  private paving?: PavingContacts;

  /** A recess or a stand-alone wall shares this light model without a floor. */
  get contacts(): PavingContacts {
    return this.paving ??= new PavingContacts();
  }

  constructor() {
    this.grid.bytes.fill(128);
    this.texture.needsUpdate = true;
    this.wallMask.needsUpdate = true;
  }

  update(walls: Walls): void {
    if (this.closed || this.last === walls) return;
    this.last = walls;
    if (!this.grid.update(walls)) return;
    this.texture.needsUpdate = true;
    this.wallMask.needsUpdate = true;
    this.revision++;
    if (this.gpu) void this.refine();
  }

  enableCompute(gpu: GPU | undefined): void {
    if (this.closed || this.gpu === gpu) return;
    this.gpu = gpu;
    this.failed = false;
    this.revision++;
    if (gpu) {
      if (this.last) void this.refine();
    } else this.reset();
  }

  private reset(): void {
    this.job?.dispose();
    this.job = undefined;
    if (this.last) {
      this.grid.rebuild(this.last);
      this.texture.needsUpdate = true;
    }
  }

  private async refine(): Promise<void> {
    if (!this.gpu || this.pending || this.closed || this.failed || !this.last) return;
    this.pending = true;
    const version = this.revision;
    try {
      if (!this.job) {
        const { createHorizon } = await import('./gpuHorizon');
        if (this.closed || version !== this.revision) return;
        const job = await createHorizon(this.gpu);
        if (this.closed || version !== this.revision) return job.dispose();
        this.job = job;
      }
      const sky = await this.job.bake(this.grid.mask);
      if (!this.closed && version === this.revision) {
        this.grid.update(this.last, sky);
        this.texture.needsUpdate = true;
        if (import.meta.env.DEV) console.info('[light] WebGPU horizon ready');
      }
    } catch {
      if (this.closed || version !== this.revision) return;
      this.failed = true;
      this.reset();
      if (import.meta.env.DEV) console.warn('[light] retaining CPU horizon');
    } finally {
      this.pending = false;
      if (version !== this.revision) void this.refine();
    }
  }

  sample(x: number, z: number): number {
    const c = worldToCell(x, z);
    if (c < 0) return 0.5;
    const p = toGrid(x) - c % N, q = toGrid(z) - Math.floor(c / N);
    const a = this.grid.bytes, i = c * 4;
    return ((a[i] * (1-p) + a[i+1] * p) * (1-q) + (a[i+2] * (1-p) + a[i+3] * p) * q) / 255;
  }

  dispose(): void {
    if (this.closed) return;
    this.closed = true;
    this.last = null;
    this.reset();
    this.texture.dispose();
    this.wallMask.dispose();
    this.paving?.texture.dispose();
  }
}

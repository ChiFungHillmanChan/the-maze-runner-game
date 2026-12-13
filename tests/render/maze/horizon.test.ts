import { expect, test, vi } from 'vitest';
import { CELL_COUNT, EDGE_COUNT, YARD_CENTRE, edgeBetween } from '../../../src/core/grid';
import { MazeLightField } from '../../../src/render/maze/lightField';
import { IrradianceGrid } from '../../../src/render/maze/pure/irradiance';
import { createHorizon } from '../../../src/render/maze/gpuHorizon';

vi.mock('../../../src/render/maze/gpuHorizon', () => ({ createHorizon: vi.fn() }));

test('an old sky result cannot paint a newly opened gate. The same job handles the new layout and releases on opt-out', async () => {
  let first!: (value: Float32Array) => void;
  const firstResult = new Promise<Float32Array>(resolve => { first = resolve; });
  const sky = new Float32Array(CELL_COUNT).fill(.8);
  const job = { bake: vi.fn().mockReturnValueOnce(firstResult).mockResolvedValue(sky), dispose: vi.fn() };
  vi.mocked(createHorizon).mockResolvedValue(job);
  const field = new MazeLightField(), gpu = {} as GPU;
  const a = new Uint8Array(EDGE_COUNT).fill(1);
  field.update(a);
  field.enableCompute(gpu);
  await vi.waitFor(() => expect(job.bake).toHaveBeenCalledOnce());
  const b = a.slice();
  b[edgeBetween(YARD_CENTRE, YARD_CENTRE + 1)] = 0;
  field.update(b);
  const version = field.texture.version;
  first(new Float32Array(CELL_COUNT));
  await vi.waitFor(() => expect(field.texture.version).toBe(version + 1));
  expect(job.bake).toHaveBeenCalledTimes(2);
  expect(createHorizon).toHaveBeenCalledOnce();
  const expected = new IrradianceGrid();
  expected.update(b, sky);
  expect(field.grid.bytes.every((v, i) => v === expected.bytes[i])).toBe(true);
  field.enableCompute(undefined);
  expected.rebuild(b);
  expect(field.grid.bytes.every((v, i) => v === expected.bytes[i])).toBe(true);
  field.dispose();
  expect(job.dispose).toHaveBeenCalledOnce();
});

test('a failed adapter keeps CPU lighting and does not keep asking for a device', async () => {
  const g = {} as GPU, field = new MazeLightField(), walls = new Uint8Array(EDGE_COUNT);
  vi.mocked(createHorizon).mockClear().mockRejectedValue(new Error('unavailable'));
  field.enableCompute(g);
  field.update(walls);
  const version = field.texture.version;
  await vi.waitFor(() => expect(field.texture.version).toBe(version + 1));
  expect(field.sample(0,0)).toBe(1);
  for (let i = 0; i < 10; i++) field.enableCompute(g);
  field.update(walls.slice().fill(1));
  expect(field.sample(0,0)).toBe(0);
  expect(createHorizon).toHaveBeenCalledOnce();
  field.dispose();
});

test('a run closed while acquiring a GPU disposes the result and never dispatches it', async () => {
  const job = { bake: vi.fn(), dispose: vi.fn() };
  let resolve!: (j: typeof job) => void;
  vi.mocked(createHorizon).mockClear().mockReturnValue(new Promise<typeof job>(r => { resolve = r; }));
  const field = new MazeLightField();
  field.enableCompute({} as GPU);
  field.update(new Uint8Array(EDGE_COUNT));
  await vi.waitFor(() => expect(createHorizon).toHaveBeenCalledOnce());
  field.dispose();
  resolve(job);
  await vi.waitFor(() => expect(job.dispose).toHaveBeenCalledOnce());
  expect(job.bake).not.toHaveBeenCalled();
});

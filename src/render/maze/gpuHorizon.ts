import { CONFIG } from '../../config';
import { N, CELL_COUNT } from '../../core/grid';

// DOM typings expose the flag types but not these WebGPU namespaces.
declare const GPUBufferUsage: { STORAGE: number; COPY_SRC: number; COPY_DST: number; MAP_READ: number };
declare const GPUMapMode: { READ: number };

// Extra desktop quality, no swapchain. A ray travels on the grid until a wall is hit. For a wall of
// height h at distance d the cosine-weighted sky integral above its top is d²/(d²+h²). Trace 48 azimuths.
// Transfer one result per cell, once per change in topology. Rendering never waits on the readback.
export const HORIZON_KERNEL = /* wgsl */ `
@group(0) @binding(0) var<storage, read> walls: array<u32>;
@group(0) @binding(1) var<storage, read_write> sky: array<f32>;
@compute @workgroup_size(64)
fn horizon(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x >= ${CELL_COUNT}u) { return; }
  var sum = 0.0;
  let h = ${CONFIG.WALL_H / CONFIG.CELL};
  for (var i = 0; i < 48; i++) {
    let a = (f32(i) + 0.5) * 0.130899694;
    let dir = vec2f(cos(a), sin(a));
    let stride = abs(1.0 / dir);
    var next = 0.5 * stride;
    var cell = i32(gid.x);
    var distance = 0.0;
    for (var j = 0; j < 32; j++) {
      let alongX = next.x < next.y;
      let edge = select(select(1u, 4u, dir.y > 0), select(8u, 2u, dir.x > 0), alongX);
      distance = min(next.x, next.y);
      if ((walls[cell] & edge) != 0u) { break; }
      if (alongX) {
        cell += select(-1, 1, dir.x > 0);
        next.x += stride.x;
      } else {
        cell += select(-${N}, ${N}, dir.y > 0);
        next.y += stride.y;
      }
    }
    sum += distance * distance / (distance * distance + h * h);
  }
  // Lift the compressed range at the bottom of a deep canyon.
  sky[gid.x] = min(1.0, sqrt(sum / 48.0) * 2.8);
}`;

export interface HorizonJob {
  bake(mask: Uint8Array): Promise<Float32Array>;
  dispose(): void;
}

// A single program and buffer set for this run. MazeLightField serialises dispatches.
export async function createHorizon(gpu: GPU): Promise<HorizonJob> {
  const adapter = await gpu.requestAdapter();
  if (!adapter) throw new Error('No compute adapter');
  const device = await adapter.requestDevice();
  try {
    const program = await device.createComputePipelineAsync({
      layout: 'auto', compute: { module: device.createShaderModule({ code: HORIZON_KERNEL }), entryPoint: 'horizon' },
    });
    const words = new Uint32Array(CELL_COUNT);
    const size = words.byteLength;
    const input = device.createBuffer({ size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    const output = device.createBuffer({ size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const staging = device.createBuffer({ size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const bindings = device.createBindGroup({ layout: program.getBindGroupLayout(0), entries: [
      { binding: 0, resource: { buffer: input } }, { binding: 1, resource: { buffer: output } },
    ] });
    return {
      async bake(mask) {
        words.set(mask);
        device.queue.writeBuffer(input, 0, words);
        const commands = device.createCommandEncoder();
        const pass = commands.beginComputePass();
        pass.setPipeline(program);
        pass.setBindGroup(0, bindings);
        pass.dispatchWorkgroups(Math.ceil(CELL_COUNT / 64));
        pass.end();
        commands.copyBufferToBuffer(output, 0, staging, 0, size);
        device.queue.submit([commands.finish()]);
        await staging.mapAsync(GPUMapMode.READ);
        const result = new Float32Array(staging.getMappedRange()).slice();
        staging.unmap();
        return result;
      },
      dispose: () => device.destroy(),
    };
  } catch (error) {
    device.destroy();
    throw error;
  }
}

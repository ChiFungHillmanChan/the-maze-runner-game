import type { CleanModel } from './bakeProps';

// The farm prop's original wooden stem is a collection of offset, open strips.
// Keep the foot. Turn one continuous stave around the axis used by both hands,
// sampling the wood, iron and end grain already present on its 512 px texture.
export function fieldHandle(model: CleanModel): CleanModel {
  const positions: number[] = [], normals: number[] = [], uvs: number[] = [], indices: number[] = [];
  const old = new Map<number, number>();
  function copy(i: number) {
    const n = old.get(i);
    if (n !== undefined) return n;
    const vertex = positions.length / 3;
    positions.push(...model.positions.subarray(i * 3, i * 3 + 3));
    normals.push(...model.normals.subarray(i * 3, i * 3 + 3));
    uvs.push(model.uvs[i * 2], model.uvs[i * 2 + 1]);
    old.set(i, vertex);
    return vertex;
  }
  const y = (i: number) => model.positions[3 * i + 1];
  for (let i = 0; i < model.indices.length; i += 3) {
    const a = model.indices[i], b = model.indices[i + 1], c = model.indices[i + 2];
    if (Math.max(y(a), y(b), y(c)) < .215) indices.push(copy(a), copy(b), copy(c));
  }
  const sides = 12;
  // Height, radius and centre offset in mm, then the texture column.
  function turn(profile: number[][], row: number, span: number) {
    const base = positions.length / 3;
    for (const [i, [h, r, z, u]] of profile.entries()) {
      const [h0, r0, z0] = profile[Math.max(0, i - 1)];
      const [h1, r1, z1] = profile[Math.min(profile.length - 1, i + 1)];
      for (let j = 0; j <= sides; j++) {
        const a = (j % sides) * Math.PI * 2 / sides, x = Math.cos(a), w = Math.sin(a);
        const slope = (r0 - r1 + (z0 - z1) * w) / (h1 - h0), length = Math.hypot(1, slope);
        positions.push(x * r / 1000, h / 1000, (z + w * r) / 1000);
        normals.push(x / length, slope / length, w / length);
        uvs.push(u / 512, (row + span * (1 - Math.abs(2 * j / sides - 1))) / 512);
        if (j && i) {
          const d = positions.length / 3 - 1, b = d - sides - 1;
          indices.push(b - 1, d - 1, b, b, d - 1, d);
        }
      }
    }
    // Separate cap vertices keep the end grain flat and the rim smooth.
    for (const top of [false, true]) {
      const rim = base + (top ? profile.length - 1 : 0) * (sides + 1);
      const start = positions.length / 3;
      for (let j = 0; j < sides; j++) {
        const k = (rim + j) * 3;
        positions.push(positions[k], positions[k + 1], positions[k + 2]);
        normals.push(0, top ? 1 : -1, 0);
        uvs.push((194 + 11 * normals[(rim + j) * 3]) / 512, (295 + 11 * normals[(rim + j) * 3 + 2]) / 512);
        if (j >= 2) indices.push(start, start + j - (top ? 0 : 1), start + j - (top ? 1 : 0));
      }
    }
  }
  turn([[143, 53, 105, 58], [169, 59, 102, 78], [210, 57, 97, 98],
    [221, 54, 96, 104], [245, 38, 91, 120], [250, 31, 90, 131]], 173, 19);
  turn([[230, 32, 94, 230], [258, 30, 89, 256], [375, 26, 63, 335], [555, 23, 25, 223],
    [732, 21, 3, 329], [915, 20, 0, 228], [1110, 19, 0, 330], [1260, 19, 0, 248],
    [1370, 22, 0, 314], [1394, 22, 0, 331], [1400, 17, 0, 335]], 129, 48);
  return { ...model, positions: new Float32Array(positions), normals: new Float32Array(normals),
    uvs: new Float32Array(uvs), indices: new Uint16Array(indices) };
}

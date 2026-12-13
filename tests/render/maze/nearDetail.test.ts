import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { WebGLAttributes } from 'three/src/renderers/webgl/WebGLAttributes.js';
import { describe, expect, test, vi } from 'vitest';
import { CONFIG } from '../../../src/config';
import { MID, N } from '../../../src/core/grid';
import { NEAR_MESH, NearDetail, fernGeo, goesWhole, leafGeo, type NearMaterials } from '../../../src/render/maze/nearDetail';
import {
  FERN_BACK, FERN_JITTER, FERN_SPREAD, KIT, KIT_KINDS, LEAF_BOX, PLANT_REACH, PLANT_TOP, PLINTH_H as KIT_PLINTH_H, PLINTH_OUT as KIT_PLINTH_OUT, ROCK_BED, ROCK_REACH,
  ROCK_SEED, ROCK_SINK, ROCK_TOP, RUBBLE_MAX, STONE_SEED, TUFT_REACH, fillCell, slotOf, type KitKind,
} from '../../../src/render/maze/pure/kit';
import { IVY_LEAF_BOX, ivyLeafUV } from '../../../src/render/gfx/paint/mazeCards';
import { createWorld } from '../../../src/core/world';
import { fixtureLayout, mazeLayout, wallOn, zoneOf, type MazeLayout } from '../../../src/render/maze/pure/layout';
import { PLINTH_H, PLINTH_OUT, ROCK_RADIUS, chunkyBox, plantGeo, rockBed, rockGeo, rockTop, tuftGeo } from '../../../src/render/maze/shapes';
import { disposeObjects } from '../../../src/render/scene';
import { HIGH, LOW, drawCost, tell } from '../drawCost';

// The near detail (stage 3 Task 8, ruling M1): six instanced meshes whose instances stand in cell slots round the eye, filled
// from the kit as the eye crosses cells, all of them on a jump or a change of Detail distance.

const { layout } = fixtureLayout();
const plainMaterials = (): NearMaterials => ({
  rocks: new THREE.MeshStandardMaterial(), stones: new THREE.MeshStandardMaterial(), tufts: new THREE.MeshStandardMaterial({ vertexColors: true }),
  plants: new THREE.MeshStandardMaterial(), leaves: new THREE.MeshStandardMaterial(), mist: new THREE.MeshBasicMaterial({ transparent: true, opacity: 0 }),
});
const mats = plainMaterials(), near = () => { const n = new NearDetail(layout, mats); tell(n, HIGH); return n; };
const mesh = (n: NearDetail, name: string) => n.getObjectByName(name) as THREE.InstancedMesh;
const countOf = (n: NearDetail, name: string) => mesh(n, name).count;
const sum = (o: Readonly<Record<KitKind, number>>) => KIT_KINDS.reduce((s, k) => s + o[k], 0);
/** The drawn instances' matrices, each as a string, sorted: the set of what is drawn, whatever slot holds it. */
const sortedMatrices = (n: NearDetail, name: string) => {
  const m = mesh(n, name), a = m.instanceMatrix.array as Float32Array, out: string[] = [];
  for (let i = 0; i < m.count; i++) out.push(Array.from(a.subarray(i * 16, i * 16 + 16)).join(','));
  return out.sort();
};
const allZero = (n: NearDetail) => KIT_KINDS.every((k) => (mesh(n, NEAR_MESH[k]).instanceMatrix.array as Float32Array).every((v) => v === 0));
const ranged = (a: THREE.BufferAttribute) => a.updateRanges.reduce((s, r) => s + r.count, 0);
/** What the renderer does when it uploads (WebGLAttributes.updateBuffer): the ranges go up and are cleared, then the attribute is told. */
const upload = (n: NearDetail) => {
  for (const k of KIT_KINDS) for (const a of [mesh(n, NEAR_MESH[k]).instanceMatrix, mesh(n, NEAR_MESH[k]).instanceColor!]) { a.clearUpdateRanges(); a.onUploadCallback(); }
};
/** WebGLAttributes, the renderer's, over a gl that records what it sends: the first take makes the buffer, the rest send what was asked. */
const gpu = (a: THREE.BufferAttribute) => {
  const sent: [number, number][] = [];
  const gl = {
    FLOAT: 5126, ARRAY_BUFFER: 34962, createBuffer: () => ({}), bindBuffer: () => {}, bufferData: () => {},
    bufferSubData: (_t: number, offset: number, _a: Float32Array, from: number, count: number) => { sent.push([offset / 4, count ?? -1]); void from; },
  } as unknown as WebGL2RenderingContext;
  const attrs = new WebGLAttributes(gl), shadow = new Float32Array(a.array.length); // what the GPU holds
  let made = false;
  const take = () => {
    sent.length = 0; attrs.update(a, gl.ARRAY_BUFFER);
    if (!made) { made = true; shadow.set(a.array as Float32Array); } // the buffer is made with all of it
    for (const [o, c] of sent) shadow.set((a.array as Float32Array).subarray(o, o + (c < 0 ? a.array.length : c)), o);
  };
  return { sent, shadow, take };
};

describe('what it draws at each level', () => {
  test('at far it draws 49 cells of each kind, in five draws and a sheet, two of them casting', () => {
    const n = near(); n.eye(0, 0);
    expect(countOf(n, 'nearRocks')).toBe(49 * 40); expect(countOf(n, 'nearLeaves')).toBe(49 * 200);
    for (const k of KIT_KINDS) expect(countOf(n, NEAR_MESH[k]), k).toBe(49 * KIT.far.per[k]);
    expect(drawCost(n)).toMatchObject({ draws: 6, casting: 2 }); expect(drawCost(n).triangles).toBeLessThan(350_000);
    expect(drawCost(n).triangles).toBe(316_540);
    // The shadow pass draws the casting two: rocks and leaves.
    expect(49 * 40 * 80 + 49 * 200 * 2).toBeLessThan(180_000);
  });

  test('Low draws three kinds, close in', () => {
    const n = near(); tell(n, LOW); n.eye(0, 0);
    expect(countOf(n, 'nearRocks')).toBe(9 * 12); expect(drawCost(n).draws).toBe(3); expect(drawCost(n).triangles).toBeLessThan(15_000);
    expect(drawCost(n)).toEqual({ draws: 3, casting: 1, triangles: 12_528 });
  });

  test('Medium draws two cells out, every kind, a sheet', () => {
    const n = near(); tell(n, { ...HIGH, detail: 'medium' }); n.eye(0, 0);
    expect(countOf(n, 'nearRocks')).toBe(25 * 26); expect(countOf(n, 'nearLeaves')).toBe(25 * 120);
    expect(drawCost(n)).toEqual({ draws: 6, casting: 2, triangles: 104_600 });
  });
});

describe('the slots as the eye moves', () => {
  test('a return step restores the same grit, chips and tints, uploading only one column in place', () => {
    const n = near(); n.eye(0, -8); upload(n);
    const rocks = mesh(n, 'nearRocks'), stones = mesh(n, 'nearStones');
    const attrs = [rocks.instanceMatrix, rocks.instanceColor!, stones.instanceMatrix, stones.instanceColor!];
    const before = attrs.map(a => a.array.slice());
    for (const x of [CONFIG.CELL, 0]) {
      n.eye(x, -8);
      for (const a of attrs) expect(ranged(a)).toBe(a.array.length / 7);
      upload(n);
    }
    attrs.forEach((a, i) => expect(a.array).toEqual(before[i]));
    const m = rocks.instanceMatrix.array;
    let chips = 0;
    for (let k = 0; k < m.length; k += 16) {
      const width = Math.hypot(m[k], m[k + 2]), height = m[k + 5];
      if (height > 0 && height < 0.03 && width > height * 1.8) chips++;
    }
    expect(chips).toBeGreaterThan(20);
  });
  test('a step into the next cell rewrites seven cells; standing still writes nothing', () => {
    const n = near(); n.eye(0, 0); const full = n.written; n.eye(0.5, 0.5); expect(n.written).toBe(0);
    n.eye(0, -4); expect(n.written).toBe(Math.round(full / 7));
    expect(full).toBe(49 * sum(KIT.far.per)); expect(full).toBe(14_210);
    n.eye(4, -8); expect(n.written).toBe(13 * sum(KIT.far.per)); // a diagonal step: a row and a column
    n.eye(4, -8); expect(n.written).toBe(0);
  });

  test('each slot holds its cell\'s fill: what fillCell writes, at the slot\'s block', () => {
    const n = near(); n.eye(1, -9);
    const [cx, cz] = [Math.floor(1 / 4 + 0.5) + MID, Math.floor(-9 / 4 + 0.5) + MID];
    for (const k of KIT_KINDS) {
      const per = KIT.far.per[k], m = mesh(n, NEAR_MESH[k]);
      for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
        const want = new Float32Array(per * 16), tint = new Float32Array(per * 3);
        fillCell(k, layout, cx + dx, cz + dz, per, want, 0, tint);
        const s = slotOf(cx + dx, cz + dz, 3);
        expect((m.instanceMatrix.array as Float32Array).subarray(s * per * 16, (s + 1) * per * 16), k).toEqual(want);
        expect((m.instanceColor!.array as Float32Array).subarray(s * per * 3, (s + 1) * per * 3), k).toEqual(tint);
      }
    }
  });

  test('a jump shows the new place whole, and what a walk there shows (Review Focus 1)', () => {
    const a = near(), b = near(); a.eye(0, 8); a.eye(0, -28);
    b.eye(0, 8); for (let z = 4; z >= -28; z -= 4) b.eye(0, z);
    for (const name of ['nearRocks', 'nearTufts', 'nearLeaves']) expect(sortedMatrices(a, name)).toEqual(sortedMatrices(b, name));
    expect(a.written).toBe(49 * sum(KIT.far.per));
    // More than the same set: the same slots, matrices and tints, every kind.
    for (const k of KIT_KINDS) {
      expect(mesh(a, NEAR_MESH[k]).instanceMatrix.array, k).toEqual(mesh(b, NEAR_MESH[k]).instanceMatrix.array);
      expect(mesh(a, NEAR_MESH[k]).instanceColor!.array, k).toEqual(mesh(b, NEAR_MESH[k]).instanceColor!.array);
    }
  });

  test('far from the maze nothing is placed and nothing throws (Review Focus 2)', () => {
    const n = near();
    for (const [x, z] of [[0, 400], [-9999, 9999], [NaN, 0], [0, Infinity], [1e300, -1e300]]) { n.eye(x, z); expect(allZero(n), `${x}`).toBe(true); }   // every instance of every kind is sixteen zeros
    // From inside the maze to nowhere: what was there is gone in the same call.
    n.eye(0, 0); expect(allZero(n)).toBe(false); n.eye(NaN, NaN); expect(allZero(n)).toBe(true);
    n.eye(0, 0); expect(allZero(n)).toBe(false); n.eye(0, 0); expect(n.written).toBe(0);
  });

  test('while every cell in reach is in the Yard or off the grid, nothing is drawn: counts only, the same meshes and buffers (M-3)', () => {
    const world = mazeLayout(createWorld(7), []), n = new NearDetail(world, mats); tell(n, HIGH);
    const meshes = KIT_KINDS.map((k) => mesh(n, NEAR_MESH[k])), programs = meshes.map((m) => [m.material, m.geometry, m.instanceMatrix, m.instanceColor]);
    n.eye(0, 0); // the Yard's middle: 49 Yard cells round it
    expect(drawCost(n)).toEqual({ draws: 0, casting: 0, triangles: 0 });
    for (const m of meshes) expect(m.count).toBe(0);
    // Out to the maze (the Yard is cells 60 to 94; the eye at cell 100 has none in reach): all of it drawn again, nothing rebuilt.
    n.eye((100 - MID) * 4, 0);
    expect(drawCost(n)).toMatchObject({ draws: 6, casting: 2 });
    KIT_KINDS.forEach((k, j) => { expect(meshes[j].count, k).toBe(49 * KIT.far.per[k]); expect([meshes[j].material, meshes[j].geometry, meshes[j].instanceMatrix, meshes[j].instanceColor]).toEqual(programs[j]); });
    // At the Yard's edge (cell 96: cells 93 to 99 in reach), some are the maze's: drawn.
    n.eye((96 - MID) * 4, 0); expect(meshes[0].count).toBe(49 * KIT.far.per.rocks);
    n.eye((92 - MID) * 4, 0); expect(meshes[0].count).toBe(49 * KIT.far.per.rocks); // 89 to 95: cell 95 is the maze's
    n.eye((91 - MID) * 4, 0); expect(meshes[0].count).toBe(0); // 88 to 94: all the Yard's
    // Off the grid and back; fx low keeps the sheets off however the counts come back.
    n.eye(NaN, 0); expect(drawCost(n).draws).toBe(0);
    tell(n, { ...HIGH, fx: 'low' }); n.eye((100 - MID) * 4, 0); expect(drawCost(n).draws).toBe(5); expect(meshes[5].count).toBe(0);
    n.eye(0, 0); expect(drawCost(n).draws).toBe(0); tell(n, HIGH); expect(drawCost(n).draws).toBe(0);
  });

  test('the level changed twice before a frame: the last wins, one refill (Review Focus 4)', () => {
    const n = near(); n.eye(0, 0); const buf = mesh(n, 'nearRocks').instanceMatrix.array;
    const before = Float32Array.from(buf as Float32Array);
    tell(n, LOW); tell(n, HIGH); tell(n, { ...HIGH, detail: 'medium' });
    expect(buf).toEqual(before); expect(countOf(n, 'nearRocks')).toBe(49 * 40); // telling writes nothing: the eye refills
    n.eye(0, 0);
    expect(countOf(n, 'nearRocks')).toBe(25 * 26); expect(mesh(n, 'nearRocks').instanceMatrix.array).toBe(buf); expect(mesh(n, 'nearRocks').visible).toBe(true);
    expect(n.written).toBe(25 * sum(KIT.medium.per));
    n.eye(0, 0); expect(n.written).toBe(0);
    // Told back to where it stands, nothing is refilled.
    tell(n, LOW); tell(n, { ...HIGH, detail: 'medium' }); n.eye(0, 0); expect(n.written).toBe(0);
  });

  test('fx low draws no sheet; the buffers and the meshes are the same objects after 1,000 eyes', () => {
    const n = near(); tell(n, { ...HIGH, fx: 'low' }); n.eye(0, 0);
    expect(countOf(n, 'mazeMist')).toBe(0); expect(drawCost(n)).toMatchObject({ draws: 5, casting: 2 });
    tell(n, HIGH); expect(countOf(n, 'mazeMist')).toBe(49 * 2); n.eye(0, 0); expect(n.written).toBe(0); // the sheets were filled all along
    const meshes = KIT_KINDS.map((k) => mesh(n, NEAR_MESH[k])), arrays = meshes.map((m) => [m.instanceMatrix, m.instanceMatrix.array, m.instanceColor, m.instanceColor!.array]);
    for (let i = 0; i < 1000; i++) {
      const x = ((i * 37) % 61) - 30, z = ((i * 53) % 83) - 41;
      n.eye(i % 97 === 0 ? NaN : x * 1.3, z * 1.7);
      if (i % 250 === 0) tell(n, i % 500 === 0 ? LOW : HIGH);
    }
    KIT_KINDS.forEach((k, j) => {
      expect(mesh(n, NEAR_MESH[k])).toBe(meshes[j]);
      const m = meshes[j];
      expect([m.instanceMatrix, m.instanceMatrix.array, m.instanceColor, m.instanceColor!.array]).toEqual(arrays[j]);
      for (let q = 0; q < 4; q++) expect([m.instanceMatrix, m.instanceMatrix.array, m.instanceColor, m.instanceColor!.array][q]).toBe(arrays[j][q]);
      // With no renderer to take them, the ranges waiting to go up stay one a slot at most.
      expect(m.instanceMatrix.updateRanges.length).toBeLessThanOrEqual(49); expect(m.instanceColor!.updateRanges.length).toBeLessThanOrEqual(49);
    });
    expect(n.children).toHaveLength(6);
  });
});

describe('what goes up to the GPU', () => {
  test('a crossing marks only the blocks it wrote for upload', () => {
    const n = near(); n.eye(0, 0); upload(n);
    const v0 = KIT_KINDS.map((k) => mesh(n, NEAR_MESH[k]).instanceMatrix.version);
    n.eye(0, -4);
    const cz = Math.floor(-4 / 4 + 0.5) + MID - 3, slots = new Set(Array.from({ length: 7 }, (_, i) => slotOf(MID - 3 + i, cz, 3)));
    KIT_KINDS.forEach((k, j) => {
      const per = KIT.far.per[k], m = mesh(n, NEAR_MESH[k]);
      expect(m.instanceMatrix.version, k).toBeGreaterThan(v0[j]);
      expect(ranged(m.instanceMatrix), k).toBe(7 * per * 16); expect(ranged(m.instanceColor!), k).toBe(7 * per * 3);
      for (const r of m.instanceMatrix.updateRanges) { expect(r.start % (per * 16), k).toBe(0); expect(slots.has(r.start / (per * 16)), k).toBe(true); }
    });
    // Standing still marks nothing more; a second crossing before the upload adds its own blocks.
    n.eye(0.2, -4.1); expect(ranged(mesh(n, 'nearRocks').instanceMatrix)).toBe(7 * 40 * 16);
    n.eye(0, -8); expect(ranged(mesh(n, 'nearRocks').instanceMatrix)).toBe(14 * 40 * 16);
  });

  test('three\'s own upload sends exactly the blocks written, crossing after crossing, though it merges our ranges in place', () => {
    const n = near(), a = mesh(n, 'nearRocks').instanceMatrix, per = 40 * 16, { sent, shadow, take } = gpu(a);
    n.eye(0, 0); take();
    let z = 0;
    for (let step = 0; step < 12; step++) {
      z -= 4; n.eye(0, z); if (step % 3 === 0) { z -= 4; n.eye(1, z); } // now and then two crossings before a frame
      take();
      expect(sent.length).toBeGreaterThan(0);
      for (const [o, c] of sent) { expect(o % per).toBe(0); expect(c % per).toBe(0); }
      // The buffer's making sent all of it and left nothing on the list, so every crossing sends its own blocks, the first too.
      expect(sent.reduce((t, [, c]) => t + c, 0)).toBeLessThanOrEqual((step % 3 === 0 ? 14 : 7) * per);
      expect(shadow).toEqual(a.array); // the GPU holds what is drawn
      expect(a.updateRanges).toHaveLength(0);
    }
  });

  test('a jump at far rewrites the whole buffer: it goes up in one call, and no attribute\'s range list grows (ledger 166, s3tidy 1b)', () => {
    // three empties the list after every ranged upload, and a push onto an emptied list makes its backing store again (V8
    // drops it at length 0): a full refill of the whole buffer pushes nothing, and three's empty-list path sends it in one call.
    const n = near(), a = mesh(n, 'nearRocks').instanceMatrix, { sent, shadow, take } = gpu(a);
    const attrs = KIT_KINDS.flatMap((k) => [mesh(n, NEAR_MESH[k]).instanceMatrix, mesh(n, NEAR_MESH[k]).instanceColor!]);
    const lists = attrs.map((at) => at.updateRanges);
    n.eye(0, 0); take(); upload(n);
    // Ten cells each way; then exactly seven (no slot keeps its cell); the eye gone nowhere; and back from nowhere.
    for (const [x, z] of [[40, -40], [40 + 7 * 4, -40], [NaN, 0], [0, 0]]) {
      const v = attrs.map((at) => at.version);
      n.eye(x, z);
      attrs.forEach((at, i) => {
        expect(at.updateRanges, `${x} ${i}`).toBe(lists[i]); expect(lists[i], `${x} ${i}`).toHaveLength(0); expect(at.version, `${x} ${i}`).toBeGreaterThan(v[i]);
      });
      take(); expect(sent, `${x}`).toEqual([[0, -1]]); expect(shadow).toEqual(a.array);
      upload(n);
    }
  });

  test('a full refill on Low or Medium rewrites part of the buffer: one range over the level\'s draw, as before 7a271d2; a kind it draws none of sends nothing', () => {
    const n = near(), a = mesh(n, 'nearRocks').instanceMatrix, { sent, shadow, take } = gpu(a), low = 9 * 12 * 16;
    const leaves = mesh(n, 'nearLeaves'), stones = mesh(n, 'nearStones');
    const quiet = () => [leaves.instanceMatrix.version, leaves.instanceColor!.version, stones.instanceMatrix.version, stones.instanceColor!.version];
    const drawn = () => expect(shadow.subarray(0, low)).toEqual((a.array as Float32Array).subarray(0, low));
    n.eye(0, 0); take(); upload(n);
    // A change of Detail distance at a still eye: Low's 9 cells of 12 rocks, 1,728 of the buffer's 31,360 numbers, in one range.
    const before = quiet();
    tell(n, LOW); n.eye(0, 0);
    expect(a.updateRanges).toEqual([{ start: 0, count: low }]);
    n.eye(0, -4); expect(a.updateRanges).toHaveLength(1); // a crossing before the frame: the one range covers it
    take(); expect(sent).toEqual([[0, low]]); expect(shadow).toEqual(a.array);
    expect(quiet()).toEqual(before); // Low draws no leaves or plinth stones: nothing of them goes up (a range of count 0 would send all)
    // A jump on Low: the one range again, not a block's for each of its 9 cells.
    upload(n); n.eye(40, -40); expect(a.updateRanges).toEqual([{ start: 0, count: low }]); take(); expect(sent).toEqual([[0, low]]); drawn();
    // The eye gone nowhere on Low: zeros, the one range; back from nowhere, the one range.
    upload(n); n.eye(NaN, 0); expect(a.updateRanges).toEqual([{ start: 0, count: low }]); take(); expect(sent).toEqual([[0, low]]); drawn();
    upload(n); n.eye(0, 0); expect(a.updateRanges).toEqual([{ start: 0, count: low }]); take(); drawn();
    expect(quiet()).toEqual(before);
    // Medium: 25 cells of the buffer's 49, about a third for most kinds (one range), but the sheets' 25 · 2 of 49 · 2 is over half: whole.
    upload(n); tell(n, { ...HIGH, detail: 'medium' }); n.eye(40, -40);
    expect(a.updateRanges).toEqual([{ start: 0, count: 25 * 26 * 16 }]); take(); expect(sent).toEqual([[0, 25 * 26 * 16]]);
    const mist = mesh(n, 'mazeMist').instanceMatrix, mv = mist.version;
    upload(n); tell(n, LOW); tell(n, { ...HIGH, detail: 'medium' }); n.eye(0, 0); // a jump at medium again
    expect(mist.updateRanges).toHaveLength(0); expect(mist.version).toBeGreaterThan(mv);
    // Back to far at a still eye: the whole buffer again, pushing nothing.
    upload(n); tell(n, HIGH); n.eye(0, 0); expect(a.updateRanges).toHaveLength(0); take(); expect(sent).toEqual([[0, -1]]); expect(shadow).toEqual(a.array);
  });

  test('the threshold: a full refill goes up whole at half its attribute or more, as one range under half (the controller\'s rule, s3tidy 1b)', () => {
    const len = 49 * 40 * 16; // the rocks' matrices
    expect(goesWhole(len / 2 - 1, len)).toBe(false); expect(goesWhole(len / 2, len)).toBe(true); expect(goesWhole(len / 2 + 1, len)).toBe(true);
    expect(goesWhole(0, len)).toBe(false); expect(goesWhole(len, len)).toBe(true);
    // Each level's full refill against it, kind by kind: far is the whole; medium about a third, but its sheets 25 of 49; near under a fifth.
    for (const k of KIT_KINDS) {
      const cap = 49 * KIT.far.per[k];
      expect(goesWhole(49 * KIT.far.per[k], cap), k).toBe(true);
      expect(goesWhole(25 * KIT.medium.per[k], cap), k).toBe(k === 'mist');
      expect(goesWhole(9 * KIT.near.per[k], cap), k).toBe(false);
    }
  });

  test('a crossing keeps its own blocks\' ranges whichever way it goes, and a short jump the blocks it rewrites (s3tidy 1b)', () => {
    // An east-west crossing's seven blocks stand one a row (slotOf: row by z, column by x): they span 43 of the 49, yet go up
    // as seven. So the span decides only a full refill, whose span is its level's draw from 0; a crossing never goes whole.
    const n = near(), a = mesh(n, 'nearRocks').instanceMatrix, { sent, take } = gpu(a), per = 40 * 16;
    n.eye(0, 0); take();
    n.eye(4, 0); expect(a.updateRanges).toHaveLength(7); take();
    expect(sent).toHaveLength(7); expect(sent.reduce((t, [, c]) => t + c, 0)).toBe(7 * per);
    const starts = sent.map(([o]) => o / per).sort((p, q) => p - q); expect(starts[6] - starts[0]).toBe(42);
    n.eye(4, -4); expect(a.updateRanges).toHaveLength(7); take(); expect(sent.reduce((t, [, c]) => t + c, 0)).toBe(7 * per); // north-south
    n.eye(4 + 3 * 4, -4); expect(a.updateRanges).toHaveLength(21); take(); expect(sent.reduce((t, [, c]) => t + c, 0)).toBe(21 * per); // three cells: 21 blocks
  });
});

describe('its meshes', () => {
  test('six instanced meshes, named, in the materials given; rocks and leaves cast; never culled; dynamic; a colour for every instance at build', () => {
    const n = new NearDetail(layout, mats);
    expect(n.name).toBe('nearDetail');
    // It is a Group still: none of its own fields hides one of Object3D's (it once had an `up`).
    const plain = new THREE.Group();
    for (const key of Object.keys(plain)) expect(typeof (n as unknown as Record<string, unknown>)[key], key).toBe(typeof (plain as unknown as Record<string, unknown>)[key]);
    expect(n.up).toBeInstanceOf(THREE.Vector3);
    expect(n.children.map((c) => c.name)).toEqual(['nearRocks', 'nearStones', 'nearTufts', 'nearPlants', 'nearLeaves', 'mazeMist']);
    const given = [mats.rocks, mats.stones, mats.tufts, mats.plants, mats.leaves, mats.mist];
    KIT_KINDS.forEach((k, j) => {
      const m = mesh(n, NEAR_MESH[k]);
      expect(m.isInstancedMesh, k).toBe(true); expect(m.material, k).toBe(given[j]);
      expect(m.frustumCulled, k).toBe(false);
      expect(m.castShadow, k).toBe(k === 'rocks' || k === 'leaves');
      expect(m.instanceMatrix.usage, k).toBe(THREE.DynamicDrawUsage); expect(m.instanceColor!.usage, k).toBe(THREE.DynamicDrawUsage);
      expect(m.instanceMatrix.count, k).toBe(49 * KIT.far.per[k]); expect(m.instanceColor!.count, k).toBe(49 * KIT.far.per[k]);
      expect((m.instanceColor!.array as Float32Array).every((v) => v === 1), k).toBe(true);
      expect((m.instanceMatrix.array as Float32Array).every((v) => v === 0), k).toBe(true); // nothing stands until the eye is told
      expect(m.count, k).toBe(0);
    });
  });

  test('they wear the shapes, and the kit\'s copies of the shapes\' numbers are true', () => {
    const n = new NearDetail(layout, mats), pos = (name: string) => Array.from(mesh(n, name).geometry.getAttribute('position').array);
    expect(pos('nearRocks')).toEqual(Array.from(rockGeo(ROCK_SEED).getAttribute('position').array));
    expect(pos('nearStones')).toEqual(Array.from(chunkyBox(STONE_SEED).getAttribute('position').array));
    expect(pos('nearTufts')).toEqual(Array.from(tuftGeo().getAttribute('position').array));
    expect(pos('nearPlants')).toEqual(Array.from(fernGeo().getAttribute('position').array));
    const tris = (name: string) => { const g = mesh(n, name).geometry; return (g.index ? g.index.count : g.getAttribute('position').count) / 3; };
    expect(KIT_KINDS.map((k) => tris(NEAR_MESH[k]))).toEqual([80, 108, 42, 48, 2, 2]);
    const rock = rockGeo(ROCK_SEED), p = rock.getAttribute('position');
    expect(ROCK_BED).toBeCloseTo(rockBed(rock), 4); expect(ROCK_TOP).toBeGreaterThanOrEqual(rockTop(rock)); expect(ROCK_TOP - rockTop(rock)).toBeLessThan(1e-4);
    let reach = 0; for (let i = 0; i < p.count; i++) reach = Math.max(reach, Math.hypot(p.getX(i), p.getZ(i)));
    expect(ROCK_REACH).toBeGreaterThanOrEqual(reach); expect(ROCK_REACH - reach).toBeLessThan(0.002); expect(ROCK_REACH).toBeLessThanOrEqual(ROCK_RADIUS);
    expect([KIT_PLINTH_OUT, KIT_PLINTH_H]).toEqual([PLINTH_OUT, PLINTH_H]);
    for (const [g, r, top] of [[tuftGeo(), TUFT_REACH, 1], [plantGeo(), PLANT_REACH, PLANT_TOP]] as const) {
      const q = g.getAttribute('position'); let most = 0, high = 0;
      for (let i = 0; i < q.count; i++) { most = Math.max(most, Math.hypot(q.getX(i), q.getZ(i))); high = Math.max(high, q.getY(i)); }
      expect(r).toBeGreaterThanOrEqual(most - 1e-6); expect(r - most).toBeLessThan(0.002); expect(top).toBeGreaterThanOrEqual(high);
    }
    // The rock drawn has no folded triangle: its winding agrees with its normals everywhere.
    const nrm = rock.getAttribute('normal'), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), s = new THREE.Vector3();
    for (let t = 0; t < p.count; t += 3) {
      a.fromBufferAttribute(p, t); b.fromBufferAttribute(p, t + 1).sub(a); c.fromBufferAttribute(p, t + 2).sub(a);
      s.set(0, 0, 0); for (let k = 0; k < 3; k++) s.add(new THREE.Vector3().fromBufferAttribute(nrm, t + k));
      expect(b.cross(c).dot(s)).toBeGreaterThan(0);
    }
  });

  test('the fern is plantGeo\'s six fronds spread over ±75° about +z (the mockup\'s fan), its UVs and triangles plantGeo\'s', () => {
    const f = fernGeo(), p = plantGeo();
    expect(Array.from(f.getAttribute('uv').array)).toEqual(Array.from(p.getAttribute('uv').array));
    expect(Array.from(f.index!.array)).toEqual(Array.from(p.index!.array));
    const q = f.getAttribute('position'), each = q.count / 6, dirs: number[] = [];
    expect(q.count % 6).toBe(0);
    for (let k = 0; k < 6; k++) {
      const tip = (k + 1) * each - 1, x = (q.getX(tip) + q.getX(tip - 1)) / 2, z = (q.getZ(tip) + q.getZ(tip - 1)) / 2;
      dirs.push(Math.atan2(x, z));
    }
    expect(dirs.map((d) => +(d * 180 / Math.PI).toFixed(3))).toEqual([-75, -45, -15, 15, 45, 75]);
    expect(FERN_SPREAD).toBeCloseTo((75 * Math.PI) / 180, 10);
    // Nothing of it reaches further back than FERN_BACK, however the kit turns it (±FERN_JITTER), nor further than PLANT_REACH.
    for (const j of [-FERN_JITTER, 0, FERN_JITTER]) for (let i = 0; i < q.count; i++) {
      const zj = -q.getX(i) * Math.sin(j) + q.getZ(i) * Math.cos(j);
      expect(-zj).toBeLessThanOrEqual(FERN_BACK);
      expect(Math.hypot(q.getX(i), q.getZ(i))).toBeLessThanOrEqual(PLANT_REACH + 1e-6);
    }
  });

  test('no plant reaches into a plinth or a wall: by a wall it faces out of it (M-1), by its own vertices', () => {
    const geo = fernGeo(), pos = geo.getAttribute('position'), v = new THREE.Vector3(), mat = new THREE.Matrix4();
    const world = mazeLayout(createWorld(7), []), FACE = (CONFIG.CELL - CONFIG.WALL_T) / 2;
    const cells: [MazeLayout, number, number][] = [];
    for (let z = -28; z <= 8; z += 4) cells.push([layout, MID, MID + z / 4]);
    for (let c = 0, n = 0; c < N * N && n < 300; c += 53) { const x = c % N, y = (c / N) | 0; if (zoneOf(world, x, y) > 0) { cells.push([world, x, y]); n++; } }
    let seen = 0, byWall = 0;
    for (const [l, cx, cz] of cells) {
      const m = new Float32Array(KIT.far.per.plants * 16);
      fillCell('plants', l, cx, cz, KIT.far.per.plants, m, 0, null);
      const ox = (cx - MID) * CONFIG.CELL, oz = (cz - MID) * CONFIG.CELL;
      for (let i = 0; i < KIT.far.per.plants; i++) {
        if (m[i * 16 + 15] !== 1) continue;
        mat.fromArray(m, i * 16); seen++;
        let near = false;
        for (let k = 0; k < pos.count; k++) {
          v.fromBufferAttribute(pos, k).applyMatrix4(mat);
          for (const side of ['N', 'E', 'S', 'W'] as const) {
            if (!wallOn(l, cx, cz, side)) continue;
            const d = FACE - (side === 'N' ? oz - v.z : side === 'S' ? v.z - oz : side === 'W' ? ox - v.x : v.x - ox); // in front of the face
            expect(d, `${cx},${cz} ${side}`).toBeGreaterThanOrEqual(v.y < PLINTH_H + 0.02 ? PLINTH_OUT - 1e-3 : -1e-3);
            if (d < PLINTH_OUT + 0.3) near = true;
          }
        }
        if (near) byWall++;
      }
    }
    expect(seen).toBeGreaterThan(500); expect(byWall).toBeGreaterThan(200);
  });

  test('the six fern arches catch light from above and vary in height without leaving the kit envelope', () => {
    const fern = fernGeo(), p = fern.getAttribute('position'), n = fern.getAttribute('normal');
    const tips: number[] = [], each = p.count / 6;
    for (let i = 0; i < p.count; i++) {
      expect(p.getY(i)).toBeGreaterThanOrEqual(0);
      expect(p.getY(i)).toBeLessThanOrEqual(PLANT_TOP);
      expect(n.getY(i)).toBeGreaterThan(0);
      expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeCloseTo(1);
      if (i % each === each - 1) tips.push((p.getY(i) + p.getY(i - 1)) / 2);
    }
    expect(Math.max(...tips) - Math.min(...tips)).toBeGreaterThan(0.15);
    expect(new Set(tips.map((y) => Math.round(y * 100))).size).toBeGreaterThanOrEqual(4);
  });

  test('every rock stands on the floor, set a little into it, and under RUBBLE_MAX, by its own vertices', () => {
    const n = near(); n.eye(0, -16);
    const m = mesh(n, 'nearRocks'), geo = m.geometry, v = new THREE.Vector3(), mat = new THREE.Matrix4();
    let seen = 0;
    for (let i = 0; i < m.count; i++) {
      m.getMatrixAt(i, mat); if (mat.elements[15] === 0) continue;
      seen++;
      let lo = Infinity, hi = -Infinity;
      for (let k = 0; k < geo.getAttribute('position').count; k++) { v.fromBufferAttribute(geo.getAttribute('position'), k).applyMatrix4(mat); lo = Math.min(lo, v.y); hi = Math.max(hi, v.y); }
      const sy = new THREE.Vector3().setFromMatrixColumn(mat, 1).length();
      expect(lo).toBeCloseTo(-sy * ROCK_SINK, 5); expect(hi).toBeLessThanOrEqual(RUBBLE_MAX + 1e-6);
    }
    expect(seen).toBeGreaterThan(500);
  });

  test('a leaf is the quad of the ivy leaf\'s box, its UVs ivyLeafUV\'s with v flipped, its blade\'s base at the origin', () => {
    const g = leafGeo(), p = g.getAttribute('position'), uv = g.getAttribute('uv'), box = ivyLeafUV();
    const n = g.getAttribute('normal');
    for (let i = 0; i < n.count; i++) {
      expect(n.getX(i) * p.getX(i)).toBeLessThan(0); // both sides turn in toward the midrib
      expect(n.getZ(i)).toBeGreaterThan(0.8);
      expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeCloseTo(1);
    }
    g.computeBoundingBox();
    const { min, max } = g.boundingBox!;
    expect([min.x, min.y, min.z, max.z]).toEqual([-LEAF_BOX.w / 2, 0, 0, 0]);
    expect(max.x).toBeCloseTo(LEAF_BOX.w / 2, 7); expect(max.y).toBeCloseTo(LEAF_BOX.h, 7);
    // Its aspect is the box's, 162 × 148 texels.
    expect((max.x - min.x) / (max.y - min.y)).toBeCloseTo((IVY_LEAF_BOX.x1 - IVY_LEAF_BOX.x0) / (IVY_LEAF_BOX.y1 - IVY_LEAF_BOX.y0), 6);
    expect((max.x - min.x) / (max.y - min.y)).toBeCloseTo(162 / 148, 6);
    for (let i = 0; i < p.count; i++) {
      // The game's DataTexture puts row 0 at v = 0, so v0 is the leaf's tip: the quad's v runs up, so its top is v0, its foot v1.
      expect(uv.getX(i)).toBeCloseTo(p.getX(i) < 0 ? box.u0 : box.u1, 6);
      expect(uv.getY(i)).toBeCloseTo(p.getY(i) < 1e-6 ? box.v1 : box.v0, 6);
    }
    expect(g.index!.count / 3).toBe(2);
    // The leaves draw it.
    expect(mesh(new NearDetail(layout, mats), 'nearLeaves').geometry.getAttribute('uv').array).toEqual(uv.array);
  });
});

test('dispose frees what it was given, once', () => {
  const owned = { dispose: vi.fn() }, n = new NearDetail(layout, plainMaterials(), owned);
  const geos = n.children.map((c) => (c as THREE.Mesh).geometry), freed = vi.fn(); for (const g of geos) g.addEventListener('dispose', freed);
  const instanced = vi.fn(); for (const c of n.children) c.addEventListener('dispose' as never, instanced);
  n.dispose(); n.dispose();
  expect(owned.dispose).toHaveBeenCalledTimes(1); expect(freed).toHaveBeenCalledTimes(6); expect(instanced).toHaveBeenCalledTimes(6);
  // scene.ts's disposeObjects finds it under a root and calls it: still once.
  const owned2 = { dispose: vi.fn() }, root = new THREE.Group(); root.add(new NearDetail(layout, plainMaterials(), owned2));
  disposeObjects(root); disposeObjects(root);
  expect(owned2.dispose).toHaveBeenCalledTimes(1);
});

describe('nothing is allocated on the eye\'s path', () => {
  const src = readFileSync('src/render/maze/nearDetail.ts', 'utf8');
  const from = src.indexOf('// ---- the update path'), to = src.indexOf('// ---- end of the update path');
  const path = src.slice(from, to).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  /** A method's body on the update path, from its name to its closing brace. */
  const body = (name: string) => { const at = path.indexOf(`  private ${name}(`); expect(at, name).toBeGreaterThan(0); return path.slice(at, path.indexOf('\n  }\n', at)); };
  test('eye and everything it calls make no array, object, closure or string', () => {
    expect(from).toBeGreaterThan(0); expect(to).toBeGreaterThan(from);
    const code = path.replace(/\.updateRanges\.push\(/g, '.updateRanges.PUSH('); // a pooled range onto three's own list: the one push allowed
    for (const name of ['eye(', 'apply(', 'refill(', 'mark(', 'markAll(', 'markLevel(', 'markWhole(', 'clearAll(']) expect(code, name).toContain(name);
    expect(code).not.toMatch(/\bnew\s|=>|\bfunction\s*\(|\bArray\s*[.(]|\.(?:slice|map|filter|concat|from|assign|push|splice|reduce|forEach|bind|addUpdateRange)\(|\.\.\.|\bObject\.|`|Math\.hypot\(/);
    expect(code).not.toMatch(/\breturn\s*[[{]/);
    expect(code).not.toMatch(/[=(,:?]\s*\[/);
    expect(code).not.toMatch(/[=(,:?]\s*\{/);
  });
  test('three\'s list takes a push in two places, each behind its whole-buffer test: a block\'s range (mark) and a full refill\'s one range (markAll); markWhole pushes none (ledger 166, s3tidy 1b)', () => {
    // three empties the list after every ranged upload, and a push onto an emptied list makes its backing store again: so the
    // whole-buffer path (a jump at far, a change to far, the eye gone nowhere at far) touches no range.
    expect(path.match(/\.updateRanges\.push\(/g)).toHaveLength(2);
    const mark = body('mark'), all = body('markAll');
    expect(mark).toMatch(/\.updateRanges\.push\(range\);/); expect(all).toMatch(/\.updateRanges\.push\(u\.all\);/);
    expect(mark.indexOf('if (u.whole) return;')).toBeGreaterThan(0); expect(mark.indexOf('if (u.whole) return;')).toBeLessThan(mark.indexOf('.updateRanges.push('));
    expect(all.indexOf('goesWhole(')).toBeGreaterThan(0); expect(all.indexOf('goesWhole(')).toBeLessThan(all.indexOf('.updateRanges.push('));
    for (const name of ['markWhole', 'markLevel', 'apply', 'clearAll', 'refill']) expect(body(name), name).not.toMatch(/\.push\(|addUpdateRange/);
  });
  test('the eye is told through the aware hook made at build, not per frame', () => {
    expect(src).toMatch(/makeAware\(this,/);
    expect(CONFIG.CELL).toBe(4);
  });
});

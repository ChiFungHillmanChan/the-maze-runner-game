import { Session } from 'node:inspector/promises';
import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../../src/config';
import { MID } from '../../../src/core/grid';
import { createWorld } from '../../../src/core/world';
import { buildMazeMeshes } from '../../../src/render/maze';
import { NEAR_MESH, NearDetail, type NearMaterials } from '../../../src/render/maze/nearDetail';
import { KIT, KIT_KINDS, fillCell, type KitLevel } from '../../../src/render/maze/pure/kit';
import { fixtureLayout, type MazeLayout } from '../../../src/render/maze/pure/layout';
import { makeTextures } from '../../../src/render/textures';
import { HIGH, tell } from '../drawCost';

// The near detail's refill at a cell crossing makes nothing (task alloc, W1's `leaves` and `rnd`): what fillCell writes,
// byte for byte as before the kit's scratch (pinned below from the kit as it was, a fixed seed), and nothing allocated
// on the way, as V8's own sampling heap profiler counts it.

/** The run's own layout (seed 7: its ivy, burrows and bare faces), as the maze builds it for its near detail. */
const seven = (buildMazeMeshes(createWorld(7), makeTextures()).near as unknown as { layout: MazeLayout }).layout;
const fixture = fixtureLayout().layout;

/** FNV-1a over 32-bit words, folded on from `h`. */
function fold(h: number, a: Float32Array): number {
  const w = new Uint32Array(a.buffer, a.byteOffset, a.length);
  for (let i = 0; i < w.length; i++) h = Math.imul(h ^ w[i], 16777619) >>> 0;
  return h;
}

/**
 * The cells of `l` from `lo` to `hi` (a ring off the grid with the defaults), every `step`-th of them in scan order, every
 * kind at `level`: each filled into the middle slot of three, its tints too, the slots either side holding 7s
 * throughout, so a write outside its slot shows. The hash of all of it, matrices and tints apart, and the count placed.
 */
function written(l: MazeLayout, level: KitLevel, step = 1, lo = -1, hi = l.n): { matrices: number; tints: number; placed: number } {
  let hm = 2166136261, ht = 2166136261, placed = 0, n = 0;
  for (const k of KIT_KINDS) {
    const per = level.per[k];
    if (per === 0) continue;
    const m = new Float32Array(per * 16 * 3).fill(7), t = new Float32Array(per * 3 * 3).fill(7);
    const mid = m.subarray(per * 16, per * 32), tmid = t.subarray(per * 3, per * 6);
    for (let cz = lo; cz <= hi; cz++) {
      for (let cx = lo; cx <= hi; cx++) {
        if (n++ % step !== 0) continue;
        fillCell(k, l, cx, cz, per, m, per, t);
        hm = fold(hm, mid);
        ht = fold(ht, tmid);
        for (let o = 0; o < mid.length; o += 16) if (mid[o + 15] === 1) placed++;
      }
    }
    for (let i = 0; i < per * 16; i++) if (m[i] !== 7 || m[per * 32 + i] !== 7) throw new Error(`${k}: a write outside its slot`);
    for (let i = 0; i < per * 3; i++) if (t[i] !== 7 || t[per * 6 + i] !== 7) throw new Error(`${k}: a tint outside its slot`);
  }
  return { matrices: hm, tints: ht, placed };
}

interface ProfileNode { callFrame: { functionName: string; url: string }; selfSize: number; children: ProfileNode[] }

/**
 * The bytes V8's sampling heap profiler counts as made by the near detail's own code (src/render/maze: the kit, the
 * layout's reads, nearDetail, and any builtin they call) while `run` runs, the objects a minor or major GC took since counted too (as W1's sampling did), by
 * function. A sample every 256 bytes made on average: a function that makes nothing is never sampled.
 */
async function madeBy(run: () => void): Promise<Map<string, number>> {
  const s = new Session();
  s.connect();
  try {
    await s.post('HeapProfiler.enable');
    await s.post('HeapProfiler.startSampling', { samplingInterval: 256, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
    run();
    const { profile } = (await s.post('HeapProfiler.stopSampling')) as unknown as { profile: { head: ProfileNode } };
    const by = new Map<string, number>();
    // A builtin (no url: an array's push, say) makes what it makes for the function of ours that called it.
    const walk = (n: ProfileNode, ours: string | null): void => {
      const own = /src\/render\/maze\//.test(n.callFrame.url) ? `${n.callFrame.functionName} (${n.callFrame.url.split('/').pop()})` : null;
      const owner = own ?? (n.callFrame.url === '' ? ours : null);
      if (n.selfSize > 0 && owner !== null) by.set(owner, (by.get(owner) ?? 0) + n.selfSize);
      for (const c of n.children) walk(c, owner);
    };
    walk(profile.head, null);
    return by;
  } finally {
    await s.post('HeapProfiler.disable');
    s.disconnect();
  }
}

const plainMaterials = (): NearMaterials => ({
  rocks: new THREE.MeshStandardMaterial(), stones: new THREE.MeshStandardMaterial(), tufts: new THREE.MeshStandardMaterial(),
  plants: new THREE.MeshStandardMaterial(), leaves: new THREE.MeshStandardMaterial(), mist: new THREE.MeshBasicMaterial(),
});

describe("the kit's scratch (task alloc)", () => {
  test('what fillCell writes is byte for byte what it wrote before the scratch: the run of seed 7 and the fixture, every cell, every kind, every level', () => {
    // Seed 7's rows re-recorded when page 4 moved into the first vault (beta spec §3): a page's wall is kept bare, and the
    // faces after a reserved one draw from a shifted stream. The fixture's rows, with no pages, are as they were.
    // Seed 7's far and medium rows re-recorded again in beta 15c: ivy grows on the finished stone only (spec §3), so the
    // missing ring's and the white model's walls lost their curtains and the near leaves that hang on them. The near
    // rows (three cells round the centre, all stone) and the fixture's are as they were.
    // Flakes at a wall's foot have a shallower bed and height. Only the matrix hashes change.
    // Seed 7's rows re-recorded for the notes on its walls (S22): a note's wall is bare, as a page's is. The fixture's,
    // with no notes, are as they were.
    expect(written(seven, KIT.far)).toEqual({ matrices: 772537886, tints: 1625413849, placed: 1882736 });
    expect(written(seven, KIT.medium, 3)).toEqual({ matrices: 210744795, tints: 3261604981, placed: 422646 });
    expect(written(seven, KIT.near, 3)).toEqual({ matrices: 352199608, tints: 1238207644, placed: 162506 });
    expect(written(fixture, KIT.far, 1, MID - 9, MID + 9)).toEqual({ matrices: 3810359544, tints: 1537753035, placed: 13406 });
    expect(written(fixture, KIT.medium, 1, MID - 9, MID + 9)).toEqual({ matrices: 1379278318, tints: 1246087779, placed: 8868 });
    expect(written(fixture, KIT.near, 1, MID - 9, MID + 9)).toEqual({ matrices: 778038140, tints: 3677594676, placed: 4014 });
    // With no tints asked for, the same matrices.
    const m = new Float32Array(KIT.far.per.leaves * 16), tinted = new Float32Array(m.length), t = new Float32Array(KIT.far.per.leaves * 3);
    for (let cx = MID - 9; cx <= MID + 9; cx++) {
      fillCell('leaves', fixture, cx, MID - 3, KIT.far.per.leaves, m, 0, null);
      fillCell('leaves', fixture, cx, MID - 3, KIT.far.per.leaves, tinted, 0, t);
      expect(m).toEqual(tinted);
    }
  });

  test('fillCell on cell after new cell makes nothing, once warm: every kind at the far level, the run of seed 7', async () => {
    const per = KIT.far.per;
    const m = KIT_KINDS.map((k) => new Float32Array(per[k] * 16)), t = KIT_KINDS.map((k) => new Float32Array(per[k] * 3));
    const all = (rows: number): void => {
      for (let cz = MID - rows; cz <= MID + rows; cz++) {
        for (let cx = 0; cx < seven.n; cx++) for (let k = 0; k < KIT_KINDS.length; k++) fillCell(KIT_KINDS[k], seven, cx, cz, per[KIT_KINDS[k]], m[k], 0, t[k]);
      }
    };
    all(40); // warm: V8 has optimised the kit by now, as a run's first crossings do
    const by = await madeBy(() => all(10));
    expect(Object.fromEntries(by)).toEqual({});
  });

  test("a cell crossing's refill makes nothing in the near detail, once warm: the eye walked along a row and back on High, three's upload taking the ranges each frame", async () => {
    const n = new NearDetail(seven, plainMaterials());
    tell(n, HIGH);
    const attrs = KIT_KINDS.flatMap((k) => {
      const mesh = n.getObjectByName(NEAR_MESH[k]) as THREE.InstancedMesh;
      return [mesh.instanceMatrix, mesh.instanceColor!];
    });
    const z = (MID + 5 - MID) * CONFIG.CELL;
    const walk = (from: number, to: number): void => {
      const d = from < to ? 1 : -1;
      for (let cx = from; cx !== to; cx += d) {
        n.eye((cx - MID) * CONFIG.CELL, z);
        for (const a of attrs) a.clearUpdateRanges(); // as three's WebGLAttributes does at each upload
      }
    };
    for (let i = 0; i < 6; i++) walk(MID - 30, MID + 30), walk(MID + 30, MID - 30); // warm
    const by = await madeBy(() => { walk(MID - 30, MID + 30); walk(MID + 30, MID - 30); });
    expect(n.written).toBeGreaterThan(0);
    expect(Object.fromEntries(by)).toEqual({});
  });
});

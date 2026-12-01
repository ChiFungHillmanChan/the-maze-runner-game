import { readFileSync } from 'node:fs';
import { Session } from 'node:inspector/promises';
import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { TROD_CUT, maskTexel, troddenShare } from '../../../src/render/base/pure/grassField';
import { NO_WEAR, TROD_BOUND, TROD_RADIUS, TROD_REACH, TROD_TEXELS, stampTrodden, trodAt, type TreadPoint } from '../../../src/render/base/pure/trodden';
import { treadPath, troddenMask, unwornMask } from '../../../src/render/base/trodden';
import { MASK_SPAN, YARD_HALF } from '../../../src/render/gfx/paint/baseMask';
import { PRINT_END_GAP, PRINT_MAX, PRINT_SPACING, placePrints, printBuffer } from '../../../src/render/guideTrail/place';

// The trodden mask (lane trodden): the guide trail's prints tread the yard's grass, through one 256 × 256 R8 texture over
// MASK_SPAN that the grass samples at each blade's foot. What a stamp writes, what it starts from (the yard's own wear,
// tests/render/base/wear.test.ts), what it skips, that a re-lay uploads only a changed stamp, and that none of it makes
// anything.

const N = TROD_TEXELS, TEXEL = MASK_SPAN / N;
/** The middle of texel i (along x or z), in world metres: the texture's mapping, the grass's (maskUv). */
const middle = (i: number): number => (i + 0.5) * TEXEL - MASK_SPAN / 2;
const blank = (): Uint8Array => new Uint8Array(N * N);
/** The texels a stamp wrote, as `i,j` → value. */
function written(out: Uint8Array): Map<string, number> {
  const m = new Map<string, number>();
  for (let k = 0; k < out.length; k++) if (out[k] > 0) m.set(`${k % N},${Math.floor(k / N)}`, out[k]);
  return m;
}

/** What the GPU reads of the mask at (x, z): LinearFilter with ClampToEdge, as three sets it up, on the R8 bytes / 255. */
function sample(out: Uint8Array, x: number, z: number): number {
  const u = (x / MASK_SPAN + 0.5) * N - 0.5, v = (z / MASK_SPAN + 0.5) * N - 0.5;
  const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
  const at = (a: number, b: number): number => out[Math.min(N - 1, Math.max(0, b)) * N + Math.min(N - 1, Math.max(0, a))] / 255;
  return (at(i, j) * (1 - fu) + at(i + 1, j) * fu) * (1 - fv) + (at(i, j + 1) * (1 - fu) + at(i + 1, j + 1) * fu) * fv;
}

describe('the stamp (pure)', () => {
  test('a soft disc: whole at the print, half at TROD_RADIUS (0.8 m), none from TROD_REACH (twice it) on', () => {
    // 256 texels, `basemask`'s own grid, since the mask holds the people's footpaths too (pure/wear): at the 128 it was
    // made with for the trail alone, a path a pace wide was a strip 2.5 m wide.
    expect([TROD_TEXELS, TROD_RADIUS, TROD_REACH]).toEqual([256, 0.8, 1.6]);
    expect(TEXEL).toBe(0.625);
    expect(trodAt(0)).toBe(1);
    expect(trodAt(TROD_RADIUS)).toBeCloseTo(0.5, 12);
    expect(trodAt(TROD_REACH)).toBe(0);
    expect(trodAt(5)).toBe(0);
    for (let d = 0; d < TROD_REACH; d += 0.05) expect(trodAt(d + 0.05)).toBeLessThanOrEqual(trodAt(d));
  });

  test('a print at a texel\'s middle: that texel whole (the texel the grass\'s own mapping finds), the ones within reach by their distance', () => {
    const out = blank(), i = 70, j = 50, x = middle(i), z = middle(j);
    stampTrodden(out, [{ x, z }], 1);
    expect(maskTexel(x, z, N)).toEqual({ i, j }); // the grass samples uTrod as it does uMask: u east, v south, row j at z
    expect(out[j * N + i]).toBe(255);
    const w = written(out);
    // The 0.625 m texels within the 1.6 m reach: two either way and one across from those (1.40 m), not the corners two
    // by two (1.77 m): 21 of them, each by its own distance.
    const want = new Map<string, number>();
    for (let dj = -3; dj <= 3; dj++) for (let di = -3; di <= 3; di++) {
      const d = Math.hypot(di, dj) * TEXEL;
      if (d < TROD_REACH) want.set(`${i + di},${j + dj}`, Math.round(255 * trodAt(d)));
    }
    expect(want.size).toBe(21);
    expect(Math.min(...want.values())).toBeGreaterThan(0);
    expect(w).toEqual(want);
  });

  test('each texel keeps the most any print gives it; only the first `count` prints are read; the last stamp\'s prints are gone', () => {
    const out = blank(), a = { x: middle(60) + 0.3, z: middle(60) }, b = { x: middle(61) - 0.2, z: middle(60) + 0.1 };
    stampTrodden(out, [a, b, { x: 0, z: 0 }], 2);
    for (const [key, v] of written(out)) {
      const [i, j] = key.split(',').map(Number);
      const want = Math.max(...[a, b].map((p) => Math.round(255 * trodAt(Math.sqrt((middle(i) - p.x) ** 2 + (middle(j) - p.z) ** 2)))));
      expect(v, key).toBe(want);
    }
    expect(out[(N / 2) * N + N / 2]).toBe(0); // the third print, past `count`, is not read
    stampTrodden(out, [{ x: 10, z: 10 }], 1);
    const own = maskTexel(10, 10, N);
    expect([...written(out).keys()].every((k) => Math.abs(Number(k.split(',')[0]) - own.i) <= 3)).toBe(true); // a and b are gone
    stampTrodden(out, [], 0);
    expect(written(out).size).toBe(0);
  });

  // This test replaces "a stamp clears what was there", on purpose. The mask was the trail's alone, so a stamp began from
  // nothing. It now holds the yard's own wear as well (pure/wear: where the people walk), which no re-lay of the trail may
  // wipe: a stamp begins from that base, and "cleared" means back to the base, not to nothing. With no base given it is
  // the old clearing still (NO_WEAR), which the test above and every test of the trail alone rest on.
  test('a stamp starts from the base wear: each texel the most of its base and its prints, the last stamp\'s prints gone, the base whole again when no print treads', () => {
    expect(NO_WEAR).toHaveLength(N * N);
    expect(NO_WEAR.every((v) => v === 0)).toBe(true);
    const base = blank(), i = 90, j = 40, x = middle(i), z = middle(j);
    for (let k = 0; k < base.length; k++) base[k] = (k * 7) % 93; // some wear everywhere, all under the trail's cut (0.4 × 255)
    const kept = base.slice();
    const out = blank();
    out.fill(255); // whatever was there before is gone: the base, not the last stamp, is what a stamp starts from
    stampTrodden(out, [{ x, z }], 1, base);
    let over = 0;
    for (let k = 0; k < out.length; k++) {
      const d = Math.hypot(middle(k % N) - x, middle(Math.floor(k / N)) - z);
      const stamp = d < TROD_REACH ? Math.round(255 * trodAt(d)) : 0;
      expect(out[k]).toBe(Math.max(base[k], stamp));
      if (stamp > base[k]) over++;
    }
    expect(over).toBeGreaterThan(8); // the print reads over the wear: its texels are the stamp's
    expect(out[j * N + i]).toBe(255);
    // The next stamp, elsewhere: the first print's texels are the base's again.
    stampTrodden(out, [{ x: -20, z: 5 }], 1, base);
    expect(out[j * N + i]).toBe(base[j * N + i]);
    // No print: the base, whole, and never written to.
    stampTrodden(out, [], 0, base);
    expect(out).toEqual(base);
    expect(base).toEqual(kept);
    // And a print out in the maze treads nothing, but the base is still laid.
    out.fill(0);
    stampTrodden(out, [{ x: 400, z: 0 }], 1, base);
    expect(out).toEqual(base);
  });

  test('skipped: a print out of MASK_SPAN, out in the maze (where no grass grows), or not a number; one at the yard\'s edge writes no texel past the mask\'s', () => {
    expect(TROD_BOUND).toBeCloseTo(YARD_HALF + TROD_REACH + TEXEL, 12); // the furthest a print still changes what a blade in the yard samples
    expect(TROD_BOUND).toBeLessThan(MASK_SPAN / 2); // so every print inside it is inside the span
    const out = blank();
    for (const p of [
      { x: MASK_SPAN / 2 + 1, z: 0 }, { x: 0, z: -MASK_SPAN / 2 - 0.1 }, { x: 3 * MASK_SPAN, z: -2 * MASK_SPAN },
      { x: TROD_BOUND + 0.01, z: 0 }, { x: 10, z: -TROD_BOUND - 0.5 }, { x: NaN, z: 0 }, { x: 0, z: Infinity },
    ]) {
      stampTrodden(out, [p], 1);
      expect(written(out).size, `${p.x}, ${p.z}`).toBe(0);
    }
    // Just inside the bound, past the yard: it treads the texels whose filtered reach comes into the yard.
    stampTrodden(out, [{ x: TROD_BOUND - 0.01, z: 0 }], 1);
    expect(written(out).size).toBeGreaterThan(0);
    for (const k of written(out).keys()) expect(Number(k.split(',')[0])).toBeLessThan(N);
    // At a corner of the bound: only the texels round its own, none wrapped round to the other side.
    const corner = { x: -TROD_BOUND + 0.01, z: -TROD_BOUND + 0.01 }, own = maskTexel(corner.x, corner.z, N);
    stampTrodden(out, [corner], 1);
    expect(written(out).size).toBeGreaterThan(0);
    for (const k of written(out).keys()) {
      const [i, j] = k.split(',').map(Number);
      expect(Math.abs(i - own.i) <= 3 && Math.abs(j - own.j) <= 3, k).toBe(true);
    }
  });

  test('the trail\'s own prints wear a path about 0.8 m either side of its line, whatever its angle and however the texels fall', () => {
    // The shader's cut (troddenShare) of the filtered stamp, across the line, at many angles and offsets on the 0.625 m grid.
    const prints = printBuffer(PRINT_MAX), out = blank(), half: number[] = [];
    for (let t = 0; t < 120; t++) {
      const angle = ((t * 0.618034) % 1) * Math.PI, ox = ((t * 0.754878) % 1) * TEXEL, oz = ((t * 0.569840) % 1) * TEXEL;
      const ux = Math.sin(angle), uz = Math.cos(angle);
      const path: TreadPoint[] = [{ x: ox - 20 * ux, z: oz - 20 * uz }, { x: ox + 20 * ux, z: oz + 20 * uz }];
      const count = placePrints(path, PRINT_SPACING, PRINT_MAX, PRINT_END_GAP, prints);
      stampTrodden(out, prints, count);
      for (const along of [-6, -2.3, 0, 1.1, 4.4]) {
        const cx = ox + along * ux, cz = oz + along * uz;
        expect(troddenShare(sample(out, cx, cz)), `${t} ${along}: on the line`).toBeGreaterThan(0.9);
        for (const side of [-1, 1]) {
          let w = -1;
          for (let d = 0; d <= 3; d += 0.01) {
            const s = troddenShare(sample(out, cx + side * d * uz, cz - side * d * ux));
            if (w < 0 && s < 0.5) w = d;
            if (d >= 1.5) expect(s, `${t} ${along} ${side}: ${d.toFixed(2)} m out`).toBe(0);
          }
          half.push(w);
        }
      }
    }
    // The 0.625 m texels move the edge a little either way of the disc's radius, never the path away (TROD_CUT halves it).
    expect(TROD_CUT).toEqual([0.4, 0.6]);
    expect(Math.min(...half)).toBeGreaterThan(0.4);
    expect(Math.max(...half)).toBeLessThan(1.15);
    expect(half.reduce((s, w) => s + w, 0) / half.length).toBeCloseTo(TROD_RADIUS, 1);
  });
});

describe('the session\'s mask and its writer', () => {
  test('one R8 texture for the session, 256 × 256 over MASK_SPAN, filtered, no mipmaps, clamped, data not colour; all none at first, sent up once', () => {
    const tex = troddenMask();
    expect(troddenMask()).toBe(tex);
    expect(tex).toBeInstanceOf(THREE.DataTexture);
    expect([tex.image.width, tex.image.height]).toEqual([256, 256]);
    expect([tex.format, tex.type]).toEqual([THREE.RedFormat, THREE.UnsignedByteType]);
    expect([tex.magFilter, tex.minFilter, tex.generateMipmaps]).toEqual([THREE.LinearFilter, THREE.LinearFilter, false]);
    expect([tex.wrapS, tex.wrapT]).toEqual([THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping]);
    expect(tex.colorSpace).toBe(THREE.NoColorSpace);
    expect(tex.flipY).toBe(false); // row j is at v = (j + 0.5) / 256, as maskUv has it
    const data = tex.image.data as Uint8Array;
    expect(data).toBeInstanceOf(Uint8Array);
    expect(data.byteLength).toBe(65_536); // 64 KB
    expect(data.every((v) => v === 0)).toBe(true);
    expect(tex.version).toBe(1); // marked for its first upload, which the build's warm draw makes
  });

  test('a mask of no wear for a draw that must not show the yard\'s (Auto\'s load test): one texel of none, its own texture, the same each time', () => {
    const none = unwornMask();
    expect(unwornMask()).toBe(none);
    expect(none).not.toBe(troddenMask());
    expect([none.image.width, none.image.height]).toEqual([1, 1]);
    expect([none.format, none.type, none.colorSpace]).toEqual([THREE.RedFormat, THREE.UnsignedByteType, THREE.NoColorSpace]);
    expect([...(none.image.data as Uint8Array)]).toEqual([0]);
    expect(none.generateMipmaps).toBe(false);
  });

  test('a re-lay stamps its prints and sends the mask up once; the same stamp again sends nothing; none clears once', () => {
    const tex = troddenMask(), data = tex.image.data as Uint8Array;
    const prints: TreadPoint[] = [{ x: 0, z: 0 }, { x: 0.7, z: 0 }, { x: 1.4, z: 0 }];
    const v0 = tex.version;
    expect(treadPath(prints, 3)).toBe(true);
    expect(tex.version).toBe(v0 + 1);
    const want = blank();
    stampTrodden(want, prints, 3);
    expect(data).toEqual(want);
    expect(treadPath([{ x: 0, z: 0 }, { x: 0.7, z: 0 }, { x: 1.4, z: 0 }], 3)).toBe(false); // the same texels: no upload
    expect(tex.version).toBe(v0 + 1);
    expect(treadPath(prints, 2)).toBe(true); // one print fewer
    expect(tex.version).toBe(v0 + 2);
    expect(treadPath(prints, 0)).toBe(true); // cleared, once
    expect(data.every((v) => v === 0)).toBe(true);
    expect(tex.version).toBe(v0 + 3);
    expect(treadPath(prints, 0)).toBe(false); // and again: nothing to send
    expect(treadPath([{ x: 400, z: 0 }], 1)).toBe(false); // out in the maze: nothing trodden, nothing sent
    expect(tex.version).toBe(v0 + 3);
  });

  /** A file's re-lay path: every stretch between the markers, comments out. */
  const relayPath = (file: string): string => {
    const src = readFileSync(file, 'utf8'), parts: string[] = [];
    for (let from = src.indexOf('// ---- the re-lay path'); from >= 0; from = src.indexOf('// ---- the re-lay path', from + 1)) {
      const to = src.indexOf('// ---- end of the re-lay path', from);
      expect(to).toBeGreaterThan(from);
      parts.push(src.slice(from, to));
    }
    return parts.join('\n').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  };

  test('the re-lay path makes no array, object, closure or string (the codebase\'s source check)', () => {
    const code = relayPath('src/render/base/pure/trodden.ts') + relayPath('src/render/base/trodden.ts');
    // `.set(base)` where `.fill(0)` was: a stamp starts from the yard's wear, a copy into the same bytes, which makes nothing.
    for (const name of ['stampTrodden(', 'trodAt(', 'treadPath(', '.set(base)', 'needsUpdate']) expect(code, name).toContain(name);
    expect(code).not.toContain('.fill(');
    expect(code).not.toMatch(/\bnew\s|=>|\bfunction\s*\(|\bArray\s*[.(]|\.(?:slice|map|filter|concat|from|assign|push|splice|reduce|forEach|bind|subarray)\(|\.\.\.|\bObject\.|`|Math\.hypot\(/);
    expect(code).not.toMatch(/\breturn\s*[[{]/);
    expect(code).not.toMatch(/[=(,:?]\s*\[/);
    expect(code).not.toMatch(/[=(,:?]\s*\{/);
  });

  interface ProfileNode { callFrame: { functionName: string; url: string }; selfSize: number; children: ProfileNode[] }
  /** The bytes V8's sampling heap profiler counts as made by the mask's code (and the builtins it calls) while `run` runs (kitScratch's). */
  async function madeBy(run: () => void): Promise<Map<string, number>> {
    const s = new Session();
    s.connect();
    try {
      await s.post('HeapProfiler.enable');
      await s.post('HeapProfiler.startSampling', { samplingInterval: 256, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
      run();
      const { profile } = (await s.post('HeapProfiler.stopSampling')) as unknown as { profile: { head: ProfileNode } };
      const by = new Map<string, number>();
      const walk = (n: ProfileNode, ours: string | null): void => {
        const own = /src\/render\/base\/(pure\/)?trodden\.ts/.test(n.callFrame.url) ? `${n.callFrame.functionName} (${n.callFrame.url.split('/').pop()})` : null;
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

  test('re-lay after re-lay makes nothing, once warm: the trail\'s own print buffer, walked along a yard path, cleared between', async () => {
    const prints = printBuffer(PRINT_MAX), counts: number[] = [], paths: TreadPoint[][] = [];
    for (let k = 0; k < 40; k++) {
      const s = k * 0.4; // the player walks on: the path cut afresh from 0.4 m further each time
      paths.push([{ x: -30 + s, z: 12 }, { x: 0, z: 12 }, { x: 0, z: 40 }]);
    }
    const layAll = (): void => {
      for (let k = 0; k < paths.length; k++) {
        counts[k] = placePrints(paths[k], PRINT_SPACING, PRINT_MAX, PRINT_END_GAP, prints);
        treadPath(prints, counts[k]);
        if (k % 10 === 9) treadPath(prints, 0); // hidden for a moment (a scene)
      }
    };
    for (let i = 0; i < 30; i++) layAll(); // warm: V8 has optimised the writer by now
    const tex = troddenMask(), v = tex.version;
    const by = await madeBy(layAll);
    expect(tex.version - v).toBeGreaterThan(20); // it did upload, at most re-lays (one whose texels are the last's sends nothing)
    expect(Object.fromEntries(by)).toEqual({});
    treadPath(prints, 0);
  });
});

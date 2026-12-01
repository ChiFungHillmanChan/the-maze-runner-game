import { describe, expect, test, vi } from 'vitest';
import { CAST } from '../../../src/people/cast';
import { stopsFor } from '../../../src/people/routine';
import { routeBetween } from '../../../src/people/walkGraph';
import { jobFor } from '../../../src/people/work';
import { TROD_CUT, WORN_CUT, troddenShare, wornShare } from '../../../src/render/base/pure/grassField';
import { TROD_TEXELS, stampTrodden, type TreadPoint } from '../../../src/render/base/pure/trodden';
import { WAY_MOST, WORN_MOST, footfall, wornBy, yardWays, yardWear, type Way } from '../../../src/render/base/pure/wear';
import { MASK_SPAN, YARD_HALF, grassShare } from '../../../src/render/gfx/paint/baseMask';

// The yard's own wear (render/base/pure/wear): the trodden mask's base, read from where the people walk and stand. That it
// follows them, that it is a footpath's worth and not a lawn's, that it stays under the guide trail's cut, and that the
// session's mask starts every stamp of the trail's from it (render/base/trodden's wearYard).

const N = TROD_TEXELS, TEXEL = MASK_SPAN / N;
const wear = new Uint8Array(N * N);
yardWear(wear);

/** What the GPU reads of `bytes` at (x, z): LinearFilter with ClampToEdge on the R8 bytes / 255 (trodden.test's). */
function sample(bytes: Uint8Array, x: number, z: number): number {
  const u = (x / MASK_SPAN + 0.5) * N - 0.5, v = (z / MASK_SPAN + 0.5) * N - 0.5;
  const i = Math.floor(u), j = Math.floor(v), fu = u - i, fv = v - j;
  const at = (a: number, b: number): number => bytes[Math.min(N - 1, Math.max(0, b)) * N + Math.min(N - 1, Math.max(0, a))] / 255;
  return (at(i, j) * (1 - fu) + at(i + 1, j) * fu) * (1 - fv) + (at(i, j + 1) * (1 - fu) + at(i + 1, j + 1) * fu) * fv;
}
/** How worn the grass's shader finds (x, z): wornShare of what it samples there. */
const wornAt = (x: number, z: number): number => wornShare(sample(wear, x, z));

describe('the wear (pure)', () => {
  test('held under the trail\'s cut and over the worn cut\'s top: worn ground alone is never trodden, and a way worn through reads as one', () => {
    expect(WORN_MOST).toBe(0.36);
    expect(WORN_MOST).toBeLessThan(TROD_CUT[0]);
    expect(Math.round(255 * WORN_MOST) / 255).toBeGreaterThan(WORN_CUT[1]);
    let most = 0;
    for (const v of wear) most = Math.max(most, v);
    expect(most).toBe(Math.round(255 * WORN_MOST)); // somewhere is worn through
    expect(troddenShare(most / 255)).toBe(0);
    expect(wornShare(most / 255)).toBe(1);
  });

  test('wornBy: none for none, by the passes, worn through and no more past that', () => {
    expect(wornBy(0)).toBe(0);
    expect(wornBy(-1)).toBe(0);
    expect(wornBy(1e6)).toBe(1);
    let through = 0;
    for (let p = 0; p < 20; p += 0.05) {
      expect(wornBy(p + 0.05)).toBeGreaterThanOrEqual(wornBy(p));
      if (through === 0 && wornBy(p) === 1) through = p;
    }
    expect(through).toBeGreaterThan(1); // one walk a day wears nothing through: grass grows back
    expect(wornBy(through / 2)).toBeCloseTo(0.5, 1);
  });

  test('the same wear every time, of the mask\'s own size, and none of it past the yard', () => {
    const again = new Uint8Array(N * N).fill(7);
    yardWear(again);
    expect(again).toEqual(wear);
    // The ways it is made of: the people's, a few hundred lines, each walked some part of a pass a day or more.
    const ways = yardWays();
    expect(ways.length).toBeGreaterThan(200);
    for (const w of ways) {
      expect(w.points.length).toBeGreaterThan(1);
      expect(w.passes > 0 && Number.isFinite(w.passes)).toBe(true);
    }
    yardWear(again.fill(3), ways);
    expect(again).toEqual(wear);
    expect(footfall(ways)).toHaveLength(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = (i + 0.5) * TEXEL - MASK_SPAN / 2, z = (j + 0.5) * TEXEL - MASK_SPAN / 2;
      // A footfall is shared with the texels round it and smoothed once: two texels past the yard's edge there is none.
      if (Math.max(Math.abs(x), Math.abs(z)) > YARD_HALF + 2 * TEXEL) expect(wear[j * N + i], `${x}, ${z}`).toBe(0);
    }
  });

  test('it follows the people: where they stand at breakfast and where they work is worn, and ground nobody crosses is not', () => {
    // Breakfast: everyone at the cookhouse's slots, every day. The ground they stand on (and it is grass) is worn.
    let eaters = 0, onGrass = 0, wornThrough = 0;
    for (const def of CAST) {
      const stop = def.arrivesOn === undefined ? stopsFor(def, 1, 1).find((s) => s.activity === 'eat') : undefined;
      if (!stop) continue;
      eaters++;
      // Where they stand: the end of their way there from their hut.
      const at = routeBetween({ place: def.hut, slot: def.hutSlot }, stop).points.at(-1)!;
      if (grassShare(at.x, at.z) > 0) onGrass++;
      expect(wornAt(at.x, at.z), `${def.id} at ${stop.place}/${stop.slot}`).toBeGreaterThan(0);
      if (wornAt(at.x, at.z) > 0.9) wornThrough++;
    }
    expect(eaters).toBeGreaterThan(10);
    expect(onGrass).toBeGreaterThan(6); // they stood in untouched grass before
    expect(wornThrough).toBeGreaterThan(eaters / 2);
    // Work: every step of the first round of everyone's first job of the day, worn at least a little, most of them through.
    let steps = 0, worn = 0, through = 0;
    for (const def of CAST) {
      if (def.arrivesOn !== undefined) continue;
      const stop = stopsFor(def, 1, 1).find((s) => s.activity === 'work');
      const job = stop ? jobFor(def, stop) : null;
      if (!job || job.once) continue;
      for (const s of job.rounds[0].stations) {
        if (Math.max(Math.abs(s.x), Math.abs(s.z)) > YARD_HALF) continue; // out through a gate
        steps++;
        if (wornAt(s.x, s.z) > 0) worn++;
        if (wornAt(s.x, s.z) > 0.9) through++;
      }
    }
    expect(steps).toBeGreaterThan(20);
    expect(worn / steps).toBeGreaterThan(0.9);
    expect(through / steps).toBeGreaterThan(0.6);
    // Nobody's day takes them into the yard's far corners, nor through the middle of the forest.
    for (const [x, z] of [[-66, 66], [66, 66], [-66, -66], [-40, 55], [40, 60]]) expect(wornAt(x, z), `${x}, ${z}`).toBe(0);
  });

  test('a footpath\'s worth, not a lawn\'s: a few hundredths of the yard\'s grass is worn at all, and most of the yard\'s people stand on it', () => {
    let grass = 0, wornAny = 0, wornHalf = 0;
    for (let z = -YARD_HALF + 0.25; z < YARD_HALF; z += 0.5) for (let x = -YARD_HALF + 0.25; x < YARD_HALF; x += 0.5) {
      if (grassShare(x, z) <= 0) continue;
      grass++;
      const w = wornAt(x, z);
      if (w > 0) wornAny++;
      if (w >= 0.5) wornHalf++;
    }
    expect(wornAny / grass).toBeGreaterThan(0.01);
    expect(wornAny / grass).toBeLessThan(0.05);
    expect(wornHalf / grass).toBeLessThan(0.03);
    expect(wornHalf).toBeGreaterThan(0);
  });

  test('lighter and narrower than the trail\'s path: a way a dozen take is worn through along its line and a pace wide, however it lies; a way one or two take shows nothing', () => {
    const out = new Uint8Array(N * N), worn = (x: number, z: number): number => wornShare(sample(out, x, z));
    const widths: number[] = [];
    for (let t = 0; t < 60; t++) {
      const angle = ((t * 0.618034) % 1) * Math.PI, ox = ((t * 0.754878) % 1) * TEXEL - 30, oz = ((t * 0.569840) % 1) * TEXEL + 20;
      const ux = Math.sin(angle), uz = Math.cos(angle);
      const line = [{ x: ox - 15 * ux, z: oz - 15 * uz }, { x: ox + 15 * ux, z: oz + 15 * uz }];
      // A dozen people's way, there and back (and any more than WAY_MOST counts as that: no wider for it).
      yardWear(out, [{ points: line, passes: 24 }]);
      const capped = new Uint8Array(N * N);
      yardWear(capped, [{ points: line, passes: WAY_MOST }]);
      expect(out).toEqual(capped);
      for (const along of [-6, -2.3, 0, 1.1, 4.4]) {
        const cx = ox + along * ux, cz = oz + along * uz;
        expect(worn(cx, cz), `${t} ${along}: on the line`).toBeGreaterThan(0.95);
        expect(troddenShare(sample(out, cx, cz))).toBe(0); // worn, never trodden: the blades stand
        for (const side of [-1, 1]) {
          let w = -1;
          for (let d = 0; d <= 3; d += 0.01) {
            const s = worn(cx + side * d * uz, cz - side * d * ux);
            if (w < 0 && s < 0.5) w = d;
            if (d >= 1.3) expect(s, `${t} ${along} ${side}: ${d.toFixed(2)} m out`).toBe(0);
          }
          widths.push(w);
        }
      }
      // One person's way there and back: nothing to see. Three people's: a faint line at most, never worn through.
      yardWear(out, [{ points: line, passes: 2 }]);
      for (const along of [-6, 0, 4.4]) expect(worn(ox + along * ux, oz + along * uz), `${t}: two passes`).toBe(0);
      yardWear(out, [{ points: line, passes: 5 }]);
      for (const along of [-6, 0, 4.4]) {
        expect(worn(ox + along * ux, oz + along * uz), `${t}: five passes`).toBeGreaterThan(0);
        expect(worn(ox + along * ux, oz + along * uz), `${t}: five passes`).toBeLessThan(0.9);
      }
    }
    // Worn half or more to about half a metre either side: a way a pace wide, where the trail's pressed path is 0.8 m
    // either side with a worn shoulder beyond it.
    expect(Math.max(...widths)).toBeLessThan(0.8);
    expect(Math.min(...widths)).toBeGreaterThan(0.3);
  });

  test('standing wears the spot: where someone stands a few minutes a day the ground is worn through, a metre across', () => {
    const out = new Uint8Array(N * N);
    // As yardWays lays a spot stood on: two short strokes across it, a pass each ten seconds.
    const spot = (x: number, z: number, passes: number): Way[] => [
      { points: [{ x: x - 0.35, z }, { x: x + 0.35, z }], passes }, { points: [{ x, z: z - 0.35 }, { x, z: z + 0.35 }], passes },
    ];
    yardWear(out, spot(20.3, -31.1, 30)); // five minutes
    expect(wornShare(sample(out, 20.3, -31.1))).toBeGreaterThan(0.5);
    for (const [dx, dz] of [[1.6, 0], [0, 1.6], [-1.2, 1.2]]) expect(wornShare(sample(out, 20.3 + dx, -31.1 + dz))).toBe(0);
    yardWear(out, spot(20.3, -31.1, 1)); // ten seconds: nothing
    expect(out.every((v) => v / 255 <= WORN_CUT[0])).toBe(true);
  });
});

describe('the session\'s mask starts from it (render/base/trodden wearYard)', () => {
  const fresh = async (): Promise<typeof import('../../../src/render/base/trodden')> => {
    vi.resetModules();
    return import('../../../src/render/base/trodden');
  };
  const prints: TreadPoint[] = [{ x: 0, z: 30 }, { x: 0.7, z: 30 }, { x: 1.4, z: 30 }];

  test('laid once a session: the mask is the wear, sent up once; a second base finds it laid', async () => {
    const { troddenMask, wearYard } = await fresh();
    const tex = troddenMask(), data = tex.image.data as Uint8Array;
    expect(data.every((v) => v === 0)).toBe(true);
    const v0 = tex.version;
    wearYard();
    expect(data).toEqual(wear);
    expect(tex.version).toBe(v0 + 1);
    wearYard();
    wearYard();
    expect(tex.version).toBe(v0 + 1);
    expect(troddenMask()).toBe(tex);
  });

  test('the trail treads over it and leaves it as it was: a re-lay is the stamp on the wear, and no prints is the wear again, never nothing', async () => {
    const { treadPath, troddenMask, wearYard } = await fresh();
    wearYard();
    const tex = troddenMask(), data = tex.image.data as Uint8Array, v0 = tex.version;
    expect(treadPath(prints, 0)).toBe(false); // nothing trodden yet: the wear is what is shown, nothing to send
    expect(treadPath(prints, 3)).toBe(true);
    const want = new Uint8Array(N * N);
    stampTrodden(want, prints, 3, wear);
    expect(data).toEqual(want);
    expect(data).not.toEqual(wear);
    // The trail reads over the wear: whole at its prints, wherever they fall.
    for (const p of prints) expect(troddenShare(sample(data, p.x, p.z))).toBe(1);
    expect(treadPath(prints, 0)).toBe(true); // hidden: back to the wear, once
    expect(data).toEqual(wear);
    expect(treadPath(prints, 0)).toBe(false);
    expect(tex.version).toBe(v0 + 2);
  });

  test('laid under a trail already trodden (a guide shown before the first base is built): the prints stay, on the wear', async () => {
    const { treadPath, troddenMask, wearYard } = await fresh();
    const data = troddenMask().image.data as Uint8Array;
    expect(treadPath(prints, 3)).toBe(true);
    wearYard();
    const want = new Uint8Array(N * N);
    stampTrodden(want, prints, 3, wear);
    expect(data).toEqual(want);
    expect(treadPath(prints, 3)).toBe(false); // the same texels: the next re-lay sends nothing
    expect(treadPath(prints, 0)).toBe(true);
    expect(data).toEqual(wear);
  });
});

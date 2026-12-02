import * as THREE from 'three';
import { describe, expect, test, vi } from 'vitest';
import { CONFIG } from '../../src/config';
import { surfaceAt, type Surface } from '../../src/render/base/pure/surface';
import { prepareBody, type Motion } from '../../src/render/characters';
import { FootRing, RING_SLOTS } from '../../src/render/footfall';
import { GAIT_HOLD, PLAYER_BODY, PlayerFigure, STILL_SPEED } from '../../src/render/playerFigure';
import { synthBody } from './synthBody';
import { DRY, DUST_FOOT_POOL, DUST_PALE, FootDust, HAZE, StopWatch, STOP_DROP, STOP_WITHIN } from '../../src/render/footDust';
import { awareIn } from '../../src/render/gfx/aware';
import { GROUND_SETS } from '../../src/render/gfx/paint/groundSets';
import { mixHex } from '../../src/render/sky';
import { sessionSurfaces } from '../../src/render/gfx/surfaces';
import { HIGH, LOW, tell } from './drawCost';

// Foot dust (render/footDust): a puff where a foot comes down on dirt or soil, more at a run, kept in a pool of 256 on one
// Points like the walls' (WallDust, tests/game/movingWalls). The preset thins it (Low: only running, half as often), and a
// stop kicks up more. Mirrors the WallDust tests.

const FOG = 0x808080;
/** Known points of the yard (tests/render/base/surface). */
const AT: Readonly<Record<Surface, readonly [number, number]>> = {
  dirt: [0, 30], soil: [26, -34], grass: [10000, 0], plank: [0, 0], stone: [100, 0],
};

/** The puffs alive: slots whose alpha is above 0. */
const alive = (d: FootDust): number => {
  const c = d.points.geometry.getAttribute('color');
  let n = 0;
  for (let i = 0; i < c.count; i++) if (c.getW(i) > 0) n++;
  return n;
};
/** The most alpha any slot reaches over `steps` frames of `dt`. */
function peakAlpha(d: FootDust, ring: FootRing, steps = 120): number {
  const c = d.points.geometry.getAttribute('color');
  let most = 0;
  for (let s = 0; s < steps; s++) {
    d.update(1 / 60, ring, FOG);
    for (let i = 0; i < c.count; i++) most = Math.max(most, c.getW(i));
    ring.clear();
  }
  return most;
}
function ringOf(on: Surface, run: boolean, n = 1): FootRing {
  const ring = new FootRing();
  for (let i = 0; i < n; i++) ring.push(AT[on][0], AT[on][1], run, -1);
  return ring;
}
/** The puffs alive after one frame of `n` contacts on `on`, at the preset `v`. */
function puffs(v: typeof HIGH, on: Surface, run: boolean, n = 1): number {
  const d = new FootDust();
  tell(d.points, v);
  d.update(1 / 60, ringOf(on, run, n), FOG);
  return alive(d);
}

/** What makes an object in a function's own text (tests/render/footfall's reading): a spy cannot see `new` or a literal. */
const codeOf = (fn: unknown): string => String(fn).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
const makes: readonly (readonly [string, RegExp])[] = [
  ['new', /\bnew\s/], ['an array literal', /(?:^|[=(,:?[!&|]|\breturn|\bconst|\blet)\s*\[/m], ['an object literal', /(?:[=(,:?[]|\breturn)\s*\{/],
  ['a closure', /=>|\bfunction\b(?!\s+\w+\s*\()/], ['a spread', /\.\.\./], ['a template string', /`/], ['an iterator', /\bfor\s*\([^;)]*\bof\b/],
  ['an allocating call', /\.(?:map|filter|slice|concat|forEach|reduce|flat|flatMap|entries|keys|values|sort|clone)\(|\bArray\.from\b/],
];

describe('FootDust', () => {
  test('one Points, a pool of 256, one draw, no shadow', () => {
    const d = new FootDust();
    expect(DUST_FOOT_POOL).toBe(256);
    expect(d.points).toBeInstanceOf(THREE.Points);
    expect(d.points.geometry.getAttribute('position').count).toBe(256);
    expect(d.points.geometry.getAttribute('color').count).toBe(256);
    expect(Array.isArray(d.points.material)).toBe(false);
    expect(d.points.castShadow).toBe(false);
    expect(d.points.receiveShadow).toBe(false);
    expect(d.points.children).toHaveLength(0);
    // Its puff is the session's mazepuff sprite, as the walls' dust's is.
    const material = d.points.material as THREE.PointsMaterial;
    expect(material.map).toBe(sessionSurfaces().set('mazepuff').map);
    expect(material.transparent).toBe(true);
    expect(material.depthWrite).toBe(false);
    // It hears the graphics values on its points, which the scene holds.
    expect(awareIn(d.points)[0]?.graphics).toBeTypeOf('function');
    // Nothing alive, nothing drawn; a puff shows it, and the pool never grows however many feet come down.
    d.update(0.1, new FootRing(), FOG);
    expect(alive(d)).toBe(0);
    const pos = d.points.geometry.getAttribute('position');
    const ring = new FootRing();
    for (let k = 0; k < 300; k++) {
      ring.clear();
      for (let i = 0; i < RING_SLOTS; i++) ring.push(AT.dirt[0], AT.dirt[1], true, i);
      d.update(1 / 60, ring, FOG);
    }
    expect(alive(d)).toBeLessThanOrEqual(256);
    expect(d.points.geometry.getAttribute('position')).toBe(pos);
    expect(pos.count).toBe(256);
    // And it all fades out.
    for (let k = 0; k < 300; k++) d.update(1 / 60, new FootRing(), FOG);
    expect(alive(d)).toBe(0);
  });

  test('a contact on dirt or soil puffs; on grass, plank or stone it does not', () => {
    for (const on of ['dirt', 'soil'] as const) {
      expect(surfaceAt(AT[on][0], AT[on][1])).toBe(on);
      expect(puffs(HIGH, on, false)).toBe(2); // a walking puff: 2 particles
      expect(puffs(HIGH, on, true)).toBe(5); // a running puff: 5
    }
    for (const on of ['grass', 'plank', 'stone'] as const) {
      expect(surfaceAt(AT[on][0], AT[on][1])).toBe(on);
      expect(puffs(HIGH, on, false)).toBe(0);
      expect(puffs(HIGH, on, true)).toBe(0);
    }
  });

  test('every contact puffs, whoever it is: yours (-1) and the people\'s alike', () => {
    const d = new FootDust(), ring = new FootRing();
    ring.push(AT.dirt[0], AT.dirt[1], false, -1);
    ring.push(AT.dirt[0], AT.dirt[1], false, 3);
    ring.push(AT.soil[0], AT.soil[1], false, 7);
    d.update(1 / 60, ring, FOG);
    expect(alive(d)).toBe(6);
  });

  test('the walking puff is lighter (alpha 0.25) than the running one (0.45)', () => {
    const walk = peakAlpha(new FootDust(), ringOf('dirt', false));
    const run = peakAlpha(new FootDust(), ringOf('dirt', true));
    expect(walk).toBeGreaterThan(0.2);
    expect(walk).toBeLessThanOrEqual(0.25 + 1e-6);
    expect(run).toBeGreaterThan(0.4);
    expect(run).toBeLessThanOrEqual(0.45 + 1e-6);
  });

  test('puffs start at the foot, low, and swell then fade as they drift', () => {
    const d = new FootDust(), pos = d.points.geometry.getAttribute('position'), col = d.points.geometry.getAttribute('color');
    d.update(1 / 60, ringOf('soil', true), FOG);
    let n = 0;
    for (let i = 0; i < pos.count; i++) {
      if (col.getW(i) <= 0) continue;
      n++;
      expect(Math.hypot(pos.getX(i) - AT.soil[0], pos.getZ(i) - AT.soil[1])).toBeLessThan(1);
      expect(pos.getY(i)).toBeLessThan(0.6);
    }
    expect(n).toBe(5);
    // Thin at the start, fuller by a fifth of its life, gone by the end of it.
    const start = Math.max(...Array.from({ length: pos.count }, (_, i) => col.getW(i)));
    for (let k = 0; k < 12; k++) d.update(1 / 60, new FootRing(), FOG);
    const mid = Math.max(...Array.from({ length: pos.count }, (_, i) => col.getW(i)));
    expect(mid).toBeGreaterThan(start);
    for (let k = 0; k < 240; k++) d.update(1 / 60, new FootRing(), FOG);
    expect(alive(d)).toBe(0);
  });

  test('fx low: walking makes none, running makes half (every second contact, the full 5 particles)', () => {
    expect(puffs(HIGH, 'dirt', false, 4)).toBe(8);
    expect(puffs(LOW, 'dirt', false, 4)).toBe(0);
    expect(puffs(LOW, 'soil', false, 1)).toBe(0);
    expect(puffs(HIGH, 'dirt', true, 4)).toBe(20);
    expect(puffs(LOW, 'dirt', true, 4)).toBe(10); // 2 of 4 puffed, 5 each
    expect(puffs(LOW, 'dirt', true, 1)).toBe(5); // a puff that comes is a whole one
    // The count runs on across frames: one contact a frame puffs every second one (the first, the third, the fifth).
    const d = new FootDust();
    tell(d.points, LOW);
    const ring = ringOf('soil', true);
    for (let k = 0; k < 6; k++) d.update(1 / 60, ring, FOG);
    expect(alive(d)).toBe(3 * 5);
  });

  test('a change of preset changes the share and compiles nothing', () => {
    const d = new FootDust(), mat = d.points.material as THREE.PointsMaterial, geo = d.points.geometry, version = mat.version;
    const posAttr = geo.getAttribute('position'), colAttr = geo.getAttribute('color');
    const count = (): number => {
      const before = alive(d);
      d.update(1 / 60, ringOf('dirt', false, 2), FOG);
      return alive(d) - before;
    };
    tell(d.points, LOW);
    expect(count()).toBe(0);
    tell(d.points, HIGH);
    expect(count()).toBe(4);
    tell(d.points, LOW);
    expect(count()).toBe(0);
    tell(d.points, HIGH);
    expect(count()).toBe(4);
    expect(d.points.material).toBe(mat);
    expect(d.points.geometry).toBe(geo);
    expect([geo.getAttribute('position'), geo.getAttribute('color')]).toEqual([posAttr, colAttr]);
    expect(mat.version).toBe(version); // no needsUpdate: three would recompile on one
  });

  test('the dust follows the surface: dirt in the dirt\'s tone, soil in the darker soil\'s, each mixed toward the fog', () => {
    const tone = (on: Surface, fog: number): number => {
      const d = new FootDust();
      d.update(1 / 60, ringOf(on, true), fog);
      const col = d.points.geometry.getAttribute('color');
      for (let i = 0; i < col.count; i++) if (col.getW(i) > 0) return col.getX(i) + col.getY(i) + col.getZ(i);
      throw new Error('no puff');
    };
    expect(tone('soil', FOG)).toBeLessThan(tone('dirt', FOG));
    expect(tone('dirt', 0xffffff)).toBeGreaterThan(tone('dirt', FOG));
    expect(tone('dirt', 0x000000)).toBeLessThan(tone('dirt', FOG));
    expect(tone('soil', 0xffffff)).toBeGreaterThan(tone('soil', FOG));
    // A puff already in the air takes the haze of the frame it is drawn in, as the walls' dust does.
    const d = new FootDust(), col = d.points.geometry.getAttribute('color');
    d.update(1 / 60, ringOf('dirt', true), 0x000000);
    const dark = col.getX(0) + col.getY(0) + col.getZ(0);
    d.update(1 / 60, new FootRing(), 0xffffff);
    expect(col.getX(0) + col.getY(0) + col.getZ(0)).toBeGreaterThan(dark);
  });

  test('the dust reads as dry dust: each ground\'s tone mixed DRY toward a pale beige before the fog, paler than its ground (R41)', () => {
    /** The ground's own tone: the average colour of its texture (render/gfx/paint/groundSets, its `flat`). */
    const ground = (on: 'dirt' | 'soil'): number => {
      const [r, g, b] = (GROUND_SETS[on] as unknown as { flat: readonly [number, number, number] }).flat;
      return (r << 16) | (g << 8) | b;
    };
    const channels = (hex: number): number[] => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
    expect(DRY).toBe(0.45);
    // A warm beige (red over green over blue), paler than either ground in every channel.
    const [r, g, b] = channels(DUST_PALE);
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b);
    for (const on of ['dirt', 'soil'] as const) channels(ground(on)).forEach((c, k) => expect(channels(DUST_PALE)[k], on).toBeGreaterThan(c));
    const lit = (hex: number): THREE.Color => new THREE.Color().setHex(hex);
    for (const on of ['dirt', 'soil'] as const) {
      for (const fog of [FOG, 0x000000, 0xffffff, 0x9fb0c0, 0x2a2e3a]) {
        const d = new FootDust(), col = d.points.geometry.getAttribute('color');
        d.update(1 / 60, ringOf(on, true), fog);
        let i = 0;
        while (col.getW(i) === 0) i++;
        // The ground's tone dried toward the pale, then hazed toward the fog as before.
        const want = lit(mixHex(mixHex(ground(on), DUST_PALE, DRY), fog, HAZE));
        expect(col.getX(i), `${on} ${fog}`).toBeCloseTo(want.r, 5);
        expect(col.getY(i), `${on} ${fog}`).toBeCloseTo(want.g, 5);
        expect(col.getZ(i), `${on} ${fog}`).toBeCloseTo(want.b, 5);
        // Paler than its ground under the same haze, in every channel.
        const bare = lit(mixHex(ground(on), fog, HAZE));
        expect(col.getX(i), `${on} ${fog}`).toBeGreaterThan(bare.r);
        expect(col.getY(i), `${on} ${fog}`).toBeGreaterThan(bare.g);
        expect(col.getZ(i), `${on} ${fog}`).toBeGreaterThan(bare.b);
      }
    }
  });

  test('stop() kicks up 6 particles (alpha 0.45) on dirt or soil, 3 at fx low, none on the rest', () => {
    const stops = (v: typeof HIGH, on: Surface): number => {
      const d = new FootDust();
      tell(d.points, v);
      d.stop(AT[on][0], AT[on][1]);
      d.update(1 / 60, new FootRing(), FOG);
      return alive(d);
    };
    expect(stops(HIGH, 'dirt')).toBe(6);
    expect(stops(HIGH, 'soil')).toBe(6);
    expect(stops(LOW, 'dirt')).toBe(3);
    expect(stops(LOW, 'soil')).toBe(3);
    for (const on of ['grass', 'plank', 'stone'] as const) expect(stops(HIGH, on)).toBe(0);
    const d = new FootDust();
    d.stop(AT.dirt[0], AT.dirt[1]);
    const peak = peakAlpha(d, new FootRing());
    expect(peak).toBeGreaterThan(0.4);
    expect(peak).toBeLessThanOrEqual(0.45 + 1e-6);
  });

  test('your walk at its real 4 m/s (the jog clip) puffs as a walk, none on Low; a sprint puffs as a run (R33)', () => {
    // Your figure on the dirt, to and fro along 1 m at the player's own speeds: its feet, as Game gives them, at a run
    // only sprinting.
    const fig = new PlayerFigure('man'), dt = 1 / 60;
    fig.setKit({
      bodies: new Map([[PLAYER_BODY.man, prepareBody(synthBody(['Skin', 'Shirt', 'Pants', 'Face'], { rig: true }))]]),
      clips: new Map((['idle', 'walk', 'jog', 'crouchWalk'] as const).map((m): [Motion, THREE.AnimationClip] => [m, new THREE.AnimationClip(m, 1, [new THREE.NumberKeyframeTrack('Hips.rotation[y]', [0, 1], [0, 1])])])),
    });
    let x = AT.dirt[0] - 0.5, way = 1;
    /** `frames` frames at `speed`, sprinting or not, into a dust told `v`: the particles each frame's contacts made, and the contacts. */
    const go = (v: typeof HIGH, frames: number, speed: number, sprinting: boolean): { made: number; contacts: number; peak: number } => {
      const d = new FootDust(), ring = new FootRing(), col = d.points.geometry.getAttribute('color');
      tell(d.points, v);
      let made = 0, contacts = 0, peak = 0;
      for (let k = 0; k < frames; k++) {
        x += way * speed * dt;
        if (Math.abs(x - AT.dirt[0]) > 0.5) way = -way;
        ring.clear();
        fig.update(x, 0, AT.dirt[1], way > 0 ? Math.PI / 2 : -Math.PI / 2, false, true, dt);
        fig.feet(ring, sprinting);
        for (let i = 0; i < ring.count; i++) expect(surfaceAt(ring.events[i].x, ring.events[i].z)).toBe('dirt');
        contacts += ring.count;
        const before = alive(d);
        d.update(dt, ring, FOG);
        made += Math.max(0, alive(d) - before);
        for (let i = 0; i < col.count; i++) peak = Math.max(peak, col.getW(i));
      }
      return { made, contacts, peak };
    };
    go(HIGH, GAIT_HOLD + 30, CONFIG.PLAYER.walk, false); // into the stride
    const walk = go(HIGH, 120, CONFIG.PLAYER.walk, false);
    expect(walk.contacts).toBeGreaterThan(2);
    expect(walk.made).toBeLessThanOrEqual(2 * walk.contacts); // a walking puff each: 2 particles, not 5
    expect(walk.made).toBeGreaterThan(0);
    expect(walk.peak).toBeLessThanOrEqual(0.25 + 1e-6);
    expect(go(LOW, 120, CONFIG.PLAYER.walk, false).made).toBe(0); // Low: walking makes none
    go(HIGH, GAIT_HOLD + 30, CONFIG.PLAYER.sprint, true);
    const sprint = go(LOW, 120, CONFIG.PLAYER.sprint, true);
    expect(sprint.contacts).toBeGreaterThan(2);
    expect(sprint.made).toBeGreaterThan(0); // Low: a sprint still puffs, every second contact
    expect(sprint.peak).toBeGreaterThan(0.25);
  });

  test('it makes no draw while no puff is alive, and one while any is', () => {
    const d = new FootDust();
    d.update(1 / 60, new FootRing(), FOG);
    expect(d.points.visible).toBe(false);
    d.update(1 / 60, ringOf('dirt', false), FOG);
    expect(d.points.visible).toBe(true);
    for (let k = 0; k < 240; k++) d.update(1 / 60, new FootRing(), FOG);
    expect(d.points.visible).toBe(false);
  });

  test('update allocates nothing', () => {
    const d = new FootDust(), ring = new FootRing();
    tell(d.points, LOW);
    tell(d.points, HIGH);
    const spies = [
      vi.spyOn(THREE.Color.prototype, 'clone'), vi.spyOn(THREE.Vector3.prototype, 'clone'), vi.spyOn(THREE.BufferAttribute.prototype, 'clone'),
    ];
    const attrs = [d.points.geometry.getAttribute('position'), d.points.geometry.getAttribute('color')];
    for (let k = 0; k < 600; k++) {
      ring.clear();
      for (let i = 0; i < 4; i++) ring.push(AT.dirt[0] + i, AT.dirt[1], k % 3 === 0, i);
      ring.push(AT.soil[0], AT.soil[1], true, 9);
      ring.push(AT.stone[0], AT.stone[1], true, 10);
      d.update(1 / 60, ring, k % 2 ? 0x102030 : 0xa0b0c0);
      if (k % 50 === 0) d.stop(AT.dirt[0], AT.dirt[1]);
    }
    for (const s of spies) expect(s).not.toHaveBeenCalled();
    expect([d.points.geometry.getAttribute('position'), d.points.geometry.getAttribute('color')]).toEqual(attrs);
    expect(d.points.geometry.getAttribute('position')).toBe(attrs[0]);
    spies.forEach((s) => s.mockRestore());
    // What runs each frame, read for what makes an object in its own text: update, stop and what they call.
    const proto = FootDust.prototype as unknown as Record<string, unknown>;
    for (const name of ['update', 'stop', 'contact', 'kindAt', 'puff']) {
      const fn = proto[name];
      expect(fn, name).toBeTypeOf('function');
      const text = codeOf(fn);
      for (const [what, re] of makes) expect(re.test(text), `FootDust.${name} makes ${what}`).toBe(false);
    }
  });
});

describe('StopWatch', () => {
  /** Feeds `speeds` at 1/60 s and says on which frames it called a stop. */
  function run(speeds: readonly number[], dt = 1 / 60): number[] {
    const w = new StopWatch(), at: number[] = [];
    speeds.forEach((s, i) => {
      if (w.step(dt, s)) at.push(i);
    });
    return at;
  }
  const ramp = (from: number, to: number, frames: number): number[] => Array.from({ length: frames }, (_, i) => from + ((to - from) * (i + 1)) / frames);

  test('a drop of 2 m/s or more within 0.25 s, to a stand, is a stop, once', () => {
    expect(STOP_DROP).toBe(2);
    expect(STOP_WITHIN).toBe(0.25);
    const hold = Array.from({ length: 30 }, () => 4);
    // 4 m/s to a stand within 6 frames (0.1 s): one stop.
    expect(run([...hold, ...ramp(4, 0, 6), ...Array.from({ length: 60 }, () => 0)])).toHaveLength(1);
    // The stop is called as the speed falls under STILL_SPEED, the drop past 2 m/s by then, not before.
    const [at] = run([...hold, ...ramp(4, 0, 6)]);
    expect(at).toBe(35);
    // A hard drop to a lower speed that still moves is none (a run into a walk of 1.5: 4 to 1.5, R37).
    expect(run([...hold, ...ramp(4, 1.5, 6)])).toEqual([]);
  });

  test('a slow slackening, a small drop, steady speed or a start is not', () => {
    const hold = (n: number, v: number) => Array.from({ length: n }, () => v);
    // 4 to 0 over a full second: never 2 m/s within 0.25 s.
    expect(run([...hold(30, 4), ...ramp(4, 0, 60)])).toEqual([]);
    // 4 to 2.5: a drop of 1.5.
    expect(run([...hold(30, 4), ...ramp(4, 2.5, 6)])).toEqual([]);
    expect(run(hold(120, 3))).toEqual([]);
    expect(run([...hold(30, 0), ...ramp(0, 4, 10), ...hold(30, 4)])).toEqual([]);
  });

  test('a drop that leaves you moving is no stop: a sprint let go, the stamina out, a crouch mid-walk; a run to a stand is (R37)', () => {
    const hold = (n: number, v: number) => Array.from({ length: n }, () => v);
    const { walk, sprint } = CONFIG.PLAYER, crouch = CONFIG.CROUCH.walk;
    expect(sprint - walk).toBeGreaterThanOrEqual(STOP_DROP);
    expect(walk - crouch).toBeGreaterThanOrEqual(STOP_DROP);
    expect(run([...hold(30, sprint), ...hold(30, walk)])).toEqual([]); // Shift let go, or the stamina out: 7 to 4 at once
    expect(run([...hold(30, walk), ...hold(30, crouch)])).toEqual([]); // a crouch mid-walk: 4 to 1.8
    expect(run([...hold(30, sprint), ...ramp(sprint, walk, 3), ...hold(30, walk)])).toEqual([]);
    // To a stand, from a run or a walk: one, on the frame the speed is under STILL_SPEED.
    expect(run([...hold(30, sprint), ...hold(30, 0)])).toEqual([30]);
    expect(run([...hold(30, walk), ...ramp(walk, 0, 6), ...hold(30, 0)])).toEqual([35]);
    expect(run([...hold(30, walk), ...hold(16, STILL_SPEED), ...hold(30, 0)])).toEqual([]); // slowed first, the stand too late: none
    expect(run([...hold(30, walk), ...hold(2, STILL_SPEED * 0.99)])).toEqual([30]);
  });

  test('it calls a second stop only after the speed has built up again', () => {
    const hold = (n: number, v: number) => Array.from({ length: n }, () => v);
    const there = [...hold(30, 4), ...ramp(4, 0, 6), ...hold(30, 0), ...ramp(0, 4, 20), ...hold(10, 4), ...ramp(4, 0, 6), ...hold(30, 0)];
    expect(run(there)).toHaveLength(2);
  });

  test('it works at any frame rate, and a held frame (dt 0) says nothing', () => {
    const w = new StopWatch();
    for (let i = 0; i < 100; i++) expect(w.step(1 / 144, 4)).toBe(false);
    let called = 0;
    for (let i = 0; i < 40; i++) {
      if (w.step(1 / 144, Math.max(0, 4 - i * 0.4))) called++;
      expect(w.step(0, 0)).toBe(false);
    }
    expect(called).toBe(1);
    expect(run([4, 4, 0], 0)).toEqual([]);
  });

  test('reset forgets the speeds so far: a body not shown cannot stop', () => {
    const w = new StopWatch();
    for (let i = 0; i < 30; i++) w.step(1 / 60, 4);
    w.reset();
    expect(w.step(1 / 60, 0)).toBe(false);
  });

  test('step and reset allocate nothing, by source', () => {
    for (const fn of [StopWatch.prototype.step, StopWatch.prototype.reset]) {
      const text = codeOf(fn);
      for (const [what, re] of makes) expect(re.test(text), `StopWatch makes ${what}`).toBe(false);
    }
  });
});

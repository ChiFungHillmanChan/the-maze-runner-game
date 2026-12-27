import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { boxAt } from '../../src/core/wallBoxes';
import { createWorld } from '../../src/core/world';
import { DEEP_LOOKS, DEEP_TRIS } from '../../src/render/deepProps';
import { LIFT_LOOKS } from '../../src/render/liftProps';
import { mergeParts } from '../../src/render/props';
import type { Look } from '../../src/render/storyProps';
import { CAP_H, CAP_W } from '../../src/render/maze/shapes';
import { BURROW_WALL_H, burrowStart, burrowWalls } from '../../src/story/burrow';
import { BED_OFF, SIGN_SPOT } from '../../src/story/cutBeds';
import { ROUTE, perchOf, routeMarks } from '../../src/story/climbRoute';
import { climbSite } from '../../src/story/deepSites';
import { exitSites, standLayout } from '../../src/story/exitStand';
import { gardenPlan } from '../../src/story/garden';
import { propYawFromScene, resolveAt, type AnchorCtx, type At } from '../../src/story/scene';

// The deep props (stage 10 Task 5, Review Focus 3): each one merged draw within its triangle cap, with no light, fire or
// texture; the burrow on its collision boxes; the house clear of the stand, its door toward the door's axis.

type DeepKind = keyof typeof DEEP_LOOKS;
const EVERY: readonly (readonly [DeepKind, string, Look])[] = (Object.keys(DEEP_LOOKS) as DeepKind[]).flatMap((kind) =>
  Object.entries(DEEP_LOOKS[kind]).map(([state, look]) => [kind, state, look] as const));

const built = new Map<Look, THREE.BufferGeometry>();
const geometry = (look: Look): THREE.BufferGeometry => {
  let g = built.get(look);
  if (!g) built.set(look, (g = mergeParts(look.parts())));
  return g;
};
const bounds = (look: Look): THREE.Box3 => new THREE.Box3().setFromBufferAttribute(geometry(look).getAttribute('position') as THREE.BufferAttribute);
const triangles = (look: Look): number => geometry(look).getAttribute('position').count / 3;

test('the four cabinet states keep a faded trim, differing in contents and reflected glass', () => {
  const cases = LIFT_LOOKS.fireCase;
  expect(Object.keys(cases).sort()).toEqual(['broken.axe', 'broken.empty', 'whole.axe', 'whole.empty']);
  for (const [state, look] of Object.entries(cases)) {
    const parts = look.parts(), frame = parts.filter(p => p.color === 0xefad78);
    expect(frame).toHaveLength(4);
    const rim = new THREE.Box3();
    for (const p of frame) {
      p.geo.computeBoundingBox();
      rim.union(p.geo.boundingBox!);
    }
    expect(rim.max.x - rim.min.x).toBeCloseTo(0.66, 2);
    expect(rim.min.y).toBeCloseTo(0.98, 2);
    expect(rim.max.y).toBeCloseTo(1.62, 2);
    expect(rim.min.z).toBeGreaterThan(0.07);
    expect(parts.some(p => p.color === 0xd5edeb)).toBe(state.startsWith('whole'));
    expect(parts.some(p => p.color === 0x8a8d90)).toBe(state.endsWith('axe'));
    expect(triangles(look)).toBeLessThanOrEqual(200);
  }
  const block = LIFT_LOOKS.axe.block;
  expect(block.parts().map(p => p.color)).toEqual(expect.arrayContaining([0xff5cb4, 0x111114, 0x825936]));
  expect(triangles(block)).toBeLessThanOrEqual(200);
  const stump = LIFT_LOOKS.axe.empty;
  expect(stump.parts().map(p => p.color)).toContain(0x825936);
  expect(stump.parts().map(p => p.color)).not.toContain(0xff5cb4);
  expect(bounds(stump).max.y).toBeCloseTo(0.467, 2);
});
/** `v` to the centimetre, as a key: a point a hair under zero reads as zero. */
const cm = (v: number): string => (Math.round(v * 100) / 100 + 0).toFixed(2);

describe('the deep props', () => {
  test("the six props and their states, and Kit's route up the wall (ending 14's climb)", () => {
    expect(EVERY.map(([kind, state]) => `${kind} ${state}`)).toEqual([
      'burrow *', 'sleeper asleep', 'sleeper stirring', 'sleeper square', 'heart alive', 'heart given', 'heart dead', 'house dark', 'house lit', 'house door',
      'garden *', 'sap weeping', 'route chalked',
      // NG-1: the route with one mark lit, the one to reach for next: marks 1 to 10, and the rim (11).
      'route next1', 'route next2', 'route next3', 'route next4', 'route next5', 'route next6', 'route next7', 'route next8', 'route next9',
      'route next10', 'route next11',
      // Beta stage 05: the walls raised and Kit's thirteen marks up them, a stack of 1 to 50 logs, and the dev's bench.
      'route raised', ...Array.from({ length: 13 }, (_, i) => `route rnext${i + 1}`),
      ...Array.from({ length: 50 }, (_, i) => `stack n${i + 1}`), 'bench *',
      // Beta stage 07 (render/liftProps): Bram's axe in its block, the fire-axe case, the chain, and `_cut/`'s things.
      'axe block', 'axe empty', 'fireCase whole.axe', 'fireCase broken.axe', 'fireCase whole.empty', 'fireCase broken.empty', 'chain thin', 'chain thick',
      'bed made', 'bed shirt', 'bed square', 'sign *', 'terminal *', 'console *', 'follower *',
      // Beta stage 11 (render/endingLooks): Recycle Bin's grey squares (above) and Keep Them Company's second sitter.
      'sitter *',
      // Beta 15d (render/loopProps): the north gate's wheel.
      'wheel *',
      // Beta 15e (render/wallNoteLook): the wall-top name note.
      'wallNote *',
      // S20 (render/pieceLook): the set pieces' button, floating wall, desk, screen and chalk mark.
      'button whole', 'button removed', 'floatWall *', 'desk whole', 'desk moved', 'screen *', 'mark *',
    ]);
    expect(DEEP_TRIS).toEqual({
      burrow: 4000, garden: 3000, house: 800, heart: 600, sleeper: 1200, sap: 300, route: 600, stack: 600, bench: 120,
      axe: 200, fireCase: 200, chain: 600, bed: 600, sign: 100, terminal: 480, console: 480, follower: 1200, sitter: 200, wheel: 240,
      wallNote: 24, // beta 15e
      button: 260, floatWall: 120, desk: 400, screen: 60, mark: 24, // S20
    });
  });

  test('the caps: every state of every prop is one geometry within its triangle cap', () => {
    for (const [kind, state, look] of EVERY) {
      const g = geometry(look);
      expect(g.index, `${kind} ${state}`).toBeNull(); // merged, non-indexed: one draw
      expect(Object.keys(g.attributes).sort(), `${kind} ${state}`).toEqual(['color', 'normal', 'position']); // the plain material's layout
      expect(triangles(look), `${kind} ${state}`).toBeGreaterThan(0);
      expect(Number.isInteger(triangles(look)), `${kind} ${state}`).toBe(true);
      expect(triangles(look), `${kind} ${state}`).toBeLessThanOrEqual(DEEP_TRIS[kind]);
    }
  });

  test('no light, no fire, no texture; the burrow, the garden and the route cast no shadow', () => {
    for (const [kind, state, look] of EVERY) {
      expect(look.light, `${kind} ${state}`).toBeUndefined();
      expect(look.fire, `${kind} ${state}`).toBeUndefined();
      expect(look.shadow, `${kind} ${state}`).toBe(kind === 'burrow' || kind === 'garden' || kind === 'route' || kind === 'wallNote' || kind === 'mark' ? false : undefined);
    }
    const source = readFileSync(new URL('../../src/render/deepProps.ts', import.meta.url), 'utf8');
    for (const word of ['TextureLoader', 'CanvasTexture', 'DataTexture', 'PointLight', 'SpotLight', 'Math.random']) expect(source, word).not.toContain(word);
  });

  test('every triangle is wound to face the way its normals point (the plain material is two-sided)', () => {
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), m = new THREE.Vector3();
    for (const [kind, state, look] of EVERY) {
      const pos = geometry(look).getAttribute('position'), nrm = geometry(look).getAttribute('normal');
      let wrong = 0;
      for (let i = 0; i < pos.count; i += 3) {
        a.fromBufferAttribute(pos, i);
        b.fromBufferAttribute(pos, i + 1).sub(a);
        c.fromBufferAttribute(pos, i + 2).sub(a);
        n.fromBufferAttribute(nrm, i).add(m.fromBufferAttribute(nrm, i + 1)).add(m.fromBufferAttribute(nrm, i + 2));
        if (b.cross(c).dot(n) <= 0) wrong++;
      }
      expect(wrong, `${kind} ${state}`).toBe(0);
    }
  });

  test('the same build every time: a look is fixed, never random', () => {
    for (const [kind, state, look] of EVERY) {
      const again = mergeParts(look.parts()).getAttribute('position').array as Float32Array;
      const first = geometry(look).getAttribute('position').array as Float32Array;
      expect(again.length, `${kind} ${state}`).toBe(first.length);
      let same = true;
      for (let i = 0; i < first.length && same; i++) same = first[i] === again[i];
      expect(same, `${kind} ${state}`).toBe(true);
    }
  });

  test('the burrow stands on its boxes: its bounds are the walls\' extents, floor to roof', () => {
    const b = bounds(DEEP_LOOKS.burrow['*']);
    const boxes = burrowWalls().map((w) => boxAt(w.x, w.z, w.line));
    expect(boxes.length).toBeGreaterThan(40);
    expect(Math.abs(b.min.x - Math.min(...boxes.map((w) => w.minX)))).toBeLessThan(0.6);
    expect(Math.abs(b.max.x - Math.max(...boxes.map((w) => w.maxX)))).toBeLessThan(0.6);
    expect(Math.abs(b.min.z - Math.min(...boxes.map((w) => w.minZ)))).toBeLessThan(0.6);
    expect(Math.abs(b.max.z - Math.max(...boxes.map((w) => w.maxZ)))).toBeLessThan(0.6);
    expect(b.min.y).toBeLessThan(0);
    expect(b.min.y).toBeGreaterThan(-0.5);
    expect(b.max.y).toBeGreaterThan(BURROW_WALL_H);
    expect(b.max.y).toBeLessThan(BURROW_WALL_H + 0.5);
    // Every wall is there as a box: its eight corners are among the geometry's points.
    const pos = geometry(DEEP_LOOKS.burrow['*']).getAttribute('position');
    const points = new Set<string>();
    for (let i = 0; i < pos.count; i++) points.add(`${cm(pos.getX(i))},${cm(pos.getY(i))},${cm(pos.getZ(i))}`);
    for (const w of boxes) {
      for (const x of [w.minX, w.maxX]) for (const y of [0, BURROW_WALL_H]) for (const z of [w.minZ, w.maxZ]) {
        expect(points.has(`${cm(x)},${cm(y)},${cm(z)}`), `${x},${y},${z}`).toBe(true);
      }
    }
  });

  test('a sleeper fits between its spot and the wall whichever way it is turned, lies low asleep, and lifts its head stirring', () => {
    const asleep = bounds(DEEP_LOOKS.sleeper.asleep), stirring = bounds(DEEP_LOOKS.sleeper.stirring);
    for (const b of [asleep, stirring]) {
      expect(Math.max(Math.abs(b.min.x), Math.abs(b.max.x), Math.abs(b.min.z), Math.abs(b.max.z))).toBeLessThanOrEqual(0.58); // 0.6 m to the wall's face
      expect(b.max.x - b.min.x).toBeGreaterThan(0.8);
      expect(b.min.y).toBeGreaterThan(-0.08);
      expect(b.min.y).toBeLessThan(0.01);
    }
    expect(asleep.max.y).toBeLessThan(0.45);
    expect(stirring.max.y).toBeGreaterThan(asleep.max.y + 0.1);
    // The stone stays grey, with a green core in the chest that flares when disturbed.
    const col = geometry(DEEP_LOOKS.sleeper.asleep).getAttribute('color');
    let green = 0;
    for (let i = 0; i < col.count; i++) {
      expect(Math.abs(col.getX(i) - col.getZ(i))).toBeLessThan(0.1);
      if (col.getY(i) > 0.7 && col.getX(i) < 0.5) green++;
    }
    expect(green).toBeGreaterThan(0);
    expect(green).toBeLessThan(col.count / 4);
    const { asleep: sleep, stirring: stir, square } = DEEP_LOOKS.sleeper;
    expect(stir.glow!.opacity).toBeGreaterThan(sleep.glow!.opacity);
    expect(square.glow).toBeUndefined();
  });

  test('the bed keeps the aisle clear, the shirt lies on top and the lift sign sits out from its wall', () => {
    const wall = (CONFIG.CELL - CONFIG.WALL_T) / 2;
    for (const bed of [DEEP_LOOKS.bed.made, DEEP_LOOKS.bed.shirt]) {
      const b = bounds(bed);
      expect(b.max.z + BED_OFF).toBeLessThan(wall);
      expect(b.min.z + BED_OFF).toBeGreaterThan(0.5);
      expect(b.min.y).toBeCloseTo(0, 2);
    }
    const made = geometry(DEEP_LOOKS.bed.made).getAttribute('position');
    const shirt = geometry(DEEP_LOOKS.bed.shirt).getAttribute('position');
    expect(shirt.count).toBeGreaterThan(made.count);
    for (let i = made.count; i < shirt.count; i++) expect(shirt.getY(i)).toBeGreaterThan(0.12);
    const sign = bounds(DEEP_LOOKS.sign['*']);
    const face = burrowStart().x + wall - SIGN_SPOT.x;
    expect(sign.min.z).toBeLessThan(face);
    expect(sign.max.z).toBeGreaterThan(face);
  });

  test('the heart: a pale core and a pale gold glow alive, no core and a dim glow given, grey with no glow dead', () => {
    const { alive, given, dead } = DEEP_LOOKS.heart;
    expect(alive.glow).toMatchObject({ size: 2.2 });
    expect(given.glow!.opacity).toBeLessThan(alive.glow!.opacity / 2);
    expect(dead.glow).toBeUndefined();
    const glow = new THREE.Color(alive.glow!.color);
    expect(glow.r).toBeGreaterThan(glow.b); // pale gold
    expect(glow.b).toBeGreaterThan(0.2);
    expect(triangles(alive) - triangles(given)).toBe(80); // the core alone
    const b = bounds(alive);
    expect(b.max.y).toBeGreaterThanOrEqual(BURROW_WALL_H); // up into the roof
    expect(Math.max(Math.abs(b.min.x), Math.abs(b.max.x), Math.abs(b.min.z), Math.abs(b.max.z))).toBeLessThan(2.5); // well inside the 7.4 m chamber
    expect(alive.glow!.y).toBeGreaterThan(1);
    expect(alive.glow!.y).toBeLessThan(1.6);
    const col = geometry(dead).getAttribute('color');
    for (let i = 0; i < col.count; i++) expect(Math.abs(col.getX(i) - col.getZ(i))).toBeLessThan(0.06);
  });

  test('the sap root: a low arch with a small pale glow', () => {
    const { weeping } = DEEP_LOOKS.sap;
    expect(weeping.glow).toMatchObject({ size: 0.8 });
    const b = bounds(weeping);
    expect(b.max.y).toBeGreaterThan(0.5);
    expect(b.max.y).toBeLessThan(0.8);
    expect(b.max.x - b.min.x).toBeGreaterThan(1);
    expect(b.max.x - b.min.x).toBeLessThan(2);
  });

  test("Kit's route (ending 14, spec 10.3) is drawn from the route's own marks: a hold crossed in chalk at each, the rim's on the coping, a stone shelf under each ledge's perch, and nothing else", () => {
    const { chalked } = DEEP_LOOKS.route;
    expect(chalked.glow).toBeUndefined();
    const g = geometry(chalked), pos = g.getAttribute('position'), col = g.getAttribute('color');
    const site = climbSite(), marks = routeMarks();
    // Its frame: the origin on the ground under the route's line, at the wall's face, +z out into the yard.
    /** The triangles' corners within `r` m of (x, y) on the face, and whether any of them is pale chalk. */
    const near = (x: number, y: number, r: number): { count: number; pale: boolean; out: number } => {
      let count = 0, pale = false, out = 0;
      for (let i = 0; i < pos.count; i++) {
        if (Math.hypot(pos.getX(i) - x, pos.getY(i) - y) > r) continue;
        count++;
        out = Math.max(out, pos.getZ(i));
        if (col.getX(i) > 0.7 && col.getY(i) > 0.65 && col.getZ(i) > 0.5) pale = true;
      }
      return { count, pale, out };
    };
    const overhang = (CAP_W - CONFIG.WALL_T) / 2;
    marks.forEach((m, i) => {
      const rim = i === marks.length - 1;
      const at = near(m.x - site.x, rim ? CONFIG.WALL_H - CAP_H / 2 : m.y, 0.4);
      expect(at.count, `mark ${i}`).toBeGreaterThan(0);
      expect(at.pale, `mark ${i}`).toBe(true);
      // Proud of what it is chalked on: the face, or for the rim the coping, which overhangs it.
      expect(at.out, `mark ${i}`).toBeGreaterThan((rim ? overhang : 0) + 0.1);
      expect(at.out, `mark ${i}`).toBeLessThan((rim ? overhang : 0) + 0.2);
    });
    // The two shelves: stone jutting half a metre under where you stand to rest, on the route's line.
    for (const at of ROUTE.ledges) {
      const top = perchOf(at).y;
      let out = 0, n = 0, highest = -Infinity;
      for (let i = 0; i < pos.count; i++) {
        if (Math.abs(pos.getX(i)) > 0.36 || pos.getY(i) > top + 1e-4 || pos.getY(i) < top - 0.2) continue;
        n++;
        out = Math.max(out, pos.getZ(i));
        highest = Math.max(highest, pos.getY(i));
      }
      expect(n, `ledge ${at}`).toBeGreaterThan(0);
      expect(highest, `ledge ${at}`).toBeCloseTo(top, 4); // a float32's worth, 18 m up
      expect(out, `ledge ${at}`).toBeCloseTo(0.5 + 0.03, 5); // the stone, and the chalk line along its lip
    }
    // All of it on the one wall segment, from the first mark to the wall's top, and no face of it in the wall's plane.
    const b = bounds(chalked);
    expect(b.min.y).toBeGreaterThan(1.8);
    expect(b.max.y).toBeLessThanOrEqual(CONFIG.WALL_H);
    expect(Math.max(-b.min.x, b.max.x)).toBeLessThan(1);
    expect(b.max.z).toBeLessThanOrEqual(0.5 + 0.03);
    for (let i = 0; i < pos.count; i++) expect(Math.abs(pos.getZ(i)) > 1e-3 && Math.abs(pos.getZ(i) - overhang) > 1e-3, `corner ${i}`).toBe(true);
    expect(triangles(chalked)).toBeLessThanOrEqual(480);
  });

  test("a mark's cross is on its stone, front and underside, clear of the ivy: no chalk lies on the wall itself (blind round 5: strokes on the wall read as a bird, or the leaves hid them)", () => {
    const g = geometry(DEEP_LOOKS.route.chalked), pos = g.getAttribute('position'), col = g.getAttribute('color'), nor = g.getAttribute('normal');
    const site = climbSite(), marks = routeMarks();
    marks.slice(0, -1).forEach((m, i) => {
      let front = 0, under = 0;
      for (let v = 0; v < pos.count; v++) {
        if (Math.abs(pos.getX(v) - (m.x - site.x)) > 0.3 || Math.abs(pos.getY(v) - m.y) > 0.17) continue;
        if (!(col.getX(v) > 0.7 && col.getY(v) > 0.65 && col.getZ(v) > 0.5)) continue; // chalk only
        expect(pos.getZ(v), `mark ${i}`).toBeGreaterThan(1e-3); // out from the wall's face
        if (pos.getZ(v) > 0.18) front++;
        else if (nor.getY(v) < 0) under++;
      }
      expect(front, `mark ${i}: the face's two strokes`).toBeGreaterThanOrEqual(8);
      expect(under, `mark ${i}: the underside's two`).toBeGreaterThanOrEqual(8);
    });
  });

  test('NG-1: the lit mark is larger and whiter than every other, and nothing else about the route changes: the same boxes, the same triangles, one draw', () => {
    const site = climbSite(), marks = routeMarks();
    const plain = geometry(DEEP_LOOKS.route.chalked);
    /** The corners of `g` about mark `i` on the face (clear of a ledge's shelf above it): how wide and high they spread, and the whitest of them. */
    const about = (g: THREE.BufferGeometry, i: number): { w: number; h: number; white: number; out: number; n: number } => {
      const pos = g.getAttribute('position'), col = g.getAttribute('color');
      const rim = i === marks.length - 1, x = marks[i].x - site.x, y = rim ? CONFIG.WALL_H - CAP_H / 2 : marks[i].y;
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, white = 0, out = 0, n = 0;
      for (let v = 0; v < pos.count; v++) {
        if (Math.abs(pos.getX(v) - x) > 0.62 || Math.abs(pos.getY(v) - y) > 0.4) continue;
        n++;
        x0 = Math.min(x0, pos.getX(v));
        x1 = Math.max(x1, pos.getX(v));
        y0 = Math.min(y0, pos.getY(v));
        y1 = Math.max(y1, pos.getY(v));
        out = Math.max(out, pos.getZ(v));
        white = Math.max(white, Math.min(col.getX(v), col.getY(v), col.getZ(v)));
      }
      return { w: x1 - x0, h: y1 - y0, white, out, n };
    };
    for (let lit = 1; lit < marks.length; lit++) {
      const look = DEEP_LOOKS.route[`next${lit}`], g = geometry(look);
      expect(look.shadow, `next${lit}`).toBe(false);
      expect(triangles(look), `next${lit}`).toBe(triangles(DEEP_LOOKS.route.chalked));
      for (let i = 0; i < marks.length; i++) {
        const now = about(g, i), was = about(plain, i);
        if (i !== lit) {
          expect(now, `next${lit}, mark ${i}`).toEqual(was); // every other mark as it was
          continue;
        }
        expect(now.n, `next${lit}`).toBe(was.n);
        expect(now.w, `next${lit}`).toBeGreaterThan(was.w * 1.45); // half as wide again
        expect(now.w * now.h, `next${lit}`).toBeGreaterThan(was.w * was.h * (i === marks.length - 1 ? 1.6 : 2)); // and twice the stone (the rim's no higher than its coping)
        expect(now.white, `next${lit}`).toBeGreaterThan(was.white + 0.1); // whiter
        expect(now.out, `next${lit}`).toBeGreaterThan(was.out); // and prouder of the stone
      }
      // The rim's is on the coping, and stays under the wall's top.
      expect(bounds(look).max.y, `next${lit}`).toBeLessThanOrEqual(CONFIG.WALL_H);
      expect(Math.max(-bounds(look).min.x, bounds(look).max.x), `next${lit}`).toBeLessThan(CONFIG.CELL / 2 - CONFIG.WALL_T); // on the one wall segment
    }
    expect(DEEP_LOOKS.route.next0).toBeUndefined(); // the first mark is the Use at the foot: never lit
    expect(DEEP_LOOKS.route[`next${marks.length}`]).toBeUndefined();
  });

  test('the garden is drawn from its plan: every hedge 2 m high, the tree over them, on a lawn in a meadow', () => {
    const g = gardenPlan();
    const pos = geometry(DEEP_LOOKS.garden['*']).getAttribute('position');
    const tops = new Set<string>();
    for (let i = 0; i < pos.count; i++) if (Math.abs(pos.getY(i) - 2) < 1e-6) tops.add(`${cm(pos.getX(i))},${cm(pos.getZ(i))}`);
    for (const h of g.hedges) {
      for (const x of [h.x0, h.x1]) for (const z of [h.z0, h.z1]) expect(tops.has(`${cm(x)},${cm(z)}`), JSON.stringify(h)).toBe(true);
    }
    const b = bounds(DEEP_LOOKS.garden['*']);
    expect(b.max.y).toBeGreaterThan(4);
    expect(b.max.y).toBeLessThan(8);
    expect(b.max.x).toBeGreaterThanOrEqual(g.size / 2);
    expect(Math.abs(b.max.y - b.min.y)).toBeLessThan(10);
  });

  test('BG-7: from above the garden reads as a garden maze: dark hedges on pale walks, a lawn at its heart and round it, a path out from its gate', () => {
    // It was hedges on a lawn in a meadow, three greens that the 42 m of air between washed to one. A hedge's green was a
    // quarter of the lawn's light; now it is under a tenth of the walk it stands on.
    const g = gardenPlan();
    const parts = DEEP_LOOKS.garden['*'].parts().map((p) => ({
      box: new THREE.Box3().setFromBufferAttribute(p.geo.getAttribute('position') as THREE.BufferAttribute), color: p.color,
    }));
    /** What the eye above sees at (x, z): the colour of the part whose top is highest there. */
    const seen = (x: number, z: number): number => {
      const over = parts.filter(({ box }) => x > box.min.x && x < box.max.x && z > box.min.z && z < box.max.z);
      return over.reduce((a, b) => (b.box.max.y > a.box.max.y ? b : a)).color;
    };
    /** A colour's light, as the lighting sees it (linear). */
    const light = (hex: number): number => {
      const c = new THREE.Color(hex);
      return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    };
    const half = g.size / 2;
    const hedge = seen((g.hedges[0].x0 + g.hedges[0].x1) / 2, (g.hedges[0].z0 + g.hedges[0].z1) / 2);
    for (const h of g.hedges) expect(seen((h.x0 + h.x1) / 2, (h.z0 + h.z1) / 2)).toBe(hedge);
    // The walks: the outer walk, the middle walk, the gate and the two rings' gaps, all one pale gravel.
    const walk = seen(14.5, 0);
    for (const [x, z] of [[-14.5, 5], [0, -14.5], [0, 14.5], [8.5, 8], [0, -8.5], [-8.5, -8], [0, half - 0.5], [0, -11.5], [-3, 5.5]]) {
      expect(seen(x, z), `walk at ${x}, ${z}`).toBe(walk);
    }
    // The lawn: the court round the tree, and a mown verge round the outer hedge. The meadow lies past it.
    const lawn = seen(3.5, 3.5);
    for (const [x, z] of [[-3.5, 3.5], [3.5, -3.5], [-4.5, -4.5], [half + 1, 0], [-half - 1, 6], [8, -half - 1]]) expect(seen(x, z), `lawn at ${x}, ${z}`).toBe(lawn);
    const meadow = seen(half + 20, 0);
    expect(seen(-half - 30, 10)).toBe(meadow);
    // A path leads out from the gate, across the verge and the meadow, as wide as the gate.
    for (const z of [half + 1, half + 10, half + 30]) expect(seen(0, z), `the path at z ${z}`).toBe(walk);
    expect(seen((g.gate.x1 - g.gate.x0) / 2 + 1, half + 10)).toBe(meadow);
    expect(new Set([hedge, walk, lawn, meadow]).size).toBe(4);
    // The contrast that reads through the air: the walks far paler than the hedges, the lawn between them, the meadow duller than the lawn.
    expect(light(walk) / light(hedge)).toBeGreaterThan(10);
    expect(light(walk) / light(lawn)).toBeGreaterThan(1.8);
    expect(light(lawn) / light(hedge)).toBeGreaterThan(4);
    expect(light(lawn) / light(meadow)).toBeGreaterThan(1.2);
    // The hedges are green still, not black: their green over their red and blue.
    const hc = new THREE.Color(hedge);
    expect(hc.g).toBeGreaterThan(hc.r * 2);
    expect(hc.g).toBeGreaterThan(hc.b * 2);
    // No two tops lie in one plane where they overlap (they would shimmer from 42 m): the ground's layers are 3 cm apart.
    const tops = [...new Set(parts.filter(({ box }) => box.max.y < 0.1).map(({ box }) => Math.round(box.max.y * 1000)))].sort((a, b) => a - b);
    expect(tops.length).toBeGreaterThanOrEqual(4);
    for (let i = 1; i < tops.length; i++) expect(tops[i] - tops[i - 1]).toBeGreaterThanOrEqual(30);
    expect(triangles(DEEP_LOOKS.garden['*'])).toBeLessThanOrEqual(DEEP_TRIS.garden);
  });

  // ---- the house, as the movies stand it ----

  const world = createWorld(1);
  const ctx: AnchorCtx = {
    player: { x: 0, z: 0, yaw: 0 },
    npc: () => ({ x: 0, z: 0, yaw: 0 }),
    place: () => ({ x: 0, z: 0, yaw: 0 }),
    site: exitSites(world.exit),
  };
  /** The house's own frame, stood where the movies' prop cue stands it (the plan's `at`, through the scene's yaw). */
  const HOUSE_AT: At = { ref: 'exit', fwd: 13, right: 12, turn: -Math.PI / 2 };
  const house = new THREE.Object3D();
  const placed = resolveAt(HOUSE_AT, ctx);
  house.position.set(placed.x, 0, placed.z);
  house.rotation.y = propYawFromScene(placed.yaw);
  house.updateMatrixWorld(true);
  const local = (at: At): THREE.Vector3 => {
    const p = resolveAt(at, ctx);
    return house.worldToLocal(new THREE.Vector3(p.x, 0, p.z));
  };

  test('the house stands clear of the stand: 3 m from every Husk place to its centre, and 1 m to its walls and roof', () => {
    const layout = standLayout(world.exit, world.seed, Array.from({ length: 20 }, (_, i) => i), []);
    expect(layout.husks).toHaveLength(20);
    const b = bounds(DEEP_LOOKS.house.door).union(bounds(DEEP_LOOKS.house.lit)).union(bounds(DEEP_LOOKS.house.dark));
    expect(b.max.x - b.min.x).toBeGreaterThanOrEqual(4); // 4 m wide, and its eaves
    expect(b.max.x - b.min.x).toBeLessThan(5);
    for (const h of layout.husks) {
      expect(Math.hypot(h.x - placed.x, h.z - placed.z), `husk ${h.id}`).toBeGreaterThanOrEqual(3);
      const p = house.worldToLocal(new THREE.Vector3(h.x, 0, h.z));
      const dx = Math.max(b.min.x - p.x, 0, p.x - b.max.x), dz = Math.max(b.min.z - p.z, 0, p.z - b.max.z);
      expect(Math.hypot(dx, dz), `husk ${h.id}`).toBeGreaterThanOrEqual(1);
    }
    expect(Math.hypot(layout.you.x - placed.x, layout.you.z - placed.z)).toBeGreaterThan(10);
  });

  test("BG-6: the maker in her open door is one body: her head sits on a neck let into her shoulders, and nothing of her floats", () => {
    // Her head was a ball whose foot stood 1.5 cm over her shoulders' top: a gap of lit doorway showed under it.
    const figure = DEEP_LOOKS.house.door.parts().filter((p) => p.color === 0x1c1917);
    expect(figure).toHaveLength(6); // legs, chest, two arms, a neck, a head
    expect(DEEP_LOOKS.house.lit.parts().filter((p) => p.color === 0x1c1917)).toHaveLength(0); // she is there only once her door is open
    const boxes = figure.map((p) => new THREE.Box3().setFromBufferAttribute(p.geo.getAttribute('position') as THREE.BufferAttribute));
    const head = boxes.reduce((a, b) => (b.max.y > a.max.y ? b : a));
    const rest = boxes.filter((b) => b !== head);
    const neck = rest.reduce((a, b) => (b.max.y > a.max.y ? b : a));
    const shoulders = Math.max(...rest.filter((b) => b !== neck).map((b) => b.max.y));
    expect(neck.max.x - neck.min.x).toBeLessThan((head.max.x - head.min.x) * 0.6); // a neck: narrower than her head
    expect(shoulders - neck.min.y).toBeGreaterThanOrEqual(0.02); // let into her shoulders
    expect(neck.max.y - head.min.y).toBeGreaterThanOrEqual(0.03); // and into her head
    expect(head.min.y - shoulders).toBeGreaterThan(0); // her head clear of her shoulders, as a head is: on its neck
    expect(head.min.y - shoulders).toBeLessThan(0.05);
    // One above the other on her middle line, and she is a person's height.
    for (const b of [neck, head]) expect((b.min.x + b.max.x) / 2).toBeCloseTo((boxes[0].min.x + boxes[0].max.x) / 2, 3);
    const feet = Math.min(...boxes.map((b) => b.min.y));
    expect(head.max.y - feet).toBeGreaterThan(1.65);
    expect(head.max.y - feet).toBeLessThan(1.75);
  });

  test("the house's door is toward the door's axis: the movie's camera faces it, and Hollis's mark is 0.7 m out from it", () => {
    const { dark, lit, door } = DEEP_LOOKS.house;
    const shut = bounds(lit), open = bounds(door);
    // The camera of ending 8 (`exit` fwd 13, right 8) is 4 m out on the house's -z side, square to its middle.
    const camera = local({ ref: 'exit', fwd: 13, right: 8 });
    expect(camera.x).toBeCloseTo(0, 6);
    expect(camera.z).toBeCloseTo(-4, 6);
    // Hollis's mark (`exit` fwd 12.5, right 10.5) is outside the house, in front of its door.
    const mark = local({ ref: 'exit', fwd: 12.5, right: 10.5 });
    expect(mark.x).toBeCloseTo(-0.5, 6);
    expect(mark.z).toBeCloseTo(-1.5, 6);
    expect(mark.z).toBeLessThan(shut.min.z - 0.2);
    // The open door's leaf swings out on that side, away from the mark; nothing else of the house moves.
    expect(open.min.z).toBeLessThan(shut.min.z - 0.3);
    expect(open.max.z).toBeCloseTo(shut.max.z, 6);
    const pos = geometry(door).getAttribute('position'), col = geometry(door).getAttribute('color');
    // The dark figure stands in the doorway at the mark's x, within 0.8 m of the mark, and no part of the door is nearer than 0.3 m.
    const figure = new THREE.Box3(), dim = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      dim.fromBufferAttribute(pos, i);
      if (col.getX(i) + col.getY(i) + col.getZ(i) < 0.04 && dim.z < shut.min.z + 0.5) figure.expandByPoint(dim);
      if (dim.y < 1.9) expect(Math.hypot(dim.x - mark.x, dim.z - mark.z), `point ${i}`).toBeGreaterThan(0.3);
    }
    expect(figure.isEmpty()).toBe(false);
    expect((figure.min.x + figure.max.x) / 2).toBeCloseTo(mark.x, 2);
    expect(figure.max.y).toBeGreaterThan(1.6);
    expect(figure.max.y).toBeLessThan(2.1);
    expect(mark.z).toBeLessThan(figure.min.z);
    expect(figure.min.z - mark.z).toBeLessThan(0.8);
    // The window's glow: warm, on the front wall right of the door, lit and with the door open; dark, none.
    expect(dark.glow).toBeUndefined();
    expect(door.glow).toBe(lit.glow);
    expect(lit.glow!.x).toBeGreaterThan(0.5);
    expect(lit.glow!.z).toBeLessThan(-0.8);
    expect(lit.glow!.z).toBeGreaterThan(-1);
    const warm = new THREE.Color(lit.glow!.color);
    expect(warm.r).toBeGreaterThan(warm.b * 2);
    expect(triangles(door)).toBeGreaterThan(triangles(lit));
  });
});

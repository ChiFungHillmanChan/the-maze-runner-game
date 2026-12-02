import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import {
  BASE_PATHS, BASE_PROPS, BASE_SOLIDS, footprint, hasFront, toWorld, type BaseKind, type BaseProp,
} from '../../src/core/baseLayout';
import { dutyBoardWords } from '../../src/people/dutyBoard';
import { PLACE_SLOTS, placeSpot } from '../../src/people/places';
import { WALK_GRAPH } from '../../src/people/walkGraph';
import { CONFIG } from '../../src/config';
import { CAR_H, CageView, FIRE_INTENSITY, ROPE_LAY, YOKE_TOP, buildBase, cagePose, propParts, propYaw } from '../../src/render/base';
import { BASE_CALLS_HIGH, type BaseLook } from '../../src/render/base/compose';
import { PULLEY_Y } from '../../src/render/base/lift';
import { PLANK_BAND } from '../../src/render/base/materials';
import type { BaseWords } from '../../src/render/base/words';
import { awareIn } from '../../src/render/gfx/aware';
import { sessionSurfaces } from '../../src/render/gfx/surfaces';
import { WIND } from '../../src/render/gfx/wind';
import type { Part } from '../../src/render/props';
import { makeTextures } from '../../src/render/textures';
import { drawCost } from './drawCost';

const tex = makeTextures();
const one = (kind: BaseKind): BaseProp => BASE_PROPS.find((p) => p.kind === kind)!;
/** Head height: below it, what is drawn must be what the player bumps into. */
const HEAD = 2;

function vertices(parts: Part[]): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (const { geo } of parts) {
    const pos = geo.getAttribute('position');
    for (let i = 0; i < pos.count; i++) out.push(new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)));
  }
  return out;
}
const allParts = (p: BaseProp) => {
  const { stone, plain } = propParts(p);
  return [...stone, ...plain];
};
const box = (o: THREE.Object3D) => {
  o.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(o);
};

describe('the base, built (spec §5.3)', () => {
  test("each prop is drawn turned to its front: its frame's (along, out) lands where core's toWorld puts it", () => {
    const o = new THREE.Object3D();
    for (const p of BASE_PROPS) {
      o.position.set(p.x, 0, p.z);
      o.rotation.set(0, propYaw(p), 0);
      o.updateMatrixWorld(true);
      for (const [a, b] of [[1.5, 0.5], [-2, 1], [0.3, -1.7]]) {
        const w = new THREE.Vector3(a, 0, b).applyMatrix4(o.matrixWorld);
        const t = toWorld(p, a, b);
        expect(w.x).toBeCloseTo(t.x, 6);
        expect(w.z).toBeCloseTo(t.z, 6);
      }
    }
  });

  test('below head height every solid prop is drawn on its footprint: nothing pokes out unsolid, and the box is filled', () => {
    for (const p of BASE_PROPS.filter((q) => q.solid || q.kind === 'shelter')) {
      const b = footprint(p);
      const low = vertices(allParts(p)).filter((v) => v.y < HEAD);
      expect(low.length, p.id).toBeGreaterThan(0);
      const xs = low.map((v) => v.x), zs = low.map((v) => v.z);
      // Within a door's or a sill's depth of the box, which is less than the player's radius.
      expect(Math.min(...xs), p.id).toBeGreaterThanOrEqual(b.minX - 0.12);
      expect(Math.max(...xs), p.id).toBeLessThanOrEqual(b.maxX + 0.12);
      expect(Math.min(...zs), p.id).toBeGreaterThanOrEqual(b.minZ - 0.12);
      expect(Math.max(...zs), p.id).toBeLessThanOrEqual(b.maxZ + 0.12);
      // And no invisible wall: the drawn part reaches each side of the box.
      expect(Math.min(...xs), p.id).toBeLessThanOrEqual(b.minX + 0.3);
      expect(Math.max(...xs), p.id).toBeGreaterThanOrEqual(b.maxX - 0.3);
      expect(Math.min(...zs), p.id).toBeLessThanOrEqual(b.minZ + 0.3);
      expect(Math.max(...zs), p.id).toBeGreaterThanOrEqual(b.maxZ - 0.3);
    }
  });

  test('every building stays under 10 m, a third of the walls; the bell tower stands 14 m with its bell hung inside it', () => {
    for (const p of BASE_PROPS) {
      const top = Math.max(...vertices(allParts(p)).map((v) => v.y));
      if (p.kind === 'bellTower') expect(top).toBeCloseTo(14, 2);
      else expect(top).toBeLessThan(10);
    }
    const g = buildBase(tex);
    const bell = box(g.bell);
    const t = footprint(one('bellTower'));
    const c = bell.getCenter(new THREE.Vector3());
    expect(c.x > t.minX && c.x < t.maxX && c.z > t.minZ && c.z < t.maxZ).toBe(true);
    expect(bell.min.y).toBeGreaterThan(10);
    expect(bell.max.y).toBeLessThan(13);
  });

  test('every building has a door on its front: drawn parts stand proud of the front face at its middle', () => {
    for (const p of BASE_PROPS.filter((q) => hasFront(q.kind) && q.kind !== 'shelter' && q.kind !== 'pen')) {
      const face = toWorld(p, 0, p.d / 2);
      const proud = vertices(allParts(p)).filter((v) => {
        const along = toWorld(p, 0, p.d / 2 + 0.03);
        const out = (v.x - face.x) * (along.x - face.x) / 0.03 + (v.z - face.z) * (along.z - face.z) / 0.03;
        // A door stands proud of the face by more than a beam or a sill does, from the ground up.
        return out > 0.04 && v.y < 1 && Math.hypot(v.x - face.x, v.z - face.z) < 1.5;
      });
      expect(proud.length, p.id).toBeGreaterThan(0);
    }
  });

  test("the pen's gate, in the middle of its front, is braced corner to corner", () => {
    const pen = one('pen');
    const front = toWorld(pen, 0, pen.d / 2);
    const braces = propParts(pen).plain.map((q) => {
      q.geo.computeBoundingBox();
      return q.geo.boundingBox!;
    }).filter((b) => {
      const along = pen.turn === 0 ? b.max.x - b.min.x : b.max.z - b.min.z;
      const mid = b.getCenter(new THREE.Vector3());
      return along > 2.2 && b.max.y - b.min.y > 0.6 && Math.hypot(mid.x - front.x, mid.z - front.z) < 0.2;
    });
    expect(braces).toHaveLength(1);
  });

  test('the campfire\'s light burns where it stands, flickering, and casts no shadow', () => {
    const g = buildBase(tex);
    const fire = one('campfire');
    expect(g.fire.position.x).toBeCloseTo(fire.x);
    expect(g.fire.position.z).toBeCloseTo(fire.z);
    expect(g.fire.castShadow).toBe(false);
    const seen = new Set<number>();
    for (const t of [0, 0.3, 0.7, 1.1]) {
      g.update(t);
      seen.add(g.fire.intensity);
    }
    expect(seen.size).toBeGreaterThan(1);
  });

  test('the base is the composed look, the bell and the fire light', () => {
    const g = buildBase(makeTextures());
    expect(g.getObjectByName('baseLook')).toBeTruthy();
    for (const gone of ['baseStone', 'baseTimber', 'treeTrunks', 'treeCanopies', 'fireSeats', 'bedroll']) expect(g.getObjectByName(gone), gone).toBeUndefined();
    const lights: THREE.Object3D[] = []; g.traverse((o) => { if ((o as THREE.Light).isLight) lights.push(o); }); expect(lights).toEqual([g.fire]);
    const c = drawCost(g); expect(c.draws + c.casting).toBeLessThanOrEqual(BASE_CALLS_HIGH);
  });

  test("showDutyBoard paints the day's words on the board", () => {
    const g = buildBase(makeTextures());
    g.showDutyBoard(dutyBoardWords(4, null, false));
    const painter = (g.getObjectByName('baseWords') as BaseWords).painter;
    expect(painter.painted).toContain('Day 4.');
    expect(painter.painted).toContain('No duty today.');
  });

  test('setFelled fells the forest; update moves the wind and flickers the fire without chance', () => {
    const g = buildBase(makeTextures()); g.setFelled(4); expect((g.getObjectByName('baseLook') as BaseLook).forest.felled).toBe(4);
    g.update(7.25); expect(WIND.uTime.value).toBe(7.25); const a = g.fire.intensity; g.update(7.25); expect(g.fire.intensity).toBe(a);
    expect(a / FIRE_INTENSITY).toBeGreaterThan(0.78);
  });

  test('B7: the campfire\'s mean is 12, so base-night\'s dark tail clears its p10 bound on Low (desktop-3a: the fire\'s scenes as they were)', () => {
    expect(FIRE_INTENSITY).toBe(12);
  });

  test('two runs, one after the other (Review Focus 5)', () => {
    const a = buildBase(makeTextures()); a.setFelled(6); const b = buildBase(makeTextures());
    expect((b.getObjectByName('baseLook') as BaseLook).forest.felled).toBe(0);
  });

  test('every aware part of the look is under the base before it joins a scene, so the scene hears them all as it joins', () => {
    const g = buildBase(tex);
    const parts = awareIn(g);
    // The look's glass (on its root), the forest, the grass and the fire's effects, at least.
    expect(parts.length).toBeGreaterThanOrEqual(4);
    const scene = new THREE.Scene(), heard: unknown[] = [];
    scene.addEventListener('childadded', (e) => heard.push(...awareIn(e.child)));
    scene.add(g); // as Game adds it, built whole
    expect(heard).toEqual(parts);
  });

  test('what game/ and story/ hold of the base keeps its name and place: the group, the bell and its body, the fire light', () => {
    const g = buildBase(tex);
    expect(g.name).toBe('base');
    expect(g.bell.name).toBe('bell');
    expect(g.bell.parent).toBe(g);
    expect(g.bell.getObjectByName('bellBody')).toBeTruthy();
    expect(g.fire.name).toBe('campfireLight');
    expect(g.fire.parent).toBe(g);
    expect(g.fire.position.y).toBeCloseTo(0.9);
    expect(g.fire.distance).toBe(11);
    expect(g.fire.decay).toBe(2);
    expect(g.fire.color.getHex()).toBe(0xff9a4a);
    // The look hangs straight off the base, at the origin, so everything in it stands where composeBase puts it.
    const look = g.getObjectByName('baseLook')!;
    expect(look.parent).toBe(g);
    expect(look.position.toArray()).toEqual([0, 0, 0]);
    expect(look.rotation.toArray().slice(0, 3)).toEqual([0, 0, 0]);
  });

  test('the board, woodpile and herb bed are drawn: a board on posts, a stack of logs, a bed of herbs low enough to walk over', () => {
    const board = vertices(allParts(one('board'))), pile = vertices(allParts(one('woodpile'))), herbs = vertices(allParts(one('herbBed')));
    // The board: a slab on two posts, taller than a person's chest, its boards above the knee.
    expect(Math.max(...board.map((v) => v.y))).toBeGreaterThan(1.8);
    expect(board.some((v) => v.y > 1.4)).toBe(true);
    // Its notices and their nails are pinned to the plank's face: their backs within 1 cm of it, never floating off it.
    const p = one('board');
    const toLocal = new THREE.Matrix4().compose(new THREE.Vector3(p.x, 0, p.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), propYaw(p)),
      new THREE.Vector3(1, 1, 1)).invert();
    const local = allParts(p).map((q) => new THREE.Box3().setFromBufferAttribute(q.geo.getAttribute('position') as THREE.BufferAttribute).applyMatrix4(toLocal));
    // The plank: the part as wide as the board, a metre and more tall.
    const plank = local.find((b) => b.max.x - b.min.x > p.w - 0.01 && b.max.y - b.min.y > 1)!;
    expect(plank).toBeDefined();
    const pinned = local.filter((b) => b !== plank && b.min.z > (plank.min.z + plank.max.z) / 2 && b.min.y > plank.min.y && b.max.y < plank.max.y);
    expect(pinned.length).toBeGreaterThanOrEqual(8); // four notices, a nail on each
    for (const b of pinned) expect(Math.abs(b.min.z - plank.max.z)).toBeLessThanOrEqual(0.01);
    // The pile: knee to chest high, stacked in rows.
    expect(Math.max(...pile.map((v) => v.y))).toBeGreaterThan(0.6);
    expect(Math.max(...pile.map((v) => v.y))).toBeLessThan(1.6);
    expect(pile.length).toBeGreaterThan(300);
    // The herb bed is walkable: nothing above the knee, nothing outside the plot, and plenty of plants in it.
    const b = footprint(one('herbBed'));
    expect(herbs.length).toBeGreaterThan(300);
    for (const v of herbs) {
      expect(v.y).toBeLessThanOrEqual(0.9);
      expect(v.x >= b.minX - 0.01 && v.x <= b.maxX + 0.01 && v.z >= b.minZ - 0.01 && v.z <= b.maxZ + 0.01).toBe(true);
    }
  });

  test('the hatch opens and the cage rises over liftSeconds; at rest it is closed', () => {
    const { hatch, liftSeconds } = CONFIG.CAGE;
    const shaft = footprint(one('cage'));
    const v = new CageView();
    const leaves = v.getObjectByName('cageLeaves') as THREE.InstancedMesh;
    const car = v.getObjectByName('cageCar')!;
    const crates = v.getObjectByName('cageCrates')!;
    /** The ground the two leaves cover, along the hatch's x, and the car's top, or null while it is not drawn. */
    const shown = (s: number | null, withCrates = false) => {
      v.pose(s, withCrates);
      v.updateMatrixWorld(true); // turned to the hatch's frame, as the scene would
      const m = new THREE.Matrix4(), b = new THREE.Box3();
      leaves.geometry.computeBoundingBox();
      let cover = 0;
      if (leaves.visible) {
        for (let i = 0; i < leaves.count; i++) {
          leaves.getMatrixAt(i, m);
          b.copy(leaves.geometry.boundingBox!).applyMatrix4(m);
          cover += b.max.x - b.min.x;
        }
      }
      return { cover, top: car.visible ? box(car).max.y : null, crates: crates.visible };
    };
    // The opening inside the curb, which the leaves cover shut.
    const opening = shown(null).cover;
    expect(opening).toBeGreaterThan(shaft.maxX - shaft.minX - 1);
    // At rest, and before the rise begins: shut, the cage down out of sight, no crates.
    for (const s of [null, -5, 0]) expect(shown(s)).toEqual({ cover: opening, top: null, crates: false });
    expect(cagePose(null)).toEqual({ open: 0, lift: 0 });
    // The leaves slide apart over CAGE.hatch s, the cage still down.
    expect(cagePose(hatch / 2).open).toBeCloseTo(0.5, 5);
    expect(shown(hatch / 2).cover).toBeCloseTo(opening / 2, 1);
    expect(shown(hatch / 2).top).toBeNull();
    expect(shown(hatch).cover).toBe(0);
    expect(cagePose(hatch)).toEqual({ open: 1, lift: 0 });
    // Then it comes up the shaft over liftSeconds, steadily, its top above the ground once it is up.
    let prev = -Infinity;
    for (let k = 1; k <= 8; k++) {
      const top = shown(hatch + (liftSeconds * k) / 8).top!;
      expect(top, `lift ${k}/8`).toBeGreaterThan(prev);
      prev = top;
    }
    expect(cagePose(hatch + liftSeconds / 2).lift).toBeCloseTo(0.5, 5);
    const up = shown(hatch + liftSeconds, true);
    expect(up.top).toBeGreaterThan(2);
    expect(up.crates).toBe(true);
    expect(shown(hatch + liftSeconds + 100, true)).toEqual(up); // and it stays up
    // The car fits the shaft: inside the curb.
    const carBox = box(car);
    expect(carBox.min.x).toBeGreaterThan(shaft.minX);
    expect(carBox.max.x).toBeLessThan(shaft.maxX);
    expect(carBox.min.z).toBeGreaterThan(shaft.minZ);
    expect(carBox.max.z).toBeLessThan(shaft.maxZ);
    // The crates stand by the hatch, outside its curb, clear of the rim's slots, and are knee to waist high.
    const c = box(crates);
    expect(c.max.y).toBeLessThan(1.2);
    expect(c.intersectsBox(new THREE.Box3(new THREE.Vector3(shaft.minX, 0, shaft.minZ), new THREE.Vector3(shaft.maxX, 2, shaft.maxZ)))).toBe(false);
    for (let i = 0; i < PLACE_SLOTS.cage; i++) {
      const s = placeSpot('cage', i);
      expect(c.distanceToPoint(new THREE.Vector3(s.x, 0.5, s.z)), `rim slot ${i}`).toBeGreaterThan(0.6);
    }
    // By the hatch: tucked into the grass corner nearest it, where the two cross paths meet, so they read as the cage's
    // load and not as something by the Chart House. Every spot nearer is path (the crates' own test keeps them off it).
    const hatchAt = new THREE.Vector3(one('cage').x, 0, one('cage').z);
    expect(Math.hypot(c.getCenter(new THREE.Vector3()).x - hatchAt.x, c.getCenter(new THREE.Vector3()).z - hatchAt.z)).toBeLessThan(8);
    expect(c.distanceToPoint(hatchAt), 'nearest crate edge to the hatch').toBeLessThan(6.5);
    // Back to rest: shut again.
    expect(shown(null)).toEqual({ cover: opening, top: null, crates: false });
    v.dispose();
  });

  test('the cage\'s storyPose at lift 0 is 40 m down with the hatch shut, and at lift 1 it is at the ground, the hatch open', () => {
    const v = new CageView();
    const leaves = v.getObjectByName('cageLeaves') as THREE.InstancedMesh;
    const car = v.getObjectByName('cageCar')!;
    v.storyPose(0, 0);
    expect(leaves.visible).toBe(true);
    expect(car.visible).toBe(true);
    expect(box(car).min.y).toBeCloseTo(-40, 0);
    const rope = box(v.getObjectByName('cageRope')!); // the rope runs down the shaft to the cage's top
    expect(rope.min.y).toBeCloseTo(box(car).max.y, 1);
    v.storyPose(1, 1);
    expect(leaves.visible).toBe(false);
    expect(box(car).min.y).toBeGreaterThan(-0.1);
    expect(box(car).min.y).toBeLessThan(0.5);
    v.storyPose(0.5, 0.5);
    expect(box(car).min.y).toBeCloseTo(-20, 0);
    v.pose(null, false); // base life takes it back to rest
    expect(car.visible).toBe(false);
    expect(leaves.visible).toBe(true);
    v.dispose();
  });

  test('the shut leaves meet in the middle with no seam between them, and clear the shaft when open', () => {
    const v = new CageView();
    const leaves = v.getObjectByName('cageLeaves') as THREE.InstancedMesh;
    const spans = (open: number) => {
      v.storyPose(0, open);
      v.updateMatrixWorld(true);
      const m = new THREE.Matrix4(), b = new THREE.Box3();
      leaves.geometry.computeBoundingBox();
      return Array.from({ length: leaves.count }, (_, i) => {
        leaves.getMatrixAt(i, m);
        b.copy(leaves.geometry.boundingBox!).applyMatrix4(m);
        return [b.min.x, b.max.x] as const;
      }).sort((p, q) => p[0] - q[0]);
    };
    // Shut: the inner edges meet or overlap, so a camera under the leaves sees no sky between them.
    const [west, east] = spans(0);
    expect(west[1]).toBeGreaterThanOrEqual(east[0]);
    // Open: the leaves are gone from the hatch (the mesh is hidden).
    v.storyPose(0, 1);
    expect(leaves.visible).toBe(false);
    v.dispose();
  });

  test('the cage\'s crates are not solid, so they stand clear of every path and walk-graph edge by a person\'s radius', () => {
    const R = CONFIG.PEOPLE.radius;
    const v = new CageView();
    const c = box(v.getObjectByName('cageCrates')!);
    const crates = { minX: c.min.x, maxX: c.max.x, minZ: c.min.z, maxZ: c.max.z };
    const pointGap = (x: number, z: number) => Math.hypot(Math.max(crates.minX - x, 0, x - crates.maxX), Math.max(crates.minZ - z, 0, z - crates.maxZ));
    /** The nearest a segment comes to the crates' box: the gap is convex along it, so a ternary search finds its least. */
    const segmentGap = (a: { x: number; z: number }, b: { x: number; z: number }) => {
      const at = (t: number) => pointGap(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
      let lo = 0, hi = 1;
      for (let i = 0; i < 80; i++) {
        const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3;
        if (at(m1) <= at(m2)) hi = m2; else lo = m1;
      }
      return Math.min(at(lo), at(0), at(1));
    };
    // Off every worn path (box to box), so nobody crossing the hatch's yard walks into them.
    BASE_PATHS.forEach((b, i) => {
      const gap = Math.hypot(Math.max(crates.minX - b.maxX, 0, b.minX - crates.maxX), Math.max(crates.minZ - b.maxZ, 0, b.minZ - crates.maxZ));
      expect(gap, `path ${i}`).toBeGreaterThanOrEqual(R);
    });
    // Off every walk-graph edge, and every place spot.
    WALK_GRAPH.adj.forEach((to, i) => {
      for (const j of to) if (j > i) expect(segmentGap(WALK_GRAPH.nodes[i], WALK_GRAPH.nodes[j]), `edge ${i}-${j}`).toBeGreaterThanOrEqual(R);
    });
    for (const place of Object.keys(PLACE_SLOTS) as (keyof typeof PLACE_SLOTS)[]) {
      for (let i = 0; i < PLACE_SLOTS[place]; i++) {
        const s = placeSpot(place, i);
        expect(pointGap(s.x, s.z), `${place} ${i}`).toBeGreaterThanOrEqual(R);
      }
    }
    // And clear of every solid, so they never hide in a wall or a trunk.
    for (const s of BASE_SOLIDS) expect(c.intersectsBox(new THREE.Box3(new THREE.Vector3(s.minX, 0, s.minZ), new THREE.Vector3(s.maxX, 3, s.maxZ)))).toBe(false);
    v.dispose();
  });

  test('the load rides in the car, inside its bars, clear of the gate and the way out; never with the car hidden', () => {
    const { hatch, liftSeconds } = CONFIG.CAGE;
    const up = hatch + liftSeconds, mid = hatch + 0.875 * liftSeconds;
    const v = new CageView();
    const crates = v.getObjectByName('cageCrates') as THREE.Mesh;
    const car = v.getObjectByName('cageCar')!;
    /** The crates' box in CageView's own frame (the group is turned to the hatch's front in the world). */
    const local = () => {
      crates.updateMatrix();
      crates.geometry.computeBoundingBox();
      return crates.geometry.boundingBox!.clone().applyMatrix4(crates.matrix);
    };
    const r3 = (n: number) => +n.toFixed(3);
    // The corner, unchanged by the lashings but for 0.015 over the top crate's lid: the corner wins over the load.
    v.pose(up, false, true);
    expect(crates.visible).toBe(true);
    v.pose(up, true, true);
    const b = local();
    expect([b.min.x, b.min.y, b.min.z, b.max.x, b.max.z].map(r3)).toEqual([-5.995, 0, 4.454, -4.414, 5.148]);
    expect(b.max.y).toBeCloseTo(1.015, 3);
    expect(crates.visible).toBe(true);
    // In the car: on its floor against the +z bars, inside the bars, and its vertices clear of the way out (R11).
    v.pose(mid, false, true);
    expect(car.visible).toBe(true);
    expect(crates.visible).toBe(true);
    const l = local(), floorTop = car.position.y + 0.08;
    expect(Math.max(-l.min.x, l.max.x, -l.min.z, l.max.z)).toBeLessThanOrEqual(0.95);
    expect(l.min.z).toBeGreaterThanOrEqual(0.2);
    expect(l.min.y).toBeCloseTo(floorTop, 3);
    const pos = crates.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) + crates.position.x, z = pos.getZ(i) + crates.position.z;
      const inGap = x > -0.705 && x < 0.465 && z < 0.2;
      expect(inGap, `vertex ${i}`).toBe(false);
    }
    // It rides the car: a later pose moves it with the floor.
    v.pose(hatch + 0.95 * liftSeconds, false, true);
    expect(local().min.y).toBeCloseTo(car.position.y + 0.08, 3);
    expect(local().min.y).toBeGreaterThan(floorTop);
    // Back to the corner, and the corner is the same box as before.
    v.pose(up, true, false);
    expect(local().min.x).toBeCloseTo(b.min.x, 6);
    expect(local().max.y).toBeCloseTo(b.max.y, 6);
    // Without the load, in the car's time, they are not shown; and never with the car hidden.
    v.pose(mid, false, false);
    expect(crates.visible).toBe(false);
    v.pose(hatch / 2, false, true);
    expect(car.visible).toBe(false);
    expect(crates.visible).toBe(false);
    v.pose(null, false, true);
    expect(crates.visible).toBe(false);
    v.dispose();
  });

  // Task 14: the cage's materials. Part 3 (base detail) adds the turning sheave and drum as one mesh; the rule still pins
  // every mesh the cage draws and its shadow flags: the leaves (instanced), the car, the crates and the wheels cast and take
  // shadows, the rope neither.
  test('the cage draws five meshes, casting as pinned, in smooth standard materials', () => {
    const v = new CageView();
    const all: THREE.Mesh[] = [];
    v.traverse((o) => { if (o instanceof THREE.Mesh) all.push(o); });
    expect(all.map((m) => m.name).sort()).toEqual(['cageCar', 'cageCrates', 'cageLeaves', 'cageRope', 'cageWheels']);
    const flags = Object.fromEntries(all.map((m) => [m.name, [m.castShadow, m.receiveShadow]]));
    expect(flags).toEqual({ cageLeaves: [true, true], cageCar: [true, true], cageCrates: [true, true], cageWheels: [true, true], cageRope: [false, false] });
    for (const m of all) {
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
        expect(mat, m.name).toBeInstanceOf(THREE.MeshStandardMaterial);
        expect((mat as THREE.MeshStandardMaterial).flatShading, m.name).toBe(false);
      }
    }
    v.dispose();
  });

  test("the cage's own draw cost: at rest 3 draws and 2 shadow calls, up with its crates 5 and 4", () => {
    const v = new CageView();
    const own = (): { draws: number; casting: number } => { const { draws, casting } = drawCost(v); return { draws, casting }; };
    v.pose(null, false);
    expect(own()).toEqual({ draws: 3, casting: 2 });
    v.pose(CONFIG.CAGE.hatch + CONFIG.CAGE.liftSeconds + 1, true);
    expect(own()).toEqual({ draws: 5, casting: 4 });
    // The load riding in the car: the car 2/2, the rope 1/0, the crates 1/1 and the wheels 1/1, the leaves gone.
    v.pose(CONFIG.CAGE.hatch + 0.875 * CONFIG.CAGE.liftSeconds, false, true);
    expect(own()).toEqual({ draws: 5, casting: 4 });
    v.dispose();
  });

  test("the rope reaches the dark as soon as the leaves part, though the car is not yet drawn", () => {
    const v = new CageView();
    const rope = v.getObjectByName('cageRope') as THREE.Mesh, car = v.getObjectByName('cageCar')!;
    for (const s of [0.5, 1, 1.5, 1.99]) {
      v.pose(s, false); // the leaves part-open (open in (0,1)), and the car still hidden
      expect(car.visible, `at ${s}`).toBe(false);
      expect(box(rope).min.y, `at ${s}`).toBeLessThanOrEqual(0.05);
    }
    v.pose(0, false); // shut: the rope ends at the leaves
    expect(box(rope).min.y).toBeGreaterThan(0.05);
    v.dispose();
  });

  /** The car's iron, in its own frame (its floor's underside at y = 0): each part a box, 36 vertices of a non-indexed geometry in a row. */
  const carIronBoxes = (car: THREE.Mesh): THREE.Box3[] => {
    const geo = car.geometry, pos = geo.getAttribute('position'), iron = geo.groups[1], out: THREE.Box3[] = [];
    expect(geo.index).toBeNull();
    expect(iron.count % 36).toBe(0);
    const p = new THREE.Vector3();
    for (let at = iron.start; at < iron.start + iron.count; at += 36) {
      const b = new THREE.Box3();
      for (let i = at; i < at + 36; i++) b.expandByPoint(p.fromBufferAttribute(pos, i));
      out.push(b);
    }
    return out;
  };

  test('the car: an iron cage of boxes, open at its way out, on a yoke and four chains', () => {
    const v = new CageView();
    v.storyPose(1, 1);
    const car = v.getObjectByName('cageCar') as THREE.Mesh;
    const iron = carIronBoxes(car), whole = new THREE.Box3();
    for (const b of iron) whole.union(b);
    const tris = car.geometry.groups[1].count / 3;
    expect(tris).toBeLessThanOrEqual(4000);
    expect(tris + car.geometry.groups[0].count / 3).toBeLessThanOrEqual(4000);
    // Nothing is below the floor's underside, nor beyond 1.035 m of its middle, and the yoke is the highest point.
    expect(whole.min.y).toBeGreaterThanOrEqual(-1e-6);
    for (const n of [whole.min.x, whole.max.x, whole.min.z, whole.max.z]) expect(Math.abs(n)).toBeLessThanOrEqual(1.035 + 1e-6);
    expect(whole.max.y).toBeCloseTo(CAR_H + YOKE_TOP, 6);
    // The yoke's ends are the bar's, 0.08 under its top; a box of the iron lies at each of them and at each top corner.
    const near = (x: number, y: number, z: number): number => Math.min(...iron.map((b) => b.distanceToPoint(new THREE.Vector3(x, y, z))));
    for (const sx of [-1, 1]) {
      expect(near(sx * 0.4, CAR_H + YOKE_TOP - 0.08, 0), `yoke end ${sx}`).toBeLessThanOrEqual(0.06);
      for (const sz of [-1, 1]) expect(near(sx * 0.97, CAR_H, sz * 0.97), `corner ${sx} ${sz}`).toBeLessThanOrEqual(0.06);
      // And each chain itself: a link lies at its midpoint, from the yoke's end to the top corner (the posts and the bar are no help here).
      for (const sz of [-1, 1]) expect(near(sx * 0.685, (CAR_H + YOKE_TOP - 0.08 + CAR_H) / 2, sz * 0.485), `chain ${sx} ${sz}`).toBeLessThanOrEqual(0.03);
    }
    // The way out (R11): no iron box with its foot on the -z face, below the top band, crosses between the bars (-0.705..0.465).
    // Between the bars' inner faces (x -0.705 and 0.465), less float dust: even a hinge a few mm proud of the bar stands in the gap.
    const across = iron.filter((b) => b.min.z < -0.9 && b.min.y < CAR_H - 0.08 && b.max.x > -0.7049 && b.min.x < 0.4649);
    expect(across.map((b) => [b.min.toArray(), b.max.toArray()])).toEqual([]);
    // The gate stands open on the gap's west bar, lying in its line: its own boxes span from the hinge to z 0.1 and up the frame.
    const inLine = iron.filter((b) => b.min.x >= -0.745 && b.max.x <= -0.695);
    expect(Math.min(...inLine.map((b) => b.min.z))).toBeLessThanOrEqual(-0.9);
    expect(Math.max(...inLine.map((b) => b.max.z))).toBeGreaterThanOrEqual(0.1);
    expect(Math.min(...inLine.map((b) => b.min.y))).toBeLessThanOrEqual(0.2);
    expect(Math.max(...inLine.map((b) => b.max.y))).toBeGreaterThanOrEqual(2);
    // Without the bar itself (its z is -0.985 to -0.955): the gate alone does the same, and nothing of it passes x = -0.70.
    const gate = inLine.filter((b) => b.min.z > -0.955);
    expect(Math.max(...gate.map((b) => b.max.z))).toBeGreaterThanOrEqual(0.1);
    expect(Math.min(...gate.map((b) => b.min.y))).toBeLessThanOrEqual(0.2);
    expect(Math.max(...gate.map((b) => b.max.y))).toBeGreaterThanOrEqual(2);
    expect(Math.max(...gate.map((b) => b.max.x))).toBeLessThanOrEqual(-0.7 + 1e-6);
    // The iron is the one material of two groups, the yoke over it: the floor is the first group's.
    expect(car.geometry.groups.map((g) => g.materialIndex)).toEqual([0, 1]);
    v.dispose();
  });

  test('the rise starts with the whole car under the mouth', () => {
    const v = new CageView();
    const car = v.getObjectByName('cageCar')!;
    v.pose(CONFIG.CAGE.hatch + 0.01, false);
    expect(car.visible).toBe(true);
    expect(box(car).max.y).toBeLessThan(0); // the yoke's top too
    v.dispose();
  });

  test("the rope hangs on the shaft's axis, from the sheave to the yoke, its strands riding the car", () => {
    const v = new CageView();
    const car = v.getObjectByName('cageCar')!, rope = v.getObjectByName('cageRope') as THREE.Mesh;
    v.pose(CONFIG.CAGE.hatch + CONFIG.CAGE.liftSeconds + 1, false);
    const r = box(rope), c = r.getCenter(new THREE.Vector3());
    // The hatch's frame is the view's own: x along the front. The rope is on the shaft's axis, not beside it.
    const local = rope.position;
    expect([local.x, local.z]).toEqual([0, 0]);
    expect(Math.abs(c.x - v.position.x)).toBeLessThan(1e-6);
    expect(Math.abs(c.z - v.position.z)).toBeLessThan(1e-6);
    expect(r.max.y).toBeCloseTo(PULLEY_Y, 6);
    expect(r.min.y).toBeCloseTo(box(car).max.y, 6);
    const map = (rope.material as THREE.MeshStandardMaterial).map as THREE.DataTexture;
    expect(map).toBeInstanceOf(THREE.DataTexture);
    expect([map.wrapS, map.wrapT]).toEqual([THREE.RepeatWrapping, THREE.RepeatWrapping]);
    expect(map.repeat.y).toBeCloseTo((PULLEY_Y - r.min.y) / ROPE_LAY, 6);
    expect(map.offset.y).toBe(0);
    // The map is 8 x 8 diagonal strands, light and dark.
    const data = map.image.data as Uint8Array;
    expect(new Set(Array.from({ length: 64 }, (_, k) => data[k * 4]))).toEqual(new Set([255, 215]));
    v.dispose();
  });

  test('each leaf has two straps over its plate, a bolt head at each end', () => {
    const v = new CageView();
    const leaves = v.getObjectByName('cageLeaves') as THREE.InstancedMesh;
    leaves.geometry.computeBoundingBox();
    expect(leaves.geometry.boundingBox!.min.y).toBeCloseTo(-0.03, 6); // the plate's underside is as it was
    expect(leaves.geometry.boundingBox!.max.y).toBeCloseTo(0.06, 6); // still the ring handle's top: nothing new rises above today's leaf
    // The straps are the iron over the plate's top (y 0.03) at z +-0.7: 0.015 thick, their tops at 0.045.
    const pos = leaves.geometry.getAttribute('position');
    for (const sg of [-1, 1]) {
      const ys = new Set<number>(), xs: number[] = [];
      for (let i = 0; i < pos.count; i++) {
        if (Math.abs(pos.getZ(i) - sg * 0.7) < 0.04 && pos.getY(i) > 0.0299) {
          ys.add(+pos.getY(i).toFixed(5));
          if (pos.getY(i) < 0.0451) xs.push(pos.getX(i));
        }
      }
      expect([...ys].sort((a, b) => a - b).slice(0, 2), `strap at ${sg * 0.7}`).toEqual([0.03, 0.045]);
      expect(Math.max(...ys), `its bolt heads, a hair proud at ${sg * 0.7}`).toBeLessThan(0.0551);
      expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(0.9); // the strap runs the plate's length
    }
    v.dispose();
  });

  test("the cage's timber (the crates, the car's floor) wears the timber set; the floor is planks in one band, the crates' slats too", () => {
    const timber = sessionSurfaces().set('timber');
    const v = new CageView();
    const crates = v.getObjectByName('cageCrates') as THREE.Mesh;
    const car = v.getObjectByName('cageCar') as THREE.Mesh;
    const wood = crates.material as THREE.MeshStandardMaterial;
    expect(wood.map).toBe(timber.map);
    expect(wood.normalMap).toBe(timber.normalMap);
    expect(wood.vertexColors).toBe(true);
    // The car: its floor is timber, its frame iron (a plain smooth material), as two groups of one mesh.
    expect(Array.isArray(car.material)).toBe(true);
    const mats = car.material as THREE.MeshStandardMaterial[];
    expect(mats[0].map).toBe(timber.map);
    expect(mats[1].map).toBeNull();
    expect(car.geometry.groups.map((g) => g.materialIndex)).toEqual([0, 1]);
    // The floor is ten planks: every v inside one plank's band of the timber, and the top faces run the car's whole width in u.
    // (The crates' slats map their short side into one plank's band too.)
    const pos = car.geometry.getAttribute('position'), uv = car.geometry.getAttribute('uv'), nrm = car.geometry.getAttribute('normal');
    expect(uv).toBeDefined();
    const floorEnd = car.geometry.groups[0].start + car.geometry.groups[0].count;
    expect(car.geometry.groups[0].start).toBe(0);
    const spans = new Map<number, [number, number]>();
    const lo = new THREE.Vector3(Infinity, Infinity, Infinity), hi = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
    for (let i = 0; i < floorEnd; i++) {
      expect(uv.getY(i), `floor vertex ${i}`).toBeGreaterThanOrEqual(PLANK_BAND[0] - 1e-6);
      expect(uv.getY(i), `floor vertex ${i}`).toBeLessThanOrEqual(PLANK_BAND[1] + 1e-6);
      lo.min(new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)));
      hi.max(new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)));
      if (nrm.getY(i) > 0.99) {
        const face = Math.floor(i / 6), at = spans.get(face) ?? [Infinity, -Infinity];
        spans.set(face, [Math.min(at[0], uv.getX(i)), Math.max(at[1], uv.getX(i))]);
      }
    }
    expect(spans.size).toBe(10); // one top face a plank
    for (const [face, [u0, u1]] of spans) expect(Math.abs(u1 - u0 - 2 * 1.02), `plank top ${face}`).toBeLessThan(0.01);
    expect([lo.y, hi.y]).toEqual([expect.closeTo(0, 6), expect.closeTo(0.08, 6)]);
    expect([lo.x, hi.x, lo.z, hi.z].map((n) => +n.toFixed(6))).toEqual([-1.02, 1.02, -1.02, 1.02]);
    expect(Math.max(...Array.from({ length: crates.geometry.getAttribute('uv').count }, (_, i) => crates.geometry.getAttribute('uv').getX(i)))).toBeGreaterThan(0.5);
    v.dispose();
  });
});

import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import {
  BASE_PATHS, BASE_PROPS, BASE_SOLIDS, BEDROLL_ANCHOR, SHELTER, TREES, footprint, hasFront, toWorld, type BaseKind, type BaseProp,
} from '../../src/core/baseLayout';
import { FELL_ORDER } from '../../src/people/duties';
import { PLACE_SLOTS, placeSpot } from '../../src/people/places';
import { WALK_GRAPH } from '../../src/people/walkGraph';
import { CONFIG } from '../../src/config';
import { CageView, buildBase, cagePose, propParts, propYaw } from '../../src/render/base';
import { SEAT } from '../../src/render/characters';
import type { Part } from '../../src/render/props';
import { makeTextures } from '../../src/render/textures';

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

  test('the bedroll lies by its anchor inside the shelter; the campfire burns where it stands, its light flickering and casting no shadow', () => {
    const g = buildBase(tex);
    const bed = box(g.getObjectByName('bedroll')!);
    expect(bed.distanceToPoint(new THREE.Vector3(BEDROLL_ANCHOR.x, bed.min.y, BEDROLL_ANCHOR.z))).toBeLessThan(0.3);
    const s = footprint(SHELTER);
    expect(bed.min.x).toBeGreaterThan(s.minX);
    expect(bed.max.x).toBeLessThan(s.maxX);
    expect(bed.min.z).toBeGreaterThan(s.minZ);
    expect(bed.max.z).toBeLessThan(s.maxZ);
    expect(bed.max.y).toBeLessThan(0.4); // ankle-high: walked over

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

  test('the trees: one trunk mesh and one canopy mesh, an instance per tree standing on its trunk circle', () => {
    const g = buildBase(tex);
    const trunks = g.getObjectByName('treeTrunks') as THREE.InstancedMesh;
    const canopies = g.getObjectByName('treeCanopies') as THREE.InstancedMesh;
    expect(trunks).toBeInstanceOf(THREE.InstancedMesh);
    expect(canopies).toBeInstanceOf(THREE.InstancedMesh);
    expect(trunks.count).toBe(TREES.length);
    expect(canopies.count).toBe(TREES.length);
    const m = new THREE.Matrix4(), at = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
    TREES.forEach((t, i) => {
      trunks.getMatrixAt(i, m);
      m.decompose(at, q, sc);
      expect(at.x).toBeCloseTo(t.x, 5);
      expect(at.z).toBeCloseTo(t.z, 5);
      expect(at.y).toBeCloseTo(0, 5);
      expect(sc.x).toBeCloseTo(t.r, 5); // the trunk's foot is its collision circle
    });
    // The trunk geometry's foot is a unit circle, so the scale is the radius.
    trunks.geometry.computeBoundingBox();
    expect(trunks.geometry.boundingBox!.max.x).toBeCloseTo(1, 5);
    expect(trunks.geometry.boundingBox!.min.y).toBeCloseTo(0, 5);
  });

  test('a felled tree is a stump; its box stays', () => {
    const solids = JSON.stringify(BASE_SOLIDS);
    const g = buildBase(tex);
    const trunks = g.getObjectByName('treeTrunks') as THREE.InstancedMesh;
    const canopies = g.getObjectByName('treeCanopies') as THREE.InstancedMesh;
    const m = new THREE.Matrix4(), v = new THREE.Vector3();
    /** An instance's size along each of its axes (its matrix's columns: decompose calls a flat one 1) and where it stands. */
    const scaleOf = (mesh: THREE.InstancedMesh, i: number) => {
      mesh.getMatrixAt(i, m);
      const [x, y, z] = [0, 1, 2].map((k) => v.setFromMatrixColumn(m, k).length());
      return { x, y, z, at: new THREE.Vector3().setFromMatrixPosition(m) };
    };
    const tall = FELL_ORDER.slice(0, 4).map((i) => scaleOf(trunks, i).y);
    for (const h of tall) expect(h).toBeGreaterThan(3);
    const version = trunks.instanceMatrix.version;
    g.setFelled(3);
    expect(trunks.instanceMatrix.version).toBeGreaterThan(version); // sent to the GPU again
    FELL_ORDER.slice(0, 3).forEach((i) => {
      const trunk = scaleOf(trunks, i), canopy = scaleOf(canopies, i);
      expect(trunk.y, `tree ${i}`).toBeCloseTo(0.4, 5);
      expect(trunk.x).toBeCloseTo(TREES[i].r, 5); // the foot still fills its box
      expect(trunk.at.x).toBeCloseTo(TREES[i].x, 5);
      expect(trunk.at.z).toBeCloseTo(TREES[i].z, 5);
      expect(Math.max(canopy.x, canopy.y, canopy.z), `tree ${i}`).toBeLessThan(1e-6);
    });
    // The next stands as it did; so does every tree that is never felled.
    expect(scaleOf(trunks, FELL_ORDER[3]).y).toBeCloseTo(tall[3], 5);
    expect(scaleOf(canopies, FELL_ORDER[3]).y).toBeGreaterThan(3);
    // The box stays: collision never changes.
    expect(JSON.stringify(BASE_SOLIDS)).toBe(solids);
    // Fewer felled (another save) stands them up again, and the count is held within the trees there are to fell.
    g.setFelled(1);
    expect(scaleOf(trunks, FELL_ORDER[1]).y).toBeCloseTo(tall[1], 5);
    expect(scaleOf(trunks, FELL_ORDER[0]).y).toBeCloseTo(0.4, 5);
    g.setFelled(TREES.length + 10);
    expect(scaleOf(trunks, FELL_ORDER.at(-1)!).y).toBeCloseTo(0.4, 5);
  });

  test('every campfire slot has a seat under its sitter: one instanced log each, across their back, its top at SEAT.height', () => {
    const g = buildBase(tex);
    const seats = g.getObjectByName('fireSeats') as THREE.InstancedMesh;
    expect(seats).toBeInstanceOf(THREE.InstancedMesh);
    expect(seats.count).toBe(PLACE_SLOTS.campfire);
    seats.geometry.computeBoundingBox();
    const local = seats.geometry.boundingBox!;
    const m = new THREE.Matrix4(), inv = new THREE.Matrix4(), p = new THREE.Vector3();
    for (let i = 0; i < PLACE_SLOTS.campfire; i++) {
      const s = placeSpot('campfire', i);
      // Where the sitter's seat is: SEAT.behind back from their feet, against their facing (yaw 0 faces -z).
      const fx = Math.sin(s.yaw), fz = -Math.cos(s.yaw);
      const under = (side: number) => new THREE.Vector3(s.x - fx * SEAT.behind + fz * side, SEAT.height - 0.01, s.z - fz * SEAT.behind - fx * side);
      // Some log's top is under that point and 0.2 m either side of it, across their back, and no log but one.
      const holding = [];
      for (let k = 0; k < seats.count; k++) {
        seats.getMatrixAt(k, m);
        inv.copy(m).invert();
        if ([-0.2, 0, 0.2].every((side) => local.containsPoint(p.copy(under(side)).applyMatrix4(inv)))) holding.push(k);
      }
      expect(holding, `slot ${i}`).toHaveLength(1);
      // Its top is at SEAT.height there, not above it.
      seats.getMatrixAt(holding[0], m);
      inv.copy(m).invert();
      expect(local.containsPoint(p.copy(under(0)).setY(SEAT.height + 0.01).applyMatrix4(inv)), `slot ${i}`).toBe(false);
    }
    // One draw: knee-low logs cast no shadow worth a second one. They are not solid either (BASE_SOLIDS never hears of them).
    expect(seats.castShadow).toBe(false);
    expect(seats.receiveShadow).toBe(true);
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

  test('the paths lie flat just above the grass, gate to gate', () => {
    const g = buildBase(tex);
    const paths = box(g.getObjectByName('basePaths')!);
    expect(paths.min.y).toBeGreaterThan(0.002);
    expect(paths.max.y).toBeLessThan(0.02);
    expect(paths.min.x).toBeCloseTo(BASE_PATHS[1].minX, 5);
    expect(paths.max.z).toBeCloseTo(BASE_PATHS[0].maxZ, 5);
  });

  test('the whole base is a handful of draws: one mesh per material, the trees instanced', () => {
    const g = buildBase(tex);
    const meshes: THREE.Mesh[] = [];
    g.traverse((o) => { if (o instanceof THREE.Mesh) meshes.push(o); });
    expect(meshes.length).toBeLessThanOrEqual(9);
    const lights: THREE.Light[] = [];
    g.traverse((o) => { if (o instanceof THREE.Light) lights.push(o); });
    expect(lights).toEqual([g.fire]); // one light, as the Yard had
  });
});

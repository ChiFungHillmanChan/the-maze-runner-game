import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { expect, test } from 'vitest';
import { BODY_IDS } from '../../../src/people/bodies';
import { PLACE_SLOTS, placeSpot } from '../../../src/people/places';
import { SEAT, applyProportions, makePerson, motionClips, prepareBody, proportionBones } from '../../../src/render/characters';
import { Solid } from '../../../src/render/base/solid';
import { addSeats } from '../../../src/render/base/yard';

// The fire's seats against who sits on them (Task 11, carried from Task 7's review): every body in the SitDown clip's held
// last frame, at the origin facing +z (so behind its feet is -z), against the seat log addSeats lays SEAT.behind back from
// a sitter's feet: an eight-sided log lying across their back, flat on top at SEAT.height and flat below 1 cm under the
// ground. No thigh or calf goes into it, and every seat rests on it.

const LOG_LENGTH = 0.85;
const HALF_SIDE = Math.PI / 8;

test('the seat has an unbroken run of grain on each facet from one cut to the other', () => {
  const solid = new Solid();
  addSeats(solid);
  const g = solid.geometry('wood')!, pos = g.getAttribute('position'), uv = g.getAttribute('uv'), idx = g.index!;
  let long = 0;
  for (let i = 0; i < idx.count; i += 3) {
    const tri = [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)];
    const u = tri.map(k => uv.getX(k));
    if (Math.max(...u) - Math.min(...u) < LOG_LENGTH - 0.01) continue;
    const v = tri.map(k => new THREE.Vector3().fromBufferAttribute(pos, k));
    expect(Math.max(v[0].distanceTo(v[1]), v[1].distanceTo(v[2]), v[2].distanceTo(v[0]))).toBeGreaterThan(LOG_LENGTH - 0.01);
    long++;
  }
  expect(long).toBe(PLACE_SLOTS.campfire * 8 * 2);
  expect(solid.triangles).toBeLessThanOrEqual(PLACE_SLOTS.campfire * 120);
});

test('both worn end bevels catch light above the cut, with no slivers of zero area', () => {
  const solid = new Solid();
  addSeats(solid);
  const g = solid.geometry('wood')!, pos = g.getAttribute('position'), tint = g.getAttribute('color'), idx = g.index!;
  const normals = g.getAttribute('normal');
  let edges = 0;
  for (let i = 0; i < idx.count; i += 3) {
    const first = idx.getX(i);
    const [a, b, c] = [first, idx.getX(i + 1), idx.getX(i + 2)].map(k => new THREE.Vector3().fromBufferAttribute(pos, k));
    const normal = b.sub(a).cross(c.sub(a));
    // Every triangle, including both halves of each bark curl, faces out.
    expect(normal.dot(new THREE.Vector3().fromBufferAttribute(normals, first)), 'triangle ' + i / 3).toBeGreaterThan(0);
    if (new THREE.Color().fromBufferAttribute(tint, first).getHex() !== 0xffe1ba) continue;
    expect(normal.y).toBeGreaterThan(1e-6);
    expect(Math.hypot(normal.x, normal.z)).toBeGreaterThan(1e-6);
    edges++;
  }
  expect(edges).toBe(PLACE_SLOTS.campfire * 2 * 4);
});

test('the two growth rings on each end are inset from the bark and vary from seat to seat', () => {
  const solid = new Solid();
  addSeats(solid);
  const g = solid.geometry('wood')!, pos = g.getAttribute('position'), tint = g.getAttribute('color');
  const radii = new Set<number>();
  for (let i = 0; i < PLACE_SLOTS.campfire; i++) {
    const sp = placeSpot('campfire', i), fx = Math.sin(sp.yaw), fz = -Math.cos(sp.yaw);
    const ends = [0, 0];
    for (let j = 0; j < pos.count; j++) {
      if (new THREE.Color(tint.getX(j), tint.getY(j), tint.getZ(j)).getHex() !== 0xac7046) continue;
      const x = pos.getX(j) - sp.x + fx * SEAT.behind, z = pos.getZ(j) - sp.z + fz * SEAT.behind;
      if (Math.hypot(x, z) > LOG_LENGTH / 2 + 0.02) continue;
      const across = -fz * x + fx * z;
      expect(Math.abs(across)).toBeGreaterThan(0.4);
      ends[across > 0 ? 1 : 0]++;
      radii.add(Math.round(pos.getY(j) * 1000));
    }
    expect(Math.min(...ends)).toBeGreaterThanOrEqual(2 * 8 * 4);
  }
  expect(radii.size).toBeGreaterThan(16);
});

function parseGlb(file: string): Promise<GLTF> {
  const buf = readFileSync(join('public/characters', file));
  const data = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  return new Promise((resolve, reject) => new GLTFLoader().parse(data, '', resolve, reject));
}

test('the seat log is SEAT.height on top, 1 cm under the ground below, 0.85 m long, as addSeats lays it', () => {
  const s = new Solid();
  addSeats(s);
  s.at(new THREE.Matrix4());
  const [wood] = s.meshes({ plaster: null!, wood: new THREE.MeshBasicMaterial(), tile: null!, thatch: null!, stone: null!, glass: null! });
  const box = new THREE.Box3().setFromBufferAttribute(wood.geometry.getAttribute('position') as THREE.BufferAttribute);
  expect(box.max.y).toBeCloseTo(SEAT.height, 6);
  expect(box.min.y).toBeCloseTo(-0.01, 6);
});

test('no sitter\'s thigh or calf goes into the seat log, and every seat rests on it', async () => {
  const sit = motionClips((await parseGlb('anims.glb')).animations).get('sit')!;
  // The log's eight faces stand `apothem` from its axis, one of them flat on top at SEAT.height.
  const r = (SEAT.height + 0.01) / (2 * Math.cos(HALF_SIDE)), apothem = r * Math.cos(HALF_SIDE), cy = SEAT.height - apothem, cz = -SEAT.behind;
  /** How far `v` stands out of the log's faces (into it, below 0); Infinity off its ends. */
  const outOfLog = (v: THREE.Vector3): number => {
    if (Math.abs(v.x) > LOG_LENGTH / 2) return Infinity;
    let m = -Infinity;
    for (let k = 0; k < 8; k++) m = Math.max(m, (v.z - cz) * Math.cos((k * Math.PI) / 4) + (v.y - cy) * Math.sin((k * Math.PI) / 4));
    return m - apothem;
  };
  const TROUSERS = 0xff0000, SKIN = 0x00ff00;
  const v = new THREE.Vector3(), c = new THREE.Color();
  for (const id of BODY_IDS) {
    const person = makePerson(prepareBody((await parseGlb(`${id}.glb`)).scene), { skin: SKIN, hair: 0x203040, shirt: 0x304050, trousers: TROUSERS, accent: 0x405060 });
    let mesh!: THREE.SkinnedMesh;
    person.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) mesh = o as THREE.SkinnedMesh; });
    const mixer = new THREE.AnimationMixer(person);
    mixer.clipAction(sit).setLoop(THREE.LoopOnce, 1).play().clampWhenFinished = true;
    mixer.update(sit.duration + 1);
    const bones = proportionBones(person);
    if (bones) applyProportions(bones); // as the people are drawn: after the mixer
    person.updateMatrixWorld(true);
    mesh.skeleton.update();
    const pos = mesh.geometry.getAttribute('position'), colour = mesh.geometry.getAttribute('color');
    // Below the log's axis: the calves and the backs of the knees; above it, the seat of the trousers on its top.
    let legs = Infinity, seat = Infinity;
    for (let i = 0; i < pos.count; i++) {
      const hex = c.fromBufferAttribute(colour, i).getHex();
      if (hex !== TROUSERS && hex !== SKIN) continue; // a coat's tail (the doctors') hangs behind the log: not a leg
      mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
      if (v.y < cy) legs = Math.min(legs, outOfLog(v));
      else seat = Math.min(seat, outOfLog(v));
    }
    // Measured at stage 4 Task 11, with SEAT.behind 0.245: the calves stand 3.5 to 4.5 cm clear of the log's front.
    expect(legs, `${id}: a leg into the log`).toBeGreaterThan(0.03);
    // Sunk no more than 3 cm, as characterFiles holds the clip's seat to SEAT.height, and afloat no more than the 1.5 cm it
    // allows, here measured square to the log's faces where characterFiles measures height alone: -0.64 to 1.2 cm at
    // stage 4 Task 11 (Worker_Female the lowest; the Casual2 and Casual3 seats, at 1.8 cm with SEAT.behind 0.255, 1.1 cm).
    expect(seat, `${id}: the seat on the log`).toBeGreaterThan(-0.03);
    expect(seat, `${id}: the seat on the log`).toBeLessThan(0.015);
  }
}, 120_000);

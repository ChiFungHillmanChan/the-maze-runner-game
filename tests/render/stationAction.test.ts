import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { expect, test } from 'vitest';
import { TRUCK_HOME } from '../../src/core/truck';
import { BODY_IDS } from '../../src/people/bodies';
import { npcDef, type NpcId } from '../../src/people/cast';
import { WORK_LOOK } from '../../src/people/held';
import { absentAt, cameFlag } from '../../src/people/lives';
import { PeopleSim } from '../../src/people/sim';
import { newPeople, setFlag } from '../../src/people/state';
import { poseAt, type NpcPose } from '../../src/people/routine';
import { BELL_TOLLS, TASK_BEATS, TASK_SECONDS, jobFor, workMotion, type WorkAction } from '../../src/people/work';
import { figureYaw } from '../../src/render/characters';
import { StationPose } from '../../src/render/figure/stationPose';
import { TARGET } from '../../src/render/figure/stationTargets';
import { BELL_ROPE, BOWL_SIDE, HAND, PLANE_GRIP, PLANE_TILT, gripMatrix } from '../../src/render/held';
import { motionFor } from '../../src/render/people';
import { decodeProps } from '../../src/render/propsFile';
import { loadKit } from './playerHead';
import { headClearance, headDistance, play, posedBody, step, trunkDepth, vertex, type Posed } from './workPose';

const kit = loadKit(), props = decodeProps(readFileSync('src/render/baked/props.bin'));
const work = (id: NpcId): NpcPose[] => {
  const npc = npcDef(id), place = npc.work;
  const stations = jobFor(npc, { place, slot: npc.workSlot, activity: 'work' })!.rounds[0].stations;
  return stations.map(({ x, z, yaw, task, action }) =>
    ({ id, x, z, yaw, task, action, place, onStage: true, activity: 'work', gait: 'still', speed: 0 }));
};
const ring = (t: number) => poseAt(npcDef('kit'), { day: 1, phase: 'dusk', t }, 4);
const motions = [...work('tamsin'), ...work('hollis'), ...work('mara'), ...work('pell'), work('sol')[0], ring(1)];
const position = new THREE.Vector3(), grip = new THREE.Matrix4(), metres = new THREE.Matrix4();

function start(f: Posed, p: NpcPose): void {
  f.person.position.set(p.x, p.lift ?? 0, p.z);
  f.person.rotation.y = figureYaw(p.yaw);
  play(f, kit.clips.get(motionFor(p))!);
}

function sample(f: Posed, pose: StationPose, p: NpcPose, time: number): void {
  pose.restore();
  step(f, time);
  pose.apply(p, motions, time, null);
  f.person.updateMatrixWorld(true);
  f.mesh.skeleton.update();
}

/** The actual baked prop in the right fist. A blade or ladle meets the surface at its end,
 * the flat bottom of the bowl at its centre. The hoes' lowest vertex varies with the grip. */
function atHand(f: Posed, action: WorkAction): THREE.Vector3 {
  const fist = f.person.getObjectByName('FistR')!;
  metres.extractRotation(fist.matrixWorld).setPosition(position.setFromMatrixPosition(fist.matrixWorld));
  const tool = WORK_LOOK[action].tool;
  if (!tool) return position.copy(HAND).applyMatrix4(metres);
  const entry = props.entries.find(e => e.id === tool)!;
  gripMatrix(entry, grip);
  if (tool === 'bowl') grip.elements[12] -= BOWL_SIDE;
  metres.multiply(grip);
  const { min, max } = entry.bounds;
  const vertices = props.geometry.get(tool)!.getAttribute('position');
  if (tool === 'bowl') return position.set((min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2).applyMatrix4(metres);
  let lowest = Infinity, index = 0;
  for (let i = 0; i < vertices.count; i++) {
    const y = position.fromBufferAttribute(vertices, i).applyMatrix4(metres).y;
    if (y < lowest) { lowest = y; index = i; }
  }
  return position.fromBufferAttribute(vertices, index).applyMatrix4(metres);
}

test.each(BODY_IDS)('approach, contact and release of the real tool or palm at 30 Hz on %s', body => {
  let gap = 0, drift = 0, clearance = Infinity, depth = 0;
  const f = posedBody(kit, body, kit.clips.get('idle')!);
  const pose = StationPose.for(f.person)!;
  const feet = [...f.by.get('FootL')!, ...f.by.get('FootR')!];
  const first = feet.map(() => new THREE.Vector3());
  for (const source of motions) {
    const p = { ...source };
    const a = p.action!, task = workMotion(p.task!, p.place);
    start(f, p);
    const beats = TASK_BEATS[task].length ? TASK_BEATS[task] : [TASK_SECONDS[task] / 2];
    for (const t of beats) {
      const heights: number[] = [];
      for (const offset of [-1, 0, 1]) {
        p.since = (Math.round(t * 30) + offset) / 30;
        sample(f, pose, p, p.since);
        const actual = atHand(f, a);
        heights.push(actual.y);
        if (!offset) {
          const d = actual.distanceTo(pose.target);
          gap = Math.max(gap, d);
          if (a === 'stir') expect(actual.distanceTo(TARGET.stew)).toBeLessThan(.2);
          if (a === 'serve') expect(actual.y).toBeCloseTo(TARGET.serve.y, 3);
          if (a === 'saw') {
            const sole = new THREE.Vector3(0, -PLANE_GRIP, 0).applyAxisAngle(new THREE.Vector3(1, 0, 0), -PLANE_TILT)
              .add(HAND).applyMatrix4(metres);
            expect(sole.y).toBeCloseTo(TARGET.sawFrom.y - .055, 4);
          }
        }
        feet.forEach((i, k) => {
          const at = vertex(f, i, position);
          if (offset === -1 && t === beats[0]) first[k].copy(at);
          drift = Math.max(drift, first[k].distanceTo(at));
        });
        clearance = Math.min(clearance, headClearance(f, .035));
        depth = Math.max(depth, trunkDepth(f));
        pose.restore();
      }
      if (WORK_LOOK[a].sound || a === 'pullRope' || a === 'prep') {
        const closest = heights.indexOf(Math.min(...heights)) - 1 + Math.round(t * 30);
        expect(Math.abs(closest - Math.ceil(t * 30)), a).toBeLessThanOrEqual(1);
      }
    }
  }
  expect(gap).toBeLessThanOrEqual(.04);
  expect(drift).toBeLessThan(.02);
  expect(clearance).toBeGreaterThanOrEqual(.03);
  expect(depth).toBeLessThanOrEqual(.01);
});

test.each(motions)('$action on $id keeps the hands clear of the head and trunk for a full loop at 30 Hz', source => {
  const p = { ...source };
  const f = posedBody(kit, npcDef(p.id).body, kit.clips.get('idle')!);
  const pose = StationPose.for(f.person)!;
  const duration = TASK_SECONDS[workMotion(p.task!, p.place)];
  start(f, p);
  let head = Infinity, trunk = 0;
  for (let i = 0; i < duration * 30; i++) {
    p.since = i / 30 + duration;
    sample(f, pose, p, p.since);
    head = Math.min(head, headClearance(f, .032));
    trunk = Math.max(trunk, trunkDepth(f));
  }
  expect(head, p.action).toBeGreaterThanOrEqual(.03);
  expect(trunk, p.action).toBeLessThanOrEqual(.01);
});

test('at each dusk toll both hands are on the one rope, the right hand at the bottom of its stroke', () => {
  const f = posedBody(kit, npcDef('kit').body, kit.clips.get('idle')!);
  const pose = StationPose.for(f.person)!;
  start(f, ring(1));
  for (const at of BELL_TOLLS) {
    const ys = [-1, 0, 1].map(i => {
      const p = ring(at + i / 30);
      sample(f, pose, p, p.since!);
      const hand = atHand(f, 'pullRope');
      expect(Math.hypot(hand.x - BELL_ROPE.x, hand.z - BELL_ROPE.z)).toBeLessThan(.04);
      const y = hand.y, left = f.person.getObjectByName('FistL')!;
      metres.extractRotation(left.matrixWorld).setPosition(position.setFromMatrixPosition(left.matrixWorld));
      const other = position.set(-HAND.x, HAND.y, HAND.z).applyMatrix4(metres);
      expect(Math.hypot(other.x - BELL_ROPE.x, other.z - BELL_ROPE.z)).toBeLessThan(.04);
      expect(other.y).toBeGreaterThan(y);
      return y;
    });
    expect(ys[1]).toBeLessThan(Math.min(ys[0], ys[2]));
  }
});

test('the far palm follows the same handle through the lift as well as both contacts', () => {
  const p = work('sol')[0];
  expect(p.action).toBe('soil');
  const f = posedBody(kit, npcDef('sol').body, kit.clips.get('idle')!);
  const pose = StationPose.for(f.person)!;
  start(f, p);
  const hand = (side: 'L' | 'R') => {
    const wrist = f.person.getObjectByName('Fist' + side)!.matrixWorld;
    const frame = new THREE.Matrix4().extractRotation(wrist).setPosition(position.setFromMatrixPosition(wrist));
    const centre = new THREE.Vector3(side === 'L' ? -HAND.x : HAND.x, HAND.y, HAND.z).applyMatrix4(frame);
    return { centre, axis: new THREE.Vector3(0, 0, 1).transformDirection(frame) };
  };
  for (let i = 0; i < TASK_SECONDS.pound * 30; i++) {
    p.since = TASK_BEATS.pound[0] + i / 30;
    sample(f, pose, p, p.since);
    const left = hand('L'), right = hand('R'), span = left.centre.sub(right.centre);
    expect(left.axis.dot(right.axis)).toBeGreaterThan(.99);
    expect(span.dot(right.axis)).toBeGreaterThan(.12);
    expect(span.cross(right.axis).length()).toBeLessThan(.012);
  }
});

test('only the two contacts of a hoe raise dust, never replayed after a clock jump', () => {
  const p = work('sol')[0], f = posedBody(kit, npcDef('sol').body, kit.clips.get('idle')!);
  const pose = StationPose.for(f.person)!, hits: number[] = [];
  const dust = { stop: () => hits.push(p.since!) };
  start(f, p);
  for (let i = 0; i < 72; i++) {
    p.since = i / 30;
    step(f, p.since);
    pose.apply(p, [p], 0, null, dust);
    pose.restore();
  }
  p.since = 10;
  pose.apply(p, [p], 0, null, dust);
  expect(hits).toEqual(TASK_BEATS.pound.map(t => Math.ceil(t * 30) / 30));
});

test('on a mattress the settled hands rest beside the body within the 90 cm bed', () => {
  const p: NpcPose = { id: 'tamsin', activity: 'sleep', onStage: false, asleep: true, gait: 'still', lift: 0, x: 0, z: 0,
    yaw: Math.PI, speed: 0, place: 'hut4Beds' };
  let low = Infinity, high = -Infinity, wide = 0;
  for (const body of BODY_IDS) {
    const f = posedBody(kit, body, kit.clips.get('idle')!);
    start(f, p);
    sample(f, StationPose.for(f.person)!, p, kit.clips.get('lie')!.duration - .000001);
    expect(trunkDepth(f)).toBeLessThan(.01);
    for (const i of f.arm) {
      const v = vertex(f, i, position);
      low = Math.min(low, v.y);
      high = Math.max(high, v.y);
      wide = Math.max(wide, Math.abs(v.x));
    }
  }
  expect(low).toBeGreaterThan(0);
  expect(high).toBeLessThan(.2);
  expect(wide).toBeLessThan(.45);
});

test('a two-handed bowl rises toward the mouth, stays upright and clears the forehead', () => {
  let lift = Infinity, gap = Infinity, level = Infinity;
  const entry = props.entries.find(e => e.id === 'bowl')!;
  const bowl = gripMatrix(entry, grip);
  bowl.elements[12] -= BOWL_SIDE;
  const centre = new THREE.Vector3(), back = new THREE.Matrix4();
  for (const body of BODY_IDS) {
    const f = posedBody(kit, body, kit.clips.get('idle')!);
    const pose = StationPose.for(f.person)!;
    const p: NpcPose = { id: 'sol', activity: 'eat', gait: 'still', speed: 0, place: 'cookhouse', onStage: true, x: 0, z: 0, yaw: Math.PI };
    let lowest = Infinity, highest = -Infinity;
    for (let i = 0; i <= 86; i++) {
      const t = i / 10;
      sample(f, pose, p, t);
      const fist = f.person.getObjectByName('FistR')!;
      metres.extractRotation(fist.matrixWorld).setPosition(position.setFromMatrixPosition(fist.matrixWorld)).multiply(bowl);
      level = Math.min(level, position.set(0, 1, 0).transformDirection(metres).y);
      centre.set(0, .04944, 0).applyMatrix4(metres);
      lowest = Math.min(lowest, centre.y);
      highest = Math.max(highest, centre.y);
      back.copy(f.proportions.head.matrixWorld).invert().premultiply(f.head.built);
      gap = Math.min(gap, headDistance(f.head, centre.applyMatrix4(back)) - .095); // sphere enclosing the whole bowl
    }
    lift = Math.min(lift, highest - lowest);
  }
  expect(lift).toBeGreaterThan(.16);
  expect(gap).toBeGreaterThan(0);
  expect(level).toBeGreaterThan(.93);
});

test('the worker, truck and patient change what is watched without changing the stop', () => {
  const visitor = work('tove')[0], cook = work('tamsin')[2], inspector = work('lio')[0], nurse = work('mara')[2];
  const hurt = { ...visitor, id: 'dace', x: TARGET.patient.x, z: TARGET.patient.z, activity: 'hurt' } as const;
  const read = (p: NpcPose, others: readonly NpcPose[], truck: typeof TRUCK_HOME | null) => {
    const f = posedBody(kit, npcDef(p.id).body, kit.clips.get('idle')!);
    const pose = StationPose.for(f.person)!;
    start(f, p);
    step(f, 1.4);
    pose.apply({ ...p, since: 1.4 }, others, 1.4, truck);
    f.person.updateMatrixWorld(true);
    return { hand: f.person.getObjectByName('FistR')!.getWorldPosition(new THREE.Vector3()),
      face: f.proportions.head.getWorldQuaternion(new THREE.Quaternion()) };
  };
  expect(read(inspector, [], TRUCK_HOME).face.angleTo(read(inspector, [], null).face)).toBeGreaterThan(.3);
  expect(read(visitor, [cook], null).hand.distanceTo(read(visitor, [], null).hand)).toBeGreaterThan(.07);
  expect(read(nurse, [hurt], null).face.angleTo(read(nurse, [], null).face)).toBeGreaterThan(.15);
});

test.each(BODY_IDS)('all planted vertices stay within 2 cm through every stationary loop on %s', body => {
  const f = posedBody(kit, body, kit.clips.get('idle')!);
  const feet = [...f.by.get('FootL')!, ...f.by.get('FootR')!];
  const first = feet.map(() => new THREE.Vector3());
  const pose = StationPose.for(f.person)!;
  for (const source of motions) {
    const p = { ...source };
    const duration = TASK_SECONDS[workMotion(p.task!, p.place)];
    start(f, p);
    let drift = 0;
    for (let i = 0; i < duration * 30; i++) {
      p.since = i / 30 + duration;
      sample(f, pose, p, p.since);
      feet.forEach((index, k) => {
        const at = vertex(f, index, position);
        if (i === 0) first[k].copy(at);
        drift = Math.max(drift, first[k].distanceTo(at));
      });
      pose.restore();
    }
    expect(drift, p.action).toBeLessThan(.02);
  }
});

test('Tove only copies after arrival and retains the undecided role', () => {
  const sim = new PeopleSim(7), save = newPeople();
  sim.absent = (id, day, cs) => absentAt(save, id, day, cs);
  const actions = (day: number) => {
    const found = new Set<WorkAction | undefined>();
    for (let t = 140; t < 380; t += 2) {
      sim.step({ day, phase: 'day', t }, 0, { x: 100, z: 100 });
      const person = sim.poses.find(p => p.id === 'tove');
      if (person) found.add(person.action);
    }
    return found;
  };
  setFlag(save, cameFlag('tove'), 2);
  expect(actions(1).size).toBe(0);
  expect(actions(2).has('copy')).toBe(true);
  expect(npcDef('tove').dutyLabel).toBe('Undecided');
});

test('a listener turns the head before the torso, and an empty seat draws no response', () => {
  const f = posedBody(kit, 'Casual2_Female', kit.clips.get('idle')!);
  const pose = StationPose.for(f.person)!;
  const p: NpcPose = { id: 'dace', x: 0, z: 0, yaw: Math.PI, place: 'meetForest',
    gait: 'still', activity: 'meet', speed: 0, onStage: true };
  const speaker = { ...p, id: 'lio', x: 1, z: .75 } as const;
  const look = (t: number, there: boolean) => {
    pose.restore();
    step(f, 0);
    pose.apply(p, [{...speaker, onStage: there}, p], t, null);
    return ['Head', 'Torso'].map(name => f.person.getObjectByName(name)!.quaternion.clone());
  };
  const idle = look(.15, false), early = look(.15, true), late = look(.97, true);
  expect(idle[0].angleTo(early[0])).toBeGreaterThan(.1);
  expect(idle[1].angleTo(early[1])).toBeCloseTo(0);
  expect(idle[1].angleTo(late[1])).toBeGreaterThan(.1);
});

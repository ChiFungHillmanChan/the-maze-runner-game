import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import type { AnimationClip, Object3D } from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { expect, test } from 'vitest';
import { BODY_IDS } from '../../src/people/bodies';
import { CONFIG } from '../../src/config';
import { FIGURE_BOUNDS, HOLD_LAST, PART_ROLE, PROPORTIONS, SEAT, makePerson, motionClips, prepareBody } from '../../src/render/characters';

const DIR = 'public/characters';
/** The pack's 17 clips (P2-R1), spelt as the pack spells them. */
const PACK_CLIPS = [
  'Idle', 'Walk', 'Run', 'Death', 'RecieveHit', 'PickUp', 'Walk_Carry', 'Run_Carry', 'Roll', 'Jump', 'SitDown', 'StandUp',
  'Victory', 'Defeat', 'Punch', 'SwordSlash', 'Shoot_OneHanded',
];

interface GltfJson {
  asset: { version: string };
  nodes?: { name?: string; mesh?: number; skin?: number }[];
  skins?: { joints: number[] }[];
  meshes?: { primitives: { material?: number }[] }[];
  materials?: { name?: string }[];
  animations?: { name?: string; channels: { target: { node: number } }[] }[];
}

/** A GLB's header and JSON chunk: magic, version and length, then the first chunk, which must be JSON. */
function readGlb(file: string): { version: number; length: number; size: number; json: GltfJson } {
  const buf = readFileSync(join(DIR, file));
  expect(buf.toString('latin1', 0, 4)).toBe('glTF');
  const chunkLength = buf.readUInt32LE(12);
  expect(buf.readUInt32LE(16)).toBe(0x4e4f534a); // 'JSON'
  const json = JSON.parse(buf.toString('utf8', 20, 20 + chunkLength)) as GltfJson;
  return { version: buf.readUInt32LE(4), length: buf.readUInt32LE(8), size: buf.length, json };
}

function jointNames(json: GltfJson): string[] {
  return json.skins![0].joints.map((i) => json.nodes![i].name ?? '');
}

function parseGlb(file: string): Promise<GLTF> {
  const buf = readFileSync(join(DIR, file));
  const data = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  return new Promise((resolve, reject) => new GLTFLoader().parse(data, '', resolve, reject));
}

test('packed characters stay under 10 MB', () => {
  const total = readdirSync(DIR).reduce((sum, f) => sum + statSync(join(DIR, f)).size, 0);
  expect(total).toBeGreaterThan(0);
  expect(total).toBeLessThanOrEqual(10 * 1024 * 1024);
});

test('every body is a glTF 2 binary with one 23-joint skin and no animations', () => {
  expect(readdirSync(DIR).sort()).toEqual([...BODY_IDS.map((id) => `${id}.glb`), 'anims.glb'].sort());
  const first = jointNames(readGlb(`${BODY_IDS[0]}.glb`).json);
  expect(first).toHaveLength(23);
  for (const id of BODY_IDS) {
    const glb = readGlb(`${id}.glb`);
    expect(glb.version).toBe(2);
    expect(glb.json.asset.version).toBe('2.0');
    expect(glb.length).toBe(glb.size);
    expect(glb.json.skins).toHaveLength(1);
    expect(jointNames(glb.json)).toEqual(first);
    expect(glb.json.animations ?? []).toEqual([]);
  }
});

/** The names of the part materials a body's mesh draws with. */
function partNames(json: GltfJson): string[] {
  return json.meshes!.flatMap((m) => m.primitives.map((p) => json.materials![p.material!].name ?? ''));
}

test('every part of every body has a PART_ROLE entry, a role or an explicit keep', () => {
  for (const id of BODY_IDS) {
    const { json } = readGlb(`${id}.glb`);
    const parts = partNames(json);
    expect(parts.length).toBeGreaterThan(3);
    for (const name of parts) expect(Object.hasOwn(PART_ROLE, name), `${id}: ${name}`).toBe(true);
    // Every material the file carries is one a part draws with.
    expect(json.materials!.map((m) => m.name).sort()).toEqual([...new Set(parts)].sort());
  }
});

test('the top hats are left out: no Suit or OldClassy body has a Hat part, and the Worker keeps its cap', () => {
  for (const id of BODY_IDS.filter((b) => b.startsWith('Suit') || b.startsWith('OldClassy'))) {
    expect(partNames(readGlb(`${id}.glb`).json), id).not.toContain('Hat');
  }
  expect(partNames(readGlb('Worker_Male.glb').json)).toContain('Hat');
});

test('anims.glb holds the 17 clips once and no mesh', () => {
  const glb = readGlb('anims.glb');
  expect(glb.version).toBe(2);
  expect(glb.length).toBe(glb.size);
  expect(glb.json.meshes ?? []).toEqual([]);
  expect(glb.json.skins ?? []).toEqual([]);
  const names = (glb.json.animations ?? []).map((a) => a.name);
  expect(names).toHaveLength(PACK_CLIPS.length);
  expect([...names].sort()).toEqual([...PACK_CLIPS].sort());
  // Every channel drives one of the bodies' joints, by name.
  const joints = new Set(jointNames(readGlb(`${BODY_IDS[0]}.glb`).json));
  for (const a of glb.json.animations!) {
    for (const c of a.channels) expect(joints).toContain(glb.json.nodes![c.target.node].name);
  }
});

test('each body parses with GLTFLoader, and its bones answer every track of the clips', async () => {
  const anims = await parseGlb('anims.glb');
  expect(anims.animations).toHaveLength(PACK_CLIPS.length);
  // Tracks bind by the loaded (sanitised) node name, so the body's loaded bones must carry those same names.
  const targets = new Set(anims.animations.flatMap((c: AnimationClip) => c.tracks.map((t) => t.name.split('.')[0])));
  for (const id of BODY_IDS) {
    const gltf = await parseGlb(`${id}.glb`);
    const bones: string[] = [];
    let skinned = 0;
    gltf.scene.traverse((o: Object3D) => {
      if ((o as { isBone?: boolean }).isBone) bones.push(o.name);
      if ((o as { isSkinnedMesh?: boolean }).isSkinnedMesh) skinned++;
    });
    expect(skinned).toBeGreaterThan(0);
    for (const t of targets) expect(bones, `${id} lacks ${t}`).toContain(t);
  }
});

test('every body, in every pose of every clip, stays inside its culling sphere', async () => {
  // Death ends lying a body's length forward, which a sphere fitted to the first pose drawn would cut off at the edge.
  const clips = motionClips((await parseGlb('anims.glb')).animations);
  const v = new THREE.Vector3(), centre = new THREE.Vector3();
  let worst = 0;
  for (const id of BODY_IDS) {
    const person = makePerson(prepareBody((await parseGlb(`${id}.glb`)).scene), { skin: 0, hair: 0, shirt: 0, trousers: 0, accent: 0 });
    let mesh!: THREE.SkinnedMesh;
    person.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) mesh = o as THREE.SkinnedMesh; });
    const mixer = new THREE.AnimationMixer(person);
    const position = mesh.geometry.getAttribute('position');
    for (const [motion, clip] of clips) {
      mixer.stopAllAction();
      const action = mixer.clipAction(clip);
      if (HOLD_LAST.has(motion)) {
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
      }
      action.reset().play();
      for (let k = 0; k <= 6; k++) {
        mixer.setTime((clip.duration * k) / 6);
        person.updateMatrixWorld(true);
        mesh.skeleton.update();
        const sphere = mesh.boundingSphere!.clone().applyMatrix4(mesh.matrixWorld);
        centre.copy(sphere.center);
        for (let i = 0; i < position.count; i++) {
          mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
          worst = Math.max(worst, v.distanceTo(centre) / sphere.radius);
        }
      }
    }
  }
  expect(worst).toBeLessThan(1);
  expect(worst).toBeGreaterThan(0.8); // and it is not needlessly loose
  expect(FIGURE_BOUNDS.y).toBeGreaterThan(0);
});

test('the held SitDown frame rests every body on SEAT: the seat of its trousers that high, that far behind its feet', async () => {
  // Measured, not guessed (ruling P2-R15): the fire's log seats (render/base) are built to SEAT.
  const sit = motionClips((await parseGlb('anims.glb')).animations).get('sit')!;
  const TROUSERS = 0xff0000;
  const v = new THREE.Vector3(), c = new THREE.Color();
  for (const id of BODY_IDS) {
    const person = makePerson(prepareBody((await parseGlb(`${id}.glb`)).scene), { skin: 0x102030, hair: 0x203040, shirt: 0x304050, trousers: TROUSERS, accent: 0x405060 });
    let mesh!: THREE.SkinnedMesh;
    person.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) mesh = o as THREE.SkinnedMesh; });
    const mixer = new THREE.AnimationMixer(person);
    mixer.clipAction(sit).setLoop(THREE.LoopOnce, 1).play().clampWhenFinished = true;
    mixer.update(sit.duration + 1);
    person.updateMatrixWorld(true);
    mesh.skeleton.update();
    // The figure stands at the origin facing +z (yaw π): behind its feet is -z.
    const color = mesh.geometry.getAttribute('color');
    let low = Infinity, back = Infinity, front = -Infinity;
    for (let i = 0; i < color.count; i++) {
      if (c.fromBufferAttribute(color, i).getHex() !== TROUSERS) continue;
      mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
      if (v.z > -0.1) continue; // the thighs and knees ahead
      low = Math.min(low, v.y);
      if (v.y < SEAT.height + 0.05) { back = Math.min(back, v.z); front = Math.max(front, v.z); }
    }
    expect(low, id).toBeGreaterThan(SEAT.height - 0.03);
    expect(low, id).toBeLessThan(SEAT.height + 0.015);
    // What sits on the seat spans the point SEAT.behind back from the feet.
    expect(back, id).toBeLessThan(-SEAT.behind);
    expect(front, id).toBeGreaterThan(-SEAT.behind);
  }
});

test('standing idle, the head and fists shrunk, the sixteen stand CONFIG.PEOPLE.height on average, to 5 mm', async () => {
  // PROPORTIONS.grow is measured for this (ruling F-4): each grown body in the Idle clip's first frame, its Head bone
  // scaled PROPORTIONS.head and both Fist bones PROPORTIONS.fist after the mixer, as the people are drawn, so the player
  // (eye CONFIG.PLAYER.eye up) meets them about eye to eye, not looking down on them.
  const idle = motionClips((await parseGlb('anims.glb')).animations).get('idle')!;
  const v = new THREE.Vector3();
  let sum = 0;
  for (const id of BODY_IDS) {
    const t = prepareBody((await parseGlb(`${id}.glb`)).scene);
    const mixer = new THREE.AnimationMixer(t.root);
    mixer.clipAction(idle).play();
    mixer.update(0);
    t.root.getObjectByName('Head')!.scale.setScalar(PROPORTIONS.head);
    for (const fist of ['FistL', 'FistR']) t.root.getObjectByName(fist)!.scale.setScalar(PROPORTIONS.fist);
    t.root.updateMatrixWorld(true);
    const position = t.mesh.geometry.getAttribute('position');
    let top = -Infinity;
    for (let i = 0; i < position.count; i++) top = Math.max(top, t.mesh.getVertexPosition(i, v).applyMatrix4(t.mesh.matrixWorld).y);
    expect(top, id).toBeGreaterThan(CONFIG.PLAYER.eye); // every one of them stands above the player's eye
    sum += top;
  }
  expect(Math.abs(sum / BODY_IDS.length - CONFIG.PEOPLE.height)).toBeLessThanOrEqual(0.005);
});

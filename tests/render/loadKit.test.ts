import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { expect, test } from 'vitest';
import { BODY_IDS } from '../../src/people/bodies';
import { CLIP_NAMES, buildKit, motionClips, prepareBody, yieldToBrowser } from '../../src/render/characters';

// The title waits on the kit, so building it hands the browser a turn between pieces of work, and the kit is the same.

function parseGlb(file: string): Promise<GLTF> {
  const buf = readFileSync(`public/characters/${file}`);
  return new GLTFLoader().parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
}

const CODE_CLIPS = Object.values(CLIP_NAMES).filter((n) => n.startsWith('code:')).length;

/** A body's geometry as counts: every attribute's item count and the index's. */
const shape = (g: THREE.BufferGeometry) => ({
  attributes: Object.fromEntries(Object.entries(g.attributes).map(([k, a]) => [k, [a.count, a.itemSize]])),
  index: g.index?.count ?? null,
});
const clipShape = (c: THREE.AnimationClip) => ({
  duration: c.duration,
  tracks: c.tracks.map((t) => [t.name, t.times.length, t.values.length]),
});

test('building the kit yields before every body and every code clip, and counts what it yields', async () => {
  const [anims, ...bodies] = await Promise.all([parseGlb('anims.glb'), ...BODY_IDS.map((id) => parseGlb(`${id}.glb`))]);
  let yields = 0;
  const kit = await buildKit(BODY_IDS, bodies.map((g) => g.scene), anims.animations, async () => {
    yields++;
  });
  expect(CODE_CLIPS).toBeGreaterThan(0);
  expect(yields).toBeGreaterThanOrEqual(BODY_IDS.length + CODE_CLIPS);
  expect(kit.bodies.size).toBe(BODY_IDS.length);
});

test('the kit is the one made without yielding: same bodies, same clips, same tracks', async () => {
  const ids = BODY_IDS;
  const [a, ...ab] = await Promise.all([parseGlb('anims.glb'), ...ids.map((id) => parseGlb(`${id}.glb`))]);
  const [b, ...bb] = await Promise.all([parseGlb('anims.glb'), ...ids.map((id) => parseGlb(`${id}.glb`))]);
  const split = await buildKit(ids, ab.map((g) => g.scene), a.animations, () => Promise.resolve());
  const whole = { bodies: new Map(ids.map((id, i) => [id, prepareBody(bb[i].scene)])), clips: motionClips(b.animations) };
  expect([...split.bodies.keys()]).toEqual([...whole.bodies.keys()]);
  for (const id of ids) {
    const s = split.bodies.get(id)!, w = whole.bodies.get(id)!;
    expect(shape(s.mesh.geometry), id).toEqual(shape(w.mesh.geometry));
    expect(s.parts, id).toEqual(w.parts);
  }
  expect([...split.clips.keys()]).toEqual([...whole.clips.keys()]);
  for (const [motion, clip] of whole.clips) {
    expect(clip.name).toBe(split.clips.get(motion)!.name);
    expect(clipShape(split.clips.get(motion)!), motion).toEqual(clipShape(clip));
  }
});

test('the browser yield resolves, with or without animation frames', async () => {
  await expect(yieldToBrowser()).resolves.toBeUndefined(); // node has no requestAnimationFrame: a timeout
  const g = globalThis as { requestAnimationFrame?: (cb: () => void) => number };
  g.requestAnimationFrame = (cb) => setTimeout(cb, 0) as unknown as number;
  try {
    await expect(yieldToBrowser()).resolves.toBeUndefined();
  } finally {
    delete g.requestAnimationFrame;
  }
});

import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { afterEach, expect, test, vi } from 'vitest';
import { BODY_IDS } from '../../src/people/bodies';
import { CLIP_NAMES, buildKit, loadCharacters, mergeParts, motionClips, paced, prepareBody, prepareBodyYielding, yieldToBrowser } from '../../src/render/characters';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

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

test('inside a body or a code clip it yields only once a slice has run its budget, and then at the next stop', async () => {
  // Each build takes its bodies apart, so each has its own parse.
  const run = async (sliceMs: number) => {
    const [anims, ...bodies] = await Promise.all([parseGlb('anims.glb'), ...BODY_IDS.map((id) => parseGlb(`${id}.glb`))]);
    let yields = 0;
    await buildKit(BODY_IDS, bodies.map((g) => g.scene), anims.animations, async () => { yields++; }, sliceMs);
    return yields;
  };
  const outer = BODY_IDS.length + CODE_CLIPS;
  expect(await run(1e9)).toBe(outer); // a budget nothing reaches: only the turns before each body and each clip
  expect(await run(0)).toBeGreaterThan(outer + 20 * CODE_CLIPS + 2 * BODY_IDS.length); // none: at every stop
});

test('paced yields when the budget has run, not before, and starts its count again after each yield', async () => {
  let clock = 0, yields = 0;
  const turn = paced(async () => { yields++; }, 10, () => clock);
  clock = 9; await turn();
  expect(yields).toBe(0);
  clock = 10; await turn();
  expect(yields).toBe(1);
  clock = 19; await turn();
  expect(yields).toBe(1);
  clock = 20; await turn();
  expect(yields).toBe(2);
});

test('the body made in steps is the body made at once, and takes a turn between its parts, its merge and its bind', async () => {
  for (const id of ['Casual_Female', 'Suit_Male'] as const) {
    const a = prepareBody((await parseGlb(`${id}.glb`)).scene);
    let turns = 0;
    const b = await prepareBodyYielding((await parseGlb(`${id}.glb`)).scene, undefined, async () => { turns++; });
    // A turn after each part's geometry, each part's indices, each attribute of the merge, and the mesh and the bind.
    expect(turns, id).toBeGreaterThanOrEqual(2 * a.parts.length + Object.keys(a.mesh.geometry.attributes).length + 2);
    expect(b.parts, id).toEqual(a.parts);
    expect(b.root.scale.toArray(), id).toEqual(a.root.scale.toArray());
    expect(shape(b.mesh.geometry), id).toEqual(shape(a.mesh.geometry));
    for (const [name, attr] of Object.entries(a.mesh.geometry.attributes)) {
      expect(Array.from(b.mesh.geometry.getAttribute(name).array), `${id} ${name}`).toEqual(Array.from(attr.array));
    }
    expect(Array.from(b.mesh.geometry.index!.array), id).toEqual(Array.from(a.mesh.geometry.index!.array));
  }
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

// The parses take turns: every file downloads at once, but each GLB is parsed in a task of its own.

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test('loadCharacters downloads every file at once, then parses them one at a time with a yield before each', async () => {
  const events: string[] = [];
  let downloading = 0, mostDownloading = 0, parsing = 0, mostParsing = 0;
  vi.stubGlobal('ProgressEvent', class { constructor(readonly type: string) {} }); // node has none, and FileLoader reports progress with it
  vi.stubGlobal('fetch', async (req: Request | string) => {
    const url = typeof req === 'string' ? req : req.url;
    const file = url.slice(url.lastIndexOf('/') + 1);
    mostDownloading = Math.max(mostDownloading, ++downloading);
    await new Promise((r) => setTimeout(r, 5)); // every request is in flight before any answers
    downloading--;
    events.push(`got ${file}`);
    return new Response(readFileSync(`public/characters/${file}`));
  });
  const realParse = GLTFLoader.prototype.parse;
  vi.spyOn(GLTFLoader.prototype, 'parse').mockImplementation(function (this: GLTFLoader, data, path, onLoad, onError) {
    mostParsing = Math.max(mostParsing, ++parsing);
    events.push('parse');
    realParse.call(this, data, path, (g) => { parsing--; events.push('parsed'); onLoad(g); }, onError);
  });

  const kit = await loadCharacters('http://test/characters/', BODY_IDS, async () => {
    events.push('yield');
  });

  expect(mostDownloading).toBe(BODY_IDS.length + 1);
  expect(mostParsing).toBe(1);
  const parses = events.flatMap((e, i) => (e === 'parse' ? [i] : []));
  expect(parses).toHaveLength(BODY_IDS.length + 1);
  for (const i of parses) expect(events.slice(i - 1, i + 2), `parse at ${i}`).toEqual(['yield', 'parse', 'parsed']);

  // The kit is the one the old path built: the same bodies, clips and tracks in the same order.
  vi.restoreAllMocks();
  const [a, ...ab] = await Promise.all([parseGlb('anims.glb'), ...BODY_IDS.map((id) => parseGlb(`${id}.glb`))]);
  const old = await buildKit(BODY_IDS, ab.map((g) => g.scene), a.animations, () => Promise.resolve());
  expect([...kit.bodies.keys()]).toEqual([...old.bodies.keys()]);
  for (const id of BODY_IDS) {
    expect(shape(kit.bodies.get(id)!.mesh.geometry), id).toEqual(shape(old.bodies.get(id)!.mesh.geometry));
    expect(kit.bodies.get(id)!.parts, id).toEqual(old.bodies.get(id)!.parts);
  }
  expect([...kit.clips.keys()]).toEqual([...old.clips.keys()]);
  for (const [motion, clip] of old.clips) expect(clipShape(kit.clips.get(motion)!), motion).toEqual(clipShape(clip));
});

// A load that fails rejects, and never hangs the title.

/** A fetch answering with the real files, except `bad`, which `fail` says how to answer. */
function stubFetch(bad: string, fail: () => Response | Promise<Response>) {
  vi.stubGlobal('ProgressEvent', class { constructor(readonly type: string) {} });
  vi.stubGlobal('fetch', async (req: Request | string) => {
    const url = typeof req === 'string' ? req : req.url;
    const file = url.slice(url.lastIndexOf('/') + 1);
    return file === bad ? fail() : new Response(readFileSync(`public/characters/${file}`));
  });
}

test('a body that fails to download rejects the load, and no parse starts', async () => {
  stubFetch(`${BODY_IDS[3]}.glb`, () => new Response('missing', { status: 404 }));
  const parse = vi.spyOn(GLTFLoader.prototype, 'parse');
  let yields = 0;
  await expect(loadCharacters('http://test/characters/', BODY_IDS, async () => { yields++; })).rejects.toThrow();
  expect(parse).not.toHaveBeenCalled();
  expect(yields).toBe(0);
});

test('a download that errors outright rejects the load', async () => {
  stubFetch(`${BODY_IDS[0]}.glb`, () => Promise.reject(new TypeError('network down')));
  await expect(loadCharacters('http://test/characters/', BODY_IDS, () => Promise.resolve())).rejects.toThrow('network down');
});

test('a file that downloads but is not a glTF rejects the load at its parse', async () => {
  stubFetch(`${BODY_IDS[5]}.glb`, () => new Response(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])));
  await expect(loadCharacters('http://test/characters/', BODY_IDS, () => Promise.resolve())).rejects.toThrow();
});

// The merge is cut into stops, so it is checked on its own against three's mergeGeometries, on parts big enough to need
// 32-bit indices as well as small ones.
function part(vertices: number, triangles: number, tag: number): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from({ length: 3 * vertices }, (_, i) => i + tag), 3));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(Uint16Array.from({ length: 4 * vertices }, (_, i) => i % 7), 4));
  g.setAttribute('part', new THREE.BufferAttribute(new Uint8Array(vertices).fill(tag), 1));
  g.setIndex(Array.from({ length: 3 * triangles }, (_, i) => (i * 7 + tag) % vertices));
  return g;
}

test.each([['small parts', [30, 50, 20]], ['parts past 65535 vertices', [40000, 30000, 100]]])('the merge in stops is three\'s mergeGeometries on %s', (_, sizes) => {
  const make = () => sizes.map((n, i) => part(n, n, i + 1));
  const want = mergeGeometries(make(), false)!;
  let stops = 0;
  const steps = mergeParts(make());
  let r = steps.next();
  while (!r.done) { stops++; r = steps.next(); }
  const got = r.value!;
  expect(got.index!.array.constructor).toBe(want.index!.array.constructor);
  expect(Array.from(got.index!.array)).toEqual(Array.from(want.index!.array));
  expect(Object.keys(got.attributes)).toEqual(Object.keys(want.attributes));
  for (const name of Object.keys(want.attributes)) {
    expect(got.getAttribute(name).array.constructor, name).toBe(want.getAttribute(name).array.constructor);
    expect(Array.from(got.getAttribute(name).array), name).toEqual(Array.from(want.getAttribute(name).array));
  }
  expect(stops).toBe(sizes.length + Object.keys(want.attributes).length);
});

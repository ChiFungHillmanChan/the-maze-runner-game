import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { beforeAll, expect, test } from 'vitest';
import { KIT_PATH } from '../../scripts/bakeKit';
import { CONFIG } from '../../src/config';
import { LOOK_DEVICE } from '../../src/dev/look';
import { BODY_IDS } from '../../src/people/bodies';
import { CAST, paletteFor, type NpcId } from '../../src/people/cast';
import { eyeColourFor } from '../../src/people/faces';
import type { NpcPose } from '../../src/people/routine';
import type { CharacterKit } from '../../src/render/characters';
import { FACE_KIND, faceGeometry } from '../../src/render/figure/faceGeometry';
import { faceAnchor } from '../../src/render/figure/faceLayer';
import { presetValues } from '../../src/render/gfx/settings';
import { decodeKit } from '../../src/render/kitFile';
import { FACES_BY_TIER, PeopleView } from '../../src/render/people';

// The people view on the real kit (src/render/baked/kit.bin): every one of the eighteen, on every body type among them,
// has a face on their own head in their own colours, and the face distance on each tier is the presets' People detail.

let kit: CharacterKit;
beforeAll(() => {
  const b = readFileSync(KIT_PATH);
  kit = decodeKit(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, BODY_IDS);
}, 60_000);

const standing = (id: NpcId, x: number, z: number): NpcPose =>
  ({ id, x, z, yaw: 0, gait: 'still', speed: 0, activity: 'idle', place: 'campfire', onStage: true });

function camera(): THREE.PerspectiveCamera {
  const c = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 130);
  c.position.set(0, CONFIG.PLAYER.eye, 0);
  c.updateMatrixWorld(true);
  return c;
}

/** The middle of each eye's white in the face's own space (faceGeometry): the mean of its vertices, left then right. */
function whiteCentres(): THREE.Vector3[] {
  const g = faceGeometry(), kind = g.getAttribute('faceKind'), pos = g.getAttribute('position');
  const sides = [new THREE.Vector3(), new THREE.Vector3()], counts = [0, 0];
  for (let i = 0; i < pos.count; i++) {
    if (kind.getX(i) !== FACE_KIND.white) continue;
    const side = pos.getX(i) < 0 ? 0 : 1;
    sides[side].add(new THREE.Vector3().fromBufferAttribute(pos, i));
    counts[side]++;
  }
  return sides.map((s, i) => s.divideScalar(counts[i]));
}

const instanced = (v: PeopleView, name: string) => v.faces.mesh.geometry.getAttribute(name) as THREE.InstancedBufferAttribute;
const rgbOf = (a: THREE.BufferAttribute, i: number): number[] => [a.getX(i), a.getY(i), a.getZ(i)];
const rgb = (c: THREE.Color): number[] => [c.r, c.g, c.b].map(Math.fround);

test('everyone in the cast has a face on their own head, their eye colour and brows in their hair colour', () => {
  const v = new PeopleView();
  v.setKit(kit);
  const cam = camera(), whites = whiteCentres();
  const bodies = new Set<string>();
  for (const d of CAST) {
    const f = v.figure(d.id)!, t = kit.bodies.get(d.body)!;
    bodies.add(d.body);
    expect(faceAnchor(f.mesh, t), d.id).not.toBeNull();
    // Alone, 2 m out, standing idle (the view poses them: the mixer's first step, then the proportions).
    v.update([standing(d.id, 0, -2)], cam, 1 / 60, 'high');
    expect(v.faces.mesh.count, d.id).toBe(1);
    // Their own colours, in linear light: the iris their eye colour, the brows (the shader's hair times BROW_TONE) their hair.
    expect(rgbOf(instanced(v, 'aIris'), 0), d.id).toEqual(rgb(new THREE.Color(eyeColourFor(d.id))));
    expect(rgbOf(instanced(v, 'aHair'), 0), d.id).toEqual(rgb(new THREE.Color(paletteFor(d.id).hair)));
    expect(rgbOf(instanced(v, 'aSkin'), 0), d.id).toEqual(rgb(new THREE.Color(paletteFor(d.id).skin)));
    // On their head as posed: each eye's white inside their model's Face part's posed box, grown by 2 cm.
    f.root.updateMatrixWorld(true);
    f.mesh.skeleton.update();
    const part = f.mesh.geometry.getAttribute('part'), face = t.parts.indexOf('Face'), box = new THREE.Box3(), p = new THREE.Vector3();
    for (let i = 0; i < part.count; i++) if (part.getX(i) === face) box.expandByPoint(f.mesh.getVertexPosition(i, p).applyMatrix4(f.mesh.matrixWorld));
    box.expandByScalar(0.02);
    const at = new THREE.Matrix4().fromArray(v.faces.mesh.instanceMatrix.array, 0);
    for (const w of whites) expect(box.containsPoint(w.clone().applyMatrix4(at)), `${d.id} (${d.body})`).toBe(true);
  }
  expect(bodies.size).toBe(new Set(CAST.map((d) => d.body)).size);
});

test("the tier's face distances are the presets'", () => {
  for (const t of ['low', 'medium', 'high'] as const) expect(FACES_BY_TIER[t]).toBe(presetValues(t, LOOK_DEVICE).faces);
});

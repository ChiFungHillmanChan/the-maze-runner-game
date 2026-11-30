import * as THREE from 'three';
import { expect, test } from 'vitest';
import { BASE_PROPS, footprint } from '../../src/core/baseLayout';
import { livePeople, newPeople, setFlag } from '../../src/people/state';
import { NameTags, knownByName, TAG_FADE, TAG_HEIGHT, TAG_OCCLUDERS, TAG_RANGE, blocked, segmentHitsBox, tagSpot, type TagPose, type TagSpot } from '../../src/ui/nameTags';

// The name tags over people's heads (ui/nameTags): where each goes on the view, when it fades or hides, and the layer
// that shows them, on a stand-in DOM (Node has none).

const W = 1280, H = 720;
const cookhouse = footprint(BASE_PROPS.find((p) => p.kind === 'cookhouse')!);

/** A camera at (x, 1.7, z) looking toward (lx, 1.7, lz), its matrices made as a render would. */
function cameraAt(x: number, z: number, lx: number, lz: number): THREE.PerspectiveCamera {
  const c = new THREE.PerspectiveCamera(70, W / H, 0.1, 500);
  c.position.set(x, 1.7, z);
  c.lookAt(lx, 1.7, lz);
  c.updateMatrixWorld();
  return c;
}

/** A spot away from every building, and the open ground 10 m north of it, for a clear view. */
function clearSpot(): { x: number; z: number } {
  for (let x = -60; x <= 60; x += 2) {
    for (let z = -60; z <= 60; z += 2) if (!blocked(x, z, x, z - TAG_RANGE)) return { x, z };
  }
  throw new Error('no clear spot in the base');
}

const pose = (x: number, z: number, onStage = true): TagPose => ({ id: 'tamsin', x, z, onStage });
const spot = (): TagSpot => ({ x: -1, y: -1, alpha: -1 });

test('a name straight ahead stands in the middle of the view, above the eye line, and fades only over the last metres', () => {
  const at = clearSpot(), cam = cameraAt(at.x, at.z, at.x, at.z - 10);
  const s = spot();
  expect(tagSpot(pose(at.x, at.z - 6), cam, W, H, s)).toBe(true);
  expect(s.x).toBeCloseTo(W / 2, 3);
  expect(s.y).toBeLessThan(H / 2); // TAG_HEIGHT is over the 1.7 m eye
  expect(TAG_HEIGHT).toBeGreaterThan(1.8);
  expect(s.alpha).toBe(1);
  expect(tagSpot(pose(at.x, at.z - (TAG_RANGE - TAG_FADE / 2)), cam, W, H, s)).toBe(true);
  expect(s.alpha).toBeCloseTo(0.5, 5);
});

test('no name off stage, out of range, behind the camera, off the side of the view, or behind a building', () => {
  const at = clearSpot(), cam = cameraAt(at.x, at.z, at.x, at.z - 10);
  const s = spot();
  expect(tagSpot(pose(at.x, at.z - 6, false), cam, W, H, s)).toBe(false);
  expect(tagSpot(pose(at.x, at.z - TAG_RANGE - 0.5), cam, W, H, s)).toBe(false);
  expect(tagSpot(pose(at.x, at.z + 6), cam, W, H, s)).toBe(false); // behind
  expect(tagSpot(pose(at.x + 15, at.z - 2), cam, W, H, s)).toBe(false); // far off to the side
  expect(s).toEqual(spot()); // untouched by a miss
  // Across the cookhouse: from one side of it to the other, the building hides the name.
  const mz = (cookhouse.minZ + cookhouse.maxZ) / 2;
  const behind = cameraAt(cookhouse.minX - 3, mz, cookhouse.maxX + 3, mz);
  expect(tagSpot(pose(cookhouse.maxX + 2, mz), behind, W, H, s)).toBe(false);
});

test('the ground segment test: through a box, beside it, inside it, and along an axis', () => {
  const b = { minX: 0, maxX: 2, minZ: 0, maxZ: 2 };
  expect(segmentHitsBox(-1, 1, 3, 1, b)).toBe(true); // straight through
  expect(segmentHitsBox(-1, 3, 3, 3, b)).toBe(false); // beside it
  expect(segmentHitsBox(-1, -1, -0.5, 3, b)).toBe(false); // passes by its corner
  expect(segmentHitsBox(-3, -1, 3, 1.5, b)).toBe(true); // clips it on a slant
  expect(segmentHitsBox(1, 1, 5, 5, b)).toBe(true); // starts inside
  expect(segmentHitsBox(-3, 1, -1, 1, b)).toBe(false); // stops short of it
  expect(segmentHitsBox(1, -3, 1, -1, b)).toBe(false); // along z, short of it
  expect(TAG_OCCLUDERS.length).toBeGreaterThanOrEqual(6); // the cookhouse, the healer's, the workshop, the Chart House, the tower, the huts
});

/** Just enough of an element for the layer: class, text, hidden, style, children, size. */
class El {
  className = '';
  textContent = '';
  hidden = false;
  readonly style: Record<string, string> = {};
  readonly kids: El[] = [];
  clientWidth = W;
  clientHeight = H;
  constructor(readonly ownerDocument: { createElement(): El }) {}
  appendChild(c: El): El {
    this.kids.push(c);
    return c;
  }
  setAttribute(): void {}
}

test('the layer shows a tag for each drawn person in view, hides the rest, and every tag while hidden', () => {
  const doc = { createElement: (): El => new El(doc) };
  const parent = new El(doc);
  const tags = new NameTags(parent as unknown as HTMLElement);
  const layer = parent.kids[0];
  expect(layer.className).toBe('name-tags');
  const at = clearSpot(), cam = cameraAt(at.x, at.z, at.x, at.z - 10);
  const poses: TagPose[] = [
    { id: 'tamsin', x: at.x, z: at.z - 6, onStage: true },
    { id: 'bram', x: at.x + 0.5, z: at.z - 5, onStage: true },
    { id: 'juno', x: at.x, z: at.z - 7, onStage: true },
  ];
  tags.update(poses, cam, false, (id) => id !== 'juno'); // Juno's figure is not drawn this frame
  const byName = (name: string) => layer.kids.find((k) => k.textContent === name);
  expect(byName('Tamsin')?.hidden).toBe(false);
  expect(byName('Tamsin')?.style.transform).toMatch(/^translate\(\d+(\.\d)?px, \d+(\.\d)?px\) translate\(-50%, -100%\)$/);
  expect(byName('Bram')?.hidden).toBe(false);
  expect(byName('Juno')).toBeUndefined(); // never shown, so never made
  tags.update(poses, cam, true, () => true);
  expect(layer.kids.every((k) => k.hidden)).toBe(true);
  tags.update(poses.slice(1), cam, false, () => true);
  expect([byName('Tamsin')?.hidden, byName('Bram')?.hidden, byName('Juno')?.hidden]).toEqual([true, false, false]);
});

test('a name is known once you have talked to them at least once (met.<id>), never before', () => {
  const people = livePeople(newPeople());
  expect(knownByName(people, 'tamsin')).toBe(false);
  setFlag(people, 'met.tamsin', 1);
  expect(knownByName(people, 'tamsin')).toBe(true);
  expect(knownByName(people, 'bram')).toBe(false);
});

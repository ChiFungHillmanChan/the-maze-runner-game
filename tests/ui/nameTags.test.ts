import * as THREE from 'three';
import { expect, test } from 'vitest';
import { BASE_PROPS, footprint } from '../../src/core/baseLayout';
import { RemySystem } from '../../src/game/remy';
import { newRoster, REMY } from '../../src/people/roster';
import { livePeople, newPeople, setFlag } from '../../src/people/state';
import { REMY_BY_FIRE } from '../../src/story/remy';
import { NameTags, clearTag, knownByName, TAG_FADE, TAG_HEIGHT, TAG_OCCLUDERS, TAG_OVER_HEAD, TAG_RANGE, blocked, segmentHitsBox, tagSpot, type TagPose, type TagSpot } from '../../src/ui/nameTags';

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
  width = W;
  height = H;
  reads = 0;
  get clientWidth(): number { this.reads++; return this.width; }
  get clientHeight(): number { this.reads++; return this.height; }
  constructor(readonly ownerDocument: { createElement(): El }) {}
  appendChild(c: El): El {
    this.kids.push(c);
    return c;
  }
  setAttribute(): void {}
  remove(): void {}
}

test('measure a layer once when a label projects, using its current size even after a resize', () => {
  const doc = { createElement: (): El => new El(doc) };
  const parent = new El(doc), tags = new NameTags(parent as unknown as HTMLElement), layer = parent.kids[0];
  const at = clearSpot(), cam = cameraAt(at.x, at.z, at.x, at.z - 10);
  const poses: TagPose[] = [pose(at.x, at.z - 6), { ...pose(at.x + 3, at.z - 8), id: 'bram' }]; // apart: their names do not meet
  tags.update(poses, cam, true, () => true);
  tags.update(poses, cam, false, () => false);
  tags.update([pose(at.x, at.z + 5)], cam, false, () => true);
  expect(layer.reads).toBe(0);
  layer.width = 569;
  layer.height = 321;
  tags.update(poses, cam, false, () => true);
  expect(layer.reads).toBe(2);
  for (const [i, p] of poses.entries()) {
    const s = spot();
    expect(tagSpot(p, cam, layer.width, layer.height, s)).toBe(true);
    expect(layer.kids[i].style.transform).toBe(`translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px) translate(-50%, -100%)`);
  }
  layer.width = 0;
  tags.update(poses, cam, false, () => true);
  expect(layer.kids.every(k => k.hidden)).toBe(true);
  expect(layer.reads).toBeLessThanOrEqual(4);
});

test('Remy only measures the shared layer when his figure and label are in view', () => {
  const doc = { createElement: (): El => new El(doc) };
  const layer = new El(doc), roster = newRoster();
  const remy = new RemySystem({ roster: () => roster, timePoint: () => ({ day: 3, phase: 'day', t: 60 }) },
    new THREE.Scene(), new Promise(() => {}), layer as unknown as HTMLElement);
  const { x, z } = REMY_BY_FIRE, cam = cameraAt(x, z + 3, x, z);
  remy.drawTag(cam, false);
  roster.slots[3] = { who: REMY, since: 3 };
  remy.onDawn();
  remy.drawTag(cam, false);
  Object.defineProperty(remy.figure, 'ready', { value: true });
  remy.drawTag(cam, true);
  remy.drawTag(cameraAt(x, z + 3, x, z + 10), false);
  expect(layer.reads).toBe(0);
  remy.drawTag(cam, false);
  expect(layer.reads).toBe(2);
  expect(layer.kids[0].style.transform).toContain('translate(640.0px, ');
  remy.drawTag(cam, true);
  expect(layer.kids[0].hidden).toBe(true);
  expect(layer.reads).toBe(2);
  remy.dispose();
});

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
  setFlag(people, 'named.rook', 1); // the talk at your door
  expect(knownByName(people, 'rook')).toBe(true);
});

test('a sitter leans back and low: their name stands over the head as drawn, not over their feet', () => {
  const doc = { createElement: (): El => new El(doc) };
  const parent = new El(doc), tags = new NameTags(parent as unknown as HTMLElement), layer = parent.kids[0];
  const at = clearSpot(), cam = cameraAt(at.x, at.z, at.x, at.z - 10), p = pose(at.x, at.z - 6);
  const placed = (): number[] => layer.kids[0].style.transform.match(/-?[\d.]+(?=px)/g)!.map(Number);
  tags.update([p], cam, false, () => true);
  const [x0, y0] = placed();
  tags.headOf = (id, out) => {
    if (id !== 'tamsin') return false;
    out.set(at.x + 0.42, 1.2, at.z - 6);
    return true;
  };
  tags.update([p], cam, false, () => true);
  const [x1, y1] = placed(), s = spot();
  expect(tagSpot({ x: at.x + 0.42, z: at.z - 6, onStage: true, y: 1.2 + TAG_OVER_HEAD }, cam, 1280, 720, s)).toBe(true);
  expect([x1, y1]).toEqual([Number(s.x.toFixed(1)), Number(s.y.toFixed(1))]);
  expect(x1).toBeGreaterThan(x0 + 20);
  expect(y1).toBeGreaterThan(y0 + 10); // lower on the view
});

test('two names on one spot stand one over the other, and names apart stay where they are', () => {
  const placed: { x: number; y: number; half: number }[] = [];
  expect(clearTag(100, 200, 'Kit', placed)).toBe(200);
  expect(clearTag(110, 196, 'Pell', placed)).toBe(180);
  expect(clearTag(105, 185, 'Rook', placed)).toBe(160);
  expect(clearTag(400, 200, 'Mara', placed)).toBe(200);
});

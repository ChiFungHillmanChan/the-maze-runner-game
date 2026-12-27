import * as THREE from 'three';
import { afterEach, expect, test, vi } from 'vitest';
import { setCatalog, useLang } from '../../src/core/i18n';
import { MazeNotesView, NOTE_Y } from '../../src/render/mazeNotes';
import { hang, MAX_UP } from '../../src/story/mazeNotes';

// The maze's notes, drawn: rows that fit, one sheet a note, facing out of its wall.

const listening = vi.hoisted(() => ({ n: 0 }));
vi.mock('../../src/core/i18n', async (original) => {
  const real = await original<typeof import('../../src/core/i18n')>();
  const onLangChange: typeof real.onLangChange = (fn) => {
    const off = real.onLangChange(fn);
    listening.n++;
    return () => {
      listening.n--;
      off();
    };
  };
  return { ...real, onLangChange };
});

afterEach(() => useLang('en'));

function view() {
  const painted: string[] = [];
  const g = { font: '', fillStyle: '', textBaseline: '', measureText: (t: string) => ({ width: t.length * 20 }), clearRect: () => painted.push('|'), fillRect: () => undefined, fillText: (t: string) => painted.push(t) };
  const v = new MazeNotesView(new THREE.Group(), (w, h) => ({ width: w, height: h, getContext: () => g }) as unknown as HTMLCanvasElement);
  return { v, painted, up: () => v.group.children.filter((c) => c.visible) as THREE.Mesh[] };
}

test('a note is painted once while it stays up, faces out from its wall, and darkens', () => {
  const { v, painted, up } = view(), a = hang('maze.todo', 4000, 'N'), b = hang('maze.kit.checked', 4100, 'E');
  expect(v.group.children).toHaveLength(MAX_UP);
  v.update([a], 1);
  v.update([b, a], 0.4);
  expect(painted.filter((p) => p === '|')).toHaveLength(2);
  expect(up()).toHaveLength(2);
  expect(painted.slice(-2)).toEqual(['Not this way. I checked.', '— Kit']); // signed on a row of her own
  const mesh = up().find((m) => m.position.x === a.x && m.position.z === a.z)!;
  expect(mesh.position.y).toBe(NOTE_Y);
  const out = new THREE.Vector3(0, 0, 1).applyEuler(mesh.rotation);
  expect(out.x).toBeCloseTo(a.nx, 6);
  expect(out.z).toBeCloseTo(a.nz, 6);
  expect((mesh.material as THREE.MeshBasicMaterial).color.r).toBeCloseTo(0.4, 5);
  v.update([], 1);
  expect(up()).toHaveLength(0);
});

test('no word is cut, however long; a change of language paints what is up again', () => {
  const { v, painted } = view(), a = hang('maze.todo', 4000, 'N');
  v.update([a], 1);
  const long = 'x'.repeat(29); // 580 of the canvas's 608 at this pretend width
  setCatalog('th', { '// TODO: put something here': `// ${long} ${long}` });
  painted.length = 0;
  useLang('th');
  expect(painted).toEqual(['|', '//', long, long]);
  v.dispose();
  painted.length = 0;
  useLang('en');
  expect(painted).toEqual([]);
});

test('without a page nothing is made', () => {
  const v = new MazeNotesView(new THREE.Group(), null);
  v.update([hang('maze.todo', 4000, 'N')], 1);
  expect(v.group.children).toHaveLength(0);
});

// The listener holds the view, its scene and so the whole run: 10 GB of runs by the end of tests/game/game.test.ts, which
// makes no canvas and disposes few, and the hosted runner went down (2026-12-27).
test('a view listens for the language only while it has sheets to repaint', () => {
  const before = listening.n;
  new MazeNotesView(new THREE.Group(), null);
  expect(listening.n).toBe(before);
  const { v } = view();
  expect(listening.n).toBe(before + 1);
  v.dispose();
  expect(listening.n).toBe(before);
});

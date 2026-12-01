import { expect, test } from 'vitest';
import { ENDINGS } from '../../src/story/endings';
import { TITLE_LOOKS, titleLookOf } from '../../src/story/titleLook';
import { REEL_SCENES } from '../../src/ui/titleReel';
import { TitleMarks } from '../../src/ui/titleMarks';
import { STYLES } from './css';

// Beta stage 13: the title after an ending (§17.14): Release's sticker, Too Soon's "reinstalled", Everyone's grass,
// Nobody Left's empty backdrop, Shelved's folder, until the next ending; and the test's number at the bottom right.

test('the five endings that mark the title, and how; every other ending (and none) leaves it as it is', () => {
  expect(TITLE_LOOKS).toEqual({ ship: 'v1', scare: 'reinstalled', all: 'grass', clear: 'empty', axed: 'folder' });
  const names = Object.fromEntries(ENDINGS.map((e) => [e.id, e.name]));
  expect(Object.keys(TITLE_LOOKS).map((id) => names[id])).toEqual(['Release', 'Too Soon', 'Everyone', 'Nobody Left', 'Shelved']);
  expect(titleLookOf(null)).toBeNull();
  for (const e of ENDINGS) if (!(e.id in TITLE_LOOKS)) expect(titleLookOf(e.id), e.id).toBeNull();
});

const fakeDoc = { createElement: () => ({ hidden: false, textContent: '', className: '', innerHTML: '' }) } as unknown as Document;

test('the marks: only the look\'s shows, and "Test #004" once there is a test', () => {
  const m = new TitleMarks(fakeDoc);
  const shown = () => (['sticker', 'folder', 'reinstalled', 'grass'] as const).filter((k) => !m[k].hidden);
  expect([shown(), m.test.hidden]).toEqual([[], true]);
  m.set('v1', 4);
  expect([shown(), m.test.hidden, m.test.textContent, m.sticker.textContent]).toEqual([['sticker'], false, 'Test #004', 'v1.0']);
  m.set('folder', 12);
  expect([shown(), m.test.textContent]).toEqual([['folder'], 'Test #012']);
  expect(m.folder.innerHTML).toMatch(/^<svg /);
  m.set('reinstalled', 1);
  expect([shown(), m.reinstalled.textContent]).toEqual([['reinstalled'], 'reinstalled']);
  m.set('grass', 1);
  expect(shown()).toEqual(['grass']);
  expect(m.grass.innerHTML).toContain('<path');
  m.set('empty', 1);
  expect(shown()).toEqual([]); // the reel's own: no people in it
});

test('the sheet: the test number at the bottom right in the dev\'s mono, "reinstalled" small mono, grass under the reel\'s shade', () => {
  expect(STYLES).toMatch(/\n\.title-test \{\n  position: absolute;\n  right: [^;]+;\n  bottom: [^;]+;[^}]*var\(--font-dev\);/);
  expect(STYLES).toMatch(/\n\.title-reinstalled \{[^}]*font: 12px\/1\.3 var\(--font-dev\);/);
  expect(STYLES).toMatch(/\n\.title-grass \{[^}]*z-index: 1;/);
  expect(STYLES).toMatch(/\n\.title-reel \.title-shade \{\n  z-index: 2;/);
  expect(REEL_SCENES.map((s) => s.id)).toEqual(['maze', 'people', 'night']); // setEmpty passes over the middle one
});

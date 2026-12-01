import { ED_H, TODO_COLS, edIndex, newEditor, place } from '../story/editorNight';
import { NIGHT_TALK } from '../story/script/s7night';
import { EditorPanel } from '../ui/editorNight';
import { EndingScreens, ROW_STEP, ROWS } from '../ui/endingScreens';
import { NightTalkPanel } from '../ui/nightTalk';
import type { GalleryScreen } from './uiGalleryFixtures';

// Beta stage 12's screens in the UI gallery: the endings' special screens (§17.10), Co-Developer's editor (§17.12) and
// night 7's talk on the board (S7.4). Registered in uiGalleryFixtures' list by one spread.

const noop = (): void => {};
/** The special screens with `ids` up (each in its state), `seconds` on. */
function screens(root: HTMLElement, up: readonly [string, string][], seconds = 0, name: string | null = 'Ada'): void {
  const s = new EndingScreens(root, () => ({ cut: 11, name }));
  for (const [id, state] of up) s.set(id, state);
  s.step(seconds);
}

export const ENDINGS_B_GALLERY: readonly GalleryScreen[] = [
  { id: 'end-cutbar', touchToo: true, bg: 'night', mount: (root) => screens(root, [['cutbar', 'on']], 6) },
  { id: 'end-release', touchToo: true, bg: 'day', mount: (root) => screens(root, [['slip', 'ship'], ['title', 'on']]) },
  { id: 'end-strike', touchToo: false, bg: 'night', mount: (root) => screens(root, [['error', 'on']]) },
  { id: 'end-folder', touchToo: false, bg: 'base', mount: (root) => screens(root, [['folder', 'on']]) },
  {
    id: 'end-uninstall', touchToo: true, bg: 'night',
    mount: (root) => screens(root, [['rows', 'on'], ['uninstall', 'on']], ROWS * ROW_STEP + 10.6),
  },
  { id: 'end-roster', touchToo: false, bg: 'base', mount: (root) => screens(root, [['roster', 'on'], ['slip', 'clear']]) },
  {
    id: 'editor-night', touchToo: true, bg: 'night',
    mount: (root) => {
      const s = newEditor();
      for (const [x, y] of [[3, 4], [3, 3], [5, 4], [5, 3], [6, 3]] as const) place(s, edIndex(x, y));
      s.tool = 'door';
      place(s, edIndex(TODO_COLS[1]!, ED_H - 1));
      const p = new EditorPanel(root);
      p.open(s, noop, noop);
      p.step(2); // the walls placed have their rough look
    },
  },
  { id: 'night-talk', touchToo: true, bg: 'night', mount: (root) => new NightTalkPanel(root).open(NIGHT_TALK[2]!, noop, noop) },
];

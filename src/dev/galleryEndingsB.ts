import { CONFIG } from '../config';
import { ED_H, TODO_COLS, edIndex, newEditor, place } from '../story/editorNight';
import { NIGHT_TALK } from '../story/script/s7night';
import { CutsceneOverlay, letterboxPx } from '../ui/cutscene';
import { EditorPanel } from '../ui/editorNight';
import { EndingScreens, ROW_STEP, ROWS } from '../ui/endingScreens';
import { NightTalkPanel } from '../ui/nightTalk';
import type { GalleryScreen } from './uiGalleryFixtures';

// Beta stage 12's screens in the UI gallery: the endings' special screens (§17.10), Co-Developer's editor (§17.12) and
// night 7's talk on the board (S7.4). Registered in uiGalleryFixtures' list by one spread.

const noop = (): void => {};
/**
 * The special screens with `ids` up (each in its state), `seconds` on. With `scene` they stand as the game shows them
 * (beta 15b): in the run's box under a filming scene's overlay, its bars when the scene has them (`'bars'`), and the
 * bar's height kept on the box as Game.showScene keeps it (the screens near the top stand inside it). Without, the
 * last nights' in-run bar: no scene.
 */
function screens(root: HTMLElement, up: readonly [string, string][], seconds = 0, scene: 'bars' | 'none' | null = null, name: string | null = 'Ada'): void {
  let into = root;
  if (scene !== null) {
    const doc = root.ownerDocument;
    into = root.appendChild(Object.assign(doc.createElement('div'), { className: 'game-ui' }));
    const letterbox = scene === 'bars' ? CONFIG.SCENES.letterbox : 0;
    new CutsceneOverlay(into).show({ letterbox, fade: 0, flash: 0, card: null, skip: 0, live: null, line: null, filming: true });
    into.style.setProperty('--cutscene-bar', `${letterboxPx(doc.defaultView?.innerHeight ?? 0, letterbox)}px`);
  }
  const s = new EndingScreens(into, () => ({ cut: 11, name }));
  for (const [id, state] of up) s.set(id, state);
  s.step(seconds);
}

// Each scene's bars as story/scenes says (endingsStay: Release, Strike, Clear; endingsDev: Shelved's folder has them,
// Too Soon's uninstall has none).
export const ENDINGS_B_GALLERY: readonly GalleryScreen[] = [
  { id: 'end-cutbar', touchToo: true, bg: 'night', mount: (root) => screens(root, [['cutbar', 'on']], 6) },
  // Release's last notes (0.6–7.5 s) and its title (from 9 s) are never up together: a screen each.
  { id: 'end-release', touchToo: true, bg: 'day', mount: (root) => screens(root, [['slip', 'ship']], 0, 'bars') },
  { id: 'end-title', touchToo: true, bg: 'day', mount: (root) => screens(root, [['title', 'on']], 0, 'bars') },
  { id: 'end-strike', touchToo: false, bg: 'night', mount: (root) => screens(root, [['error', 'on']], 0, 'bars') },
  { id: 'end-folder', touchToo: false, bg: 'base', mount: (root) => screens(root, [['folder', 'on']], 0, 'bars') },
  {
    id: 'end-uninstall', touchToo: true, bg: 'night',
    mount: (root) => screens(root, [['rows', 'on'], ['uninstall', 'on']], ROWS * ROW_STEP + 10.6, 'none'),
  },
  { id: 'end-roster', touchToo: false, bg: 'base', mount: (root) => screens(root, [['roster', 'on'], ['slip', 'clear']], 0, 'bars') },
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

import '../ui/styles.css';
import { isLang, setLang } from '../core/i18n';
import { installDomTranslator } from '../i18n/dom';
import { GALLERY_BACKGROUNDS, GALLERY_SCREENS, isTouch, type GalleryScreen } from './uiGalleryFixtures';

// The UI gallery (dev only, uigallery.html): one screen of the game drawn from fixtures over a still, with no WebGL.
//   uigallery.html?screen=<id>&touch=0|1   one screen; touch=1 is touch mode, as main.ts sets it on <html>
//   uigallery.html?screen=index            links to every screen, in both modes where it has both
//   …&lang=<code> (zh-Hant, ja, de…)        the screen in that language (the fixtures are English: the page translator
//                                          and the screens' own tr turn them, as in the game)
// Once the screen is up, the fonts are in, two frames have passed and every fade has been run to its end, it logs
// `UISHOT ready <id>` (an unknown id or a throw logs `UISHOT failed <id> <why>`), and scripts/ui-shots.mjs takes the
// picture. It reads and writes no storage.

/** What scripts/ui-shots.mjs reads off the index page: each screen's id and the modes it is shot in. */
export interface GalleryEntry {
  id: string;
  touchToo: boolean;
  touchOnly: boolean;
}

declare global {
  interface Window {
    __uiGallery?: GalleryEntry[];
  }
}

const params = new URLSearchParams(location.search);
const id = params.get('screen') ?? 'index';
const app = document.getElementById('app')!;
const ui = document.getElementById('ui')!;

/** Touch mode on <html>, as main.ts's showTouch keeps it; each screen's classes read it from there (fixtures isTouch). */
document.documentElement.classList.toggle('touch-input', params.get('touch') === '1');

const frame = (): Promise<void> => new Promise((done) => requestAnimationFrame(() => done()));

/** Every CSS animation and transition at its resting look: a fade (the pause menu waits 0.12 s, then fades in) is run
 *  to its end, and a loop (the rotate gate's phone) is held at its start, so a picture never catches one midway. */
function settle(): void {
  for (const a of document.getAnimations()) {
    if (Number.isFinite(a.effect?.getComputedTiming().iterations ?? 1)) a.finish();
    else {
      a.pause();
      a.currentTime = 0;
    }
  }
}

/** Every font face the sheet declares, loaded before anything is drawn, so no pane is fitted in a fallback face. */
async function loadFonts(): Promise<void> {
  const faces: FontFace[] = [];
  document.fonts.forEach((f) => faces.push(f));
  await Promise.allSettled(faces.map((f) => f.load()));
}

/** The still behind the screen, decoded before the picture. */
async function showBackground(screen: GalleryScreen): Promise<void> {
  const img = Object.assign(document.createElement('img'), { className: 'gallery-bg', alt: '', src: GALLERY_BACKGROUNDS[screen.bg] });
  app.append(img);
  await img.decode().catch(() => console.warn(`[gallery] the still ${img.src} did not load`));
}

/** The index: a link to each screen, and to its touch-mode picture where it has one. */
function showIndex(): void {
  const list = Object.assign(document.createElement('div'), { className: 'gallery-index' });
  list.append(Object.assign(document.createElement('h1'), { textContent: 'UNSUPERVISED · UI gallery' }));
  const ul = list.appendChild(document.createElement('ul'));
  for (const s of GALLERY_SCREENS) {
    const li = ul.appendChild(document.createElement('li'));
    const link = (text: string, touch: boolean): HTMLAnchorElement =>
      Object.assign(document.createElement('a'), { textContent: text, href: `?screen=${encodeURIComponent(s.id)}&touch=${touch ? 1 : 0}` });
    if (s.touchOnly) li.append(link(s.id, true), ' (touch only)');
    else {
      li.append(link(s.id, false));
      if (s.touchToo) li.append(' · ', link('touch', true));
    }
  }
  document.body.append(list);
  window.__uiGallery = GALLERY_SCREENS.map((s) => ({ id: s.id, touchToo: s.touchToo, touchOnly: s.touchOnly === true }));
}

async function main(): Promise<void> {
  if (id === 'index') {
    showIndex();
  } else {
    const screen = GALLERY_SCREENS.find((s) => s.id === id);
    if (!screen) {
      console.error(`UISHOT failed ${id} no such screen (see ?screen=index)`);
      return;
    }
    if (screen.touchOnly && !isTouch(document)) console.warn(`[gallery] ${id} is a touch screen: add &touch=1`);
    const lang = params.get('lang');
    if (isLang(lang) && lang !== 'en') {
      await setLang(lang);
      installDomTranslator(document);
    }
    await Promise.all([showBackground(screen), loadFonts()]);
    screen.mount(ui, document);
  }
  await document.fonts.ready;
  await frame();
  await frame();
  settle();
  await frame();
  console.log(`UISHOT ready ${id}`);
}

main().catch((e: unknown) => console.error(`UISHOT failed ${id} ${e instanceof Error ? e.stack ?? e.message : String(e)}`));

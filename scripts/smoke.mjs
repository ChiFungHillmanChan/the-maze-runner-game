#!/usr/bin/env node
// The browser smoke (dev only): it plays the real game page in headless Chrome. Usage:
//   node scripts/smoke.mjs --out <dir> [--port 5187] [--only <step,step>] [--yield-to <name>] [--chrome <path>] [--repl <dir>] [--lang zh-Hant]
//   node scripts/smoke.mjs --out <dir> --built [--port 5187] [--yield-to <name>] [--chrome <path>]
//
// Starts its own dev server on the port (it refuses one that is taken, and the ports of other sessions), opens headless
// Chrome on a fresh temporary profile (removed after), and drives the game's front page over the DevTools protocol:
// keys and clicks go in through Input.dispatchKeyEvent and Input.dispatchMouseEvent, state is read through
// Runtime.evaluate (the dev server's `window.game`), every console error and uncaught exception is kept, and pictures
// are taken with Page.captureScreenshot: <dir>/NN-what.png at 1512x945, and for the UI's screens <dir>/NN-what-568.png
// at 568x320 as well. It writes <dir>/smoke.json: each step's result, the errors, the layout leads and the words seen.
//
// The steps (--only takes any of them; each loads the page itself, so each runs alone): boot (the content notice, the
// title, and its look after four tests: `Test #004` and Release's sticker), newgame (the first-start card, Who are
// you?, `Test #001 started.` on black, the 12:00 wake in your room, the HUD), door (Rook by your door, his two answers, the
// card to the button), board (the duty board read, and the Today
// card after it), captions (the dev's lunch caption at 12:30 and dusk caption at 18:00, each with its glyph), build (a
// day that earns a patch, and the 21:00 build's patch slip), climb (Kit's route up, a walk on the top, down again, and
// the ladder's first fix), lift (Bram's axe, the chain cut, the ride down), cut (a walk in `_cut/`, a bed's plate and
// sleep talk), call (a name learned at a bedside and called with the ring), grey (out through the pink stretch at 03:00
// and home through it), endings (one ending card of each group: Up, Down, Out, Stay, Dev) and book (the endings book's
// map page and an ending's page).
//
// It plays in save slot 3 only, and never reads, writes or clears slots 1 and 2. Every step starts from a New Game and
// reaches what it shows by the game's own triggers; where it moves the clock (the debug keys' jump, the time scale) or
// puts the player somewhere by hand it says so in its result (`shortcuts`). The title and book checks seed the endings
// book and test record. The duty board check starts a quick replay. Node only, no dependencies.
//
// Two things stand in for the browser. Headless Chrome refuses the pointer lock, so the page gets a stand-in that
// follows Chrome's rules (see pageHelpers): the browser's own grant is the one thing this cannot test. And the 568x320
// pictures are taken with the page switched to touch mode by its own first-touch listener, as a phone has it.
//
// --repl <dir> (for writing new steps): boots the page, then runs each `<name>.js` dropped in <dir> as an async
// function body with `S` (the session below) and `G` (the player's hands) in scope, writing what it returns to `<name>.out`; `quit.js` ends it.
//
// --yield-to <name>: gives way to a program of that name (pgrep, by program name), such as a game the machine's owner
// is playing: it does not start while one runs, and stops before its next step when one comes up; those steps are 'not
// reached'. The name is a pattern, and this process's own command line holds it: written as '[g]ame' it matches the
// program 'game' and not this command line, for a session that looks for the game in full command lines.
//
// --lang <code> (en, zh-Hant, ja, de…: src/core/i18n.ts LANGS): every page load starts with that language in the settings, so the steps play and their
// pictures show the game in it (the English checks of words may then fail: the pictures are the point). It writes
// <dir>/i18n-misses.json too: the text a dev build met in English with no translation (src/core/i18n misses).
//
// --built (after `npm run build`): the boot check of the production build. It serves dist with `vite preview` on the
// port and plays one step, `built`, in place of the thirteen: a first visit's notice and title, New Game in slot 3 (the
// first-start card, Who are you?), the black's first line, 12:00 on day 1, a walk, the journal, and an Export. A build
// has no `window.game`, so that step plays and reads by the page alone (its DOM, keys, the mouse). Every request is kept
// too: the step fails on one that failed, and names the script files the page fetched.
//
// Exits 0 when every step asked for was played with no error kept and no problem found, 1 otherwise, 2 for a bad
// command line, 3 when it gave way before it started.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** Other sessions' ports: never used. */
const NOT_OURS = [5391, 5197, 5198, 5199];
const USAGE = 'usage: node scripts/smoke.mjs --out <dir> [--port 5187] [--only <step,step>] [--yield-to <name>] [--chrome <path>] [--repl <dir>] [--lang zh-Hant]\n       node scripts/smoke.mjs --out <dir> --built [--port 5187] [--yield-to <name>] [--chrome <path>]';
/** The two sizes: the desktop's, and a small phone held sideways. */
const BIG = { w: 1512, h: 945 };
const SMALL = { w: 568, h: 320 };
/** The save slot the smoke plays in. Slots 1 and 2 are never touched. */
const SLOT = 3;
const KEYS = {
  endings: 'shiftwall.endings.v2', notice: 'shiftwall.notice.v1', graphics: 'shiftwall.graphics.v1',
  slot: `shiftwall.save.v2.slot${SLOT}`, marks: `shiftwall.marks.v2.slot${SLOT}`,
  // What survives a Reinstall besides the book (src/core/keep KEEP_KEYS): cleared with the book by every fresh load.
  names: 'shiftwall.names.v1', room: 'shiftwall.room.v1', test: 'shiftwall.test.v1', played: 'shiftwall.played.v1',
  // A build under way when the page went (src/game/buildGuard BUILDING_KEY): a Continue of that run opens broken.
  building: 'shiftwall.building.v1',
  routes: 'shiftwall.routes.v1',
};
/** The player's settings: --lang seeds its language. */
const SETTINGS_KEY = 'shiftwall.settings.v1';
const KEPT_CLEAR = { [KEYS.names]: null, [KEYS.room]: null, [KEYS.test]: null, [KEYS.played]: null, [KEYS.building]: null, [KEYS.routes]: null };

function usage(problem) {
  console.error(`smoke: ${problem}\n${USAGE}`);
  process.exit(2);
}

function parseArgs(argv) {
  const o = {
    out: null, port: 5187, only: null, repl: null, yieldTo: null, built: false, lang: null,
    chrome: process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const value = () => {
      const v = argv[++i];
      if (v === undefined || v.startsWith('--')) usage(`${flag} needs a value`);
      return v;
    };
    switch (flag) {
      case '--out': o.out = resolve(value()); break;
      case '--port': o.port = Number(value()); break;
      case '--only': o.only = value().split(',').map((s) => s.trim()).filter(Boolean); break;
      case '--chrome': o.chrome = value(); break;
      case '--repl': o.repl = resolve(value()); break;
      case '--yield-to': o.yieldTo = value(); break;
      case '--built': o.built = true; break;
      case '--lang': o.lang = value(); break;
      case '-h': case '--help': console.log(USAGE); process.exit(0); break;
      default: usage(`unknown option '${flag}'`);
    }
  }
  if (!o.out) usage('--out <dir> is needed');
  if (o.lang !== null && !['en', 'zh-Hant', 'zh-Hans', 'ja', 'ko', 'es', 'pt-BR', 'fr', 'de', 'ru', 'th', 'tr', 'pl'].includes(o.lang)) usage('--lang is a code of src/core/i18n.ts LANGS');
  if (!Number.isInteger(o.port) || o.port < 1 || o.port > 65535) usage('--port must be a port number');
  if (NOT_OURS.includes(o.port)) usage(`port ${o.port} belongs to another session`);
  if (!existsSync(o.chrome)) usage(`no Chrome at ${o.chrome} (set --chrome or CHROME)`);
  if (o.built && (o.only || o.repl)) usage('--built plays its one step: it takes no --only and no --repl');
  if (o.built && !existsSync(join(ROOT, 'dist', 'index.html'))) usage('--built serves dist: run npm run build first');
  if (!o.built && o.only?.includes('built')) usage("the step 'built' plays the production build: use --built");
  return o;
}

const opts = parseArgs(process.argv.slice(2));
const base = `http://localhost:${opts.port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Whether the program the smoke gives way to (--yield-to) runs now. */
const mustYield = () => opts.yieldTo !== null && spawnSync('pgrep', ['-il', opts.yieldTo]).status === 0;

// --- What is running, for the cleanup -----------------------------------------------------------------------------

const live = { server: null, chrome: null, profile: null, downloads: null };
function cleanup() {
  if (live.chrome && live.chrome.exitCode === null) live.chrome.kill('SIGKILL');
  if (live.server && live.server.exitCode === null) live.server.kill('SIGTERM');
  if (live.profile) rmSync(live.profile, { recursive: true, force: true });
  if (live.downloads) rmSync(live.downloads, { recursive: true, force: true });
  live.chrome = live.server = live.profile = live.downloads = null;
}
process.on('exit', cleanup);
process.on('SIGINT', () => process.exit(130));
process.on('SIGTERM', () => process.exit(143));

/** The last lines a process wrote, for a failure's report. */
function tail(max) {
  const lines = [];
  return {
    push(text) {
      for (const line of String(text).split('\n')) if (line.trim()) lines.push(line);
      if (lines.length > max) lines.splice(0, lines.length - max);
    },
    get text() {
      return lines.join('\n');
    },
  };
}

// --- The dev server (scripts/ui-shots.mjs's) ------------------------------------------------------------------------

async function answers(path = '/') {
  try {
    const r = await fetch(`${base}${path}`, { signal: AbortSignal.timeout(3000) });
    return r.ok ? r : null;
  } catch {
    return null;
  }
}

/** Our own dev server on the port, started here and stopped by the cleanup; a port already answering is refused. */
async function startServer() {
  if (await answers()) {
    console.error(`smoke: something already answers on port ${opts.port}; this script starts its own server`);
    process.exit(1);
  }
  const log = tail(20);
  // Vite through its own API, in a process of ours (so the cleanup stops the server itself), with no file watcher and no
  // hot reload: another session editing a file in this tree must never reload the page in the middle of a play.
  const script = `import { createServer } from 'vite';
const s = await createServer({ root: ${JSON.stringify(ROOT)}, server: { port: ${opts.port}, strictPort: true, hmr: false, watch: null } });
await s.listen();`;
  // --built: dist as it is, served by `vite preview --port <port> --strictPort` (Vite's own command, without npx).
  const args = opts.built
    ? [join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--port', String(opts.port), '--strictPort']
    : ['--input-type=module', '-e', script];
  const server = spawn(process.execPath, args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  live.server = server;
  server.stdout.on('data', (d) => log.push(d));
  server.stderr.on('data', (d) => log.push(d));
  for (let i = 0; i < 120 && server.exitCode === null; i++) {
    if (await answers('/index.html')) return;
    await sleep(500);
  }
  console.error(`smoke: the ${opts.built ? 'preview' : 'dev'} server did not start on ${opts.port}:\n${log.text}`);
  process.exit(1);
}

// --- Chrome and the DevTools protocol (scripts/shots.mjs's plumbing) ------------------------------------------------

/** A DevTools connection: send(method, params, sessionId) answers with the result; on(fn) hears every event. */
function devtools(ws) {
  let next = 0;
  const pending = new Map();
  const listeners = [];
  ws.addEventListener('message', (e) => {
    const msg = JSON.parse(String(e.data));
    if (msg.id === undefined) {
      for (const fn of listeners) fn(msg);
      return;
    }
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    if (msg.error) p.reject(new Error(`${p.method}: ${msg.error.message}`));
    else p.resolve(msg.result);
  });
  ws.addEventListener('close', () => {
    for (const p of pending.values()) p.reject(new Error('the DevTools connection closed'));
    pending.clear();
  });
  return {
    send(method, params = {}, sessionId) {
      const id = ++next;
      ws.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
      return new Promise((ok, no) => pending.set(id, { resolve: ok, reject: no, method }));
    },
    on(fn) {
      listeners.push(fn);
    },
  };
}

/** Chrome headless on a fresh profile, and the browser's DevTools socket, read from the profile's DevToolsActivePort. */
async function launchChrome(log) {
  const profile = mkdtempSync(join(tmpdir(), 'forgotten-smoke-'));
  live.profile = profile;
  const chrome = spawn(opts.chrome, [
    '--headless=new', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check',
    ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []), '--enable-gpu',
    '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows',
    '--mute-audio', '--hide-scrollbars', `--window-size=${BIG.w},${BIG.h}`, '--force-device-scale-factor=1', 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  live.chrome = chrome;
  chrome.stderr.on('data', (d) => log.push(d));
  const portFile = join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 120; i++) {
    if (chrome.exitCode !== null) throw new Error(`Chrome exited (${chrome.exitCode}) before it opened DevTools`);
    const lines = existsSync(portFile) ? readFileSync(portFile, 'utf8').split('\n') : [];
    if (lines.length >= 2 && lines[1].startsWith('/')) {
      const ws = new WebSocket(`ws://127.0.0.1:${lines[0].trim()}${lines[1].trim()}`);
      await new Promise((ok, no) => {
        ws.addEventListener('open', ok, { once: true });
        ws.addEventListener('error', () => no(new Error('could not connect to Chrome\'s DevTools')), { once: true });
      });
      return { chrome, ws, profile };
    }
    await sleep(500);
  }
  throw new Error('Chrome did not open DevTools within 60 s');
}

/** Closes Chrome (asking first, then killing it) and removes its profile. */
async function closeChrome(c, chrome, profile) {
  if (c) await Promise.race([c.send('Browser.close').catch(() => {}), sleep(3000)]);
  for (let i = 0; i < 50 && chrome.exitCode === null; i++) await sleep(100);
  if (chrome.exitCode === null) chrome.kill('SIGKILL');
  for (let i = 0; i < 50 && chrome.exitCode === null; i++) await sleep(100);
  rmSync(profile, { recursive: true, force: true });
  live.chrome = live.profile = null;
}

// --- The page's own helpers, there before any of its scripts ---------------------------------------------------------

/**
 * Runs in the page before its scripts, on every load: seeds storage once per `tag` (never a key of slot 1 or 2), and
 * keeps every piece of text the page ever shows (`__smoke.seen`), so a toast or a subtitle that came and went between
 * two pictures is still read for placeholders and banned words.
 */
function pageHelpers(seed, tag) {
  return `(() => {
  const seed = ${JSON.stringify(seed)}, tag = ${JSON.stringify(tag)};
  try {
    if (localStorage.getItem('smoke.seeded') !== tag) {
      for (const [k, v] of Object.entries(seed)) { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); }
      localStorage.setItem('smoke.seeded', tag);
    }
  } catch {}
  // The pointer lock. Headless Chrome refuses it on macOS (WrongDocumentError: no window is in front), so the page gets
  // a stand-in with Chrome's rules: a request is granted on a user activation (a click or a key Chrome counts, which
  // CDP's input events are), or with none when the page itself gave the lock up last (exitPointerLock) and not the
  // player; Esc frees it, and that keydown never reaches the page. The browser's own grant is the one thing this
  // cannot test.
  let locked = null, byPage = false, refuse = 0;
  const tell = (type) => document.dispatchEvent(new Event(type));
  Object.defineProperty(Document.prototype, 'pointerLockElement', { configurable: true, get: () => locked });
  Element.prototype.requestPointerLock = function () {
    if (refuse > 0 || (!navigator.userActivation.isActive && !byPage)) {
      if (refuse > 0) refuse--;
      queueMicrotask(() => tell('pointerlockerror'));
      return Promise.reject(new DOMException('no user activation', 'NotAllowedError'));
    }
    locked = this;
    queueMicrotask(() => tell('pointerlockchange'));
    return Promise.resolve();
  };
  Document.prototype.exitPointerLock = function () {
    if (!locked) return;
    locked = null;
    byPage = true;
    queueMicrotask(() => tell('pointerlockchange'));
  };
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Escape' || !locked || e.repeat) return;
    locked = null;
    byPage = false;
    e.stopImmediatePropagation();
    tell('pointerlockchange');
  }, true);
  // Under the lock every press goes to the lock's element, whatever lies under the pointer: a button over the view
  // cannot be clicked until the mouse is free.
  for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'auxclick', 'contextmenu', 'wheel']) {
    window.addEventListener(type, (e) => {
      if (!locked || !e.isTrusted || e.target === locked) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      locked.dispatchEvent(new e.constructor(e.type, e));
    }, true);
  }
  const seen = new Set();
  const note = (node) => {
    const t = (node.nodeType === 3 ? node.data : node.textContent || '').trim();
    if (!t || t.length >= 600 || seen.has(t)) return;
    seen.add(t);
    try { window.__smokeSaw(t); } catch {}
  };
  const watch = () => new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'characterData') note(m.target);
      for (const n of m.addedNodes) {
        if (n.nodeType === 3) note(n);
        else if (n.nodeType === 1) { const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT); while (w.nextNode()) note(w.currentNode); }
      }
    }
  }).observe(document.documentElement, { subtree: true, childList: true, characterData: true });
  if (document.documentElement) watch(); else document.addEventListener('readystatechange', watch, { once: true });
  const shown = (el) => {
    if (!(el instanceof Element)) return false;
    for (let e = el; e; e = e.parentElement) {
      if (e.hidden) return false;
      const s = getComputedStyle(e);
      if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0) return false;
    }
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const label = (el) => (el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\\s+/).join('.') : ''));
  // The HUD's pieces: the clock chip, the Today card, the pin, the glow and duty chips, the compass, the pages count,
  // the mini map, the meters (Oil, Grip, Stirring), the bottom row, the dot, the use prompt, the gun's HUD, and the
  // touch controls but a scene's own Skip.
  const HUD = '.hud-day, .hud-objective, .hud-pin, .hud-glow, .hud-duty, .task-hud, .hud-compass, .hud-pages, .mini-map, .hud-meter, '
    + '.hud-hide, .hud-crouch, .hud-stamina, .hud-items, .crosshair, .prompt, .gun-hud > *, .touch-stick, .touch-button:not(.touch-skip)';
  window.__smoke = {
    seen,
    shown,
    get locked() { return locked !== null; },
    /** The next n requests for the pointer are refused, as a browser may after an Esc. */
    refuseLock(n) { refuse = n; },
    /** The mouse moved (dx, dy) px under the lock: a locked pointer's travel has no window to stop at. */
    look(dx, dy) { document.dispatchEvent(new MouseEvent('mousemove', { movementX: dx, movementY: dy, bubbles: true })); },
    /** Touch mode on (a first touch) or off again (a mouse press), as the page's own listeners hear them. */
    touch(on) { document.dispatchEvent(on ? new Event('touchstart', { bubbles: true }) : new PointerEvent('pointerdown', { pointerType: 'mouse', bubbles: true })); },
    /** The first shown element matching the selector, whose text (trimmed) is or holds 'text' when one is given. */
    find(sel, text, exact) {
      for (const el of document.querySelectorAll(sel)) {
        if (!shown(el)) continue;
        // In a translated page (--lang) the element's English, as the page translator keeps it, is matched too.
        const t = (el.textContent || '').trim();
        const en = (window.__i18nText?.(el) ?? t).trim();
        if (text === undefined || text === null || (exact ? t === text || en === text : t.includes(text) || en.includes(text))) return el;
      }
      return null;
    },
    /** Where to click it: the middle of its box, or null when it is not shown or something else lies over that point. */
    point(sel, text, exact) {
      const el = this.find(sel, text, exact);
      if (!el) return null;
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      const top = document.elementFromPoint(x, y);
      return { x, y, covered: !(top && (el === top || el.contains(top) || top.contains(el))), by: top ? label(top) : null };
    },
    /** The text on screen now, under #ui. */
    text() {
      const out = [];
      const w = document.createTreeWalker(document.getElementById('ui') || document.body, NodeFilter.SHOW_TEXT);
      while (w.nextNode()) { const t = w.currentNode.data.trim(); if (t && shown(w.currentNode.parentElement)) out.push(t); }
      return out;
    },
    /**
     * The HUD's pieces in sight now: each shown one that does not lie wholly under one of a scene's black bars. While
     * a scene or a movie is filmed there should be none.
     */
    hud() {
      const bars = [...document.querySelectorAll('.cutscene-bar')].filter(shown).map((b) => b.getBoundingClientRect());
      const out = [];
      for (const el of document.querySelectorAll(HUD)) {
        if (!shown(el)) continue;
        const r = el.getBoundingClientRect();
        if (bars.some((b) => r.left >= b.left - 1 && r.right <= b.right + 1 && r.top >= b.top - 1 && r.bottom <= b.bottom + 1)) continue;
        const text = (el.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 40);
        out.push(label(el) + (text ? ' "' + text + '"' : ''));
      }
      return out;
    },
    /** Whether two shown elements' boxes lie over one another (false when either is not shown). */
    over(a, b) {
      if (!shown(a) || !shown(b)) return false;
      const p = a.getBoundingClientRect(), q = b.getBoundingClientRect();
      return p.left < q.right - 1 && q.left < p.right - 1 && p.top < q.bottom - 1 && q.top < p.bottom - 1;
    },
    /**
     * Leads for text that does not fit: a shown element with text of its own that reaches past the window, or whose
     * content is wider or taller than its box while the box clips it. Leads only: the pictures decide. Under the
     * selector's first element when one is given, else under the whole UI.
     */
    layout(sel) {
      const W = innerWidth, H = innerHeight, out = [];
      for (const el of ((sel && document.querySelector(sel)) || document.getElementById('ui') || document.body).querySelectorAll('*')) {
        const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim());
        if (!own || !shown(el)) continue;
        const r = el.getBoundingClientRect(), s = getComputedStyle(el);
        const text = (el.textContent || '').trim().slice(0, 60);
        if (r.right > W + 1 || r.bottom > H + 1 || r.left < -1 || r.top < -1) {
          // Inside a pane that scrolls, text past the window is reached by scrolling it.
          let scrolls = false;
          for (let e = el.parentElement; e; e = e.parentElement) { const o = getComputedStyle(e).overflowY; if ((o === 'auto' || o === 'scroll') && e.scrollHeight > e.clientHeight) scrolls = true; }
          if (!scrolls) out.push({ why: 'past the window', el: label(el), text, box: [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)] });
        }
        const clips = s.overflowX !== 'visible' || s.overflowY !== 'visible';
        if (clips && s.overflowY !== 'auto' && s.overflowY !== 'scroll' && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)) {
          out.push({ why: 'clipped', el: label(el), text, box: [el.clientWidth, el.clientHeight, el.scrollWidth, el.scrollHeight] });
        }
      }
      return out;
    },
  };
})();`;
}

/** DOM `code` to the key event's fields, for the keys the smoke presses. */
function keyFields(code) {
  const named = {
    Escape: ['Escape', 27], Enter: ['Enter', 13], Tab: ['Tab', 9], Space: [' ', 32], Backspace: ['Backspace', 8],
    ShiftLeft: ['Shift', 16], AltLeft: ['Alt', 18], ArrowUp: ['ArrowUp', 38], ArrowDown: ['ArrowDown', 40],
  };
  if (named[code]) return { code, key: named[code][0], vk: named[code][1], text: code === 'Space' ? ' ' : code === 'Enter' ? '\r' : undefined };
  let m = /^Key([A-Z])$/.exec(code);
  if (m) return { code, key: m[1].toLowerCase(), vk: m[1].charCodeAt(0), text: m[1].toLowerCase() };
  m = /^Digit([0-9])$/.exec(code);
  if (m) return { code, key: m[1], vk: 48 + Number(m[1]), text: m[1] };
  throw new Error(`no key fields for ${code}`);
}

// --- The session -----------------------------------------------------------------------------------------------------

/** One page in Chrome, with what the smoke does to it and reads from it. */
async function openSession() {
  const chromeLog = tail(12);
  const { chrome, ws, profile } = await launchChrome(chromeLog);
  const c = devtools(ws);
  const { targetInfos } = await c.send('Target.getTargets');
  const page = targetInfos.find((t) => t.type === 'page');
  const targetId = page ? page.targetId : (await c.send('Target.createTarget', { url: 'about:blank' })).targetId;
  const { sessionId } = await c.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (method, params = {}) => c.send(method, params, sessionId);
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Log.enable');
  await send('Emulation.setFocusEmulationEnabled', { enabled: true }); // the page has the focus, as a window in front has
  const downloads = mkdtempSync(join(tmpdir(), 'forgotten-smoke-dl-'));
  live.downloads = downloads;
  await c.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads, eventsEnabled: true });

  /** Every console error, uncaught exception and failed request, with the step it came in. */
  const errors = [];
  /** The page's console lines, the last few hundred, for a failure's report. */
  const consoleLog = tail(400);
  const S = {
    c, send, chrome, profile, downloads, errors, consoleLog, step: 'boot', size: BIG, shots: [], leads: [], misses: new Set(), seedScript: null, loads: 0,
    /** Files the page downloaded, as they finish: { name, path }. */
    downloaded: [],
    /** Every text the page showed, with the step it first showed in; `sawNow` is the step's own. */
    words: new Map(), sawNow: new Set(),
    /** --built: every request the page made, by its id: { url, type, status, failed, canceled }. */
    requests: new Map(),
  };
  if (opts.built) await send('Network.enable');
  await send('Runtime.addBinding', { name: '__smokeSaw' });
  const stackOf = (st) => (st?.callFrames ?? []).slice(0, 8).map((f) => `    at ${f.functionName || '(anonymous)'} (${f.url.replace(base, '')}:${f.lineNumber + 1}:${f.columnNumber + 1})`).join('\n');
  const fileChoosers = [];
  c.on((msg) => {
    if (msg.method === 'Browser.downloadWillBegin') S.downloaded.push({ guid: msg.params.guid, name: msg.params.suggestedFilename, done: false });
    if (msg.method === 'Browser.downloadProgress' && msg.params.state === 'completed') {
      const d = S.downloaded.find((x) => x.guid === msg.params.guid);
      if (d) d.done = true;
    }
    if (msg.sessionId !== sessionId) return;
    if (msg.method === 'Runtime.bindingCalled' && msg.params.name === '__smokeSaw') {
      S.sawNow.add(msg.params.payload);
      if (!S.words.has(msg.params.payload)) S.words.set(msg.params.payload, S.step);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      errors.push({ step: S.step, kind: 'exception', text: d.exception?.description ?? d.text, stack: stackOf(d.stackTrace) });
      consoleLog.push(`EXCEPTION ${d.exception?.description ?? d.text}`);
    } else if (msg.method === 'Runtime.consoleAPICalled') {
      const text = msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ');
      consoleLog.push(`console.${msg.params.type}: ${text.slice(0, 400)}`);
      if (msg.params.type === 'error' || msg.params.type === 'assert') errors.push({ step: S.step, kind: `console.${msg.params.type}`, text, stack: stackOf(msg.params.stackTrace) });
      if (msg.params.type === 'warning') S.warnings.push({ step: S.step, text: text.slice(0, 400) });
    } else if (msg.method === 'Log.entryAdded') {
      const e = msg.params.entry;
      consoleLog.push(`log.${e.level}: ${e.text} ${e.url ?? ''}`);
      if (e.level === 'error') errors.push({ step: S.step, kind: `log.${e.source}`, text: `${e.text} ${e.url ?? ''}`.trim(), stack: stackOf(e.stackTrace) });
    } else if (msg.method === 'Network.requestWillBeSent') {
      S.requests.set(msg.params.requestId, { url: msg.params.request.url, type: msg.params.type ?? null, status: null, failed: null, canceled: false });
    } else if (msg.method === 'Network.responseReceived') {
      const r = S.requests.get(msg.params.requestId);
      if (r) Object.assign(r, { status: msg.params.response.status, type: msg.params.type ?? r.type });
    } else if (msg.method === 'Network.loadingFailed') {
      const r = S.requests.get(msg.params.requestId);
      if (r) Object.assign(r, { failed: msg.params.errorText || 'failed', canceled: msg.params.canceled === true, type: msg.params.type ?? r.type });
    } else if (msg.method === 'Inspector.targetCrashed') {
      errors.push({ step: S.step, kind: 'crash', text: 'the page crashed', stack: '' });
    } else if (msg.method === 'Page.fileChooserOpened') {
      const next = fileChoosers.shift();
      if (next) next(msg.params);
    }
  });
  S.warnings = [];

  /** Evaluates `expression` in the page and answers with its value (a promise's, awaited); throws as the page did. */
  S.eval = async (expression, gesture = false) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: gesture });
    if (r.exceptionDetails) throw new Error(`page: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text} in ${expression.slice(0, 120)}`);
    return r.result.value;
  };
  /** Polls `expression` until it is truthy, and answers with it; throws after `seconds` with `what`. */
  S.wait = async (expression, seconds = 10, what = expression) => {
    const until = Date.now() + seconds * 1000;
    for (;;) {
      const v = await S.eval(expression);
      if (v) return v;
      if (Date.now() > until) throw new Error(`waited ${seconds} s for ${what}`);
      await sleep(80);
    }
  };
  /** As wait, but answers null when the time runs out. */
  S.maybe = async (expression, seconds = 5) => {
    try {
      return await S.wait(expression, seconds);
    } catch (e) {
      if (/^waited /.test(e.message)) return null;
      throw e;
    }
  };

  let modifiers = 0;
  const MOD = { AltLeft: 1, ShiftLeft: 8 };
  S.keyDown = async (code) => {
    const k = keyFields(code);
    if (MOD[code]) modifiers |= MOD[code];
    await send('Input.dispatchKeyEvent', {
      type: k.text && !(modifiers & 1) ? 'keyDown' : 'rawKeyDown', code: k.code, key: k.key, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk, modifiers,
      ...(k.text && !(modifiers & 1) ? { text: k.text } : {}),
    });
  };
  S.keyUp = async (code) => {
    const k = keyFields(code);
    if (MOD[code]) modifiers &= ~MOD[code];
    await send('Input.dispatchKeyEvent', { type: 'keyUp', code: k.code, key: k.key, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk, modifiers });
  };
  /** A key pressed and let go, held `ms` between (a frame or two by default, so the game's poll sees it). */
  S.key = async (code, ms = 60) => {
    await S.keyDown(code);
    await sleep(ms);
    await S.keyUp(code);
    await sleep(40);
  };
  /** Letters typed, one key each. */
  S.type = async (text) => {
    for (const ch of text) await S.key(/[a-z]/i.test(ch) ? `Key${ch.toUpperCase()}` : `Digit${ch}`, 30);
  };
  S.mouseMove = (x, y) => send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' });
  /** A left click at (x, y). */
  S.click = async (x, y) => {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
    await sleep(30);
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
    await sleep(60);
  };
  /** A finger's tap at (x, y). */
  S.tap = async (x, y) => {
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await sleep(40);
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(80);
  };
  /** A finger put down at (x, y), dragged by (dx, dy) and lifted: the phone's look. */
  S.drag = async (x, y, dx, dy) => {
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 7 }] });
    const n = Math.max(2, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 25));
    for (let i = 1; i <= n; i++) {
      await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + (dx * i) / n, y: y + (dy * i) / n, id: 7 }] });
      await sleep(16);
    }
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(120);
  };
  /**
   * A click (a tap, on the phone) on the first shown element matching `sel` whose text holds `text` (or is it, with
   * `exact`). Throws when there is none, when another element lies over its middle, or when the pointer is locked: a
   * button a player could not press.
   */
  S.press = async (sel, text = null, exact = false) => {
    const what = `${sel}${text ? ` "${text}"` : ''}`;
    const at = await S.eval(`__smoke.point(${JSON.stringify(sel)}, ${JSON.stringify(text)}, ${exact})`);
    if (!at) throw new Error(`nothing shown matches ${what}`);
    if (at.covered) throw new Error(`${what} is covered by ${at.by}`);
    if (S.size === SMALL) return S.tap(at.x, at.y);
    if (await S.eval('__smoke.locked')) throw new Error(`the pointer is locked, so a click cannot reach ${what}`);
    await S.click(at.x, at.y);
  };
  S.has = (sel, text = null, exact = false) => S.eval(`!!__smoke.find(${JSON.stringify(sel)}, ${JSON.stringify(text)}, ${exact})`);
  S.text = () => S.eval('__smoke.text()');

  S.resize = async (size) => {
    S.size = size;
    await send('Emulation.setDeviceMetricsOverride', { width: size.w, height: size.h, deviceScaleFactor: 1, mobile: false, screenWidth: size.w, screenHeight: size.h });
    await sleep(350); // the resize, the layout and a held view's redraw (every 250 ms)
  };
  /** A picture at the size the page has now, and that size's layout leads, kept under the picture's name. */
  S.shot = async (name) => {
    const file = `${name}${S.size === SMALL ? '-568' : ''}.png`;
    const { data } = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(opts.out, file), Buffer.from(data, 'base64'));
    S.shots.push(file);
    if (opts.lang) for (const m of await S.eval('[...(globalThis.__i18nMisses ?? [])]').catch(() => [])) S.misses.add(m);
    const leads = await S.eval('__smoke.layout()').catch(() => []);
    for (const l of leads) S.leads.push({ shot: file, ...l });
    console.log(`  shot  ${file}${leads.length ? `  (${leads.length} layout leads)` : ''}`);
    return file;
  };
  /**
   * The small phone on or off: 568x320 in touch mode, as a phone has it (the page's own first-touch switch), then back
   * to the desktop's size and the mouse (its mouse-press switch, which asks for the pointer again if the run was playing).
   */
  S.phone = async (on) => {
    if (on) {
      await S.resize(SMALL);
      await S.eval('__smoke.touch(true)');
    } else {
      await S.eval('__smoke.touch(false)', true);
      await S.resize(BIG);
    }
    await sleep(300);
  };
  /** A UI screen: its picture at 1512x945, then at 568x320 in touch mode, then back. */
  S.both = async (name) => {
    await S.shot(name);
    await S.phone(true);
    await S.shot(name);
    await S.phone(false);
  };

  /** Loads the game's page (with `query`), `seed` put in storage before its scripts run, once for this `tag`. */
  S.load = async (query = '', seed = {}, tag = `load${++S.loads}`) => {
    // --lang: the settings hold that language before the page's scripts run (the rest of the settings default).
    if (opts.lang && !(SETTINGS_KEY in seed)) seed = { ...seed, [SETTINGS_KEY]: JSON.stringify({ language: opts.lang }) };
    for (const k of Object.keys(seed)) if (/slot[12]$/.test(k)) throw new Error(`the smoke never writes ${k}`);
    // The game reads the endings book once, at a run's start, and keeps it in memory: a book written behind a running
    // page would not be seen. So it is only ever seeded here, before the page's own scripts run, and the step says so.
    if (seed[KEYS.endings] && S.R) {
      const note = `the endings book is seeded (endings ${Object.keys(JSON.parse(seed[KEYS.endings])).join(' and ')}) in the profile's storage before the page loads, so the game reads it at its start; nothing is written to storage behind a running page`;
      if (!S.R.shortcuts.includes(note)) S.R.shortcuts.push(note);
    }
    if (S.seedScript) await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: S.seedScript });
    S.seedScript = (await send('Page.addScriptToEvaluateOnNewDocument', { source: pageHelpers(seed, tag) })).identifier;
    const nav = await send('Page.navigate', { url: `${base}/${query ? `?${query}` : ''}` });
    if (nav.errorText) throw new Error(`navigation: ${nav.errorText}`);
    await S.wait('document.readyState === "complete" && !!document.querySelector("#ui .menu") && !!window.__smoke', 60, 'the page to load');
  };
  /** The next file chooser the page opens is answered with `path`. */
  S.chooseFile = async (path, open) => {
    await send('Page.setInterceptFileChooserDialog', { enabled: true });
    const opened = new Promise((ok) => fileChoosers.push(ok));
    await open();
    const chooser = await Promise.race([opened, sleep(5000).then(() => null)]);
    if (!chooser) throw new Error('no file chooser opened');
    await send('DOM.setFileInputFiles', { files: [path], backendNodeId: chooser.backendNodeId });
    await send('Page.setInterceptFileChooserDialog', { enabled: false });
  };
  S.close = () => closeChrome(c, chrome, profile);
  await S.resize(BIG);
  return S;
}

// --- Playing: what the steps share -----------------------------------------------------------------------------------

const q = JSON.stringify;
/** An endings book holding these endings (their ids), as the browser stores it: first seen on day 3 of test 2. */
const bookOf = (...ids) => q(Object.fromEntries(ids.map((id) => [id, { firstDay: 3, times: 1, firstTest: 2 }])));
/** A clean start: the notice seen, and slot 3, its marks and the endings book as given (null: none). */
const fresh = (endings = null, more = {}) => ({ [KEYS.notice]: '1', [KEYS.endings]: endings, [KEYS.slot]: null, [KEYS.marks]: null, ...KEPT_CLEAR, ...more });
// On a first run, leaving the room brings up the Rook lesson before the daily checklist.
const firstSteps = (card) => /NOW\s*\/\s*First steps\s*\/\s*Talk to Rook/i.test(card) && !card.includes('18:00');
/** The run as the steps read it, or null while there is none (a reload). */
const STATE = `(() => { const g = window.game; if (!g) return null; const tp = g.clock.timePoint(), u = g.ui.use; return {
  day: tp.day, phase: tp.phase, t: tp.t, scene: g.cutscene.playingId, pause: g.control.pause.reason, lock: __smoke.locked, black: g.ui.blackout.active,
  status: g.run.status, talk: g.peopleSystem.talkingTo, use: u ? (u.prompt ?? (u.kind === 'talk' ? 'talk:' + u.npc : u.kind)) : null,
  x: g.player.x, z: g.player.z, yaw: g.player.yaw }; })()`;
const TALK = `(() => { const d = __smoke.find('.dialogue'); return d ? { lines: [...d.querySelectorAll('.dialogue-line')].map((e) => e.textContent.trim()), replies: [...d.querySelectorAll('.dialogue-reply')].map((e) => e.textContent.trim()) } : null; })()`;
const PLAYING = `!!window.game && game.run.status === 'playing' && __smoke.locked && !game.control.pause.reason && !game.cutscene.playingId && !game.ui.blackout.active`;
/** The build's patch slip as a player reads it, its lines joined; null while it is not up. */
const SLIP = `(() => { const s = document.querySelector('.patch-slip'); return s && __smoke.shown(s) && s.innerText.trim() ? s.innerText.trim().replace(/\\s*\\n\\s*/g, ' / ') : null; })()`;

/** The player's hands and eyes for the steps. A shortcut it takes (the clock run fast, the player put somewhere) is written into the step's result. */
function player(S) {
  let shots = 0;
  const G = {
    did: (t) => { S.R.did.push(t); console.log(`  did   ${t}`); },
    problem: (t) => { S.R.problems.push(t); console.log(`  PROBLEM  ${t}`); },
    note: (t) => { S.R.notes.push(t); console.log(`  note  ${t}`); },
    shortcut: (t) => { if (!S.R.shortcuts.includes(t)) S.R.shortcuts.push(t); },
    check: (ok, t) => { if (ok) G.did(t); else G.problem(`not so: ${t}`); return !!ok; },
    /** The next picture's name: NN-what. */
    name: (what) => `${String(++shots).padStart(2, '0')}-${what}`,
    shot: (what) => S.shot(G.name(what)),
    both: (what) => S.both(G.name(what)),
    state: () => S.eval(STATE),
    /** As state, but null while the page is between two loads. */
    peek: (expression = STATE) => S.eval(expression).catch(() => null),
    seen: (text) => [...S.sawNow].some((t) => t.includes(text)),
    /** Waits up to `seconds` for `text` to have shown this step (a line still typing as the run starts), then answers seen(). */
    seenSoon: async (text, seconds = 5) => {
      for (let i = 0; i < seconds * 10 && !G.seen(text); i++) await sleep(100);
      return G.seen(text);
    },
    use: async () => (await G.state()).use,
    talk: () => S.eval(TALK),
    /** The Today card as a player reads it, its lines joined; '(no card)' with none. */
    card: () => S.eval(`(__smoke.find('.hud-objective')?.innerText ?? '(no card)').trim().replace(/\\s*\\n\\s*/g, ' / ')`),
    /** While a scene or a movie is filmed no piece of the HUD is in sight: a check, at the size the page has now. */
    sceneHud: async (what) => {
      const s = await S.eval(`({ scene: game.cutscene.playingId, hud: __smoke.hud(), tags: [...document.querySelectorAll('.name-tags > *')].filter(__smoke.shown).map((e) => e.textContent.trim()) })`);
      const at = S.size === SMALL ? ' at 568x320' : '';
      if (!s.scene) return G.note(`${what} was over before its HUD could be read${at}`);
      G.check(s.hud.length === 0, `no HUD piece shows while ${what} plays${at}${s.hud.length ? `: in sight are ${s.hud.join(', ')}` : ''}`);
      if (s.tags.length) G.note(`name tags are up while ${what} plays${at}: ${s.tags.join(', ')}`);
    },
    /**
     * A scene's HUD check and its picture, at both sizes. Touch mode lets the pointer go, and back on the mouse the game
     * asks for it only in play, so in a scene a click on the view takes it back, as a player's would.
     */
    sceneBoth: async (what, shot) => {
      const name = G.name(shot);
      await G.sceneHud(what);
      await S.shot(name);
      const held = await S.eval('__smoke.locked');
      await S.phone(true);
      await G.sceneHud(what);
      await S.shot(name);
      await S.phone(false);
      if (held && !(await S.eval('__smoke.locked')) && (await G.peek('game.cutscene.playingId'))) {
        await S.click(BIG.w / 2, BIG.h / 2);
        if (!(await S.maybe('__smoke.locked', 2))) G.note(`after the phone picture of ${what} a click on the view did not take the pointer back`);
      }
    },

    /**
     * A button of slot 3's row on the title. Since the title's redesign the rows sit in panes: New Game's ('Start here')
     * and Load Game's (Continue, Import), so the pane is opened first from the title's list.
     */
    slot: async (name) => {
      const replay = name === 'New Game' && await S.has('button', 'New Game+', true);
      const pane = name === 'New Game' ? (replay ? 'New Game+' : 'New Game') : 'Load Game';
      const label = name === 'New Game' ? 'Start here' : name;
      const where = `(() => { const row = [...document.querySelectorAll('.menu-slot')].find((r) => __smoke.shown(r) && ((r.querySelector('.menu-slot-label') && (window.__i18nText?.(r.querySelector('.menu-slot-label')) ?? r.querySelector('.menu-slot-label').textContent)) ?? '').startsWith('Slot ${SLOT}'));
        const b = row && [...row.querySelectorAll('button')].find((b) => (window.__i18nText?.(b) ?? b.textContent).trim() === ${q(label)} && __smoke.shown(b)); if (!b) return null;
        const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`;
      // The title's list can take a moment to answer after a load: the pane is asked for again until its rows show.
      let at = null;
      for (let i = 0; i < 6 && !at; i++) {
        if (await S.eval(`!!__smoke.find('button', ${q(pane)}, true)`)) await S.press('button', pane, true);
        at = await S.maybe(where, 2);
      }
      if (!at) throw new Error(`slot ${SLOT} has no ${name} button`);
      // The pane slides in: the button is clicked where it has come to rest, and again if the click met it on its way.
      const gone = `!(${where})`;
      for (let i = 0; i < 3; i++) {
        await sleep(400);
        at = (await S.eval(where)) ?? at;
        await S.click(at.x, at.y);
        if (await S.maybe(`${gone} || !!__smoke.find('button', 'Play', true) || !!__smoke.find('button', 'Start', true)`, 3)) return;
      }
      throw new Error(`slot ${SLOT}'s ${name} did not answer three clicks`);
    },
    /**
     * New Game in slot 3 from the title: the first-start graphics card's Play (a first visit's), then the "Who are you?"
     * card (a body and a view: Man, the view as it stands, Start), then the run with the pointer held. `onCard` and
     * `onWho` are called while each card is up.
     */
    start: async (onCard = null, onWho = null) => {
      await G.slot('New Game');
      await sleep(400);
      const next = `(window.game && game.run.status === 'playing') ? 'run' : __smoke.find('button', 'Play', true) ? 'card' : __smoke.find('button', 'Start', true) ? 'who' : null`;
      let got = await S.wait(next, 180, 'the run, the first-start card or Who are you?');
      if (got === 'card') {
        if (onCard) await onCard();
        await S.press('button', 'Play', true);
        await sleep(300);
        got = await S.wait(`${next} === 'card' ? null : ${next}`, 60, 'the run or Who are you?');
      }
      if (got === 'who') {
        await S.press('button', 'Man', true);
        await sleep(200);
        if (onWho) await onWho();
        await S.press('button', 'Start', true);
      }
      const started = `!!window.game && game.run.status === 'playing' && __smoke.locked`;
      await S.wait(`(${started}) || !!__smoke.find('button', 'Resume', true)`, 180, 'the run or its resume button');
      if (await S.has('button', 'Resume', true)) await S.press('button', 'Resume', true);
      await S.wait(started, 15, 'the run, with the pointer held');
      await sleep(600);
    },
    /** Holds Space until the scene playing is skipped. */
    skip: async () => {
      for (let i = 0; i < 4 && (await S.eval('!!game.cutscene.playingId')); i++) {
        await S.keyDown('Space');
        await sleep(900);
        await S.keyUp('Space');
        await sleep(300);
      }
    },
    /** Presses the digit of the reply holding `text`. */
    reply: async (text) => {
      const t = await G.talk();
      const r = t?.replies.find((x) => x.includes(text));
      if (!r) throw new Error(`no reply "${text}" in ${q(t)}`);
      await S.key(`Digit${r[0]}`);
      await sleep(800);
    },
    /** Walks away from a talk with Esc. On a desktop that leaves the run on its pause menu (the game's own rule), and Resume takes it back. */
    leaveTalk: async () => {
      if (!(await S.eval(`game.control.pause.reason === 'talk'`))) return;
      await S.key('Escape');
      await sleep(500);
      if (await S.has('button', 'Resume', true)) await S.press('button', 'Resume', true);
      await S.wait(PLAYING, 10, 'play after the talk');
    },
    /** Answers a talk to its end, the last reply each time (the one that moves on). */
    finishTalk: async () => {
      for (let i = 0; i < 12 && (await S.eval(`game.control.pause.reason === 'talk'`)); i++) {
        const t = await G.talk();
        if (!t || !t.replies.length) break;
        await S.key(`Digit${t.replies[t.replies.length - 1][0]}`);
        await sleep(800);
      }
      await G.leaveTalk();
    },
    /** Gets to play: a scene in the way is skipped and a talk left, and each is noted. */
    settle: async (when) => {
      for (let i = 0; i < 6; i++) {
        if (await S.maybe(PLAYING, 3)) return;
        const s = await G.state();
        if (s.scene) {
          G.note(`${when}, the scene '${s.scene}' plays (skipped)`);
          await G.skip();
        } else if (s.pause === 'talk') {
          G.note(`${when}, ${s.talk} talks: ${(await G.talk())?.lines[0]}`);
          await G.finishTalk();
        }
      }
      await S.wait(PLAYING, 10, `play ${when}`);
    },
    /** The test begun as a player begins it: W held (up to 5 s) until the clock, standing since the wake, runs. */
    begin: async () => {
      const t = await S.eval('game.clock.t');
      await S.keyDown('KeyW');
      const ran = await S.maybe(`game.clock.t !== ${t}`, 5);
      await S.keyUp('KeyW');
      if (!ran) throw new Error('W did not start the test: the clock stands');
    },
    /** W held for `ms`: the metres walked. */
    walk: async (ms = 1500) => {
      const a = await G.state();
      await S.keyDown('KeyW');
      await sleep(ms);
      await S.keyUp('KeyW');
      const b = await G.state();
      return Math.hypot(b.x - a.x, b.z - a.z);
    },
    /** The view turned by (yaw, pitch) radians with the mouse's travel under the lock. */
    turn: async (yaw, pitch = 0) => {
      const rate = 0.0022 * (await S.eval('game.opts.settings.sensitivity'));
      await S.eval(`__smoke.look(${yaw / rate}, ${-pitch / rate})`);
      await sleep(120);
    },
    /** How far the view is from (yaw, pitch), in radians. */
    off: (yaw, pitch) => S.eval(`(() => { const p = game.player; const y = ${yaw} - p.yaw; return { yaw: Math.atan2(Math.sin(y), Math.cos(y)), pitch: ${pitch} - p.pitch }; })()`),
    /** Turns the view to (yaw, pitch) with the mouse's travel under the lock, a few moves until it is there. */
    lookTo: async (yaw, pitch) => {
      for (let i = 0; i < 8; i++) {
        const d = await G.off(yaw, pitch);
        if (Math.abs(d.yaw) < 0.01 && Math.abs(d.pitch) < 0.01) return true;
        await G.turn(d.yaw, d.pitch);
      }
      return false;
    },
    /** The same on the phone: a finger dragged over the view, short drags until it is there (to 0.05 rad). */
    dragTo: async (yaw, pitch) => {
      const RATE = 0.0035, most = 90; // radians a pixel as the game's touch look has it, and a drag's longest side
      for (let i = 0; i < 16; i++) {
        const d = await G.off(yaw, pitch);
        if (Math.abs(d.yaw) < 0.05 && Math.abs(d.pitch) < 0.05) return true;
        const px = (v) => Math.max(-most, Math.min(most, v / RATE));
        await S.drag(330, 160, px(d.yaw), -px(d.pitch));
      }
      return false;
    },
    /** The wheel turned one notch (down for a positive `dir`) where the pointer is: under the lock it goes to the view. */
    wheel: async (dir = 1) => {
      await S.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: BIG.w / 2, y: BIG.h / 2, deltaX: 0, deltaY: 120 * Math.sign(dir) });
      await sleep(260);
    },
    /** Puts the player `d` metres from (x, z), looking at it. */
    stand: async (x, z, d = 1.3, pitch = 0, side = 0) => {
      G.shortcut('the player is put next to a person or a thing instead of walking there');
      await S.eval(`(() => { const p = game.player; p.x = ${x} + ${d * Math.cos(side)}; p.z = ${z} + ${d * Math.sin(side)}; p.yaw = Math.atan2(${x} - p.x, -(${z} - p.z)); p.pitch = ${pitch}; })()`);
      await sleep(500);
    },
    /** Stands by the spot `where()` gives, from whichever side offers the use `want` (nobody nearer under the dot, no wall between). */
    reach: async (where, want, d = 1.1, pitch = 0) => {
      let use = null;
      for (let i = 0; i < 8; i++) {
        const at = await where();
        if (!at) throw new Error(`nothing to stand by for "${want}"`);
        await G.stand(at.x, at.z, d, pitch, (i * Math.PI) / 4);
        use = await G.use();
        if (use === want) return;
      }
      throw new Error(`the use "${want}" is not offered there: it is ${use}`);
    },
    /** At the Button (S20), 1.3 m out and 0.7 m aside, turned to it: the figure (third person) does not stand in front of it. */
    atButton: async () => {
      await S.eval(`(async () => { const p = await import('/src/story/setPieces.ts'); const s = p.pieceSites(game.world).find((x) => x.id === 'button');
        const x = s.x + Math.sin(s.yaw) * 1.3 + Math.cos(s.yaw) * 0.7, z = s.z - Math.cos(s.yaw) * 1.3 + Math.sin(s.yaw) * 0.7;
        Object.assign(game.player, { x, z, yaw: Math.atan2(s.x - x, -(s.z - z)), pitch: -0.35 }); })()`);
      await S.wait(`game.ui.use && game.ui.use.use === 'pieceButton'`, 8, 'Press the button');
      await sleep(1500);
    },
    person: (id) => S.eval(`game.peopleSystem.poses.find((p) => p.id === ${q(id)} && p.onStage) ?? null`),
    /** Next to a person, facing them, and E: their talk. */
    talkTo: async (id) => {
      await G.reach(() => G.person(id), `talk:${id}`);
      await S.key('KeyE');
      await S.wait(`!!__smoke.find('.dialogue')`, 5, `${id}'s talk`);
      await sleep(300);
    },
    /** Runs the clock at `scale` until `cond`, then at its own pace again. */
    clock: async (cond, scale = 60, seconds = 120) => {
      G.shortcut("the clock is run fast through the waits (game.timeScale, the lever the debug keys' time-lapse pulls)");
      await S.eval(`game.timeScale = ${scale}`);
      try {
        await S.wait(cond, seconds);
      } finally {
        await S.eval('window.game && (game.timeScale = 1)').catch(() => {});
      }
    },
    /** The clock put at `hhmm` on `day`, as the debug keys' jump does (game.clock.jumpTo): what it passes is the game's catch-ups'. */
    jump: async (day, hhmm) => {
      G.shortcut("the clock is jumped (game.clock.jumpTo, the debug keys' jump) where the step would wait out hours");
      await S.eval(`(async () => { const h = await import('/src/core/hours.ts'); game.clock.jumpTo(h.tpAt(${day}, ${q(hhmm)})); })()`);
      await sleep(400);
    },
    /**
     * The night slept away to day `day`'s morning, a dawn at a time, as the bedroll's sleep has it: each night's end is
     * jumped to and its dawn crossed by the clock (the dawn's work and save), then the dawn's end.
     */
    sleepTo: async (day) => {
      G.shortcut("the nights are slept through by jumping the clock to each night's last moment, so the dawn itself is the game's");
      for (let guard = 0; (await S.eval('game.clock.day')) < day; guard++) {
        if (guard > 2 * day + 4) throw new Error(`the clock never reached day ${day}`);
        const d = await S.eval('game.clock.day');
        await S.eval(`(async () => { const c = await import('/src/core/clock.ts'); game.clock.jumpTo({ day: ${d}, phase: 'night', t: c.PHASE_LENGTH.night - 0.05 }); })()`);
        await G.past(`game.clock.timePoint().phase === 'dawn' || game.clock.day > ${d}`, `night ${d}'s dawn`);
        await S.eval(`(async () => { const c = await import('/src/core/clock.ts'); if (game.clock.timePoint().phase === 'dawn') game.clock.jumpTo({ day: ${d}, phase: 'dawn', t: c.PHASE_LENGTH.dawn - 0.05 }); })()`);
        await G.past(`game.clock.day > ${d}`, `day ${d + 1}`);
        await G.settle(`on day ${d + 1}'s morning`);
      }
    },
    /** Plays on until `cond` (a scene in the way skipped, a talk answered to its end), up to a minute. */
    past: async (cond, what) => {
      for (const until = Date.now() + 60_000; Date.now() < until;) {
        if (await G.peek(`!!window.game && (${cond})`)) return;
        const s = await G.peek();
        if (s?.scene) await G.skip();
        else if (s?.pause === 'talk') await G.finishTalk();
        else await sleep(250);
      }
      throw new Error(`played a minute and never reached ${what}`);
    },
    /** The use offered now: its id (a story use's `use`), else its kind; null with none. */
    useId: () => S.eval(`(() => { const u = game.ui.use; return u ? (u.use ?? u.kind) : null; })()`),
    /** Put at `from` facing `at`, the use there waited for (`want`, or any), and E: what was offered. */
    useAt: async (at, from, want = null) => {
      G.shortcut('the player is put next to a thing instead of walking there, facing it, and presses E');
      await S.eval(`(() => { const p = game.player; p.x = ${from.x}; p.z = ${from.z}; p.yaw = ${at.x === from.x && at.z === from.z ? 'p.yaw' : `Math.atan2(${at.x - from.x}, -(${at.z - from.z}))`}; p.pitch = 0; })()`);
      const ok = `(() => { const u = game.ui.use, id = u ? (u.use ?? u.kind) : null; return ${want ? `id === ${q(want)}` : 'id !== null'} ? id : null; })()`;
      const got = await S.maybe(ok, 5);
      if (!got) throw new Error(`no ${want ?? 'use'} offered at (${at.x.toFixed(1)}, ${at.z.toFixed(1)}): ${await G.useId()}`);
      await S.key('KeyE');
      await sleep(450);
      return got;
    },
    /** Where the steps go in the base, from the game's own source. */
    spots: () => S.eval(`(async () => { const b = await import('/src/core/baseLayout.ts'), l = await import('/src/story/beats/lift.ts'), m = await import('/src/story/lift.ts');
      const board = b.BASE_PROPS.find((p) => p.kind === 'board'), shop = b.BASE_PROPS.find((p) => p.kind === 'workshop');
      return { axe: l.AXE_SPOT, chain: m.CHAIN_AT, lift: m.LIFT_SPOT, strikes: m.LIFT.strikes, wake: b.ROOM_WAKE,
        board: b.toWorld(board, 0, board.d / 2), boardFrom: b.toWorld(board, 0, board.d / 2 + 1), shop: { x: shop.x, z: shop.z } }; })()`),
    /** Back in your room, by the bed you wake in. */
    home: async () => {
      const w = (await G.spots()).wake;
      G.shortcut('the player is put back in their room before a build, instead of walking home');
      await S.eval(`Object.assign(game.player, { x: ${w.x}, z: ${w.z}, yaw: ${w.yaw}, pitch: 0 })`);
      await sleep(300);
    },
    /** In the maze, in vault 2's cell (out of the base, as a day spent out is). */
    outside: async () => {
      G.shortcut('the player is put out in the maze (vault 2\'s cell) for the hours jumped past');
      await S.eval(`(async () => { const g = await import('/src/core/grid.ts'); const c = g.cellCenter(game.world.vaults[1].cell); Object.assign(game.player, { x: c.x, z: c.z }); })()`);
      await sleep(300);
    },
    /** Bram's axe from its block (once). */
    axe: async () => {
      if (await S.eval(`game.story.lift.axes.includes('bram')`)) return;
      const P = await G.spots();
      await G.useAt(P.axe, { x: P.axe.x, z: P.axe.z + 1 }, 'axeTake');
    },
    /** `n` strikes at the lift's chain, the axe in hand. */
    strike: async (n) => {
      const P = await G.spots();
      for (let i = 0; i < n && (await S.eval(`game.story.lift.chain !== 'none'`)); i++) await G.useAt(P.chain, { x: P.chain.x, z: P.chain.z + 1 }, 'chainCut');
    },
    /** You are in `_cut/`. */
    below: () => S.eval(`(async () => (await import('/src/story/burrow.ts')).isBelow(game.player.x, game.player.z))()`),
    /** Where `owner`'s bed is in `_cut/` (its spot), or null. */
    bedOf: (owner) => S.eval(`(async () => { const c = await import('/src/story/cutBeds.ts'); const b = c.bedsOf(game.story.husks.extra).find((b) => b.owner === ${q(owner)}); return b ? { x: b.spot.x, z: b.spot.z } : null; })()`),
    /**
     * Down to `_cut/` as §8.2 has it: the car waited for at the top (it runs on play's seconds), Bram's axe, five strikes
     * at the chain, into the car and its button; the ride (its cut and scene) to the bottom. With `pictures`, the axe in
     * hand, the cut chain and the ride.
     */
    down: async (pictures = false) => {
      const P = await G.spots();
      await S.wait(`game.lift.run.motion.at === 'top' && game.lift.run.motion.queue.length === 0`, 90, 'the lift car at the top');
      await G.axe();
      G.check(await S.eval(`game.story.lift.axes.includes('bram')`), "Bram's axe is taken from its block");
      if (pictures) await G.both('axe');
      await G.strike(P.strikes);
      if (!G.check(await S.eval(`game.story.lift.chain === 'none'`), `${P.strikes} strikes cut the lift's chain (${await S.eval('game.story.lift.chain')})`)) throw new Error('the chain stands');
      if (pictures) await G.both('chain-cut');
      await G.useAt(P.lift, P.lift, 'liftDown');
      let ride = false;
      for (const until = Date.now() + 120_000; Date.now() < until;) {
        const s = await G.peek(`(async () => ({ below: (await import('/src/story/burrow.ts')).isBelow(game.player.x, game.player.z), scene: game.cutscene.playingId, black: game.ui.blackout.active, lock: __smoke.locked }))()`);
        if (s && s.scene && pictures && !ride) { ride = true; await sleep(1500); await G.sceneBoth(`the ride down (${s.scene})`, 'ride-down'); }
        if (s && s.scene) { await G.skip(); continue; }
        if (s && s.below && !s.black) break;
        await sleep(300);
      }
      await G.settle('at the bottom');
      if (!G.check(await G.below(), 'the car rides down, and you are in _cut/')) throw new Error('not below');
    },
    /**
     * Out through the pink stretch at 03:00 on night 1 (§12.3): the clock jumped there with you out in the maze, then put
     * in the stretch's middle cell facing out, and W held until you are off the grid on the grey.
     */
    out: async () => {
      await G.outside();
      await G.jump(1, '20:30');
      await G.jump(1, '03:01');
      await G.settle('at 03:00');
      const s = await S.eval(`(async () => { const w = await import('/src/story/worldEdits.ts'), g = await import('/src/core/grid.ts');
        const pink = w.pinkStretch(game.world, game.worldSys.pinkZone()), s = pink[pink.length >> 1], [ux, uz] = g.SIDE_UNIT[s.side], c = g.cellCenter(s.cell);
        Object.assign(game.player, { x: c.x, z: c.z, yaw: Math.atan2(ux, -uz), pitch: 0 }); return { cell: s.cell, side: s.side, n: pink.length }; })()`);
      G.shortcut('to go out, the player is put in the pink stretch\'s middle cell facing its wall, and walks out from there');
      await S.keyDown('KeyW');
      const out = await S.maybe('game.grey.inside', 20);
      await S.keyUp('KeyW');
      if (!G.check(out, `at 03:00 the pink stretch (${s.n} wall sides; cell ${s.cell} ${s.side}) lets you walk out onto the grey`)) throw new Error('not out on the grey');
      await sleep(600);
    },
    /** The journal's tab now. */
    tab: () => S.eval(`document.querySelector('.journal-tab.active:not(.journal-tool)')?.textContent.trim() ?? null`),
    /**
     * Watches for an ending's card: a scene in the way skipped, the black let go, and after a Reinstall ending the special
     * credits (ui/creditsRoll) let roll, pictured (`credits`, its picture's name) and their Continue pressed. The card's
     * title, or null.
     */
    endingCard: async (seconds = 180, credits = null) => {
      let rolled = false;
      for (const until = Date.now() + seconds * 1000; Date.now() < until;) {
        const s = await G.peek(`(() => { const t = __smoke.find('.ending-card-title'); return { card: t ? t.textContent.trim() : null, scene: !!window.game && !!game.cutscene.playingId, credits: !!__smoke.find('.credits-next') }; })()`);
        if (s?.card) return s.card;
        if (s?.credits && !rolled) {
          rolled = true;
          await sleep(4000); // the roll goes up the screen
          G.did(`the special credits roll first: ${(await S.eval(`(__smoke.find('.credits-roll')?.innerText ?? '').trim().replace(/\\s*\\n\\s*/g, ' / ')`)).slice(0, 220)}`);
          if (credits) await G.both(credits);
          await S.press('.credits-next');
          continue;
        }
        if (s?.scene) await G.skip();
        await sleep(300);
      }
      return null;
    },
  };
  return G;
}

// --- The steps -------------------------------------------------------------------------------------------------------

/** Each step loads the page itself with the storage it needs, so any of them runs alone (--only). */
function steps(S, G) {
  const stored = (key) => S.eval(`localStorage.getItem(${q(key)})`);
  const walks = async (what) => {
    const m = await G.walk();
    return G.check(m > 2, `${what} (W walked ${m.toFixed(1)} m in 1.5 s)`);
  };
  /** BS-10: each dot of a menu's controls hint is tied to the control before it, so no line of the hint starts with one. */
  const hint = async (where) => {
    const h = await S.eval(`(() => { const e = __smoke.find('.menu-controls'), node = e && [...e.childNodes].find((n) => n.nodeType === 3); if (!node) return null;
      const t = node.data, r = document.createRange(), box = (i) => { r.setStart(node, i); r.setEnd(node, i + 1); return r.getBoundingClientRect(); };
      let dots = 0, loose = 0, lead = 0;
      for (let i = 1; i < t.length; i++) {
        if (t[i] !== '·') continue;
        dots++;
        if (t[i - 1] !== '\\u00A0') loose++;
        let j = i - 1;
        while (j > 0 && /\\s/.test(t[j])) j--;
        if (box(i).top > box(j).top + 2) lead++;
      }
      return { text: t.replace(/\\s+/g, ' '), dots, loose, lead, lines: Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)) }; })()`);
    G.check(!!h && h.dots > 0 && h.loose === 0 && h.lead === 0, h ? `${where} no line of the controls hint starts with a dot: ${h.dots} dots, each tied to the control before it, on ${h.lines} line${h.lines === 1 ? '' : 's'} (${h.text})` : `${where} the controls hint shows`);
  };
  return {
    /**
     * 1. The content notice first, Continue brings the title and its name; then, with a test record of four runs whose
     * last was Release, the title's look: the "v1.0" sticker on the logo and `Test #004` at the bottom right.
     */
    boot: async () => {
      await S.load('', { [KEYS.notice]: null, [KEYS.endings]: null, [KEYS.slot]: null, [KEYS.marks]: null, ...KEPT_CLEAR });
      G.check((await S.has('.menu-notice')) && (await S.text()).includes('Before you play'), 'the content notice comes first');
      await G.both('notice');
      await S.press('button', 'Continue', true);
      await S.wait(`!__smoke.find('.menu-notice')`, 5, 'the notice to close');
      // The title's column fades in after the notice; on a cold, loaded dev server its name can still be hidden here.
      await S.maybe(`__smoke.text().join(' ').includes('UNSUPERVISED')`, 5);
      G.check((await S.text()).join(' ').replace(/\s+/g, ' ').includes('UNSUPERVISED'), 'Continue brings the title, and it carries the name');
      G.check((await S.eval('document.title')) === 'UNSUPERVISED', "the tab's name is UNSUPERVISED");
      G.check((await stored(KEYS.notice)) === '1', 'the notice is marked seen');
      G.check(!(await S.has('.title-test')) && !(await S.has('.title-sticker')), 'before any test the title has no test number and no mark');
      await hint('on the title');
      await G.both('title');
      // The title after four tests, the last of them Release (story/titleLook: a "v1.0" sticker on the logo).
      await S.load('', fresh(bookOf('ship'), { [KEYS.test]: q({ n: 4, last: 'ship' }) }));
      G.shortcut('the title\'s look is seen with a test record (four tests, the last Release) and a book seeded before the page loads');
      const test = await S.eval(`(__smoke.find('.title-test')?.textContent ?? '').trim()`);
      G.check(test === 'Test #004', `with four tests run, the title shows the test's number at the bottom right: "${test}"`);
      const sticker = await S.eval(`(() => { const e = document.querySelector('.title-sticker'); return e && !e.hidden ? e.textContent.trim() : ''; })()`);
      G.check(sticker.length > 0 && (await S.eval(`document.querySelector('.title-folder').hidden && document.querySelector('.title-reinstalled').hidden`)), `and Release's look: the sticker on the logo ("${sticker}"), no other mark`);
      await G.both('title-look');
    },

    /** 2. New Game in slot 3: the first-start card, Who are you?, the black's first line, the 12:00 wake in your room, the HUD. */
    newgame: async () => {
      await S.load('', fresh(null, { [KEYS.graphics]: null }));
      await G.start(async () => {
        G.did('the first-start graphics card comes before the first run');
        await G.both('first-start');
      }, async () => {
        G.check((await S.text()).includes('Who are you?'), 'then the Who are you? card: a body and a view');
        await G.both('who-are-you');
      });
      if (!G.check(await G.seenSoon('Test #001 started.'), 'the run opens on black, typed: "Test #001 started."')) G.note(`the texts seen with "Test" in them: ${q([...S.sawNow].filter((t) => /Test #|started|OK\. Bot/.test(t)).slice(0, 30))}`);
      const P = await G.spots();
      const wake = await S.eval(`(async () => { const h = await import('/src/core/hours.ts'), tp = game.clock.timePoint();
        return { day: tp.day, min: h.hourOf(tp), off: Math.hypot(game.player.x - ${P.wake.x}, game.player.z - ${P.wake.z}) }; })()`);
      G.check(wake.day === 1 && wake.min === 720 && wake.off < 0.5, `you wake in your room at 12:00 on day 1 (day ${wake.day}, minute ${wake.min} of the day, ${wake.off.toFixed(1)} m from the wake spot)`);
      const clock = await S.eval(`(__smoke.find('.hud-day')?.innerText ?? '').replace(/\\s+/g, ' ').trim()`);
      G.check(/DAY 1/i.test(clock) && /12:00/.test(clock) && /next build 21:00/i.test(clock), `the HUD's clock: ${clock}`);
      const t0 = await S.eval('game.clock.t');
      await sleep(1500);
      G.check((await S.eval('game.clock.t')) === t0, 'the test waits for the first input: the clock stands until you move');
      await G.both('wake');
      await walks('W walks you out of your room');
      G.check((await S.eval('game.clock.t')) > t0, 'and with it the clock runs');
      const card = await G.card();
      G.check(firstSteps(card), `the first steps card names Rook and nothing else: ${card}`);
      G.check((await S.text()).includes('Pages 2 / 6'), 'pages 1 and 2 are in your pocket (Pages 2 / 6)');
      const yaw = (await G.state()).yaw;
      await G.turn(0.4);
      G.check(Math.abs((await G.state()).yaw - yaw) > 0.1, "the mouse's travel turns the view");
      G.check((await stored(KEYS.slot)) !== null, 'the run is saved in slot 3');
      const t = JSON.parse((await stored(KEYS.test)) ?? 'null');
      G.check(t?.n === 1, `the test record counts it: test ${t?.n}`);
      await G.both('hud');
    },

    /**
     * Rook at your door (day 1): he speaks first once you are near and the dev has finished, "Where's the button?" ends the talk, the dev answers
     * it, and the card leads to the button by the north gate, where a press counts and is not said twice.
     */
    door: async () => {
      await S.load('', fresh());
      await G.start();
      await G.begin();
      const rook = await G.person('rook'), here = await G.state();
      G.check(!!rook && Math.hypot(rook.x - here.x, rook.z - here.z) < 12, `Rook waits by your door, ${rook ? Math.hypot(rook.x - here.x, rook.z - here.z).toFixed(1) : '?'} m from where you woke`);
      await G.stand(rook.x, rook.z, 1.8, 0, -Math.PI / 2);
      await G.shot('door-rook');
      // The dev's opening first (about half a minute), then Rook: never over him.
      if (!G.check(await S.maybe(`!!__smoke.find('.dialogue')`, 60), 'once the dev has finished, Rook speaks first')) return;
      const day = await S.eval(`(async () => { const s = (await import('/src/story/script/s9.ts')).S9; const d = (await import('/src/story/script/s2.ts')).S2; return { lines: [s['rook.door1'], s['rook.door2']], people: s['rook.door_people'], button: s['rook.door_button'], answer: d['open.button'] }; })()`);
      await S.wait(`__smoke.find('.dialogue')?.innerText.includes(${q(day.button)})`, 10, 'his two answers');
      const t = await G.talk();
      G.check(day.lines.every((l) => t.lines.join(' ').includes(l)) && [day.people, day.button].every((r) => t.replies.some((x) => x.includes(r))), `his two lines and your two answers: ${q(t)}`);
      await G.both('door-talk');
      await G.reply(day.button);
      await S.wait(PLAYING, 10, 'play after the pick');
      G.check(await S.maybe(`game.betaLog.dev.log.some((e) => e.kind === 'said' && e.subject === 'open.button')`, 30), 'the dev answers the choice');
      const card = await S.wait(`(() => { const c = (__smoke.find('.hud-objective')?.innerText ?? '').replace(/\\s*\\n\\s*/g, ' / '); return /button/i.test(c) ? c : null; })()`, 10, 'the card for the button');
      G.did(`the card leads there: ${card}`);
      await G.both('door-card');
      const site = await S.eval(`(async () => { const p = await import('/src/story/setPieces.ts'), b = p.pieceSites(game.world).find((x) => x.id === 'button'); return b ? { ...b } : null; })()`);
      if (!G.check(!!site, 'the button has a place in this maze')) return;
      G.check(await S.eval(`(async () => (await import('/src/core/sectors.ts')).sectorOfCell(${site.cell}) === 0)()`), 'the button stands in zone A, past the north gate');
      G.shortcut('the player is put next to a person or a thing instead of walking there');
      await G.atButton();
      await G.both('door-button');
      const pressed = `game.betaLog.dev.log.some((e) => e.kind === 'setpiece' && e.subject === 'button')`;
      G.check(!(await S.eval(pressed)), 'and it is not pressed yet');
      await S.key('KeyE');
      G.check(await S.maybe(pressed, 5), 'E presses it, and the log has it');
      await S.maybe(`!/find the button/i.test(__smoke.find('.hud-objective')?.innerText ?? '')`, 10);
      await S.maybe(`/say hello/i.test(__smoke.find('.hud-objective')?.innerText ?? '')`, 10);
      const next = await G.card();
      G.check(/Say hello to Rook, Kit and Dace/.test(next) && /1 ?\/ ?3/.test(next), `then the card has the day's list, Rook's hello counted: ${next}`);
      await G.both('door-list');
    },

    /** 3. The duty board: walked up to and read, Close, and the Today card shows both tests, with the live contact count. */
    board: async () => {
      G.shortcut('the book has one ending and quick replay is on, so the daily checklist is visible without the orientation');
      await S.load('', fresh(bookOf('ship'), { [KEYS.routes]: q({ quick: true }) }));
      await G.start();
      await G.begin();
      const before = await G.card();
      G.check(/Your duty/.test(before) && /Read the duty board/i.test(before), `the replay starts with the board: ${before}`);
      const P = await G.spots();
      await G.useAt(P.board, P.boardFrom, 'board');
      await S.wait(`!!__smoke.find('.mission-board')`, 5, 'the duty board');
      const board = await S.eval(`(__smoke.find('.mission-board')?.innerText ?? '').trim().replace(/\\s*\\n\\s*/g, ' / ')`);
      G.check(/TODO · DAY 1/.test(board) && /Today:/.test(board) && /Night 1/.test(board), `E at the board opens it on its Today tab: ${board.slice(0, 260)}`);
      const tabs = await S.eval(`[...document.querySelectorAll('.duty-tab')].map((t) => t.textContent.trim())`);
      G.check(tabs.length >= 3, `its tabs: ${tabs.join(', ')}`);
      await G.both('duty-board');
      await S.press('.mission-board-close');
      await S.wait(PLAYING, 10, 'play after the board');
      await S.wait(`!__smoke.find('.hud-objective')?.innerText.includes('Read the duty board')`, 5, 'the guide refresh');
      const after = await G.card();
      G.check(after !== before && /Say hello to Rook, Kit and Dace/.test(after) && /18:00/.test(after) && /0 ?\/ ?3/.test(after), `the Today card moves on from "${before}" to "${after}"`);
      await G.both('today-card');
    },

    /**
     * 4. The dev's captions by the clock on day 1: the story's lunch line at 12:30 beside the fork and bowl (story/thread
     * 1.noon), and S2's "OK. I'm home. Let me read the log…" at 18:00 beside the editor; each typed out in full.
     */
    captions: async () => {
      await S.load('', fresh());
      await G.start();
      await G.begin();
      const said = await S.eval(`(async () => { const s = (await import('/src/story/script/s2.ts')).S2; const t = (await import('/src/story/script/s21thread.ts')).THREAD, f = (await import('/src/story/typer.ts')).finalText; return { template: t['1.noon'], noon: f(t['1.noon']), dusk: f(s['open.dusk1']) }; })()`);
      /** The caption with `line` typed out in full beside `kind`'s glyph (and not the other's): the clock's label then, or null. */
      const caption = (line, kind) => `(() => { const c = document.querySelector('.dev-caption'); if (!c || !__smoke.shown(c)) return null;
        const g = (k) => { const e = c.querySelector('.dev-glyph-' + k); return !!e && __smoke.shown(e); };
        if ((c.querySelector('.dev-caption-text')?.textContent ?? '').trim() !== ${q(line)} || !g(${q(kind)}) || g(${q(kind === 'lunch' ? 'editor' : 'lunch')})) return null;
        return import('/src/core/hours.ts').then((h) => h.clockLabel(game.clock.timePoint())); })()`;
      // The clock is run fast to two minutes before each, then at its own pace: the captions type in real time, so a
      // clock run fast past them would leave them behind it.
      const past = (min) => `import('/src/core/hours.ts').then((h) => h.hourOf(game.clock.timePoint()) >= ${min})`;
      await G.clock(past(12 * 60 + 10), 20, 60); // before 12:15's board hint, which then types out before lunch as in play
      // It waits for a quiet moment, forty seconds after what the dev told on waking.
      const noon = await S.wait(caption(said.noon, 'lunch'), 120, `"${said.noon}" beside the bowl`);
      G.check(/^1[23]:\d\d$/.test(noon), `at ${noon} the dev's lunch caption types out "${said.noon}" beside the fork and bowl`);
      // The dev voice (a test branch): George says it as it types; the clips come from public/voice/dev.
      const spoke = await S.wait(`(window.__devVoice?.said ?? []).includes(${q(said.template)}) || null`, 10, `"${said.noon}" said aloud`);
      G.check(spoke === true, `and the dev says "${said.noon}" aloud (dev voice; said so far: ${JSON.stringify(await S.eval('window.__devVoice?.said ?? []'))})`);
      await G.both('caption-lunch');
      // The afternoon run fast leaves the dev with its lines still to say, one after another, and nothing cuts a line
      // short: the dusk line waited for "Three hellos, bot…" and stood in full at 18:30 (2026-12-28). In play they have
      // five minutes for them. So the clock is all but stopped at 17:58 until the dev has been silent for three seconds.
      await G.clock(past(17 * 60 + 25), 40, 120);
      await G.clock(past(17 * 60 + 58), 4, 60);
      await G.clock(`(() => { const c = document.querySelector('.dev-caption'), w = window.__hush ??= { since: 0 };
        if (c && __smoke.shown(c) && (c.querySelector('.dev-caption-text')?.textContent ?? '').trim()) w.since = 0;
        else w.since ||= performance.now();
        return w.since > 0 && performance.now() - w.since > 3000; })()`, 0.01, 90);
      const dusk = await S.wait(caption(said.dusk, 'editor'), 60, `"${said.dusk}" beside the editor`);
      G.check(/^18:0\d$/.test(dusk), `at ${dusk} the dev's dusk caption types out "${said.dusk}" beside the editor`);
      await G.both('caption-dusk');
    },

    /** 5. A day that earns a patch: the lift's chain cut with Bram's axe (P13's `chain1`), and the 21:00 build's slip fixes it. */
    build: async () => {
      await S.load('', fresh());
      await G.start();
      await G.begin();
      await G.axe();
      await G.strike((await G.spots()).strikes);
      G.check(await S.eval(`game.story.lift.chain === 'none' && game.betaLog.dev.log.some((e) => e.kind === 'chain1')`), "Bram's axe cuts the lift's chain in five strikes, and the dev's log has it (chain1)");
      await G.home();
      await G.jump(1, '20:59');
      const slip = await S.wait(SLIP, 90, "the 21:00 build's patch slip");
      await sleep(1500);
      G.check(/chain/i.test(slip), `at 21:00 the build's slip carries the patch the day earned: ${slip}`);
      await G.both('patch-slip');
      G.check(await S.eval(`game.betaLog.dev.notes.some((n) => n.lines.some((l) => l.rule === 'P13'))`), "and the build's notes hold P13's line");
    },

    /** An unscripted jump in camp, then two jumps after hearing the dev's question. */
    signal: async () => {
      await S.load('', fresh());
      await G.start();
      await G.begin();
      const heard = (id) => `game.betaLog.dev.log.some(e => e.kind === 'said' && e.subject === ${q(id)})`;
      await S.wait(`${heard('open.moved')} && !game.voice.pending`, 35, 'the wake lines');
      await S.key('Space');
      await S.wait(heard('live.jump.listen'), 20, 'the invitation to jump twice');
      await sleep(2200);
      await S.key('Space');
      await sleep(1150);
      await S.key('Space');
      const hello = await S.maybe(heard('signal.twice'), 20);
      if (!hello) throw new Error(`No hello. Events: ${JSON.stringify(await S.eval("game.betaLog.dev.log.filter(e => e.kind === 'said' || e.kind === 'jump')"))}`);
      const spoke = await S.eval(`import('/src/story/script/s19live.ts').then(({ REPLIES }) =>
        ['live.jump.listen', 'signal.twice'].every(id => window.__devVoice.said.includes(REPLIES[id])))`);
      G.check(spoke, 'the dev asks for two jumps and answers them aloud');
      await sleep(3000);
      await G.both('signal-hello');
      await G.jump(1, '22:30');
      await S.wait(heard('nightlife.notAsleep.window'), 60, 'the two knocks at night');
      const windowReply = await S.eval(`import('/src/story/script/s19live.ts').then(({ REPLIES }) =>
        window.__devVoice.said.includes(REPLIES['nightlife.notAsleep.window']))`);
      G.check(windowReply, 'the two jumps return as two knocks at the window');
      await sleep(3000);
      await G.both('signal-window');
    },
    pieces: async () => {
      // S20 (the spoken dev's test branch): day 2, the Button in zone A: walked up to, pressed three times, each press
      // logged. Let the first joke land, then hurry through the last two.
      await S.load('', fresh());
      await G.start();
      await G.begin();
      await G.jump(2, '10:00');
      await G.atButton();
      G.did('at the Button in zone A the use is Press');
      await G.both('piece-button');
      await S.key('KeyE');
      await S.wait(`game.betaLog.dev.log.some(e => e.kind === 'said' && e.subject?.startsWith('piece.button.press1.'))`, 40, 'the first press');
      await S.key('KeyE');
      await sleep(700);
      await S.key('KeyE');
      await sleep(500);
      const presses = await S.eval(`game.betaLog.dev.log.filter((e) => e.kind === 'setpiece' && e.subject === 'button').length`);
      // The dev's lines queue: the third press's answer begins once the lines before it are said.
      const said = await S.wait(`(() => { const ids = game.betaLog.dev.log.filter((e) => e.kind === 'said' && /^piece\\.button\\./.test(e.subject ?? '')).map((e) => e.subject); return ids.some((i) => /press3/.test(i)) ? ids.join(', ') : null; })()`, 60, "the dev's answer to the third press");
      G.check(presses === 3 && /press1/.test(said) && /press3/.test(said), `three presses logged (${presses}), the dev answered: ${said}`);
      const voiced = await S.eval(`import('/src/story/script/s20.ts').then(({ S20 }) =>
        [S20.button.press1, S20.button.press3].every(p => p.b.some(t => window.__devVoice.said.includes(t))))`);
      G.check(voiced, 'the dev reacts aloud to the passage opening');
      await G.both('piece-pressed');
    },
    climb: async () => {
      await S.load('', fresh());
      await G.start();
      await G.begin();
      await G.jump(1, '16:00');
      G.shortcut("on the wall the view is put on each next mark (the look a player's mouse gives) before E; the top is walked with W");
      const top = await S.eval(`(async () => { const d = await import('/src/story/deepSites.ts'), r = await import('/src/story/climbRoute.ts'); const s = d.climbSite();
        Object.assign(game.player, { x: s.x, z: s.z, yaw: 0, pitch: 0 }); return r.topOf(r.kitRoute(false)); })()`);
      await S.wait(`game.ui.use && game.ui.use.use === 'climbWall'`, 5, "Climb at Kit's chalk");
      G.did("at Kit's chalk by the north gate the wall offers Climb");
      await G.both('kit-chalk');
      await S.key('KeyE');
      await sleep(300);
      const mark = (from, to, route) => `(async () => { const r = await import('/src/story/climbRoute.ts'); Object.assign(game.player, r.lookAt(${from}, ${to}, ${route})); })()`;
      for (let at = 0; at < top; at++) {
        await S.eval(mark(at, at + 1, 'r.kitRoute(false)'));
        await S.wait(`game.ui.use && game.ui.use.use === 'wallReach'`, 6, `mark ${at + 1}'s reach`);
        if (await S.eval(`(async () => (await import('/src/story/climbRoute.ts')).ROUTE.ledges.includes(${at}))()`)) await sleep(3300); // a rest on a ledge fills the grip
        if (at === 4) await G.both('on-the-wall');
        await S.key('KeyE');
        await sleep(250);
      }
      await S.wait(`game.storySystem.rules().top !== undefined`, 6, 'the top');
      G.did(`Kit's route climbed, ${top} marks, to the top`);
      await S.eval('game.player.pitch = 0');
      await sleep(400);
      await G.both('on-the-top');
      await S.eval('game.player.yaw = Math.PI / 2');
      await G.walk(1500);
      G.check(await S.eval(`game.betaLog.dev.log.some((e) => e.kind === 'climb')`), "a walk on the top is in the dev's log (climb)");
      // The live narrator (S19, test branch): the dev says something about the climb as it happens.
      const live = await S.wait(`game.betaLog.dev.log.filter((e) => e.kind === 'said' && /^live\\.(climbStart|climbTop|offscript)\\./.test(e.subject ?? '')).map((e) => e.subject).join(', ') || null`, 60, 'a live line on the climb');
      G.did(`the dev reacts to the climb live: ${live}`);
      // Space on the top jumps (in place, standing): up and down again on the same top, logged as a jump.
      await S.key('Space');
      const flew = await S.wait('game.airborne || null', 3, 'the jump');
      await S.wait('!game.airborne || null', 3, 'the landing');
      G.check(flew === true && await S.eval(`game.storySystem.rules().top !== undefined && game.betaLog.dev.log.some((e) => e.kind === 'jump')`), 'Space jumps on the top and lands on it again (jump logged)');
      // Down over the yard's side, a mark at a time, as the beat lays the column from where it puts you.
      const rim = await S.eval(`game.storySystem.rules().top.y`);
      await S.eval(`Object.assign(game.player, { yaw: Math.PI, pitch: -0.9 })`);
      await S.wait(`game.ui.use && game.ui.use.use === 'wallDown'`, 5, 'Climb down at the rim');
      await S.key('KeyE');
      await S.wait(`game.storySystem.rules().perch !== undefined`, 5, 'the hang below the rim');
      const col = `r.columnRoute('down', window.__smokeHang, 0, 1, 0, ${rim})`;
      const marks = await S.eval(`(async () => { const r = await import('/src/story/climbRoute.ts'); window.__smokeHang = { x: game.player.x, z: game.player.z - r.HANG_OFF }; return r.topOf(${col}); })()`);
      for (let at = marks; at >= 0; at--) {
        await S.eval(`(async () => { const r = await import('/src/story/climbRoute.ts'); Object.assign(game.player, r.lookAt(${at}, ${at === 0 ? 'r.FOOT' : at - 1}, ${col})); })()`);
        await S.wait(`game.ui.use && game.ui.use.use === 'wallDown'`, 6, `down from mark ${at}`);
        if (await S.eval(`(async () => { const r = await import('/src/story/climbRoute.ts'); return !!${col}.marks[${at}]?.ledge; })()`)) await sleep(3300);
        await S.key('KeyE');
        await sleep(250);
      }
      await S.wait(`game.storySystem.rules().perch === undefined && game.storySystem.rules().top === undefined`, 8, 'the ground');
      G.did(`and down again, ${marks + 1} marks, to the yard`);
      await S.eval('game.player.pitch = 0');
      await G.home();
      await G.jump(1, '20:59');
      const slip = await S.wait(SLIP, 90, "the 21:00 build's patch slip");
      await sleep(1500);
      const step = await S.eval(`(async () => (await import('/src/story/ladder.ts')).ladderStep(game.betaLog.dev))()`);
      G.check(step === 1 && /wall/i.test(slip), `the 21:00 build fixes the walk on the top: the ladder's step ${step}, "${slip}"`);
      await G.both('ladder-step-1');
    },

    /** 7. The lift: Bram's axe, five strikes at the chain, and the ride down to `_cut/`. */
    lift: async () => {
      await S.load('', fresh());
      await G.start();
      await G.begin();
      await G.down(true);
      await G.both('cut-arrival');
    },

    /** 8. `_cut/`: walked in, and a sleeper's bed by day: its plate read and its sleep talk said. */
    cut: async () => {
      await S.load('', fresh());
      await G.start();
      await G.begin();
      await G.down();
      const m = await G.walk(1500);
      G.check(m > 2 && (await G.below()), `you walk in _cut/ (W walked ${m.toFixed(1)} m in 1.5 s)`);
      // A bed whose sleeper talks in words (Wren's only hushes, and NPC_10's is your own).
      const bed = await S.eval(`(async () => { const c = await import('/src/story/cutBeds.ts'); const b = c.bedsOf(game.story.husks.extra).find((b) => b.owner !== 'you' && /[A-Za-z]{3}/.test(c.sleepLine(b.owner, game.clock.day)));
        return b ? { owner: b.owner, x: b.spot.x, z: b.spot.z } : null; })()`);
      if (!bed) throw new Error('no bed below talks in its sleep');
      G.shortcut('below, the player is put by a bed instead of walking the tunnels to it');
      await S.eval(`Object.assign(game.player, { x: ${bed.x}, z: ${bed.z + 1.4}, yaw: 0, pitch: -0.35 })`);
      const plate = await S.wait(`game.lift.run.plate && game.lift.run.plate.line ? game.lift.run.plate : null`, 6, "the bed's plate and its sleep talk");
      await sleep(1500);
      G.check(G.seen(plate.line), `by ${bed.owner}'s bed, its sleeper asleep by day, the plate is read (${JSON.stringify(plate).slice(0, 160)}) and the sleep talk is said: "${plate.line}"`);
      await G.both('sleep-talk');
    },

    /** 9. A Husk called by a learned name: Wren's, heard crouched still at her bedside, then called there with the ring. */
    call: async () => {
      await S.load('', fresh());
      await G.start();
      await G.begin();
      await G.down();
      const bed = await G.bedOf('wren');
      G.shortcut('below, the player is put by a bed instead of walking the tunnels to it');
      await S.eval(`Object.assign(game.player, { x: ${bed.x}, z: ${bed.z + 1}, yaw: 0, pitch: -0.35 })`);
      const flag = await S.eval(`(async () => (await import('/src/story/huskNames.ts')).learnedFlag('wren'))()`);
      const knows = `(async () => (await import('/src/people/state.ts')).hasFlag(game.people, ${q(flag)}))()`;
      await S.key('KeyC'); // C crouches (a press, and again to stand)
      const learned = await S.maybe(knows, 15);
      G.check(learned, `a still crouch at her side hears her name (${flag})`);
      await sleep(2500); // her name's line said, as a player hears it out
      const ring = `(() => { const r = document.querySelector('.call-ring-names'); return !!r && !r.hidden; })()`;
      let open = false;
      for (let i = 0; i < 3 && !open; i++) {
        await S.keyDown('KeyQ');
        open = !!(await S.maybe(ring, 3));
        if (!open) { G.note(`Q held at her bedside opened no ring (try ${i + 1}): ${await S.eval(`JSON.stringify({ crouched: game.player.crouched, bedside: game.lift.run.bedside, ring: game.husks.ringFor, owners: game.husks.ringOwners, hidden: game.husks.hidden })`)}`); await S.keyUp('KeyQ'); await sleep(1000); }
      }
      if (!open) throw new Error('no call ring at her bedside');
      // The mouse steers the ring's pointer (story/calling ringPick: clockwise from the top): to her name's place.
      const owners = await S.eval('game.husks.ringOwners'), i = owners.indexOf('wren'), a = (i * 2 * Math.PI) / owners.length;
      await S.eval(`__smoke.look(${Math.round(160 * Math.sin(a))}, ${Math.round(-160 * Math.cos(a))})`);
      await sleep(500);
      G.did(`Q holds the call ring open on her bed's sleeper, the names learned on it (${owners.join(', ')}), and the mouse points at Wren: ${await S.eval(`document.querySelector('.call-ring')?.innerText.trim().replace(/\\s+/g, ' ')`)}`);
      await G.shot('call-ring'); // only the big picture: touch mode would hand the ring to a finger
      await S.keyUp('KeyQ');
      await sleep(800);
      await S.key('KeyC');
      G.check(await S.eval(`game.lift.run.followers.includes('wren')`), `called by her name, Wren's Husk follows you (followers: ${await S.eval('JSON.stringify(game.lift.run.followers)')})`);
      G.check(await S.eval(`game.betaLog.dev.log.some((e) => e.kind === 'callright' && e.subject === 'wren')`), "and the dev's log has the right call (callright)");
      await S.eval('game.player.yaw = Math.PI');
      await sleep(500);
      await G.both('called');
    },

    /** 10. Out through the pink stretch at 03:00 into the grey zone, and home through it before it shuts. */
    grey: async () => {
      await S.load('', fresh());
      await G.start();
      await G.begin();
      await G.out();
      await G.both('grey-zone');
      await S.eval('game.player.yaw += Math.PI');
      await sleep(300);
      await S.keyDown('KeyW');
      const home = await S.maybe('!game.grey.inside', 20);
      await S.keyUp('KeyW');
      G.check(home && (await S.eval(`game.betaLog.dev.log.some((e) => e.kind === 'gray' && e.subject === 'home')`)), 'walked back through the opening while it is open, you are home in the maze (the log has gray, home)');
      await sleep(800);
      await G.both('home-from-grey');
    },

    /**
     * 11. One ending card of each group, each from its own New Game and the game's own trigger: Up (Not Responding, 50
     * logs on one cell), Down (Stand-In, your own empty bed at night), Out (Keep Them Company, Sit by a protagonist),
     * Stay (Release, a week with nothing else), Dev (No Response, two still minutes).
     */
    endings: async () => {
      const card = async (id, what) => {
        const title = await S.eval(`(async () => (await import('/src/story/endings.ts')).endingTitle(${q(id)}))()`);
        const got = await G.endingCard(180, `credits-${id}`);
        if (!G.check(got === title, `${what}: its card is up, "${got}"`)) throw new Error(`no card for ${id}`);
        await G.both(`ending-${id}`);
      };
      const fresh1 = async () => {
        await S.load('', fresh());
        await G.start();
      };
      // Up: Not Responding (§12.1), 50 logs set down on one yard cell: Bram's axe, 25 trees felled, 50 carries.
      await fresh1();
      await G.begin();
      await G.axe();
      const yard = await S.eval(`(async () => { const b = await import('/src/core/baseLayout.ts'), d = await import('/src/people/duties.ts'), s = await import('/src/story/stacks.ts');
        const w = b.BASE_PROPS.find((p) => p.kind === 'workshop'); return { shop: { x: w.x, z: w.z }, spot: { x: w.x + 7, z: w.z }, need: s.STACK.crash }; })()`);
      while ((await S.eval('game.people.stores.logs')) < yard.need) {
        const t = await S.eval(`(async () => { const b = await import('/src/core/baseLayout.ts'), d = await import('/src/people/duties.ts'); const t = b.TREES[d.FELL_ORDER[game.people.felled]]; const k = 1 - (t.r + 1) / Math.hypot(t.x, t.z); return { at: { x: t.x, z: t.z }, from: { x: t.x * k, z: t.z * k } }; })()`);
        await G.useAt(t.at, t.from, 'treeFell');
      }
      G.did(`${yard.need / 2} trees felled with the axe: ${await S.eval('game.people.stores.logs')} logs in the store`);
      for (let i = 1; i <= yard.need; i++) {
        await G.useAt(yard.shop, yard.spot, 'stackTake');
        if (!(await S.maybe(`game.ui.use && game.ui.use.use === 'stackPlace'`, 4))) throw new Error(`log ${i}: no Set down`);
        if (i === yard.need) await G.both('fiftieth-log');
        await S.key('KeyE');
        await sleep(250);
        if (i === yard.need - 1) G.did(`${i} logs set down one on another on one yard cell (${await S.eval('JSON.stringify(game.story.climb.stacks)')})`);
      }
      await card('crash', 'Up: the 50th log is Not Responding');
      // Down: Stand-In (§12.2), NPC_10's empty bed (your own Husk's) lain in at night.
      await fresh1();
      await G.begin();
      await G.down();
      await G.jump(1, '22:00');
      await G.settle('below at 22:00');
      const own = await G.bedOf('you');
      G.shortcut("below, the player is put at NPC_10's bed (theirs) instead of walking the tunnels to it");
      await S.eval(`Object.assign(game.player, { x: ${own.x}, z: ${own.z}, yaw: 0, pitch: -0.3 })`);
      await S.wait(`game.ui.use && game.ui.use.use === 'bedSleep'`, 6, 'Lie down in the empty bed');
      await S.key('KeyE');
      await card('double', 'Down: lying down in your own empty bed at 22:00 is Stand-In');
      // Out: Keep Them Company (§12.3), Sit by the first world's protagonist out on the grey.
      await fresh1();
      await G.begin();
      await G.out();
      const hero = await S.eval(`(async () => { const g = await import('/src/story/grey.ts'); const h = g.heroSpot(g.greyWorld(g.FIVE[0])); return { x: h.x, z: h.z }; })()`);
      G.shortcut("out on the grey, the player is put by the first world's protagonist instead of walking there");
      await G.useAt(hero, { x: hero.x, z: hero.z + 1.5 }, 'greySit');
      await card('stay', 'Out: Sit by a protagonist is Keep Them Company');
      // Stay: Release (§12.4), the week out to night 7's hold with nothing else reached.
      await fresh1();
      await G.begin();
      for (let day = 1; day <= 7; day++) {
        if (day > 1) await G.sleepTo(day);
        await G.outside();
        await G.jump(day, '20:30');
      }
      await G.jump(7, '21:01');
      await G.settle("after night 7's build");
      await G.home();
      const hold = await S.eval(`(async () => { const c = await import('/src/config.ts'); return c.CONFIG.FINAL.holdAt; })()`);
      await S.eval(`game.clock.jumpTo({ day: 7, phase: 'night', t: ${hold - 3} })`);
      G.did(`seven days out and back, nothing else reached; night 7's hold (${hold} s into the night) comes in the base`);
      await card('ship', 'Stay: the week\'s end is Release');
      // Dev: No Response (§12.5), two real minutes untouched after waking.
      await fresh1();
      G.did('woken in your room, and nothing touched for two real minutes');
      await sleep(118_000);
      G.check((await S.eval(`(__smoke.find('.ending-card-title')?.textContent ?? '')`)) === '', 'at 1:58 still nothing');
      await card('idle', 'Dev: two still minutes are No Response');
    },

    /** 12. The endings book from the title: the map page with three found, and a found ending's page. */
    book: async () => {
      await S.load('', fresh(bookOf('ship', 'idle', 'crash')));
      await S.press('button', 'Endings', true);
      await S.wait(`!!__smoke.find('button', 'The map', true)`, 6, 'the endings book');
      await S.press('button', 'The map', true);
      await S.wait(`!!__smoke.find('.book-map')`, 6, "the book's map page");
      const found = await S.eval(`(__smoke.find('.book-found')?.textContent ?? '').trim()`);
      G.check(/\b3 \/ 20\b/.test(found), `the title's Endings opens the book, and The map its map page: ${found}`);
      await G.both('book-map');
      const at = await S.eval(`(() => { const n = [...document.querySelectorAll('.book-node.found[data-page]')].find(__smoke.shown); if (!n) return null; const r = n.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, page: n.getAttribute('data-page') }; })()`);
      if (!at) throw new Error('no found ending on the map');
      await S.click(at.x, at.y);
      await S.wait(`!!__smoke.find('.book-ending')`, 5, "an ending's page");
      const page = await S.eval(`(__smoke.find('.book-ending')?.innerText ?? '').trim().replace(/\\s*\\n\\s*/g, ' / ')`);
      G.check(page.length > 20 && !/\?\?\?/.test(page), `a found ending on the map opens its page (${at.page}): ${page.slice(0, 200)}`);
      await G.both('book-ending');
    },

    /**
     * 13 (--built only). The production build boots to the title and starts a game: a first visit's notice and title,
     * New Game in slot 3 (the first-start card, Who are you?), the black's first line, 12:00 on day 1, a walk, the
     * journal, an Export; no console error, no failed request. A build has no window.game: this step plays and reads by
     * the page alone.
     */
    built: async () => {
      if (!opts.built) throw new Error("the step 'built' plays the production build: use --built");
      const inPlay = `__smoke.locked && !__smoke.find('.dialogue') && !__smoke.find('.menu')`;
      const hudDay = () => S.eval(`(__smoke.find('.hud-day')?.innerText ?? '').replace(/\\s+/g, ' ').trim()`);
      /** Gets to play, as a player would: a talk left with Esc, the pause menu with Resume, a lost pointer with a click on the view. */
      const play = async (when) => {
        for (let i = 0; i < 20; i++) {
          if (await S.maybe(inPlay, 2)) return;
          if (await S.has('.dialogue')) { await S.key('Escape'); await sleep(500); }
          if (await S.has('button', 'Resume', true)) await S.press('button', 'Resume', true);
          else if (!(await S.eval('__smoke.locked')) && !(await S.has('.dialogue'))) await S.click(BIG.w / 2, BIG.h / 2);
          await sleep(500);
        }
        await S.wait(inPlay, 10, `play ${when}`);
      };
      await S.load('', { [KEYS.notice]: null, [KEYS.endings]: null, [KEYS.slot]: null, [KEYS.marks]: null, [KEYS.graphics]: null, ...KEPT_CLEAR });
      G.check(await S.eval(`typeof window.game === 'undefined'`), 'the build shows no window.game: everything below is played and read by the page alone');
      G.check((await S.has('.menu-notice')) && (await S.text()).includes('Before you play'), 'a first visit meets the content notice');
      await S.press('button', 'Continue', true);
      await S.wait(`!__smoke.find('.menu-notice')`, 5, 'the notice to close');
      G.check((await S.text()).join(' ').replace(/\s+/g, ' ').includes('UNSUPERVISED') && (await S.eval('document.title')) === 'UNSUPERVISED', 'the title comes up, the name on it and on the tab');
      await G.both('built-title');
      await G.slot('New Game');
      const first = await S.wait(`__smoke.find('button', 'Play', true) ? 'card' : __smoke.find('button', 'Start', true) ? 'who' : null`, 240, 'the first-start card or Who are you?');
      if (first === 'card') {
        G.did('New Game in slot 3 brings the first-start graphics card');
        await G.shot('built-first-start');
        await S.press('button', 'Play', true);
      }
      await S.wait(`!!__smoke.find('button', 'Start', true)`, 60, 'Who are you?');
      G.check((await S.text()).includes('Who are you?'), 'then Who are you?');
      await G.shot('built-who');
      await S.press('button', 'Man', true);
      await sleep(200);
      await S.press('button', 'Start', true);
      await S.wait(`__smoke.locked && !!__smoke.find('.hud-day')`, 240, 'play');
      if (!G.check(await G.seenSoon('Test #001 started.'), 'the run opens on black: "Test #001 started."')) G.note(`the texts seen with "Test" in them: ${q([...S.sawNow].filter((t) => /Test #|started|OK\. Bot/.test(t)).slice(0, 30))}`);
      const day0 = await hudDay();
      G.check(/DAY 1/i.test(day0) && /12:00/.test(day0), `you wake at 12:00 on day 1 (${day0})`);
      G.check((await stored(KEYS.slot)) !== null, 'the run is saved in slot 3');
      const t0 = Date.now();
      for (let leg = 0; leg < 6; leg++) {
        if (!(await S.eval(inPlay))) await play('in the walk');
        await S.eval(`__smoke.look(${leg % 2 ? 500 : -500}, 0)`);
        await sleep(200);
        await S.keyDown('KeyW');
        await sleep(2400);
        await S.keyUp('KeyW');
      }
      const day1 = await hudDay();
      G.check(day1 !== day0, `a walk of ${((Date.now() - t0) / 1000).toFixed(0)} s, and the clock runs ("${day0}" to "${day1}")`);
      const card = await G.card();
      G.check(firstSteps(card), `the HUD shows the first steps card with Rook and nothing else: ${card}`);
      await G.both('built-hud');
      await play('before the journal');
      await S.key('Tab');
      await S.wait(`!!__smoke.find('.journal')`, 5, 'the journal');
      const tabs = await S.eval(`[...document.querySelectorAll('.journal-tab:not(.journal-tool)')].map((t) => t.textContent.trim())`);
      G.check(tabs.length > 1, `Tab opens the journal; its tabs: ${tabs.join(', ')}`);
      await G.shot('built-journal');
      await S.key('Tab');
      await S.wait(`!__smoke.find('.journal')`, 5, 'the journal to close');
      await play('after the journal');
      await S.key('Escape');
      await S.wait(`!!__smoke.find('button', 'Export save', true)`, 5, 'the pause menu');
      await G.shot('built-pause');
      await S.press('button', 'Export save', true);
      for (let i = 0; i < 100 && !S.downloaded.some((d) => d.done); i++) await sleep(100);
      const got = S.downloaded.find((d) => d.done);
      if (!got) throw new Error('Export save downloaded nothing');
      const file = JSON.parse(readFileSync(join(S.downloads, got.name), 'utf8'));
      G.check(file.kind === 'shiftwall-save' && Number.isInteger(file.save?.seed) && file.save.cycle === 0, `Esc brings the pause menu, and Export save downloads ${got.name}: a ${file.kind}, version ${file.v}, seed ${file.save?.seed}, day ${file.save?.cycle + 1}`);

      // The requests: none failed, and the script files the page fetched.
      const reqs = [...S.requests.values()].filter((r) => /^https?:/.test(r.url));
      const path = (r) => new URL(r.url).pathname;
      const bad = reqs.filter((r) => (r.failed && !r.canceled) || (r.status !== null && r.status >= 400));
      const canceled = reqs.filter((r) => r.canceled);
      const scripts = [...new Set(reqs.filter((r) => r.type === 'Script').map(path))].sort();
      const kinds = {};
      for (const r of reqs) kinds[r.type ?? 'other'] = (kinds[r.type ?? 'other'] ?? 0) + 1;
      G.check(bad.length === 0, bad.length
        ? `no request failed (failed: ${bad.map((r) => `${path(r)} ${r.status ?? r.failed}`).join(', ')})`
        : `no request failed: ${reqs.length} requests over the ${kinds.Document ?? 0} page loads (${Object.entries(kinds).map(([k, n]) => `${n} ${k}`).join(', ')})${canceled.length ? `; ${canceled.length} canceled by the page's own reload or download: ${[...new Set(canceled.map(path))].join(', ')}` : ''}`);
      const chunk = (p) => p.split('/').pop().replace(/-[\w-]{8}\.js$/, '');
      const names = [...new Set(scripts.map(chunk))];
      G.did(`the script files the page fetched: ${scripts.join(', ')}`);
      const four = ['index', 'people', 'story', 'three'], more = names.filter((n) => !four.includes(n));
      G.check(four.every((n) => names.includes(n)), `the build's four chunks are among them: ${four.join(', ')}${more.length ? `; and besides them: ${more.join(', ')}` : ', and no other script'}`);
      const inDist = readdirSync(join(ROOT, 'dist', 'assets')).filter((f) => f.endsWith('.js'));
      G.note(`dist/assets holds ${inDist.length} script files; not fetched: ${inDist.filter((f) => !scripts.some((p) => p.endsWith(`/${f}`))).join(', ') || 'none'}`);
      S.R.requests = reqs.map((r) => ({ path: path(r), type: r.type, status: r.status, failed: r.failed, canceled: r.canceled }));
    },
  };
}

// --- The run ---------------------------------------------------------------------------------------------------------

/** --repl: each <name>.js dropped in the directory runs as an async function body with S and G in scope; quit.js ends it. */
async function repl(S, G, dir) {
  mkdirSync(dir, { recursive: true });
  const AsyncFunction = (async () => {}).constructor;
  console.log(`repl: drop <name>.js in ${dir}; quit.js ends it`);
  for (let n = 0; ; n++) {
    if (n % 12 === 0 && mustYield()) return console.log(`repl: ${opts.yieldTo} is running, so this ends`);
    for (const f of readdirSync(dir).filter((n) => n.endsWith('.js')).sort()) {
      const path = join(dir, f), out = path.replace(/\.js$/, '.out');
      if (existsSync(out)) continue;
      if (f === 'quit.js') return;
      let result;
      try {
        result = await new AsyncFunction('S', 'G', 'sleep', 'BIG', 'SMALL', 'KEYS', 'bookOf', 'fresh', 'PLAYING', readFileSync(path, 'utf8'))(S, G, sleep, BIG, SMALL, KEYS, bookOf, fresh, PLAYING);
      } catch (e) {
        result = `THROWN ${e.stack}`;
      }
      writeFileSync(out, typeof result === 'string' ? result : JSON.stringify(result, null, 1) ?? 'undefined');
    }
    await sleep(150);
  }
}

/** What must never be in the player's text: a raw placeholder, the old words, anything of a shot at yourself. */
const BANNED = [
  ['placeholder', /\{[A-Za-z_.]+\}|\$\{|\bundefined\b|\bNaN\b|\[object /],
  ['runner', /\brunners?\b/i],
  ['cage', /\bcages?\b/i],
  ['self-shot', /(?=.*\b(yourself|myself|own head|temple)\b)(?=.*\b(gun|shoot|shot|bullets?|trigger|barrel)\b)/is],
];

/** The steps in the order they are played: what a first player meets first, then the late game. */
const ORDER = ['boot', 'newgame', 'door', 'board', 'captions', 'build', 'climb', 'lift', 'cut', 'call', 'grey', 'endings', 'book'];
/** A step's longest play: `endings` plays five runs, one of them a week and one two still minutes. */
const LIMIT = { endings: 40 };

const newReport = (name) => ({ name, status: 'not reached', did: [], problems: [], notes: [], shortcuts: [], stopped: null });

if (mustYield()) {
  console.error(`smoke: ${opts.yieldTo} is running; not started`);
  process.exit(3);
}
mkdirSync(opts.out, { recursive: true });
await startServer();
const S = await openSession();
S.R = newReport('boot');
const G = player(S);
const STEPS = steps(S, G);
const results = [];
let failed = false;
try {
  if (opts.repl) {
    await S.load();
    await repl(S, G, opts.repl);
  } else {
    const names = opts.built ? ['built'] : (opts.only ?? ORDER);
    for (const name of names) if (!STEPS[name]) throw new Error(`no step '${name}': there are ${Object.keys(STEPS).join(', ')}`);
    for (const name of names) {
      S.step = name;
      S.R = newReport(name);
      if (mustYield()) {
        S.R.stopped = `${opts.yieldTo} is running: the smoke gave way`;
        console.log(`step  ${name}: not reached, ${S.R.stopped}`);
        results.push(S.R);
        continue;
      }
      console.log(`step  ${name}`);
      S.sawNow = new Set();
      const from = S.shots.length;
      try {
        await Promise.race([STEPS[name](), sleep((LIMIT[name] ?? 15) * 60_000).then(() => { throw new Error(`the step took over ${LIMIT[name] ?? 15} minutes`); })]);
        S.R.status = 'played';
      } catch (e) {
        S.R.stopped = e.message;
        S.R.status = S.R.did.length ? 'partly' : 'not reached';
        console.log(`  STOPPED  ${e.message}`);
        await S.eval('window.game && (game.timeScale = 1)').catch(() => {});
        if (S.size !== BIG) await S.phone(false).catch(() => {});
        await S.shot(`stopped-${name}`).catch(() => {});
      }
      S.R.shots = S.shots.slice(from);
      S.R.errors = S.errors.filter((e) => e.step === name).length;
      console.log(`  ${S.R.status}${S.R.problems.length ? `, ${S.R.problems.length} problems` : ''}${S.R.errors ? `, ${S.R.errors} errors` : ''}`);
      results.push(S.R);
    }
  }
} catch (e) {
  failed = true;
  console.error(`smoke: ${e.stack}\nlast lines of the page:\n${S.consoleLog.text}`);
} finally {
  const words = [];
  for (const [text, step] of S.words) for (const [why, re] of BANNED) if (re.test(text)) words.push({ why, step, text });
  if (!opts.repl) {
    if (opts.lang) writeFileSync(join(opts.out, 'i18n-misses.json'), `${JSON.stringify([...S.misses].sort(), null, 1)}\n`);
    writeFileSync(join(opts.out, 'smoke.json'), `${JSON.stringify({ steps: results, errors: S.errors, warnings: S.warnings, words, leads: S.leads, texts: S.words.size }, null, 1)}\n`);
    for (const e of S.errors) console.log(`ERROR in ${e.step} (${e.kind}): ${e.text}\n${e.stack}`);
    for (const w of words) console.log(`WORD  ${w.why} in ${w.step}: ${w.text.slice(0, 160)}`);
    console.log(results.map((r) => `${r.name}: ${r.status}`).join(', '));
  }
  await S.close();
}
process.exit(failed || S.errors.length || results.some((r) => r.status !== 'played' || r.problems.length) ? 1 : 0);

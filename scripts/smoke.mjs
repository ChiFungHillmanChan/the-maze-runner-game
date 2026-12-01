#!/usr/bin/env node
// The browser smoke (dev only): it plays the real game page in headless Chrome. Usage:
//   node scripts/smoke.mjs --out <dir> [--port 5187] [--only <step,step>] [--yield-to <name>] [--chrome <path>] [--repl <dir>]
//   node scripts/smoke.mjs --out <dir> --built [--port 5187] [--yield-to <name>] [--chrome <path>]
//
// Starts its own dev server on the port (it refuses one that is taken, and the ports of other sessions), opens headless
// Chrome on a fresh temporary profile (removed after), and drives the game's front page over the DevTools protocol:
// keys and clicks go in through Input.dispatchKeyEvent and Input.dispatchMouseEvent, state is read through
// Runtime.evaluate (the dev server's `window.game`), every console error and uncaught exception is kept, and pictures
// are taken with Page.captureScreenshot: <dir>/NN-what.png at 1512x945, and for the UI's screens <dir>/NN-what-568.png
// at 568x320 as well. It writes <dir>/smoke.json: each step's result, the errors, the layout leads and the words seen.
//
// The steps (--only takes any of them; each loads the page itself, so each runs alone): boot (the content notice and
// the title), newgame (the opening, a walk, the HUD), ending10 (dying twice: the full card, then the short one), journal
// (every tab, the wheel's mark and T's pin, the request cards, the board), book (the endings book, Export and Import),
// password (the box's keypad, ending 9, the false name's card), truck (in, a drive, out, the gate trap), memory (a
// keepsake found and given back), climb (Kit's chalked route to ending 14, a wrong mark, an emptied grip), gunline (the
// gun taken with the right password, Ivo, Mara in the gate), yard (the landing where the old lift stood).
//
// It plays in save slot 3 only, and never reads, writes or clears slots 1 and 2. To reach late states quickly it seeds
// the throwaway profile's storage before the game boots (the endings book, the content notice's mark); where a step moves the clock or the player by hand it says so in its
// result (`shortcuts`). Node only, no dependencies.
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
// --built (after `npm run build`): the boot check of the production build. It serves dist with `vite preview` on the
// port and plays one step, `built`, in place of the twelve: a first visit's notice and title, New Game in slot 3 and the
// opening to its end, a minute's walk, the journal's People, Missions and Endings tabs, an Export, and an ending's movie.
// A build has no `window.game`, so that step plays and reads by the page alone (its DOM, keys, the mouse); the one thing
// put there by hand is slot 3's save for the ending, made in Node by the game's own source and seeded before the page
// loads. Every request is kept too: the step fails on one that failed, and names the script files the page fetched.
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
const USAGE = 'usage: node scripts/smoke.mjs --out <dir> [--port 5187] [--only <step,step>] [--yield-to <name>] [--chrome <path>] [--repl <dir>]\n       node scripts/smoke.mjs --out <dir> --built [--port 5187] [--yield-to <name>] [--chrome <path>]';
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
};
const KEPT_CLEAR = { [KEYS.names]: null, [KEYS.room]: null, [KEYS.test]: null, [KEYS.played]: null, [KEYS.building]: null };

function usage(problem) {
  console.error(`smoke: ${problem}\n${USAGE}`);
  process.exit(2);
}

function parseArgs(argv) {
  const o = {
    out: null, port: 5187, only: null, repl: null, yieldTo: null, built: false,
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
      case '-h': case '--help': console.log(USAGE); process.exit(0); break;
      default: usage(`unknown option '${flag}'`);
    }
  }
  if (!o.out) usage('--out <dir> is needed');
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
        const t = (el.textContent || '').trim();
        if (text === undefined || text === null || (exact ? t === text : t.includes(text))) return el;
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
    c, send, chrome, profile, downloads, errors, consoleLog, step: 'boot', size: BIG, shots: [], leads: [], seedScript: null, loads: 0,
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

// --- --built: what the step needs from the game's own source --------------------------------------------------------

/**
 * Read in Node through Vite, from the source the build was made of: the opening's lines and each ending movie's, to know
 * them on the page, and slot 3's save for the ending: the game's own start of chapter 2 (chapterSave), moved to the
 * dusk before its first morning (`resume`, which a save may hold) and beside the home burrow of a Husk that is not the
 * player's own (the one farthest from theirs), facing it. The save is stored by the game's own saveSlot, into a map.
 */
async function sourceFacts() {
  const { createServer } = await import('vite');
  const vite = await createServer({ root: ROOT, server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom', logLevel: 'error' });
  try {
    const load = (path) => vite.ssrLoadModule(path);
    const { SCENES } = await load('/src/story/scenes/index.ts'), { MOVIE_IDS } = await load('/src/story/movies.ts');
    const { startSave } = await load('/src/game/runFlow.ts');
    const { createWorld } = await load('/src/core/world.ts'), { cellCenter } = await load('/src/core/grid.ts');
    const save = await load('/src/core/save.ts'), husks = await load('/src/people/husks.ts'), { CAST } = await load('/src/people/cast.ts');
    const SEED = 20261201;
    const homes = husks.huskHomes(createWorld(SEED)), own = cellCenter(homes[husks.OWN_HUSK]);
    const here = new Set(CAST.filter((d) => d.arrivesOn === undefined).map((d) => d.id));
    let pick = null;
    for (let id = 0; id < husks.HUSK_COUNT; id++) {
      const owner = husks.ownerOf(id);
      if (id === husks.OWN_HUSK || !here.has(owner)) continue;
      const c = cellCenter(homes[id]), far = Math.hypot(c.x - own.x, c.z - own.z);
      if (!pick || far > pick.far) pick = { id, owner, name: CAST.find((d) => d.id === owner).name, x: c.x, z: c.z, far };
    }
    const store = new Map();
    const kv = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k) };
    const data = { ...startSave(SEED), cycle: 1, pos: { x: pick.x + 1.2, z: pick.z, yaw: -Math.PI / 2 }, resume: 'dusk' };
    if (!save.saveSlot(kv, SLOT, data, [])) throw new Error('the game refused the seeded save');
    for (const k of store.keys()) if (k !== KEYS.slot && k !== KEYS.marks) throw new Error(`the seeded save wrote ${k}`);
    const lines = (id) => SCENES[id].lines.map((l) => l.text).filter((t) => typeof t === 'string' && t.length > 0);
    return {
      found: { length: SCENES.found.length, lines: lines('found') },
      movies: Object.fromEntries(MOVIE_IDS.map((id) => [id, lines(id)])),
      evening: { storage: Object.fromEntries(store), day: 2, seed: SEED, husk: pick },
    };
  } finally {
    await vite.close();
  }
}

// --- Playing: what the steps share -----------------------------------------------------------------------------------

const q = JSON.stringify;
/** An endings book holding these endings, as the browser stores it. */
const bookOf = (...ns) => q(Object.fromEntries(ns.map((n) => [n, { firstDay: 41, times: 1 }])));
/** A clean start: the notice seen, and slot 3, its marks and the endings book as given (null: none). */
const fresh = (endings = null, more = {}) => ({ [KEYS.notice]: '1', [KEYS.endings]: endings, [KEYS.slot]: null, [KEYS.marks]: null, ...KEPT_CLEAR, ...more });
/** The run as the steps read it, or null while there is none (a reload). */
const STATE = `(() => { const g = window.game; if (!g) return null; const tp = g.clock.timePoint(), u = g.ui.use; return {
  day: tp.day, phase: tp.phase, t: tp.t, scene: g.cutscene.playingId, pause: g.control.pause.reason, lock: __smoke.locked, black: g.ui.blackout.active,
  status: g.run.status, talk: g.peopleSystem.talkingTo, use: u ? (u.prompt ?? (u.kind === 'talk' ? 'talk:' + u.npc : u.kind)) : null,
  x: g.player.x, z: g.player.z, yaw: g.player.yaw }; })()`;
const TALK = `(() => { const d = __smoke.find('.dialogue'); return d ? { lines: [...d.querySelectorAll('.dialogue-line')].map((e) => e.textContent.trim()), replies: [...d.querySelectorAll('.dialogue-reply')].map((e) => e.textContent.trim()) } : null; })()`;
const PLAYING = `!!window.game && game.run.status === 'playing' && __smoke.locked && !game.control.pause.reason && !game.cutscene.playingId && !game.ui.blackout.active`;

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
      const pane = name === 'New Game' ? 'New Game' : 'Load Game', label = name === 'New Game' ? 'Start here' : name;
      if (await S.eval(`!!__smoke.find('button', ${q(pane)}, true)`)) {
        await S.press('button', pane, true);
        await sleep(300);
      }
      const at = await S.eval(`(() => { const row = [...document.querySelectorAll('.menu-slot')].find((r) => __smoke.shown(r) && (r.querySelector('.menu-slot-label')?.textContent ?? '').startsWith('Slot ${SLOT}'));
        const b = row && [...row.querySelectorAll('button')].find((b) => b.textContent.trim() === ${q(label)} && __smoke.shown(b)); if (!b) return null;
        const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
      if (!at) throw new Error(`slot ${SLOT} has no ${name} button`);
      await S.click(at.x, at.y);
    },
    /**
     * New Game in slot 3 from the title: the first-start card's Play, then the run with the pointer held. There is no
     * chapter pick any more (beta stage 01): `_chapter` is kept for the old steps' calls, which stage 14 rewrites.
     */
    start: async (_chapter = 1, onCard = null) => {
      await G.slot('New Game');
      await sleep(400);
      const got = await S.wait(`(window.game && game.run.status === 'playing') ? 'run' : __smoke.find('button', 'Play', true) ? 'card' : null`, 180, 'the run or the first-start card');
      if (got === 'card') {
        if (onCard) await onCard();
        await S.press('button', 'Play', true);
      }
      // Third person's "Who are you?" card (a body and a view) before a first run: a body, the view as it stands, Start.
      const who = await S.wait(`(window.game && game.run.status === 'playing') ? 'run' : __smoke.find('button', 'Start', true) ? 'who' : null`, 60, 'the run or the who-are-you card');
      if (who === 'who') {
        await S.press('button', 'Man', true);
        await sleep(200);
        await S.press('button', 'Start', true);
      }
      await S.wait(`!!window.game && game.run.status === 'playing' && __smoke.locked`, 180, 'the run, with the pointer held');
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
    toDay: () => G.clock(`game.clock.timePoint().phase === 'day'`, 20),
    /**
     * Dies to a Husk: out at a burrow at nightfall with the lantern lit, then put beside one of the night's Husks: of
     * those that are not your own, the one farthest from your own (your own Husk's touch, let come standing still, is
     * ending 11 and not 10). Answers with what followed: whether the movie played, and 'card' (an ending card is up) or
     * 'caption' (play went on).
     */
    die: async (on = {}) => {
      await G.clock(`game.clock.timePoint().phase === 'dusk'`, 60);
      G.shortcut("to die, the player is put on a burrow at dusk and then beside one of the night's Husks that is not their own, lantern lit (standing still in the dark was not enough: a Husk sees 8 m there; their own Husk's touch is another ending, 11)");
      const own = await S.eval(`(async () => { const g = await import('/src/core/grid.ts'), h = await import('/src/people/husks.ts'); let best = null, d = Infinity;
        for (const b of game.world.burrows) { const c = g.cellCenter(typeof b === 'number' ? b : b.cell), r = Math.hypot(c.x, c.z); if (r < d) [best, d] = [c, r]; }
        game.player.x = best.x; game.player.z = best.z; return h.OWN_HUSK; })()`);
      await G.clock(`game.clock.timePoint().phase === 'night'`, 20);
      const pick = await S.maybe(`(() => { const all = game.night.husks, o = all.find((h) => h.id === ${own}); let best = null, d = -1;
        for (const h of all) { if (h.id === ${own}) continue; const r = o ? Math.hypot(h.x - o.x, h.z - o.z) : 1; if (r > d) [best, d] = [h, r]; }
        if (!best) return null; game.player.x = best.x + 1.2; game.player.z = best.z; return { id: best.id, clear: Math.round(d) }; })()`, 120);
      if (!pick) {
        throw new Error(`no Husk but your own rose in 120 s: ${await S.eval(`JSON.stringify({ tp: game.clock.timePoint(), pause: game.control.pause.reason, scene: game.cutscene.playingId, scale: game.timeScale, husks: game.night.husks.map((h) => h.id), rules: game.storySystem.rules() })`)}`);
      }
      await S.key('KeyF');
      return G.ending(on, pick.id);
    },
    /**
     * Watches an ordinary ending come: its movie (the first time), the black, the reload. Answers with whether a movie
     * played and with 'card' (an ending card is up) or 'caption' (play went on with the short line). With `husk` (a
     * night Husk's id) the player is kept beside that Husk until it has them.
     */
    ending: async (on = {}, husk = null) => {
      const out = { movie: null, how: null, seq: [] };
      let died = false, movieShot = false, captionShot = false, clear = 0;
      for (let i = 0; i < 500; i++) {
        const s = await G.peek(`(() => { const g = window.game; if (!g) return null; const h = ${husk === null ? 'null' : `g.night.husks.find((h) => h.id === ${husk})`}, p = g.player, tp = g.clock.timePoint();
          if (h && tp.phase === 'night' && g.run.status === 'playing' && !g.cutscene.playingId && !g.ui.blackout.active) { p.x = h.x + 1.2; p.z = h.z; }
          return { scene: g.cutscene.playingId, black: g.ui.blackout.active, card: !!__smoke.find('.ending-card'), phase: tp.phase, pause: g.control.pause.reason, lock: __smoke.locked,
            line: __smoke.text().filter((t) => /^Ending \\d|maze took/i.test(t)).join(' | ') }; })()`);
        if (!s) { died = true; out.seq.push('reload'); await sleep(150); continue; }
        const line = `scene=${s.scene} black=${s.black} card=${s.card} phase=${s.phase} pause=${s.pause} lock=${s.lock} "${s.line}"`;
        if (out.seq[out.seq.length - 1] !== line) out.seq.push(line);
        if (s.black || (s.scene && /^end\d/.test(s.scene))) died = true;
        if (s.scene && /^end\d/.test(s.scene)) {
          out.movie = s.scene;
          if (!movieShot && on.movie) { movieShot = true; await sleep(2500); await on.movie(); }
        }
        if (s.card) { out.how = 'card'; break; }
        if (died && /Ending \d/.test(s.line) && !s.scene && !captionShot && on.caption) { captionShot = true; await on.caption(); }
        clear = died && !s.scene && !s.black ? clear + 1 : 0;
        if (clear >= 4) { out.how = 'caption'; break; }
        await sleep(150);
      }
      return out;
    },
    /** The journal's tab now. */
    tab: () => S.eval(`document.querySelector('.journal-tab.active:not(.journal-tool)')?.textContent.trim() ?? null`),
    /** Turns the open journal to the tab whose name starts with `name`, with Q, as a player under the pointer lock does. */
    turnTo: async (name) => {
      for (let i = 0; i < 9; i++) {
        if ((await G.tab())?.startsWith(name)) return true;
        await S.key('KeyQ');
        await sleep(300);
      }
      return false;
    },
    /** What the gun's HUD holds: the bullets, the Husks still standing, the label under the crosshair. */
    gun: () => S.eval(`(() => { const g = game.ui.storyView.hud && game.ui.storyView.hud.gun; const a = __smoke.find('.gun-aim');
      return g ? { bullets: g.bullets, husks: g.targets.filter((t) => t.kind === 'husk').map((t) => t.id), label: a ? a.textContent : '' } : null; })()`),
    /** Turns the view onto a target with the mouse, a few moves until the crosshair is on its chest. */
    aim: async (kind, id) => {
      for (let i = 0; i < 8; i++) {
        const d = await S.eval(`(() => { const g = game.ui.storyView.hud && game.ui.storyView.hud.gun; const t = g && g.targets.find((t) => t.kind === ${q(kind)} && t.id === ${q(id)}); if (!t) return null;
          const p = game.player, dist = Math.hypot(t.x - p.x, t.z - p.z), h = t.kind === 'husk' ? 1.9 * t.size : 1.75;
          let yaw = Math.atan2(t.x - p.x, -(t.z - p.z)) - p.yaw; yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
          return { yaw, pitch: Math.atan2(h * 0.55 - 1.7, dist) - p.pitch }; })()`);
        if (!d) return false;
        if (Math.abs(d.yaw) < 0.004 && Math.abs(d.pitch) < 0.004) return true;
        await G.turn(d.yaw, d.pitch);
      }
      return true;
    },
    /** The left button, pressed where the pointer is: under the lock the mouse's place does not matter, and moving it would turn the view. */
    fire: async () => {
      await S.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: BIG.w / 2, y: BIG.h / 2, button: 'left', buttons: 1, clickCount: 1 });
      await sleep(40);
      await S.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: BIG.w / 2, y: BIG.h / 2, button: 'left', buttons: 0, clickCount: 1 });
      await sleep(250);
    },
    /** A New Game (the chapters are gone: beta stage 01), at its first day's morning. The steps that called a later chapter pin the retired story; stage 14 rewrites them. */
    chapter: async (_n, endings) => {
      await S.load('', fresh(endings));
      await G.start();
      await G.toDay();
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
    /** 1. The content notice first, Continue brings the title, and the title carries the new name. */
    boot: async () => {
      await S.load('', { [KEYS.notice]: null, [KEYS.endings]: null, [KEYS.slot]: null, [KEYS.marks]: null });
      G.check((await S.has('.menu-notice')) && (await S.text()).includes('Before you play'), 'the content notice comes first');
      await G.both('notice');
      await S.press('button', 'Continue', true);
      await S.wait(`!__smoke.find('.menu-notice')`, 5, 'the notice to close');
      G.check((await S.text()).join(' ').replace(/\s+/g, ' ').includes('THE MAZE OF FORGOTTEN NAMES'), 'Continue brings the title, and it carries the new name');
      G.check((await S.eval('document.title')) === 'The Maze of Forgotten Names', "the tab's name is The Maze of Forgotten Names");
      G.check((await stored(KEYS.notice)) === '1', 'the notice is marked seen');
      await hint('on the title');
      await G.both('title');
    },

    /** 2. New Game in slot 3: the opening plays and skips, you can walk, and the HUD, the guide card and the pin show. */
    newgame: async () => {
      await S.load('', fresh(null, { [KEYS.graphics]: null }));
      await G.start(1, async () => {
        G.did('the first-start graphics card comes before the first run');
        await G.both('first-start');
      });
      const s = await G.state();
      G.check(s.scene === 'found', `the opening scene plays (${s.scene})`);
      await sleep(5000);
      await G.sceneBoth('the opening scene', 'opening');
      await G.skip();
      G.check(!(await G.state()).scene, 'holding Space skips the rest of it');
      await S.wait(`!!__smoke.find('.dialogue')`, 10, "Rook's talk");
      await G.shot('rook-talk');
      await S.key('Digit1');
      await sleep(800);
      await G.leaveTalk();
      await S.wait(PLAYING, 10, 'play after the talk');
      await walks('you can walk');
      const yaw = (await G.state()).yaw;
      await S.mouseMove(700, 400);
      await S.mouseMove(790, 400);
      await sleep(200);
      G.check(Math.abs((await G.state()).yaw - yaw) > 0.01, "the mouse's travel turns the view");
      const hud = await S.text();
      G.check(hud.some((t) => /^Day \d+/.test(t)), 'the HUD shows the day');
      G.check(hud.includes('Today'), 'the guide card (Today) shows');
      G.check(await S.has('.hud-pin'), `the mission pin shows (${await S.eval(`__smoke.find('.hud-pin')?.textContent ?? ''`)})`);
      G.check((await stored(KEYS.slot)) !== null, 'the run is saved in slot 3');
      await G.both('hud');
    },

    /** 3. Ending 10, twice: the movie and the full card the first time, the short card the second (held until its button), and play goes on from the dawn before. */
    ending10: async () => {
      await S.load('', fresh());
      await G.start(1);
      await G.skip();
      await S.maybe(`!!__smoke.find('.dialogue')`, 6);
      await G.finishTalk();
      await G.settle('after the opening');
      const first = await G.die({ movie: async () => { await G.sceneHud("ending 10's movie"); await G.shot('ending10-movie'); } });
      G.note(`first death: ${first.seq.join(' > ')}`);
      G.check(first.movie, "the first death plays ending 10's movie");
      if (!G.check(first.how === 'card', 'then the full ending card is up')) throw new Error('no ending card after the first death');
      const card = await S.text();
      G.check(card.some((t) => t.includes('Ending 10')) && card.includes('Go on from dawn'), `the card reads: ${card.filter((t) => !/^[A-Z]{1,2}$/.test(t)).slice(-6).join(' / ')}`);
      await G.both('ending10-card');
      await S.press('button', 'Go on from dawn', true);
      await G.settle('after the card');
      let s = await G.state();
      G.check(s.phase !== 'night' && s.phase !== 'dusk', `play goes on from the dawn before (day ${s.day}, ${s.phase}, ${Math.round(s.t)} s in)`);
      await walks('you can walk again');
      await G.shot('after-ending10');
      const second = await G.die();
      G.note(`second death: ${second.seq.join(' > ')}`);
      G.check(!second.movie, 'the second death plays no movie');
      if (!G.check(second.how === 'card', 'and the short card comes up')) throw new Error('no card after the second death');
      const again = await S.eval(`(() => { const c = __smoke.find('.ending-card'), t = (s) => { const e = c.querySelector(s); return e && __smoke.shown(e) ? e.textContent.trim() : null; };
        return { title: t('.ending-card-title'), kind: t('.ending-card-kind'), reveal: t('.ending-card-reveal'), note: t('.ending-card-note'), buttons: [...c.querySelectorAll('button')].filter(__smoke.shown).map((b) => b.textContent.trim()) }; })()`);
      G.check(/^Ending 10/.test(again.title ?? '') && !!again.reveal && again.note === null && again.buttons.join() === 'Go on from dawn',
        `it is the short one: ${again.title} / ${again.kind} / its one line "${again.reveal}" / the button ${again.buttons.join(', ')}${again.note ? ` / and the note "${again.note}"` : ''}`);
      await sleep(6000);
      s = await G.state();
      G.check((await S.has('.ending-card')) && s.pause !== null, `and it is held until its button (6 s on it is still up: pause=${s.pause})`);
      const againShot = G.name('ending10-again');
      await S.shot(againShot);
      await S.phone(true);
      const under = await S.eval(`(() => { const c = document.querySelector('.fade-caption'), b = document.querySelector('.ending-card-box'); if (!__smoke.shown(c) || !b) return null;
        const r = c.getBoundingClientRect(), q = b.getBoundingClientRect(); return r.top >= q.top && r.bottom <= q.bottom ? null : c.textContent.trim(); })()`);
      G.check(under === null, `at 568x320 nothing of the black's own caption shows from under the short card${under ? `: "${under}" is in sight below it` : ''}`);
      await S.shot(againShot);
      await S.phone(false);
      await S.press('button', 'Go on from dawn', true);
      await G.settle('after the short card');
      s = await G.state();
      G.check(s.phase !== 'night' && s.phase !== 'dusk', `play goes on from the dawn before again (day ${s.day}, ${s.phase})`);
      await walks('you can walk again');
      const book = JSON.parse((await stored(KEYS.endings)) ?? '{}');
      G.check(book[10]?.times === 2, `the endings book holds ending 10 twice (${q(book)})`);
    },

    /**
     * 6. A chapter 4 start: the council called at the fire at dusk, the exit night, the door's panel, the gun with its
     * crosshair, count and a Husk's name, a shot Husk's memory, the twenty shots, an exit ending with its movie and its
     * card, and the lines the People tab holds after it.
     */
    chapter4: async () => {
      await G.chapter(4, bookOf(3));
      G.did('with a final ending in the book, New Game offers the chapters, and chapter 4 starts');
      // BS-3: the council is called in the first talk with Rook, so his keepsake ask is still waiting when the scene opens.
      await G.clock(`game.clock.timePoint().phase === 'dusk'`, 30);
      // SM2-2: at dusk the gates are closing, so in the Yard a run day's card gives way to the mission done at the fire.
      // It is read twice: as dusk begins, and standing by Rook at the fire before a word is said.
      const councils = (c) => /The council/.test(c) && c.includes('Tell Rook the way out is found, at the evening fire.') && !/\bRun:|Your run/.test(c);
      const chip = () => S.eval(`(__smoke.find('.hud-duty')?.innerText ?? '(no chip)').trim().replace(/\\s*\\n\\s*/g, ' / ')`);
      const duskCard = await G.card();
      G.check(councils(duskCard), `as dusk begins on the council's day the Today card is the council's, not the day's run (${duskCard}); the chip under it reads: ${await chip()}`);
      await S.wait(`game.peopleSystem.poses.some((p) => p.id === 'rook' && p.onStage && p.activity === 'fire')`, 45, 'Rook at the fire');
      let fireCard = null;
      for (let i = 0; ; i++) {
        try {
          await G.reach(() => G.person('rook'), 'talk:rook');
          if (fireCard === null) {
            fireCard = await G.card();
            const phase = await S.eval('game.clock.timePoint().phase');
            G.check(phase === 'dusk' && councils(fireCard), `by Rook at the fire, at ${phase} on the council's day, the Today card is the council's (${fireCard}); the chip under it reads: ${await chip()}`);
            await G.shot('dusk-card-at-the-fire');
          }
          await G.talkTo('rook');
          break;
        } catch (e) {
          if (i === 3) throw e; // he may still be walking to his seat
          await sleep(2000);
        }
      }
      const offer = await G.talk();
      G.check(offer.replies.some((r) => r.includes('Call them')), `at the fire at dusk Rook offers the council (${offer.replies.join(' | ')})`);
      await G.reply('Call them');
      await S.wait(`game.cutscene.playingId === 'council'`, 10, 'the council');
      G.did('Rook calls the council');
      const own = await S.eval(`(async () => (await import('/src/story/scenes/index.ts')).SCENES.council.lines.map((l) => l.text))()`);
      const rows = new Set(), toasts = new Set();
      const listen = async (ms) => {
        for (const until = Date.now() + ms; Date.now() < until;) {
          const now = await S.eval(`({ rows: [...document.querySelectorAll('.cutscene-row:not([hidden])')].filter(__smoke.shown).map((e) => e.textContent), toast: __smoke.find('.toast')?.textContent.trim() ?? '' })`);
          for (const r of now.rows) rows.add(r);
          if (now.toast) toasts.add(now.toast);
          await sleep(400);
        }
      };
      await listen(6000);
      await G.sceneBoth('the council', 'council');
      await listen(6000);
      await G.shot('council-later');
      G.check(rows.size > 0 && [...rows].every((r) => own.some((t) => r.endsWith(t))), `the council opens with its own lines only (${[...rows].join(' | ')})`);
      G.check(![...toasts].some((t) => /asked for your help/.test(t)), `and no keepsake ask's toast comes up inside the scene${toasts.size ? ` (toasts in it: ${[...toasts].join(' | ')})` : ''}`);
      await G.skip();
      await S.wait(`!!__smoke.find('.dialogue')`, 15, "Rook's question after the council");
      await G.reply('Tomorrow night');
      if (await G.talk()) await G.reply('ready');
      await G.leaveTalk();
      const day = (await G.state()).day;
      G.check((await S.eval('game.story.final && game.story.final.day')) === day + 1, 'the exit night is set for tomorrow');
      await sleep(1500);
      if (G.seen('Rook asked for your help')) G.note('his keepsake ask comes after that talk, back in play (the toast: Rook asked for your help)');
      G.shortcut('the night and the day before the exit night are waited out in the yard at 60x');
      await S.eval('game.player.x = 0; game.player.z = 6; game.timeScale = 60');
      for (let i = 0; ; i++) {
        const s = await G.state();
        if (s.scene === 'finalStart') break;
        if (s.scene) await G.skip();
        if (i > 600) throw new Error(`the exit night did not start: day ${s.day} ${s.phase}`);
        await sleep(200);
      }
      await S.eval('game.timeScale = 1');
      G.did('at the next dusk the exit night starts (finalStart)');
      await sleep(1500);
      await G.sceneBoth("the exit night's start", 'exit-night-starts');
      await S.wait('!game.cutscene.playingId', 60, 'its scene to end');
      await S.wait(PLAYING, 5, 'play');
      // BS-9, SM2-1: on the exit night the Today card is the night's own, on the walk and at the stand. From the moment
      // play is back after the start scene the card is read every 0.1 s for three seconds, and one reading of the day's
      // run fails: the card turns on the frame the story takes the night, so there is no moment it may still show it.
      const cardAt = Date.now(), runReads = [];
      let walkCard = '';
      for (let i = 0; i < 30; i++) {
        walkCard = await G.card();
        if (/\bRun:|Your run/.test(walkCard)) runReads.push(`at ${((Date.now() - cardAt) / 1000).toFixed(1)} s: ${walkCard}`);
        await sleep(100);
      }
      const sawRun = runReads.length ? `it did in ${runReads.length} of 30 readings, ${runReads.slice(0, 3).join('; ')}, the last at ${runReads[runReads.length - 1].slice(3, runReads[runReads.length - 1].indexOf(' s:') + 2)}; then: ` : '';
      G.check(runReads.length === 0, `after the exit night's start scene the Today card never shows the day's run, read every 0.1 s for 3 s (${sawRun}${walkCard})`);
      await G.walk(2500);
      await G.turn(Math.PI);
      await sleep(1500);
      await G.shot('exit-night-column');
      G.shortcut('the walk to the exit door (445 m) is not played: the player is put at the door');
      await S.eval(`(async () => { const g = await import('/src/core/grid.ts'); const e = game.world.exit, c = g.cellCenter(e.cell), a = g.anchorOf(e.cell, e.side), p = game.player;
        p.x = c.x; p.z = c.z; p.yaw = Math.atan2(a.x - p.x, -(a.z - p.z)); p.pitch = 0; })()`);
      await sleep(800);
      G.check((await G.use()) === 'exit', 'the exit door offers its panel');
      await S.key('KeyE');
      await S.wait('game.ui.exitPanel.isOpen', 5, 'the exit panel');
      const panel = G.name('exit-panel');
      await S.shot(panel);
      await S.press('.exit-action', 'Close', true);
      await S.wait(PLAYING, 5, 'play after Close');
      // The phone's picture is taken a phone's own way in: its Use button.
      await S.phone(true);
      await S.press('.touch-use');
      await S.wait('game.ui.exitPanel.isOpen', 5, 'the exit panel by touch');
      await S.shot(panel);
      // BS-12: a mouse press after a touch, the panel still up: the pointer stays free, so its glyphs can be clicked.
      await S.phone(false);
      const free = await S.eval(`({ open: game.ui.exitPanel.isOpen, locked: __smoke.locked })`);
      G.check(free.open && !free.locked, `back on the mouse with the panel up, the panel stays and the pointer stays free (open=${free.open}, pointer locked=${free.locked})`);
      if (free.locked) {
        await S.key('Escape');
        await sleep(600);
        if (await S.has('button', 'Resume', true)) await S.press('button', 'Resume', true);
      }
      if (!(await S.eval('game.ui.exitPanel.isOpen'))) {
        await S.wait(PLAYING, 10, 'play before the panel is opened again');
        await S.key('KeyE');
        await S.wait('game.ui.exitPanel.isOpen', 5, 'the exit panel again');
      }
      for (const g of await S.eval('game.ui.exitPanel.model.code')) {
        await S.press(`.exit-key[data-glyph="${g}"]`);
        await sleep(150);
      }
      await S.wait(`game.cutscene.playingId === 'ending'`, 10, 'the door to open');
      G.did('the six glyphs, each clicked with the mouse, open the door');
      await sleep(5000);
      await G.sceneHud('the door opening');
      await G.shot('exit-door-opens');
      await S.wait(`!game.cutscene.playingId && !!(game.ui.storyView.hud && game.ui.storyView.hud.gun)`, 40, 'the gun');
      await S.wait(PLAYING, 5, 'play at the stand');
      const standCard = await G.card();
      G.check(!/\bRun:|Your run/.test(standCard), `at the stand the Today card offers no day's run (${standCard})`);
      let gun = await G.gun();
      G.check(gun.bullets === 20 && gun.husks.length === 20, `the gun is up: ${gun.bullets} bullets, ${gun.husks.length} Husks`);
      const husks = gun.husks;
      const holds = await S.eval(`(async () => { const h = await import('/src/people/husks.ts'); return { lines: h.HUSK_HOLDS, owners: Object.fromEntries(game.ui.storyView.hud.gun.targets.filter((t) => t.kind === 'husk').map((t) => [t.id, h.ownerOf(t.id)])) }; })()`);
      const ivo = husks.find((id) => holds.owners[id] === 'ivo') ?? husks[3];
      await G.aim('husk', ivo);
      await sleep(300);
      gun = await G.gun();
      G.check(await S.has('.gun-cross'), 'the crosshair shows');
      G.check((await S.text()).includes('Bullets 20'), 'the bullet count shows');
      G.check(/Husk$/.test(gun.label), `a Husk's name shows under the crosshair (${gun.label})`);
      // BS-6: on the phone the use prompt lies over nothing of the gun's HUD.
      const aimed = G.name('gun-aim');
      await S.shot(aimed);
      await S.phone(true);
      const prompt = await S.eval(`(() => { const p = document.querySelector('.prompt'); return { text: __smoke.shown(p) ? p.textContent.trim() : null,
        over: ['.gun-aim', '.gun-bullets', '.gun-cross', '.gun-hint'].filter((s) => __smoke.over(p, document.querySelector(s))) }; })()`);
      G.check(prompt.over.length === 0, `at 568x320 the use prompt (${prompt.text ?? 'put away'}) lies over nothing of the gun's HUD${prompt.over.length ? `: it covers ${prompt.over.join(', ')}` : ''}`);
      await S.shot(aimed);
      await S.phone(false);
      await S.wait(PLAYING, 5, 'play at the stand');
      // A shot Husk gives up what it held: its person's line, kept on their card in the People tab.
      const lineNow = `(() => { const r = [...document.querySelectorAll('.cutscene-row.cutscene-live')].find(__smoke.shown); return r ? r.textContent : null; })()`;
      const from = S.sawNow.size;
      await G.aim('husk', ivo);
      await sleep(120);
      await G.fire();
      const said = await S.maybe(lineNow, 6);
      G.check((await G.gun())?.bullets === 19, 'a shot spends a bullet');
      G.check(!!said && said.endsWith(holds.lines.ivo), `the shot Husk gives its person's line: ${said}`);
      const lineShot = G.name('husk-line');
      await S.shot(lineShot);
      await S.phone(true);
      if (await S.eval(lineNow)) await S.shot(lineShot);
      else G.note('the line was gone before the phone picture could be taken');
      await S.phone(false);
      await S.wait(PLAYING, 5, 'play at the stand');
      const freed = JSON.parse((await stored(KEYS.endings)) ?? '{}').freed ?? [];
      G.check(freed.includes('ivo'), `and the endings book keeps who is free (${freed.join(', ')})`);
      let fired = 1;
      const lines = new Set(said ? [said] : []);
      for (const id of husks) {
        if (id === ivo || !(await G.aim('husk', id))) continue;
        await sleep(120);
        const before = (await G.gun())?.bullets;
        await G.fire();
        const after = (await G.gun())?.bullets ?? 0;
        if (before !== undefined && after === before - 1) fired++;
        const line = await G.peek(lineNow);
        if (line) lines.add(line);
        if (fired === 7) await G.shot('husks-hit');
      }
      G.check(fired === 20, `twenty shots fired, one at each Husk (${fired}); ${lines.size} of their lines were up as the shots went`);
      let movie = null;
      for (let i = 0; i < 400; i++) {
        const s = await G.state();
        if (s.scene && !movie) {
          movie = s.scene;
          await sleep(3000);
          await G.sceneBoth("the exit ending's movie", 'exit-ending-movie');
        }
        if (s.status !== 'playing' && !s.scene) break;
        await sleep(200);
      }
      G.check(movie !== null && /^end/.test(movie), `the exit ending plays its movie (${movie})`);
      await S.wait(`!!__smoke.find('button', 'Title', true)`, 30, 'the end screen');
      const end = (await S.text()).filter((t) => /Ending|Went out|Stayed/.test(t));
      G.check(end.some((t) => /^Ending \d+/.test(t)), `the ending's card is up: ${end.join(' / ')}`);
      await G.both('exit-ending-card');
      G.note(`the endings book after it: ${await stored(KEYS.endings)}`);
      // After the ending the lines are on their people's cards.
      await S.press('button', 'Try the exit again', true);
      await G.settle('after Try the exit again');
      await S.key('Tab');
      await S.wait('game.ui.journal.isOpen', 5, 'the journal');
      await G.turnTo('People');
      const people = await S.eval(`[...document.querySelectorAll('.journal-person')].map((c) => ({ name: c.querySelector('.journal-person-name')?.textContent.trim() ?? '', held: c.querySelector('.journal-person-held')?.textContent.trim() ?? null }))`);
      const his = people.find((p) => p.name === 'Ivo')?.held ?? null;
      G.check(his === `“${holds.lines.ivo}”`, `after the ending Ivo's card on the People tab holds his line: ${his}`);
      const held = people.filter((p) => p.held);
      G.check(held.length === fired, `${held.length} cards hold a line, one for each Husk shot${held.some((p) => p.name === 'You') ? ', your own among them' : ''}`);
      await G.both('people-held');
      const lena = [...Object.values(holds.lines), ...[...S.sawNow].slice(from), ...held.map((p) => p.held)].filter((t) => /\bLena\b/.test(t));
      G.check(lena.length === 0, `no line at the stand, in the ending or on the People tab says "Lena"${lena.length ? `: ${lena.join(' | ')}` : ''}`);
    },

    /**
     * 4. The journal: every tab at both sizes; on the Missions tab the request cards, the wheel's mark, T's pin and the
     * Done list; on the phone a tap's pin; and the duty board's cards and pin.
     */
    journal: async () => {
      await G.chapter(4, bookOf(3, 10));
      // Rook asks after a talk that closes in play, which puts a second card on the board: one to pin besides the story's.
      await G.talkTo('rook');
      await G.leaveTalk();
      await sleep(1200);
      // His ask's toast and spoken line are let go by first, so the journal's pictures are of the journal.
      await S.maybe(`!__smoke.find('.toast') && ![...document.querySelectorAll('.cutscene-row')].some(__smoke.shown)`, 20);
      const hudPin = () => S.eval(`__smoke.find('.hud-pin')?.textContent ?? ''`);
      const pin0 = await hudPin();
      await S.key('Tab');
      await S.wait('game.ui.journal.isOpen', 5, 'the journal');
      G.did('Tab opens the journal');
      const tabs = await S.eval(`[...document.querySelectorAll('.journal-tab:not(.journal-tool)')].map((t) => t.textContent.trim().replace(/[\\d/ ]+$/, ''))`);
      G.check(tabs.join() === 'Map,Schedule,Pages,Code,People,Missions,Endings', `its tabs: ${tabs.join(', ')}`);
      for (const name of tabs) {
        if (!G.check(await G.turnTo(name), `Q turns to the ${name} tab`)) continue;
        const pane = await S.eval(`(() => { const p = [...document.querySelectorAll('.journal-pane')].find(__smoke.shown); return p ? p.innerText.replace(/\\s+/g, ' ').slice(0, 70) : null; })()`);
        G.check(pane !== null, `its pane shows (${pane}...)`);
        const shot = G.name(`journal-${name.toLowerCase()}`);
        await S.shot(shot);
        // BS-5: on the small phone a pane is taller than the 116 px window it had (the map keeps its square), it lies
        // inside the screen, and no text of the journal runs off it.
        await S.phone(true);
        const small = await S.eval(`(() => { const p = [...document.querySelectorAll('.journal-pane, canvas.journal-map')].find(__smoke.shown); if (!p) return null; const r = p.getBoundingClientRect();
          return { what: p.tagName === 'CANVAS' ? 'map' : 'pane', w: Math.round(r.width), h: Math.round(r.height), inside: r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1,
            past: __smoke.layout('.journal').filter((l) => l.why === 'past the window').map((l) => l.el + ' "' + l.text + '"') }; })()`);
        G.check(!!small && (small.what === 'map' || small.h > 116) && small.inside && small.past.length === 0,
          small ? `at 568x320 its ${small.what} is ${small.w} x ${small.h} px${small.inside ? ', inside the screen' : ', NOT inside the screen'}, and no text of the journal runs off it${small.past.length ? `: but ${small.past.join(', ')}` : ''}` : 'at 568x320 its pane shows');
        await S.shot(shot);
        await S.phone(false);
      }
      await G.turnTo('Missions');
      const missions = () => S.eval(`(() => { const p = document.querySelector('.journal-missions'), pr = p.getBoundingClientRect();
        const title = (c) => (c ? c.querySelector('.journal-mission-title').textContent.replace(/^[^A-Za-z]+/, '').trim() : null);
        const done = [...p.querySelectorAll('.journal-mission.done')], last = done.length ? done[done.length - 1].getBoundingClientRect() : null;
        return { keys: __smoke.find('.journal-missions-keys')?.textContent ?? null, open: [...p.querySelectorAll('.journal-mission.open')].map(title),
          marked: title(p.querySelector('.journal-mission.current')), pinned: title(p.querySelector('.journal-mission.pinned')), done: done.map((d) => d.textContent.trim()),
          lastDoneIn: !!last && last.top >= pr.top - 1 && last.bottom <= pr.bottom + 1, scroll: Math.round(p.scrollTop) }; })()`);
      let m = await missions();
      // The request cards: a person's next story step, and the daily asks.
      const stories = m.open.filter((t) => /'s story$/.test(t)), asks = m.open.filter((t) => /^(A bowl for |Herbs for Juno$|Resin for Ewan$)/.test(t));
      G.check(stories.length > 0, `a person's next story step has its card (${stories.join(', ')})`);
      G.check(asks.length > 0, `and the daily asks have theirs (${asks.join(', ')})`);
      // BS-1: under the pointer lock there is no cursor for a Pin button, so the wheel moves a mark from card to card
      // and T pins the marked one.
      const s0 = await G.state();
      G.check(s0.lock && /Wheel/.test(m.keys ?? '') && /\bT\b/.test(m.keys ?? ''), `with the pointer locked, the tab names its keys: ${m.keys}`);
      const before = await S.eval('game.story.pin');
      const marks = [m.marked];
      for (let i = 0; i < 2; i++) {
        await G.wheel();
        marks.push((await missions()).marked);
      }
      G.check(marks.every(Boolean) && new Set(marks).size === 3, `the wheel moves the mark from card to card: ${marks.join(' > ')}`);
      // The arrows do the wheel's work, for a player with no wheel.
      await S.key('ArrowDown');
      await sleep(250);
      const below = (await missions()).marked;
      await S.key('ArrowUp');
      await sleep(250);
      const back = (await missions()).marked;
      G.check(!!below && !marks.includes(below) && back === marks[2], `and so do the arrow keys: Down to ${below}, Up back to ${back}`);
      await G.shot('missions-marked');
      await S.key('KeyT');
      await sleep(500);
      m = await missions();
      const pin = await S.eval('game.story.pin');
      G.check(pin !== before && m.pinned === marks[2], `T pins the marked card (${before} to ${pin}; the tab says Pinned on: ${m.pinned})`);
      // BS-4: past the last card the wheel scrolls on, to the end of the Done list.
      let notches = 0;
      for (; notches < 30 && !m.lastDoneIn; notches++) {
        await G.wheel();
        m = await missions();
      }
      G.check(m.done.length > 0 && m.lastDoneIn, `the wheel goes on to the Done list: the last of its ${m.done.length} rows is in sight after ${notches} more notches (${m.scroll} px down)`);
      const twice = [...new Set(m.done.filter((d, i) => m.done.indexOf(d) !== i))];
      G.check(twice.length === 0, `no title is in the Done list twice${twice.length ? `: but ${twice.join(', ')} ${twice.length === 1 ? 'is' : 'are'}` : ` (${m.done.slice(-3).join(', ')} at its end)`}`);
      await G.shot('missions-done');
      await S.key('Tab');
      await S.wait(PLAYING, 5, 'play after the journal');
      await sleep(400);
      const pin1 = await hudPin();
      G.check(pin1 !== pin0 && pin1.includes(marks[2]), `and the HUD's pin changes: "${pin0}" to "${pin1}"`);
      await G.shot('pin-changed');
      // The phone: a tap on a card's Pin.
      await S.phone(true);
      await S.press('.touch-journal');
      await S.wait('game.ui.journal.isOpen', 5, 'the journal by touch');
      await S.press('.journal-tab', 'Missions');
      await sleep(400);
      G.note(`in touch mode the keys line is ${(await S.has('.journal-missions-keys')) ? 'still shown' : 'put away: the Pin buttons are pressed'}`);
      await S.press('button.journal-pin');
      await sleep(500);
      const pin2 = await S.eval('game.story.pin');
      G.check(pin2 !== pin, `on the phone a tap on a card's Pin pins it (${pin} to ${pin2})`);
      await S.shot(G.name('journal-pinned'));
      await S.press('.journal-close');
      await sleep(600);
      const pin3 = await hudPin();
      G.check(pin3 !== pin1 && pin3 !== '', `the HUD's pin changes: "${pin1}" to "${pin3}"`);
      await S.shot(G.name('pin-changed'));
      await S.phone(false);
      await S.wait(PLAYING, 5, 'play');
      // The duty board: its request cards, and a click's pin (the board frees the mouse).
      await G.reach(() => S.eval(`(() => { const a = game.duties.anchors(game.clock.timePoint()).find((a) => a.target.kind === 'board'); return a ? { x: a.x, z: a.z } : null; })()`), 'board', 1.2);
      await S.key('KeyE');
      await S.wait(`!!__smoke.find('.mission-board')`, 5, 'the mission board');
      G.did('E at the duty board opens the mission board');
      const asked = await S.eval(`game.ui.storyView.board.requests.map((r) => r.title)`);
      const onBoard = await S.eval(`__smoke.find('.mission-board').innerText`);
      G.check(asked.length > 0 && asked.every((t) => onBoard.includes(t)), `the board carries the request cards: ${asked.join(', ')}`);
      // BS-7: on the phone the mini map does not lie over the board.
      const board = G.name('mission-board');
      await S.shot(board);
      await S.phone(true);
      G.check(!(await S.eval(`__smoke.over(document.querySelector('.mini-map'), document.querySelector('.mission-board-sheet'))`)), 'at 568x320 the mini map does not lie over the mission board');
      await S.shot(board);
      await S.phone(false);
      await S.press('.mission-board [data-pin]');
      await sleep(500);
      G.check((await S.eval('game.story.pin')) !== pin2, `on the desktop a click on the board's Pin pins a mission (${pin2} to ${await S.eval('game.story.pin')})`);
      await S.press('.mission-board-close');
      await S.wait(PLAYING, 5, 'play after the board');
      G.check((await hudPin()) !== pin3, `and the HUD's pin changes again: "${pin3}" to "${await hudPin()}"`);
      await G.shot('pin-from-board');
    },

    /** 5. The endings book on the title, and Export then Import keeping the book. */
    book: async () => {
      const found = async () => (await S.text()).find((t) => /found$/.test(t)) ?? null;
      const openBook = async () => {
        await S.press('button', 'Endings', true);
        await S.wait(`!!__smoke.find('.endings-box')`, 5, 'the endings book');
      };
      await S.load('', fresh(bookOf(3, 10)));
      await openBook();
      G.check((await found()) === '2 / 20 found', `the title's Endings opens the book (${await found()})`);
      await G.both('title-endings');
      await S.press('.endings-box button', 'Close', true);
      await G.start(1);
      await G.skip();
      await S.maybe(`!!__smoke.find('.dialogue')`, 6);
      await G.finishTalk();
      await G.settle('after the opening');
      await S.key('Escape');
      await sleep(600);
      G.check(await S.has('button', 'Export save', true), 'Esc brings the pause menu');
      await hint('on the pause menu');
      await G.both('pause-menu');
      await S.press('button', 'Export save', true);
      for (let i = 0; i < 100 && !S.downloaded.some((d) => d.done); i++) await sleep(100);
      const got = S.downloaded.find((d) => d.done);
      if (!got) throw new Error('Export save downloaded nothing');
      const file = join(S.downloads, got.name);
      const data = JSON.parse(readFileSync(file, 'utf8'));
      G.check(!!data.book && !!data.book[3] && !!data.book[10], `Export save downloads ${got.name}, the endings book in it (endings ${Object.keys(data.book ?? {}).join(' and ')})`);
      // Another browser: no book, an empty slot 3.
      await S.load('', fresh(null));
      await openBook();
      G.check((await found()) === '0 / 20 found', `with the storage cleared the book is empty (${await found()})`);
      await S.press('.endings-box button', 'Close', true);
      await S.chooseFile(file, () => G.slot('Import'));
      const label = await S.wait(`(() => { const l = [...document.querySelectorAll('.menu-slot-label')].find((l) => l.textContent.startsWith('Slot ${SLOT}')); return l && !/Empty/.test(l.textContent) ? l.textContent : null; })()`, 5, 'the imported save in slot 3');
      G.did(`Import puts the file in slot 3 (${label})`);
      const book = JSON.parse((await stored(KEYS.endings)) ?? '{}');
      G.check(!!book[3] && !!book[10], `and the endings book comes back with it (${q(book)})`);
      await openBook();
      G.check((await found()) === '2 / 20 found', `the title's book shows them again (${await found()})`);
      await G.both('title-endings-imported');
      await S.press('.endings-box button', 'Close', true);
      await G.slot('Continue');
      await S.wait(`!!window.game && game.run.status === 'playing'`, 120, 'the imported run');
      await G.settle('in the imported run');
      G.did('Continue plays the imported run');
    },

    /** 7. The wrong password: the keypad at both sizes, Escape then a click, the known code, the self-talk scene, ending 9, and the false name's card. */
    password: async () => {
      await S.load('', fresh(bookOf(3)));
      await G.start(2);
      // BS-9: a chapter starts at dawn, and its Today card is the dawn's, not last night's.
      const dawn = await G.card();
      G.check(dawn.includes('The gates are opening: the day starts soon') && !dawn.includes('Sleep on your bedroll'), `at a chapter's first dawn the Today card fits the hour (${dawn})`);
      await G.shot('chapter-start');
      await G.toDay();
      const name = await S.eval('game.story.name');
      const site = await S.eval(`(async () => (await import('/src/story/box.ts')).boxSite())()`);
      const toBox = async () => {
        G.shortcut('the player is put on the spot in front of the box');
        await S.eval(`(() => { const p = game.player; p.x = ${site.spot.x}; p.z = ${site.spot.z}; p.yaw = Math.atan2(${site.at.x} - p.x, -(${site.at.z} - p.z)); p.pitch = -0.3; })()`);
        await sleep(600);
      };
      const openPad = async () => {
        await S.key('KeyE');
        await S.wait(`!!__smoke.find('.box-keypad')`, 5, 'the keypad');
        await sleep(300);
      };
      await toBox();
      G.check((await G.use()) === 'Key a password into the box', `at the box the use reads: ${await G.use()}`);
      await G.shot('box');
      await openPad();
      let s = await G.state();
      G.did(`E opens the keypad (pause=${s.pause}, pointer locked=${s.lock})`);
      const pad = G.name('keypad');
      await S.shot(pad);
      await S.key('Escape');
      await sleep(700);
      G.check(!(await S.has('.box-keypad')), 'Escape closes the keypad');
      s = await G.state();
      if (s.lock && !s.pause) G.did('and play goes on at once: the stand-in gives the pointer back with no click, as Chrome does when the page itself had let it go');
      else G.note(`after Escape: pause=${s.pause} locked=${s.lock}`);
      // The other way it goes, by the game's own note: the browser refuses the pointer after that Escape.
      await toBox();
      await openPad();
      await S.eval('__smoke.refuseLock(1)');
      await S.key('Escape');
      const menu = await S.maybe(`!!__smoke.find('.menu-pause')`, 5);
      s = await G.state();
      G.check(!!menu && !s.lock, `with the pointer refused after Escape, the run waits on its pause menu (${(await S.text()).find((t) => /resume/i.test(t)) ?? ''}; pause=${s.pause})`);
      await G.shot('keypad-escaped');
      await S.click(300, 820);
      if (await S.maybe(PLAYING, 4)) G.did('and one click on the view resumes play');
      else {
        G.problem('a click on the view beside the pause menu does not resume play');
        await S.press('button', 'Resume', true);
        await S.wait(PLAYING, 5, 'play after Resume');
      }
      await G.turn(Math.PI);
      await walks('and you can walk');
      // The phone's picture, a phone's own way in: its Use button.
      await toBox();
      await S.phone(true);
      await S.press('.touch-use');
      await S.wait(`!!__smoke.find('.box-keypad')`, 5, 'the keypad by touch');
      await sleep(300);
      await S.shot(pad);
      await S.press('.box-keypad button', 'Step away');
      await sleep(500);
      G.check(!(await S.has('.box-keypad')), 'on the phone Step away closes it');
      await S.phone(false);
      await S.wait(PLAYING, 5, 'play');
      await toBox();
      await openPad();
      const code = `${name[0].toUpperCase()}MICO`;
      await S.type(code);
      await sleep(300);
      await G.shot('keypad-known-code');
      await S.key('Enter');
      await S.wait(`game.cutscene.playingId === 'wrongCode'`, 10, 'the self-talk scene');
      G.did(`keying the known code (${code}) plays the self-talk scene`);
      await sleep(2500);
      await G.sceneHud('the self-talk scene');
      await G.shot('self-talk');
      const end = await G.ending({ movie: async () => { await G.sceneHud("ending 9's movie"); await G.shot('ending9-movie'); } });
      G.note(`ending 9: ${end.seq.join(' > ')}`);
      G.check(G.seen("Wait, why isn't the password right? It should be."), "you say: Wait, why isn't the password right? It should be.");
      G.check(end.movie === 'end9', `ending 9's movie plays (${end.movie})`);
      if (!G.check(end.how === 'card', 'then its ending card is up')) throw new Error('no ending card after the known code');
      const card = await S.text();
      G.check(card.some((t) => t.includes('Ending 9')), `the card reads: ${card.slice(-5).join(' / ')}`);
      await G.both('ending9-card');
      await S.press('button', 'Go on from dawn', true);
      await G.settle('after the card');
      await S.key('Tab');
      await S.wait('game.ui.journal.isOpen', 5, 'the journal');
      await G.turnTo('Missions');
      G.check((await S.text()).some((t) => t.includes('Who has the false name?')), 'with ending 9 in the book, the card Who has the false name? is on the Missions tab');
      await G.both('false-name-card');
    },

    /** 8. The truck: in, a drive, out, and wedged in a gate for the gate trap. */
    truck: async () => {
      await G.chapter(3, bookOf(3));
      G.shortcut("the truck is made to run by setting the story's flags m.truck and m.drivelesson by hand (her fix and Lio's lesson are not played)");
      await S.eval(`(() => { const f = game.people.story.flags, d = game.clock.timePoint().day; f['m.truck'] = d - 1; f['m.drivelesson'] = d - 1; })()`);
      await sleep(600);
      const truck = () => S.eval(`({ x: game.truck.pose.x, z: game.truck.pose.z, yaw: game.truck.pose.yaw, seated: !!game.truck.seated, jammed: game.truck.jammed })`);
      const toCab = async () => {
        const a = await S.eval(`(() => { const a = game.truck.anchors(game.clock.timePoint())[0]; return a ? { x: a.x, z: a.z, prompt: a.target.prompt } : null; })()`);
        if (!a) throw new Error('the truck offers no use');
        await G.stand(a.x, a.z, 1.0, -0.2);
        return a;
      };
      await toCab();
      const use = await G.use();
      G.check(/drive/i.test(use ?? ''), `at her cab the use reads: ${use}`);
      await G.both('truck');
      await S.wait(PLAYING, 5, 'play');
      await S.key('KeyE');
      await sleep(900);
      let t = await truck();
      G.check(t.seated, 'E gets you in');
      await S.keyDown('KeyW');
      await sleep(2500);
      await S.keyDown('KeyD');
      await sleep(1200);
      await S.keyUp('KeyD');
      await S.keyUp('KeyW');
      await sleep(400);
      const t2 = await truck();
      G.check(Math.hypot(t2.x - t.x, t2.z - t.z) > 2, `W drives her (${Math.hypot(t2.x - t.x, t2.z - t.z).toFixed(1)} m), and D turns her (${(t2.yaw - t.yaw).toFixed(2)} rad)`);
      await G.shot('truck-driving');
      await sleep(1500);
      G.check((await G.use()) === 'Get out', `in the seat the use reads: ${await G.use()}`);
      await S.key('KeyE');
      await sleep(900);
      G.check(!(await truck()).seated, 'E gets you out');
      await G.shot('truck-out');
      G.shortcut('for the gate trap the truck is put 14 m inside a gate, facing out, and driven forward from there (the nearest gate first, the next one when somebody stands in the gateway)');
      const gates = await S.eval(`(async () => { const T = await import('/src/core/truck.ts'); const t = game.truck.pose, near = T.nearestGate(t.x, t.z); return [near, ...['N', 'E', 'S', 'W'].filter((g) => g !== near)]; })()`);
      // In the morning a wayfinder stands in each gateway and she stops short of them, so this waits for the day's middle.
      await G.clock('game.clock.timePoint().t > 280', 30);
      let wedged = null;
      for (const gate of gates) {
        if ((await truck()).seated) {
          await S.key('KeyE');
          await sleep(900);
        }
        if ((await truck()).seated) throw new Error(`no way out of the seat: ${[...S.sawNow].filter((x) => /No room/.test(x)).pop() ?? ''}`);
        await S.eval(`(async () => { const T = await import('/src/core/truck.ts'); const t = game.truck.pose, j = T.jamPose(${q(gate)});
          t.x = j.x - Math.sin(j.yaw) * 14; t.z = j.z + Math.cos(j.yaw) * 14; t.yaw = j.yaw; t.speed = 0; })()`);
        await sleep(600);
        await toCab();
        await S.key('KeyE');
        await sleep(900);
        if (!(await truck()).seated) {
          G.note(`at the ${gate} gate E did not get you in (use: ${await G.use()})`);
          continue;
        }
        await S.keyDown('KeyW');
        const jam = await S.maybe('game.truck.jammed !== null', 12);
        await S.keyUp('KeyW');
        if (jam) { wedged = gate; break; }
        G.note(`at the ${gate} gate she did not wedge: ${[...S.sawNow].filter((x) => /stop short/.test(x)).pop() ?? q(await truck())}`);
      }
      G.check(wedged !== null, `driven out through the ${wedged} gate, she wedges in it`);
      await sleep(1200);
      G.check(G.seen("The truck's wedged in the"), `the toast: ${[...S.sawNow].find((x) => x.includes("The truck's wedged")) ?? ''}`);
      await G.shot('gate-trap');
      const s = await G.state();
      G.note(`after the jam: ${q(await truck())}; the player at (${s.x.toFixed(0)}, ${s.z.toFixed(0)}), use: ${s.use}`);
    },

    /** 9. A memory mission: Rook asks, his keepsake is found in the maze and given back. */
    memory: async () => {
      await G.chapter(4, bookOf(3));
      await G.talkTo('rook');
      const byDay = await G.talk();
      G.check(byDay.lines.some((l) => l.includes('Come to the fire at dusk')) && !byDay.replies.some((r) => r.includes('Call them')),
        `by day Rook sends you to the fire at dusk, and does not call the council yet (${byDay.lines[byDay.lines.length - 1]} [${byDay.replies.join(' | ')}])`);
      await G.leaveTalk();
      await sleep(1200);
      G.check(G.seen('Rook asked for your help'), 'after a talk Rook asks (the toast: Rook asked for your help. It\'s on the board.)');
      const card = await S.eval(`game.ui.storyView.board.requests.find((r) => r.id === 'memrook') ?? null`);
      G.check(card !== null, `his card is on the board: ${card?.title}: ${card?.what}`);
      G.shortcut("the walk to the keepsake and back is not played: the player is put by it, then by Rook");
      const at = await S.eval(`(async () => { const m = await import('/src/story/memories.ts'), g = await import('/src/core/grid.ts'); return g.cellCenter(m.fragmentCell(game.world, 'rook')); })()`);
      await G.stand(at.x, at.z, 0.8, -0.5);
      G.check((await G.use()) === 'Pick up the small brass bell', `at the keepsake the use reads: ${await G.use()}`);
      await G.both('keepsake');
      await S.wait(PLAYING, 5, 'play');
      await S.key('KeyE');
      await sleep(800);
      G.check(G.seen("You found Rook's small brass bell"), "E picks it up (You found Rook's small brass bell. Take it back to the base.)");
      await G.reach(() => G.person('rook'), 'Give Rook the small brass bell');
      G.did('by Rook the use reads: Give Rook the small brass bell');
      await G.shot('keepsake-give');
      await G.reach(() => G.person('rook'), 'Give Rook the small brass bell'); // he walks on while the picture is taken
      await S.key('KeyE');
      await sleep(1500);
      G.check(G.seen('Rook remembers.'), 'E gives it back, and Rook remembers');
      G.check(await S.eval(`Object.hasOwn(game.people.story.flags, 'm.memrook')`), 'the mission is done (m.memrook)');
      await G.shot('rook-remembers');
    },

    /**
     * 10. The climb to ending 14: Kit's chalked route up the north wall. A reach for the wrong mark, the phone's Use
     * button and dragged look, a rest on a ledge, the rim with its movie and card, and then a grip hung empty.
     */
    climb: async () => {
      await G.chapter(4, bookOf(3));
      const C = await S.eval(`(async () => { const d = await import('/src/story/deepSites.ts'), r = await import('/src/story/climbRoute.ts'), b = await import('/src/story/beats/climb.ts');
        return { site: d.climbSite(), top: r.TOP, ledges: r.ROUTE.ledges, rest: r.ROUTE.rest, grip: r.ROUTE.grip, reach: r.ROUTE.reach, fumble: r.ROUTE.fumble, winded: b.WINDED,
          text: { climb: b.CLIMB.prompt, reach: b.REACH_FOR.prompt, down: b.CLIMB_DOWN.prompt, chalk: b.KIT_CHALK, start: b.KIT_START, ledge: b.KIT_LEDGE, slip: b.KIT_SLIP, fall: b.KIT_FALL, grip: b.GRIP } }; })()`);
      const remember = async () => {
        G.shortcut("Kit's memory mission is not played: the story's flag m.memkit is set by hand, which is what her chalked route waits for");
        await S.eval(`game.people.story.flags['m.memkit'] = game.clock.timePoint().day`);
        await sleep(1500);
      };
      const toFoot = async () => {
        G.shortcut('the walk to the north wall is not played: the player is put at the foot of the route');
        await S.eval(`(() => { const p = game.player; p.x = ${C.site.x}; p.z = ${C.site.z} + 0.3; p.yaw = ${C.site.yaw}; p.pitch = 0.3; })()`);
        await sleep(700);
      };
      const offered = `!!game.ui.use && game.ui.use.prompt === ${q(C.text.climb)}`;
      const onWall = `!!__smoke.find('.hud-story-meter')`;
      const look = (from, to) => S.eval(`(async () => (await import('/src/story/climbRoute.ts')).lookAt(${from}, ${to}))()`);
      const grip = () => S.eval(`(() => { const m = __smoke.find('.hud-story-meter'); if (!m) return null; const f = m.querySelector('.hud-meter-fill'), v = /scaleX\\(([\\d.]+)\\)/.exec(f ? f.style.transform : '');
        return { label: m.querySelector('.hud-meter-label')?.textContent ?? '', value: v ? Number(v[1]) : NaN }; })()`);
      await remember();
      G.check(G.seen(C.text.chalk), `once Kit remembers, the toast: ${C.text.chalk}`);
      await toFoot();
      G.check((await G.use()) === C.text.climb, `at the foot of the north wall the use reads: ${await G.use()}`);
      const foot = G.name('climb-foot');
      await S.shot(foot);
      // A Use on a wrong mark, with the mouse: nothing is offered there, it moves you nowhere and costs a little grip.
      await S.key('KeyE');
      await S.wait(onWall, 5, 'the Grip meter');
      await sleep(C.reach * 1000 + 200);
      G.check(G.seen(C.text.start), `E takes you onto the wall, and Kit says: ${C.text.start}`);
      let g = await grip();
      G.check(g.label === C.text.grip && g.value < 1, `a ${g.label} meter comes up, and it runs down (${g.value})`);
      const perch = () => S.eval(`({ x: game.player.x, z: game.player.z })`);
      let l = await look(0, 1);
      await G.lookTo(l.yaw, l.pitch);
      G.check((await G.use()) === C.text.reach, `on the first mark, looking at the next one up, the use reads: ${await G.use()}`);
      await G.shot('climb-next');
      l = await look(0, 2);
      await G.lookTo(l.yaw, l.pitch);
      const wrong = await G.use();
      G.check(wrong === null, `looking past the next mark at the one after it, nothing is offered (the use reads: ${wrong})`);
      const was = await perch(), before = await grip();
      await S.key('KeyE');
      await sleep(400);
      const after = await grip(), now = await perch();
      const cost = after ? (before.value - after.value) * C.grip : NaN;
      G.check(!!after && Math.hypot(now.x - was.x, now.z - was.z) < 0.05, `E on that wrong mark slides you nowhere: still on the wall, on the same perch`);
      G.check(G.seen(C.text.slip), `and Kit says: ${C.text.slip}`);
      G.check(cost > C.fumble - 0.3 && cost < C.fumble + 1.2, `it costs about ${C.fumble} s of grip (the meter ${before.value.toFixed(3)} to ${after?.value.toFixed(3)} in 0.4 s: ${cost.toFixed(1)} s of its ${C.grip} s)`);
      await G.shot('climb-wrong');
      // And off the wall the way you came: the look down at the ground, and E.
      l = await look(0, -1);
      await G.lookTo(l.yaw, l.pitch);
      G.check((await G.use()) === C.text.down, `looking down at the ground the use reads: ${await G.use()}`);
      await S.key('KeyE');
      await S.wait(`!(${onWall})`, 6, 'the climb down');
      await S.wait(offered, 10, 'the route offered again');
      // The phone: its Use button onto the wall, the look dragged to the next mark, and Use again.
      await S.phone(true);
      const touchUse = () => S.eval(`__smoke.find('.touch-use')?.textContent.trim() ?? null`);
      G.check((await touchUse()) === 'Climb', `on the phone the Use button reads: ${await touchUse()}`);
      await S.shot(foot);
      await S.press('.touch-use');
      await S.wait(onWall, 5, 'the Grip meter by touch');
      await sleep(C.reach * 1000 + 200);
      l = await look(0, 1);
      G.check(await G.dragTo(l.yaw, l.pitch), 'a finger drags the view up to the next mark');
      G.check((await touchUse()) === 'Reach', `and the Use button reads: ${await touchUse()}`);
      await S.shot(G.name('climb-wall'));
      await S.press('.touch-use');
      await sleep(C.reach * 1000 + 300);
      g = await grip();
      G.check(g !== null, `a tap on it takes the mark: still on the wall, Grip at ${g?.value}`);
      await S.phone(false);
      await S.wait('__smoke.locked', 5, 'the pointer again');
      // On with the mouse: mark by mark, a rest on each ledge, to the rim.
      const grips = [];
      for (let at = 1; at < C.top;) {
        l = await look(at, at + 1);
        if (!(await G.lookTo(l.yaw, l.pitch))) throw new Error(`the view would not turn to mark ${at + 1}`);
        const use = await G.use();
        if (use !== C.text.reach) throw new Error(`on mark ${at}, looking at the next, the use reads ${use}`);
        if (at === 4) await G.shot('climb-reach');
        await S.key('KeyE');
        await sleep(C.reach * 1000 + 250);
        at++;
        g = await grip();
        if (at === C.top) break;
        if (!g) throw new Error(`off the wall on the way to mark ${at}: the use reads ${await G.use()}`);
        grips.push(g.value.toFixed(2));
        if (!C.ledges.includes(at)) continue;
        await sleep(C.rest * 1000);
        const rested = await grip();
        grips.push(`a rest, ${rested.value.toFixed(2)}`);
        if (at !== C.ledges[0]) continue;
        G.check(G.seen(C.text.ledge), `on the first ledge Kit says: ${C.text.ledge}`);
        G.check(rested.value >= 0.99, `and a rest there fills the grip (${g.value.toFixed(2)} to ${rested.value.toFixed(2)} in ${C.rest} s)`);
        await G.shot('climb-ledge');
      }
      await S.wait(`game.cutscene.playingId === 'end14'`, 10, "ending 14's movie");
      G.did(`${C.top - 1} more reaches with the mouse and a rest on each of the two ledges take you over the rim; the Grip meter on the way: ${grips.join(', ')}`);
      const end = await G.ending({ movie: () => G.sceneBoth("ending 14's movie", 'ending14-movie') });
      G.note(`ending 14: ${end.seq.join(' > ')}`);
      if (!G.check(end.movie === 'end14' && end.how === 'card', "ending 14's movie plays, then its card is up")) throw new Error('no ending card after the climb');
      const card = await S.text();
      G.check(card.some((t) => t.includes('Ending 14')) && card.includes('Go on from dawn'), `the card reads: ${card.slice(-5).join(' / ')}`);
      await G.both('ending14-card');
      G.check(!!JSON.parse((await stored(KEYS.endings)) ?? '{}')[14], `the endings book holds ending 14 (${await stored(KEYS.endings)})`);
      await S.press('button', 'Go on from dawn', true);
      await G.settle('after the card');
      // A grip hung empty: on the first mark until it is gone.
      await G.toDay();
      await remember();
      await toFoot();
      await S.wait(offered, 10, 'the route offered after the ending');
      await S.key('KeyE');
      await S.wait(onWall, 5, 'the Grip meter');
      const t0 = Date.now();
      await sleep(C.grip * 500);
      g = await grip();
      await G.shot('climb-hanging');
      await S.wait(`!(${onWall})`, C.grip + 15, 'the grip to run out');
      const hung = (Date.now() - t0) / 1000;
      G.check(G.seen(C.text.fall), `hanging on the first mark, the grip (at ${g?.value} halfway) is gone after ${hung.toFixed(0)} s, and Kit says: ${C.text.fall}`);
      await sleep(800);
      const down = await G.state();
      G.check(down.use === null, `you are on the ground again, and the route is shut while you get your breath (the use reads: ${down.use})`);
      await G.shot('climb-fell');
      await sleep(2500); // the fall's dark lifts
      await G.shot('climb-winded');
      await S.wait(offered, C.winded + 15, 'the route offered after the breath');
      G.did(`after the breath (${C.winded} s) the route is offered again`);
    },

    /**
     * 11. The stolen-gun line: the right password at the box, the gun taken, Ivo in your way, then Mara in the gate
     * with her three lines; the gun put down there is ending 9.
     */
    gunline: async () => {
      await G.chapter(4, bookOf(3));
      const B = await S.eval(`(async () => { const b = await import('/src/story/box.ts'), l = await import('/src/story/beats/gunLine.ts'), t = await import('/src/core/truck.ts');
        return { site: b.boxSite(), right: b.boxPassword(game.story.name), known: b.knownPassword(game.story.name), ivo: l.BLOCK_OBJECTIVE, flight: l.FLIGHT_OBJECTIVE, mara: l.MARA_OBJECTIVE,
          lines: [...l.MARA_LINES], down: l.PUT_DOWN.prompt, gate: t.GATE_MOUTHS.S }; })()`);
      const cardHas = (text) => `(__smoke.find('.hud-objective')?.innerText ?? '').includes(${q(text)})`;
      G.shortcut(`the right password (${B.right}: Mara's letter is L, where the base thinks ${B.known}) is read from the game's own rule, not worked out from her story`);
      G.shortcut('the player is put on the spot in front of the box');
      await S.eval(`(() => { const p = game.player; p.x = ${B.site.spot.x}; p.z = ${B.site.spot.z}; p.yaw = Math.atan2(${B.site.at.x} - p.x, -(${B.site.at.z} - p.z)); p.pitch = -0.3; })()`);
      await sleep(700);
      G.check((await G.use()) === 'Key a password into the box', `at the box the use reads: ${await G.use()}`);
      await S.key('KeyE');
      await S.wait(`!!__smoke.find('.box-keypad')`, 5, 'the keypad');
      await sleep(300);
      await S.type(B.right);
      await sleep(300);
      await S.key('Enter');
      await S.wait(`game.cutscene.playingId === 'gunTaken'`, 10, 'the gun taken');
      G.did(`the right password (${B.right}) opens the box, and the gun is taken (the scene gunTaken)`);
      await sleep(2500);
      await G.sceneHud('the gun being taken');
      await G.shot('gun-taken');
      await S.wait('!game.cutscene.playingId', 30, 'the scene to end');
      await S.wait(PLAYING, 10, 'play with the gun');
      G.check(G.seen('What are you doing with that?') && G.seen("Put it down. You're not leaving with it."), "Ivo says: What are you doing with that? / Put it down. You're not leaving with it.");
      G.check((await S.eval(cardHas(B.ivo))) && (await G.use()) === B.down, `then the Today card reads: ${await G.card()}; and the use: ${await G.use()}`);
      await G.aim('person', 'ivo');
      await sleep(200);
      let gun = await G.gun();
      G.check(gun.bullets === 20 && gun.label === 'Ivo', `the gun is up with ${gun.bullets} bullets, and under the crosshair it names: ${gun.label}`);
      await G.both('gun-ivo');
      await S.wait(PLAYING, 5, 'play');
      await G.aim('person', 'ivo');
      await sleep(150);
      await G.fire();
      await S.wait(cardHas(B.flight), 10, 'the flight');
      await S.wait(PLAYING, 10, 'play after the cut to black');
      G.did(`Ivo shot, a cut to black, and the Today card reads: ${await G.card()}`);
      await G.shot('gun-flight');
      G.shortcut('the run to a gate is not played: the player is put 12 m inside the south gate, and walks out from there');
      await S.eval(`(() => { const g = ${q(B.gate)}, p = game.player; p.x = g.x - g.ox * 12; p.z = g.z - g.oz * 12; p.yaw = g.yaw; p.pitch = 0; })()`);
      await sleep(500);
      await S.keyDown('KeyW');
      const met = await S.maybe(cardHas(B.mara), 15);
      await S.keyUp('KeyW');
      if (!G.check(!!met, `8 m from the gate Mara is in your way: the Today card reads: ${await G.card()}`)) throw new Error('Mara did not come into the way');
      await S.wait(PLAYING, 10, 'play in the gate');
      await S.maybe(`[...document.querySelectorAll('.cutscene-row')].some((r) => __smoke.shown(r) && r.textContent.startsWith('Mara'))`, 8);
      await G.aim('person', 'mara');
      await sleep(150);
      await G.both('gun-mara');
      await S.wait(PLAYING, 5, 'play');
      for (let i = 0; i < 60 && !B.lines.every((t) => G.seen(t)); i++) await sleep(300);
      G.check(B.lines.every((t) => G.seen(t)), `her three lines: ${B.lines.filter((t) => G.seen(t)).join(' / ')}`);
      await G.aim('person', 'mara');
      await sleep(150);
      gun = await G.gun();
      G.check(gun.label === 'Mara' && (await G.use()) === B.down, `the crosshair names ${gun.label} (${gun.bullets} bullets left), and the use reads: ${await G.use()}`);
      // The gun put down there: ending 9.
      await S.key('KeyE');
      const end = await G.ending({ movie: async () => { await G.sceneHud("ending 9's movie"); await G.shot('gun-down-movie'); } });
      G.note(`the gun put down: ${end.seq.join(' > ')}`);
      G.check(end.movie === 'end9' && end.how === 'card', `Put the gun down is ending 9: its movie, then its card (${(await S.text()).find((t) => /^Ending 9/.test(t)) ?? 'no heading'})`);
      await G.shot('gun-down-card');
    },

    /** 12. The yard's landing: the stone curb and plank deck where the old lift stood, by day. */
    yard: async () => {
      await G.chapter(2, bookOf(3));
      G.shortcut('the player is put in the yard, by its middle, looking at the landing');
      await S.eval(`(() => { const p = game.player; p.x = 0; p.z = 7.5; p.yaw = 0; p.pitch = -0.28; })()`);
      await sleep(900);
      const s = await G.state();
      G.check(s.phase === 'day', `by day (day ${s.day}), in the middle of the yard`);
      await G.shot('yard-landing');
      await S.eval(`(() => { const p = game.player; p.x = 2.8; p.z = 2.8; p.yaw = -Math.PI / 4; p.pitch = -0.55; })()`);
      await sleep(700);
      G.note(`standing at the landing, the use reads: ${await G.use()}`);
      await G.shot('yard-landing-near');
    },

    /**
     * 13 (--built only). The production build boots and plays: a first visit's notice and title, New Game in slot 3 and
     * the opening, a minute's walk, the journal, an Export, and an ending's movie; no console error, no failed request.
     * A build has no window.game: this step plays and reads by the page alone.
     */
    built: async () => {
      if (!opts.built) throw new Error("the step 'built' plays the production build: use --built");
      const F = await sourceFacts();
      const filming = `(() => { const c = document.querySelector('.cutscene.filming'); return !!c && !c.hidden; })()`;
      const inPlay = `__smoke.locked && !(${filming}) && !__smoke.find('.dialogue') && !__smoke.find('.menu')`;
      const hudDay = () => S.eval(`(__smoke.find('.hud-day')?.innerText ?? '').replace(/\\s+/g, ' ').trim()`);
      const pinNow = () => S.eval(`(__smoke.find('.hud-pin')?.textContent ?? '').trim()`);
      /** Seconds to dusk, off the clock chip ("Dusk in 4:56"); null with none. */
      const toDusk = (chip) => { const m = /(\d+):(\d\d)/.exec(chip); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
      /** Gets to play, as a player would: a talk is left with Esc, the pause menu with Resume, a lost pointer with a click on the view. */
      const play = async (when) => {
        for (let i = 0; i < 30; i++) {
          if (await S.maybe(inPlay, 2)) return;
          if (await S.eval(filming)) { await sleep(1500); continue; }
          if (await S.has('.name-entry')) {
            // The story asks your name (a sprint into something in the base brings the name's flash, then this): kept as offered.
            const name = await S.eval(`document.querySelector('.name-entry-field').value`);
            await S.press('.name-entry-ok');
            await S.wait(`!__smoke.find('.name-entry')`, 5, 'the name entry to close');
            G.did(`${when} the story asks your name; the name it offers, "${name}", is kept with That's me`);
            continue;
          }
          if (await S.has('.dialogue')) { await S.key('Escape'); await sleep(500); }
          if (await S.has('button', 'Resume', true)) await S.press('button', 'Resume', true);
          else if (!(await S.eval('__smoke.locked')) && !(await S.has('.dialogue'))) await S.click(BIG.w / 2, BIG.h / 2);
          await sleep(500);
        }
        await S.wait(inPlay, 10, `play ${when.replace(/,$/, '')}`);
      };

      // A first visit: nothing in the profile's storage.
      await S.load('', { [KEYS.notice]: null, [KEYS.endings]: null, [KEYS.slot]: null, [KEYS.marks]: null, [KEYS.graphics]: null });
      G.check(await S.eval(`typeof window.game === 'undefined'`), 'the build shows no window.game: everything below is played and read by the page alone');
      G.check((await S.has('.menu-notice')) && (await S.text()).includes('Before you play'), 'a first visit meets the content notice');
      await S.press('button', 'Continue', true);
      await S.wait(`!__smoke.find('.menu-notice')`, 5, 'the notice to close');
      G.check((await S.text()).join(' ').replace(/\s+/g, ' ').includes('THE MAZE OF FORGOTTEN NAMES') && (await S.eval('document.title')) === 'The Maze of Forgotten Names', 'the title comes up, the new name on it and on the tab');
      await G.both('built-title');

      // New Game in slot 3: the first-start card, then the opening, watched to its end.
      await G.slot('New Game');
      const first = await S.wait(`__smoke.find('button', 'Play', true) ? 'card' : (${filming}) ? 'scene' : null`, 240, 'the first-start card or the opening');
      if (first === 'card') {
        G.did('New Game in slot 3 brings the first-start graphics card');
        await G.shot('built-first-start');
        await S.press('button', 'Play', true);
      }
      // The "Who are you?" card (a body and a view) before a first run, as start() passes it: a body, the view as it stands, Start.
      const who = await S.wait(`__smoke.find('button', 'Start', true) ? 'who' : (${filming}) ? 'scene' : null`, 60, 'the who-are-you card or the opening');
      if (who === 'who') {
        await S.press('button', 'Man', true);
        await sleep(200);
        await S.press('button', 'Start', true);
      }
      await S.wait(filming, 240, 'the opening');
      const began = Date.now();
      await sleep(6000);
      G.check((await S.eval('__smoke.hud()')).length === 0, 'the opening plays, and no HUD piece shows over it');
      await G.shot('built-found');
      await S.wait(`!(${filming})`, F.found.length + 45, 'the opening to play out');
      const said = F.found.lines.filter((t) => G.seen(t));
      G.check(said.length === F.found.lines.length && said.length > 0, `"Found" plays to its end (${((Date.now() - began) / 1000).toFixed(0)} s; its length is ${F.found.length} s), with ${said.length} of its ${F.found.lines.length} lines shown: "${F.found.lines[0]}" to "${F.found.lines[F.found.lines.length - 1]}"`);
      if (await S.maybe(`!!__smoke.find('.dialogue')`, 12)) {
        G.did(`then a talk opens: ${(await S.eval(`(__smoke.find('.dialogue')?.innerText ?? '').trim().replace(/\\s*\\n\\s*/g, ' / ')`)).slice(0, 160)}`);
        await G.shot('built-talk');
        await S.key('Digit1');
        await sleep(800);
      }
      await play('after the opening,');
      G.check((await stored(KEYS.slot)) !== null, 'the run is saved in slot 3');

      // A minute of play in the base: legs of a walk round a square (a quarter turn of the mouse before each, at the
      // default sensitivity), a sprint on every third, so it stays near where the opening left you.
      const chip0 = await hudDay(), pins = new Set([await pinNow()]), t0 = Date.now();
      /** A key held for `ms`, and let go at once if play stops; never pressed while the name entry is up (its field would take the letter). */
      const hold = async (code, ms) => {
        if (!(await S.eval(inPlay))) return;
        await S.keyDown(code);
        for (const until = Date.now() + ms; Date.now() < until && (await S.eval(inPlay));) await sleep(120);
        await S.keyUp(code);
      };
      let legs = 0, stops = 0, played = 0, pictured = false;
      while (played < 60_000) {
        if (Date.now() - t0 > 240_000) throw new Error(`a minute of play did not add up in four minutes (${(played / 1000).toFixed(0)} s played)`);
        if (!(await S.eval(inPlay))) { stops++; await play('in the walk,'); }
        const leg = Date.now();
        await S.eval(`__smoke.look(714, ${legs % 3 === 0 ? 30 : -15})`);
        await sleep(250);
        if (legs % 3 === 1) await S.keyDown('ShiftLeft');
        await hold('KeyW', 2600);
        if (legs % 3 === 1) await S.keyUp('ShiftLeft');
        await hold(legs % 2 ? 'KeyA' : 'KeyD', 600);
        if (await S.eval(inPlay)) { played += Date.now() - leg; pins.add(await pinNow()); }
        legs++;
        if (!pictured && played > 30_000 && (await S.eval(inPlay))) { pictured = true; await G.shot('built-play'); }
      }
      if (!(await S.eval(inPlay))) await play('after the walk,');
      const wall = (Date.now() - t0) / 1000, chip1 = await hudDay(), ran = (toDusk(chip0) ?? NaN) - (toDusk(chip1) ?? NaN);
      G.check(ran >= 55 && ran <= wall + 3, `a minute of play: ${legs} legs of walking, sprinting and turning, ${(played / 1000).toFixed(0)} s of them in play (${stops} stops for a scene, a talk or the name), and the clock chip went from "${chip0}" to "${chip1}", ${ran} s of the day in ${wall.toFixed(0)} s`);
      G.check(pins.size > 1, `the pinned mission's way changed as you walked and turned: ${[...pins].slice(0, 4).join(' | ')}`);
      const hud = await S.text();
      G.check(hud.some((t) => /^Day \d+/.test(t)) && hud.includes('Today'), 'the HUD shows the day and the Today card');
      await G.shot('built-hud');

      // The journal: its tabs, and the redesign's three opened.
      await S.key('Tab');
      await S.wait(`!!__smoke.find('.journal')`, 5, 'the journal');
      const tabs = await S.eval(`[...document.querySelectorAll('.journal-tab:not(.journal-tool)')].map((t) => t.textContent.trim().replace(/[\\d/ ]+$/, ''))`);
      G.check(['People', 'Missions', 'Endings'].every((t) => tabs.includes(t)), `Tab opens the journal; its tabs: ${tabs.join(', ')}`);
      for (const name of ['People', 'Missions', 'Endings']) {
        if (!(await G.turnTo(name))) throw new Error(`Q never reached the ${name} tab`);
        await sleep(500);
        const pane = await S.eval(`(() => { const p = __smoke.find('.journal-pane'); return p ? p.innerText.trim().replace(/\\s+/g, ' ') : ''; })()`);
        G.check(pane.length > 20, `the ${name} tab opens: ${pane.slice(0, 130)}`);
        await G.shot(`built-journal-${name.toLowerCase()}`);
      }
      await S.key('Tab');
      await S.wait(`!__smoke.find('.journal')`, 5, 'the journal to close');

      // An Export, off the pause menu.
      await play('after the journal,');
      await S.key('Escape');
      await S.wait(`!!__smoke.find('button', 'Export save', true)`, 5, 'the pause menu');
      await G.shot('built-pause');
      await S.press('button', 'Export save', true);
      for (let i = 0; i < 100 && !S.downloaded.some((d) => d.done); i++) await sleep(100);
      const got = S.downloaded.find((d) => d.done);
      if (!got) throw new Error('Export save downloaded nothing');
      const file = JSON.parse(readFileSync(join(S.downloads, got.name), 'utf8'));
      G.check(file.kind === 'shiftwall-save' && Number.isInteger(file.save?.seed) && file.save.cycle === 0, `Esc brings the pause menu, and Export save downloads ${got.name}: a ${file.kind}, version ${file.v}, seed ${file.save?.seed}, day ${file.save?.cycle + 1}`);

      // An ending's movie. Slot 3 and the book are seeded before the page loads; the dusk and the Husk are then the game's own.
      const E = F.evening;
      G.shortcut(`for the ending, slot 3 is seeded before the page loads with a New Game's start save (startSave, seed ${E.seed}), moved to the dusk before its first morning (day ${E.day - 1}'s: the resume a save may hold) and put beside the burrow that ${E.husk.name}'s Husk rises from, facing it; from there on nothing is touched: the minute of dusk, the nightfall and the Husk are the game's`);
      await S.load('', { [KEYS.notice]: '1', [KEYS.endings]: bookOf(3), ...E.storage });
      const label = await S.eval(`[...document.querySelectorAll('.menu-slot-label')].find((l) => l.textContent.startsWith('Slot ${SLOT}'))?.textContent ?? ''`);
      G.check(/evening/.test(label), `on the reload the title lists the seeded run: ${label}`);
      await G.slot('Continue');
      await S.wait(`!!__smoke.find('.hud-day') || (${filming})`, 240, 'the seeded run');
      await play('in the seeded run,');
      await sleep(1000);
      const dusk = await hudDay();
      await S.key('KeyF');
      await sleep(800);
      await G.shot('built-dusk');
      const seq = [];
      let movie = null, card = null, shot = false;
      for (const until = Date.now() + 240_000; Date.now() < until && !card;) {
        const s = await G.peek(`(() => { if (!window.__smoke || !document.getElementById('ui')) return null; const c = __smoke.find('.ending-card');
          return { filming: ${filming}, lock: __smoke.locked, talk: !!__smoke.find('.dialogue'), chip: (__smoke.find('.hud-day')?.innerText ?? '').replace(/\\s+/g, ' ').trim().replace(/\\d+:\\d\\d/, 'm:ss'),
            card: c ? c.innerText.trim().replace(/\\s*\\n\\s*/g, ' / ') : null }; })()`);
        if (!s) { if (seq[seq.length - 1] !== 'reload') seq.push('reload'); await sleep(200); continue; }
        const line = `${s.filming ? 'a scene filmed' : s.card ? 'the card' : s.talk ? 'a talk' : s.lock ? `play (${s.chip})` : 'no pointer'}`;
        if (seq[seq.length - 1] !== line) seq.push(line);
        if (s.filming && !movie) movie = Object.keys(F.movies).find((id) => F.movies[id].some((t) => G.seen(t))) ?? null;
        if (s.filming && movie && !shot) {
          shot = true;
          G.check((await S.eval('__smoke.hud()')).length === 0, `the movie of ${movie} starts, and no HUD piece shows over it`);
          await G.shot('built-ending-movie');
        }
        if (s.talk) { await S.key('Escape'); await sleep(400); if (await S.has('button', 'Resume', true)) await S.press('button', 'Resume', true); }
        card = s.card;
        await sleep(200);
      }
      G.note(`from Continue ("${dusk}", lantern lit) to the card: ${seq.join(' > ')}`);
      const shown = movie ? F.movies[movie].filter((t) => G.seen(t)) : [];
      G.check(!!movie, movie ? `an ending's movie plays in the build: ${movie}, ${shown.length} of its ${F.movies[movie].length} lines shown ("${shown[0]}")` : "an ending's movie plays in the build");
      if (!G.check(!!card && /Ending \d+/.test(card), `then its card is up: ${card}`)) throw new Error('no ending card in the build');
      G.check(movie === `end${/Ending (\d+)/.exec(card)[1]}`, `the card is that movie's ending (${/Ending \d+/.exec(card)[0]})`);
      await G.shot('built-ending-card');
      const book = JSON.parse((await stored(KEYS.endings)) ?? '{}');
      G.check(Object.keys(book).length === 2, `the endings book holds it beside the seeded one (endings ${Object.keys(book).join(' and ')})`);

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
const ORDER = ['boot', 'newgame', 'ending10', 'journal', 'book', 'password', 'truck', 'memory', 'climb', 'gunline', 'yard'];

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
        await Promise.race([STEPS[name](), sleep(900_000).then(() => { throw new Error('the step took over 15 minutes'); })]);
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
    writeFileSync(join(opts.out, 'smoke.json'), `${JSON.stringify({ steps: results, errors: S.errors, warnings: S.warnings, words, leads: S.leads, texts: S.words.size }, null, 1)}\n`);
    for (const e of S.errors) console.log(`ERROR in ${e.step} (${e.kind}): ${e.text}\n${e.stack}`);
    for (const w of words) console.log(`WORD  ${w.why} in ${w.step}: ${w.text.slice(0, 160)}`);
    console.log(results.map((r) => `${r.name}: ${r.status}`).join(', '));
  }
  await S.close();
}
process.exit(failed || S.errors.length || results.some((r) => r.status !== 'played' || r.problems.length) ? 1 : 0);

#!/usr/bin/env node
// The browser smoke (dev only): it plays the real game page in headless Chrome. Usage:
//   node scripts/smoke.mjs --out <dir> [--port 5187] [--only <step,step>] [--yield-to <name>] [--chrome <path>] [--repl <dir>]
//
// Starts its own dev server on the port (it refuses one that is taken, and the ports of other sessions), opens headless
// Chrome on a fresh temporary profile (removed after), and drives the game's front page over the DevTools protocol:
// keys and clicks go in through Input.dispatchKeyEvent and Input.dispatchMouseEvent, state is read through
// Runtime.evaluate (the dev server's `window.game`), every console error and uncaught exception is kept, and pictures
// are taken with Page.captureScreenshot: <dir>/NN-what.png at 1512x945, and for the UI's screens <dir>/NN-what-568.png
// at 568x320 as well. It writes <dir>/smoke.json: each step's result, the errors, the layout leads and the words seen.
//
// The steps (--only takes any of them; each loads the page itself, so each runs alone): boot (the content notice and
// the title), newgame (the opening, a walk, the HUD), ending10 (dying twice), journal (every tab, a pin), book (the
// endings book, Export and Import), chapter4 (the council, the exit night, the gun, an exit ending), password (the
// box's keypad, ending 9, the false name's card), truck (in, a drive, out, the gate trap), memory (a keepsake found
// and given back).
//
// It plays in save slot 3 only, and never reads, writes or clears slots 1 and 2. To reach late states quickly it seeds
// the throwaway profile's storage before the game boots (the endings book, the content notice's mark) and starts later
// chapters through New Game's own chapter pick; where a step moves the clock or the player by hand it says so in its
// result (`shortcuts`). Node only, no dependencies.
//
// Two things stand in for the browser. Headless Chrome refuses the pointer lock, so the page gets a stand-in that
// follows Chrome's rules (see pageHelpers): the browser's own grant is the one thing this cannot test. And the 568x320
// pictures are taken with the page switched to touch mode by its own first-touch listener, as a phone has it.
//
// --repl <dir> (for writing new steps): boots the page, then runs each `<name>.js` dropped in <dir> as an async
// function body with `S` (the session below) and `G` (the player's hands) in scope, writing what it returns to `<name>.out`; `quit.js` ends it.
//
// --yield-to <name>: gives way to a program of that name (pgrep), such as a game the machine's owner is playing: it
// does not start while one runs, and stops before its next step when one comes up; those steps are 'not reached'.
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
const USAGE = 'usage: node scripts/smoke.mjs --out <dir> [--port 5187] [--only <step,step>] [--yield-to <name>] [--chrome <path>] [--repl <dir>]';
/** The two sizes: the desktop's, and a small phone held sideways. */
const BIG = { w: 1512, h: 945 };
const SMALL = { w: 568, h: 320 };
/** The save slot the smoke plays in. Slots 1 and 2 are never touched. */
const SLOT = 3;
const KEYS = {
  endings: 'shiftwall.endings.v1', notice: 'shiftwall.notice.v1', graphics: 'shiftwall.graphics.v1',
  slot: `shiftwall.save.v2.slot${SLOT}`, marks: `shiftwall.marks.v2.slot${SLOT}`,
};

function usage(problem) {
  console.error(`smoke: ${problem}\n${USAGE}`);
  process.exit(2);
}

function parseArgs(argv) {
  const o = {
    out: null, port: 5187, only: null, repl: null, yieldTo: null,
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
      case '-h': case '--help': console.log(USAGE); process.exit(0); break;
      default: usage(`unknown option '${flag}'`);
    }
  }
  if (!o.out) usage('--out <dir> is needed');
  if (!Number.isInteger(o.port) || o.port < 1 || o.port > 65535) usage('--port must be a port number');
  if (NOT_OURS.includes(o.port)) usage(`port ${o.port} belongs to another session`);
  if (!existsSync(o.chrome)) usage(`no Chrome at ${o.chrome} (set --chrome or CHROME)`);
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
  const server = spawn(process.execPath, ['--input-type=module', '-e', script], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  live.server = server;
  server.stdout.on('data', (d) => log.push(d));
  server.stderr.on('data', (d) => log.push(d));
  for (let i = 0; i < 120 && server.exitCode === null; i++) {
    if (await answers('/index.html')) return;
    await sleep(500);
  }
  console.error(`smoke: the dev server did not start on ${opts.port}:\n${log.text}`);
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
     * Leads for text that does not fit: a shown element with text of its own that reaches past the window, or whose
     * content is wider or taller than its box while the box clips it. Leads only: the pictures decide.
     */
    layout() {
      const W = innerWidth, H = innerHeight, out = [];
      for (const el of (document.getElementById('ui') || document.body).querySelectorAll('*')) {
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
    ShiftLeft: ['Shift', 16], AltLeft: ['Alt', 18],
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
  };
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
/** An endings book holding these endings, as the browser stores it. */
const bookOf = (...ns) => q(Object.fromEntries(ns.map((n) => [n, { firstDay: 41, times: 1 }])));
/** A clean start: the notice seen, and slot 3, its marks and the endings book as given (null: none). */
const fresh = (endings = null, more = {}) => ({ [KEYS.notice]: '1', [KEYS.endings]: endings, [KEYS.slot]: null, [KEYS.marks]: null, ...more });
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

    /** A button of slot 3's row on the title. */
    slot: async (name) => {
      const at = await S.eval(`(() => { const row = [...document.querySelectorAll('.menu-slot')].find((r) => (r.querySelector('.menu-slot-label')?.textContent ?? '').startsWith('Slot ${SLOT}'));
        const b = row && [...row.querySelectorAll('button')].find((b) => b.textContent.trim() === ${q(name)} && __smoke.shown(b)); if (!b) return null;
        const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
      if (!at) throw new Error(`slot ${SLOT} has no ${name} button`);
      await S.click(at.x, at.y);
    },
    /** New Game in slot 3 from the title: the chapter pick where it is offered, the first-start card's Play, then the run with the pointer held. */
    start: async (chapter = 1, onCard = null) => {
      await G.slot('New Game');
      await sleep(400);
      if (chapter > 1 || (await S.has('.menu-chapters'))) {
        await S.wait(`!!__smoke.find('.chapter-button')`, 5, 'the chapter pick');
        await S.press('.chapter-button', `Chapter ${chapter}`);
      }
      const got = await S.wait(`(window.game && game.run.status === 'playing') ? 'run' : __smoke.find('button', 'Play', true) ? 'card' : null`, 180, 'the run or the first-start card');
      if (got === 'card') {
        if (onCard) await onCard();
        await S.press('button', 'Play', true);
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
     * Dies to a Husk: out at a burrow at nightfall with the lantern lit, put beside the first Husk that rises. Answers
     * with what followed: whether the movie played, and 'card' (the full ending card is up) or 'caption' (play went on).
     */
    die: async (on = {}) => {
      await G.clock(`game.clock.timePoint().phase === 'dusk'`, 60);
      G.shortcut('to die, the player is put on a burrow at dusk and then beside the first Husk up, lantern lit (standing still in the dark was not enough: a Husk sees 8 m there)');
      await S.eval(`(async () => { const g = await import('/src/core/grid.ts'); let best = null, d = Infinity;
        for (const b of game.world.burrows) { const c = g.cellCenter(typeof b === 'number' ? b : b.cell), r = Math.hypot(c.x, c.z); if (r < d) [best, d] = [c, r]; }
        game.player.x = best.x; game.player.z = best.z; })()`);
      await G.clock(`game.clock.timePoint().phase === 'night'`, 20);
      if (!(await S.maybe('game.night.active.length > 0', 60))) {
        throw new Error(`no Husk rose in 60 s: ${await S.eval(`JSON.stringify({ tp: game.clock.timePoint(), pause: game.control.pause.reason, scene: game.cutscene.playingId, scale: game.timeScale, husks: game.night.husks.length, rules: game.storySystem.rules() })`)}`);
      }
      await S.key('KeyF');
      return G.ending(on, true);
    },
    /**
     * Watches an ordinary ending come: its movie (the first time), the black, the reload. Answers with whether a movie
     * played and with 'card' (the full ending card is up) or 'caption' (play went on with the short line). `husk` keeps
     * the player beside the first Husk until it has them.
     */
    ending: async (on = {}, husk = false) => {
      const out = { movie: null, how: null, seq: [] };
      let died = false, movieShot = false, captionShot = false, clear = 0;
      for (let i = 0; i < 500; i++) {
        const s = await G.peek(`(() => { const g = window.game; if (!g) return null; const h = g.night.active[0], p = g.player, tp = g.clock.timePoint();
          if (${husk} && h && tp.phase === 'night' && g.run.status === 'playing' && !g.cutscene.playingId && !g.ui.blackout.active) { p.x = h.x + 1.2; p.z = h.z; }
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
    /** A chapter start, at its first day's morning. */
    chapter: async (n, endings) => {
      await S.load('', fresh(endings));
      await G.start(n);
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
  return {
    /** 1. The content notice first, Continue brings the title, and the title carries the new name. */
    boot: async () => {
      await S.load('', { [KEYS.notice]: null, [KEYS.endings]: null, [KEYS.slot]: null, [KEYS.marks]: null });
      G.check((await S.has('.menu-notice')) && (await S.text()).includes('Before you play'), 'the content notice comes first');
      await G.both('notice');
      await S.press('button', 'Continue', true);
      await S.wait(`!__smoke.find('.menu-notice')`, 5, 'the notice to close');
      G.check((await S.text()).includes('THE MAZE OF FORGOTTEN NAMES'), 'Continue brings the title, and it carries the new name');
      G.check((await S.eval('document.title')) === 'The Maze of Forgotten Names', "the tab's name is The Maze of Forgotten Names");
      G.check((await stored(KEYS.notice)) === '1', 'the notice is marked seen');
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
      G.check(!(await S.text()).includes('Today'), "the HUD's guide card is put away while the scene plays");
      await G.shot('opening');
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

    /** 3. Ending 10, twice: the movie and the full card the first time, the short line the second, and play goes on from the dawn before. */
    ending10: async () => {
      await S.load('', fresh());
      await G.start(1);
      await G.skip();
      await S.maybe(`!!__smoke.find('.dialogue')`, 6);
      await G.finishTalk();
      await G.settle('after the opening');
      const first = await G.die({ movie: () => G.shot('ending10-movie') });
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
      const second = await G.die({ caption: () => G.shot('ending10-again') });
      G.note(`second death: ${second.seq.join(' > ')}`);
      G.check(!second.movie, 'the second death plays no movie');
      G.check(second.how === 'caption' && !(await S.has('.ending-card')), 'and no card: only the short line');
      if (!(await S.maybe(PLAYING, 15))) {
        s = await G.state();
        G.problem(`after the second death play does not go on by itself: pause=${s.pause} lock=${s.lock}; on screen: ${(await S.text()).slice(-6).join(' / ')}`);
        await G.shot('after-second-death');
        await S.click(BIG.w / 2, BIG.h / 2);
        await S.wait(PLAYING, 10, 'a click to resume');
      }
      s = await G.state();
      G.check(s.phase !== 'night' && s.phase !== 'dusk', `play goes on from the dawn before again (day ${s.day}, ${s.phase})`);
      await walks('you can walk again');
      const book = JSON.parse((await stored(KEYS.endings)) ?? '{}');
      G.check(book[10]?.times === 2, `the endings book holds ending 10 twice (${q(book)})`);
    },

    /** 6. A chapter 4 start: the council, the exit night, the gun with its crosshair, count and a Husk's name, the shots, and an exit ending with its movie and its card. */
    chapter4: async () => {
      await G.chapter(4, bookOf(3));
      G.did('with a final ending in the book, New Game offers the chapters, and chapter 4 starts');
      await G.talkTo('rook');
      await G.reply('Call them');
      await S.wait(`game.cutscene.playingId === 'council'`, 10, 'the council');
      G.did('Rook calls the council');
      await sleep(6000);
      const rows = await S.eval(`[...document.querySelectorAll('.cutscene-row:not([hidden])')].map((e) => e.textContent)`);
      G.check(!rows.some((r) => r.includes('bell I hear')), `the council's lines are the scene's own (${rows.join(' | ')})`);
      G.check(!(await S.text()).includes('Today'), "the HUD's guide card is put away while the scene plays");
      await G.shot('council');
      await sleep(8000);
      await G.shot('council-later');
      await G.skip();
      await S.wait(`!!__smoke.find('.dialogue')`, 15, "Rook's question after the council");
      await G.reply('Tomorrow night');
      if (await G.talk()) await G.reply('ready');
      await G.leaveTalk();
      const day = (await G.state()).day;
      G.check((await S.eval('game.story.final && game.story.final.day')) === day + 1, 'the exit night is set for tomorrow');
      G.shortcut('the day and night before the exit night are waited out in the yard at 60x');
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
      await G.shot('exit-night-starts');
      await S.wait('!game.cutscene.playingId', 60, 'its scene to end');
      await S.wait(PLAYING, 5, 'play');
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
      // The phone's picture is taken a phone's own way in (its Use button): switching from touch back to the mouse
      // with the panel up takes the pointer under it, as a mouse press after a touch does.
      const panel = G.name('exit-panel');
      await S.shot(panel);
      await S.press('.exit-action', 'Close', true);
      await S.wait(PLAYING, 5, 'play after Close');
      await S.phone(true);
      await S.press('.touch-use');
      await S.wait('game.ui.exitPanel.isOpen', 5, 'the exit panel by touch');
      await S.shot(panel);
      await S.press('.exit-action', 'Close', true);
      await S.phone(false);
      await S.wait(PLAYING, 5, 'play');
      await S.key('KeyE');
      await S.wait('game.ui.exitPanel.isOpen', 5, 'the exit panel again');
      for (const g of await S.eval('game.ui.exitPanel.model.code')) {
        await S.press(`.exit-key[data-glyph="${g}"]`);
        await sleep(150);
      }
      await S.wait(`game.cutscene.playingId === 'ending'`, 10, 'the door to open');
      G.did('the six glyphs open the door');
      await sleep(5000);
      await G.shot('exit-door-opens');
      await S.wait(`!game.cutscene.playingId && !!(game.ui.storyView.hud && game.ui.storyView.hud.gun)`, 40, 'the gun');
      await S.wait(PLAYING, 5, 'play at the stand');
      let gun = await G.gun();
      G.check(gun.bullets === 20 && gun.husks.length === 20, `the gun is up: ${gun.bullets} bullets, ${gun.husks.length} Husks`);
      const husks = gun.husks;
      await G.aim('husk', husks[3]);
      await sleep(300);
      gun = await G.gun();
      G.check(await S.has('.gun-cross'), 'the crosshair shows');
      G.check((await S.text()).includes('Bullets 20'), 'the bullet count shows');
      G.check(/Husk$/.test(gun.label), `a Husk's name shows under the crosshair (${gun.label})`);
      await G.both('gun-aim');
      await S.wait(PLAYING, 5, 'play at the stand');
      let fired = 0;
      for (const id of husks) {
        if (!(await G.aim('husk', id))) continue;
        await sleep(120);
        const before = (await G.gun())?.bullets;
        await G.fire();
        const after = (await G.gun())?.bullets ?? 0;
        if (before !== undefined && after === before - 1) fired++;
        if (fired === 1) G.check(after === 19, 'a shot spends a bullet');
        if (fired === 7) await G.shot('husks-hit');
      }
      G.check(fired === 20, `twenty shots fired, one at each Husk (${fired})`);
      let movie = null;
      for (let i = 0; i < 400; i++) {
        const s = await G.state();
        if (s.scene && !movie) {
          movie = s.scene;
          await sleep(3000);
          await G.shot('exit-ending-movie');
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
    },

    /** 4. The journal: every tab opens, the Missions tab and the endings book too; a mission is pinned and the HUD's pin changes. */
    journal: async () => {
      await G.chapter(4, bookOf(3, 10));
      // Rook asks after any talk, which puts a second card on the board: one to pin besides the story's.
      await G.talkTo('rook');
      await G.leaveTalk();
      await sleep(1200);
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
        await G.both(`journal-${name.toLowerCase()}`);
      }
      await G.turnTo('Missions');
      const before = await S.eval('game.story.pin');
      const pinAt = () => S.eval(`__smoke.point('button.journal-pin')`);
      let at = await pinAt();
      if (!at) throw new Error('the Missions tab has no Pin button');
      const s0 = await G.state();
      await S.click(at.x, at.y);
      await sleep(500);
      let pin = await S.eval('game.story.pin');
      if (pin !== before) G.did(`on the desktop a click on the tab's Pin pins the mission (${before} to ${pin})`);
      else {
        await S.key('Escape');
        await sleep(700);
        const s1 = await G.state();
        at = await pinAt();
        G.problem(`on the desktop the Missions tab's Pin cannot be pressed: with the journal open the pointer stays locked (pause=${s0.pause}, locked=${s0.lock}), so the click goes to the view; `
          + `Esc frees the mouse (pause=${s1.pause}) and the Pin is then ${at ? (at.covered ? `covered by ${at.by}` : 'in reach') : 'not shown'}`);
        await G.shot('journal-pin-esc');
        await S.press('button', 'Resume', true);
        await S.wait(PLAYING, 5, 'play after Resume');
      }
      // The phone: a tap on Pin.
      await S.phone(true);
      if (!(await S.eval('game.ui.journal.isOpen'))) {
        await S.press('.touch-journal');
        await S.wait('game.ui.journal.isOpen', 5, 'the journal by touch');
      }
      await S.press('.journal-tab', 'Missions');
      await sleep(400);
      await S.press('button.journal-pin');
      await sleep(500);
      pin = await S.eval('game.story.pin');
      G.check(pin !== before, `on the phone a tap on the tab's Pin pins the mission (${before} to ${pin})`);
      await S.shot(G.name('journal-pinned'));
      await S.press('.journal-close');
      await sleep(600);
      const pin1 = await hudPin();
      G.check(pin1 !== pin0 && pin1 !== '', `the HUD's pin changes: "${pin0}" to "${pin1}"`);
      await S.shot(G.name('pin-changed'));
      await S.phone(false);
      await S.wait(PLAYING, 5, 'play');
      // The desktop's way: the duty board, which frees the mouse.
      await G.reach(() => S.eval(`(() => { const a = game.duties.anchors(game.clock.timePoint()).find((a) => a.target.kind === 'board'); return a ? { x: a.x, z: a.z } : null; })()`), 'board', 1.2);
      await S.key('KeyE');
      await S.wait(`!!__smoke.find('.mission-board')`, 5, 'the mission board');
      G.did('E at the duty board opens the mission board');
      await G.both('mission-board');
      await S.press('.mission-board [data-pin]');
      await sleep(500);
      G.check((await S.eval('game.story.pin')) !== pin, `on the desktop a click on the board's Pin pins a mission (${pin} to ${await S.eval('game.story.pin')})`);
      await S.press('.mission-board-close');
      await S.wait(PLAYING, 5, 'play after the board');
      G.check((await hudPin()) !== pin1, `and the HUD's pin changes again: "${pin1}" to "${await hudPin()}"`);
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
      const dawn = await S.text(), guide = dawn.indexOf('Today');
      G.check(!dawn.some((t) => t.includes('Sleep on your bedroll')), `at a chapter's first dawn the guide card fits the hour (it reads: ${dawn.slice(guide + 1, guide + 3).join(' / ')})`);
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
      await G.shot('self-talk');
      const end = await G.ending({ movie: () => G.shot('ending9-movie') });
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
  };
}

// --- The run ---------------------------------------------------------------------------------------------------------

/** --repl: each <name>.js dropped in the directory runs as an async function body with S and G in scope; quit.js ends it. */
async function repl(S, G, dir) {
  mkdirSync(dir, { recursive: true });
  const AsyncFunction = (async () => {}).constructor;
  console.log(`repl: drop <name>.js in ${dir}; quit.js ends it`);
  for (;;) {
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
const ORDER = ['boot', 'newgame', 'ending10', 'journal', 'book', 'chapter4', 'password', 'truck', 'memory'];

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
    const names = opts.only ?? ORDER;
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

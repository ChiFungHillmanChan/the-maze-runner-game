#!/usr/bin/env node
// The UI gallery's pictures (dev only). Usage:
//   node scripts/ui-shots.mjs --out <dir> [--port 5330] [--only <id,id>] [--sizes 1440x900,1180x820t,844x390t] [--dpr 1]
//                             [--chrome <path>] [--lang <code>]
//
// Starts its own dev server on the port (it refuses one that is taken, and 5391, another session's), opens headless
// Chrome on a fresh temporary profile (removed after), reads the screens off uigallery.html?screen=index, and for each
// size and screen opens uigallery.html?screen=<id>&touch=0|1 and, over the DevTools protocol, takes the picture once the
// page logs `UISHOT ready <id>`: <dir>/<id>-<w>x<h>[-touch].png. A size with a `t` suffix is touch mode: it shoots the
// screens that have a touch picture (touchToo, and the touch-only ones); a size without one shoots every screen but the
// touch-only ones. --only shoots some screens. Each screen has 20 s to log its ready line and 25 s in all (the
// navigation, the ready line and the picture): one past that is `FAIL <file> timeout`, its tab is closed and the run goes
// on in a fresh one, so a page or a DevTools call that never answers cannot hang the run. No page reads or writes a save
// slot: the gallery draws from fixtures and keeps nothing.
// Node only, no dependencies.
//
// Prints one line per picture. Exits 0 when every picture asked for was taken, 1 otherwise, 2 for a bad command line.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** Another session's port: never used. */
const NOT_OURS = 5391;
// The game's languages (src/core/i18n.ts LANGS).
const LANGS = ['en', 'zh-Hant', 'zh-Hans', 'ja', 'ko', 'es', 'pt-BR', 'fr', 'de', 'ru', 'th', 'tr', 'pl'];
const USAGE = 'usage: node scripts/ui-shots.mjs --out <dir> [--port 5330] [--only <id,id>] [--sizes 1440x900,1180x820t,844x390t] [--dpr 1] [--chrome <path>] [--lang <code>]';
/** Seconds a screen may take from its navigation to its ready line; the index, the first page, compiles the modules too. */
const SCREEN_S = 20;
const INDEX_S = 60;
/** Seconds a screen may take in all: the navigation, its ready line and the picture (any of them can hang). */
const SHOT_S = SCREEN_S + 5;

function usage(problem) {
  console.error(`ui-shots: ${problem}\n${USAGE}`);
  process.exit(2);
}

function parseArgs(argv) {
  const o = {
    out: null, port: 5330, only: null, sizes: '1440x900,1180x820t,844x390t', dpr: 1, lang: null,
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
      case '--sizes': o.sizes = value(); break;
      case '--dpr': o.dpr = Number(value()); break;
      case '--lang': o.lang = value(); break;
      case '--chrome': o.chrome = value(); break;
      case '-h': case '--help': console.log(USAGE); process.exit(0); break;
      default: usage(`unknown option '${flag}'`);
    }
  }
  if (!o.out) usage('--out <dir> is needed');
  if (!Number.isInteger(o.port) || o.port < 1 || o.port > 65535) usage('--port must be a port number');
  if (o.port === NOT_OURS) usage(`port ${NOT_OURS} belongs to another session`);
  if (!Number.isFinite(o.dpr) || o.dpr < 0.25 || o.dpr > 4) usage('--dpr must be a number from 0.25 to 4');
  if (o.lang !== null && !LANGS.includes(o.lang)) usage(`--lang is one of ${LANGS.join(', ')}`);
  if (o.only && o.only.length === 0) usage('--only names no screen');
  o.sizes = o.sizes.split(',').map((s) => s.trim()).filter(Boolean).map((s) => {
    const m = /^(\d+)x(\d+)(t?)$/.exec(s);
    if (!m || Number(m[1]) < 1 || Number(m[2]) < 1) usage(`a size is <width>x<height>, with a t for touch mode, not '${s}'`);
    return { w: Number(m[1]), h: Number(m[2]), touch: m[3] === 't' };
  });
  if (o.sizes.length === 0) usage('--sizes names none');
  if (!existsSync(o.chrome)) usage(`no Chrome at ${o.chrome} (set --chrome or CHROME)`);
  return o;
}

const opts = parseArgs(process.argv.slice(2));
const base = `http://localhost:${opts.port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A step's time ran out (`within`). */
class Timeout extends Error {}

/** `p`, or a Timeout once `seconds` pass: a DevTools call or a page that never answers fails rather than hangs. */
function within(p, seconds, what) {
  let timer = null;
  const late = new Promise((_, failed) => {
    timer = setTimeout(() => failed(new Timeout(`timeout: ${what} took over ${seconds} s`)), seconds * 1000);
  });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

// --- What is running, for the cleanup -----------------------------------------------------------------------------

const live = { server: null, chrome: null, profile: null };
function cleanup() {
  if (live.chrome && live.chrome.exitCode === null) live.chrome.kill('SIGKILL');
  if (live.server && live.server.exitCode === null) live.server.kill('SIGTERM');
  if (live.profile) rmSync(live.profile, { recursive: true, force: true });
  live.chrome = live.server = live.profile = null;
}
process.on('exit', cleanup);
process.on('SIGINT', () => process.exit(130));
process.on('SIGTERM', () => process.exit(143));

/** The last lines a process or the page wrote, for a failure's report. */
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

// --- The dev server ------------------------------------------------------------------------------------------------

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
    console.error(`ui-shots: something already answers on port ${opts.port}; this script starts its own server: pick another --port (5330-5339)`);
    process.exit(1);
  }
  const log = tail(20);
  // vite itself, not npx: the process kept is then the server's own, so the cleanup stops it.
  const server = spawn(join(ROOT, 'node_modules/.bin/vite'), ['--port', String(opts.port), '--strictPort'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  live.server = server;
  server.stdout.on('data', (d) => log.push(d));
  server.stderr.on('data', (d) => log.push(d));
  for (let i = 0; i < 120 && server.exitCode === null; i++) {
    if (await answers('/uigallery.html')) return;
    await sleep(500);
  }
  console.error(`ui-shots: the dev server did not start on ${opts.port}:\n${log.text}`);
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
      return new Promise((resolve, reject) => pending.set(id, { resolve, reject, method }));
    },
    on(fn) {
      listeners.push(fn);
    },
  };
}

/** Chrome headless on a fresh profile, and the browser's DevTools socket, read from the profile's DevToolsActivePort. */
async function launchChrome(log) {
  const profile = mkdtempSync(join(tmpdir(), 'shiftwall-ui-shots-'));
  live.profile = profile;
  const { w, h } = opts.sizes[0];
  const chrome = spawn(opts.chrome, [
    '--headless=new', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check',
    '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows',
    '--mute-audio', '--hide-scrollbars', `--window-size=${w},${h}`, 'about:blank',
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

// --- The pictures --------------------------------------------------------------------------------------------------

/**
 * The page's ready lines. go(url, id, seconds) navigates and resolves once the new page has logged `UISHOT ready <id>`,
 * or rejects on its `UISHOT failed` line, an uncaught exception, a crash or the time running out. Lines from the page
 * before (a ready line of the same id at another size) are never taken: only those after the new document commits are.
 */
function pageWatch(c, sessionId, log) {
  let waiter = null;
  c.on((msg) => {
    if (msg.sessionId !== sessionId || !waiter) return;
    const w = waiter;
    if (msg.method === 'Page.frameNavigated' && !msg.params.frame.parentId) w.committed = true;
    else if (msg.method === 'Inspector.targetCrashed') w.fail('the page crashed');
    else if (msg.method === 'Runtime.exceptionThrown' && w.committed) {
      const d = msg.params.exceptionDetails;
      w.fail(`exception: ${d.exception?.description ?? d.text}`);
    } else if (msg.method === 'Runtime.consoleAPICalled' && w.committed) {
      const text = msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ');
      log.push(`console.${msg.params.type}: ${text}`);
      if (text === `UISHOT ready ${w.id}`) w.done();
      else if (text.startsWith(`UISHOT failed ${w.id}`)) w.fail(text.slice(`UISHOT failed ${w.id}`.length).trim());
    }
  });
  return async (url, id, seconds) => {
    let timer = null;
    const ready = new Promise((done, failed) => {
      waiter = {
        id, committed: false,
        done: () => done(),
        fail: (why) => failed(new Error(why)),
      };
      timer = setTimeout(() => failed(new Error(`no 'UISHOT ready ${id}' within ${seconds} s`)), seconds * 1000);
    });
    ready.catch(() => {}); // handled below; a navigation that never answers must not leave it unhandled
    try {
      const nav = await c.send('Page.navigate', { url }, sessionId);
      if (nav.errorText) throw new Error(`navigation: ${nav.errorText}`);
      await ready;
    } finally {
      clearTimeout(timer);
      waiter = null;
    }
  };
}

/** Every picture of the run, in order: each size, and in it each screen it shoots. */
function plan(screens) {
  const shots = [];
  for (const size of opts.sizes) {
    for (const s of screens) {
      if (opts.only && !opts.only.includes(s.id)) continue;
      if (size.touch ? !(s.touchToo || s.touchOnly) : s.touchOnly) continue;
      shots.push({ id: s.id, size, file: `${s.id}-${size.w}x${size.h}${size.touch ? '-touch' : ''}${opts.lang ? `-${opts.lang}` : ''}.png` });
    }
  }
  return shots;
}

async function shootAll() {
  const log = tail(12);
  const { chrome, ws, profile } = await launchChrome(log);
  let c = null;
  let taken = 0, failed = 0;
  try {
    c = devtools(ws);
    const dt = c;
    /** A fresh tab at `size`, watched for its ready lines. */
    const openTab = async (size) => {
      const { targetId } = await dt.send('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await dt.send('Target.attachToTarget', { targetId, flatten: true });
      await dt.send('Runtime.enable', {}, sessionId);
      await dt.send('Page.enable', {}, sessionId);
      const tab = { targetId, sessionId, go: pageWatch(dt, sessionId, log), metrics: ({ w, h }) => dt.send('Emulation.setDeviceMetricsOverride', {
        width: w, height: h, deviceScaleFactor: opts.dpr, mobile: false, screenWidth: w, screenHeight: h,
      }, sessionId) };
      await tab.metrics(size);
      return tab;
    };
    let tab = await within(openTab(opts.sizes[0]), 15, 'opening a tab');
    await tab.go(`${base}/uigallery.html?screen=index`, 'index', INDEX_S);
    const { result } = await c.send('Runtime.evaluate', { expression: 'JSON.stringify(window.__uiGallery ?? null)', returnByValue: true }, tab.sessionId);
    const screens = JSON.parse(result.value ?? 'null');
    if (!Array.isArray(screens) || screens.length === 0) throw new Error('the index page lists no screens');
    const unknown = (opts.only ?? []).filter((id) => !screens.some((s) => s.id === id));
    if (unknown.length) throw new Error(`--only names no screen of the gallery: ${unknown.join(', ')} (it has ${screens.map((s) => s.id).join(', ')})`);
    const shots = plan(screens);
    if (shots.length === 0) throw new Error('nothing to shoot: no screen asked for is shot at these sizes (touch-only screens need a size with a t)');
    console.log(`${shots.length} pictures to take, into ${opts.out}`);

    let size = opts.sizes[0];
    for (const shot of shots) {
      const from = Date.now();
      const t = tab;
      try {
        const data = await within((async () => {
          if (shot.size !== size) await t.metrics((size = shot.size));
          await t.go(`${base}/uigallery.html?screen=${encodeURIComponent(shot.id)}&touch=${shot.size.touch ? 1 : 0}${opts.lang ? `&lang=${opts.lang}` : ''}`, shot.id, SCREEN_S);
          return (await c.send('Page.captureScreenshot', { format: 'png' }, t.sessionId)).data;
        })(), SHOT_S, shot.file);
        writeFileSync(join(opts.out, shot.file), Buffer.from(data, 'base64'));
        taken++;
        console.log(`ok    ${shot.file}  ${((Date.now() - from) / 1000).toFixed(1)} s`);
      } catch (e) {
        failed++;
        rmSync(join(opts.out, shot.file), { force: true }); // an earlier run's picture would pass for this one
        console.log(`FAIL  ${shot.file}  ${e.message}`);
        if (e instanceof Timeout) {
          // A page that hung stays hung: close its tab and go on in a fresh one.
          await within(c.send('Target.closeTarget', { targetId: t.targetId }), 5, 'closing the tab').catch(() => {});
          tab = await within(openTab(size), 15, 'opening a tab');
        }
      }
    }
  } catch (e) {
    failed++;
    console.error(`ui-shots: ${e.message}; last lines:\n${log.text}`);
  } finally {
    await closeChrome(c, chrome, profile);
  }
  return { taken, failed };
}

// --- The run -------------------------------------------------------------------------------------------------------

const started = Date.now();
mkdirSync(opts.out, { recursive: true });
await startServer();
const { taken, failed } = await shootAll();
console.log(`${opts.out}: ${taken} pictures in ${Math.round((Date.now() - started) / 1000)} s${failed ? `, ${failed} failed` : ''}`);
process.exit(failed ? 1 : 0);

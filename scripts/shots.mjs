#!/usr/bin/env node
// The screenshot tool (dev only). Usage:
//   node scripts/shots.mjs --out <dir> [--presets low,medium,high] [--port 5199] [--size 1512,945] [--dpr 2]
//                          [--timeout <s>] [--only <view,view>] [--query 'k=v&k2=v2'] [--chrome <path>]
//
// Starts the dev server on the port if none answers there (one that does must serve this checkout), then for each
// preset opens src/dev/shots.ts's page (?shots=1&preset=<p>) in headless Chrome and, over the DevTools protocol, takes a
// picture each time the page logs a SHOT line: <dir>/<preset>-<view>.png. Each view's luma, as the page measured it, goes
// to <dir>/luma.json ({preset: {view: {mean, p10, p90, centre, calls, reads}}}, merged into the file already there: centre is
// the middle half's mean, calls the frame's draw calls (tris its triangles), reads whether it reads as a night frame (shots.ts's reads), crops
// the luma, colour and canvas box of a view's crops by name, and period their means over a Husk core's pulse, for the
// views that have them: R8-1's). A view the page could not reach (a SHOT-SKIPPED line) is
// printed with its reason, and goes to luma.json's "skipped" ({"<preset>-<view>": why}); its picture and luma from an
// earlier run are removed. The step drill's STEP line (--query 'step=1') is printed as it comes. --only shoots some
// views (the page's ?only=); --query adds flags
// to the page's URL; --timeout is the seconds a preset may take. By default that scales with the views the page plans
// (its SHOTS planned line): START_S, and VIEW_S for each; UNPLANNED_S for a page that plans none (the step drill, the
// dusk run). Chrome gets a fresh temporary profile
// for each preset (removed after), so the real profile and its save slots are never opened; the run plays in slot 3.
// Node only, no dependencies.
//
// Exits 0 when every view asked for was shot; 3 when some were skipped and the rest shot; 1 when a preset failed or ran
// out of time (whatever was skipped); 2 for a bad command line.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { loadavg, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PRESETS = ['low', 'medium', 'high', 'ultra'];
/** Another session's port: never used. */
const NOT_OURS = 5391;
const USAGE = 'usage: node scripts/shots.mjs --out <dir> [--presets low,medium,high] [--port 5199] [--size 1512,945] [--dpr 2] [--timeout <s>] [--only <views>] [--query <k=v&...>] [--chrome <path>]';
/**
 * A preset's time by default, from the views its page plans (SHOTS planned <n>): START_S and VIEW_S for each. Both are
 * measured, from the 712 preset runs of this script the graphics work had logged by stage 5 Part B ("<preset> <n> pictures in <s> s"):
 * no run of four views or more took over 10 s a view (High's four Husk views: 40 s, its start included), and no run of
 * one view over 12 s with its start, so START_S leaves the start more than twice that. A page that plans none (the step
 * drill, the dusk run) has the old UNPLANNED_S.
 */
const START_S = 30;
const VIEW_S = 10;
const UNPLANNED_S = 240;

function usage(problem) {
  console.error(`shots: ${problem}\n${USAGE}`);
  process.exit(2);
}

function parseArgs(argv) {
  const o = {
    out: null, presets: ['low', 'medium', 'high'], port: 5199, size: [1512, 945], dpr: 2, timeout: null, only: null, query: '',
    chrome: process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const value = () => {
      const v = argv[++i];
      if (v === undefined || v.startsWith('--')) usage(`${flag} needs a value`);
      return v;
    };
    const count = (v, min) => {
      const n = Number(v);
      if (!Number.isFinite(n) || n < min) usage(`${flag} must be a number of at least ${min}, not '${v}'`);
      return n;
    };
    switch (flag) {
      case '--out': o.out = resolve(value()); break;
      case '--presets': o.presets = value().split(',').map((s) => s.trim()).filter(Boolean); break;
      case '--port': o.port = count(value(), 1); break;
      case '--size': {
        const v = value(), wh = v.split(',').map(Number);
        if (wh.length !== 2 || !wh.every((n) => Number.isInteger(n) && n > 0)) usage(`--size is <width>,<height> in CSS px, not '${v}'`);
        o.size = wh;
        break;
      }
      case '--dpr': o.dpr = count(value(), 0.25); break;
      case '--timeout': o.timeout = count(value(), 1); break;
      case '--only': o.only = value(); break;
      case '--query': o.query = value().replace(/^[?&]+/, ''); break;
      case '--chrome': o.chrome = value(); break;
      case '-h': case '--help': console.log(USAGE); process.exit(0); break;
      default: usage(`unknown option '${flag}'`);
    }
  }
  if (!o.out) usage('--out <dir> is needed');
  if (o.presets.length === 0) usage('--presets names none');
  for (const p of o.presets) if (!PRESETS.includes(p)) usage(`unknown preset '${p}' (${PRESETS.join(', ')})`);
  if (o.port === NOT_OURS) usage(`port ${NOT_OURS} belongs to another session`);
  if (!existsSync(o.chrome)) usage(`no Chrome at ${o.chrome} (set --chrome or CHROME)`);
  return o;
}

const opts = parseArgs(process.argv.slice(2));
const base = `http://localhost:${opts.port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

/** Whether the server on the port is this checkout's: it serves this very src/dev/shots.ts (Vite's ?raw gives its text). */
async function servesThisCheckout() {
  const r = await answers('/src/dev/shots.ts?raw');
  return r !== null && (await r.text()).includes(JSON.stringify(readFileSync(join(ROOT, 'src/dev/shots.ts'), 'utf8')));
}

async function ensureServer() {
  if (await answers()) {
    if (!(await servesThisCheckout())) {
      console.error(`shots: the server on port ${opts.port} is not this checkout's; stop it, or pick another --port (5191-5199)`);
      process.exit(1);
    }
    console.log(`using the server already on ${opts.port}`);
    return;
  }
  const log = tail(20);
  // vite itself, not npx: the process kept is then the server's own, so the cleanup stops it.
  const server = spawn(join(ROOT, 'node_modules/.bin/vite'), ['--port', String(opts.port), '--strictPort'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  live.server = server;
  server.stdout.on('data', (d) => log.push(d));
  server.stderr.on('data', (d) => log.push(d));
  for (let i = 0; i < 120 && server.exitCode === null; i++) {
    if (await answers()) return;
    await sleep(500);
  }
  console.error(`shots: the dev server did not start on ${opts.port}:\n${log.text}`);
  process.exit(1);
}

// --- Chrome and the DevTools protocol -------------------------------------------------------------------------------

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
  const profile = mkdtempSync(join(tmpdir(), 'shiftwall-shots-'));
  live.profile = profile;
  const [w, h] = opts.size;
  const chrome = spawn(opts.chrome, [
    '--headless=new', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check',
    ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []), '--enable-gpu',
    '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows',
    '--mute-audio', '--hide-scrollbars', `--window-size=${w},${h}`, `--force-device-scale-factor=${opts.dpr}`, 'about:blank',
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

// --- One preset ----------------------------------------------------------------------------------------------------

function pageUrl(preset) {
  let url = `${base}/?shots=1&preset=${preset}`;
  if (opts.only) url += `&only=${encodeURIComponent(opts.only)}`;
  if (opts.query) url += `&${opts.query}`;
  return url;
}

const fmt = (x) => x.toFixed(4);

/** The WebGL renderer's own name (WEBGL_debug_renderer_info), from a throwaway context in the page. */
const GPU_NAME = `(() => {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return 'no WebGL2';
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
})()`;

/** Shoots every view the page has for `preset`; resolves with how many it shot and skipped, or throws why it could not finish. */
async function shootPreset(preset, record) {
  const log = tail(12);
  const { chrome, ws, profile } = await launchChrome(log);
  let c = null;
  let timer = null;
  /** (Re)sets the preset's time to `s` s from its start (`from`); armed below, before the page loads. */
  let arm = () => {};
  const from = Date.now();
  try {
    c = devtools(ws);
    const { targetInfos } = await c.send('Target.getTargets');
    const page = targetInfos.find((t) => t.type === 'page');
    const targetId = page ? page.targetId : (await c.send('Target.createTarget', { url: 'about:blank' })).targetId;
    const { sessionId } = await c.send('Target.attachToTarget', { targetId, flatten: true });
    let shot = 0, skipped = 0;
    const finished = new Promise((done, failed) => {
      let queue = Promise.resolve();
      const png = (name) => join(opts.out, `${preset}-${name}.png`);
      const take = async (name, luma) => {
        const { data } = await c.send('Page.captureScreenshot', { format: 'png' }, sessionId);
        writeFileSync(png(name), Buffer.from(data, 'base64'));
        (record[preset] ??= {})[name] = luma;
        delete record.skipped[`${preset}-${name}`];
        shot++;
        const centre = typeof luma.centre === 'number' ? `  centre ${fmt(luma.centre)}` : '';
        const calls = (typeof luma.calls === 'number' ? `  calls ${luma.calls}` : '') + (typeof luma.tris === 'number' ? `  tris ${luma.tris}` : '');
        const reads = typeof luma.reads === 'boolean' ? `  reads ${luma.reads ? 'yes' : 'no'}` : '';
        console.log(`${preset.padEnd(7)} ${name.padEnd(24)} mean ${fmt(luma.mean)}  p10 ${fmt(luma.p10)}  p90 ${fmt(luma.p90)}${centre}${calls}${reads}`);
        for (const [crop, l] of Object.entries(luma.crops ?? {})) { // the view's crops (R8-1), each on its own line
          const box = l.box ? `  box ${l.box.x},${l.box.y} ${l.box.w}x${l.box.h}` : '';
          const rgb = Array.isArray(l.rgb) ? `  rgb ${l.rgb.map(fmt).join(',')}` : '';
          const over = luma.period?.crops?.[crop];
          const period = over ? `  pulse-mean ${fmt(over.mean)} (${luma.period.frames} frames)` : '';
          console.log(`${''.padEnd(7)}   ${crop.padEnd(22)} mean ${fmt(l.mean)}  p10 ${fmt(l.p10)}  p90 ${fmt(l.p90)}${rgb}${box}${period}`);
        }
        await c.send('Runtime.evaluate', { expression: 'window.__shotTaken()' }, sessionId);
      };
      // An earlier run's picture of a view skipped now would pass for today's: it goes, with its luma.
      const skip = (name, why) => {
        rmSync(png(name), { force: true });
        if (record[preset]) delete record[preset][name];
        record.skipped[`${preset}-${name}`] = why;
        skipped++;
        console.log(`${preset.padEnd(7)} ${name.padEnd(24)} SKIPPED: ${why}`);
      };
      c.on((msg) => {
        if (msg.sessionId !== sessionId) return;
        if (msg.method === 'Inspector.targetCrashed') failed(new Error('the page crashed'));
        if (msg.method === 'Runtime.exceptionThrown') log.push(`exception: ${msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text}`);
        if (msg.method !== 'Runtime.consoleAPICalled') return;
        const text = msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ');
        log.push(`console.${msg.params.type}: ${text}`);
        if (text.startsWith('[light]')) console.log(text);
        if (msg.params.type === 'error' && /WebGLProgram|shader error/i.test(text)) failed(new Error(text));
        if (/^(ENV|DUSK) \{/.test(text)) console.log(`${preset.padEnd(7)} ${text}`); // the light's bakes and the dusk run (?dusk=1)
        const plan = /^SHOTS planned (\d+)$/.exec(text);
        if (plan && opts.timeout === null) arm(START_S + VIEW_S * Number(plan[1]));
        if (plan) console.log(`${preset.padEnd(7)} ${plan[1]} views planned${opts.timeout === null ? `: up to ${START_S + VIEW_S * Number(plan[1])} s` : ''}`);
        const m = /^SHOT (\S+) (\{.*\})$/.exec(text), s = /^SHOT-SKIPPED (\S+) (.*)$/.exec(text);
        if (m) queue = queue.then(() => take(m[1], JSON.parse(m[2]))).catch(failed);
        else if (s) queue = queue.then(() => skip(s[1], s[2])).catch(failed);
        else if (text.startsWith('STEP {')) console.log(`${preset.padEnd(7)} ${text}`); // the step drill's times (?step=1)
        else if (text === 'SHOTS done') void queue.then(() => done({ shot, skipped }));
        else if (text.startsWith('SHOTS failed')) failed(new Error(`the page: ${text.slice('SHOTS failed'.length).trim()}`));
      });
    });
    const timeout = new Promise((_, failed) => {
      arm = (s) => {
        clearTimeout(timer);
        timer = setTimeout(() => failed(new Error(`no 'SHOTS done' within ${s} s`)), Math.max(0, s * 1000 - (Date.now() - from)));
      };
      arm(opts.timeout ?? UNPLANNED_S);
    });
    await c.send('Runtime.enable', {}, sessionId);
    await c.send('Page.enable', {}, sessionId);
    // The chip this Chrome draws with, once: a software renderer's numbers are not the machine's.
    const { result: gpu } = await c.send('Runtime.evaluate', { expression: GPU_NAME, returnByValue: true }, sessionId);
    const software = /swiftshader|llvmpipe|software/i.test(gpu.value);
    console.log(`${preset.padEnd(7)} GPU ${gpu.value}${software ? '  (a software renderer: these numbers are not the GPU\'s)' : ''}`);
    // The page is exactly --size (the window alone leaves headless Chrome's own strip off its height), at --dpr.
    const [width, height] = opts.size;
    await c.send('Emulation.setDeviceMetricsOverride', {
      width, height, deviceScaleFactor: opts.dpr, mobile: false, screenWidth: width, screenHeight: height,
    }, sessionId);
    await c.send('Page.navigate', { url: pageUrl(preset) }, sessionId);
    return await Promise.race([finished, timeout]);
  } catch (e) {
    e.lastLines = log.text;
    throw e;
  } finally {
    clearTimeout(timer);
    await closeChrome(c, chrome, profile);
  }
}

// --- The run -------------------------------------------------------------------------------------------------------

const started = Date.now();
mkdirSync(opts.out, { recursive: true });
await ensureServer();
console.log(`load averages: ${loadavg().map((x) => x.toFixed(2)).join(' ')}`);
const lumaFile = join(opts.out, 'luma.json');
/** luma.json: {preset: {view: luma}}, and "skipped": {"<preset>-<view>": why} while any view is. */
const record = existsSync(lumaFile) ? JSON.parse(readFileSync(lumaFile, 'utf8')) : {};
record.skipped ??= {};
const save = () => {
  const { skipped, ...byPreset } = record;
  writeFileSync(lumaFile, `${JSON.stringify(Object.keys(skipped).length ? { ...byPreset, skipped } : byPreset, null, 2)}\n`);
};
let failures = 0, skips = 0;
for (const preset of opts.presets) {
  const from = Date.now();
  try {
    const n = await shootPreset(preset, record);
    skips += n.skipped;
    const skippedText = n.skipped ? `, ${n.skipped} skipped` : '';
    console.log(`${preset.padEnd(7)} ${n.shot} pictures${skippedText} in ${Math.round((Date.now() - from) / 1000)} s`);
  } catch (e) {
    failures++;
    console.error(`${preset}: ${e.message}; last lines:\n${e.lastLines ?? ''}`);
  } finally {
    save();
  }
}
const failedText = failures ? `, ${failures} preset(s) failed` : '', skippedText = skips ? `, ${skips} view(s) skipped` : '';
console.log(`${opts.out}: ${Math.round((Date.now() - started) / 1000)} s in all${failedText}${skippedText}`);
process.exit(failures ? 1 : skips ? 3 : 0);

// The checkout this folder lives in, served by Vite, and headless Chrome on a throwaway profile, driven over DevTools.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(HERE, '..', '..');
/** Where runs are written: never committed (.gitignore). */
export const RUNS = join(ROOT, 'output', 'first-time-players');
/** Ports other work on this project uses: never taken. */
export const NOT_OURS = [5391, 5197, 5198, 5199];
export const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
/** Longest one step in the page may take in real time. */
const ANSWER_MS = 180_000;

/** A folder of our own under the system's temporary folder, removed when the process ends. */
function scratch(name) {
  const dir = mkdtempSync(join(tmpdir(), name));
  process.on('exit', () => { try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* left for the system to clear */ } });
  return dir;
}

/** Serves the game. Files are read once: an edit to src during a run is not picked up by it. */
export async function serve(port) {
  const server = await createServer({
    root: ROOT, configFile: join(ROOT, 'vite.config.ts'), envDir: false, cacheDir: scratch('first-time-players-vite-'), logLevel: 'error',
    server: { host: '127.0.0.1', port, strictPort: true, hmr: false, watch: null },
  });
  await server.listen();
  return { url: `http://127.0.0.1:${port}/`, close: () => server.close() };
}

/** One Chrome. page() opens a tab in a browser context of its own, so no two players share storage. */
export async function launch(path) {
  if (!existsSync(path)) throw new Error('Chrome was not found: give its path with --chrome or the CHROME variable');
  const profile = scratch('first-time-players-chrome-');
  const chrome = spawn(path, [
    '--headless=new', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check', '--lang=en-US',
    ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []), '--enable-gpu', '--disable-renderer-backgrounding', '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows', '--mute-audio', '--hide-scrollbars', '--window-size=1280,800', '--force-device-scale-factor=1', 'about:blank',
  ], { stdio: 'ignore' });
  const kill = () => { try { chrome.kill('SIGKILL'); } catch { /* gone already */ } };
  process.prependListener('exit', kill); // before its profile is removed
  const ws = await connect(chrome, join(profile, 'DevToolsActivePort'));

  let last = 0;
  const waiting = new Map(), listeners = new Set();
  const failAll = (why, sessionId) => { for (const [id, w] of waiting) if (!sessionId || w.sessionId === sessionId) { waiting.delete(id); w.no(new Error(why)); } };
  ws.addEventListener('close', () => failAll('Chrome closed'));
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id === undefined) { for (const f of listeners) f(m); return; }
    const w = waiting.get(m.id);
    if (!w) return;
    waiting.delete(m.id);
    if (m.error) w.no(new Error(`${w.method}: ${m.error.message}`)); else w.ok(m.result);
  });
  const send = (method, params = {}, sessionId = undefined) => new Promise((ok, no) => {
    const id = ++last, timer = setTimeout(() => { if (waiting.delete(id)) no(new Error(`${method}: no answer for ${ANSWER_MS / 1000} s`)); }, ANSWER_MS);
    const done = (f) => (v) => { clearTimeout(timer); f(v); };
    waiting.set(id, { ok: done(ok), no: done(no), method, sessionId });
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });

  return {
    kill,
    async page(before) {
      const { browserContextId } = await send('Target.createBrowserContext');
      const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
      const errors = [];
      const listener = (m) => {
        if (m.sessionId !== sessionId) return;
        if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
        if (m.method === 'Inspector.targetCrashed') failAll('the page crashed', sessionId);
      };
      listeners.add(listener);
      const toPage = (method, params) => send(method, params, sessionId);
      await toPage('Runtime.enable');
      await toPage('Page.enable');
      await toPage('Inspector.enable');
      await toPage('Emulation.setFocusEmulationEnabled', { enabled: true });
      await toPage('Page.addScriptToEvaluateOnNewDocument', { source: before });
      return {
        send: toPage, errors,
        async ev(expression) {
          const r = await toPage('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
          if (r.exceptionDetails) throw new Error(`${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text} in ${expression.slice(0, 160)}`);
          return r.result.value;
        },
        async close() {
          listeners.delete(listener);
          await send('Target.closeTarget', { targetId }).catch(() => {});
          await send('Target.disposeBrowserContext', { browserContextId }).catch(() => {});
        },
      };
    },
  };
}

async function connect(chrome, portFile) {
  for (let i = 0; i < 200; i++) {
    if (chrome.exitCode !== null) throw new Error(`Chrome ended (${chrome.exitCode}) before it could be used`);
    const lines = existsSync(portFile) ? readFileSync(portFile, 'utf8').split('\n') : [];
    if (lines.length >= 2 && lines[1].startsWith('/')) {
      const ws = new WebSocket(`ws://127.0.0.1:${lines[0].trim()}${lines[1].trim()}`);
      await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('could not connect to Chrome')); });
      return ws;
    }
    await sleep(200);
  }
  throw new Error('Chrome did not open for DevTools within 40 s');
}

/** Opens the game for player `P` in maze `seed`: New Game in slot 3, the first cards, and the first moment of day 1. */
export async function openGame(chrome, url, P, seed) {
  const page = await chrome.page(readFileSync(join(HERE, 'page-clock.js'), 'utf8'));
  try {
    await page.send('Emulation.setDeviceMetricsOverride', { width: P.w, height: P.h, deviceScaleFactor: 1, mobile: false });
    await page.send('Page.navigate', { url });
    const until = async (what, seconds = 90) => {
      for (let i = 0; i < seconds * 10; i++) { if (await page.ev(what).catch(() => false)) return; await sleep(100); }
      throw new Error(`the game did not get to: ${what.slice(0, 120)} | ${page.errors.slice(-2).join(' | ')}`);
    };
    const button = (label) => `[...document.querySelectorAll('button')].filter((b) => b.offsetParent && !b.disabled && b.textContent.trim() === ${JSON.stringify(label)})`;
    const there = (label) => `${button(label)}.length > 0`;
    const click = async (label, i = 0) => { await until(there(label)); await page.ev(`${button(label)}[${i}].click()`); };
    await click('New Game');
    await until(`${button('Start here')}.length === 3`);
    await page.ev(`(() => {
      const field = document.querySelector('.menu-seed-field');
      field.value = ${JSON.stringify(String(seed))};
      for (const type of ['input', 'change']) field.dispatchEvent(new Event(type, { bubbles: true }));
    })()`);
    await click('Start here', 2); // the third slot: slots 1 and 2 are never used
    await until(`${there('Play')} || ${there('Man')}`);
    if (await page.ev(there('Play'))) await click('Play'); // the graphics card of a first start
    await click(P.who);
    await click('Start');
    await until('!!window.game', 120);
    await sleep(1500);
    await page.ev(readFileSync(join(HERE, 'page-player.js'), 'utf8'));
    await page.ev(`__makePlayer(${P.i + 1})`);
    await page.ev('__clock.enter()');
    return page;
  } catch (e) {
    await page.close();
    throw e;
  }
}

// Put into the page before the game's own code. It gives the test control of time, so that a player's 30 minutes run in
// about one: performance.now, Date.now, requestAnimationFrame and the timers follow a clock that only moves when
// page-player.js steps it. Until enter() is called (the title, loading) they run as usual.
//
// It also stands in for what headless Chrome refuses (the pointer lock, a visible tab), takes the sound away, and stops
// the game from drawing: the players read the page's text and the game's state, so no picture is needed.
(() => {
  const real = {
    now: performance.now.bind(performance),
    raf: window.requestAnimationFrame.bind(window),
    setTimeout: window.setTimeout.bind(window),
    dateNow: Date.now.bind(Date),
  };
  const clock = window.__clock = { on: false, t: 0, frames: 0, runs: 0, errors: {}, errorCount: 0, real };
  const frames = new Map(), timers = new Map();
  let id = 1e6;

  const failed = (e) => {
    clock.errorCount++;
    const text = String((e && e.stack) || e).slice(0, 300);
    clock.errors[text] = (clock.errors[text] ?? 0) + 1;
  };

  performance.now = () => (clock.on ? clock.t : real.now());
  const epoch = real.dateNow() - real.now();
  Date.now = () => Math.round(epoch + performance.now());

  window.requestAnimationFrame = (cb) => {
    const me = ++id;
    frames.set(me, cb);
    if (!clock.on) real.raf(() => { if (!clock.on && frames.delete(me)) cb(performance.now()); });
    return me;
  };
  window.cancelAnimationFrame = (me) => { frames.delete(me); };

  const addTimer = (cb, ms, args, every) => {
    const me = ++id, timer = { cb, args, every, due: performance.now() + Math.max(0, +ms || 0) };
    timers.set(me, timer);
    const arm = () => real.setTimeout(() => {
      if (clock.on || !timers.has(me)) return;
      if (performance.now() + 0.5 < timer.due) return arm();
      if (every) { timer.due = performance.now() + every; arm(); } else timers.delete(me);
      cb(...args);
    }, Math.max(0, timer.due - performance.now()));
    if (!clock.on) arm();
    return me;
  };
  window.setTimeout = (cb, ms, ...args) => (typeof cb === 'function' ? addTimer(cb, ms, args, 0) : real.setTimeout(cb, ms));
  window.setInterval = (cb, ms, ...args) => addTimer(cb, ms, args, Math.max(4, +ms || 4));
  window.clearTimeout = window.clearInterval = (me) => { timers.delete(me); };

  /** From here on time moves only by step(). */
  clock.enter = () => { if (!clock.on) { clock.t = performance.now(); clock.on = true; } };
  /** One frame, `ms` later: the timers that are due, then the frame callbacks. What throws is counted, as a browser would go on too. */
  clock.step = (ms) => {
    clock.t += ms;
    clock.frames++;
    for (const [me, timer] of [...timers]) {
      if (timer.due > clock.t) continue;
      if (timer.every) timer.due = clock.t + timer.every; else timers.delete(me);
      try { timer.cb(...timer.args); } catch (e) { failed(e); }
    }
    const now = [...frames.values()];
    frames.clear();
    for (const cb of now) { try { cb(clock.t); } catch (e) { failed(e); } }
  };
  /** Lets the page's own tasks (loads, messages) run. */
  const channel = new MessageChannel();
  let wake = null;
  channel.port1.onmessage = () => { const w = wake; wake = null; w?.(); };
  clock.macro = () => new Promise((ok) => { wake = ok; channel.port2.postMessage(0); });

  try { window.AudioContext = window.webkitAudioContext = undefined; } catch { /* no sound to take away */ }

  let locked = null;
  const tell = () => document.dispatchEvent(new Event('pointerlockchange'));
  Object.defineProperty(Document.prototype, 'pointerLockElement', { configurable: true, get: () => locked });
  Element.prototype.requestPointerLock = function () { locked = this; queueMicrotask(tell); return Promise.resolve(); };
  Document.prototype.exitPointerLock = function () { if (locked) { locked = null; queueMicrotask(tell); } };
  clock.isLocked = () => locked !== null;
  Object.defineProperty(document, 'hidden', { get: () => false });
  Object.defineProperty(document, 'visibilityState', { get: () => 'visible' });

  // The dev server's page puts the running game on window.game: seen here as it comes, its drawing is taken out.
  let game = null;
  Object.defineProperty(window, 'game', {
    configurable: true,
    get: () => game,
    set(g) { game = g; if (g) { clock.runs++; if (g.view) g.view.draw = () => {}; } },
  });

  // The content notice counts as read (each player is asked about it in words), and nothing on the page fades or slides.
  try { localStorage.setItem('shiftwall.notice.v1', '1'); } catch { /* no storage: the notice shows */ }
  document.addEventListener('DOMContentLoaded', () => {
    const style = document.createElement('style');
    style.textContent = '*,*::before,*::after{transition:none!important;animation:none!important}';
    document.head.append(style);
  });
})();

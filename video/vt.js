// The recorder's page clock, there before the page's own scripts. Nothing in the page moves by itself: frames, timers,
// CSS animations and the sound all go on by one frame when the recorder calls __vt.step(dt). So a slow machine records
// the same game a fast one plays, and the sound is the game's own, in step with the picture.
(() => {
  const realNow = performance.now.bind(performance);
  const realSet = window.setTimeout.bind(window), realClear = window.clearTimeout.bind(window);
  const day0 = Date.now();
  const vt = { t: 0, real0: realNow(), cap: 15, raf: new Map(), timers: new Map(), next: 1e9, steps: 0, errors: [], followVideo: true };
  window.__vt = vt;
  // A little of the step's real time shows, so a loop that waits on the clock for its budget ends.
  const now = () => vt.t + Math.min(realNow() - vt.real0, vt.cap);
  performance.now = now;
  Date.now = () => Math.floor(day0 + now());
  window.requestAnimationFrame = (cb) => { const id = vt.next++; vt.raf.set(id, cb); return id; };
  window.cancelAnimationFrame = (id) => { vt.raf.delete(id); };

  // Timers of 4 ms and more wait for the page clock; shorter ones only give way to other work, and stay real.
  const arm = (cb, ms, args, every) => { const id = vt.next++; vt.timers.set(id, { at: vt.t + ms, cb, args, every }); return id; };
  window.setTimeout = (cb, ms = 0, ...args) => (typeof cb !== 'function' || !(ms >= 4) ? realSet(cb, ms, ...args) : arm(cb, ms, args, 0));
  window.setInterval = (cb, ms = 0, ...args) => arm(cb, Math.max(4, ms), args, Math.max(4, ms));
  window.clearTimeout = window.clearInterval = (id) => { if (!vt.timers.delete(id)) realClear(id); };

  // --- the sound: an offline context that says it runs, rendered a frame at a time
  const Offline = window.OfflineAudioContext, RATE = 48000, Q = 128;
  const SECONDS = window.__vtSeconds ?? 900; // the whole play's sound, its set-up too: past this it is silent
  const proto = Offline.prototype;
  const A = { ctx: null, started: false, frame: 0, done: null };
  vt.audio = A;
  class PageAudio extends Offline {
    constructor() { super({ numberOfChannels: 2, length: RATE * SECONDS, sampleRate: RATE }); A.ctx ??= this; }
    get state() { return 'running'; }
    resume() { return Promise.resolve(); }
    suspend() { return Promise.resolve(); }
    close() { return Promise.resolve(); }
  }
  window.AudioContext = window.webkitAudioContext = PageAudio;
  const quit = (p, ms) => Promise.race([p, new Promise((r) => realSet(() => r('late'), ms))]);
  vt.sound = async (dt) => {
    const ctx = A.ctx;
    if (!ctx) return;
    A.ms = (A.ms ?? 0) + dt;
    const to = Math.round((A.ms / 1000) * RATE / Q) * Q;
    if (to <= A.frame || to >= RATE * SECONDS) return;
    const stop = proto.suspend.call(ctx, to / RATE);
    if (!A.started) { A.started = true; A.done = ctx.startRendering(); } else proto.resume.call(ctx);
    A.frame = to;
    if ((await quit(stop, 20000)) === 'late') vt.errors.push(`sound late at ${to / RATE}`);
  };
  /** The sound from a to b (s of its own clock), as base64 of 32-bit floats, left and right in turn. */
  vt.take = async (a, b) => {
    proto.resume.call(A.ctx);
    const buf = await A.done, from = Math.round(a * RATE), n = Math.round((b - a) * RATE);
    const l = buf.getChannelData(0), r = buf.getChannelData(1), out = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { out[2 * i] = l[from + i] ?? 0; out[2 * i + 1] = r[from + i] ?? 0; }
    const bytes = new Uint8Array(out.buffer);
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  };

  // --- CSS animations and transitions: held, and moved on by the step
  const held = new WeakSet();
  const animate = (dt) => {
    for (const a of document.getAnimations()) {
      try {
        if (!held.has(a)) { held.add(a); a.pause(); a.currentTime = 0; continue; }
        if (a.playState !== 'paused') continue;
        const end = a.effect?.getComputedTiming().endTime ?? Infinity, t = Number(a.currentTime ?? 0) + dt * (a.playbackRate || 1);
        if (Number.isFinite(Number(end)) && t >= Number(end)) a.finish(); else a.currentTime = t;
      } catch (e) { vt.errors.push(String(e)); }
    }
  };
  const videos = async (dt) => {
    for (const v of document.querySelectorAll('video')) {
      if (!(v.duration > 0) || v.getBoundingClientRect().width === 0) continue;
      v.pause();
      const want = (v.currentTime + dt / 1000) % v.duration;
      await quit(new Promise((ok) => { v.addEventListener('seeked', ok, { once: true }); v.currentTime = want; }), 1500);
    }
  };

  vt.step = async (dt) => {
    vt.t += dt;
    vt.cap = dt * 0.9;
    vt.real0 = realNow();
    for (const [id, x] of [...vt.timers].filter(([, x]) => x.at <= vt.t).sort((p, q) => p[1].at - q[1].at)) {
      if (!vt.timers.has(id)) continue;
      if (x.every) x.at = Math.max(x.at + x.every, vt.t); else vt.timers.delete(id);
      try { x.cb(...x.args); } catch (e) { vt.errors.push(String(e?.stack ?? e)); }
    }
    const q = [...vt.raf.values()];
    vt.raf.clear();
    for (const cb of q) { try { cb(vt.t); } catch (e) { vt.errors.push(String(e?.stack ?? e)); } }
    animate(dt);
    if (vt.followVideo) await videos(dt);
    await vt.sound(dt);
    vt.steps++;
    return { frames: q.length, ms: realNow() - vt.real0, errors: vt.errors.splice(0) };
  };
})();

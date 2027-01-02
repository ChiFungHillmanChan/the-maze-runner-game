// The takes: each plays the real game with real keys and the mouse, and says when the camera is on. Before the camera
// starts the clock may be jumped or the player put somewhere (the debug keys' own levers); while it is on, never.
const W = 'KeyW', SHIFT = 'ShiftLeft';
const said = (q, id) => `game.betaLog.dev.log.some((e) => e.kind === 'said' && e.subject === ${q(id)})`;

/** A drawn mouse pointer: a headless page has none. It goes where the clicks go. */
const pointer = (S) => S.eval(`(() => { const c = document.createElement('div'); c.id = 'rec-pointer';
  c.innerHTML = '<svg width="26" height="26" viewBox="0 0 28 28"><path d="M3 2 L3 22 L8.5 17 L12.5 26 L16 24.5 L12 15.8 L19.5 15.8 Z" fill="#fff" stroke="#111" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  Object.assign(c.style, { position: 'fixed', left: '0', top: '0', zIndex: '2147483647', pointerEvents: 'none', transform: 'translate(900px, 560px)' }); document.body.append(c); })()`);

/** The pointer glided to (x, y) over \`ms\`, as a hand moves it, the page's own hover with it. */
async function glide(S, sleep, to, ms = 600) {
  const from = S.at ?? { x: 900, y: 560 }, n = Math.max(2, Math.round(ms / 33));
  for (let i = 1; i <= n; i++) {
    const u = i / n, e = u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2, x = from.x + (to.x - from.x) * e, y = from.y + (to.y - from.y) * e;
    await S.eval(`document.getElementById('rec-pointer')?.style.setProperty('transform', 'translate(${x - 3}px, ${y - 2}px)')`);
    await S.mouseMove(x, y);
    await sleep(33);
  }
  S.at = to;
}

/** The view eased to (yaw, pitch) with the mouse's travel, over \`ms\`. */
async function look(S, G, sleep, yaw, pitch, ms = 700) {
  const n = Math.max(2, Math.round(ms / 33)), d = await G.off(yaw, pitch), rate = 0.0022 * (await S.eval('game.opts.settings.sensitivity'));
  let was = 0;
  for (let i = 1; i <= n; i++) {
    const u = i / n, e = u * u * (3 - 2 * u);
    await S.eval(`__smoke.look(${(d.yaw * (e - was)) / rate}, ${(-d.pitch * (e - was)) / rate})`);
    was = e;
    await sleep(33);
  }
}

/**
 * Each frame the mouse turns the view toward the way to \`to\` (the game's own route finder), no faster than a hand.
 * Answers a stop function. W and Shift are the take's to hold.
 */
async function steer(S, rec, to, { ahead = 5, most = 3.2, pitch = -0.05 } = {}) {
  await S.eval(`(async () => { const g = await import('/src/game/guidePath.ts'), t = await import('/src/core/timeline.ts'); window.__steer = { to: ${JSON.stringify(to)}, path: null, at: 0, out: { x: 0, z: 0 }, turn(dt) {
    const p = game.player; if (!this.path || performance.now() - this.at > 1500) { this.path = g.guidePath(p, this.to, t.wallsAt(game.world, game.clock.timePoint(), game.run)) ?? this.path; this.at = performance.now(); }
    if (!this.path) return; g.pointAhead(this.path, p, ${ahead}, this.out);
    const want = Math.atan2(this.out.x - p.x, -(this.out.z - p.z)), y = Math.atan2(Math.sin(want - p.yaw), Math.cos(want - p.yaw)), k = Math.max(-${most} * dt, Math.min(${most} * dt, y * Math.min(1, 7 * dt)));
    const rate = 0.0022 * game.opts.settings.sensitivity; __smoke.look(k / rate, -((${pitch}) - p.pitch) * Math.min(1, 4 * dt) / rate); } }; })()`);
  rec.each = async (t, dt) => { await S.eval(`window.game && __steer.turn(${dt / 1000})`).catch(() => {}); };
  return () => { rec.each = null; };
}

export const TAKES = {
  /** How long a frame takes here, and what it looks like: ten frames of the yard by day. */
  probe: async ({ S, G, rec, sleep, fresh }) => {
    await S.load('', fresh());
    await G.start();
    await rec.still('wake');
    await G.begin();
    await G.stand(0, 0, 14, -0.05);
    await sleep(1500);
    await rec.roll('probe');
    await sleep(330);
    await rec.cut();
  },

  /** The title, New Game, the slot, Who are you?, Start: the real menus, one clip with no cut in it. */
  title: async ({ S, G, rec, sleep, fresh }) => {
    await S.load('', fresh());
    await pointer(S);
    await sleep(2500);
    const at = (sel, text, exact = true) => S.wait(`__smoke.point(${JSON.stringify(sel)}, ${JSON.stringify(text)}, ${exact})`, 10, text);
    const go = async (sel, text, ms, rest) => { await glide(S, sleep, await at(sel, text), ms); await sleep(180); await S.click(S.at.x, S.at.y); await sleep(rest); };
    await rec.roll('title');
    await sleep(900);
    await go('button', 'New Game', 800, 700);
    const row = await S.eval(`(() => { const r = [...document.querySelectorAll('.menu-slot')].find((r) => __smoke.shown(r) && r.textContent.includes('Slot 3')); const b = [...r.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Start here').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
    await glide(S, sleep, row, 600);
    await sleep(160);
    await S.click(row.x, row.y);
    await sleep(700);
    await go('button', 'Man', 500, 450);
    await glide(S, sleep, await at('button', 'Start'), 500);
    await sleep(400);
    await rec.cut();
  },

  /** Day 1 in the camp: the dev asks his bot to jump twice if it can hear him. It does. */
  jump: async ({ S, G, rec, sleep, fresh, q }) => {
    await S.load('', fresh());
    await G.start();
    await G.begin();
    await S.wait(`${said(q, 'open.moved')} && !game.voice.pending`, 60, 'the wake lines');
    await rec.roll('jump'); // before the first hop: his line is logged only once his voice has begun
    await S.key('Space');
    await S.wait(said(q, 'live.jump.listen'), 25, 'the invitation to jump twice');
    await sleep(3400);
    await S.key('Space');
    await sleep(1150);
    await S.key('Space');
    await S.wait(said(q, 'signal.twice'), 20, 'his answer');
    await sleep(4200);
    await rec.cut();
  },
};

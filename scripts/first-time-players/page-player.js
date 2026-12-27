// The eyes and hands of one simulated player, put into the page once the game runs. window.__player gets four calls:
//   look()            what this player can see now: words on the screen, people, places, ways on. Only what is shown.
//   act(id, options)  does one thing (walk up to somebody, press the key shown, click a button) by keys, mouse and clicks.
//   think(seconds)    lets game time pass while the player reads or makes up their mind.
//   report()          what happened in the whole game: the dev's own log of it, the lines said, first times, problems.
// All game rules are the game's own. Nothing here moves the player, opens a door or changes the clock.
window.__makePlayer = async (seed) => {
  const [guide, grid, sight, layout, walkGraph, sectors, cast, humanity] = await Promise.all([
    '/src/game/guidePath.ts', '/src/core/grid.ts', '/src/core/los.ts', '/src/core/baseLayout.ts',
    '/src/people/walkGraph.ts', '/src/core/sectors.ts', '/src/people/cast.ts', '/src/story/humanity.ts',
  ].map((u) => import(u)));
  const FRAME = 100; // ms of game time in one step
  const clock = window.__clock, $ = (s, root = document) => root.querySelector(s);
  const game = () => window.game;
  const hypot = Math.hypot, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  let state = seed >>> 0;
  const random = () => { state = (state + 0x6d2b79f5) >>> 0; let t = state; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pick = (list) => list[Math.floor(random() * list.length)];
  const shown = (e) => !!e && e.isConnected && e.checkVisibility({ checkOpacity: false, checkVisibilityCSS: true }) && e.getClientRects().length > 0;
  const text = (e) => (e?.innerText ?? '').replace(/\s*\n\s*/g, ' / ').replace(/\s+/g, ' ').trim();
  const promptText = () => { const e = $('.prompt'); return e && !e.hidden ? text(e) : null; };

  const me = {
    play: 0, input: 0, heard: [], said: [], prompts: new Map(), usedPrompts: {}, ledger: [], met: new Set(), firsts: {},
    visited: {}, trailBack: [], lastWay: null, huskInSight: false, newLandmark: null, frames: 0, lastAt: null,
    still: { key: '', seconds: 0, longest: 0, at: null },
    stats: { dist: 0, mazeS: 0, mazeCells: new Set(), husksSeen: 0, caught: 0, talks: 0, stuck: 0, landmarks: new Set(), dead: 0 },
  };
  const first = (what) => { me.firsts[what] ??= +me.play.toFixed(1); };

  // ---- hands: keys, mouse, buttons
  const KEY = { Space: ' ', ShiftLeft: 'Shift' };
  const key = (type, code) => {
    me.input++;
    const at = document.activeElement && document.activeElement !== document.body ? document.activeElement : document;
    const k = KEY[code] ?? (/^Key(.)$/.test(code) ? code[3].toLowerCase() : code);
    at.dispatchEvent(new KeyboardEvent(type, { code, key: k, bubbles: true, cancelable: true }));
  };
  const held = new Set();
  const hold = (code) => { if (!held.has(code)) { held.add(code); key('keydown', code); } };
  const drop = (code) => { if (held.delete(code)) key('keyup', code); };
  const dropAll = () => [...held].forEach(drop);
  const mouse = (dx) => document.dispatchEvent(new MouseEvent('mousemove', { movementX: dx, movementY: 0, bubbles: true }));
  const tap = async (code, frames = 1) => { key('keydown', code); await step(frames); key('keyup', code); await step(1); };
  const relock = async () => { if (!clock.isLocked()) { game().view.renderer.domElement.click(); await step(2); } };
  const buttons = (root) => (root ? [...root.querySelectorAll('button,[role=button],[role=tab]')].filter((b) => shown(b) && !b.disabled && text(b)) : []);
  const click = async (root, i) => {
    const b = buttons(root)[i];
    if (!b) return 'gone';
    me.input++;
    b.click();
    await step(3);
    await clock.macro();
    return 'clicked';
  };

  // ---- words that come and go: the dev's captions, white words on black, small notes, slips, scene subtitles
  const CHANNELS = {
    dev: () => { const e = $('.dev-caption'); return e && !e.hidden ? $('.dev-caption-text', e).textContent : null; },
    black: () => { const e = $('.dev-system'); return e && !e.hidden ? $('.dev-system-text', e).textContent : null; },
    note: () => { const e = $('.toast'); return e?.classList.contains('show') ? e.textContent : null; },
    slip: () => { const e = $('.patch-slip'); return e && !e.hidden ? text(e) : null; },
    scene: () => { const e = $('.cutscene-subs, .cutscene-line, .scene-line'); return e && !e.hidden && e.textContent ? e.textContent : null; },
  };
  const live = new Map();
  const listen = () => {
    for (const ch in CHANNELS) {
      const now = CHANNELS[ch]() || null, was = live.get(ch);
      if (was && now && now.startsWith(was.text)) { was.text = now; continue; }
      if (was && now !== was.text) {
        const secs = +(me.play - was.from).toFixed(1), at = +was.from.toFixed(1);
        if ((ch === 'dev' || ch === 'slip') && me.said.length < 500) me.said.push([at, secs, game()?.clock?.timePoint()?.day, was.text]);
        me.heard.push({ ch, text: was.text, at, secs });
        live.delete(ch);
      }
      if (now && !live.has(ch)) live.set(ch, { text: now, from: me.play });
    }
  };

  // ---- where the player is, and what is on top of the play view
  const pos = () => ({ x: game().player.x, z: game().player.z });
  const cell = () => grid.worldToCell(game().player.x, game().player.z);
  const inCamp = () => { const c = cell(); return c >= 0 && sectors.isYard(c); };
  const underground = () => { const p = game().player; return Math.abs(p.x) > 1000 || p.z > 1000 || cell() < 0; };
  const huskInSight = () => {
    const G = game(), p = G.player, walls = G.ui.walls;
    let best = null;
    for (const h of G.night.husks) {
      const d = hypot(h.x - p.x, h.z - p.z);
      if (d < 28 && walls && sight.segmentClear(walls, p.x, p.z, h.x, h.z) && (!best || d < best.d)) best = { d, mode: h.mode };
    }
    return best;
  };
  const overlay = () => {
    const G = game();
    if (!G) return { kind: 'loading' };
    const ui = G.ui, showing = (s) => [...document.querySelectorAll(s)].find(shown) ?? null;
    if (ui.dialogue.isOpen) return { kind: 'talk', root: $('.dialogue') };
    if (ui.endingCard?.rolling) return { kind: 'credits', root: [...document.querySelectorAll('.ending-card > *')].find((e) => !e.classList.contains('ending-card-box') && !e.hidden) ?? $('.ending-card') };
    if (ui.endingCard && shown($('.ending-card-box'))) return { kind: 'ending', root: $('.ending-card-box') };
    if (ui.missionBoard.isOpen) return { kind: 'board', root: $('.mission-board') };
    if (ui.board.isOpen) return { kind: 'chart', root: $('.chart-board') };
    if (ui.pageOverlay.isOpen) return { kind: 'page', root: showing('.page-overlay, .page-sheet') };
    if (ui.exitPanel.isOpen) return { kind: 'panel', root: showing('.exit-panel') };
    if (ui.journal.isOpen) return { kind: 'journal', root: $('.journal') };
    if (G.cutscene.filming()) return { kind: 'scene' };
    if (ui.blackout.active) return { kind: 'blackout' };
    const reason = G.control?.pause?.reason ?? null;
    if (!reason) return null;
    const root = [...document.querySelectorAll('.menu-box, [role=dialog]')].filter(shown).at(-1) ?? null;
    return { kind: reason === 'talk' && root ? 'box' : 'menu', reason, root };
  };
  const covered = () => overlay() !== null;

  // ---- time
  const step = async (frames = 1) => {
    for (let i = 0; i < frames; i++) {
      clock.step(FRAME);
      me.play += FRAME / 1000;
      me.frames++;
      if (me.frames % 2 === 0) listen();
      if (me.frames % 5 === 0 && game()) keepTrack();
      if (me.frames % 40 === 0) await clock.macro(); else await null;
    }
  };
  /** Scenes, black screens and loading play out by themselves. */
  const settle = async (max = 90) => {
    const began = clock.real.now();
    for (let t = 0; t < max; t += 0.2) {
      const o = overlay();
      if (!o || !['scene', 'blackout', 'loading'].includes(o.kind)) return;
      if (o.kind === 'loading') { await new Promise((r) => clock.real.setTimeout(r, 50)); if (clock.real.now() - began > 60000) return; }
      await step(2);
      if (o.kind === 'blackout' && Math.round(t * 10) % 10 === 0) await new Promise((r) => clock.real.setTimeout(r, 12));
    }
  };

  // ---- the record, twice a second
  const keepTrack = () => {
    const G = game(), p = G.player;
    if (!p) return;
    if (me.lastAt) { const d = hypot(p.x - me.lastAt.x, p.z - me.lastAt.z); if (d < 20) me.stats.dist += d; }
    me.lastAt = pos();
    const tp = G.clock.timePoint();
    if (tp.day === 1 && tp.phase !== 'day') first('six');
    watchClock(tp);
    const prompt = G.ui.use ? promptText() : null;
    if (prompt && !me.prompts.has(prompt)) me.prompts.set(prompt, { x: p.x, z: p.z, yaw: p.yaw, at: +me.play.toFixed(1), n: 0 });
    const c = cell();
    if (c >= 0 && !sectors.isYard(c)) {
      me.stats.mazeS += 0.5;
      me.stats.mazeCells.add(c);
      first('maze');
      if (me.trailBack.at(-1) !== c) { const j = me.trailBack.lastIndexOf(c); if (j >= 0) me.trailBack.length = j; me.trailBack.push(c); }
      const landmark = G.world.landmarks.find((l) => {
        if (l.cell === c) return true;
        const at = grid.cellCenter(l.cell);
        return hypot(at.x - p.x, at.z - p.z) < 14 && G.ui.walls && sight.segmentClear(G.ui.walls, p.x, p.z, at.x, at.z);
      });
      if (landmark && !me.stats.landmarks.has(landmark.name + landmark.zone)) { me.stats.landmarks.add(landmark.name + landmark.zone); me.newLandmark = landmark.name; first('landmark'); }
    } else if (c >= 0) me.trailBack.length = 0;
    const husk = huskInSight();
    if (husk) { if (!me.huskInSight) me.stats.husksSeen++; first('husk'); }
    me.huskInSight = !!husk;
    readLedger();
  };
  /**
   * How long the game's clock has stood still while the player was free to move: a stopped game, if it goes on. The game
   * holds its clock itself at the first moment of day 1, until the player does something, and in a night the story holds.
   */
  const watchClock = (tp) => {
    const s = me.still, k = `${tp.day}|${tp.phase}|${tp.t}`, G = game();
    s.start ??= k;
    if (k !== s.key) { s.key = k; s.seconds = 0; return; }
    if (k === s.start || G.ui.clockHeld || G.run.gatesHeld || covered()) return;
    s.seconds += 0.5;
    if (s.seconds > s.longest) { s.longest = s.seconds; s.at = text($('.hud-day-text')); }
  };
  /** The dev's own log of the test: every task done or missed, every talk, every catch. */
  const readLedger = () => {
    const dev = game().betaLog?.dev;
    if (!dev) return;
    if (me.dev !== dev) { me.dev = dev; me.seenKeys = new Set(); me.seenLog = me.play > 5 ? dev.log.length : 0; }
    for (let i = Math.max(0, me.seenLog - 1); i < dev.log.length; i++) {
      const e = dev.log[i], k = `${e.p}|${e.day}|${e.kind}|${e.subject ?? ''}|${e.place ?? ''}|${e.tp}`;
      if (me.seenKeys.has(k)) continue;
      me.seenKeys.add(k);
      if (e.kind === 'said') continue;
      me.ledger.push({ at: +me.play.toFixed(0), day: e.day, k: e.kind, s: e.subject, pl: e.place, n: e.n });
      if (e.kind === 'todo') first('todo:' + e.subject);
      if (e.kind === 'caught') { me.stats.caught++; first('caught'); }
      if (e.kind === 'talk') { me.stats.talks++; first('talk'); me.met.add(e.subject); if (me.met.size >= 9) first('met9'); }
    }
    me.seenLog = dev.log.length;
  };

  // ---- eyes
  const LOOKS = {
    cage: 'a round deck with a chained-shut lift shaft in the middle of the camp', chartHouse: 'a wooden house with maps on it',
    pen: 'an animal pen', bellTower: 'a tall bell tower', field: 'a crop field', campfire: 'a campfire with benches',
    shelter: 'your open-fronted room (where you woke up)', hut: 'a small wooden hut', cookhouse: 'a long cookhouse with a serving table',
    healer: 'a clinic house', workshop: 'a workshop with an old truck', board: 'a big notice board with papers', woodpile: 'a woodpile', herbBed: 'a herb garden',
  };
  const GATES = { N: [0, -68], E: [68, 0], S: [0, 68], W: [-68, 0] };
  const distance = (x, z) => hypot(x - game().player.x, z - game().player.z);
  /** A person's name is known only after a first talk. */
  const nameOf = (id) => { const d = cast.npcDef(id); return me.met.has(id) ? d.name : `a stranger (${/Female/.test(d.body) ? 'woman' : 'man'})`; };
  const card = () => {
    const e = $('.hud-objective');
    if (!e || e.hidden || !shown(e)) return null;
    const parts = '.hud-objective-label,.hud-objective-text,.hud-guide-step-text,.hud-guide-how,.hud-guide-where,.hud-field-tip,.hud-field-lead,.hud-field-mystery';
    return [...e.querySelectorAll(parts)].filter((x) => !x.hidden && x.textContent.trim() && shown(x)).map(text);
  };
  const talkShown = (root) => {
    const box = $('.dialogue-lines', root), frame = box.getBoundingClientRect();
    return {
      name: text($('.dialogue-name', root)), job: text($('.dialogue-job', root)),
      // `part` is how much of the line fits in the box without scrolling, 0 to 1.
      lines: [...box.querySelectorAll('.dialogue-line')].map((e) => { const r = e.getBoundingClientRect(); return { text: e.textContent, part: Math.max(0, Math.min(1, (Math.min(r.bottom, frame.bottom) - r.top) / Math.max(1, r.height))) }; }),
      replies: [...root.querySelectorAll('.dialogue-reply')].map((b) => text($('.dialogue-reply-text', b) ?? b)),
    };
  };
  const peopleInView = () => {
    const out = [];
    for (const p of game().peopleSystem.poses) {
      if (!p.onStage) continue;
      const d = distance(p.x, p.z);
      if (d < 38 && walkGraph.segmentClear(game().player.x, game().player.z, p.x, p.z, 0.05)) out.push({ id: p.id, name: nameOf(p.id), met: me.met.has(p.id), d: Math.round(d) });
    }
    return out.sort((a, b) => a.d - b.d).slice(0, 4);
  };
  const placesInView = () => {
    const out = [], looks = new Set();
    for (const b of layout.BASE_PROPS) { const d = distance(b.x, b.z); if (d > 4 && d < 60) out.push({ id: b.id, look: LOOKS[b.kind] ?? b.kind, d: Math.round(d), v: me.visited[b.id] ?? 0 }); }
    return out.sort((a, b) => a.v * 40 + a.d - (b.v * 40 + b.d)).filter((x) => !looks.has(x.look) && looks.add(x.look)).slice(0, 5);
  };

  me.look = () => {
    listen();
    const G = game(), out = { play: +me.play.toFixed(1), errors: clock.errorCount, heard: me.heard.splice(0) };
    for (const [ch, l] of live) if (l.told !== l.text) { out.heard.push({ ch, text: l.text, at: +l.from.toFixed(1), secs: +(me.play - l.from).toFixed(1), still: true }); l.told = l.text; }
    const o = overlay();
    out.over = o?.kind ?? null;
    out.reason = o?.reason;
    if (!G) return out;
    const tp = G.clock.timePoint(), p = G.player;
    Object.assign(out, { day: tp.day, phase: tp.phase, clock: text($('.hud-day-text')), count: text($('.hud-countdown')), pos: [+p.x.toFixed(1), +p.z.toFixed(1)] });
    if (o?.root) {
      if (o.kind === 'talk') out.talk = talkShown(o.root);
      else { out.panel = text(o.root).slice(0, 2600); out.btn = buttons(o.root).map(text).slice(0, 26); }
      return out;
    }
    if (o) return out;
    out.card = card() ?? undefined;
    out.pages = text($('.hud-pages'));
    out.prompt = promptText();
    const items = $('.hud-items');
    if (items && !items.hidden) out.items = text(items);
    out.trail = !!(G.ui.path && G.ui.path.length > 1);
    out.target = G.ui.guide?.target ? { label: G.ui.guide.target.label } : null;
    out.night = tp.phase === 'night';
    const room = layout.footprint(layout.SHELTER), inRoom = room.minX <= p.x && p.x <= room.maxX && room.minZ <= p.z && p.z <= room.maxZ;
    out.where = underground() ? 'below' : !inCamp() ? 'maze' : inRoom ? 'room' : 'camp';
    out.people = [];
    out.places = [];
    if (out.where === 'camp' || out.where === 'room') {
      out.people = peopleInView();
      out.places = placesInView();
      out.gates = Object.entries(GATES).map(([dir, [x, z]]) => ({ dir, d: Math.round(distance(x, z)), v: me.visited['gate' + dir] ?? 0 })).sort((a, b) => a.d - b.d);
    }
    if (out.where === 'maze') {
      out.exits = G.ui.walls ? grid.DIRS.filter((d) => grid.canPass(G.ui.walls, cell(), d)) : [];
      out.landmark = me.newLandmark;
      me.newLandmark = null;
    }
    const husk = huskInSight();
    if (husk) out.husk = { d: Math.round(husk.d), mode: husk.mode };
    out.roomD = Math.round(distance(layout.SHELTER.x, layout.SHELTER.z));
    out.prompts = [...me.prompts].filter(([k, v]) => k !== out.prompt && distance(v.x, v.z) < 60 && v.n < 2 && !/^E Talk/.test(k)).slice(-4).map(([k, v]) => ({ k, d: Math.round(distance(v.x, v.z)) }));
    return out;
  };

  // ---- walking
  const turnTo = (yaw) => { const d = wrap(yaw - game().player.yaw); mouse(Math.max(-220, Math.min(220, (d / 0.0022) * 0.75))); return Math.abs(d); };
  const yawTo = (x, z) => Math.atan2(x - game().player.x, -(z - game().player.z));
  const pathTo = (to) => guide.guidePath(pos(), to, game().ui.walls) ?? [pos(), to];
  const face = async (x, z) => { for (let i = 0; i < 25; i++) { if (turnTo(yawTo(x, z)) < 0.05) break; await step(1); if (covered()) break; } };
  const walk = async (path, { sprint = false, stop = 0.6, max = 60, until = null } = {}) => {
    let i = path.length > 1 ? 1 : 0, checked = 0, jams = 0, last = pos();
    for (let t = 0; i < path.length && t < max;) {
      if (covered()) { dropAll(); return 'interrupted'; }
      if (until?.()) { dropAll(); return 'event'; }
      const p = game().player, to = path[i];
      if (hypot(to.x - p.x, to.z - p.z) < (i === path.length - 1 ? stop : 0.7)) { i++; continue; }
      if (turnTo(yawTo(to.x, to.z)) < 0.9) hold('KeyW'); else drop('KeyW');
      if (sprint && p.stamina > 0.12) hold('ShiftLeft'); else drop('ShiftLeft');
      await step(1);
      t += 0.1;
      if (++checked < 12) continue;
      checked = 0;
      if (game() && hypot(p.x - last.x, p.z - last.z) < 0.35) { // against something: a step to the side
        jams++;
        me.stats.stuck++;
        drop('KeyW');
        hold(jams % 2 ? 'KeyA' : 'KeyD');
        await step(6);
        drop('KeyA');
        drop('KeyD');
        if (jams > 5) { dropAll(); return 'stuck'; }
      }
      last = pos();
    }
    dropAll();
    return i >= path.length ? 'there' : 'time';
  };
  const lookRound = async () => {
    if (covered() || (game().ui.use && promptText() !== null)) return;
    const from = game().player.yaw;
    for (let k = 1; k <= 8; k++) {
      for (let i = 0; i < 6 && turnTo(from + (k * Math.PI) / 4) >= 0.1; i++) await step(1);
      await step(1);
      if (covered() || game().ui.use) return;
    }
  };
  const BACK = { N: 'S', S: 'N', E: 'W', W: 'E' };
  const ways = () => grid.DIRS.filter((d) => grid.canPass(game().ui.walls, cell(), d));
  const used = (prompt) => { me.usedPrompts[prompt] = (me.usedPrompts[prompt] ?? 0) + 1; };

  // ---- the things a player can do; each returns how it went
  const DO = {
    async reply(i) { await tap('Digit' + (+i + 1)); },
    async leave() { await tap('Escape'); },
    async btn(i, _opt, o) { return o?.root ? click(o.root, +i) : 'gone'; },
    async close(_arg, _opt, o) {
      if (!o) return 'gone';
      const button = (re) => buttons(o.root).findIndex((b) => re.test(text(b)));
      let res = 'ok';
      if (o.kind === 'journal') { await tap('Tab'); if (overlay()?.kind === 'journal') { $('.journal-close')?.click(); await step(2); } }
      else if (o.kind === 'box') { await tap('Escape'); if (overlay()?.kind === 'box') { const i = button(/away|close|cancel|back/i); if (i >= 0) await click(o.root, i); } }
      else if (o.kind === 'menu') res = await click(o.root, Math.max(0, button(/resume|continue|back to|play|ok|close/i)));
      else { await tap('KeyE'); if (overlay()?.kind === o.kind) await tap('Escape'); }
      await relock();
      return res;
    },
    async trail(_arg, opt) { // follow the yellow footprints
      const G = game();
      for (let t = 0, jams = 0; t < (opt.max ?? 40) && !covered(); t += 3) {
        const path = G.ui.path;
        if (!path || path.length < 2) return 'trail gone';
        const label = G.ui.guide?.target?.label, end = path.at(-1);
        if (distance(end.x, end.z) < 1.3) { await face(end.x, end.z); return 'arrived'; }
        const r = await walk(path.map((a) => ({ x: a.x, z: a.z })), { sprint: opt.sprint, stop: 1.0, max: 3, until: () => !!huskInSight() || (G.ui.use?.kind === 'talk' && distance(end.x, end.z) < 2.2) });
        if (r === 'event') return huskInSight() ? 'husk' : 'arrived';
        if (r === 'stuck' && ++jams > 1) return 'stuck';
        if (r === 'interrupted') return r;
        if (G.ui.guide?.target?.label !== label) return 'target changed';
      }
    },
    async use() { // the key the prompt shows
      const prompt = text($('.prompt')), known = me.prompts.get(prompt);
      used(prompt);
      if (known) known.n++;
      await tap('KeyE', /Hold/.test(prompt) ? 45 : 1);
      await step(4);
      await clock.macro();
    },
    async person(id, opt) { // walk up to somebody, who may be walking too, and talk
      const G = game(), find = () => G.peopleSystem.poses.find((x) => x.id === id);
      let res = 'ok';
      for (let i = 0; i < 14; i++) {
        const p = find();
        if (!p?.onStage) { res = 'lost them'; break; }
        const d = distance(p.x, p.z);
        if (d < 1.5) break;
        const r = await walk(pathTo({ x: p.x, z: p.z }), { stop: 1.3, max: 2.5, sprint: d > 12 && opt.sprint });
        if (r === 'interrupted') { res = r; break; }
      }
      const p = find();
      if (!p || covered()) return res;
      await face(p.x, p.z);
      await step(1);
      const prompt = promptText();
      if (G.ui.use?.kind !== 'talk' || prompt === null) return res;
      keepTrack();
      used(prompt);
      await step(4);
      await tap('KeyE');
      await step(4);
      return 'talked';
    },
    async place(id, opt) { // stand in front of something in the camp
      const b = layout.BASE_PROPS.find((x) => x.id === id), f = layout.footprint(b), gap = 1.0, p = game().player;
      me.visited[id] = (me.visited[id] ?? 0) + 1;
      const a = Math.atan2(p.x - b.x, p.z - b.z);
      const spot = {
        S: { x: b.x, z: f.maxZ + gap }, N: { x: b.x, z: f.minZ - gap }, E: { x: f.maxX + gap, z: b.z }, W: { x: f.minX - gap, z: b.z },
      }[layout.hasFront(b.kind) ? layout.frontOf?.(b) : ''] ?? { x: b.x + Math.sin(a) * ((f.maxX - f.minX) / 2 + gap), z: b.z + Math.cos(a) * ((f.maxZ - f.minZ) / 2 + gap) };
      const res = await walk(pathTo(spot), { stop: 0.8, max: 40, sprint: opt.sprint });
      if (!covered()) await face(b.x, b.z);
      return res;
    },
    async home(_arg, opt) { const s = layout.BEDROLL_ANCHOR; return walk(pathTo({ x: s.x, z: s.z }), { stop: 0.6, max: 60, sprint: opt.sprint }); },
    async spot(prompt) { // back to where a prompt was seen
      const e = me.prompts.get(prompt);
      if (!e) return;
      e.n++;
      await walk(pathTo(e), { stop: 0.5, max: 40 });
      await face(e.x + Math.sin(e.yaw), e.z - Math.cos(e.yaw));
      await step(2);
    },
    async gate(dir, opt) {
      me.visited['gate' + dir] = (me.visited['gate' + dir] ?? 0) + 1;
      const [x, z] = { N: [0, -73], E: [73, 0], S: [0, 73], W: [-73, 0] }[dir];
      const r = await walk(pathTo({ x, z }), { stop: 1, max: 45, sprint: opt.sprint, until: () => !!huskInSight() });
      return !inCamp() ? 'in the maze' : r === 'there' ? 'ok' : 'did not get out: ' + r;
    },
    async explore(_arg, opt) { // on through the maze, new ways first, choosing at random
      for (let t = 0; t < (opt.secs ?? 25) && !covered() && !inCamp(); t++) {
        const c = cell(), open = ways(), on = open.filter((d) => !me.lastWay || d !== BACK[me.lastWay]);
        let way;
        if (!on.length) { way = open[0]; me.stats.dead++; first('deadend'); }
        else {
          const fresh = on.filter((d) => { const to = grid.neighbor(c, d); return !me.stats.mazeCells.has(to) && !sectors.isYard(to); }), from = fresh.length ? fresh : on;
          way = from.includes(me.lastWay) && random() < 0.55 ? me.lastWay : pick(from);
        }
        if (!way) break;
        me.lastWay = way;
        const next = grid.cellCenter(grid.neighbor(c, way));
        const r = await walk([pos(), next], { stop: 0.6, max: 4, sprint: opt.sprint, until: () => !!huskInSight() || !!me.newLandmark });
        if (r === 'event') { if (huskInSight()) return 'husk'; await walk([pos(), next], { stop: 0.6, max: 3 }); return 'landmark'; }
        if (game().ui.use && !me.usedPrompts[text($('.prompt'))]) return 'prompt';
        if (r === 'stuck') me.lastWay = BACK[way];
      }
    },
    async back(_arg, opt, _o, running = false) { // home through the maze; now and then a wrong turn, by how well they find their way
      for (let t = 0; t < (opt.secs ?? 40) && !covered() && !inCamp(); t++) {
        const path = guide.guidePath(pos(), { x: 0, z: 6 }, game().ui.walls), open = ways().map((d) => grid.cellCenter(grid.neighbor(cell(), d)));
        if (!open.length) break;
        let to = path?.[1] ?? open[0];
        if (open.length > 2 && random() > (opt.skill ?? 0.8)) to = pick(open);
        if (await walk([pos(), { x: to.x, z: to.z }], { stop: 0.6, max: 4, sprint: running || opt.sprint }) === 'stuck') break;
      }
      me.lastWay = null;
      return inCamp() ? 'back in the camp' : 'still in the maze';
    },
    flee: (arg, opt, o) => DO.back(arg, opt, o, true),
    async code(word) { for (const c of word) await tap('Key' + c); await tap('Enter'); },
    async hints() { await tap('KeyH'); },
    async journal() { await tap('Tab'); },
    async lantern() { await tap('KeyF'); },
    async goof() {
      for (let i = 0; i < 6 && !covered(); i++) {
        const c = pick(['Space', 'KeyW', 'KeyA', 'KeyD', 'Space', 'KeyC']);
        mouse(random() * 300 - 150);
        hold(c);
        await step(4 + Math.floor(random() * 8));
        drop(c);
        await step(2);
      }
    },
    async arrows() { hold('ArrowUp'); await step(20); drop('ArrowUp'); },
    async wasd() { hold('KeyW'); await step(12); drop('KeyW'); },
    async wander() {
      const p = game().player, a = random() * 2 * Math.PI, far = 10 + random() * 18, inside = (v) => Math.max(-60, Math.min(60, v));
      return walk(pathTo({ x: inside(p.x + Math.sin(a) * far), z: inside(p.z + Math.cos(a) * far) }), { stop: 1.5, max: 15 });
    },
    async wait(_arg, opt) { await step(Math.round((opt.secs ?? 10) * 10)); },
  };

  me.think = async (seconds) => { await step(Math.round(seconds * 10)); };
  me.act = async (id, opt = {}) => {
    const [, kind, arg] = /^([^:]+):?(.*)$/s.exec(id), from = me.play;
    let res;
    try { res = (await DO[kind](arg, opt, overlay())) ?? 'ok'; } finally { dropAll(); }
    if (['trail', 'place', 'home', 'spot'].includes(kind) && ['arrived', 'there', 'ok'].includes(res)) { await step(1); keepTrack(); await lookRound(); }
    await settle();
    await step(1);
    if (game()) keepTrack();
    return { res, secs: +(me.play - from).toFixed(1) };
  };
  me.report = () => ({
    play: +me.play.toFixed(1), day: game()?.clock?.timePoint()?.day, seed: game()?.seed, runs: clock.runs, input: me.input,
    firsts: me.firsts, ledger: me.ledger, met: [...me.met], said: me.said,
    stats: { ...me.stats, mazeCells: me.stats.mazeCells.size, landmarks: [...me.stats.landmarks], dist: Math.round(me.stats.dist) },
    prompts: [...me.prompts].map(([k, v]) => [k, v.at, v.n]), used: me.usedPrompts,
    humanity: game()?.betaLog ? humanity.humanityOf(game().betaLog.dev).n : null,
    still: { longest: me.still.longest, at: me.still.at }, errCount: clock.errorCount, gameErrs: clock.errors,
    slots: Object.keys(localStorage).filter((k) => /slot\d/.test(k)),
  });
  window.__player = me;
};

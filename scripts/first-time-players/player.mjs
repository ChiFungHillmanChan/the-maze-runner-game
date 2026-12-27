// One player's whole game: look, let time pass while they read and think, choose, act, remember. What they choose, and
// how they feel, comes from `mind` (jev.mjs, or rules.mjs in the free smoke); what they can see and do from the page.
import { rng } from './persona.mjs';
import { quiz } from './quiz.mjs';

const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const clip = (text, words) => { const w = text.split(' '); return w.length <= words ? text : w.slice(0, words).join(' ') + ' … (did not read on)'; };
const DIR = { N: 'north', E: 'east', S: 'south', W: 'west' };

const SCREENS_BEFORE_PLAYING = [
  'A warning: this game has violence and suicide. Button: Continue.',
  'Title screen: UNSUPERVISED, TEST #001, over a wide view of a huge maze. Buttons: New Game, Continue, Endings, Settings. Small text at the bottom lists the keys: WASD move, mouse look, E use, Shift sprint, Tab journal.',
  'Choose one of three save slots. A box called Seed.', 'Graphics: Low, Medium, High. Button: Play.',
  'Who are you? Man or Woman. Third person or first person. The Start button is grey until one is picked.', 'Black screen: "Test #001 started."',
];
const ACT = 'This is a first-time player of an unknown game who knows only what is in `remembers` and `screen_now`. Which of these does this particular `player` do next? Pick what this kind of person would really do, not what would be the best play.';
/** How the player feels, asked every 40 seconds of play. */
const FEELINGS = {
  quit: { type: 'noul', instructions: 'Is this player so confused, bored or annoyed by now that they close the game within the next minute and do not come back? Judge from `player`, `minutes_played`, `remembers` and `screen_now`.' },
  knows: { type: 'noul', instructions: 'From `remembers` and `screen_now`, does this player understand what they are supposed to do right now?' },
  why: { type: 'noul', instructions: 'From `remembers` and `screen_now`, does this player understand why they are doing it, that is, what the point of it is in the story?' },
  fun: { type: 'score', instructions: 'How is this player feeling about the game at this moment?', criteria: ['Annoyed or lost, wants to stop', 'Bored, going through the motions', 'Neutral, still willing to see more', 'Interested, wants to know what comes next', 'Delighted, having a great time'] },
};
const QUIZ_AT = [300, 900, 1800, 3600, 5300]; // seconds of play

const HEARD_AS = { dev: 'Voice/caption "dev ▸"', black: 'White words on black', note: 'Small message', slip: 'A slip of paper on screen', scene: 'Someone says' };
const WINDOWS = {
  board: 'The notice board, open', chart: 'A board with a chart, open', journal: 'Your journal, open', page: 'A page, open', panel: 'A keypad panel',
  box: 'A locked box with a letter pad', ending: 'An ending card', credits: 'Credits roll over a black screen', menu: 'A menu',
};
const WINDOWS_SHORT = { board: 'Notice board', chart: 'Chart board', journal: 'Journal', page: 'Page', ending: 'Ending card', credits: 'Credits' };
/** How many clicks each type spends in one window before they only close it. */
const PATIENCE_WITH_WINDOWS = { analyser: 12, follower: 4, messer: 4, lost: 4 };
const OUTCOME = {
  arrived: ' (got there)', 'trail gone': ' (the footprints vanished)', 'target changed': ' (then the box changed)', husk: ' (a pale faceless creature appeared)',
  stuck: ' (got stuck on something)', 'still in the maze': ' (still lost in the maze)', 'back in the camp': ' (made it back)', 'lost them': ' (they had gone)', landmark: '',
};

/** Plays until `cap` seconds of game time. `log` gets one record per decision. Returns null if `stop()` says so. */
export async function play(page, P, { cap, mind, log, stop }) {
  const look = () => page.ev('__player.look()'), think = (s) => page.ev(`__player.think(${s})`);
  const act = (id, options = {}) => page.ev(`__player.act(${JSON.stringify(id)}, ${JSON.stringify(options)})`);
  const r = rng(104729 * (P.i + 3) + 11), leavesAt = r(); // leavesAt: how much doubt it takes for this player to leave
  const memory = [], story = [], track = [], marks = {}, chosen = {};
  let staying = 1, quitAt = null, lastAsked = 0, decisions = 0, idle = 0;
  let pressed = {}, sillies = 0, journals = 0, hints = 0, clicksHere = 0, day, lastBox, moved = false;
  const opened = {}, read = new Set();
  const problems = [];

  const remember = (t, line) => { memory.push(`${mmss(t)} ${line}`); if (memory.length > 60) memory.shift(); };
  /** A caption that passed: seen or missed, read to its end or not. */
  const hear = (h) => {
    if (h.ch === 'dev' && h.still && h.text.length <= 14) return; // still being typed
    if (r() > (h.ch === 'black' ? 1 : P.notice)) return;
    const words = h.text.split(' '), can = Math.floor((h.secs + 0.8) * P.wpm / 60);
    const got = can >= words.length ? h.text : words.slice(0, Math.max(2, can)).join(' ') + ' … (gone before they finished reading)';
    if (memory.slice(-12).some((m) => m.includes(got.slice(0, 40)))) return;
    const line = `${HEARD_AS[h.ch]}: "${clip(got, 60)}"`;
    remember(h.at, line);
    story.push(line);
  };

  // Each part below says what the player perceives (`now`), what they could do (`add`) and how many words they read.
  const atTalk = (o, t, now, add) => {
    const T = o.talk, who = `${T.name}${T.job ? ', ' + T.job : ''}`;
    const said = (P.scroll ? T.lines : T.lines.filter((l) => l.part > 0.8)).map((l) => l.text).join(' ');
    now.talking_with = who;
    now.they_say = clip(said, P.words) || '(the line is cut off, only the tops of letters show)';
    if (!P.scroll && T.lines.some((l) => l.part <= 0.8)) now.note = 'The text box is cut off at the bottom; the player did not notice it can scroll.';
    T.replies.forEach((x, i) => add('reply:' + i, `Answer: "${x}"`));
    add('leave', 'Walk away from the talk (Esc)');
    if (said && !story.some((s) => s.includes(said.slice(0, 50)))) story.push(`${T.name} (${T.job}) says: "${clip(said, P.words)}"`);
    remember(t, `${T.name}${T.job ? ' (' + T.job + ')' : ''} said: "${clip(said, 40)}"`);
    return Math.min(P.words, said.split(' ').length);
  };
  const atWindow = (o, now, add) => {
    const seen = o.over + '|' + o.panel.replace(/\d+:\d\d/g, ''), known = read.has(seen), last = ['ending', 'credits'].includes(o.over);
    now.on_screen = `${WINDOWS[o.over] ?? 'A window'}: ${clip(o.panel, P.words)}`;
    if (known) now.note = 'You have already read this page.';
    read.add(seen);
    clicksHere++;
    if (!story.some((s) => s.includes(o.panel.slice(0, 60)))) story.push(`${WINDOWS_SHORT[o.over] ?? 'Window'}: "${clip(o.panel, P.words)}"`);
    if (o.over === 'box') { const code = /Box code: ([A-Z]{4})/.exec(story.join(' '))?.[1]; if (code) add('code:' + code, `Type ${code}, the code you saw on the board`); }
    else if (clicksHere <= PATIENCE_WITH_WINDOWS[P.type] || last) {
      (o.btn ?? []).slice(0, 16).forEach((x, i) => {
        const times = opened[tab(o, x)] ?? 0;
        if (!/^(close|✕|×|[+−-])$/i.test(x) && times < 2) add('btn:' + i, `Click "${x.slice(0, 60)}"${times ? ' (already opened it before)' : ''}`);
      });
    }
    if (!last) add('close', clicksHere > 3 ? 'Close this and go back to playing (you have been in here a while)' : 'Close this and go back to playing');
    return known ? 6 : Math.min(P.words, o.panel.split(' ').length);
  };
  const tab = (o, button) => o.over + '>' + button.replace(/[\d/: ]+$/, '');
  const atPlay = (o, t, now, add) => {
    clicksHere = 0;
    const camp = o.where === 'camp' || o.where === 'room';
    now.top_left_corner = [o.clock, o.count].filter(Boolean).join(', ');
    if (o.card) now.task_box = clip(o.card.join(' | '), Math.max(18, Math.min(60, P.words)));
    if (o.pages) now.also = o.pages;
    if (o.items) now.carrying = o.items;
    if (o.prompt) now.big_prompt = o.prompt.replace(' / ', ': ');
    if (o.husk) now.danger = `A pale, faceless person-like creature is ${o.husk.d} m away and ${['chase', 'hunt'].includes(o.husk.mode) ? 'running at you' : 'standing or walking about'}`;
    now.place = {
      room: 'In a small open-fronted wooden room with a bed', camp: 'Outdoors in a big grassy camp, very high grey walls far off on all sides',
      maze: `In a narrow corridor between very high plain walls${o.landmark ? `, and you come upon a ${o.landmark}` : ''}. Ways on: ${(o.exits ?? []).map((d) => DIR[d]).join(', ')}. The corridors look alike.`,
      below: 'Underground, below the lift',
    }[o.where];
    if (o.night) now.light = 'It is night and dark';
    if (o.trail) now.ground = 'Yellow footprints on the ground lead somewhere';
    if (camp && o.people.length) now.people = o.people.map((x) => `${x.name}, ${x.d} m`).join('; ');
    if (camp) now.things = o.places.map((x) => `${x.look}, ${x.d} m`).join('; ');
    if (o.landmark) story.push(`Found a ${o.landmark} in the maze.`);
    const words = (now.task_box ?? '').split(' ').length * (now.task_box === lastBox ? 0.1 : 0.7);
    lastBox = now.task_box;

    if (t < 25 && !moved) {
      add('wasd', 'Press W, A, S, D to move');
      add('arrows', 'Press the arrow keys');
      add('wait', 'Wait to see what happens');
      add('goof', 'Press random keys and move the mouse');
      return words;
    }
    if (o.husk) add('flee', 'Run back toward the camp');
    if (o.prompt && !/Dark|dark \(/.test(o.prompt)) { const n = pressed[o.prompt] ?? 0; if (n < 12) add('use', `Press the key shown: ${o.prompt.replace(' / ', ': ')}${n ? ` (already pressed ${n} times here)` : ''}`); }
    if (o.trail) add('trail', `Follow the yellow footprints${o.target ? ` toward "${o.target.label}"` : ''}`);
    if (camp) {
      o.people.slice(0, 3).forEach((x) => { if (x.d > 2) add('person:' + x.id, `Walk up to ${x.name} and talk to them, ${x.d} m away${x.met ? ' (already talked to)' : ''}`); });
      o.places.slice(0, 4).forEach((x) => add('place:' + x.id, `Go and look at ${x.look}, ${x.d} m away${x.v ? ' (seen before)' : ''}`));
      const gate = o.gates[0];
      add('gate:' + gate.dir, o.night ? 'Go to the big wall gate and try to get out into the maze' : `Walk out of the camp through the ${DIR[gate.dir]} gate into the maze, ${gate.d} m away${gate.v ? ' (been out there before)' : ''}`);
      if (o.where === 'camp' && o.roomD > 8) add('home', 'Go back to the room where you woke up');
      add('wander', 'Wander around the camp with no aim');
    }
    if (o.where === 'maze') {
      add('explore', o.night ? 'Go on through the dark maze, choosing ways at random' : 'Go on through the maze, choosing ways at random');
      add('back', 'Turn round and try to find the way back to the camp');
    }
    if (o.where === 'below') add('wander', 'Look around down here');
    o.prompts.slice(-3).forEach((x) => add('spot:' + x.k, `Go back to where the screen offered "${x.k.replace(' / ', ': ')}", ${x.d} m away`));
    if (sillies < 3) add('goof', `Jump around and act silly${sillies ? ' (just did that)' : ''}`);
    add('wait', 'Stand still and do nothing for a bit');
    if (/journal/i.test((o.card ?? []).join(' ')) || r() < 0.4 / (1 + journals)) add('journal', `Press Tab or J to open the journal${journals ? ' (opened ' + journals + ' times already)' : ''}`);
    if (r() < 0.5 / (1 + hints)) add('hints', `Press H, as the corner says "H Hints"${hints ? ' (opened before)' : ''}`);
    if (o.night && o.where !== 'below' && r() < 0.6) add('lantern', 'Press F for the lantern');
    return words;
  };

  if (mind.judges) {
    const a = await mind.ask({ player: P.text, screens_before_playing: SCREENS_BEFORE_PLAYING }, { quit: { type: 'noul', instructions: 'Would this player give up and close the game before getting through these screens?' } });
    marks.menuQuit = +a.quit.noul.toFixed(3);
    if (r() < a.quit.noul) marks.leftInMenu = true;
  }

  let o = await look();
  while (true) {
    if (stop()) return null;
    o.heard.forEach(hear);
    const t = o.play;
    if (t >= cap) break;
    if (!mind.judges && o.errors > 200) break; // the smoke has seen enough: a game that throws every frame is slow to play on in
    if (o.over === 'ending') {
      const title = o.panel.slice(0, 160);
      log({ t, ending: title });
      remember(t, `An ending card came up: "${clip(o.panel, 40)}"`);
      story.push(`Ending card: "${clip(o.panel, 60)}"`);
      (marks.endings ??= []).push({ t, title });
    }

    const now = {}, options = [], add = (id, words) => options.push([id, words]);
    let words;
    if (o.over === 'talk') words = atTalk(o, t, now, add);
    else if (o.over === 'menu') { // a pause menu: anybody presses Resume
      await think(1.5);
      await act('close');
      remember(t, 'A pause menu popped up; you pressed Resume.');
      o = await look();
      if (++idle > 40) { problems.push(`a menu would not close at ${mmss(t)}`); break; }
      continue;
    } else if (o.panel !== undefined) {
      words = atWindow(o, now, add);
      if (!options.length) add('close', 'Continue');
    } else if (o.over === 'loading' || (!o.card && !o.where)) { // between two scenes: nothing to do yet
      await think(1);
      await new Promise((ok) => setTimeout(ok, 250));
      o = await look();
      if (++idle > 160) { problems.push(`nothing to do for a long time at ${mmss(t)} (${o.over ?? 'no window'})`); break; }
      continue;
    } else words = atPlay(o, t, now, add);

    // Time passes in the game while they read and decide.
    const thinking = Math.min(18, P.base * (0.6 + 0.8 * r()) + (words / P.wpm) * 60);
    for (let i = options.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [options[i], options[j]] = [options[j], options[i]]; }

    const feelings = mind.judges && (t - lastAsked >= 40 || !decisions);
    const questions = feelings ? { ...FEELINGS } : {};
    if (options.length > 1) questions.act = { type: 'choice', instructions: ACT, criteria: Object.fromEntries(options.map(([, what], i) => ['o' + i, what])) };
    const state = { player: P.text, minutes_played: +(t / 60).toFixed(1), remembers: memory.slice(-16), screen_now: now };
    const a = Object.keys(questions).length ? await mind.ask(state, questions, options, P) : {};
    decisions++;
    if (feelings) {
      const since = decisions === 1 ? 20 : Math.min(120, t - lastAsked), p = a.quit.noul;
      lastAsked = t;
      staying *= (1 - Math.min(0.98, p)) ** (since / 60);
      track.push([Math.round(t), +p.toFixed(3), +a.knows.noul.toFixed(2), +a.why.noul.toFixed(2), +(a.fun.score ?? a.fun.value ?? 0).toFixed(2), o.day ?? 0, o.where ?? o.over ?? '']);
      // Nobody stops here: they play on to the cap, and analyse.mjs works out who would still be playing.
      if (quitAt === null && 1 - staying > leavesAt) { quitAt = t; marks.quit = { t, day: o.day, clock: o.clock, where: o.where ?? o.over, now, memory: memory.slice(-10) }; }
    }

    // Chosen by the chances, not always the likeliest, so that players differ.
    let id = options[0][0];
    if (a.act) {
      const chances = options.map((_, i) => a.act.probabilities['o' + i] ?? 0);
      let left = r() * (chances.reduce((x, y) => x + y, 0) || 1);
      for (let i = 0; i < options.length; i++) { left -= chances[i]; if (left <= 0) { id = options[i][0]; break; } }
    }
    const what = options.find((x) => x[0] === id)[1], kind = id.split(':')[0];
    chosen[kind] = (chosen[kind] ?? 0) + 1;
    sillies = kind === 'goof' ? sillies + 1 : Math.max(0, sillies - 0.34);
    if (kind === 'hints') hints++;
    if (kind === 'journal') journals++;
    if (kind === 'btn') { const k = tab(o, o.btn[+id.slice(4)]); opened[k] = (opened[k] ?? 0) + 1; }
    if (kind === 'use') pressed[o.prompt] = (pressed[o.prompt] ?? 0) + 1;
    if (kind === 'wasd') moved = true;
    if (o.day !== day) { day = o.day; pressed = {}; sillies = 0; }

    await think((kind === 'use' && /Talk/.test(o.prompt ?? '') ? 0.6 + r() : thinking).toFixed(1));
    const sprint = r() < (P.exp === 'pc' ? 0.6 : 0.25);
    const { res } = await act(id, { sprint, skill: P.nav, secs: kind === 'wait' ? 8 + Math.round(r() * 14) : kind === 'flee' ? 30 : 25, max: 40 });
    remember(t, `You: ${what}${OUTCOME[res] ?? (kind === 'arrows' ? ' (nothing happened)' : '')}`);
    log({ t: +t.toFixed(1), id, res, day: o.day, where: o.where ?? o.over });

    o = await look();
    if (o.play - t >= 0.05) idle = 0;
    else if (++idle > 30) { problems.push(`time stood still at ${mmss(t)} (${o.over ?? 'no window'}, ${o.reason ?? 'no reason'})`); break; }
    if (mind.judges) for (const s of QUIZ_AT) if (o.play >= s && !marks['q' + s]) marks['q' + s] = await quiz(mind.ask, P, story, memory, s / 60);
  }
  return { persona: P, mind: mind.name, cap, quitAt, decisions, track, marks, chosen, story: story.slice(0, 400), rep: await page.ev('__player.report()'), problems };
}

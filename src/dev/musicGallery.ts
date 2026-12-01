import '../ui/styles/tokens.css';
import '../ui/styles/fonts.css';
import { AudioEngine } from '../audio/audio';
import { MUSIC } from '../audio/musicCue';
import { ZONE_MUSIC, mazeTempo } from '../audio/zoneMusic';

// The music gallery (dev only, musicgallery.html): a page for listening, with no WebGL and no game. The owner hears the maze
// music by zone and urgency, and tries the base pieces (the game's own, and the shortlist of CC0 candidates under
// .superpowers/music-shortlist, which is gitignored: the list is empty where the folder isn't). It reads and writes no
// game storage; the shortlist's "Keep" ticks are the page's own (localStorage, optional).
//
// The first tap unlocks the sound (the engine builds its graph a task later). While the maze music is meant to play the page
// calls mazeMusic about every 80 ms: it is scheduled 0.2 s ahead, so it must keep being called. Starting a base piece stops
// the maze music, and the other way round, over MUSIC.crossfade, as in the game.

/** The zones' names, in sector order (zoneMusic.ts's comments). */
const ZONE_NAMES = ['Ashen Reach', 'Mossdeep', 'Sunscar', 'Chalkfield', 'Thornwall', 'Duskmere'];
const TICK_MS = 80;
const SWEEP_S = 30;
const TOUR_ZONE_S = 12;
const TOUR_URGENCY = 0.3;
const PIECE_FADE = MUSIC.crossfade;
const STOP_FADE = 1;
const DEFAULT_MASTER = 0.8;
const DEFAULT_MUSIC = 0.5;
const KEEP_KEY = 'musicgallery.keep';

const engine = new AudioEngine();

// ---- the pieces: the game's own, and the shortlist ----

const GAME_FILES = import.meta.glob('/src/audio/music/*.m4a', { query: '?url', import: 'default', eager: true }) as Record<string, string>;
const SHORT_FILES = import.meta.glob('/.superpowers/music-shortlist/**/*.{m4a,mp3,ogg,wav,flac}', { query: '?url', import: 'default', eager: true }) as Record<string, string>;

interface Piece {
  /** The file's address. */
  url: string;
  /** The top line (the folder number and the title where known), and the line under it. */
  name: string;
  by: string;
  /** The shortlist's folder number, if it is one of those (it can be ticked as one to keep). */
  folder: string | null;
  button: HTMLButtonElement;
  clock: HTMLElement;
  row: HTMLElement;
  /** Its length (s) once decoded. */
  duration: number;
}

const fileName = (path: string): string => decodeURIComponent(path.slice(path.lastIndexOf('/') + 1));
const clockText = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** The shortlist's titles and authors by folder number, out of shortlist.md's table (rows like `| 03 | **Balance** / Author / url | ...`). */
async function loadTitles(): Promise<Map<string, { title: string; author: string }>> {
  const titles = new Map<string, { title: string; author: string }>();
  try {
    const res = await fetch('/.superpowers/music-shortlist/shortlist.md');
    if (!res.ok) return titles;
    for (const line of (await res.text()).split('\n')) {
      const m = /^\|\s*(\d{2})\s*\|\s*([^|]+)\|/.exec(line);
      if (!m) continue;
      const parts = m[2].replace(/\*\*/g, '').split(' / ').map((x) => x.trim());
      if (parts.length >= 2) titles.set(m[1], { title: parts[0].replace(/\s*\(from .*\)$/, ''), author: parts[1] });
    }
  } catch {
    // no titles: the rows keep their file names
  }
  return titles;
}

// ---- what is playing ----

type Mode = 'idle' | 'maze' | 'resolving' | 'base';
let mode: Mode = 'idle';
let zone = 0;
let urgency = 0;
/** The speed-up (urgency 0 to 1 over SWEEP_S) or the tour of the six zones, started at `t0` (performance.now()). */
let auto: { kind: 'sweep' | 'tour'; t0: number } | null = null;
let resolveEnds = 0;
/** The base piece playing: when it started (audio clock) and how long it is. */
let playing: { piece: Piece; start: number } | null = null;
/** A new press of Play makes an earlier load that is still coming in stale. */
let loadToken = 0;
/** The piece being fetched and decoded. */
let loading: Piece | null = null;
const decoded = new Map<string, AudioBuffer>();
let ready = false;
let musicVolume = DEFAULT_MUSIC;

// ---- the page ----

const app = document.getElementById('app')!;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: { class?: string; text?: string } = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (props.class) e.className = props.class;
  if (props.text !== undefined) e.textContent = props.text;
  for (const k of kids) e.append(k);
  return e;
}

function button(text: string, onClick: () => void, cls = ''): HTMLButtonElement {
  const b = el('button', { class: cls, text });
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

/** A labelled slider whose number shows to its right. */
function slider(label: string, min: number, max: number, step: number, value: number, show: (v: number) => string, onInput: (v: number) => void) {
  const input = el('input');
  input.type = 'range';
  input.min = String(min);
  input.max = String(max);
  input.step = String(step);
  input.value = String(value);
  input.setAttribute('aria-label', label);
  const out = el('output', { text: show(value) });
  input.addEventListener('input', () => {
    const v = Number(input.value);
    out.textContent = show(v);
    onInput(v);
  });
  const wrap = el('label', { class: 'slider' }, el('span', { text: label }), input, out);
  return { wrap, input, out, set(v: number) { input.value = String(v); out.textContent = show(v); } };
}

const percent = (v: number): string => `${Math.round(v * 100)}%`;

// The first tap.
const startBtn = button('Tap to start sound', unlockSound, 'big go');
const startNote = el('p', { class: 'hint', text: 'Your browser keeps sound off until you tap. Tap once, then everything below works. Keep this tab in front while you listen.' });
const intro = el('section', {}, el('h1', { text: 'The Maze of Forgotten Names · music' }), el('p', { text: 'Listen to the maze music and the background pieces here.' }), el('div', { class: 'row' }, startBtn), startNote);

// Volumes (work before and after the first tap; the engine keeps them for its build).
const masterSlider = slider('Master volume', 0, 1, 0.01, DEFAULT_MASTER, percent, (v) => engine.setMaster(v));
const musicSlider = slider('Music volume', 0, 1, 0.01, DEFAULT_MUSIC, percent, (v) => {
  musicVolume = v;
  engine.setMusic(true, v);
});
const volumes = el('section', {}, el('h2', { text: 'Volume' }), masterSlider.wrap, musicSlider.wrap);

// Status.
const statusSound = el('div');
const statusMaze = el('div');
const statusPiece = el('div');
const status = el('div', { class: '' }, statusSound, statusMaze, statusPiece);
status.id = 'status';

// Maze music.
const zoneButtons = ZONE_MUSIC.map((_, i) => {
  const b = button(String.fromCharCode(65 + i), () => pickZone(i), 'zone');
  b.title = ZONE_NAMES[i] ?? '';
  return b;
});
const zoneName = el('span', { class: 'hint' });
const urgencySlider = slider('Urgency', 0, 1, 0.01, 0, (v) => `${v.toFixed(2)} · ${Math.round(mazeTempo(v))} bpm`, (v) => {
  auto = null;
  urgency = v;
  refreshButtons();
});
const presetButtons = [
  button('Day (urgency 0)', () => preset(0)),
  button('7:20 — runners back (0.05)', () => preset(0.05)),
  button('Gates closing (1.0)', () => preset(1)),
];
const sweepBtn = button('Play the speed-up (30 s)', () => {
  urgency = 0;
  auto = { kind: 'sweep', t0: performance.now() };
  startMaze();
});
const tourBtn = button('Tour of the six zones (72 s)', () => {
  zone = 0;
  urgency = TOUR_URGENCY;
  auto = { kind: 'tour', t0: performance.now() };
  startMaze();
});
const resolveBtn = button('Resolve: made it home in time', () => {
  auto = null;
  if (mode === 'maze') {
    engine.mazeResolve();
    mode = 'resolving';
    resolveEnds = performance.now() + (MUSIC.resolve + 1) * 1000;
    refreshButtons();
  }
});
const stopMazeBtn = button('Stop: gates shut', () => {
  auto = null;
  if (mode === 'maze' || mode === 'resolving') {
    engine.mazeStop(MUSIC.closeFade);
    mode = 'idle';
    refreshButtons();
  }
});
const mazeSection = el('section', {}, el('fieldset', {},
  el('h2', { text: 'Maze music' }),
  el('p', { text: 'Pick a zone to start it. Each zone has its own key and beat. The higher the urgency, the faster it goes and the more it ticks.' }),
  el('div', { class: 'row' }, ...zoneButtons, zoneName),
  urgencySlider.wrap,
  el('p', { class: 'hint', text: 'Moving the slider changes the music that is playing. It does not start it: pick a zone first.' }),
  el('div', { class: 'row' }, ...presetButtons),
  el('div', { class: 'row' }, sweepBtn, tourBtn),
  el('div', { class: 'row' }, resolveBtn, stopMazeBtn),
));

// Base pieces.
const pieces: Piece[] = [];
const stopBaseBtn = button('Stop base music', () => stopBase());
const pickedLine = el('p', { class: '' });
pickedLine.id = 'picked';
const gameList = el('div');
const shortList = el('div');
const baseSection = el('section', {}, el('fieldset', {},
  el('h2', { text: 'Base pieces' }),
  el('p', { text: 'Press Play on a piece. It fades in over 3 seconds and stops the maze music, as in the game.' }),
  el('div', { class: 'row' }, stopBaseBtn),
  el('h2', { text: "In the game's music folder" }),
  gameList,
  el('h2', { text: 'Candidates to choose from' }),
  el('p', { text: 'Listen, and tick "Keep" on the ones you like best.' }),
  shortList,
  pickedLine,
));

app.append(intro, status, volumes, mazeSection, baseSection);

function addPieces(host: HTMLElement, files: Record<string, string>, label: (path: string, name: string) => { name: string; by: string; folder: string | null }, empty: string): void {
  const paths = Object.keys(files).sort();
  if (!paths.length) {
    host.append(el('p', { class: 'hint', text: empty }));
    return;
  }
  for (const path of paths) {
    const l = label(path, fileName(path));
    const clock = el('span', { class: 'clock' });
    const b = button('Play', () => void playPiece(p));
    const keep = el('span', { class: 'keep' });
    if (l.folder) {
      const box = el('input');
      box.type = 'checkbox';
      box.checked = keptSet().has(l.folder);
      box.setAttribute('aria-label', `Keep ${l.name}`);
      box.addEventListener('change', () => {
        const s = keptSet();
        if (box.checked) s.add(l.folder!); else s.delete(l.folder!);
        saveKept(s);
        showKept();
      });
      keep.append(el('label', {}, box, ' Keep'));
    }
    const info = el('div', {}, el('div', { class: 'name', text: l.name }), el('div', { class: 'by', text: l.by }), clock);
    const row = el('div', { class: 'piece' }, b, info, keep);
    host.append(row);
    const p: Piece = { url: files[path], name: l.name, by: l.by, folder: l.folder, button: b, clock, row, duration: NaN };
    pieces.push(p);
  }
}

let titles = new Map<string, { title: string; author: string }>();

function keptSet(): Set<string> {
  try {
    return new Set<string>(JSON.parse(localStorage.getItem(KEEP_KEY) ?? '[]'));
  } catch {
    return new Set();
  }
}
function saveKept(s: Set<string>): void {
  try {
    localStorage.setItem(KEEP_KEY, JSON.stringify([...s]));
  } catch {
    // the ticks just don't persist
  }
}
function showKept(): void {
  const s = keptSet();
  const list = pieces.filter((p) => p.folder && s.has(p.folder)).map((p) => p.name);
  pickedLine.textContent = list.length ? `You kept ${list.length}: ${list.join(', ')}` : '';
}

addPieces(gameList, GAME_FILES, (_path, name) => ({ name, by: 'In the game', folder: null }), 'No pieces in the game yet.');
void loadTitles().then((t) => {
  titles = t;
  addPieces(shortList, SHORT_FILES, (path, name) => {
    const folder = /\/music-shortlist\/(\d+)\//.exec(path)?.[1] ?? null;
    const known = folder ? titles.get(folder) : undefined;
    return known
      ? { name: `${folder} · ${known.title}`, by: `${known.author} · ${name}`, folder }
      : { name: folder ? `${folder} · ${name}` : name, by: folder ? `Folder ${folder}` : '', folder };
  }, 'No shortlist folder here. It only exists in the music worktree.');
  showKept();
  refreshButtons();
});

// ---- actions ----

function unlockSound(): void {
  engine.unlock();
  if (ready) return; // a tap after the start only wakes a paused context
  engine.setMaster(masterSlider.input.valueAsNumber);
  engine.setMusic(true, musicVolume);
  startBtn.disabled = true;
  startBtn.textContent = 'Starting sound…';
  const began = performance.now();
  const wait = setInterval(() => {
    if (engine.probe().music) {
      clearInterval(wait);
      ready = true;
      engine.setMusic(true, musicVolume);
      startBtn.textContent = 'Sound is on';
      startBtn.classList.remove('go');
      startNote.textContent = 'Sound is on. Pick a zone, or press Play on a piece, below.';
      refreshButtons();
    } else if (performance.now() - began > 4000) {
      clearInterval(wait);
      startBtn.textContent = 'Sound could not start';
      startNote.textContent = 'This browser would not start sound. Try Chrome or Safari, and tap again.';
      startBtn.disabled = false;
    }
  }, 50);
}

function startMaze(): void {
  if (!ready) return;
  if (mode === 'base') {
    engine.baseStop(PIECE_FADE);
    playing = null;
  }
  loadToken++; // a piece still loading is dropped
  loading = null;
  mode = 'maze';
  engine.mazeMusic(zone, urgency);
  refreshButtons();
}

function pickZone(i: number): void {
  if (auto?.kind === 'tour') auto = null;
  zone = i;
  startMaze();
}

function preset(u: number): void {
  auto = null;
  urgency = u;
  urgencySlider.set(u);
  startMaze();
}

async function playPiece(p: Piece): Promise<void> {
  if (!ready || loading === p) return; // a second press while it loads would fetch it twice
  const token = ++loadToken;
  loading = p;
  p.clock.textContent = '';
  refreshButtons();
  try {
    let buffer = decoded.get(p.url);
    if (!buffer) {
      const res = await fetch(p.url);
      if (!res.ok) throw new Error(`the file would not load (${res.status})`);
      buffer = await engine.decode(await res.arrayBuffer());
      decoded.set(p.url, buffer);
    }
    p.duration = buffer.duration;
    if (token !== loadToken) return; // another press came in while this one loaded
    auto = null;
    if (mode === 'maze' || mode === 'resolving') engine.mazeStop(PIECE_FADE);
    engine.basePlay(buffer, 1, PIECE_FADE);
    mode = 'base';
    playing = { piece: p, start: engine.now() };
  } catch (e) {
    if (token === loadToken) p.clock.textContent = `Could not play this one: ${e instanceof Error ? e.message : 'unknown error'}`;
  }
  if (loading === p) loading = null;
  refreshButtons();
}

function stopBase(): void {
  loadToken++;
  loading = null;
  if (mode === 'base') {
    engine.baseStop(STOP_FADE);
    mode = 'idle';
  }
  playing = null;
  refreshButtons();
}

function refreshButtons(): void {
  document.querySelectorAll('fieldset').forEach((f) => { f.disabled = !ready; });
  zoneButtons.forEach((b, i) => b.classList.toggle('on', mode === 'maze' && i === zone));
  zoneName.textContent = mode === 'maze' || mode === 'resolving' ? `Zone ${String.fromCharCode(65 + zone)}: ${ZONE_NAMES[zone] ?? ''}` : '';
  resolveBtn.disabled = !ready || mode !== 'maze'; // nothing to resolve unless the maze music is playing
  stopMazeBtn.disabled = !ready || (mode !== 'maze' && mode !== 'resolving');
  sweepBtn.classList.toggle('on', auto?.kind === 'sweep');
  tourBtn.classList.toggle('on', auto?.kind === 'tour');
  for (const p of pieces) {
    const on = playing?.piece === p;
    p.row.classList.toggle('playing', on);
    p.button.classList.toggle('on', on);
    p.button.textContent = on ? 'Playing' : loading === p ? 'Loading…' : 'Play';
  }
}

// ---- the clock: keeps the maze music going, runs the speed-up and the tour, and updates what the page shows ----

function tick(): void {
  const wall = performance.now();
  if (auto?.kind === 'sweep') {
    urgency = Math.min(1, (wall - auto.t0) / (SWEEP_S * 1000));
    urgencySlider.set(urgency);
    if (urgency >= 1) { auto = null; refreshButtons(); }
  } else if (auto?.kind === 'tour') {
    const at = (wall - auto.t0) / 1000;
    const next = Math.floor(at / TOUR_ZONE_S);
    if (next >= ZONE_MUSIC.length) {
      auto = null;
      refreshButtons();
    } else if (next !== zone) {
      zone = next;
      refreshButtons();
    }
  }
  if (mode === 'maze') engine.mazeMusic(zone, urgency);
  else if (mode === 'resolving' && wall > resolveEnds) {
    mode = 'idle';
    refreshButtons();
  }
  if (playing && engine.now() - playing.start > playing.piece.duration + 0.3) {
    playing = null;
    mode = 'idle';
    refreshButtons();
  }
  show(wall);
}

function show(wall: number): void {
  const probe = engine.probe();
  const music = probe.music;
  const running = probe.state === 'running';
  statusSound.replaceChildren('Sound: ', el('b', { text: !ready ? 'not started yet' : running ? 'on' : 'paused (tap "Wake sound")' }));
  if (ready) {
    startBtn.disabled = false;
    startBtn.textContent = running ? 'Sound is on' : 'Wake sound';
    startBtn.classList.toggle('go', !running);
  }
  if (music?.maze) {
    statusMaze.replaceChildren('Maze music: ', el('b', { text: `zone ${String.fromCharCode(65 + music.maze.zone)}, ${Math.round(music.maze.tempo)} bpm` }), ` (urgency ${music.maze.urgency.toFixed(2)})`);
  } else {
    statusMaze.replaceChildren('Maze music: ', el('b', { text: mode === 'resolving' ? 'resolving' : 'silent' }));
  }
  if (auto?.kind === 'tour') statusMaze.append(` · tour, ${Math.max(0, Math.ceil(TOUR_ZONE_S * ZONE_MUSIC.length - (wall - auto.t0) / 1000))} s left`);
  const elapsed = playing ? Math.min(playing.piece.duration, Math.max(0, engine.now() - playing.start)) : 0;
  statusPiece.replaceChildren('Base piece: ', el('b', { text: playing ? `${playing.piece.name} (${clockText(elapsed)} / ${clockText(playing.piece.duration)})` : 'none' }));
  for (const p of pieces) {
    if (playing?.piece === p) p.clock.textContent = `${clockText(elapsed)} / ${clockText(p.duration)}`;
    else if (p.duration > 0 && !p.clock.textContent?.startsWith('Could not')) p.clock.textContent = clockText(p.duration);
  }
}

setInterval(tick, TICK_MS);
refreshButtons();

import { existsSync, statSync } from 'node:fs';
import { afterEach, expect, test, vi } from 'vitest';
import { ROSTER_CAP } from '../../src/people/roster';
import { REEL_SCENES, REEL_SECONDS, TitleReel, reelPlays, sceneAt } from '../../src/ui/titleReel';

// The title's reel: which scene is playing at a moment of it, who gets the video at all, and what its files weigh.

test('the reel shows the maze, the people and the night, in that order, each with a line', () => {
  expect(REEL_SCENES.map((s) => s.id)).toEqual(['maze', 'people', 'night']);
  expect(REEL_SCENES.map((s) => s.name)).toEqual(['The maze', 'The people', 'The night']);
  for (const s of REEL_SCENES) expect(s.line.length, s.id).toBeGreaterThan(20);
  // Each scene starts after the one before it, inside the reel, and its tile seeks to a moment that is already its own.
  expect(REEL_SCENES[0].from).toBe(0);
  for (let i = 1; i < REEL_SCENES.length; i++) expect(REEL_SCENES[i].from).toBeGreaterThan(REEL_SCENES[i - 1].from);
  for (const s of REEL_SCENES) {
    expect(s.seek).toBeGreaterThanOrEqual(s.from);
    expect(s.seek).toBeLessThan(REEL_SECONDS);
  }
});

test("The people's line counts the beta's roster: ten in the base, not the old story's sixteen (beta stage 14, finding 8)", () => {
  expect(ROSTER_CAP).toBe(10);
  expect(REEL_SCENES.find((s) => s.id === 'people')?.line).toBe('Ten people live in the base, each with a job and a day of their own.');
});

test('sceneAt names the scene playing, and wraps as the loop does', () => {
  expect(sceneAt(0)).toBe(0);
  expect(sceneAt(8.2)).toBe(0);
  expect(sceneAt(8.25)).toBe(1);
  expect(sceneAt(17.2)).toBe(1);
  expect(sceneAt(17.25)).toBe(2);
  expect(sceneAt(REEL_SECONDS - 0.01)).toBe(2);
  expect(sceneAt(REEL_SECONDS)).toBe(0);
  expect(sceneAt(REEL_SECONDS + 9)).toBe(1);
  expect(sceneAt(-1)).toBe(2);
  // A tile's own seek lands in its own scene.
  REEL_SCENES.forEach((s, i) => expect(sceneAt(s.seek), s.id).toBe(i));
});

test('the video plays for nobody who asked for less motion or less data', () => {
  expect(reelPlays({ reducedMotion: false, saveData: false })).toBe(true);
  expect(reelPlays({ reducedMotion: true, saveData: false })).toBe(false);
  expect(reelPlays({ reducedMotion: false, saveData: true })).toBe(false);
});

test('the files stay light: the reel under 4 MB, each still under 260 kB, each tile under 12 kB', () => {
  const size = (name: string): number => {
    const file = new URL(`../../src/ui/title/${name}`, import.meta.url);
    expect(existsSync(file), name).toBe(true);
    return statSync(file).size;
  };
  expect(size('reel.mp4')).toBeLessThan(4_000_000);
  for (const s of REEL_SCENES) {
    expect(size(`${s.id}.webp`), s.id).toBeLessThan(260_000);
    expect(size(`${s.id}-small.webp`), s.id).toBeLessThan(12_000);
  }
});

// The reel on just enough of a DOM to make its video (Node has none), with the fetch and the blob's address faked.

class El {
  className = '';
  textContent = '';
  src = '';
  currentTime = 0;
  paused = true;
  plays = 0;
  kids: El[] = [];
  readonly attrs: Record<string, string> = {};
  private readonly listeners = new Map<string, ((e: { stopPropagation(): void }) => void)[]>();
  constructor(readonly tag: string) {}
  readonly classList = {
    add: (c: string) => void (this.className += ` ${c}`),
    toggle: (c: string, on: boolean) => void (this.className = [...this.className.split(' ').filter((n) => n && n !== c), ...(on ? [c] : [])].join(' ')),
  };
  has(c: string): boolean {
    return this.className.split(' ').includes(c);
  }
  setAttribute(k: string, v: string): void {
    this.attrs[k] = v;
  }
  append(...cs: El[]): void {
    this.kids.push(...cs);
  }
  insertBefore(c: El, before: El): void {
    this.kids.splice(this.kids.indexOf(before), 0, c);
  }
  addEventListener(type: string, fn: (e: { stopPropagation(): void }) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  fire(type: string): void {
    for (const fn of this.listeners.get(type) ?? []) fn({ stopPropagation() {} });
  }
  play(): Promise<void> {
    this.plays++;
    this.paused = false;
    return Promise.resolve();
  }
  pause(): void {
    this.paused = true;
  }
}

/** A reel on a fake page whose viewer may have the video, the reel's file answered by `answer`. */
function reel(answer: () => Promise<{ ok: boolean; blob(): Promise<Blob> }>) {
  const made: El[] = [];
  const doc = {
    hidden: false,
    defaultView: { matchMedia: () => ({ matches: false }), navigator: {} },
    createElement: (tag: string): El => {
      const el = new El(tag);
      made.push(el);
      return el;
    },
    addEventListener() {},
  };
  const fetched: string[] = [];
  vi.stubGlobal('fetch', (url: string) => {
    fetched.push(url);
    return answer();
  });
  const blobs: Blob[] = [];
  vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => `blob:reel-${blobs.push(b as Blob)}`);
  const r = new TitleReel(doc as unknown as Document);
  const video = (): El | undefined => made.find((e) => e.tag === 'video');
  const tiles = made.filter((e) => e.className === 'title-tile');
  const still = made.find((e) => e.className === 'title-still')!;
  const root = made.find((e) => e.className.split(' ')[0] === 'title-reel')!;
  const mark = made.find((e) => e.className === 'title-paused')!;
  /** Lets the fetch, the blob and what follows them run. */
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 6; i++) await Promise.resolve();
  };
  return { r, video, tiles, still, root, mark, fetched, blobs, settle };
}
const mp4 = (): Promise<{ ok: boolean; blob(): Promise<Blob> }> =>
  Promise.resolve({ ok: true, blob: () => Promise.resolve(new Blob(['reel'], { type: 'video/mp4' })) });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("the video is given the reel as a blob, never the file's address: a host that serves no byte ranges cannot stop a seek", async () => {
  const t = reel(mp4);
  expect(t.video()).toBeUndefined(); // nothing is made, and nothing fetched, until the title is up
  expect(t.fetched).toEqual([]);
  t.r.setShown(true);
  const video = t.video()!;
  expect(t.fetched).toHaveLength(1);
  expect(t.fetched[0]).toMatch(/reel/);
  expect([video.src, video.plays]).toEqual(['', 0]); // the file is on its way: nothing to play yet
  await t.settle();
  expect(video.src).toBe('blob:reel-1');
  expect(t.blobs[0].type).toBe('video/mp4');
  expect(video.plays).toBe(1);
  // A tile seeks in the blob, and the file is fetched once however often the title comes and goes.
  t.tiles[2].fire('click');
  expect(video.currentTime).toBe(REEL_SCENES[2].seek);
  t.r.setShown(false);
  expect(video.paused).toBe(true);
  t.r.setShown(true);
  expect(video.paused).toBe(false);
  expect(t.fetched).toHaveLength(1);
});

test('a click on the picture pauses the video on its frame and the next plays it on; a tile plays its scene (the owner, 2026-12-01)', async () => {
  const t = reel(mp4);
  t.r.setShown(true);
  expect(t.r.toggle()).toBe(false); // the file is still on its way: nothing to pause yet
  await t.settle();
  const video = t.video()!;
  expect([video.paused, t.root.has('paused')]).toEqual([false, false]);
  expect(t.mark.textContent).toBe('Paused');
  expect(t.r.toggle()).toBe(true);
  expect([video.paused, t.root.has('paused')]).toEqual([true, true]); // held on the frame showing, and it says so
  // It stays paused while the title goes and comes back, until the viewer plays it.
  t.r.setShown(false);
  t.r.setShown(true);
  expect(video.paused).toBe(true);
  expect(t.r.toggle()).toBe(true);
  expect([video.paused, t.root.has('paused')]).toEqual([false, false]);
  // Paused again, a tile jumps to its scene and plays it.
  t.r.toggle();
  t.tiles[1].fire('click');
  expect([video.currentTime, video.paused, t.root.has('paused')]).toEqual([REEL_SCENES[1].seek, false, false]);
});

test('where only stills show, a click on the picture does nothing', () => {
  const made: { className: string }[] = [];
  const doc = {
    hidden: false,
    defaultView: { matchMedia: () => ({ matches: true }), navigator: {} }, // the viewer asked for less motion
    createElement: (tag: string) => {
      const el = new El(tag);
      made.push(el);
      return el;
    },
    addEventListener() {},
  };
  const r = new TitleReel(doc as unknown as Document);
  r.setShown(true);
  expect(r.toggle()).toBe(false);
  expect(made.some((e) => e.className === 'title-video')).toBe(false);
});

test('a file that comes with another type is still handed over as an mp4', async () => {
  const t = reel(() => Promise.resolve({ ok: true, blob: () => Promise.resolve(new Blob(['reel'], { type: 'application/octet-stream' })) }));
  t.r.setShown(true);
  await t.settle();
  expect(t.blobs[0].type).toBe('video/mp4');
});

test('a tile pressed while the file is on its way shows its still, and the video starts at that scene', async () => {
  const t = reel(mp4);
  t.r.setShown(true);
  t.tiles[1].fire('click');
  expect(t.still.src).toBe(REEL_SCENES[1].still);
  expect([t.video()!.src, t.video()!.plays]).toEqual(['', 0]);
  await t.settle();
  expect(t.video()!.currentTime).toBe(REEL_SCENES[1].seek);
  expect(t.video()!.plays).toBe(1);
});

test('the video does not start while the graphics test holds it, though its file came in meanwhile', async () => {
  const t = reel(mp4);
  t.r.setShown(true);
  let done!: () => void;
  const held = t.r.heldDuring(() => new Promise<void>((ok) => void (done = ok)));
  await t.settle();
  expect([t.video()!.src, t.video()!.plays]).toEqual(['blob:reel-1', 0]);
  done();
  await held;
  expect(t.video()!.plays).toBe(1);
});

test.each([
  ['the host refuses it', () => Promise.resolve({ ok: false, blob: () => Promise.resolve(new Blob()) })],
  ['the fetch fails', () => Promise.reject(new Error('offline'))],
])('when %s the still stays: nothing plays, and a tile still swaps the still', async (_why, answer) => {
  const t = reel(answer);
  t.r.setShown(true);
  await t.settle();
  expect([t.video()!.src, t.video()!.plays]).toEqual(['', 0]);
  t.tiles[2].fire('click');
  expect(t.still.src).toBe(REEL_SCENES[2].still);
  expect(t.video()!.plays).toBe(0);
});

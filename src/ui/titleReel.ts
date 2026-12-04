import mazeTile from './title/maze-small.webp';
import mazeStill from './title/maze.webp';
import nightTile from './title/night-small.webp';
import nightStill from './title/night.webp';
import peopleTile from './title/people-small.webp';
import peopleStill from './title/people.webp';
import reelUrl from './title/reel.mp4?url';

// The title's backdrop: a short, silent reel of the game itself (the maze, the people, the night), recorded from the
// game and cut into one looping file, with a still of each scene for where a video should not play. Under it the title
// keeps its own dark colour, so nothing shows through before the first still is in. The reel costs no WebGL: it is a
// video the browser decodes, and it stops whenever the title is not the thing on screen or the graphics test measures.
// The video is given its file whole, as a blob, never the file's address: see TitleReel.load.

/** One scene of the reel. */
export interface ReelScene {
  id: 'maze' | 'people' | 'night';
  /** Its tile's label. */
  name: string;
  /** The line shown while it plays. */
  line: string;
  /** Where its part of the reel starts, in seconds: the middle of the cross-fade into it. */
  from: number;
  /** Where its tile seeks to: the first frame that is all its own. */
  seek: number;
  /** The scene as a full picture, shown where the video does not play. */
  still: string;
  /** The scene small, for its tile. */
  tile: string;
}

/** The reel's length, in seconds. Its last half second fades into its first frame, so the loop has no cut. */
export const REEL_SECONDS = 24.5;

/** The scenes in the order the reel plays them. Each line says what the README says of the game, no more. */
export const REEL_SCENES: readonly ReelScene[] = [
  { id: 'maze', name: 'The maze', line: 'Walls thirty metres high, and every night they move.', from: 0, seek: 0, still: mazeStill, tile: mazeTile },
  { id: 'people', name: 'The people', line: 'Ten people live in the base, each with a job and a day of their own.', from: 8.25, seek: 8.5, still: peopleStill, tile: peopleTile },
  { id: 'night', name: 'The night', line: 'At dusk the gates close, and the Husks come out to hunt.', from: 17.25, seek: 17.5, still: nightStill, tile: nightTile },
];

/** The scene playing `seconds` into the reel, as its place in REEL_SCENES. Time past the end wraps, as the loop does. */
export function sceneAt(seconds: number): number {
  const t = ((seconds % REEL_SECONDS) + REEL_SECONDS) % REEL_SECONDS;
  let at = 0;
  for (let i = 0; i < REEL_SCENES.length; i++) if (REEL_SCENES[i].from <= t) at = i;
  return at;
}

/**
 * Whether the video plays at all: never for a viewer who asked for less motion or for less data. They get the stills,
 * which change only when a tile is pressed.
 */
export function reelPlays(viewer: { reducedMotion: boolean; saveData: boolean }): boolean {
  return !viewer.reducedMotion && !viewer.saveData;
}

/** 'auto' plays the video where reelPlays allows; 'still' never does (the UI gallery's pictures must not move). */
export type ReelMotion = 'auto' | 'still';

function make<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className: string, text = ''): HTMLElementTagNameMap[K] {
  return Object.assign(doc.createElement(tag), { className, textContent: text });
}

/**
 * The backdrop (`root`) and the scene picker (`picker`: the line on the scene showing, and a tile per scene), for the
 * title to place. The video is made at the first moment it may play, so a viewer who gets the stills never fetches it.
 */
export class TitleReel {
  readonly root: HTMLElement;
  readonly picker: HTMLElement;
  private readonly still: HTMLImageElement;
  private readonly shade: HTMLElement;
  private readonly line: HTMLElement;
  private readonly tiles: HTMLButtonElement[];
  private readonly plays: boolean;
  private video: HTMLVideoElement | null = null;
  private scene = 0;
  private shown = false;
  /** How many things are holding the video still (the graphics test). */
  private holds = 0;
  /** The reel's file is in and the video has it (load): until then there is nothing to play or to seek in. */
  private loaded = false;
  /** No people in the backdrop (beta stage 13: after Nobody Left): the people's scene is passed over. */
  private empty = false;
  /** The viewer paused it (a click on the picture, toggle): it holds on the frame showing until the next click or a tile. */
  private stopped = false;
  /** "Paused", in the picture's corner while the viewer has it paused. */
  private readonly pausedMark: HTMLElement;

  constructor(private readonly doc: Document, motion: ReelMotion = 'auto') {
    const win = doc.defaultView;
    const connection = (win?.navigator as { connection?: { saveData?: boolean } } | undefined)?.connection;
    this.plays = motion === 'auto' && win != null
      && reelPlays({ reducedMotion: win.matchMedia('(prefers-reduced-motion: reduce)').matches, saveData: connection?.saveData === true });

    this.root = make(doc, 'div', 'title-reel');
    this.root.setAttribute('aria-hidden', 'true');
    this.still = Object.assign(make(doc, 'img', 'title-still'), { alt: '', decoding: 'async', src: REEL_SCENES[0].still });
    this.shade = make(doc, 'div', 'title-shade');
    this.pausedMark = make(doc, 'p', 'title-paused', 'Paused');
    this.root.append(this.still, this.shade, this.pausedMark);

    this.picker = make(doc, 'div', 'title-scenes');
    this.line = make(doc, 'p', 'title-scene-line', REEL_SCENES[0].line);
    const row = make(doc, 'div', 'title-tiles');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', 'Scenes from the game');
    this.tiles = REEL_SCENES.map((scene, i) => {
      const tile = make(doc, 'button', 'title-tile');
      tile.type = 'button';
      tile.setAttribute('aria-pressed', String(i === 0));
      tile.append(Object.assign(make(doc, 'img', 'title-tile-picture'), { alt: '', decoding: 'async', src: scene.tile }), make(doc, 'span', 'title-tile-name', scene.name));
      tile.addEventListener('click', (e) => {
        e.stopPropagation();
        this.pick(i);
      });
      return tile;
    });
    row.append(...this.tiles);
    this.picker.append(this.line, row);
    if (this.plays) doc.addEventListener('visibilitychange', () => this.sync());
  }

  /** The title came up or went: the video plays only while it is up. */
  setShown(on: boolean): void {
    this.shown = on;
    this.sync();
  }

  /**
   * Holds the video still while `run` is under way, however it ends: the graphics test times frames, and a video
   * decoding beside it would be measured as the game's own cost.
   */
  async heldDuring<T>(run: () => Promise<T>): Promise<T> {
    this.holds++;
    this.sync();
    try {
      return await run();
    } finally {
      this.holds--;
      this.sync();
    }
  }

  /**
   * No people in the backdrop (beta spec §17.14, after Nobody Left): the people's tile goes, and the reel passes over
   * their scene (the still leaves it too). Off, the backdrop is as it was.
   */
  setEmpty(on: boolean): void {
    this.empty = on;
    const people = REEL_SCENES.findIndex((s) => s.id === 'people');
    this.tiles[people].hidden = on;
    if (on && this.scene === people) this.pick(people + 1);
  }

  /**
   * A click on the picture: the video pauses on the frame showing, so it can be looked at, or plays on from it. True
   * when it did either; false where there is no video playing to pause (stills only, or its file not in yet).
   */
  toggle(): boolean {
    if (!this.plays || !this.video || !this.loaded) return false;
    this.setStopped(!this.stopped);
    this.sync();
    return true;
  }

  private setStopped(on: boolean): void {
    this.stopped = on;
    this.root.classList.toggle('paused', on);
  }

  /** A tile's press: the video jumps to that scene and plays, and where no video is playing its still is shown instead. */
  private pick(i: number): void {
    const scene = REEL_SCENES[i];
    this.setStopped(false);
    this.show(i);
    this.still.src = scene.still;
    const video = this.video;
    if (!video || !this.loaded) return; // its file is still on the way: load starts it at this scene
    video.currentTime = scene.seek;
    this.sync(); // a press is a gesture: a browser that refused to start the video by itself may start it now
  }

  /** Marks scene `i` as the one showing: its tile pressed, its line under the tiles. */
  private show(i: number): void {
    if (i === this.scene) return;
    this.scene = i;
    this.line.textContent = REEL_SCENES[i].line;
    this.tiles.forEach((tile, at) => tile.setAttribute('aria-pressed', String(at === i)));
  }

  private sync(): void {
    if (!this.plays) return;
    if (!this.shown || this.holds > 0 || this.doc.hidden || this.stopped) return void this.video?.pause();
    const video = this.video ?? this.makeVideo();
    if (!this.loaded) return; // its file is still on the way: load comes back here once it is in
    // A browser may refuse to start a video by itself (a phone saving power): the still stays, and a tile's press tries again.
    void video.play().catch(() => {});
  }

  private makeVideo(): HTMLVideoElement {
    const video = Object.assign(make(this.doc, 'video', 'title-video'), { muted: true, loop: true, playsInline: true, preload: 'auto', tabIndex: -1 });
    // The attributes too: iOS reads them, not the properties, when it decides whether a video may play inline and unasked.
    video.setAttribute('muted', '');
    video.setAttribute('playsinline', '');
    video.setAttribute('disablepictureinpicture', '');
    video.addEventListener('playing', () => this.root.classList.add('playing'));
    video.addEventListener('timeupdate', () => {
      const at = sceneAt(video.currentTime);
      if (this.empty && REEL_SCENES[at].id === 'people') video.currentTime = REEL_SCENES[at + 1].seek; // passed over
      else this.show(at);
    });
    this.root.insertBefore(video, this.shade);
    this.video = video;
    void this.load(video);
    return video;
  }

  /**
   * Fetches the reel whole and gives it to the video as a blob. A video given the file's address seeks by asking the
   * host for a part of the file, and the game's host answers with the whole file every time: nothing can be sought,
   * so a tile sent the video back to its start instead of to its scene, and Safari plays no video at all from such a
   * host. A blob is sought anywhere, whatever the host does. Nothing more is fetched for it: the whole file was coming
   * anyway, since the reel loops. If it cannot be had (offline, a fetch refused) the still stays, as where no video
   * plays. The blob is kept as long as the page: the reel is made once.
   */
  private async load(video: HTMLVideoElement): Promise<void> {
    try {
      const got = await fetch(reelUrl);
      if (!got.ok) return;
      const file = await got.blob();
      video.src = URL.createObjectURL(file.type === 'video/mp4' ? file : new Blob([file], { type: 'video/mp4' }));
    } catch {
      return;
    }
    // A tile pressed while the file was on its way: the video starts at that scene, where the still already is.
    if (this.scene !== 0) video.currentTime = REEL_SCENES[this.scene].seek;
    this.loaded = true;
    this.sync();
  }
}

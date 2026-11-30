// The title's sound rules (ruling R45): what the title does to the sound's context, which main.ts wires to the page.
// A run's pause has its own (game/pause: soundHeld); these hold only while the title is up and no run exists. The
// title makes no sound but the base music, so with the music off (or at volume 0) it wakes nothing: on iOS a woken
// context can take the audio session from another app's music for no sound at all. Pure: main.ts reads the page.

/** What the title's sound rules read of the page, as it stands. */
export interface TitleSound {
  /** The title is up, and no run exists. */
  title: boolean;
  /** The page is shown (not document.hidden). */
  visible: boolean;
  /** The music the director plays is on: musicPlays(settings). */
  music: boolean;
  /** The sound's graph is built (AudioEngine.ready): a context the title may resume. */
  unlocked: boolean;
}

/**
 * What happened: the page was hidden or shown ('visibility'), the title came up ('title': toTitle, after a run or a
 * build that failed), or a press, key or tap reached the page ('gesture').
 */
export type TitleEvent = 'visibility' | 'title' | 'gesture';

/** What the title does to the sound: AudioEngine.suspend(), resume() or unlock(), or nothing. */
export type TitleAct = 'suspend' | 'resume' | 'unlock' | 'none';

/** Whether the director plays music for these settings: Music on with its volume above 0 (review M3). */
export function musicPlays(s: { readonly musicOn: boolean; readonly music: number }): boolean {
  return s.musicOn && s.music > 0;
}

/**
 * The title's answer to `event`. A hidden page suspends the sound and a shown one resumes it (review I2), as a run's
 * pause does, so a tab left on the title neither plays nor loads a piece: the director's schedule runs on the audio
 * clock, which stands still with it. The title coming back resumes what a run's pause left suspended (Pause, then
 * Quit: review M1). A gesture unlocks it (review M5). With the music off, nothing but a hidden page's suspend.
 */
export function titleSoundAct(event: TitleEvent, s: TitleSound): TitleAct {
  if (!s.title) return 'none';
  if (!s.visible) return event === 'gesture' ? 'none' : 'suspend';
  if (!s.music) return 'none';
  if (event === 'gesture') return 'unlock';
  return s.unlocked ? 'resume' : 'none';
}

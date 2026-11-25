// Every key the game answers to, in one place: the Settings panel lists them all, the menus' one-line reminder is
// built from the same list, and the debug overlay takes its labels from here.

import { CONFIG } from '../config';

export interface Control {
  /** The key or keys, as the player presses them. */
  keys: string;
  /** What it does, in a sentence. */
  action: string;
  /** Its word in the one-line reminder under the menus, for the keys that make it there. */
  short?: string;
}

/** The game's own controls, in the order a new player needs them. */
export const GAME_CONTROLS: readonly Control[] = [
  { keys: 'Click', action: 'Take the mouse into the game (and resume after a pause)' },
  { keys: 'Mouse', action: 'Look around' },
  { keys: 'W A S D', action: 'Walk forward, left, back, right', short: 'move' },
  { keys: 'Shift (hold)', action: 'Sprint while the stamina bar lasts. Once it runs dry, let go to get your breath back', short: 'sprint' },
  { keys: 'E', action: `Use what you face: take a page, hide in vines or step out, sleep on the bedroll at night (nights 1–${CONFIG.DAYS} only), open the exit panel`, short: 'use' },
  { keys: 'F', action: 'Lantern on or off, at dusk and night only. You see further, and Husks see you from much further', short: 'lantern' },
  { keys: 'Tab', action: 'Open or close the journal. The game keeps running while it is open', short: 'journal' },
  { keys: 'Q', action: 'Next journal tab: Map, then Pages, then Code' },
  { keys: 'M', action: 'Draw on the map. Time stands still while you draw', short: 'map pen' },
  { keys: 'E (hidden)', action: `Step out of the vines. Hidden, you hold your breath for ${CONFIG.HIDE.air} s, then step out to breathe for ${CONFIG.HIDE.breathe} s and slip back in. Move to stay out` },
  { keys: 'Esc', action: 'Pause and free the mouse. Also closes the exit panel', short: 'pause' },
];

/** Inside the exit panel, once all six pages are held. */
export const PANEL_CONTROLS: readonly Control[] = [
  { keys: 'Click a glyph', action: 'Enter it in the next slot. Enter all six in the order of the pages' },
  { keys: 'Clear', action: 'Empty the slots and start again' },
  { keys: 'Close, E or Esc', action: 'Leave the panel' },
];

/** On the journal map, in draw mode (M, or Draw on the Map tab). */
export const PEN_CONTROLS: readonly Control[] = [
  { keys: 'Pen', action: 'Draw in blue ink: route notes, dead ends, arrows. Marks stay put when the walls move' },
  { keys: 'Eraser', action: 'Rub out each whole mark it touches' },
  { keys: 'Undo', action: 'Take back the last mark' },
  { keys: 'Clear (tap twice)', action: 'Wipe every mark: tap once, then again within 3 s' },
  { keys: 'Done / M / Esc', action: 'Stop drawing. Done or M goes straight back to the maze; Esc pauses' },
];

/** The ?debug=1 keys, as the debug overlay registers them. */
export const DEBUG_CONTROLS = {
  '1': 'time x1',
  '2': 'time x10',
  '3': 'time x60',
  N: 'next wall wave',
  'Alt+D': 'next dawn',
  P: 'grant all pages',
  R: 'reveal pages, exit, vaults',
  'Alt+M': 'reveal the journal map',
  G: 'god mode',
  H: 'spawn a Husk',
  K: 'play a Husk scream 6 m ahead',
  'Alt+V': 'mute sound',
} as const;

export type DebugKey = keyof typeof DEBUG_CONTROLS;

/** The one-line reminder under the title and pause menus. */
export const CONTROLS_LINE = GAME_CONTROLS.filter((c) => c.short)
  .map((c) => `${c.keys.replace(' (hold)', '').replace('W A S D', 'WASD')} ${c.short}`)
  .join(' · ');

/** The same reminder in touch mode, where the keys mean nothing: the thumbs and the buttons on the glass. */
export const TOUCH_LINE = 'Left thumb move · right thumb look · Use · Lantern · Journal · Pause';

/** Whether the page was opened with ?debug=1. */
export function debugRequested(search: string): boolean {
  return new URLSearchParams(search).get('debug') === '1';
}

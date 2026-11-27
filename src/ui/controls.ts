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

/** What crouching does, for the C key and the Crouch button alike (ruling C3). */
const CROUCHING =
  'Crouch or stand up. Crouched, you walk slowly and quietly, a Husk behind you senses you only up close, and crops, fences and the trees hide you from people in the base';

/** What the cookhouse's serving table does, for E and the Use button alike (ruling C10). */
const COOKHOUSE =
  "At the cookhouse's serving table: eat at breakfast or supper, once a day, and tomorrow your sprint lasts half as long again. Or take a bowl and talk to someone to give it to them";

/** A rhythm step of a duty, for E and the Use button alike: the task panel's dot lights on each beat. */
const TO_THE_BEAT =
  'Press in time for a duty step that asks for a beat, such as digging or hammering: press as the dot on the task panel lights. A press off the beat is a miss and counts nothing';

/** What holding the skip does, for Space or Esc and the Skip button alike. */
const SKIPPING = 'Skip a short movie';

/** The game's own controls, in the order a new player needs them. */
export const GAME_CONTROLS: readonly Control[] = [
  { keys: 'Click', action: 'Take the mouse into the game (and resume after a pause)' },
  { keys: 'Mouse', action: 'Look around' },
  { keys: 'W A S D', action: 'Walk forward, left, back, right', short: 'move' },
  { keys: 'Shift (hold)', action: 'Sprint while the stamina bar lasts. Once it runs dry, let go to get your breath back', short: 'sprint' },
  { keys: 'C', action: `${CROUCHING}. Shift stands you up and sprints` },
  { keys: 'E', action: "Use what you face: talk to someone, read the duty board, work at your duty, read the Chart House board, start the runner test at its post, take a page, hide in vines or step out, sleep on the bedroll once the Husks have screamed, swing a firebrand at a Husk close by, set a fire trap and light it after dark, take up a Husk's core and carry it to the sealed door's socket, or use the exit panel", short: 'use' },
  { keys: 'E (hold)', action: 'Hold down for a duty step that asks you to hold, such as picking a crop: each one counts once held long enough, then let go and hold again' },
  { keys: 'E (cookhouse)', action: COOKHOUSE },
  { keys: 'E (to the beat)', action: TO_THE_BEAT },
  { keys: '1–4 or click', action: 'Pick a reply when someone talks with you. Time stands still while you talk; Esc walks away with nothing said' },
  { keys: 'F', action: 'Lantern on or off, at dusk and night only. You see further, and Husks see you from much further', short: 'lantern' },
  { keys: 'Tab', action: 'Open or close the journal. The game keeps running while it is open', short: 'journal' },
  { keys: 'J', action: 'Open or close the journal, as Tab does' },
  { keys: 'Q', action: 'Next journal tab: Map, then Schedule, then Pages, then Code, then People, then Missions' },
  { keys: 'M', action: 'Draw on the map. Time stands still while you draw', short: 'map pen' },
  { keys: 'Wheel', action: 'Zoom the map' },
  { keys: 'R', action: 'Centre the map' },
  { keys: 'Right-drag', action: 'Move the map while you draw (+, − and Centre are beside the map too)' },
  { keys: 'E (hidden)', action: `Step out of the vines. Hidden, you hold your breath for ${CONFIG.HIDE.air} s, then step out to breathe for ${CONFIG.HIDE.breathe} s and slip back in. Move to stay out` },
  { keys: 'Esc', action: 'Pause and free the mouse. Also closes the exit panel and the Chart House board', short: 'pause' },
  { keys: 'Space or Esc (hold)', action: SKIPPING },
];

/** Inside the exit panel, once all six pages are held. */
export const PANEL_CONTROLS: readonly Control[] = [
  { keys: 'Click a glyph', action: `Enter it in the next slot. Enter all six in the order of the pages. A wrong code locks the dial for ${CONFIG.FINAL.wrongLock} s` },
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

/** A row's action as a key list words it, for a touch row that does the same. */
const actionOf = (list: readonly Control[], keys: string): string => list.find((c) => c.keys === keys)!.action;

/** Touch mode's controls, in GAME_CONTROLS's order: the thumbs and the buttons on the glass. */
export const TOUCH_CONTROLS: readonly Control[] = [
  {
    keys: 'Left thumb',
    action: 'Move: put a thumb down on the left of the screen and push the way to go. Push to the edge of the ring to sprint while the stamina bar lasts. Once it runs dry, ease off to get your breath back',
  },
  { keys: 'Right thumb', action: 'Look around: drag anywhere on the right of the screen' },
  { keys: 'Crouch', action: `${CROUCHING}. While you crouch the button says Stand, and only a tap on it gets you up: a push to the edge of the ring creeps on` },
  { keys: 'Use', action: `${actionOf(GAME_CONTROLS, 'E')}. The button names what it will do` },
  { keys: 'Use (hold)', action: actionOf(GAME_CONTROLS, 'E (hold)') },
  { keys: 'Use (cookhouse)', action: COOKHOUSE },
  { keys: 'Use (to the beat)', action: TO_THE_BEAT },
  { keys: 'Tap a reply', action: 'Pick a reply when someone talks with you. Time stands still while you talk' },
  { keys: '× (Leave)', action: 'Walk away from a talk with nothing said' },
  { keys: 'Use (hidden)', action: actionOf(GAME_CONTROLS, 'E (hidden)') },
  { keys: 'Lantern', action: actionOf(GAME_CONTROLS, 'F') },
  { keys: 'Journal', action: 'Open or close the journal, and tap a tab to turn to it. The game keeps running while it is open' },
  { keys: 'Tap the mini map', action: "Open the journal on the map. The mini map is the small map in the corner, once you have passed the runner test" },
  { keys: 'Pinch, drag', action: 'Zoom and move the journal map. While you draw, move it with two fingers. +, − and Centre are beside the map too' },
  { keys: 'Pause', action: 'Pause the game. Tap the screen to resume' },
  { keys: 'Skip (hold)', action: SKIPPING },
];

/** The map pen in touch mode: Draw on the Map tab starts it, Done ends it. */
export const TOUCH_PEN_CONTROLS: readonly Control[] = [
  { keys: 'Draw', action: "On the journal's Map tab: draw on the map. Time stands still while you draw" },
  ...PEN_CONTROLS.filter((c) => c.keys !== 'Done / M / Esc'),
  { keys: 'Done', action: 'Stop drawing and go straight back to the maze' },
];

/** The exit panel in touch mode. */
export const TOUCH_PANEL_CONTROLS: readonly Control[] = [
  { keys: 'Tap a glyph', action: actionOf(PANEL_CONTROLS, 'Click a glyph') },
  ...PANEL_CONTROLS.filter((c) => c.keys === 'Clear'),
  { keys: 'Close', action: actionOf(PANEL_CONTROLS, 'Close, E or Esc') },
];

/** The ?debug=1 keys, as the debug overlay registers them. The digits pick replies, so the time keys need Alt (C6). */
export const DEBUG_CONTROLS = {
  'Alt+1': 'time x1',
  'Alt+2': 'time x10',
  'Alt+3': 'time x60',
  N: 'next wall wave',
  'Alt+D': 'next dawn',
  P: 'grant all pages',
  O: 'open the sealed door',
  'Alt+R': 'reveal pages, exit, vaults',
  'Alt+M': 'reveal the journal map',
  G: 'god mode',
  'Alt+P': 'everyone stays in the base',
  H: 'spawn a Husk',
  K: 'play a Husk scream 6 m ahead',
  'Alt+V': 'mute sound',
  'Alt+T': 'pass the runner test',
  'Alt+Y': 'the full forecast',
  'Alt+L': 'lose Ivo for good',
  'Alt+C': 'play the next scene',
  'Alt+X': 'complete the next mission',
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

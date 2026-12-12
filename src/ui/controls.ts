// Every key the game answers to, in one place: the Settings panel lists them all, the menus' one-line reminder is
// built from the same list, and the debug overlay takes its labels from here.

import { punct, tr } from '../core/i18n';
import { CONFIG } from '../config';
import { TOOL_UI } from '../story/script/s18tools';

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

/** The journal's tab strip in touch mode: all eight tabs, in the journal's own order (a test holds it to TABS). */
const TAB_STRIP = 'Tap a tab to turn to it: Map, Schedule, Pages, Code, People, Missions, Log or Endings.';

/** What holding the skip does, for Space or Esc and the Skip button alike. */
const SKIPPING = 'Skip a short movie';

const sprintMark = Math.round(CONFIG.PLAYER.sprintResume * 100);
const SPRINTING = `Sprint while moving. If the bar runs dry, release Shift and wait for the ${sprintMark}% mark to sprint again.`;
const TOUCH_MOVE = `Move by dragging on the left of the screen. Hold your thumb forward past the ring for ${CONFIG.TOUCH.sprintHold} s to sprint. If the bar runs dry, ease back inside the ring and wait for the ${sprintMark}% mark.`;
const JUMPING = `Jump in the direction you move. From a wall top, you jump ${CONFIG.JUMP.walkCells} cells at a walk or ${CONFIG.JUMP.sprintCells} at a sprint with enough stamina.`;

/** The delete tool (beta stage 10), for X and Raise, and a click and Delete, alike (S18 tool.keys). */
const TOOL_RAISE = `${TOOL_UI.keys.raise}. You get it from the box by the Chart House door, and you can still walk with it raised`;
const TOOL_FIRE = `${TOOL_UI.keys.fire}, with the tool up: one of its twenty shots, and that name is gone for good`;

/** The game's own controls, in the order a new player needs them. */
export const GAME_CONTROLS: readonly Control[] = [
  { keys: 'Click', action: 'Take the mouse into the game (and resume after a pause)' },
  { keys: 'Mouse', action: 'Look around' },
  { keys: 'Right mouse (hold)', action: 'In third person, stop and look round at yourself. Let go and the camera comes back behind you' },
  { keys: 'W A S D', action: 'Walk forward, left, back, right', short: 'move' },
  { keys: 'Shift (hold)', action: SPRINTING, short: 'sprint' },
  { keys: 'Space', action: JUMPING },
  { keys: 'C', action: `${CROUCHING}. Shift stands you up and sprints` },
  { keys: 'E', action: 'Use what you face: talk to someone, read the duty board, work at your duty, read the Chart House board, take a page, hide in vines or step out, sleep on the bedroll once the Husks have screamed, or use the exit panel. Also carry and set things down, and swing what you hold', short: 'use' },
  { keys: 'E (hold)', action: 'Hold down for a duty step that asks you to hold, such as picking a crop: each one counts once held long enough, and keeping it held goes on to the next until the step is done' },
  { keys: 'E (cookhouse)', action: COOKHOUSE },
  { keys: 'E (to the beat)', action: TO_THE_BEAT },
  { keys: '1–4 or click', action: 'Pick a reply when someone talks with you. Time stands still while you talk; Esc walks away with nothing said' },
  { keys: 'F', action: 'Lantern on or off, at dusk and night only. You see further, and Husks see you from much further', short: 'lantern' },
  { keys: 'Tab', action: 'Open or close the journal. The game keeps running while it is open', short: 'journal' },
  { keys: 'J', action: 'Open or close the journal, as Tab does' },
  { keys: 'Q', action: 'Next journal tab: Map, then Schedule, then Pages, then Code, then People, then Missions, then Log, then Endings' },
  { keys: 'M', action: 'Draw on the map. Time stands still while you draw', short: 'map pen' },
  { keys: 'Wheel', action: 'Zoom the map. On the Endings tab, scroll the book' },
  { keys: 'T', action: 'On the Missions tab, pin the marked card: it stays on screen while you play, with an arrow to its place. The wheel moves the mark from card to card' },
  {
    keys: '↑ or ↓',
    action: 'With the journal open, do what the wheel does there: on the Missions tab, move the mark from card to card and scroll on past the last; on the Endings tab, scroll the book',
  },
  { keys: 'R', action: 'Centre the map' },
  { keys: 'Right-drag', action: 'Move the map while you draw. The +, − and Centre buttons beside the map work too' },
  { keys: 'E (hidden)', action: `Step out of the vines. Hidden, you hold your breath for ${CONFIG.HIDE.air} s, then step out to breathe for ${CONFIG.HIDE.breathe} s and slip back in. Move to stay out` },
  { keys: 'Esc', action: 'Pause and free the mouse. Also closes the exit panel and the Chart House board', short: 'pause' },
  { keys: 'Space or Esc (hold)', action: SKIPPING },
  { keys: 'X', action: TOOL_RAISE },
  { keys: 'Click (tool up)', action: TOOL_FIRE },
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
  { keys: 'Done / M / Esc', action: 'Stop drawing. Done or M takes you straight back to the maze; Esc pauses the game' },
];

/** A row's action as a key list words it, for a touch row that does the same. */
const actionOf = (list: readonly Control[], keys: string): string => list.find((c) => c.keys === keys)!.action;

/** Touch mode's controls, in GAME_CONTROLS's order: the thumbs and the buttons on the glass. */
export const TOUCH_CONTROLS: readonly Control[] = [
  { keys: 'Left thumb', action: TOUCH_MOVE },
  { keys: 'Right thumb', action: 'Look around: drag anywhere on the right of the screen' },
  { keys: 'Jump', action: JUMPING },
  { keys: 'Crouch', action: `${CROUCHING}. While you crouch the button says Stand, and only a tap on it gets you up: a push out past the ring creeps on` },
  { keys: 'Use', action: `${actionOf(GAME_CONTROLS, 'E')}. The button names what it will do` },
  { keys: 'Use (hold)', action: actionOf(GAME_CONTROLS, 'E (hold)') },
  { keys: 'Use (cookhouse)', action: COOKHOUSE },
  { keys: 'Use (to the beat)', action: TO_THE_BEAT },
  { keys: 'Tap a reply', action: 'Pick a reply when someone talks with you. Time stands still while you talk' },
  { keys: '× (Leave)', action: 'Walk away from a talk with nothing said' },
  { keys: 'Use (hidden)', action: actionOf(GAME_CONTROLS, 'E (hidden)') },
  { keys: 'Lantern', action: actionOf(GAME_CONTROLS, 'F') },
  { keys: 'Journal', action: `Open or close the journal. ${TAB_STRIP} The game keeps running while it is open` },
  { keys: 'Tap the mini map', action: "Open the journal on the map. The mini map is the small map in the corner, once you carry a map" },
  { keys: 'Pinch, drag', action: 'Zoom and move the journal map. While you draw, move it with two fingers. The +, − and Centre buttons beside the map work too' },
  { keys: 'Pause', action: 'Pause the game. Tap the screen to resume' },
  { keys: 'Skip (hold)', action: SKIPPING },
  // One sentence run, not TOOL_RAISE with a sentence glued on: a translation reads a key whole, and a slot never holds
  // two sentences.
  {
    keys: `${TOOL_UI.raise.touch} / ${TOOL_UI.lower.touch}`,
    action: `${TOOL_UI.keys.raise}. You get it from the box by the Chart House door, and you can still walk with it raised. The button sits above Crouch`,
  },
  { keys: TOOL_UI.fire.touch, action: `${TOOL_FIRE}. It takes Crouch's place while the tool is up, and Crouch and Lantern are put away` },
];

/** The map pen in touch mode: Draw on the Map tab starts it, Done ends it. */
export const TOUCH_PEN_CONTROLS: readonly Control[] = [
  { keys: 'Draw', action: "Draw on the map. The button is on the journal's Map tab, and time stands still while you draw" },
  ...PEN_CONTROLS.filter((c) => c.keys !== 'Done / M / Esc'),
  { keys: 'Done', action: 'Stop drawing and go back to the maze' },
];

/** The exit panel in touch mode. */
export const TOUCH_PANEL_CONTROLS: readonly Control[] = [
  { keys: 'Tap a glyph', action: actionOf(PANEL_CONTROLS, 'Click a glyph') },
  ...PANEL_CONTROLS.filter((c) => c.keys === 'Clear'),
  { keys: 'Close', action: actionOf(PANEL_CONTROLS, 'Close, E or Esc') },
];

/** What the truck's own use does from the ground, for E and the Use button alike: who drives is the story's to settle. */
const TRUCK_IN = 'Get in. Before Lio has taught you to drive, only he drives it: ask by day, while he is near the truck';
/** Getting down from the seat, which the truck refuses with no room beside it. */
const TRUCK_OUT = 'Get out. With no room to step down beside the truck, you stay in the seat';

/** In the truck (stage 9): the walking keys drive it, and beside Lio they tell him to go while your view steers him. */
export const TRUCK_CONTROLS: readonly Control[] = [
  { keys: 'E (at the truck)', action: TRUCK_IN },
  { keys: 'W', action: 'Drive forward' },
  { keys: 'S', action: 'Brake. Keep holding it after the truck stops to back up' },
  { keys: 'A or D', action: 'Steer left or right' },
  { keys: 'W or S (as Lio drives)', action: 'Tell Lio to go, or to back up. He steers the way you look, so turn your view to turn the truck' },
  { keys: 'E (in the seat)', action: TRUCK_OUT },
];

/** The truck in touch mode: the stick drives, the look drag turns the view, and Crouch is put away in the seat. */
export const TOUCH_TRUCK_CONTROLS: readonly Control[] = [
  { keys: 'Use (at the truck)', action: TRUCK_IN },
  { keys: 'Left thumb', action: 'Drive. Push forward to go, and to the left or right to steer. Pull back to brake, and keep it back to back up' },
  {
    keys: 'Left thumb (as Lio drives)',
    action: 'Tell Lio to go, or to back up: push forward, or pull back. He steers the way you look, so drag on the right of the screen to turn the truck',
  },
  { keys: 'Use (in the seat)', action: `${TRUCK_OUT}. The button says Get out, and Crouch is put away while you sit in the truck` },
];

const LAST_BACK = 'Take the last letter back';
const TRY_IT = 'Try the four letters. Nothing happens until all four are in';
const LEAVE_BOX = 'Leave the box as it is';

/** At the box's keypad (stage 7): the pad takes the keyboard while it is open, and each key has a button of the pad's. */
export const KEYPAD_CONTROLS: readonly Control[] = [
  { keys: 'A–Z', action: 'Type a letter, four in all. You can click the letters on the pad instead' },
  { keys: 'Backspace or Back', action: LAST_BACK },
  { keys: 'Enter or Key it', action: TRY_IT },
  { keys: 'Esc or Step away', action: LEAVE_BOX },
];

/** The box's keypad in touch mode: its letters and its three buttons. */
export const TOUCH_KEYPAD_CONTROLS: readonly Control[] = [
  { keys: 'Tap a letter', action: 'Put it in the next cell, four in all' },
  { keys: 'Back', action: LAST_BACK },
  { keys: 'Key it', action: TRY_IT },
  { keys: 'Step away', action: LEAVE_BOX },
];

const AIMING = 'The ring in the middle of the screen marks where the shot goes, and the screen names who it is on, or whose Husk it is. You stand still while you hold the gun';
const FIRING = 'Fire one bullet. The screen counts the bullets left';

/** With the gun up (stage 6): nobody walks, the look alone turns, and the left button under the lock is a shot. */
export const GUN_CONTROLS: readonly Control[] = [
  { keys: 'Mouse', action: `Aim. ${AIMING}` },
  { keys: 'Click', action: FIRING },
];

/** The gun in touch mode: a drag anywhere off a button looks, and Fire stands where Crouch was. */
export const TOUCH_GUN_CONTROLS: readonly Control[] = [
  { keys: 'Drag', action: `Aim. Drag anywhere off a button to turn your view. ${AIMING}` },
  { keys: 'Fire', action: `${FIRING}. Only Fire, Use, Journal and Pause are up while you hold the gun` },
];

/**
 * One row of a Settings table: the keys or buttons pressed (each a cap), how or where, what it does in a few words, and
 * the rest. `of` names the GAME_CONTROLS or TOUCH_CONTROLS rows it stands for, so a test can see no control is left out.
 */
export interface KeyRow {
  /** Each key, button or gesture, in order: `['W', 'A', 'S', 'D']`, `['Tab', 'J']`. */
  caps: readonly string[];
  /** What goes between the caps: `or` for either, `then` for one after the other, `+` held together, none for a set. */
  join?: 'or' | 'then' | '+';
  /** How, or where: `hold`, `to the beat`, `at the serving table`. */
  how?: string;
  /** What it does, in a few words. */
  title: string;
  /** The rest, in a sentence or two. */
  detail?: string;
  of?: readonly string[];
}

/** A Settings table: a heading and its rows. */
export interface KeyGroup {
  title: string;
  rows: readonly KeyRow[];
}

const HIDING = `Hidden, you hold your breath for ${CONFIG.HIDE.air} s, then step out to breathe for ${CONFIG.HIDE.breathe} s and slip back in. Move to stay out.`;
const CROUCHED = 'You walk slowly and quietly, a Husk behind you senses you only up close, and crops, fences and the trees hide you from people in the base.';
const EATING = 'Eat at breakfast or supper, once a day, and tomorrow your sprint lasts half as long again. Or take a bowl and talk to someone to give it to them.';
const HOLDING = 'For a step such as picking a crop: each one counts once held long enough. Keep holding and it goes on to the next, until the step is done.';
const BEATING = 'For a step such as digging or hammering: press as the dot on the task panel lights. A press off the beat counts nothing.';
/** BEATING on a touch screen: a tap, not a press (its own sentence, so it has its own translation). */
const BEATING_TOUCH = 'For a step such as digging or hammering: tap as the dot on the task panel lights. A tap off the beat counts nothing.';
const TALKING = 'Time stands still while you talk. Once you have talked with someone, their name shows over their head.';
const MISSIONS = "Your missions are on the journal's Missions tab. The Today card under the clock says what to do now.";
/** The Missions tab's Pin button, on a keyboard and on touch alike. */
const PIN_ROW: KeyRow = { caps: ['Pin'], how: 'on a card', title: 'Pin a mission', detail: 'It stays on screen while you play, with an arrow to its place.' };

/** The keys, grouped as a player looks for them: moving, talking, working, the journal, the missions, the night, the game. */
export const KEY_GROUPS: readonly KeyGroup[] = [
  {
    title: 'Moving',
    rows: [
      { caps: ['W', 'A', 'S', 'D'], title: 'Walk', detail: 'Forward, left, back and right.', of: ['W A S D'] },
      { caps: ['Mouse'], title: 'Look around', of: ['Mouse'] },
      {
        caps: ['Right mouse'], how: 'hold', title: 'Look round at yourself',
        detail: 'In third person you stop, and the camera circles round you. Let go of the button and it swings back behind you.', of: ['Right mouse (hold)'],
      },
      { caps: ['Shift'], how: 'hold', title: 'Sprint', detail: SPRINTING, of: ['Shift (hold)'] },
      { caps: ['Space'], how: 'tap', title: 'Jump', detail: JUMPING, of: ['Space'] },
      { caps: ['C'], title: 'Crouch or stand up', detail: `${CROUCHED} Shift stands you up and sprints.`, of: ['C'] },
      { caps: ['Click'], title: 'Take the mouse into the game', detail: 'Also resumes the game after a pause.', of: ['Click'] },
    ],
  },
  {
    title: 'Talking',
    rows: [
      { caps: ['E'], how: 'facing someone', title: 'Talk', detail: TALKING, of: ['E'] },
      { caps: ['1–4'], how: 'or click', title: 'Pick a reply', of: ['1–4 or click'] },
      { caps: ['Esc'], how: 'in a talk', title: 'Walk away', detail: 'Leave the talk with nothing said.' },
    ],
  },
  {
    title: 'Working',
    rows: [
      { caps: ['E'], title: 'Use what you face', detail: 'Read the duty board and work at your duty. Also carry and set things down, and swing what you hold.', of: ['E'] },
      { caps: ['E'], how: 'hold', title: 'Hold a step', detail: HOLDING, of: ['E (hold)'] },
      { caps: ['E'], how: 'to the beat', title: 'Press in time', detail: BEATING, of: ['E (to the beat)'] },
      { caps: ['E'], how: 'at the serving table', title: 'Eat, or take a bowl', detail: EATING, of: ['E (cookhouse)'] },
    ],
  },
  {
    title: 'Journal and map',
    rows: [
      { caps: ['Tab', 'J'], join: 'or', title: 'Open or close the journal', detail: 'The game keeps running while it is open.', of: ['Tab', 'J'] },
      { caps: ['Q'], title: 'Next journal tab', detail: 'Map, then Schedule, Pages, Code, People, Missions, Log and Endings.', of: ['Q'] },
      { caps: ['M'], title: 'Draw on the map', detail: 'Time stands still while you draw.', of: ['M'] },
      { caps: ['Wheel'], title: 'Zoom the map', detail: 'On the Endings tab, the wheel scrolls the book instead.', of: ['Wheel'] },
      {
        caps: ['↑', '↓'], join: 'or', how: 'in the journal', title: 'Move the mark, or scroll',
        detail: 'They do what the wheel does: on the Missions tab they move the mark from card to card, then scroll on past the last; on the Endings tab they scroll the book.',
        of: ['↑ or ↓'],
      },
      { caps: ['R'], title: 'Centre the map', of: ['R'] },
      { caps: ['Right-drag'], title: 'Move the map', detail: 'This works while you draw on the map. The +, − and Centre buttons beside it work too.', of: ['Right-drag'] },
    ],
  },
  {
    title: 'Missions',
    rows: [
      { caps: ['E'], how: 'at the duty board', title: 'Read the duty board', detail: 'The clock stops while you read. E, Esc or its Close button puts it away.' },
      PIN_ROW,
      { caps: ['Tab'], how: 'then Missions', title: 'See your missions', detail: MISSIONS },
      {
        caps: ['T'], how: 'on the Missions tab', title: 'Pin the marked card',
        detail: 'It stays on screen while you play, with an arrow to its place. The wheel moves the mark from card to card.', of: ['T'],
      },
      { caps: ['E'], how: 'at the Chart House', title: 'Read the Chart House board', detail: 'Esc puts it away.' },
      { caps: ['E'], how: 'at a page', title: 'Take the page' },
      { caps: ['E'], how: 'at the exit panel', title: 'Use the exit panel' },
    ],
  },
  {
    title: 'At night',
    rows: [
      { caps: ['F'], title: 'Lantern on or off', detail: 'At dusk and night only. You see further, and Husks see you from much further.', of: ['F'] },
      { caps: ['E'], how: 'at the vines', title: 'Hide, or step out', detail: HIDING, of: ['E (hidden)'] },
      { caps: ['E'], how: 'at the bedroll', title: 'Sleep', detail: 'Once the Husks have screamed.' },
    ],
  },
  {
    title: 'The delete tool',
    rows: [
      { caps: ['X'], title: TOOL_UI.keys.raise, detail: 'You get it from the box by the Chart House door. You can still walk with it raised.', of: ['X'] },
      { caps: ['Click'], how: 'tool up', title: TOOL_UI.keys.fire, detail: 'One of its twenty shots, and that name is gone for good.', of: ['Click (tool up)'] },
    ],
  },
  {
    title: 'Game',
    rows: [
      { caps: ['Esc'], title: 'Pause', detail: 'Frees the mouse. Also closes the exit panel and the Chart House board.', of: ['Esc'] },
      { caps: ['Space', 'Esc'], join: 'or', how: 'hold', title: 'Skip a short movie', of: ['Space or Esc (hold)'] },
    ],
  },
];

/** The thumbs and the buttons on the glass, grouped as KEY_GROUPS are. */
export const TOUCH_GROUPS: readonly KeyGroup[] = [
  {
    title: 'Moving',
    rows: [
      { caps: ['Left thumb'], title: 'Move', detail: TOUCH_MOVE, of: ['Left thumb'] },
      { caps: ['Right thumb'], title: 'Look around', detail: 'Drag anywhere on the right of the screen.', of: ['Right thumb'] },
      { caps: ['Jump'], how: 'tap', title: 'Jump', detail: JUMPING, of: ['Jump'] },
      { caps: ['Crouch'], title: 'Crouch or stand up', detail: `${CROUCHED} The button then says Stand, and only a tap on it gets you up.`, of: ['Crouch'] },
    ],
  },
  {
    title: 'Talking',
    rows: [
      { caps: ['Use'], how: 'facing someone', title: 'Talk', detail: TALKING, of: ['Use'] },
      { caps: ['Tap a reply'], title: 'Pick a reply', of: ['Tap a reply'] },
      { caps: ['×'], title: 'Walk away', detail: 'Leave the talk with nothing said.', of: ['× (Leave)'] },
    ],
  },
  {
    title: 'Working',
    rows: [
      { caps: ['Use'], title: 'Use what you face', detail: 'Read the duty board and work at your duty. Also carry and set things down, and swing what you hold. The button names what it will do.', of: ['Use'] },
      { caps: ['Use'], how: 'hold', title: 'Hold a step', detail: HOLDING, of: ['Use (hold)'] },
      { caps: ['Use'], how: 'to the beat', title: 'Tap in time', detail: BEATING_TOUCH, of: ['Use (to the beat)'] },
      { caps: ['Use'], how: 'at the serving table', title: 'Eat, or take a bowl', detail: EATING, of: ['Use (cookhouse)'] },
    ],
  },
  {
    title: 'Journal and map',
    rows: [
      { caps: ['Journal'], title: 'Open or close the journal', detail: `${TAB_STRIP} The game keeps running while it is open.`, of: ['Journal'] },
      { caps: ['Mini map'], how: 'tap', title: 'Open the journal on the map', detail: 'The small map in the corner, once you carry a map.', of: ['Tap the mini map'] },
      { caps: ['Pinch', 'drag'], join: 'or', title: 'Zoom and move the map', detail: 'While you draw, move it with two fingers. The +, − and Centre buttons beside the map work too.', of: ['Pinch, drag'] },
    ],
  },
  {
    title: 'Missions',
    rows: [
      { caps: ['Use'], how: 'at the duty board', title: 'Read the duty board', detail: 'The clock stops while you read. Its Close button puts it away.' },
      PIN_ROW,
      { caps: ['Journal'], how: 'then Missions', title: 'See your missions', detail: MISSIONS },
      { caps: ['Use'], how: 'at the Chart House', title: 'Read the Chart House board' },
      { caps: ['Use'], how: 'at a page', title: 'Take the page' },
      { caps: ['Use'], how: 'at the exit panel', title: 'Use the exit panel' },
    ],
  },
  {
    title: 'At night',
    rows: [
      { caps: ['Lantern'], title: 'Lantern on or off', detail: 'At dusk and night only. You see further, and Husks see you from much further.', of: ['Lantern'] },
      { caps: ['Use'], how: 'at the vines', title: 'Hide, or step out', detail: HIDING, of: ['Use (hidden)'] },
      { caps: ['Use'], how: 'at the bedroll', title: 'Sleep', detail: 'Once the Husks have screamed.' },
    ],
  },
  {
    title: 'The delete tool',
    rows: [
      {
        caps: [TOOL_UI.raise.touch, TOOL_UI.lower.touch], join: 'or', title: TOOL_UI.keys.raise,
        detail: 'You get it from the box by the Chart House door. The button sits above Crouch, and you can still walk with the tool raised.',
        of: [`${TOOL_UI.raise.touch} / ${TOOL_UI.lower.touch}`],
      },
      {
        caps: [TOOL_UI.fire.touch], how: 'tool up', title: TOOL_UI.keys.fire,
        detail: "One of its twenty shots, and that name is gone for good. It takes Crouch's place while the tool is up, and Crouch and Lantern are put away.",
        of: [TOOL_UI.fire.touch],
      },
    ],
  },
  {
    title: 'Game',
    rows: [
      { caps: ['Pause'], title: 'Pause', detail: 'Tap the screen to resume.', of: ['Pause'] },
      { caps: ['Skip'], how: 'hold', title: 'Skip a short movie', of: ['Skip (hold)'] },
    ],
  },
];

/**
 * A flat list as a Settings table: each control's keys split into caps (`Done / M / Esc`, `Close, E or Esc`, `Alt+1`), a
 * bracketed word as its how (`Clear (tap twice)`), and its words cut at the first `: ` or `. ` into title and detail.
 */
export function groupOf(title: string, list: readonly Control[]): KeyGroup {
  return {
    title,
    rows: list.map((c): KeyRow => {
      const how = /\(([^)]+)\)\s*$/.exec(c.keys)?.[1];
      const keys = c.keys.replace(/\s*\([^)]+\)\s*$/, '');
      const plus = /^[A-Za-z]+\+./.test(keys);
      const caps = plus ? keys.split('+') : keys.split(/\s*(?:\/|,|\bor\b)\s*/).filter(Boolean);
      // The words in the language on now, cut where a translation cuts them too (a full-width colon or stop).
      const action = tr(c.action);
      const cut = /[:.] |[：。](?=.)/.exec(action);
      const title = cut ? action.slice(0, cut.index) : action;
      const rest = cut ? action.slice(cut.index + cut[0].length) : '';
      const detail = rest && `${rest[0]!.toUpperCase()}${rest.slice(1)}${/[.!?。！？]$/.test(rest) ? '' : punct().stop}`;
      return {
        caps, title: `${title[0].toUpperCase()}${title.slice(1)}`, of: [c.keys],
        ...(caps.length > 1 ? { join: plus ? '+' : 'or' } : {}), ...(how ? { how: tr(how) } : {}), ...(detail ? { detail } : {}),
      };
    }),
  };
}

/** How a cap is drawn: a key on the keyboard, a button on the screen, or a hand's movement (a mouse, a thumb, a tap). */
export function capKind(cap: string): 'key' | 'button' | 'gesture' {
  if (/^([A-Z0-9]|F\d{1,2}|1–4|A–Z|↑|↓|Esc|Tab|Shift|Space|Alt|Enter|Backspace)$/.test(cap)) return 'key';
  if (/^(Mouse|Right mouse|Wheel|Click|Right-drag|Left thumb|Right thumb|Pinch|drag|Drag|Tap a reply|Click a glyph|Tap a glyph|Tap a letter|Mini map)$/.test(cap)) return 'gesture';
  return 'button';
}

/** The ?debug=1 keys, as the debug overlay registers them. The digits pick replies, so the time keys need Alt (C6). */
export const DEBUG_CONTROLS = {
  'Alt+1': 'time x1',
  'Alt+2': 'time x10',
  'Alt+3': 'time x60',
  N: 'next wall wave',
  'Alt+D': 'next dawn',
  B: 'next wayfinders back: the music speeds up',
  P: 'grant all pages',
  O: 'open the sealed door',
  'Alt+R': 'reveal pages, exit, vaults',
  'Alt+M': 'reveal the journal map',
  G: 'god mode',
  'Alt+P': 'everyone stays in the base',
  H: 'spawn a Husk',
  K: 'play a Husk scream 6 m ahead',
  'Alt+V': 'mute sound',
  'Alt+T': 'pass the wayfinder trial',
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

import { expect, test } from 'vitest';
import { musicPlays, titleSoundAct, type TitleEvent, type TitleSound } from '../../src/audio/titleAudio';
import { source } from '../dev/mainPages';

// The title's sound rules, as main.ts wires them (ruling R45: review I2, M1, M3 and M5, deferred ledger line 134): what
// a hidden or shown page, the title coming back from a run, and a press, key or tap do to the sound's context.

/** The title up in a shown page, the music on and the graph built: each test changes what it is about. */
const up: TitleSound = { title: true, visible: true, music: true, unlocked: true };
const EVENTS: readonly TitleEvent[] = ['visibility', 'title', 'gesture'];

test('M3: the music the director plays is Music on with its volume above 0', () => {
  expect(musicPlays({ musicOn: true, music: 0.5 })).toBe(true);
  expect(musicPlays({ musicOn: true, music: 0.05 })).toBe(true);
  expect(musicPlays({ musicOn: true, music: 0 })).toBe(false); // at 0 nothing is fetched, decoded or held
  expect(musicPlays({ musicOn: false, music: 0.5 })).toBe(false);
  expect(musicPlays({ musicOn: false, music: 0 })).toBe(false);
});

test('I2: on the title a hidden page suspends the sound, music on or off, and a shown one resumes it', () => {
  expect(titleSoundAct('visibility', { ...up, visible: false })).toBe('suspend');
  expect(titleSoundAct('visibility', { ...up, visible: false, music: false })).toBe('suspend');
  expect(titleSoundAct('visibility', up)).toBe('resume');
  // Before the first tap there is no graph to resume: the tap unlocks it.
  expect(titleSoundAct('visibility', { ...up, unlocked: false })).toBe('none');
});

test('I2: a run, or no title (the end screen), keeps its own pause rules: the title rules do nothing', () => {
  for (const event of EVENTS) {
    for (const visible of [true, false]) {
      expect(titleSoundAct(event, { ...up, title: false, visible }), `${event} ${visible}`).toBe('none');
    }
  }
});

test('M1: the title coming back resumes the sound a run\'s pause left suspended (Pause, then Quit), if the graph is built and the page shown', () => {
  expect(titleSoundAct('title', up)).toBe('resume');
  expect(titleSoundAct('title', { ...up, unlocked: false })).toBe('none'); // the page's first title, before any tap
  expect(titleSoundAct('title', { ...up, visible: false })).toBe('suspend'); // as a hidden title would be
});

test('M5: with the music off, or at volume 0, the title wakes nothing: no tap unlocks, and neither a shown page nor the title coming back resumes', () => {
  const off = { ...up, music: false };
  expect(titleSoundAct('gesture', off)).toBe('none');
  expect(titleSoundAct('gesture', { ...off, unlocked: false })).toBe('none');
  expect(titleSoundAct('visibility', off)).toBe('none');
  expect(titleSoundAct('title', off)).toBe('none');
});

test('M5: with the music on, a tap on the title unlocks the sound, built or not (later taps resume an interrupted context)', () => {
  expect(titleSoundAct('gesture', { ...up, unlocked: false })).toBe('unlock');
  expect(titleSoundAct('gesture', up)).toBe('unlock');
  // Music turned on in the title's own Settings: the next tap wakes it.
  const settings = { musicOn: false, music: 0.5 };
  expect(titleSoundAct('gesture', { ...up, unlocked: false, music: musicPlays(settings) })).toBe('none');
  settings.musicOn = true;
  expect(titleSoundAct('gesture', { ...up, unlocked: false, music: musicPlays(settings) })).toBe('unlock');
});

test('every case answers, and only a shown title with the music on and a gesture ever unlocks', () => {
  for (const event of EVENTS) {
    for (const title of [true, false]) {
      for (const visible of [true, false]) {
        for (const music of [true, false]) {
          for (const unlocked of [true, false]) {
            const act = titleSoundAct(event, { title, visible, music, unlocked });
            expect(['suspend', 'resume', 'unlock', 'none']).toContain(act);
            if (act === 'unlock') expect({ event, title, visible, music }).toEqual({ event: 'gesture', title: true, visible: true, music: true });
            if (act === 'resume') expect({ title, visible, music, unlocked }).toEqual({ title: true, visible: true, music: true, unlocked: true });
            if (act === 'suspend') expect({ title, visible, gesture: event === 'gesture' }).toEqual({ title: true, visible: false, gesture: false });
          }
        }
      }
    }
  }
});

test("main.ts wires the rules: one visibilitychange listener for the page, the title's return, the gestures, and the director's on as musicPlays", () => {
  const main = source('main.ts');
  // Once for the page, at its top level (not once per title open), on the page's state as it stands.
  expect(main.match(/^document\.addEventListener\('visibilitychange', \(\) => titleSound\('visibility'\)\);$/gm)).toHaveLength(1);
  expect(main).toMatch(/title: title\.isOpen && game === null, visible: !document\.hidden, music: musicPlays\(settings\), unlocked: audio\.ready,/);
  // M1: the title's return, once it shows and its run is closed.
  const toTitle = main.slice(main.indexOf('function toTitle(): void {'), main.indexOf('\n}\n', main.indexOf('function toTitle(): void {')));
  expect(toTitle.indexOf("titleSound('title');")).toBeGreaterThan(toTitle.indexOf('title.show('));
  expect(toTitle.indexOf('title.show(')).toBeGreaterThan(toTitle.indexOf('closeRun();'));
  // M5: a gesture goes through the rules, and never while the graphics test measures.
  expect(main).toMatch(/function unlockOnTitle\(\): void \{\n  if \(flow\.testing === null\) titleSound\('gesture'\);\n\}/);
  expect(main).not.toMatch(/title\.isOpen && flow\.testing === null\) audio\.unlock\(\)/);
  // M3: every setEnabled from the settings asks musicPlays (the bench's own off-then-on aside).
  const fromSettings = main.split('\n').filter((l) => /music\.setEnabled\((?!false\)|true\))/.test(l));
  expect(fromSettings).toHaveLength(2);
  for (const l of fromSettings) expect(l).toMatch(/music\.setEnabled\(musicPlays\((settings|s)\)\)/);
});

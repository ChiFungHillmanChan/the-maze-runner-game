import { describe, expect, test } from 'vitest';
import type { EndingsBook } from '../../src/story/book';
import { BOOK_IDS, SCENE_IDS } from '../../src/story/ids';
import { MOVIE_CAP, MOVIE_IDS, catchSite, movieOf, movieSite, playsMovie } from '../../src/story/movies';
import { SCENES } from '../../src/story/scenes';
import { ENDING_CARD_SCENES } from '../../src/story/scenes/endingCards';
import { ENDINGS_DEV_SCENES } from '../../src/story/scenes/endingsDev';
import { ENDINGS_STAY_SCENES } from '../../src/story/scenes/endingsStay';
import { ENDINGS_A_SCENES } from '../../src/story/scenes/endingsA';
import { S5 } from '../../src/story/script/s5';

// The endings' scenes (beta stage 01): which scene is whose, whether it plays, and where it is filmed. Each is a
// placeholder card scene until the stage that builds its ending gives it its own.

describe('which scene, and whether it plays', () => {
  test('ending id has end.<id>: the twenty and the egg, each a scene', () => {
    expect(movieOf('ship')).toBe('end.ship');
    expect(BOOK_IDS.map(movieOf)).toEqual([...MOVIE_IDS]);
    for (const id of MOVIE_IDS) expect(SCENE_IDS, id).toContain(id);
  });

  test('a scene plays only while its ending is not in the book', () => {
    expect(playsMovie('ship', {})).toBe(true);
    expect(playsMovie('ship', { ship: { firstDay: 4, times: 1 } })).toBe(false);
    const other: EndingsBook = { crash: { firstDay: 2, times: 3 } };
    expect(playsMovie('ship', other)).toBe(true);
  });

  test('NG-2: a scene plays while its ending still owes it: reached, and the scene cut off before its end', () => {
    expect(playsMovie('all', { all: { firstDay: 9, times: 1, movieOwed: true } })).toBe(true);
    expect(playsMovie('all', { all: { firstDay: 9, times: 3, movieOwed: true } })).toBe(true);
    expect(playsMovie('all', { all: { firstDay: 9, times: 1 } })).toBe(false);
  });
});

/** The endings whose own scenes have replaced their placeholders (beta stage 11: Up, Down and Out; stage 12: Stay, Dev and the egg). */
const BUILT = new Map([...ENDINGS_A_SCENES, ...ENDINGS_STAY_SCENES, ...ENDINGS_DEV_SCENES].map((s) => [s.id, s]));

describe('the placeholder card scenes', () => {
  test("every ending's is registered (or replaced by its own), letterboxed, under the cap, and ends black", () => {
    expect(ENDING_CARD_SCENES.map((s) => s.id)).toEqual([...MOVIE_IDS]);
    for (const s of ENDING_CARD_SCENES) {
      expect(SCENES[s.id], s.id).toBe(BUILT.get(s.id) ?? s);
      expect(s.letterbox, s.id).toBe(true);
      expect(s.length, s.id).toBeLessThanOrEqual(MOVIE_CAP);
      const fade = s.cues.find((c) => c.kind === 'fade');
      expect(fade && fade.kind === 'fade' && fade.to, s.id).toBe(1);
      expect(fade!.t + (fade!.kind === 'fade' ? fade!.over : 0), s.id).toBeCloseTo(s.length, 9);
    }
  });

  test("the card is the script's card line, and the lines said are the script's with no direction, the dev's", () => {
    for (const s of ENDING_CARD_SCENES) {
      const id = s.id.slice('end.'.length) as (typeof BOOK_IDS)[number];
      const card = s.cues.find((c) => c.kind === 'card');
      expect(card && card.kind === 'card' ? card.text : null, s.id).toBe(S5[id].card);
      const said = S5[id].lines.filter((l) => l.note === undefined).map((l) => l.text.replace(/\{p2?\}/g, ' ').replace(/\s+/g, ' ').trim());
      expect(s.lines.map((l) => l.text), s.id).toEqual(said);
      for (const l of s.lines) expect(l.who, s.id).toBeNull();
    }
    expect(ENDING_CARD_SCENES.find((s) => s.id === 'end.ship')!.lines.map((l) => l.text)).toEqual(['Test complete. Everything passed.', '…Thanks, bot.']);
    expect(ENDING_CARD_SCENES.find((s) => s.id === 'end.out')!.lines).toEqual([]);
  });
});

describe('movieSite and catchSite', () => {
  test("a scene is filmed at the cue's site, or at the player with none", () => {
    expect(movieSite('ship')).toEqual({});
    const S = { x: 4, z: -7, yaw: 0.5 };
    expect(movieSite('double', { site: S })).toEqual({ site: S });
  });

  test('the catching Husk, facing the player; with none, the player where they stand', () => {
    const site = catchSite({ x: 0, z: 0, yaw: 1 }, { x: 3, z: 4 }).site!;
    expect(site.x).toBe(3);
    expect(site.z).toBe(4);
    expect(site.yaw).toBeCloseTo(Math.atan2(-3, 4), 9);
    // Forward is (sin yaw, -cos yaw): from the Husk, it points at the player.
    expect(Math.sin(site.yaw)).toBeCloseTo(-3 / 5, 9);
    expect(-Math.cos(site.yaw)).toBeCloseTo(-4 / 5, 9);
    expect(catchSite({ x: 0, z: 0, yaw: 1 }, null)).toEqual({ site: { x: 0, z: 0, yaw: 1 } });
  });
});

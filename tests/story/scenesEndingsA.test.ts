import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { CONFIG } from '../../src/config';
import { BASE_SOLIDS } from '../../src/core/baseLayout';
import { createWorld } from '../../src/core/world';
import { HOLD_MAX, HOLD_MIN, LINE_GAP } from '../../src/game/devVoice';
import { placeSpot, type Spot } from '../../src/people/places';
import type { SceneSite } from '../../src/story/beat';
import { DEV_HOLD, devSpan, scriptTexts } from '../../src/story/endingFx';
import { BOARD_SPOT, CUT_BED, FIRE_SPOT, LET_GO, ROOM_BED, endingAnchors } from '../../src/story/endingAnchors';
import { exitSites } from '../../src/story/exitStand';
import { greySite } from '../../src/story/grey';
import { BOOK_IDS, type BookId } from '../../src/story/ids';
import { lineTemplate } from '../../src/story/devLines';
import { MOVIE_IDS, movieOf, movieSite, movieTake } from '../../src/story/movies';
import { checkScene, sceneFrame, type AnchorCtx, type Scene, type SceneCue } from '../../src/story/scene';
import { SCENES } from '../../src/story/scenes';
import { ENDINGS_A_SCENES } from '../../src/story/scenes/endingsA';
import { S5 } from '../../src/story/script/s5';
import { BURROW_ORIGIN, BURROW_WALL_H, burrowBoxes, isBelow } from '../../src/story/burrow';

// Beta stage 11: the Up, Down and Out endings' own scenes (story/scenes/endingsA), over their placeholders. Each says
// its S5 lines word for word as the dev's typed lines, closes on its card as it is, ends black, fits the sites the run
// gives it, and turns on the special screens §17.10 names.

const ELEVEN = ['nowall', 'sunset', 'crash', 'write', 'swap', 'double', 'bin', 'out', 'stay', 'first', 'white'] as const satisfies readonly BookId[];
const byId = (id: string): Scene => ENDINGS_A_SCENES.find((s) => s.id === id)!;
const cues = <K extends SceneCue['kind']>(s: Scene, kind: K): (SceneCue & { kind: K })[] => s.cues.filter((c): c is SceneCue & { kind: K } => c.kind === kind);
/** Which of an ending's S5 lines each scene says, in order. */
const SAYS: Record<string, number[]> = {
  'nowall.morning': [0, 1], 'end.nowall': [2], 'end.sunset': [0], 'end.crash': [0], 'end.write': [0, 1], 'end.swap': [0, 1], 'end.double': [0],
  'end.bin': [0], 'end.out': [], 'end.stay': [], 'end.first': [], 'end.white': [0], 'end.white.go': [1],
};
const endingOf = (s: Scene): BookId => (s.id === 'nowall.morning' ? 'nowall' : (s.id.split('.')[1] as BookId));

const world = createWorld(1);
const P: Spot = { x: 4, z: 7, yaw: 0 };
const RUN = { player: P, lift: 0, exit: exitSites(world.exit), people: ['rook', 'mara', 'pell', 'kit'] as const };
const GREY: Record<string, SceneSite> = { 'end.out': greySite('out'), 'end.stay': greySite('stay'), 'end.first': greySite('first') };
const anchors = (s: Scene): AnchorCtx => ({
  player: P, npc: () => P, place: (p, slot) => placeSpot(p, slot),
  site: movieSite(endingOf(s), GREY[s.id], { ...RUN, people: [...RUN.people] }),
});
const inSolid = (x: number, z: number, clear = 0): boolean =>
  BASE_SOLIDS.some((b) => x >= b.minX - clear && x <= b.maxX + clear && z >= b.minZ - clear && z <= b.maxZ + clear);

describe('the scenes, over the placeholders', () => {
  test('each of the eleven has its own scene under end.<id>, registered over its placeholder; and two more', () => {
    expect(ENDINGS_A_SCENES.map((s) => s.id)).toEqual([
      'nowall.morning', 'end.nowall', 'end.sunset', 'end.crash', 'end.write', 'end.swap', 'end.double', 'end.bin', 'end.out', 'end.stay', 'end.first',
      'end.white', 'end.white.go',
    ]);
    for (const s of ENDINGS_A_SCENES) expect(SCENES[s.id], s.id).toBe(s);
    for (const id of ELEVEN) expect(MOVIE_IDS).toContain(movieOf(id));
  });

  test("White's take: the door tool's is end.white, \"Let me go\"'s end.white.go; every other ending its own", () => {
    expect(movieTake('white')).toBe('end.white');
    expect(movieTake('white', LET_GO)).toBe('end.white.go');
    for (const id of BOOK_IDS) if (id !== 'white') expect(movieTake(id, LET_GO)).toBe(movieOf(id));
  });

  test('every ending scene ends on its card, as S5 has it, and a fade to black at its very end; none runs past 25 s', () => {
    for (const s of ENDINGS_A_SCENES) {
      expect(s.length, s.id).toBeLessThanOrEqual(25);
      if (s.id === 'nowall.morning') continue;
      const [card] = cues(s, 'card'), fade = cues(s, 'fade').at(-1)!;
      expect(card!.text, s.id).toBe(S5[endingOf(s)].card);
      expect(fade.to, s.id).toBe(1);
      expect(fade.t + fade.over, s.id).toBeCloseTo(s.length, 9);
      expect(card!.t + card!.for, s.id).toBeCloseTo(fade.t, 9);
    }
  });

  test("No Walls' morning hands back to the flat day: no card, no black, its last camera at your eye", () => {
    const s = byId('nowall.morning');
    expect(cues(s, 'card')).toEqual([]);
    expect(cues(s, 'fade')).toEqual([]);
    expect(checkScene(s, [{ anchors: anchors(s), blocked: () => false }])).toEqual([]);
  });
});

describe("the dev's lines", () => {
  test("each scene's lines are S5's word for word, typed by the dev (never subtitles), in order, with ids end.<id>.<n>", () => {
    for (const s of ENDINGS_A_SCENES) {
      const id = endingOf(s);
      expect(s.lines, s.id).toEqual([]);
      const said = cues(s, 'dev');
      expect(said.map((c) => c.id), s.id).toEqual(SAYS[s.id]!.map((n) => `end.${id}.${n}`));
      expect(said.map((c) => c.text), s.id).toEqual(SAYS[s.id]!.map((n) => S5[id].lines[n]!.text));
      for (const c of said) expect(lineTemplate(c.id, 'b'), c.id).toBe(c.text); // the Log tab reads it back
    }
  });

  test("every line of the eleven is said somewhere: in its scene, or Not Responding's second at the next dusk (beats/endingsA)", () => {
    for (const id of ELEVEN) {
      const n = S5[id].lines.length;
      const said = ENDINGS_A_SCENES.filter((s) => endingOf(s) === id).flatMap((s) => SAYS[s.id]!);
      const missing = Array.from({ length: n }, (_, i) => i).filter((i) => !said.includes(i));
      expect(missing, id).toEqual(id === 'crash' ? [1] : []);
    }
  });

  test('each line has room to be typed and read before the next and before the card', () => {
    for (const s of ENDINGS_A_SCENES) {
      const said = cues(s, 'dev'), card = cues(s, 'card')[0];
      said.forEach((c, i) => {
        const next = said[i + 1]?.t ?? card?.t ?? s.length;
        expect(c.t + devSpan(c.text), `${s.id} ${c.id}`).toBeLessThanOrEqual(next + 1e-9);
      });
    }
  });

  test("devSpan times a line as the dev's voice does (game/devVoice's hold and gap)", () => {
    expect(DEV_HOLD.min).toBe(HOLD_MIN);
    expect(DEV_HOLD.max).toBe(HOLD_MAX);
    expect(DEV_HOLD.gap).toBe(LINE_GAP);
    const source = readFileSync(new URL('../../src/game/devVoice.ts', import.meta.url), 'utf8');
    expect(source).toContain(`const HOLD_PER_CHAR = ${DEV_HOLD.perChar};`);
  });
});

describe('the special screens (§17.10)', () => {
  const fxOf = (id: string): string[] => cues(byId(id), 'fx').map((c) => `${c.t.toFixed(2)} ${c.fx} ${c.state}`);

  test('Not Responding: the play frame freezes at once (no bars), one buffer repeats, then black and its white text', () => {
    const s = byId('end.crash');
    expect(s.letterbox).toBe(false);
    expect(fxOf('end.crash')).toEqual(['0.00 freeze on', '0.00 stuck on', '2.60 stuck off', '2.60 crash on']);
    expect(scriptTexts('crash.text')).toEqual(['Level_01 is not responding.']);
  });

  test("Sunset: the photo mode's camera icon; The First Game: its credits and its tune; White: the white", () => {
    expect(fxOf('end.sunset')).toEqual(['2.20 camera on']);
    expect(fxOf('end.first')).toEqual(['1.20 credits on', '1.20 tune on']);
    expect(scriptTexts('first.credits')).toEqual(['MAZE!!', 'Made by mzkid99', 'Thanks for playing!', '(c) 2009']);
    expect(fxOf('end.white')).toEqual(['1.00 white on']);
    expect(fxOf('end.white.go')).toEqual(['1.00 white on']);
  });

  test("Recycle Bin: the bar and the beds over the same run; Stand-In's and Off the Map's board slips; Swap's monitor", () => {
    const bin = cues(byId('end.bin'), 'fx');
    expect(bin.map((c) => [c.fx, c.state, c.over])).toEqual([['bar', 'on', 12], ['beds', 'on', 12]]);
    expect(fxOf('end.double')).toEqual(['0.80 slip double', '5.40 slip off']);
    expect(fxOf('end.out')).toEqual(['8.00 slip out', '14.00 slip off']);
    expect(fxOf('end.swap')).toEqual(['2.00 monitor on']);
  });

  test("No Walls: the walls down from the restore's start, then rising out of the floor before the card", () => {
    const w = cues(byId('end.nowall'), 'fx'), card = cues(byId('end.nowall'), 'card')[0]!;
    expect(w.map((c) => [c.fx, c.state])).toEqual([['walls', 'down'], ['walls', 'rise']]);
    expect(w[0]!.t).toBe(0);
    expect(w[1]!.t + w[1]!.over!).toBeLessThanOrEqual(card.t);
  });
});

describe('where they are filmed', () => {
  test('the run lays the anchors under the cue: you (raised on a top), the fire, the board, the beds, the door, the crowd', () => {
    const site = endingAnchors({ ...RUN, people: [...RUN.people], lift: 32 });
    expect(site.site).toEqual({ ...P, y: 32 });
    expect(site.campfire).toEqual(FIRE_SPOT);
    expect(site.board).toEqual(BOARD_SPOT);
    expect(site.room).toEqual(ROOM_BED);
    expect(site.bed).toEqual(CUT_BED);
    expect(site.exit).toEqual(exitSites(world.exit).exit);
    expect(site.crowd).toEqual([...RUN.people]);
    // The cue's own site wins: the grey zone's, a catch's.
    expect(movieSite('out', greySite('out'), RUN).site).toEqual(greySite('out').site);
    expect(movieSite('ship')).toEqual({});
  });

  test('a raised site lifts every height measured from it (Sunset on its top)', () => {
    const s = byId('end.sunset'), a = anchors(s), up: AnchorCtx = { ...a, site: { ...a.site, site: { ...P, y: 32 } } };
    expect(sceneFrame(s, 0, up).cam.y - sceneFrame(s, 0, a).cam.y).toBeCloseTo(32, 9);
  });

  test('checkScene finds no fault in any of them, and none films from inside the base', () => {
    for (const s of ENDINGS_A_SCENES) {
      const a = anchors(s);
      expect(checkScene(s, [{ anchors: a, blocked: inSolid }]), s.id).toEqual([]);
      for (let t = 0; t <= s.length; t += 0.25) {
        const f = sceneFrame(s, t, a);
        expect(inSolid(f.cam.x, f.cam.z, 0.2), `${s.id} at ${t}`).toBe(false);
        if (f.third) expect(inSolid(f.third.x, f.third.z, 0.2), `${s.id}'s third at ${t}`).toBe(false);
      }
    }
  });

  // Beta 15c: Stand-In's cut to NPC_10's bed filmed from 1.6 m behind its pillow, inside the cave's wall; and reached
  // above (caught by your own Husk, NPC_10's touch), the cave is no beat's to draw, so the bed's frame was a sleeper in
  // the dark with no cave and no bed.
  test("no camera below films from inside the cave's walls or roof; Stand-In's cut draws the cave and NPC_10's bed under you, though you were caught above", () => {
    for (const s of ENDINGS_A_SCENES) {
      const a = anchors(s);
      for (let t = 0; t <= s.length; t += 0.1) {
        const { cam } = sceneFrame(s, t, a);
        if (!isBelow(cam.x, cam.z)) continue;
        const inWall = burrowBoxes(cam.x, cam.z).some((b) => cam.x > b.minX - 0.2 && cam.x < b.maxX + 0.2 && cam.z > b.minZ - 0.2 && cam.z < b.maxZ + 0.2);
        expect(inWall, `${s.id} at ${t.toFixed(1)}`).toBe(false);
        expect(cam.y, `${s.id} at ${t.toFixed(1)}`).toBeLessThan(BURROW_WALL_H - 0.3);
      }
    }
    const d = byId('end.double'), a = anchors(d), f = sceneFrame(d, 12, a);
    expect(isBelow(a.site.site!.x, a.site.site!.z)).toBe(false); // caught above
    expect(isBelow(f.cam.x, f.cam.z)).toBe(true);
    const prop = (id: string) => f.props.find((p) => p.id === id);
    expect({ x: prop('burrow')!.x, z: prop('burrow')!.z }).toEqual({ x: BURROW_ORIGIN.x, z: BURROW_ORIGIN.z });
    for (const id of ['bed', 'sleeper']) expect({ x: prop(id)!.x, z: prop(id)!.z }, id).toEqual({ x: CUT_BED.x, z: CUT_BED.z });
    expect(prop('bed')!.state).toBe('made');
    for (const id of ['burrow', 'bed', 'sleeper']) expect(sceneFrame(d, 9.5, a).props.some((p) => p.id === id), id).toBe(false); // not before the cut
  });

  // Beta 15c: two freezes, two meanings. Not Responding's `fx freeze` holds the frame (Game draws nothing new);
  // Shelved's `screen freeze` holds the people (lastNights: peopleSystem.frozen) while you move on. No scene asks both.
  test("no scene asks both freezes: the frame held (fx) and the people held (screen)", () => {
    const both: string[] = [], frame: string[] = [], people: string[] = [];
    for (const s of Object.values(SCENES)) {
      if (!s) continue;
      const f = s.cues.some((c) => c.kind === 'fx' && c.fx === 'freeze'), p = s.cues.some((c) => c.kind === 'screen' && c.id === 'freeze');
      if (f) frame.push(s.id);
      if (p) people.push(s.id);
      if (f && p) both.push(s.id);
    }
    expect(both).toEqual([]);
    expect(frame).toEqual(['end.crash']);
    expect(people).toEqual(['end.axed']);
  });

  test('both views: Write Yourself and Swap show your body in third person; the rest are filmed as written', () => {
    for (const s of ENDINGS_A_SCENES) expect(s.third !== undefined, s.id).toBe(s.id === 'end.write' || s.id === 'end.swap');
    const w = byId('end.write'), a = anchors(w);
    // You walk out of the door onto the grass, and turn to look back.
    const start = sceneFrame(w, 0, a).you!, out = sceneFrame(w, w.length, a).you!;
    const door = a.site.exit!, grass = a.site.beyond!;
    expect(Math.hypot(start.x - door.x, start.z - door.z)).toBeLessThan(3);
    expect(Math.hypot(out.x - grass.x, out.z - grass.z)).toBeLessThan(1.5);
  });

  test("Write Yourself's cameras start clear of a closed rear wall and stay behind the walker until the reverse shot", () => {
    const s = byId('end.write'), a = anchors(s), door = a.site.exit!;
    const forward = (p: { x: number; z: number }) =>
      (p.x - door.x) * Math.sin(door.yaw) - (p.z - door.z) * Math.cos(door.yaw);
    const cut = s.camera.find((key) => key.cut)!.t;
    for (let t = 0; t < cut; t += 0.1) {
      const { cam, third, you } = sceneFrame(s, t, a);
      for (const eye of [cam, third!]) expect(forward(eye)).toBeGreaterThan(-CONFIG.CELL + CONFIG.WALL_T / 2 + 0.1);
      expect(forward(third!)).toBeLessThan(forward(you!) - 1);
    }
  });
});

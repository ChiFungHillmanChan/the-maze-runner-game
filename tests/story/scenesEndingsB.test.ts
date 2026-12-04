import { describe, expect, test } from 'vitest';
import { ROOM_WAKE } from '../../src/core/baseLayout';
import { createWorld } from '../../src/core/world';
import { placeSpot, type Spot } from '../../src/people/places';
import { ROSTER_START, newRoster } from '../../src/people/roster';
import { B_ENDINGS, crowdFor, endingSite, presentNamed } from '../../src/story/endingSites';
import { isVariantTag } from '../../src/story/endingVariants';
import { movieOf } from '../../src/story/movies';
import { checkScene, sceneFrame, type AnchorCtx, type Scene, type SceneProbe } from '../../src/story/scene';
import { SCENES } from '../../src/story/scenes';
import { ENDINGS_DEV_SCENES } from '../../src/story/scenes/endingsDev';
import { ENDINGS_STAY_SCENES } from '../../src/story/scenes/endingsStay';
import { S5 } from '../../src/story/script/s5';
import { isScreenId } from '../../src/ui/endingScreens';

// Beta stage 12's scenes: the Stay and Dev endings and the egg. Each is checked against the site its ending is handed
// (story/endingSites) in the worlds of three seeds: never the player's spot, never a person's.

const BUILT: readonly Scene[] = [...ENDINGS_STAY_SCENES, ...ENDINGS_DEV_SCENES];
/** A scene's own length cap: long enough to tell it, short enough to sit through again on a replay of the book. */
const CAP = 30;

const anchorsOf = (seed: number, cut: readonly string[] = []): AnchorCtx => {
  const r = newRoster();
  for (const id of cut) {
    r.cuts.push({ id: id as never, day: 6, how: 'board' });
    r.slots = r.slots.map((s) => (s.who === id ? { ...s, who: null } : s));
  }
  return {
    get player(): Spot {
      throw new Error("the scene reads the player's spot");
    },
    npc: (id) => {
      throw new Error(`the scene reads ${id}'s spot`);
    },
    place: (p, slot) => placeSpot(p, slot),
    site: endingSite('all', createWorld(seed), r),
  };
};
const PROBES: SceneProbe[] = [1, 7, 42].map((seed) => ({ anchors: anchorsOf(seed), blocked: () => false }));

describe('the Stay and Dev scenes', () => {
  test('one each for the ten endings, registered in place of the placeholders', () => {
    expect(BUILT.map((s) => s.id).sort()).toEqual(B_ENDINGS.map(movieOf).sort());
    for (const s of BUILT) expect(SCENES[s.id], s.id).toBe(s);
  });

  test('every one passes the scene check on three worlds, under the cap, letterboxed but Too Soon and No Response, and ends black', () => {
    for (const s of BUILT) {
      expect(checkScene(s, PROBES), s.id).toEqual([]);
      expect(s.length, s.id).toBeLessThanOrEqual(CAP);
      expect(s.letterbox, s.id).toBe(!['end.scare', 'end.idle'].includes(s.id));
      const last = sceneFrame(s, s.length, PROBES[0].anchors);
      expect(last.fade, s.id).toBe(1);
      expect(s.third, s.id).toBeDefined(); // you are in every shot of third person
    }
  });

  test("the dev's lines are S5's, in their order, each id'd end.<ending>.<index>; a tag is one the variants know", () => {
    for (const s of BUILT) {
      const id = s.id.slice('end.'.length) as keyof typeof S5;
      const said = s.cues.filter((c) => c.kind === 'dev');
      expect(said.length, s.id).toBe(S5[id].lines.length);
      for (const c of said) {
        const i = Number(c.id.split('.')[2]);
        expect(c.id, s.id).toBe(`end.${id}.${i}`);
        expect(c.text, c.id).toBe(S5[id].lines[i]!.text);
        if (c.only !== undefined) expect(isVariantTag(c.only), c.id).toBe(true);
      }
      expect(s.lines, s.id).toEqual([]); // nobody narrates, and none of these has a person's line
    }
    const ship = SCENES['end.ship']!.cues.filter((c) => c.kind === 'dev').map((c) => [c.id, c.only]);
    expect(ship.sort()).toEqual([['end.ship.0', 'clean'], ['end.ship.1', 'bot'], ['end.ship.2', 'notclean'], ['end.ship.3', 'knows']]);
    expect(SCENES['end.coop']!.cues.find((c) => c.kind === 'dev' && c.id === 'end.coop.2')).toMatchObject({ only: 'first' });
  });

  test('the special screens each names are screens there are; the ones each ending is known by are in its scene', () => {
    const screens = (id: string): string[] => SCENES[movieOf(id as never)]!.cues.flatMap((c) => (c.kind === 'screen' && c.state !== 'off' ? [`${c.id}:${c.state}`] : []));
    for (const s of BUILT) for (const c of s.cues) if (c.kind === 'screen' && c.id !== 'freeze') expect(isScreenId(c.id), `${s.id} ${c.id}`).toBe(true);
    expect(screens('ship')).toEqual(['slip:ship', 'title:on']);
    expect(screens('all')).toEqual(['slip:all']);
    expect(screens('strike')).toEqual(['error:on']);
    expect(screens('clear')).toEqual(['roster:on', 'slip:clear']);
    expect(screens('idle')).toEqual(['flicker:on']);
    expect(screens('axed')).toEqual(['freeze:on', 'folder:on']);
    expect(screens('scare')).toEqual(['rows:on', 'uninstall:on']);
    expect(screens('late')).toEqual(['dust:on']);
  });

  test("Release's nine pose behind you, the cut one missing; Everyone's crowd is everyone back; Co-Developer's only the ten", () => {
    const cut = anchorsOf(1, ['pell']);
    const ship = SCENES['end.ship']!;
    const r = newRoster();
    r.cuts.push({ id: 'pell', day: 6, how: 'board' });
    r.slots = r.slots.map((s) => (s.who === 'pell' ? { ...s, who: null } : s));
    const site = endingSite('ship', createWorld(1), r);
    expect(site.gone).toEqual(['pell']);
    const actors = sceneFrame(ship, 10, { player: cut.place('cage', 0), npc: cut.npc, place: cut.place, site }).actors.map((a) => a.who);
    expect(actors.sort()).toEqual(ROSTER_START.filter((id) => id !== 'pell').sort());
    r.reserves.push('juno');
    r.slots[0] = { ...r.slots[0], who: 'arlo' };
    expect(presentNamed(r)).toContain('juno');
    expect(crowdFor('all', r)).toContain('arlo');
    expect(crowdFor('coop', r)).not.toContain('arlo');
    expect(crowdFor('ship', r)).toBeUndefined();
    expect(endingSite('ship', createWorld(1), r).site).toEqual({ x: ROOM_WAKE.x, z: ROOM_WAKE.z, yaw: ROOM_WAKE.yaw });
    expect(endingSite('white', createWorld(1), r, { site: { x: 1, z: 2, yaw: 0 } })).toEqual({ site: { x: 1, z: 2, yaw: 0 } });
  });
});

import { describe, expect, test } from 'vitest';
import { BASE_PROPS, BASE_SOLIDS, doorStep, toWorld } from '../../src/core/baseLayout';
import { placeSpot, type Spot } from '../../src/people/places';
import { BOX_KEYERS, BOX_STAND, MARA_LETTER, boxIsSet, boxPassword, boxSite, initialOf, knownPassword } from '../../src/story/box';
import { F } from '../../src/story/ids';
import { checkScene, sceneEnd, sceneFrame, type AnchorCtx, type Scene, type SceneProbe } from '../../src/story/scene';
import { sceneFor } from '../../src/story/scenes';
import { BOX_SCENES } from '../../src/story/scenes/box';

// The box (stage 6, spec 8): its letters and password, where it stands by the Chart House door, and its two scenes.

const chartHouse = BASE_PROPS.find((p) => p.kind === 'chartHouse')!;
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

describe('the letters', () => {
  test('your letter is the first A–Z letter of your name, upper case, or A', () => {
    expect(initialOf('wren')).toBe('W');
    expect(initialOf('  9lives')).toBe('L');
    expect(initialOf('')).toBe('A');
    expect(initialOf(null)).toBe('A');
    expect(initialOf('Éla')).toBe('L');
  });

  test('the box opens to your letter plus LICO; the base knows MICO', () => {
    expect(BOX_KEYERS).toEqual(['you', 'mara', 'ivo', 'cass', 'oren']);
    expect(MARA_LETTER).toBe('L');
    expect(boxPassword('Sam')).toBe('SLICO');
    expect(knownPassword('Sam')).toBe('SMICO');
    expect(boxPassword(null)).toBe('ALICO');
    for (const name of ['Sam', 'wren', '', null, '9lives', 'Mara', 'Lio', 'x']) expect(boxPassword(name), String(name)).not.toBe(knownPassword(name));
  });

  test('boxIsSet reads box.set', () => {
    expect(boxIsSet({})).toBe(false);
    expect(boxIsSet({ [F.boxSet]: 6 })).toBe(true);
  });
});

describe('the site', () => {
  const { at, spot } = boxSite();

  test('the box is chained 0.45 m out from the Chart House front, 2.6 m along it, facing out', () => {
    const want = toWorld(chartHouse, 2.6, chartHouse.d / 2 + 0.45);
    expect(at.x).toBeCloseTo(want.x, 9);
    expect(at.z).toBeCloseTo(want.z, 9);
    // Facing out: forward (sin, -cos) points away from the house's centre.
    const out = toWorld(chartHouse, 2.6, chartHouse.d / 2 + 1.45);
    expect(Math.sin(at.yaw)).toBeCloseTo(out.x - at.x, 9);
    expect(-Math.cos(at.yaw)).toBeCloseTo(out.z - at.z, 9);
  });

  test('you stand 1.4 m out from it, facing it, clear of the door step and every solid', () => {
    expect(dist(spot, at)).toBeCloseTo(BOX_STAND, 9);
    expect(BOX_STAND).toBe(1.4);
    expect(spot.x + Math.sin(spot.yaw) * BOX_STAND).toBeCloseTo(at.x, 9);
    expect(spot.z - Math.cos(spot.yaw) * BOX_STAND).toBeCloseTo(at.z, 9);
    expect(dist(at, doorStep(chartHouse))).toBeGreaterThanOrEqual(2);
    expect(BASE_SOLIDS.some((b) => spot.x >= b.minX && spot.x <= b.maxX && spot.z >= b.minZ && spot.z <= b.maxZ)).toBe(false);
  });

  test('each call is a fresh copy', () => {
    const a = boxSite();
    a.at.x = 999;
    expect(boxSite().at.x).not.toBe(999);
  });
});

describe('the scenes', () => {
  const IDS = ['boxSet', 'boxOpen'] as const;
  const scene = (id: (typeof IDS)[number]): Scene => BOX_SCENES[id]!;
  const inside = (b: { minX: number; maxX: number; minZ: number; maxZ: number }, x: number, z: number) => x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ;
  const blocked = (x: number, z: number) => BASE_SOLIDS.some((b) => inside(b, x, z));
  /** The box's site, with the player wherever a scene may catch them: at the box, or far off at the trial's finish. */
  const anchors = (player: Spot): AnchorCtx => ({ player, npc: () => player, place: (p, s) => placeSpot(p, s), site: { box: boxSite().spot } });
  const probes: SceneProbe[] = [boxSite().spot, placeSpot('campfire', 3), { x: -40, z: -40, yaw: 1 }].map((p) => ({ anchors: anchors(p), blocked }));

  test('both are written, registered and pass checkScene', () => {
    for (const id of IDS) {
      expect(sceneFor(id)).toBe(scene(id));
      expect(scene(id).length).toBeGreaterThan(1);
      expect(checkScene(scene(id), probes), id).toEqual([]);
    }
  });

  test('Mara, Ivo, Cass and Oren are cast round the box, and every line is one of theirs', () => {
    for (const id of IDS) {
      const cast = scene(id).cast.map((c) => c.who);
      expect(cast.slice().sort(), id).toEqual(['cass', 'ivo', 'mara', 'oren']);
      for (const l of scene(id).lines) expect(cast, `${id}: ${l.text}`).toContain(l.who);
    }
  });

  test('they hand you back on the box spot, facing it, and nobody stands in a solid', () => {
    for (const id of IDS) {
      const s = scene(id);
      for (const probe of probes) {
        const end = sceneEnd(s, probe.anchors);
        expect(dist(end, boxSite().spot), id).toBeLessThan(1e-9);
        expect(end.yaw).toBeCloseTo(boxSite().spot.yaw, 9);
        for (let t = 0; t <= s.length; t += 0.5) {
          for (const a of sceneFrame(s, t, probe.anchors).actors) {
            expect(blocked(a.x, a.z), `${id} ${a.who} at ${t}`).toBe(false);
            expect(dist(a, boxSite().spot), `${id} ${a.who} at ${t}`).toBeGreaterThan(0.6);
          }
        }
      }
    }
  });

  test('the rule of twenty is told, and the box is never "The Box"', () => {
    const open = scene('boxOpen').lines.map((l) => l.text);
    expect(open).toContain('Every Husk you hit lets one of us go. Miss once, and somebody stays.');
    expect(open).toContain('Twenty bullets. There are twenty of us, and twenty of them.');
    expect(scene('boxSet').lines.map((l) => l.text)).toContain('Turn round, all of you. Mine is mine.');
    for (const id of IDS) for (const l of scene(id).lines) expect(l.text, id).not.toMatch(/\bThe Box\b|\bthe Box\b/);
  });
});

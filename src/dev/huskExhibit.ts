import * as THREE from 'three';
import { SIDE_UNIT, WALL_FACE, cellCenter } from '../core/grid';
import { BODY_IDS } from '../people/bodies';
import { CAST, paletteFor } from '../people/cast';
import { KIT_URL } from '../render/baked/kitUrl';
import { applyProportions, figureYaw, makePerson, proportionBones } from '../render/characters';
import { dressPerson } from '../render/figure/bodyMaterial';
import { sessionSurfaces } from '../render/gfx/surfaces';
import { CORE_LIGHT, CORE_RANGE, buildHuskMesh } from '../render/husk';
import { HuskHerd, type HerdFigure } from '../render/husk/herd';
import { BURY, CORE_AT, CORE_COLOR, CORE_R, LIGHT_AT, type V3 } from '../render/husk/pure/frame';
import { EXHIBIT_CLOCK, EXHIBIT_PULSE } from '../render/husk/pure/rig';
import { loadKit } from '../render/kitLoad';
import { composeCorridor, type MazeCorridor } from '../render/maze/compose';
import type { Exhibit, LookRegion } from './exhibit';
import { CORRIDOR_EYE, LOOK_ZONE } from './mazeExhibits/corridor';
import figures, { HIDE, HUSK_AT, PEOPLE_AT, buildFigures } from './mazeExhibits/figures';

// The Husk's exhibits' helpers (stage 5 Task 7), for the maze look page's mazeExhibits/husk*.ts, figures*.ts and three*.ts.
// Not in that folder, so the page does not take it for an exhibit. A Husk stands where the Husk mockup (option C) stands
// its figures (its VIEWS: [x, z, extra yaw], turned to face the eye), as today's figure (render/husk's HuskMesh) or as
// look C's (render/husk/herd's HuskHerd), held still, each with the one light HuskPool would give it: no new lights.

export type { V3 };

/** Where a Husk stands: the mockup's [x, z, extra yaw], and how far out of the ground (1 standing). */
export interface Stand { x: number; z: number; extra?: number; rise?: number }

/** The mockup's turn to face the eye: atan2(−(eye.x − x), −(eye.z − z)) + extra. A figure is built facing −z. */
export function facing(eye: V3, x: number, z: number, extra = 0): number {
  return Math.atan2(-(eye[0] - x), -(eye[2] - z)) + extra;
}

/** The mockup's views stand their target this far along the view (mazeView's reach). */
export const MOCKUP_REACH = 12;

/** The body's sink at `rise`: HuskMesh's body.position.y, the herd's bodyY. */
const sunkAt = (s: Stand): number => ((s.rise ?? 1) - 1) * BURY;

/**
 * The light HuskPool would give a figure at `s`, facing the eye, its core at EXHIBIT_PULSE: CORE_COLOR at
 * CORE_LIGHT × EXHIBIT_PULSE × rise, CORE_RANGE, decay 2, no shadow, at LIGHT_AT turned with the figure and sunk with it
 * (HuskMesh.lightPosition).
 */
function poolLight(eye: V3, s: Stand): THREE.PointLight {
  const yaw = facing(eye, s.x, s.z, s.extra), c = Math.cos(yaw), sn = Math.sin(yaw);
  const l = new THREE.PointLight(CORE_COLOR, CORE_LIGHT * EXHIBIT_PULSE * (s.rise ?? 1), CORE_RANGE, 2);
  l.name = 'huskLight';
  l.castShadow = false;
  l.position.set(s.x + LIGHT_AT[0] * c + LIGHT_AT[2] * sn, LIGHT_AT[1] + sunkAt(s), s.z - LIGHT_AT[0] * sn + LIGHT_AT[2] * c);
  return l;
}

/**
 * A herd of the stands, held still (core EXHIBIT_PULSE × rise, clock EXHIBIT_CLOCK, arms 0), with the light HuskPool would
 * give each, all added to `root`. Its figures array is built once and passed as `() => figs`, so the render-time sync
 * (H15) re-reads the same still figures.
 */
export function standHusks(root: THREE.Object3D, eye: V3, at: readonly Stand[]): HuskHerd {
  const figs: readonly HerdFigure[] = at.map((s) => ({
    shown: true, x: s.x, z: s.z, yaw: facing(eye, s.x, s.z, s.extra), bodyY: sunkAt(s),
    armL: 0, armR: 0, core: EXHIBIT_PULSE * (s.rise ?? 1), clock: EXHIBIT_CLOCK,
  }));
  const herd = new HuskHerd(at.length, () => figs);
  root.add(herd.root, ...at.map((s) => poolLight(eye, s)));
  return herd;
}

/** Today's figures (buildHuskMesh) at the same stands, facing the eye and sunk as the pool's, with the same lights, added to `root`. */
export function standToday(root: THREE.Object3D, eye: V3, at: readonly Stand[]): THREE.Object3D[] {
  const figs = at.map((s) => {
    const m = buildHuskMesh();
    m.position.set(s.x, 0, s.z);
    m.rotation.y = facing(eye, s.x, s.z, s.extra);
    m.body.position.y = sunkAt(s); // as its pose() would leave it at this rise; nothing animates it here
    return m;
  });
  root.add(...figs, ...at.map((s) => poolLight(eye, s)));
  return figs;
}

/** The idle clip's time a person is held at: the bodies exhibit's first. */
const IDLE_AT = 0.4;

/**
 * A person as src/dev/exhibits/bodies.ts makes one (the kit fetched, the first of the cast, the game's proportions, idle),
 * facing the eye, at (x, z), added to `root` once the kit is in. Dressed as the game dresses its people (render/people:
 * dressPerson on the session's attire set, asked for now, so the page's wait for the sets takes it in), not in bodies'
 * debug checker. Resolves once the person has joined, or the load has failed and said so.
 */
export function standPerson(root: THREE.Object3D, eye: V3, x: number, z: number, extra = 0): Promise<void> {
  const who = CAST[0], attire = sessionSurfaces().layers('attire');
  // The kit file holds every body, and loadKit takes only the whole list it holds (as bodies.ts asks for it).
  return loadKit(KIT_URL, BODY_IDS).then((kit) => {
    const t = kit.bodies.get(who.body);
    if (!t) throw new Error(`the kit has no ${who.body}`);
    const person = makePerson(t, paletteFor(who.id));
    dressPerson(person, t, attire);
    person.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = true; });
    person.position.set(x, 0, z);
    person.rotation.y = figureYaw(-facing(eye, x, z, extra)); // the model faces +z: facing + π, the mockup's atan2(eye − p)
    const idle = kit.clips.get('idle');
    if (idle) {
      // Held: the page draws it but never moves the clip on.
      const mixer = new THREE.AnimationMixer(person);
      mixer.clipAction(idle).play();
      mixer.setTime(IDLE_AT);
    }
    const bones = proportionBones(person);
    if (bones) applyProportions(bones);
    root.add(person);
  }).catch((e: unknown) => console.error('[shiftwall] look: the person could not be loaded', e));
}

// ---- the regions (Task 8's night readability, read by the page at each shot) --------------------------------------------

/** Half a region's 0.02 m depth. */
const DEEP = 0.01;
/** Stage 1b's torso crop (src/dev/shots.ts's TORSO): the core, the chest's cracks and the halo. */
const TORSO = { half: 0.14, y0: 1.15, y1: 2.05 } as const;
/** The stone beside the core's hollow: this far to the figure's left of CORE_AT, and this high each way of it. */
const CHEST = { near: 0.09, far: 0.2, half: 0.05 } as const;
/** How far along a wall a wall crop runs each way of the Husk; how high the wall and its foot are read. */
const WALL = { half: 0.3, y0: 1, y1: 2, foot: 0.3 } as const;
/** The path ahead of a Husk: this far each way across, from `near` to `far` m toward the eye. */
const FLOOR = { half: 0.3, near: 1.5, far: 2.1, y: 0.01 } as const;
const FOOT = { half: 0.15, y: 0.3 } as const;
/** The 8 m person's torso, and the hide spot's face. */
const PERSON = { half: 0.15, y0: 0.9, y1: 1.5 } as const;
const HIDE_FACE = { half: 0.6, y0: 0.3, y1: 1.6 } as const;

type Span = readonly [number, number];
const about = (c: number, half: number): Span => [c - half, c + half];

/** The world box over spans of x, y and z (either order), read as its disc when `disc`. */
function box(name: string, x: Span, y: Span, z: Span, disc = false): LookRegion {
  const lo = (s: Span): number => Math.min(s[0], s[1]), hi = (s: Span): number => Math.max(s[0], s[1]);
  return { name, min: [lo(x), lo(y), lo(z)], max: [hi(x), hi(y), hi(z)], ...(disc ? { disc: true as const } : {}) };
}

/**
 * One Husk's regions, each name + suffix: husk (stage 1b's torso), core (a disc: the core's sphere, CORE_AT turned toward
 * the eye, ±CORE_R each way), chest (the stone to the figure's left of the core), wall (the corridor's face, x ±WALL_FACE,
 * level with it), floor (the path 1.5 to 2.1 m toward the eye), foot, and wallfoot (the wall's foot level with it). World
 * boxes 0.02 m deep, from the stand; the body's (husk, core, chest) sink with it. The wall is the face on `wallSide` (−1
 * west, 1 east): by default the Husk's own side, the nearer face.
 */
export function huskRegions(eye: V3, at: Stand, suffix = '', wallSide: -1 | 1 = at.x < 0 ? -1 : 1): LookRegion[] {
  const yaw = facing(eye, at.x, at.z, at.extra), c = Math.cos(yaw), s = Math.sin(yaw), sunk = sunkAt(at);
  /** A point of the figure's frame (x across, its right +x; z ahead, −z) in the world's x and z. */
  const turned = (lx: number, lz: number): [number, number] => [at.x + lx * c + lz * s, at.z - lx * s + lz * c];
  const [cx, cz] = turned(CORE_AT[0], CORE_AT[2]), cy = CORE_AT[1] + sunk;
  const [ax, az] = turned(CORE_AT[0] - CHEST.near, CORE_AT[2]), [bx, bz] = turned(CORE_AT[0] - CHEST.far, CORE_AT[2]);
  const wallX = wallSide * WALL_FACE, toward = Math.sign(eye[2] - at.z);
  const n = (name: string): string => name + suffix;
  return [
    box(n('husk'), about(at.x, TORSO.half), [TORSO.y0 + sunk, TORSO.y1 + sunk], about(at.z, DEEP)),
    box(n('core'), about(cx, CORE_R), about(cy, CORE_R), about(cz, CORE_R), true),
    box(n('chest'), [ax, bx], about(cy, CHEST.half), about((az + bz) / 2, DEEP)),
    box(n('wall'), about(wallX, DEEP), [WALL.y0, WALL.y1], about(at.z, WALL.half)),
    box(n('floor'), about(at.x, FLOOR.half), [0, FLOOR.y], [at.z + toward * FLOOR.near, at.z + toward * FLOOR.far]),
    box(n('foot'), about(at.x, FOOT.half), [0, FOOT.y], about(at.z, DEEP)),
    box(n('wallfoot'), about(wallX, DEEP), [0, WALL.foot], about(at.z, WALL.half)),
  ];
}

/**
 * A figure `down` metres down the corridor view from its eye (figures.eye, which is CORRIDOR_EYE), `x` across. It reads
 * CORRIDOR_EYE: THREE_AT is made as this file loads, and figures.ts, which imports standHusks from here, may still be
 * loading then.
 */
const downCorridor = (p: { down: number; x: number }): Stand => ({ x: p.x, z: CORRIDOR_EYE[2] - p.down });

/** The figures exhibits' regions: huskRegions at HUSK_AT, then person (PEOPLE_AT[0]'s torso) and hide (the hide spot's face). */
export function figureRegions(): LookRegion[] {
  const p = downCorridor(PEOPLE_AT[0]), h = cellCenter(HIDE.cell), [nx, nz] = SIDE_UNIT[HIDE.side];
  const fx = h.x + nx * WALL_FACE, fz = h.z + nz * WALL_FACE;
  return [
    ...huskRegions(figures.eye, downCorridor(HUSK_AT)),
    box('person', about(p.x, PERSON.half), [PERSON.y0, PERSON.y1], about(p.z, DEEP)),
    box('hide', about(fx, nx === 0 ? HIDE_FACE.half : DEEP), [HIDE_FACE.y0, HIDE_FACE.y1], about(fz, nz === 0 ? HIDE_FACE.half : DEEP)),
  ];
}

// ---- the views -------------------------------------------------------------------------------------------------------

/** standToday or standHusks. */
type Place = (root: THREE.Object3D, eye: V3, at: readonly Stand[]) => unknown;

/** A build of the maze mockup's corridor (mazeView's own, in LOOK_ZONE) with `more` in it. */
export function corridorWith(more: (root: MazeCorridor) => void): () => MazeCorridor {
  return () => {
    const root = composeCorridor(undefined, { zone: LOOK_ZONE });
    more(root);
    return root;
  };
}

/** The figures exhibit's corridor, eye and target, its Husk stood by `place` at HUSK_AT, with figureRegions. */
export function figuresView(name: string, place: Place): Exhibit {
  return {
    name, eye: figures.eye, target: figures.target, regions: figureRegions(),
    build: () => buildFigures((root, at) => { place(root, figures.eye, [at]); }),
  };
}

/** Three Husks 10, 15 and 20 m down the corridor view, across it as the figures' are. */
export const THREE_AT: readonly Stand[] = [{ down: 10, x: -0.6 }, { down: 15, x: 0.5 }, { down: 20, x: -0.3 }].map(downCorridor);

/**
 * The plain corridor from the figures exhibit's eye, THREE_AT stood by `place`, no people; the 10 m and 20 m Husks'
 * regions. The 20 m Husk's wall is the east face: the west face level with it is behind the 10 m Husk from this eye (the
 * 10 m Husk at x −0.6 stands on the line from the eye to it), and the east face's line passes the 15 m Husk 0.5 m clear.
 */
export function threeView(name: string, place: Place): Exhibit {
  return {
    name, eye: figures.eye, target: figures.target,
    regions: [...huskRegions(figures.eye, THREE_AT[0], '10'), ...huskRegions(figures.eye, THREE_AT[2], '20', 1)],
    build: corridorWith((root) => { place(root, figures.eye, THREE_AT); }),
  };
}

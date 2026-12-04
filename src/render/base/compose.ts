import * as THREE from 'three';
import { BASE_PROPS } from '../../core/baseLayout';
import { makeAware } from '../gfx/aware';
import { sessionSurfaces, type Surfaces } from '../gfx/surfaces';
import { buildFireFx } from './fire';
import { buildGrass } from './grass';
import { houseGlass, type HouseGlass } from './glass';
import { HouseView } from './houseView';
import { HOUSE_KINDS, addHouse, chimneyTops } from './houses';
import { baseMaterials } from './materials';
import { buildPaths } from './paths';
import { Solid } from './solid';
import { buildForest, type Forest } from './trees';
import { wearYard } from './trodden';
import { BaseWords, buildBaseWords } from './words';
import { YARD_KINDS, addBedroll, addSeats, addYardThing } from './yard';

// The whole base in look C, composed (Task 11): every house and yard thing of BASE_PROPS on one Solid, its meshes one a
// material slot on one baseMaterials (S1), the fire's seats and the bedroll among them; the forest; the yard's grass and
// its paths; and the fire's effects at the campfire, with smoke from every chimney. One group, 'baseLook', aware of the
// sky through its glass (each part hears the graphics values and the sky through its own makeAware). It holds everything
// of the base but the bell, a wreck's crates at the landing (CageView), the crops and the goats, which base.ts keeps, and the
// campfire's light, the base's only light. Built at load, never per frame. Nothing in the game uses it yet: Task 13
// swaps it into base.ts.

/**
 * The draw calls the base may cost on High: the ledger in the plan's Global Constraints. The structures' five slots, each
 * drawn and casting (10); the glass (1); three tree shapes, each bark and foliage, the foliage casting (9); the stumps (1);
 * the grass (1); the paths (1); the fire's flames, sparks and haze (3); the board's and the Chart House's words (1, casting
 * none); and the bell, drawn and casting (2), which base.ts keeps. Base detail part 6a adds the walk-in houses' rooms:
 * their shells (3, casting none), their furniture (2, casting none), the door leaves and the shutters (each 1 and 1
 * shadow call): 9, where the spec allowed 10 (the glass was already counted). Part 6b adds the rooms' life (1, casting
 * none: render/base/life, the blankets over sleepers, the cook's pieces and stew, the hanging bell rope) and the
 * steam off the cookhouse pot (1, casting none, drawn only while that room is: render/base/steam).
 */
export const BASE_CALLS_HIGH = 40;

export interface BaseLook extends THREE.Group {
  /** The forest: felling is `forest.fell(count)`. */
  readonly forest: Forest;
  /** The one material of every window and lamp in the base (render/base/glass): each pane glows by its room, a lamp by the sky. */
  readonly glass: HouseGlass;
  /** The walk-in houses' rooms, doors and shutters (render/base/houseView). */
  readonly houses: HouseView;
  /** The board's and the Chart House map's words: `words.show(day's words)` paints the board's notice. */
  readonly words: BaseWords;
}

class BaseLookGroup extends THREE.Group implements BaseLook {
  constructor(readonly forest: Forest, readonly glass: HouseGlass, readonly words: BaseWords, readonly houses: HouseView) {
    super();
  }
}

const isHouse = (kind: string): boolean => (HOUSE_KINDS as readonly string[]).includes(kind);
const isYard = (kind: string): boolean => (YARD_KINDS as readonly string[]).includes(kind);

/**
 * The base in look C on `s`'s texture sets (the session's by default): new meshes and materials every call, sharing the
 * session's textures, so a second run's base is its own (its trees stand) and uploads nothing new. Until told the
 * graphics values every part draws as High; until told the sky the glass is dark.
 */
export function composeBase(s: Surfaces = sessionSurfaces()): BaseLook {
  const m = baseMaterials(s), solid = new Solid(), glass = houseGlass();
  for (const p of BASE_PROPS) {
    if (isHouse(p.kind)) addHouse(solid, p);
    else if (isYard(p.kind)) addYardThing(solid, p);
    else throw new Error(`composeBase: ${p.id} is a ${p.kind}, neither a house nor a yard thing`);
  }
  addSeats(solid);
  addBedroll(solid);

  const fire = BASE_PROPS.find((p) => p.kind === 'campfire');
  if (!fire) throw new Error('composeBase: the base has no campfire');
  const forest = buildForest(s);
  wearYard(); // the ground the people have worn, under the grass built next: once a session
  const words = buildBaseWords();
  const houses = new HouseView(s, m, glass);
  const look = new BaseLookGroup(forest, glass, words, houses);
  look.name = 'baseLook';
  look.add(
    ...solid.meshes({ ...m, glass }),
    houses,
    forest,
    buildGrass(s, true), // the base's own: it stands round you while the chase camera draws (centreGrassOn)
    buildPaths(s),
    words,
    buildFireFx({ fire: { x: fire.x, y: 0, z: fire.z }, chimneys: chimneyTops() }, s),
  );
  return look;
}

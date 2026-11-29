import * as THREE from 'three';
import { WALL_FACE } from '../core/grid';
import { StoryPropsView } from '../render/storyProps';
import type { PropView } from '../story/beat';
import type { Exhibit, LookRegion } from './exhibit';
import { corridorWith, type V3 } from './huskExhibit';
import figures from './mazeExhibits/figures';

// The story's core on the maze look page (stage 5 Task 8, fix round 1; H13), for mazeExhibits/story*.ts: its looks as the
// game draws them, StoryPropsView (render/storyProps.ts, imported and never edited) in the maze mockup's corridor, from
// the figures' eye. Not in that folder, so the page does not take it for an exhibit. The core is a lit, flat-shaded crystal
// under an additive glow card with no hole, so each core is read on the crystal's own silhouette (a mask region,
// lookMask.ts) for C4's disc rule. The levers the story session may take (H13: it writes the patch) are measured here on the
// exhibit's own view, from the page's query (storyOverrides); with none, the view is the game's.
//
// Nothing here builds at an exhibit's import: the look page imports every exhibit before its set-up (its bank, its Texture
// quality, its renderer), and a StoryPropsView wears the session's texture sets. Where a look's crystal sits is read at
// first use (a view's target or regions, a core's stand), from a throwaway view, once a look.

/** The core's looks (storyProps.ts's LOOKS.core). */
export type CoreState = 'loose' | 'carried' | 'socketed';

/** A core to stand: its PropView key, its look, and where its prop stands (the prop's frame, yaw 0: facing +z, the eye). */
export interface StoryCore { key: string; state: CoreState; x: number; z: number }

/** The door scene's hold (story/scenes/act34.ts: the core shown `player(0.5)`, 0.5 m ahead of the player, as it is placed). */
export const HAND = { fwd: 0.5 } as const;

/** A core's mask region's box, each way of the crystal's centre: wider than coreParts' three crystals. */
const CRYSTAL = { x: 0.25, y: 0.27, z: 0.25 } as const;
/** A wall region beside a loose core: the nearer face, level with it, up to `y1`, `half` each way along. */
const WALL = { half: 0.3, y1: 0.5, deep: 0.01 } as const;

/** Each look's crystalOffset, once read. */
const offsets = new Map<CoreState, readonly [number, number]>();

/**
 * Where storyProps puts a look's crystal in its prop's frame (yaw 0): [y, z]. Read from a throwaway view of its own, not
 * copied, at the first call for that look; later calls give the same.
 */
export function crystalOffset(state: CoreState): [number, number] {
  let at = offsets.get(state);
  if (!at) {
    const scene = new THREE.Scene(), view = new StoryPropsView(scene);
    view.apply([{ id: 'core', state, x: 0, z: 0, yaw: 0 }]);
    scene.updateMatrixWorld(true);
    const p = scene.getObjectByName('story-core')!.getWorldPosition(new THREE.Vector3());
    view.dispose();
    at = [p.y, p.z];
    offsets.set(state, at);
  }
  return [at[0], at[1]];
}

/**
 * The prop's stand that puts `state`'s crystal `metres` from `eye`, `x` across, down the corridor (−z). Its z is worked
 * out when first read (it needs the crystal's offset), so an exhibit made at its import builds nothing.
 */
export function coreDown(key: string, state: CoreState, x: number, metres: number, eye: V3 = figures.eye): StoryCore {
  let z: number | null = null;
  return {
    key, state, x,
    get z(): number {
      if (z === null) {
        const [y, dz] = crystalOffset(state);
        const flat = Math.sqrt(metres * metres - (x - eye[0]) ** 2 - (y - eye[1]) ** 2);
        z = eye[2] - flat - dz;
      }
      return z;
    },
  };
}

/** The crystal's centre for a stand. */
function crystalAt(c: StoryCore): V3 {
  const [y, dz] = crystalOffset(c.state);
  return [c.x, y, c.z + dz];
}

/**
 * The levers (H13), from the page's query: storyglow=0 hides the glow cards; glowop, glowcol (hex), crystalmix (0..1),
 * crystaltone, crystalrough, emissive.
 */
export interface StoryOverrides {
  glow: boolean;
  glowOpacity: number | null;
  glowColor: number | null;
  /** How far the crystal's vertex colour is moved toward its own emissive green (0: storyProps' CORE_CRYSTAL). */
  crystalMix: number;
  /** The crystal's vertex colour, after the mix, times this (1: as mixed). */
  crystalTone: number;
  /** The core material's roughness (null: storyProps' own). */
  crystalRough: number | null;
  emissive: number | null;
}

export function storyOverrides(search: string): StoryOverrides {
  const q = new URLSearchParams(search);
  const num = (k: string): number | null => (q.has(k) ? Number(q.get(k)) : null);
  return {
    glow: q.get('storyglow') !== '0',
    glowOpacity: num('glowop'),
    glowColor: q.has('glowcol') ? parseInt(q.get('glowcol')!, 16) : null,
    crystalMix: num('crystalmix') ?? 0,
    crystalTone: num('crystaltone') ?? 1,
    crystalRough: num('crystalrough'),
    emissive: num('emissive'),
  };
}

/** Applies `o` to the materials and geometry of the view under `holder`: that view's own, never the game's. */
function applyOverrides(holder: THREE.Object3D, o: StoryOverrides): void {
  const mixed = new Set<THREE.BufferGeometry>();
  holder.traverse((c) => {
    const m = c as THREE.Mesh;
    if (!m.isMesh) return;
    if (c.name === 'storyGlow') {
      const mat = m.material as THREE.MeshBasicMaterial;
      c.visible = o.glow;
      if (o.glowOpacity !== null) mat.opacity = o.glowOpacity;
      if (o.glowColor !== null) mat.color.setHex(o.glowColor);
    } else if (c.name === 'story-core') {
      const mat = m.material as THREE.MeshStandardMaterial;
      if (o.emissive !== null) mat.emissiveIntensity = o.emissive;
      if (o.crystalRough !== null) mat.roughness = o.crystalRough;
      if ((o.crystalMix > 0 || o.crystalTone !== 1) && !mixed.has(m.geometry)) {
        mixed.add(m.geometry);
        const col = m.geometry.getAttribute('color') as THREE.BufferAttribute, e = mat.emissive, t = o.crystalMix, k = o.crystalTone;
        for (let i = 0; i < col.count; i++) {
          const r = col.getX(i) + (e.r - col.getX(i)) * t, g = col.getY(i) + (e.g - col.getY(i)) * t, b = col.getZ(i) + (e.b - col.getZ(i)) * t;
          col.setXYZ(i, r * k, g * k, b * k);
        }
        col.needsUpdate = true;
      }
    }
  });
}

/**
 * The corridor with `cores` drawn by a StoryPropsView of its own (in a Scene of its own under the corridor, as its
 * constructor asks for one), facing the eye; a socketed core with the socket the door scene fills, at the same stand.
 * The view is the root's userData.storyProps.
 */
export function buildStoryCores(cores: readonly StoryCore[], o: StoryOverrides): THREE.Group {
  return corridorWith((root) => {
    const holder = new THREE.Scene();
    holder.name = 'storyProps';
    const view = new StoryPropsView(holder);
    const props: PropView[] = [];
    for (const c of cores) {
      props.push({ id: 'core', key: c.key, state: c.state, x: c.x, z: c.z, yaw: 0 });
      if (c.state === 'socketed') props.push({ id: 'socket', key: 's', state: 'filled', x: c.x, z: c.z, yaw: 0 });
    }
    view.apply(props);
    applyOverrides(holder, o);
    root.add(holder);
    root.userData.storyProps = view;
  })();
}

/** A core's regions: its crystal (a mask region), and the wall beside it when `wall` names one. */
export interface CoreSpec { core: StoryCore; region: string; wall?: string }

/** `specs`' regions: each core's crystal (mask: its prop group, then its body), then each wall named. */
function storyRegions(specs: readonly CoreSpec[]): LookRegion[] {
  const regions: LookRegion[] = specs.map(({ core, region }) => {
    const [x, y, z] = crystalAt(core);
    return {
      name: region, min: [x - CRYSTAL.x, y - CRYSTAL.y, z - CRYSTAL.z], max: [x + CRYSTAL.x, y + CRYSTAL.y, z + CRYSTAL.z],
      mask: [`storyProp-core-${core.key}`, 'story-core'],
    };
  });
  for (const { core, wall } of specs) {
    if (!wall) continue;
    const [x, , z] = crystalAt(core), face = (x < 0 ? -1 : 1) * WALL_FACE;
    regions.push({ name: wall, min: [face - WALL.deep, 0, z - WALL.half], max: [face + WALL.deep, WALL.y1, z + WALL.half] });
  }
  return regions;
}

/**
 * An exhibit of `specs` from the figures' eye: looking down the figures' view (`look` 'figures') or at the first core.
 * Regions: storyRegions'. Its target and regions are worked out when first read, then kept: made at its import, it
 * builds nothing.
 */
export function storyView(name: string, specs: readonly CoreSpec[], look: 'figures' | 'core'): Exhibit {
  const cores = specs.map((s) => s.core);
  let target: V3 | null = null;
  let regions: LookRegion[] | null = null;
  return {
    name, eye: figures.eye,
    get target(): V3 {
      return (target ??= look === 'figures' ? figures.target : crystalAt(cores[0]));
    },
    get regions(): LookRegion[] {
      return (regions ??= storyRegions(specs));
    },
    build: () => buildStoryCores(cores, storyOverrides(typeof location === 'undefined' ? '' : location.search)),
  };
}

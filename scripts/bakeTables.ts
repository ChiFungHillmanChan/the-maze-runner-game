// The tables that depend on the layout alone, as the data files the game ships (npm run bake:people writes them,
// scripts/bake-people.mjs; tests/bake.test.ts checks they are up to date). Each is built from the geometry by the code
// that built it at run time before the bake, then written with a fixed layout and number format, so baking an
// unchanged layout again gives the same bytes. No file or machine detail goes in them.

import { SECTORS, scanZoneCandidates } from '../src/core/sectors';
import { PLACE_IDS, buildSpotTable } from '../src/people/places';
import { buildWalkGraphData } from '../src/people/walkGraph';

/** A JSON value in a fixed layout: an object a key a line, an array of arrays or objects a row a line, any other array on one line. */
function layout(value: unknown, indent = ''): string {
  if (Array.isArray(value)) {
    if (!value.some((v) => typeof v === 'object' && v !== null)) return JSON.stringify(value);
    const inner = `${indent}  `;
    return `[\n${value.map((v) => inner + layout(v, inner)).join(',\n')}\n${indent}]`;
  }
  if (typeof value === 'object' && value !== null) {
    const inner = `${indent}  `;
    return `{\n${Object.entries(value).map(([k, v]) => `${inner}${JSON.stringify(k)}: ${layout(v, inner)}`).join(',\n')}\n${indent}}`;
  }
  return JSON.stringify(value);
}

/** Place → its spots, each [x, z, yaw], in slot order; the places in PLACE_IDS order. */
export type BakedSpots = Record<string, number[][]>;
/** The walk graph: how many nodes are way nodes (the rest are place spots), the nodes as [x, z], each node's neighbours, each place's slots' nodes. */
export interface BakedWalkGraph {
  ways: number;
  nodes: number[][];
  adj: number[][];
  spots: Record<string, number[]>;
}
/** Zone → slot → the zone's cells in that slot's ring band, in cell order, as runs of neighbouring cells: [first, length, first, length, ...]. */
export type BakedLandmarks = number[][][];

/** Cells in ascending order as runs of neighbouring cells (sectors.ts expandRuns is its inverse). */
export function toRuns(cells: readonly number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < cells.length;) {
    let j = i;
    while (j + 1 < cells.length && cells[j + 1] === cells[j] + 1) j++;
    out.push(cells[i], j - i + 1);
    i = j + 1;
  }
  return out;
}

export const bakedSpots = (): BakedSpots =>
  Object.fromEntries(Object.entries(buildSpotTable()).map(([id, spots]) => [id, spots.map((s) => [s.x, s.z, s.yaw])]));

export function bakedWalkGraph(): BakedWalkGraph {
  const { graph, ways, spots } = buildWalkGraphData();
  return {
    ways,
    nodes: graph.nodes.map((n) => [n.x, n.z]),
    adj: graph.adj.map((row) => [...row]),
    spots: Object.fromEntries(PLACE_IDS.map((id) => [id, [...spots[id]]])),
  };
}

export const bakedLandmarks = (): BakedLandmarks => SECTORS.map((s) => scanZoneCandidates(s.id).map(toRuns));

/** Each baked file's path from the repository root, and its text. */
export function bakedFiles(): { path: string; text: string }[] {
  return [
    { path: 'src/people/baked/spots.json', text: `${layout(bakedSpots())}\n` },
    { path: 'src/people/baked/walkGraph.json', text: `${layout(bakedWalkGraph())}\n` },
    { path: 'src/core/baked/landmarks.json', text: `${layout(bakedLandmarks())}\n` },
  ];
}

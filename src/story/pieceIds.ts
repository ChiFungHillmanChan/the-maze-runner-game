// The maze's set pieces (S20; design docs/superpowers/specs/2026-12-05-maze-set-pieces-design.md): their ids and zones.
// Pure.

import { pickPool, type DevLine } from './devLines';
import { NOTHING_HEARD, type HeardView } from './heard';
import type { HumanityStage } from './humanity';
import { livePool } from './liveIds';
import { S20 } from './script/s20';
import type { Fills } from './typer';

/** The six set pieces, one per zone. */
export const PIECE_IDS = ['button', 'doors', 'corridor', 'floatWall', 'promptMark', 'desk'] as const;
export type PieceId = (typeof PIECE_IDS)[number];

/** Each piece's zone (core/sectors id: A 0 … F 5). The button is by the north gate, in zone A: day 1 leads there. */
export const PIECE_ZONE: Readonly<Record<PieceId, number>> = {
  button: 0, doors: 1, corridor: 2, floatWall: 3, promptMark: 4, desk: 5,
};

export const isPieceId = (s: string): s is PieceId => (PIECE_IDS as readonly string[]).includes(s);

/** The day a piece is first out: the button from the first, the others from day 2. */
export const pieceDay = (id: PieceId): number => (id === 'button' ? 1 : 2);

/** The patch rule that fixes each piece at a build (S20; the Prompt Mark has none). */
export const PIECE_RULE: Readonly<Partial<Record<PieceId, string>>> = {
  doors: 'P22', button: 'P23', corridor: 'P24', floatWall: 'P25', desk: 'P26',
};

/**
 * Whether `said` is one of the Prompt Mark's instructions: the player stood on the mark for them, so they are said every
 * time, in words not used yet while there are any. Past those, they are the one thing the dev says twice in a game.
 */
export const isInstruction = (said: string): boolean => /^piece\.promptMark\.(?:mark|north|jump|still|speak|leave)\./.test(said);

/** A set piece's line: `piece.<id>.<slot>.<i>`, from S20's pool at `stage` (nearest lower); null when all of it was heard. */
export function pieceLine(heard: HeardView, seed: number, stage: HumanityStage, id: PieceId, slot: string, fills: Fills = {}): DevLine | null {
  const pools = S20[id][slot];
  if (!pools) throw new RangeError(`no S20 slot ${id}.${slot}`);
  const pool = livePool(pools, stage), key = `piece.${id}.${slot}`;
  const i = pickPool(key, pool, seed, heard) ?? (isInstruction(`${key}.`) ? pickPool(key, pool, seed, NOTHING_HEARD) : null);
  return i === null ? null : { id: `${key}.${i}`, text: pool[i]!, fills, glyph: null, stage };
}

/** The template of a said set-piece id (`piece.<id>.<slot>.<i>`) at `stage`, or null when it is not one. */
export function pieceTemplate(said: string, stage: HumanityStage): string | null {
  const m = /^piece\.([A-Za-z]+)\.([A-Za-z0-9]+)\.(\d+)$/.exec(said);
  if (!m || !isPieceId(m[1]!)) return null;
  const pools = S20[m[1]][m[2]!];
  return pools ? livePool(pools, stage)[Number(m[3])] ?? null : null;
}

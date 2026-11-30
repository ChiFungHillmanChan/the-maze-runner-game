import type { NpcId } from '../cast';
import type { Script } from '../talk';
import { ARLO } from './arlo';
import { BRAM } from './bram';
import { CASS } from './cass';
import { DACE } from './dace';
import { EWAN } from './ewan';
import { FEN } from './fen';
import { HOLLIS } from './hollis';
import { IVO } from './ivo';
import { JUNO } from './juno';
import { KIT } from './kit';
import { LIO } from './lio';
import { MARA } from './mara';
import { OREN } from './oren';
import { PELL } from './pell';
import { ROOK } from './rook';
import { SOL } from './sol';
import { TAMSIN } from './tamsin';
import { TOVE } from './tove';
import { WREN } from './wren';

// Everyone's written conversations (spec §6.4), one file each: Rook and Sol (Task 6); the duties and the watch (Task
// 13a); the wayfinders, the whisperers and the arrivals (Task 13b); and Hollis, the mender (stage 3). In CAST order. A
// full record, so a person added to the cast without a script of their own does not compile.

export const SCRIPTS: Record<NpcId, Script> = {
  rook: ROOK, mara: MARA, ivo: IVO, cass: CASS, oren: OREN, pell: PELL, juno: JUNO, bram: BRAM, tamsin: TAMSIN,
  ewan: EWAN, fen: FEN, kit: KIT, sol: SOL, dace: DACE, lio: LIO, wren: WREN, tove: TOVE, arlo: ARLO, hollis: HOLLIS,
};

/** The script for `id`: everyone in the cast has their own. */
export function scriptFor(id: NpcId): Script {
  return SCRIPTS[id];
}

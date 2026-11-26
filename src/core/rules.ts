import { CONFIG } from '../config';
import type { RunWalls } from './shiftWalls';
import type { Vault } from './vaults';

/** The run as it stands. Its own walls (RunWalls: the core door, opened for good) are what every wall query is given. */
export interface RunState extends RunWalls {
  pages: boolean[];
  caught: number;
  nightsOutside: number;
  status: 'playing' | 'won' | 'lost';
}

export function newRun(): RunState {
  return { pages: Array.from({ length: CONFIG.PAGES }, () => false), caught: 0, nightsOutside: 0, status: 'playing', coreDoorOpen: false };
}

/** A vault opens on every night that is a multiple of its period (CONFIG.VAULT_PERIODS), without end. */
export function vaultOpensOn(vault: Pick<Vault, 'period'>, night: number): boolean {
  return night % vault.period === 0;
}

export function exitUnlocked(pages: boolean[]): boolean {
  return pages.length >= CONFIG.PAGES && pages.every(Boolean);
}

export function codeMatches(code: readonly number[], entered: readonly number[]): boolean {
  return code.length === entered.length && code.every((g, i) => g === entered[i]);
}

import { CONFIG } from '../config';
import type { Vault } from './vaults';

export interface RunState {
  pages: boolean[];
  caught: number;
  nightsOutside: number;
  status: 'playing' | 'won' | 'lost';
  /** The core door into the sealed block has been opened; it never shuts again. */
  coreDoorOpen: boolean;
}

export function newRun(): RunState {
  return { pages: Array.from({ length: CONFIG.PAGES }, () => false), caught: 0, nightsOutside: 0, status: 'playing', coreDoorOpen: false };
}

/** Being caught on night `nightDay`, on any night, wakes the player at the dawn of the next cycle: a day is lost. */
export function wakeCycleAfterCaught(nightDay: number): number {
  return nightDay + 1;
}

/** A vault opens on every night that is a multiple of its period (CONFIG.VAULT_PERIODS), without end. */
export function vaultOpensOn(vault: Pick<Vault, 'period'>, night: number): boolean {
  return night % vault.period === 0;
}

/** Night `night`'s Husk count: CONFIG.HUSKS_PER_NIGHT, whose last entry holds for every night past the table. */
export function husksOnNight(night: number): number {
  return CONFIG.HUSKS_PER_NIGHT[Math.min(night, CONFIG.HUSKS_PER_NIGHT.length) - 1];
}

export function exitUnlocked(pages: boolean[]): boolean {
  return pages.length >= CONFIG.PAGES && pages.every(Boolean);
}

export function codeMatches(code: readonly number[], entered: readonly number[]): boolean {
  return code.length === entered.length && code.every((g, i) => g === entered[i]);
}
